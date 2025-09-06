// // =====================  src/services/sessionManager.js =================
// import  {makeWASocket, useMultiFileAuthState, DisconnectReason } from '@whiskeysockets/baileys';
// import { makeInMemoryStore } from '@rodrigogs/baileys-store';

// import qrcode from 'qrcode';
// import path from 'path';
// import fs from 'fs/promises';
// import log from '../utils/logger.js';
// import pino from 'pino';


// const sessions = new Map(); // mainUserId -> { sock, wsClients (not used here), qrDataUrl, isReady }
// let io = null;

// function attachIo(_io) { io = _io; }

// async function createSession(mainUserId) {
//   if (!mainUserId) throw new Error('mainUserId required');
//   if (sessions.has(mainUserId) && sessions.get(mainUserId).sock) return sessions.get(mainUserId);

//   const authDir = path.join(process.cwd(), 'auth', mainUserId);
//   await fs.mkdir(authDir, { recursive: true });
//   const { state, saveCreds } = await useMultiFileAuthState(authDir);

//   // Create an in-memory store
//   const store = makeInMemoryStore({ logger: pino({ level: 'silent' }) });

//   const sock = makeWASocket({ auth: state, printQRInTerminal: false, syncFullHistory: true,  });
//   store.bind(sock.ev);

//   const meta = { sock, store, qr: null, isReady: false };
//   sessions.set(mainUserId, meta);

//   sock.ev.on('connection.update', async (update) => {
//     const { connection, qr, lastDisconnect } = update;

//     if (qr) {
//       try {
//         const qrDataUrl = await qrcode.toDataURL(qr);
//         meta.qr = qrDataUrl;
//         if (io) io.to(`mainUser:${mainUserId}`).emit('qr', { qr: qrDataUrl });
//       } catch (e) { log.error(e, 'qr to dataurl failed'); }
//     }

//     if (connection === 'open') {
//       log.info({ mainUserId }, 'WhatsApp connected');
//       meta.qr = null;
//       meta.isReady = true;

//       if (io) io.to(`mainUser:${mainUserId}`).emit('ready', { session: mainUserId });

//       // Fetch all chats from the store
//      const chats = store.chats.all();
//      console.log('======================================================')
//      console.log(chats)
//       if (io) io.to(`mainUser:${mainUserId}`).emit('chats:list', { chats });


//       try {
//         // Get chats from sock
//         const chats = Object.values(sock.chats || {});
//         log.info({ count: chats.length }, ' ============Fetched chats==============');

//         const chatsWithMessages = [];
//         for (const chat of chats) {
//           const jid = chat.id;
//           try {
//             const msgs = await sock.loadMessages(jid, 50);
//             chatsWithMessages.push({
//               chat,
//               messages: msgs.map((m) => {
//                 const msg = m.message;
//                 return {
//                   jid: m.key.remoteJid,
//                   from: m.key.fromMe ? 'me' : 'them',
//                   text:
//                     msg?.conversation ||
//                     msg?.extendedTextMessage?.text ||
//                     msg?.imageMessage?.caption ||
//                     '',
//                   timestamp: m.messageTimestamp,
//                   pushName: m.pushName || null,
//                 };
//               }),
//             });
//           } catch (err) {
//             log.error({ jid, err }, 'Failed to load messages');
//           }
//         }

//         if (io) io.to(`mainUser:${mainUserId}`).emit('chats:init', chatsWithMessages);
//       } catch (err) {
//         log.error(err, 'Failed fetching chats/messages');
//       }




      
//     }


//     if (connection === 'close') {
//       log.warn({ mainUserId, lastDisconnect }, 'WhatsApp connection closed');
//       meta.isReady = false;
//       const shouldReconnect = (lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut);
//       if (shouldReconnect) {
//         setTimeout(() => createSession(mainUserId).catch(err => log.error(err, 'recreate session')), 3000);
//       } else {
//         try { await cleanupSession(mainUserId); } catch (e) { log.error(e, 'cleanup on logout failed'); }
//       }
//     }
//   });

