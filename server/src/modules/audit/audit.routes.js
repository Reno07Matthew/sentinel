import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { authenticate, requireRole } from '../../middleware/auth.js'
import { RequestError } from '../../middleware/errorHandler.js'
import { Incident } from '../incidents/incident.model.js'

const summaries = {
  CREATED: 'Reported the incident',
  UPDATED: 'Edited incident details',
  SEVERITY_CHANGED: 'Changed severity',
  ASSIGNED: 'Assigned an analyst',
  REASSIGNED: 'Changed the assigned analyst',
  STATUS_CHANGED: 'Advanced the investigation',
  RESOLVED: 'Recorded a resolution',
  CLOSED: 'Closed the incident',
  REOPENED: 'Reopened the investigation',
  EVIDENCE_ADDED: 'Added an evidence record',
  INVESTIGATION_NOTE_ADDED: 'Added an investigation note',
}
const types = Object.keys(summaries)
const positive = max => z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().max(max))
const query = z.strictObject({
  eventType: z.enum(types).optional(),
  actor: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: positive(10000).default(1),
  limit: positive(50).default(10),
}).refine(({ from, to }) => !from || !to || from <= to)

export const auditRouter = Router()

auditRouter.get('/', authenticate, requireRole('ADMIN'), async (req, res) => {
  const input = query.safeParse(req.query)
  if (!input.success) throw new RequestError(400, 'Check the audit filters and date range')
  const { eventType, actor, from, to, page, limit } = input.data
  const where = { 'timeline.type': eventType ?? { $in: types } }
  if (actor) where['timeline.actor'] = new mongoose.Types.ObjectId(actor)
  if (from || to) {
    const range = {}
    if (from) range.$gte = new Date(from)
    if (to) range.$lt = new Date(Date.parse(to) + 86_400_000)
    where['timeline.timestamp'] = range
  }

  const [result] = await Incident.aggregate([
    { $project: {
      title: 1, 'timeline.type': 1, 'timeline.actor': 1, 'timeline.actorName': 1, 'timeline.timestamp': 1,
    } },
    { $unwind: { path: '$timeline', includeArrayIndex: 'position' } },
    { $match: where },
    { $facet: {
      count: [{ $count: 'total' }],
      items: [
        { $sort: { 'timeline.timestamp': -1, _id: -1, position: -1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
      ],
    } },
  ])
  const items = result.items.map(({ _id, title, position, timeline }) => ({
    eventId: _id + ':' + position,
    incidentId: _id,
    incidentTitle: title,
    eventType: timeline.type,
    actorId: timeline.actor,
    actorName: timeline.actorName,
    timestamp: timeline.timestamp,
    summary: summaries[timeline.type],
  }))
  res.json({ success: true, data: { items, total: result.count[0]?.total ?? 0, page, limit, eventTypes: types } })
})
