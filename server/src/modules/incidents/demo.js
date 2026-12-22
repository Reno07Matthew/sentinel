import mongoose from 'mongoose'
import { env } from '../../config/env.js'
import { User } from '../users/user.model.js'
import { Incident, statuses } from './incident.model.js'
import { evidenceFields, noteFields } from './investigation.js'
import { appendRecord, assign, report, transition } from './incident.service.js'

if (env.NODE_ENV !== 'development' || !process.env.ADMIN_EMAIL || !process.env.ANALYST_EMAIL) {
  throw new Error('Demo requires development mode, ADMIN_EMAIL and ANALYST_EMAIL')
}

const samples = [
  ['66ec11645187cd26da38a901', 'Payroll sign-in lure', 'PHISHING', 'HIGH', 'mail.example.com',
    'A fictional payroll reminder linked to a lookalike portal at login.example.org.', 'INVESTIGATING'],
  ['66ec11645187cd26da38a902', 'Unusual export from staging', 'DATA_EXPOSURE', 'CRITICAL', '192.0.2.18',
    'A simulated customer directory export was shared outside the staging team.', 'CONTAINED'],
  ['66ec11645187cd26da38a903', 'Unexpected overnight connection', 'SUSPICIOUS_ACTIVITY', 'MEDIUM', '198.51.100.42',
    'The fictional build server contacted 203.0.113.8 outside its scheduled job window.', 'REPORTED'],
]

try {
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 3000 })
  const admin = await User.findOne({ email: process.env.ADMIN_EMAIL, role: 'ADMIN', active: true })
  const analyst = await User.findOne({ email: process.env.ANALYST_EMAIL, role: 'ANALYST', active: true })
  if (!admin || !analyst) throw new Error('Missing accounts')
  let created = 0
  for (const [_id, title, category, severity, affectedAsset, description, target] of samples) {
    if (await Incident.exists({ _id })) continue
    const incident = report({ _id, title: '[Demo] ' + title, category, severity, affectedAsset, description }, analyst)
    if (target !== 'REPORTED') {
      await assign(incident, admin, analyst.id)
      for (const status of statuses.slice(1, statuses.indexOf(target) + 1)) {
        await transition(incident, analyst, { status })
      }
    }
    const author = target === 'REPORTED' ? admin : analyst
    const sample = category === 'PHISHING'
      ? { type: 'URL', title: 'Link in the simulated message', value: 'https://login.example.org/payroll' }
      : { type: 'IP_ADDRESS', title: 'Observed host', value: affectedAsset }
    appendRecord(incident, author, 'evidence', evidenceFields.parse(sample))
    appendRecord(incident, author, 'notes', noteFields.parse({
      content: 'Reviewed the fictional report for ' + affectedAsset + '. Verify the reported activity with its owner.',
    }))
    await incident.save()
    created++
  }
  console.log('Demo incidents created:', created)
} catch {
  console.error('Demo failed. Check MongoDB and the two active account emails and roles.')
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
