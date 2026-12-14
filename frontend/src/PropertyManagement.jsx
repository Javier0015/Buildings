import { showAlert, showFeedback } from './alerts.js'
import { createElement, useEffect, useRef, useState } from 'react'
import { ArrowRight, Building2, FileUp, Grid2X2, House, MapPin, Store, Wallet, X } from 'lucide-react'
import { Button, Card, Field, FormSection, Modal, Notice, PageHeader, StatusBadge } from './ui.jsx'
import './PropertyManagement.css'

const types = [
  { key: 'casa', label: 'Casa', icon: House },
  { key: 'edificio', label: 'Edificio', icon: Building2 },
  { key: 'local', label: 'Local', icon: Store },
]
const roomStatus = { ocupado: 'success', desocupado: 'info', inutilizable: 'warning' }
const documentFields = [
  ['doc_ine', 'INE'],
  ['doc_domicilio', 'Comprobante de domicilio'],
  ['doc_contrato', 'Contrato'],
]

function TextField({ label, name, limit, required, value }) {
  return <Field label={label}><input name={name} maxLength={limit} required={required} defaultValue={value} /></Field>
}

function UnitFields({ values = {}, room = false }) {
  return (
    <>
      <Field label="Estatus">
        <select name="estatus" defaultValue={values.estatus ?? 'desocupado'}>
          <option value="desocupado">Desocupado</option>
          <option value="ocupado">Ocupado</option>
          {room && <option value="inutilizable">Inutilizable</option>}
        </select>
      </Field>
      <Field label="Precio mensual"><input type="number" name="precio" min="0" max="99999999.99" step="0.01" defaultValue={values.precio} /></Field>
      <Field label="Día de pago">
        <select name="dia_pago" defaultValue={values.dia_pago ?? ''}>
          <option value="">Sin día definido</option>
          {Array.from({ length: 31 }, (_, index) => <option key={index + 1}>{index + 1}</option>)}
        </select>
      </Field>
      <Field label="Fecha de uso"><input type="datetime-local" name="fecha_uso" defaultValue={values.fecha_uso} /></Field>
      <Field label="Fecha de desuso"><input type="datetime-local" name="fecha_desuso" defaultValue={values.fecha_desuso} /></Field>
    </>
  )
}

function DocumentFields({ files = {} }) {
  return (
    <FormSection title="Documentos" icon={<FileUp size={17} aria-hidden="true" />}>
      <p className="property-help">PDF, JPG o PNG · hasta 10 MB por archivo</p>
      <div className="property-fields">{documentFields.map(([key, label]) => (
        <Field label={label} key={key} className="property-upload">
          <input type="file" name={key} accept=".pdf,.jpg,.jpeg,.png" />
          {files[key] && <small>Seleccionado: {files[key].name}</small>}
        </Field>
      ))}</div>
    </FormSection>
  )
}

function splitForm(form, existingFiles = {}) {
  const fields = {}
  const files = { ...existingFiles }
  for (const [key, value] of new FormData(form)) {
    if (typeof value === 'string') fields[key] = value
    else if (value.size) files[key] = value
  }
  return { fields, files }
}

