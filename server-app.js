import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './server-config.js';
import api from './server-routes.js';
import { errorHandler, notFound } from './server-error-middleware.js';

export function createApp() {
  const app=express();
  app.set('trust proxy',1);
  app.use(helmet({crossOriginResourcePolicy:{policy:'cross-origin'},contentSecurityPolicy:false}));
  app.use(cors({origin(origin,callback){
    if(!origin||config.corsOrigins.includes(origin)) return callback(null,true);
    const error = new Error(`Origem não autorizada pelo CORS: ${origin}`); error.statusCode = 403; return callback(error);
  },credentials:true,methods:['GET','POST','PUT','PATCH','DELETE','OPTIONS'],allowedHeaders:['Content-Type','Authorization','X-Admin-Bootstrap-Token']}));
  app.use((req,res,next)=>{
    const mutating=['POST','PUT','PATCH','DELETE'].includes(req.method);
    const origin=req.headers.origin;
    if(mutating && origin && !config.corsOrigins.includes(origin)) return res.status(403).json({error:'Origem não autorizada para esta operação.'});
    next();
  });
  app.use(express.json({limit:'2mb'}));
  app.use(express.urlencoded({extended:false,limit:'1mb'}));
  app.get('/health',async(_req,res)=>{
    try {
      const {pool}=await import('./server-db.js');
      await pool.query('SELECT 1');
      res.json({status:'ok',service:'mirafriends-server',database:'connected',timestamp:new Date().toISOString()});
    } catch(error) {
      res.status(503).json({status:'degraded',service:'mirafriends-server',database:'unavailable',message:'Conexão com PostgreSQL indisponível.'});
    }
  });
  app.use('/api/auth',rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false}));
  app.use('/api/ai',rateLimit({windowMs:60*1000,limit:12,standardHeaders:true,legacyHeaders:false}));
  app.use('/api',api);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
