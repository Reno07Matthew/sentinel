import { spawnSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import request from 'supertest'
import { app } from '../../app.js'
import { env } from '../../config/env.js'
import { User, changeAccountSecurity } from '../users/user.model.js'
import { hashPassword } from './credentials.js'

const headers = { Origin: 'http://127.0.0.1:5173', 'X-Sentinel': '1' }
const password = randomBytes(24).toString('hex')
const email = randomUUID() + '@example.com'
const admin = new User({ name: 'Test Admin', email, role: 'ADMIN' })
const analyst = new User({ name: 'Test Analyst', email: 'a' + email, role: 'ANALYST' })
const legacy = new User({ name: 'Legacy', email: 'legacy' + email, role: 'ADMIN' })
const login = (body = { email, password }, client = request(app)) =>
  client.post('/api/auth/login').set(headers).send(body)

beforeAll(async () => {
  if (env.NODE_ENV !== 'test' || env.MONGODB_URI !== 'mongodb://127.0.0.1:27017/sentinel_test') {
    throw new Error('Refusing non-test database')
  }
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 3000 })
  await User.init()
  for (const user of [admin, analyst, legacy]) {
    user.passwordHash = await hashPassword(password)
    await user.save()
  }
  await User.updateOne({ _id: legacy.id }, { $unset: { sessionVersion: 1 } })
})

afterAll(async () => {
  try {
    if (mongoose.connection.name === 'sentinel_test' && mongoose.connection.readyState === 1) {
      await User.deleteMany({ _id: { $in: [admin._id, analyst._id, legacy._id] } })
    }
  } finally {
    await mongoose.disconnect()
  }
})

test('normalized login, 30-minute cookie, session restoration and admin list omit hashes', async () => {
  const client = request.agent(app)
  const result = await login({ email: ' ' + email.toUpperCase() + ' ', password }, client).expect(200)
  const cookie = result.headers['set-cookie'][0]
  expect(cookie).toMatch(/^sentinel=/)
  for (const value of ['HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=1800']) expect(cookie).toContain(value)
  expect(cookie).not.toContain('Secure')
  const token = cookie.split(';')[0].split('=')[1]
  const claims = jwt.verify(token, Buffer.from(env.JWT_SECRET, 'hex'), { algorithms: ['HS256'] })
  expect(claims.exp - claims.iat).toBe(1800)
  expect(claims.sub).toBe(admin.id)
  expect(claims.role).toBe('ADMIN')
  expect(claims.sessionVersion).toBe(0)
  const me = await client.get('/api/auth/me').expect(200)
  expect(me.body.data).toEqual({ id: admin.id, name: admin.name, email, role: 'ADMIN', active: true })
  expect(result.body).toEqual(me.body)
  const list = await client.get('/api/users').expect(200)
  expect(list.body.data).toContainEqual(me.body.data)
  for (const response of [result, me, list]) {
    expect(response.text).not.toMatch(/passwordHash|argon2id/)
    expect(response.headers['cache-control']).toBe('no-store')
  }
})

test('wrong password and unknown email return identical generic failures', async () => {
  const wrong = await login({ email, password: 'wrong' }).expect(401)
  const missing = await login({ email: 'missing' + email, password }).expect(401)
  expect(wrong.body).toEqual({ success: false, error: 'Invalid email or password' })
  expect(missing.body).toEqual(wrong.body)
  expect(wrong.headers['set-cookie']).toBeUndefined()
})

test('rejects invalid input and extra fields', async () => {
  await login({ email: { $ne: null }, password }).expect(400)
  await login({ email, password, role: 'ADMIN' }).expect(400)
})

test('missing and invalid JWTs cannot access protected resources', async () => {
  await request(app).get('/api/users').expect(401)
  await request(app).get('/api/auth/me').expect(401)
  await request(app).get('/api/auth/me').set('Cookie', 'sentinel=bad').expect(401)
})

test.each([['HS256', -1], ['HS384', 1800]])('rejects algorithm %s with lifetime %i', async (algorithm, expiresIn) => {
  const token = jwt.sign({ sub: admin.id, role: admin.role, sessionVersion: 0 }, Buffer.from(env.JWT_SECRET, 'hex'), { algorithm, expiresIn })
  await request(app).get('/api/auth/me').set('Cookie', 'sentinel=' + token).expect(401)
})

