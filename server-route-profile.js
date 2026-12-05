import { Router } from 'express';
import { z } from 'zod';
import { query } from './server-db.js';
import { authenticate } from './server-auth-middleware.js';

const router = Router();
const mediaUrlSchema = z.string().max(2000).refine((value) => /^https?:\/\//i.test(value) || /^\/api\/uploads\/[0-9a-f-]{36}\/content$/i.test(value), 'URL de mídia inválida.');
router.use(authenticate);

router.get('/', async (req, res) => res.json({ profile: req.user }));
router.patch('/', async (req, res) => {
  const data = z.object({
    display_name: z.string().trim().min(2).max(80).optional(),
    bio: z.string().max(500).optional(),
    avatar_url: mediaUrlSchema.nullable().optional(),
    cover_url: mediaUrlSchema.nullable().optional(),
    privacy: z.enum(['public','private']).optional(),
    selected_miraculous: z.string().max(40).nullable().optional(),
    selected_kwami: z.string().max(40).nullable().optional(),
    theme_mode: z.enum(['dark','light','system']).optional()
  }).strict().parse(req.body);
  const fields = Object.entries(data);
  if (!fields.length) return res.status(400).json({ error: 'Nenhuma alteração enviada.' });
  const setters = fields.map(([key], index) => `${key}=$${index+2}`);
  const values = fields.map(([, value]) => value);
  const result = await query(`UPDATE mf_users SET ${setters.join(',')},updated_at=NOW() WHERE id=$1 RETURNING id,username,email,miracode,display_name,bio,avatar_url,cover_url,privacy,role,selected_miraculous,selected_kwami,theme_mode`, [req.user.id,...values]);
  res.json({ user: result.rows[0] });
});

export default router;
