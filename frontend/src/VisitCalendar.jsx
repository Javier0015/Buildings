
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from './ui.jsx'
import './VisitCalendar.css'
import { formatVisitDate, monthEnd, monthStart, moveDay, moveMonth, prettyDay, weekStart } from './visitDates.js'

const days=['Lun','Mar','Mié','Jue','Vie','Sáb','Dom']
const stateLabel={disponible:'Disponible',pasado:'Fecha pasada',bloqueado:'Sin atención',ocupado:'Sin cupos'}

export default function VisitCalendar({anchor,mode='mes',onNavigate,selected,onSelect,states,entries=[],earliest,latest,today,maxEntries=mode==='mes'?2:6,label='Calendario'}){
  const start=mode==='mes'?weekStart(monthStart(anchor)):mode==='semana'?weekStart(anchor):anchor
  const end=mode==='mes'?monthEnd(anchor):mode==='semana'?moveDay(start,6):anchor
  const dates=[]
  const entriesByDate=new Map()
  for (const entry of entries) {
    const events=entriesByDate.get(entry.date)
    if (events) events.push(entry)
    else entriesByDate.set(entry.date,[entry])
  }
  for(let day=start;day<=end||(mode==='mes'&&dates.length%7!==0);day=moveDay(day,1)){
    if (!/^\d{4}-/.test(day)) break
    dates.push(day)
  }
  const next=mode==='mes'?moveMonth(anchor,1):mode==='semana'?moveDay(anchor,7):moveDay(anchor,1)
  const previous=mode==='mes'?moveMonth(anchor,-1):mode==='semana'?moveDay(anchor,-7):moveDay(anchor,-1)
  return <section className="visit-calendar" aria-label={label}>
    <header>
      <Button variant="ghost" aria-label="Periodo anterior" disabled={earliest && (mode==='mes'?monthEnd(previous):previous)<earliest} onClick={()=>onNavigate(previous)}><ChevronLeft size={20}/></Button>
      <strong>{mode==='mes'?formatVisitDate(anchor,{month:'long',year:'numeric'}):mode==='semana'?`${formatVisitDate(start,{day:'numeric',month:'short'})} a ${formatVisitDate(end,{day:'numeric',month:'short',year:'numeric'})}`:prettyDay(anchor)}</strong>
      <Button variant="ghost" aria-label="Periodo siguiente" disabled={latest && (anchor>=latest || !/^\d{4}-/.test(next) || next>latest)} onClick={()=>onNavigate(next)}><ChevronRight size={20}/></Button>
    </header>
    {mode!=='dia' && <div className="visit-calendar-week">{days.map(day=><span key={day}>{day}</span>)}</div>}
    <div className="visit-calendar-grid" data-mode={mode} data-booking={Boolean(states)}>
      {dates.map(date=>{
        const state=states?.[date]?.estado
        const outside=mode==='mes'&&!date.startsWith(anchor.slice(0,7))
        const events=entriesByDate.get(date)??[]
        return <div key={date} data-outside={outside} className="visit-calendar-cell">
          {onSelect ? <button type="button" className="calendar-day" data-state={state} aria-pressed={selected===date} aria-current={date===today?'date':undefined}
            aria-label={prettyDay(date)+(state?' · '+stateLabel[state]:'')}
            disabled={states && (outside || state!=='disponible')} onClick={()=>onSelect(date)}>{Number(date.slice(-2))}</button>
          : <span className="calendar-day" aria-current={date===today?'date':undefined}>{Number(date.slice(-2))}</span>}
          {events.length>0&&<div className="visit-calendar-events">
            {events.slice(0,maxEntries).map((item)=><button type="button" key={item.id} className="visit-event" data-tone={item.tone}
              onClick={item.onClick} title={item.description} aria-label={item.description}>{item.label}</button>)}
            {onSelect&&events.length>maxEntries&&<button type="button" className="visit-event" onClick={()=>onSelect(date)}>Ver todas</button>}
          </div>}
        </div>
      })}
    </div>
  </section>
}
