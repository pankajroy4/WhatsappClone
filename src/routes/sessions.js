const express = require('express');
const router = express.Router();
const Session = require('../models/Session');
const SessionManager = require('../services/sessionManager');

// Start a new session (generate QR)
router.post('/start', async (req, res) => {
  const { mainUserId, app } = req.body;
  if (!mainUserId) return res.status(400).json({ error: 'mainUserId required' });

  try {
    const sessionDoc = await SessionManager.createSession({ mainUserId, app });
    res.json({ sessionId: sessionDoc._id, status: sessionDoc.status });
  } catch (err) {
    console.error('create session failed', err);
    res.status(500).json({ error: 'failed to create session' });
  }
});

// List sessions for mainUserId
router.get('/', async (req, res) => {
  const { mainUserId } = req.query;
  if (!mainUserId) return res.status(400).json({ error: 'mainUserId required' });
  const sessions = await Session.find({ mainUserId }).lean();
  res.json(sessions);
});

module.exports = router;