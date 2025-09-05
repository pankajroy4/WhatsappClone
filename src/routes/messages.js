const express = require('express');
const router = express.Router();
const SessionManager = require('../services/sessionManager');

// Check if number is on WhatsApp
router.post('/check-number', async (req, res) => {
  const { mainUserId, phone } = req.body;
  if (!mainUserId || !phone) return res.status(400).json({ error: 'mainUserId and phone required' });
  try {
    const info = await SessionManager.checkNumber(mainUserId, phone);
    res.json(info);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Send text message one-to-one
router.post('/send', async (req, res) => {
  const { mainUserId, phone, text } = req.body;
  if (!mainUserId || !phone || !text) return res.status(400).json({ error: 'mainUserId, phone and text required' });
  try {
    const result = await SessionManager.sendText(mainUserId, phone, text);
    res.json({ ok: true, result });
  } catch (err) {
    console.error('send failed', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;