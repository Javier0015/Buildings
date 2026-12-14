import { useRef, useState } from 'react'
import { FileCheck2, FileUp, X } from 'lucide-react'
import { Button } from './ui.jsx'
import './FilePicker.css'

export function FilePicker({ name, label, optional = false, onChange, onFilesChange, accept = '.pdf,.jpg,.jpeg,.png', hint = 'PDF, JPG o PNG · hasta 10 MB' }) {
  const input = useRef(null)
  const [file, setFile] = useState(null)

  function select(next) {
    setFile(next)
    onChange?.(next)
  }

  return <div className="file-picker">
    <div className="file-picker-label">{label}{optional && <span> (opcional)</span>}</div>
    <div className="file-picker-row" data-selected={Boolean(file)}>
      <label className="file-picker-control">
        <input ref={input} type="file" name={name} accept={accept} multiple={Boolean(onFilesChange)} aria-label={`${file ? 'Cambiar' : 'Seleccionar'} ${label.toLowerCase()}`} onChange={(event) => {
          if (onFilesChange) {
            onFilesChange(Array.from(event.target.files))
            event.target.value = ''
          } else select(event.target.files[0] ?? null)
        }} />
        <span className="file-picker-icon" aria-hidden="true">{file ? <FileCheck2 size={20} /> : <FileUp size={20} />}</span>
        <span className="file-picker-text"><strong title={file?.name}>{file?.name || (onFilesChange ? 'Seleccionar archivos' : 'Seleccionar archivo')}</strong><small>{file ? 'Pulsa para cambiar el archivo' : hint}</small></span>
      </label>
      {file && <Button variant="ghost" aria-label={`Quitar ${label.toLowerCase()} seleccionado`} onClick={() => {
        input.current.value = ''
        select(null)
        input.current.focus()
      }}><X size={17} aria-hidden="true" /></Button>}
    </div>
  </div>
}
