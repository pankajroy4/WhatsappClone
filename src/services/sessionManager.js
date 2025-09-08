// ================ src/services/sessionManager.js ==================
import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import qrcode from 'qrcode';
import path from 'path';
import fs from 'fs/promises';
import log from '../utils/logger.js';

// In-memory sessions store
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
    state = auth.state ?? auth;
    saveCreds = auth.saveCreds ?? auth.saveCreds;
  } catch (err) {
    log.error({ err }, 'useMultiFileAuthState failed');
    throw err;
  }

  // get latest WA version
  let version;
  try { const v = await fetchLatestBaileysVersion(); version = v.version ?? v; } 
  catch (err) { log.warn('fetchLatestBaileysVersion failed, using default'); }

  const sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    syncFullHistory: true, // use on-demand history
    markOnlineOnConnect: true,
    browser: ['MacOS', 'Chrome', 'M3'],
  });

  // const meta = { sock, qr: null, isReady: false, chats: new Map() };
  // sessions.set(mainUserId, meta);
  const meta = { sock, qr: null, isReady: false, chats: await loadChatsFromDisk(mainUserId) };
  sessions.set(mainUserId, meta);

  // Helper to build chat snapshot
  function buildChatsSnapshot() {
    const arr = Array.from(meta.chats.values()).map(c => ({
      id: c.id,
      name: c.name,
      lastMessage: c.lastMessage || null,
      lastTs: c.lastTs || 0,
      messageCount: c.messages.length
    }));
    arr.sort((a,b) => (b.lastTs||0) - (a.lastTs||0));
    return arr;
  }

  function emitChats() {
    const snapshot = buildChatsSnapshot();
    if (io) io.to(`mainUser:${mainUserId}`).emit('chats:list', snapshot);
    return snapshot;
  }

  // Recreate session on disconnect
  async function recreateSession() {
    log.warn({ mainUserId }, 'Recreating session...');
    try { await cleanupSession(mainUserId); } catch(e){ log.error(e, 'cleanup failed'); }
    setTimeout(() => createSession(mainUserId).catch(err => log.error(err, 'recreate session failed')), 2000);
  }

  // Connection updates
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
      meta.qr = null;
      meta.isReady = true;
      if (io) io.to(`mainUser:${mainUserId}`).emit('ready', { session: mainUserId });
      emitChats();
    }

    if (connection === 'close') {
      log.warn({ mainUserId, lastDisconnect }, 'WhatsApp connection closed');
      meta.isReady = false;
      const errCode = lastDisconnect?.error?.output?.statusCode;
      if (errCode === DisconnectReason.restartRequired || errCode === DisconnectReason.connectionClosed) {
        recreateSession();
      } else if (errCode !== DisconnectReason.loggedOut) {
        recreateSession();
      } else {
        log.info({ mainUserId }, 'Logged out, cleaning session');
        await cleanupSession(mainUserId);
      }
    }
  });

  // Messaging history
  sock.ev.on('messaging-history.set', ({ chats: newChats, messages: newMessages, syncType }) => {
    // Store chats
    for (const c of newChats) {
      if (!meta.chats.has(c.id)) {
        meta.chats.set(c.id, {
          id: c.id,
          name: c.name || c.subject || c.id,
          messages: [],
          lastMessage: c.conversation || '',
          lastTs: Math.floor(Date.now() / 1000)
        });
      }
    }

    // Store messages
    for (const m of newMessages) {
      const jid = m.key.remoteJid;
      let chat = meta.chats.get(jid);
      if (!chat) {
        chat = { id: jid, name: m.pushName || jid, messages: [], lastMessage: '', lastTs: 0 };
        meta.chats.set(jid, chat);
      }

      const text = m.message?.conversation
                || m.message?.extendedTextMessage?.text
                || m.message?.imageMessage?.caption
                || m.message?.documentMessage?.caption
                || '[media]';

      const id = m.key.id || `${jid}-${Date.now()}-${Math.floor(Math.random()*1000)}`;

      const entry = {
        id, jid, fromMe: !!m.key.fromMe, text, pushName: m.pushName || jid,
        timestamp: m.messageTimestamp,
        type: Object.keys(m.message || {})[0] || 'unknown',
        buffer: null,
        mimetype: m.message?.imageMessage?.mimetype || m.message?.documentMessage?.mimetype || null
      };

      chat.messages.unshift(entry);
      if (chat.messages.length > 50) chat.messages.length = 50;

      chat.lastMessage = text;
      chat.lastTs = entry.timestamp;
    }

    emitChats();
  });

  // Creds update
  sock.ev.on('creds.update', async () => {
    try { await saveCreds(); } catch(e) { log.warn(e, 'saveCreds failed'); }
  });

  // Messages upsert
  sock.ev.on('messages.upsert', (m) => {
    try {
      for (const msg of m.messages) {
        if (!msg.message) continue;
        const jid = msg.key.remoteJid;
        const text = msg.message.conversation
                  || msg.message.extendedTextMessage?.text
                  || msg.message?.imageMessage?.caption
                  || msg.message?.documentMessage?.caption
                  || '';

        let chat = meta.chats.get(jid);
        if (!chat) { chat = { id: jid, name: msg.pushName || jid, messages: [], lastTs: 0, lastMessage: null }; meta.chats.set(jid, chat); }

        const entry = {
          id: msg.key.id,
          jid,
          fromMe: !!msg.key.fromMe,
          text,
          pushName: msg.pushName || null,
          timestamp: msg.messageTimestamp,
        };

        if (!chat.messages.find(x => x.id === entry.id)) {
          chat.messages.unshift(entry);
          if (chat.messages.length > 50) chat.messages.length = 50;
        }

        chat.lastMessage = entry.text;
        chat.lastTs = entry.timestamp;

        if (io) io.to(`mainUser:${mainUserId}`).emit('message:new', entry);
      }

      emitChats();
    } catch (err) {
      log.error({ err }, 'messages.upsert failed');
    }
  });

  sock.ev.on('messages.update', (u) => { if (io) io.to(`mainUser:${mainUserId}`).emit('message:update', u); });

  return meta;
}

