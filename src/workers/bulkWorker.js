import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import SessionManager from '../services/sessionManager.js';

const connection = new IORedis(process.env.REDIS_URL || process.env.REDIS || 'redis://127.0.0.1:6379');

export const bulkWorker = new Worker('bulk-messages', async (job) => {
  const { mainUserId, recipients, payload } = job.data;
  const sock = SessionManager.getSocket(mainUserId);
  if (!sock) throw new Error('no active session');

  for (const r of recipients) {
    try {
      if (payload.type === 'text') await sock.sendMessage(r + '@s.whatsapp.net', { text: payload.text });
      else if (payload.type === 'image') await sock.sendMessage(r + '@s.whatsapp.net', { image: Buffer.from(payload.base64, 'base64'), caption: payload.caption || '' });
      // emit progress via socket
      if (SessionManager && SessionManager.attachSocket) {
        // emit to mainUser room
      }
    } catch (err) {
      console.error('failed send to', r, err.message);
    }
  }
}, { connection });