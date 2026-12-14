import { useEffect, useRef, useState } from 'react'
import { Building2, Camera, Eye, FileUp, Pencil, Trash2, X } from 'lucide-react'
import { Button, Card, DataTable, EmptyState, Field, FormSection, Modal, Notice, PageHeader, SearchFilters, Skeleton, StatusBadge } from './ui.jsx'
import { showAlert } from './alerts.js'
import { FilePicker } from './FilePicker.jsx'
import CommercialGallery from './CommercialGallery.jsx'
import ListingFields from './WhatsAppListingFields.jsx'
import { readListing, requestWhatsApp } from './whatsappListing.js'
import { DocumentPreview } from './DocumentPreview.jsx'
import { attachmentFilename, documentPreview } from './documentPreview.js'
import './PropertyAdministration.css'

const types = { casa: 'Casas', edificio: 'Edificios', local: 'Locales' }
const statuses = { ocupado: 'success', desocupado: 'info', inutilizable: 'warning' }
const documents = { doc_ine: 'INE', doc_domicilio: 'Comprobante de domicilio', doc_contrato: 'Contrato' }
const days = Array.from({ length: 31 }, (_, index) => index + 1)
const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' })
const normalize = (value) => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

async function send(path, session, onSessionExpired, options = {}) {
  const response = await fetch(`/api/propiedades${path}`, { ...options, headers: { Authorization: `Bearer ${session.token}` } })
  if (response.status === 401) onSessionExpired()
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw Object.assign(new Error(body?.message || 'No se pudo completar la solicitud.'), { status: response.status })
  }
  return response
}

