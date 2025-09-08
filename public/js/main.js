// // import { openDB } from 'https://cdn.jsdelivr.net/npm/idb@7/build/esm/index.js';
// import { openDB } from "https://unpkg.com/idb@7/build/index.js";

// let token = null;
// let socket = null;
// let currentChatId = null;
// let db = null;

// // ------------------- INIT DB -------------------
// async function initDB() {
//   db = await openDB("whatsapp-clone", 1, {
//     upgrade(db) {
//       if (!db.objectStoreNames.contains("chats")) {
//         db.createObjectStore("chats", { keyPath: "id" });
//       }
//       if (!db.objectStoreNames.contains("messages")) {
//         db.createObjectStore("messages", { keyPath: "id" });
//       }
//     },
//   });

//   console.log("✅ IndexedDB ready:", db.name, "version", db.version);
// }

// // ------------------- CACHE HELPERS -------------------
// async function saveChats(chats) {
//   // if (!db) return;
//   if (!db || !dbReady) return;
//   const tx = db.transaction("chats", "readwrite");
//   for (const c of chats) tx.store.put(c);
//   await tx.done;
// }

// async function getChats() {
//   if (!db || !dbReady) return [];
//   return await db.getAll("chats");
// }

// async function saveMessages(messages, chatId) {
//   if (!db) return;
//   const tx = db.transaction("messages", "readwrite");
//   for (const m of messages) {
//     const safeId = m?.key?.id || crypto.randomUUID();
//     tx.store.put({ ...m, id: safeId, chatId });
//   }
//   await tx.done;
// }

// async function getMessages(chatId) {
//   if (!db) return [];
//   const all = await db.getAll("messages");
//   return all.filter((m) => m.chatId === chatId);
// }

// // ------------------- TOKEN -------------------
// async function getToken(mainUserId) {
//   const r = await fetch("/api/auth/token", {
//     method: "POST",
//     headers: { "Content-Type": "application/json" },
//     body: JSON.stringify({ mainUserId }),
//   });
//   const j = await r.json();
//   token = j.token;
//   return token;
// }

// // ------------------- QR -------------------
// function renderQr(qrDataUrl) {
//   const el = document.getElementById("qrarea");
//   el.innerHTML = "";
//   const img = document.createElement("img");
//   img.src = qrDataUrl;
//   img.width = 250;
//   el.appendChild(img);
// }

// // ------------------- CHAT UI -------------------
// function renderChats(chats) {
//   const list = document.getElementById("chatList");
//   list.innerHTML = "";
//   if (!chats || !chats.length) {
//     list.innerHTML =
//       '<div style="padding:12px;color:#888;">No chats found</div>';
//     return;
//   }
//   chats.forEach((c) => {
//     const li = document.createElement("div");
//     li.className = "chat-item";
//     li.dataset.jid = c.id;
//     li.innerText = `${c.name || c.id} — ${c.lastMessage || ""}`;
//     li.addEventListener("click", () => {
//       currentChatId = c.id;
//       loadMessages(c.id);
//     });
//     list.appendChild(li);
//   });
// }

// function renderMessages(messages) {
//   const box = document.getElementById("messages");
//   box.innerHTML = "";
//   messages
//     .slice()
//     .reverse()
//     .forEach((m) => {
//       const d = document.createElement("div");
//       d.className = m.fromMe ? "msg me" : "msg them";
//       d.innerText = `${m.fromMe ? "You" : m.pushName || m.jid}: ${
//         m.text || "[media]"
//       }`;
//       box.appendChild(d);
//     });
//   box.scrollTop = box.scrollHeight;
// }

// // ------------------- LOAD -------------------
// async function loadChats() {
//   const cached = await getChats();
//   if (cached.length) renderChats(cached);

//   if (!token) return;
//   try {
//     const r = await fetch("/api/sessions/chats", {
//       headers: { Authorization: "Bearer " + token },
//     });
//     const j = await r.json();
//     if (j.chats) {
//       await saveChats(j.chats);
//       renderChats(j.chats);
//     }
//   } catch (err) {
//     console.error("loadChats error", err);
//   }
// }

