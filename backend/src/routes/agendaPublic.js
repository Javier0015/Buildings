
import { Router } from 'express';
import { pool } from '../config/db.js';
import { withPropertyTransaction } from '../controllers/propertyController.js';
import { agendaRange, availableReschedule, bookVisit, lockAgenda, publicUnit, receipt, recordVisit, validateBooking, visitLink } from '../services/whatsapp/agenda.js';
import { nextPublishedPhoto } from '../services/whatsapp/commercialPhotos.js';
import { notifyWhatsApp } from '../services/whatsapp/messageHistory.js';
import { whatsapp } from '../services/whatsapp/connection.js';
import { normalizePhone } from '../services/whatsapp/contactAccess.js';
import { WhatsAppError } from '../services/whatsapp/verificationMessages.js';

const router=Router();
const buckets=new Map();
router.use((req,res,next)=>{
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'});
  const now=Date.now();
  for(const [key,value] of buckets)if(value.until<=now)buckets.delete(key);
  const key=req.ip;
  let bucket=buckets.get(key);
  if(!bucket){
    if(buckets.size>=4096)return res.status(429).json({message:'Intenta de nuevo en un minuto.'});
    bucket={until:now+60000,count:0};
    buckets.set(key,bucket);
  }
  if(++bucket.count>120)return res.status(429).json({message:'Espera un momento antes de volver a consultar.'});
  if(req.body && JSON.stringify(req.body).length>4096)return res.status(413).json({message:'La solicitud es demasiado larga.'});
  next();
});
const backNumber=()=>{
  const number = normalizePhone(process.env.PUBLIC_WHATSAPP_NUMBER || whatsapp.snapshot().account?.phone || '');
  return /^[1-9]\d{7,14}$/.test(number) ? 'https://wa.me/'+number : 'https://wa.me/';
};
router.get('/:token',async(req,res)=>{
  const link=await visitLink(pool,req.params.token);
  const solicitud=link.visita_id ? await receipt(pool,link.visita_id) : null;
  if(solicitud && (!solicitud.editable || req.query.reprogramar!=='1'))return res.json({solicitud,whatsapp:backNumber()});
  const unit=await publicUnit(pool,link.inmueble_id);
  if(!unit)throw new WhatsAppError('El inmueble ya no está disponible.',410);
  const {reglas,hoy,maximo,dias}=await agendaRange(pool,unit,{desde:req.query.desde,hasta:req.query.hasta,exclude:solicitud?.id});
  const {nombre_publico,tipo,numero,ubicacion_publica,precio,descripcion,foto}=unit;
  res.json({inmueble:{nombre_publico,tipo,numero,ubicacion_publica,precio,descripcion,foto},
    solicitud,nombre:link.nombre,whatsapp:backNumber(),duracion:reglas.duracion,recordatorios:Boolean(reglas.recordatorios.length),hoy,maximo,dias});
});
router.get('/:token/foto',async(req,res)=>{
  const link=await visitLink(pool,req.params.token);
  const photo=await nextPublishedPhoto(link.inmueble_id);
  if(!photo?.bytes)return res.sendStatus(404);
  res.set('X-Content-Type-Options','nosniff').type(photo.formato).send(photo.bytes);
});
router.post('/:token',async(req,res)=>{
  const result=await withPropertyTransaction(async(db)=>{
    await lockAgenda(db);
    const link=await visitLink(db,req.params.token,true);
    if(link.visita_id)return {solicitud:await receipt(db,link.visita_id),created:false};
    const id=await bookVisit(db,link,validateBooking(req.body));
    await db.query('UPDATE whatsapp.agenda_enlaces SET visita_id=$2 WHERE hash=$1',[link.hash,id]);
    return {solicitud:await receipt(db,id),created:true};
  });
  if(result.created)notifyWhatsApp('visita');
  res.status(result.created?201:200).json({solicitud:result.solicitud,whatsapp:backNumber()});
});
router.patch('/:token',async(req,res)=>{
  const { accion, fecha, hora }=req.body??{};
  if(!['cancelar','reprogramar'].includes(accion)) throw new WhatsAppError('Selecciona una acción válida.',400);
  const result=await withPropertyTransaction(async(db)=>{
    await lockAgenda(db);
    const link=await visitLink(db,req.params.token,true);
    if(!link.visita_id) throw new WhatsAppError('Primero registra una visita.',409);
    const {rows:[visit]}=await db.query('SELECT * FROM whatsapp.visitas WHERE id=$1 FOR UPDATE',[link.visita_id]);
    const current=await receipt(db,visit.id);
    if(accion==='cancelar' && current.estado==='cancelada')return { solicitud:current };
    if(!current.editable)throw new WhatsAppError('Esta visita ya no puede modificarse desde el enlace.',409);
    if(accion==='reprogramar' && fecha===current.fecha && hora===current.hora)return { solicitud:current };
    if(accion==='cancelar'){
      await db.query("UPDATE whatsapp.visitas SET estado='cancelada',fecha_programada=NULL WHERE id=$1",[visit.id]);
      await recordVisit(db,visit,'cancelada',null,'Cancelada por el cliente',current.fecha,current.hora);
    }else{
      const unit=await publicUnit(db,visit.inmueble_id,true);
      if(!unit)throw new WhatsAppError('El inmueble ya no está disponible.');
      const rules=await availableReschedule(db,visit,unit,fecha,hora);
      if((await db.query(`SELECT 1 FROM whatsapp.visitas WHERE id<>$1 AND contacto_id=$2 AND inmueble_id=$3
        AND fecha_deseada=$4 AND hora_deseada=$5 AND estado IN ('pendiente','confirmada','reprogramada')
        AND (estado<>'pendiente' OR expira_en IS NULL OR expira_en>now()) LIMIT 1`,
      [visit.id,visit.contacto_id,visit.inmueble_id,fecha,hora])).rowCount)throw new WhatsAppError('Ya tienes una visita en ese horario.');
      await db.query(`UPDATE whatsapp.visitas SET estado='reprogramada',fecha_deseada=$2,hora_deseada=$3,
        fecha_programada=NULL,expira_en=NULL,duracion=$4,separacion=$5 WHERE id=$1`,[visit.id,fecha,hora,rules.duracion,rules.separacion]);
      await recordVisit(db,visit,'reprogramada',null,'Reprogramada por el cliente',fecha,hora);
    }
    return {solicitud:await receipt(db,visit.id),changed:true};
  });
  if(result.changed)notifyWhatsApp('visita');
  res.json({solicitud:result.solicitud,whatsapp:backNumber()});
});
router.use((error,_req,res,next)=>{
  if(error instanceof WhatsAppError)return res.status(error.status).json({message:error.message,whatsapp:backNumber()});
  next(error);
});
export default router;
