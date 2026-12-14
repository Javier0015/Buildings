import 'dotenv/config';
import jwt from 'jsonwebtoken';

const secret = process.env.JWT_SECRET;
const issuer = 'buildings';

if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
  throw new Error('Configura JWT_SECRET con un valor aleatorio de al menos 32 bytes.');
}

export function signAccessToken(userId) {
  return jwt.sign({}, secret, {
    algorithm: 'HS256',
    expiresIn: '8h',
    issuer,
    subject: String(userId),
  });
}

export function verifyAccessToken(token) {
  const claims = jwt.verify(token, secret, { algorithms: ['HS256'], issuer });
  if (typeof claims.sub !== 'string' || !claims.sub) {
    throw new jwt.JsonWebTokenError('El token no identifica a un usuario.');
  }
  return claims;
}
