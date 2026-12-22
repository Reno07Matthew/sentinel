import express from 'express'
import helmet from 'helmet'
import { healthRouter } from './modules/health/health.routes.js'
import { errorHandler } from './middleware/errorHandler.js'

export const app = express()

app.use(helmet())
app.use(express.json({ limit: '100kb' }))
app.use('/api/health', healthRouter)
app.use((req, res) => {
  res.status(404).json({ success: false, error: 'Route not found' })
})
app.use(errorHandler)