// async function loadMessages(chatId) {
//   const cached = await getMessages(chatId);
//   if (cached.length) renderMessages(cached);

//   try {
//     const r = await fetch(
//       `/api/sessions/chats/${encodeURIComponent(chatId)}/messages`,
//       { headers: { Authorization: "Bearer " + token } }
//     );
//     const j = await r.json();
//     if (j.messages) {
//       await saveMessages(j.messages, chatId);
//       renderMessages(j.messages);
//     }
//   } catch (err) {
//     console.error("loadMessages error", err);
//   }
// }

// // ------------------- SOCKET -------------------
// function connectSocket() {
//   if (!token) return alert("No token");
//   socket = io({ auth: { token } });

//   socket.on("connect", () => console.log("socket connected"));

//   socket.on("qr", ({ qr }) => {
//     document.getElementById("status").innerText = "Scan QR";
//     renderQr(qr);
//   });

//   socket.on("ready", async () => {
//     document.getElementById("status").innerText = "Connected";
//     document.getElementById("qrarea").innerHTML = "";
//     await loadChats();
//   });

//   socket.on("chats:list", async (chats) => {
//     await saveChats(chats);
//     renderChats(chats);
//   });

//   socket.on("message:new", async (m) => {
//     await saveMessages([m], m.jid);
//     if (currentChatId && m.jid === currentChatId) {
//       const msgs = await getMessages(currentChatId);
//       renderMessages(msgs);
//     } else {
//       loadChats();
//     }
//   });
// }

// // ------------------- START SESSION -------------------
// async function startSession() {
//   if (!token) return;
//   try {
//     const r = await fetch("/api/sessions/start", {
//       method: "POST",
//       headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
//     });
//     const j = await r.json();
//     console.log("session start", j);
//   } catch (err) {
//     console.error("startSession error", err);
//   }
// }

// // ------------------- SEND TEXT -------------------
// async function sendMessage() {
//   let to = currentChatId || document.getElementById("sendTo")?.value.trim();
//   const text = document.getElementById("sendText").value.trim();

//   if (!to) return alert("Enter a number or select a chat");
//   if (!text) return alert("Enter a message");

//   if (!to.includes("@")) {
//     if (!to.startsWith("91")) to = "91" + to;
//     to = to + "@s.whatsapp.net";
//   }

//   try {
//     const r = await fetch("/api/messages/send", {
//       method: "POST",
//       headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
//       body: JSON.stringify({ number: to, text }),
//     });
//     const j = await r.json();
//     console.log("sent", j);
//     currentChatId = to;
//     await saveMessages([j], to);
//     loadMessages(currentChatId);
//     document.getElementById("sendText").value = "";
//   } catch (err) {
//     console.error("sendMessage error", err);
//   }
// }

// // ------------------- SEND FILE -------------------
// document.getElementById("fileUpload").addEventListener("change", async (e) => {
//   const file = e.target.files[0];
//   if (!file) return;

//   let to = currentChatId || document.getElementById("sendTo")?.value.trim();
//   if (!to) return alert("Enter a number or select a chat");

//   if (!to.includes("@")) {
//     if (!to.startsWith("91")) to = "91" + to;
//     to = to + "@s.whatsapp.net";
//   }

//   const formData = new FormData();
//   formData.append("file", file);
//   formData.append("number", to);
//   formData.append("caption", document.getElementById("sendText").value || "");

//   try {
//     const r = await fetch("/api/messages/send-media", {
//       method: "POST",
//       headers: { Authorization: "Bearer " + token },
//       body: formData,
//     });
//     const j = await r.json();
//     console.log("media sent", j);
//     currentChatId = to;
//     await saveMessages([j], to);
//     loadMessages(currentChatId);
//     e.target.value = "";
//   } catch (err) {
//     console.error("sendMedia error", err);
//   }
// });

// // ------------------- START APP FLOW -------------------
// async function startApp() {
//   const mainUserId = document.getElementById("mainUserId").value.trim();
//   if (!mainUserId) return alert("Enter user id");

