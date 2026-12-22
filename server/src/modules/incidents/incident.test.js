import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, test } from 'vitest'
import mongoose from 'mongoose'
import request from 'supertest'
import { app } from '../../app.js'
import { env } from '../../config/env.js'
import { User } from '../users/user.model.js'
import { hashPassword } from '../auth/credentials.js'
import { Incident, statuses } from './incident.model.js'
import { transitionType } from './incident.service.js'

const prefix = randomUUID()
const headers = { Origin: env.APP_ORIGIN, 'X-Sentinel': '1' }
const base = '/api/incidents'
const fields = {
  title: prefix + ' Mail alert', affectedAsset: 'mail.example.com',
  description: 'Unexpected password reset message', category: 'PHISHING', severity: 'HIGH',
}
const accounts = ['ADMIN', 'ANALYST', 'ANALYST', 'ANALYST'].map((role, index) =>
  new User({ name: 'Fixture ' + index, email: index + prefix + '@example.com', role, active: index !== 3 }))
const [admin, analyst, other] = accounts.map(() => request.agent(app))

beforeAll(async () => {
  if (env.NODE_ENV !== 'test' || env.MONGODB_URI !== 'mongodb://127.0.0.1:27017/sentinel_test') {
    throw new Error('Refusing non-test database')
  }
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 3000 })
  await Incident.init()
  const password = randomUUID()
  const passwordHash = await hashPassword(password)
  for (const user of accounts) {
    user.passwordHash = passwordHash
    await user.save()
  }
  for (const [i, client] of [admin, analyst, other].entries()) {
    await client.post('/api/auth/login').set(headers).send({ email: accounts[i].email, password }).expect(200)
  }
})

afterAll(async () => {
  try {
    if (mongoose.connection.name === 'sentinel_test' && mongoose.connection.readyState === 1) {
      const ids = { $in: accounts.map(user => user._id) }
      await Incident.deleteMany({ reportedBy: ids })
      await User.deleteMany({ _id: ids })
    }
  } finally {
    await mongoose.disconnect()
  }
})

const post = (client, data) => client.post(base).set(headers).send(data)
const create = async (client = admin, data = fields) => (await post(client, data).expect(201)).body.data
const path = item => base + '/' + item._id
const patch = (client, item, endpoint, data) => client.patch(path(item) + endpoint)
  .set(headers).send({ version: item.version, ...data })
const assign = (item, index = 1, client = admin) =>
  patch(client, item, '/assign', { assignedAnalyst: accounts[index].id })
const move = (client, item, status, extra) => patch(client, item, '/status', { status, ...extra })
const history = async (client, item) => (await client.get(path(item) + '/timeline').expect(200)).body.data

test('workflow allows only adjacent forward transitions and admin reopening', () => {
  for (const from of statuses) for (const to of statuses) {
    const valid = statuses.indexOf(to) === statuses.indexOf(from) + 1 ||
      (['RESOLVED', 'CLOSED'].includes(from) && to === 'INVESTIGATING')
    const check = () => transitionType(from, to, 'ADMIN')
    if (valid) expect(check).not.toThrow()
    else expect(check).toThrow('Invalid status transition')
  }
})

test('report sets identity, initial state and creation event', async () => {
  const item = await create(analyst)
  expect(item).toMatchObject({
    ...fields, reportedBy: { _id: accounts[1].id }, assignedAnalyst: null, status: 'REPORTED',
    version: 0, resolution: null, resolvedAt: null,
  })
  expect(item.timeline).toBeUndefined()
  expect(await history(analyst, item)).toEqual([expect.objectContaining({
    actor: accounts[1].id, type: 'CREATED', timestamp: expect.any(String),
  })])
})

