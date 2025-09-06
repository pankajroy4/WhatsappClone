//  "dev": "nodemon src/index.js --ignore 'auth/*' --ignore 'session/*' --ignore '*.json'  --ignore '*logs/'"
// ========== src/index.js ====================

import http from 'http';
import app from './app.js';
import createRealtime from './realtime.js';
import sessionService from './services/sessionManager.js';
import log from './utils/logger.js';

import dotenv from "dotenv";
dotenv.config();

const server = http.createServer(app);

// initialize Socket.IO and attach to sessionService
const io = createRealtime(server);
sessionService.attachIo(io);

// restore sessions from auth folders (if any)
sessionService.restoreAllAuthSessions().catch(err => log.error({ err }, 'restoreAllAuthSessions error'));

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => log.info({ PORT }, 'Server listening'));

// ============== src/app.js ==============
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import authRoutes from './routes/auth.js';
import sessionsRoutes from './routes/sessions.js';
import messagesRoutes from './routes/messages.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.set('views', path.join(__dirname, '../views'));
app.set('view engine', 'ejs');
app.use(express.static(path.join(__dirname, '../public')));

app.use('/api/auth', authRoutes);
app.use('/api/sessions', sessionsRoutes);
app.use('/api/messages', messagesRoutes);

app.get('/', (req, res) => res.render('index'));
app.get('/chat', (req, res) => res.render('chat'));

export default app;




// ============= src/realtime.js ===========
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



// ============== src/baileys/baileysAdapter.js ========================
import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from "@whiskeysockets/baileys";
import pino from "pino";
import fs from "fs";
import path from "path";
import { io } from "../index.js";

// Create a new Baileys connection for a user
export async function createBaileysConnection(
  { onCredsUpdate, onMessageUpsert, onMessageUpdate },
  mainUserId
) {
  // Ensure auth folder exists
  const authDir = path.resolve(`./auth/${mainUserId}`);
  if (!fs.existsSync(authDir)) {
    fs.mkdirSync(authDir, { recursive: true });
  }

  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();
  console.log('Using WA version', version, 'isLatest', isLatest);

  const sock = makeWASocket({
    version,
    logger: pino({ level: "silent" }),
    auth: state,
    printQRInTerminal: false,
  });

  // Handle connection updates
  sock.ev.on("connection.update", (update) => {
    const { connection, qr, lastDisconnect } = update;

    if (qr) {
      console.log("📲 QR generated for", mainUserId);
      // 🔴 Push QR to frontend via socket
      io.to(mainUserId).emit("qr", { qr });
    }

    if (connection === "close") {
      const reason = lastDisconnect?.error?.output?.statusCode;
      console.log("❌ Connection closed for", mainUserId, reason);

      if (reason !== DisconnectReason.loggedOut) {
        console.log("🔄 Reconnecting for", mainUserId);
        createBaileysConnection(
          { onCredsUpdate, onMessageUpsert, onMessageUpdate },
          mainUserId
        );
      } else {
        console.log("🚪 Logged out:", mainUserId);
      }
    }

    if (connection === "open") {
      console.log("✅ WhatsApp connected for", mainUserId);
      // 🔴 Notify frontend that session is ready
      io.to(mainUserId).emit("ready");
    }
  });

  // Save creds to disk
  sock.ev.on("creds.update", async (creds) => {
    await saveCreds();
    if (onCredsUpdate) onCredsUpdate(creds);
  });

  // Pass message events
  if (onMessageUpsert) sock.ev.on("messages.upsert", onMessageUpsert);
  if (onMessageUpdate) sock.ev.on("messages.update", onMessageUpdate);

  return sock;
}




// ============== src/middleware/auth.js ===============
import jwt from 'jsonwebtoken';
export function requireAuth(req, res, next) {
  const auth = req.headers['authorization'];
  if (!auth) return res.status(401).json({ error: 'missing authorization header' });
  const m = auth.match(/^Bearer (.+)$/);
  if (!m) return res.status(401).json({ error: 'invalid authorization header' });
  const token = m[1];
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.user = payload;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'invalid token' });
  }
}



// =====================  src/services/sessionManager.js =================
import  {makeWASocket, useMultiFileAuthState, DisconnectReason } from '@whiskeysockets/baileys';
import qrcode from 'qrcode';
import path from 'path';
import fs from 'fs/promises';
import log from '../utils/logger.js';


