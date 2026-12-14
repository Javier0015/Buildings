import { useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { Button, Modal, Notice } from './ui.jsx'

function Webcam({ onCapture, onClose }) {
  const dialog = useRef(null)
  const video = useRef(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let disposed = false
    let stream
    function stopTracks() { stream?.getTracks().forEach((track) => track.stop()) }
    if (!dialog.current.open) dialog.current.showModal()

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (disposed) { stopTracks(); return }
        video.current.srcObject = stream
        await video.current.play()
      } catch (error) {
        stopTracks()
        if (!disposed) {
          setError(error.name === 'NotAllowedError' ? 'El navegador no tiene permiso para usar la cámara. Revisa los permisos o selecciona un archivo.' : 'No se pudo iniciar la cámara. Revisa que esté conectada o selecciona un archivo.')
        }
      }
    }

    void start()
    return () => { disposed = true; stopTracks() }
  }, [])

  function close() { dialog.current.close(); onClose() }

  function capture() {
    const frame = video.current
    if (!frame.videoWidth || !frame.videoHeight) return
    const scale = Math.min(1, 1600 / Math.max(frame.videoWidth, frame.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(frame.videoWidth * scale)
    canvas.height = Math.round(frame.videoHeight * scale)
    const context = canvas.getContext('2d')
    if (!context) { setError('No se pudo preparar la captura.'); return }
    context.drawImage(frame, 0, 0, canvas.width, canvas.height)
    canvas.toBlob((blob) => {
      if (!dialog.current?.open) return
      if (!blob) { setError('No se pudo guardar la captura.'); return }
      onCapture(new File([blob], 'foto-capturada.jpg', { type: 'image/jpeg' }))
      close()
    }, 'image/jpeg', 0.88)
  }

  return <Modal ref={dialog} className="commercial-camera" aria-labelledby="commercial-camera-title" onCancel={(event) => { event.preventDefault(); close() }}>
    <h2 id="commercial-camera-title">Tomar foto</h2>
    <video ref={video} muted playsInline hidden={Boolean(error)} onCanPlay={() => setReady(true)} aria-label="Vista previa de la cámara" />
    {error && <Notice>{error}</Notice>}
    <div className="ui-actions"><Button onClick={close}>Cerrar</Button><Button variant="primary" onClick={capture} disabled={!ready || Boolean(error)}><Camera size={17} aria-hidden="true" /> Capturar foto</Button></div>
  </Modal>
}

export default function TakePhoto({ onCapture }) {
  const nativeInput = useRef(null)
  const [open, setOpen] = useState(false)

  function openCamera() {
    if (window.matchMedia('(pointer: coarse)').matches || !navigator.mediaDevices?.getUserMedia) nativeInput.current.click()
    else setOpen(true)
  }

  return <>
    <input ref={nativeInput} type="file" accept="image/jpeg,image/png" capture="environment" hidden onChange={(event) => {
      const photo = event.target.files?.[0]
      if (photo) onCapture(photo)
      event.target.value = ''
    }} />
    <Button onClick={openCamera}><Camera size={17} aria-hidden="true" /> Tomar foto</Button>
    {open && <Webcam onCapture={onCapture} onClose={() => setOpen(false)} />}
  </>
}
