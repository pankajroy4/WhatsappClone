// ============== src/baileys/baileysAdapter.js ========================
import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from "@whiskeysockets/baileys";
import pino from "pino";
import fs from "fs";
import path from "path";
import { io } from "../index.js";

// Create a new Baileys connection for a user
export async function createBaileysConnection(
  { onCredsUpdate, onMessageUpsert, onMessageUpdate },
  mainUserId
) {
  // Ensure auth folder exists
  const authDir = path.resolve(`./auth/${mainUserId}`);
  if (!fs.existsSync(authDir)) {
    fs.mkdirSync(authDir, { recursive: true });
  }

  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();
  console.log('Using WA version', version, 'isLatest', isLatest);

  const sock = makeWASocket({
    version,
    logger: pino({ level: "silent" }),
    auth: state,
    printQRInTerminal: false,
  });

  // Handle connection updates
  sock.ev.on("connection.update", (update) => {
    const { connection, qr, lastDisconnect } = update;

    if (qr) {
      console.log("📲 QR generated for", mainUserId);
      // 🔴 Push QR to frontend via socket
      io.to(mainUserId).emit("qr", { qr });
    }

    if (connection === "close") {
      const reason = lastDisconnect?.error?.output?.statusCode;
      console.log("❌ Connection closed for", mainUserId, reason);

      if (reason !== DisconnectReason.loggedOut) {
        console.log("🔄 Reconnecting for", mainUserId);
        createBaileysConnection(
          { onCredsUpdate, onMessageUpsert, onMessageUpdate },
          mainUserId
        );
      } else {
        console.log("🚪 Logged out:", mainUserId);
      }
    }

    if (connection === "open") {
      console.log("✅ WhatsApp connected for", mainUserId);
      // 🔴 Notify frontend that session is ready
      io.to(mainUserId).emit("ready");
    }
  });

  // Save creds to disk
  sock.ev.on("creds.update", async (creds) => {
    await saveCreds();
    if (onCredsUpdate) onCredsUpdate(creds);
  });

  // Pass message events
  if (onMessageUpsert) sock.ev.on("messages.upsert", onMessageUpsert);
  if (onMessageUpdate) sock.ev.on("messages.update", onMessageUpdate);

  return sock;
}
