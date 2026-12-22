import mongoose from 'mongoose'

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

const schema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 5000 },
  category: { type: String, required: true, enum: categories },
  severity: { type: String, required: true, enum: severities },
  status: { type: String, enum: statuses, default: 'REPORTED', required: true },
  affectedAsset: { type: String, required: true, trim: true, maxlength: 200 },
  reportedBy: { ...userRef, required: true },
  assignedAnalyst: { ...userRef, default: null },
  resolution: { type: String, default: null, maxlength: 3000 },
  resolvedAt: { type: Date, default: null },
  timeline: [event],
}, {
  timestamps: true,
  versionKey: 'version',
  optimisticConcurrency: true,
  toJSON: { transform: (_, data) => { delete data.timeline } },
})

const newest = { createdAt: -1, _id: -1 }
schema.index(newest)
for (const key of ['status', 'severity', 'assignedAnalyst', 'reportedBy']) {
  schema.index({ [key]: 1, ...newest })
}

export const Incident = mongoose.model('Incident', schema)
