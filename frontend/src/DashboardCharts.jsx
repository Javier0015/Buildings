import { memo, useEffect, useRef } from 'react'
import { ArcElement, BarController, BarElement, CategoryScale, Chart, DoughnutController, LinearScale, Tooltip } from 'chart.js'
import { EmptyState } from './ui.jsx'

Chart.register(ArcElement, BarController, BarElement, CategoryScale, DoughnutController, LinearScale, Tooltip)

const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const numberFormat = new Intl.NumberFormat('es-MX')

function ChartCanvas({ config, label, ring = false }) {
  const canvas = useRef(null)

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const chart = new Chart(canvas.current, {
      ...config,
      options: { ...config.options, animation: reducedMotion ? false : config.options.animation },
    })
    return () => chart.destroy()
  }, [config])

  return (
    <div className={`dashboard-chart-canvas${ring ? ' dashboard-chart-ring' : ''}`}>
      <canvas ref={canvas} role="img" aria-label={label} />
    </div>
  )
}

export const MonthlyPayments = memo(function MonthlyPayments({ values }) {
  if (!values.some(Boolean)) return <EmptyState title="Sin pagos registrados" />

  const config = {
    type: 'bar',
    data: {
      labels: months,
      datasets: [{ label: 'Pagos realizados', data: values, backgroundColor: '#327ada', hoverBackgroundColor: '#1959b2', borderRadius: 7, maxBarThickness: 44 }],
    },
    options: {
      maintainAspectRatio: false,
      animation: { duration: 750, easing: 'easeOutCubic' },
      scales: {
        x: { grid: { display: false }, ticks: { color: '#48617f', maxRotation: 0 } },
        y: { beginAtZero: true, ticks: { precision: 0, color: '#48617f' }, grid: { color: '#e4edf8' } },
      },
    },
  }

  return <ChartCanvas config={config} label={months.map((month, index) => `${month}: ${values[index]} pagos`).join(', ')} />
})

export const OccupancyChart = memo(function OccupancyChart({ occupied, vacant, total }) {
  if (!total) return <EmptyState title="Sin unidades registradas" />

  const segments = [
    { label: 'Ocupadas', count: occupied, color: '#2464c6' },
    { label: 'Desocupadas', count: vacant, color: '#54b6e5' },
    { label: 'Otros estados', count: total - occupied - vacant, color: '#a6b9d4' },
  ].filter(({ label, count }) => label !== 'Otros estados' || count > 0)

  const config = {
    type: 'doughnut',
    data: {
      labels: segments.map(({ label }) => label),
      datasets: [{ data: segments.map(({ count }) => count), backgroundColor: segments.map(({ color }) => color), borderWidth: 0 }],
    },
    options: {
      maintainAspectRatio: false,
      animation: { duration: 850, easing: 'easeOutCubic', animateRotate: true },
      cutout: '73%',
    },
  }

  return (
    <>
      <ChartCanvas ring config={config} label="Distribución de unidades por estado de ocupación" />
      <ul className="dashboard-chart-legend">
        {segments.map(({ label, count, color }) => (
          <li key={label}>
            <span className="dashboard-chart-key" style={{ backgroundColor: color }} aria-hidden="true" />
            {label} <strong>{numberFormat.format(count)}</strong>
          </li>
        ))}
      </ul>
    </>
  )
})
