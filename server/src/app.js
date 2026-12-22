import { dashboardRouter } from './modules/dashboard/dashboard.routes.js'
import { auditRouter } from './modules/audit/audit.routes.js'
import { incidentRouter } from './modules/incidents/incident.routes.js'
import { csrf } from './middleware/auth.js'
import { authRouter } from './modules/auth/auth.routes.js'
import { userRouter } from './modules/users/user.routes.js'
import express from 'express'
import helmet from 'helmet'
import { healthRouter } from './modules/health/health.routes.js'
import { errorHandler } from './middleware/errorHandler.js'

export const app = express()

app.use(helmet())
app.use(express.json({ limit: '100kb' }))
app.use('/api', csrf, (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})
app.use('/api/auth', authRouter)
app.use('/api/users', userRouter)
app.use('/api/incidents', incidentRouter)
app.use('/api/dashboard', dashboardRouter)
app.use('/api/audit-logs', auditRouter)
app.use('/api/health', healthRouter)
app.use((req, res) => {
  res.status(404).json({ success: false, error: 'Route not found' })
})
app.use(errorHandler)
