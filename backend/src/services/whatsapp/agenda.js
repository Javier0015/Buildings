
import {
  createHash,
  randomBytes,
  randomUUID
} from 'node:crypto';

import { WhatsAppError } from './verificationMessages.js';
import { addDays, day, slotsForDay } from './agendaSlots.js';

const zone = 'America/Mexico_City';

export const activeStates = [
  'pendiente',
  'confirmada',
  'reprogramada'
];

const fail = (message, status = 409) => {
  throw new WhatsAppError(message, status);
};

const digest = (value) =>
  createHash('sha256')
    .update(value)
    .digest('hex');

/* ==========================================
   FORMATO DE FECHAS Y HORARIOS
========================================== */

const formatDate = (fecha) => {
  return new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'full',
    timeZone: 'UTC'
  }).format(
    new Date(`${fecha}T12:00:00Z`)
  );
};

const formatTime = (hora) => {
  const [hours, minutes] = hora
    .slice(0, 5)
    .split(':')
    .map(Number);

  const period = hours < 12
    ? 'a. m.'
    : 'p. m.';

  const displayHour = hours % 12 || 12;

  return `${displayHour}:${String(minutes).padStart(2, '0')} ${period}`;
};

const visitSummary = (unit, fecha, hora) => {
  return [
    `🏡 *Inmueble:* ${unit}`,
    `📅 *Fecha:* ${formatDate(fecha)}`,
    `🕐 *Horario:* ${formatTime(hora)}`
  ].join('\n');
};

/* ==========================================
   MENSAJES DE NOTIFICACIÓN
========================================== */

function visitMessage(visit, status, unit, fecha, hora) {
  const name = visit.nombre_solicitante?.trim();

  const hello = name
    ? `¡Hola, ${name}!`
    : '¡Hola!';

  const summary = visitSummary(
    unit,
    fecha,
    hora
  );

  const messages = {

    /* Solicitud recibida */

    pendiente: [
      name
        ? `¡Listo, ${name}! 😊`
        : '¡Listo! 😊',

      'Hemos recibido correctamente tu solicitud de visita.',

      '📋 *Detalles de tu visita*',

      summary,

      '🟡 *Pendiente de confirmación*',

      'Uno de nuestros asesores revisará tu solicitud y te notificaremos por este mismo medio cuando esté confirmada.',

      '¡Gracias por tu interés en *Buildings*!'
    ],

    /* Visita confirmada */

    confirmada: [
      name
        ? `¡Buenas noticias, ${name}! 🎉`
        : '¡Buenas noticias! 🎉',

      'Tu visita ha sido confirmada.',

      '📋 *Detalles de tu visita*',

      summary,

      '✅ *Visita confirmada*',

      'Si tienes alguna duda o necesitas cambiar tu horario, puedes contactar a uno de nuestros asesores por este mismo medio.',

      '¡Será un gusto recibirte! 🏡'
    ],

    /* Visita reprogramada */

    reprogramada: [
      hello,

      'Hemos actualizado la fecha o el horario de tu visita. 📅',

      '📋 *Nuevos detalles de tu visita*',

      summary,

      '🔄 *Visita reprogramada*',

      'Si el nuevo horario no se adapta a tus necesidades, puedes comunicarte con uno de nuestros asesores.',

      '¡Gracias por tu comprensión!'
    ],

    /* Visita cancelada */

    cancelada: [
      hello,

      'Te informamos que tu visita ha sido cancelada.',

      '📋 *Detalles de la visita cancelada*',

      summary,

      '❌ *Visita cancelada*',

      'Si deseas conocer la propiedad en otro momento, con gusto podemos ayudarte a solicitar una nueva visita.',

      '¡Gracias por tu interés en *Buildings*!'
    ],

    /* Solicitud rechazada */

    rechazada: [
      hello,

      'Agradecemos mucho tu interés en nuestras propiedades.',

      `Por el momento, no nos ha sido posible confirmar tu solicitud para conocer *${unit}*.`,

      summary,

      'Si lo deseas, podemos ayudarte a consultar otras fechas o comunicarte con uno de nuestros asesores.',

      'Esperamos poder atenderte muy pronto. 😊'
    ],

    /* Solicitud expirada */

    expirada: [
      hello,

      `Queremos informarte que tu solicitud de visita para *${unit}* ha expirado.`,

      summary,

      'El horario solicitado ya no se encuentra reservado para ti.',

      'Si todavía estás interesado en conocer la propiedad, puedes solicitar una nueva visita y consultar los horarios disponibles.',

      '¡Con gusto te ayudaremos a encontrar una nueva fecha! 🏡'
    ]

  };

  return (
    messages[status] ?? [
      hello,
      'Tenemos una actualización sobre tu solicitud de visita.',
      summary,
      'Puedes comunicarte con uno de nuestros asesores para obtener más información.'
    ]
  ).join('\n\n');
}

