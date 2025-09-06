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

  socket.on('message:new', ({ jid, text, from }) => {
    const el = document.getElementById('chatList');
    const div = document.createElement('div');
    console.log(jid,text,from)
    div.innerText = `${from==='me'?'You':jid}: ${text}` || "hello";
    el.appendChild(div);
  });


  socket.on('message:update', (u) => {
    const ev = document.getElementById('events');
    const div = document.createElement('div');
    ev.innerText = (ev.innerText || '') + 'update: ' + JSON.stringify(u) + '';
    // ev.appendChild(div);
  });

  socket.on('chats:list', (chats) => {
    const list = document.getElementById('chat-list');
    list.innerHTML = '';
    console.log(chats)
    chats.forEach(c => {
      const li = document.createElement('li');
      li.innerText = `${c.name || c.id.user}`;
      list.appendChild(li);
    });
  });


  socket.on('chats:init', (data) => {
    const chatsEl = document.getElementById('chat-list');
    chatsEl.innerHTML = '';

    data.forEach(({ chat, messages }) => {
      const chatDiv = document.createElement('div');
      chatDiv.className = 'chat';

      // Show chat name or ID
      chatDiv.innerHTML = `<h3>${chat.name || chat.id}</h3>`;

      // Show messages
      const msgList = document.createElement('div');
      messages.forEach(m => {
        const msgEl = document.createElement('div');
        msgEl.innerText = `${m.from === 'me' ? 'You' : m.pushName || m.jid}: ${m.text}`;
        msgList.appendChild(msgEl);
      });

      chatDiv.appendChild(msgList);
      chatsEl.appendChild(chatDiv);
    });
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






// let token = null;
// let socket = null;

// async function getToken(mainUserId) {
//   const r = await fetch('/api/auth/token', { method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({ mainUserId }) });
//   const j = await r.json(); token = j.token; return token;
// }

// function connectSocket(mainUserId) {
//   socket = io({ auth: { token } });

//   socket.on('connect', () => console.log('connected'));

//   socket.on('qr', ({ qr }) => {
//     document.getElementById('events').innerText += 'QR received\n';
//   });

//   socket.on('ready', () => document.getElementById('events').innerText += 'Session ready\n');

//   socket.on('chats:list', (chats) => {
//     const el = document.getElementById('chatList');
//     el.innerHTML = '';
//     for (let jid in chats) {
//       const div = document.createElement('div');
//       div.innerText = jid;
//       div.onclick = () => loadMessages(jid, chats[jid]);
//       el.appendChild(div);
//     }
//   });

//   socket.on('message:new', ({ jid, text, from }) => {
//     const el = document.getElementById('messages');
//     const div = document.createElement('div');
//     div.innerText = `${from === 'me' ? 'You' : jid}: ${text}`;
//     el.appendChild(div);
//   });
// }

// function loadMessages(jid, messages) {
//   const el = document.getElementById('messages');
//   el.innerHTML = '';
//   messages.forEach(m => {
//     const div = document.createElement('div');
//     div.innerText = `${m.from === 'me' ? 'You' : jid}: ${m.text}`;
//     el.appendChild(div);
//   });
// }

// document.getElementById('join').addEventListener('click', async () => {
//   const mainUserId = document.getElementById('mainUserId').value.trim();
//   if (!mainUserId) return alert('enter id');
//   await getToken(mainUserId); connectSocket(mainUserId);
// });

// document.getElementById('sendBtn').addEventListener('click', async () => {
//   const number = document.getElementById('phoneSend').value.trim();
//   const text = document.getElementById('textSend').value.trim();
//   socket.emit('send', { to: number, text });
// });



