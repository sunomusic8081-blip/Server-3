import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const files = fs.readdirSync(process.cwd()).filter((name) =>
  name.startsWith('server-') && name.endsWith('.js') || name === 'server.js'
);
let failed = false;
for (const file of files.sort()) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    failed = true;
    process.stderr.write(`\n[ERRO] ${file}\n${result.stderr || result.stdout}`);
  }
}
if (failed) process.exit(1);
console.log(`Sintaxe JavaScript válida: ${files.length} arquivos verificados.`);
