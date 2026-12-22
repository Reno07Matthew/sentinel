import { checkHealth } from './health.service.js'

export async function getHealth(req, res) {
  const data = await checkHealth()
  const success = data.mongodb === 'connected'
  res.set('Cache-Control', 'no-store').status(success ? 200 : 503).json({ success, data })
}
