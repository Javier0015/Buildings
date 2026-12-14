
import { Router } from 'express';
import { pool } from '../config/db.js';
import { withPropertyTransaction } from '../controllers/propertyController.js';
import { activeStates, agendaRange, agendaRules, availableReschedule, bookVisit, lockAgenda, publicAgendaBase, publicUnit, recordVisit, validateBooking } from '../services/whatsapp/agenda.js';
import { day, validateException, validateRules } from '../services/whatsapp/agendaSlots.js';
import { notifyWhatsApp } from '../services/whatsapp/messageHistory.js';
import { WhatsAppError } from '../services/whatsapp/verificationMessages.js';

const router=Router();
const safe=(value)=>/^[1-9]\d{0,17}$/.test(String(value));
const id=(value)=>{if(!safe(value))throw new WhatsAppError('Selecciona un registro válido.',400);return String(value);};
const qty=async(db,from,to)=>(await db.query(`SELECT count(*)::int AS total FROM whatsapp.visitas
  WHERE fecha_deseada BETWEEN COALESCE($1::date,CURRENT_DATE) AND COALESCE($2::date,'infinity'::date) AND estado=ANY($3)`,[from,to,activeStates])).rows[0].total;
router.get('/agenda/notificaciones',async(req,res)=>{
  const {rows:[result]}=await pool.query(`WITH aviso AS (
    SELECT h.id,h.visita_id,h.estado,h.datos,h.creado_en,v.nombre_solicitante,
      i.nombre_publico AS inmueble,h.id>COALESCE(l.hasta,0) AS no_leida
    FROM whatsapp.agenda_historial h
    JOIN whatsapp.visitas v ON v.id=h.visita_id
    LEFT JOIN whatsapp.inmuebles_comerciales i ON i.id=v.inmueble_id
    LEFT JOIN whatsapp.agenda_notificaciones_lectura l ON l.usuario_id=$1
    WHERE h.estado IN ('pendiente','reprogramada','cancelada')
  ), recientes AS (
    SELECT id::text AS id,visita_id::text AS folio,estado,datos,creado_en,nombre_solicitante,inmueble,no_leida
    FROM aviso ORDER BY aviso.id DESC LIMIT 20
  )
  SELECT (SELECT count(*)::int FROM aviso WHERE no_leida) AS pendientes,
    COALESCE((SELECT json_agg(recientes ORDER BY id::bigint DESC) FROM recientes),'[]') AS avisos`,[req.auth.userId]);
  res.json(result);
});
router.post('/agenda/notificaciones/leer',async(req,res)=>{
  const hasta=id(req.body?.hasta);
  await pool.query(`INSERT INTO whatsapp.agenda_notificaciones_lectura(usuario_id,hasta)
    SELECT $1,id FROM whatsapp.agenda_historial WHERE id=$2 AND estado IN ('pendiente','reprogramada','cancelada')
    ON CONFLICT (usuario_id) DO UPDATE SET hasta=GREATEST(agenda_notificaciones_lectura.hasta,EXCLUDED.hasta)`,[req.auth.userId,hasta]);
  res.json({ok:true});
});
router.get('/agenda',async(_req,res)=>{
  const [rules,exceptions,units,properties,rooms]=await Promise.all([
    agendaRules(pool), pool.query('SELECT id,datos FROM whatsapp.agenda_excepciones ORDER BY datos->>\'desde\',id'),
    pool.query('SELECT id,nombre_publico,tipo FROM whatsapp.vw_inmuebles_disponibles ORDER BY nombre_publico'),
    pool.query("SELECT id,nombre,tipo FROM public.propiedad_control WHERE tipo IN ('edificio','casa','local') ORDER BY nombre"),
    pool.query(`SELECT h.id,p.nombre||' ? Hab. '||COALESCE(h.numero_habitacion,h.numero,h.id::text) AS nombre
      FROM public.habitaciones h JOIN public.propiedad_control p ON p.id=h.id_control AND p.tipo='edificio' ORDER BY p.nombre,h.id`),
  ]);
  res.json({reglas:rules,excepciones:exceptions.rows,unidades:units.rows,propiedades:properties.rows,habitaciones:rooms.rows,enlacesDisponibles:Boolean(publicAgendaBase())});
});
router.put('/agenda',async(req,res)=>{
  const rules=validateRules(req.body);
  const affected=await withPropertyTransaction(async(db)=>{
    await lockAgenda(db);
    await db.query('UPDATE whatsapp.agenda_config SET reglas=$1 WHERE id',[rules]);
    return qty(db,null,null);
  });
  notifyWhatsApp('agenda');
  res.json({afectadas:affected});
});
router.post('/agenda/excepciones',async(req,res)=>{
  const rule=validateException(req.body);
  const affected=await withPropertyTransaction(async(db)=>{
    await lockAgenda(db);
    await db.query('INSERT INTO whatsapp.agenda_excepciones(datos) VALUES($1)',[rule]);
    return qty(db,rule.desde,rule.hasta);
  });
  notifyWhatsApp('agenda');
  res.status(201).json({afectadas:affected});
});
router.put('/agenda/excepciones/:id',async(req,res)=>{
  const rule=validateException(req.body);
  const affected=await withPropertyTransaction(async(db)=>{
    await lockAgenda(db);
    const result=await db.query('UPDATE whatsapp.agenda_excepciones SET datos=$2 WHERE id=$1',[id(req.params.id),rule]);
    if(!result.rowCount)throw new WhatsAppError('La excepción ya no existe.',404);
    return qty(db,rule.desde,rule.hasta);
  });
  notifyWhatsApp('agenda');
  res.json({afectadas:affected});
});
router.delete('/agenda/excepciones/:id',async(req,res)=>{
  await withPropertyTransaction(async(db)=>{
    await lockAgenda(db);
    await db.query('DELETE FROM whatsapp.agenda_excepciones WHERE id=$1',[id(req.params.id)]);
  });
  notifyWhatsApp('agenda');
  res.json({ok:true});
});
router.get('/agenda/disponibilidad/:inmueble',async(req,res)=>{
  const unit=await publicUnit(pool,id(req.params.inmueble));
  if(!unit)throw new WhatsAppError('El inmueble no está disponible.',404);
  res.json(await agendaRange(pool,unit,{desde:req.query.fecha,hasta:req.query.fecha,exclude:req.query.visita ? id(req.query.visita):undefined}));
});
const visitDetails=`SELECT v.id,v.inmueble_id,v.estado,v.nombre_solicitante,v.fecha_deseada::text,v.hora_deseada::text,v.comentarios,
    v.duracion,v.responsable_id,v.creado_en,c.nombre_publico,p.telefono,u.usuario,
    COALESCE(pc.tipo,CASE WHEN c.habitacion_id IS NOT NULL THEN 'habitacion' END) AS tipo
    FROM whatsapp.visitas v JOIN whatsapp.contactos p ON v.contacto_id=p.id
    LEFT JOIN public.usuarios u ON u.id=v.responsable_id
    LEFT JOIN whatsapp.inmuebles_comerciales c ON v.inmueble_id=c.id
    LEFT JOIN public.propiedad_control pc ON pc.id=c.propiedad_id`;
