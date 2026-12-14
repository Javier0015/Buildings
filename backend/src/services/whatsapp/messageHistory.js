import { randomUUID } from 'node:crypto';
import { pool } from '../../config/db.js';
import { withPropertyTransaction } from '../../controllers/propertyController.js';
import { conversationFor, loadConversation, lockContact, transition } from './attention.js';
import { handleAssistantText } from './assistant.js';
import { WhatsAppError } from './verificationMessages.js';

const clean = (value) => String(value ?? '').replaceAll('\0','').slice(0,2000);
const individual = /^\d+@(c\.us|lid)$/;
const jobs = new Map();
const pending = new Map();
const reviewing = new Map();
let notify = () => {};
export function setWhatsAppNotifier(callback) { notify = callback; }
export const hasPendingSends = () => pending.size > 0;
export function notifyWhatsApp(event='conversaciones') { notify(event); }

export function queueInbound(phone, work) {
  const job = (jobs.get(phone) ?? Promise.resolve()).catch(()=>{}).then(work);
  jobs.set(phone,job);
  const cleanup = () => { if (jobs.get(phone) === job) jobs.delete(phone); };
  void job.then(cleanup,cleanup);
  return job;
}

export async function refreshProfile(contactId,address,transport) {
  const claim = await pool.query(`UPDATE whatsapp.contactos SET foto_perfil_consultada_en=now()
    WHERE id=$1 AND (foto_perfil_consultada_en IS NULL OR foto_perfil_consultada_en<now()-interval '6 hours')`,[contactId]);
  if (!claim.rowCount || !transport.profilePhoto) return;
  let url = null;
  try {
    const value = new URL(await transport.profilePhoto(address));
    if (value.protocol==='https:' && /(^|\.)whatsapp\.net$/.test(value.hostname) && !value.username && !value.password) url=value.href;
  } catch { /* Profile photos may be private or unavailable. */ }
  await pool.query('UPDATE whatsapp.contactos SET foto_perfil=$2 WHERE id=$1',[contactId,url]);
  if (url) notifyWhatsApp('perfil');
}

export async function receiveHistory(phone,message) {
  const id = message.id?._serialized;
  if (!id || message.fromMe || message.id.fromMe || message.isStatus || !individual.test(message.from)) return null;
  const result = await withPropertyTransaction(async (db) => {
    await lockContact(db,phone);
    if ((await db.query('SELECT 1 FROM whatsapp.mensajes WHERE identificador_externo=$1',[id])).rowCount) return null;
    const row = await conversationFor(db,phone,message.from);
    const text = message.type === 'chat' ? clean(message.body) : '[Archivo recibido]';
    await db.query("INSERT INTO whatsapp.mensajes(conversacion_id,identificador_externo,origen,texto) VALUES ($1,$2,'cliente',$3)",[row.id,id,text]);
    await db.query('UPDATE whatsapp.conversaciones SET ultimo_mensaje_en=now() WHERE id=$1',[row.id]);
    const fresh = Number.isFinite(message.timestamp) && Math.abs(Date.now()-message.timestamp*1000) < 24*60*60*1000;
    let reply = null;
    if (fresh && row.atencion === 'automatica' && message.type === 'chat' && text.trim()) {
      const { rowCount } = await db.query(`SELECT 1 FROM whatsapp.mensajes WHERE conversacion_id=$1 AND origen='asistente'
        AND creado_en >= now()-interval '30 seconds' LIMIT 15`,[row.id]);
      if (rowCount < 15) reply = await handleAssistantText(db,row,text);
    }
    return { conversation:row.id, contact:row.contacto_id, reply };
  });
  if (result) notifyWhatsApp(result.reply?.visitId ? 'visita' : result.reply?.human ? 'asesor' : 'mensaje');
  return result;
}

async function recordOwn(phone,message,uncertain) {
  const external = message.id._serialized;
  await withPropertyTransaction(async (db) => {
    await lockContact(db,phone);
    if ((await db.query('SELECT 1 FROM whatsapp.mensajes WHERE identificador_externo=$1',[external])).rowCount) return;
    const row = await conversationFor(db,phone,message.to);
    await db.query('INSERT INTO whatsapp.mensajes(conversacion_id,identificador_externo,origen,texto) VALUES ($1,$2,$3,$4)',
      [row.id,external,uncertain ? 'desconocido' : 'whatsapp',message.type === 'chat' ? clean(message.body) : '[Archivo comercial o adjunto]']);
    await db.query('UPDATE whatsapp.conversaciones SET ultimo_mensaje_en=now() WHERE id=$1',[row.id]);
    if (row.atencion === 'automatica' || row.atencion === 'espera') {
      await transition(db,row,'humana',{reason:uncertain ? 'SUSPENSION_PREVENTIVA' : 'ATENCION_DESDE_WHATSAPP'});
    }
  });
  notifyWhatsApp('mensaje');
}

export function captureOwn(phone,message) {
  if (!phone || !message.id?._serialized || !(message.fromMe || message.id.fromMe) || message.isStatus || !individual.test(message.to)) return;
  const sends = pending.get(phone);
  if (sends) {
    sends.events.push(message);
    return;
  }
  const check = (reviewing.get(phone) ?? Promise.resolve()).catch(()=>{}).then(() =>
    recordOwn(phone,message,!['android','ios'].includes(message.deviceType)));
  reviewing.set(phone,check);
  const done = () => { if (reviewing.get(phone) === check) reviewing.delete(phone); };
  void check.then(done,done);
  return check;
}