/* ==========================================
   MENSAJE DE RECORDATORIO
========================================== */

function reminderMessage(visit, unit, fecha, hora) {
  const name = visit.nombre_solicitante?.trim();

  return [
    name
      ? `¡Hola, ${name}! 👋`
      : '¡Hola! 👋',

    'Queremos recordarte que tienes una visita programada con nosotros.',

    '🔔 *Recordatorio de visita*',

    visitSummary(unit, fecha, hora),

    'Si tienes alguna duda o necesitas realizar algún cambio, puedes escribirnos por este mismo medio.',

    '¡Te esperamos! 😊',

    '*Buildings | Atención inmobiliaria*'
  ].join('\n\n');
}

/* ==========================================
   BLOQUEO Y CONFIGURACIÓN DE AGENDA
========================================== */

export async function lockAgenda(db) {
  await db.query(
    'SELECT pg_advisory_xact_lock(94661,7)'
  );
}

export async function agendaRules(db) {
  return (
    await db.query(
      'SELECT reglas FROM whatsapp.agenda_config WHERE id'
    )
  ).rows[0].reglas;
}

/* ==========================================
   CONSULTA DE INMUEBLE DISPONIBLE
========================================== */

export async function publicUnit(
  db,
  id,
  exclusive = false
) {
  // Bloquear los registros base antes de consultar
  // la disponibilidad para reservar o reprogramar.

  if (exclusive) {
    const {
      rows: [unit]
    } = await db.query(
      `SELECT propiedad_id, habitacion_id
       FROM whatsapp.inmuebles_comerciales
       WHERE id = $1
       FOR SHARE`,
      [id]
    );

    if (!unit) {
      fail(
        'Lo sentimos, este inmueble ya no está disponible. Te invitamos a consultar otras propiedades.'
      );
    }

    if (unit.propiedad_id) {
      await db.query(
        `SELECT id
         FROM public.propiedad_control
         WHERE id = $1
         FOR SHARE`,
        [unit.propiedad_id]
      );

      await db.query(
        `SELECT id
         FROM public.propiedad_detalle
         WHERE id_control = $1
         ORDER BY id DESC
         LIMIT 1
         FOR SHARE`,
        [unit.propiedad_id]
      );

    } else {
      await db.query(
        `SELECT id
         FROM public.habitaciones
         WHERE id = $1
         FOR SHARE`,
        [unit.habitacion_id]
      );
    }
  }

  return (
    await db.query(
      `SELECT
        v.*,
        i.propiedad_id,
        i.habitacion_id,
        h.id_control AS edificio_id,
        COALESCE(
          h.numero_habitacion,
          h.numero
        ) AS numero,
        EXISTS (
          SELECT 1
          FROM whatsapp.fotografias_comerciales f
          WHERE f.inmueble_id = v.id
          AND f.autorizada
        ) AS foto

       FROM whatsapp.vw_inmuebles_disponibles v

       JOIN whatsapp.inmuebles_comerciales i
         USING(id)

       LEFT JOIN public.habitaciones h
         ON h.id = i.habitacion_id

       WHERE v.id = $1`,
      [id]
    )
  ).rows[0];
}

/* ==========================================
   URL PÚBLICA DE LA AGENDA
========================================== */

