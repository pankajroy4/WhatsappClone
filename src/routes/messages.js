// =============== src/routes/messages.js ==================
import express from 'express';
import multer from 'multer';
import { requireAuth } from '../middleware/auth.js';
import sessionService from '../services/sessionManager.js';

const upload = multer({ storage: multer.memoryStorage() });
const router = express.Router();

router.post('/check-number', requireAuth, async (req, res) => {
  const mainUserId = req.user.mainUserId;
  const { number } = req.body;
  if (!number) return res.status(400).json({ error: 'number required' });
  const s = sessionService.getSession(mainUserId);
  if (!s?.sock) return res.status(400).json({ error: 'no active session' });
  try {
    if (typeof s.sock?.isOnWhatsApp === 'function') {
      const info = await s.sock.isOnWhatsApp(number);
      return res.json(info);
    }
    if (typeof s.sock?.onWhatsApp === 'function') {
      const j = number.includes('@') ? number : number + '@s.whatsapp.net';
      const arr = await s.sock.onWhatsApp(j);
      const first = Array.isArray(arr) && arr[0] ? arr[0] : null;
      return res.json({ exists: !!first?.exists, jid: first?.jid || null });
    }
    return res.json({ exists: null });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/send', requireAuth, async (req, res) => {
  const mainUserId = req.user.mainUserId; const { number, text } = req.body;
  if (!number || !text) return res.status(400).json({ error: 'number and text required' });
  try {
    const result = await sessionService.sendText(mainUserId, number, text);
    res.json({ ok: true, result });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/send-media', requireAuth, upload.single('file'), async (req, res) => {
  const mainUserId = req.user.mainUserId; const { number, caption } = req.body;
  if (!number) return res.status(400).json({ error: 'number required' });
  if (!req.file) return res.status(400).json({ error: 'file required' });
  try {
    const result = await sessionService.sendMedia(mainUserId, number, req.file.buffer, req.file.mimetype, req.file.originalname, caption);
    res.json({ ok: true, result });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/list-chats', requireAuth, async (req, res) => {
  const mainUserId = req.user.mainUserId;
  const chats = sessionService.getChats(mainUserId);
  res.json(chats);
});


// GET /api/chats/:mainUserId
router.get('/:mainUserId', (req, res) => {
  try {
    const { mainUserId } = req.params;
    const data = sessionService.getChats(mainUserId);
    return res.json(data);
  } catch (err) {
    console.error('Error in /api/chats', err);
    res.status(500).json({ error: 'failed to fetch chats' });
  }
});


export default router;