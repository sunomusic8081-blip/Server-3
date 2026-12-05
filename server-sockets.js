import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { parse as parseCookie } from 'cookie';
import { config } from './server-config.js';
import { query } from './server-db.js';

export function attachSocketServer(httpServer) {
  const io=new Server(httpServer,{cors:{origin:config.corsOrigins,credentials:true,methods:['GET','POST']},transports:['websocket','polling']});
  io.use(async(socket,next)=>{
    try {
      const cookies=parseCookie(socket.handshake.headers.cookie||'');
      const token=socket.handshake.auth?.token||cookies.mf_session;
      if(!token) return next(new Error('Autenticação necessária.'));
      const payload=jwt.verify(token,config.jwtSecret);
      const session=await query('SELECT user_id FROM mf_sessions WHERE jti=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>NOW()',[payload.jti,payload.sub]);
      if(!session.rowCount) return next(new Error('Sessão inválida.'));
      socket.userId=payload.sub;
      next();
    } catch { next(new Error('Sessão inválida.')); }
  });
  io.on('connection',async(socket)=>{
    const room=`user:${socket.userId}`;
    const alreadyOnline=(await io.in(room).fetchSockets()).length>0;
    socket.join(room);
    if(!alreadyOnline) socket.broadcast.emit('presence:online',{userId:socket.userId});
    socket.on('conversation:join',async({conversationId}={})=>{
      if(typeof conversationId!=='string') return;
      const member=await query('SELECT 1 FROM mf_conversation_members WHERE conversation_id=$1 AND user_id=$2',[conversationId,socket.userId]).catch(()=>({rowCount:0}));
      if(member.rowCount) socket.join(`conversation:${conversationId}`);
    });
    socket.on('typing',async({conversationId,active}={})=>{
      if(typeof conversationId!=='string') return;
      const member=await query('SELECT 1 FROM mf_conversation_members WHERE conversation_id=$1 AND user_id=$2',[conversationId,socket.userId]).catch(()=>({rowCount:0}));
      if(member.rowCount) socket.to(`conversation:${conversationId}`).emit('typing',{conversationId,userId:socket.userId,active:Boolean(active)});
    });
    socket.on('call:signal',async({callId,signal}={})=>{
      if(typeof callId!=='string'||!signal||typeof signal!=='object') return;
      const call=await query("SELECT caller_id,callee_id FROM mf_calls WHERE id=$1 AND status='accepted' AND (caller_id=$2 OR callee_id=$2)",[callId,socket.userId]).catch(()=>({rows:[]}));
      if(!call.rows.length) return;
      const recipient=call.rows[0].caller_id===socket.userId?call.rows[0].callee_id:call.rows[0].caller_id;
      io.to(`user:${recipient}`).emit('call:signal',{callId,from:socket.userId,signal});
    });
    socket.on('disconnect',async()=>{
      const remaining=await io.in(room).fetchSockets().catch(()=>[]);
      if(remaining.length===0) socket.broadcast.emit('presence:offline',{userId:socket.userId});
    });
  });
  return io;
}
