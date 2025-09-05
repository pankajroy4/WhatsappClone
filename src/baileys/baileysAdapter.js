/**
 * Baileys adapter
 * - Creates sessions (QR flow)
 * - Persists authState to Mongo on creds update
 * - Restores sessions from Mongo on startup
 * - Exposes helpers: checkNumber, sendMessage
 *
 * Notes:
 * - In production you MUST encrypt the stored authState (use KMS or at-rest encryption).
 * - This file focuses on correctness & simplicity for learning; Baileys has many configs
 *   you can tune (logger, printQRInTerminal, etc.)
 */

const makeWASocket = require('@adiwajshing/baileys').default;
const { generateWAMessageFromContent, proto } = require('@adiwajshing/baileys');
const { v4: uuidv4 } = require('uuid');
const Session = require('../models/Session');

let io = null; // socket.io instance

function attachSocketInstance(socketIo) {
  io = socketIo;
}

const activeSockets = new Map(); // sessionId -> { sock, mainUserId }






// async function createSession({ mainUserId, app = 'unknown' }) {
//   // create DB record first
//   const sessionDoc = await Session.create({ mainUserId, app, status: 'qr' });

//   // create socket without auth (will produce QR)
//   const sock = makeWASocket({ printQRInTerminal: false });

//   // keep in-memory
//   activeSockets.set(sessionDoc._id.toString(), { sock, mainUserId });

//   sock.ev.on('connection.update', async (update) => {
//     const { qr, connection, lastDisconnect } = update;
//     if (qr) {
//       if (io) io.to(`mainUser:${mainUserId}`).emit('qr', { sessionId: sessionDoc._id.toString(), qr });
//     }
//     if (connection === 'open') {
//       console.log('Baileys connected for session', sessionDoc._id.toString());
//       sessionDoc.status = 'connected';
//       // We persist a minimal authState marker. Baileys emits `creds.update` with full credentials
//       await sessionDoc.save();
//       if (io) io.to(`mainUser:${mainUserId}`).emit('session:authenticated', { sessionId: sessionDoc._id.toString() });
//     }
//     if (connection === 'close') {
//       console.log('connection closed', lastDisconnect && lastDisconnect.error && lastDisconnect.error.output); // debug
//       sessionDoc.status = 'disconnected';
//       await sessionDoc.save();
//       if (io) io.to(`mainUser:${mainUserId}`).emit('session:disconnected', { sessionId: sessionDoc._id.toString() });
//     }
//   });

//   sock.ev.on('creds.update', async () => {
//     // persist current auth creds to DB
//     try {
//       // sock.authState is internal; however Baileys does not expose a single getter; but the creds are available via sock.auth?.creds
//       const creds = sock.auth?.creds || { savedAt: new Date().toISOString() };
//       sessionDoc.authState = { creds };
//       await sessionDoc.save();
//     } catch (err) {
//       console.error('failed to persist creds', err);
//     }
//   });


//   sock.ev.on('messages.upsert', (m) => {
//     if (io) io.to(`mainUser:${mainUserId}`).emit('message:new', m);
//   });

//   return sessionDoc;
// }








async function createSession({ mainUserId, app = 'unknown' }) {
  // create DB record first
  const sessionDoc = await Session.create({ mainUserId, app, status: 'qr' });

  // create socket without auth (will produce QR)
  const sock = makeWASocket({ printQRInTerminal: false });

  // keep in-memory
  activeSockets.set(sessionDoc._id.toString(), { sock, mainUserId });

  sock.ev.on('connection.update', async (update) => {
    const { qr, connection, lastDisconnect } = update;

    if (qr) {
      if (io) io.to(`mainUser:${mainUserId}`).emit('qr', { sessionId: sessionDoc._id.toString(), qr });
    }

    if (connection === 'open') {
      console.log('Baileys connected for session', sessionDoc._id.toString());
      sessionDoc.status = 'connected';
      await sessionDoc.save();
      if (io) io.to(`mainUser:${mainUserId}`).emit('session:authenticated', { sessionId: sessionDoc._id.toString() });
    }

    if (connection === 'close') {
      console.log('connection closed', lastDisconnect?.error?.output);
      sessionDoc.status = 'disconnected';
      await sessionDoc.save();
      if (io) io.to(`mainUser:${mainUserId}`).emit('session:disconnected', { sessionId: sessionDoc._id.toString() });
    }
  });

  sock.ev.on('creds.update', async () => {
    try {
      const authState = sock.authState;
      if (!authState) return;

      const serialized = {
        creds: authState.creds,
        keys: Object.fromEntries(
          Object.entries(authState.keys).map(([k, v]) => [
            k,
            v.toJSON ? v.toJSON() : v
          ])
        )
      };

      sessionDoc.authState = serialized;
      await sessionDoc.save();
    } catch (err) {
      console.error('failed to persist creds', err);
    }
  });

  sock.ev.on('messages.upsert', (m) => {
    if (io) io.to(`mainUser:${mainUserId}`).emit('message:new', m);
  });

  return sessionDoc;
}




