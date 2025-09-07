import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import sessionService from '../services/sessionManager.js';
const router = express.Router();

// Start/create session for user
router.post('/start', requireAuth, async (req, res) => {
  const mainUserId = req.user.mainUserId;
  try {
    await sessionService.createSession(mainUserId);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/status', requireAuth, (req, res) => {
  const mainUserId = req.user.mainUserId;
  const s = sessionService.getSession(mainUserId);
  if (!s) return res.json({ connected: false });
  return res.json({ connected: s.isReady, hasQr: !!s.qr });
});

// Return chats for authenticated user (from in-memory cache)
router.get('/chats', requireAuth, (req, res) => {
  const mainUserId = req.user.mainUserId;
  try {
    const chats = sessionService.getChats(mainUserId);
    res.json({ chats });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Get recent messages for a chat
router.get('/chats/:chatId/messages', requireAuth, (req, res) => {
  const mainUserId = req.user.mainUserId;
  const chatId = req.params.chatId;
  try {
    const messages = sessionService.getMessages(mainUserId, chatId);
    res.json({ messages });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

export default router;