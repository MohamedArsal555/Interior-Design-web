import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Box, Grid2X2, Magnet, Redo2, Save, Undo2 } from 'lucide-react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import FurnitureInspector from '../components/FurnitureInspector.jsx'
import FurnitureLibrary from '../components/FurnitureLibrary.jsx'
import RoomPlan from '../components/RoomPlan.jsx'
import { categories, ErrorNote, PageIntro } from '../components/UI.jsx'
import { useAuth } from '../context/Auth.jsx'
import { saveWithChairModels, useResource } from '../services/api.js'
import {
  defaultDimensions, findPlacement, finishes, fits, footprints, furnitureModel,
  makeRoom, normalizeRotation, palettes, payload, readDraft, snapPlacement, writeDraft,
} from '../services/room.js'

const Room3D = lazy(() => import('../components/Room3D.jsx'))

export default function Studio({ preview = false }) {
  const { user, loading } = useAuth()
  const { roomId } = useParams()
  const location = useLocation()
  const requestedCategory = new URLSearchParams(location.search).get('category') || ''
  const resource = useResource(!loading && user && roomId ? '/rooms/' + roomId : null)
  if (loading) return <p className="wrap notice">Loading studio…</p>
  if (roomId && !user) return <Navigate to="/login" state={{ from: location.pathname }} replace />
  if (resource.error) {
    return (
      <section className="wrap listing">
        <ErrorNote message={resource.error} />
        <Link className="button outline" to="/dashboard">Back to my studio</Link>
      </section>
    )
  }
  if (roomId && resource.loading) return <p className="wrap notice">Loading your room…</p>
  return <Editor key={[roomId, user?.id, requestedCategory, preview].join(':')} initial={resource.data} preview={preview} user={user} />
}

