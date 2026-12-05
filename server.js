import http from 'node:http';
import { config } from './server-config.js';
import { pool } from './server-db.js';
import { runMigrations } from './server-migrate.js';
import { createApp } from './server-app.js';
import { attachSocketServer } from './server-sockets.js';
import { setNotificationServer } from './server-notification-service.js';

async function start() {
  let client;
  try {
    client=await pool.connect();
    await client.query('SELECT 1');
    client.release(); client=null;
    await runMigrations();
    const app=createApp();
    const server=http.createServer(app);
    const io=attachSocketServer(server);
    setNotificationServer(io);
    app.set('io',io);
    server.listen(config.port,'0.0.0.0',()=>console.log(`[server] MiraFriends API ouvindo na porta ${config.port} (${config.nodeEnv})`));
    const shutdown=async(signal)=>{
      console.log(`[server] recebendo ${signal}; encerrando conexões.`);
      server.close(async()=>{await io.close();await pool.end();process.exit(0);});
      setTimeout(()=>process.exit(1),10000).unref();
    };
    process.on('SIGTERM',()=>shutdown('SIGTERM'));
    process.on('SIGINT',()=>shutdown('SIGINT'));
  } catch(error) {
    client?.release();
    console.error('[startup] Inicialização interrompida:',error.message);
    await pool.end().catch(()=>{});
    process.exit(1);
  }
}
start();
