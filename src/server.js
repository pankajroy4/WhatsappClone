// ============ src/server.js ===================

import http from 'http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import SessionManager from './services/sessionManager.js';

export default function createServer(app) {
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: '*' } });

  SessionManager.attachSocket(io);

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth && socket.handshake.auth.token;
      if (!token) return next(new Error('auth token missing'));
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      if (!payload?.mainUserId) return next(new Error('invalid token payload'));
      socket.user = payload;
      return next();
    } catch (err) {
      return next(new Error('authentication error'));
    }
  });

  io.on('connection', (socket) => {
    const mainUserId = socket.user.mainUserId;
    socket.join(`mainUser:${mainUserId}`);
    console.log('socket connected:', socket.id, 'user:', mainUserId);

    socket.on('disconnect', () => console.log('socket disconnected', socket.id));
  });

  // restore sessions after sockets attached
  SessionManager.restoreSessionsFromDB().catch(err => console.error('restore error', err));

  return server;
}