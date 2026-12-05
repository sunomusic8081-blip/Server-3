import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from './server-db.js';
import { authenticate } from './server-auth-middleware.js';
import { notify } from './server-notification-service.js';

const router = Router();
router.use(authenticate);
const allowed = new Set(['universes','theatre','clans','museum','legacy']);
const validateModule = (module) => allowed.has(module);

router.get('/:module', async (req,res)=>{
  const {module}=req.params;
  if(!validateModule(module)) return res.status(404).json({error:'Área não encontrada.'});
  const limit=Math.min(Math.max(Number(req.query.limit||30),1),80);
  const result=await query(
    `SELECT r.*,u.username AS owner_username,u.display_name AS owner_name,u.avatar_url AS owner_avatar,
      (SELECT member_role FROM mf_module_members m WHERE m.record_id=r.id AND m.user_id=$2 AND m.membership_status='active') AS my_role,
      (SELECT COUNT(*)::int FROM mf_module_members m WHERE m.record_id=r.id AND m.membership_status='active') AS members_count
     FROM mf_module_records r JOIN mf_users u ON u.id=r.owner_id
     WHERE r.module=$1 AND (r.visibility='public' OR r.owner_id=$2 OR EXISTS(SELECT 1 FROM mf_module_members m WHERE m.record_id=r.id AND m.user_id=$2 AND m.membership_status='active'))
     ORDER BY r.updated_at DESC LIMIT $3`,[module,req.user.id,limit]
  );
  res.json({records:result.rows});
});