export function publicAgendaBase(
  setting = process.env.PUBLIC_APP_URL
) {
  let base;

  try {
    base = new URL(setting);
  } catch {
    return null;
  }

  if (
    !['https:', 'http:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  ) {
    return null;
  }

  return base;
}

/* ==========================================
   GENERACIÓN DE ENLACE PERSONALIZADO
========================================== */

export async function makeVisitLink(
  db,
  conversation,
  unit,
  visitId = null
) {
  const base = publicAgendaBase();

  if (!base) return null;

  const rules = await agendaRules(db);

  const token = randomBytes(32)
    .toString('base64url');

  await db.query(
    `INSERT INTO whatsapp.agenda_enlaces(
      hash,
      conversacion_id,
      contacto_id,
      inmueble_id,
      expira_en,
      visita_id
    )
    VALUES(
      $1,
      $2,
      $3,
      $4,
      now() + make_interval(hours => $5),
      $6
    )`,
    [
      digest(token),
      conversation.id,
      conversation.contacto_id,
      unit,
      rules.enlaceHoras,
      visitId
    ]
  );

  base.pathname =
    base.pathname.replace(/\/$/, '') +
    '/visita/' +
    token;

  return base.toString();
}

export async function clientVisits(db, conversation, visitId = null) {
  const { rows } = await db.query(`SELECT v.id,v.inmueble_id,i.nombre_publico AS inmueble,
    v.fecha_deseada::text AS fecha,left(v.hora_deseada::text,5) AS hora
    FROM whatsapp.visitas v JOIN whatsapp.inmuebles_comerciales i ON i.id=v.inmueble_id
    WHERE v.contacto_id=$1 AND ($2::bigint IS NULL OR v.id=$2)
      AND v.estado=ANY($3)
      AND (v.estado<>'pendiente' OR v.expira_en IS NULL OR v.expira_en>now())
      AND ((v.fecha_deseada+v.hora_deseada) AT TIME ZONE 'America/Mexico_City')>now()
    ORDER BY v.fecha_deseada,v.hora_deseada,v.id LIMIT 5`,[conversation.contacto_id,visitId,activeStates]);
  return rows;
}

export async function makeManageVisitLink(db, conversation, visitId) {
  const [visit] = await clientVisits(db, conversation, visitId);
  return visit ? makeVisitLink(db, conversation, visit.inmueble_id, visit.id) : null;
}

/* ==========================================
   VALIDACIÓN DEL ENLACE
========================================== */

export async function visitLink(
  db,
  token,
  locked = false
) {
  if (
    typeof token !== 'string' ||
    !/^[\w-]{43}$/.test(token)
  ) {
    fail(
      'Este enlace de agendamiento no está disponible. Solicita uno nuevo desde nuestra conversación de WhatsApp.',
      404
    );
  }

  const {
    rows: [link]
  } = await db.query(
    `SELECT
      e.*,
      p.nombre,
      GREATEST(e.expira_en, ((v.fecha_deseada + v.hora_deseada)
        AT TIME ZONE 'America/Mexico_City') + interval '1 day') <= now() AS expirado

     FROM whatsapp.agenda_enlaces e

     JOIN whatsapp.contactos p
       ON p.id = e.contacto_id
     LEFT JOIN whatsapp.visitas v ON v.id = e.visita_id

     WHERE hash = $1

     ${locked ? 'FOR UPDATE OF e' : ''}`,
    [digest(token)]
  );

  if (!link) {
    fail(
      'No encontramos tu enlace de agendamiento. Regresa a WhatsApp para solicitar uno nuevo.',
      404
    );
  }

  if (link.expirado) {
    fail(
      'Tu enlace de agendamiento ha expirado. No te preocupes, puedes regresar a WhatsApp y solicitar uno nuevo para consultar los horarios disponibles.',
      410
    );
  }

  return link;
}

/* ==========================================
   DISPONIBILIDAD DE LA AGENDA
========================================== */

export async function agendaRange(
  db,
  inmueble,
  {
    desde,
    hasta,
    exclude
  } = {}
) {
  const reglas = await agendaRules(db);

  const {
    rows: [{ local }]
  } = await db.query(
    `SELECT to_char(
      now() AT TIME ZONE 'America/Mexico_City',
      'YYYY-MM-DD HH24:MI:SS'
    ) AS local`
  );

  const today = local.slice(0, 10);

  const maximum = addDays(
    today,
    reglas.horizonte - 1
  );

  const start = desde ?? today;
  const end = hasta ?? maximum;

  if (
    !day(start) ||
    !day(end) ||
    start > end ||
    start < addDays(today, -31) ||
    end > addDays(maximum, 31) ||
    end > addDays(start, 90)
  ) {
    fail(
      'El periodo seleccionado no está disponible para agendar visitas. Por favor, elige otras fechas.',
      400
    );
  }

  const {
    rows: exceptions
  } = await db.query(
    `SELECT datos
     FROM whatsapp.agenda_excepciones
     WHERE datos->>'desde' <= $2
     AND datos->>'hasta' >= $1`,
    [start, end]
  );

  const {
    rows: visitas
  } = await db.query(
    `SELECT
      fecha_deseada::text AS fecha,
      hora_deseada::text AS hora,
      COALESCE(duracion, $5) AS duracion,
      COALESCE(separacion, $6) AS separacion

     FROM whatsapp.visitas

     WHERE fecha_deseada
       BETWEEN ($1::date - 1)
       AND ($2::date + 1)

     AND estado = ANY($3)

     AND (
       $4::bigint IS NULL
       OR id <> $4
     )

     AND (
       estado <> 'pendiente'
       OR expira_en IS NULL
       OR expira_en > now()
     )`,
    [
      start,
      end,
      activeStates,
      exclude ?? null,
      reglas.duracion,
      reglas.separacion
    ]
  );

  const dias = {};

  for (
    let fecha = start;
    fecha <= end;
    fecha = addDays(fecha, 1)
  ) {
    dias[fecha] =
      fecha > maximum
        ? {
            estado: 'bloqueado',
            horas: []
          }
        : slotsForDay({
            fecha,
            reglas,
            excepciones: exceptions.map(
              (row) => row.datos
            ),
            visitas,
            inmueble,
            localNow: local
          });
  }

  return {
    reglas,
    hoy: today,
    maximo: maximum,
    dias
  };
}

/* ==========================================
   VALIDACIÓN DE LA SOLICITUD
========================================== */

export function validateBooking(body) {
  const {
    fecha,
    hora
  } = body ?? {};

  const nombre =
    typeof body?.nombre === 'string'
      ? body.nombre.trim()
      : '';

  const comentarios =
    typeof body?.comentarios === 'string'
      ? body.comentarios.trim()
      : '';

  if (
    !day(fecha) ||
    typeof hora !== 'string' ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hora) ||
    nombre.length < 2 ||
    nombre.length > 100 ||
    !/\p{L}/u.test(nombre) ||
    /^(?:hola|holi|buenas|buenos d[ií]as|buenas tardes|buenas noches)[!.\s]*$/i.test(nombre) ||
    comentarios.length > 500 ||
    /[\r\n\0]/.test(nombre) ||
    comentarios.includes('\0')
  ) {
    fail(
      'No pudimos completar tu solicitud. Revisa que tu nombre, fecha, horario y comentarios sean correctos e inténtalo nuevamente.',
      400
    );
  }

  return {
    fecha,
    hora,
    nombre,
    comentarios,
    recordatorios: body.recordatorios === true
  };
}

