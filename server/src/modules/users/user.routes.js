import { Router } from 'express'
import { authenticate, requireRole } from '../../middleware/auth.js'
import { User, publicUser } from './user.model.js'

export const userRouter = Router()

userRouter.get('/', authenticate, requireRole('ADMIN'), async (req, res) => {
  const users = await User.find().sort({ email: 1 })
  res.json({ success: true, data: users.map(publicUser) })
})
