import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomBytes, createHash } from 'node:crypto';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { query, withTransaction } from './server-db.js';
import { config } from './server-config.js';
import { authenticate } from './server-auth-middleware.js';

const router = Router();
const signupSchema = z.object({
  username: z.string().trim().min(3).max(32).regex(/^[a-zA-Z0-9_.]+$/),
  displayName: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128)
});
const loginSchema = z.object({ login: z.string().trim().min(3).max(255), password: z.string().min(8).max(128) });

function hash(value) { return createHash('sha256').update(value).digest('hex'); }
function setSessionCookie(res, token) {
  res.cookie('mf_session', token, {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}
async function createSession(user, res) {
  const jti = randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const token = jwt.sign({ sub: user.id, jti }, config.jwtSecret, { expiresIn: '7d' });
  await query('INSERT INTO mf_sessions(user_id,jti,expires_at) VALUES($1,$2,$3)', [user.id, jti, expiresAt]);
  setSessionCookie(res, token);
}
function publicUser(user) {
  const { password_hash, ...safe } = user;
  return safe;
}

router.post('/register', async (req, res) => {
  const data = signupSchema.parse(req.body);
  const passwordHash = await bcrypt.hash(data.password, 12);
  const idCode = () => `MF-${randomBytes(3).toString('hex').toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
  let user;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const result = await query(
        `INSERT INTO mf_users(username,email,password_hash,miracode,display_name)
         VALUES(LOWER($1),LOWER($2),$3,$4,$5)
         RETURNING id,username,email,miracode,display_name,bio,avatar_url,cover_url,privacy,role,selected_miraculous,selected_kwami,theme_mode,created_at`,
        [data.username, data.email, passwordHash, idCode(), data.displayName]
      );
      user = result.rows[0];
      break;
    } catch (error) {
      if (error.code === '23505' && attempt < 4 && String(error.constraint || '').includes('miracode')) continue;
      if (error.code === '23505') return res.status(409).json({ error: 'Este nome de usuário ou e-mail já está em uso.' });
      throw error;
    }
  }
  if (!user) return res.status(500).json({ error: 'Não foi possível gerar o MiraCode. Tente novamente.' });
  await createSession(user, res);
  res.status(201).json({ user });
});

router.post('/login', async (req, res) => {
  const data = loginSchema.parse(req.body);
  const result = await query('SELECT * FROM mf_users WHERE LOWER(username)=LOWER($1) OR LOWER(email)=LOWER($1) OR UPPER(miracode)=UPPER($1) LIMIT 1', [data.login]);
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(data.password, user.password_hash))) return res.status(401).json({ error: 'Usuário ou senha incorretos.' });
  await createSession(user, res);
  res.json({ user: publicUser(user) });
});

router.post('/logout', authenticate, async (req, res) => {
  await query('UPDATE mf_sessions SET revoked_at=NOW() WHERE jti=$1', [req.tokenPayload.jti]);
  res.clearCookie('mf_session', { httpOnly: true, secure: config.nodeEnv === 'production', sameSite: 'lax', path: '/' });
  res.json({ ok: true });
});

router.get('/me', authenticate, (req, res) => res.json({ user: req.user }));

router.post('/request-reset', async (req, res) => {
  const email = z.string().email().parse(req.body?.email).toLowerCase();
  const { host, port, user, pass, from } = config.mail;
  // Fail closed before looking up the address so missing SMTP settings do not
  // create an account-enumeration side channel.
  if (!host || !user || !pass || !from || !config.frontendUrl) {
    return res.status(503).json({ error: 'Recuperação por e-mail ainda não está configurada. Configure SMTP e FRONTEND_URL no servidor.' });
  }
  const userResult = await query('SELECT id,email FROM mf_users WHERE email=$1', [email]);
  if (!userResult.rowCount) return res.json({ ok: true, message: 'Se a conta existir, as instruções serão enviadas.' });
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = hash(rawToken);
  await query('INSERT INTO mf_password_resets(user_id,token_hash,expires_at) VALUES($1,$2,NOW()+INTERVAL \'30 minutes\')', [userResult.rows[0].id, tokenHash]);
  const transport = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } });
  const link = `${config.frontendUrl}/reset-password?token=${rawToken}`;
  await transport.sendMail({ from, to: email, subject: 'Recuperação de acesso MiraFriends', text: `Use este link em até 30 minutos para redefinir sua senha: ${link}` });
  res.json({ ok: true, message: 'Se a conta existir, as instruções serão enviadas.' });
});

router.post('/reset-password', async (req, res) => {
  const data = z.object({ token: z.string().min(32), password: z.string().min(8).max(128) }).parse(req.body);
  const result = await query('SELECT * FROM mf_password_resets WHERE token_hash=$1 AND used_at IS NULL AND expires_at>NOW()', [hash(data.token)]);
  if (!result.rowCount) return res.status(400).json({ error: 'Link inválido ou expirado.' });
  const passwordHash = await bcrypt.hash(data.password, 12);
  await withTransaction(async (client) => {
    await client.query('UPDATE mf_users SET password_hash=$1,updated_at=NOW() WHERE id=$2', [passwordHash, result.rows[0].user_id]);
    await client.query('UPDATE mf_password_resets SET used_at=NOW() WHERE id=$1', [result.rows[0].id]);
    await client.query('UPDATE mf_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL', [result.rows[0].user_id]);
  });
  res.json({ ok: true });
});

export default router;
