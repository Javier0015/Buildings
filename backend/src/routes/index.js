import { Router } from 'express';
import { getSession, login } from '../controllers/authController.js';
import { getDashboard } from '../controllers/dashboardController.js';
import { createProperty, requireActivePropertyUser } from '../controllers/propertyController.js';
import { deleteProperty, downloadPropertyDocument, listProperties, listRooms, replacePropertyDocument, updateProperty, updateRoom } from '../controllers/propertyAdministration.js';
import { downloadPaymentReceipt, listPayments, registerPayment } from '../controllers/paymentsController.js';
import { requireAuth } from '../middlewares/requireAuth.js';
import agendaPublic from './agendaPublic.js';
import whatsappRoutes from './whatsapp.js';

const router = Router();

router.post('/auth/login', login);
router.get('/auth/me', requireAuth, getSession);
router.get('/dashboard', requireAuth, getDashboard);
router.use('/propiedades', requireAuth, requireActivePropertyUser);
router.get('/propiedades', listProperties);
router.post('/propiedades', createProperty);
router.patch('/propiedades/:id', updateProperty);
router.delete('/propiedades/:id', deleteProperty);
router.get('/propiedades/:id/habitaciones', listRooms);
router.patch('/propiedades/:id/habitaciones/:roomId', updateRoom);
router.get('/propiedades/:id/documentos/:field', downloadPropertyDocument);
router.patch('/propiedades/:id/documentos/:field', replacePropertyDocument);
router.get('/propiedades/:id/habitaciones/:roomId/documentos/:field', downloadPropertyDocument);
router.patch('/propiedades/:id/habitaciones/:roomId/documentos/:field', replacePropertyDocument);
router.use('/pagos', requireAuth, requireActivePropertyUser);
router.get('/pagos', listPayments);
router.post('/pagos', registerPayment);
router.get('/pagos/:id/comprobante', downloadPaymentReceipt);
router.use('/visita',agendaPublic);
router.use('/whatsapp', whatsappRoutes);

export default router;
