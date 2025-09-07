let token = null;
let socket = null;
let currentChatId = null;

// ------------------- TOKEN -------------------
async function getToken(mainUserId) {
  const r = await fetch('/api/auth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mainUserId })
  });
  const j = await r.json();
  token = j.token;
  return token;
}

// ------------------- QR -------------------
function renderQr(qrDataUrl) {
  const el = document.getElementById('qrarea');
  el.innerHTML = '';
  const img = document.createElement('img');
  img.src = qrDataUrl;
  img.width = 250;
  el.appendChild(img);
}

// ------------------- CHAT UI -------------------
function renderChats(chats) {
  const list = document.getElementById('chatList');
  list.innerHTML = '';
  if (!chats || !chats.length) {
    list.innerHTML = '<div style="padding:12px;color:#888;">No chats found</div>';
    return;
  }
  chats.forEach(c => {
    const li = document.createElement('div');
    li.className = 'chat-item';
    li.dataset.jid = c.id;  // store jid
    li.innerText = `${c.name || c.id} — ${c.lastMessage || ''}`;
    li.addEventListener('click', () => {
      currentChatId = c.id;
      loadMessages(c.id);
    });
    list.appendChild(li);
  });
}

function renderMessages(messages) {
  const box = document.getElementById('messages');
  box.innerHTML = '';
  messages.slice().reverse().forEach(m => {
    const d = document.createElement('div');
    d.className = m.fromMe ? 'msg me' : 'msg them';
    d.innerText = `${m.fromMe ? 'You' : m.pushName || m.jid}: ${m.text || '[media]'}`;
    box.appendChild(d);
  });
  box.scrollTop = box.scrollHeight;
}

// ------------------- LOAD -------------------
async function loadChats() {
  if (!token) return;
  try {
    const r = await fetch('/api/sessions/chats', {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    const j = await r.json();
    debugger
    renderChats(j.chats || []);
  } catch (err) {
    console.error('loadChats error', err);
  }
}

async function loadMessages(chatId) {
  currentChatId = chatId;
  try {
    const r = await fetch(`/api/sessions/chats/${encodeURIComponent(chatId)}/messages`, {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    const j = await r.json();
    renderMessages(j.messages || []);
  } catch (err) {
    console.error('loadMessages error', err);
  }
}

// ------------------- SOCKET -------------------
function connectSocket() {
  if (!token) return alert('No token');
  socket = io({ auth: { token } });

  socket.on('connect', () => console.log('socket connected'));

  socket.on('qr', ({ qr }) => {
    document.getElementById('status').innerText = 'Scan QR';
    renderQr(qr);
  });

  socket.on('ready', () => {
    document.getElementById('status').innerText = 'Connected';
    document.getElementById('qrarea').innerHTML = ''; // remove QR if ready
    loadChats(); // load chat list automatically
  });

  socket.on('chats:list', (chats) => renderChats(chats));

  socket.on('message:new', (m) => {
    if (currentChatId && m.jid === currentChatId) loadMessages(currentChatId);
    else loadChats();
  });
}

// ------------------- START SESSION -------------------
async function startSession() {
  if (!token) return;
  try {
    const r = await fetch('/api/sessions/start', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + token
      }
    });
    const j = await r.json();
    console.log('session start', j);
  } catch (err) {
    console.error('startSession error', err);
  }
}

// ------------------- SEND TEXT -------------------
async function sendMessage() {
  let to = currentChatId || document.getElementById('sendTo')?.value.trim();
  const text = document.getElementById('sendText').value.trim();

  if (!to) return alert('Enter a number or select a chat');
  if (!text) return alert('Enter a message');

  // Auto prefix +91 if not jid
  if (!to.includes('@')) {
    if (!to.startsWith('91')) to = '91' + to;
    to = to + '@s.whatsapp.net';
  }

  try {
    const r = await fetch('/api/messages/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + token
      },
      body: JSON.stringify({ number: to, text })
    });
    const j = await r.json();
    console.log('sent', j);
    currentChatId = to;
    loadMessages(currentChatId);
    document.getElementById('sendText').value = '';
  } catch (err) {
    console.error('sendMessage error', err);
  }
}

// ------------------- SEND FILE -------------------
document.getElementById('fileUpload').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  let to = currentChatId || document.getElementById('sendTo')?.value.trim();
  if (!to) return alert('Enter a number or select a chat');

  if (!to.includes('@')) {
    if (!to.startsWith('91')) to = '91' + to;
    to = to + '@s.whatsapp.net';
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('number', to);
  formData.append('caption', document.getElementById('sendText').value || '');

  try {
    const r = await fetch('/api/messages/send-media', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token },
      body: formData
    });
    const j = await r.json();
    console.log('media sent', j);
    currentChatId = to;
    loadMessages(currentChatId);
    e.target.value = '';
  } catch (err) {
    console.error('sendMedia error', err);
  }
});

// ------------------- START APP FLOW -------------------
async function startApp() {
  const mainUserId = document.getElementById('mainUserId').value.trim();
  if (!mainUserId) return alert('Enter user id');

  await getToken(mainUserId);   // fetch JWT
  connectSocket();              // open socket
  await startSession();         // request session (QR or ready)
}

// ------------------- INIT -------------------
window.addEventListener('DOMContentLoaded', () => {
  document.getElementById('startApp').addEventListener('click', startApp);
  document.getElementById('sendBtn').addEventListener('click', sendMessage);
});
