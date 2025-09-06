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