import { useEffect, useState } from 'react'
import { Link2, LogOut, QrCode, RefreshCw } from 'lucide-react'
import { showAlert } from './alerts.js'
import { Button, Card, Notice, PageHeader, Skeleton, StatusBadge } from './ui.jsx'
import './WhatsAppSetup.css'

const states = {
  desconectado: ['Desconectado'], generando_qr: ['Iniciando cliente y preparando QR', 'info'],
  esperando_vinculacion: ['Esperando vinculación', 'info'], autenticando: ['Autenticando', 'info'],
  conectado: ['Conectado', 'success'], reconectando: ['Reconectando', 'warning'],
  error: ['Error de conexión', 'warning'], cerrando_sesion: ['Cerrando sesión', 'info'],
}
const stamp = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Mexico_City' })

async function request(path, { token, onSessionExpired, signal }) {
  const response = await fetch(`/api/whatsapp/${path}`, {
    method: path === 'estado' ? 'GET' : 'POST', signal,
    headers: { Authorization: `Bearer ${token}` },
  })
  if (response.status === 401) onSessionExpired()
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new Error(data?.message || 'No se pudo comunicar con WhatsApp en Buildings.')
  return data
}

export default function WhatsAppSetup({ session, onSessionExpired }) {
  const [state, setState] = useState(null)
  const [connectionError, setConnectionError] = useState('')
  const [actionError, setActionError] = useState('')
  const [pending, setPending] = useState('')
  const options = { token: session.token, onSessionExpired }

  useEffect(() => {
    const controller = new AbortController()
    let timer
    async function poll() {
      try {
        const next = await request('estado', { token: session.token, onSessionExpired, signal: controller.signal })
        if (!controller.signal.aborted) { setState(next); setConnectionError('') }
      } catch (error) {
        if (!controller.signal.aborted) setConnectionError(error.message)
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, 1500)
      }
    }
    poll()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [session.token, onSessionExpired])

  async function act(action) {
    setPending(action)
    setActionError('')
    try {
      if (action === 'cerrar-sesion' || action === 'volver-a-vincular') {
        const relink = action === 'volver-a-vincular'
        const { isConfirmed } = await showAlert({
          title: relink ? '¿Generar un QR nuevo?' : '¿Desvincular WhatsApp?',
          text: relink ? 'Se respaldará el perfil anterior. Tus conversaciones y visitas seguirán en Buildings. Escanea el QR con la misma cuenta de WhatsApp.' : 'Para volver a conectar tendrás que escanear un código QR.',
          icon: 'warning', showCancelButton: true, confirmButtonText: relink ? 'Generar QR' : 'Desvincular', cancelButtonText: 'Cancelar', focusCancel: true,
        })
        if (!isConfirmed) return
      }
      setState(await request(action, options))
    } catch (error) { setActionError(error.message) }
    finally { setPending('') }
  }

  const [label, tone] = states[state?.status] ?? states.desconectado
  const ready = state?.status === 'conectado'
  const disabled = !state?.enabled || !state || Boolean(connectionError || pending || state?.busy)

  return <>
    <PageHeader id="whatsapp-setup-title" title="WhatsApp" description="Administra la conexión de tu cuenta de WhatsApp." />
    {connectionError && <Notice>{connectionError}</Notice>}
    {!state && !connectionError && <div role="status" aria-label="Consultando conexión"><Skeleton /></div>}
    {state && <div className="whatsapp-connection">
      <Card className="whatsapp-panel">
        <header><Link2 size={22} aria-hidden="true" /><h2>Conexión</h2><StatusBadge tone={tone}>{label}</StatusBadge></header>
        {!state.enabled && <Notice>El módulo está deshabilitado en este servidor.</Notice>}
        {state.error && !connectionError && <Notice>{state.error}</Notice>}
        {state.qr && !connectionError && <div className="whatsapp-qr">
          <img src={state.qr} alt="Código QR para vincular Buildings con WhatsApp" width="260" height="260" />
          <p>En tu teléfono, abre WhatsApp, entra a <strong>Dispositivos vinculados</strong> y escanea el código.</p>
        </div>}
        <dl className="whatsapp-account">
          <div><dt>Cuenta</dt><dd>{state.account?.name || '—'}</dd></div>
          <div><dt>Número vinculado</dt><dd>{state.account?.phone ? `+${state.account.phone}` : '—'}</dd></div>
          <div><dt>Última conexión</dt><dd>{state.lastConnection ? stamp.format(new Date(state.lastConnection)) : '—'}</dd></div>
        </dl>
        <div className="whatsapp-actions">
          {(state.status === 'desconectado' || state.status === 'error') && <Button variant="primary" disabled={disabled} onClick={() => act('conectar')}><Link2 size={16} aria-hidden="true" /> Conectar</Button>}
          <Button disabled={disabled || state.status === 'desconectado'} onClick={() => act('reconectar')}><RefreshCw size={16} aria-hidden="true" /> Reconectar</Button>
          {['desconectado', 'error'].includes(state.status) && <Button disabled={disabled} onClick={() => act('volver-a-vincular')}><QrCode size={16} aria-hidden="true" /> Volver a vincular con QR</Button>}
          <Button variant="danger" disabled={disabled || !ready} onClick={() => act('cerrar-sesion')}><LogOut size={16} aria-hidden="true" /> Cerrar sesión de WhatsApp</Button>
        </div>
      </Card>
    </div>}
    {actionError && <div className="whatsapp-action-error"><Notice>{actionError}</Notice></div>}
  </>
}
