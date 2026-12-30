import StudioVignette from '../components/StudioVignette.jsx'
import { useState } from 'react'
import { ArrowRight, ArrowUpRight, Eye, EyeOff, Heart, LayoutGrid, CalendarDays } from 'lucide-react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/Auth.jsx'
import { api, useResource } from '../services/api.js'
import { ErrorNote, Media, Modal, PageIntro, Resource, SectionTitle } from '../components/UI.jsx'

export function AuthPage({ mode }) {
  const joining = mode === 'register'
  const { authenticate, user, loading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const destination = location.state?.from
  const returnTo = typeof destination === 'string'
    && /^\/(?!\/)/.test(destination)
    && !/^\/(login|register)(\/|$|\?|#)/i.test(destination)
    ? destination
    : '/'
  const [visible, setVisible] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState('')
  if (user) return <Navigate replace to={returnTo} />

  async function submit(event) {
    event.preventDefault()
    setWaiting(true)
    setError('')
    const data = Object.fromEntries(new FormData(event.currentTarget))
    try {
      await authenticate(mode, data)
      navigate(returnTo, { replace: true })
    } catch (problem) {
      setError(problem.message)
    } finally {
      setWaiting(false)
    }
  }

  return <section className="auth-wrap auth-layout">
    <div className="auth-card">
      <div className="auth-art">
        <Media src="/images/bedroom.webp" alt="Warm, softly lit bedroom" eager />
        <div className="auth-orbit" aria-hidden="true"><span /><span /><span /></div>
        <div className="auth-art-copy"><span>DESIGNSPACE STUDIO</span><h2>A place for<br /><em>your ideas.</em></h2></div>
      </div>
      <div className="auth-content">
        <p className="eyebrow">{joining ? 'CREATE AN ACCOUNT' : 'YOUR STUDIO'}</p>
        <h1>{joining ? 'Make yourself at home.' : 'Welcome back.'}</h1>
        <p>{joining ? 'Save room plans, keep favourite designs and book consultations.' : 'Sign in to pick up where you left off.'}</p>
        <form onSubmit={submit} className="stack">
          {joining && <label>Name<input name="name" autoComplete="name" required minLength={2} maxLength={100} placeholder="Your name" /></label>}
          {joining && <label>Role<select name="role" defaultValue="user" required>
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select></label>}
          <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} placeholder="name@example.com" /></label>
          <label>Password<div className="password-field">
            <input name="password" type={visible ? 'text' : 'password'} autoComplete={joining ? 'new-password' : 'current-password'}
              required minLength={joining ? 10 : 1} maxLength={128} placeholder={joining ? 'At least 10 characters' : 'Your password'} />
            <button type="button" className="icon-button" aria-label={visible ? 'Hide password' : 'Show password'}
              onClick={() => setVisible(value => !value)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </div></label>
          <ErrorNote message={error} />
          <button className="button dark full" disabled={waiting || loading} type="submit">
            {waiting ? 'Please wait…' : joining ? 'Create account' : 'Sign in'} <ArrowRight size={17} /></button>
        </form>
        <p className="auth-switch">{joining ? 'Already have an account?' : 'New to DesignSpace?'}{' '}
          <Link to={joining ? '/login' : '/register'} state={location.state}>{joining ? 'Sign in' : 'Create an account'}</Link></p>
      </div>
    </div>
  </section>
}

export function Dashboard() {
  const rooms = useResource('/rooms')
  const favorites = useResource('/favorites')
  const bookings = useResource('/bookings')
  const { user, setUser } = useAuth()
  const [tab, setTab] = useState('rooms')
  const [confirm, setConfirm] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function perform(action, success) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await action()
      setConfirm(null)
      setMessage(success)
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  function editName(event) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    perform(async () => setUser(await api('/auth/me', { method: 'PATCH', data })), 'Profile updated.')
  }

  function changePassword(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = Object.fromEntries(new FormData(form))
    perform(async () => {
      await api('/auth/password', { method: 'PUT', data })
      form.reset()
    }, 'Password changed.')
  }

  function remove() {
    if (confirm.type === 'rooms') {
      perform(async () => {
        await api('/rooms/' + confirm.item.id, { method: 'DELETE' })
        try {
          const draft = JSON.parse(sessionStorage.getItem('designspace-room'))
          if (draft?.room.id === confirm.item.id) sessionStorage.removeItem('designspace-room')
        } catch {}
        rooms.reload()
      }, 'Room deleted.')
    } else {
      perform(async () => {
        await api('/bookings/' + confirm.item.id + '/cancel', { method: 'PATCH' })
        bookings.reload()
      }, 'Consultation cancelled.')
    }
  }

  return <><PageIntro className="studio-greeting" artwork={<StudioVignette />} label="MY STUDIO" title={'Hello, ' + user.name.split(' ')[0]}>Return to a room plan, revisit a favourite or check a consultation.</PageIntro>
    <section className="wrap listing">
      <div className="pills">{[['rooms', 'Saved rooms'], ['favorites', 'Favourites'], ['bookings', 'Consultations'], ['profile', 'Profile']].map(([id, label]) =>
        <button key={id} type="button" aria-pressed={tab === id} onClick={() => { setTab(id); setError(''); setMessage('') }}>{label}</button>)}</div>
      <ErrorNote message={error} />{message && <p className="notice success" role="status">{message}</p>}
      {tab === 'rooms' && <><SectionTitle title="Saved rooms"><Link className="button dark" to="/studio?new=1">New room <ArrowUpRight size={16} /></Link></SectionTitle>
        <Resource state={rooms} empty="Save a room in the planner to see it here.">{items => <div className="record-list">{items.map(item =>
          <article className="record" key={item.id}><LayoutGrid size={23} /><div><h3>{item.name}</h3><p>{item.category} · {item.width} × {item.depth} m</p></div>
            <Link className="text-link" to={'/studio/' + item.id}>Open <ArrowUpRight size={15} /></Link>
            <button type="button" className="plain-button danger" onClick={() => setConfirm({ type: 'rooms', item })}>Delete</button></article>)}</div>}</Resource></>}
      {tab === 'favorites' && <Resource state={favorites} empty="Save an interior from the gallery to see it here.">{items =>
        <div className="record-list">{items.map(item => <article className="record" key={item.id}><Heart size={23} />
          <div><h3>{item.title}</h3><p>{item.category} · {item.style}</p></div>
          <button type="button" className="plain-button danger" disabled={busy} onClick={() => perform(async () => {
            await api('/favorites/' + item.id, { method: 'DELETE' })
            favorites.reload()
          }, 'Favourite removed.')}>Remove</button></article>)}</div>}</Resource>}
      {tab === 'bookings' && <Resource state={bookings} empty="Consultations you request will appear here.">{items =>
        <div className="record-list">{items.map(item => <article className="record" key={item.id}><CalendarDays size={23} />
          <div><h3>{item.designer}</h3><p>{item.day} · {item.time} IST</p></div><span className="state-badge">{item.status}</span>
          {['pending', 'confirmed'].includes(item.status) && <button type="button" className="plain-button danger"
            onClick={() => setConfirm({ type: 'bookings', item })}>Cancel</button>}</article>)}</div>}</Resource>}
      {tab === 'profile' && <div className="settings-grid">
        <form className="panel stack" onSubmit={editName}><h2>Profile details</h2>
          <label>Name<input name="name" defaultValue={user.name} required minLength={2} maxLength={100} /></label>
          <label>Email<input value={user.email} readOnly /></label>
          <button type="submit" className="button dark" disabled={busy}>Save profile</button></form>
        <form className="panel stack" onSubmit={changePassword}><h2>Change password</h2>
          <label>Current password<input name="current_password" type="password" autoComplete="current-password" required maxLength={128} /></label>
          <label>New password<input name="new_password" type="password" autoComplete="new-password" required minLength={10} maxLength={128} /></label>
          <button type="submit" className="button dark" disabled={busy}>Change password</button></form>
      </div>}
      {confirm && <Modal title={confirm.type === 'rooms' ? 'Delete this room?' : 'Cancel this consultation?'} onClose={() => !busy && setConfirm(null)}>
        <p>{confirm.item.name || confirm.item.designer}</p><ErrorNote message={error} />
        <button type="button" className="button dark" onClick={remove} disabled={busy}>{busy ? 'Please wait…' : 'Confirm'}</button>
      </Modal>}
    </section></>
}
