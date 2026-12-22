import { useContext, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import Icon from '../Icon.jsx'
import { api, Auth } from '../Auth.jsx'

export const statuses = ['REPORTED', 'TRIAGED', 'INVESTIGATING', 'CONTAINED', 'RESOLVED', 'CLOSED']
const severities = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']
const categories = ['PHISHING', 'MALWARE', 'UNAUTHORIZED_ACCESS', 'DATA_EXPOSURE', 'SUSPICIOUS_ACTIVITY', 'OTHER']
export const label = value => value[0].toUpperCase() + value.slice(1).toLowerCase().replaceAll('_', ' ')
export const reference = id => 'INC-' + id.slice(-8).toUpperCase()
export const date = value => new Date(value).toLocaleString()

export function Badge({ value }) {
  return <span className={'badge ' + value}>{label(value)}</span>
}

export function Select({ name, value = '', all = false }) {
  const options = { category: categories, severity: severities, status: statuses }[name]
  return <label>{label(name)}
    <select name={name} defaultValue={value} required={!all}>
      <option value="">{all ? 'All' : 'Choose ' + name}</option>
      {options.map(option => <option key={option} value={option}>{label(option)}</option>)}
    </select>
  </label>
}

export function IncidentFields({ item = {} }) {
  return <>
    <label>Title<input name="title" defaultValue={item.title} required maxLength={160} /></label>
    <div className="pair">
      <Select name="category" value={item.category} />
      <Select name="severity" value={item.severity} />
    </div>
    <label>Affected asset<input name="affectedAsset" defaultValue={item.affectedAsset} required maxLength={200} /></label>
    <label>Description<textarea name="description" defaultValue={item.description} required rows={5} maxLength={5000} /></label>
  </>
}

export function useResource(path, attempt = 0) {
  const { expire } = useContext(Auth)
  const [result, setResult] = useState({})
  useEffect(() => {
    if (!path) return
    let active = true
    api(path).then(data => {
      if (active) setResult({ path, data, attempt })
    }).catch(error => {
      if (!active) return
      if (error.cause === 401) return expire()
      setResult({ path, error, attempt })
    })
    return () => { active = false }
  }, [path, expire, attempt])
  return result.path === path && result.attempt === attempt ? result : {}
}

export function Feedback({ error, retry }) {
  if (!error) return <div role="status">Loading…</div>
  const messages = {
    403: 'You do not have permission for this action.',
    404: 'Incident not found or no longer accessible.',
  }
  const message = messages[error.cause] || (error.cause === 400 || error.cause === 409
    ? error.message : 'Request failed. Check your connection and try again.')
  return <div role="alert">{message}{' '}
    {![400, 403, 404].includes(error.cause) && <button type="button" onClick={retry ?? (() => location.reload())}>{retry ? 'Try again' : 'Reload'}</button>}
  </div>
}

export function useSubmit() {
  const { mutate } = useContext(Auth)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(null)
  function submit(action) {
    return async event => {
      event.preventDefault()
      if (pending) return
      setPending(true)
      setError(null)
      try {
        await action(Object.fromEntries(new FormData(event.currentTarget)), mutate)
      } catch (failure) {
        setError(failure)
      } finally {
        setPending(false)
      }
    }
  }
  return { pending, submit, error }
}

export function Pagination({ data: { page, total, limit }, noun }) {
  const [params, setParams] = useSearchParams()
  const pages = Math.ceil(total / limit)
  const last = Math.max(1, pages)
  useEffect(() => {
    if (page <= last) return
    const next = new URLSearchParams(params)
    next.set('page', last)
    setParams(next, { replace: true })
  }, [page, last, params, setParams])
  if (page > last) return <footer role="status">Loading last page…</footer>
  function go(number) {
    const next = new URLSearchParams(params)
    next.set('page', number)
    setParams(next)
  }
  return <footer>
    <span role="status">{total} {noun}{total === 1 ? '' : 's'}{pages > 0 && ' · Page ' + page + ' of ' + pages}</span>
    <div className="actions">
      <button className="secondary" disabled={page <= 1} onClick={() => go(page - 1)}><Icon name="back" />Previous</button>
      <button className="secondary" disabled={page >= pages || page >= 10000} onClick={() => go(page + 1)}>Next<Icon name="arrow" /></button>
    </div>
  </footer>
}
