import { useState } from 'react'
import { ArrowUpRight, Heart, Plus, Search, Trash2 } from 'lucide-react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/Auth.jsx'
import { api, queryString, useResource } from '../services/api.js'
import { categories, currency, ErrorNote, furnitureCategories, Media, Modal, PageIntro, Resource, styles } from '../components/UI.jsx'
import CatalogForm from '../components/CatalogForm.jsx'

function SearchField({ value, onChange, placeholder }) {
  return <label className="search-field"><Search size={18} />
    <input aria-label={placeholder} placeholder={placeholder} type="search" maxLength={120} value={value}
      onChange={event => onChange(event.target.value)} /></label>
}

export function Gallery() {
  const [params, setParams] = useSearchParams()
  const category = categories.includes(params.get('category')) ? params.get('category') : ''
  const style = styles.includes(params.get('style')) ? params.get('style') : ''
  const q = (params.get('q') || '').slice(0, 120)
  const results = useResource('/designs' + queryString({ category, style, q }))
  const { user } = useAuth()
  const favoriteState = useResource(user ? '/favorites' : null)
  const [changes, setChanges] = useState({})
  const [pending, setPending] = useState([])
  const [active, setActive] = useState(null)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const location = useLocation()
  const saved = id => changes[user?.id + ':' + id] ?? Boolean(favoriteState.data?.some(item => item.id === id))

  function update(key, value) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  async function toggle(item) {
    if (!user) {
      navigate('/login', { state: { from: location.pathname + location.search } })
      return
    }
    const adding = !saved(item.id)
    setError('')
    setPending(ids => [...ids, item.id])
    try {
      await api('/favorites/' + item.id, { method: adding ? 'PUT' : 'DELETE' })
      setChanges(items => ({ ...items, [user.id + ':' + item.id]: adding }))
    } catch (problem) {
      setError(problem.message)
    } finally {
      setPending(ids => ids.filter(id => id !== item.id))
    }
  }
  return <><PageIntro title="Design Gallery">
    Browse by room or style and save the interiors that inspire your next project.
  </PageIntro><section className="wrap listing">
      <div className="filter-bar">
        <SearchField value={q} onChange={value => update('q', value)} placeholder="Search designs" />
        <select aria-label="Design style" value={style} onChange={event => update('style', event.target.value)}>
          <option value="">All styles</option>{styles.map(item => <option key={item}>{item}</option>)}</select>
      </div>
      <div className="pills" aria-label="Room categories">
        {['', ...categories].map(item => <button type="button" key={item} aria-pressed={category === item}
          onClick={() => update('category', item)}>{item || 'All rooms'}</button>)}
      </div>
      <ErrorNote message={error || favoriteState.error} />
      <Resource state={results} empty="No designs match these filters.">{items =>
        <div className="listing-grid">{items.map(item => <article className="listing-card" key={item.id}>
          <div className="listing-photo">
            <button type="button" className="photo-button" onClick={() => setActive(item)} aria-label={'View ' + item.title}>
              <Media src={item.image} alt={item.title} /></button>
            <button type="button" className={'icon-button favorite ' + (saved(item.id) ? 'saved' : '')}
              disabled={pending.includes(item.id) || favoriteState.loading} onClick={() => toggle(item)}
              aria-label={(saved(item.id) ? 'Remove ' : 'Save ') + item.title} aria-pressed={saved(item.id)}>
              <Heart size={19} fill={saved(item.id) ? 'currentColor' : 'none'} /></button>
          </div>
          <div className="listing-copy"><p className="eyebrow">{item.category} · {item.style}</p>
            <h2><button type="button" className="plain-button" onClick={() => setActive(item)}>{item.title}</button></h2>
            <p>{item.description}</p></div>
        </article>)}</div>}
      </Resource>
      {active && <Modal title={active.title} onClose={() => setActive(null)}>
        <Media className="dialog-image" src={active.image} alt={active.title} />
        <p>{active.description}</p><Link className="button dark" to={'/studio?category=' + encodeURIComponent(active.category)}>
          Plan this room type <ArrowUpRight size={16} /></Link>
      </Modal>}
    </section></>
}

