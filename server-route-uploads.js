import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from './server-config.js';
import { authenticate } from './server-auth-middleware.js';
import { query } from './server-db.js';

const router = Router();
router.use(authenticate);
const uploadRoot = path.resolve(config.uploadDir);
fs.mkdirSync(uploadRoot, { recursive: true });
const allowed = new Set(['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','audio/mpeg','audio/wav','audio/webm']);
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadRoot),
  filename: (_req, file, cb) => cb(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g,'')}`)
});
const upload = multer({
  storage,
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => allowed.has(file.mimetype) ? cb(null, true) : cb(new Error('Formato de arquivo não permitido.'))
});

router.post('/', upload.single('file'), async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'Envie um arquivo no campo file.' });
  const id = randomUUID();
  const url = `/api/uploads/${id}/content`;
  try {
    const result = await query(
      'INSERT INTO mf_uploads(id,owner_id,file_name,storage_key,mime_type,byte_size,url) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,url,mime_type,byte_size',
      [id, req.user.id, req.file.originalname.slice(0, 500), req.file.filename, req.file.mimetype, req.file.size, url]
    );
    res.status(201).json({ file: result.rows[0] });
  } catch (error) {
    await fs.promises.unlink(path.join(uploadRoot, req.file.filename)).catch(() => {});
    next(error);
  }
});

// Media is streamed only after checking the viewer against the post, Story,
// profile or conversation that references it. Files are not exposed publicly.
router.get('/:id/content', async (req, res, next) => {
  try {
    const result = await query(`
      SELECT f.storage_key, f.mime_type,
        (
          f.owner_id = $2
          OR EXISTS (
            SELECT 1 FROM mf_users p
            WHERE (p.avatar_url=f.url OR p.cover_url=f.url)
              AND (p.id=$2 OR p.privacy='public' OR EXISTS (
                SELECT 1 FROM mf_friendships fr WHERE fr.status='accepted'
                  AND ((fr.requester_id=$2 AND fr.addressee_id=p.id) OR (fr.requester_id=p.id AND fr.addressee_id=$2))
              )) AND NOT EXISTS (SELECT 1 FROM mf_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=p.id) OR (b.blocker_id=p.id AND b.blocked_id=$2))
          )
          OR EXISTS (
            SELECT 1 FROM mf_posts p JOIN mf_users author ON author.id=p.author_id
            WHERE p.media_url=f.url AND (
              p.author_id=$2
              OR (p.visibility='public' AND author.privacy='public')
              OR (p.visibility<>'private' AND (p.visibility='friends' OR author.privacy='private') AND EXISTS (
                SELECT 1 FROM mf_friendships fr WHERE fr.status='accepted'
                  AND ((fr.requester_id=$2 AND fr.addressee_id=p.author_id) OR (fr.requester_id=p.author_id AND fr.addressee_id=$2))
              ))
            ) AND NOT EXISTS (SELECT 1 FROM mf_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=p.author_id) OR (b.blocker_id=p.author_id AND b.blocked_id=$2))
          )
          OR EXISTS (
            SELECT 1 FROM mf_stories s JOIN mf_users author ON author.id=s.author_id
            WHERE s.media_url=f.url AND s.expires_at>NOW() AND (
              s.author_id=$2
              OR (s.visibility='public' AND author.privacy='public')
              OR (s.visibility<>'private' AND (s.visibility='friends' OR author.privacy='private') AND EXISTS (
                SELECT 1 FROM mf_friendships fr WHERE fr.status='accepted'
                  AND ((fr.requester_id=$2 AND fr.addressee_id=s.author_id) OR (fr.requester_id=s.author_id AND fr.addressee_id=$2))
              ))
            ) AND NOT EXISTS (SELECT 1 FROM mf_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=s.author_id) OR (b.blocker_id=s.author_id AND b.blocked_id=$2))
          )
          OR EXISTS (
            SELECT 1 FROM mf_messages m JOIN mf_conversation_members cm ON cm.conversation_id=m.conversation_id
            WHERE m.media_url=f.url AND cm.user_id=$2
          )
        ) AS can_access
      FROM mf_uploads f WHERE f.id=$1
    `, [req.params.id, req.user.id]);
    if (!result.rowCount || !result.rows[0].can_access || !result.rows[0].storage_key) {
      return res.status(404).json({ error: 'Arquivo não encontrado ou você não tem permissão para visualizá-lo.' });
    }
    const key = path.basename(result.rows[0].storage_key);
    const filePath = path.resolve(uploadRoot, key);
    if (!filePath.startsWith(`${uploadRoot}${path.sep}`) || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Arquivo não está disponível no armazenamento.' });
    }
    res.setHeader('Content-Type', result.rows[0].mime_type);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(filePath).on('error', next).pipe(res);
  } catch (error) { next(error); }
});

export default router;
