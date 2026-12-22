import { createContext, useEffect, useState } from 'react'

export const Auth = createContext(null)

export async function api(path, body, method = 'POST') {
  const options = body && {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Sentinel': '1' },
    body: JSON.stringify(body),
  }
  const response = await fetch('/api/' + path, { ...options, signal: AbortSignal.timeout(12000) })
  if (response.status === 204) return
  if (!response.ok) {
    const result = await response.json().catch(() => null)
    throw new Error(result?.error || 'Request failed', { cause: response.status })
  }
  const result = await response.json()
  if (!result.success || !result.data) throw new Error('Unexpected response')
  return result.data
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('loading')
  const [logoutError, setLogoutError] = useState(false)

  useEffect(() => {
    if (status !== 'loading') return
    api('auth/me').then(data => {
      setUser(data)
      setStatus('ready')
    }).catch(error => {
      setUser(null)
      setStatus(error.cause === 401 ? 'ready' : 'error')
    })
  }, [status])

  async function login(credentials) {
    setUser(await api('auth/login', credentials))
    setLogoutError(false)
  }

  async function logout() {
    setStatus('leaving')
    setLogoutError(false)
    try {
      await api('auth/logout', {})
      setUser(null)
    } catch {
      setLogoutError(true)
    } finally {
      setStatus('ready')
    }
  }

  return <Auth.Provider value={{
    user, status, login, logout, logoutError,
    retry: () => setStatus('loading'), expire: () => setUser(null),
  }}>{children}</Auth.Provider>
}
