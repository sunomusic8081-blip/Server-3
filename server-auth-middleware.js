import jwt from 'jsonwebtoken';
import { parse as parseCookie } from 'cookie';
import { config } from './server-config.js';
import { query } from './server-db.js';

export function readToken(req) {
  const cookies = parseCookie(req.headers.cookie || '');
  const bearer = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : null;
  return bearer || cookies.mf_session || null;
}

export async function authenticate(req, res, next) {
  try {
    const token = readToken(req);
    if (!token) return res.status(401).json({ error: 'Autenticação necessária.' });
    const payload = jwt.verify(token, config.jwtSecret);
    const result = await query(
      `SELECT u.id,u.username,u.email,u.miracode,u.display_name,u.bio,u.avatar_url,u.cover_url,
              u.privacy,u.role,u.selected_miraculous,u.selected_kwami,u.theme_mode
       FROM mf_sessions s JOIN mf_users u ON u.id=s.user_id
       WHERE s.jti=$1 AND s.user_id=$2 AND s.revoked_at IS NULL AND s.expires_at>NOW()`,
      [payload.jti, payload.sub]
    );
    if (!result.rowCount) return res.status(401).json({ error: 'Sessão expirada ou encerrada.' });
    req.user = result.rows[0];
    req.tokenPayload = payload;
    next();
  } catch {
    return res.status(401).json({ error: 'Sessão inválida ou expirada.' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return res.status(403).json({ error: 'Permissão insuficiente.' });
    next();
  };
}