// async function restoreSessionsFromDB() {
//   const sessions = await Session.find({ status: 'connected' });
//   for (const s of sessions) {
//     try {
//       // If we have authState stored, pass it to Baileys' auth param
//       const auth = s.authState && s.authState.creds ? { creds: s.authState.creds } : undefined;
//       const sock = makeWASocket({ auth });
//       activeSockets.set(s._id.toString(), { sock, mainUserId: s.mainUserId });

//       sock.ev.on('connection.update', (update) => {
//         const { connection } = update;
//         if (connection === 'close') {
//           console.log('session disconnected', s._id.toString());
//         }
//       });

//       sock.ev.on('creds.update', async () => {
//         try {
//           const creds = sock.auth?.creds || { savedAt: new Date().toISOString() };
//           await Session.updateOne({ _id: s._id }, { authState: { creds }, status: 'connected' });
//         } catch (err) {
//           console.error('failed to update creds during restore', err.message);
//         }
//       });

//       sock.ev.on('messages.upsert', (m) => {
//         if (io) io.to(`mainUser:${s.mainUserId}`).emit('message:new', m);
//       });

//       console.log('restored session', s._id.toString());
//     } catch (err) {
//       console.error('failed to restore session', s._id.toString(), err.message);
//       await Session.updateOne({ _id: s._id }, { status: 'disconnected' });
//     }
//   }
// }


async function restoreSessionsFromDB() {
  const sessions = await Session.find({ status: 'connected' });

  for (const s of sessions) {
    try {
      let sock;

      if (s.authState && s.authState.creds && s.authState.keys) {
        // build Baileys-compatible auth object
        const auth = {
          creds: s.authState.creds,
          keys: {
            get: (type, ids) => {
              const data = [];
              for (const id of ids) {
                const value = s.authState.keys?.[type]?.[id];
                if (value) data.push([id, value]);
              }
              return data;
            },
            set: (data) => {
              for (const [type, entries] of Object.entries(data)) {
                s.authState.keys[type] = s.authState.keys[type] || {};
                for (const [id, value] of entries) {
                  s.authState.keys[type][id] = value;
                }
              }
              // persist back to Mongo
              Session.updateOne(
                { _id: s._id },
                { authState: s.authState, status: 'connected' }
              ).catch(err => console.error('failed to persist keys', err.message));
            }
          }
        };

        sock = makeWASocket({ auth });
      } else {
        // no auth state saved → start fresh (QR will be generated)
        sock = makeWASocket();
      }

      activeSockets.set(s._id.toString(), { sock, mainUserId: s.mainUserId });

      sock.ev.on('connection.update', (update) => {
        const { connection } = update;
        if (connection === 'close') {
          console.log('session disconnected', s._id.toString());
        }
      });

      sock.ev.on('creds.update', async () => {
        try {
          const authState = sock.authState;
          if (!authState) return;

          const serialized = {
            creds: authState.creds,
            keys: Object.fromEntries(
              Object.entries(authState.keys).map(([k, v]) => [
                k,
                v.toJSON ? v.toJSON() : v
              ])
            )
          };

          await Session.updateOne(
            { _id: s._id },
            { authState: serialized, status: 'connected' }
          );
        } catch (err) {
          console.error('failed to update creds during restore', err.message);
        }
      });

      sock.ev.on('messages.upsert', (m) => {
        if (io) io.to(`mainUser:${s.mainUserId}`).emit('message:new', m);
      });

      console.log('restored session', s._id.toString());
    } catch (err) {
      console.error('failed to restore session', s._id.toString(), err.message);
      await Session.updateOne({ _id: s._id }, { status: 'disconnected' });
    }
  }
}







// helper to get socket by mainUserId (we assume one session per mainUser for now)
function getSocketByMainUser(mainUserId) {
  for (const [sessionId, meta] of activeSockets.entries()) {
    if (meta.mainUserId === mainUserId) return { sessionId, sock: meta.sock };
  }
  return null;
}

async function checkNumber(mainUserId, phone) {
  const found = getSocketByMainUser(mainUserId);
  if (!found) throw new Error('no active session for mainUser');
  const { sock } = found;
  // Baileys provides sock.onWhatsApp but some versions expose `sock.onWhatsApp` or `sock.query`.
  // We'll try onWhatsApp and fall back to a safe assumption if not available.
  if (typeof sock.onWhatsApp === 'function') {
    const res = await sock.onWhatsApp(phone);
    // res is an array of objects with '.exists' and 'jid'
    if (Array.isArray(res) && res.length > 0) return { exists: res[0].exists, jid: res[0].jid };
    return { exists: false };
  }
  // fallback: attempt to compose jid and assume not registered — the send will error otherwise
  return { exists: null };
}

async function sendText(mainUserId, toPhone, text) {
  const found = getSocketByMainUser(mainUserId);
  if (!found) throw new Error('no active session for mainUser');
  const { sock } = found;
  const jid = `${toPhone.replace(/[^0-9]/g, '')}@s.whatsapp.net`;
  // send message — Baileys sendMessage returns messageID etc.
  const res = await sock.sendMessage(jid, { text });
  return res;
}

module.exports = {
  attachSocketInstance,
  createSession,
  restoreSessionsFromDB,
  checkNumber,
  sendText,
  getActiveSockets: () => activeSockets,
};