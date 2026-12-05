import { Router } from 'express';
import { z } from 'zod';
import { query } from './server-db.js';
import { authenticate } from './server-auth-middleware.js';
import { notify } from './server-notification-service.js';

const router = Router();
const mediaUrlSchema = z.string().max(2000).refine((value) => /^https?:\/\//i.test(value) || /^\/api\/uploads\/[0-9a-f-]{36}\/content$/i.test(value), 'URL de mídia inválida.');
router.use(authenticate);

async function canViewPost(postId,userId){
  const result=await query('SELECT p.id,p.author_id,p.visibility,u.privacy FROM mf_posts p JOIN mf_users u ON u.id=p.author_id WHERE p.id=$1',[postId]);
  if(!result.rowCount)return null;
  const post=result.rows[0];
  if(post.author_id===userId)return post;
  const blocked=await query('SELECT 1 FROM mf_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)',[userId,post.author_id]);
  if(blocked.rowCount)return null;
  if(post.visibility==='private')return null;
  if(post.visibility==='friends'||post.privacy==='private'){
    const friend=await query("SELECT 1 FROM mf_friendships WHERE status='accepted' AND ((requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1))",[userId,post.author_id]);
    if(!friend.rowCount)return null;
  }
  return post;
}


router.get('/', async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit || 20), 1), 50);
  const cursor = req.query.cursor ? new Date(req.query.cursor) : null;
  const result = await query(
    `SELECT p.*,u.username,u.display_name,u.avatar_url,
      (SELECT COUNT(*)::int FROM mf_post_reactions r WHERE r.post_id=p.id) AS likes_count,
      (SELECT COUNT(*)::int FROM mf_comments c WHERE c.post_id=p.id) AS comments_count,
      EXISTS(SELECT 1 FROM mf_post_reactions r WHERE r.post_id=p.id AND r.user_id=$1) AS liked_by_me
     FROM mf_posts p JOIN mf_users u ON u.id=p.author_id
     WHERE (p.visibility='public' OR p.author_id=$1 OR (p.visibility='friends' AND EXISTS(
       SELECT 1 FROM mf_friendships f WHERE f.status='accepted' AND ((f.requester_id=$1 AND f.addressee_id=p.author_id) OR (f.requester_id=p.author_id AND f.addressee_id=$1))
     )))
     AND (u.privacy='public' OR p.author_id=$1 OR EXISTS(SELECT 1 FROM mf_friendships pf WHERE pf.status='accepted' AND ((pf.requester_id=$1 AND pf.addressee_id=p.author_id) OR (pf.requester_id=p.author_id AND pf.addressee_id=$1))))
     AND NOT EXISTS(SELECT 1 FROM mf_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=p.author_id) OR (b.blocker_id=p.author_id AND b.blocked_id=$1))
     AND ($2::timestamptz IS NULL OR p.created_at<$2)
     ORDER BY p.created_at DESC LIMIT $3`, [req.user.id, Number.isNaN(cursor?.getTime()) ? null : cursor, limit]
  );
  res.json({ posts: result.rows, nextCursor: result.rows.length ? result.rows[result.rows.length-1].created_at : null });
});

router.post('/', async (req, res) => {
  const data = z.object({ body: z.string().max(5000).default(''), mediaUrl: mediaUrlSchema.nullable().optional(), mediaType: z.enum(['image','video','audio']).nullable().optional(), visibility: z.enum(['public','friends','private']).default('public') }).refine((v) => v.body.trim() || v.mediaUrl, 'A publicação precisa de texto ou mídia.').parse(req.body);
  const result = await query('INSERT INTO mf_posts(author_id,body,media_url,media_type,visibility) VALUES($1,$2,$3,$4,$5) RETURNING *', [req.user.id, data.body.trim(), data.mediaUrl || null, data.mediaType || null, data.visibility]);
  const post = result.rows[0];
  const usernames = [...new Set([...data.body.matchAll(/@([a-zA-Z0-9_.]{3,32})/g)].map((m) => m[1].toLowerCase()))].slice(0,20);
  for (const username of usernames) {
    const target = await query('SELECT id FROM mf_users WHERE username=$1 AND id<>$2', [username, req.user.id]);
    if (target.rowCount) {
      await query('INSERT INTO mf_mentions(actor_id,target_user_id,content_type,content_id) VALUES($1,$2,\'post\',$3) ON CONFLICT DO NOTHING', [req.user.id,target.rows[0].id,post.id]);
      await notify({ userId: target.rows[0].id, actorId: req.user.id, kind: 'mention', title: 'Você foi marcado', body: `${req.user.display_name} marcou você em uma publicação.`, targetType: 'post', targetId: post.id });
    }
  }
  res.status(201).json({ post });
});

