import { showFeedback } from './alerts.js'
import { createElement, useEffect, useState } from 'react'
import { Button, Card, Notice, PageHeader, Skeleton, StatusBadge } from './ui.jsx'
import { requestWhatsApp as request } from './whatsappListing.js'
import WhatsAppInbox from './WhatsAppInbox.jsx'
import { Bot, MessagesSquare } from 'lucide-react'
import './WhatsAppSetup.css'
import './WhatsAppAssistant.css'

const tabs = [['bandeja','Conversaciones',MessagesSquare],['configuracion','Asistente',Bot]]

export default function WhatsAppAssistant({ session, onSessionExpired, whatsappRevision }) {
  const [tab, setTab] = useState('bandeja')
  const [result, setResult] = useState(null)
  const [version, setVersion] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (tab === 'bandeja') return
    const controller = new AbortController()
    request(tab, session, onSessionExpired, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult({ tab, data }) })
      .catch((error) => { if (!controller.signal.aborted) setResult({ tab, error: error.message }) })
    return () => controller.abort()
  }, [tab, version, whatsappRevision, session, onSessionExpired])

  async function save(path, method, data, message) {
    setBusy(true)
    setError('')
    try {
      await request(path, session, onSessionExpired, { method, ...(data && { body: JSON.stringify(data) }) })
      void showFeedback(message)
      setVersion((value) => value + 1)
    } catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }

  const current = result?.tab === tab ? result : null
  const data = current?.data

  return <>
    <PageHeader id="whatsapp-assistant-title" title="Asistente de WhatsApp" description="Atiende conversaciones y configura las respuestas automáticas." />
    <Card className="wa-workspace">
      <nav className="wa-workspace-nav" aria-label="Opciones del asistente">
        {tabs.map(([key,label,Icon]) => <Button key={key} variant="ghost" aria-pressed={key === tab} disabled={busy} onClick={() => { setTab(key); setError('') }}>
          {createElement(Icon, { size: 18, 'aria-hidden': true })}{label}
        </Button>)}
      </nav>
      <div className="wa-workspace-content" data-view={tab}>
        {error && <Notice>{error}</Notice>}
        {tab === 'bandeja' && <WhatsAppInbox session={session} onSessionExpired={onSessionExpired} revision={whatsappRevision} />}
        {tab !== 'bandeja' && !current && <div role="status" aria-label="Cargando"><Skeleton /></div>}
        {current?.error && <><Notice>{current.error}</Notice><Button onClick={() => setVersion((value) => value + 1)}>Reintentar</Button></>}
        {tab === 'configuracion' && data && <section className="wa-automation">
          <div><h2>Respuestas automáticas</h2><p>Controla si el asistente responde a las conversaciones automáticas.</p></div>
          <StatusBadge tone={data.asistente_activo ? 'success' : 'neutral'}>{data.asistente_activo ? 'Activas' : 'Desactivadas'}</StatusBadge>
          <Button variant="primary" busy={busy} onClick={() => save('configuracion','PATCH',{ asistente_activo: !data.asistente_activo },'Configuración guardada.')}>{data.asistente_activo ? 'Desactivar asistente' : 'Activar asistente'}</Button>
        </section>}
      </div>
    </Card>
  </>
}
