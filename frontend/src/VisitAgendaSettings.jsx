import './VisitAgenda.css'
import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { showAlert, showFeedback } from './alerts.js'
import { Button, Card, EmptyState, Field, FormSection, Notice, PageHeader, Skeleton } from './ui.jsx'
import { requestWhatsApp } from './whatsappListing.js'
import { localToday } from './visitDates.js'

const weekdays=[[1,'Lunes'],[2,'Martes'],[3,'Miércoles'],[4,'Jueves'],[5,'Viernes'],[6,'Sábado'],[0,'Domingo']]
const numbers=[
  ['duracion','Duración (min)',5,240],['separacion','Separación (min)',0,120],['anticipacion','Anticipación mínima (min)',0,10080],
  ['horizonte','Periodo de agenda (días)',1,90],['capacidad','Visitas simultáneas',1,20],['enlaceHoras','Vigencia del enlace (horas)',1,720],
  ['pendienteHoras','Vigencia de solicitudes pendientes (horas)',1,720],
]

function WeeklyEditor({week,update}){
  return <div className="visit-week-editor">{weekdays.map(([id,label])=>{
    const intervals=week[id]??[]
    const change=(index,side,value)=>update({...week,[id]:intervals.map((pair,i)=>i===index?pair.map((current,j)=>j===side?value:current):pair)})
    return <section key={id}><label><input type="checkbox" checked={Boolean(intervals.length)} onChange={event=>update({...week,[id]:event.target.checked?[['','']]:[]})}/> {label}</label>
      {intervals.map(([start,end],index)=><div className="visit-interval" key={index}>
        <Field label="Inicio"><input type="time" required value={start} onChange={event=>change(index,0,event.target.value)}/></Field>
        <Field label="Fin"><input type="time" required value={end} onChange={event=>change(index,1,event.target.value)}/></Field>
        <Button variant="ghost" aria-label={'Eliminar intervalo de '+label} onClick={()=>update({...week,[id]:intervals.filter((_,i)=>i!==index)})}><Trash2 size={16}/></Button>
      </div>)}
      <Button variant="ghost" onClick={()=>update({...week,[id]:[...intervals,['','']]})}><Plus size={15}/> Intervalo</Button></section>
  })}</div>
}

