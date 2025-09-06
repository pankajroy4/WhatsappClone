// ============== src/middleware/auth.js ===============
import jwt from 'jsonwebtoken';
export function requireAuth(req, res, next) {
  const auth = req.headers['authorization'];
  if (!auth) return res.status(401).json({ error: 'missing authorization header' });
  const m = auth.match(/^Bearer (.+)$/);
  if (!m) return res.status(401).json({ error: 'invalid authorization header' });
  const token = m[1];
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.user = payload;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'invalid token' });
  }
}