function EditForm({ item, path, room, session, onSessionExpired, onSaved, onBack, busy, setBusy, dialog }) {
  const [files, setFiles] = useState({})
  const gallery = useRef(null)
  const [listing, setListing] = useState(null)
  const [listingError, setListingError] = useState('')
  const [listingChanged, setListingChanged] = useState(false)
  const type = room ? 'habitacion' : item.tipo
  const canEditListing = session.usuario.tipo_usuario?.trim().toLowerCase() === 'admin' && (room || type !== 'edificio')

  useEffect(() => {
    if (!canEditListing) return
    const controller = new AbortController()
    requestWhatsApp('catalogo', session, onSessionExpired, { signal: controller.signal })
      .then((units) => {
        if (controller.signal.aborted) return
        const unit = units.find((unit) => unit.tipo === type && String(unit.id) === String(item.id))
        if (!unit) throw new Error('No se pudo cargar la ficha comercial.')
        setListing(unit)
      })
      .catch((error) => {
        if (!controller.signal.aborted) setListingError(error.message)
      })
    return () => controller.abort()
  }, [canEditListing, item.id, type, session, onSessionExpired])
  const { opening, openDocument, viewer } = useDocumentViewer({ path, session, onSessionExpired, dialog })

  function alertError(title, error) {
    if (error.status === 401 || !dialog.current?.open) return
    void showAlert({ icon: 'error', title, text: error.message, target: dialog.current })
  }

  async function save(event) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const payload = new FormData()
    const data = {}
    for (const [key, value] of form) {
      if (key.startsWith('comercial_')) continue
      if (typeof value === 'string') data[key] = value
      else if (value.size > 0) payload.append(key, value)
    }
    payload.append('propiedad', JSON.stringify(data))
    setBusy(true)
    let savedProperty = false
    try {
      const response = await send(path, session, onSessionExpired, { method: 'PATCH', body: payload })
      const record = await response.json()
      savedProperty = true
      if (listingChanged) {
        await requestWhatsApp(`catalogo/${type}/${item.id}`, session, onSessionExpired, {
          method: 'PUT', body: JSON.stringify(readListing(form)),
        })
        setListingChanged(false)
      }
      await gallery.current?.uploadPending()
      onSaved(record)
    } catch (error) {
      alertError(savedProperty ? 'Datos del inmueble guardados, cambios de WhatsApp pendientes' : 'No se pudieron guardar los cambios', error)
    } finally {
      setBusy(false)
    }
  }

  return <><form className="admin-edit" onSubmit={save} aria-busy={busy}>
    <fieldset className="admin-edit-fields" disabled={busy}>
      <FormSection title={room ? 'Datos de la habitación' : 'Datos de la propiedad'}>
        <div className="admin-fields">
          {room ? <Field label="Número o nombre"><input name="numero" maxLength={50} defaultValue={item.numero ?? ''} /></Field> : <>
            <Field label="Nombre"><input name="nombre" maxLength={100} defaultValue={item.nombre} required /></Field>
            <Field label="Dirección"><input name="direccion" maxLength={255} defaultValue={item.direccion ?? ''} required /></Field>
          </>}
          <Field label="Titular"><input name="titular" maxLength={100} defaultValue={item.titular ?? ''} required={!room} /></Field>
          <Field label="Estatus"><select name="estatus" defaultValue={item.estatus ?? 'desocupado'}><option value="ocupado">Ocupado</option><option value="desocupado">Desocupado</option>{room && <option value="inutilizable">Inutilizable</option>}</select></Field>
          <Field label="Precio mensual"><input name="precio" type="number" min="0" max="99999999.99" step="0.01" defaultValue={item.precio ?? ''} /></Field>
          <Field label="Día de pago"><select name="dia_pago" defaultValue={days.includes(item.dia_pago) ? item.dia_pago : ''}><option value="">Sin día definido</option>{days.map((day) => <option key={day}>{day}</option>)}</select></Field>
          <Field label="Fecha de uso"><input name="fecha_uso" type="datetime-local" defaultValue={item.fecha_uso ?? ''} /></Field>
          <Field label="Fecha de desuso"><input name="fecha_desuso" type="datetime-local" defaultValue={item.fecha_desuso ?? ''} /></Field>
        </div>
      </FormSection>
      {(room || item.tipo !== 'edificio') && <FormSection title="Documentos">
        <div className="admin-fields">{Object.entries(documents).map(([key, label]) => <div className="admin-document" key={key}>
          <FilePicker name={key} label={label} onChange={(file) => setFiles((previous) => ({ ...previous, [key]: file }))} />
          <div className="admin-document-actions">
            {item[key] && <Button variant="ghost" aria-label={`Ver ${label.toLowerCase()} actual`} busy={opening === key} disabled={Boolean(opening)} onClick={() => openDocument(key)}><Eye size={15} aria-hidden="true" /> Ver actual</Button>}
            {files[key] && <Button variant="ghost" aria-label={`Ver ${label.toLowerCase()} seleccionado`} disabled={Boolean(opening)} onClick={() => openDocument(key, files[key])}><Eye size={15} aria-hidden="true" /> Vista previa</Button>}
          </div>
        </div>)}</div>
      </FormSection>}
      {canEditListing && <>
        <FormSection title="Publicación en WhatsApp">
          {listingError ? <Notice>{listingError}</Notice> : listing ? (
            <div className="whatsapp-reply" onChange={() => setListingChanged(true)}>
              <ListingFields unit={listing} />
            </div>
          ) : <Skeleton />}
        </FormSection>
        <CommercialGallery ref={gallery} type={room ? 'habitacion' : item.tipo} id={item.id} token={session.token} onSessionExpired={onSessionExpired} dialog={dialog} onBusyChange={setBusy} />
      </>}
      <Field label="Observaciones"><textarea name="observaciones" rows={3} maxLength={4000} defaultValue={item.observaciones ?? ''} /></Field>
    </fieldset>
    <div className="admin-modal-footer">
      <div className="ui-actions"><Button disabled={busy} onClick={onBack}>Cancelar</Button><Button type="submit" variant="primary" busy={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</Button></div>
    </div>
  </form>{viewer}</>
}