export function Furniture() {
  const { user } = useAuth()
  const canManage = user?.role === 'admin'
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('')
  const [maxPrice, setMaxPrice] = useState('')
  const [active, setActive] = useState(null)
  const [creating, setCreating] = useState(false)
  const [removing, setRemoving] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const results = useResource('/furniture' + queryString({ q, category, max_price: maxPrice }))

  async function remove() {
    setBusy(true)
    setError('')
    try {
      await api('/admin/furniture/' + removing.id, { method: 'DELETE' })
      setRemoving(null)
      setMessage('Furniture removed from the catalog.')
      results.reload()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  return <><PageIntro title="Furniture Collections">
    Browse furniture, compare prices and add pieces directly to your room plan.
  </PageIntro><section className="wrap listing">
      <div className="filter-bar">
        <SearchField value={q} onChange={setQ} placeholder="Search furniture" />
        <select aria-label="Furniture category" value={category} onChange={event => setCategory(event.target.value)}>
          <option value="">All categories</option>{furnitureCategories.map(item => <option key={item}>{item}</option>)}</select>
        <select aria-label="Maximum price" value={maxPrice} onChange={event => setMaxPrice(event.target.value)}>
          <option value="">Any price</option><option value="10000">Up to ₹10,000</option>
          <option value="20000">Up to ₹20,000</option><option value="40000">Up to ₹40,000</option></select>
        {canManage && <button className="button dark" type="button" onClick={() => { setMessage(''); setCreating(true) }}>
          <Plus size={16} /> Add furniture
        </button>}
      </div>
      {message && <p className="notice success" role="status">{message}</p>}
      <Resource state={results} empty="No furniture matches these filters.">{items =>
        <div className="listing-grid">{items.map(item => <article className="listing-card" key={item.id}>
          <button type="button" className={'photo-button product-photo' +
            (item.title.trim().toLowerCase() === 'rolling chair' ? ' rolling-chair-thumbnail' : '')}
            onClick={() => setActive(item)} aria-label={'View ' + item.title}>
            <Media src={item.image} alt={item.title} /></button>
          <div className="listing-copy"><p className="eyebrow">{item.category}</p><h2>{item.title}</h2>
            <div className="product-bottom"><strong>{currency.format(item.price)}</strong>
              <Link className="text-link action-shimmer" to="/studio" state={{ addItem: item }}>Add to room <ArrowUpRight size={15} /></Link>
              {canManage && <button className="icon-button danger" type="button" aria-label={'Delete ' + item.title + ' from catalog'}
                onClick={() => { setError(''); setMessage(''); setRemoving(item) }}><Trash2 size={16} /></button>}</div>
          </div>
        </article>)}</div>}
      </Resource>
      {active && <Modal title={active.title} onClose={() => setActive(null)}>
        <Media className="dialog-image product-photo" src={active.image} alt={active.title} />
        <p>{active.description}</p><p><strong>{currency.format(active.price)}</strong></p>
        <Link className="button dark" to="/studio" state={{ addItem: active }}>Add to room <ArrowUpRight size={16} /></Link>
      </Modal>}
      {canManage && creating && <CatalogForm group="furniture" onClose={() => setCreating(false)}
        onSaved={() => { setCreating(false); setMessage('Furniture added to the catalog.'); setQ(''); setCategory(''); setMaxPrice(''); results.reload() }} />}
      {canManage && removing && <Modal title="Delete furniture from the catalog?" onClose={() => !busy && setRemoving(null)}>
        <p>{removing.title} will disappear from the catalog. Pieces already placed in rooms will stay in those layouts.</p>
        <ErrorNote message={error} />
        <div className="signout-actions">
          <button className="button outline" type="button" disabled={busy} onClick={() => setRemoving(null)}>Cancel</button>
          <button className="button dark" type="button" disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Delete furniture'}</button>
        </div>
      </Modal>}
    </section></>
}