//   sock.ev.on('creds.update', saveCreds);

//   sock.ev.on('messages.upsert', (m) => {
//     const msg = m.messages[0];
//     if (!msg.message) return;

//     // Extract text (it can be conversation, extendedTextMessage, etc.)
//     const text =
//       msg.message.conversation ||
//       msg.message.extendedTextMessage?.text ||
//       msg.message.imageMessage?.caption ||
//       '';

//     const payload = {
//       jid: msg.key.remoteJid,
//       text,
//       from: msg.key.fromMe ? 'me' : 'them',
//       pushName: msg.pushName || null,
//       timestamp: msg.messageTimestamp,
//     };

//     if (io) io.to(`mainUser:${mainUserId}`).emit('message:new', payload);
//   });

//   sock.ev.on('messages.update', (u) => {
//     if (io) io.to(`mainUser:${mainUserId}`).emit('message:update', u);
//   });

//   sock.ev.on('chats.set', ({ chats }) => {
//     log.info({ mainUserId, count: chats.length }, 'Chats synced');
//     if (io) io.to(`mainUser:${mainUserId}`).emit('chats:list', chats);
//   });




//   return meta;
// }

// async function cleanupSession(mainUserId) {
//   const meta = sessions.get(mainUserId);
//   if (!meta) return;
//   try { await meta.sock.logout?.(); } catch (e) { log.warn(e, 'logout failed'); }
//   // do not delete auth folder automatically — let admin remove if needed
//   sessions.delete(mainUserId);
// }

// function getSession(mainUserId) { return sessions.get(mainUserId) || null; }

// async function sendText(mainUserId, toNumber, text) {
//   const meta = getSession(mainUserId);
//   if (!meta || !meta.sock) throw new Error('session not available');
//   const jid = toNumber.includes('@') ? toNumber : `${toNumber}@s.whatsapp.net`;
//   return await meta.sock.sendMessage(jid, { text });
// }

// async function sendMedia(mainUserId, toNumber, buffer, mimetype, filename, caption) {
//   const meta = getSession(mainUserId);
//   if (!meta || !meta.sock) throw new Error('session not available');
//   const jid = toNumber.includes('@') ? toNumber : `${toNumber}@s.whatsapp.net`;
//   if (mimetype.startsWith('image/')) return await meta.sock.sendMessage(jid, { image: buffer, caption });
//   return await meta.sock.sendMessage(jid, { document: buffer, mimetype, fileName: filename, caption });
// }

// // restore sessions by scanning ./auth directory subfolders
// async function restoreAllAuthSessions() {
//   try {
//     const root = path.join(process.cwd(), 'auth');
//     const dirents = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
//     for (const d of dirents) {
//       if (d.isDirectory()) {
//         const userId = d.name;
//         try { await createSession(userId); log.info({ userId }, 'restored session from auth folder'); } catch (e) { log.error({ e, userId }, 'failed restore session'); }
//       }
//     }
//   } catch (err) { log.error(err, 'restoreAllAuthSessions failed'); }
// }


// export default {
//   attachIo,
//   createSession,
//   getSession,
//   cleanupSession,
//   sendText,
//   sendMedia,
//   restoreAllAuthSessions
// };





import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import qrcode from 'qrcode';
import path from 'path';
import fs from 'fs/promises';
import log from '../utils/logger.js';

// In-memory sessions store. Keeps small chat cache (no DB)
// Map<mainUserId, { sock, qr, isReady, chats: Map<jid, { id, name, messages[], lastTs, lastMessage }> }>
const sessions = new Map();
let io = null;

function attachIo(_io) { io = _io; }