function useDocumentViewer({ path, session, onSessionExpired, dialog, onReplace }) {
  const [preview, setPreview] = useState(null)
  const [opening, setOpening] = useState(null)
  const previewRequest = useRef(null)

  useEffect(() => () => previewRequest.current?.abort(), [])

  async function openDocument(field, chosenFile) {
    if (opening) return
    const label = documents[field]
    const controller = new AbortController()
    previewRequest.current = controller
    setOpening(field)
    try {
      if (chosenFile) {
        setPreview(documentPreview(chosenFile, chosenFile.name, label))
      } else {
        const response = await send(`${path}/documentos/${field}`, session, onSessionExpired, { signal: controller.signal })
        const filename = attachmentFilename(response, field)
        const blob = await response.blob()
        if (!controller.signal.aborted) setPreview({ ...documentPreview(blob, filename, label), field })
      }
    } catch (error) {
      if (!controller.signal.aborted && error.status !== 401 && dialog.current?.open) {
        void showAlert({ icon: 'error', title: 'No se pudo abrir el documento', text: error.message, target: dialog.current })
      }
    } finally {
      if (!controller.signal.aborted) setOpening(null)
    }
  }

  const viewer = preview && <DocumentPreview document={preview} onClose={() => setPreview(null)}
    onReplace={onReplace && preview.field ? () => onReplace(preview.field) : undefined} />
  return { opening, openDocument, viewer }
}

function Documents({ item, path, session, onSessionExpired, dialog, onBack }) {
  const [replacing, setReplacing] = useState(null)
  const { opening, openDocument, viewer } = useDocumentViewer({ path, session, onSessionExpired, dialog, onReplace: setReplacing })
  const available = Object.entries(documents).filter(([field]) => item[field])
  return <div className="admin-documents-body">
    {available.length ? <ul className="admin-documents-list">{available.map(([field, label]) => (
      <li key={field}><strong>{label}</strong><div className="admin-document-actions">
        <Button aria-label={`Ver ${label.toLowerCase()}`} busy={opening === field} disabled={Boolean(opening)} onClick={() => openDocument(field)}><Eye size={16} aria-hidden="true" /> Ver documento</Button>
        <Button aria-label={`Reemplazar ${label.toLowerCase()}`} disabled={Boolean(opening)} onClick={() => setReplacing(field)}><FileUp size={16} aria-hidden="true" /> Reemplazar</Button>
      </div></li>
    ))}</ul> : <EmptyState title="Sin documentos adjuntos" />}
    {onBack && <div className="ui-actions"><Button onClick={onBack}>Volver a habitaciones</Button></div>}
    {viewer}
    {replacing && <ReplaceDocument field={replacing} path={path} session={session} onSessionExpired={onSessionExpired} onClose={() => setReplacing(null)} onSaved={() => {
      setReplacing(null)
      void showAlert({ icon: 'success', title: 'Documento reemplazado', target: dialog.current })
    }} />}
  </div>
}

function ReplaceDocument({ field, path, session, onSessionExpired, onClose, onSaved }) {
  const dialog = useRef(null)
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const label = documents[field]

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal()
  }, [])

  function cancel() {
    if (busy) return
    dialog.current.close()
    onClose()
  }

  async function save(event) {
    event.preventDefault()
    if (!file || busy) return
    const body = new FormData()
    body.append(field, file)
    setBusy(true)
    try {
      await send(`${path}/documentos/${field}`, session, onSessionExpired, { method: 'PATCH', body })
      dialog.current.close()
      onSaved()
    } catch (error) {
      if (error.status !== 401 && dialog.current?.open) {
        void showAlert({ icon: 'error', title: 'No se pudo reemplazar el documento', text: error.message, target: dialog.current })
      }
    } finally {
      setBusy(false)
    }
  }

  return <Modal ref={dialog} aria-labelledby="replace-document-title" onCancel={(event) => { event.preventDefault(); cancel() }}>
    <h2 id="replace-document-title">Reemplazar {label}</h2>
    <form className="admin-replacement-form" onSubmit={save} aria-busy={busy}>
      <fieldset disabled={busy}><FilePicker name={field} label="Nuevo documento" onChange={setFile} /></fieldset>
      <div className="ui-actions"><Button onClick={cancel} disabled={busy}>Cancelar</Button><Button type="submit" variant="primary" disabled={!file} busy={busy}>{busy ? 'Guardando…' : 'Guardar reemplazo'}</Button></div>
    </form>
  </Modal>
}

