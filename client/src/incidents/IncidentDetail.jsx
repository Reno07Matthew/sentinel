import Icon from '../Icon.jsx'
import { useContext, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import Investigation from './Investigation.jsx'
import { Auth } from '../Auth.jsx'
import { Badge, date, Feedback, IncidentFields, label, reference, statuses, useResource, useSubmit } from './shared.jsx'

function Assignment({ item, pending, onSubmit }) {
  const { data, error } = useResource('users')
  const [selected, setSelected] = useState(item.assignedAnalyst?._id ?? '')
  const analysts = data?.filter(account => account.active && account.role === 'ANALYST')
  const choice = analysts?.find(account => account.id === selected)
  return <section className="panel">
    <h2>Assignment</h2>
    {!data ? <Feedback error={error} /> : !analysts.length ? 'No active analysts available.' :
      <form onSubmit={onSubmit}>
        <label>Assigned analyst
          <select name="assignedAnalyst" value={choice?.id ?? ''} onChange={event => setSelected(event.target.value)} required>
            <option value="">Select an analyst</option>
            {analysts.map(account => <option key={account.id} value={account.id}>{account.name} · {account.email}</option>)}
          </select>
        </label>
        {choice && <div className="address">{choice.email}</div>}
        <button disabled={pending || !choice || selected === item.assignedAnalyst?._id}>{item.assignedAnalyst ? 'Reassign' : 'Assign analyst'}</button>
      </form>}
  </section>
}

function Workflow({ item, admin, pending, update }) {
  const next = statuses[statuses.indexOf(item.status) + 1]
  const finished = ['CLOSED', 'RESOLVED'].includes(item.status)
  if (finished && !admin) return null
  return <section className="panel">
    <h2>Workflow</h2>
    {next === 'TRIAGED' && !item.assignedAnalyst ? 'Assign an active analyst before triage.' :
      next && <form onSubmit={update('/status')}>
        <input type="hidden" name="status" value={next} />
        {next === 'RESOLVED' && <label>Resolution
          <textarea name="resolution" minLength={12} maxLength={3000} required rows={4} />
          <span>Describe the remediation in at least two words and 12 characters.</span>
        </label>}
        <button disabled={pending}>{next === 'CLOSED' ? 'Close incident' : 'Move to ' + label(next)}</button>
      </form>}
    {finished && <form onSubmit={update('/status')}>
      <input type="hidden" name="status" value="INVESTIGATING" />
      <label>Reason for reopening<textarea rows={3} name="reason" maxLength={1000} required /></label>
      <button disabled={pending} className="secondary">Reopen for investigation</button>
    </form>}
  </section>
}

function Timeline({ path }) {
  const { data, error } = useResource(path + '/timeline')
  return <section className="panel">
    <h2>Activity timeline</h2>
    {!data ? <Feedback error={error} /> : <ol className="timeline">
      {data.slice().reverse().map((event, index) => <li key={index}>
        <div className="bar">
          <b><Icon name="clock" />{label(event.type)} · {event.actorName}</b>
          <time dateTime={event.timestamp}>{date(event.timestamp)}</time>
        </div>
        <div className="prose">{event.detail}</div>
      </li>)}
    </ol>}
  </section>
}

const sections = { overview: 'Overview', evidence: 'Evidence', notes: 'Investigation notes', timeline: 'Activity timeline' }

function Record({ path, refresh, view, page, setPage }) {
  const { user } = useContext(Auth)
  const { data: item, error } = useResource(path)
  const { submit, pending, error: updateError } = useSubmit()
  const [editing, setEditing] = useState(false)
  if (!item) return <Feedback error={error} />
  const admin = user.role === 'ADMIN'
  const closed = item.status === 'CLOSED'
  const writable = !closed && (admin || item.assignedAnalyst?._id === user.id)

  function update(suffix) {
    return submit(async (fields, mutate) => {
      await mutate(path + suffix, { ...fields, version: item.version }, 'PATCH')
      refresh()
    })
  }

  return <>
    <div className="actions summary">
      <code>{reference(item._id)}</code>
      <Badge value={item.severity} />
      <Badge value={item.status} />
    </div>
    <h1>{item.title}</h1>
    <div className="sections" role="navigation" aria-label="Incident sections">
      {Object.entries(sections).map(([key, name]) =>
        <Link key={key} to={'?view=' + key} aria-current={view === key ? 'page' : undefined}>{name}</Link>)}
    </div>
    {updateError && <Feedback error={updateError} />}
    {view === 'timeline' && <Timeline path={path} />}
    {(view === 'notes' || view === 'evidence') &&
      <Investigation item={item} path={path} collection={view} writable={writable}
        refresh={refresh} page={page} setPage={setPage} />}
    {view === 'overview' && <div className="record">
      <div className="body">
        <section className="panel">
          <div className="bar">
            <h2>Incident details</h2>
            {writable && !editing && <button className="secondary" onClick={() => setEditing(true)}><Icon name="edit" />Edit details</button>}
          </div>
          {editing ? <form onSubmit={update('')}>
            <IncidentFields item={item} />
            <div className="actions">
              <button disabled={pending}>Save changes</button>
              <button type="button" className="secondary" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </form> : <>
            <h3>Description</h3><div className="prose">{item.description}</div>
            <dl>
              <div><dt>Category</dt><dd>{label(item.category)}</dd></div>
              <div><dt>Affected asset</dt><dd>{item.affectedAsset}</dd></div>
              <div><dt>Reported by</dt><dd>{item.reportedBy?.name ?? 'Former user'}</dd></div>
              <div><dt>Assigned analyst</dt><dd>{item.assignedAnalyst?.name ?? 'Unassigned'}</dd></div>
              <div><dt>Reported</dt><dd>{date(item.createdAt)}</dd></div>
              <div><dt>Last updated</dt><dd>{date(item.updatedAt)}</dd></div>
            </dl>
            {item.resolvedAt && <>
              <h2>Resolved · {date(item.resolvedAt)}</h2>
              <div className="prose">{item.resolution}</div>
            </>}
          </>}
        </section>
      </div>
      <aside>
        {admin && !closed && <Assignment item={item} pending={pending || editing} onSubmit={update('/assign')} />}
        {(admin || writable) ? <Workflow item={item} admin={admin} pending={pending || editing} update={update} /> :
          <section className="panel">Read only. {closed ? 'An administrator must reopen this incident.' : 'The assigned analyst or an administrator can update this incident.'}</section>}
      </aside>
    </div>}
  </>
}

export default function IncidentDetail() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const requested = params.get('view')
  const view = Object.hasOwn(sections, requested) ? requested : 'overview'
  return <Detail key={id + view} id={id} view={view} />
}

function Detail({ id, view }) {
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  return <main className="incidents">
    <Link className="back-link" to="/incidents"><Icon name="back" />Back to incidents</Link>
    {/^[a-f\d]{24}$/i.test(id) ?
      <Record key={revision} view={view} page={page} setPage={setPage} path={'incidents/' + id} refresh={() => setRevision(value => value + 1)} /> :
      <div role="alert">Incident not found.</div>}
  </main>
}
