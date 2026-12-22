import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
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
const [admin, analyst, other] = accounts.map(user => request.agent(app).set('X-Expected-User', user.id))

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

const evidence = { type: 'IP_ADDRESS', title: 'Observed host', value: '192.0.2.31', description: 'Private detail' }
const note = { content: 'Confirmed the alert with the system owner.' }
const add = (client, item, collection, data) => client.post(path(item) + '/' + collection)
  .set(headers).send({ ...data, version: item.version })

test('assigned analyst and admin append attributed records without leaking contents to the timeline or overview', async () => {
  const item = (await assign(await create()).expect(200)).body.data
  const result = (await add(analyst, item, 'evidence', evidence).expect(201)).body.data
  expect(result.version).toBe(item.version + 1)
  expect(result.record).toMatchObject({
    ...evidence, author: accounts[1].id, authorName: accounts[1].name,
    createdAt: expect.any(String), _id: expect.stringMatching(/^[a-f\d]{24}$/),
  })
  const next = { ...item, version: result.version }
  const saved = (await add(admin, next, 'notes', note).expect(201)).body.data
  expect(saved.record).toMatchObject({ ...note, author: accounts[0].id, createdAt: expect.any(String) })
  expect(saved.record._id).not.toBe(result.record._id)
  const events = await history(analyst, item)
  expect(events.slice(-2)).toMatchObject([
    { type: 'EVIDENCE_ADDED', actor: accounts[1].id, detail: expect.stringContaining(result.record._id) },
    { type: 'INVESTIGATION_NOTE_ADDED', actor: accounts[0].id, detail: expect.stringContaining(saved.record._id) },
  ])
  const detail = await admin.get(path(item)).expect(200)
  expect(detail.body.data.version).toBe(saved.version)
  const list = await analyst.get(base).query({ search: prefix }).expect(200)
  for (const text of [JSON.stringify(events), detail.text, list.text]) {
    for (const secret of [evidence.value, evidence.title, evidence.description, note.content]) {
      expect(text).not.toContain(secret)
    }
  }
  await patch(admin, { ...item, version: saved.version }, '', { severity: 'LOW' }).expect(200)
  expect((await analyst.get(path(item) + '/evidence')).body.data.items).toEqual([result.record])
  expect((await analyst.get(path(item) + '/notes')).body.data.items).toEqual([saved.record])
})

test.each([
  ['IP_ADDRESS', ['203.0.113.9', '2001:db8::1'], ['256.1.2.3', '01.1.2.3', '::gg', '192.0.2.0/24', 'fe80::1%eth0']],
  ['DOMAIN', ['mail.example.org', 'host-1.example.org'], ['localhost', 'a..com', '-bad.test', 'x_.test', 'a-.org', '192.0.2.1', 'x'.repeat(64) + '.org']],
  ['URL', ['http://example.org', 'https://[2001:db8::1]/a?q=1'], ['file:///tmp', 'javascript:alert(1)', 'https:///bad', 'https://a b.test', 'http://-bad.org', 'https://u:p@example.org', 'https://example.org/' + 'x'.repeat(2048)]],
  ['FILE_HASH', [32, 40, 64].map(size => 'Ab09'.repeat(size / 4)), ['a'.repeat(31), 'z'.repeat(40), 'b'.repeat(65)]],
  ['LOG_ENTRY', ['  event\n  <script>alert(1)</script>'], ['   ', 'x'.repeat(4001)]],
  ['OTHER', ['<b>untrusted</b>'], ['\n', 'x'.repeat(4001)]],
])('validates %s evidence without rewriting the original value', async (type, valid, invalid) => {
  const item = await create()
  for (const value of invalid) await add(admin, item, 'evidence', { ...evidence, type, value }).expect(400)
  for (const value of valid) {
    const { body } = await add(admin, item, 'evidence', { ...evidence, type, value }).expect(201)
    expect(body.data.record.value).toBe(value)
    item.version = body.data.version
  }
  expect(await history(admin, item)).toHaveLength(1 + valid.length)
})

