
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import { Button, Notice, Skeleton, StatusBadge } from './ui.jsx'
import { requestWhatsApp } from './whatsappListing.js'
import './VisitNotifications.css'

const VisitEditor=lazy(()=>import('./VisitEditor.jsx'))
const labels={pendiente:'Nueva solicitud',reprogramada:'Visita reprogramada',cancelada:'Visita cancelada'}
const tones={pendiente:'success',reprogramada:'info',cancelada:'warning'}
const dateTime=new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',dateStyle:'short',timeStyle:'short'})

export default function VisitNotifications({session,onSessionExpired,revision,onVisitSaved}){
  const root=useRef(null)
  const trigger=useRef(null)
  const [open,setOpen]=useState(false)
  const [data,setData]=useState(null)
  const [error,setError]=useState('')
  const [version,setVersion]=useState(0)
  const [busy,setBusy]=useState(false)
  const [opening,setOpening]=useState(null)
  const [visit,setVisit]=useState(null)

  useEffect(()=>{
    const controller=new AbortController()
    requestWhatsApp('agenda/notificaciones',session,onSessionExpired,{signal:controller.signal}).then(result=>{
      if(!controller.signal.aborted){setData(result);setError('')}
    }).catch(error=>{if(!controller.signal.aborted)setError(error.message)})
    return ()=>controller.abort()
  },[session,onSessionExpired,revision,version])

  useEffect(()=>{
    if(!opening)return
    const controller=new AbortController()
    requestWhatsApp('visitas/'+opening,session,onSessionExpired,{signal:controller.signal}).then(result=>{
      if(!controller.signal.aborted){setVisit(result);setOpen(false)}
    }).catch(error=>{if(!controller.signal.aborted)setError(error.message)})
      .finally(()=>{if(!controller.signal.aborted)setOpening(null)})
    return ()=>controller.abort()
  },[opening,session,onSessionExpired])

  useEffect(()=>{
    if(!open)return
    const outside=event=>{if(!root.current?.contains(event.target))setOpen(false)}
    const escape=event=>{if(event.key==='Escape'){setOpen(false);trigger.current?.focus()}}
    document.addEventListener('pointerdown',outside)
    document.addEventListener('keydown',escape)
    return ()=>{
      document.removeEventListener('pointerdown',outside)
      document.removeEventListener('keydown',escape)
    }
  },[open])

  async function markRead(){
    if(!data?.avisos.length||busy)return
    setBusy(true)
    try{
      await requestWhatsApp('agenda/notificaciones/leer',session,onSessionExpired,{
        method:'POST',body:JSON.stringify({hasta:data.avisos[0].id}),
      })
      setVersion(value=>value+1)
    }catch(error){setError(error.message)}
    finally{setBusy(false)}
  }

  const unread=data?.pendientes??0
  return <div className="visit-notifications" ref={root}>
    <button type="button" ref={trigger} className="visit-notifications-trigger"
      aria-label={unread?`Notificaciones de visitas, ${unread} sin leer`:'Notificaciones de visitas'}
      aria-expanded={open} aria-controls="visit-notifications-panel" onClick={()=>setOpen(value=>!value)}>
      <Bell size={19} aria-hidden="true"/>
      {unread>0&&<span aria-hidden="true">{unread>99?'99+':unread}</span>}
    </button>
    {open&&<section className="visit-notifications-panel" id="visit-notifications-panel" aria-label="Notificaciones de visitas">
      <header><h2>Notificaciones de visitas</h2>
        {unread>0&&<Button variant="ghost" busy={busy} onClick={()=>void markRead()}>Marcar como leídas</Button>}
      </header>
      {error&&<Notice>{error}</Notice>}
      {!data&&!error&&<p>Cargando avisos…</p>}
      {data?.avisos.length===0&&<p>No hay avisos de visitas.</p>}
      {data?.avisos.length>0&&<ul>{data.avisos.map(item=><li key={item.id} data-unread={item.no_leida}>
        <button type="button" className="visit-notification-item" disabled={Boolean(opening)} aria-busy={opening===item.folio}
          aria-label={`Abrir visita #${item.folio} de ${item.nombre_solicitante}`} onClick={()=>{setError('');setOpening(item.folio)}}>
        <span className="visit-notification-meta"><StatusBadge tone={tones[item.estado]}>{labels[item.estado]}</StatusBadge><small>{dateTime.format(new Date(item.creado_en))}</small></span>
        <strong>{item.nombre_solicitante} · #{item.folio}</strong>
        {item.inmueble&&<span>{item.inmueble}</span>}
        {item.datos?.fecha&&<small>{item.datos.fecha} · {item.datos?.hora?.slice(0,5)}</small>}
        </button>
      </li>)}</ul>}
      <a href="#agenda-visitas" onClick={()=>setOpen(false)}>Abrir agenda de visitas</a>
    </section>}
    {visit&&<Suspense fallback={<Skeleton/>}>
      <VisitEditor selected={visit} session={session} onSessionExpired={onSessionExpired}
        onClose={()=>{setVisit(null);trigger.current?.focus()}}
        onSaved={()=>{setVersion(value=>value+1);onVisitSaved?.()}}/>
    </Suspense>}
  </div>
}
