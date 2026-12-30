import { useEffect, useRef, useState } from 'react'
import {
  Armchair, Box, CalendarDays, Home, Images, LogOut, Menu,
  ShieldCheck, UserRound, X,
} from 'lucide-react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/Auth.jsx'
import { Brand, ErrorNote } from './UI.jsx'

function SignOutDialog({ onClose, onConfirm, signingOut, error }) {
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog
    ref={dialog}
    className="signout-dialog"
    aria-labelledby="signout-dialog-title"
    onCancel={event => {
      event.preventDefault()
      if (!signingOut) onClose()
    }}
    onClick={event => {
      if (event.target !== event.currentTarget || signingOut) return
      const rect = event.currentTarget.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) onClose()
    }}
  >
    <div className="signout-icon" aria-hidden="true">
      <LogOut size={22} strokeWidth={1.9} />
    </div>
    <h2 id="signout-dialog-title">Sign out of DesignSpace?</h2>
    <p>Your saved room plans, favourites and consultations stay safely in your account. You can sign back in anytime.</p>
    <ErrorNote message={error} />
    <div className="signout-actions">
      <button type="button" className="signout-btn signout-cancel" disabled={signingOut} onClick={onClose}>
        Cancel
      </button>
      <button type="button" className="signout-btn signout-confirm" disabled={signingOut} onClick={onConfirm}>
        <LogOut size={16} strokeWidth={2} aria-hidden="true" />
        <span>{signingOut ? 'Signing out…' : 'Sign Out'}</span>
      </button>
    </div>
  </dialog>
}

const studioLinks = [
  ['/', 'Home', Home],
  ['/gallery', 'Gallery', Images],
  ['/studio', 'Room Planner', Box],
  ['/furniture', 'Furniture', Armchair],
  ['/consultations', 'Consultations', CalendarDays],
]

export function Sidebar() {
  const { user, logout } = useAuth()
  const [opened, setOpened] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const close = () => setOpened(false)

  useEffect(() => {
    if (!opened) return undefined
    const onKey = event => {
      if (event.key === 'Escape') setOpened(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [opened])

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

  return <>
    <header className="mobile-topbar">
      <Brand />
      <button
        className="icon-button nav-toggle"
        type="button"
        onClick={() => setOpened(value => !value)}
        aria-label={opened ? 'Close navigation' : 'Open navigation'}
        aria-expanded={opened}
        aria-controls="main-sidebar"
      >
        {opened ? <X size={19} /> : <Menu size={19} />}
      </button>
    </header>

    {opened && <div className="sidebar-backdrop" onClick={close} aria-hidden="true" />}

    <aside
      id="main-sidebar"
      className={'site-sidebar' + (opened ? ' open' : '')}
      aria-label="Sidebar navigation"
    >
      <div className="sidebar-head">
        <Brand />
        <button
          type="button"
          className="icon-button sidebar-close"
          onClick={close}
          aria-label="Close navigation"
        >
          <X size={18} />
        </button>
      </div>

      <nav className="sidebar-nav" aria-label="Main navigation">
        {studioLinks.map(([to, label, Icon]) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className="sidebar-link"
            title={label}
            aria-label={label}
            onClick={close}
          >
            <Icon size={18} strokeWidth={1.75} />
            <span className="nav-label">{label}</span>
          </NavLink>
        ))}

        {user?.role === 'admin' && (
          <NavLink
            to="/admin"
            className="sidebar-link"
            title="Admin"
            aria-label="Admin"
            onClick={close}
          >
            <ShieldCheck size={18} strokeWidth={1.75} />
            <span className="nav-label">Admin</span>
          </NavLink>
        )}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-account-row">
          <NavLink
            to="/dashboard"
            className="sidebar-link"
            title="My studio"
            aria-label="My studio"
            onClick={close}
          >
            <UserRound size={18} strokeWidth={1.75} />
            <span className="nav-label">My studio</span>
          </NavLink>

          <button
            type="button"
            className="sidebar-signout-icon"
            title="Sign out"
            aria-label="Sign out"
            aria-haspopup="dialog"
            onClick={() => {
              setError('')
              setConfirming(true)
            }}
          >
            <LogOut size={18} strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </aside>

    {confirming && user && <SignOutDialog
      signingOut={signingOut}
      error={error}
      onClose={() => !signingOut && setConfirming(false)}
      onConfirm={signOut}
    />}
  </>
}

export function Footer() {
  return <footer className="site-footer"><div className="wrap footer-inner">
    <div><Brand /><p>Interior inspiration and room planning.</p></div>
    <nav aria-label="Footer navigation">
      <Link to="/gallery">Gallery</Link><Link to="/studio">Room Planner</Link>
      <Link to="/consultations">Consultations</Link>
    </nav>
    <small>© {new Date().getFullYear()} DesignSpace</small>
  </div></footer>
}