test('required fields, enums and server-controlled values are strict', async () => {
  for (const input of [{ title: ' ' }, { description: '' }, { affectedAsset: undefined },
    { severity: 'urgent' }, { category: 'spam' }, { status: 'CLOSED' }, { reportedBy: accounts[2].id },
    { assignedAnalyst: accounts[1].id }, { timeline: [] }, { title: { $ne: '' } }]) {
    await post(analyst, { ...fields, ...input }).expect(400)
  }
  const item = await create()
  for (const change of [{ status: 'CLOSED' }, { actor: accounts[1].id }, { $set: fields }, { version: undefined }]) {
    await patch(admin, item, '', change).expect(400)
  }
  await move(admin, item, 'UNKNOWN').expect(400)
})

test('all methods require authentication and every mutation checks CSRF', async () => {
  const item = await create()
  for (const url of [base, path(item), path(item) + '/timeline']) await request(app).get(url).expect(401)
  for (const suffix of [null, '', '/assign', '/status']) {
    const mutate = client => suffix === null ? client.post(base) : client.patch(path(item) + suffix)
    await mutate(request(app)).set(headers).send({}).expect(401)
    await mutate(admin).set('Origin', headers.Origin).send({}).expect(403)
    await mutate(admin).set(headers).set('Origin', 'https://foreign.example').send({}).expect(403)
  }
})

test('unrelated incidents are hidden across endpoints, visible reporters cannot mutate', async () => {
  const item = await create(other)
  await analyst.get(path(item)).expect(404)
  await analyst.get(path(item) + '/timeline').expect(404)
  for (const suffix of ['', '/assign', '/status']) {
    await patch(analyst, item, suffix, {}).expect(404)
    await patch(other, item, suffix, {}).expect(403)
  }
  await admin.get(path(item)).expect(200)
  await admin.get(base + '/bad-id').expect(404)
  await admin.get(base + '/' + new mongoose.Types.ObjectId()).expect(404)
})

test('assignment requires active analyst, reassignment removes previous access', async () => {
  let item = await create()
  for (const index of [0, 3]) await assign(item, index).expect(400)
  for (const assignedAnalyst of ['bad', new mongoose.Types.ObjectId().toString()]) {
    await patch(admin, item, '/assign', { assignedAnalyst }).expect(400)
  }
  item = (await assign(item).expect(200)).body.data
  await assign(item, 2, analyst).expect(403)
  await analyst.get(path(item)).expect(200)
  item = (await assign(item, 2).expect(200)).body.data
  await analyst.get(path(item)).expect(404)
  await analyst.get(path(item) + '/timeline').expect(404)
  await patch(analyst, item, '', { title: 'Hidden' }).expect(404)
  expect((await history(other, item)).map(e => e.type)).toEqual(['CREATED', 'ASSIGNED', 'REASSIGNED'])
})

test('triage checks the current active assignment', async () => {
  let item = await create()
  await move(admin, item, 'TRIAGED').expect(409)
  item = (await assign(item, 2).expect(200)).body.data
  await User.updateOne({ _id: accounts[2]._id }, { active: false })
  try {
    await move(admin, item, 'TRIAGED').expect(409)
  } finally {
    await User.updateOne({ _id: accounts[2]._id }, { active: true })
  }
})

test('full lifecycle preserves remediation and reason across reopening', async () => {
  let item = (await assign(await create()).expect(200)).body.data
  await move(analyst, item, 'CONTAINED').expect(409)
  for (const status of ['TRIAGED', 'INVESTIGATING', 'CONTAINED']) {
    item = (await move(analyst, item, status).expect(200)).body.data
  }
  for (const resolution of [undefined, 'done', '............', 'Fixed .........']) {
    await move(analyst, item, 'RESOLVED', { resolution }).expect(400)
  }
  const resolution = 'Revoked sessions and rotated credentials.'
  item = (await move(analyst, item, 'RESOLVED', { resolution }).expect(200)).body.data
  expect(item.resolvedAt).toBeTruthy()
  expect(item.resolution).toBe(resolution)
  await move(analyst, item, 'CLOSED').expect(403)
  await move(analyst, item, 'INVESTIGATING', { reason: 'New alert' }).expect(403)
  await move(admin, item, 'INVESTIGATING').expect(400)
  item = (await move(admin, item, 'CLOSED').expect(200)).body.data
  await move(analyst, item, 'INVESTIGATING', { reason: 'New alert' }).expect(403)
  item = (await move(admin, item, 'INVESTIGATING', { reason: 'New alert' }).expect(200)).body.data
  expect(item).toMatchObject({ status: 'INVESTIGATING', resolvedAt: null, resolution: null })
  const events = await history(analyst, item)
  expect(events.map(e => e.type)).toEqual(['CREATED', 'ASSIGNED', 'STATUS_CHANGED', 'STATUS_CHANGED',
    'STATUS_CHANGED', 'RESOLVED', 'CLOSED', 'REOPENED'])
  expect(events[5].detail).toContain(resolution)
  expect(events[5].actor).toBe(accounts[1].id)
  expect(events[7].detail).toContain('New alert')
})

