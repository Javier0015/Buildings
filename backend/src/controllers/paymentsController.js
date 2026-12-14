import { pool } from '../config/db.js';
import { resolveDocument } from './propertyAdministration.js';
import { handlePropertyForm, propertyHistory, readDocuments } from './propertyController.js';
import { PropertyInputError } from '../validators/property.js';

const methods = ['efectivo', 'transferencia', 'deposito'];
const units = `
  SELECT p.id AS id_control, p.tipo, p.nombre, p.direccion,
    NULL::int AS id_habitacion, NULL::text AS numero_habitacion, NULL::text AS habitacion,
    d.dia_pago, d.precio
  FROM public.propiedad_control p
  LEFT JOIN LATERAL (
    SELECT dia_pago, precio FROM public.propiedad_detalle WHERE id_control=p.id ORDER BY id DESC LIMIT 1
  ) d ON true
  WHERE p.tipo IN ('casa', 'local')
  UNION ALL
  SELECT p.id, p.tipo, p.nombre, p.direccion, h.id,
    btrim(h.numero), COALESCE(NULLIF(btrim(h.numero_habitacion), ''), btrim(h.numero)), h.dia_pago, h.precio
  FROM public.propiedad_control p JOIN public.habitaciones h ON h.id_control=p.id
  WHERE p.tipo='edificio' AND NULLIF(btrim(h.numero), '') IS NOT NULL`;

function integer(value, min, max) {
  if (!/^\d+$/.test(String(value))) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

function period(input) {
  const month = integer(input.mes, 1, 12);
  const year = integer(input.anio, 1900, 9999);
  return month && year ? { month, year, days: new Date(Date.UTC(year, month, 0)).getUTCDate() } : null;
}

export async function listPayments(req, res) {
  const date = period(req.query);
  if (!date) return res.status(400).json({ message: 'Selecciona un mes y un año válidos.' });
  const { rows } = await pool.query(`
    WITH unidades AS (${units})
    SELECT u.*, pago.id_pago, COALESCE(pago.pagado=1,false) AS pagado, pago.tipo_pago,
      COALESCE(NULLIF(pago.comprobante_pago,'') IS NOT NULL,false) AS comprobante,
      to_char(pago.fecha_pago, 'YYYY-MM-DD"T"HH24:MI') AS fecha_pago,
      CASE WHEN u.dia_pago BETWEEN 1 AND $3
        THEN to_char(make_date($2,$1,u.dia_pago), 'YYYY-MM-DD')
        ELSE to_char(pago.fecha_pago, 'YYYY-MM-DD') END AS vencimiento
    FROM unidades u
    LEFT JOIN LATERAL (
      SELECT id_pago,pagado,tipo_pago,comprobante_pago,fecha_pago FROM public.pagos p
      WHERE p.id_control=u.id_control AND NULLIF(btrim(p.numero_habitacion),'') IS NOT DISTINCT FROM u.numero_habitacion
        AND p.mes=$1 AND p.anio=$2
      ORDER BY (p.pagado=1) DESC,p.id_pago DESC LIMIT 1
    ) pago ON true
    WHERE u.dia_pago BETWEEN 1 AND $3 OR pago.id_pago IS NOT NULL
    ORDER BY vencimiento NULLS LAST, u.nombre, u.habitacion
  `, [date.month, date.year, date.days]);
  return res.set('Cache-Control', 'no-store').json({ pagos: rows });
}

function conflict(message, status = 409) { return Object.assign(new Error(message), { status }); }

export function registerPayment(req, res) {
  return handlePropertyForm(req, res, 201, async (client, input, files) => {
    const date = period(input);
    const propertyId = integer(input.id_control, 1, 2147483647);
    const roomId = input.id_habitacion == null ? null : integer(input.id_habitacion, 1, 2147483647);
    if (!date || !propertyId || (input.id_habitacion != null && !roomId) || !methods.includes(input.tipo_pago)) {
      throw new PropertyInputError('Selecciona una unidad, un periodo y un método de pago válidos.');
    }

    // Serialize payments per property, including submissions for different rooms.
    const locked = await client.query('SELECT id FROM public.propiedad_control WHERE id=$1 FOR UPDATE', [propertyId]);
    if (!locked.rowCount) throw conflict('No se encontró la propiedad.', 404);
    const { rows: [unit] } = await client.query(`SELECT * FROM (${units}) unidades
      WHERE id_control=$1 AND id_habitacion IS NOT DISTINCT FROM $2::int`, [propertyId, roomId]);
    if (!unit) throw conflict('No se encontró la unidad indicada.', 404);

    const key = [propertyId, unit.numero_habitacion, date.month, date.year];
    const { rows: [existing] } = await client.query(`SELECT id_pago,pagado FROM public.pagos
      WHERE id_control=$1 AND NULLIF(btrim(numero_habitacion),'') IS NOT DISTINCT FROM $2::text AND mes=$3 AND anio=$4
      ORDER BY (pagado=1) DESC,id_pago DESC LIMIT 1 FOR UPDATE`, key);
    if (existing?.pagado === 1) throw conflict('El pago de esta unidad ya está registrado para el periodo seleccionado.');
    if (!existing && !(unit.dia_pago >= 1 && unit.dia_pago <= date.days)) throw conflict('La unidad no tiene un cobro programado para ese periodo.');

    const docs = await readDocuments(files, [''], ['comprobante']);
    const receipt = docs.get('comprobante') ?? null;
    const user = req.auth.usuario;
    let paymentId = existing?.id_pago;
    if (paymentId) {
      await client.query(`UPDATE public.pagos SET tipo_pago=$2, pagado=1,
        fecha_pago=CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City',
        comprobante_pago=COALESCE($3,comprobante_pago), usuario_registro=$4 WHERE id_pago=$1`, [paymentId, input.tipo_pago, receipt, user]);
    } else {
      const { rows: [inserted] } = await client.query(`INSERT INTO public.pagos
        (id_control,numero_habitacion,mes,anio,tipo_pago,pagado,fecha_pago,comprobante_pago,usuario_registro,fecha_registro)
        VALUES ($1,$2,$3,$4,$5,1,CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City',$6,$7,CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City')
        RETURNING id_pago`, [...key, input.tipo_pago, receipt, user]);
      paymentId = inserted.id_pago;
    }
    const target = unit.habitacion ? `habitación ${unit.habitacion} de '${unit.nombre}'` : `${unit.tipo} '${unit.nombre}'`;
    await propertyHistory(client, propertyId, user, 'Pago registrado', `Pago registrado para ${target}, periodo ${date.month}/${date.year}.`);
    return { id_pago: paymentId };
  }, 'pago');
}

export async function downloadPaymentReceipt(req, res, next) {
  const id = integer(req.params.id, 1, 2147483647);
  const { rows: [payment] } = await pool.query('SELECT comprobante_pago FROM public.pagos WHERE id_pago=$1 AND pagado=1', [id]);
  const document = await resolveDocument(payment?.comprobante_pago);
  if (!document) return res.status(404).json({ message: 'El comprobante no está disponible.' });
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  return res.download(document.candidate, `comprobante-${id}${document.ext}`, (error) => { if (error) next(error); });
}
