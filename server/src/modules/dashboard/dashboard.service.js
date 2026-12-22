import { Incident, categories, severities, statuses } from '../incidents/incident.model.js'
import { visibility } from '../incidents/incident.service.js'

const activeStatuses = ['REPORTED', 'TRIAGED', 'INVESTIGATING', 'CONTAINED']
const day = 86_400_000
const group = key => ({ $group: { _id: key, count: { $sum: 1 } } })

function counts(keys, rows) {
  const values = new Map(rows.map(row => [row._id, row.count]))
  return Object.fromEntries(keys.map(key => [key, values.get(key) ?? 0]))
}

export async function summary(user, now = new Date()) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const start = today - 6 * day
  const dates = Array.from({ length: 7 }, (_, i) => new Date(start + i * day).toISOString().slice(0, 10))
  const [result] = await Incident.aggregate([
    { $match: visibility(user) },
    { $project: { title: 1, severity: 1, category: 1, status: 1, createdAt: 1 } },
    { $facet: {
      severity: [group('$severity')],
      category: [group('$category')],
      status: [group('$status')],
      critical: [
        { $match: { severity: 'CRITICAL', status: { $in: activeStatuses } } },
        { $count: 'count' },
      ],
      days: [
        { $match: { createdAt: { $gte: new Date(start), $lt: new Date(today + day) } } },
        group({ $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: 'UTC' } }),
      ],
      recent: [{ $sort: { createdAt: -1, _id: -1 } }, { $limit: 5 }],
    } },
  ])
  const byStatus = counts(statuses, result.status)
  const active = activeStatuses.reduce((sum, status) => sum + byStatus[status], 0)
  const completed = byStatus.RESOLVED + byStatus.CLOSED
  const daily = counts(dates, result.days)
  return {
    total: active + completed,
    active,
    criticalUnresolved: result.critical[0]?.count ?? 0,
    completed,
    bySeverity: counts(severities, result.severity),
    byCategory: counts(categories, result.category),
    byStatus,
    trend: dates.map(date => ({ date, count: daily[date] })),
    recent: result.recent,
  }
}
