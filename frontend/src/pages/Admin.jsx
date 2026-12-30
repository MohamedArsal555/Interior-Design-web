import { useState } from 'react'
import { Plus } from 'lucide-react'
import { currency, ErrorNote, Modal, PageIntro, Resource } from '../components/UI.jsx'
import { useAuth } from '../context/Auth.jsx'
import { api, useResource } from '../services/api.js'
import CatalogForm, { fieldsets } from '../components/CatalogForm.jsx'

const tabs = [['overview', 'Overview'], ['designs', 'Designs'], ['furniture', 'Furniture'], ['designers', 'Designers'],
['users', 'Users'], ['bookings', 'Bookings']]
const allowed = { pending: ['confirmed', 'cancelled'], confirmed: ['completed', 'cancelled'] }

function Overview({ state }) {
  return <Resource state={state}>{data => <>
    <div className="count-grid">{Object.entries(data.counts).map(([label, count]) => <article className="panel" key={label}>
      <p>{label}</p><strong>{count}</strong></article>)}</div>
    <div className="panel activity"><h2>Recent activity</h2>
      {data.activity.length ? <ul>{data.activity.map(item => <li key={item.id}><span>{item.action}</span>
        <time dateTime={item.created_at + 'Z'}>{new Date(item.created_at + 'Z').toLocaleString()}</time></li>)}</ul> :
        <p className="muted">Activity will appear here as people use the studio.</p>}
    </div>
  </>}</Resource>
}

export default function Admin() {
  const [tab, setTab] = useState('overview')
  const result = useResource('/admin/' + tab)
  const { user } = useAuth()
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function mutate(path, method, data, success) {
    setError('')
    setMessage('')
    setBusy(true)
    try {
      await api('/admin/' + path, { method, data })
      setDeleting(null)
      setMessage(success)
      result.reload()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  return <><PageIntro title="Studio administration">
    Manage the design catalog, furniture, designers, accounts and consultation requests.
  </PageIntro><section className="wrap listing">
      <div className="admin-toolbar">
        <div className="pills">{tabs.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} disabled={busy}
          onClick={() => { setTab(id); setError(''); setMessage('') }}>{label}</button>)}</div>
        {fieldsets[tab] && <button type="button" className="button dark" onClick={() => setEditing({})}><Plus size={17} /> Add entry</button>}
      </div>
      <ErrorNote message={!deleting && error} />
      {message && <p className="notice success" role="status">{message}</p>}
      {tab === 'overview' ? <Overview state={result} /> : <Resource state={result}>{items =>
        <div className="table-scroll"><table><thead><tr><th scope="col">
          {tab === 'bookings' ? 'Designer' : tab === 'users' ? 'Account' : 'Entry'}
        </th><th scope="col">Details</th><th scope="col">Actions</th></tr></thead>
          <tbody>{items.map(item => <tr key={item.id}>
            <th scope="row">{item.title || item.name || item.designer}</th>
            <td>{tab === 'users' ? item.email + ' · ' + item.role :
              tab === 'bookings' ? item.email + ' · ' + item.day + ' · ' + item.time + ' IST · ' + item.status :
                tab === 'furniture' ? item.category + ' · ' + currency.format(item.price) :
                  tab === 'designers' ? item.specialty + (item.active ? ' · Active' : ' · Inactive') : item.category + ' · ' + item.style}
              {tab === 'bookings' && item.message && <p className="booking-message">{item.message}</p>}
            </td>
            <td><div className="table-actions">
              {fieldsets[tab] && <><button type="button" className="plain-button" onClick={() => setEditing({ item })}>Edit</button>
                {(tab !== 'designers' || item.active) &&
                  <button type="button" className="plain-button danger" onClick={() => setDeleting(item)}>Delete</button>}</>}
              {tab === 'users' && item.id !== user.id && <button type="button" className="plain-button" disabled={busy}
                onClick={() => mutate('users/' + item.id, 'PATCH', { role: item.role === 'admin' ? 'user' : 'admin' }, 'Role updated.')}>
                {item.role === 'admin' ? 'Make user' : 'Make admin'}</button>}
              {tab === 'bookings' && allowed[item.status]?.map(status =>
                <button type="button" className="plain-button" key={status} disabled={busy}
                  onClick={() => mutate('bookings/' + item.id, 'PATCH', { status }, 'Booking updated.')}>
                  {{ confirmed: 'Confirm', completed: 'Complete', cancelled: 'Cancel' }[status]}</button>)}
            </div></td>
          </tr>)}</tbody></table></div>}</Resource>}
      {editing && <CatalogForm group={tab} item={editing.item} onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); setMessage('Entry saved.'); result.reload() }} />}
      {deleting && <Modal title="Delete this entry?" onClose={() => { if (!busy) { setDeleting(null); setError('') } }}>
        <p>{deleting.title || deleting.name}</p>
        {tab === 'designers' && <p>This removes the profile from Consultations. Existing bookings are kept.</p>}
        <ErrorNote message={error} />
        <button type="button" className="button dark" disabled={busy}
          onClick={() => mutate(tab + '/' + deleting.id, 'DELETE', undefined, tab === 'designers' ? 'Designer profile removed from Consultations.' : 'Entry deleted.')}>{busy ? 'Deleting…' : 'Delete entry'}</button>
      </Modal>}
    </section></>
}
