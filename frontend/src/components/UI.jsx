import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Image as ImageIcon, X } from 'lucide-react'
import { Link } from 'react-router-dom'

export function Brand() {
  return <Link className="brand" to="/" aria-label="DesignSpace home">
    <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
    <span>Design<span>Space</span></span>
  </Link>
}

export function SectionTitle({ label, title, description, children }) {
  return <div className="section-head">
    <div>{label && <p className="eyebrow">{label}</p>}<h2>{title}</h2>
      {description && <p className="muted">{description}</p>}</div>
    {children}
  </div>
}

export function PageIntro({ label, title, children, className = '', artwork }) {
  return <header className={'page-intro wrap ' + className}>
    {artwork}
    {label && <p className="eyebrow">{label}</p>}<h1>{title}</h1><p>{children}</p>
  </header>
}

export function Media({ src, alt, className = '', eager = false }) {
  const [failed, setFailed] = useState('')
  if (!src || failed === src) {
    return <div className={'media-placeholder ' + className} role="img" aria-label={alt}><ImageIcon size={30} /></div>
  }
  return <img src={src} alt={alt} className={className} loading={eager ? 'eager' : 'lazy'}
    onError={() => setFailed(src)} />
}

export function ErrorNote({ message }) {
  return message ? <p className="notice error" role="alert">{message}</p> : null
}

export function Resource({ state, empty = 'Nothing to show yet.', children }) {
  if (state.error) return <div><ErrorNote message={state.error} />
    <button type="button" className="button outline" onClick={state.reload}>Try again</button></div>
  if (state.loading) return <p className="notice" role="status">Loading…</p>
  if (!state.data || (Array.isArray(state.data) && !state.data.length)) return <p className="notice">{empty}</p>
  return children(state.data)
}

export function Modal({ title, children, onClose }) {
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog ref={dialog} className="dialog" aria-label={title} onCancel={event => {
    event.preventDefault()
    onClose()
  }} onClick={event => {
    if (event.target !== event.currentTarget) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) onClose()
  }}>
    <div className="dialog-title"><h2>{title}</h2>
      <button className="icon-button" type="button" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
    </div>
    {children}
  </dialog>
}

export function TextLink({ to, children }) {
  return <Link className="text-link" to={to}>{children}<ArrowUpRight size={16} /></Link>
}

export const categories = ['Living room', 'Bedroom', 'Kitchen', 'Home office']
export const styles = ['Modern', 'Scandinavian', 'Minimalist', 'Contemporary']
export const furnitureCategories = ['Seating', 'Tables', 'Beds', 'Storage', 'Decor']
export const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