function Rooms({ property, session, onSessionExpired, onEdit, onDocuments, onPhotos }) {
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    send(`/${property.id}/habitaciones`, session, onSessionExpired, { signal: controller.signal })
      .then((response) => response.json())
      .then((data) => { if (!controller.signal.aborted) setResult({ data }) })
      .catch((error) => { if (!controller.signal.aborted) setResult({ error: error.message }) })
    return () => controller.abort()
  }, [property.id, session, onSessionExpired, attempt])

  if (!result) return <div className="admin-room-body" role="status" aria-label="Cargando habitaciones"><Skeleton /></div>
  if (result.error) return <div className="admin-room-body"><Notice>{result.error}</Notice><Button onClick={() => { setResult(null); setAttempt(attempt + 1) }}>Reintentar</Button></div>
  const { habitaciones, filas, columnas } = result.data
  if (!habitaciones.length) return <EmptyState title="Sin habitaciones registradas" />

  const floors = new Map()
  for (const room of habitaciones) {
    const floor = room.posicion?.match(/^(\d+)-\d+$/)?.[1] ?? ''
    if (!floors.has(floor)) floors.set(floor, [])
    floors.get(floor).push(room)
  }

  return <div className="admin-room-body">
    {filas > 0 && columnas > 0 && <p className="admin-muted">{filas} {filas === 1 ? 'piso' : 'pisos'} · {columnas} {columnas === 1 ? 'posición' : 'posiciones'} por piso</p>}
    {[...floors.entries()].sort(([a], [b]) => Number(a || Infinity) - Number(b || Infinity)).map(([floor, rooms]) => <section className="admin-floor" key={floor}>
      <h3>{floor ? `Piso ${floor}` : 'Otras habitaciones'}</h3>
      <div className="admin-room-grid">{rooms.sort((a, b) => (a.posicion ?? '').localeCompare(b.posicion ?? '', 'es', { numeric: true })).map((room) => <div className="admin-room-card" key={room.id}>
        <button type="button" className="admin-room" onClick={() => onEdit(room)}>
          <strong>{room.numero || room.posicion || `Habitación #${room.id}`}</strong><StatusBadge tone={statuses[room.estatus]}>{room.estatus}</StatusBadge>
        </button>
        <Button variant="ghost" aria-label={`Ver documentos de la habitación ${room.numero || room.posicion || room.id}`} onClick={() => onDocuments(room)}><Eye size={15} aria-hidden="true" /> Ver documentos</Button>
        {onPhotos && <Button variant="ghost" aria-label={`Fotos de la habitación ${room.numero || room.posicion || room.id}`} onClick={() => onPhotos(room)}><Camera size={15} aria-hidden="true" /> Fotos</Button>}
      </div>)}</div>
    </section>)}
  </div>
}

