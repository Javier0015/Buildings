export class PropertyInputError extends Error {}

function invalid(message) {
  throw new PropertyInputError(message);
}

function text(value, max, label, required = false) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if ((required && !clean) || [...clean].length > max || clean.includes('\0')) {
    invalid(`${label} debe tener ${required ? 'entre 1 y' : 'como máximo'} ${max} caracteres.`);
  }
  return clean || null;
}

function date(value) {
  if (!value) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) invalid('Fecha u hora inválida.');
  const parsed = new Date(`${value}Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 16) !== value || value.startsWith('0000')) {
    invalid('Fecha u hora inválida.');
  }
  return value;
}

function unit(input, room = false) {
  const { estatus, precio, dia_pago } = input;
  const statuses = room ? ['ocupado', 'desocupado', 'inutilizable'] : ['ocupado', 'desocupado'];
  if (!statuses.includes(estatus)) invalid('Selecciona un estatus válido.');
  if (precio && (typeof precio !== 'string' || !/^\d{1,8}(?:\.\d{1,2})?$/.test(precio))) {
    invalid('El precio debe ser positivo o cero y tener hasta dos decimales.');
  }
  if (dia_pago && (typeof dia_pago !== 'string' || !/^(?:[1-9]|[12]\d|3[01])$/.test(dia_pago))) {
    invalid('El día de pago debe estar entre 1 y 31.');
  }
  const fechaUso = date(input.fecha_uso);
  const fechaDesuso = date(input.fecha_desuso);
  if (fechaUso && fechaDesuso && fechaUso > fechaDesuso) invalid('La fecha de desuso debe ser posterior o igual a la fecha de uso.');
  return { estatus, precio: precio || null, diaPago: dia_pago || null, fechaUso, fechaDesuso, observaciones: text(input.observaciones, 4000, 'Observaciones') };
}

export function parsePropertyDetails(input) {
  if (!input || typeof input !== 'object') invalid('Envía los datos del registro.');
  const { tipo } = input;
  if (!['casa', 'local', 'edificio'].includes(tipo)) invalid('Selecciona casa, edificio o local.');

  const property = {
    tipo,
    nombre: text(input.nombre, 100, 'El nombre', true),
    direccion: text(input.direccion, 255, 'La dirección', true),
    titular: text(input.titular, 100, 'El titular', true),
  };
  return { ...property, ...unit(input) };
}

export function parseRoomDetails(input) {
  return { ...unit(input, true), numero: text(input.numero, 50, 'El número de habitación'), titular: text(input.titular, 100, 'El titular de la habitación') };
}

export function parseProperty(input) {
  const { tipo, filas, columnas, habitaciones } = input ?? {};
  const general = tipo === 'edificio'
    ? { tipo, nombre: input.nombre, direccion: input.direccion, titular: input.titular, observaciones: input.observaciones, estatus: 'desocupado' }
    : input;
  const property = parsePropertyDetails(general);

  if (tipo !== 'edificio') return { ...property, habitaciones: [] };

  if (![filas, columnas].every((value) => Number.isInteger(value) && value >= 1 && value <= 10)) {
    invalid('Configura entre 1 y 10 pisos y habitaciones por piso.');
  }
  if (!Array.isArray(habitaciones) || habitaciones.length > filas * columnas) invalid('La distribución de habitaciones es inválida.');

  const used = new Set();
  const rooms = habitaciones.map((room) => {
    if (!room || typeof room.posicion !== 'string' || !/^(?:[1-9]|10)-(?:[1-9]|10)$/.test(room.posicion)) {
      invalid('Selecciona una posición válida para la habitación.');
    }
    const [floor, column] = room.posicion.split('-').map(Number);
    if (floor > filas || column > columnas || used.has(room.posicion)) invalid('Hay habitaciones repetidas o fuera de la cuadrícula.');
    used.add(room.posicion);
    return { ...parseRoomDetails(room), posicion: room.posicion };
  });

  return { ...property, filas, columnas, habitaciones: rooms };
}
