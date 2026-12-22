import { useEffect, useState } from 'react'

async function fetchHealth() {
  const response = await fetch('/api/health', { signal: AbortSignal.timeout(6000) })
  const { success, data } = await response.json()
  const healthy = response.status === 200 && success === true && data?.mongodb === 'connected'
  const degraded = response.status === 503 && success === false && data?.mongodb === 'unavailable'

  if ((!healthy && !degraded) || data.backend !== 'running' ||
      data.application !== 'Sentinel' || typeof data.timestamp !== 'string' ||
      !Number.isFinite(Date.parse(data.timestamp))) {
    throw new Error('Unexpected health response')
  }
  return data
}

export default function App() {
  const [attempt, setAttempt] = useState(0)
  const [health, setHealth] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    fetchHealth()
      .catch(() => null)
      .then(result => {
        if (active) {
          setHealth(result)
          setLoading(false)
        }
      })
    return () => { active = false }
  }, [attempt])

  const connected = health?.mongodb === 'connected'
  const unknown = loading ? 'Checking…' : 'Unknown'
  let summary = 'Health check failed. Check that the API is running and try again.'
  if (health) summary = connected ? 'All systems operational' : 'API running, MongoDB unavailable'
  if (loading) summary = 'Checking services…'

  return (
    <main>
      <header>
        <svg width="26" height="30" viewBox="0 0 26 30" aria-hidden="true">
          <path fill="currentColor" d="M13 1 25 5v9q0 9-12 15Q1 23 1 14V5Z" />
          <path d="m7 14 4 4 8-9" fill="none" stroke="white" strokeWidth="2.5" />
        </svg>
        Sentinel
      </header>
      <h1>System status</h1>
      <section aria-label="Health check" aria-busy={loading}>
        <p role="status" className={loading ? '' : connected ? 'ok' : 'warning'}>{summary}</p>
        <dl>
          <div>
            <dt>Express API</dt>
            <dd>{loading ? unknown : health ? 'Running' : 'Unverified'}</dd>
          </div>
          <div>
            <dt>MongoDB</dt>
            <dd>{loading || !health ? unknown : connected ? 'Connected' : 'Unavailable'}</dd>
          </div>
        </dl>
        <footer>
          <span>{!loading && health &&
            <time dateTime={health.timestamp}>Checked {new Date(health.timestamp).toLocaleString()}</time>}
          </span>
          <button disabled={loading} onClick={() => {
            setLoading(true)
            setAttempt(attempt + 1)
          }}>
            {loading ? 'Checking…' : connected ? 'Refresh' : 'Try again'}
          </button>
        </footer>
      </section>
    </main>
  )
}
