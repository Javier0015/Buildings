import { createElement, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, CalendarCog, Building2, ChevronDown, ChevronRight, ClipboardList, CreditCard, House, LayoutDashboard, LogOut, Menu, MessageCircle, PanelLeftClose, PanelLeftOpen, Store, X } from 'lucide-react'
import Dashboard from './Dashboard.jsx'
import PropertyManagement from './PropertyManagement.jsx'
import PropertyAdministration from './PropertyAdministration.jsx'
import PaymentsAdministration from './PaymentsAdministration.jsx'
import WhatsAppSetup from './WhatsAppSetup.jsx'
import WhatsAppAssistant from './WhatsAppAssistant.jsx'
import VisitNotifications from './VisitNotifications.jsx'
import { showFeedback } from './alerts.js'
import { requestWhatsApp } from './whatsappListing.js'
import { useWhatsAppChanges } from './useWhatsAppChanges.js'
import { Brand, Button, Skeleton } from './ui.jsx'
import './AppLayout.css'

const VisitAgenda = lazy(() => import('./VisitAgenda.jsx'))
const VisitAgendaSettings = lazy(() => import('./VisitAgendaSettings.jsx'))

const groups = [
  { label: 'General', sections: [{ key: 'inicio', label: 'Inicio', icon: LayoutDashboard, titleId: 'dashboard-title', view: Dashboard }] },
  { label: 'Portafolio', sections: [
    { key: 'gestion', label: 'Gestión de propiedades', icon: ClipboardList, titleId: 'management-title', view: PropertyManagement },
    { key: 'administrar-casas', label: 'Administrar casas', icon: House, titleId: 'administration-title', view: PropertyAdministration, type: 'casa' },
    { key: 'administrar-edificios', label: 'Administrar edificios', icon: Building2, titleId: 'administration-title', view: PropertyAdministration, type: 'edificio' },
    { key: 'administrar-locales', label: 'Administrar locales', icon: Store, titleId: 'administration-title', view: PropertyAdministration, type: 'local' },
  ] },
  { label: 'Cobranza', sections: [{ key: 'administrar-pagos', label: 'Administrar pagos', icon: CreditCard, titleId: 'payments-administration-title', view: PaymentsAdministration }] },
  { label: 'Atención a clientes', admin: true, sections: [
    { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle, titleId: 'whatsapp-setup-title', view: WhatsAppSetup },
    { key: 'asistente-whatsapp', label: 'Asistente de WhatsApp', icon: ClipboardList, titleId: 'whatsapp-assistant-title', view: WhatsAppAssistant },
    { key: 'agenda-visitas', label: 'Agenda de visitas', icon: CalendarDays, titleId: 'visit-agenda-title', view: VisitAgenda },
    { key: 'configuracion-agenda', label: 'Configuración de agenda', icon: CalendarCog, titleId: 'agenda-settings-title', view: VisitAgendaSettings },
  ] },
]
const visibleGroups = (isAdmin) => groups.filter((group) => !group.admin || isAdmin)

function currentSection(isAdmin) {
  const sections = visibleGroups(isAdmin).flatMap((group) => group.sections)
  const key = window.location.hash.slice(1)
  const current = key === 'administracion' ? 'administrar-casas' : key
  return sections.find((section) => section.key === current) ?? sections[0]
}

function Sidebar({ active, isAdmin, waiting, collapsed = false, onToggle, onNavigate, onClose }) {
  return <aside className="workspace-sidebar">
    <div className="workspace-sidebar-top">
      <a className="workspace-brand" href="#inicio" onClick={onNavigate} aria-label="Buildings, inicio"><Brand /></a>
      {onClose && <Button variant="ghost" className="workspace-nav-close" onClick={onClose} aria-label="Cerrar navegación"><X size={20} aria-hidden="true" /></Button>}
    </div>
    <nav className="workspace-nav" aria-label="Navegación principal">
      {visibleGroups(isAdmin).map((group) => <div className="workspace-nav-group" key={group.label}>
        <p>{group.label}</p>
        {group.sections.map(({ key, label, icon }) => <a key={key} href={`#${key}`} aria-current={active === key ? 'page' : undefined} aria-label={key === 'asistente-whatsapp' && waiting ? label+' ('+waiting+' en espera)' : label} title={collapsed ? label : undefined} onClick={onNavigate}>
          {createElement(icon, { size: 19, strokeWidth: 1.75, 'aria-hidden': true })}<span>{label}</span>{key === 'asistente-whatsapp' && waiting > 0 && <b className="workspace-wa-count">{waiting}</b>}
        </a>)}
      </div>)}
    </nav>
    {onToggle && <div className="workspace-sidebar-bottom">
      <button type="button" className="workspace-collapse" onClick={onToggle} aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'} aria-expanded={!collapsed} aria-controls="workspace-desktop-nav" title={collapsed ? 'Expandir menú' : 'Contraer menú'}>
        {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}<span>Contraer menú</span>
      </button>
    </div>}
  </aside>
}

