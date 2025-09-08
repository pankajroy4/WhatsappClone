// ========== src/index.js ===============
import http from 'http';
import app from './app.js';
import createRealtime from './realtime.js';
import sessionService from './services/sessionManager.js';
import log from './utils/logger.js';
import dotenv from 'dotenv';

dotenv.config();

const server = http.createServer(app);

// initialize Socket.IO and attach to sessionService
const io = createRealtime(server);
sessionService.attachIo(io);

// restore sessions from auth folders (if any)
sessionService.restoreAllAuthSessions().catch(err => log.error({ err }, 'restoreAllAuthSessions error'));

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => log.info({ PORT }, 'Server listening'));