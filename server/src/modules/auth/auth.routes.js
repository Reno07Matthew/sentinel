import { randomBytes } from 'node:crypto'
import argon2 from 'argon2'
import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { authenticate, startSession, confirmLogout, endSession } from '../../middleware/auth.js'
import { User, publicUser } from '../users/user.model.js'
import { reserveLogin } from './accountLimit.js'
import { credentials, hashPassword } from './credentials.js'

export const authRouter = Router()
const limited = { success: false, error: 'Too many attempts. Try again later.' }
const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  // Release the IP reservation on internal errors as well as successful logins.
  requestWasSuccessful: (_req, res) => res.statusCode < 400 || res.statusCode >= 500,
  message: limited,
})

// Unknown addresses still incur one password verification.
const dummyHash = await hashPassword(randomBytes(32))

authRouter.post('/login', loginLimit, async (req, res) => {
  const result = credentials.safeParse(req.body)
  if (!result.success) return res.status(400).json({ success: false, error: 'Invalid login input' })

  const { email, password } = result.data
  const finish = reserveLogin(email)
  if (!finish) return res.status(429).json(limited)

  let outcome
  try {
    const user = await User.findOne({ email }).select('+passwordHash')
    const valid = await argon2.verify(user?.passwordHash ?? dummyHash, password)
    if (!valid || !user?.active) {
      outcome = 'failure'
      return res.status(401).json({ success: false, error: 'Invalid email or password' })
    }
    startSession(res, user)
    outcome = 'success'
    res.json({ success: true, data: publicUser(user) })
  } finally {
    finish(outcome)
  }
})

authRouter.post('/logout', confirmLogout, (req, res) => {
  endSession(res)
  res.status(204).end()
})

authRouter.get('/me', authenticate, (req, res) => {
  res.json({ success: true, data: publicUser(req.user) })
})
