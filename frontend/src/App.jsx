import { useCallback, useEffect, useState } from 'react'
import AppLayout from './AppLayout.jsx'
import { Brand, Button, Notice, Skeleton } from './ui.jsx'
import './App.css'

const tokenKey = 'buildings.accessToken'
const expiredMessage = 'Tu sesión venció o ya no está disponible. Vuelve a iniciar sesión.'

function readToken() {
  try { return sessionStorage.getItem(tokenKey) } catch { return null }
}

function storeToken(token) {
  try {
    if (token) sessionStorage.setItem(tokenKey, token)
    else sessionStorage.removeItem(tokenKey)
  } catch {
    // Login can still use an in-memory session if the browser blocks storage.
  }
}

async function request(path, options) {
  const response = await fetch(`/api/auth/${path}`, options)
  const data = await response.json().catch(() => null)

  if (!response.ok && response.status < 500) {
    throw Object.assign(new Error(data?.message || 'No se pudo iniciar sesión.'), { status: response.status })
  }
  if (!response.ok || !data) {
    throw new Error('No se pudo conectar con la API. Comprueba que el backend esté iniciado.')
  }
  return data
}

async function getSession(token, signal) {
  const { usuario } = await request('me', { headers: { Authorization: `Bearer ${token}` }, signal, cache: 'no-store' })
  return { usuario, token }
}

export default function App() {
  const [session, setSession] = useState(null)
  const [visible, setVisible] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [restore, setRestore] = useState(() => readToken() ? 'checking' : 'done')

  useEffect(() => {
    if (restore !== 'checking') return
    const token = readToken()
    if (!token) {
      setRestore('done')
      return
    }
    const controller = new AbortController()

    getSession(token, controller.signal).then((session) => {
      if (controller.signal.aborted) return
      setSession(session)
      setError('')
      setRestore('done')
    }).catch((error) => {
      if (controller.signal.aborted) return
      if (error.status === 401 || error.status === 403) {
        storeToken(null)
        setError(expiredMessage)
        setRestore('done')
      } else {
        setRestore('failed')
      }
    })

    return () => controller.abort()
  }, [restore])

  const logout = useCallback(() => {
    storeToken(null)
    setSession(null)
    setError('')
  }, [])

  const expireSession = useCallback(() => {
    storeToken(null)
    setSession(null)
    setError(expiredMessage)
  }, [])

  async function handleLogin(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError('')

    try {
      const { token } = await request('login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(form)),
      })
      const nextSession = await getSession(token)
      storeToken(token)
      setSession(nextSession)
      setVisible(false)
    } catch (error) {
      setError(error instanceof TypeError ? 'No se pudo conectar con la API.' : error.message)
    } finally {
      setPending(false)
    }
  }

  if (session) return <AppLayout session={session} onLogout={logout} onSessionExpired={expireSession} />

  if (restore !== 'done') return (
    <main className="session-gate">
      <section className="session-gate-content" aria-label="Validación de sesión">
        <Brand />
        {restore === 'checking' ? (
          <div role="status" className="session-gate-status">
            <Skeleton />
            <span>Validando sesión…</span>
          </div>
        ) : (
          <>
            <Notice>No se pudo verificar tu sesión. Comprueba que el backend esté iniciado.</Notice>
            <div className="session-gate-actions">
              <Button variant="primary" onClick={() => setRestore('checking')}>Reintentar</Button>
              <Button variant="ghost" onClick={() => { logout(); setRestore('done') }}>Volver al login</Button>
            </div>
          </>
        )}
      </section>
    </main>
  )

  return (
    <main className="login">
      <div className="login-orbit login-orbit--left" aria-hidden="true" />
      <div className="login-orbit login-orbit--right" aria-hidden="true" />
      <section className="login-panel" aria-labelledby="title">
        <div className="login-brand">
          <div className="login-mark" aria-hidden="true"><div className="login-shield">
            <span className="login-tower login-tower--left" /><span className="login-tower login-tower--center" /><span className="login-tower login-tower--right" />
          </div></div>
          <span>Buildings</span>
        </div>
        <h1 id="title">Iniciar sesión</h1>
        <form className="login-form" onSubmit={handleLogin} aria-busy={pending}>
          <fieldset disabled={pending}>
            <label htmlFor="login-user">Usuario</label>
            <input id="login-user" name="usuario" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
            <label htmlFor="login-password">Contraseña</label>
            <div className="login-password">
              <input id="login-password" name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required />
              <button type="button" onClick={() => setVisible(!visible)}>{visible ? 'Ocultar' : 'Mostrar'}</button>
            </div>
            {error && <Notice>{error}</Notice>}
            <button className="login-submit" type="submit">{pending ? 'Verificando…' : 'Iniciar sesión'} {!pending && <span aria-hidden="true">→</span>}</button>
          </fieldset>
        </form>
      </section>
    </main>
  )
}
