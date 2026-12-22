import { useContext, useState } from 'react'
import { BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes } from 'react-router'
import { Auth, AuthProvider } from './Auth.jsx'
import Health from './Health.jsx'
import Users from './Users.jsx'
import { IncidentList, ReportIncident } from './incidents/Incidents.jsx'
import IncidentDetail from './incidents/IncidentDetail.jsx'
import './incidents/incidents.css'

function Header() {
  const { user, status, logout, logoutError } = useContext(Auth)
  return <>
    <header>
      <Link className="brand" to="/">
        <svg width="26" height="30" viewBox="0 0 26 30" aria-hidden="true">
          <path fill="currentColor" d="M13 1 25 5v9q0 9-12 15Q1 23 1 14V5Z" />
          <path d="m7 14 4 4 8-9" fill="none" stroke="white" strokeWidth="2.5" />
        </svg>
        Sentinel
      </Link>
      <nav aria-label="Main">
        {user && <NavLink to="/dashboard">Dashboard</NavLink>}
        {user && <NavLink to="/incidents">Incidents</NavLink>}
        {user?.role === 'ADMIN' && <NavLink to="/users">Users</NavLink>}
        <NavLink to="/health">System status</NavLink>
        {user ? <button disabled={status === 'leaving'} onClick={logout}>
          {status === 'leaving' ? 'Signing out…' : 'Sign out'}
        </button> : <NavLink to="/login">Sign in</NavLink>}
      </nav>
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
    <form onSubmit={submit}>
      <small>Security operations</small>
      <h1>Sign in to Sentinel</h1>
      <label>Email address<input type="email" name="email" autoComplete="username" required maxLength={254} /></label>
      <label>Password<input type="password" name="password" autoComplete="current-password" required maxLength={256} /></label>
      {error && <div role="alert">{error}</div>}
      <button disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
    </form>
  </main>
}

function Session() {
  const { status, retry } = useContext(Auth)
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

function Dashboard() {
  const { user } = useContext(Auth)
  return <main>
    <small>Security operations</small>
    <h1>Dashboard</h1>
    <section>
      <p>Signed in as {user.name}</p>
      <dl>
        <div><dt>Account</dt><dd>{user.email}</dd></div>
        <div><dt>Role</dt><dd>{user.role}</dd></div>
      </dl>
      <footer>
        <Link to="/incidents">View incidents</Link>
        <Link to="/health">Check system status</Link>
        {user.role === 'ADMIN' && <Link to="/users">View users</Link>}
      </footer>
    </section>
  </main>
}

export default function App() {
  return <BrowserRouter>
    <AuthProvider>
      <Header />
      <Routes>
        <Route path="/health" element={<Health />} />
        <Route element={<Session />}>
          <Route path="/login" element={<Login />} />
          <Route element={<Protected />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/incidents" element={<IncidentList />} />
            <Route path="/incidents/new" element={<ReportIncident />} />
            <Route path="/incidents/:id" element={<IncidentDetail />} />
            <Route path="/users" element={<Users />} />
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </AuthProvider>
  </BrowserRouter>
}
