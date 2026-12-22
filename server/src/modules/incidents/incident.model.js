import mongoose from 'mongoose'
import { evidenceTypes, recordLimit } from './investigation.js'

export const categories = ['PHISHING', 'MALWARE', 'UNAUTHORIZED_ACCESS', 'DATA_EXPOSURE', 'SUSPICIOUS_ACTIVITY', 'OTHER']
export const severities = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']
export const statuses = ['REPORTED', 'TRIAGED', 'INVESTIGATING', 'CONTAINED', 'RESOLVED', 'CLOSED']

const userRef = { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
const event = new mongoose.Schema({
  actor: { ...userRef, required: true },
  actorName: { type: String, required: true },
  type: { type: String, required: true },
  timestamp: { type: Date, default: Date.now },
  detail: { type: String, required: true },
}, { _id: false })

const attribution = {
  author: { ...userRef, required: true },
  authorName: { type: String, required: true },
  createdAt: { type: Date, default: Date.now, required: true },
}
const evidence = new mongoose.Schema({
  ...attribution,
  type: { type: String, enum: evidenceTypes, required: true },
  title: { type: String, required: true, maxlength: 160 },
  value: { type: String, required: true, maxlength: 4000 },
  description: { type: String, maxlength: 1000 },
})
const note = new mongoose.Schema({
  ...attribution,
  content: { type: String, required: true, maxlength: 3000 },
})
const withinLimit = records => records.length <= recordLimit

const schema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 5000 },
  category: { type: String, required: true, enum: categories },
  severity: { type: String, required: true, enum: severities },
  status: { type: String, enum: statuses, default: 'REPORTED', required: true },
  affectedAsset: { type: String, required: true, trim: true, maxlength: 200 },
  requestKey: { type: String, select: false, immutable: true },
  requestDigest: { type: String, select: false, immutable: true },
  reportedBy: { ...userRef, required: true },
  assignedAnalyst: { ...userRef, default: null },
  resolution: { type: String, default: null, maxlength: 3000 },
  resolvedAt: { type: Date, default: null },
  timeline: [event],
  evidence: { type: [evidence], select: false, validate: withinLimit },
  notes: { type: [note], select: false, validate: withinLimit },
}, {
  timestamps: true,
  versionKey: 'version',
  optimisticConcurrency: true,
  toJSON: {
    transform: (_, data) => {
      delete data.requestKey
      delete data.requestDigest
      delete data.timeline
      delete data.evidence
      delete data.notes
    },
  },
})

const newest = { createdAt: -1, _id: -1 }
schema.index({ reportedBy: 1, requestKey: 1 }, {
  unique: true,
  partialFilterExpression: { requestKey: { $type: 'string' } },
})
schema.index(newest)
for (const key of ['status', 'severity', 'assignedAnalyst', 'reportedBy']) {
  schema.index({ [key]: 1, ...newest })
}

export const Incident = mongoose.model('Incident', schema)
