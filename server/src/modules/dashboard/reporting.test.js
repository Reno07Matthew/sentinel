import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { app } from '../../app.js'
import { env } from '../../config/env.js'
import { hashPassword } from '../auth/credentials.js'
import { User } from '../users/user.model.js'
import { Incident, categories, severities, statuses } from '../incidents/incident.model.js'
import { summary } from './dashboard.service.js'

const dashboard = '/api/dashboard/summary'
const audit = '/api/audit-logs'
const accounts = ['ADMIN', 'ANALYST', 'ANALYST'].map(role => new User({
  name: 'Test ' + role, role, email: randomUUID() + '@example.org',
}))
const [admin, analyst, empty] = accounts.map(() => request.agent(app))
const [owner, investigator] = accounts
const day = 86400000
const today = Date.parse(new Date().toISOString().slice(0, 10))
const hidden = randomUUID()
const secret = randomUUID()
const documents = [...statuses, 'INVESTIGATING'].map((status, i) => ({
  title: i === 6 ? hidden : 'Visible ' + i,
  description: secret, affectedAsset: secret,
  category: i === 6 ? 'MALWARE' : 'PHISHING',
  severity: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'CRITICAL', 'LOW', 'CRITICAL'][i],
  status,
  reportedBy: i < 4 ? investigator._id : owner._id,
  assignedAnalyst: i >= 3 && i < 6 ? investigator._id : null,
  createdAt: new Date(today + [-6 * day - 1, -6 * day, -day - 1, -1, 0, 1, day - 1][i]),
  timeline: [],
}))
const event = (type, timestamp) => ({
  actor: investigator._id, actorName: investigator.name, timestamp: new Date(timestamp), type, detail: secret,
})
documents[0].timeline = [
  event('CREATED', '2024-02-28T23:59:59.999Z'),
  event('EVIDENCE_ADDED', '2024-02-29T00:00:00Z'),
  event('INVESTIGATION_NOTE_ADDED', '2024-02-29T23:59:59.999Z'),
  event('UPDATED', '2024-02-29T23:59:59.999Z'),
  event('RESOLVED', '2024-03-01T00:00:00Z'),
]
documents[0].notes = [{ author: investigator._id, authorName: investigator.name, content: secret }]
documents[0].evidence = [{ author: investigator._id, authorName: investigator.name, type: 'OTHER', title: secret, value: secret }]

beforeAll(async () => {
  if (env.NODE_ENV !== 'test' || env.MONGODB_URI !== 'mongodb://127.0.0.1:27017/sentinel_test') {
    throw new Error('Refusing non-test database')
  }
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 3000 })
  const password = randomUUID()
  const passwordHash = await hashPassword(password)
  for (const [index, user] of accounts.entries()) {
    user.passwordHash = passwordHash
    await user.save()
    await [admin, analyst, empty][index].post('/api/auth/login')
      .set({ Origin: env.APP_ORIGIN, 'X-Sentinel': '1' }).send({ email: user.email, password }).expect(200)
  }
  await Incident.insertMany(documents)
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

test('both reads require authentication and only administrators can access the audit view', async () => {
  await request(app).get(dashboard).expect(401)
  await request(app).get(audit).expect(401)
  await analyst.get(audit).expect(403)
  await analyst.get(audit + '?actor=invalid').expect(403)
})

test('zero visible incidents still produces all buckets and seven days', async () => {
  const { data } = (await empty.get(dashboard).expect(200)).body
  expect(data).toMatchObject({ total: 0, active: 0, criticalUnresolved: 0, completed: 0, recent: [] })
  for (const [buckets, keys] of [[data.byCategory, categories], [data.byStatus, statuses], [data.bySeverity, severities]]) {
    expect(buckets).toEqual(Object.fromEntries(keys.map(key => [key, 0])))
  }
  expect(data.trend.map(point => point.count)).toEqual([0, 0, 0, 0, 0, 0, 0])
})

