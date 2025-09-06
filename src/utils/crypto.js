import crypto from 'crypto';

const TAG_LEN = 16;
const IV_LEN = 12;

function getKey() {
  const k = process.env.AUTH_ENC_KEY;
  if (!k) throw new Error('AUTH_ENC_KEY missing');
  if (/^[0-9a-fA-F]{64}$/.test(k)) return Buffer.from(k, 'hex');
  if (/^[A-Za-z0-9+/=]+$/.test(k)) return Buffer.from(k, 'base64');
  const buf = Buffer.alloc(32); buf.write(k); return buf;
}

export function encryptObject(obj) {
  const text = JSON.stringify(obj);
  const iv = crypto.randomBytes(IV_LEN);
  const key = getKey();
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LEN });
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

export function decryptObject(b64) {
  if (!b64) return null;
  const raw = Buffer.from(b64, 'base64');
  const iv = raw.slice(0, IV_LEN);
  const tag = raw.slice(IV_LEN, IV_LEN + TAG_LEN);
  const encrypted = raw.slice(IV_LEN + TAG_LEN);
  const key = getKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LEN });
  decipher.setAuthTag(tag);
  const out = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return JSON.parse(out.toString('utf8'));
}