test('search, filters and pagination count only visible matches and treat regex literally', async () => {
  const search = randomUUID() + '.*'
  const data = { ...fields, title: search }
  await create(other, data)
  await create(analyst, data)
  await assign(await create(admin, data)).expect(200)
  await create(analyst, { ...data, title: search.slice(0, -2) })
  const filters = { search, status: 'REPORTED', severity: 'HIGH', category: 'PHISHING', limit: 1 }
  const list = async (client, query) => (await client.get(base).query(query).expect(200)).body.data
  const first = await list(analyst, filters)
  expect(first.total).toBe(2)
  expect(first.items).toHaveLength(1)
  expect((await list(analyst, { ...filters, page: 2 })).items[0]._id).not.toBe(first.items[0]._id)
  expect((await list(admin, filters)).total).toBe(3)
  for (const change of [{ severity: 'LOW' }, { status: 'CLOSED' }, { category: 'OTHER' }]) {
    expect((await list(admin, { ...filters, ...change })).total).toBe(0)
  }
  for (const bad of ['page=0', 'limit=51', 'status[$ne]=X', 'search=%00', 'search=a&search=b', 'reportedBy=x', 'severity=no']) {
    await admin.get(base + '?' + bad).expect(400)
  }
})

test('concurrent edits commit one version and one set of matching events', async () => {
  const item = (await assign(await create()).expect(200)).body.data
  const results = await Promise.all(['LOW', 'CRITICAL'].map(severity =>
    patch(analyst, item, '', { severity, title: 'Changed ' + severity })))
  expect(results.map(r => r.status).sort()).toEqual([200, 409])
  await move(admin, item, 'TRIAGED').expect(409)
  const saved = (await analyst.get(path(item)).expect(200)).body.data
  expect(saved.version).toBe(item.version + 1)
  expect(saved.title).toBe('Changed ' + saved.severity)
  const events = await history(analyst, item)
  expect(events.map(e => e.type)).toEqual(['CREATED', 'ASSIGNED', 'UPDATED', 'SEVERITY_CHANGED'])
  expect(events.at(-1).detail).toContain(saved.severity)
})

test('asset search transfers the match and count to the new assignee only', async () => {
  const search = randomUUID()
  const report = await create(admin, { ...fields, affectedAsset: search })
  const assigned = (await assign(report).expect(200)).body.data
  const list = async client => (await client.get(base).query({ search, limit: 1 }).expect(200)).body.data
  expect((await list(analyst)).items.map(row => row._id)).toEqual([report._id])
  const item = (await assign(assigned, 2).expect(200)).body.data
  expect(await list(analyst)).toMatchObject({ items: [], total: 0 })
  await move(analyst, item, 'TRIAGED').expect(404)
  expect(await list(other)).toMatchObject({ total: 1, items: [{ _id: report._id }] })
})

test('a reporter assigned away retains read access but cannot change the incident', async () => {
  const item = (await assign(await create(analyst), 2).expect(200)).body.data
  await analyst.get(path(item)).expect(200)
  await patch(analyst, item, '', { title: 'Unauthorized edit' }).expect(403)
  await move(analyst, item, 'TRIAGED').expect(403)
  expect((await history(analyst, item)).map(e => e.type)).toEqual(['CREATED', 'ASSIGNED'])
})

