import fs from 'fs/promises';
import path from 'path';

export async function saveChatsToDisk(mainUserId, chats) {
  const file = path.join(process.cwd(), 'auth', mainUserId, 'chats.json');
  await fs.writeFile(file, JSON.stringify(Array.from(chats.entries())), 'utf-8');
}

export async function loadChatsFromDisk(mainUserId) {
  const file = path.join(process.cwd(), 'auth', mainUserId, 'chats.json');
  try {
    const data = await fs.readFile(file, 'utf-8');
    return new Map(JSON.parse(data));
  } catch (e) {
    return new Map();
  }
}