function buildPlacedPiece(catalogItem, key) {
  const safeModel = furnitureModel(catalogItem.model)
  const [defW, defH, defD] = defaultDimensions[safeModel]
  const width = Number(catalogItem.width ?? catalogItem.model_asset?.width ?? defW)
  const height = Number(catalogItem.height ?? catalogItem.model_asset?.height ?? defH)
  const depth = Number(catalogItem.depth ?? catalogItem.model_asset?.depth ?? defD)
  return {
    key,
    furniture_id: catalogItem.id ?? null,
    label: catalogItem.title,
    model: safeModel,
    model_source: catalogItem.model_source || (catalogItem.model_asset ? 'uploaded_glb' : 'template'),
    model_asset: catalogItem.model_asset || null,
    width,
    height,
    depth,
    scale: 1,
    rotation: 0,
    color: null,
    material: 'default',
    locked: false,
  }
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
  const [past, setPast] = useState([])
  const [future, setFuture] = useState([])
  const [view, setView] = useState('plan')
  const [selected, setSelected] = useState(null)
  const [replacingKey, setReplacingKey] = useState(null)
  const [gridSnap, setGridSnap] = useState(false)
  const [wallSnap, setWallSnap] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const inventory = useResource('/furniture')
  const latest = useRef(room)
  const handledItem = useRef(null)

  const current = room.furniture.find(item => item.key === selected) || null
  const replaceTarget = room.furniture.find(item => item.key === replacingKey) || null
  const is3D = preview || view === '3d'

  useEffect(() => {
    latest.current = room
    writeDraft(room, user?.id)
  }, [room, user?.id])

  useEffect(() => {
    if (!fresh) return
    setRoom(makeRoom())
    setPast([])
    setFuture([])
    setSelected(null)
    setReplacingKey(null)
    setView('plan')
    setError('')
    setMessage('')
    navigate('/studio', { replace: true })
  }, [fresh, navigate])

  const commitRoom = useCallback((next, { recordHistory = true } = {}) => {
    setError('')
    setMessage('')
    if (recordHistory) {
      setPast(prev => [...prev.slice(-39), latest.current])
      setFuture([])
    }
    latest.current = next
    setRoom(next)
  }, [])

  function change(patch, opts) {
    commitRoom({ ...latest.current, ...patch }, opts)
  }

  const undo = useCallback(() => {
    setPast(prev => {
      if (!prev.length) return prev
      const previous = prev[prev.length - 1]
      setFuture(f => [latest.current, ...f.slice(0, 39)])
      latest.current = previous
      setRoom(previous)
      setError('')
      setMessage('Undid last change.')
      return prev.slice(0, -1)
    })
  }, [])

  const redo = useCallback(() => {
    setFuture(prev => {
      if (!prev.length) return prev
      const next = prev[0]
      setPast(p => [...p.slice(-39), latest.current])
      latest.current = next
      setRoom(next)
      setError('')
      setMessage('Redid change.')
      return prev.slice(1)
    })
  }, [])

  useEffect(() => {
    if (preview) return undefined
    const onKey = event => {
      const mod = event.ctrlKey || event.metaKey
      if (!mod || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return
      if (event.key.toLowerCase() === 'z' && !event.shiftKey) {
        event.preventDefault()
        undo()
      } else if ((event.key.toLowerCase() === 'z' && event.shiftKey) || event.key.toLowerCase() === 'y') {
        event.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [preview, undo, redo])

  function addOrReplace(item) {
    if (!item || !Object.hasOwn(footprints, furnitureModel(item.model))) {
      setError('This furniture model is unavailable. Choose another piece.')
      return
    }
    setError('')
    setMessage('')
    const existing = latest.current

    if (replacingKey) {
      const old = existing.furniture.find(entry => entry.key === replacingKey)
      if (!old) {
        setReplacingKey(null)
        return
      }
      const replacement = {
        ...buildPlacedPiece(item, old.key),
        x: old.x,
        z: old.z,
        rotation: normalizeRotation(old.rotation),
      }
      const others = existing.furniture.filter(entry => entry.key !== old.key)
      const placed = fits(replacement, existing, others)
        ? replacement
        : findPlacement(replacement, { ...existing, furniture: others })
      if (!placed) {
        setError('Not enough room space to replace with this larger piece.')
        return
      }
      commitRoom({
        ...existing,
        furniture: existing.furniture.map(entry => entry.key === old.key ? placed : entry),
      })
      setSelected(old.key)
      setReplacingKey(null)
      setMessage(`Replaced ${old.label} with ${item.title}.`)
      return
    }

    if (existing.furniture.length >= 24) {
      setError('This plan can hold up to 24 furniture pieces.')
      return
    }
    const key = globalThis.crypto?.randomUUID?.() ?? 'piece-' + Date.now() + '-' + Math.random().toString(36).slice(2)
    const piece = buildPlacedPiece(item, key)
    const candidate = findPlacement(piece, existing) || findPlacement({ ...piece, rotation: 90 }, existing)
    if (!candidate) {
      setError('There is no free space for this piece. Move furniture or make the room larger.')
      return
    }
    commitRoom({ ...existing, furniture: [...existing.furniture, candidate] })
    setSelected(key)
    setMessage(item.title + ' added.')
  }

  useEffect(() => {
    if (!location.state?.addItem || handledItem.current === location.key) return
    handledItem.current = location.key
    addOrReplace(location.state.addItem)
    navigate(location.pathname + location.search, { replace: true, state: null })
  }, [location.key])

  function remove(key) {
    const furniture = latest.current.furniture
    const item = furniture.find(entry => entry.key === key)
    if (!item) return
    commitRoom({ ...latest.current, furniture: furniture.filter(entry => entry.key !== key) })
    setSelected(null)
    if (replacingKey === key) setReplacingKey(null)
    setMessage(item.label + ' removed.')
  }

  function resizeRoom(dimension, value) {
    const next = { ...latest.current, [dimension]: Number(value) }
    if (next.furniture.some(item => !fits(item, next))) {
      setError('Furniture needs clearance. Move or remove pieces before making the room smaller.')
      return
    }
    change({ [dimension]: Number(value) })
  }

  function place(key, patch, { quiet = false, allowLocked = false, recordHistory = true } = {}) {
    const existing = latest.current
    const item = existing.furniture.find(entry => entry.key === key)
    if (!item) return
    if (item.locked && !allowLocked) {
      if (!quiet) setError(`${item.label} is locked. Unlock it first to modify position or size.`)
      return
    }
    const candidate = { ...item, ...patch }
    if (!allowLocked && !fits(candidate, existing)) {
      if (!quiet) setError('That position or size overlaps furniture or extends beyond the room.')
      return
    }
    commitRoom(
      { ...existing, furniture: existing.furniture.map(entry => entry.key === key ? candidate : entry) },
      { recordHistory },
    )
  }

  function move(key, x, z, quiet = false) {
    const existing = latest.current
    const item = existing.furniture.find(entry => entry.key === key)
    if (!item) return
    const [sx, sz] = snapPlacement(x, z, item, existing, { gridSnap, wallSnap })
    place(key, { x: sx, z: sz }, { quiet, recordHistory: !quiet })
  }

  function duplicateItem(item) {
    const existing = latest.current
    if (existing.furniture.length >= 24) {
      setError('This plan can hold up to 24 furniture pieces.')
      return
    }
    const key = globalThis.crypto?.randomUUID?.() ?? 'piece-' + Date.now() + '-' + Math.random().toString(36).slice(2)
    const copyBase = { ...item, key, locked: false }
    const candidate = findPlacement(copyBase, existing)
    if (!candidate) {
      setError('No free space available to duplicate this piece.')
      return
    }
    commitRoom({ ...existing, furniture: [...existing.furniture, candidate] })
    setSelected(key)
    setMessage(`Duplicated ${item.label}.`)
  }

  function resetItem(item) {
    const safeModel = furnitureModel(item.model)
    const [defW, defH, defD] = defaultDimensions[safeModel]
    const w = item.model_asset?.width ?? defW
    const h = item.model_asset?.height ?? defH
    const d = item.model_asset?.depth ?? defD
    place(item.key, { width: w, height: h, depth: d, scale: 1, rotation: 0, color: null, material: 'default' })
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
      const saved = await saveWithChairModels(
        room.id ? '/rooms/' + room.id : '/rooms',
        room.id ? 'PUT' : 'POST',
        payload(room),
      )
      setRoom(previous => ({ ...previous, id: saved.id }))
      setMessage('Room saved to My studio.')
    } catch (problem) {
      setError(problem.message)
    } finally {
      setSaving(false)
    }
  }

  return <>
    <PageIntro title={preview ? 'Step inside your room' : 'Room Planner'}>
      {preview ? 'Orbit, zoom and inspect your current room design.' : 'Set finishes, browse the furniture library, and arrange pieces in 2D or 3D.'}
    </PageIntro>
    <section className="wrap studio-section">
      <div className="studio-toolbar">
        <div>
          <strong>{room.name || 'Untitled room'}</strong>
          <span>{room.width.toFixed(1)} × {room.depth.toFixed(1)} m · {room.furniture.length} pieces</span>
        </div>
        {preview ? (
          <Link className="button outline" to={room.id ? '/studio/' + room.id : '/studio'}>Edit layout</Link>
        ) : (
          <div className="inline-actions">
            <button type="button" className="icon-button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!past.length} onClick={undo}>
              <Undo2 size={16} />
            </button>
            <button type="button" className="icon-button" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!future.length} onClick={redo}>
              <Redo2 size={16} />
            </button>
            <button type="button" className="button dark" onClick={save} disabled={saving}>
              <Save size={16} /> {saving ? 'Saving…' : 'Save room'}
            </button>
          </div>
        )}
      </div>

      <ErrorNote message={error} />
      {message && <p className="notice success" role="status">{message}</p>}

      <div className={'studio-layout' + (preview ? ' preview-only' : '')}>
        <div className="studio-view">
          {!preview && (
            <div className="view-tabs" aria-label="Room view">
              <button type="button" aria-pressed={!is3D} onClick={() => setView('plan')}>
                <Grid2X2 size={16} /> Floor plan
              </button>
              <button type="button" aria-pressed={is3D} onClick={() => setView('3d')}>
                <Box size={17} /> 3D preview
              </button>
              <div className="snap-toggles">
                <button type="button" aria-pressed={gridSnap} onClick={() => setGridSnap(v => !v)}>
                  Grid snap
                </button>
                <button type="button" aria-pressed={wallSnap} onClick={() => setWallSnap(v => !v)}>
                  <Magnet size={13} /> Wall snap
                </button>
              </div>
            </div>
          )}

          {is3D ? (
            <Suspense fallback={<p className="notice">Preparing 3D preview…</p>}>
              <Room3D
                room={room}
                selected={selected}
                onSelect={setSelected}
                onMove={move}
                interactive={!preview}
              />
            </Suspense>
          ) : (
            <RoomPlan room={room} selected={selected} onSelect={setSelected} onMove={move} />
          )}

          <div className="view-hint">
            {is3D
              ? 'Click furniture to select · Drag selected piece on floor to move · Drag empty space to orbit · Scroll to zoom'
              : 'Drag furniture to move it, or select a piece to edit dimensions, 360° rotation, and materials.'}
          </div>
        </div>

        {!preview && (
          <div className="studio-controls">
            {current && (
              <FurnitureInspector
                item={current}
                valid={fits(current, room)}
                onMove={move}
                onUpdate={(patch, opts) => place(current.key, patch, opts)}
                onDuplicate={() => duplicateItem(current)}
                onReplace={() => setReplacingKey(current.key)}
                onDelete={() => remove(current.key)}
                onReset={() => resetItem(current)}
              />
            )}

            <section>
              <h2>Placed furniture ({room.furniture.length})</h2>
              <select
                aria-label="Placed furniture"
                value={current?.key || ''}
                onChange={event => setSelected(event.target.value || null)}
              >
                <option value="">{room.furniture.length ? 'Select a placed piece' : 'No furniture in this room'}</option>
                {room.furniture.map((item, index) => (
                  <option value={item.key} key={item.key}>
                    {index + 1}. {item.label}{item.locked ? ' (Locked)' : ''}
                  </option>
                ))}
              </select>
            </section>

            <FurnitureLibrary
              items={inventory.data}
              loading={inventory.loading}
              error={inventory.error}
              onRetry={inventory.reload}
              onAdd={addOrReplace}
              replaceTarget={replaceTarget}
              onCancelReplace={() => setReplacingKey(null)}
            />

            <section>
              <h2>Room details</h2>
              <label>
                Room name
                <input maxLength={100} value={room.name} onChange={event => change({ name: event.target.value })} />
              </label>
              <label>
                Room type
                <select value={room.category} onChange={event => change({ category: event.target.value })}>
                  {categories.map(item => <option key={item}>{item}</option>)}
                </select>
              </label>
              <div className="field-pair">
                {['width', 'depth'].map(name => (
                  <label key={name}>
                    {name === 'width' ? 'Width' : 'Depth'}
                    <select value={room[name]} onChange={event => resizeRoom(name, event.target.value)}>
                      {[...new Set([...Array.from({ length: 11 }, (_, index) => 3 + index * .5), room[name]])]
                        .sort((a, b) => a - b)
                        .map(value => <option key={value} value={value}>{value.toFixed(1)} m</option>)}
                    </select>
                  </label>
                ))}
              </div>
            </section>

            <section>
              <h2>Finishes</h2>
              <span className="field-label">Wall colour</span>
              <div className="swatches">
                {palettes.map(([label, value]) => (
                  <button
                    key={label}
                    type="button"
                    className="swatch"
                    style={{ '--swatch': value }}
                    title={label}
                    aria-label={label + ' wall colour'}
                    aria-pressed={room.wall === value}
                    onClick={() => change({ wall: value })}
                  />
                ))}
                <input
                  className="custom-color"
                  type="color"
                  value={room.wall}
                  aria-label="Custom wall colour"
                  onChange={event => change({ wall: event.target.value })}
                />
              </div>
              <label>
                Flooring
                <select value={room.floor} onChange={event => change({ floor: event.target.value })}>
                  {Object.entries(finishes).map(([value, item]) => (
                    <option key={value} value={value}>{item.name}</option>
                  ))}
                </select>
              </label>
            </section>

            {room.id && <Link className="text-link" to="/dashboard">My saved rooms <ArrowRight size={16} /></Link>}
          </div>
        )}
      </div>
    </section>
  </>
}
