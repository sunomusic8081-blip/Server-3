import { Router } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { query, withTransaction } from './server-db.js';
import { authenticate, requireRole } from './server-auth-middleware.js';
import { config } from './server-config.js';
const router=Router();

router.post('/bootstrap',async(req,res)=>{
  const supplied=String(req.headers['x-admin-bootstrap-token']||'');
  if(!config.adminBootstrapToken) return res.status(503).json({error:'ADMIN_BOOTSTRAP_TOKEN não está configurado. Defina-o no Render para executar o bootstrap.'});
  const a=Buffer.from(supplied); const b=Buffer.from(config.adminBootstrapToken);
  if(a.length!==b.length||!timingSafeEqual(a,b)) return res.status(403).json({error:'Token de bootstrap inválido.'});
  const {userId}=z.object({userId:z.string().uuid()}).parse(req.body);
  const promoted=await withTransaction(async(client)=>{
    await client.query("SELECT pg_advisory_xact_lock(hashtext('mirafriends_admin_bootstrap'))");
    const count=await client.query("SELECT COUNT(*)::int AS total FROM mf_users WHERE role='admin'");
    if(count.rows[0].total>0) { const error=new Error('O bootstrap já foi utilizado.');error.statusCode=409;throw error; }
    const result=await client.query("UPDATE mf_users SET role='admin',updated_at=NOW() WHERE id=$1 RETURNING id,username,miracode,role",[userId]);
    if(!result.rowCount) { const error=new Error('Conta de usuário não encontrada.');error.statusCode=404;throw error; }
    await client.query("INSERT INTO mf_admin_audit(admin_id,action,target_type,target_id,details) VALUES($1,'bootstrap_admin','user',$1,'{}'::jsonb)",[userId]);
    return result.rows[0];
  });
  res.json({ok:true,admin:promoted,message:'Primeira conta administrativa configurada. Remova ou rotacione ADMIN_BOOTSTRAP_TOKEN no Render.'});
});

router.use(authenticate,requireRole('admin','moderator'));
router.get('/stats',async(req,res)=>{
  const result=await query(`SELECT
    (SELECT COUNT(*)::int FROM mf_users) AS users,
    (SELECT COUNT(*)::int FROM mf_posts) AS posts,
    (SELECT COUNT(*)::int FROM mf_stories WHERE expires_at>NOW()) AS active_stories,
    (SELECT COUNT(*)::int FROM mf_conversations) AS conversations,
    (SELECT COUNT(*)::int FROM mf_module_records) AS special_records,
    (SELECT COUNT(*)::int FROM mf_reports WHERE status='open') AS open_reports`);
  res.json({stats:result.rows[0]});
});
router.get('/users',async(req,res)=>{
  const q=String(req.query.q||'').trim();
  const result=await query(`SELECT id,username,email,miracode,display_name,role,privacy,created_at FROM mf_users WHERE ($1='' OR username ILIKE $2 OR email ILIKE $2 OR miracode ILIKE $2) ORDER BY created_at DESC LIMIT 100`,[q,`%${q}%`]);
  res.json({users:result.rows});
});
router.patch('/users/:id/role',requireRole('admin'),async(req,res)=>{
  const role=z.enum(['user','moderator','admin']).parse(req.body?.role);
  if(req.params.id===req.user.id&&role!=='admin') return res.status(400).json({error:'Você não pode remover sua própria permissão administrativa por esta rota.'});
  const result=await query('UPDATE mf_users SET role=$1,updated_at=NOW() WHERE id=$2 RETURNING id,username,role',[role,req.params.id]);
  if(!result.rowCount) return res.status(404).json({error:'Usuário não encontrado.'});
  await query('INSERT INTO mf_admin_audit(admin_id,action,target_type,target_id,details) VALUES($1,$2,\'user\',$3,$4)',[req.user.id,'change_role',req.params.id,{role}]);
  res.json({user:result.rows[0]});
});
router.get('/reports',async(req,res)=>{
  const result=await query(`SELECT r.*,u.username AS reporter_username,u.display_name AS reporter_name FROM mf_reports r JOIN mf_users u ON u.id=r.reporter_id ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'reviewing' THEN 1 ELSE 2 END,r.created_at DESC LIMIT 150`);
  res.json({reports:result.rows});
});
router.patch('/reports/:id',async(req,res)=>{
  const status=z.enum(['reviewing','resolved','dismissed']).parse(req.body?.status);
  const result=await query('UPDATE mf_reports SET status=$1,reviewed_by=$2,reviewed_at=NOW() WHERE id=$3 RETURNING *',[status,req.user.id,req.params.id]);
  if(!result.rowCount) return res.status(404).json({error:'Denúncia não encontrada.'});
  await query('INSERT INTO mf_admin_audit(admin_id,action,target_type,target_id,details) VALUES($1,$2,\'report\',$3,$4)',[req.user.id,'review_report',req.params.id,{status}]);
  res.json({report:result.rows[0]});
});
router.delete('/posts/:id',async(req,res)=>{
  const result=await query('DELETE FROM mf_posts WHERE id=$1 RETURNING id',[req.params.id]);
  if(!result.rowCount) return res.status(404).json({error:'Publicação não encontrada.'});
  await query('INSERT INTO mf_admin_audit(admin_id,action,target_type,target_id) VALUES($1,\'remove_post\',\'post\',$2)',[req.user.id,req.params.id]);
  res.json({ok:true});
});
router.get('/audit',async(req,res)=>{
  const result=await query('SELECT a.*,u.username AS admin_username FROM mf_admin_audit a JOIN mf_users u ON u.id=a.admin_id ORDER BY a.created_at DESC LIMIT 100');
  res.json({entries:result.rows});
});
export default router;
