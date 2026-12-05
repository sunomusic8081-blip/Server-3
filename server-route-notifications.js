import { Router } from 'express';
import { authenticate } from './server-auth-middleware.js';
import { query } from './server-db.js';
const router=Router();
router.use(authenticate);
router.get('/',async(req,res)=>{
  const result=await query('SELECT n.*,u.username AS actor_username,u.display_name AS actor_name,u.avatar_url AS actor_avatar FROM mf_notifications n LEFT JOIN mf_users u ON u.id=n.actor_id WHERE n.user_id=$1 ORDER BY n.created_at DESC LIMIT 80',[req.user.id]);
  res.json({notifications:result.rows});
});
router.post('/:id/read',async(req,res)=>{
  const result=await query('UPDATE mf_notifications SET read_at=COALESCE(read_at,NOW()) WHERE id=$1 AND user_id=$2 RETURNING id',[req.params.id,req.user.id]);
  if(!result.rowCount) return res.status(404).json({error:'Notificação não encontrada.'});
  res.json({ok:true});
});
router.post('/read-all',async(req,res)=>{
  await query('UPDATE mf_notifications SET read_at=NOW() WHERE user_id=$1 AND read_at IS NULL',[req.user.id]);
  res.json({ok:true});
});
export default router;
