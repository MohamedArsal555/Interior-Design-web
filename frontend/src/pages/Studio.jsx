import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Box, Grid2X2, Plus, RotateCw, Save, Trash2 } from 'lucide-react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import RoomPlan from '../components/RoomPlan.jsx'
import { categories, ErrorNote, PageIntro } from '../components/UI.jsx'
import { useAuth } from '../context/Auth.jsx'
import { saveWithChairModels, useResource } from '../services/api.js'
import { findPlacement, finishes, fits, footprints, furnitureModel, makeRoom, palettes, payload, readDraft, writeDraft } from '../services/room.js'

const Room3D = lazy(() => import('../components/Room3D.jsx'))
const steps = [
  [ArrowLeft, 'Move left', -.12, 0], [ArrowUp, 'Move back', 0, -.12],
  [ArrowDown, 'Move forward', 0, .12], [ArrowRight, 'Move right', .12, 0],
]

export default function Studio({ preview = false }) {
  const { user, loading } = useAuth()
  const { roomId } = useParams()
  const location = useLocation()
  const requestedCategory = new URLSearchParams(location.search).get('category') || ''
  const resource = useResource(!loading && user && roomId ? '/rooms/' + roomId : null)
  if (loading) return <p className="wrap notice">Loading studio…</p>
  if (roomId && !user) return <Navigate to="/login" state={{ from: location.pathname }} replace />
  if (resource.error) return <section className="wrap listing"><ErrorNote message={resource.error} />
    <Link className="button outline" to="/dashboard">Back to my studio</Link></section>
  if (roomId && resource.loading) return <p className="wrap notice">Loading your room…</p>
  return <Editor key={[roomId, user?.id, requestedCategory, preview].join(':')} initial={resource.data}
    preview={preview} user={user} />
}