async function operationalAllowed(db,row,requestId){
  return Boolean((await db.query(`SELECT 1 FROM whatsapp.agenda_envios e CROSS JOIN whatsapp.agenda_config c
    WHERE e.id=$1 AND e.conversacion_id=$2 AND e.estado='pendiente'
    AND ($3='automatica' OR (c.reglas->>'notificarHumana')::boolean) FOR SHARE OF e,c`,[requestId,row.id,row.atencion])).rowCount);
}

export async function sendHistory({id,phone,transport,text,photo,user,transfer=false,automatic=false,operational=false,requestId=randomUUID(),connected}) {
  await reviewing.get(phone);
  const source = operational ? 'agenda' : automatic ? 'asistente' : 'administrador';
  // The persisted reservation survives timeouts or process restarts. Never retry it blindly.
  let recipient;
  const reservation = await withPropertyTransaction(async (db) => {
    const row = await loadConversation(db,id);
    if ((phone !== row.telefono && phone !== row.direccion_externa) || !individual.test(row.direccion_externa ?? '')) throw new WhatsAppError('El contacto no tiene un chat asociado.');
    const allowed=operational ? await operationalAllowed(db,row,requestId)
      : automatic ? row.atencion===(transfer?'espera':'automatica') : row.atencion==='humana' && String(row.responsable_id)===String(user);
    if(!allowed){
      if(automatic||operational)return null;
      throw new WhatsAppError('Toma la conversación antes de responder.');
    }
    recipient = row.direccion_externa;
    const { rows:[saved] } = await db.query(`INSERT INTO whatsapp.mensajes(conversacion_id,idempotencia,origen,usuario_id,texto,envio,foto_comercial_id)
      VALUES ($1,$2,$3,$4,$5,'pendiente',$6) ON CONFLICT(idempotencia) DO NOTHING RETURNING id`,[id,requestId,source,user ?? null,text ?? '[Fotografía comercial]',photo?.id ?? null]);
    return saved;
  });
  if (!reservation) return;
  if (pending.has(phone)) {
    await pool.query('DELETE FROM whatsapp.mensajes WHERE id=$1',[reservation.id]);
    throw new WhatsAppError('Espera a que termine el envío actual.');
  }
  const batch = { events:[] };
  pending.set(phone,batch);
  let sentId;
  try {
    const invoked = await withPropertyTransaction(async (db) => {
      const row = await loadConversation(db,id);
      const allowed = operational ? await operationalAllowed(db,row,requestId) : automatic ? row.atencion === (transfer ? 'espera' : 'automatica')
        : row.atencion === 'humana' && String(row.responsable_id) === String(user);
      if (!allowed || row.direccion_externa !== recipient || !connected() || batch.events.length || reviewing.has(phone)) {
        await db.query('DELETE FROM whatsapp.mensajes WHERE id=$1',[reservation.id]);
        return false;
      }
      if (automatic && !transfer && !(await db.query('SELECT 1 FROM whatsapp.configuracion WHERE id=1 AND asistente_activo')).rowCount) {
        await db.query('DELETE FROM whatsapp.mensajes WHERE id=$1',[reservation.id]);
        return false;
      }
      if (photo && !(await db.query(`SELECT 1 FROM whatsapp.fotografias_comerciales f JOIN whatsapp.vw_inmuebles_disponibles v ON v.id=f.inmueble_id
        WHERE f.id=$1 AND f.autorizada`,[photo.id])).rowCount) {
        await db.query('DELETE FROM whatsapp.mensajes WHERE id=$1',[reservation.id]);
        return false;
      }
      if (batch.events.length || reviewing.has(phone) || !connected()) {
        await db.query('DELETE FROM whatsapp.mensajes WHERE id=$1',[reservation.id]);
        return false;
      }
      const result = await (photo ? transport.sendPhoto(recipient,photo) : transport.sendText(recipient,text));
      sentId = result?.id?._serialized;
      if (!sentId) throw new Error('No se obtuvo identificador externo');
      await db.query("UPDATE whatsapp.mensajes SET identificador_externo=$2,envio='confirmado' WHERE id=$1",[reservation.id,sentId]);
      await db.query('UPDATE whatsapp.conversaciones SET ultimo_mensaje_en=now() WHERE id=$1',[id]);
      return true;
    });
    if (invoked) notifyWhatsApp('mensaje');
    return invoked;
  } catch {
    await pool.query("UPDATE whatsapp.mensajes SET envio='incierto' WHERE id=$1 AND envio='pendiente'",[reservation.id]);
    notifyWhatsApp('mensaje');
    throw new WhatsAppError('No se pudo confirmar el envío. Revisa WhatsApp antes de repetirlo.',502);
  } finally {
    try {
      for (const event of batch.events) {
        if (event.id._serialized !== sentId) await recordOwn(phone,event,!sentId || !['android','ios'].includes(event.deviceType));
      }
    } finally {
      pending.delete(phone);
    }
  }
}
