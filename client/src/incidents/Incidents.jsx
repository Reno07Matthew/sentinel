import Icon from '../Icon.jsx'
import IncidentTable from './IncidentTable.jsx'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useState } from 'react'
import { Feedback, IncidentFields, Pagination, Select, useResource, useSubmit } from './shared.jsx'

export function IncidentList() {
  const [params, setParams] = useSearchParams()
  const { data, error } = useResource('incidents?' + params)
  const items = data?.items

  function filter(event) {
    event.preventDefault()
    const values = [...new FormData(event.currentTarget)].filter(([, value]) => value.trim())
    setParams(new URLSearchParams(values))
  }

  return <main className="incidents">
    <small>Security operations</small>
    <div className="bar">
      <h1>Incidents</h1>
      <Link className="primary" to="/incidents/new"><Icon name="plus" />Report incident</Link>
    </div>
    <form className="filters" onSubmit={filter} key={params.toString()}>
      <label>Search<input type="search" name="search" placeholder="Title, description or asset" maxLength={100} defaultValue={params.get('search') ?? ''} /></label>
      {['severity', 'status', 'category'].map(name =>
        <Select key={name} name={name} all value={params.get(name) ?? ''} />)}
      <button>Apply</button>
      <button type="reset" className="secondary" onClick={() => setParams({})}>Clear</button>
    </form>
    {!data ? <Feedback error={error} /> : <section>
      {items.length ? <IncidentTable items={items} /> : <div className="empty">
        <h2>{params.size ? 'No matching incidents' : 'No incidents yet'}</h2>
        {params.size ? <Link to="/incidents">Clear filters</Link> : <Link to="/incidents/new">Report the first incident</Link>}
      </div>}
      <Pagination data={data} noun="incident" />
    </section>}
  </main>
}

export function ReportIncident() {
  const navigate = useNavigate()
  const { submit, pending, error } = useSubmit()
  const [key] = useState(() => crypto.randomUUID())
  async function report(fields, mutate) {
    const item = await mutate('incidents', fields, 'POST', { 'Idempotency-Key': key })
    navigate('/incidents/' + item._id, { replace: true })
  }
  return <main className="incidents report">
    <Link className="back-link" to="/incidents"><Icon name="back" />Back to incidents</Link>
    <h1>Report incident</h1>
    <form onSubmit={submit(report)}>
      <IncidentFields />
      {error && <div role="alert">{[400, 403, 409].includes(error.cause) ? error.message :
        'Creation unconfirmed. Retry this form unchanged to check the same report.'}</div>}
      <div className="actions">
        <button disabled={pending}>{pending ? 'Reporting…' : 'Report incident'}</button>
        <Link to="/incidents">Cancel</Link>
      </div>
    </form>
  </main>
}
