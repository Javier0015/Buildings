const mimeByExtension = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf' }
const extensionByMime = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' }

export function attachmentFilename(response, fallback) {
  const disposition = response.headers.get('content-disposition') ?? ''
  const filename = disposition.match(/(?:^|;)\s*filename\s*=\s*(?:"([\w.-]+)"|([\w.-]+)(?=\s*(?:;|$)))/i)
  if (filename) return filename[1] || filename[2]
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  const extension = extensionByMime[type]
  return extension ? `${fallback}.${extension}` : fallback
}

export function documentPreview(blob, filename, label) {
  const mimeFromName = mimeByExtension[filename.match(/\.([a-z]+)$/i)?.[1].toLowerCase()]
  const type = blob.type.split(';')[0].trim().toLowerCase()
  const mime = extensionByMime[type] ? type : (!type || type === 'application/octet-stream' ? mimeFromName : null)
  if (!mime || !blob.size) throw new Error('El archivo no se puede previsualizar. Usa PDF, JPG o PNG.')
  const downloadName = mimeFromName === mime ? filename : `${filename}.${extensionByMime[mime]}`
  return { blob: blob.slice(0, blob.size, mime), filename: downloadName, label, pdf: mime === 'application/pdf' }
}
