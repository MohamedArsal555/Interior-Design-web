import { useState } from 'react'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Lock, Replace, RotateCcw, RotateCw, Trash2, Unlock,
} from 'lucide-react'
import { baseDimensionsOf, dimensionsOf, normalizeRotation } from '../services/room.js'

const NUDGE_STEPS = [
  [ArrowLeft, 'Move left', -.1, 0],
  [ArrowUp, 'Move back', 0, -.1],
  [ArrowDown, 'Move forward', 0, .1],
  [ArrowRight, 'Move right', .1, 0],
]

export default function FurnitureInspector({
  item,
  valid,
  onMove,
  onUpdate,
  onDuplicate,
  onReplace,
  onDelete,
  onReset,
}) {
  const [lockRatio, setLockRatio] = useState(true)
  if (!item) return null

  const [baseW, baseH, baseD] = baseDimensionsOf(item)
  const [effW, effH, effD] = dimensionsOf(item)
  const scale = Number(item.scale ?? 1)
  const rot = Math.round(normalizeRotation(item.rotation))
  const locked = Boolean(item.locked)

  function handleDimension(axis, rawValue) {
    if (locked) return
    const val = Number(rawValue)
    if (!Number.isFinite(val) || val < .05) return
    const targetBase = val / scale
    if (lockRatio) {
      const currentAxisBase = axis === 'width' ? baseW : axis === 'height' ? baseH : baseD
      const factor = targetBase / Math.max(currentAxisBase, .05)
      onUpdate({
        width: Number(Math.min(8, Math.max(.05, baseW * factor)).toFixed(3)),
        height: Number(Math.min(2.38, Math.max(.05, baseH * factor)).toFixed(3)),
        depth: Number(Math.min(8, Math.max(.05, baseD * factor)).toFixed(3)),
      })
    } else {
      const clamped = axis === 'height' ? Math.min(2.38, targetBase) : Math.min(8, targetBase)
      onUpdate({ [axis]: Number(clamped.toFixed(3)) })
    }
  }

  return (
    <section className="inspector-panel" aria-label="Selected furniture properties">
      <div className="inspector-head">
        <div>
          <h2>{item.label}</h2>
          <small className={valid ? 'muted' : 'danger'}>
            {valid ? (locked ? 'Locked in place' : 'Valid placement') : 'Overlaps or outside room'}
          </small>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label={locked ? 'Unlock position' : 'Lock position'}
          title={locked ? 'Unlock position' : 'Lock position'}
          onClick={() => onUpdate({ locked: !locked }, { allowLocked: true })}
        >
          {locked ? <Lock size={16} /> : <Unlock size={16} />}
        </button>
      </div>

      <div className="placement-actions">
        {NUDGE_STEPS.map(([Icon, label, dx, dz]) => (
          <button
            key={label}
            type="button"
            className="icon-button"
            aria-label={label}
            disabled={locked}
            onClick={() => onMove(item.key, item.x + dx, item.z + dz)}
          >
            <Icon size={15} />
          </button>
        ))}
        <button
          type="button"
          className="icon-button"
          aria-label="Rotate 90 degrees"
          title="Rotate +90°"
          disabled={locked}
          onClick={() => onUpdate({ rotation: normalizeRotation(rot + 90) })}
        >
          <RotateCw size={15} />
        </button>
        <button type="button" className="icon-button" aria-label="Duplicate furniture" title="Duplicate" onClick={onDuplicate}>
          <Copy size={15} />
        </button>
        <button type="button" className="icon-button" aria-label="Replace furniture" title="Replace piece" onClick={onReplace}>
          <Replace size={15} />
        </button>
        <button type="button" className="icon-button" aria-label="Reset properties" title="Reset" disabled={locked} onClick={onReset}>
          <RotateCcw size={15} />
        </button>
        <button type="button" className="icon-button danger" aria-label={`Delete ${item.label}`} title="Delete" onClick={onDelete}>
          <Trash2 size={15} />
        </button>
      </div>

      <div className="dimension-grid">
        <label>
          Width (m)
          <input
            type="number"
            min=".05"
            max="8"
            step=".02"
            disabled={locked}
            value={Number(effW.toFixed(2))}
            onChange={event => handleDimension('width', event.target.value)}
          />
        </label>
        <label>
          Height (m)
          <input
            type="number"
            min=".05"
            max="2.38"
            step=".02"
            disabled={locked}
            value={Number(effH.toFixed(2))}
            onChange={event => handleDimension('height', event.target.value)}
          />
        </label>
        <label>
          Depth (m)
          <input
            type="number"
            min=".05"
            max="8"
            step=".02"
            disabled={locked}
            value={Number(effD.toFixed(2))}
            onChange={event => handleDimension('depth', event.target.value)}
          />
        </label>
      </div>

      <label className="check-field">
        <input type="checkbox" checked={lockRatio} onChange={event => setLockRatio(event.target.checked)} />
        Lock aspect ratio when resizing
      </label>

      <label>
        Scale ({scale.toFixed(2)}×)
        <input
          type="range"
          min=".4"
          max="2"
          step=".05"
          disabled={locked}
          value={scale}
          onChange={event => onUpdate({ scale: Number(event.target.value) })}
        />
      </label>

      <div className="field-pair">
        <label>
          X (m)
          <input
            type="number"
            step=".05"
            disabled={locked}
            value={Number(item.x.toFixed(2))}
            onChange={event => onMove(item.key, Number(event.target.value), item.z)}
          />
        </label>
        <label>
          Z (m)
          <input
            type="number"
            step=".05"
            disabled={locked}
            value={Number(item.z.toFixed(2))}
            onChange={event => onMove(item.key, item.x, Number(event.target.value))}
          />
        </label>
      </div>

      <label>
        Rotation ({rot}°)
        <div className="field-pair">
          <input
            type="range"
            min="0"
            max="359"
            step="1"
            disabled={locked}
            value={rot}
            onChange={event => onUpdate({ rotation: normalizeRotation(event.target.value) })}
          />
          <input
            type="number"
            min="0"
            max="359"
            step="5"
            disabled={locked}
            value={rot}
            onChange={event => onUpdate({ rotation: normalizeRotation(event.target.value) })}
          />
        </div>
      </label>

      <div className="field-pair">
        <label>
          Colour tint
          <div className="inline-actions">
            <input
              className="custom-color"
              type="color"
              disabled={locked}
              value={item.color || '#b68d64'}
              aria-label="Furniture colour override"
              onChange={event => onUpdate({ color: event.target.value })}
            />
            {item.color && (
              <button
                type="button"
                className="plain-button"
                disabled={locked}
                onClick={() => onUpdate({ color: null })}
              >
                Original
              </button>
            )}
          </div>
        </label>
        <label>
          Material
          <select
            disabled={locked}
            value={item.material || 'default'}
            onChange={event => onUpdate({ material: event.target.value })}
          >
            <option value="default">Original</option>
            <option value="matte">Matte</option>
            <option value="satin">Satin</option>
            <option value="wood">Wood</option>
            <option value="fabric">Fabric</option>
          </select>
        </label>
      </div>
    </section>
  )
}
