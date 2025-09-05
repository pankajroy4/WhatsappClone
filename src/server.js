// Creates HTTP server and attaches Socket.IO + basic socket handlers
const http = require('http');
const { Server } = require('socket.io');
const SessionManager = require('./services/sessionManager');

module.exports = function createServer(app) {
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: '*' } });

  // Attach io to session manager so baileys adapter can emit events
  SessionManager.attachSocket(io);

  io.on('connection', (socket) => {
    console.log('socket connected:', socket.id);

    // join a mainUser room example: client will emit join with mainUserId
    socket.on('join', ({ mainUserId }) => {
      if (!mainUserId) return;
      socket.join(`mainUser:${mainUserId}`);
    });

    socket.on('disconnect', () => console.log('socket disconnected', socket.id));
  });

  // after IO is ready, restore sessions from DB so active connections come online
  SessionManager.restoreSessionsFromDB().catch(err => console.error('restore error', err));

  return server;
};