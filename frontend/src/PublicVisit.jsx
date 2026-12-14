import './VisitAgenda.css'
import { useEffect, useState } from 'react'
import { CalendarCheck, CalendarDays, Clock3, House, MapPin, MessageCircle } from 'lucide-react'
import { showAlert, showFeedback } from './alerts.js'
import { Brand, Button, Card, Field, Notice, Skeleton, StatusBadge } from './ui.jsx'
import VisitCalendar from './VisitCalendar.jsx'
import { localToday, monthEnd, monthStart, prettyDay } from './visitDates.js'

const money=new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'})
const labels={casa:'Casa',habitacion:'Habitación',local:'Local comercial'}
const statuses={pendiente:'Pendiente de confirmación',confirmada:'Confirmada',reprogramada:'Reprogramada',cancelada:'Cancelada',rechazada:'Rechazada',realizada:'Realizada',no_asistio:'No asistió',expirada:'Expirada'}
const time=(raw)=>new Intl.DateTimeFormat('es-MX',{timeZone:'UTC',hour:'numeric',minute:'2-digit',hour12:true}).format(new Date('2000-01-01T'+raw+':00Z'))

export default function PublicVisit({token}){
  const url='/api/visita/'+encodeURIComponent(token)
  const [anchor,setAnchor]=useState(localToday)
  const month=monthStart(anchor)
  const [info,setInfo]=useState(null)
  const [failure,setFailure]=useState(null)
  const [selected,setSelected]=useState('')
  const [hour,setHour]=useState('')
  const [name,setName]=useState(null)
  const [comments,setComments]=useState('')
  const [reminders,setReminders]=useState(false)
  const [busy,setBusy]=useState(false)
  const [retry,setRetry]=useState(0)
  const [imageFailed,setImageFailed]=useState(false)
  const [rescheduling,setRescheduling]=useState(false)
  useEffect(()=>{
    const controller=new AbortController()
    fetch(url+'?desde='+month+'&hasta='+monthEnd(month)+(rescheduling?'&reprogramar=1':''),{signal:controller.signal,cache:'no-store'}).then(async response=>{
      const data=await response.json()
      if(controller.signal.aborted)return
      if(response.ok){setInfo(data);setFailure(null)}
      else setFailure(data)
    }).catch(()=>{if(!controller.signal.aborted)setFailure({message:'No se pudo cargar la agenda. Intenta de nuevo.'})})
    return ()=>controller.abort()
  },[url,month,retry,rescheduling])

  async function updateVisit(accion){
    if(busy)return
    setBusy(true)
    try{
      const cancel=accion==='cancelar'
      const confirmation=await showAlert({
        title:cancel?'¿Cancelar tu visita?':'¿Cambiar el horario de tu visita?',
        text:cancel?'Tu horario quedará disponible para otra persona.':`${prettyDay(selected)} a las ${time(hour)} (Ciudad de México).`,
        icon:'question',showCancelButton:true,confirmButtonText:cancel?'Sí, cancelar visita':'Guardar nuevo horario',cancelButtonText:'Volver',focusCancel:true,
      })
      if(!confirmation.isConfirmed)return
      const response=await fetch(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({accion,fecha:selected,hora:hour})})
      const data=await response.json()
      if(!response.ok){
        if(response.status===404||response.status===410)setFailure(data)
        else {
          setHour('');setRetry(value=>value+1)
          void showAlert({title:'No se pudo cambiar la visita',text:data.message,icon:'error'})
        }
        return
      }
      setInfo(data);setRescheduling(false);setSelected('');setHour('')
      void showFeedback(cancel?'Visita cancelada.':'Visita reprogramada.')
    }catch{
      void showAlert({title:'No se pudo comprobar el cambio',text:'Vuelve a consultar tu visita.',icon:'error'})
      setRetry(value=>value+1)
    }finally{setBusy(false)}
  }
  async function submit(event){
    event.preventDefault()
    if(!hour||busy)return
    setBusy(true)
    try{
      const result=await showAlert({title:'¿Enviar solicitud de visita?',text:`${prettyDay(selected)} a las ${time(hour)}. Un asesor confirmará la visita.`,
        icon:'question',showCancelButton:true,confirmButtonText:'Confirmar solicitud',cancelButtonText:'Volver'})
      if(!result.isConfirmed)return
      const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({fecha:selected,hora:hour,nombre:name??info.nombre,comentarios:comments,recordatorios:reminders})})
      const data=await response.json()
      if(response.ok)setInfo(data)
      else if(response.status===409){
        setHour('');setRetry(value=>value+1)
        void showAlert({title:'Elige un horario disponible',text:data.message,icon:'warning'})
      }else if(response.status===404||response.status===410)setFailure(data)
      else void showAlert({title:'Revisa tu solicitud',text:data.message,icon:'error'})
    }catch{
      void showAlert({title:'No se pudo comprobar la solicitud',text:'Vuelve a intentarlo. Si la solicitud ya quedó registrada, verás el mismo folio.',icon:'error'})
    }finally{setBusy(false)}
  }
  const whatsapp=info?.whatsapp ?? failure?.whatsapp ?? 'https://wa.me/'
  const unit=info?.inmueble
  const visit=info?.solicitud
  return <main className="public-visit">
    <header className="public-visit-brand"><Brand /></header>
    <div className="public-visit-shell">
      <header className="public-visit-heading"><h1>{rescheduling?'Reprograma tu visita':visit?'Tu visita':'Agenda tu visita'}</h1>
        {(!visit||rescheduling)&&<p>{rescheduling?'Elige el nuevo día y horario.':'Conoce tu próximo espacio. Elige un día y horario para solicitar una visita.'}</p>}</header>
      {failure ? <Card className="public-visit-result"><Notice>{failure.message}</Notice><div className="ui-actions">
        {rescheduling&&<Button onClick={()=>{setRescheduling(false);setSelected('');setHour('')}}>Volver a mi visita</Button>}
        <Button onClick={()=>setRetry(value=>value+1)}>Volver a consultar</Button><a className="ui-button ui-button--primary" href={whatsapp} rel="noreferrer"><MessageCircle size={17}/> Volver a WhatsApp</a></div></Card>
      : visit && (!rescheduling||!visit.editable) ? <Card className="public-visit-result"><CalendarCheck size={38}/><h2>Detalles de la visita</h2><StatusBadge tone={visit.estado==='pendiente'?'warning':visit.estado==='cancelada'?'neutral':'info'}>{statuses[visit.estado]??visit.estado}</StatusBadge>
        <p>Folio #{visit.id}</p><strong>{visit.inmueble}</strong><p>{visit.nombre} · {prettyDay(visit.fecha)} · {time(visit.hora)}</p>
        {visit.editable&&<div className="ui-actions">
          <Button disabled={busy} onClick={()=>{setAnchor(localToday());setSelected('');setHour('');setRescheduling(true)}}>Reprogramar</Button>
          <Button variant="danger" disabled={busy} onClick={()=>void updateVisit('cancelar')}>Cancelar visita</Button>
        </div>}
        <a className="ui-button ui-button--primary" href={whatsapp} rel="noreferrer"><MessageCircle size={17}/> Volver a WhatsApp</a></Card>
      : !unit ? <Card className="public-visit-result"><Skeleton/><Skeleton/></Card> :
      <div className="public-visit-columns">
        <Card className="public-visit-property">
          {unit.foto&&!imageFailed ? <img src={url+'/foto'} alt={unit.nombre_publico} onError={()=>setImageFailed(true)}/> : <div className="public-visit-property-icon"><House size={36}/></div>}
          <div><StatusBadge tone="success">Disponible para solicitar visita</StatusBadge><h2>{unit.nombre_publico}</h2><p>{labels[unit.tipo]}{unit.numero?' · '+unit.numero:''}</p>
            {unit.ubicacion_publica&&<p><MapPin size={17}/> {unit.ubicacion_publica}</p>}
            {unit.precio!=null&&<p><strong>{money.format(unit.precio)} MXN</strong> al mes</p>}{unit.descripcion&&<p>{unit.descripcion}</p>}</div>
        </Card>
        <Card className="public-visit-booking">
          <h2><CalendarDays size={20}/> Elige un día</h2>
          <VisitCalendar anchor={anchor} onNavigate={date=>{setAnchor(date);setSelected('');setHour('')}} selected={selected}
            onSelect={date=>{setSelected(date);setHour('')}} states={info.dias} earliest={info.hoy} latest={info.maximo} />
          <div className="visit-legend"><span data-mark="disponible">Disponible</span><span data-mark="ocupado">Sin cupos</span><span data-mark="bloqueado">Sin atención</span><span data-mark="pasado">Pasado</span></div>
          {!Object.values(info.dias).some(day=>day.horas.length>0)&&<p>No hay horarios en este mes. Puedes consultar otro mes o <a href={whatsapp} rel="noreferrer">regresar a WhatsApp</a>.</p>}
          {selected&&<section><h3><Clock3 size={17}/> Horarios · {prettyDay(selected)}</h3>
            <div className="visit-slots">{info.dias[selected]?.horas.map(slot=><Button key={slot} variant={slot===hour?'primary':'secondary'} aria-pressed={slot===hour} onClick={()=>setHour(slot)}>{time(slot)}</Button>)}</div>
            {info.dias[selected]?.horas.length===0&&<p>Elige otra fecha disponible.</p>}
          </section>}
          {rescheduling&&<div className="ui-actions">
            <Button disabled={busy} onClick={()=>{setRescheduling(false);setSelected('');setHour('')}}>Volver a mi visita</Button>
            <Button variant="primary" busy={busy} disabled={!hour} onClick={()=>void updateVisit('reprogramar')}>Confirmar nuevo horario</Button>
          </div>}
          {hour&&!rescheduling&&<form className="visit-form" onSubmit={submit}>
            <Field label="Nombre completo"><input required minLength={2} maxLength={100} autoComplete="name" value={name??info.nombre??''} onChange={event=>setName(event.target.value)}/></Field>
            <Field label="Comentarios opcionales"><textarea rows={3} maxLength={500} value={comments} onChange={event=>setComments(event.target.value)}/></Field>
            {info.recordatorios&&<label><input type="checkbox" checked={reminders} onChange={event=>setReminders(event.target.checked)}/> Acepto recibir recordatorios por WhatsApp</label>}
            <div className="visit-summary"><strong>Resumen</strong><p>{unit.nombre_publico} · {name??info.nombre??'Nombre pendiente'}</p>
              <p>{prettyDay(selected)} · {time(hour)} · {info.duracion} min</p>{comments&&<p>{comments}</p>}<small>Sujeta a confirmación por parte de un asesor. Horario de Ciudad de México.</small></div>
            <Button variant="primary" type="submit" busy={busy}>Confirmar solicitud de visita</Button>
          </form>}
        </Card>
      </div>}
    </div>
  </main>
}
