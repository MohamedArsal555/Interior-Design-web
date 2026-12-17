import { useState } from 'react'
import { ArrowUpRight, Menu, UserRound, X } from 'lucide-react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/Auth.jsx'
import { Brand, ErrorNote, Modal } from './UI.jsx'

const studioLinks = [
  ['/', 'Home'], ['/gallery', 'Gallery'], ['/studio', 'Room Planner'],
  ['/furniture', 'Furniture'], ['/consultations', 'Consultations'],
]

export function Header() {
  const { user, logout } = useAuth()
  const [opened, setOpened] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const close = () => setOpened(false)
  async function signOut() {
    if (signingOut) return
    setSigningOut(true)
    setError('')
    try {
      await logout()
      setConfirming(false)
      close()
      navigate('/login', { replace: true })
    } catch (problem) {
      setError(problem.message)
    } finally {
      setSigningOut(false)
    }
  }
  return <header className="site-header">
    <div className="nav-inner">
      <Brand />
      <button className="icon-button nav-toggle" type="button" onClick={() => setOpened(value => !value)}
        aria-label={opened ? 'Close navigation' : 'Open navigation'} aria-expanded={opened} aria-controls="main-nav">
        {opened ? <X /> : <Menu />}
      </button>
      <nav id="main-nav" className={opened ? 'nav open' : 'nav'} aria-label="Main navigation">
        {studioLinks.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'} onClick={close}>{label}</NavLink>)}
        {user?.role === 'admin' && <NavLink to="/admin" onClick={close}>Admin</NavLink>}
        {user ? <div className="account-links">
          <NavLink to="/dashboard" onClick={close}><UserRound size={16} /> My studio</NavLink>
          <button type="button" className="plain-button action-shimmer" aria-haspopup="dialog" onClick={() => {
            setError('')
            setConfirming(true)
          }}>Sign out</button>
        </div> : <Link className="button nav-signin" to="/login" onClick={close}>Sign in <ArrowUpRight size={15} /></Link>}
      </nav>
    </div>
    {confirming && user && <Modal title="Sign out of DesignSpace?" onClose={() => !signingOut && setConfirming(false)}>
      <p>You can sign in again to access your saved rooms and consultations.</p>
      <ErrorNote message={error} />
      <div className="signout-actions">
        <button type="button" className="button outline" disabled={signingOut} onClick={() => setConfirming(false)}>Cancel</button>
        <button type="button" className="button dark" disabled={signingOut} onClick={signOut}>{signingOut ? 'Signing out…' : 'Sign out'}</button>
      </div>
    </Modal>}
  </header>
}

export function Footer() {
  return <footer className="site-footer"><div className="wrap footer-inner">
    <div><Brand /><p>Interior inspiration and room planning.</p></div>
    <nav aria-label="Footer navigation">
      <Link to="/gallery">Gallery</Link><Link to="/studio">Room Planner</Link>
      <Link to="/consultations">Consultations</Link><Link to="/#about">About</Link>
    </nav>
    <small>© {new Date().getFullYear()} DesignSpace</small>
  </div></footer>
}