test('analyst totals and recent records include reported or assigned incidents exactly once', async () => {
  const result = await analyst.get(dashboard).expect(200)
  const { data } = result.body
  expect(data).toMatchObject({
    total: 6, active: 4, completed: 2, criticalUnresolved: 1,
    bySeverity: { LOW: 2, MEDIUM: 1, HIGH: 1, CRITICAL: 2 },
    byCategory: { PHISHING: 6, MALWARE: 0, OTHER: 0, DATA_EXPOSURE: 0, SUSPICIOUS_ACTIVITY: 0, UNAUTHORIZED_ACCESS: 0 },
    byStatus: Object.fromEntries(statuses.map(status => [status, 1])),
  })
  expect(data.recent.map(row => row.title)).toEqual([5, 4, 3, 2, 1].map(i => 'Visible ' + i))
  expect(result.text).not.toContain(secret)
  expect(result.text).not.toContain(hidden)
  expect(data.trend.map(point => point.count)).toEqual([1, 0, 0, 0, 1, 1, 2])
})

test('UTC trend includes the first midnight and excludes the next midnight', async () => {
  const result = await summary(investigator, new Date(today - 1))
  expect(result.trend[0].date).toBe(new Date(today - 7 * day).toISOString().slice(0, 10))
  expect(result.trend.map(point => point.count)).toEqual([1, 1, 0, 0, 0, 1, 1])
})

test('admin totals include the unrelated critical incident and recent output is allowlisted', async () => {
  const { data } = (await admin.get(dashboard).expect(200)).body
  expect(data.recent[0].title).toBe(hidden)
  expect(Object.keys(data.recent[0]).sort()).toEqual(['_id', 'category', 'createdAt', 'severity', 'status', 'title'])
  expect(data.recent).toHaveLength(5)
  expect(data.criticalUnresolved).toBeGreaterThanOrEqual(2)
  expect(data.byCategory.MALWARE).toBeGreaterThanOrEqual(1)
  expect(data.total).toBeGreaterThanOrEqual(7)
  expect(data.total).toBe(data.active + data.completed)
  expect(data.total).toBe(Object.values(data.bySeverity).reduce((sum, n) => sum + n, 0))
})

test('audit event filtering, inclusive UTC dates and stable tie order across pages', async () => {
  const filters = { actor: investigator.id, from: '2024-02-29', to: '2024-02-29', limit: 2 }
  const get = async query => (await admin.get(audit).query(query).expect(200)).body.data
  const first = await get(filters)
  const second = await get({ ...filters, page: 2 })
  expect(first.total).toBe(3)
  expect(first.items.map(item => item.eventType)).toEqual(['UPDATED', 'INVESTIGATION_NOTE_ADDED'])
  expect(second.items.map(item => item.eventType)).toEqual(['EVIDENCE_ADDED'])
  const ids = [...first.items, ...second.items].map(item => item.eventId)
  expect(new Set(ids).size).toBe(3)
  expect((await get(filters)).items).toEqual(first.items)
  const filtered = await get({ ...filters, eventType: 'INVESTIGATION_NOTE_ADDED' })
  expect(filtered.items).toEqual([first.items[1]])
  expect((await get({ ...filters, actor: accounts[2].id })).total).toBe(0)
})

test('audit summaries never return free-form event details or investigation data', async () => {
  const result = await admin.get(audit).query({ actor: investigator.id }).expect(200)
  expect(result.text).not.toContain(secret)
  expect(result.body.data.total).toBe(5)
  for (const item of result.body.data.items) {
    expect(item).toEqual({
      eventId: expect.any(String), incidentId: expect.any(String), incidentTitle: 'Visible 0',
      actorId: investigator.id, actorName: investigator.name, timestamp: expect.any(String),
      eventType: expect.any(String), summary: expect.any(String),
    })
  }
})

test('rejects invalid audit filters and dashboard scope overrides', async () => {
  for (const invalid of ['page=0', 'page=1.5', 'limit=51', 'actor=bad', 'eventType=LOGIN', 'actor[$ne]=x',
    'from=2025-02-29', 'from=2024-02-02&to=2024-02-01', 'limit=1&limit=2', 'sort=title']) {
    await admin.get(audit + '?' + invalid).expect(400)
  }
  await analyst.get(dashboard + '?reportedBy=' + owner.id).expect(400)
})
