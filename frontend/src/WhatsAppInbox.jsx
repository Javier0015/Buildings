import { ArrowLeft, MessagesSquare } from 'lucide-react'

import { useEffect, useRef, useState } from 'react'
import { Button, EmptyState, Field, Notice, SearchFilters, Skeleton, StatusBadge } from './ui.jsx'
import { Thumbnail } from './CommercialGallery.jsx'
import { showAlert } from './alerts.js'
import { requestWhatsApp } from './whatsappListing.js'
import './WhatsAppInbox.css'

const labels = { todas:'Todas', automatica:'Automática', espera:'En espera de asesor', humana:'Atención humana', finalizada:'Finalizada' }
const tones = { automatica:'success', espera:'warning', humana:'info', finalizada:'neutral' }
const sources = { agenda:'Agenda de visitas', cliente:'Cliente', asistente:'Asistente virtual', administrador:'Asesor desde Buildings', whatsapp:'Asesor desde WhatsApp', desconocido:'Origen sin identificar' }
const actions = { tomar:'Tomar conversación', finalizar:'Finalizar atención', reactivar:'Reactivar chatbot', esperar:'Regresar a lista de espera' }
const stamp = (value) => value ? new Date(value).toLocaleString('es-MX',{timeZone:'America/Mexico_City', dateStyle:'short',timeStyle:'short'}) : '—'

function WaitingTime({ since }) {
  const [now,setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()),30000)
    return () => clearInterval(timer)
  },[])
  if (!since) return null
  const minutes = Math.max(0,Math.floor((now-Date.parse(since))/60000))
  return <span>{minutes >= 60 ? Math.floor(minutes/60)+' h ' : ''}{minutes%60} min en espera</span>
}

