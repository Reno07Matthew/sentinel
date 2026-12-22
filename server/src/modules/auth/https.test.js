import { expect, test, vi } from 'vitest'
import { startSession, endSession } from '../../middleware/auth.js'

vi.mock('../../config/env.js', async importOriginal => {
  const { env } = await importOriginal()
  return { env: { ...env, APP_ORIGIN: 'https://sentinel.example' } }
})

test('HTTPS sets and clears the same secure host-only cookie', () => {
  const res = { cookie: vi.fn(), clearCookie: vi.fn() }
  const options = { path: '/', secure: true, httpOnly: true, sameSite: 'strict' }
  startSession(res, { id: 'test', role: 'ADMIN', sessionVersion: 0 })
  endSession(res)
  expect(res.cookie).toHaveBeenCalledWith('__Host-sentinel', expect.any(String), { ...options, maxAge: 1800000 })
  expect(res.clearCookie).toHaveBeenCalledWith('__Host-sentinel', options)
})
