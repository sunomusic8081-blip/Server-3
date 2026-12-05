import { query } from './server-db.js';

let notificationIO = null;
export function setNotificationServer(io) { notificationIO = io; }

export async function notify({ userId, actorId = null, kind, title, body = '', targetType = null, targetId = null }) {
  if (!userId || userId === actorId) return null;
  const result = await query(
    `INSERT INTO mf_notifications(user_id,actor_id,kind,title,body,target_type,target_id)
     VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [userId, actorId, kind, title, body, targetType, targetId]
  );
  const notification = result.rows[0];
  notificationIO?.to(`user:${userId}`).emit('notification:new', notification);
  return notification;
}
