import { WhatsAppError } from './verificationMessages.js';

export const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function day(value) {
  if (typeof value !== 'string' || !dayPattern.test(value)) return false;
  const date = new Date(value+'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0,10)===value;
}
export const addDays=(value,days)=>new Date(Date.parse(value+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
const minute=(time)=>Number(time.slice(0,2))*60+Number(time.slice(3,5));
const clock=(value)=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
const identifier=(value)=>/^[1-9]\d{0,17}$/.test(String(value));
const invalid=(text)=>{throw new WhatsAppError(text,400);};
function ranges(input) {
  if (!Array.isArray(input) || input.length>20) invalid('Revisa los intervalos.');
  const ordered=input.map((pair)=>{
    if (!Array.isArray(pair) || pair.length!==2 || !pair.every((time)=>typeof time==='string' && timePattern.test(time)) || pair[0]>=pair[1]) invalid('La hora de inicio debe ser anterior a la hora de fin.');
    return pair;
  }).sort((a,b)=>a[0].localeCompare(b[0]));
  if (ordered.some((pair,i)=>i>0 && ordered[i-1][1]>pair[0])) invalid('Los intervalos no pueden superponerse.');
  return ordered;
}
function week(input) {
  if (!input || typeof input!=='object' || Array.isArray(input)) invalid('Configura los horarios semanales.');
  return Object.fromEntries(Array.from({length:7},(_,i)=>[i,ranges(input[i]??[])]));
}
function scope(value) {
  if (value==null || value==='general') return 'general';
  const [type,id,...rest]=String(value).split(':');
  if (!['inmueble','propiedad','habitacion'].includes(type) || !identifier(id) || rest.length) invalid('Selecciona un alcance válido.');
  return type+':'+id;
}
export function validateRules(input={}) {
  if (!input || typeof input!=='object') invalid('Revisa la configuración.');
  const limits={duracion:[5,240],separacion:[0,120],anticipacion:[0,10080],horizonte:[1,90],capacidad:[1,20],enlaceHoras:[1,720],pendienteHoras:[1,720]};
  const output={ semana:week(input.semana) };
  for(const [key,[min,max]] of Object.entries(limits)){
    if(!Number.isInteger(input[key]) || input[key]<min || input[key]>max) invalid('Revisa los límites numéricos de la agenda.');
    output[key]=input[key];
  }
  if (!Array.isArray(input.recordatorios) || input.recordatorios.length>12 || input.recordatorios.some(n=>!Number.isInteger(n)||n<1||n>10080)) invalid('Revisa los minutos de recordatorio.');
  output.recordatorios=[...new Set(input.recordatorios)];
  output.notificarHumana=input.notificarHumana===true;
  const rules=input.particulares??[];
  if(!Array.isArray(rules)||rules.length>200) invalid('Revisa los horarios particulares.');
  output.particulares=rules.map(rule=>({alcance:scope(rule?.alcance),semana:week(rule?.semana)}));
  if(output.particulares.some(r=>r.alcance==='general')||new Set(output.particulares.map(r=>r.alcance)).size!==rules.length) invalid('Configura un horario por inmueble o edificio.');
  return output;
}
export function validateException(input={}) {
  if (!input || !day(input.desde) || !day(input.hasta) || input.desde>input.hasta || !['bloqueo','extra'].includes(input.tipo)) invalid('Selecciona un rango de fechas válido.');
  const intervalo=input.intervalo==null && input.tipo==='bloqueo' ? null : ranges([input.intervalo])[0];
  return {desde:input.desde,hasta:input.hasta,tipo:input.tipo,intervalo,alcance:scope(input.alcance),motivo:String(input.motivo??'').trim().slice(0,160)};
}
const overlaps=(a,b,c,d)=>a<d && c<b;
const numeric=(arr)=>arr.map(([start,end])=>[minute(start),minute(end)]);
export function slotsForDay({fecha,reglas,excepciones,visitas,inmueble,localNow}) {
  if(fecha<localNow.slice(0,10))return {estado:'pasado',horas:[]};
  const weekday=new Date(fecha+'T00:00:00Z').getUTCDay();
  const scopes=['general','inmueble:'+inmueble.id,'propiedad:'+(inmueble.propiedad_id??inmueble.edificio_id),'habitacion:'+inmueble.habitacion_id];
  const applies=excepciones.filter(e=>scopes.includes(e.alcance)&&fecha>=e.desde&&fecha<=e.hasta);
  const extra=(scope)=>applies.filter(e=>e.tipo==='extra'&&e.alcance===scope).map(e=>e.intervalo);
  const general=numeric([...(reglas.semana[weekday]??[]),...extra('general')]);
  let permitted=general;
  for(const scope of scopes.slice(1)){
    const custom=reglas.particulares?.find(rule=>rule.alcance===scope);
    if(!custom)continue;
    const allowed=numeric([...(custom.semana[weekday]??[]),...extra(scope)]);
    permitted=permitted.flatMap(([a,b])=>allowed.map(([c,d])=>[Math.max(a,c),Math.min(b,d)]).filter(([start,end])=>start<end));
  }
  const blocks=applies.filter(e=>e.tipo==='bloqueo').map(e=>e.intervalo?numeric([e.intervalo])[0]:[0,1440]);
  const baseline=Date.parse(fecha+'T00:00:00Z');
  const booked=visitas.map(v=>{
    const start=(Date.parse(v.fecha+'T00:00:00Z')-baseline)/60000+minute(v.hora);
    return [start,start+v.duracion+v.separacion];
  });
  const earliest=Date.parse(localNow.replace(' ','T')+'Z')+reglas.anticipacion*60000;
  const result=new Set();
  let eligible=false;
  for(const [start,end] of permitted){
    for(let at=start;at+reglas.duracion<=end;at+=reglas.duracion+reglas.separacion){
      const until=at+reglas.duracion+reglas.separacion;
      if(baseline+at*60000<=Math.max(earliest-1,Date.parse(localNow.replace(' ','T')+'Z')) || blocks.some(([a,b])=>overlaps(at,until,a,b)))continue;
      eligible=true;
      const boundaries=[at,...booked.map(([a])=>a).filter(a=>a>at&&a<until)];
      if(boundaries.every((point)=>booked.filter(([a,b])=>a<=point&&point<b).length<reglas.capacidad)) result.add(clock(at));
    }
  }
  return {estado:result.size?'disponible':eligible?'ocupado':'bloqueado',horas:[...result].sort()};
}
