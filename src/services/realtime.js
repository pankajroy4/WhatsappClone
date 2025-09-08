export function attachIoEvents(sock, mainUserId, io, chats, saveChatsToDisk, recreateSession) {

  const emitChats = () => {
    const snapshot = Array.from(chats.values())
      .map(c => ({
        id: c.id,
        name: c.name,
        lastMessage: c.lastMessage || '',
        lastTs: c.lastTs || 0,
        messageCount: c.messages.length
      }))
      .sort((a,b) => (b.lastTs||0) - (a.lastTs||0));

    if (io) io.to(`mainUser:${mainUserId}`).emit('chats:list', snapshot);
    return snapshot;
  };

  sock.ev.on('connection.update', async ({ connection, qr, lastDisconnect }) => {
    if (qr && io) {
      io.to(`mainUser:${mainUserId}`).emit('qr', { qr });
    }

    if (connection === 'open') {
      if (io) io.to(`mainUser:${mainUserId}`).emit('ready', { session: mainUserId });
      emitChats();
    }

    if (connection === 'close') {
      const errCode = lastDisconnect?.error?.output?.statusCode;
      if ([DisconnectReason.restartRequired, DisconnectReason.connectionClosed].includes(errCode) || errCode !== DisconnectReason.loggedOut) {
        recreateSession();
      }
    }
  });

  sock.ev.on('messaging-history.set', ({ chats: newChats, messages: newMessages }) => {
    for (const c of newChats) {
      if (!chats.has(c.id)) chats.set(c.id, { id: c.id, name: c.name || c.subject || c.id, messages: [], lastMessage: c.conversation || '', lastTs: Math.floor(Date.now()/1000) });
    }

    for (const m of newMessages) {
      const jid = m.key.remoteJid;
      let chat = chats.get(jid);
      if (!chat) { chat = { id: jid, name: m.pushName || jid, messages: [], lastMessage: '', lastTs: 0 }; chats.set(jid, chat); }

      const text = m.message?.conversation
        || m.message?.extendedTextMessage?.text
        || m.message?.imageMessage?.caption
        || m.message?.documentMessage?.caption
        || '[media]';

      const id = m.key.id || `${jid}-${Date.now()}-${Math.floor(Math.random()*1000)}`;
      const entry = { id, jid, fromMe: !!m.key.fromMe, text, pushName: m.pushName || jid, timestamp: m.messageTimestamp, type: Object.keys(m.message || {})[0] || 'unknown', buffer: null };

      chat.messages.unshift(entry);
      if (chat.messages.length > 50) chat.messages.length = 50;
      chat.lastMessage = text;
      chat.lastTs = entry.timestamp;
    }

    emitChats();
    saveChatsToDisk(mainUserId, chats).catch(console.error);
  });

  sock.ev.on('messages.upsert', m => {
    for (const msg of m.messages) {
      if (!msg.message) continue;
      const jid = msg.key.remoteJid;
      const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '[media]';
      let chat = chats.get(jid);
      if (!chat) { chat = { id: jid, name: msg.pushName || jid, messages: [], lastMessage: '', lastTs: 0 }; chats.set(jid, chat); }

      const entry = { id: msg.key.id, jid, fromMe: !!msg.key.fromMe, text, pushName: msg.pushName || null, timestamp: msg.messageTimestamp };
      if (!chat.messages.find(x => x.id === entry.id)) chat.messages.unshift(entry);
      if (chat.messages.length > 50) chat.messages.length = 50;

      chat.lastMessage = entry.text;
      chat.lastTs = entry.timestamp;

      if (io) io.to(`mainUser:${mainUserId}`).emit('message:new', entry);
    }

    emitChats();
    saveChatsToDisk(mainUserId, chats).catch(console.error);
  });

  sock.ev.on('creds.update', async () => {
    if (sock.saveCreds) await sock.saveCreds().catch(console.error);
  });
}
