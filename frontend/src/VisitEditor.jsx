import './VisitAgenda.css'
import { useEffect, useRef, useState } from 'react'
import { showAlert, showFeedback } from './alerts.js'
import { Button, Field, Modal, Notice, StatusBadge } from './ui.jsx'
import { requestWhatsApp } from './whatsappListing.js'
import { localToday, prettyDay } from './visitDates.js'
import { statuses, tone } from './visitStatuses.js'

const actions={confirmada:'Confirmar',reprogramada:'Reprogramar',cancelada:'Cancelar',rechazada:'Rechazar',realizada:'Marcar realizada',no_asistio:'Marcar inasistencia'}
const allowed={pendiente:['confirmada','reprogramada','cancelada','rechazada'],confirmada:['reprogramada','cancelada','realizada','no_asistio'],reprogramada:['confirmada','reprogramada','cancelada','realizada','no_asistio']}

export default function VisitEditor({selected,units=[],session,onSessionExpired,onClose,onSaved}){
  const dialog=useRef(null)
  const [action,setAction]=useState('')
  const [unit,setUnit]=useState(selected?.inmueble_id??'')
  const [date,setDate]=useState(selected?.fecha_deseada??'')
  const [hour,setHour]=useState('')
  const [slots,setSlots]=useState(null)
  const [history,setHistory]=useState(null)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const scheduling=!selected||action==='reprogramada'
  const requiresReason=['reprogramada','cancelada','rechazada','no_asistio'].includes(action)
  useEffect(()=>{if(!dialog.current.open)dialog.current.showModal()},[])
  useEffect(()=>{
    if(!scheduling||!unit||!date)return
    const controller=new AbortController()
    const path='agenda/disponibilidad/'+unit+'?fecha='+date+(selected?'&visita='+selected.id:'')
    requestWhatsApp(path,session,onSessionExpired,{signal:controller.signal}).then(data=>{
      if(!controller.signal.aborted)setSlots({date,unit,values:data.dias[date]?.horas??[]})
    }).catch(error=>{if(!controller.signal.aborted)setError(error.message)})
    return ()=>controller.abort()
  },[unit,date,scheduling,selected,session,onSessionExpired])
  useEffect(()=>{
    if(!selected)return
    const controller=new AbortController()
    requestWhatsApp('visitas/'+selected.id+'/historial',session,onSessionExpired,{signal:controller.signal}).then(data=>{
      if(!controller.signal.aborted)setHistory(data)
    }).catch(error=>{if(!controller.signal.aborted)setError(error.message)})
    return ()=>controller.abort()
  },[selected,session,onSessionExpired])
  async function submit(event){
    event.preventDefault()
    setError('');setBusy(true)
    const data=Object.fromEntries(new FormData(event.currentTarget))
    try{
      if(selected){
        const confirmation=await showAlert({title:actions[action]+' visita',icon:'question',showCancelButton:true,confirmButtonText:'Aplicar cambio',cancelButtonText:'Volver',target:dialog.current})
        if(!confirmation.isConfirmed)return
      }
      await requestWhatsApp(selected?'visitas/'+selected.id:'visitas',session,onSessionExpired,{method:selected?'PATCH':'POST',body:JSON.stringify({...data,fecha:date,hora:hour,inmueble:unit,estado:action})})
      dialog.current.close()
      onSaved()
      void showFeedback(selected?'Visita actualizada.':'Solicitud registrada.')
    }catch(error){setError(error.message);setHour('')}
    finally{setBusy(false)}
  }
  return <Modal ref={dialog} className="visit-admin-dialog" onClose={onClose} onCancel={event=>{if(busy)event.preventDefault()}} aria-labelledby="visit-editor-title">
    <form className="visit-form" onSubmit={submit}>
      <h2 id="visit-editor-title">{selected?'Visita #'+selected.id:'Registrar visita'}</h2>
      {selected&&<div className="visit-summary">
        <strong>{selected.nombre_solicitante} · {selected.telefono}</strong>
        <p>{selected.nombre_publico??'Inmueble'} · {prettyDay(selected.fecha_deseada)} · {selected.hora_deseada.slice(0,5)}</p>
        <StatusBadge tone={tone(selected.estado)}>{statuses[selected.estado]}</StatusBadge>
        {selected.comentarios&&<p>{selected.comentarios}</p>}
      </div>}
      {error&&<Notice>{error}</Notice>}
      {selected&&Boolean(allowed[selected.estado]?.length)&&<Field label="Acción"><select required value={action} onChange={event=>{setAction(event.target.value);setHour('');setError('')}}>
        <option value="">Selecciona una acción</option>{allowed[selected.estado].map(key=><option key={key} value={key}>{actions[key]}</option>)}</select></Field>}
      {!selected&&<div className="visit-field-grid">
        <Field label="Inmueble"><select required value={unit} onChange={event=>{setUnit(event.target.value);setHour('');setError('')}}>
          <option value="">Selecciona un inmueble</option>{units.map(item=><option key={item.id} value={item.id}>{item.nombre_publico}</option>)}</select></Field>
        <Field label="Nombre completo"><input name="nombre" required maxLength={100}/></Field>
        <Field label="Teléfono con prefijo internacional"><input name="telefono" type="tel" placeholder="+52" required maxLength={24}/></Field>
        <Field label="Comentarios"><textarea name="comentarios" maxLength={500} rows={2}/></Field>
      </div>}
      {scheduling&&<div className="visit-field-grid">
        <Field label="Fecha"><input type="date" min={localToday()} value={date} required onChange={event=>{setDate(event.target.value);setHour('');setError('')}}/></Field>
        <Field label="Horario disponible"><select required value={hour} onChange={event=>setHour(event.target.value)}>
          <option value="">Selecciona un horario</option>{slots?.date===date&&slots.unit===unit&&slots.values.map(value=><option key={value}>{value}</option>)}</select></Field>
      </div>}
      {requiresReason&&<Field label="Motivo"><textarea name="motivo" required rows={2} maxLength={500}/></Field>}
      {selected&&<details><summary>Historial de cambios</summary>{history?.length?<ul>{history.map((entry,index)=><li key={index}>
        {new Date(entry.creado_en).toLocaleString('es-MX',{timeZone:'America/Mexico_City'})} · {statuses[entry.estado]}{entry.usuario?' · '+entry.usuario:''} · {entry.motivo}
      </li>)}</ul>:<p>{history?'Sin cambios registrados.':'Cargando historial…'}</p>}</details>}
      <div className="ui-actions"><Button disabled={busy} onClick={()=>dialog.current.close()}>Cerrar</Button>
        {(!selected||action)&&<Button type="submit" variant="primary" busy={busy}>{selected?'Guardar cambio':'Registrar solicitud'}</Button>}</div>
    </form>
  </Modal>
}

