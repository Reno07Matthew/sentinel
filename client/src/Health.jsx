import Icon from './Icon.jsx'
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

export default function Health() {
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
    <main className="health">
      <small>Infrastructure</small>
      <h1>System status</h1>
      <section aria-label="Health check" aria-busy={loading}>
        <p role="status" className={loading ? '' : connected ? 'ok' : 'warning'}><Icon name={loading ? 'pulse' : connected ? 'check' : 'incidents'} />{summary}</p>
        <dl>
          <div>
            <dt><Icon name="pulse" />Express API</dt>
            <dd>{loading ? unknown : health ? 'Running' : 'Unverified'}</dd>
          </div>
          <div>
            <dt><Icon name="database" />MongoDB</dt>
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
            <Icon name="refresh" />{loading ? 'Checking…' : connected ? 'Refresh' : 'Try again'}
          </button>
        </footer>
      </section>
    </main>
  )
}
