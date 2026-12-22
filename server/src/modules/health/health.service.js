import { isDatabaseHealthy } from '../../config/database.js'

export async function checkHealth() {
  const connected = await isDatabaseHealthy()
  return {
    application: 'Sentinel',
    backend: 'running',
    mongodb: connected ? 'connected' : 'unavailable',
    timestamp: new Date().toISOString(),
  }
}