function RegistrationForm({ type, token, onSuccess, onCancel, onSessionExpired }) {
  const [rows, setRows] = useState(1)
  const [columns, setColumns] = useState(1)
  const [rooms, setRooms] = useState({})
  const [selected, setSelected] = useState(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)
  const registrationDialog = useRef(null)
  const roomDialog = useRef(null)
  const building = type.key === 'edificio'
  const positions = Array.from({ length: rows * columns }, (_, index) => `${Math.floor(index / columns) + 1}-${index % columns + 1}`)

  useEffect(() => {
    if (!registrationDialog.current.open) registrationDialog.current.showModal()
  }, [])

  useEffect(() => {
    if (selected && !roomDialog.current.open) roomDialog.current.showModal()
  }, [selected])

  function saveRoom(event) {
    event.preventDefault()
    const room = splitForm(event.currentTarget, rooms[selected]?.files)
    setRooms((previous) => ({ ...previous, [selected]: room }))
    setDirty(true)
    roomDialog.current.close()
  }

  async function cancel() {
    if (pending) return
    if (dirty) {
      const { isConfirmed } = await showAlert({
        title: '¿Descartar este registro?',
        text: 'Se perderán los datos y documentos seleccionados en este formulario.',
        icon: 'warning', showCancelButton: true, confirmButtonText: 'Descartar',
        cancelButtonText: 'Seguir editando', focusCancel: true, target: registrationDialog.current,
      })
      if (!isConfirmed) return
    }
    closeRegistration()
  }

  function closeRegistration() {
    registrationDialog.current.close()
    onCancel()
  }

  async function save(event) {
    event.preventDefault()
    if (pending) return
    setError('')
    setPending(true)
    const { fields, files } = splitForm(event.currentTarget)
    const property = { ...fields, tipo: type.key }
    const payload = new FormData()

    if (building) {
      property.filas = rows
      property.columnas = columns
      property.habitaciones = positions.filter((position) => rooms[position]).map((position) => {
        const room = rooms[position]
        for (const [key, file] of Object.entries(room.files)) payload.append(`${position}:${key}`, file)
        return { ...room.fields, posicion: position }
      })
    }
    for (const [key, file] of Object.entries(files)) payload.append(key, file)
    payload.append('propiedad', JSON.stringify(property))

    try {
      const response = await fetch('/api/propiedades', {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: payload,
      })
      if (response.status === 401) {
        onSessionExpired()
        return
      }
      const result = await response.json().catch(() => null)
      if (!response.ok || !result) throw new Error(result?.message || 'No se pudo guardar la propiedad.')
      registrationDialog.current.close()
      onSuccess(result)
    } catch (error) {
      setError(error instanceof TypeError ? 'No se pudo conectar con la API.' : error.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <Modal ref={registrationDialog} className="property-registration" aria-labelledby="property-registration-title" onCancel={(event) => {
      if (event.target !== event.currentTarget) return
      event.preventDefault()
      cancel()
    }}>
      <div className="property-registration-header">
        <span className="property-form-icon">{createElement(type.icon, { size: 25, 'aria-hidden': true })}</span>
        <h2 id="property-registration-title">Registrar {type.label.toLowerCase()}</h2>
        <Button variant="ghost" className="property-back" aria-label="Cerrar registro" disabled={pending} onClick={cancel}><X size={20} aria-hidden="true" /></Button>
      </div>
      <form onSubmit={save} onChange={() => setDirty(true)} aria-busy={pending}>
        <fieldset className="property-registration-fields" disabled={pending}>
          <FormSection title="Datos de la propiedad" icon={<MapPin size={17} aria-hidden="true" />}>
            <div className="property-fields">
              <TextField label="Nombre" name="nombre" limit={100} required />
              <TextField label="Dirección" name="direccion" limit={255} required />
              <TextField label="Titular" name="titular" limit={100} required />
            </div>
          </FormSection>
          {!building && <FormSection title="Ocupación y renta" icon={<Wallet size={17} aria-hidden="true" />}>
            <div className="property-fields"><UnitFields /></div>
          </FormSection>}
          {building ? (
            <FormSection title="Distribución de habitaciones" icon={<Grid2X2 size={17} aria-hidden="true" />}>
              <div className="property-fields">
                <Field label={`Pisos: ${rows}`}><input type="range" min="1" max="10" value={rows} onChange={(event) => setRows(Number(event.target.value))} /></Field>
                <Field label={`Habitaciones por piso: ${columns}`}><input type="range" min="1" max="10" value={columns} onChange={(event) => setColumns(Number(event.target.value))} /></Field>
              </div>
              <p className="property-help">Selecciona una posición para registrar la habitación.</p>
              <ul className="property-status-legend" aria-label="Estados de habitación">
                <li><StatusBadge tone="success">Ocupado</StatusBadge></li><li><StatusBadge tone="info">Desocupado</StatusBadge></li><li><StatusBadge tone="warning">Inutilizable</StatusBadge></li><li><StatusBadge>Sin configurar</StatusBadge></li>
              </ul>
              <div className="property-grid-scroll">
                <div className="property-grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(92px, 1fr))` }}>
                  {positions.map((position) => (
                    <button key={position} type="button" data-status={rooms[position]?.fields.estatus} onClick={() => setSelected(position)}>
                      <strong>{rooms[position]?.fields.numero || position}</strong>
                      <StatusBadge tone={roomStatus[rooms[position]?.fields.estatus]}>{rooms[position]?.fields.estatus || 'Sin configurar'}</StatusBadge>
                    </button>
                  ))}
                </div>
              </div>
            </FormSection>
          ) : <DocumentFields />}
          <Field label="Observaciones"><textarea name="observaciones" maxLength={4000} rows={3} /></Field>
        </fieldset>
        <div className="property-registration-footer">
          {error && <Notice>{error}</Notice>}
          <div className="ui-actions">
            <Button onClick={cancel} disabled={pending}>Cancelar</Button>
            <Button type="submit" variant="primary" busy={pending}>{pending ? 'Guardando…' : 'Guardar propiedad'}</Button>
          </div>
        </div>
      </form>
      {building && (
        <Modal className="property-room-dialog" ref={roomDialog} aria-labelledby="property-room-title" onClose={() => setSelected(null)} onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          roomDialog.current.close()
        }}>
          {selected && (
            <form key={selected} onSubmit={saveRoom}>
              <h2 id="property-room-title">Habitación {selected}</h2>
              <div className="property-fields">
                <TextField label="Número o nombre" name="numero" limit={50} value={rooms[selected]?.fields.numero} />
                <TextField label="Titular" name="titular" limit={100} value={rooms[selected]?.fields.titular} />
                <UnitFields room values={rooms[selected]?.fields} />
              </div>
              <DocumentFields files={rooms[selected]?.files} />
              <Field label="Observaciones"><textarea name="observaciones" maxLength={4000} rows={3} defaultValue={rooms[selected]?.fields.observaciones} /></Field>
              <div className="ui-actions">
                <Button onClick={() => roomDialog.current.close()}>Cancelar</Button>
                <Button variant="primary" type="submit">Guardar habitación</Button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </Modal>
  )
}

export default function PropertyManagement({ token, onSessionExpired }) {
  const [type, setType] = useState(null)

  return (
    <div className="property-page">
      <PageHeader id="management-title" title="Gestión de propiedades" description="Elige el tipo de inmueble que quieres dar de alta." />
      {type && (
        <RegistrationForm key={type.key} type={type} token={token} onSessionExpired={onSessionExpired} onCancel={() => setType(null)} onSuccess={(property) => {
          setType(null)
          void showFeedback(`Se registró «${property.nombre}» con el folio ${property.id}.`)
        }} />
      )}
        <div className="property-types">
          {types.map((choice) => (
            <Card as="div" key={choice.key} className={`property-type property-type--${choice.key}`}>
              <div className="property-type-cover" aria-hidden="true">{createElement(choice.icon, { strokeWidth: 1.1 })}</div>
              <div className="property-type-footer">
                <Button variant="ghost" onClick={() => setType(choice)}>Registrar {choice.label.toLowerCase()} <ArrowRight size={17} aria-hidden="true" /></Button>
              </div>
            </Card>
          ))}
        </div>
    </div>
  )
}
