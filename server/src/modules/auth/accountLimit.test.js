import { randomUUID } from 'node:crypto'
import { afterEach, expect, test, vi } from 'vitest'
import request from 'supertest'
import { app } from '../../app.js'
import { User } from '../users/user.model.js'
import { reserveLogin } from './accountLimit.js'
import { hashPassword } from './credentials.js'

// Exercise the email budget independently of Supertest's shared loopback IP.
vi.mock('express-rate-limit', () => ({ rateLimit: () => (req, res, next) => next() }))

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test.each([true, false])('normalized email throttling before lookup, existing user = %s', async exists => {
  const password = randomUUID()
  const email = randomUUID() + '@example.com'
  const user = exists ? new User({ email, role: 'ADMIN', passwordHash: await hashPassword(password) }) : null
  const find = vi.spyOn(User, 'findOne').mockReturnValue({ select: async () => user })
  const login = (address, value) => request(app).post('/api/auth/login')
    .set({ Origin: 'http://127.0.0.1:5173', 'X-Sentinel': '1' }).send({ email: address, password: value })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  for (let i = 0; i < 5; i++) {
    await login(i % 2 ? email : ' ' + email.toUpperCase() + ' ', 'incorrect').expect(401)
  }
  await login(email, password).expect(429)
  expect(find).toHaveBeenCalledTimes(5)
  vi.advanceTimersByTime(15 * 60 * 1000)
  await login(email, password).expect(exists ? 200 : 401)
  vi.advanceTimersByTime(15 * 60 * 1000)
})

test('parallel reservations count immediately and success clears failures without losing pending work', () => {
  const email = randomUUID()
  const pending = Array.from({ length: 5 }, () => reserveLogin(email))
  expect(reserveLogin(email)).toBeNull()
  pending[0]('failure')
  expect(reserveLogin(email)).toBeNull()
  pending[1]('success')
  const a = reserveLogin(email)
  const b = reserveLogin(email)
  expect(reserveLogin(email)).toBeNull()
  for (const finish of [...pending.slice(2), a, b]) finish('success')
})

test('capacity is bounded and successful attempts release slots', () => {
  const slots = Array.from({ length: 10_000 }, (_, i) => reserveLogin(String(i)))
  expect(reserveLogin('overflow')).toBeNull()
  for (const finish of slots) finish('success')
  reserveLogin('overflow')('success')
})

test('expired reservations cannot affect a new window', () => {
  vi.useFakeTimers()
  const old = reserveLogin('first')
  vi.advanceTimersByTime(15 * 60 * 1000)
  const current = reserveLogin('first')
  old('success')
  expect(vi.getTimerCount()).toBe(1)
  current('success')
  expect(vi.getTimerCount()).toBe(0)
})
