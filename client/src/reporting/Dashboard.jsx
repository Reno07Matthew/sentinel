import { useContext } from 'react'
import { Link } from 'react-router'
import { Auth } from '../Auth.jsx'
import { Badge, date, Feedback, label, reference, useResource } from '../incidents/shared.jsx'

const shortDay = new Intl.DateTimeFormat('en', { timeZone: 'UTC', weekday: 'short' })
const shortDate = new Intl.DateTimeFormat('en', { timeZone: 'UTC', month: 'short', day: 'numeric' })

function Trend({ days }) {
  const peak = Math.max(1, ...days.map(day => day.count))
  return <section className="trend">
    <div className="bar">
      <h2>Reports by day</h2>
      <span>7 days · UTC</span>
    </div>
    <ol>
      {days.map(({ date, count }) => {
        const day = new Date(date)
        return <li key={date}>
          <div className="plot">
            <b>{count}</b>
            <i aria-hidden="true" style={{ height: 100 * count / peak + '%' }} />
          </div>
          <time dateTime={date}>{shortDay.format(day)}<span>{shortDate.format(day)}</span></time>
        </li>
      })}
    </ol>
  </section>
}

function Severity({ counts, total }) {
  let end = 0
  const entries = Object.entries(counts).reverse()
  const stops = entries.map(([key, count]) => {
    const start = end
    end += 100 * count / (total || 1)
    return 'var(--' + key + ') ' + start + '% ' + end + '%'
  })
  return <section className="severity-chart">
    <h2>Severity</h2>
    <div className="severity-body">
      <div className="ring" aria-hidden="true" style={{ background: total ? 'conic-gradient(' + stops.join(',') + ')' : undefined }}>
        <b>{total}</b>
      </div>
      <ul>{entries.map(([key, count]) => <li key={key}>
        <i aria-hidden="true" style={{ background: 'var(--' + key + ')' }} />
        <Link to={'/incidents?severity=' + key}>{label(key)}</Link><b>{count}</b>
      </li>)}</ul>
    </div>
  </section>
}

function Status({ counts, total }) {
  return <section className="status-chart">
    <h2>Incident status</h2>
    <ul>{Object.entries(counts).map(([key, count]) => <li key={key}>
      <Link to={'/incidents?status=' + key}>{label(key)}</Link>
      <div aria-hidden="true"><i style={{ width: 100 * count / (total || 1) + '%' }} /></div>
      <b>{count}</b>
    </li>)}</ul>
  </section>
}

function Recent({ items }) {
  return <section className="latest">
    <div className="bar">
      <h2>Recently reported</h2>
      <Link to="/incidents">View all incidents →</Link>
    </div>
    {items.length === 0 ? <div className="empty" role="status">No incidents in your current view.</div> :
      <ul>{items.map(item => <li key={item._id}>
        <Link to={'/incidents/' + item._id}>
          <code>{reference(item._id)}</code>
          <b>{item.title}</b>
          <Badge value={item.severity} />
          <Badge value={item.status} />
          <time dateTime={item.createdAt}>{date(item.createdAt)}</time>
        </Link>
      </li>)}</ul>}
  </section>
}

export default function Dashboard() {
  const { user } = useContext(Auth)
  const { data, error } = useResource('dashboard/summary')
  const admin = user.role === 'ADMIN'
  return <main className="incidents reports">
    <small>{admin ? 'Organization · Administrator' : 'Reported by or assigned to you · Analyst'}</small>
    <div className="bar report-title">
      <h1>Incident dashboard</h1>
      <Link className="primary" to="/incidents/new">+ Report incident</Link>
    </div>
    {!data ? <Feedback error={error} /> : <>
      <dl className="metrics">
        <div><dt>Total incidents</dt><dd>{data.total}</dd></div>
        <div><dt>Active</dt><dd>{data.active}</dd></div>
        <div className="urgent"><dt>Critical unresolved</dt><dd>{data.criticalUnresolved}</dd></div>
        <div><dt>Completed</dt><dd>{data.completed}</dd></div>
      </dl>
      <div className="charts">
        <Trend days={data.trend} />
        <Severity counts={data.bySeverity} total={data.total} />
        <Status counts={data.byStatus} total={data.total} />
      </div>
      <Recent items={data.recent} />
    </>}
    <div className="account">Signed in as {user.name} · {user.email}</div>
  </main>
}