//   await getToken(mainUserId);
//   connectSocket();
//   await startSession();
// }

// // ------------------- INIT -------------------
// let dbReady = false;
// window.addEventListener("DOMContentLoaded", async () => {
//   await initDB();
//   dbReady = true;
//   document.getElementById("startApp").addEventListener("click", startApp);
//   document.getElementById("sendBtn").addEventListener("click", sendMessage);
// });





// public/js/main.js
import { openDB } from "https://unpkg.com/idb@7/build/index.js";

let token = null;
let socket = null;
let currentChatId = null;
let db = null;

// ------------------- INIT DB -------------------
async function initDB() {
  db = await openDB("whatsapp-clone", 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("chats")) {
        db.createObjectStore("chats", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("messages")) {
        db.createObjectStore("messages", { keyPath: "id" });
      }
    },
  });
  console.log("✅ IndexedDB ready:", db.name, "version", db.version);
}

// ------------------- MESSAGE NORMALIZER -------------------
function normalizeMessage(m, chatId = null) {
  return {
    id: m.id || m.key?.id || crypto.randomUUID(),
    jid: m.jid || m.key?.remoteJid,
    text: m.text || m.message?.conversation || "[media]",
    fromMe: !!m.fromMe,
    pushName: m.pushName || null,
    timestamp: m.timestamp?.low || m.timestamp || Date.now(),
    type: m.type || m.message?.type || "text",
    url: m.url || null,
    chatId,
  };
}

// ------------------- CACHE HELPERS -------------------
async function saveChats(chats) {
  if (!db) return;
  const tx = db.transaction("chats", "readwrite");
  for (const c of chats) tx.store.put(c);
  await tx.done;
}

async function getChats() {
  if (!db) return [];
  return await db.getAll("chats");
}

async function saveMessages(messages, chatId = null) {
  if (!db) return;
  const tx = db.transaction("messages", "readwrite");
  for (const m of messages) tx.store.put(normalizeMessage(m, chatId));
  await tx.done;
}

async function getMessages(chatId) {
  if (!db) return [];
  const all = await db.getAll("messages");
  return all.filter((m) => m.chatId === chatId);
}

// ------------------- TOKEN -------------------
async function getToken(mainUserId) {
  const r = await fetch("/api/auth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mainUserId }),
  });
  const j = await r.json();
  token = j.token;
  return token;
}

// ------------------- QR -------------------
function renderQr(qrDataUrl) {
  const el = document.getElementById("qrarea");
  el.innerHTML = "";
  const img = document.createElement("img");
  img.src = qrDataUrl;
  img.width = 250;
  el.appendChild(img);
}

// ------------------- CHAT UI -------------------
function renderChats(chats) {
  const list = document.getElementById("chatList");
  list.innerHTML = "";
  if (!chats || !chats.length) {
    list.innerHTML =
      '<div style="padding:12px;color:#888;">No chats found</div>';
    return;
  }
  chats.forEach((c) => {
    const li = document.createElement("div");
    li.className = "chat-item";
    li.dataset.jid = c.id;
    li.innerText = `${c.name || c.id} — ${c.lastMessage || ""}`;
    li.addEventListener("click", () => {
      currentChatId = c.id;
      console.log("in load message")
      loadMessages(c.id);
    });
    list.appendChild(li);
  });
}

function renderMessages(messages) {
  const box = document.getElementById("messages");
  box.innerHTML = "";
  messages
    .slice()
    .reverse()
    .forEach((m) => {
      const d = document.createElement("div");
      d.className = m.fromMe ? "msg me" : "msg them";
      d.innerText = `${m.fromMe ? "You" : m.pushName || m.jid}: ${
        m.text || "[media]"
      }`;
      box.appendChild(d);
    });
  box.scrollTop = box.scrollHeight;
}

// ------------------- LOAD -------------------
async function loadChats() {
  const cached = await getChats();
  if (cached.length) renderChats(cached);
  
  if (!token) return;
  try {
    const r = await fetch("/api/sessions/chats", {
      headers: { Authorization: "Bearer " + token },
    });
    const j = await r.json();
    if (j.chats) {
      await saveChats(j.chats);
      renderChats(j.chats);
    }
  } catch (err) {
    console.error("loadChats error", err);
  }
}

