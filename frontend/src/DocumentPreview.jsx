import { useEffect, useRef, useState } from 'react'
import { Download, FileUp, X } from 'lucide-react'
import { Button, Modal } from './ui.jsx'
import './DocumentPreview.css'

export function DocumentPreview({ document, onClose, onReplace }) {
  const dialog = useRef(null)
  const [url, setUrl] = useState('')

  useEffect(() => {
    const objectUrl = URL.createObjectURL(document.blob)
    setUrl(objectUrl)
    if (!dialog.current.open) dialog.current.showModal()
    return () => URL.revokeObjectURL(objectUrl)
  }, [document])

  function close() {
    dialog.current.close()
    onClose()
  }

  return <Modal ref={dialog} className="document-preview" aria-labelledby="document-preview-title" onCancel={(event) => {
    event.preventDefault()
    close()
  }}>
    <header className="document-preview-header">
      <h2 id="document-preview-title">{document.label}</h2>
      <Button variant="ghost" aria-label="Cerrar vista previa" onClick={close}><X size={19} aria-hidden="true" /></Button>
    </header>
    {url && <div className="document-preview-body">
      {document.pdf ? <iframe src={`${url}#zoom=page-width`} title={document.label} /> : <img src={url} alt={document.label} />}
    </div>}
    {url && <footer className="document-preview-footer">
      <a className="ui-button" href={url} download={document.filename}><Download size={17} aria-hidden="true" /> Descargar</a>
      {onReplace && <Button variant="primary" onClick={() => { close(); onReplace() }}><FileUp size={17} aria-hidden="true" /> Reemplazar</Button>}
    </footer>}
  </Modal>
}
