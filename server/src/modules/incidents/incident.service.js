import { RequestError } from '../../middleware/errorHandler.js'
import { User } from '../users/user.model.js'
import { recordLimit } from './investigation.js'
import { Incident, statuses } from './incident.model.js'

export function visibility(user) {
  return user.role === 'ADMIN' ? {} : { $or: [{ reportedBy: user._id }, { assignedAnalyst: user._id }] }
}

function record(incident, user, type, detail) {
  incident.timeline.push({ actor: user._id, actorName: user.name, type, detail })
}

export function report(details, user) {
  const incident = new Incident({ ...details, reportedBy: user._id })
  record(incident, user, 'CREATED', 'Reported with ' + incident.severity + ' severity')
  return incident
}

export function edit(incident, user, changes) {
  const fields = Object.keys(changes).filter(key => changes[key] !== incident[key])
  if (!fields.length) throw new RequestError(400, 'No details changed')
  const details = fields.filter(key => key !== 'severity')
  if (details.length) record(incident, user, 'UPDATED', 'Changed ' + details.join(', '))
  if (fields.includes('severity')) {
    record(incident, user, 'SEVERITY_CHANGED', incident.severity + ' → ' + changes.severity)
  }
  incident.set(changes)
}

function activeAnalyst(id) {
  return User.findOne({ _id: id, role: 'ANALYST', active: true }).select('name')
}

export async function assign(incident, user, id) {
  const analyst = await activeAnalyst(id)
  if (!analyst) throw new RequestError(400, 'Select an active analyst')
  if (incident.assignedAnalyst?.equals(id)) throw new RequestError(409, 'Analyst already assigned')
  const type = incident.assignedAnalyst ? 'REASSIGNED' : 'ASSIGNED'
  incident.assignedAnalyst = analyst._id
  record(incident, user, type, analyst.name + ' (' + analyst.id + ')')
}

export function transitionType(from, to, role) {
  const reopen = ['RESOLVED', 'CLOSED'].includes(from) && to === 'INVESTIGATING'
  if (role !== 'ADMIN' && (to === 'CLOSED' || reopen)) throw new RequestError(403, 'Administrator required')
  if (reopen) return 'REOPENED'
  if (statuses[statuses.indexOf(from) + 1] !== to) throw new RequestError(409, 'Invalid status transition')
  return ['RESOLVED', 'CLOSED'].includes(to) ? to : 'STATUS_CHANGED'
}

export async function transition(incident, user, { status, resolution, reason }) {
  const type = transitionType(incident.status, status, user.role)
  if ((type !== 'RESOLVED' && resolution !== undefined) || (type !== 'REOPENED' && reason !== undefined)) {
    throw new RequestError(400, 'Unexpected transition details')
  }
  if (status === 'TRIAGED' && !await activeAnalyst(incident.assignedAnalyst)) {
    throw new RequestError(409, 'Assign an active analyst before triage')
  }

  let detail = incident.status + ' → ' + status
  if (type === 'RESOLVED') {
    if (!resolution || resolution.length < 12 || resolution.split(/\s+/).filter(word => /\p{L}/u.test(word)).length < 2) {
      throw new RequestError(400, 'Describe the remediation in at least two words and 12 characters')
    }
    incident.resolution = resolution
    incident.resolvedAt = new Date()
    detail += ' · ' + resolution
  }
  if (type === 'REOPENED') {
    if (!reason || !/\p{L}/u.test(reason)) throw new RequestError(400, 'Give a reason for reopening')
    incident.resolution = null
    incident.resolvedAt = null
    detail += ' · ' + reason
  }
  incident.status = status
  record(incident, user, type, detail)
}

export function appendRecord(incident, user, collection, fields) {
  const records = incident[collection]
  if (records.length >= recordLimit) throw new RequestError(409, 'Investigation record limit reached')
  records.push({ ...fields, author: user._id, authorName: user.name })
  const added = records.at(-1)
  const type = collection === 'evidence' ? 'EVIDENCE_ADDED' : 'INVESTIGATION_NOTE_ADDED'
  record(incident, user, type, 'Record ' + added.id)
  return added
}