test('assignment and status reject forged actors without consuming a version or adding events', async () => {
  const item = await create()
  await patch(admin, item, '/assign', { assignedAnalyst: accounts[1].id, actor: accounts[2].id }).expect(400)
  const assigned = (await assign(item).expect(200)).body.data
  await move(analyst, assigned, 'TRIAGED', { actorName: accounts[0].name }).expect(400)
  await move(analyst, assigned, 'TRIAGED').expect(200)
  expect(await history(admin, item)).toMatchObject([
    { type: 'CREATED', actor: accounts[0].id },
    { type: 'ASSIGNED', actor: accounts[0].id, actorName: accounts[0].name },
    { type: 'STATUS_CHANGED', actor: accounts[1].id, actorName: accounts[1].name },
  ])
})

test('reopening directly from resolved preserves both remediations through closure', async () => {
  let item = (await assign(await create()).expect(200)).body.data
  const advance = async (client, status, details) => {
    item = (await move(client, item, status, details).expect(200)).body.data
  }
  for (const status of ['TRIAGED', 'INVESTIGATING', 'CONTAINED']) await advance(analyst, status)
  const first = 'Disabled compromised account'
  const second = 'Revoked remaining sessions'
  await advance(analyst, 'RESOLVED', { resolution: first })
  await advance(admin, 'INVESTIGATING', { reason: 'Session still active' })
  expect(item).toMatchObject({ resolution: null, resolvedAt: null })
  await advance(analyst, 'CONTAINED')
  await advance(analyst, 'RESOLVED', { resolution: second })
  const resolvedAt = item.resolvedAt
  await advance(admin, 'CLOSED')
  expect(item).toMatchObject({ resolution: second, resolvedAt })
  const resolutions = (await history(admin, item)).filter(e => e.type === 'RESOLVED')
  expect(resolutions.map(e => e.detail)).toEqual([expect.stringContaining(first), expect.stringContaining(second)])
})

test('reassignment racing triage commits only the winning change and its actor', async () => {
  const item = (await assign(await create()).expect(200)).body.data
  const [reassign, triage] = await Promise.all([assign(item, 2), move(analyst, item, 'TRIAGED')])
  const reassigned = reassign.status === 200
  // Triage can see the new visibility scope before lookup, or lose at save time.
  if (reassigned) expect([404, 409]).toContain(triage.status)
  else expect([reassign.status, triage.status]).toEqual([409, 200])

  const saved = (await admin.get(path(item)).expect(200)).body.data
  expect(saved).toMatchObject({
    version: item.version + 1,
    status: reassigned ? 'REPORTED' : 'TRIAGED',
    assignedAnalyst: { _id: accounts[reassigned ? 2 : 1].id },
  })
  const events = await history(admin, item)
  expect(events).toHaveLength(3)
  expect(events.at(-1)).toMatchObject(reassigned
    ? { type: 'REASSIGNED', actor: accounts[0].id }
    : { type: 'STATUS_CHANGED', actor: accounts[1].id })
})

test('search and pagination enforce inclusive upper bounds and reject fractional pages', async () => {
  const search = randomUUID().padEnd(100, 'x')
  const item = await create(analyst, { ...fields, description: search })
  const query = { search, limit: 50 }
  const first = await analyst.get(base).query(query).expect(200)
  expect(first.body.data).toMatchObject({ items: [{ _id: item._id }], total: 1, limit: 50 })
  const last = await analyst.get(base).query({ ...query, page: 10000 }).expect(200)
  expect(last.body.data).toMatchObject({ items: [], total: 1, page: 10000 })
  for (const invalid of [{ search: search + 'x' }, { search: ' ' }, { page: 10001 }, { page: 1.5 }]) {
    await analyst.get(base).query(invalid).expect(400)
  }
})
