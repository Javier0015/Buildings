import { randomUUID } from 'node:crypto';
import { mkdir, open, unlink } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { pool } from '../config/db.js';
import { parseProperty, PropertyInputError } from '../validators/property.js';

export const propertyStorage = fileURLToPath(new URL('../../storage/propiedades/', import.meta.url));
export const documentFields = ['doc_ine', 'doc_domicilio', 'doc_contrato'];
const signatures = { '.pdf': '%PDF-', '.png': '89504e470d0a1a0a', '.jpg': 'ffd8ff', '.jpeg': 'ffd8ff' };

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, done) => mkdir(propertyStorage, { recursive: true }).then(() => done(null, propertyStorage), done),
    filename: (_req, file, done) => done(null, randomUUID() + extname(file.originalname).toLowerCase()),
  }),
  limits: { files: 300, fileSize: 10 * 1024 * 1024, fields: 1, fieldSize: 1024 * 1024, fieldNameSize: 64 },
  fileFilter: (_req, file, done) => {
    const ext = extname(file.originalname).toLowerCase();
    if (!Object.hasOwn(signatures, ext)) return done(new PropertyInputError('Solo puedes adjuntar archivos PDF, JPG o PNG.'));
    return done(null, true);
  },
}).any();

export async function readDocuments(files, prefixes, fields = documentFields) {
  const allowed = new Set(prefixes.flatMap((prefix) => fields.map((field) => prefix + field)));
  const documents = new Map();
  for (const file of files) {
    if (!allowed.has(file.fieldname) || documents.has(file.fieldname)) throw new PropertyInputError('Hay documentos repetidos o fuera de su sección.');
    const ext = extname(file.filename);
    const handle = await open(file.path, 'r');
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(8), 0, 8, 0);
      const signature = buffer.subarray(0, bytesRead).toString(ext === '.pdf' ? 'ascii' : 'hex');
      if (!signature.startsWith(signatures[ext])) throw new PropertyInputError('Un archivo no coincide con su formato PDF, JPG o PNG.');
    } finally {
      await handle.close();
    }
    documents.set(file.fieldname, `storage/propiedades/${file.filename}`);
  }
  return documents;
}

export function propertyHistory(client, id, userId, type, description) {
  return client.query(`INSERT INTO public.propiedad_historico (id_control, tipo_movimiento, usuario, fecha, descripcion)
    VALUES ($1,$2,$3,CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City',$4)`, [id, type, userId, description]);
}

async function saveProperty(client, property, documents, userId) {
  const { rows: [{ id }] } = await client.query(
    'INSERT INTO public.propiedad_control (tipo, nombre, direccion, titular) VALUES ($1, $2, $3, $4) RETURNING id',
    [property.tipo, property.nombre, property.direccion, property.titular],
  );
  const docs = (prefix = '') => documentFields.map((field) => documents.get(prefix + field) ?? null);
  await client.query(`INSERT INTO public.propiedad_detalle
    (id_control, estatus, fecha_uso, fecha_desuso, dia_pago, precio, doc_ine, doc_domicilio, doc_contrato, observaciones)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
  [id, property.estatus, property.fechaUso, property.fechaDesuso, property.diaPago, property.precio, ...docs(), property.observaciones]);

  const history = (type, description) => propertyHistory(client, id, userId, type, description);
  await history('insertar propiedad', `Se registró propiedad ${property.tipo} '${property.nombre}' en '${property.direccion}'`);

  if (property.tipo === 'edificio') {
    await client.query('INSERT INTO public.edificio_esquema (id_control, filas, columnas) VALUES ($1,$2,$3)', [id, property.filas, property.columnas]);
    for (const room of property.habitaciones) {
      await client.query(`INSERT INTO public.habitaciones
        (id_control, numero, numero_habitacion, estatus, titular, fecha_uso, fecha_desuso, precio, dia_pago, doc_ine, doc_domicilio, doc_contrato, observaciones)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [id, room.posicion, room.numero, room.estatus, room.titular, room.fechaUso, room.fechaDesuso, room.precio, room.diaPago, ...docs(`${room.posicion}:`), room.observaciones]);
      await history('agregar habitación', `Se agregó habitación ${room.posicion} en edificio '${property.nombre}'`);
    }
  }
  return id;
}

export async function requireActivePropertyUser(req, res, next) {
  const { rows: [account] } = await pool.query('SELECT usuario FROM public.usuarios WHERE id = $1 AND activo = 1', [req.auth.userId]);
  if (!account) return res.status(401).json({ message: 'La sesión ya no está disponible.' });
  req.auth.usuario = account.usuario;
  return next();
}

export async function withPropertyTransaction(operation) {
  const client = await pool.connect();
  let rollbackError;
  try {
    await client.query('BEGIN');
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (failure) { rollbackError = failure; }
    throw error;
  } finally {
    client.release(rollbackError);
  }
}

export async function handlePropertyForm(req, res, status, operation, field = 'propiedad') {
  if (!req.is('multipart/form-data')) return res.status(400).json({ message: 'Envía el formulario de registro.' });

  try {
    await new Promise((resolve, reject) => upload(req, res, (error) => error ? reject(error) : resolve()));
  } catch (error) {
    if (error instanceof multer.MulterError) return res.status(400).json({ message: 'El tamaño o la cantidad de archivos supera el límite. Cada documento admite hasta 10 MB.' });
    if (error instanceof PropertyInputError) return res.status(400).json({ message: error.message });
    if (error.message === 'Unexpected end of form') return res.status(400).json({ message: 'El formulario llegó incompleto.' });
    throw error;
  }

  const files = req.files ?? [];
  let committed = false;
  try {
    let input = {};
    if (field) {
      try { input = JSON.parse(req.body[field]); } catch { throw new PropertyInputError('El formulario de registro es inválido.'); }
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new PropertyInputError('El formulario de registro es inválido.');
    const result = await withPropertyTransaction((client) => operation(client, input, files));
    committed = true;
    return res.status(status).json(result);
  } catch (error) {
    if (error instanceof PropertyInputError) return res.status(400).json({ message: error.message });
    if (error.status === 404 || error.status === 409) return res.status(error.status).json({ message: error.message });
    throw error;
  } finally {
    if (!committed) {
      const results = await Promise.allSettled(files.map(({ path }) => unlink(path)));
      if (results.some(({ status }) => status === 'rejected')) console.error('No se pudo limpiar un adjunto sin registro.');
    }
  }
}

export function createProperty(req, res) {
  return handlePropertyForm(req, res, 201, async (client, input, files) => {
    const property = parseProperty(input);
    const prefixes = property.tipo === 'edificio' ? property.habitaciones.map(({ posicion }) => `${posicion}:`) : [''];
    const documents = await readDocuments(files, prefixes);
    const id = await saveProperty(client, property, documents, req.auth.userId);
    return { id, nombre: property.nombre };
  });
}
