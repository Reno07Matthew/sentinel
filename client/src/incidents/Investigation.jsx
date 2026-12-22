import Icon from '../Icon.jsx'
import { useState } from 'react'
import { date, Feedback, useResource, useSubmit } from './shared.jsx'

const types = {
  IP_ADDRESS: ['IP address', 'IPv4 or IPv6 address without a port or prefix.', 45],
  DOMAIN: ['Domain', 'Use a hostname such as mail.example.org, without a scheme or path.', 253],
  URL: ['URL', 'Enter a full HTTP or HTTPS URL without credentials. Stored as plain text.', 2048],
  FILE_HASH: ['File hash', 'MD5, SHA-1 or SHA-256 in hexadecimal (32, 40 or 64 characters).', 64],
  LOG_ENTRY: ['Log entry', 'Paste the relevant log lines. Remove secrets first.', 4000],
  OTHER: ['Other', 'Enter the observed value as plain text.', 4000],
}

function valid(type, value) {
  if (!value.trim() || value.length > types[type][2]) return false
  if (type === 'FILE_HASH') return [32, 40, 64].includes(value.length) && /^[a-f\d]+$/i.test(value)
  if (type === 'DOMAIN') {
    const labels = value.split('.')
    return labels.length >= 2 && /[a-z]/i.test(labels.at(-1)) &&
      labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  }
  if (type === 'IP_ADDRESS') {
    if (value.includes(':')) return /^[\da-f:.]+$/i.test(value) && URL.canParse('http://[' + value + ']/')
    const parts = value.split('.')
    return parts.length === 4 && parts.every(part =>
      /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255)
  }
  if (type === 'URL') {
    if (!/^https?:\/\/[^/?#]/i.test(value) || /[\s\\\x00-\x1f\x7f]/.test(value) || !URL.canParse(value)) return false
    const url = new URL(value)
    return !url.username && !url.password &&
      (valid('DOMAIN', url.hostname) || valid('IP_ADDRESS', url.hostname.replace(/^\[|\]$/g, '')))
  }
  return true
}

function EvidenceFields() {
  const [type, setType] = useState('IP_ADDRESS')
  const [length, setLength] = useState(0)
  const [, hint, max] = types[type]
  return <>
    <label>Evidence type
      <select name="type" value={type} onChange={event => setType(event.target.value)}>
        {Object.entries(types).map(([key, [name]]) => <option value={key} key={key}>{name}</option>)}
      </select>
    </label>
    <label>Title<input name="title" required maxLength={160} /></label>
    <label>Evidence value
      <textarea name="value" rows={4} required aria-describedby="value-hint" aria-invalid={length > max}
        onChange={event => setLength(event.target.value.length)}
        spellCheck={false} autoCapitalize="off" autoComplete="off" />
    </label>
    <div id="value-hint" className="hint">{hint}</div>
    {length > max && <div role="alert">Value too long. Enter at most {max} characters ({length} supplied).</div>}
    <label>Description (optional)<textarea rows={3} name="description" maxLength={1000} /></label>
  </>
}

function EvidenceValue({ value }) {
  const [message, setMessage] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setMessage('Copied')
    } catch {
      setMessage('Clipboard unavailable. Select the text to copy it.')
    }
  }
  return <>
    <pre>{value}</pre>
    <div className="actions">
      <button type="button" className="secondary" onClick={copy}><Icon name="copy" />Copy value</button>
      <span role="status">{message}</span>
    </div>
  </>
}

export default function Investigation({ item, path, collection, writable, refresh, page, setPage }) {
  const evidence = collection === 'evidence'
  const endpoint = path + '/' + collection
  const [attempt, setAttempt] = useState(0)
  const { data, error } = useResource(endpoint + '?page=' + page + '&limit=10', attempt)
  const { pending, submit, error: failure } = useSubmit()
  const [invalid, setInvalid] = useState('')
  const action = evidence ? 'Add evidence' : 'Add note'

  async function append(fields, mutate) {
    if (!data || data.total >= data.capacity) return
    if (evidence && !valid(fields.type, fields.value)) {
      setInvalid('Check the evidence value. ' + types[fields.type][1])
      return
    }
    setInvalid('')
    await mutate(endpoint, { ...fields, version: item.version })
    setPage(Math.ceil((data.total + 1) / data.limit))
    refresh()
  }

  let restriction
  if (item.status === 'CLOSED') restriction = 'Read only. An administrator must reopen this incident before records can be added.'
  else if (!writable) restriction = 'Read only. Only the assigned analyst or an administrator can add records.'
  const full = data && data.total >= data.capacity

  return <div className="record investigation">
    <section className="panel">
      {!data ? <Feedback error={error} retry={() => setAttempt(value => value + 1)} /> : <>
        <div className="bar">
          <h2>{evidence ? 'Evidence' : 'Investigation notes'}</h2>
          <span className="hint" role="status">{data.total} of {data.capacity} records</span>
        </div>
        {!data.total && <div className="empty">{evidence ? 'No evidence collected yet.' : 'No investigation notes yet.'}</div>}
        <ol start={(page - 1) * data.limit + 1}>
          {data.items.map(entry => <li key={entry._id}>
            <div className="bar">
              <b>{entry.authorName}</b>
              <time dateTime={entry.createdAt}>{date(entry.createdAt)}</time>
            </div>
            {evidence ? <>
              <h3><span className="badge">{types[entry.type][0]}</span> {entry.title}</h3>
              <EvidenceValue value={entry.value} />
              {entry.description && <div className="prose">{entry.description}</div>}
            </> : <div className="prose">{entry.content}</div>}
          </li>)}
        </ol>
        {data.total > data.limit && <footer>
          <button disabled={pending || page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          Page {page} of {Math.ceil(data.total / data.limit)}
          <button disabled={pending || page * data.limit >= data.total} onClick={() => setPage(page + 1)}>Next</button>
        </footer>}
      </>}
    </section>
    <aside>
      <section className="panel">
        {restriction ? <div role="status">{restriction}</div> : <form onSubmit={submit(append)} onInput={() => setInvalid('')}>
          <h2>{action}</h2>
          <div className="hint">Saved entries cannot be edited or removed.</div>
          {evidence ? <EvidenceFields /> :
            <label>Investigation note<textarea name="content" required rows={6} maxLength={3000} /></label>}
          {invalid ? <div role="alert">{invalid}</div> : failure && <Feedback error={failure} />}
          {full && <div role="status">Record limit reached. All existing entries are preserved.</div>}
          <button disabled={pending || !data || full}>{pending ? 'Saving…' : action}</button>
        </form>}
      </section>
    </aside>
  </div>
}
