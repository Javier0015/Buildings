import { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAuth } from '../middlewares/requireAuth.js';
import { whatsapp } from '../services/whatsapp/connection.js';
import { WhatsAppError } from '../services/whatsapp/verificationMessages.js';
import agendaAdmin from './agendaAdmin.js';
import assistantRoutes from './whatsappAssistant.js';
import inboxRoutes from './whatsappInbox.js';
import photoRoutes from './whatsappPhotos.js';

const router = Router();
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(requireAuth);
router.use(async (req, res, next) => {
  const { rows: [user] } = await pool.query('SELECT tipo_usuario FROM public.usuarios WHERE id=$1 AND activo=1', [req.auth.userId]);
  if (!user) return res.status(401).json({ message: 'La sesión ya no está disponible.' });
  if (user.tipo_usuario?.trim().toLowerCase() !== 'admin') return res.status(403).json({ message: 'Se requiere acceso de administrador.' });
  return next();
});

router.get('/estado', (_req, res) => res.json(whatsapp.snapshot()));
router.post('/conectar', (_req, res) => { whatsapp.connect(); res.status(202).json(whatsapp.snapshot()); });
router.post('/reconectar', (_req, res) => { whatsapp.connect(true); res.status(202).json(whatsapp.snapshot()); });
router.post('/volver-a-vincular', (_req, res) => { whatsapp.connect(true, true); res.status(202).json(whatsapp.snapshot()); });
router.post('/cerrar-sesion', (_req, res) => { whatsapp.logout(); res.status(202).json(whatsapp.snapshot()); });
router.use(inboxRoutes);
router.use(agendaAdmin);
router.use(assistantRoutes);
router.use(photoRoutes);
router.use((error, _req, res, next) => {
  if (error instanceof WhatsAppError) return res.status(error.status).json({ message: error.message });
  return next(error);
});

export default router;
