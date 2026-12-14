
import { withPropertyTransaction } from '../../controllers/propertyController.js';
import { WhatsAppError } from './verificationMessages.js';

export async function lockContact(db, phone) {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,94661))',[phone]);
}

export async function conversationFor(db, phone, address) {
  const number = phone.startsWith('+') ? phone : null;
  const key = number ? 'prueba:'+number : 'whatsapp:'+address;
  const previous = await db.query(`SELECT p.id,p.nombre,p.telefono FROM whatsapp.contactos p
    JOIN whatsapp.conversaciones c ON c.contacto_id=p.id WHERE c.direccion_externa=$1
    AND (p.telefono IS NULL OR $2::text IS NULL OR p.telefono=$2)
    ORDER BY c.id DESC LIMIT 1`,[address,number]);
  let contact = previous.rows[0];
  if (contact && number && !contact.telefono) {
    const { rows } = await db.query(`UPDATE whatsapp.contactos SET telefono=$2,identificador_externo=$3 WHERE id=$1
      AND NOT EXISTS (SELECT 1 FROM whatsapp.contactos WHERE identificador_externo=$3)
      RETURNING id,nombre,telefono`,[contact.id,number,key]);
    contact = rows[0];
  }
  if (!contact) {
    const { rows } = await db.query(`INSERT INTO whatsapp.contactos(identificador_externo,telefono) VALUES ($1,$2)
      ON CONFLICT (identificador_externo) DO UPDATE SET telefono=EXCLUDED.telefono RETURNING id,nombre,telefono`,[key,number]);
    contact = rows[0];
  }
  const { rows:[existing] } = await db.query(`SELECT * FROM whatsapp.conversaciones WHERE contacto_id=$1
    ORDER BY (estado <> 'finalizada') DESC,id DESC LIMIT 1 FOR UPDATE`,[contact.id]);
  const { rows:[row] } = existing
    ? await db.query('UPDATE whatsapp.conversaciones SET direccion_externa=$2 WHERE id=$1 RETURNING *',[existing.id,address])
    : await db.query('INSERT INTO whatsapp.conversaciones(contacto_id,direccion_externa) VALUES ($1,$2) RETURNING *',[contact.id,address]);
  return {...row,nombre:contact.nombre,telefono:contact.telefono};
}

export async function loadConversation(db,id) {
  const { rows:[row] } = await db.query(`SELECT c.*,p.telefono FROM whatsapp.conversaciones c JOIN whatsapp.contactos p ON p.id=c.contacto_id WHERE c.id=$1 FOR UPDATE OF c`,[id]);
  if (!row) throw new WhatsAppError('No encontramos la conversación.',404);
  return row;
}

export async function transition(db,row,next,{ user=null,reason }={}) {
  const status = next === 'finalizada' ? 'finalizada' : next === 'espera' ? 'pendiente' : 'activa';
  await db.query(`UPDATE whatsapp.conversaciones SET atencion=$2,estado=$3,control=$4,responsable_id=$5,
    solicitada_en=CASE WHEN $2='espera' THEN COALESCE(solicitada_en,now()) WHEN $2='automatica' THEN NULL ELSE solicitada_en END,
    iniciada_en=CASE WHEN $2='humana' THEN COALESCE(iniciada_en,now()) WHEN $2 IN ('espera','automatica') THEN NULL ELSE iniciada_en END,
    finalizada_en=CASE WHEN $2='finalizada' THEN now() WHEN $2='automatica' THEN NULL ELSE finalizada_en END,
    reactivada_en=CASE WHEN $2='automatica' THEN now() ELSE reactivada_en END WHERE id=$1`,
  [row.id,next,status,next === 'automatica' ? 'asistente' : 'humano',next === 'humana' ? user : null]);
  await db.query('INSERT INTO whatsapp.historial_atencion(conversacion_id,anterior,nuevo,motivo,usuario_id) VALUES ($1,$2,$3,$4,$5)',
    [row.id,row.atencion,next,reason,user]);
}

export function changeAttention(id, command, user) {
  return withPropertyTransaction(async (db) => {
    const row = await loadConversation(db,id);
    const targets = { tomar:['humana','ATENCION_DESDE_SISTEMA'], finalizar:['finalizada','FINALIZACION_MANUAL'],
      reactivar:['automatica','REACTIVACION_CHATBOT'], esperar:['espera','REGRESO_LISTA_ESPERA'] };
    if (!Object.hasOwn(targets,command)) throw new WhatsAppError('Acción inválida.',400);
    if (row.responsable_id != null && String(row.responsable_id) !== String(user) && row.atencion === 'humana') {
      throw new WhatsAppError('Otro asesor tiene asignada esta conversación.');
    }
    const allowed = { tomar:['espera','humana','finalizada','automatica'], finalizar:['humana'], reactivar:['espera','humana','finalizada'], esperar:['humana','finalizada'] };
    if (!allowed[command].includes(row.atencion) || (command === 'tomar' && row.responsable_id != null)) {
      throw new WhatsAppError('El estado de la conversación cambió. Actualiza e intenta de nuevo.');
    }
    if (command === 'reactivar' && (await db.query("SELECT 1 FROM whatsapp.conversaciones WHERE contacto_id=$1 AND estado <> 'finalizada' AND id<>$2",[row.contacto_id,id])).rowCount) {
      throw new WhatsAppError('El contacto ya tiene otra conversación abierta.');
    }
    const [next,reason] = targets[command];
    if (row.atencion === 'finalizada' && (await db.query("SELECT 1 FROM whatsapp.conversaciones WHERE contacto_id=$1 AND estado <> 'finalizada' AND id<>$2",[row.contacto_id,id])).rowCount) {
      throw new WhatsAppError('El contacto ya tiene otra conversación abierta.');
    }
    await transition(db,row,next,{user,reason});
    if (command === 'reactivar') await db.query(`UPDATE whatsapp.estados_conversacion SET paso='inicio',
      datos=jsonb_strip_nulls(jsonb_build_object('historial',datos->'historial')) WHERE conversacion_id=$1`,[id]);
    return next;
  });
}
