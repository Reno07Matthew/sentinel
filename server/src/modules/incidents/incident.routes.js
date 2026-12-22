import { createHash } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { authenticate, requireRole } from '../../middleware/auth.js'
import { RequestError } from '../../middleware/errorHandler.js'
import { Incident, categories, severities, statuses } from './incident.model.js'
import { evidenceFields, noteFields, recordLimit } from './investigation.js'
import { appendRecord, assign, edit, report, transition, visibility } from './incident.service.js'

const id = z.string().regex(/^[a-f\d]{24}$/i)
const text = max => z.string().trim().min(1).max(max)
const details = z.strictObject({
  title: text(160),
  description: text(5000),
  affectedAsset: text(200),
  severity: z.enum(severities),
  category: z.enum(categories),
})
const version = z.number().int().nonnegative()
const patch = details.partial().extend({ version })
const assignment = z.strictObject({ version, assignedAnalyst: id })
const statusChange = z.strictObject({
  version, status: z.enum(statuses),
  resolution: text(3000).optional(),
  reason: text(1000).optional(),
})
const positive = max => z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().max(max))
const query = z.strictObject({
  search: text(100).refine(value => !value.includes('\0')).optional(),
  category: z.enum(categories).optional(),
  severity: z.enum(severities).optional(),
  status: z.enum(statuses).optional(),
  page: positive(10000).default(1),
  limit: positive(50).default(10),
})

function parse(schema, input) {
  const result = schema.safeParse(input)
  if (!result.success) {
    const field = result.error.issues[0].path[0]
    throw new RequestError(400, field ? 'Invalid or missing field: ' + field : 'Invalid incident fields')
  }
  return result.data
}

export const incidentRouter = Router()
incidentRouter.use(authenticate)

const people = { path: 'reportedBy assignedAnalyst', select: 'name' }

incidentRouter.get('/', async (req, res) => {
  const { search, page, limit, ...filters } = parse(query, req.query)
  const where = { ...visibility(req.user), ...filters }
  if (search) {
    const pattern = new RegExp(RegExp.escape(search), 'i')
    where.$and = [{ $or: ['title', 'description', 'affectedAsset'].map(key => ({ [key]: pattern })) }]
  }
  const [items, total] = await Promise.all([
    Incident.find(where).select('-timeline -description -resolution').populate(people)
      .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    Incident.countDocuments(where),
  ])
  res.json({ success: true, data: { items, total, page, limit } })
})

async function save(res, incident, added) {
  try {
    await incident.save()
  } catch (error) {
    if (error.name === 'VersionError' || error.name === 'DocumentNotFoundError') {
      throw new RequestError(409, 'Incident changed. Reload before trying again.')
    }
    throw error
  }
  if (added) return res.status(201).json({ success: true, data: { record: added, version: incident.version } })
  res.json({ success: true, data: incident })
}

incidentRouter.post('/', async (req, res) => {
  const input = parse(details, req.body)
  const key = parse(z.uuid().toLowerCase().optional(), req.get('Idempotency-Key'))
  const incident = report(input, req.user)
  if (key) {
    // Zod emits the allowlisted fields in schema order. Keep the original digest across edits.
    incident.requestKey = key
    incident.requestDigest = createHash('sha256').update(JSON.stringify(input)).digest('hex')
    await Incident.init()
  }
  try {
    await incident.save()
  } catch (error) {
    if (!key || error.code !== 11000 || !error.keyPattern?.requestKey) throw error
    const prior = await Incident.findOne({ reportedBy: req.user._id, requestKey: key }).select('_id +requestDigest')
    if (!prior || prior.requestDigest !== incident.requestDigest) {
      throw new RequestError(409, 'Request identifier already used for different incident details.')
    }
    return res.status(201).json({ success: true, data: { _id: prior._id } })
  }
  const data = incident.toJSON()
  data.reportedBy = { _id: req.user._id, name: req.user.name }
  res.status(201).json({ success: true, data })
})

incidentRouter.param('id', async (req, res, next, value) => {
  const missing = new RequestError(404, 'Incident not found')
  if (!id.safeParse(value).success) throw missing
  const lookup = Incident.findOne({ _id: value, ...visibility(req.user) })
  const collection = { '/:id/evidence': 'evidence', '/:id/notes': 'notes' }[req.route.path]
  if (collection) {
    lookup.select(req.method === 'POST' ? '+' + collection : collection)
  } else if (req.method === 'GET' || req.method === 'HEAD') {
    lookup.select(req.route.path === '/:id/timeline' ? 'timeline' : '-timeline')
  }
  req.incident = await lookup
  if (!req.incident) throw missing
  next()
})

incidentRouter.get('/:id', async (req, res) => {
  await req.incident.populate(people)
  res.json({ success: true, data: req.incident })
})

incidentRouter.get('/:id/timeline', (req, res) => {
  res.json({ success: true, data: req.incident.timeline })
})

function mutate(schema, apply) {
  return async (req, res) => {
    const { incident, user } = req
    if (user.role !== 'ADMIN' && !incident.assignedAnalyst?.equals(user._id)) {
      throw new RequestError(403, 'Only the assigned analyst or an administrator can update this incident')
    }
    if (incident.status === 'CLOSED' && (user.role !== 'ADMIN' || apply !== transition)) {
      throw new RequestError(403, 'Reopen the incident before making changes')
    }
    const { version, ...changes } = parse(schema, req.body)
    if (version !== incident.version) throw new RequestError(409, 'Incident changed. Reload before trying again.')
    const added = await apply(incident, user, changes)
    await save(res, incident, added)
  }
}

incidentRouter.patch('/:id', mutate(patch, edit))
incidentRouter.patch('/:id/assign', requireRole('ADMIN'),
  mutate(assignment, (incident, user, changes) => assign(incident, user, changes.assignedAnalyst)))
incidentRouter.patch('/:id/status', mutate(statusChange, transition))

const pagination = z.strictObject({
  page: positive(recordLimit).default(1),
  limit: positive(25).default(10),
})

for (const [collection, fields] of [['evidence', evidenceFields], ['notes', noteFields]]) {
  const path = '/:id/' + collection
  incidentRouter.get(path, (req, res) => {
    const { page, limit } = parse(pagination, req.query)
    const records = req.incident[collection]
    const start = (page - 1) * limit
    const items = records.slice(start, start + limit)
    res.json({ success: true, data: { items, total: records.length, page, limit, capacity: recordLimit } })
  })

  incidentRouter.post(path, mutate(fields.safeExtend({ version }),
    (incident, user, data) => appendRecord(incident, user, collection, data)))
}
