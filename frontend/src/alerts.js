let activeDialog

async function openAlert(options, isCurrent = () => true) {
  const { default: Swal } = await import('sweetalert2')
  while (activeDialog) await activeDialog
  if (!isCurrent() || (options.target && !options.target.open)) return { isConfirmed: false }
  const target = options.target ?? [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body
  const dialog = Swal.fire({
    confirmButtonText: 'Aceptar',
    confirmButtonColor: '#245cc6',
    customClass: { popup: 'buildings-alert' },
    heightAuto: false,
    keydownListenerCapture: true,
    ...options,
    target,
    toast: false,
    position: 'center',
  })
  activeDialog = dialog
  try {
    return await dialog
  } finally {
    if (activeDialog === dialog) activeDialog = undefined
  }
}

export function showAlert(options) {
  return openAlert(options)
}

export function showFeedback(text, { icon = 'success', target, isCurrent } = {}) {
  const titles = { success: 'Listo', error: 'Ocurrió un error', warning: 'Atención', info: 'Notificación' }
  return openAlert({ icon, title: titles[icon], text, target }, isCurrent)
}
