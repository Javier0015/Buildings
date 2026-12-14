export const statuses={pendiente:'Pendiente',confirmada:'Confirmada',reprogramada:'Reprogramada',cancelada:'Cancelada',rechazada:'Rechazada',realizada:'Realizada',no_asistio:'No asistió',expirada:'Expirada'}
export const tone=(state)=>state==='pendiente'?'warning':['confirmada','realizada'].includes(state)?'success':state==='reprogramada'?'info':'neutral'