// helper functions
async function saveChatsToDisk(mainUserId, chats) {
  const file = path.join(process.cwd(), 'auth', mainUserId, 'chats.json');
  await fs.writeFile(file, JSON.stringify(Array.from(chats.entries())), 'utf-8');
}

async function loadChatsFromDisk(mainUserId) {
  const file = path.join(process.cwd(), 'auth', mainUserId, 'chats.json');
  try {
    const data = await fs.readFile(file, 'utf-8');
    const arr = JSON.parse(data);
    return new Map(arr); // Map<jid, chatObject>
  } catch (e) {
    return new Map();
  }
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

// Send text
async function sendText(mainUserId, toNumber, text) {
  const meta = getSession(mainUserId);
  if (!meta || !meta.sock) throw new Error("session not available");

  const jid = toNumber.includes("@") ? toNumber : `${toNumber}@s.whatsapp.net`;
  const res = await meta.sock.sendMessage(jid, { text });

  let chat = meta.chats.get(jid);
  if (!chat) { chat = { id: jid, name: jid, messages: [] }; meta.chats.set(jid, chat); }

  const entry = {
    id: res.key?.id || `${Date.now()}`,
    jid, fromMe: true, text,
    pushName: null,
    timestamp: Math.floor(Date.now()/1000),
    type: "text", url: null,
  };

  chat.messages.unshift(entry);
  if (chat.messages.length > 50) chat.messages.length = 50;
  chat.lastMessage = text; chat.lastTs = entry.timestamp;

  if (io) {
    io.to(`mainUser:${mainUserId}`).emit("message:new", entry);
    io.to(`mainUser:${mainUserId}`).emit("chats:list", getChats(mainUserId));
  }

  return entry;
}

async function sendMedia(mainUserId, toNumber, fileBuffer, mimetype, filename, caption) {
  const meta = getSession(mainUserId);
  if (!meta || !meta.sock) throw new Error("session not available");

  const jid = toNumber.includes("@") ? toNumber : `${toNumber}@s.whatsapp.net`;

  let mediaPayload = { caption, mimetype };

  if (mimetype.startsWith("image/")) mediaPayload.image = fileBuffer;
  else if (mimetype.startsWith("video/")) mediaPayload.video = fileBuffer;
  else mediaPayload.document = fileBuffer;

  const res = await meta.sock.sendMessage(jid, mediaPayload);

  let chat = meta.chats.get(jid);
  if (!chat) {
    chat = { id: jid, name: jid, messages: [] };
    meta.chats.set(jid, chat);
  }

  const entry = {
    id: res.key?.id || `${Date.now()}`,
    jid,
    fromMe: true,
    text: caption || filename,
    pushName: null,
    timestamp: Math.floor(Date.now() / 1000),
    type: mimetype.startsWith("image/") ? "image" : mimetype.startsWith("video/") ? "video" : "document",
    url: `/media/${res.key?.id}`,
  };

  chat.messages.unshift(entry);
  if (chat.messages.length > 50) chat.messages.length = 50;
  chat.lastMessage = entry.text;
  chat.lastTs = entry.timestamp;
  saveChatsToDisk(mainUserId, meta.chats).catch(log.error);

  if (io) {
    io.to(`mainUser:${mainUserId}`).emit("message:new", entry);
    io.to(`mainUser:${mainUserId}`).emit("chats:list", getChats(mainUserId));
  }

  return entry;
}


// Restore all sessions
async function restoreAllAuthSessions() {
  try {
    const root = path.join(process.cwd(), 'auth');
    const dirents = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
    for (const d of dirents) {
      if (d.isDirectory()) {
        const userId = d.name;
        try { await createSession(userId); log.info({ userId }, 'Restored session'); } 
        catch (e) { log.error({ e, userId }, 'failed restore session'); }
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
































// // ================ src/services/sessionManager.js ==================
// import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
// import qrcode from 'qrcode';
// import path from 'path';
// import fs from 'fs/promises';
// import log from '../utils/logger.js';

// // In-memory sessions store. Keeps small chat cache (no DB)
// // Map<mainUserId, { sock, qr, isReady, chats: Map<jid, { id, name, messages[], lastTs, lastMessage }> }>
// const sessions = new Map();
// let io = null;

// function attachIo(_io) { io = _io; }

// async function createSession(mainUserId) {
//   if (!mainUserId) throw new Error('mainUserId required');
//   if (sessions.has(mainUserId) && sessions.get(mainUserId).sock) return sessions.get(mainUserId);

//   const authDir = path.join(process.cwd(), 'auth', mainUserId);
//   await fs.mkdir(authDir, { recursive: true });

//   let state, saveCreds;
//   try {
//     const auth = await useMultiFileAuthState(authDir);
//     // Some versions return { state, saveCreds } or the state itself — handle both
//     state = auth.state ?? auth;
//     saveCreds = auth.saveCreds ?? auth.saveCreds;
//   } catch (err) {
//     log.error({ err }, 'useMultiFileAuthState failed');
//     throw err;
//   }

//   // get latest WA version
//   let version = undefined;
//   try { const v = await fetchLatestBaileysVersion(); version = v.version ?? v; } catch (err) { log.warn('fetchLatestBaileysVersion failed, using default'); }

//   const sock = makeWASocket({
//     version,
//     auth: state,
//     printQRInTerminal: false,
//     syncFullHistory: true,      // ask phone for history push so server can populate chat cache
//     markOnlineOnConnect: true,
//     browser: ['MacOS', 'Chrome', 'M3'],
//   });

//   const meta = { sock, qr: null, isReady: false, chats: new Map() };
//   sessions.set(mainUserId, meta);

//   // helper to build chat list snapshot
//   function buildChatsSnapshot() {
//     const arr = Array.from(meta.chats.values()).map(c => ({ id: c.id, name: c.name, lastMessage: c.lastMessage || null, lastTs: c.lastTs || 0, messageCount: c.messages.length }));
//     arr.sort((a,b) => (b.lastTs||0) - (a.lastTs||0));
//     return arr;
//   }

//   // Emit chats snapshot to connected clients
//   function emitChats() {
//     const snapshot = buildChatsSnapshot();
//     if (io) io.to(`mainUser:${mainUserId}`).emit('chats:list', snapshot);
//     return snapshot;
//   }

//   // Handle connection updates
//   sock.ev.on('connection.update', async (update) => {
//     const { connection, qr, lastDisconnect } = update;

//     if (qr) {
//       try {
//         const qrDataUrl = await qrcode.toDataURL(qr);
//         meta.qr = qrDataUrl;
//         if (io) io.to(`mainUser:${mainUserId}`).emit('qr', { qr: qrDataUrl });
//       } catch (e) { log.error({ e }, 'qr to dataurl failed'); }
//     }

//     if (connection === 'open') {
//       log.info({ mainUserId }, 'WhatsApp connected');
//       meta.qr = null; meta.isReady = true;
//       // emit ready + current chats
//       if (io) io.to(`mainUser:${mainUserId}`).emit('ready', { session: mainUserId });
//       // send whatever we currently have (history push might arrive afterwards)
//       emitChats();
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

// //   sock.ev.on('messaging-history.set', ({ chats: newChats, contacts: newContacts, messages: newMessages, syncType }) => {
// //   log.info({ syncType, chats: newChats.length, contacts: newContacts.length, messages: newMessages.length }, 'messaging-history.set');

// //   // Add chats to our in-memory store
// //   for (const c of newChats) {
// //     if (!meta.chats.has(c.id)) {
// //       meta.chats.set(c.id, {
// //         id: c.id,
// //         name: c.name || c.subject || c.id, // subject for groups, fallback to id
// //         messages: [],
// //         lastMessage: c.conversation || '',
// //         lastTs: Math.floor(Date.now() / 1000),
// //       });
// //     }
// //   }

// //   // Add messages to corresponding chats
// //   for (const m of newMessages) {
// //     const jid = m.key.remoteJid;
// //     let chat = meta.chats.get(jid);
// //     if (!chat) {
// //       chat = { id: jid, name: m.pushName || jid, messages: [], lastTs: 0, lastMessage: null };
// //       meta.chats.set(jid, chat);
// //     }

// //     const msgContent = m.message;
// //     const text = msgContent?.conversation ||
// //                  msgContent?.extendedTextMessage?.text ||
// //                  msgContent?.imageMessage?.caption ||
// //                  msgContent?.documentMessage?.caption ||
// //                  '';

// //     const entry = {
// //       id: m.key.id,
// //       jid,
// //       fromMe: !!m.key.fromMe,
// //       text: text || '[media]',
// //       pushName: m.pushName || jid,
// //       timestamp: m.messageTimestamp,
// //       type: Object.keys(msgContent || {})[0], // crude type
// //       buffer: null,
// //       mimetype: null
// //     };

// //     chat.messages.unshift(entry);
// //     if (chat.messages.length > 50) chat.messages.length = 50;
// //     chat.lastMessage = text || entry.text;
// //     chat.lastTs = entry.timestamp;
// //   }

// //   // Push updated chats to frontend
// //   emitChats();
// // });


// sock.ev.on('messaging-history.set', ({ chats: newChats, contacts: newContacts, messages: newMessages, syncType }) => {
//   console.log({ syncType, chats: newChats.length, contacts: newContacts.length, messages: newMessages.length });

//   // 1️⃣ Store chats
//   for (const c of newChats) {
//     if (!meta.chats.has(c.id)) {
//       meta.chats.set(c.id, {
//         id: c.id,
//         name: c.name || c.subject || c.id,
//         messages: [],
//         lastMessage: c.conversation || '',
//         lastTs: Math.floor(Date.now() / 1000)
//       });
//     }
//   }

//   // 2️⃣ Store messages
//   for (const m of newMessages) {
//     const jid = m.key.remoteJid;
//     let chat = meta.chats.get(jid);
//     if (!chat) {
//       chat = { id: jid, name: m.pushName || jid, messages: [], lastMessage: '', lastTs: 0 };
//       meta.chats.set(jid, chat);
//     }

//     // Extract text or fallback for media
//     let text = m.message?.conversation
//             || m.message?.extendedTextMessage?.text
//             || m.message?.imageMessage?.caption
//             || m.message?.documentMessage?.caption
//             || '[media]';

//     // Ensure every message has an id
//     const id = m.key.id || `${jid}-${Date.now()}-${Math.floor(Math.random()*1000)}`;

//     const entry = {
//       id,
//       jid,
//       fromMe: !!m.key.fromMe,
//       text,
//       pushName: m.pushName || jid,
//       timestamp: m.messageTimestamp,
//       type: Object.keys(m.message || {})[0] || 'unknown',
//       buffer: null,
//       mimetype: m.message?.imageMessage?.mimetype || m.message?.documentMessage?.mimetype || null
//     };

//     chat.messages.unshift(entry);
//     if (chat.messages.length > 50) chat.messages.length = 50;

//     chat.lastMessage = text;
//     chat.lastTs = entry.timestamp;
//   }

//   // 3️⃣ Emit updated chats to frontend
//   emitChats();
// });



//   // Save creds to disk
//   sock.ev.on('creds.update', async () => {
//     try { await saveCreds(); } catch (e) { log.warn(e, 'saveCreds failed'); }
//   });

//   // Message upsert — build chat cache and forward small payloads to frontend
//   sock.ev.on('messages.upsert', (m) => {
//     try {
//       for (const msg of m.messages) {
//         if (!msg.message) continue;
//         const jid = msg.key.remoteJid;
//         const text = msg.message.conversation || msg.message.extendedTextMessage?.text || msg.message?.imageMessage?.caption || msg.message?.documentMessage?.caption || '';
//         let chat = meta.chats.get(jid);
//         if (!chat) {
//           chat = { id: jid, name: msg.pushName || jid, messages: [], lastTs: 0, lastMessage: null };
//           meta.chats.set(jid, chat);
//         }

//         const small = {
//           id: msg.key.id,
//           jid,
//           fromMe: !!msg.key.fromMe,
//           text,
//           pushName: msg.pushName || null,
//           timestamp: msg.messageTimestamp,
//         };

//         // avoid duplicates: if same id present skip
//         if (!chat.messages.find(x => x.id === small.id)) {
//           chat.messages.unshift(small);
//           if (chat.messages.length > 50) chat.messages.length = 50;
//         }

//         chat.lastMessage = small.text;
//         chat.lastTs = small.timestamp;

//         if (io) io.to(`mainUser:${mainUserId}`).emit('message:new', small);
//       }

//       // notify chat list updated
//       emitChats();
//     } catch (err) {
//       log.error({ err }, 'error processing messages.upsert');
//     }
//   });

//   sock.ev.on('messages.update', (u) => {
//     if (io) io.to(`mainUser:${mainUserId}`).emit('message:update', u);
//   });

//   return meta;
// }

// async function cleanupSession(mainUserId) {
//   const meta = sessions.get(mainUserId);
//   if (!meta) return;
//   try { await meta.sock.logout?.(); } catch (e) { log.warn(e, 'logout failed'); }
//   sessions.delete(mainUserId);
// }

// function getSession(mainUserId) { return sessions.get(mainUserId) || null; }

// function getChats(mainUserId) {
//   const s = sessions.get(mainUserId);
//   if (!s) return [];
//   const arr = Array.from(s.chats.values()).map(c => ({ id: c.id, name: c.name, lastMessage: c.lastMessage, lastTs: c.lastTs, messageCount: c.messages.length }));
//   arr.sort((a,b) => (b.lastTs||0) - (a.lastTs||0));
//   return arr;
// }

// function getMessages(mainUserId, chatId) {
//   const s = sessions.get(mainUserId);
//   if (!s) return [];
//   const chat = s.chats.get(chatId) || { messages: [] };
//   return chat.messages.slice();
// }

// async function sendText(mainUserId, toNumber, text) {
//   const meta = getSession(mainUserId);
//   if (!meta || !meta.sock) throw new Error("session not available");

//   const jid = toNumber.includes("@") ? toNumber : `${toNumber}@s.whatsapp.net`;
//   const res = await meta.sock.sendMessage(jid, { text });

//   // append to in-memory cache
//   let chat = meta.chats.get(jid);
//   if (!chat) {
//     chat = { id: jid, name: jid, messages: [] };
//     meta.chats.set(jid, chat);
//   }

//   const entry = {
//     id: res.key?.id || `${Date.now()}`,
//     jid,
//     fromMe: true,
//     text,
//     pushName: null,
//     timestamp: Math.floor(Date.now() / 1000),
//     type: "text",
//     url: null,
//   };

//   chat.messages.unshift(entry);
//   if (chat.messages.length > 50) chat.messages.length = 50;
//   chat.lastMessage = text;
//   chat.lastTs = entry.timestamp;

//   // emit updates
//   if (io) {
//     io.to(`mainUser:${mainUserId}`).emit("message:new", entry);
//     io.to(`mainUser:${mainUserId}`).emit("chats:list", getChats(mainUserId));
//   }

//   return entry; // ✅ return the message object
// }

// // Media
// async function sendMedia(mainUserId, toNumber, fileBuffer, filename, mimetype, caption) {
//   const meta = getSession(mainUserId);
//   if (!meta || !meta.sock) throw new Error("session not available");

//   const jid = toNumber.includes("@") ? toNumber : `${toNumber}@s.whatsapp.net`;

//   const media = { file: fileBuffer, mimetype, filename, caption };
//   const res = await meta.sock.sendMessage(jid, media);

//   let chat = meta.chats.get(jid);
//   if (!chat) {
//     chat = { id: jid, name: jid, messages: [] };
//     meta.chats.set(jid, chat);
//   }

//   const entry = {
//     id: res.key?.id || `${Date.now()}`,
//     jid,
//     fromMe: true,
//     text: caption || filename,
//     pushName: null,
//     timestamp: Math.floor(Date.now() / 1000),
//     type: mimetype.startsWith("image/") ? "image" : "document",
//     url: `/media/${res.key?.id}`, // You need a static route to serve files
//   };

//   chat.messages.unshift(entry);
//   if (chat.messages.length > 50) chat.messages.length = 50;
//   chat.lastMessage = entry.text;
//   chat.lastTs = entry.timestamp;

//   if (io) {
//     io.to(`mainUser:${mainUserId}`).emit("message:new", entry);
//     io.to(`mainUser:${mainUserId}`).emit("chats:list", getChats(mainUserId));
//   }

//   return entry;
// }

// // restore sessions: scans ./auth/<userId> and attempts to recreate connections
// async function restoreAllAuthSessions() {
//   try {
//     const root = path.join(process.cwd(), 'auth');
//     const dirents = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
//     for (const d of dirents) {
//       if (d.isDirectory()) {
//         const userId = d.name;
//         try { await createSession(userId); log.info({ userId }, 'Restored session from auth folder'); } catch (e) { log.error({ e, userId }, 'failed restore session'); }
//       }
//     }
//   } catch (err) { log.error({ err }, 'restoreAllAuthSessions failed'); }
// }

// export default {
//   attachIo,
//   createSession,
//   getSession,
//   cleanupSession,
//   sendText,
//   sendMedia,
//   restoreAllAuthSessions,
//   getChats,
//   getMessages,
// };




