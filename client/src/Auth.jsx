import { createContext, useCallback, useEffect, useRef, useState } from 'react'

export const Auth = createContext(null)

export async function api(path, body, method = 'POST', headers) {
  const options = body && {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Sentinel': '1', ...headers },
    body: JSON.stringify(body),
  }
  const response = await fetch('/api/' + path, { ...options, signal: AbortSignal.timeout(12000) })
  if (response.status === 204) return
  if (!response.ok) {
    const result = await response.json().catch(() => null)
    const error = new Error(result?.error || 'Request failed', { cause: response.status })
    error.code = result?.code
    throw error
  }
  const result = await response.json()
  if (!result.success || !result.data) throw new Error('Unexpected response')
  return result.data
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('loading')
  const [logoutError, setLogoutError] = useState(false)

  const channel = useRef(null)
  const session = useRef(0)
  const expire = useCallback(() => {
    session.current++
    setUser(null)
    setLogoutError(false)
    setStatus('changed')
  }, [])

  useEffect(() => {
    if (!window.BroadcastChannel) return
    channel.current = new BroadcastChannel('sentinel-session')
    return () => channel.current.close()
  }, [])

  useEffect(() => {
    if (status !== 'loading' && status !== 'ready') return
    let generation = 0
    async function check() {
      const attempt = ++generation
      let current = null
      try {
        current = await api('auth/me')
      } catch (error) {
        if (error.cause !== 401) {
          if (attempt === generation && status === 'loading') setStatus('error')
          return
        }
      }
      if (attempt !== generation) return
      if (status === 'loading') {
        setUser(current)
        setStatus('ready')
      } else if (current?.id !== user?.id || current?.role !== user?.role) {
        expire()
      }
    }
    function visible() {
      if (!document.hidden) check()
    }
    if (status === 'loading') check()
    const bus = channel.current
    bus?.addEventListener('message', check)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', visible)
    return () => {
      generation++
      bus?.removeEventListener('message', check)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [status, user, expire])

  async function login(credentials) {
    const account = await api('auth/login', credentials)
    session.current++
    setUser(account)
    setStatus('ready')
    setLogoutError(false)
    channel.current?.postMessage('changed')
  }

  // Capture the rendered account, even if another tab replaces the cookie before fetch.
  const renderedSession = session.current
  async function mutate(path, body, method, headers) {
    try {
      if (renderedSession !== session.current) throw new Error('Session changed')
      const data = await api(path, body, method, { ...headers, 'X-Expected-User': user.id })
      if (renderedSession !== session.current) throw new Error('Session changed')
      return data
    } catch (error) {
      if (renderedSession === session.current && (error.code === 'SESSION_CHANGED' || error.cause === 401)) expire()
      throw error
    }
  }

  async function logout() {
    setStatus('leaving')
    setLogoutError(false)
    try {
      await mutate('auth/logout', {})
      session.current++
      setUser(null)
      setStatus('ready')
      channel.current?.postMessage('changed')
    } catch {
      if (renderedSession !== session.current) return
      setLogoutError(true)
      setStatus('ready')
    }
  }

  return <Auth.Provider value={{
    user, status, login, logout, logoutError, mutate, expire,
    retry: () => setStatus('loading'),
  }}>{children}</Auth.Provider>
}