test.each([
  ['incorrect key', {}, randomBytes(32)],
  ['missing expiration', { exp: undefined }],
  ['invalid identifier', { sub: 'invalid' }],
  ['missing role', { role: undefined }],
  ['missing session version', { sessionVersion: undefined }],
  ['legacy token', { role: undefined, sessionVersion: undefined }],
  ['incorrect role', { role: 'ANALYST' }],
  ['incorrect session version', { sessionVersion: 1 }],
])('rejects JWT with %s', async (_, overrides, key = Buffer.from(env.JWT_SECRET, 'hex')) => {
  const payload = {
    sub: admin.id, role: admin.role, sessionVersion: 0,
    exp: Math.floor(Date.now() / 1000) + 1800, ...overrides,
  }
  for (const field of Object.keys(payload)) {
    if (payload[field] === undefined) delete payload[field]
  }
  const token = jwt.sign(payload, key, { algorithm: 'HS256' })
  await request(app).get('/api/auth/me').set('Cookie', 'sentinel=' + token).expect(401)
})

test('analyst denied and both elevation and demotion require fresh login', async () => {
  const original = request.agent(app)
  const promoted = request.agent(app)
  const body = { email: analyst.email, password }
  await login(body, original).expect(200)
  await original.get('/api/users').expect(403)
  await changeAccountSecurity(analyst.id, { role: 'ADMIN' })
  await original.get('/api/users').expect(401)
  await login(body, promoted).expect(200)
  await promoted.get('/api/users').expect(200)
  await changeAccountSecurity(analyst.id, { role: 'ANALYST' })
  await promoted.get('/api/users').expect(401)
  await original.get('/api/auth/me').expect(401)
  await login(body, promoted).expect(200)
  await promoted.get('/api/users').expect(403)
})

test('deactivation and reactivation cannot revive a session', async () => {
  const client = request.agent(app)
  const body = { email: analyst.email, password }
  await login(body, client).expect(200)
  await changeAccountSecurity(analyst.id, { active: false })
  await client.get('/api/auth/me').expect(401)
  await client.get('/api/users').expect(401)
  await login(body).expect(401, { success: false, error: 'Invalid email or password' })
  await changeAccountSecurity(analyst.id, { active: true })
  await client.get('/api/auth/me').expect(401)
  await login(body, client).expect(200)
  await client.get('/api/auth/me').expect(200)
})

test('legacy account can sign in, change password and invalidate cookies before deletion', async () => {
  const client = request.agent(app)
  await login({ email: legacy.email, password }, client).expect(200)
  await client.get('/api/auth/me').expect(200)
  const replacement = randomUUID()
  await changeAccountSecurity(legacy.id, { passwordHash: await hashPassword(replacement) })
  await client.get('/api/auth/me').expect(401)
  await login({ email: legacy.email, password: replacement }, client).expect(200)
  await client.get('/api/auth/me').expect(200)
  await User.deleteOne({ _id: legacy.id })
  await client.get('/api/auth/me').expect(401)
})

test('partial seed rejects reuse of the stored password even with a different supplied password', async () => {
  const missing = 'seed' + email
  const run = proposed => spawnSync(process.execPath, ['src/modules/users/seed.js'], {
    env: {
      NODE_ENV: 'test', ADMIN_EMAIL: email, ADMIN_PASSWORD: randomUUID(),
      ANALYST_EMAIL: missing, ANALYST_PASSWORD: proposed,
    },
  })
  try {
    expect(run(password).status).toBe(1)
    expect(await User.exists({ email: missing })).toBeNull()
    expect(run(randomUUID()).status).toBe(0)
    expect(await User.exists({ email: missing })).toBeTruthy()
    expect((await User.findById(admin.id).select('+passwordHash')).passwordHash).toBe(admin.passwordHash)
  } finally {
    await User.deleteOne({ email: missing })
  }
})

test.each(['login', 'logout'])('CSRF protection on %s', async action => {
  const post = () => request(app).post('/api/auth/' + action).send({ email, password })
  await post().set('Origin', headers.Origin).expect(403)
  await post().set('X-Sentinel', '1').expect(403)
  await post().set(headers).set('X-Sentinel', '0').expect(403)
  await post().set(headers).set('Origin', 'https://foreign.example').expect(403)
})

test('logout clears the browser cookie', async () => {
  const client = request.agent(app)
  await login(undefined, client).expect(200)
  const result = await client.post('/api/auth/logout').set(headers).set('X-Expected-User', admin.id).expect(204)
  expect(result.headers['set-cookie'][0]).toMatch(/^sentinel=;.*Expires=.*1970.*HttpOnly.*SameSite=Strict/)
  await client.get('/api/auth/me').expect(401)
})

test('stale logout leaves the current account signed in', async () => {
  const client = request.agent(app)
  await login(undefined, client).expect(200)
  await client.post('/api/auth/logout').set(headers).set('X-Expected-User', analyst.id).expect(409)
  await client.get('/api/auth/me').expect(200)
})

test('temporary database failures release the IP and account login budgets', async () => {
  const lookup = vi.spyOn(User, 'findOne').mockImplementation(() => { throw new Error('Unavailable') })
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    for (let i = 0; i < 11; i++) await login().expect(500)
  } finally {
    lookup.mockRestore()
    log.mockRestore()
  }
  await login().expect(200)
})