function AccountMenu({ user, onLogout }) {
  const menu = useRef(null)
  const trigger = useRef(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const outside = (event) => { if (!menu.current?.contains(event.target)) setOpen(false) }
    const escape = (event) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return <div className="workspace-account" ref={menu} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
    <button type="button" ref={trigger} className="workspace-account-trigger" aria-expanded={open} aria-controls="workspace-account-panel" onClick={() => setOpen(!open)}>
      <span className="workspace-avatar" aria-hidden="true">{user.usuario.slice(0, 1).toUpperCase()}</span><span className="workspace-user">{user.usuario}</span><ChevronDown size={15} aria-hidden="true" />
    </button>
    <div className="workspace-popover" id="workspace-account-panel" hidden={!open}>
      <Button variant="ghost" onClick={onLogout}><LogOut size={17} aria-hidden="true" /> Cerrar sesión</Button>
    </div>
  </div>
}

export default function AppLayout({ session, onLogout, onSessionExpired }) {
  const isAdmin = session.usuario.tipo_usuario?.trim().toLowerCase() === 'admin'
  const [section, setSection] = useState(() => currentSection(isAdmin))
  const [collapsed, setCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const drawer = useRef(null)
  const [waiting, setWaiting] = useState(0)
  const [whatsappRevision, setWhatsAppRevision] = useState(0)
  const onWhatsAppChange = useCallback((event) => {
    setWhatsAppRevision((value) => value + 1)
    if (event === 'asesor') void showFeedback('Hay una nueva solicitud de asesor en WhatsApp.', { icon: 'info' })
  }, [])
  useWhatsAppChanges(session.token,isAdmin,onWhatsAppChange)

  useEffect(() => {
    if (!isAdmin) return
    const controller = new AbortController()
    requestWhatsApp('conversaciones?estado=espera',session,onSessionExpired,{signal:controller.signal})
      .then((data) => { if (!controller.signal.aborted) setWaiting(data.contadores.espera ?? 0) })
      .catch(() => {})
    return () => controller.abort()
  },[isAdmin,session,onSessionExpired,whatsappRevision])

  useEffect(() => {
    function followHash() {
      setSection(currentSection(isAdmin))
      drawer.current?.close()
      window.scrollTo(0, 0)
    }
    const desktop = window.matchMedia('(min-width: 801px)')
    const closeOnDesktop = (event) => { if (event.matches) drawer.current?.close() }
    window.addEventListener('hashchange', followHash)
    desktop.addEventListener('change', closeOnDesktop)
    return () => {
      window.removeEventListener('hashchange', followHash)
      desktop.removeEventListener('change', closeOnDesktop)
    }
  }, [isAdmin])

  const closeDrawer = () => drawer.current.close()

  return <div className="workspace" data-collapsed={collapsed}>
    <div className="workspace-sidebar-desktop" id="workspace-desktop-nav"><Sidebar waiting={waiting} active={section.key} isAdmin={isAdmin} collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} /></div>
    <header className="workspace-header">
      <div className="workspace-header-start">
        <Button variant="ghost" className="workspace-menu-button" aria-label="Abrir menú" aria-expanded={drawerOpen} aria-controls="workspace-mobile-nav" aria-haspopup="dialog" onClick={() => {
          drawer.current.showModal()
          setDrawerOpen(true)
        }}><Menu size={21} aria-hidden="true" /></Button>
        <nav className="workspace-breadcrumb" aria-label="Ubicación">
          {section.key === 'inicio' ? <span aria-current="page">Inicio</span> : <><a href="#inicio">Inicio</a><ChevronRight size={14} aria-hidden="true" /><span aria-current="page">{section.label}</span></>}
        </nav>
      </div>
      <div className="workspace-header-actions">
        {isAdmin&&<VisitNotifications session={session} onSessionExpired={onSessionExpired} revision={whatsappRevision}
          onVisitSaved={()=>onWhatsAppChange('visita')}/>}
        <AccountMenu user={session.usuario} onLogout={onLogout} />
      </div>
    </header>
    <dialog ref={drawer} className="workspace-drawer" id="workspace-mobile-nav" aria-label="Menú de navegación" onClose={() => setDrawerOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) closeDrawer() }}>
      <Sidebar waiting={waiting} active={section.key} isAdmin={isAdmin} onClose={closeDrawer} onNavigate={closeDrawer} />
    </dialog>
    <main className="workspace-main" aria-labelledby={section.titleId}>
      <div className="workspace-view" key={section.key}>
        <Suspense fallback={<Skeleton />}>
          {createElement(section.view, { session, token: session.token, onSessionExpired, type: section.type, whatsappRevision })}
        </Suspense>
      </div>
    </main>
  </div>
}
