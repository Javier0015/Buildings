import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import 'sweetalert2/dist/sweetalert2.min.css'
import App from './App.jsx'
const PublicVisit = lazy(() => import('./PublicVisit.jsx'))

const visit = window.location.pathname.match(/\/visita\/([^/]+)\/?$/)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {visit ? <Suspense fallback={<p role="status">Cargando agenda?</p>}><PublicVisit token={visit[1]} /></Suspense> : <App />}
  </StrictMode>,
)
