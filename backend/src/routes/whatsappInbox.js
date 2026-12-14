
import { Router } from 'express';
import { pool } from '../config/db.js';
import { changeAttention } from '../services/whatsapp/attention.js';
import { notifyWhatsApp } from '../services/whatsapp/messageHistory.js';
import { whatsapp } from '../services/whatsapp/connection.js';
import { WhatsAppError } from '../services/whatsapp/verificationMessages.js';
import { publishedPhoto } from '../services/whatsapp/commercialPhotos.js';

const router = Router();
const key = (value) => {
  if (!/^[1-9]\d{0,17}$/.test(String(value))) throw new WhatsAppError('Identificador inválido.',400);
  return String(value);
};

router.get('/conversaciones',async (req,res) => {
  const filter = req.query.estado ?? 'todas';
  if (!['todas','automatica','espera','humana','finalizada'].includes(filter)) throw new WhatsAppError('Estado inválido.',400);
  const { rows: counts } = await pool.query('SELECT atencion,count(*)::int AS total FROM whatsapp.conversaciones GROUP BY atencion');
  const { rows } = await pool.query(`SELECT c.id,c.atencion,c.responsable_id,c.solicitada_en,c.ultimo_mensaje_en,p.nombre,p.telefono,p.foto_perfil,
    s.datos->>'tipo' AS categoria,i.nombre_publico AS inmueble,
    last.texto AS ultimo, (SELECT count(*)::int FROM whatsapp.mensajes m WHERE m.conversacion_id=c.id AND m.origen='cliente' AND m.leido_en IS NULL) AS sin_leer
    FROM whatsapp.conversaciones c JOIN whatsapp.contactos p ON p.id=c.contacto_id
    LEFT JOIN whatsapp.estados_conversacion s ON s.conversacion_id=c.id
    LEFT JOIN whatsapp.inmuebles_comerciales i ON i.id::text=s.datos->>'id'
    LEFT JOIN LATERAL (SELECT texto FROM whatsapp.mensajes WHERE conversacion_id=c.id ORDER BY id DESC LIMIT 1) last ON true
    WHERE ($1='todas' OR c.atencion=$1)
    ORDER BY (c.atencion='espera') DESC, CASE WHEN c.atencion='espera' THEN c.solicitada_en END ASC NULLS LAST,c.ultimo_mensaje_en DESC NULLS LAST,c.id DESC LIMIT 100`,[filter]);
  res.json({ conversaciones:rows,contadores:Object.fromEntries(counts.map(({atencion,total})=>[atencion,total])), usuario:req.auth.userId });
});

router.get('/conversaciones/:id',async (req,res) => {
  const id = key(req.params.id);
  const { rows:[row] } = await pool.query(`SELECT c.*,p.nombre,p.telefono,p.foto_perfil,p.notas,u.usuario,s.datos,i.nombre_publico AS inmueble
    FROM whatsapp.conversaciones c JOIN whatsapp.contactos p ON p.id=c.contacto_id
    LEFT JOIN public.usuarios u ON u.id=c.responsable_id
    LEFT JOIN whatsapp.estados_conversacion s ON s.conversacion_id=c.id
    LEFT JOIN whatsapp.inmuebles_comerciales i ON i.id::text=s.datos->>'id' WHERE c.id=$1`,[id]);
  if (!row) throw new WhatsAppError('No encontramos la conversación.',404);
  const before = req.query.antes ? key(req.query.antes) : null;
  const consulted = [...new Set((row.datos?.historial ?? []).filter((entry)=>/^inmueble:[1-9]\d{0,17}$/.test(entry)).map((entry)=>entry.slice(9)))];
  const [messages,audit,visits,photos,history] = await Promise.all([
    pool.query(`SELECT m.id,m.origen,m.texto,m.envio,m.creado_en,f.archivo AS foto FROM whatsapp.mensajes m LEFT JOIN whatsapp.fotografias_comerciales f ON f.id=m.foto_comercial_id WHERE m.conversacion_id=$1 AND ($2::bigint IS NULL OR m.id<$2) ORDER BY m.id DESC LIMIT 100`,[id,before]),
    pool.query('SELECT anterior,nuevo,motivo,usuario_id,creado_en FROM whatsapp.historial_atencion WHERE conversacion_id=$1 ORDER BY id DESC LIMIT 50',[id]),
    pool.query('SELECT id,estado,fecha_deseada FROM whatsapp.visitas WHERE contacto_id=$1 ORDER BY id DESC LIMIT 30',[row.contacto_id]),
    pool.query(`SELECT f.id,i.nombre_publico FROM whatsapp.fotografias_comerciales f JOIN whatsapp.vw_inmuebles_disponibles i ON i.id=f.inmueble_id
      WHERE f.autorizada ORDER BY (i.id::text=$1) DESC NULLS LAST,i.nombre_publico,f.orden,f.id LIMIT 100`,[row.datos?.id ?? null]),
    pool.query('SELECT nombre_publico FROM whatsapp.inmuebles_comerciales WHERE id=ANY($1::bigint[])',[consulted]),
  ]);
  res.json({ ...row,consultados:history.rows,mensajes:messages.rows.reverse(),historial:audit.rows,visitas:visits.rows,fotos:photos.rows });
});

router.post('/conversaciones/:id/leer',async (req,res) => {
  const { rowCount } = await pool.query(`UPDATE whatsapp.mensajes SET leido_en=now() WHERE conversacion_id=$1
    AND id<=$2 AND origen='cliente' AND leido_en IS NULL`,[key(req.params.id),key(req.body?.hasta)]);
  if (rowCount) notifyWhatsApp('lectura');
  res.json({ ok:true });
});

router.post('/conversaciones/:id/atencion',async (req,res) => {
  const atencion = await changeAttention(key(req.params.id),req.body?.accion,req.auth.userId);
  notifyWhatsApp('atencion');
  res.json({ atencion });
});

router.post('/conversaciones/:id/mensajes',async (req,res) => {
  const { texto,solicitud,foto } = req.body ?? {};
  const id = key(req.params.id);
  let photo;
  if (foto != null) {
    photo = await publishedPhoto(key(foto));
    if (!photo?.bytes) throw new WhatsAppError('La fotografía ya no está disponible para compartir.',404);
  }
  const sent = await whatsapp.sendManual(id,req.auth.userId,{text:photo ? undefined : texto,requestId:solicitud,photo});
  if (!sent) throw new WhatsAppError('El envío ya fue solicitado o cambió el estado de la conversación.');
  res.status(201).json({ ok:true });
});

export default router;
