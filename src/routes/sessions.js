// ============== src/routes/sessions.js 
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

export default router;