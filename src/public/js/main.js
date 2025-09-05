// Basic frontend: connect to socket, start session via REST and listen for qr
const socket = io();

document.getElementById('start').addEventListener('click', async () => {
  const mainUserId = document.getElementById('mainUserId').value.trim();
  if (!mainUserId) return alert('enter mainUserId');
  socket.emit('join', { mainUserId });

  // call REST to start session
  const resp = await fetch('/api/sessions/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mainUserId, app: 'Purepani' })
  });
  const json = await resp.json();
  console.log('session started', json);
});

socket.on('qr', ({ sessionId, qr }) => {
  const el = document.getElementById('qrarea');
  el.innerText = 'QR: ' + qr;
});

socket.on('session:authenticated', (data) => {
  alert('Session authenticated: ' + data.sessionId);
});

socket.on('message:new', (m) => console.log('incoming message', m));