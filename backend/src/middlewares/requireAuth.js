import { verifyAccessToken } from '../config/jwt.js';

export function requireAuth(req, res, next) {
  const match = req.get('authorization')?.match(/^Bearer +([^\s]+)$/i);
  if (!match) {
    return res.set('WWW-Authenticate', 'Bearer').status(401).json({ message: 'Se requiere un token de acceso.' });
  }

  try {
    const { sub } = verifyAccessToken(match[1]);
    req.auth = { userId: sub };
  } catch {
    return res.set('WWW-Authenticate', 'Bearer error="invalid_token"').status(401).json({ message: 'Token inválido o vencido.' });
  }

  return next();
}
