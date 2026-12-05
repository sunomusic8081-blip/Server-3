import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from './server-db.js';
import { authenticate } from './server-auth-middleware.js';
import { notify } from './server-notification-service.js';

const router = Router();
const mediaUrlSchema = z.string().max(2000).refine((value) => /^https?:\/\//i.test(value) || /^\/api\/uploads\/[0-9a-f-]{36}\/content$/i.test(value), 'URL de mídia inválida.');
router.use(authenticate);

async function isMember(conversationId,userId) {
  const result = await query('SELECT 1 FROM mf_conversation_members WHERE conversation_id=$1 AND user_id=$2', [conversationId,userId]);
  return result.rowCount > 0;
}
router.get('/', async (req,res) => {
  const result = await query(
    `SELECT c.id,c.kind,c.title,c.created_at,c.updated_at,
       (SELECT json_agg(json_build_object('id',u.id,'username',u.username,'display_name',u.display_name,'avatar_url',u.avatar_url,'role',m.member_role))
        FROM mf_conversation_members m JOIN mf_users u ON u.id=m.user_id WHERE m.conversation_id=c.id) AS members,
       (SELECT json_build_object('body',msg.body,'sender_id',msg.sender_id,'created_at',msg.created_at,'media_url',msg.media_url)
        FROM mf_messages msg WHERE msg.conversation_id=c.id ORDER BY msg.created_at DESC LIMIT 1) AS last_message
     FROM mf_conversations c JOIN mf_conversation_members mine ON mine.conversation_id=c.id AND mine.user_id=$1
     ORDER BY c.updated_at DESC LIMIT 100`, [req.user.id]
  );
  res.json({ conversations: result.rows });
});

router.post('/direct', async (req,res) => {
  const { userId } = z.object({userId:z.string().uuid()}).parse(req.body);
  if (userId===req.user.id) return res.status(400).json({error:'Não é possível iniciar conversa consigo mesmo.'});
  const blocked = await query('SELECT 1 FROM mf_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)', [req.user.id,userId]);
  if (blocked.rowCount) return res.status(403).json({error:'Conversa indisponível.'});
  const target=await query('SELECT privacy FROM mf_users WHERE id=$1',[userId]);
  if(!target.rowCount)return res.status(404).json({error:'Usuário não encontrado.'});
  if(target.rows[0].privacy==='private'){
    const friend=await query("SELECT 1 FROM mf_friendships WHERE status='accepted' AND ((requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1))",[req.user.id,userId]);
    if(!friend.rowCount)return res.status(403).json({error:'Este perfil privado aceita mensagens apenas de amigos.'});
  }
  const existing = await query(
    `SELECT c.id FROM mf_conversations c
     JOIN mf_conversation_members a ON a.conversation_id=c.id AND a.user_id=$1
     JOIN mf_conversation_members b ON b.conversation_id=c.id AND b.user_id=$2
     WHERE c.kind='direct' AND (SELECT COUNT(*) FROM mf_conversation_members x WHERE x.conversation_id=c.id)=2 LIMIT 1`, [req.user.id,userId]
  );
  if (existing.rowCount) return res.json({ conversationId: existing.rows[0].id });
  const id = await withTransaction(async (client) => {
    const conv = await client.query('INSERT INTO mf_conversations(kind,created_by) VALUES(\'direct\',$1) RETURNING id', [req.user.id]);
    await client.query('INSERT INTO mf_conversation_members(conversation_id,user_id,member_role) VALUES($1,$2,\'admin\'),($1,$3,\'member\')', [conv.rows[0].id,req.user.id,userId]);
    return conv.rows[0].id;
  });
  res.status(201).json({ conversationId:id });
});

router.post('/groups', async (req,res) => {
  const data = z.object({ title:z.string().trim().min(2).max(100), memberIds:z.array(z.string().uuid()).min(1).max(40) }).parse(req.body);
  const members=[...new Set([req.user.id,...data.memberIds])];
  const id=await withTransaction(async(client)=>{
    const conv=await client.query('INSERT INTO mf_conversations(kind,title,created_by) VALUES(\'group\',$1,$2) RETURNING id',[data.title,req.user.id]);
    for (const memberId of members) await client.query('INSERT INTO mf_conversation_members(conversation_id,user_id,member_role) VALUES($1,$2,$3)',[conv.rows[0].id,memberId,memberId===req.user.id?'admin':'member']);
    return conv.rows[0].id;
  });
  res.status(201).json({conversationId:id});
});

router.get('/:id/messages', async (req,res)=>{
  if(!await isMember(req.params.id,req.user.id)) return res.status(403).json({error:'Você não participa desta conversa.'});
  const result=await query(`SELECT m.*,u.username,u.display_name,u.avatar_url FROM mf_messages m JOIN mf_users u ON u.id=m.sender_id WHERE m.conversation_id=$1 ORDER BY m.created_at DESC LIMIT 100`,[req.params.id]);
  await query('UPDATE mf_conversation_members SET last_read_at=NOW() WHERE conversation_id=$1 AND user_id=$2',[req.params.id,req.user.id]);
  await query('UPDATE mf_messages SET read_at=NOW() WHERE conversation_id=$1 AND sender_id<>$2 AND read_at IS NULL',[req.params.id,req.user.id]);
  req.app.get('io')?.to(`conversation:${req.params.id}`).emit('message:read',{conversationId:req.params.id,userId:req.user.id});
  res.json({messages:result.rows.reverse()});
});

router.post('/:id/messages', async (req,res)=>{
  if(!await isMember(req.params.id,req.user.id)) return res.status(403).json({error:'Você não participa desta conversa.'});
  const data=z.object({body:z.string().max(5000).default(''),mediaUrl:mediaUrlSchema.nullable().optional(),mediaType:z.enum(['image','video','audio']).nullable().optional()}).refine(v=>v.body.trim()||v.mediaUrl,'Mensagem vazia.').parse(req.body);
  const result=await query('INSERT INTO mf_messages(conversation_id,sender_id,body,media_url,media_type) VALUES($1,$2,$3,$4,$5) RETURNING *',[req.params.id,req.user.id,data.body.trim(),data.mediaUrl||null,data.mediaType||null]);
  await query('UPDATE mf_conversations SET updated_at=NOW() WHERE id=$1',[req.params.id]);
  req.app.get('io')?.to(`conversation:${req.params.id}`).emit('message:new', result.rows[0]);
  const recipients=await query('SELECT user_id FROM mf_conversation_members WHERE conversation_id=$1 AND user_id<>$2',[req.params.id,req.user.id]);
  for(const recipient of recipients.rows) await notify({userId:recipient.user_id,actorId:req.user.id,kind:'message',title:'Nova mensagem',body:`${req.user.display_name} enviou uma mensagem.`,targetType:'conversation',targetId:req.params.id});
  res.status(201).json({message:result.rows[0]});
});

router.post('/:id/members', async (req,res)=>{
  const {userId}=z.object({userId:z.string().uuid()}).parse(req.body);
  const role=await query('SELECT member_role FROM mf_conversation_members WHERE conversation_id=$1 AND user_id=$2',[req.params.id,req.user.id]);
  if(!role.rowCount || role.rows[0].member_role!=='admin') return res.status(403).json({error:'Somente administradores do grupo podem adicionar membros.'});
  await query('INSERT INTO mf_conversation_members(conversation_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[req.params.id,userId]);
  await notify({userId,actorId:req.user.id,kind:'group_invite',title:'Convite para grupo',body:`${req.user.display_name} adicionou você a um grupo.`,targetType:'conversation',targetId:req.params.id});
  res.json({ok:true});
});

router.delete('/:id/members/me', async (req,res)=>{
  await query('DELETE FROM mf_conversation_members WHERE conversation_id=$1 AND user_id=$2',[req.params.id,req.user.id]);
  res.json({ok:true});
});


router.patch('/:id',async(req,res)=>{
  const {title}=z.object({title:z.string().trim().min(2).max(100)}).parse(req.body);
  const admin=await query("SELECT member_role FROM mf_conversation_members WHERE conversation_id=$1 AND user_id=$2",[req.params.id,req.user.id]);
  if(!admin.rowCount||admin.rows[0].member_role!=='admin')return res.status(403).json({error:'Somente administradores podem alterar o grupo.'});
  const result=await query("UPDATE mf_conversations SET title=$1,updated_at=NOW() WHERE id=$2 AND kind='group' RETURNING *",[title,req.params.id]);
  if(!result.rowCount)return res.status(404).json({error:'Grupo não encontrado.'});
  res.json({conversation:result.rows[0]});
});
router.patch('/:id/members/:userId/role',async(req,res)=>{
  const {role}=z.object({role:z.enum(['admin','member'])}).parse(req.body);
  const admin=await query("SELECT member_role FROM mf_conversation_members WHERE conversation_id=$1 AND user_id=$2",[req.params.id,req.user.id]);
  if(!admin.rowCount||admin.rows[0].member_role!=='admin')return res.status(403).json({error:'Somente administradores podem alterar cargos.'});
  const result=await query('UPDATE mf_conversation_members SET member_role=$1 WHERE conversation_id=$2 AND user_id=$3 RETURNING user_id,member_role',[role,req.params.id,req.params.userId]);
  if(!result.rowCount)return res.status(404).json({error:'Participante não encontrado.'});
  res.json({member:result.rows[0]});
});
router.delete('/:id/members/:userId',async(req,res)=>{
  const admin=await query("SELECT member_role FROM mf_conversation_members WHERE conversation_id=$1 AND user_id=$2",[req.params.id,req.user.id]);
  if(!admin.rowCount||admin.rows[0].member_role!=='admin')return res.status(403).json({error:'Somente administradores podem remover participantes.'});
  if(req.params.userId===req.user.id)return res.status(400).json({error:'Use a opção de sair do grupo para remover sua própria conta.'});
  const result=await query('DELETE FROM mf_conversation_members WHERE conversation_id=$1 AND user_id=$2 RETURNING user_id',[req.params.id,req.params.userId]);
  if(!result.rowCount)return res.status(404).json({error:'Participante não encontrado.'});
  res.json({ok:true});
});
router.get('/:id/members',async(req,res)=>{
  if(!await isMember(req.params.id,req.user.id))return res.status(403).json({error:'Você não participa desta conversa.'});
  const result=await query('SELECT u.id,u.username,u.display_name,u.avatar_url,m.member_role,m.joined_at FROM mf_conversation_members m JOIN mf_users u ON u.id=m.user_id WHERE m.conversation_id=$1 ORDER BY m.member_role DESC,u.display_name',[req.params.id]);
  res.json({members:result.rows});
});

export default router;
