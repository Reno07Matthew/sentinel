import { useContext } from 'react'
import { Link } from 'react-router'
import { Auth } from '../Auth.jsx'
import Icon from '../Icon.jsx'
import IncidentTable from '../incidents/IncidentTable.jsx'
import { Feedback, label, useResource } from '../incidents/shared.jsx'

const shortDay = new Intl.DateTimeFormat('en', { timeZone: 'UTC', weekday: 'short' })
const shortDate = new Intl.DateTimeFormat('en', { timeZone: 'UTC', month: 'short', day: 'numeric' })

function Trend({ days }) {
  const peak = Math.max(1, ...days.map(day => day.count))
  const points = days.map(({ count }, i) => [i * 100, 150 - 140 * count / peak])
  const line = points.map(point => point.join(',')).join(' ')
  return <section className="trend">
    <div className="bar">
      <h2>Reports by day</h2>
      <span>7 days · UTC</span>
    </div>
    <div className="graph">
      <svg viewBox="0 0 600 160" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".32" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
          </linearGradient>
        </defs>
        <polygon points={'0,150 ' + line + ' 600,150'} fill="url(#area)" />
        <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
    <ol>
      {days.map(({ date, count }, i) => {
        const day = new Date(date)
        return <li key={date}>
          <div className="plot"><b style={{ top: points[i][1] / 1.6 + '%' }}>{count}</b></div>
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
      <IncidentTable items={items} recent />}
  </section>
}

export default function Dashboard() {
  const { user } = useContext(Auth)
  const { data, error } = useResource('dashboard/summary')
  const admin = user.role === 'ADMIN'
  return <main className="incidents reports">
    <small>{admin ? 'Organization · Administrator' : 'Reported by or assigned to you · Analyst'}</small>
    <div className="bar">
      <h1>Incident dashboard</h1>
      <Link className="primary" to="/incidents/new"><Icon name="plus" />Report incident</Link>
    </div>
    {!data ? <Feedback error={error} /> : <>
      <dl className="metrics">
        <div><dt><Icon name="layers" />Total incidents</dt><dd>{data.total}</dd></div>
        <div><dt><Icon name="pulse" />Active</dt><dd>{data.active}</dd></div>
        <div className="urgent"><dt><Icon name="incidents" />Critical unresolved</dt><dd>{data.criticalUnresolved}</dd></div>
        <div><dt><Icon name="check" />Completed</dt><dd>{data.completed}</dd></div>
      </dl>
      <div className="charts">
        <Trend days={data.trend} />
        <Severity counts={data.bySeverity} total={data.total} />
        <Status counts={data.byStatus} total={data.total} />
      </div>
      <Recent items={data.recent} />
    </>}

  </main>
}
