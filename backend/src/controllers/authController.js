import bcrypt from 'bcryptjs';
import { pool } from '../config/db.js';
import { signAccessToken } from '../config/jwt.js';

const dummyHash = bcrypt.hashSync('unused-login-password', 10);
const bcryptHash = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

export async function getSession(req, res) {
  const { rows: [usuario] } = await pool.query(
    'SELECT id, usuario, tipo_usuario FROM public.usuarios WHERE id = $1 AND activo = 1',
    [req.auth.userId],
  );

  res.set('Cache-Control', 'no-store');
  if (!usuario) return res.status(401).json({ message: 'La sesión ya no está disponible.' });
  return res.json({ usuario });
}

export async function login(req, res) {
  const { usuario, password } = req.body ?? {};

  if (typeof usuario !== 'string' || !usuario.trim() || usuario.includes('\0') ||
      typeof password !== 'string' || !password || bcrypt.truncates(password)) {
    return res.status(400).json({ message: 'Ingresa un usuario y una contraseña válida de hasta 72 bytes.' });
  }

  const { rows } = await pool.query(
    `SELECT id, usuario, password, tipo_usuario
       FROM public.usuarios
      WHERE usuario = $1 AND activo = 1
      LIMIT 2`,
    [usuario.trim()],
  );

  const account = rows.length === 1 ? rows[0] : undefined;
  const hash = account && bcryptHash.test(account.password) ? account.password : null;
  const matches = await bcrypt.compare(password, hash ?? dummyHash);
  if (!hash || !matches) {
    return res.status(401).json({ message: 'Usuario o contraseña incorrectos.' });
  }

  res.set('Cache-Control', 'no-store');
  return res.json({
    token: signAccessToken(account.id),
    usuario: { id: account.id, usuario: account.usuario, tipo_usuario: account.tipo_usuario },
  });
}
