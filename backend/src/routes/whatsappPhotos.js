import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { pool } from '../config/db.js';
import { withPropertyTransaction } from '../controllers/propertyController.js';
import { maxPhotoBytes, photoFolder, photoFormat, photoId } from '../services/whatsapp/commercialPhotos.js';
import { WhatsAppError } from '../services/whatsapp/verificationMessages.js';

const router = Router();
const maxPhotos = 5;
const upload = multer({ limits: { fileSize: maxPhotoBytes, files: maxPhotos, fields: 0 } }).array('foto', maxPhotos);

function unit(req) {
  const { tipo, id } = req.params;
  if (!['casa','local','habitacion'].includes(tipo) || !/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647) {
    throw new WhatsAppError('No se encontró el inmueble.', 404);
  }
  return { tipo, id, column: tipo === 'habitacion' ? 'habitacion_id' : 'propiedad_id' };
}

router.get('/catalogo/:tipo/:id/fotos', async (req, res) => {
  const { id, column } = unit(req);
  const { rows } = await pool.query(`SELECT f.archivo,f.formato,f.autorizada FROM whatsapp.fotografias_comerciales f
    JOIN whatsapp.inmuebles_comerciales c ON f.inmueble_id=c.id WHERE c.${column}=$1 ORDER BY f.orden,f.id`, [id]);
  res.json(rows);
});

router.post('/catalogo/:tipo/:id/fotos', (req, res, next) => {
  upload(req, res, (error) => {
    if (error instanceof multer.MulterError) return next(new WhatsAppError('Selecciona hasta cinco imágenes JPG o PNG de máximo 5 MB cada una.', 400));
    return next(error);
  });
}, async (req, res) => {
  const { id, column, tipo } = unit(req);
  if (!req.files?.length) throw new WhatsAppError('Selecciona al menos una fotografía.', 400);
  const photos = req.files.map(({ buffer, mimetype }) => {
    const format = photoFormat(buffer);
    if (!format || mimetype !== format) throw new WhatsAppError('Cada archivo debe ser una imagen JPG o PNG válida de hasta 5 MB.', 400);
    return { archivo: randomUUID(), formato: format, bytes: buffer };
  });
  const written = [];
  const saved = [];
  try {
    await withPropertyTransaction(async (db) => {
      const valid = tipo === 'habitacion'
        ? await db.query("SELECT h.id FROM public.habitaciones h JOIN public.propiedad_control p ON p.id=h.id_control AND p.tipo='edificio' WHERE h.id=$1 FOR KEY SHARE OF h,p", [id])
        : await db.query('SELECT id FROM public.propiedad_control WHERE id=$1 AND tipo=$2 FOR KEY SHARE', [id,tipo]);
      if (!valid.rowCount) throw new WhatsAppError('No se encontró el inmueble.', 404);
      const { rows: [catalog] } = await db.query(`INSERT INTO whatsapp.inmuebles_comerciales(${column}) VALUES ($1)
        ON CONFLICT (${column}) WHERE ${column} IS NOT NULL DO UPDATE SET ${column}=EXCLUDED.${column} RETURNING id`, [id]);
      const { rowCount } = await db.query('SELECT id FROM whatsapp.fotografias_comerciales WHERE inmueble_id=$1 LIMIT $2', [catalog.id, maxPhotos]);
      if (rowCount + photos.length > maxPhotos) throw new WhatsAppError('El catálogo admite hasta cinco fotografías por inmueble.');
      await mkdir(photoFolder, { recursive: true, mode: 0o700 });
      for (const { archivo, formato, bytes } of photos) {
        const path = join(photoFolder, archivo);
        await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
        written.push(path);
        const { rows: [photo] } = await db.query(`INSERT INTO whatsapp.fotografias_comerciales(inmueble_id,archivo,formato)
          VALUES ($1,$2,$3) RETURNING archivo,formato,autorizada`, [catalog.id,archivo,formato]);
        saved.push(photo);
      }
    });
  } catch (error) {
    await Promise.allSettled(written.map((path) => unlink(path)));
    throw error;
  }
  res.status(201).json({ fotos: saved });
});

router.get('/fotos/:archivo', async (req, res, next) => {
  const { archivo } = req.params;
  if (!photoId.test(archivo)) throw new WhatsAppError('No se encontró la fotografía.',404);
  const { rows: [photo] } = await pool.query('SELECT formato FROM whatsapp.fotografias_comerciales WHERE archivo=$1', [archivo]);
  if (!photo) throw new WhatsAppError('No se encontró la fotografía.',404);
  res.set({ 'Content-Type': photo.formato, 'X-Content-Type-Options': 'nosniff' });
  res.sendFile(join(photoFolder,archivo), (error) => {
    if (error && error.code !== 'ECONNABORTED') next(error.code === 'ENOENT' ? new WhatsAppError('El archivo no está disponible.',404) : error);
  });
});

router.patch('/fotos/:archivo', async (req, res) => {
  const { archivo } = req.params;
  const { autorizada } = req.body ?? {};
  if (!photoId.test(archivo) || typeof autorizada !== 'boolean') throw new WhatsAppError('Revisa la fotografía y su autorización.',400);
  const result = await pool.query('UPDATE whatsapp.fotografias_comerciales SET autorizada=$2 WHERE archivo=$1', [archivo,autorizada]);
  if (!result.rowCount) throw new WhatsAppError('No se encontró la fotografía.',404);
  res.json({ autorizada });
});

router.delete('/fotos/:archivo', async (req, res) => {
  const { archivo } = req.params;
  if (!photoId.test(archivo)) throw new WhatsAppError('No se encontró la fotografía.',404);
  const result = await pool.query('DELETE FROM whatsapp.fotografias_comerciales WHERE archivo=$1', [archivo]);
  if (!result.rowCount) throw new WhatsAppError('No se encontró la fotografía.',404);
  await unlink(join(photoFolder, archivo)).catch((error) => { if (error.code !== 'ENOENT') console.warn('[WhatsApp] No se pudo limpiar una foto retirada.'); });
  res.status(204).end();
});

export default router;
