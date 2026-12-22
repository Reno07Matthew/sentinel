import { Link } from 'react-router'
import { Badge, label, reference } from './shared.jsx'

const day = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' })
const time = new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', hour12: false })

export default function IncidentTable({ items, recent = false }) {
  return <table className="case-table" aria-label={recent ? 'Recently reported incidents' : 'Incidents'}>
    <thead>
      <tr><th>Incident</th><th>Severity</th><th>Status</th>{!recent && <th>Assigned to</th>}<th>Reported</th></tr>
    </thead>
    <tbody>
      {items.map(item => {
        const when = new Date(item.createdAt)
        return <tr key={item._id}>
          <th scope="row">
            <Link to={'/incidents/' + item._id}>{item.title}</Link>
            <div className="case-meta"><code>{reference(item._id)}</code> · {label(item.category)}</div>
            {!recent && <div className="asset">{item.affectedAsset}</div>}
          </th>
          <td><Badge value={item.severity} /></td>
          <td><Badge value={item.status} /></td>
          {!recent && <td className="owner"><span>Assigned to </span>{item.assignedAnalyst?.name ?? 'Unassigned'}</td>}
          <td><time dateTime={item.createdAt}>{day.format(when)} <span>{time.format(when)}</span></time></td>
        </tr>
      })}
    </tbody>
  </table>
}
