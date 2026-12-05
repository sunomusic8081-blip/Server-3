import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, withTransaction } from './server-db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = here; // As migrações SQL ficam diretamente na raiz do ZIP.

export async function runMigrations() {
  const files = (await fs.readdir(migrationsDir)).filter((file) => /^\d+.*\.sql$/.test(file)).sort();
  await pool.query('CREATE TABLE IF NOT EXISTS mf_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
  for (const file of files) {
    const exists = await pool.query('SELECT 1 FROM mf_migrations WHERE version=$1', [file]);
    if (exists.rowCount) continue;
    const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query('INSERT INTO mf_migrations(version) VALUES($1) ON CONFLICT DO NOTHING', [file]);
    });
    console.log(`[migration] aplicada: ${file}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMigrations().then(() => pool.end()).catch(async (error) => {
    console.error('[migration] Falha controlada:', error.message);
    await pool.end();
    process.exitCode = 1;
  });
}