export default function VisitAgendaSettings({session,onSessionExpired,whatsappRevision}){
  const [info,setInfo]=useState(null)
  const [draft,setDraft]=useState(null)
  const [error,setError]=useState('')
  const [editing,setEditing]=useState(null)
  const [busy,setBusy]=useState(false)
  const [version,setVersion]=useState(0)
  const [scope,setScope]=useState('')

  useEffect(()=>{
    const controller=new AbortController()
    requestWhatsApp('agenda',session,onSessionExpired,{signal:controller.signal}).then(data=>{
      if(!controller.signal.aborted)setInfo(data)
    }).catch(error=>{if(!controller.signal.aborted)setError(error.message)})
    return ()=>controller.abort()
  },[session,onSessionExpired,whatsappRevision,version])
  const rules=draft??info?.reglas
  const scopes=info?[...info.propiedades.map(item=>['propiedad:'+item.id,item.nombre]),...info.habitaciones.map(item=>['habitacion:'+item.id,item.nombre])]:[]
  const label=(id)=>id==='general'?'Toda la agenda':scopes.find(([key])=>key===id)?.[1]??'Inmueble o edificio'
  const options=()=>scopes.map(([key,title])=><option key={key} value={key}>{title}</option>)
  const custom=rules?.particulares.find(item=>item.alcance===scope)
  const update=(patch)=>setDraft({...rules,...patch})
  async function save(path,method,data,text,after){
    setBusy(true);setError('')
    try{
      const result=await requestWhatsApp(path,session,onSessionExpired,{method,...(data&&{body:JSON.stringify(data)})})
      setVersion(value=>value+1)
      after?.()
      if(result.afectadas)void showAlert({icon:'warning',title:'Revisa las visitas existentes',text:`${result.afectadas} visitas activas están dentro del periodo de esta configuración. Conservan el horario registrado.`})
      else void showFeedback(text)
    }catch(error){setError(error.message)}
    finally{setBusy(false)}
  }
  async function remove(id){
    const answer=await showAlert({title:'¿Eliminar la excepción?',icon:'warning',showCancelButton:true,confirmButtonText:'Eliminar',cancelButtonText:'Cancelar'})
    if(answer.isConfirmed)await save('agenda/excepciones/'+id,'DELETE',null,'Excepción eliminada.')
  }
  return <div className="visit-admin">
    <PageHeader id="agenda-settings-title" title="Configuración de agenda" description="Define horarios de atención, capacidad y excepciones."/>
    {error&&<Notice>{error}</Notice>}
    {info?.enlacesDisponibles===false&&<Notice icon="warning">Configura PUBLIC_APP_URL en el backend para que WhatsApp pueda enviar enlaces al calendario.</Notice>}
    {!rules&&!error&&<Skeleton/>}
    {rules&&<>
      <Card className="visit-admin-card"><form className="visit-form" onSubmit={event=>{event.preventDefault();void save('agenda','PUT',rules,'Configuración guardada.')}}>
        <FormSection title="Horarios generales"><WeeklyEditor week={rules.semana} update={semana=>update({semana})}/></FormSection>
        <FormSection title="Reglas de reserva"><div className="visit-field-grid">
          {numbers.map(([key,label,min,max])=><Field key={key} label={label}><input type="number" required min={min} max={max} value={rules[key]} onChange={event=>update({[key]:event.target.valueAsNumber||0})}/></Field>)}
        </div></FormSection>
        <FormSection title="Notificaciones de WhatsApp"><div className="visit-form">
          <label><input type="checkbox" checked={rules.notificarHumana} onChange={event=>update({notificarHumana:event.target.checked})}/> Permitir avisos de agenda durante atención humana</label>
          <div className="visit-slots">{[[1440,'24 horas'],[120,'2 horas'],[60,'1 hora']].map(([value,title])=><label key={value}><input type="checkbox" checked={rules.recordatorios.includes(value)}
            onChange={event=>update({recordatorios:event.target.checked?[...rules.recordatorios,value]:rules.recordatorios.filter(item=>item!==value)})}/> {title} antes</label>)}</div>
        </div></FormSection>
        <FormSection title="Horarios particulares"><div className="visit-form">
          <Field label="Inmueble o edificio"><select value={scope} onChange={event=>setScope(event.target.value)}><option value="">Selecciona una opción</option>{options()}</select></Field>
          {scope&&!custom&&<Button onClick={()=>update({particulares:[...rules.particulares,{alcance:scope,semana:rules.semana}]})}>Configurar horario particular</Button>}
          {custom&&<><WeeklyEditor week={custom.semana} update={semana=>update({particulares:rules.particulares.map(item=>item===custom?{...item,semana}:item)})}/>
            <Button onClick={()=>update({particulares:rules.particulares.filter(item=>item!==custom)})}>Usar horarios generales</Button></>}
        </div></FormSection>
        <Button variant="primary" type="submit" busy={busy}>Guardar disponibilidad</Button>
      </form></Card>
      <Card className="visit-admin-card">
        <div className="visit-admin-toolbar"><h2>Excepciones</h2><Button disabled={busy} onClick={()=>setEditing({desde:localToday(),hasta:localToday(),alcance:'general',tipo:'bloqueo',intervalo:null,motivo:''})}><Plus size={16}/> Nueva excepción</Button></div>
        <div className="visit-exceptions">{!info.excepciones.length&&<EmptyState title="Sin excepciones registradas"/>}
          {info.excepciones.map(({id,datos})=><article key={id}>
            <strong>{datos.tipo==='bloqueo'?'Bloqueo':'Horario extraordinario'} · {label(datos.alcance)}</strong>
            <span>{datos.desde} a {datos.hasta} · {datos.intervalo?.join(' a ')??'Día completo'}</span>
            {datos.motivo&&<span>{datos.motivo}</span>}
            <div className="ui-actions"><Button disabled={busy} onClick={()=>setEditing({...datos,id})}>Editar</Button><Button variant="danger" disabled={busy} onClick={()=>void remove(id)}>Eliminar</Button></div>
          </article>)}
        </div>
        {editing&&<form className="visit-form" onSubmit={event=>{event.preventDefault();void save('agenda/excepciones'+(editing.id?'/'+editing.id:''),editing.id?'PUT':'POST',editing,'Excepción guardada.',()=>setEditing(null))}}>
          <div className="visit-field-grid">
            <Field label="Tipo"><select value={editing.tipo} onChange={event=>setEditing({...editing,tipo:event.target.value,intervalo:event.target.value==='extra'?(editing.intervalo??['','']):editing.intervalo})}><option value="bloqueo">Bloqueo</option><option value="extra">Horario extraordinario</option></select></Field>
            <Field label="Alcance"><select value={editing.alcance} onChange={event=>setEditing({...editing,alcance:event.target.value})}><option value="general">Toda la agenda</option>{options()}</select></Field>
            <Field label="Desde"><input type="date" required value={editing.desde} onChange={event=>setEditing({...editing,desde:event.target.value})}/></Field>
            <Field label="Hasta"><input type="date" required min={editing.desde} value={editing.hasta} onChange={event=>setEditing({...editing,hasta:event.target.value})}/></Field>
          </div>
          {editing.tipo==='bloqueo'&&<label><input type="checkbox" checked={!editing.intervalo} onChange={event=>setEditing({...editing,intervalo:event.target.checked?null:['','']})}/> Día completo</label>}
          {editing.intervalo&&<div className="visit-interval">{['Inicio','Fin'].map((label,index)=><Field key={label} label={label}><input type="time" required value={editing.intervalo[index]} onChange={event=>setEditing({...editing,intervalo:editing.intervalo.map((value,i)=>i===index?event.target.value:value)})}/></Field>)}</div>}
          <Field label="Motivo"><input maxLength={160} value={editing.motivo} onChange={event=>setEditing({...editing,motivo:event.target.value})}/></Field>
          <div className="ui-actions"><Button disabled={busy} onClick={()=>setEditing(null)}>Cancelar</Button><Button variant="primary" busy={busy} type="submit">Guardar excepción</Button></div>
        </form>}
      </Card>
    </>}
  </div>
}
