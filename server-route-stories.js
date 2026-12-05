import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from './server-db.js';
import { authenticate } from './server-auth-middleware.js';
import { notify } from './server-notification-service.js';

const router = Router();
const mediaUrlSchema = z.string().max(2000).refine((value) => /^https?:\/\//i.test(value) || /^\/api\/uploads\/[0-9a-f-]{36}\/content$/i.test(value), 'URL de mídia inválida.');
router.use(authenticate);

async function canViewStory(storyId,userId){
  const result=await query('SELECT s.id,s.author_id,s.visibility,u.privacy FROM mf_stories s JOIN mf_users u ON u.id=s.author_id WHERE s.id=$1 AND s.expires_at>NOW()',[storyId]);
  if(!result.rowCount)return null;
  const story=result.rows[0];
  if(story.author_id===userId)return story;
  const blocked=await query('SELECT 1 FROM mf_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)',[userId,story.author_id]);
  if(blocked.rowCount||story.visibility==='private')return null;
  if(story.visibility==='friends'||story.privacy==='private'){
    const friend=await query("SELECT 1 FROM mf_friendships WHERE status='accepted' AND ((requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1))",[userId,story.author_id]);
    if(!friend.rowCount)return null;
  }
  return story;
}

router.get('/', async (req, res) => {
  const result = await query(
    `SELECT s.*,u.username,u.display_name,u.avatar_url,
       EXISTS(SELECT 1 FROM mf_story_views v WHERE v.story_id=s.id AND v.viewer_id=$1) AS viewed_by_me,
       EXISTS(SELECT 1 FROM mf_story_reactions r WHERE r.story_id=s.id AND r.user_id=$1) AS liked_by_me,
       (SELECT COUNT(*)::int FROM mf_story_views v WHERE v.story_id=s.id) AS views_count
     FROM mf_stories s JOIN mf_users u ON u.id=s.author_id
     WHERE s.expires_at>NOW() AND (s.visibility='public' OR s.author_id=$1 OR (s.visibility='friends' AND EXISTS(
       SELECT 1 FROM mf_friendships f WHERE f.status='accepted' AND ((f.requester_id=$1 AND f.addressee_id=s.author_id) OR (f.requester_id=s.author_id AND f.addressee_id=$1))
     ))) AND (u.privacy='public' OR s.author_id=$1 OR EXISTS(SELECT 1 FROM mf_friendships f2 WHERE f2.status='accepted' AND ((f2.requester_id=$1 AND f2.addressee_id=s.author_id) OR (f2.requester_id=s.author_id AND f2.addressee_id=$1))))
       AND NOT EXISTS(SELECT 1 FROM mf_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=s.author_id) OR (b.blocker_id=s.author_id AND b.blocked_id=$1)) ORDER BY s.created_at DESC LIMIT 100`, [req.user.id]
  );
  res.json({ stories: result.rows });
});
router.post('/', async (req, res) => {
  const data = z.object({ mediaUrl: mediaUrlSchema, mediaType: z.enum(['image','video']).default('image'), caption: z.string().max(500).default(''), visibility: z.enum(['public','friends','private']).default('public') }).parse(req.body);
  const result = await query('INSERT INTO mf_stories(author_id,media_url,media_type,caption,visibility) VALUES($1,$2,$3,$4,$5) RETURNING *', [req.user.id,data.mediaUrl,data.mediaType,data.caption,data.visibility]);
  const usernames = [...new Set([...data.caption.matchAll(/@([a-zA-Z0-9_.]{3,32})/g)].map((match) => match[1].toLowerCase()))].slice(0, 20);
  for (const username of usernames) {
    const target = await query('SELECT id FROM mf_users WHERE username=$1 AND id<>$2', [username, req.user.id]);
    if (target.rowCount) {
      await query("INSERT INTO mf_mentions(actor_id,target_user_id,content_type,content_id) VALUES($1,$2,'story',$3) ON CONFLICT DO NOTHING", [req.user.id,target.rows[0].id,result.rows[0].id]);
      await notify({ userId: target.rows[0].id, actorId: req.user.id, kind: 'mention', title: 'Você foi marcado em um Story', body: `${req.user.display_name} mencionou você em um Story.`, targetType: 'story', targetId: result.rows[0].id });
    }
  }
  res.status(201).json({ story: result.rows[0] });
});

router.post('/:id/reply', async (req,res)=>{
  const body=z.string().trim().min(1).max(2000).parse(req.body?.body);
  const story=await canViewStory(req.params.id,req.user.id);
  if(!story) return res.status(404).json({error:'Story não encontrado ou indisponível.'});
  const ownerId=story.author_id;
  if(ownerId===req.user.id) return res.status(400).json({error:'Não é necessário responder ao próprio Story.'});
  const blocked=await query('SELECT 1 FROM mf_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)',[req.user.id,ownerId]);
  if(blocked.rowCount) return res.status(403).json({error:'Esta conversa não está disponível.'});
  let conversation=await query(`SELECT c.id FROM mf_conversations c JOIN mf_conversation_members a ON a.conversation_id=c.id AND a.user_id=$1 JOIN mf_conversation_members b ON b.conversation_id=c.id AND b.user_id=$2 WHERE c.kind='direct' AND (SELECT COUNT(*) FROM mf_conversation_members x WHERE x.conversation_id=c.id)=2 LIMIT 1`,[req.user.id,ownerId]);
  let conversationId=conversation.rows[0]?.id;
  if(!conversationId){
    conversationId=await withTransaction(async(client)=>{
      const conv=await client.query("INSERT INTO mf_conversations(kind,created_by) VALUES('direct',$1) RETURNING id",[req.user.id]);
      await client.query("INSERT INTO mf_conversation_members(conversation_id,user_id,member_role) VALUES($1,$2,'admin'),($1,$3,'member')",[conv.rows[0].id,req.user.id,ownerId]);
      return conv.rows[0].id;
    });
  }
  const message=await query("INSERT INTO mf_messages(conversation_id,sender_id,body,message_type) VALUES($1,$2,$3,'story_reply') RETURNING *",[conversationId,req.user.id,body]);
  await query('UPDATE mf_conversations SET updated_at=NOW() WHERE id=$1',[conversationId]);
  req.app.get('io')?.to(`conversation:${conversationId}`).emit('message:new',message.rows[0]);
  await notify({userId:ownerId,actorId:req.user.id,kind:'story_reply',title:'Resposta ao Story',body:`${req.user.display_name} respondeu ao seu Story.`,targetType:'conversation',targetId:conversationId});
  res.status(201).json({conversationId,message:message.rows[0]});
});

router.post('/:id/view', async (req, res) => {
  const story = await canViewStory(req.params.id,req.user.id);
  if (!story) return res.status(404).json({ error: 'Story não encontrado ou indisponível.' });
  await query('INSERT INTO mf_story_views(story_id,viewer_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [req.params.id,req.user.id]);
  res.json({ ok: true });
});
router.post('/:id/like', async (req, res) => {
  const story = await canViewStory(req.params.id,req.user.id);
  if (!story) return res.status(404).json({ error: 'Story não encontrado ou indisponível.' });
  const old = await query('SELECT 1 FROM mf_story_reactions WHERE story_id=$1 AND user_id=$2', [req.params.id,req.user.id]);
  if (old.rowCount) await query('DELETE FROM mf_story_reactions WHERE story_id=$1 AND user_id=$2', [req.params.id,req.user.id]);
  else {
    await query('INSERT INTO mf_story_reactions(story_id,user_id) VALUES($1,$2)', [req.params.id,req.user.id]);
    await notify({ userId: story.author_id, actorId: req.user.id, kind: 'story_like', title: 'Curtiram seu Story', body: `${req.user.display_name} curtiu seu Story.`, targetType: 'story', targetId: req.params.id });
  }
  res.json({ liked: !old.rowCount });
});
router.get('/:id/views', async (req, res) => {
  const story = await query('SELECT author_id FROM mf_stories WHERE id=$1', [req.params.id]);
  if (!story.rowCount) return res.status(404).json({ error: 'Story não encontrado.' });
  if (story.rows[0].author_id !== req.user.id) return res.status(403).json({ error: 'Somente o autor pode consultar as visualizações.' });
  const viewers = await query('SELECT u.id,u.username,u.display_name,u.avatar_url,v.viewed_at FROM mf_story_views v JOIN mf_users u ON u.id=v.viewer_id WHERE v.story_id=$1 ORDER BY v.viewed_at DESC', [req.params.id]);
  res.json({ viewers: viewers.rows });
});
export default router;
