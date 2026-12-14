import { useEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Download, List, X } from 'lucide-react'
import { showAlert } from './alerts.js'
import { FilePicker } from './FilePicker.jsx'
import { attachmentFilename } from './documentPreview.js'
import { Button, Card, DataTable, EmptyState, Field, Modal, Notice, PageHeader, SearchFilters, Skeleton, StatusBadge } from './ui.jsx'
import VisitCalendar from './VisitCalendar.jsx'
import { formatVisitDate } from './visitDates.js'
import './PaymentsAdministration.css'

const businessDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' })
const dateFormat = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeZone: 'UTC' })
const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' })
const methods = { efectivo: 'Efectivo', transferencia: 'Transferencia', deposito: 'Depósito' }
const paymentState = (payment, today) => payment.pagado ? 'Pagado' : payment.vencimiento && payment.vencimiento < today ? 'Vencido' : 'Pendiente'
const tones = { Pagado: 'success', Vencido: 'warning', Pendiente: 'info' }
const name = (payment) => payment.habitacion ? `${payment.nombre} · Hab. ${payment.habitacion}` : payment.nombre
const displayDate = (iso) => iso ? dateFormat.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`)) : '—'
const filterText = (text) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

function key(payment) { return `${payment.id_control}:${payment.id_habitacion ?? ''}` }

async function request(path, token, onSessionExpired, options) {
  const response = await fetch(`/api/pagos${path}`, { ...options, headers: { Authorization: `Bearer ${token}` } })
  if (response.status === 401) onSessionExpired()
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw Object.assign(new Error(data?.message || 'No se pudo completar la solicitud.'), { status: response.status })
  }
  return response
}

function PaymentCalendar({ month, payments, today, onSelect, onNavigate }) {
  const scheduled = payments.filter(({ vencimiento }) => vencimiento?.startsWith(month+'-'))
  const entries = scheduled.map((payment) => ({
    id: key(payment), date: payment.vencimiento, label: name(payment),
    tone: tones[paymentState(payment, today)],
    description: `${name(payment)}, ${displayDate(payment.vencimiento)}, ${paymentState(payment, today)}`,
    onClick: () => onSelect(payment),
  }))
  return <>
    <VisitCalendar anchor={month+'-01'} today={today} earliest="1900-01-01" latest="9999-12-01"
      label="Calendario de cobros" entries={entries} maxEntries={Infinity} onNavigate={onNavigate} />
    {scheduled.length !== payments.length && <p className="payment-note">Consulta la vista de lista para ver los pagos de este periodo sin fecha programada en el calendario.</p>}
  </>
}

function PaymentList({ payments, today, onSelect }) {
  return <DataTable label="Cobros del periodo">
    <thead><tr><th scope="col">Propiedad</th><th scope="col">Vencimiento</th><th scope="col">Renta mensual</th><th scope="col">Estado</th><th scope="col">Acción</th></tr></thead>
    <tbody>{payments.map((payment) => <tr key={key(payment)}>
      <td><strong>{name(payment)}</strong><span className="payment-note">{payment.direccion}</span></td>
      <td>{displayDate(payment.vencimiento)}</td><td>{payment.precio == null ? '—' : money.format(payment.precio)}</td>
      <td><StatusBadge tone={tones[paymentState(payment, today)]}>{paymentState(payment, today)}</StatusBadge></td>
      <td><Button onClick={() => onSelect(payment)}>{payment.pagado ? 'Ver pago' : 'Registrar pago'}</Button></td>
    </tr>)}</tbody>
  </DataTable>
}

export default function PaymentsAdministration({ session, onSessionExpired }) {
  const today = businessDate.format(new Date())
  const [month, setMonth] = useState(() => today.slice(0, 7))
  const [view, setView] = useState(() => window.matchMedia('(max-width: 720px)').matches ? 'list' : 'calendar')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [result, setResult] = useState(null)
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState(null)
  const [busy, setBusy] = useState(false)
  const dialog = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    const [anio, mes] = month.split('-')
    request(`?mes=${mes}&anio=${anio}`, session.token, onSessionExpired, { signal: controller.signal })
      .then((response) => response.json())
      .then(({ pagos }) => { if (!controller.signal.aborted) setResult({ month, payments: pagos }) })
      .catch((error) => { if (!controller.signal.aborted) setResult({ month, error: error.message }) })
    return () => controller.abort()
  }, [session.token, onSessionExpired, month, revision])

  useEffect(() => { if (selected && !dialog.current.open) dialog.current.showModal() }, [selected])

  function changeMonth(step) {
    const [year, number] = month.split('-').map(Number)
    const next = new Date(Date.UTC(year, number - 1 + step, 1)).toISOString().slice(0, 7)
    if (next >= '1900-01' && next <= '9999-12') setMonth(next)
  }

  function open(payment) { setSelected(payment) }
  function close() { dialog.current.close(); setSelected(null) }
  function refresh() { setResult(null); setRevision((value) => value + 1) }

  function alertError(title, error) {
    const target = dialog.current
    if (error.status === 401 || !target?.open) return
    void showAlert({ icon: 'error', title, text: error.message, target })
  }

  async function save(event) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const payload = new FormData()
    const [anio, mes] = month.split('-').map(Number)
    payload.append('pago', JSON.stringify({ id_control: selected.id_control, id_habitacion: selected.id_habitacion, mes, anio, tipo_pago: form.get('tipo_pago') }))
    const receipt = form.get('comprobante')
    if (receipt?.size) payload.append('comprobante', receipt)
    setBusy(true)
    try {
      await request('', session.token, onSessionExpired, { method: 'POST', body: payload })
      close()
      refresh()
      void showAlert({ icon: 'success', title: 'Pago registrado', text: 'El cobro se marcó como pagado.' })
    } catch (error) {
      alertError('No se pudo registrar el pago', error)
    } finally {
      setBusy(false)
    }
  }

  async function download() {
    try {
      const response = await request(`/${selected.id_pago}/comprobante`, session.token, onSessionExpired)
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = attachmentFilename(response, 'comprobante')
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (error) {
      alertError('No se pudo descargar el comprobante', error)
    }
  }

  const live = result?.month === month ? result : null
  const payments = live?.payments ?? []
  const term = filterText(search.trim())
  const visible = payments.filter((payment) => (!filter || filter === paymentState(payment, today)) &&
    filterText(`${name(payment)} ${payment.direccion ?? ''}`).includes(term))
  const paid = payments.filter(({ pagado }) => pagado).length
  const overdue = payments.filter((payment) => paymentState(payment, today) === 'Vencido').length

  return <>
    <PageHeader id="payments-administration-title" title="Administrar pagos" description="Consulta el calendario de cobros y registra los pagos de tus propiedades." />
    {live?.payments && <dl className="payment-metrics">
      {[['Cobros del periodo', payments.length], ['Pagados', paid], ['Pendientes', payments.length - paid], ['Vencidos', overdue]].map(([label, count]) =>
        <Card as="div" className="payment-metric" key={label}><dt>{label}</dt><dd>{count}</dd></Card>)}
    </dl>}
    <Card className="payment-panel">
      <div className="payment-toolbar">
        <div className="payment-period">{view === 'list' && <Button variant="ghost" aria-label="Mes anterior" disabled={month === '1900-01'} onClick={() => changeMonth(-1)}><ChevronLeft size={19} aria-hidden="true" /></Button>}
          <Field label="Periodo"><input type="month" min="1900-01" max="9999-12" value={month} onChange={(event) => {
            const value = event.target.value
            if (/^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value >= '1900-01' && value <= '9999-12') setMonth(value)
          }} /></Field>
          {view === 'list' && <Button variant="ghost" aria-label="Mes siguiente" disabled={month === '9999-12'} onClick={() => changeMonth(1)}><ChevronRight size={19} aria-hidden="true" /></Button>}
          <Button onClick={() => setMonth(today.slice(0, 7))}>Hoy</Button>
        </div>
        <div className="payment-views" aria-label="Vista de cobros">
          <Button variant="ghost" aria-pressed={view === 'calendar'} onClick={() => setView('calendar')}><CalendarDays size={17} aria-hidden="true" /> Calendario</Button>
          <Button variant="ghost" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={17} aria-hidden="true" /> Lista</Button>
        </div>
      </div>
      <SearchFilters value={search} onChange={setSearch} label="Buscar propiedad o habitación">
        <Field label="Estado"><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="">Todos</option>{Object.keys(tones).map((state) => <option key={state}>{state}</option>)}</select></Field>
      </SearchFilters>
      {!live && <div role="status" aria-label="Cargando pagos"><Skeleton className="payment-loading" /></div>}
      {live?.error && <div className="payment-error"><Notice>{live.error}</Notice><Button onClick={refresh}>Reintentar</Button></div>}
      {live?.payments && view === 'calendar' && <PaymentCalendar month={month} payments={visible} today={today} onSelect={open} onNavigate={(date) => setMonth(date.slice(0, 7))} />}
      {live?.payments && view === 'list' && visible.length > 0 && <PaymentList payments={visible} today={today} onSelect={open} />}
      {live?.payments && !visible.length && <EmptyState title={payments.length ? 'Sin coincidencias' : 'Sin cobros en este periodo'} />}
    </Card>
    <Modal ref={dialog} className="payment-dialog" aria-labelledby="payment-dialog-title" onCancel={(event) => { event.preventDefault(); if (!busy) close() }}>
      {selected && <>
        <header className="payment-dialog-header"><h2 id="payment-dialog-title">{selected.pagado ? 'Detalle del pago' : 'Registrar pago'}</h2><Button variant="ghost" aria-label="Cerrar" disabled={busy} onClick={close}><X size={19} aria-hidden="true" /></Button></header>
        <dl className="payment-detail">
          <div><dt>Propiedad</dt><dd>{name(selected)}</dd></div>
          <div><dt>Periodo</dt><dd>{formatVisitDate(month+'-01', { month: 'long', year: 'numeric' })}</dd></div>
          <div><dt>Renta mensual</dt><dd>{selected.precio == null ? '—' : money.format(selected.precio)}</dd></div>
          <div><dt>Estado</dt><dd><StatusBadge tone={tones[paymentState(selected, today)]}>{paymentState(selected, today)}</StatusBadge></dd></div>
          {selected.pagado && <><div><dt>Método</dt><dd>{methods[selected.tipo_pago] ?? '—'}</dd></div><div><dt>Fecha de pago</dt><dd>{displayDate(selected.fecha_pago)}</dd></div></>}
        </dl>
        {selected.pagado ? <>
          <div className="ui-actions"><Button onClick={close}>Cerrar</Button>{selected.comprobante && <Button variant="primary" onClick={download}><Download size={17} aria-hidden="true" /> Descargar comprobante</Button>}</div>
        </> : <form onSubmit={save} aria-busy={busy}>
          <fieldset className="payment-form" disabled={busy}>
            <Field label="Método de pago"><select name="tipo_pago" defaultValue="" required><option value="" disabled>Selecciona el método</option>{Object.entries(methods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
            <FilePicker name="comprobante" label="Comprobante" optional />
          </fieldset>
          <div className="ui-actions"><Button onClick={close} disabled={busy}>Cancelar</Button><Button variant="primary" type="submit" busy={busy}>{busy ? 'Guardando…' : 'Registrar pago'}</Button></div>
        </form>}
      </>}
    </Modal>
  </>
}