/* ==========================================
   REGISTRO DE LA VISITA
========================================== */

export async function bookVisit(
  db,
  link,
  input,
  user = null
) {
  const unit = await publicUnit(
    db,
    link.inmueble_id,
    true
  );

  if (!unit) {
    fail(
      'Lo sentimos, la disponibilidad de este inmueble ha cambiado. Te invitamos a regresar a WhatsApp para consultar otras propiedades.'
    );
  }

  const {
    reglas,
    dias
  } = await agendaRange(
    db,
    unit,
    {
      desde: input.fecha,
      hasta: input.fecha
    }
  );

  const existing = (
    await db.query(
      `SELECT id
       FROM whatsapp.visitas

       WHERE contacto_id = $1
       AND inmueble_id = $2
       AND fecha_deseada = $3
       AND hora_deseada = $4
       AND estado = ANY($5)

       AND (
         estado <> 'pendiente'
         OR expira_en IS NULL
         OR expira_en > now()
       )

       LIMIT 1`,
      [
        link.contacto_id,
        unit.id,
        input.fecha,
        input.hora,
        activeStates
      ]
    )
  ).rows[0];

  if (existing) {
    return existing.id;
  }

  if (
    !dias[input.fecha]?.horas.includes(input.hora)
  ) {
    fail(
      'El horario que seleccionaste ya no está disponible. Por favor, elige otro de los horarios disponibles para continuar con tu solicitud.'
    );
  }

  const {
    rows: [visit]
  } = await db.query(
    `INSERT INTO whatsapp.visitas(
      contacto_id,
      conversacion_id,
      inmueble_id,
      nombre_solicitante,
      fecha_deseada,
      hora_deseada,
      comentarios,
      duracion,
      separacion,
      expira_en,
      responsable_id,
      recordatorios_autorizados
    )

    VALUES(
      $1,
      $2,
      $3,
      $4,
      $5,
      $6,
      $7,
      $8,
      $9,
      LEAST(
        now() + make_interval(hours => $10),
        ($5::date + $6::time)
        AT TIME ZONE 'America/Mexico_City'
      ),
      $11,
      $12
    )

    RETURNING *`,
    [
      link.contacto_id,
      link.conversacion_id,
      unit.id,
      input.nombre,
      input.fecha,
      input.hora,
      input.comentarios || null,
      reglas.duracion,
      reglas.separacion,
      reglas.pendienteHoras,
      user,
      input.recordatorios
    ]
  );

  await db.query(
    `UPDATE whatsapp.contactos
     SET nombre = $2
     WHERE id = $1`,
    [
      link.contacto_id,
      input.nombre
    ]
  );

  await recordVisit(
    db,
    visit,
    'pendiente',
    user,
    'Solicitud registrada',
    input.fecha,
    input.hora
  );

  return visit.id;
}

