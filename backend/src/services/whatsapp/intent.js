export const plain = (text) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();
export function intent(text) {
  const input = plain(text).replace(/[¿?¡!.,]/g, ' ').replace(/\s+/g, ' ').trim();
  const commands = { menu:'inicio', inicio:'inicio', reiniciar:'inicio', 'comenzar de nuevo':'inicio', volver:'atras', atras:'atras', cancelar:'cancelar', ayuda:'ayuda', salir:'salir', mas:'mas', 'ver mas propiedades':'mas', 'pagina anterior':'anterior', 'otras propiedades':'otras', 'ver otras propiedades':'otras' };
  if (Object.hasOwn(commands,input)) return { action:commands[input] };
  if (/^(?:(?:ver|gestionar|administrar|consultar) )?mis? (?:citas?|visitas?)$/.test(input)
    || /\b(?:cancelar|reagendar|reprogramar|cambiar)\b.*\b(?:cita|visita|horario)\b/.test(input)) return { action:'mis_visitas' };
  if (/\b(asesor(?:a)?|atencion humana|hablar con (?:alguien|una persona|el encargado)|me pueden atender)\b/.test(input)) return { action:'asesor' };
  const actions = { fotos:/\b(fotos?|fotografias?|imagenes)\b/, renta:/\b(precio|cuanto cuesta|renta mensual)\b/,
    requisitos:/\brequisitos\b/, deposito:/\bdeposito\b/, servicios:/\bservicios\b/, amenidades:/\bamenidades\b/,
    restricciones:/\brestricciones\b/, ubicacion:/\b(ubicacion|donde queda)\b/,
    visita:/\b(agendar|cita|visita|conocerla|puedo verla)\b/ };
  const matches = Object.entries(actions).filter(([,pattern]) => pattern.test(input));
  const categories = [['casa',/\bcasas?\b/],['habitacion',/\b(habitacion(?:es)?|cuartos?)\b/],['local',/\b(local(?:es)?|espacio comercial)\b/]].filter(([, pattern]) => pattern.test(input));
  const range = plain(text).match(/\b(?:entre|de)\s+\$?([\d,]+)\s+(?:y|a)\s+\$?([\d,]+)/);
  const cap = plain(text).match(/(?:\b(?:hasta|maximo|presupuesto(?: de)?)\s+\$?|\$)([\d,]+)/);
  const amount = (value) => Number(value.replaceAll(',',''));
  const min = range ? amount(range[1]) : null;
  const max = range ? amount(range[2]) : cap ? amount(cap[1]) : null;
  if (matches.length > 1 || categories.length > 1 || (max !== null && (max < (min ?? 0) || max > 99999999))) return { action:'aclarar' };
  if (matches.length) return { action:matches[0][0] };
  if (categories.length || max !== null) return { action:'buscar', tipo:categories[0]?.[0], min, max };
  if (/^\d{1,2}$/.test(input)) return { number:input };
  return {};
}

export function visitDate(text, today) {
  const input = plain(text);
  const weekdays = ['domingo','lunes','martes','miercoles','jueves','viernes','sabado'];
  const weekday = weekdays.indexOf(input.replace(/^(?:el )?(?:proximo )?/, ''));
  const base = new Date(today+'T00:00:00Z');
  const relative = { hoy:0, manana:1, 'pasado manana':2 };
  const offset = Object.hasOwn(relative,input) ? relative[input] : (weekday < 0 ? null : (weekday - base.getUTCDay() + 7) % 7 || 7);
  if (offset !== null) {
    base.setUTCDate(base.getUTCDate()+offset);
    return base.toISOString().slice(0,10);
  }
  const date = new Date(input+'T00:00:00Z');
  return /^20\d\d-\d\d-\d\d$/.test(input) && Number.isFinite(+date) && date.toISOString().slice(0,10) === input && input >= today ? input : null;
}

export function visitTime(text) {
  const input = plain(text).replace(/[\s.]/g,'');
  const match = input.match(/^(\d{1,2})(?::([0-5]\d))?(am|pm)?$/);
  if (!match) return null;
  const [, raw, minutes, period] = match;
  const hour = Number(raw);
  if (period ? hour < 1 || hour > 12 : !minutes || hour > 23) return null;
  return String(period ? hour % 12 + (period === 'pm' ? 12 : 0) : hour).padStart(2,'0')+':'+(minutes ?? '00');
}