test('strict schemas reject unknown types, oversized records, operators and direct array replacement', async () => {
  const item = await create()
  for (const change of [{ type: 'OTHER_BAD' }, { title: ' ' }, { title: 'x'.repeat(161) },
    { description: 'x'.repeat(1001) }, { value: { $gt: '' } }]) {
    await add(admin, item, 'evidence', { ...evidence, ...change }).expect(400)
  }
  for (const content of [' ', 'x'.repeat(3001), { $ne: null }]) {
    await add(admin, item, 'notes', { content }).expect(400)
  }
  await patch(admin, item, '', { notes: [], evidence: [] }).expect(400)
  await post(admin, { ...fields, notes: [note] }).expect(400)
  expect(await history(admin, item)).toHaveLength(1)
})

test.each([['evidence', evidence], ['notes', note]])('%s enforces visibility, attribution and CSRF', async (collection, data) => {
  const item = await create(other)
  const url = path(item) + '/' + collection
  await request(app).get(url).expect(401)
  await add(request(app), item, collection, data).expect(401)
  await analyst.get(url).expect(404)
  await add(analyst, item, collection, data).expect(404)
  await admin.get(base + '/' + new mongoose.Types.ObjectId() + '/' + collection).expect(404)
  await other.get(url).expect(200)
  await add(other, item, collection, data).expect(403)
  const body = { ...data, version: item.version }
  await admin.post(url).set('Origin', env.APP_ORIGIN).send(body).expect(403)
  await admin.post(url).set(headers).set('Origin', 'https://foreign.example').send(body).expect(403)
  for (const extra of [{ author: accounts[2].id }, { createdAt: new Date() }, { _id: item._id }, { authorName: 'Fake' }]) {
    await add(admin, item, collection, { ...data, ...extra }).expect(400)
  }
  const assigned = (await assign(item).expect(200)).body.data
  const added = (await add(analyst, assigned, collection, data).expect(201)).body.data
  expect((await other.get(url)).body.data.items).toEqual([added.record])
  await add(other, { ...item, version: added.version }, collection, data).expect(403)
  await admin.patch(url).set(headers).send(body).expect(404)
  await admin.delete(url).set(headers).expect(404)
})

test('closed incidents stay readable and reject writes until reopened', async () => {
  let item = (await assign(await create()).expect(200)).body.data
  for (const status of ['TRIAGED', 'INVESTIGATING', 'CONTAINED', 'RESOLVED', 'CLOSED']) {
    const extra = status === 'RESOLVED' ? { resolution: 'Revoked stale credentials' } : {}
    item = (await move(admin, item, status, extra).expect(200)).body.data
  }
  for (const client of [admin, analyst]) {
    await client.get(path(item) + '/notes').expect(200)
    await client.get(path(item) + '/evidence').expect(200)
    await add(client, item, 'evidence', evidence).expect(403)
    await add(client, item, 'notes', note).expect(403)
    await patch(client, item, '', { severity: 'LOW' }).expect(403)
  }
  await assign(item, 2).expect(403)
  item = (await move(admin, item, 'INVESTIGATING', { reason: 'New information' }).expect(200)).body.data
  await add(analyst, item, 'notes', note).expect(201)
})

test('evidence racing a detail update commits exactly one change with its event', async () => {
  const item = await create()
  const [append, update] = await Promise.all([
    add(admin, item, 'evidence', evidence), patch(admin, item, '', { severity: 'CRITICAL' }),
  ])
  const won = append.status === 201
  expect([append.status, update.status]).toEqual(won ? [201, 409] : [409, 200])
  await add(admin, item, 'notes', note).expect(409)
  const saved = await Incident.findById(item._id).select('+evidence +notes')
  expect(saved.version).toBe(item.version + 1)
  expect(saved.notes).toHaveLength(0)
  expect(saved.evidence).toHaveLength(won ? 1 : 0)
  expect(saved.severity).toBe(won ? 'HIGH' : 'CRITICAL')
  expect(saved.timeline.map(event => event.type)).toEqual(['CREATED', won ? 'EVIDENCE_ADDED' : 'SEVERITY_CHANGED'])
})

