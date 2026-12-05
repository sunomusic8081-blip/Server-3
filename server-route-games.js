import { Router } from 'express';
import { z } from 'zod';
import { query } from './server-db.js';
import { authenticate } from './server-auth-middleware.js';
const router=Router();
router.use(authenticate);
router.post('/scores',async(req,res)=>{
  const data=z.object({gameKey:z.string().min(2).max(32),score:z.number().int().min(0).max(1000000),durationMs:z.number().int().min(0).max(3600000)}).parse(req.body);
  const result=await query('INSERT INTO mf_game_scores(user_id,game_key,score,duration_ms) VALUES($1,$2,$3,$4) RETURNING *',[req.user.id,data.gameKey,data.score,data.durationMs]);
  res.status(201).json({score:result.rows[0]});
});
router.get('/leaderboard',async(req,res)=>{
  const key=z.string().min(2).max(32).parse(req.query.gameKey||'kwami-memory');
  const result=await query(`SELECT s.score,s.duration_ms,s.created_at,u.username,u.display_name,u.avatar_url FROM mf_game_scores s JOIN mf_users u ON u.id=s.user_id WHERE s.game_key=$1 ORDER BY s.score DESC,s.duration_ms ASC LIMIT 20`,[key]);
  res.json({leaderboard:result.rows});
});
export default router;
