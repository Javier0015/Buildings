import { useEffect, useImperativeHandle, useState } from 'react'
import { Camera, Trash2, Upload } from 'lucide-react'
import { Button, FormSection, Notice, Skeleton, StatusBadge } from './ui.jsx'
import { FilePicker } from './FilePicker.jsx'
import TakePhoto from './TakePhoto.jsx'
import { showAlert, showFeedback } from './alerts.js'
import './CommercialGallery.css'

async function request(path, token, expired, options = {}) {
  const response = await fetch(`/api/whatsapp/${path}`, { ...options, headers: { Authorization: `Bearer ${token}`, ...options.headers } })
  if (response.status === 401) expired()
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.message || 'No se pudo completar la operación de la galería.')
  }
  return response
}

export function Thumbnail({ photo, label, token, onSessionExpired }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    let objectUrl
    request(`fotos/${photo}`, token, onSessionExpired, { signal: controller.signal })
      .then((response) => response.blob())
      .then((blob) => {
        if (controller.signal.aborted) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [photo, token, onSessionExpired])
  return url && !failed ? <img src={url} alt={label} onError={() => setFailed(true)} /> : <div className="commercial-photo-placeholder">{failed ? 'Vista previa no disponible' : 'Cargando foto…'}</div>
}

function SelectedPhoto({ file }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file])
  return url && <img className="commercial-selected-photo" src={url} alt="Vista previa de la nueva fotografía" />
}

