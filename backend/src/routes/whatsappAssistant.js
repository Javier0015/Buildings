import { Router } from 'express';
import { pool } from '../config/db.js';
import { changeAttention } from '../services/whatsapp/attention.js';
import { notifyWhatsApp } from '../services/whatsapp/messageHistory.js';
import { WhatsAppError } from '../services/whatsapp/verificationMessages.js';

const router = Router();
const id = (value) => /^[1-9]\d{0,9}$/.test(String(value)) && Number(value) <= 2147483647 ? Number(value) : null;
const text = (value, limit) => typeof value === 'string' && value.trim().length <= limit && !value.includes('\0') ? value.trim() : null;

router.get('/configuracion', async (_req, res) => {
  const { rows: [settings] } = await pool.query('SELECT * FROM whatsapp.configuracion WHERE id=1');
  const { rows: asesores } = await pool.query(`SELECT c.id, p.telefono FROM whatsapp.conversaciones c JOIN whatsapp.contactos p ON p.id=c.contacto_id WHERE c.estado='pendiente' AND c.control='humano'`);
  res.json({ ...settings, asesores });
});

router.patch('/configuracion', async (req, res) => {
  const { asistente_activo } = req.body ?? {};
  if (typeof asistente_activo !== 'boolean') throw new WhatsAppError('Indica si el asistente debe estar activo.', 400);
  await pool.query('UPDATE whatsapp.configuracion SET asistente_activo=$1 WHERE id=1', [asistente_activo]);
  res.json({ asistente_activo });
});

router.post('/conversaciones/:id/devolver', async (req, res) => {
  const key = id(req.params.id);
  if (!key) throw new WhatsAppError('Conversacion invalida.',400);
  await changeAttention(key,'reactivar',req.auth.userId);
  notifyWhatsApp('atencion');
  res.json({ ok: true });
});

router.get('/catalogo', async (_req, res) => {
  const { rows } = await pool.query(`WITH unidades AS (
    SELECT p.id, p.tipo, p.nombre, d.estatus, d.precio FROM public.propiedad_control p
    LEFT JOIN LATERAL (SELECT estatus,precio FROM public.propiedad_detalle WHERE id_control=p.id ORDER BY id DESC LIMIT 1) d ON true
    WHERE p.tipo IN ('casa','local')
    UNION ALL
    SELECT h.id, 'habitacion', p.nombre || ' · Hab. ' || COALESCE(h.numero_habitacion,h.numero,h.id::text), h.estatus,h.precio
    FROM public.habitaciones h JOIN public.propiedad_control p ON p.id=h.id_control AND p.tipo='edificio'
  ) SELECT u.*,c.nombre_publico,c.ubicacion_publica,c.descripcion,c.servicios,c.requisitos,c.restricciones,c.amenidades,c.deposito,COALESCE(c.publicado,false) AS publicado
    FROM unidades u LEFT JOIN whatsapp.inmuebles_comerciales c ON (u.tipo='habitacion' AND c.habitacion_id=u.id) OR (u.tipo<>'habitacion' AND c.propiedad_id=u.id)
    ORDER BY u.tipo,u.nombre,u.id`);
  res.json(rows);
});

router.put('/catalogo/:tipo/:id', async (req, res) => {
  const { tipo } = req.params;
  const key = id(req.params.id);
  const { publicado, servicios } = req.body ?? {};
  const fields = ['nombre_publico','ubicacion_publica','descripcion'].map((name, index) => text(req.body?.[name], [100,180,400][index]));
  if (!key || !['casa','local','habitacion'].includes(tipo) || typeof publicado !== 'boolean' || fields.includes(null) ||
      (publicado && !fields[0]) || !Array.isArray(servicios) || servicios.length > 8 || servicios.some((value) => !text(value, 60))) {
    throw new WhatsAppError('Revisa los datos comerciales y escribe un nombre público para publicar.', 400);
  }
  const amenidades = req.body.amenidades;
  const requisitos = req.body.requisitos === undefined ? undefined : text(req.body.requisitos,500);
  const restricciones = req.body.restricciones === undefined ? undefined : text(req.body.restricciones,500);
  const deposito = req.body.deposito === undefined ? undefined : req.body.deposito === '' ? null : String(req.body.deposito);
  if (requisitos === null || restricciones === null ||
      (amenidades !== undefined && (!Array.isArray(amenidades) || amenidades.length > 8 || amenidades.some((item) => !text(item,60)))) ||
      (deposito != null && !/^\d{1,8}(?:\.\d{1,2})?$/.test(deposito))) {
    throw new WhatsAppError('Revisa los datos de requisitos, restricciones, amenidades y deposito.',400);
  }
  const room = tipo === 'habitacion';
  const unit = room ? await pool.query("SELECT 1 FROM public.habitaciones h JOIN public.propiedad_control p ON p.id=h.id_control AND p.tipo='edificio' WHERE h.id=$1",[key])
    : await pool.query('SELECT 1 FROM public.propiedad_control WHERE id=$1 AND tipo=$2',[key,tipo]);
  if (!unit.rowCount) throw new WhatsAppError('No se encontró el inmueble.',404);
  const column = room ? 'habitacion_id' : 'propiedad_id';
  await pool.query(`INSERT INTO whatsapp.inmuebles_comerciales(${column},nombre_publico,ubicacion_publica,descripcion,servicios,publicado,amenidades,requisitos,restricciones,deposito)
    VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::text[],'{}'),$8,$9,$10) ON CONFLICT (${column}) WHERE ${column} IS NOT NULL DO UPDATE SET
    nombre_publico=EXCLUDED.nombre_publico,ubicacion_publica=EXCLUDED.ubicacion_publica,descripcion=EXCLUDED.descripcion,servicios=EXCLUDED.servicios,publicado=EXCLUDED.publicado,
    amenidades=COALESCE($7,whatsapp.inmuebles_comerciales.amenidades),
    requisitos=COALESCE($8,whatsapp.inmuebles_comerciales.requisitos),
    restricciones=COALESCE($9,whatsapp.inmuebles_comerciales.restricciones),
    deposito=CASE WHEN $11 THEN EXCLUDED.deposito ELSE whatsapp.inmuebles_comerciales.deposito END`,
  [key,...fields,servicios.map((item)=>item.trim()),publicado,amenidades?.map((item)=>item.trim()),requisitos,restricciones,deposito,deposito !== undefined]);
  res.json({ ok: true });
});

export default router;
