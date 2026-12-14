import './VisitAgenda.css'
import { useEffect, useState } from 'react'
import { CalendarDays, Plus, Search, SlidersHorizontal } from 'lucide-react'
import { Button, Card, DataTable, EmptyState, Field, Notice, PageHeader, Skeleton, StatusBadge } from './ui.jsx'
import { requestWhatsApp } from './whatsappListing.js'
import VisitEditor from './VisitEditor.jsx'
import { statuses, tone } from './visitStatuses.js'
import VisitCalendar from './VisitCalendar.jsx'
import { localToday, monthEnd, monthStart, weekStart, moveDay } from './visitDates.js'

const types={casa:'Casa',habitacion:'Habitación',local:'Local'}
const dateRange={desde:'',hasta:''}

export default function VisitAgenda({session,onSessionExpired,whatsappRevision}){
  const [mode,setMode]=useState('mes')
  const [anchor,setAnchor]=useState(localToday)
  const [filters,setFilters]=useState({...dateRange,tipo:'',propiedad:'',estado:'',asesor:'',buscar:''})
  const [visits,setVisits]=useState(null)
  const [settings,setSettings]=useState(null)
  const [editor,setEditor]=useState(null)
  const [error,setError]=useState('')
  const [version,setVersion]=useState(0)
  const from=mode==='lista'?filters.desde:mode==='semana'?weekStart(anchor):mode==='dia'?anchor:monthStart(anchor)
  const to=mode==='lista'?filters.hasta:mode==='semana'?moveDay(weekStart(anchor),6):mode==='dia'?anchor:monthEnd(anchor)
  useEffect(()=>{
    const controller=new AbortController()
    const query=new URLSearchParams()
    if(from)query.set('desde',from)
    if(to)query.set('hasta',to)
    requestWhatsApp('visitas?'+query,session,onSessionExpired,{signal:controller.signal}).then(data=>{
      if(!controller.signal.aborted){setVisits(data);setError('')}
    }).catch(error=>{if(!controller.signal.aborted)setError(error.message)})
    return ()=>controller.abort()
  },[from,to,session,onSessionExpired,whatsappRevision,version])
  useEffect(()=>{
    const controller=new AbortController()
    requestWhatsApp('agenda',session,onSessionExpired,{signal:controller.signal}).then(data=>{
      if(!controller.signal.aborted)setSettings(data)
    }).catch(error=>{if(!controller.signal.aborted)setError(error.message)})
    return ()=>controller.abort()
  },[session,onSessionExpired,whatsappRevision])
  const query=filters.buscar.trim().toLocaleLowerCase('es-MX')
  const filtered=visits?.filter(item=>(!filters.tipo||item.tipo===filters.tipo)&&(!filters.propiedad||item.inmueble_id===filters.propiedad)
    &&(!filters.estado||item.estado===filters.estado)&&(!filters.asesor||String(item.responsable_id)===filters.asesor)
    &&(!query||[item.nombre_solicitante,item.telefono].some(value=>value?.toLocaleLowerCase('es-MX').includes(query))))??[]
  const calendarEntries=filtered.map((item)=>({
    id:item.id, date:item.fecha_deseada, label:`${item.hora_deseada.slice(0,5)} · ${item.nombre_solicitante}`,
    description:`${item.nombre_solicitante} · ${statuses[item.estado]}`,
    tone:['cancelada','rechazada'].includes(item.estado)?'danger':tone(item.estado),
    onClick:()=>setEditor(item),
  }))
  const change=(name,value)=>setFilters({...filters,[name]:value})
  const select=(name,label,options)=><Field label={label}><select value={filters[name]} onChange={event=>change(name,event.target.value)}>
    <option value="">Todos</option>{options.map(([key,title])=><option key={key} value={key}>{title}</option>)}</select></Field>
  const properties=[...new Map([...(settings?.unidades??[]).map(row=>[row.id,row.nombre_publico]),...(visits??[]).filter(row=>row.inmueble_id).map(row=>[row.inmueble_id,row.nombre_publico])])]
  const agents=[...new Map((visits??[]).filter(row=>row.responsable_id).map(row=>[row.responsable_id,row.usuario]))]
  return <div className="visit-admin">
    <PageHeader id="visit-agenda-title" title="Agenda de visitas" description="Consulta, registra y administra visitas inmobiliarias."
      actions={<Button variant="primary" disabled={!settings} onClick={()=>setEditor({})}><Plus size={17}/> Registrar visita</Button>}/>
    {error&&<Notice>{error}</Notice>}
    <Card className="visit-admin-card visit-schedule">
      <div className="visit-schedule-toolbar">
        <div className="visit-schedule-heading"><span><CalendarDays size={20} aria-hidden="true"/></span><h2>{mode==='lista'?'Solicitudes de visita':'Calendario'}</h2></div>
        <div className="visit-schedule-controls">
          {mode!=='lista'&&<Button onClick={()=>setAnchor(localToday())}>Hoy</Button>}
          <div className="visit-schedule-views" role="group" aria-label="Vista de agenda">
            {[['mes','Mes'],['semana','Semana'],['dia','Día'],['lista','Listado']].map(([key,label])=>
              <Button key={key} variant="ghost" aria-pressed={mode===key} onClick={()=>setMode(key)}>{label}</Button>)}
          </div>
        </div>
      </div>
      <div className="visit-schedule-filter-panel">
        <div className="visit-schedule-filter-heading"><SlidersHorizontal size={16} aria-hidden="true"/><span>Filtros</span>
          {Object.values(filters).some(Boolean)&&<Button variant="ghost" onClick={()=>setFilters({...dateRange,tipo:'',propiedad:'',estado:'',asesor:'',buscar:''})}>Limpiar</Button>}
        </div>
        <div className="visit-schedule-filters" data-list={mode==='lista'}>
        <Field label="Cliente o teléfono" className="visit-schedule-search">
          <span className="visit-schedule-search-input"><Search size={16} aria-hidden="true"/><input type="search" placeholder="Buscar cliente" value={filters.buscar} onChange={event=>change('buscar',event.target.value)}/></span>
        </Field>
        {select('tipo','Tipo de inmueble',Object.entries(types))}
        {select('propiedad','Propiedad',properties)}
        {select('estado','Estado',Object.entries(statuses))}
        {select('asesor','Asesor',agents)}
        {mode==='lista'&&<><Field label="Desde"><input type="date" value={filters.desde} onChange={event=>change('desde',event.target.value)}/></Field>
          <Field label="Hasta"><input type="date" min={filters.desde} value={filters.hasta} onChange={event=>change('hasta',event.target.value)}/></Field></>}
        </div>
      </div>
      {!visits&&!error&&<Skeleton/>}
      {mode!=='lista'&&<VisitCalendar mode={mode} anchor={anchor} selected={anchor} onNavigate={setAnchor} today={localToday()} onSelect={(date)=>{setAnchor(date);setMode('dia')}} entries={calendarEntries}/>}
      {mode==='lista'&&(filtered.length ? <DataTable label="Solicitudes de visita"><thead><tr>
        {['Folio','Cliente','Inmueble','Fecha y hora','Estado','Asesor','Registro','Acciones'].map(label=><th key={label}>{label}</th>)}
      </tr></thead><tbody>{filtered.map(item=><tr key={item.id}>
        <td>#{item.id}</td><td>{item.nombre_solicitante}<br/>{item.telefono}</td><td>{item.nombre_publico??'—'}</td>
        <td>{item.fecha_deseada} · {item.hora_deseada.slice(0,5)}</td><td><StatusBadge tone={tone(item.estado)}>{statuses[item.estado]}</StatusBadge></td>
        <td>{item.usuario??'—'}</td><td>{new Date(item.creado_en).toLocaleDateString('es-MX',{timeZone:'America/Mexico_City'})}</td>
        <td><Button onClick={()=>setEditor(item)}>Ver visita</Button></td>
      </tr>)}</tbody></DataTable>:<EmptyState title="Sin visitas para estos filtros"/>)}
      {mode==='dia'&&<div className="visit-exceptions">{filtered.filter(item=>item.fecha_deseada===anchor).map(item=><article key={item.id}>
        <strong>{item.hora_deseada.slice(0,5)} · {item.nombre_solicitante}</strong><StatusBadge tone={tone(item.estado)}>{statuses[item.estado]}</StatusBadge><Button onClick={()=>setEditor(item)}>Ver visita</Button>
      </article>)}</div>}
    </Card>
    {editor&&<VisitEditor selected={editor.id?editor:null} units={settings?.unidades??[]} session={session} onSessionExpired={onSessionExpired}
      onClose={()=>setEditor(null)} onSaved={()=>{setEditor(null);setVersion(value=>value+1)}}/>}
  </div>
}
