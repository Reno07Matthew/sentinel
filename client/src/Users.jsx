import { useContext, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api, Auth } from './Auth.jsx'

export default function Users() {
  const { user, expire } = useContext(Auth)
  const [users, setUsers] = useState([])
  const [status, setStatus] = useState(user.role === 'ADMIN' ? 'loading' : 'denied')

  useEffect(() => {
    if (status !== 'loading') return
    let active = true
    api('users').then(data => {
      if (!active) return
      setUsers(data)
      setStatus('ready')
    }).catch(error => {
      if (!active) return
      if (error.cause === 401) return expire()
      setStatus(error.cause === 403 ? 'denied' : 'error')
    })
    return () => { active = false }
  }, [status, expire])

  return <main className="users">
    <small>Administration</small>
    <h1>Users</h1>
    {status === 'loading' && <div role="status">Loading users…</div>}
    {status === 'denied' && <section>
      <p className="warning" role="alert">Access denied. Administrator access required.</p>
      <footer><Link to="/dashboard">Return to dashboard</Link></footer>
    </section>}
    {status === 'error' && <div role="alert">Unable to load users. <button onClick={() => setStatus('loading')}>Try again</button></div>}
    {status === 'ready' && <section>
      <table aria-label="User accounts">
        <thead><tr><th>Account</th><th>Role</th><th>Status</th></tr></thead>
        <tbody>{users.map(account => <tr key={account.id}>
          <th scope="row">{account.name}<span>{account.email}</span></th>
          <td>{account.role}</td>
          <td><strong className={account.active ? 'ok' : 'warning'}>{account.active ? 'Active' : 'Inactive'}</strong></td>
        </tr>)}</tbody>
      </table>
    </section>}
  </main>
}
