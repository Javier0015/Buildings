import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../../config/db.js';

export const photoFolder = fileURLToPath(new URL('../../../storage/whatsapp/fotos-comerciales/', import.meta.url));
export const maxPhotoBytes = 5 * 1024 * 1024;
export const photoId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function photoFormat(buffer) {
  if (!buffer || buffer.length > maxPhotoBytes) return null;
  if (buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (buffer.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  return null;
}

export async function nextPublishedPhoto(inmueble, previous) {
  const { rows: [photo] } = await pool.query(`SELECT f.archivo,f.formato,f.id,f.orden FROM whatsapp.fotografias_comerciales f
    JOIN whatsapp.vw_inmuebles_disponibles v ON v.id=f.inmueble_id
    WHERE f.inmueble_id=$1 AND f.autorizada AND (f.orden,f.id)>($2,$3)
    ORDER BY f.orden,f.id LIMIT 1`,[inmueble,previous?.orden ?? -1,previous?.id ?? 0]);
  return readPublishedPhoto(photo);
}

export async function publishedPhoto(id) {
  const { rows:[photo] } = await pool.query(`SELECT f.archivo,f.formato,f.id FROM whatsapp.fotografias_comerciales f
    JOIN whatsapp.vw_inmuebles_disponibles v ON v.id=f.inmueble_id WHERE f.id=$1 AND f.autorizada`,[id]);
  return readPublishedPhoto(photo);
}

async function readPublishedPhoto(photo) {
  if (!photo || !photoId.test(photo.archivo)) return null;
  try {
    const bytes = await readFile(join(photoFolder, photo.archivo));
    return { ...photo, bytes: photoFormat(bytes) === photo.formato ? bytes : null };
  } catch (error) {
    if (error.code === 'ENOENT') return { ...photo, bytes: null };
    throw error;
  }
}
