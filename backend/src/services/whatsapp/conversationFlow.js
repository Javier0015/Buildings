
import { intent } from './intent.js';

const currency = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN'
});

const rent = (item) =>
  item.precio != null
    ? currency.format(item.precio) + ' MXN al mes'
    : 'Renta por confirmar';

const menu = [
  '*¿Qué tipo de inmueble estás buscando?*',
  '',
  '1. 🏡 Casa',
  '2. 🛏️ Habitación',
  '3. 🏪 Local comercial',
  '4. 👤 Hablar con un asesor',
  '5. 📅 Mis visitas'
].join('\n');

const categories = {
  1: 'casa',
  2: 'habitacion',
  3: 'local',
  4: 'asesor',
  5: 'mis_visitas'
};

const categoryNames = {
  casa: 'Casas disponibles',
  habitacion: 'Habitaciones disponibles',
  local: 'Locales comerciales disponibles'
};

const categoryIcons = {
  casa: '🏡',
  habitacion: '🛏️',
  local: '🏪'
};

const homeData = (data) => ({
  name: data.name,
  historial: data.historial,
  saludado: true,
  options: categories
});

const greetings = [
  'Te damos la bienvenida a *Buildings*. Estoy aquí para ayudarte a encontrar el espacio ideal para ti.',
  '¡Qué gusto saludarte! Soy el asistente inmobiliario de *Buildings* y con gusto te ayudaré a encontrar tu próximo espacio.',
  'Gracias por contactar a *Buildings*. Será un placer ayudarte a encontrar una propiedad que se adapte a tus necesidades.'
];

const endings = [
  '¡Gracias por tu interés en *Buildings*! 😊\n\nCuando quieras continuar con tu búsqueda, estaremos encantados de ayudarte.',
  'Ha sido un gusto atenderte. 👋\n\nRecuerda que puedes escribirnos cuando necesites consultar nuestras propiedades.\n\n¡Que tengas un excelente día!',
  '¡Gracias por visitarnos! 🏡\n\nAquí estaremos cuando quieras encontrar tu próximo espacio.'
];

const variant = (texts) =>
  texts[Math.floor(Math.random() * texts.length)];

const action = (text, step = 'inicio', data = {}) => ({
  text:
    step === 'inmueble'
      ? `${text}\n\n_Para regresar, escribe menú._`
      : text,
  step,
  data
});

const visitSteps = new Set([
  'nombre',
  'fecha',
  'hora',
  'comentarios',
  'confirmar',
  'confirmar_nombre'
]);

const details = {
  renta: 'Renta mensual',
  requisitos: '📋 Consultar requisitos de renta',
  deposito: '💵 Consultar depósito',
  servicios: '💡 Consultar servicios incluidos',
  amenidades: '✨ Conocer amenidades',
  restricciones: '📌 Consultar restricciones',
  ubicacion: '📍 Consultar ubicación'
};

const detailTitles = {
  renta: '💰 Renta mensual',
  requisitos: '📋 Requisitos de arrendamiento',
  deposito: '💵 Depósito requerido',
  servicios: '💡 Servicios incluidos',
  amenidades: '✨ Amenidades de la propiedad',
  restricciones: '📌 Consideraciones y restricciones',
  ubicacion: '📍 Ubicación de la propiedad'
};

const value = (item, key) => {
  if (key === 'renta') return rent(item);

  if (key === 'deposito') {
    return item.deposito == null
      ? null
      : currency.format(item.deposito) + ' MXN';
  }

  const field =
    item[key === 'ubicacion' ? 'ubicacion_publica' : key];

  return Array.isArray(field)
    ? field.join(', ')
    : field;
};

const remember = (data, label) => ({
  ...data,
  historial: [...(data.historial ?? []), label].slice(-50)
});

/* ==========================================
   LISTADO DE INMUEBLES DISPONIBLES
========================================== */

