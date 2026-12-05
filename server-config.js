import 'dotenv/config';

const required = ['DATABASE_URL', 'JWT_SECRET'];
const missing = required.filter((key) => !process.env[key] || !process.env[key].trim());
if (missing.length) {
  throw new Error(`Configuração ausente: ${missing.join(', ')}. Defina as variáveis no Render antes de iniciar.`);
}

let databaseUrl;
try {
  databaseUrl = new URL(process.env.DATABASE_URL);
} catch {
  throw new Error('DATABASE_URL não é uma URL PostgreSQL válida. Copie a connection string real do Neon.');
}
if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol) || !databaseUrl.hostname || databaseUrl.hostname.toLowerCase() === 'base') {
  throw new Error('DATABASE_URL inválida: informe um host PostgreSQL real. O host fictício "base" não é aceito.');
}
if (process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET deve ter pelo menos 32 caracteres. Gere um segredo aleatório forte.');
}

function parseOrigin(value, variableName) {
  let url;
  try { url = new URL(value); } catch {
    throw new Error(`${variableName} contém uma origem inválida: ${value}`);
  }
  if (!['https:', 'http:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`${variableName} deve conter somente a origem (protocolo + domínio + porta), sem caminho, credenciais ou query: ${value}`);
  }
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
    throw new Error(`${variableName}: origens de produção devem usar HTTPS.`);
  }
  return url.origin;
}

const csv = (value) => (value || '').split(',').map((item) => item.trim()).filter(Boolean);
const rawOrigins = [...csv(process.env.CORS_ORIGINS), ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL.trim()] : [])];
const origins = [...new Set(rawOrigins.map((value) => parseOrigin(value, 'CORS_ORIGINS/FRONTEND_URL')))];
if (process.env.NODE_ENV === 'production' && origins.length === 0) {
  throw new Error('Configure CORS_ORIGINS ou FRONTEND_URL com a origem HTTPS pública do frontend.');
}

const port = Number(process.env.PORT || 10000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT deve ser um número inteiro entre 1 e 65535.');
const maxUploadMb = Number(process.env.MAX_UPLOAD_MB || 12);
if (!Number.isInteger(maxUploadMb) || maxUploadMb < 1 || maxUploadMb > 25) throw new Error('MAX_UPLOAD_MB deve ser um número inteiro entre 1 e 25.');
const mailPort = Number(process.env.MAIL_PORT || 587);
if (!Number.isInteger(mailPort) || mailPort < 1 || mailPort > 65535) throw new Error('MAIL_PORT deve ser um número inteiro entre 1 e 65535.');

let frontendUrl = '';
if (process.env.FRONTEND_URL) frontendUrl = parseOrigin(process.env.FRONTEND_URL.trim(), 'FRONTEND_URL');

export const config = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  port,
  databaseUrl: process.env.DATABASE_URL,
  databaseSsl: process.env.DATABASE_SSL !== 'false',
  jwtSecret: process.env.JWT_SECRET,
  corsOrigins: origins.length ? origins : ['http://localhost:5173', 'http://localhost:4173'],
  frontendUrl,
  adminBootstrapToken: process.env.ADMIN_BOOTSTRAP_TOKEN || '',
  ai: (() => {
    const shared = {
      provider: (process.env.MF_AI_PROVIDER || 'openai-compatible').trim().toLowerCase(),
      endpoint: (process.env.MF_AI_ENDPOINT || process.env.KWAMI_AI_ENDPOINT || '').trim(),
      model: (process.env.MF_AI_MODEL || process.env.KWAMI_AI_MODEL || '').trim(),
      token: (process.env.MF_AI_ACCESS_TOKEN || process.env.KWAMI_AI_ACCESS_TOKEN || '').trim()
    };
    const profile = (prefix) => ({
      provider: shared.provider,
      endpoint: (process.env[`${prefix}_ENDPOINT`] || shared.endpoint).trim(),
      model: (process.env[`${prefix}_MODEL`] || shared.model).trim(),
      token: (process.env[`${prefix}_ACCESS_TOKEN`] || shared.token).trim()
    });
    const kwami = profile('KWAMI_AI');
    const mirax = profile('MIRAX_AI');
    for (const [name, value] of [['MF_AI_ENDPOINT', shared.endpoint], ['KWAMI_AI_ENDPOINT', kwami.endpoint], ['MIRAX_AI_ENDPOINT', mirax.endpoint]]) {
      if (!value) continue;
      let parsed;
      try { parsed = new URL(value); } catch { throw new Error(`${name} precisa ser uma URL completa do endpoint de Chat Completions.`); }
      if (!['https:', 'http:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
        throw new Error(`${name} contém uma URL inválida.`);
      }
      if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
        throw new Error(`${name} deve usar HTTPS em produção.`);
      }
    }
    if (shared.provider !== 'openai-compatible') {
      throw new Error('MF_AI_PROVIDER atualmente aceita somente openai-compatible. Use um endpoint compatível com Chat Completions.');
    }
    const timeoutMs = Number(process.env.MF_AI_TIMEOUT_MS || 45000);
    const maxTokens = Number(process.env.MF_AI_MAX_TOKENS || 900);
    const temperature = Number(process.env.MF_AI_TEMPERATURE || 0.7);
    if (!Number.isInteger(timeoutMs) || timeoutMs < 5000 || timeoutMs > 120000) throw new Error('MF_AI_TIMEOUT_MS deve ficar entre 5000 e 120000.');
    if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 8192) throw new Error('MF_AI_MAX_TOKENS deve ficar entre 1 e 8192.');
    if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) throw new Error('MF_AI_TEMPERATURE deve ficar entre 0 e 2.');
    return Object.freeze({ provider: shared.provider, shared, kwami, mirax, timeoutMs, maxTokens, temperature });
  })(),
  uploadDir: process.env.UPLOAD_DIR || './uploads',
  maxUploadMb,
  mail: {
    host: process.env.MAIL_HOST || '',
    port: mailPort,
    user: process.env.MAIL_USER || '',
    pass: process.env.MAIL_PASS || '',
    from: process.env.MAIL_FROM || process.env.MAIL_USER || ''
  }
});
