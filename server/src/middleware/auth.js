import { parseCookie } from 'cookie'
import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import { User } from '../modules/users/user.model.js'

const key = Buffer.from(env.JWT_SECRET, 'hex')
const algorithm = 'HS256'
const lifetime = 30 * 60
const cookie = { httpOnly: true, sameSite: 'strict', secure: env.APP_ORIGIN.startsWith('https:'), path: '/' }
const cookieName = cookie.secure ? '__Host-sentinel' : 'sentinel'

export function startSession(res, user) {
  const token = jwt.sign({
    sub: user.id,
    role: user.role,
    sessionVersion: user.sessionVersion,
  }, key, { algorithm, expiresIn: lifetime })
  res.cookie(cookieName, token, { ...cookie, maxAge: lifetime * 1000 })
}

function identityConflict(res) {
  return res.status(409).json({ success: false, code: 'SESSION_CHANGED', error: 'Session changed. Reopen the form.' })
}

export function confirmLogout(req, res, next) {
  // Expired cookies can still be cleared without a database lookup.
  const claims = sessionClaims(req)
  if (claims && req.get('X-Expected-User') !== claims.sub) return identityConflict(res)
  next()
}

export function endSession(res) {
  res.clearCookie(cookieName, cookie)
}

export function csrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
  if (req.get('Origin') !== env.APP_ORIGIN || req.get('X-Sentinel') !== '1') {
    return res.status(403).json({ success: false, error: 'Request origin or header rejected' })
  }
  next()
}

function sessionClaims(req) {
  const token = parseCookie(req.headers.cookie ?? '')[cookieName]
  if (!token) return null

  let claims
  try {
    claims = jwt.verify(token, key, { algorithms: [algorithm], maxAge: lifetime })
  } catch {
    return null
  }
  if (!Number.isInteger(claims.exp) || !Number.isSafeInteger(claims.sessionVersion) ||
      claims.sessionVersion < 0 || !['ADMIN', 'ANALYST'].includes(claims.role) ||
      typeof claims.sub !== 'string' ||
      !/^[a-f\d]{24}$/i.test(claims.sub)) return null
  return claims
}

export async function authenticate(req, res, next) {
  const unauthorized = () => res.status(401).json({ success: false, error: 'Sign in required' })
  const claims = sessionClaims(req)
  if (!claims) return unauthorized()
  req.user = await User.findById(claims.sub)
  if (!req.user?.active || req.user.role !== claims.role ||
      req.user.sessionVersion !== claims.sessionVersion) return unauthorized()
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-Expected-User') !== req.user.id) {
    return identityConflict(res)
  }
  next()
}

export function requireRole(role) {
  return (req, res, next) => {
    if (req.user.role !== role) return res.status(403).json({ success: false, error: 'Access denied' })
    next()
  }
}
