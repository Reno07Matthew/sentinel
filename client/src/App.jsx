import { useContext, useState } from 'react'
import { BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes } from 'react-router'
import { Auth, AuthProvider } from './Auth.jsx'
import Icon from './Icon.jsx'
import Health from './Health.jsx'
import Users from './Users.jsx'
import { IncidentList, ReportIncident } from './incidents/Incidents.jsx'
import IncidentDetail from './incidents/IncidentDetail.jsx'
import Dashboard from './reporting/Dashboard.jsx'
import AuditLogs from './reporting/AuditLogs.jsx'
import './incidents/incidents.css'
import './reporting/reporting.css'

function ThemeSwitch() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark')
  function toggle() {
    const theme = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = theme
    setDark(!dark)
    try {
      localStorage.setItem('sentinel-theme', theme)
    } catch {
      // Private browsing may allow only an in-memory preference.
    }
  }
  const action = dark ? 'Switch to light mode' : 'Switch to dark mode'
  return <button type="button" className="theme" onClick={toggle} aria-label={action} title={action}>
    <Icon name={dark ? 'sun' : 'moon'} />
  </button>
}

function Header() {
  const { user, status, logout, logoutError } = useContext(Auth)
  const admin = user?.role === 'ADMIN'
  return <>
    <a className="skip" href="#content">Skip to content</a>
    <header className={user ? 'rail' : 'public'}>
      <Link className="brand" to="/">
        <svg width="30" height="34" viewBox="0 0 26 30" aria-hidden="true">
          <path fill="#4687ff" d="M13 1 25 5v9q0 9-12 15Q1 23 1 14V5Z" />
          <path d="m7 14 4 4 8-9" fill="none" stroke="white" strokeWidth="2.5" />
        </svg>
        Sentinel
      </Link>
      <ThemeSwitch />
      <nav aria-label="Main">
        {user && <>
          <span>Workspace</span>
          <NavLink to="/dashboard"><Icon name="dashboard" />Dashboard</NavLink>
          <NavLink to="/incidents"><Icon name="incidents" />Incidents</NavLink>
        </>}
        {admin && <>
          <span>Administration</span>
          <NavLink to="/audit-logs"><Icon name="audit" />Audit log</NavLink>
          <NavLink to="/users"><Icon name="users" />Users</NavLink>
        </>}
        <NavLink to="/health"><Icon name="pulse" />System status</NavLink>
        {!user && <NavLink to="/login">Sign in</NavLink>}
      </nav>
      {user && <div className="identity">
        <div className="avatar" aria-hidden="true">{user.name.slice(0, 1).toUpperCase()}</div>
        <div><b>{user.name}</b><span>{user.role}</span></div>
        <button disabled={status === 'leaving'} onClick={logout} title="Sign out">
          <Icon name="logout" /><span>{status === 'leaving' ? 'Signing out…' : 'Sign out'}</span>
        </button>
      </div>}
    </header>
    {logoutError && <div role="alert">Sign out failed. Check your connection and try again.</div>}
  </>
}

function Login() {
  const { login, user } = useContext(Auth)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  if (user) return <Navigate to="/dashboard" replace />

  async function submit(event) {
    event.preventDefault()
    setError('')
    setPending(true)
    try {
      await login(Object.fromEntries(new FormData(event.currentTarget)))
    } catch (failure) {
      const messages = {
        400: 'Check your email address and password.',
        401: 'Invalid email or password.',
        429: 'Too many attempts. Try again in 15 minutes.',
      }
      setError(messages[failure.cause] ?? 'Unable to sign in. Check your connection and try again.')
    } finally {
      setPending(false)
    }
  }

  return <main className="login">
    <div className="login-art" aria-hidden="true">
      <svg viewBox="-180 -180 360 360">
        {Array.from({ length: 18 }, (_, i) =>
          <path key={i} transform={'scale(' + (1 + i * .17) + ')'} opacity={1 - i / 19}
            d="M0 -76 65 -54V-4Q65 45 0 78Q-65 45-65-4V-54Z" />)}
        <path className="seal" d="M0 -76 65 -54V-4Q65 45 0 78Q-65 45-65-4V-54Z" />
        <path className="tick" d="M-27 -6 -7 14 30 -26" />
      </svg>
    </div>
    <form onSubmit={submit}>
      <small>Security operations</small>
      <h1>Sign in to Sentinel</h1>
      <label>Email address<input type="email" name="email" autoComplete="username" required maxLength={254} /></label>
      <label>Password<input type="password" name="password" autoComplete="current-password" required maxLength={256} /></label>
      {error && <div role="alert">{error}</div>}
      <button disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}<Icon name="arrow" /></button>
    </form>
  </main>
}

function Session() {
  const { status, retry } = useContext(Auth)
  if (status === 'changed') return <main>
    <h1 role="alert">Session changed</h1>
    <div>Check the current account and review saved changes before reopening any forms.</div>
    <a className="primary" href="/">Review current session</a>
  </main>
  if (status === 'loading') return <main role="status">Checking session…</main>
  if (status === 'error') return <main>
    <h1>Unable to check your session</h1>
    <button onClick={retry}>Try again</button>
  </main>
  return <Outlet />
}

function Protected() {
  const { user } = useContext(Auth)
  return user ? <Outlet /> : <Navigate to="/login" replace />
}

export default function App() {
  return <BrowserRouter>
    <AuthProvider>
      <Header />
      <div id="content" tabIndex={-1}>
        <Routes>
          <Route path="/health" element={<Health />} />
          <Route element={<Session />}>
            <Route path="/login" element={<Login />} />
            <Route element={<Protected />}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/incidents" element={<IncidentList />} />
              <Route path="/incidents/new" element={<ReportIncident />} />
              <Route path="/incidents/:id" element={<IncidentDetail />} />
              <Route path="/audit-logs" element={<AuditLogs />} />
              <Route path="/users" element={<Users />} />
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Route>
        </Routes>
      </div>
    </AuthProvider>
  </BrowserRouter>
}
