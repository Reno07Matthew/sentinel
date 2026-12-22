import { Link, useNavigate, useSearchParams } from 'react-router'
import { api } from '../Auth.jsx'
import { Badge, date, Feedback, IncidentFields, label, reference, Select, useResource, useSubmit } from './shared.jsx'

export function IncidentList() {
  const [params, setParams] = useSearchParams()
  const { data, error } = useResource('incidents?' + params)
  const { items, total, page, limit } = data ?? {}
  const pages = Math.ceil(total / limit)

  function filter(event) {
    event.preventDefault()
    const values = [...new FormData(event.currentTarget)].filter(([, value]) => value.trim())
    setParams(new URLSearchParams(values))
  }

  function go(number) {
    const next = new URLSearchParams(params)
    next.set('page', number)
    setParams(next)
  }

  return <main className="incidents">
    <small>Security operations</small>
    <div className="bar">
      <h1>Incidents</h1>
      <Link className="primary" to="/incidents/new">Report incident</Link>
    </div>
    <form className="filters" onSubmit={filter} key={params.toString()}>
      <label>Search<input type="search" name="search" placeholder="Title, description or asset" maxLength={100} defaultValue={params.get('search') ?? ''} /></label>
      {['severity', 'status', 'category'].map(name =>
        <Select key={name} name={name} all value={params.get(name) ?? ''} />)}
      <button>Apply</button>
      <button type="reset" className="secondary" onClick={() => setParams({})}>Clear</button>
    </form>
    {!data ? <Feedback error={error} /> : <section>
      {items.length ? <ul className="queue">
        {items.map(item => <li key={item._id}>
          <Link to={'/incidents/' + item._id}>
            <div>
              <code>{reference(item._id)}</code>
              <h2>{item.title}</h2>
              <span>{label(item.category)} · {item.affectedAsset}</span>
            </div>
            <Badge value={item.severity} />
            <Badge value={item.status} />
            <div className="owner">{item.assignedAnalyst?.name ?? 'Unassigned'}
              <span>Reported {date(item.createdAt)}</span>
            </div>
          </Link>
        </li>)}
      </ul> : <div className="empty">
        <h2>{params.size ? 'No matching incidents' : 'No incidents yet'}</h2>
        {params.size ? <Link to="/incidents">Clear filters</Link> : <Link to="/incidents/new">Report the first incident</Link>}
      </div>}
      <footer>
        <span role="status">{total} {total === 1 ? 'incident' : 'incidents'}{total > 0 && ' · Page ' + page + ' of ' + pages}</span>
        <div className="actions">
          <button disabled={page <= 1} onClick={() => go(page - 1)}>Previous</button>
          <button disabled={page >= pages || page >= 10000} onClick={() => go(page + 1)}>Next</button>
        </div>
      </footer>
    </section>}
  </main>
}

export function ReportIncident() {
  const navigate = useNavigate()
  const { submit, pending, error } = useSubmit()
  async function report(fields) {
    const item = await api('incidents', fields)
    navigate('/incidents/' + item._id, { replace: true })
  }
  return <main className="incidents report">
    <Link to="/incidents">← Incidents</Link>
    <h1>Report incident</h1>
    <form onSubmit={submit(report)}>
      <IncidentFields />
      {error && <Feedback error={error} />}
      <div className="actions">
        <button disabled={pending}>{pending ? 'Reporting…' : 'Report incident'}</button>
        <Link to="/incidents">Cancel</Link>
      </div>
    </form>
  </main>
}