async function createSession(mainUserId) {
  if (!mainUserId) throw new Error('mainUserId required');
  if (sessions.has(mainUserId) && sessions.get(mainUserId).sock) return sessions.get(mainUserId);

  const authDir = path.join(process.cwd(), 'auth', mainUserId);
  await fs.mkdir(authDir, { recursive: true });

  let state, saveCreds;
  try {
    const auth = await useMultiFileAuthState(authDir);
    // Some versions return { state, saveCreds } or the state itself — handle both
    state = auth.state ?? auth;
    saveCreds = auth.saveCreds ?? auth.saveCreds;
  } catch (err) {
    log.error({ err }, 'useMultiFileAuthState failed');
    throw err;
  }

  // get latest WA version
  let version = undefined;
  try { const v = await fetchLatestBaileysVersion(); version = v.version ?? v; } catch (err) { log.warn('fetchLatestBaileysVersion failed, using default'); }

  const sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    syncFullHistory: true,      // ask phone for history push so server can populate chat cache
    markOnlineOnConnect: true,
  });

  const meta = { sock, qr: null, isReady: false, chats: new Map() };
  sessions.set(mainUserId, meta);

  // helper to build chat list snapshot
  function buildChatsSnapshot() {
    const arr = Array.from(meta.chats.values()).map(c => ({ id: c.id, name: c.name, lastMessage: c.lastMessage || null, lastTs: c.lastTs || 0, messageCount: c.messages.length }));
    arr.sort((a,b) => (b.lastTs||0) - (a.lastTs||0));
    return arr;
  }

  // Emit chats snapshot to connected clients
  function emitChats() {
    const snapshot = buildChatsSnapshot();
    if (io) io.to(`mainUser:${mainUserId}`).emit('chats:list', snapshot);
    return snapshot;
  }

  // Handle connection updates
  sock.ev.on('connection.update', async (update) => {
    const { connection, qr, lastDisconnect } = update;

    if (qr) {
      try {
        const qrDataUrl = await qrcode.toDataURL(qr);
        meta.qr = qrDataUrl;
        if (io) io.to(`mainUser:${mainUserId}`).emit('qr', { qr: qrDataUrl });
      } catch (e) { log.error({ e }, 'qr to dataurl failed'); }
    }

    if (connection === 'open') {
      log.info({ mainUserId }, 'WhatsApp connected');
      meta.qr = null; meta.isReady = true;
      // emit ready + current chats
      if (io) io.to(`mainUser:${mainUserId}`).emit('ready', { session: mainUserId });
      // send whatever we currently have (history push might arrive afterwards)
      emitChats();
    }

    if (connection === 'close') {
      log.warn({ mainUserId, lastDisconnect }, 'WhatsApp connection closed');
      meta.isReady = false;
      const shouldReconnect = (lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut);
      if (shouldReconnect) {
        setTimeout(() => createSession(mainUserId).catch(err => log.error(err, 'recreate session')), 3000);
      } else {
        try { await cleanupSession(mainUserId); } catch (e) { log.error(e, 'cleanup on logout failed'); }
      }
    }
  });

  // Save creds to disk
  sock.ev.on('creds.update', async () => {
    try { await saveCreds(); } catch (e) { log.warn(e, 'saveCreds failed'); }
  });

  // Message upsert — build chat cache and forward small payloads to frontend
  sock.ev.on('messages.upsert', (m) => {
    try {
      for (const msg of m.messages) {
        if (!msg.message) continue;
        const jid = msg.key.remoteJid;
        const text = msg.message.conversation || msg.message.extendedTextMessage?.text || msg.message?.imageMessage?.caption || msg.message?.documentMessage?.caption || '';
        let chat = meta.chats.get(jid);
        if (!chat) {
          chat = { id: jid, name: msg.pushName || jid, messages: [], lastTs: 0, lastMessage: null };
          meta.chats.set(jid, chat);
        }

        const small = {
          id: msg.key.id,
          jid,
          fromMe: !!msg.key.fromMe,
          text,
          pushName: msg.pushName || null,
          timestamp: msg.messageTimestamp,
        };

        // avoid duplicates: if same id present skip
        if (!chat.messages.find(x => x.id === small.id)) {
          chat.messages.unshift(small);
          if (chat.messages.length > 50) chat.messages.length = 50;
        }

        chat.lastMessage = small.text;
        chat.lastTs = small.timestamp;

        if (io) io.to(`mainUser:${mainUserId}`).emit('message:new', small);
      }

      // notify chat list updated
      emitChats();
    } catch (err) {
      log.error({ err }, 'error processing messages.upsert');
    }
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
  sessions.delete(mainUserId);
}

function getSession(mainUserId) { return sessions.get(mainUserId) || null; }

function getChats(mainUserId) {
  const s = sessions.get(mainUserId);
  if (!s) return [];
  const arr = Array.from(s.chats.values()).map(c => ({ id: c.id, name: c.name, lastMessage: c.lastMessage, lastTs: c.lastTs, messageCount: c.messages.length }));
  arr.sort((a,b) => (b.lastTs||0) - (a.lastTs||0));
  return arr;
}

function getMessages(mainUserId, chatId) {
  const s = sessions.get(mainUserId);
  if (!s) return [];
  const chat = s.chats.get(chatId) || { messages: [] };
  return chat.messages.slice();
}

async function sendText(mainUserId, toNumber, text) {
  const meta = getSession(mainUserId);
  if (!meta || !meta.sock) throw new Error('session not available');
  const jid = toNumber.includes('@') ? toNumber : `${toNumber}@s.whatsapp.net`;
  const res = await meta.sock.sendMessage(jid, { text });

  // append to in-memory cache
  let chat = meta.chats.get(jid);
  if (!chat) { chat = { id: jid, name: jid, messages: [] }; meta.chats.set(jid, chat); }
  const entry = { id: res.key?.id || `${Date.now()}`, jid, fromMe: true, text, pushName: null, timestamp: Math.floor(Date.now()/1000) };
  chat.messages.unshift(entry);
  if (chat.messages.length > 50) chat.messages.length = 50;
  chat.lastMessage = text; chat.lastTs = entry.timestamp;

  // emit updates
  if (io) {
    io.to(`mainUser:${mainUserId}`).emit('message:new', entry);
    io.to(`mainUser:${mainUserId}`).emit('chats:list', getChats(mainUserId));
  }

  return res;
}

async function sendMedia(mainUserId, toNumber, buffer, mimetype, filename, caption) {
  const meta = getSession(mainUserId);
  if (!meta || !meta.sock) throw new Error('session not available');
  const jid = toNumber.includes('@') ? toNumber : `${toNumber}@s.whatsapp.net`;
  let message;
  if (mimetype.startsWith('image/')) message = await meta.sock.sendMessage(jid, { image: buffer, caption });
  else message = await meta.sock.sendMessage(jid, { document: buffer, mimetype, fileName: filename, caption });

  // push a simple representation into cache
  let chat = meta.chats.get(jid);
  if (!chat) { chat = { id: jid, name: jid, messages: [] }; meta.chats.set(jid, chat); }
  const entry = { id: message.key?.id || `${Date.now()}`, jid, fromMe: true, text: caption || ('[media] ' + filename), pushName: null, timestamp: Math.floor(Date.now()/1000) };
  chat.messages.unshift(entry);
  if (chat.messages.length > 50) chat.messages.length = 50;
  chat.lastMessage = entry.text; chat.lastTs = entry.timestamp;

  if (io) io.to(`mainUser:${mainUserId}`).emit('message:new', entry);
  return message;
}

// restore sessions: scans ./auth/<userId> and attempts to recreate connections
async function restoreAllAuthSessions() {
  try {
    const root = path.join(process.cwd(), 'auth');
    const dirents = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
    for (const d of dirents) {
      if (d.isDirectory()) {
        const userId = d.name;
        try { await createSession(userId); log.info({ userId }, 'Restored session from auth folder'); } catch (e) { log.error({ e, userId }, 'failed restore session'); }
      }
    }
  } catch (err) { log.error({ err }, 'restoreAllAuthSessions failed'); }
}

export default {
  attachIo,
  createSession,
  getSession,
  cleanupSession,
  sendText,
  sendMedia,
  restoreAllAuthSessions,
  getChats,
  getMessages,
};








