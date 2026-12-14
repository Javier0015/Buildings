import { createElement, useEffect, useState } from 'react'
import { Activity, BarChart3, Building2, ChevronDown, CreditCard, House, Layers, Percent, Store, Wallet } from 'lucide-react'
import { MonthlyPayments, OccupancyChart } from './DashboardCharts.jsx'
import { Button, Card, DataTable, EmptyState, Field, Notice, PageHeader, SearchFilters, Skeleton } from './ui.jsx'
import './Dashboard.css'

const indicators = [
  ['casas', 'Casas ocupadas', House], ['locales', 'Locales ocupados', Store],
  ['habitaciones', 'Habitaciones ocupadas', Building2], ['unidades_totales', 'Unidades registradas', Layers],
  ['unidades_desocupadas', 'Unidades desocupadas', House], ['ocupacion', 'Tasa de ocupación', Percent],
  ['pagos_realizados_mes', 'Pagos realizados', CreditCard, 'Mes actual'], ['pendientes', 'Pagos pendientes', Wallet, 'Mes actual'],
]
const numbers = new Intl.NumberFormat('es-MX')
const percent = new Intl.NumberFormat('es-MX', { style: 'percent', maximumFractionDigits: 1 })

function ChartCard({ id, title, description, icon, children }) {
  return <Card className="dashboard-chart" aria-labelledby={id}>
    <div className="dashboard-section-title"><span className="dashboard-icon">{icon}</span><div><h2 id={id}>{title}</h2>{description && <p>{description}</p>}</div></div>
    {children}
  </Card>
}

function Movements({ items }) {
  const [search, setSearch] = useState('')
  const [date, setDate] = useState('')
  const dates = [...new Set(items.map(({ fecha }) => fecha?.split(' ')[0]).filter(Boolean))]
  const query = search.trim().toLocaleLowerCase('es-MX')
  const visible = items.filter(({ fecha, descripcion }) => (!date || fecha?.split(' ')[0] === date) && `${fecha ?? ''} ${descripcion ?? ''}`.toLocaleLowerCase('es-MX').includes(query))

  return <Card as="details" className="dashboard-movements">
    <summary><span className="dashboard-icon"><Activity size={19} aria-hidden="true" /></span> Últimos movimientos <ChevronDown className="dashboard-disclosure" size={19} aria-hidden="true" /></summary>
    {!items.length ? <EmptyState title="Sin movimientos registrados" /> : <>
      <SearchFilters value={search} onChange={setSearch} label="Buscar movimientos">
        {dates.length > 0 && <Field label="Fecha"><select value={date} onChange={(event) => setDate(event.target.value)}><option value="">Todas las fechas</option>{dates.map((value) => <option key={value}>{value}</option>)}</select></Field>}
      </SearchFilters>
      {!visible.length ? <EmptyState title="Sin coincidencias" description="Prueba otra búsqueda o selecciona otra fecha." /> : <DataTable label="Últimos movimientos">
        <thead><tr><th scope="col">Fecha</th><th scope="col">Movimiento</th></tr></thead>
        <tbody>{visible.map(({ id, fecha, descripcion }) => <tr key={id}><td>{fecha ?? '—'}</td><td>{descripcion ?? '—'}</td></tr>)}</tbody>
      </DataTable>}
    </>}
  </Card>
}

export default function Dashboard({ session, onSessionExpired }) {
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    async function loadDashboard() {
      try {
        const response = await fetch('/api/dashboard', { headers: { Authorization: `Bearer ${session.token}` }, signal: controller.signal })
        if (response.status === 401) {
          if (!controller.signal.aborted) onSessionExpired()
          return
        }
        if (!response.ok) throw new Error()
        const data = await response.json()
        if (!controller.signal.aborted) setResult({ data })
      } catch {
        if (!controller.signal.aborted) setResult({ error: 'No se pudo cargar el dashboard.' })
      }
    }
    loadDashboard()
    return () => controller.abort()
  }, [session.token, attempt, onSessionExpired])

  const data = result?.data
  const occupied = data ? data.casas + data.locales + data.habitaciones : 0

  return <>
    <PageHeader id="dashboard-title" title="Dashboard" description="Consulta la ocupación, los pagos y la actividad reciente de tus propiedades." />
    {!result && <div role="status" aria-label="Cargando dashboard"><div className="dashboard-metrics">{indicators.map(([key]) => <Skeleton key={key} className="dashboard-metric-placeholder" />)}</div><Skeleton className="dashboard-chart-placeholder" /></div>}
    {result?.error && <Card className="dashboard-error"><Notice>{result.error}</Notice><Button onClick={() => { setResult(null); setAttempt(attempt + 1) }}>Reintentar</Button></Card>}
    {data && <>
      <dl className="dashboard-metrics">
        {indicators.map(([key, label, icon, detail]) => <Card key={key} as="div" className={`dashboard-metric dashboard-metric--${key}`}>
          <dt><span className="dashboard-icon">{createElement(icon, { size: 18, 'aria-hidden': true })}</span>{label}</dt>
          <dd>{key === 'ocupacion' ? (data.unidades_totales ? percent.format(occupied / data.unidades_totales) : '—') : numbers.format(data[key])}{detail && <small>{detail}</small>}</dd>
        </Card>)}
      </dl>
      <div className="dashboard-charts">
        <ChartCard id="payments-title" title="Pagos realizados por mes" description="Acumulado de todos los años" icon={<BarChart3 size={19} aria-hidden="true" />}><MonthlyPayments values={data.pagos_por_mes} /></ChartCard>
        <ChartCard id="occupancy-title" title="Ocupación de unidades" icon={<Building2 size={19} aria-hidden="true" />}><OccupancyChart occupied={occupied} vacant={data.unidades_desocupadas} total={data.unidades_totales} /></ChartCard>
      </div>
      <Movements items={data.movimientos} />
    </>}
  </>
}
