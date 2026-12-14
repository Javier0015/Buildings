import { readFile } from 'node:fs/promises';
import { pool } from '../src/config/db.js';

const client = await pool.connect();
try {
  await client.query('SELECT pg_advisory_lock(94661, 2)');
  const migrations = [
    ['001', '001_whatsapp.sql'],
    ['002', '002_whatsapp_disponibilidad.sql'],
    ['003', '003_whatsapp_catalogo_sin_presupuesto.sql'],
    ['004', '004_whatsapp_atencion.sql'],
    ['005', '005_whatsapp_adjuntos.sql'],
    ['006', '006_whatsapp_autorizar_fotos.sql'],
    ['007', '007_whatsapp_agenda.sql'],
    ['008', '008_whatsapp_agenda_origen.sql'],
    ['009', '009_agenda_notificaciones.sql'],
  ];
  for (const [version, file] of migrations) {
    const { rows: [schema] } = await client.query("SELECT to_regclass('whatsapp.migraciones') AS registro");
    if (schema.registro && (await client.query('SELECT 1 FROM whatsapp.migraciones WHERE version=$1', [version])).rowCount) {
      console.log(`La migración de WhatsApp ${version} ya está aplicada.`);
    } else {
      const sql = await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8');
      await client.query(sql);
      console.log(`Migración de WhatsApp ${version} aplicada.`);
    }
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Falló la migración de WhatsApp:', error.code ?? error.name);
  process.exitCode = 1;
} finally {
  client.release(true);
  await pool.end();
}
