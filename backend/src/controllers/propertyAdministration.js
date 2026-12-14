import { realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { pool } from '../config/db.js';
import { parsePropertyDetails, parseRoomDetails, PropertyInputError } from '../validators/property.js';
import { documentFields, handlePropertyForm, propertyHistory, propertyStorage, readDocuments, withPropertyTransaction } from './propertyController.js';

const unitFields = (alias) => `${alias}.estatus, ${alias}.precio, ${alias}.dia_pago, ${alias}.observaciones,
  to_char(${alias}.fecha_uso, 'YYYY-MM-DD"T"HH24:MI') AS fecha_uso,
  to_char(${alias}.fecha_desuso, 'YYYY-MM-DD"T"HH24:MI') AS fecha_desuso,
  ${alias}.doc_ine IS NOT NULL AND ${alias}.doc_ine <> '' AS doc_ine,
  ${alias}.doc_domicilio IS NOT NULL AND ${alias}.doc_domicilio <> '' AS doc_domicilio,
  ${alias}.doc_contrato IS NOT NULL AND ${alias}.doc_contrato <> '' AS doc_contrato`;

function recordId(value) {
  if (!/^[1-9]\d{0,9}$/.test(value) || Number(value) > 2147483647) return null;
  return Number(value);
}

function missing(message, status = 404) {
  return Object.assign(new Error(message), { status });
}

export async function listProperties(_req, res) {
  const { rows } = await pool.query(`
    SELECT p.id, p.tipo, p.nombre, p.direccion, p.titular, ${unitFields('d')},
      (SELECT count(*)::int FROM public.habitaciones h WHERE h.id_control = p.id) AS habitaciones
    FROM public.propiedad_control p
    LEFT JOIN LATERAL (
      SELECT * FROM public.propiedad_detalle WHERE id_control = p.id ORDER BY id DESC LIMIT 1
    ) d ON true
    ORDER BY p.tipo, lower(p.nombre), p.id
  `);
  return res.set('Cache-Control', 'no-store').json({ propiedades: rows });
}

export async function listRooms(req, res) {
  const id = recordId(req.params.id);
  const { rows: [building] } = await pool.query(`
    SELECT p.id, p.nombre, e.filas, e.columnas,
      ARRAY(SELECT row_to_json(room) FROM (
        SELECT h.id, h.numero AS posicion, h.numero_habitacion AS numero, h.titular, ${unitFields('h')}
        FROM public.habitaciones h WHERE h.id_control = p.id ORDER BY h.id
      ) room) AS habitaciones
    FROM public.propiedad_control p
    LEFT JOIN LATERAL (
      SELECT filas, columnas FROM public.edificio_esquema WHERE id_control = p.id ORDER BY id_esquema DESC LIMIT 1
    ) e ON true
    WHERE p.id = $1 AND p.tipo = 'edificio'
  `, [id]);
  if (!building) return res.status(404).json({ message: 'No se encontró el edificio.' });
  return res.set('Cache-Control', 'no-store').json(building);
}

function unitValues(unit, documents) {
  return [unit.estatus, unit.fechaUso, unit.fechaDesuso, unit.diaPago, unit.precio, unit.observaciones,
    ...documentFields.map((field) => documents.get(field) ?? null)];
}

export function updateProperty(req, res) {
  const id = recordId(req.params.id);
  return handlePropertyForm(req, res, 200, async (client, input, files) => {
    const { rows: [current] } = await client.query('SELECT tipo FROM public.propiedad_control WHERE id = $1 FOR UPDATE', [id]);
    if (!current) throw missing('No se encontró la propiedad.');
    const property = parsePropertyDetails({ ...input, tipo: current.tipo });
    const documents = await readDocuments(files, current.tipo === 'edificio' ? [] : ['']);
    await client.query('UPDATE public.propiedad_control SET nombre=$2, direccion=$3, titular=$4 WHERE id=$1', [id, property.nombre, property.direccion, property.titular]);
    const values = [id, ...unitValues(property, documents)];
    const updated = await client.query(`UPDATE public.propiedad_detalle SET
      estatus=$2, fecha_uso=$3, fecha_desuso=$4, dia_pago=$5, precio=$6, observaciones=$7,
      doc_ine=COALESCE($8,doc_ine), doc_domicilio=COALESCE($9,doc_domicilio), doc_contrato=COALESCE($10,doc_contrato)
      WHERE id=(SELECT id FROM public.propiedad_detalle WHERE id_control=$1 ORDER BY id DESC LIMIT 1)`, values);
    if (!updated.rowCount) await client.query(`INSERT INTO public.propiedad_detalle
      (id_control,estatus,fecha_uso,fecha_desuso,dia_pago,precio,observaciones,doc_ine,doc_domicilio,doc_contrato)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, values);
    await propertyHistory(client, id, req.auth.userId, 'editar propiedad', `Se actualizó ${property.tipo} '${property.nombre}'`);
    return { id, nombre: property.nombre };
  });
}

export function updateRoom(req, res) {
  const id = recordId(req.params.id);
  const roomId = recordId(req.params.roomId);
  return handlePropertyForm(req, res, 200, async (client, input, files) => {
    const room = parseRoomDetails(input);
    const documents = await readDocuments(files, ['']);
    const { rows: [saved] } = await client.query(`UPDATE public.habitaciones h SET
      estatus=$3, fecha_uso=$4, fecha_desuso=$5, dia_pago=$6, precio=$7, observaciones=$8,
      doc_ine=COALESCE($9,h.doc_ine), doc_domicilio=COALESCE($10,h.doc_domicilio), doc_contrato=COALESCE($11,h.doc_contrato),
      numero_habitacion=$12, titular=$13
      FROM public.propiedad_control p WHERE h.id_control=$1 AND h.id=$2 AND p.id=h.id_control AND p.tipo='edificio'
      RETURNING h.numero AS posicion, p.nombre AS edificio`, [id, roomId, ...unitValues(room, documents), room.numero, room.titular]);
    if (!saved) throw missing('No se encontró la habitación.');
    const nombre = room.numero || saved.posicion || `#${roomId}`;
    await propertyHistory(client, id, req.auth.userId, 'editar habitación', `Se actualizó habitación ${nombre} en edificio '${saved.edificio}'`);
    return { id: roomId, nombre };
  });
}

export async function deleteProperty(req, res) {
  const id = recordId(req.params.id);
  try {
    const deleted = await withPropertyTransaction(async (client) => {
      // Payment registration takes the same lock before writing a payment.
      const { rows: [property] } = await client.query('SELECT id,tipo,nombre FROM public.propiedad_control WHERE id=$1 FOR UPDATE', [id]);
      if (!property) throw missing('No se encontró la propiedad.');

      const { rowCount } = await client.query('SELECT 1 FROM public.pagos WHERE id_control=$1 LIMIT 1', [id]);
      if (rowCount) throw missing('Esta propiedad tiene pagos vinculados y no se puede eliminar.', 409);

      await client.query('DELETE FROM public.habitaciones WHERE id_control=$1', [id]);
      await client.query('DELETE FROM public.edificio_esquema WHERE id_control=$1', [id]);
      await client.query('DELETE FROM public.propiedad_detalle WHERE id_control=$1', [id]);
      await client.query('DELETE FROM public.propiedad_control WHERE id=$1', [id]);
      await propertyHistory(client, id, req.auth.userId, 'Eliminar propiedad', `Se eliminó ${property.tipo} '${property.nombre}' (ID ${id}).`);
      return { id, nombre: property.nombre };
    });
    return res.json(deleted);
  } catch (error) {
    if (error.status === 404 || error.status === 409) return res.status(error.status).json({ message: error.message });
    throw error;
  }
}

export async function resolveDocument(value) {
  if (!value) return null;
  const stored = value.trim().replaceAll('\\', '/').replace(/^\/(?=(?:uploads|storage)\/)/, '');
  const ext = extname(stored).toLowerCase();
  if (!['.pdf', '.png', '.jpg', '.jpeg'].includes(ext)) return null;
  const newPrefix = 'storage/propiedades/';
  const oldPrefix = 'uploads/';
  const legacyRoot = process.env.LEGACY_UPLOADS_DIR || (process.platform === 'win32' ? 'C:/xampp/htdocs/buildings/uploads' : null);
  const root = stored.startsWith(newPrefix) ? propertyStorage : (stored.startsWith(oldPrefix) ? legacyRoot : null);
  if (!root) return null;
  const localPath = stored.slice(stored.startsWith(newPrefix) ? newPrefix.length : oldPrefix.length);
  try {
    const base = await realpath(root);
    const candidate = await realpath(resolve(base, localPath));
    const child = relative(base, candidate);
    if (!child || child === '..' || child.startsWith(`..${sep}`) || isAbsolute(child) || !(await stat(candidate)).isFile()) return null;
    return { candidate, ext };
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  }
}

export async function downloadPropertyDocument(req, res, next) {
  const { field, roomId } = req.params;
  if (!documentFields.includes(field)) return res.status(404).json({ message: 'No se encontró el documento.' });
  const id = recordId(req.params.id);
  const { rows: [record] } = roomId ? await pool.query(`SELECT h.${field} AS ruta
    FROM public.habitaciones h JOIN public.propiedad_control p ON p.id=h.id_control
    WHERE h.id_control=$1 AND h.id=$2 AND p.tipo='edificio'`, [id, recordId(roomId)]) : await pool.query(`SELECT d.${field} AS ruta
    FROM public.propiedad_detalle d JOIN public.propiedad_control p ON p.id=d.id_control
    WHERE p.id=$1 ORDER BY d.id DESC LIMIT 1`, [id]);
  const document = await resolveDocument(record?.ruta);
  if (!document) return res.status(404).json({ message: 'El archivo no está disponible.' });
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  return res.download(document.candidate, `${field}${document.ext}`, (error) => {
    if (error && error.code !== 'ECONNABORTED') next(error);
  });
}

export function replacePropertyDocument(req, res) {
  const { field, roomId } = req.params;
  if (!documentFields.includes(field)) return res.status(404).json({ message: 'No se encontró el documento.' });
  const id = recordId(req.params.id);
  return handlePropertyForm(req, res, 200, async (client, _input, files) => {
    const docs = await readDocuments(files, [''], [field]);
    const path = docs.get(field);
    if (!path) throw new PropertyInputError('Selecciona el archivo de reemplazo.');
    const { rows: [property] } = await client.query('SELECT nombre,tipo FROM public.propiedad_control WHERE id=$1 FOR UPDATE', [id]);
    if (!property) throw missing('No se encontró la propiedad.');
    let target = property.nombre;
    if (roomId) {
      if (property.tipo !== 'edificio') throw missing('No se encontró la habitación.');
      const { rows: [room] } = await client.query(`UPDATE public.habitaciones SET ${field}=$3
        WHERE id_control=$1 AND id=$2 RETURNING numero,numero_habitacion`, [id, recordId(roomId), path]);
      if (!room) throw missing('No se encontró la habitación.');
      target = `habitación ${room.numero_habitacion || room.numero || roomId} de ${property.nombre}`;
    } else {
      if (property.tipo === 'edificio') throw missing('Selecciona una habitación del edificio.');
      const result = await client.query(`UPDATE public.propiedad_detalle SET ${field}=$2
        WHERE id=(SELECT id FROM public.propiedad_detalle WHERE id_control=$1 ORDER BY id DESC LIMIT 1)`, [id, path]);
      if (!result.rowCount) throw missing('No se encontró el detalle de la propiedad.');
    }
    const label = { doc_ine: 'INE', doc_domicilio: 'comprobante de domicilio', doc_contrato: 'contrato' }[field];
    await propertyHistory(client, id, req.auth.userId, 'Reemplazar documento', `Se actualizó el documento (${label}) de ${target}.`);
    return { documento: field };
  }, null);
}
