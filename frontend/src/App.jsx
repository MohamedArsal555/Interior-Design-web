import { useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useMatch } from 'react-router-dom'
import { Footer, Sidebar } from './components/Layout.jsx'
import { PageIntro } from './components/UI.jsx'
import { useAuth } from './context/Auth.jsx'
import { AuthPage, Dashboard } from './pages/Account.jsx'
import Admin from './pages/Admin.jsx'
import { Furniture, Gallery } from './pages/Catalog.jsx'
import Consultations from './pages/Consultations.jsx'
import Home from './pages/Home.jsx'
import Studio from './pages/Studio.jsx'

function Protected({ children, admin = false }) {
  const { loading, user } = useAuth()
  const { pathname, search, hash } = useLocation()
  if (loading) return <p className="wrap notice">Loading your studio…</p>
  if (!user) return <Navigate to="/login" state={{ from: pathname + search + hash }} replace />
  if (admin && user.role !== 'admin') return <Navigate to="/dashboard" replace />
  return children
}

function Missing() {
  return <><PageIntro label="PAGE NOT FOUND" title="This room is empty">The page may have moved.</PageIntro>
    <div className="wrap listing"><Link className="button dark" to="/">Back to home</Link></div></>
}

export default function App() {
  const { loading, user } = useAuth()
  const { pathname, hash } = useLocation()
  const loginRoute = useMatch('/login')
  const registerRoute = useMatch('/register')
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('designspace-sidebar') === 'collapsed' } catch { return false }
  })
  const showNavigation = Boolean(user) && !loginRoute && !registerRoute
  function toggleSidebar() {
    setCollapsed(value => {
      const next = !value
      try { localStorage.setItem('designspace-sidebar', next ? 'collapsed' : 'expanded') } catch {}
      return next
    })
  }
  useEffect(() => {
    if (loading) return
    const section = hash && document.getElementById(hash.slice(1))
    if (section) {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      section.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
  }, [pathname, hash, loading, user])

  const routes = (
    <main id="main-content">
      <Routes>
        <Route path="/" element={<Protected><Home /></Protected>} />
        <Route path="/gallery" element={<Protected><Gallery /></Protected>} />
        <Route path="/furniture" element={<Protected><Furniture /></Protected>} />
        <Route path="/studio" element={<Protected><Studio /></Protected>} />
        <Route path="/studio/:roomId" element={<Protected><Studio /></Protected>} />
        <Route path="/preview" element={<Protected><Studio preview /></Protected>} />
        <Route path="/consultations" element={<Protected><Consultations /></Protected>} />
        <Route path="/login" element={<AuthPage key="login" mode="login" />} />
        <Route path="/register" element={<AuthPage key="register" mode="register" />} />
        <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
        <Route path="/admin" element={<Protected admin><Admin /></Protected>} />
        <Route path="*" element={<Protected><Missing /></Protected>} />
      </Routes>
    </main>
  )

  return <>
    <a className="sr-only skip-link" href="#main-content">Skip to content</a>
    {showNavigation ? (
      <div className={'app-shell' + (collapsed ? ' is-collapsed' : '')}>
        <Sidebar collapsed={collapsed} onToggle={toggleSidebar} />
        <div className="app-workspace">
          {routes}
          <Footer />
        </div>
      </div>
    ) : routes}
  </>
}
