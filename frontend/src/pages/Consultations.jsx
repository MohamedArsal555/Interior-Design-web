import { useState } from 'react'
import { ArrowUpRight, Ellipsis, Pencil, Plus, Trash2 } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import CatalogForm from '../components/CatalogForm.jsx'
import { ErrorNote, Media, Modal, PageIntro, Resource } from '../components/UI.jsx'
import { useAuth } from '../context/Auth.jsx'
import { api, queryString, useResource } from '../services/api.js'

function todayInIndia() {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date())
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return [fields.year, fields.month, fields.day].join('-')
}

function BookingForm({ designer, onClose }) {
  const [day, setDay] = useState('')
  const [time, setTime] = useState('')
  const [status, setStatus] = useState({ waiting: false, error: '', done: false })
  const available = useResource(day ? '/designers/' + designer.id + '/availability' + queryString({ day }) : null)

  async function submit(event) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setStatus({ waiting: true, error: '', done: false })
    try {
      await api('/bookings', { method: 'POST', data: { ...data, designer_id: designer.id } })
      setStatus({ waiting: false, error: '', done: true })
    } catch (problem) {
      setStatus({ waiting: false, error: problem.message, done: false })
      if (problem.status === 409) {
        setTime('')
        available.reload()
      }
    }
  }

  return <Modal title={status.done ? 'Consultation requested' : 'Meet with ' + designer.name} onClose={() => !status.waiting && onClose()}>
    {status.done ? <><p>Your request is pending. Check My studio for its status.</p>
      <Link className="button dark" to="/dashboard">Go to My studio <ArrowUpRight size={16} /></Link></>
      : <form className="stack" onSubmit={submit}>
        <label>Preferred date<input name="day" type="date" min={todayInIndia()} value={day} required
          onChange={event => { setDay(event.target.value); setTime('') }} /></label>
        <label>Available times (IST)<select name="time" required value={time} onChange={event => setTime(event.target.value)}
          disabled={!available.data?.length}>
          <option value="">{!day ? 'Choose a date first' : available.loading ? 'Checking availability…' :
            !available.data?.length ? 'No available times' : 'Choose a time'}</option>
          {available.data?.map(item => <option key={item}>{item}</option>)}
        </select></label>
        <label>What would you like help with?<textarea name="message" maxLength={1200} rows={3} placeholder="Tell us about your room or project." /></label>
        <ErrorNote message={status.error || available.error} />
        {available.error && <button type="button" className="plain-button" onClick={available.reload}>Check availability again</button>}
        <button className="button dark" type="submit" disabled={!time || status.waiting}>{status.waiting ? 'Sending…' : 'Request consultation'}</button>
      </form>}
  </Modal>
}

function DeleteDesigner({ designer, onClose, onDeleted }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    setBusy(true)
    setError('')
    try {
      await api('/admin/designers/' + designer.id, { method: 'DELETE' })
      onDeleted()
    } catch (problem) {
      setError(problem.message)
      setBusy(false)
    }
  }

  return <Modal title="Delete designer profile?" onClose={() => !busy && onClose()}>
    <p>{designer.name} will be removed from Consultations. Existing bookings will be kept.</p>
    <ErrorNote message={error} />
    <div className="signout-actions">
      <button className="button outline" type="button" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="button dark" type="button" disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Delete profile'}</button>
    </div>
  </Modal>
}

export default function Consultations() {
  const designers = useResource('/designers')
  const [active, setActive] = useState(null)
  const [actionsFor, setActionsFor] = useState(null)
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [message, setMessage] = useState('')
  const { user, loading } = useAuth()
  const isAdmin = user?.role === 'admin'
  const navigate = useNavigate()
  const location = useLocation()
  return <><PageIntro label="DESIGNER CONSULTATIONS" title="A fresh eye for your space.">
    Choose a designer and request a one-to-one consultation about your room.
  </PageIntro><section className="wrap listing">
    {isAdmin && <div className="designer-toolbar">
      <button type="button" className="button dark" onClick={() => setEditing({})}><Plus size={18} /> Add designer</button>
    </div>}
    {message && <p className="notice success" role="status">{message}</p>}
    <Resource state={designers} empty="There are no available designers right now.">{items => <div className="listing-grid">
      {items.map(item => <article className="designer-card panel" key={item.id}>
        {isAdmin && <div className="designer-actions" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setActionsFor(null)
        }} onKeyDown={event => {
          if (event.key === 'Escape' && actionsFor === item.id) {
            event.currentTarget.querySelector('button').focus()
            setActionsFor(null)
          }
        }}>
          <button type="button" className="icon-button" aria-label={'Actions for ' + item.name}
            aria-expanded={actionsFor === item.id} onClick={() => setActionsFor(actionsFor === item.id ? null : item.id)}>
            <Ellipsis size={19} />
          </button>
          {actionsFor === item.id && <div className="designer-action-list">
            <button type="button" onClick={() => { setActionsFor(null); setEditing({ item }) }}><Pencil size={15} /> Edit profile</button>
            <button type="button" className="danger" onClick={() => { setActionsFor(null); setDeleting(item) }}><Trash2 size={15} /> Delete profile</button>
          </div>}
        </div>}
        {item.image ? <Media className="avatar" src={item.image} alt={item.name} /> :
          <div className="avatar initials" aria-hidden="true">{item.name.split(' ').slice(0, 2).map(name => name[0]).join('')}</div>}
        <p className="eyebrow">{item.specialty}</p><h2>{item.name}</h2><p>{item.bio}</p>
        <button type="button" className="button outline" disabled={loading} onClick={() => {
          if (user) setActive(item)
          else navigate('/login', { state: { from: location.pathname } })
        }}>Request a consultation <ArrowUpRight size={16} /></button>
      </article>)}</div>}</Resource>
    {active && <BookingForm designer={active} onClose={() => setActive(null)} />}
    {isAdmin && editing && <CatalogForm group="designers" item={editing.item} onClose={() => setEditing(null)}
      onSaved={() => { setEditing(null); setMessage('Designer profile saved.'); designers.reload() }} />}
    {isAdmin && deleting && <DeleteDesigner designer={deleting} onClose={() => setDeleting(null)}
      onDeleted={() => { setDeleting(null); setMessage('Designer profile removed.'); designers.reload() }} />}
  </section></>
}