async function list(data, settings, catalog) {
  const {
    tipo,
    page = 0,
    cursors = [0],
    min = null,
    max = null
  } = data;

  const size = Math.min(settings.max_resultados, 5);

  const rows = await catalog.find(
    tipo,
    cursors[page],
    size + 1,
    min,
    max
  );

  const options = rows.slice(0, size);

  if (!options.length) {
    return action(
      `🏡 *Por el momento no tenemos opciones disponibles para tu búsqueda.*\n\n` +
      `${settings.sin_disponibilidad || ''}\n\n` +
      `Si gustas, podemos explorar otro tipo de propiedad o comunicarte con uno de nuestros asesores.\n\n` +
      `${menu}`,
      'inicio',
      homeData(data)
    );
  }

  const entries = options.map((item, i) => {
    return [
      `*${i + 1}. ${item.nombre_publico}*`,

      item.numero
        ? `🚪 Habitación: ${item.numero}`
        : null,

      item.ubicacion_publica
        ? `📍 ${item.ubicacion_publica}`
        : null,

      `💰 ${rent(item)}`,

      '🟢 Disponible para renta'
    ]
      .filter(Boolean)
      .join('\n');
  });

  const next =
    rows.length > size
      ? options.at(-1).id
      : null;

  const intro =
    page === 0 && !next && rows.length === 1
      ? '¡Excelente! 😊 Tenemos una opción que podría interesarte.'
      : '¡Con gusto! 😊 Te comparto algunas de nuestras propiedades disponibles.';

  const title =
    categoryNames[tipo] || 'Inmuebles disponibles';

  const icon =
    categoryIcons[tipo] || '🏠';

  const navigation = [
    next
      ? '➡️ Escribe *más* para conocer otras opciones.'
      : null,

    page
      ? '⬅️ Escribe *página anterior* para regresar.'
      : null
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = [
    intro,
    `${icon} *${title}*`,
    entries.join('\n\n'),
    '¿Alguna propiedad llamó tu atención?',
    'Responde con su número para conocer más detalles o escribe *fotos* para consultar imágenes.',
    navigation
  ]
    .filter(Boolean)
    .join('\n\n');

  return action(
    prompt,
    'inmueble',
    {
      ...remember(data, 'listado:' + tipo),
      prompt,
      photoRequested: false,
      page,
      cursors,
      next,
      ids: options.map((item) => item.id)
    }
  );
}

/* ==========================================
   DETALLES DEL INMUEBLE
========================================== */

async function showDetail(
  item,
  data,
  catalog,
  extra,
  photoUnit
) {
  const entries = [
    ...(
      await catalog.hasPhotos?.(item.id)
        ? [['fotos', '📸 Ver fotografías']]
        : []
    ),

    ...Object.entries(details).filter(
      ([key]) => key !== 'renta' && value(item, key)
    ),

    ['visita', '📅 Agendar una visita'],
    ['otras', '🔎 Ver otras propiedades'],
    ['asesor', '👤 Hablar con un asesor']
  ];

  const options = Object.fromEntries(
    entries.map(([key], index) => [
      index + 1,
      key
    ])
  );

  const icon =
    categoryIcons[data.tipo] || '🏠';

  const info = [
    `${icon} *${item.nombre_publico}*`,

    item.numero
      ? `🚪 Habitación: ${item.numero}`
      : null,

    item.ubicacion_publica
      ? `📍 Ubicación: ${item.ubicacion_publica}`
      : null,

    `💰 Renta: ${rent(item)}`,

    '🟢 Disponible para renta',

    item.descripcion
      ? `\n📝 *Acerca de la propiedad*\n${item.descripcion}`
      : null,

    value(item, 'servicios')
      ? `\n💡 *Servicios incluidos*\n${value(item, 'servicios')}`
      : null
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = [
    extra ?? info,

    '*¿Qué te gustaría hacer ahora?*',

    entries
      .map(
        ([, label], index) =>
          `${index + 1}. ${label}`
      )
      .join('\n'),

    '0. 🏠 Menú principal'
  ].join('\n\n');

  return {
    ...action(
      prompt,
      'detalle',
      {
        ...data,
        id: item.id,
        options,
        prompt
      }
    ),
    photoUnit
  };
}

/* ==========================================
   AGENDAMIENTO DE VISITAS
========================================== */

async function showBooking(item, data, catalog) {
  const link = await catalog.link?.(item.id);

  const message = link
    ? [
        '¡Nos encantará mostrarte esta propiedad! 😊',

        `Has elegido *${item.nombre_publico}*.`,

        'Para facilitar tu visita, hemos preparado un calendario en el que podrás elegir el día y horario que mejor se adapten a ti.',

        `📅 *Agenda tu visita aquí:*\n${link}`,

        'Una vez registrada tu solicitud, uno de nuestros asesores revisará los datos y te contactará por este mismo medio para confirmar tu visita.',

        '¡Esperamos conocerte pronto! 🏡'
      ].join('\n\n')
    : [
        '¡Con gusto te ayudamos a conocer esta propiedad! 😊',

        'Por el momento, nuestro calendario en línea no está disponible.',

        'Puedes solicitar atención de uno de nuestros asesores para coordinar tu visita personalmente.'
      ].join('\n\n');

  return showDetail(
    item,
    data,
    catalog,
    message
  );
}

/* ==========================================
   FOTOGRAFÍAS DEL INMUEBLE
========================================== */

async function showPhotos(item, data, catalog) {
  const available =
    await catalog.hasPhotos?.(item.id);

  const message = available
    ? [
        '¡Claro que sí! 📸',

        `Te comparto las fotografías disponibles de *${item.nombre_publico}* para que puedas conocer mejor la propiedad.`,

        'Si te gusta lo que ves, podemos ayudarte a agendar una visita.'
      ].join('\n\n')
    : [
        `Por el momento no contamos con fotografías disponibles de *${item.nombre_publico}*.`, 

        'Sin embargo, podemos ayudarte a conocer sus características o comunicarte con un asesor para obtener más información.'
      ].join('\n\n');

  return showDetail(
    item,
    data,
    catalog,
    message,
    available ? item.id : undefined
  );
}

/* ==========================================
   INMUEBLE NO DISPONIBLE
========================================== */

const missing = (data) =>
  action(
    [
      '¡Lo sentimos!',

      'La disponibilidad de esta propiedad ha cambiado y por el momento ya no se encuentra disponible para renta.',

      'Pero no te preocupes, podemos ayudarte a encontrar otras opciones. 😊',

      menu
    ].join('\n\n'),
    'inicio',
    homeData(data)
  );

/* ==========================================
   MOTOR CONVERSACIONAL
========================================== */

export async function advanceAssistant(
  text,
  state,
  settings,
  catalog
) {
  const {
    paso,
    datos: data
  } = state;

  const parsed = intent(text);
  const command = parsed.action;

  const home = () =>
    action(
      `¡Claro! Continuemos con tu búsqueda. 😊\n\n${menu}`,
      'inicio',
      homeData(data)
    );

  /* Transferencia a atención humana */

  const handoff = () => ({
    text: [
      '¡Claro, con mucho gusto! 😊',

      'He registrado tu solicitud para que uno de nuestros asesores pueda brindarte una atención más personalizada.',

      '👤 *Tu conversación está en espera de un asesor.*',

      'En cuanto esté disponible, continuará atendiéndote por este mismo medio.',

      'Mientras tanto, puedes compartirnos cualquier duda o información adicional.',

      '¡Muchas gracias por tu paciencia y por confiar en *Buildings*!'
    ].join('\n\n'),

    step: paso,
    data,
    human: true
  });

  const currentItem = () =>
    catalog.get(data.id);

  const browse = () =>
    list(
      {
        name: data.name,
        historial: data.historial,
        tipo: parsed.tipo ?? data.tipo,

        min:
          parsed.max == null
            ? data.min
            : parsed.min,

        max: parsed.max ?? data.max
      },
      settings,
      catalog
    );

  const exit = () =>
    action(
      variant(endings),
      'final_conversacional',
      {
        name: data.name,
        historial: data.historial
      }
    );

  const chosenCategory =
    (paso === 'inicio' ? categories : data.options ?? categories)[parsed.number];

  /* Comandos generales */

  if (
    command === 'asesor' ||
    (
      paso === 'inicio' &&
      chosenCategory === 'asesor'
    )
  ) {
    return handoff();
  }

  if (command === 'inicio') {
    return home();
  }

  if (command === 'salir') {
    return exit();
  }

  async function manageVisit(id) {
    const link = await catalog.manageVisit?.(id);
    if (!link) return action('Por ahora no puedo abrir esa visita. Puedes pedir ayuda a un asesor o escribir «menú».', 'inicio', homeData(data));
    return action(`Abre este enlace para *reprogramar o cancelar tu visita*.\n\n${link}\n\nEl cambio quedará registrado cuando lo confirmes.`,
      'inicio', homeData(data));
  }

  if (command === 'mis_visitas' || (paso === 'inicio' && chosenCategory === 'mis_visitas')) {
    const visits = await catalog.visits?.() ?? [];
    if (!visits.length) return action('No tienes visitas próximas que puedas modificar. Escribe «menú» para ver otras opciones.', 'inicio', homeData(data));
    if (visits.length === 1) return manageVisit(visits[0].id);
    const entries = visits.map((visit, index) => `${index + 1}. ${visit.inmueble} · ${visit.fecha} a las ${visit.hora}`);
    return action(`*Tus próximas visitas*\n\n${entries.join('\n')}\n\nEscribe el número de la visita que quieres cambiar o cancelar.`,
      'elegir_visita', { ...homeData(data), visitIds:visits.map((visit) => visit.id) });
  }
  if (paso === 'elegir_visita') {
    if (command === 'atras' || command === 'cancelar') return home();
    const id = data.visitIds?.[Number(parsed.number) - 1];
    return id ? manageVisit(id) : action('Escribe el número de la visita de la lista o «menú» para volver.', paso, data);
  }

  if (
    command === 'fotos' &&
    paso === 'inicio'
  ) {
    return action(
      [
        '¡Por supuesto! 📸',

        'Primero dime qué tipo de propiedad te interesa y con gusto te mostraré las fotografías disponibles.',

        menu
      ].join('\n\n'),
      'inicio',
      homeData(data)
    );
  }

  /* Búsqueda por categoría o presupuesto */

  if (
    command === 'buscar' &&
    (parsed.tipo || data.tipo)
  ) {
    return browse();
  }

  if (
    command === 'buscar' &&
    !parsed.tipo &&
    paso === 'inicio'
  ) {
    return action(
      [
        '¡Perfecto! 😊',

        'Tomaré en cuenta tu presupuesto para mostrarte las opciones que mejor se adapten a tus necesidades.',

        menu
      ].join('\n\n'),
      'inicio',
      {
        ...data,
        min: parsed.min,
        max: parsed.max,
        saludado: true
      }
    );
  }

  if (paso === 'presupuesto') {
    return list(
      {
        ...data,
        page: 0
      },
      settings,
      catalog
    );
  }

  /* Selección de inmueble */

  if (paso === 'inmueble') {
    if (
      command === 'mas' &&
      data.next
    ) {
      return list(
        {
          ...data,
          page: (data.page ?? 0) + 1,

          cursors: [
            ...(data.cursors ?? [0]).slice(
              0,
              (data.page ?? 0) + 1
            ),
            data.next
          ]
        },
        settings,
        catalog
      );
    }

    if (
      ['anterior', 'atras'].includes(command) &&
      data.page
    ) {
      return list(
        {
          ...data,
          page: data.page - 1
        },
        settings,
        catalog
      );
    }

    if (
      command === 'atras' ||
      command === 'cancelar'
    ) {
      return home();
    }

    const wantsPhotos =
      command === 'fotos';

    const ids = data.ids ?? [];

    if (
      wantsPhotos &&
      ids.length > 1
    ) {
      return action(
        [
          '¡Claro! 📸',

          '¿De cuál de nuestras propiedades te gustaría ver fotografías?',

          'Responde con el número correspondiente de la lista anterior.'
        ].join('\n\n'),
        paso,
        {
          ...data,
          photoRequested: true
        }
      );
    }

    const id = wantsPhotos
      ? ids[0]
      : ids[Number(parsed.number) - 1];

    if (!id) {
      return action(
        [
          'Disculpa, no logré identificar la propiedad que te interesa. 😊',

          'Puedes responder con el número de una de las propiedades de la lista anterior.',

          data.next
            ? 'También puedes escribir *más* para conocer otras opciones.'
            : null,

          data.page
            ? 'Escribe *página anterior* para regresar.'
            : null
        ]
          .filter(Boolean)
          .join('\n\n'),
        paso,
        data
      );
    }

    const item = await catalog.get(id);

    if (!item) {
      return missing(data);
    }

    const selected = remember(
      {
        ...data,
        photoRequested: false
      },
      'inmueble:' + id
    );

    return wantsPhotos || data.photoRequested
      ? showPhotos(item, selected, catalog)
      : showDetail(item, selected, catalog);
  }

  /* Acciones del inmueble seleccionado */

  if (paso === 'detalle') {
    const selected =
      parsed.number === '0'
        ? 'inicio'
        : data.options?.[parsed.number] ?? command;

    if (selected === 'inicio') {
      return home();
    }

    if (
      ['atras', 'otras', 'cancelar'].includes(selected)
    ) {
      return data.tipo
        ? list(data, settings, catalog)
        : home();
    }

    if (selected === 'asesor') {
      return handoff();
    }

    const item = await currentItem();

    if (!item) {
      return missing(data);
    }

    if (selected === 'visita') {
      return showBooking(
        item,
        data,
        catalog
      );
    }

    if (selected === 'fotos') {
      return showPhotos(
        item,
        data,
        catalog
      );
    }

    /* Información comercial adicional */

    if (Object.hasOwn(details, selected)) {
      const information = value(item, selected);

      const message = information
        ? [
            detailTitles[selected],

            `*${item.nombre_publico}*`,

            information,

            'Si tienes alguna otra duda, con gusto puedo ayudarte. 😊'
          ].join('\n\n')
        : [
            'Por el momento no contamos con esa información registrada.',

            'Si lo deseas, uno de nuestros asesores podrá brindarte más detalles sobre la propiedad.'
          ].join('\n\n');

      return showDetail(
        item,
        data,
        catalog,
        message
      );
    }

    return showDetail(
      item,
      data,
      catalog,

      command === 'ayuda'
        ? '¡Estoy aquí para ayudarte! 😊\n\nEstas son las opciones que tienes disponibles.'
        : 'Disculpa, no logré identificar tu solicitud.\n\nPuedes elegir alguna de las siguientes opciones para continuar.'
    );
  }

  /* Compatibilidad con solicitudes anteriores */

  if (
    visitSteps.has(paso) ||
    paso === 'descartar'
  ) {
    const details =
      paso === 'descartar'
        ? data.draft ?? data
        : data;

    const item =
      await catalog.get(details.id);

    return item
      ? showBooking(
          item,
          {
            ...details,
            name: undefined,
            date: undefined,
            time: undefined,
            comments: undefined
          },
          catalog
        )
      : missing(data);
  }

  /* Selección desde el menú principal */

  if (
    chosenCategory &&
    paso === 'inicio'
  ) {
    return list(
      {
        ...data,
        tipo: chosenCategory
      },
      settings,
      catalog
    );
  }

  /* Mensaje de bienvenida */

  if (
    paso === 'final_conversacional' ||
    !data.saludado
  ) {
    const hour = Number(
      new Intl.DateTimeFormat('es-MX', {
        timeZone: 'America/Mexico_City',
        hour: 'numeric',
        hourCycle: 'h23'
      }).format(new Date())
    );

    const greeting =
      hour < 12
        ? 'Buenos días'
        : hour < 19
          ? 'Buenas tardes'
          : 'Buenas noches';

    return action(
      [
        `¡Hola, ${greeting.toLowerCase()}${data.name ? ', ' + data.name : ''}! 👋`,

        variant(greetings),

        menu,

        'Puedes elegir una opción escribiendo su número o contarme directamente qué estás buscando.'
      ].join('\n\n'),
      'inicio',
      homeData(data)
    );
  }

  /* Respuesta no reconocida */

  return action(
    [
      'Disculpa, no logré comprender completamente tu mensaje. 😊',

      'Con gusto puedo ayudarte a encontrar una propiedad o comunicarte con uno de nuestros asesores.',

      menu,

      'Selecciona una opción para continuar.'
    ].join('\n\n'),
    'inicio',
    data
  );
}