export default function WhatsAppInbox({session,onSessionExpired,revision}) {
  const [search,setSearch] = useState('')
  const [filter,setFilter] = useState('todas')
  const [listing,setListing] = useState(null)
  const [selected,setSelected] = useState(null)
  const [detail,setDetail] = useState(null)
  const [older,setOlder] = useState([])
  const [more,setMore] = useState(true)
  const [text,setText] = useState('')
  const [photo,setPhoto] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [version,setVersion] = useState(0)
  const requestId = useRef(null)
  useEffect(() => {
    const controller = new AbortController()
    requestWhatsApp('conversaciones?estado='+filter,session,onSessionExpired,{signal:controller.signal})
      .then((value) => { if (!controller.signal.aborted) setListing(value) })
      .catch((error) => { if (!controller.signal.aborted) setError(error.message) })
    return () => controller.abort()
  },[filter,revision,version,session,onSessionExpired])

  useEffect(() => {
    if (!selected) return
    const controller = new AbortController()
    requestWhatsApp('conversaciones/'+selected,session,onSessionExpired,{signal:controller.signal})
      .then(async (value) => {
        if (controller.signal.aborted) return
        setDetail(value)
        const last = value.mensajes.at(-1)?.id
        if (last) await requestWhatsApp('conversaciones/'+selected+'/leer',session,onSessionExpired,
          {method:'POST',signal:controller.signal,body:JSON.stringify({hasta:last})})
      }).catch((error) => { if (!controller.signal.aborted) setError(error.message) })
    return () => controller.abort()
  },[selected,revision,version,session,onSessionExpired])

  const active = detail?.id === selected ? detail : null
  const owner = active?.responsable_id != null && String(active.responsable_id) === String(listing?.usuario)
  const choices = !active ? [] : active.atencion === 'humana'
    ? owner ? ['finalizar','esperar','reactivar'] : active.responsable_id == null ? ['tomar','esperar','reactivar'] : []
    : ['tomar',...(active.atencion === 'automatica' ? [] : ['reactivar']),...(active.atencion === 'finalizada' ? ['esperar'] : [])]

  async function run(operation) {
    setBusy(true)
    setError('')
    try { await operation(); setVersion((value)=>value+1) }
    catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }

  function change(command) {
    void run(async () => {
      if (['finalizar','reactivar'].includes(command)) {
        const result = await showAlert({title:actions[command]+'?',icon:'question',showCancelButton:true,confirmButtonText:'Confirmar',cancelButtonText:'Cancelar',
          text:command==='finalizar' ? 'Las respuestas automáticas seguirán suspendidas.' : 'El asistente esperará un nuevo mensaje del contacto.'})
        if (!result?.isConfirmed) return
      }
      await requestWhatsApp('conversaciones/'+selected+'/atencion',session,onSessionExpired,{method:'POST',body:JSON.stringify({accion:command})})
    })
  }

  function send(event) {
    event.preventDefault()
    requestId.current ??= crypto.randomUUID()
    void run(async () => {
      await requestWhatsApp('conversaciones/'+selected+'/mensajes',session,onSessionExpired,{method:'POST',
        body:JSON.stringify({texto:text,solicitud:requestId.current,...(photo && {foto:photo})})})
      setText(''); setPhoto(''); requestId.current = null
    })
  }

  async function loadOlder() {
    const first = older[0] ?? active.mensajes[0]
    if (!first) return
    await run(async () => {
      const page = await requestWhatsApp('conversaciones/'+selected+'?antes='+first.id,session,onSessionExpired)
      setOlder((previous)=>[...page.mensajes,...previous])
      setMore(page.mensajes.length===100)
    })
  }

  const query = search.trim().toLocaleLowerCase('es-MX')
  const contacts = listing?.conversaciones.filter((row) => [row.nombre,row.telefono,row.inmueble].some((value) =>
    value?.toLocaleLowerCase('es-MX').includes(query)))
  const total = Object.values(listing?.contadores ?? {}).reduce((sum,value)=>sum+value,0)

  return <div className="wa-inbox">
    {error && <Notice>{error}</Notice>}
    <div className="wa-inbox-grid" data-chat-open={Boolean(selected)}>
      <aside className="wa-contacts" aria-label="Conversaciones">
        <header className="wa-contact-tools">
          <div className="wa-section-heading"><MessagesSquare size={19} aria-hidden="true" /><h2>Bandeja</h2></div>
          <SearchFilters label="Buscar por nombre, teléfono o inmueble" value={search} onChange={setSearch} />
          <div className="wa-contact-filter">
            <Field label="Estado de atención">
              <select value={filter} onChange={(event)=>setFilter(event.target.value)}>
                {Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}{listing && ` (${key==='todas' ? total : listing.contadores[key] ?? 0})`}</option>)}
              </select>
            </Field>
          </div>
        </header>
        <div className="wa-contact-list">
          {!listing ? <Skeleton /> : !contacts.length ? <EmptyState title={query ? 'Sin resultados' : 'Sin conversaciones en este estado'} /> : contacts.map((row)=>
            <button type="button" key={row.id} aria-pressed={selected===row.id} disabled={busy} onClick={()=>{
              if (selected===row.id) return
              setSelected(row.id);setOlder([]);setMore(true);setText('');setPhoto('');setError('');requestId.current = null
            }}>
              <div className="wa-contact-avatar" aria-hidden="true">
                <span>{(row.nombre || row.telefono || '?').replace(/^\+/,'').slice(0,1).toLocaleUpperCase('es-MX')}</span>
                {row.foto_perfil && <img src={row.foto_perfil} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(event)=>{event.currentTarget.hidden=true}} />}
              </div>
              <div className="wa-contact-summary">
                <div className="wa-contact-name"><strong>{row.nombre || row.telefono || 'Contacto de WhatsApp'}</strong>
                  {row.sin_leer > 0 && <span className="wa-unread" aria-label={`${row.sin_leer} sin leer`}>{row.sin_leer}</span>}
                </div>
                {row.nombre && <span className="wa-contact-phone">{row.telefono}</span>}
                <p className="wa-contact-excerpt">{row.ultimo || 'Sin mensajes'}</p>
                <div className="wa-contact-meta">
                  <StatusBadge tone={tones[row.atencion]}>{labels[row.atencion]}</StatusBadge>
                  {row.atencion==='espera' ? <WaitingTime since={row.solicitada_en}/> : <span>{stamp(row.ultimo_mensaje_en)}</span>}
                </div>
                {(row.categoria || row.inmueble) && <span className="wa-contact-phone">{[row.categoria,row.inmueble].filter(Boolean).join(' · ')}</span>}
              </div>
            </button>)}
        </div>
      </aside>
      <div className="wa-chat-pane">
        {selected && <Button className="wa-mobile-back" variant="ghost" disabled={busy} onClick={()=>setSelected(null)}><ArrowLeft size={17} aria-hidden="true" /> Volver a la bandeja</Button>}
      {!selected ? <div className="wa-chat-empty"><EmptyState title="Selecciona una conversación" description="Consulta los mensajes y las acciones de atención del contacto." /></div> : !active ? <Skeleton /> :
        <section className="wa-thread" aria-label="Historial de la conversación">
          <header>
            <h2>{active.nombre || active.telefono || 'Contacto de WhatsApp'}</h2>
            <div className="whatsapp-actions"><StatusBadge tone={tones[active.atencion]}>{labels[active.atencion]}</StatusBadge>
              {active.nombre && <span>{active.telefono}</span>}{active.usuario && <span>Asesor · {active.usuario}</span>}
              {active.atencion==='espera' && <WaitingTime since={active.solicitada_en}/>}
            </div>
            {active.atencion!=='automatica' && <p>Las respuestas automáticas están suspendidas para este contacto.</p>}
            <div className="whatsapp-actions">{choices.map((cmd)=><Button key={cmd} disabled={busy} onClick={()=>change(cmd)}>{actions[cmd]}</Button>)}</div>
          </header>
          <details><summary>Información del contacto</summary>
            <dl>
              <dt>Categoría</dt><dd>{active.datos?.tipo ?? '—'}</dd>
              <dt>Presupuesto</dt><dd>{active.datos?.max != null ? `${active.datos.min ?? 0} a ${active.datos.max} MXN` : '—'}</dd>
              <dt>Inmueble seleccionado</dt><dd>{active.inmueble ?? '—'}</dd>
              <dt>Inmuebles consultados</dt><dd>{active.consultados.map((item)=>item.nombre_publico).filter(Boolean).join(', ') || '—'}</dd>
              <dt>Notas</dt><dd>{active.notas || '—'}</dd>
              <dt>Visitas</dt><dd>{active.visitas.map((visit)=>`#${visit.id} · ${visit.estado}`).join(', ') || '—'}</dd>
              <dt>Cambios de atención</dt><dd>{active.historial.map((change,index)=><div key={index}>{labels[change.anterior]} → {labels[change.nuevo]} · {stamp(change.creado_en)}</div>)}</dd>
            </dl>
          </details>
          <div className="wa-thread-messages" aria-label="Mensajes">
            {more && active.mensajes.length===100 && <Button disabled={busy} onClick={()=>void loadOlder()}>Ver mensajes anteriores</Button>}
            {[...new Map([...older,...active.mensajes].map((row)=>[row.id,row])).values()].map((row)=>
              <article key={row.id} data-origin={row.origen}>
                <small>{sources[row.origen]} · {stamp(row.creado_en)}{row.envio!=='confirmado' && ' · '+row.envio}</small>
                <div>{row.texto}</div>
                {row.foto && <Thumbnail photo={row.foto} label="Fotografía comercial enviada" token={session.token} onSessionExpired={onSessionExpired} />}
              </article>)}
          </div>
          {owner && active.atencion==='humana' && <form className="wa-compose" onSubmit={send}>
            <Field label="Mensaje"><textarea rows={3} maxLength={2000} value={text} onChange={(event)=>{setText(event.target.value);requestId.current = null}} disabled={busy || Boolean(photo)} /></Field>
            {active.fotos.length > 0 && <Field label="Foto comercial autorizada"><select value={photo} disabled={busy} onChange={(event)=>{setPhoto(event.target.value);requestId.current = null}}>
              <option value="">Selecciona una foto</option>{active.fotos.map((item)=><option key={item.id} value={item.id}>{item.nombre_publico} · Foto {item.id}</option>)}
            </select></Field>}
            <Button type="submit" variant="primary" busy={busy} disabled={!text.trim() && !photo}>Enviar</Button>
          </form>}
        </section>}
      </div>
    </div>
  </div>
}
