// High-level service that interacts with Baileys adapter and exposes helper functions
const baileysAdapter = require('../baileys/baileysAdapter');

function attachSocket(io) {
  baileysAdapter.attachSocketInstance(io);
}

module.exports = {
  attachSocket,
  ...baileysAdapter,
};