router.get('/visitas',async(req,res)=>{
  const {desde,hasta}=req.query;
  if((desde&&!day(desde))||(hasta&&!day(hasta)))throw new WhatsAppError('Periodo inválido.',400);
  const {rows}=await pool.query(`${visitDetails}
    WHERE ($1::date IS NULL OR v.fecha_deseada>=$1) AND ($2::date IS NULL OR v.fecha_deseada<=$2)
    ORDER BY fecha_deseada,hora_deseada,v.id LIMIT 2000`,[desde??null,hasta??null]);
  res.json(rows);
});
router.get('/visitas/:id',async(req,res)=>{
  const {rows:[visit]}=await pool.query(`${visitDetails} WHERE v.id=$1`,[id(req.params.id)]);
  if(!visit)throw new WhatsAppError('La visita ya no existe.',404);
  res.json(visit);
});
router.get('/visitas/:id/historial',async(req,res)=>{
  const {rows}=await pool.query(`SELECT h.estado,h.motivo,h.datos,h.creado_en,u.usuario FROM whatsapp.agenda_historial h
    LEFT JOIN public.usuarios u ON u.id=h.usuario_id WHERE visita_id=$1 ORDER BY h.id DESC`,[id(req.params.id)]);
  res.json(rows);
});
router.post('/visitas',async(req,res)=>{
  const input=validateBooking(req.body);
  const phone=typeof req.body.telefono==='string'?req.body.telefono.replace(/[\s()-]/g,''):'';
  if(!/^\+[1-9]\d{7,14}$/.test(phone))throw new WhatsAppError('Escribe el teléfono con prefijo internacional.',400);
  const visit=await withPropertyTransaction(async(db)=>{
    await lockAgenda(db);
    const {rows:[contact]}=await db.query(`INSERT INTO whatsapp.contactos(identificador_externo,telefono) VALUES($1,$2)
      ON CONFLICT(identificador_externo) DO UPDATE SET telefono=EXCLUDED.telefono RETURNING id`,['prueba:'+phone,phone]);
    const {rows:[chat]}=await db.query(`SELECT id FROM whatsapp.conversaciones WHERE contacto_id=$1 ORDER BY (estado<>'finalizada') DESC,id DESC LIMIT 1`,[contact.id]);
    return bookVisit(db,{contacto_id:contact.id,conversacion_id:chat?.id??null,inmueble_id:id(req.body.inmueble)},input,req.auth.userId);
  });
  notifyWhatsApp('visita');res.status(201).json({id:visit});
});
const transitions={pendiente:['confirmada','reprogramada','rechazada','cancelada'],confirmada:['reprogramada','realizada','no_asistio','cancelada'],reprogramada:['confirmada','reprogramada','realizada','no_asistio','cancelada']};
router.patch('/visitas/:id',async(req,res)=>{
  const {estado,fecha,hora}=req.body??{};
  const reason=typeof req.body?.motivo==='string'?req.body.motivo.replaceAll('\0','').trim().slice(0,500):'';
  if(['reprogramada','cancelada','rechazada','no_asistio'].includes(estado)&&!reason)throw new WhatsAppError('Escribe el motivo del cambio.',400);
  await withPropertyTransaction(async(db)=>{
    await lockAgenda(db);
    const {rows:[visit]}=await db.query(`SELECT *,fecha_deseada::text AS fecha,left(hora_deseada::text,5) AS hora,
      expira_en<=now() AS expirada FROM whatsapp.visitas WHERE id=$1 FOR UPDATE`,[id(req.params.id)]);
    if(!visit)throw new WhatsAppError('La visita ya no existe.',404);
    if(!(transitions[visit.estado]??[]).includes(estado)||(visit.estado==='pendiente'&&visit.expirada))throw new WhatsAppError('El estado ya cambió o la solicitud expiró.');
    const scheduled=['confirmada','reprogramada'].includes(estado);
    const date=estado==='reprogramada'?fecha:visit.fecha;
    const time=estado==='reprogramada'?hora:visit.hora;
    let duration=visit.duracion, gap=visit.separacion;
    if (scheduled) {
      const unit=await publicUnit(db,visit.inmueble_id,true);
      if(!unit)throw new WhatsAppError('El inmueble ya no está disponible.');
      if(estado==='reprogramada'){
        if(visit.estado==='reprogramada' && date===visit.fecha && time===visit.hora)return;
        const reglas=await availableReschedule(db,visit,unit,date,time);
        duration=reglas.duracion;gap=reglas.separacion;
      } else if(!(await db.query("SELECT 1 WHERE (($1::date+$2::time) AT TIME ZONE 'America/Mexico_City')>now()",[date,time])).rowCount)throw new WhatsAppError('La hora de la visita ya pasó.');
    }
    if(scheduled){
      const {rows:[duplicate]}=await db.query(`SELECT id FROM whatsapp.visitas WHERE id<>$1 AND contacto_id=$2 AND inmueble_id=$3 AND fecha_deseada=$4 AND hora_deseada=$5 AND estado=ANY($6)
        AND (estado<>'pendiente' OR expira_en IS NULL OR expira_en>now()) LIMIT 1`,[visit.id,visit.contacto_id,visit.inmueble_id,date,time,activeStates]);
      if(duplicate)throw new WhatsAppError('El cliente ya tiene una visita en ese horario.');
    }
    await db.query(`UPDATE whatsapp.visitas SET estado=$2,responsable_id=$3,fecha_deseada=$4,hora_deseada=$5,
      fecha_programada=CASE WHEN $6 THEN ($4::date+$5::time) AT TIME ZONE 'America/Mexico_City' ELSE fecha_programada END,
      duracion=$7,separacion=$8 WHERE id=$1`,[visit.id,estado,req.auth.userId,date,time,scheduled,duration,gap]);
    await recordVisit(db,visit,estado,req.auth.userId,reason,date,time);
  });
  notifyWhatsApp('visita');res.json({ok:true});
});
export default router;
