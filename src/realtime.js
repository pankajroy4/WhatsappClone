// ============== src/realtime.js ===================
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import log from './utils/logger.js';

export default function createRealtime(server) {
  const io = new Server(server, { cors: { origin: '*' } });

  // handshake auth via token in `auth` payload: io({ auth: { token } })
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth && socket.handshake.auth.token;
      if (!token) return next(new Error('auth token missing'));
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      if (!payload?.mainUserId) return next(new Error('invalid token payload'));
      socket.user = payload; // { mainUserId }
      return next();
    } catch (err) {
      log.warn({ err: err.message }, 'socket auth failed');
      return next(new Error('authentication error'));
    }
  });

  io.on('connection', (socket) => {
    const mainUserId = socket.user.mainUserId;
    socket.join(`mainUser:${mainUserId}`);
    log.info({ socketId: socket.id, mainUserId }, 'socket connected');

    socket.on('disconnect', () => log.info({ socketId: socket.id }, 'socket disconnected'));

    socket.on('send', async (data) => {
      // optional: clients can emit a send event to request server to send a message
      // data: { to, text }
      try {
        const svc = (await import('./services/sessionManager.js')).default;
        await svc.sendText(mainUserId, data.to, data.text);
      } catch (err) {
        log.error(err);
      }
    });
  });

  return io;
}