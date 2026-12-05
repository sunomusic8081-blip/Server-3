import { Router } from 'express';
import { z } from 'zod';
import { query } from './server-db.js';
import { authenticate } from './server-auth-middleware.js';
import { notify } from './server-notification-service.js';
const router=Router();
router.use(authenticate);
router.post('/',async(req,res)=>{
  const data=z.object({conversationId:z.string().uuid(),calleeId:z.string().uuid(),mediaMode:z.enum(['audio','video'])}).parse(req.body);
  const conversation=await query("SELECT kind FROM mf_conversations WHERE id=$1",[data.conversationId]);
  if(!conversation.rowCount || conversation.rows[0].kind!=='direct') return res.status(400).json({error:'Chamadas estão disponíveis apenas em conversas individuais.'});
  if(data.calleeId===req.user.id) return res.status(400).json({error:'Não é possível chamar a própria conta.'});
  const membership=await query('SELECT 1 FROM mf_conversation_members WHERE conversation_id=$1 AND user_id=$2',[data.conversationId,req.user.id]);
  const recipient=await query('SELECT 1 FROM mf_conversation_members WHERE conversation_id=$1 AND user_id=$2',[data.conversationId,data.calleeId]);
  if(!membership.rowCount||!recipient.rowCount) return res.status(403).json({error:'Os dois participantes precisam pertencer à conversa.'});
  const result=await query('INSERT INTO mf_calls(conversation_id,caller_id,callee_id,media_mode) VALUES($1,$2,$3,$4) RETURNING *',[data.conversationId,req.user.id,data.calleeId,data.mediaMode]);
  req.app.get('io')?.to(`user:${data.calleeId}`).emit('call:incoming',{call:result.rows[0],caller:{id:req.user.id,displayName:req.user.display_name,avatarUrl:req.user.avatar_url}});
  await notify({userId:data.calleeId,actorId:req.user.id,kind:'call',title:'Chamada recebida',body:`${req.user.display_name} está chamando você.`,targetType:'call',targetId:result.rows[0].id});
  res.status(201).json({call:result.rows[0]});
});
router.post('/:id/respond',async(req,res)=>{
  const action=z.enum(['accept','reject']).parse(req.body?.action);
  const result=await query('UPDATE mf_calls SET status=$1 WHERE id=$2 AND callee_id=$3 AND status=\'ringing\' RETURNING *',[action==='accept'?'accepted':'rejected',req.params.id,req.user.id]);
  if(!result.rowCount) return res.status(404).json({error:'Chamada não encontrada ou já encerrada.'});
  const other=result.rows[0].caller_id;
  req.app.get('io')?.to(`user:${other}`).emit('call:response',{callId:req.params.id,action});
  req.app.get('io')?.to(`user:${req.user.id}`).emit('call:response',{callId:req.params.id,action});
  res.json({call:result.rows[0]});
});
router.post('/:id/end',async(req,res)=>{
  const result=await query(`UPDATE mf_calls SET status='ended',ended_at=NOW() WHERE id=$1 AND (caller_id=$2 OR callee_id=$2) AND status IN ('ringing','accepted') RETURNING *`,[req.params.id,req.user.id]);
  if(!result.rowCount) return res.status(404).json({error:'Chamada não encontrada ou já encerrada.'});
  const call=result.rows[0];
  req.app.get('io')?.to(`user:${call.caller_id}`).emit('call:ended',{callId:call.id});
  req.app.get('io')?.to(`user:${call.callee_id}`).emit('call:ended',{callId:call.id});
  res.json({ok:true});
});
export default router;