router.post('/:module', async (req,res)=>{
  const {module}=req.params;
  if(!validateModule(module)) return res.status(404).json({error:'Área não encontrada.'});
  const data=z.object({title:z.string().trim().min(2).max(160),description:z.string().max(8000).default(''),visibility:z.enum(['public','private','unlisted']).default('public'),data:z.record(z.unknown()).default({})}).parse(req.body);
  const record=await withTransaction(async(client)=>{
    const inserted=await client.query('INSERT INTO mf_module_records(module,owner_id,title,description,visibility,data) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[module,req.user.id,data.title,data.description,data.visibility,data.data]);
    await client.query('INSERT INTO mf_module_members(record_id,user_id,member_role,membership_status) VALUES($1,$2,\'owner\',\'active\')',[inserted.rows[0].id,req.user.id]);
    return inserted.rows[0];
  });
  res.status(201).json({record});
});

router.get('/:module/:id', async (req,res)=>{
  if(!validateModule(req.params.module)) return res.status(404).json({error:'Área não encontrada.'});
  const result=await query(
    `SELECT r.*,u.username AS owner_username,u.display_name AS owner_name,
       EXISTS(SELECT 1 FROM mf_module_members m WHERE m.record_id=r.id AND m.user_id=$2 AND m.membership_status='active') AS is_member
     FROM mf_module_records r JOIN mf_users u ON u.id=r.owner_id WHERE r.id=$1 AND r.module=$3`,[req.params.id,req.user.id,req.params.module]
  );
  if(!result.rowCount) return res.status(404).json({error:'Conteúdo não encontrado.'});
  const record=result.rows[0];
  if(record.visibility==='private' && record.owner_id!==req.user.id && !record.is_member) return res.status(403).json({error:'Conteúdo privado.'});
  res.json({record});
});

router.post('/:module/:id/join', async (req,res)=>{
  if(!validateModule(req.params.module)) return res.status(404).json({error:'Área não encontrada.'});
  const result=await query('SELECT * FROM mf_module_records WHERE id=$1 AND module=$2',[req.params.id,req.params.module]);
  if(!result.rowCount) return res.status(404).json({error:'Conteúdo não encontrado.'});
  const record=result.rows[0];
  if(record.owner_id===req.user.id) return res.json({ok:true,role:'owner'});
  if(record.visibility==='private') return res.status(403).json({error:'Este espaço exige convite do responsável.'});
  await query('INSERT INTO mf_module_members(record_id,user_id,member_role,membership_status) VALUES($1,$2,\'member\',\'active\') ON CONFLICT(record_id,user_id) DO UPDATE SET membership_status=\'active\'', [record.id,req.user.id]);
  await notify({userId:record.owner_id,actorId:req.user.id,kind:'module_join',title:'Novo participante',body:`${req.user.display_name} entrou em ${record.title}.`,targetType:req.params.module,targetId:record.id});
  res.json({ok:true,role:'member'});
});


router.get('/:module/:id/members',async(req,res)=>{
  if(!validateModule(req.params.module))return res.status(404).json({error:'Área não encontrada.'});
  const record=await query('SELECT visibility,owner_id FROM mf_module_records WHERE id=$1 AND module=$2',[req.params.id,req.params.module]);
  if(!record.rowCount)return res.status(404).json({error:'Conteúdo não encontrado.'});
  const me=await query("SELECT 1 FROM mf_module_members WHERE record_id=$1 AND user_id=$2 AND membership_status='active'",[req.params.id,req.user.id]);
  if(record.rows[0].visibility==='private'&&record.rows[0].owner_id!==req.user.id&&!me.rowCount)return res.status(403).json({error:'Lista de participantes privada.'});
  const members=await query("SELECT u.id,u.username,u.display_name,u.avatar_url,m.member_role,m.joined_at FROM mf_module_members m JOIN mf_users u ON u.id=m.user_id WHERE m.record_id=$1 AND m.membership_status='active' ORDER BY m.member_role,u.display_name",[req.params.id]);
  res.json({members:members.rows});
});
router.post('/:module/:id/invite',async(req,res)=>{
  if(!validateModule(req.params.module))return res.status(404).json({error:'Área não encontrada.'});
  const {userId}=z.object({userId:z.string().uuid()}).parse(req.body);
  const role=await query("SELECT member_role FROM mf_module_members WHERE record_id=$1 AND user_id=$2 AND membership_status='active'",[req.params.id,req.user.id]);
  if(!role.rowCount||!['owner','admin'].includes(role.rows[0].member_role))return res.status(403).json({error:'Somente o criador ou um administrador pode convidar participantes.'});
  const record=await query('SELECT title FROM mf_module_records WHERE id=$1 AND module=$2',[req.params.id,req.params.module]);
  if(!record.rowCount)return res.status(404).json({error:'Conteúdo não encontrado.'});
  await query("INSERT INTO mf_module_members(record_id,user_id,member_role,membership_status) VALUES($1,$2,'member','active') ON CONFLICT(record_id,user_id) DO UPDATE SET membership_status='active'",[req.params.id,userId]);
  await notify({userId,actorId:req.user.id,kind:'module_invite',title:'Convite para espaço',body:`${req.user.display_name} convidou você para ${record.rows[0].title}.`,targetType:req.params.module,targetId:req.params.id});
  res.json({ok:true});
});

router.patch('/:module/:id', async (req,res)=>{
  if(!validateModule(req.params.module)) return res.status(404).json({error:'Área não encontrada.'});
  const data=z.object({title:z.string().trim().min(2).max(160).optional(),description:z.string().max(8000).optional(),visibility:z.enum(['public','private','unlisted']).optional(),data:z.record(z.unknown()).optional()}).strict().parse(req.body);
  const member=await query('SELECT member_role FROM mf_module_members WHERE record_id=$1 AND user_id=$2 AND membership_status=\'active\'', [req.params.id,req.user.id]);
  if(!member.rowCount || !['owner','admin'].includes(member.rows[0].member_role)) return res.status(403).json({error:'Somente o criador ou um administrador pode alterar este conteúdo.'});
  const keys=Object.keys(data);
  if(!keys.length) return res.status(400).json({error:'Nenhuma alteração enviada.'});
  const mapping={title:'title',description:'description',visibility:'visibility',data:'data'};
  const setters=keys.map((key,i)=>`${mapping[key]}=$${i+2}`);
  const result=await query(`UPDATE mf_module_records SET ${setters.join(',')},updated_at=NOW() WHERE id=$1 AND module=$${keys.length+2} RETURNING *`,[req.params.id,...keys.map(k=>data[k]),req.params.module]);
  res.json({record:result.rows[0]});
});

router.post('/legacy/:id/confirm-transfer', async (req,res)=>{
  const result=await query("SELECT * FROM mf_module_records WHERE id=$1 AND module='legacy'",[req.params.id]);
  if(!result.rowCount) return res.status(404).json({error:'Registro de legado não encontrado.'});
  const record=result.rows[0];
  if(record.data?.toUserId!==req.user.id || record.data?.status!=='pending') return res.status(403).json({error:'Somente o portador destinatário pode confirmar esta transferência pendente.'});
  await query("UPDATE mf_module_records SET data=jsonb_set(data,'{status}','\"confirmed\"'::jsonb),updated_at=NOW() WHERE id=$1",[record.id]);
  await notify({userId:record.owner_id,actorId:req.user.id,kind:'legacy_transfer',title:'Transferência confirmada',body:`${req.user.display_name} confirmou a sucessão de ${record.title}.`,targetType:'legacy',targetId:record.id});
  res.json({ok:true,status:'confirmed'});
});

router.delete('/:module/:id', async (req,res)=>{
  if(!validateModule(req.params.module)) return res.status(404).json({error:'Área não encontrada.'});
  const result=await query('DELETE FROM mf_module_records WHERE id=$1 AND module=$2 AND owner_id=$3 RETURNING id',[req.params.id,req.params.module,req.user.id]);
  if(!result.rowCount) return res.status(404).json({error:'Conteúdo não encontrado ou você não é o criador.'});
  res.json({ok:true});
});

export default router;