const sessions = new Map(); // mainUserId -> { sock, wsClients (not used here), qrDataUrl, isReady }
let io = null;

function attachIo(_io) { io = _io; }

async function createSession(mainUserId) {
  if (!mainUserId) throw new Error('mainUserId required');
  if (sessions.has(mainUserId) && sessions.get(mainUserId).sock) return sessions.get(mainUserId);

  const authDir = path.join(process.cwd(), 'auth', mainUserId);
  await fs.mkdir(authDir, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(authDir);

  const sock = makeWASocket({ auth: state, printQRInTerminal: false });

  const meta = { sock, qr: null, isReady: false };
  sessions.set(mainUserId, meta);

  sock.ev.on('connection.update', async (update) => {
    const { connection, qr, lastDisconnect } = update;

    if (qr) {
      try {
        const qrDataUrl = await qrcode.toDataURL(qr);
        meta.qr = qrDataUrl;
        console.log("in qr code ")
        if (io) io.to(`mainUser:${mainUserId}`).emit('qr', { qr: qrDataUrl });
      } catch (e) { log.error(e, 'qr to dataurl failed'); }
    }



    if (connection === 'open') {
      log.info({ mainUserId }, 'WhatsApp connected');
      meta.qr = null; meta.isReady = true;
      if (io) io.to(`mainUser:${mainUserId}`).emit('ready', { session: mainUserId });
    }

    if (connection === 'close') {
      log.warn({ mainUserId, lastDisconnect }, 'WhatsApp connection closed');
      meta.isReady = false;
      const shouldReconnect = (lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut);
      if (shouldReconnect) {
        console.log('Reconnecting...');
        setTimeout(() => createSession(mainUserId).catch(err => log.error(err, 'recreate session')), 3000);
      } else {
        // fully logged out — remove files if desired
        try { await cleanupSession(mainUserId); } catch (e) { log.error(e, 'cleanup on logout failed'); }
      }
    }
    
  });


  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('messages.upsert', (m) => {
    if (io) io.to(`mainUser:${mainUserId}`).emit('message:new', m);
  });

  sock.ev.on('messages.update', (u) => {
    if (io) io.to(`mainUser:${mainUserId}`).emit('message:update', u);
  });

  return meta;
}

async function cleanupSession(mainUserId) {
  const meta = sessions.get(mainUserId);
  if (!meta) return;
  try { await meta.sock.logout?.(); } catch (e) { log.warn(e, 'logout failed'); }
  // do not delete auth folder automatically — let admin remove if needed
  sessions.delete(mainUserId);
}

function getSession(mainUserId) { return sessions.get(mainUserId) || null; }

async function sendText(mainUserId, toNumber, text) {
  const meta = getSession(mainUserId);
  if (!meta || !meta.sock) throw new Error('session not available');
  const jid = toNumber.includes('@') ? toNumber : `${toNumber}@s.whatsapp.net`;
  return await meta.sock.sendMessage(jid, { text });
}

async function sendMedia(mainUserId, toNumber, buffer, mimetype, filename, caption) {
  const meta = getSession(mainUserId);
  if (!meta || !meta.sock) throw new Error('session not available');
  const jid = toNumber.includes('@') ? toNumber : `${toNumber}@s.whatsapp.net`;
  if (mimetype.startsWith('image/')) return await meta.sock.sendMessage(jid, { image: buffer, caption });
  return await meta.sock.sendMessage(jid, { document: buffer, mimetype, fileName: filename, caption });
}

// restore sessions by scanning ./auth directory subfolders
async function restoreAllAuthSessions() {
  try {
    const root = path.join(process.cwd(), 'auth');
    const dirents = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
    for (const d of dirents) {
      if (d.isDirectory()) {
        const userId = d.name;
        try { await createSession(userId); log.info({ userId }, 'restored session from auth folder'); } catch (e) { log.error({ e, userId }, 'failed restore session'); }
      }
    }
  } catch (err) { log.error(err, 'restoreAllAuthSessions failed'); }
}

export default {
  attachIo,
  createSession,
  getSession,
  cleanupSession,
  sendText,
  sendMedia,
  restoreAllAuthSessions
};


// ========== src/routes/auth.js ================
import express from 'express';
import jwt from 'jsonwebtoken';
const router = express.Router();

router.post('/token', (req, res) => {
  const { mainUserId } = req.body;
  if (!mainUserId) return res.status(400).json({ error: 'mainUserId required' });
  const token = jwt.sign({ mainUserId }, process.env.JWT_SECRET, { expiresIn: '12h' });
  res.json({ token });
});

export default router;



// =============== src/routes/messages.js ==================
import express from 'express';
import multer from 'multer';
import { requireAuth } from '../middleware/auth.js';
import sessionService from '../services/sessionManager.js';

const upload = multer({ storage: multer.memoryStorage() });
const router = express.Router();

router.post('/check-number', requireAuth, async (req, res) => {
  const mainUserId = req.user.mainUserId;
  const { number } = req.body;
  if (!number) return res.status(400).json({ error: 'number required' });
  const s = sessionService.getSession(mainUserId);
  if (!s?.sock) return res.status(400).json({ error: 'no active session' });
  try {
    if (typeof s.sock?.isOnWhatsApp === 'function') {
      const info = await s.sock.isOnWhatsApp(number);
      return res.json(info);
    }
    if (typeof s.sock?.onWhatsApp === 'function') {
      const j = number.includes('@') ? number : number + '@s.whatsapp.net';
      const arr = await s.sock.onWhatsApp(j);
      const first = Array.isArray(arr) && arr[0] ? arr[0] : null;
      return res.json({ exists: !!first?.exists, jid: first?.jid || null });
    }
    return res.json({ exists: null });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/send', requireAuth, async (req, res) => {
  const mainUserId = req.user.mainUserId; const { number, text } = req.body;
  if (!number || !text) return res.status(400).json({ error: 'number and text required' });
  try {
    const result = await sessionService.sendText(mainUserId, number, text);
    res.json({ ok: true, result });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/send-media', requireAuth, upload.single('file'), async (req, res) => {
  const mainUserId = req.user.mainUserId; const { number, caption } = req.body;
  if (!number) return res.status(400).json({ error: 'number required' });
  if (!req.file) return res.status(400).json({ error: 'file required' });
  try {
    const result = await sessionService.sendMedia(mainUserId, number, req.file.buffer, req.file.mimetype, req.file.originalname, caption);
    res.json({ ok: true, result });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

export default router;



// ============== src/routes/sessions.js =============================
import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import sessionService from '../services/sessionManager.js';
const router = express.Router();

// Start/create session for user
router.post('/start', requireAuth, async (req, res) => {
  const mainUserId = req.user.mainUserId;
  try {
    await sessionService.createSession(mainUserId);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/status', requireAuth, (req, res) => {
  const mainUserId = req.user.mainUserId;
  const s = sessionService.getSession(mainUserId);
  if (!s) return res.json({ connected: false });
  return res.json({ connected: s.isReady, hasQr: !!s.qr });
});

export default router;



// ============== public/js/chat.js ====================
let token = null; let socket = null;

async function getToken(mainUserId) {
  const r = await fetch('/api/auth/token', { method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({ mainUserId }) });
  const j = await r.json(); token = j.token; return token;
}

function connectSocket(mainUserId) {
  socket = io({ auth: { token } });
  socket.on('connect', () => console.log('connected'));
  socket.on('qr', ({ qr }) => {
    const ev = document.getElementById('events'); ev.innerText = (ev.innerText || '') + 'QR received';
    console.log('QR dataURL length', qr.length);
  });
  socket.on('message:new', (m) => {
    const ev = document.getElementById('events'); ev.innerText = (ev.innerText || '') + JSON.stringify(m) + '';
  });
  socket.on('message:update', (u) => {
    const ev = document.getElementById('events'); ev.innerText = (ev.innerText || '') + 'update: ' + JSON.stringify(u) + '';
  });
}

document.getElementById('join').addEventListener('click', async () => {
  const mainUserId = document.getElementById('mainUserId').value.trim(); if (!mainUserId) return alert('enter id');
  await getToken(mainUserId); connectSocket(mainUserId);
});

// check number
document.getElementById('checkBtn').addEventListener('click', async () => {
  const mainUserId = document.getElementById('mainUserId').value.trim();
  const number = document.getElementById('phoneCheck').value.trim();
  const r = await fetch('/api/messages/check-number', { method: 'POST', headers: { 'Content-Type':'application/json', 'Authorization':'Bearer ' + token }, body: JSON.stringify({ number }) });
  const j = await r.json(); document.getElementById('checkRes').innerText = JSON.stringify(j, null, 2);
});

// send text
document.getElementById('sendBtn').addEventListener('click', async () => {
  const number = document.getElementById('phoneSend').value.trim();
  const text = document.getElementById('textSend').value.trim();
  const r = await fetch('/api/messages/send', { method: 'POST', headers: { 'Content-Type':'application/json', 'Authorization':'Bearer ' + token }, body: JSON.stringify({ number, text }) });
  const j = await r.json(); document.getElementById('sendRes').innerText = JSON.stringify(j, null, 2);
});

// send file
document.getElementById('sendFileBtn').addEventListener('click', async () => {
  const file = document.getElementById('fileInput').files[0]; const number = document.getElementById('phoneFile').value.trim(); const caption = document.getElementById('captionFile').value.trim();
  if (!file) return alert('pick file');
  const form = new FormData(); form.append('file', file); form.append('number', number); form.append('caption', caption);
  const r = await fetch('/api/messages/send-media', { method: 'POST', headers: { 'Authorization': 'Bearer ' + token }, body: form });
  const j = await r.json(); document.getElementById('sendFileRes').innerText = JSON.stringify(j, null, 2);
});







// ========== public/js/main.js ================
let token = null;

async function getToken(mainUserId) {
  const r = await fetch('/api/auth/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mainUserId }) });
  const j = await r.json(); token = j.token; return token;
}

let socket = null;

function connectSocket() {
  if (!token) return alert('get token first');
  socket = io({ auth: { token } });
  socket.on('connect', () => console.log('socket connected'));

  socket.on('qr', ({ qr }) => {
    const el = document.getElementById('qrarea');
    el.innerHTML = `<img src="${qr}" width="300" />`;
  });

};


async function startSession() {
  const r = await fetch('/api/sessions/start', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token } });
  const j = await r.json(); console.log('start res', j);
}

document.getElementById('getToken').addEventListener('click', async () => {
  const mainUserId = document.getElementById('mainUserId').value.trim(); if (!mainUserId) return alert('enter id');
  await getToken(mainUserId); alert('token fetched');
});

document.getElementById('connect').addEventListener('click', () => connectSocket());

document.getElementById('start').addEventListener('click', () => startSession());




<!-- =========== views/index.ejs ============= -->

<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>WhatsApp Bulk — Login</title>
  </head>
  <body>
    <h1>WhatsApp Bulk (no DB)</h1>
    <p>Enter your mainUserId (unique per admin)</p>
    <input id="mainUserId" placeholder="mainUserId" />
    <button id="getToken">Get JWT (dev)</button>
    <button id="connect">Connect & Listen</button>
    <button id="start">Start Session (get QR)</button>
    <div id="qrarea"></div>

    <script src="https://cdn.jsdelivr.net/npm/qrcode/build/qrcode.min.js"></script>
    <script src="/socket.io/socket.io.js"></script>
    <script src="/js/main.js"></script>
</body>
</html>


<!-- ========== views/chat.ejs  ============ -->
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Chat</title>
  </head>
  <body>
    <h1>Chat UI (demo)</h1>
    <label>mainUserId: <input id="mainUserId" value="demo:1" /></label>
    <button id="join">Join (get token + connect)</button>

    <h3>Check number</h3>
    <input id="phoneCheck" placeholder="919999999999" /><button id="checkBtn">Check</button>
    <pre id="checkRes"></pre>

    <h3>Send text</h3>
    <input id="phoneSend" placeholder="919999999999" />
    <input id="textSend" placeholder="Hello" />
    <button id="sendBtn">Send</button>
    <pre id="sendRes"></pre>

    <h3>Send file</h3>
    <input type="file" id="fileInput" />
    <input id="phoneFile" placeholder="919999999999" />
    <input id="captionFile" placeholder="Caption (optional)" />
    <button id="sendFileBtn">Send File</button>
    <pre id="sendFileRes"></pre>

    <h3>Events</h3>
    <pre id="events"></pre>

    <script src="/socket.io/socket.io.js"></script>
    <script src="/js/chat.js"></script>
  </body>
</html>