async function loadMessages(chatId) {
  const cached = await getMessages(chatId);
  if (cached.length) renderMessages(cached);

  try {
    const r = await fetch(
      `/api/sessions/chats/${encodeURIComponent(chatId)}/messages`,
      {
        headers: { Authorization: "Bearer " + token },
      }
    );
    const j = await r.json();
    if (j.messages) {
      await saveMessages(j.messages, chatId);
      console.log("saving and rendering")
      console.log(j.messages)
      renderMessages(j.messages);
    }
  } catch (err) {
    console.error("loadMessages error", err);
  }
}

// ------------------- SOCKET -------------------
function connectSocket() {
  if (!token) return alert("No token");
  socket = io({ auth: { token } });

  socket.on("connect", () => console.log("socket connected"));

  socket.on("qr", ({ qr }) => {
    document.getElementById("status").innerText = "Scan QR";
    renderQr(qr);
  });

  socket.on("ready", async () => {
    document.getElementById("status").innerText = "Connected";
    document.getElementById("qrarea").innerHTML = "";
    await loadChats();
  });

  socket.on("chats:list", async (chats) => {
    await saveChats(chats);
    renderChats(chats);
  });

  socket.on("message:new", async (m) => {
    await saveMessages([m], m.jid);
    if (currentChatId && m.jid === currentChatId) {
      const msgs = await getMessages(currentChatId);
      renderMessages(msgs);
    } else {
      loadChats();
    }
  });
}

// ------------------- START SESSION -------------------
async function startSession() {
  if (!token) return;
  try {
    const r = await fetch("/api/sessions/start", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
    });
    const j = await r.json();
    console.log("session start", j);
  } catch (err) {
    console.error("startSession error", err);
  }
}

// ------------------- SEND TEXT -------------------
async function sendMessage() {
  let to = currentChatId || document.getElementById("sendTo")?.value.trim();
  const text = document.getElementById("sendText").value.trim();
  if (!to) return alert("Enter a number or select a chat");
  if (!text) return alert("Enter a message");

  if (!to.includes("@")) {
    if (!to.startsWith("91")) to = "91" + to;
    to = to + "@s.whatsapp.net";
  }

  try {
    const r = await fetch("/api/messages/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({ number: to, text }),
    });
    const j = await r.json();
    console.log("sent", j);

    currentChatId = to;
    if (j.result) await saveMessages([j.result], to);
    loadMessages(currentChatId);
    document.getElementById("sendText").value = "";
  } catch (err) {
    console.error("sendMessage error", err);
  }
}

// ------------------- SEND FILE -------------------
document
  .getElementById("fileUpload")
  .addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    let to = currentChatId || document.getElementById("sendTo")?.value.trim();
    if (!to) return alert("Enter a number or select a chat");

    if (!to.includes("@")) {
      if (!to.startsWith("91")) to = "91" + to;
      to = to + "@s.whatsapp.net";
    }

    const formData = new FormData();
    formData.append("file", file);
    formData.append("number", to);
    formData.append("caption", document.getElementById("sendText").value || "");

    try {
      const r = await fetch("/api/messages/send-media", {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
        body: formData,
      });
      const j = await r.json();
      console.log("media sent", j);

      currentChatId = to;
      if (j.result) await saveMessages([j.result], to);
      loadMessages(currentChatId);
      e.target.value = "";
    } catch (err) {
      console.error("sendMedia error", err);
    }
  });

// ------------------- START APP FLOW -------------------
async function startApp() {
  const mainUserId = document.getElementById("mainUserId").value.trim();
  if (!mainUserId) return alert("Enter user id");

  await getToken(mainUserId);
  connectSocket();
  await startSession();
}

// ------------------- INIT -------------------
window.addEventListener("DOMContentLoaded", async () => {
  await initDB();
  loadChats();
  document.getElementById("startApp").addEventListener("click", startApp);
  document.getElementById("sendBtn").addEventListener("click", sendMessage);
});









