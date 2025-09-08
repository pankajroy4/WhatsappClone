import { makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import log from '../utils/logger.js';

export async function createBaileysSocket(authDir) {
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  let version;
  try {
    const v = await fetchLatestBaileysVersion();
    version = v.version ?? v;
  } catch (err) {
    log.warn('fetchLatestBaileysVersion failed, using default');
  }

  const sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    syncFullHistory: true,
    markOnlineOnConnect: true,
    browser: ['MacOS', 'Chrome', 'M3'],
  });

  return { sock, saveCreds, state };
}
