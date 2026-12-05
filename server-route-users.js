import { Router } from 'express';
import { z } from 'zod';
import { query } from './server-db.js';
import { authenticate } from './server-auth-middleware.js';
import { notify } from './server-notification-service.js';

const router = Router();
router.use(authenticate);

router.get('/search', async (req, res) => {
  const term = String(req.query.q || '').trim().replace(/^@/, '');
  if (term.length < 2) return res.json({ users: [] });
  const result = await query(
    `SELECT u.id,u.username,u.display_name,u.miracode,u.avatar_url,u.bio,u.privacy,u.selected_kwami,
      EXISTS(SELECT 1 FROM mf_friendships f WHERE ((f.requester_id=$1 AND f.addressee_id=u.id) OR (f.requester_id=u.id AND f.addressee_id=$1)) AND f.status='accepted') AS is_friend
     FROM mf_users u
     WHERE u.id<>$1 AND (UPPER(u.miracode)=UPPER($2) OR LOWER(u.username) LIKE LOWER($3) OR LOWER(u.display_name) LIKE LOWER($3))
       AND NOT EXISTS(SELECT 1 FROM mf_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=$1))
     ORDER BY CASE WHEN UPPER(u.miracode)=UPPER($2) THEN 0 ELSE 1 END, u.username LIMIT 20`,
    [req.user.id, term, `%${term}%`]
  );
  res.json({ users: result.rows });
});


router.post('/friend-requests', async (req, res) => {
  const { userId } = z.object({ userId: z.string().uuid() }).parse(req.body);
  if (userId === req.user.id) return res.status(400).json({ error: 'Não é possível adicionar a própria conta.' });
  const blocked = await query('SELECT 1 FROM mf_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)', [req.user.id, userId]);
  if (blocked.rowCount) return res.status(403).json({ error: 'Esta interação não está disponível.' });
  const existing = await query('SELECT * FROM mf_friendships WHERE requester_id=$1 AND addressee_id=$2',[req.user.id,userId]);
  if(existing.rows[0]?.status==='accepted') return res.status(409).json({error:'Vocês já são amigos.'});
  const result = await query(
    `INSERT INTO mf_friendships(requester_id,addressee_id,status) VALUES($1,$2,'pending')
     ON CONFLICT(requester_id,addressee_id) DO UPDATE SET status='pending',updated_at=NOW() RETURNING *`, [req.user.id, userId]
  );
  await notify({ userId, actorId: req.user.id, kind: 'friend_request', title: 'Nova solicitação de amizade', body: `${req.user.display_name} enviou uma solicitação.`, targetType: 'user', targetId: req.user.id });
  res.status(201).json({ request: result.rows[0] });
});

router.get('/friend-requests/incoming', async (req, res) => {
  const result = await query(`SELECT f.*,u.username,u.display_name,u.avatar_url,u.miracode FROM mf_friendships f JOIN mf_users u ON u.id=f.requester_id WHERE f.addressee_id=$1 AND f.status='pending' ORDER BY f.created_at DESC`, [req.user.id]);
  res.json({ requests: result.rows });
});

router.post('/friend-requests/:id/accept', async (req, res) => {
  const result = await query(`UPDATE mf_friendships SET status='accepted',updated_at=NOW() WHERE id=$1 AND addressee_id=$2 AND status='pending' RETURNING requester_id`, [req.params.id, req.user.id]);
  if (!result.rowCount) return res.status(404).json({ error: 'Solicitação não encontrada.' });
  await notify({ userId: result.rows[0].requester_id, actorId: req.user.id, kind: 'friend_accepted', title: 'Solicitação aceita', body: `${req.user.display_name} aceitou sua solicitação.`, targetType: 'user', targetId: req.user.id });
  res.json({ ok: true });
});

router.get('/friends', async (req, res) => {
  const result = await query(
    `SELECT u.id,u.username,u.display_name,u.miracode,u.avatar_url,u.selected_kwami
     FROM mf_friendships f JOIN mf_users u ON u.id=CASE WHEN f.requester_id=$1 THEN f.addressee_id ELSE f.requester_id END
     WHERE (f.requester_id=$1 OR f.addressee_id=$1) AND f.status='accepted' ORDER BY u.display_name`, [req.user.id]
  );
  res.json({ friends: result.rows });
});

router.post('/blocks', async (req, res) => {
  const { userId } = z.object({ userId: z.string().uuid() }).parse(req.body);
  await query('INSERT INTO mf_blocks(blocker_id,blocked_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [req.user.id, userId]);
  await query('DELETE FROM mf_friendships WHERE (requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1)', [req.user.id, userId]);
  res.json({ ok: true });
});

router.post('/reports', async (req, res) => {
  const data = z.object({ targetType: z.enum(['user','post','story','message','module']), targetId: z.string().uuid(), reason: z.string().min(3).max(80), details: z.string().max(1500).default('') }).parse(req.body);
  const result = await query('INSERT INTO mf_reports(reporter_id,target_type,target_id,reason,details) VALUES($1,$2,$3,$4,$5) RETURNING id', [req.user.id, data.targetType, data.targetId, data.reason, data.details]);
  res.status(201).json({ reportId: result.rows[0].id });
});

router.get('/:id', async (req, res) => {
  const result = await query(
    `SELECT id,username,display_name,miracode,bio,avatar_url,cover_url,privacy,selected_miraculous,selected_kwami,created_at
     FROM mf_users WHERE id=$1`, [req.params.id]
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Perfil não encontrado.' });
  const profile = result.rows[0];
  if (profile.id !== req.user.id) {
    const blocked = await query('SELECT 1 FROM mf_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)', [req.user.id, profile.id]);
    if (blocked.rowCount) return res.status(404).json({ error: 'Perfil não encontrado.' });
    if (profile.privacy === 'private') {
      const friend = await query(`SELECT 1 FROM mf_friendships WHERE status='accepted' AND ((requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1))`, [req.user.id, profile.id]);
      if (!friend.rowCount) return res.status(403).json({ error: 'Este perfil é privado.' });
    }
  }
  const stats = await query(
    `SELECT (SELECT COUNT(*) FROM mf_posts WHERE author_id=$1)::int AS posts,
            (SELECT COUNT(*) FROM mf_friendships WHERE status='accepted' AND (requester_id=$1 OR addressee_id=$1))::int AS friends`, [profile.id]
  );
  res.json({ profile: { ...profile, ...stats.rows[0] } });
});


export default router;