export default function PropertyAdministration({ session, onSessionExpired, type }) {
  const [result, setResult] = useState(null)
  const [version, setVersion] = useState(0)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [selection, setSelection] = useState(null)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const dialog = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    send('', session, onSessionExpired, { signal: controller.signal })
      .then((response) => response.json())
      .then((data) => { if (!controller.signal.aborted) setResult({ data: data.propiedades }) })
      .catch((error) => { if (!controller.signal.aborted) setResult({ error: error.message }) })
    return () => controller.abort()
  }, [session, onSessionExpired, version])

  useEffect(() => { if (selection && !dialog.current.open) dialog.current.showModal() }, [selection])

  function open(property, mode) { setSelection({ property, mode }) }
  function close() { dialog.current.close(); setSelection(null) }
  function refresh() { setVersion((value) => value + 1) }
  function finish(record) {
    refresh()
    if (selection.mode === 'room') open(selection.property, 'rooms')
    else close()
    void showAlert({ icon: 'success', title: 'Cambios guardados', text: `Se actualizó «${record.nombre}».`, target: selection.mode === 'room' ? dialog.current : undefined })
  }

  async function remove(property) {
    if (deleting !== null) return
    setDeleting(property.id)
    try {
      const { isConfirmed } = await showAlert({
        icon: 'warning', title: '¿Eliminar propiedad?',
        text: property.tipo === 'edificio' ? `Se eliminará «${property.nombre}» junto con sus habitaciones. Esta acción es definitiva.` : `Se eliminará «${property.nombre}». Esta acción es definitiva.`,
        showCancelButton: true, confirmButtonText: 'Eliminar', cancelButtonText: 'Cancelar',
        confirmButtonColor: '#a0273a', focusCancel: true,
      })
      if (!isConfirmed) return
      await send(`/${property.id}`, session, onSessionExpired, { method: 'DELETE' })
      setResult((current) => current?.data ? { data: current.data.filter(({ id }) => id !== property.id) } : current)
      refresh()
      void showAlert({ icon: 'success', title: 'Propiedad eliminada', text: `Se eliminó «${property.nombre}».` })
    } catch (error) {
      if (error.status !== 401) void showAlert({ icon: 'error', title: 'No se pudo eliminar', text: error.message })
    } finally {
      setDeleting(null)
    }
  }

  const properties = (result?.data ?? []).filter((item) => item.tipo === type)
  const typeName = types[type].toLowerCase()
  const term = normalize(search.trim())
  const visible = properties.filter((item) => (!status || item.estatus === status) &&
    [item.nombre, item.direccion, item.titular].some((value) => normalize(value).includes(term)))
  const viewingDocuments = selection?.mode === 'documents'
  const viewingPhotos = selection?.mode === 'photos'
  const canUseGallery = session.usuario.tipo_usuario?.trim().toLowerCase() === 'admin'
  const roomName = selection?.room && (selection.room.numero || selection.room.posicion || `#${selection.room.id}`)

  return <>
    <PageHeader id="administration-title" title={`Administrar ${typeName}`} description={type === 'edificio' ? 'Consulta y actualiza los edificios y sus habitaciones.' : `Consulta y actualiza los datos y documentos de ${type === 'casa' ? 'las' : 'los'} ${typeName}.`} />
    {!result && <div role="status" aria-label="Cargando propiedades"><Skeleton className="admin-loading" /></div>}
    {result?.error && <Card className="admin-panel"><Notice>{result.error}</Notice><Button onClick={() => { setResult(null); refresh() }}>Reintentar</Button></Card>}
    {result?.data && <Card className="admin-panel">
      <SearchFilters value={search} onChange={setSearch} label="Buscar por nombre, dirección o titular">
        <Field label="Estatus"><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Todos</option><option value="ocupado">Ocupado</option><option value="desocupado">Desocupado</option></select></Field>
      </SearchFilters>
      {visible.length ? <DataTable label={types[type]}>
        <thead><tr><th scope="col">Propiedad</th><th scope="col">Titular</th><th scope="col">Estatus</th><th scope="col">Renta mensual</th><th scope="col">Acciones</th></tr></thead>
        <tbody>{visible.map((item) => <tr key={item.id}>
          <td><strong>{item.nombre}</strong><span className="admin-address">{item.direccion || 'Sin dirección'}</span></td>
          <td>{item.titular || '—'}</td><td><StatusBadge tone={statuses[item.estatus]}>{item.estatus || 'Sin estatus'}</StatusBadge></td>
          <td>{item.precio == null ? '—' : money.format(item.precio)}</td>
          <td><div className="admin-row-actions">
            <Button aria-label={`Editar ${item.nombre}`} onClick={() => open(item, 'property')}><Pencil size={15} aria-hidden="true" /> Editar</Button>
            {item.tipo === 'edificio' ? <Button aria-label={`Habitaciones de ${item.nombre}`} onClick={() => open(item, 'rooms')}><Building2 size={16} aria-hidden="true" /> Habitaciones ({item.habitaciones})</Button> : (
              <Button aria-label={`Ver documentos de ${item.nombre}`} onClick={() => open(item, 'documents')}><Eye size={16} aria-hidden="true" /> Ver documentos</Button>
            )}
            {canUseGallery && item.tipo !== 'edificio' && <Button aria-label={`Fotos de ${item.nombre}`} onClick={() => open(item, 'photos')}><Camera size={15} aria-hidden="true" /> Fotos</Button>}
            <Button variant="danger" aria-label={`Eliminar ${item.nombre}`} disabled={deleting !== null} busy={deleting === item.id} onClick={() => remove(item)}><Trash2 size={15} aria-hidden="true" /> Eliminar</Button>
          </div></td>
        </tr>)}</tbody>
      </DataTable> : <EmptyState title={properties.length ? 'Sin coincidencias' : `Todavía no hay ${typeName} ${type === 'casa' ? 'registradas' : 'registrados'}`} />}
    </Card>}
    <Modal ref={dialog} className="admin-modal" aria-labelledby="admin-modal-title" onCancel={(event) => {
      if (event.target !== event.currentTarget) return
      event.preventDefault()
      if (!busy) close()
    }}>
      {selection && <>
        <header className="admin-modal-header">
          <h2 id="admin-modal-title">{viewingPhotos ? `Fotos · ${roomName ? `Habitación ${roomName}` : selection.property.nombre}` : viewingDocuments ? `Documentos · ${roomName ? `Habitación ${roomName}` : selection.property.nombre}` : selection.mode === 'rooms' ? `Habitaciones · ${selection.property.nombre}` : selection.mode === 'room' ? `Editar habitación ${roomName}` : `Editar ${selection.property.tipo}`}</h2>
          <Button variant="ghost" disabled={busy} aria-label="Cerrar" onClick={close}><X size={19} aria-hidden="true" /></Button>
        </header>
        {selection.mode === 'rooms' ? <Rooms property={selection.property} session={session} onSessionExpired={onSessionExpired} onEdit={(room) => setSelection({ ...selection, mode: 'room', room })} onDocuments={(room) => setSelection({ ...selection, mode: 'documents', room })} onPhotos={canUseGallery ? (room) => setSelection({ ...selection, mode: 'photos', room }) : undefined} /> : viewingPhotos ? (
          <div className="admin-documents-body">
            <CommercialGallery type={selection.room ? 'habitacion' : selection.property.tipo} id={(selection.room ?? selection.property).id} token={session.token} onSessionExpired={onSessionExpired} dialog={dialog} onBusyChange={setBusy} />
            {selection.room && <div className="ui-actions"><Button disabled={busy} onClick={() => open(selection.property, 'rooms')}>Volver a habitaciones</Button></div>}
          </div>
        ) : viewingDocuments ? (
          <Documents item={selection.room ?? selection.property} path={`/${selection.property.id}${selection.room ? `/habitaciones/${selection.room.id}` : ''}`}
            session={session} onSessionExpired={onSessionExpired} dialog={dialog} onBack={selection.room ? () => open(selection.property, 'rooms') : undefined} />
        ) : (
          <EditForm key={selection.room?.id ?? 'property'} item={selection.room ?? selection.property}
            path={`/${selection.property.id}${selection.room ? `/habitaciones/${selection.room.id}` : ''}`} room={Boolean(selection.room)}
            session={session} onSessionExpired={onSessionExpired} onSaved={finish} busy={busy} setBusy={setBusy} dialog={dialog}
            onBack={() => selection.room ? open(selection.property, 'rooms') : close()} />
        )}
      </>}
    </Modal>
  </>
}
