export async function requestWhatsApp(path, session, onSessionExpired, options = {}) {
  const response = await fetch(`/api/whatsapp/${path}`, { ...options, headers: { Authorization: `Bearer ${session.token}`, ...(options.body && { 'Content-Type': 'application/json' }) } })
  if (response.status === 401) onSessionExpired()
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new Error(data?.message || 'No se pudo completar la solicitud.')
  return data
}

export function readListing(form) {
  const lines = (name) => form.get('comercial_'+name).split('\n').map((item) => item.trim()).filter(Boolean)
  return {
    nombre_publico: form.get('comercial_nombre_publico'),
    ubicacion_publica: form.get('comercial_ubicacion_publica'),
    descripcion: form.get('comercial_descripcion'),
    servicios: lines('servicios'),
    amenidades: lines('amenidades'),
    requisitos: form.get('comercial_requisitos'),
    restricciones: form.get('comercial_restricciones'),
    deposito: form.get('comercial_deposito'),
    publicado: form.has('comercial_publicado'),
  }
}
