import { pool } from '../config/db.js';

export async function getDashboard(req, res) {
  const { rows: [dashboard] } = await pool.query(`
    WITH periodo AS (
      SELECT CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City' AS hoy
    ), propiedades AS (
      SELECT
        COUNT(*) FILTER (WHERE pc.tipo = 'casa' AND pd.estatus = 'ocupado')::int AS casas,
        COUNT(*) FILTER (WHERE pc.tipo = 'local' AND pd.estatus = 'ocupado')::int AS locales,
        COUNT(*) FILTER (WHERE pd.estatus = 'desocupado')::int AS desocupadas,
        COUNT(*)::int AS unidades,
        COUNT(pd.dia_pago)::int AS programados
      FROM public.propiedad_detalle pd
      JOIN public.propiedad_control pc ON pc.id = pd.id_control
      WHERE pc.tipo IN ('casa', 'local')
    ), habitaciones AS (
      SELECT
        COUNT(*) FILTER (WHERE h.estatus = 'ocupado')::int AS ocupadas,
        COUNT(*) FILTER (WHERE h.estatus = 'desocupado')::int AS desocupadas,
        COUNT(*)::int AS unidades,
        COUNT(h.dia_pago)::int AS programados
      FROM public.habitaciones h
      JOIN public.propiedad_control pc ON pc.id = h.id_control
      WHERE pc.tipo = 'edificio'
    ), pagos AS (
      SELECT mes, COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE anio = EXTRACT(YEAR FROM hoy))::int AS total_anual
      FROM public.pagos CROSS JOIN periodo
      WHERE pagado = 1 AND mes BETWEEN 1 AND 12
      GROUP BY mes
    )
    SELECT p.casas, p.locales, h.ocupadas AS habitaciones,
      p.unidades + h.unidades AS unidades_totales,
      p.desocupadas + h.desocupadas AS unidades_desocupadas,
      COALESCE(actual.total_anual, 0) AS pagos_realizados_mes,
      GREATEST(0, p.programados + h.programados - COALESCE(actual.total_anual, 0)) AS pendientes,
      ARRAY(
        SELECT COALESCE(pagos.total, 0)
        FROM generate_series(1, 12) AS calendario(mes)
        LEFT JOIN pagos USING (mes)
        ORDER BY calendario.mes
      ) AS pagos_por_mes,
      ARRAY(
        SELECT json_build_object('id', id, 'fecha', to_char(fecha, 'DD/MM/YYYY HH24:MI'), 'descripcion', descripcion)
        FROM public.propiedad_historico
        ORDER BY fecha DESC NULLS LAST, id DESC
        LIMIT 10
      ) AS movimientos
    FROM propiedades p CROSS JOIN habitaciones h CROSS JOIN periodo
    LEFT JOIN pagos actual ON actual.mes = EXTRACT(MONTH FROM hoy)
    WHERE EXISTS (SELECT 1 FROM public.usuarios WHERE id = $1 AND activo = 1)
  `, [req.auth.userId]);

  res.set('Cache-Control', 'no-store');
  if (!dashboard) return res.status(401).json({ message: 'La sesión ya no está disponible.' });
  return res.json(dashboard);
}