export default function CommercialGallery({ ref, type, id, token, onSessionExpired, dialog, onBusyChange }) {
  const [result, setResult] = useState(null)
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const path = `catalogo/${type}/${id}/fotos`
  const available = 5 - (result?.photos?.length ?? 0) - files.length

  useEffect(() => {
    const controller = new AbortController()
    request(path, token, onSessionExpired, { signal: controller.signal })
      .then((response) => response.json())
      .then((photos) => { if (!controller.signal.aborted) setResult({ photos }) })
      .catch((error) => { if (!controller.signal.aborted) setResult({ error: error.message }) })
    return () => controller.abort()
  }, [path, token, onSessionExpired])

  function notify(message) {
    void showFeedback(message, { target: dialog?.current ?? undefined })
  }

  async function run(operation) {
    setBusy(true)
    onBusyChange?.(true)
    setError('')
    try { await operation() }
    catch (error) { setError(error.message) }
    finally { setBusy(false); onBusyChange?.(false) }
  }

  function selectFiles(incoming) {
    if (!incoming.length) return
    setError('')
    if (incoming.length > available) { setError(`Puedes agregar ${available} ${available === 1 ? 'foto más' : 'fotos más'}.`); return }
    if (incoming.some((file) => !file.size || file.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png'].includes(file.type))) {
      setError('Selecciona fotos JPG o PNG válidas, de hasta 5 MB cada una.')
      return
    }
    setFiles((previous) => [...previous, ...incoming])
  }

  async function uploadPending() {
    if (!files.length) return
    const body = new FormData()
    for (const file of files) body.append('foto', file)
    const response = await request(path, token, onSessionExpired, { method: 'POST', body })
    const data = await response.json()
    const savedPhotos = Array.isArray(data.fotos) ? data.fotos : data.archivo ? [data] : []
    setResult(({ photos }) => ({ photos: [...photos, ...savedPhotos] }))
    setFiles((current) => current.slice(savedPhotos.length))
    if (savedPhotos.length !== files.length) throw new Error('No se confirmó la subida de todas las fotos. Las pendientes siguen seleccionadas.')
    notify(savedPhotos.length === 1 ? 'Foto guardada.' : `${savedPhotos.length} fotos guardadas.`)
  }

  useImperativeHandle(ref, () => ({ uploadPending }))

  function authorize(photo) {
    void run(async () => {
      const response = await request(`fotos/${photo.archivo}`, token, onSessionExpired, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ autorizada: !photo.autorizada }),
      })
      const { autorizada } = await response.json()
      setResult(({ photos }) => ({ photos: photos.map((item) => item.archivo === photo.archivo ? { ...item, autorizada } : item) }))
      notify(autorizada ? 'Foto autorizada para WhatsApp.' : 'Autorización retirada.')
    })
  }

  function remove(photo) {
    void run(async () => {
      const confirmation = await showAlert({ title: '¿Quitar la fotografía del catálogo?', icon: 'warning', showCancelButton: true, confirmButtonText: 'Quitar', cancelButtonText: 'Cancelar', focusCancel: true, ...(dialog?.current && { target: dialog.current }) })
      if (!confirmation?.isConfirmed) return
      await request(`fotos/${photo.archivo}`, token, onSessionExpired, { method: 'DELETE' })
      setResult(({ photos }) => ({ photos: photos.filter((item) => item.archivo !== photo.archivo) }))
      notify('Foto retirada del catálogo.')
    })
  }

  return <FormSection title="Fotografías comerciales · WhatsApp" icon={<Camera size={17} aria-hidden="true" />}>
    <p className="commercial-help">Las fotos nuevas se autorizan al subirlas. Puedes retirar la autorización de cada imagen. WhatsApp las comparte cuando el inmueble está publicado y disponible.</p>
    {!result && <Skeleton />}
    {result?.error && <Notice>{result.error}</Notice>}
    {error && <Notice>{error}</Notice>}
    {result?.photos && <>
      {result.photos.length > 0 && <ul className="commercial-photos">{result.photos.map((photo, index) => <li key={photo.archivo}>
        <Thumbnail photo={photo.archivo} label={`Fotografía comercial ${index + 1}`} token={token} onSessionExpired={onSessionExpired} />
        <div className="commercial-photo-actions">
          <StatusBadge tone={photo.autorizada ? 'success' : 'neutral'}>{photo.autorizada ? 'Autorizada' : 'Sin autorización'}</StatusBadge>
          <Button disabled={busy} onClick={() => authorize(photo)}>{photo.autorizada ? 'Retirar autorización' : 'Autorizar foto'}</Button>
          <Button variant="ghost" disabled={busy} aria-label={`Quitar fotografía ${index + 1}`} onClick={() => remove(photo)}><Trash2 size={16} aria-hidden="true" /></Button>
        </div>
      </li>)}</ul>}
      <p className="commercial-help">{result.photos.length} de 5 guardadas{files.length > 0 ? ` · ${files.length} por subir` : ''}</p>
      {ref && files.length > 0 && <p className="commercial-help">También puedes pulsar Guardar cambios para subir las fotos pendientes.</p>}
      <fieldset className="commercial-photo-upload" disabled={busy || result.photos.length === 5}>
        {available > 0 && <>
          <FilePicker label="Nuevas fotografías" accept=".jpg,.jpeg,.png" hint="JPG o PNG · hasta 5 MB por foto" onFilesChange={selectFiles} />
          <TakePhoto onCapture={(photo) => selectFiles([photo])} />
        </>}
        {files.length > 0 && <Button variant="primary" onClick={() => run(uploadPending)}><Upload size={16} aria-hidden="true" /> {files.length === 1 ? 'Subir foto' : `Subir ${files.length} fotos`}</Button>}
      </fieldset>
      {files.length > 0 && <ul className="commercial-photos" aria-label="Fotos por subir">{files.map((file, index) => <li key={`${file.name}-${file.lastModified}-${index}`}>
        <SelectedPhoto file={file} />
        <div className="commercial-photo-actions"><Button variant="ghost" disabled={busy} aria-label={`Quitar foto seleccionada ${index + 1}`} onClick={() => setFiles((previous) => previous.filter((_, pos) => pos !== index))}><Trash2 size={16} aria-hidden="true" /> Quitar</Button></div>
      </li>)}</ul>}
    </>}
  </FormSection>
}
