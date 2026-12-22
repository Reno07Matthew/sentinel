import { Router } from 'express'
import { authenticate } from '../../middleware/auth.js'
import { RequestError } from '../../middleware/errorHandler.js'
import { summary } from './dashboard.service.js'

export const dashboardRouter = Router()

dashboardRouter.get('/summary', authenticate, async (req, res) => {
  if (Object.keys(req.query).length) throw new RequestError(400, 'Dashboard does not accept filters')
  res.json({ success: true, data: await summary(req.user) })
})