function Editor({ initial, preview, user }) {
  const location = useLocation()
  const navigate = useNavigate()
  const category = new URLSearchParams(location.search).get('category')
  const fresh = new URLSearchParams(location.search).get('new') === '1'
  const [room, setRoom] = useState(() => {
    const draft = readDraft(user?.id, initial?.id)
    if (initial) return draft || initial
    if (fresh) return makeRoom()
    if (categories.includes(category)) return draft?.category === category && !draft.id ? draft : makeRoom(category)
    return draft || makeRoom()
  })
  const [view, setView] = useState('plan')
  const [selected, setSelected] = useState(null)
  const [piece, setPiece] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const inventory = useResource('/furniture')
  const latest = useRef(room)
  const handledItem = useRef(null)
  const current = room.furniture.find(item => item.key === selected)
  const chosenPiece = inventory.data?.find(item => String(item.id) === piece)
  const is3D = preview || view === '3d'

  useEffect(() => {
    latest.current = room
    writeDraft(room, user?.id)
  }, [room, user?.id])

  useEffect(() => {
    if (!fresh) return
    setRoom(makeRoom())
    setSelected(null)
    setView('plan')
    setError('')
    setMessage('')
    navigate('/studio', { replace: true })
  }, [fresh])

  function add(item) {
    if (!item || !Object.hasOwn(footprints, item.model)) {
      setError('This furniture model is unavailable. Choose another piece.')
      return
    }
    setError('')
    setMessage('')
    const existing = latest.current
    if (existing.furniture.length >= 24) {
      setError('This plan can hold up to 24 furniture pieces.')
      return
    }
    const key = globalThis.crypto?.randomUUID?.() ?? 'piece-' + Date.now() + '-' + Math.random().toString(36).slice(2)
    const piece = { key, label: item.title, model: furnitureModel(item.model, item.title), rotation: 0 }
    const candidate = findPlacement(piece, existing) || findPlacement({ ...piece, rotation: 90 }, existing)
    if (!candidate) {
      setError('There is no free space for this piece. Move furniture or make the room larger.')
      return
    }
    change({ furniture: [...existing.furniture, candidate] })
    setSelected(key)
    setMessage(item.title + ' added.')
  }

  useEffect(() => {
    if (!location.state?.addItem || handledItem.current === location.key) return
    handledItem.current = location.key
    add(location.state.addItem)
    navigate(location.pathname + location.search, { replace: true, state: null })
  }, [location.key])

  function change(patch) {
    setError('')
    setMessage('')
    const next = { ...latest.current, ...patch }
    latest.current = next
    setRoom(next)
  }

  function remove(key) {
    const furniture = latest.current.furniture
    const item = furniture.find(entry => entry.key === key)
    if (!item) return
    change({ furniture: furniture.filter(entry => entry.key !== key) })
    setSelected(null)
    setMessage(item.label + ' removed.')
  }

  function resize(dimension, value) {
    const next = { ...latest.current, [dimension]: Number(value) }
    if (next.furniture.some(item => !fits(item, next))) {
      setError('Furniture needs clearance. Move or remove pieces before making the room smaller.')
      return
    }
    change({ [dimension]: Number(value) })
  }

  function place(key, patch, quiet = false) {
    const existing = latest.current
    const item = existing.furniture.find(entry => entry.key === key)
    if (!item) return
    const candidate = { ...item, ...patch }
    if (!fits(candidate, existing)) {
      if (!quiet) setError('That position overlaps furniture or extends beyond the room.')
      return
    }
    change({ furniture: existing.furniture.map(entry => entry.key === key ? candidate : entry) })
  }

  function move(key, x, z, quiet) {
    place(key, { x: Math.round(x * 1000) / 1000, z: Math.round(z * 1000) / 1000 }, quiet)
  }

  async function save() {
    writeDraft(room, user?.id)
    if (!user) {
      navigate('/login', { state: { from: location.pathname + location.search } })
      return
    }
    if (room.name.trim().length < 2) {
      setError('Enter a room name with at least two characters.')
      return
    }
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const saved = await saveWithChairModels(room.id ? '/rooms/' + room.id : '/rooms',
        room.id ? 'PUT' : 'POST', payload(room))
      // Keep any edits made while the request was in flight.
      setRoom(previous => ({ ...previous, id: saved.id }))
      setMessage('Room saved to My studio.')
    } catch (problem) {
      setError(problem.message)
    } finally {
      setSaving(false)
    }
  }

  return <>
    <PageIntro label={preview ? '3D ROOM PREVIEW' : 'ROOM PLANNER'} title={preview ? 'Step inside your room.' : 'Make the room yours.'}>
      {preview ? 'Orbit, zoom and inspect your current room design.' : 'Set the finishes and arrange furniture, then see the same layout in 3D.'}
    </PageIntro>
    <section className="wrap studio-section">
      <div className="studio-toolbar">
        <div><strong>{room.name || 'Untitled room'}</strong><span>{room.width.toFixed(1)} × {room.depth.toFixed(1)} m</span></div>
        {preview ? <Link className="button outline" to={room.id ? '/studio/' + room.id : '/studio'}>Edit layout</Link>
          : <button type="button" className="button dark" onClick={save} disabled={saving}><Save size={16} /> {saving ? 'Saving…' : 'Save room'}</button>}
      </div>
      <ErrorNote message={error} />
      {message && <p className="notice success" role="status">{message}</p>}
      <div className={'studio-layout' + (preview ? ' preview-only' : '')}>
        <div className="studio-view">
          {!preview && <div className="view-tabs" aria-label="Room view">
            <button type="button" aria-pressed={!is3D} onClick={() => setView('plan')}><Grid2X2 size={16} /> Floor plan</button>
            <button type="button" aria-pressed={is3D} onClick={() => setView('3d')}><Box size={17} /> 3D preview</button>
          </div>}
          {is3D ? <Suspense fallback={<p className="notice">Preparing 3D preview…</p>}><Room3D room={room} /></Suspense>
            : <RoomPlan room={room} selected={selected} onSelect={setSelected} onMove={move} />}
          <div className="view-hint">{is3D ? 'Drag to orbit · Scroll or pinch to zoom' : 'Drag furniture to move it, or select a piece and use the placement controls.'}</div>
        </div>
        {!preview && <div className="studio-controls">
          <section><h2>Room details</h2>
            <label>Room name<input maxLength={100} value={room.name} onChange={event => change({ name: event.target.value })} /></label>
            <label>Room type<select value={room.category} onChange={event => change({ category: event.target.value })}>
              {categories.map(item => <option key={item}>{item}</option>)}</select></label>
            <div className="field-pair">
              {['width', 'depth'].map(name => <label key={name}>{name === 'width' ? 'Width' : 'Depth'}
                <select value={room[name]} onChange={event => resize(name, event.target.value)}>
                  {[...new Set([...Array.from({ length: 11 }, (_, index) => 3 + index * .5), room[name]])]
                    .sort((a, b) => a - b).map(value => <option key={value} value={value}>{value.toFixed(1)} m</option>)}
                </select></label>)}
            </div>
          </section>
          <section><h2>Finishes</h2>
            <span className="field-label">Wall colour</span>
            <div className="swatches">{palettes.map(([label, value]) => <button key={label} type="button"
              className="swatch" style={{ '--swatch': value }} title={label} aria-label={label + ' wall colour'}
              aria-pressed={room.wall === value} onClick={() => change({ wall: value })} />)}
              <input className="custom-color" type="color" value={room.wall} aria-label="Custom wall colour"
                onChange={event => change({ wall: event.target.value })} /></div>
            <label>Flooring<select value={room.floor} onChange={event => change({ floor: event.target.value })}>
              {Object.entries(finishes).map(([value, item]) => <option key={value} value={value}>{item.name}</option>)}
            </select></label>
          </section>
          <section><h2>Furniture</h2>
            <ErrorNote message={inventory.error} />
            {inventory.error && <button type="button" className="plain-button" onClick={inventory.reload}>Retry furniture catalog</button>}
            <div className="add-piece"><select aria-label="Choose furniture" value={piece} onChange={event => setPiece(event.target.value)}>
              <option value="">{inventory.loading ? 'Loading furniture…' : 'Choose a piece'}</option>
              {inventory.data?.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select><button type="button" className="button dark" aria-label="Add selected furniture" disabled={!chosenPiece}
              onClick={() => add(chosenPiece)}><Plus size={16} /> Add</button></div>
            <label>Placed furniture<select value={current?.key || ''} onChange={event => setSelected(event.target.value)}>
              <option value="">{room.furniture.length ? 'Select a placed piece' : 'No furniture in this room'}</option>{room.furniture.map((item, index) =>
                <option value={item.key} key={item.key}>{index + 1}. {item.label}</option>)}</select></label>
            {current && <div className="placement-actions">
              {steps.map(([Icon, label, x, z]) => <button type="button" className="icon-button" key={label} aria-label={label}
                onClick={() => move(current.key, current.x + x, current.z + z)}><Icon size={16} /></button>)}
              <button type="button" className="icon-button" aria-label="Rotate furniture"
                onClick={() => place(current.key, { rotation: (current.rotation + 90) % 360 })}><RotateCw size={16} /></button>
              <button type="button" className="button outline danger" aria-label={'Remove ' + current.label}
                onClick={() => remove(current.key)}><Trash2 size={16} /> Remove</button>
            </div>}
          </section>
          {room.id && <Link className="text-link" to="/dashboard">My saved rooms <ArrowRight size={16} /></Link>}
        </div>}
      </div>
    </section>
  </>
}
