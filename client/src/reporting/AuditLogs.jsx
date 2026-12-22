import { useContext } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Auth } from '../Auth.jsx'
import { Badge, Feedback, label, reference, useResource } from '../incidents/shared.jsx'

function EventTable({ items }) {
  return <table aria-label="Incident activity, newest first">
    <thead><tr><th>Time (UTC)</th><th>Event</th><th>Actor</th><th>Incident</th></tr></thead>
    <tbody>{items.map(event => <tr key={event.eventId}>
      <td><time dateTime={event.timestamp}>{event.timestamp.slice(0, 10)} <b>{event.timestamp.slice(11, 19)}</b></time></td>
      <td><Badge value={event.eventType} /><div>{event.summary}</div></td>
      <td><span className="actor-label">Actor · </span>{event.actorName}</td>
      <td><Link to={'/incidents/' + event.incidentId}>
        <code>{reference(event.incidentId)}</code>{event.incidentTitle}
      </Link></td>
    </tr>)}</tbody>
  </table>
}

export default function AuditLogs() {
  const { user } = useContext(Auth)
  const admin = user.role === 'ADMIN'
  const [params, setParams] = useSearchParams()
  const { data, error } = useResource(admin ? 'audit-logs?' + params : null)
  const users = useResource(admin ? 'users' : null)
  const { items, page, limit, total } = data ?? {}
  const pages = Math.ceil(total / limit)

  function filter(event) {
    event.preventDefault()
    setParams(new URLSearchParams([...new FormData(event.currentTarget)].filter(([, value]) => value)))
  }

  function go(number) {
    const next = new URLSearchParams(params)
    next.set('page', number)
    setParams(next)
  }

  return <main className="incidents reports audit">
    <small>Administration · Organization</small>
    <div className="bar report-title">
      <h1>Incident audit log</h1>
      <Link to="/incidents">View incidents →</Link>
    </div>
    {!admin ? <div role="alert">Access denied. Administrator access required.</div> :
      error || users.error ? <div>
        <Feedback error={error ?? users.error} />
        <Link to="/audit-logs">Clear filters</Link>
      </div> : !data || !users.data ? <Feedback /> : <>
        <form className="filters" key={params.toString()} onSubmit={filter}>
          <label>Event type
            <select name="eventType" defaultValue={params.get('eventType') ?? ''}>
              <option value="">All events</option>
              {data.eventTypes.map(type => <option key={type} value={type}>{label(type)}</option>)}
            </select>
          </label>
          <label>Actor
            <select name="actor" defaultValue={params.get('actor') ?? ''}>
              <option value="">All actors</option>
              {params.get('actor') && !users.data.some(actor => actor.id === params.get('actor')) &&
                <option value={params.get('actor')}>{params.get('actor')}</option>}
              {users.data.map(actor => <option key={actor.id} value={actor.id}>{actor.name} · {actor.email}</option>)}
            </select>
          </label>
          <label>From (UTC)<input type="date" name="from" defaultValue={params.get('from') ?? ''} /></label>
          <label>To (UTC)<input type="date" name="to" defaultValue={params.get('to') ?? ''} /></label>
          <button>Apply</button>
          <button type="reset" className="secondary" onClick={() => setParams({})}>Clear</button>
        </form>
        <section>
          <div className="bar audit-heading"><h2>Incident activity</h2><span>Newest first · UTC</span></div>
          {items.length ? <EventTable items={items} /> : <div className="empty" role="status">
            <h2>{params.size ? 'No matching events' : 'No incident activity yet'}</h2>
            {params.size > 0 && <Link to="/audit-logs">Clear filters</Link>}
          </div>}
          <footer>
            <span role="status">{total} {total === 1 ? 'event' : 'events'}{total > 0 && ' · Page ' + page + ' of ' + pages}</span>
            <div className="actions">
              <button disabled={page <= 1} onClick={() => go(page - 1)}>Previous</button>
              <button disabled={page >= pages || page >= 10000} onClick={() => go(page + 1)}>Next</button>
            </div>
          </footer>
        </section>
      </>}
  </main>
}
