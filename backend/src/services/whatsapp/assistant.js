import { clientVisits, makeManageVisitLink, makeVisitLink } from './agenda.js';

import { advanceAssistant } from './conversationFlow.js';
import { transition } from './attention.js';
export { advanceAssistant };

export async function handleAssistantText(db, conversation, text) {
  const { rows:[settings] } = await db.query('SELECT * FROM whatsapp.configuracion WHERE id=1 AND asistente_activo');
  if (!settings || conversation.atencion !== 'automatica') return null;
  const { rows:[state] } = await db.query('SELECT paso,datos FROM whatsapp.estados_conversacion WHERE conversacion_id=$1',[conversation.id]);
  const catalog = {
    find: async (type,after,limit,min,max) => (await db.query(`SELECT v.*,COALESCE(h.numero_habitacion,h.numero) AS numero
      FROM whatsapp.vw_inmuebles_disponibles v JOIN whatsapp.inmuebles_comerciales c USING(id)
      LEFT JOIN public.habitaciones h ON h.id=c.habitacion_id
      WHERE v.tipo=$1 AND v.id>$2 AND ($4::numeric IS NULL OR v.precio >= $4) AND ($5::numeric IS NULL OR v.precio <= $5)
      ORDER BY v.id LIMIT $3`,[type,after,limit,min,max])).rows,
    get: async (id) => id && (await db.query(`SELECT v.*,c.requisitos,c.deposito,c.amenidades,c.restricciones,COALESCE(h.numero_habitacion,h.numero) AS numero
      FROM whatsapp.vw_inmuebles_disponibles v JOIN whatsapp.inmuebles_comerciales c USING(id)
      LEFT JOIN public.habitaciones h ON h.id=c.habitacion_id WHERE v.id=$1`,[id])).rows[0],
    hasPhotos: async (id) => Boolean((await db.query('SELECT 1 FROM whatsapp.fotografias_comerciales WHERE inmueble_id=$1 AND autorizada LIMIT 1',[id])).rowCount),
    link: (id) => makeVisitLink(db,conversation,id),
    visits: () => clientVisits(db,conversation),
    manageVisit: (id) => makeManageVisitLink(db,conversation,id),
  };
  const current = state ?? { paso:'inicio',datos:{} };
  current.datos.name ??= conversation.nombre;
  const next = await advanceAssistant(text,current,settings,catalog);
  await db.query(`INSERT INTO whatsapp.estados_conversacion(conversacion_id,paso,datos) VALUES ($1,$2,$3)
    ON CONFLICT (conversacion_id) DO UPDATE SET paso=EXCLUDED.paso,datos=EXCLUDED.datos`,[conversation.id,next.step,next.data]);
  if (next.human) await transition(db,conversation,'espera',{reason:'SOLICITUD_ASESOR_CLIENTE'});
  return next;
}