/* ==========================================
   COMPROBANTE DE SOLICITUD
========================================== */

export async function receipt(db, id) {
  return (
    await db.query(
      `SELECT
        v.id,
        v.estado,
        v.nombre_solicitante AS nombre,
        v.fecha_deseada::text AS fecha,
        left(v.hora_deseada::text, 5) AS hora,
        v.duracion,
        i.nombre_publico AS inmueble,
        (v.estado = ANY($2) AND (v.estado <> 'pendiente' OR v.expira_en IS NULL OR v.expira_en > now())
          AND ((v.fecha_deseada + v.hora_deseada) AT TIME ZONE 'America/Mexico_City') > now()) AS editable

       FROM whatsapp.visitas v

       LEFT JOIN whatsapp.inmuebles_comerciales i
         ON i.id = v.inmueble_id

       WHERE v.id = $1`,
      [id, activeStates]
    )
  ).rows[0];
}

export async function availableReschedule(db, visit, unit, fecha, hora) {
  if (!day(fecha) || typeof hora !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hora)) {
    fail('Selecciona una fecha y una hora válidas.', 400);
  }
  const { reglas, dias } = await agendaRange(db, unit, { desde: fecha, hasta: fecha, exclude: visit.id });
  if (!dias[fecha]?.horas.includes(hora)) fail('Ese horario ya no está disponible. Elige otro.');
  return reglas;
}

/* ==========================================
   HISTORIAL Y NOTIFICACIONES
========================================== */

export async function recordVisit(
  db,
  visit,
  status,
  user,
  reason,
  fecha,
  hora
) {
  /* Registrar el cambio en el historial */

  await db.query(
    `INSERT INTO whatsapp.agenda_historial(
      visita_id,
      usuario_id,
      estado,
      motivo,
      datos
    )
    VALUES($1, $2, $3, $4, $5)`,
    [
      visit.id,
      user,
      status,
      reason,
      {
        fecha,
        hora
      }
    ]
  );

  /*
    Omitir recordatorios y notificaciones
    pendientes que ya no correspondan
    al estado actual de la visita.
  */

  await db.query(
    `UPDATE whatsapp.agenda_envios
     SET estado = 'omitido'
     WHERE visita_id = $1
     AND estado = 'pendiente'`,
    [visit.id]
  );

  /*
    Conservar las reglas existentes:
    no enviar notificaciones para visitas
    realizadas o cuando el cliente no asistió.
  */

  if (
    !visit.conversacion_id ||
    ['realizada', 'no_asistio'].includes(status)
  ) {
    return;
  }

  /* Consultar el nombre público del inmueble */

  const unit = (
    await db.query(
      `SELECT nombre_publico
       FROM whatsapp.inmuebles_comerciales
       WHERE id = $1`,
      [visit.inmueble_id]
    )
  ).rows[0]?.nombre_publico ?? 'el inmueble';

  /* Generar notificación personalizada */

  const message = visitMessage(
    visit,
    status,
    unit,
    fecha,
    hora
  );

  /* Registrar notificación pendiente */

  await db.query(
    `INSERT INTO whatsapp.agenda_envios(
      id,
      visita_id,
      conversacion_id,
      clase,
      texto
    )
    VALUES($1, $2, $3, $4, $5)`,
    [
      randomUUID(),
      visit.id,
      visit.conversacion_id,
      status,
      message
    ]
  );

  /* ==========================================
     PROGRAMACIÓN DE RECORDATORIOS
  ========================================== */

  if (
    !visit.recordatorios_autorizados ||
    status !== 'confirmada'
  ) {
    return;
  }

  const {
    recordatorios
  } = await agendaRules(db);

  const reminder = reminderMessage(
    visit,
    unit,
    fecha,
    hora
  );

  for (const minutes of recordatorios) {
    await db.query(
      `INSERT INTO whatsapp.agenda_envios(
        id,
        visita_id,
        conversacion_id,
        clase,
        texto,
        disponible_en
      )

      SELECT
        $1,
        $2,
        $3,
        'recordatorio',
        $4,
        t

      FROM (
        SELECT (
          ($5::date + $6::time)
          AT TIME ZONE '${zone}'
        ) - make_interval(mins => $7) AS t
      ) r

      WHERE t > now()`,
      [
        randomUUID(),
        visit.id,
        visit.conversacion_id,
        reminder,
        fecha,
        hora,
        minutes
      ]
    );
  }
}
