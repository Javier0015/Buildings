export const dateKey=(date)=>date.toISOString().slice(0,10)
export const localToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Mexico_City'}).format(new Date())
export const fromKey=(day)=>new Date(day+'T12:00:00Z')
export const moveDay=(day,offset)=>dateKey(new Date(+fromKey(day)+offset*86400000))
export const monthStart=(day)=>day.slice(0,7)+'-01'
export const moveMonth=(day,offset)=>{
  const date=fromKey(monthStart(day))
  date.setUTCMonth(date.getUTCMonth()+offset)
  return dateKey(date)
}
export const monthEnd=(day)=>{
  const date=fromKey(monthStart(day))
  date.setUTCMonth(date.getUTCMonth()+1,0)
  return dateKey(date)
}
export const weekStart=(day)=>moveDay(day,-(fromKey(day).getUTCDay()+6)%7)
export const formatVisitDate=(value,options)=>new Intl.DateTimeFormat('es-MX',{timeZone:'UTC',...options}).format(fromKey(value))
export const prettyDay=(value)=>formatVisitDate(value,{dateStyle:'long'})