test.each([['evidence', evidence], ['notes', note]])('%s has bounded chronological pages and refuses overflow', async (collection, data) => {
  const item = await create()
  const url = path(item) + '/' + collection
  const fixture = await Incident.findById(item._id).select('+' + collection)
  for (let i = 0; i < 99; i++) {
    fixture[collection].push({ ...data, author: accounts[0]._id, authorName: accounts[0].name })
  }
  await fixture.save()
  item.version = fixture.version
  const { body } = await add(admin, item, collection, data).expect(201)
  item.version = body.data.version
  await add(admin, item, collection, data).expect(409)
  const last = await admin.get(url + '?page=4&limit=25').expect(200)
  expect(last.body.data).toMatchObject({ total: 100, page: 4, limit: 25 })
  expect(last.body.data.items).toHaveLength(25)
  expect(last.body.data.items.at(-1)).toEqual(body.data.record)
  expect((await admin.get(url)).body.data.items[0]._id).toBe(fixture[collection][0].id)
  for (const query of ['limit=26', 'page=0', 'page=1.2', 'page=101', 'author=x']) {
    await admin.get(url + '?' + query).expect(400)
  }
  expect(await history(admin, item)).toHaveLength(2)
})

test('pre-investigation incidents read as empty and accept the first append without migration', async () => {
  const item = await create()
  await Incident.updateOne({ _id: item._id }, { $unset: { notes: 1, evidence: 1 } })
  for (const [collection, data] of [['notes', note], ['evidence', evidence]]) {
    const url = path(item) + '/' + collection
    await admin.head(url).expect(200)
    expect((await admin.get(url).expect(200)).body.data.items).toEqual([])
    await admin.post(url).set(headers).send(data).expect(400)
    const response = await add(admin, item, collection, data).expect(201)
    item.version = response.body.data.version
    expect((await admin.get(url)).body.data.items).toEqual([response.body.data.record])
  }
  expect(item.version).toBe(2)
})

test('a stale or missing expected identity cannot write with a different session', async () => {
  const title = prefix + ' stale'
  const stale = { ...headers, 'X-Expected-User': accounts[1].id }
  const response = await admin.post(base).set(stale).send({ ...fields, title }).expect(409)
  expect(response.body.code).toBe('SESSION_CHANGED')
  await admin.post(base).set(headers).unset('X-Expected-User').send({ ...fields, title }).expect(409)
  expect(await Incident.countDocuments({ title })).toBe(0)
  const item = await create()
  await admin.patch(path(item)).set(stale).send({ title, version: 0 }).expect(409)
  await admin.post(path(item) + '/notes').set(stale).send({ content: title, version: 0 }).expect(409)
  expect(await history(admin, item)).toHaveLength(1)
})

test('incident creation and updates succeed without post-write enrichment', async () => {
  const populate = vi.spyOn(Incident.prototype, 'populate').mockRejectedValue(new Error('Unavailable'))
  try {
    const item = await create()
    await patch(admin, item, '', { severity: 'LOW' }).expect(200)
    expect(populate).not.toHaveBeenCalled()
    expect((await Incident.findById(item._id)).severity).toBe('LOW')
  } finally {
    populate.mockRestore()
  }
})

test('one original report per reporter and key across concurrent retries and later edits', async () => {
  const key = randomUUID()
  const title = prefix + ' retry'
  const send = (client, changes) => client.post(base).set(headers).set('Idempotency-Key', key)
    .send({ ...fields, title, ...changes }).expect(201)
  const results = await Promise.all([send(admin), send(admin), send(admin)])
  const item = results.find(result => result.body.data.version === 0).body.data
  expect(results.every(result => result.body.data._id === item._id)).toBe(true)
  expect(item.requestDigest).toBeUndefined()
  expect(item.requestKey).toBeUndefined()
  expect(await Incident.countDocuments({ title })).toBe(1)
  expect(await history(admin, item)).toHaveLength(1)
  await patch(admin, item, '', { severity: 'LOW' }).expect(200)
  expect((await send(admin)).body.data._id).toBe(item._id)
  await admin.post(base).set(headers).set('Idempotency-Key', key).send({ ...fields, title, severity: 'LOW' }).expect(409)
  expect((await send(analyst)).body.data._id).not.toBe(item._id)
  await admin.post(base).set(headers).set('Idempotency-Key', 'bad').send(fields).expect(400)
})

test('control characters inside evidence URLs and oversized hexadecimal pastes cannot create records', async () => {
  const item = await create()
  for (const code of [0, 1, 31, 127]) {
    const value = 'https://example.org/a' + String.fromCharCode(code) + 'b'
    await add(admin, item, 'evidence', { ...evidence, type: 'URL', value }).expect(400)
  }
  await add(admin, item, 'evidence', { ...evidence, type: 'FILE_HASH', value: 'a'.repeat(80) }).expect(400)
  expect(await history(admin, item)).toHaveLength(1)
})