router.post('/:id/like', async (req, res) => {
  const access = await canViewPost(req.params.id,req.user.id);
  if (!access) return res.status(404).json({ error: 'Publicação não encontrada ou indisponível.' });
  const reaction = await query('SELECT 1 FROM mf_post_reactions WHERE post_id=$1 AND user_id=$2', [req.params.id,req.user.id]);
  if (reaction.rowCount) await query('DELETE FROM mf_post_reactions WHERE post_id=$1 AND user_id=$2', [req.params.id,req.user.id]);
  else {
    await query('INSERT INTO mf_post_reactions(post_id,user_id) VALUES($1,$2)', [req.params.id,req.user.id]);
    await notify({ userId: access.author_id, actorId: req.user.id, kind: 'post_like', title: 'Curtiram sua publicação', body: `${req.user.display_name} curtiu sua publicação.`, targetType: 'post', targetId: req.params.id });
  }
  const count = await query('SELECT COUNT(*)::int AS count FROM mf_post_reactions WHERE post_id=$1', [req.params.id]);
  res.json({ liked: !reaction.rowCount, likesCount: count.rows[0].count });
});

router.get('/:id/comments', async (req, res) => {
  const post = await canViewPost(req.params.id,req.user.id);
  if (!post) return res.status(404).json({ error: 'Publicação não encontrada ou indisponível.' });
  const result = await query(`SELECT c.*,u.username,u.display_name,u.avatar_url FROM mf_comments c JOIN mf_users u ON u.id=c.author_id WHERE c.post_id=$1 ORDER BY c.created_at ASC LIMIT 200`, [req.params.id]);
  res.json({ comments: result.rows });
});

router.post('/:id/comments', async (req, res) => {
  const body = z.string().trim().min(1).max(2000).parse(req.body?.body);
  const post = await canViewPost(req.params.id,req.user.id);
  if (!post) return res.status(404).json({ error: 'Publicação não encontrada ou indisponível.' });
  const result = await query('INSERT INTO mf_comments(post_id,author_id,body) VALUES($1,$2,$3) RETURNING *', [req.params.id,req.user.id,body]);
  await notify({ userId: post.author_id, actorId: req.user.id, kind: 'post_comment', title: 'Novo comentário', body: `${req.user.display_name} comentou sua publicação.`, targetType: 'post', targetId: req.params.id });
  const usernames=[...new Set([...body.matchAll(/@([a-zA-Z0-9_.]{3,32})/g)].map(m=>m[1].toLowerCase()))].slice(0,20);
  for(const username of usernames){
    const target=await query('SELECT id FROM mf_users WHERE username=$1 AND id<>$2',[username,req.user.id]);
    if(target.rowCount){
      await query("INSERT INTO mf_mentions(actor_id,target_user_id,content_type,content_id) VALUES($1,$2,'comment',$3) ON CONFLICT DO NOTHING",[req.user.id,target.rows[0].id,result.rows[0].id]);
      await notify({userId:target.rows[0].id,actorId:req.user.id,kind:'mention',title:'Você foi marcado',body:`${req.user.display_name} marcou você em um comentário.`,targetType:'post',targetId:req.params.id});
    }
  }
  res.status(201).json({ comment: result.rows[0] });
});


router.post('/:id/comments/:commentId/replies', async (req, res) => {
  const body = z.string().trim().min(1).max(2000).parse(req.body?.body);
  const post = await canViewPost(req.params.id, req.user.id);
  if (!post) return res.status(404).json({ error: 'Publicação não encontrada ou indisponível.' });
  const parent = await query('SELECT id,author_id FROM mf_comments WHERE id=$1 AND post_id=$2', [req.params.commentId, req.params.id]);
  if (!parent.rowCount) return res.status(404).json({ error: 'Comentário original não encontrado.' });
  const result = await query('INSERT INTO mf_comments(post_id,author_id,parent_id,body) VALUES($1,$2,$3,$4) RETURNING *', [req.params.id, req.user.id, req.params.commentId, body]);
  await notify({ userId: parent.rows[0].author_id, actorId: req.user.id, kind: 'comment_reply', title: 'Responderam ao seu comentário', body: `${req.user.display_name} respondeu ao seu comentário.`, targetType: 'post', targetId: req.params.id });
  const usernames = [...new Set([...body.matchAll(/@([a-zA-Z0-9_.]{3,32})/g)].map((match) => match[1].toLowerCase()))].slice(0, 20);
  for (const username of usernames) {
    const target = await query('SELECT id FROM mf_users WHERE username=$1 AND id<>$2', [username, req.user.id]);
    if (target.rowCount) {
      await query("INSERT INTO mf_mentions(actor_id,target_user_id,content_type,content_id) VALUES($1,$2,'comment',$3) ON CONFLICT DO NOTHING", [req.user.id,target.rows[0].id,result.rows[0].id]);
      await notify({ userId: target.rows[0].id, actorId: req.user.id, kind: 'mention', title: 'Você foi marcado', body: `${req.user.display_name} marcou você em uma resposta.`, targetType: 'post', targetId: req.params.id });
    }
  }
  res.status(201).json({ comment: result.rows[0] });
});

export default router;
