// ========== src/routes/auth.js ================
import express from 'express';
import jwt from 'jsonwebtoken';
const router = express.Router();

router.post('/token', (req, res) => {
  const { mainUserId } = req.body;
  if (!mainUserId) return res.status(400).json({ error: 'mainUserId required' });
  const token = jwt.sign({ mainUserId }, process.env.JWT_SECRET, { expiresIn: '12h' });
  res.json({ token });
});

export default router;