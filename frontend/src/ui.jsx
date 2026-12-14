import { createElement, useEffect, useRef } from 'react'
import { Building2, Inbox, LoaderCircle, Search } from 'lucide-react'
import { showFeedback } from './alerts.js'
import './ui.css'

export function Brand() {
  return <span className="ui-brand"><span className="ui-brand-icon"><Building2 size={22} strokeWidth={1.65} aria-hidden="true" /></span><span>Buildings</span></span>
}

export function Button({ children, className = '', variant = 'secondary', busy = false, disabled, type = 'button', ...props }) {
  return <button {...props} type={type} disabled={disabled || busy} className={`ui-button ui-button--${variant} ${className}`}>{busy && <LoaderCircle className="ui-spinner" size={17} aria-hidden="true" />}{children}</button>
}

export function Card({ as = 'section', className = '', ...props }) {
  return createElement(as, { ...props, className: `ui-card ${className}` })
}

export function PageHeader({ title, description, id, actions }) {
  return <header className="ui-page-header"><div><h1 id={id} tabIndex={-1}>{title}</h1>{description && <p>{description}</p>}</div>{actions}</header>
}

export function Field({ label, children, className = '', htmlFor, ...props }) {
  if (htmlFor) return <div className={`ui-field ${className}`} {...props}><label htmlFor={htmlFor}>{label}</label>{children}</div>
  return <label className={`ui-field ${className}`} {...props}><span>{label}</span>{children}</label>
}

export function FormSection({ title, icon, className = '', children }) {
  return <fieldset className={`ui-form-section ${className}`}><legend>{icon}{title}</legend>{children}</fieldset>
}

export function DataTable({ label, children }) {
  return <div className="ui-table-scroll"><table className="ui-table" aria-label={label}>{children}</table></div>
}

export function SearchFilters({ value, onChange, label, children }) {
  return <div className="ui-filters"><label className="ui-search"><Search size={17} aria-hidden="true" /><input className="ui-input" type="search" aria-label={label} placeholder={label} value={value} onChange={(event) => onChange(event.target.value)} /></label>{children}</div>
}

export function Modal({ ref, className = '', ...props }) {
  return <dialog ref={ref} className={`ui-modal ${className}`} {...props} />
}

export function StatusBadge({ tone = 'neutral', children }) {
  return <span className={`ui-status ui-status--${tone}`}>{children}</span>
}

export function Notice({ children, icon = 'error' }) {
  const notice = useRef(null)
  useEffect(() => {
    let current = true
    const target = notice.current.closest('dialog[open]') ?? undefined
    void showFeedback(children, { icon, target, isCurrent: () => current })
    return () => { current = false }
  }, [children, icon])

  return <p className="ui-notice" ref={notice}>{children}</p>
}

export function Skeleton({ className = '' }) {
  return <div className={`ui-skeleton ${className}`} aria-hidden="true" />
}

export function EmptyState({ title, description }) {
  return <div className="ui-empty"><span><Inbox size={21} aria-hidden="true" /></span><strong>{title}</strong>{description && <p>{description}</p>}</div>
}
