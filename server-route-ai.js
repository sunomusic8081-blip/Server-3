import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from './server-auth-middleware.js';
import { query } from './server-db.js';
import { chatWithAssistant, getAssistantAIStatus } from './server-ai-service.js';

const router=Router();
router.use(authenticate);
router.get('/status', (req,res)=>res.json({ assistants: getAssistantAIStatus() }));
const schema=z.object({message:z.string().trim().min(1).max(4000),conversationId:z.string().uuid().optional()});
router.post('/kwami/chat',async(req,res)=>{
  const data=schema.parse(req.body);
  const kwamiName=z.string().min(2).max(32).parse(req.body.kwamiName);
  const result=await chatWithAssistant({userId:req.user.id,assistantType:'kwami',kwamiName,message:data.message,conversationId:data.conversationId});
  res.json(result);
});
router.post('/mirax/chat',async(req,res)=>{
  const data=schema.parse(req.body);
  const result=await chatWithAssistant({userId:req.user.id,assistantType:'mirax',message:data.message,conversationId:data.conversationId});
  res.json(result);
});

router.get('/kwami/bonds',async(req,res)=>{
  const result=await query('SELECT kwami_name,affinity,interaction_count,last_interaction_at FROM mf_kwami_bonds WHERE user_id=$1 ORDER BY affinity DESC',[req.user.id]);
  res.json({bonds:result.rows});
});
router.get('/history',async(req,res)=>{
  const type=z.enum(['kwami','mirax']).parse(req.query.type||'kwami');
  const result=await query('SELECT id,assistant_type,kwami_name,title,created_at,updated_at FROM mf_ai_conversations WHERE user_id=$1 AND assistant_type=$2 ORDER BY updated_at DESC LIMIT 50',[req.user.id,type]);
  res.json({conversations:result.rows});
});
router.get('/history/:id',async(req,res)=>{
  const result=await query('SELECT c.* FROM mf_ai_conversations c WHERE c.id=$1 AND c.user_id=$2',[req.params.id,req.user.id]);
  if(!result.rowCount) return res.status(404).json({error:'Conversa não encontrada.'});
  const messages=await query('SELECT role,content,created_at FROM mf_ai_messages WHERE conversation_id=$1 ORDER BY created_at',[req.params.id]);
  res.json({conversation:result.rows[0],messages:messages.rows});
});
export default router;
