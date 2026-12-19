import { useRef } from 'react'
import { Lock } from 'lucide-react'
import { finishes, fits, furnitureModel, normalizeRotation, sizeOf } from '../services/room.js'

export default function RoomPlan({ room, selected, onSelect, onMove }) {
  const surface = useRef(null)
  const drag = useRef(null)

  function begin(event, item) {
    if (event.button !== 0) return
    onSelect(item.key)
    if (item.locked) return
    drag.current = { key: item.key, x: event.clientX, y: event.clientY, itemX: item.x, itemZ: item.z }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function move(event) {
    if (!drag.current) return
    const { key, x, y, itemX, itemZ } = drag.current
    const bounds = surface.current.getBoundingClientRect()
    onMove(
      key,
      itemX + (event.clientX - x) / bounds.width * room.width,
      itemZ + (event.clientY - y) / bounds.height * room.depth,
      true,
    )
  }

  function stop() {
    drag.current = null
  }

  return (
    <div className="plan-frame">
      <span className="plan-measure horizontal">{room.width.toFixed(1)} m</span>
      <span className="plan-measure vertical">{room.depth.toFixed(1)} m</span>
      <div
        className="plan-surface"
        ref={surface}
        onClick={event => {
          if (event.target === event.currentTarget) onSelect(null)
        }}
        style={{
          aspectRatio: room.width / room.depth,
          '--plan-floor': finishes[room.floor].color,
          '--plan-wall': room.wall,
          width: Math.min(100, 117 * room.width / room.depth) + '%',
        }}
      >
        {room.furniture.map(item => {
          const [width, depth] = sizeOf(item)
          const model = furnitureModel(item.model)
          const rot = normalizeRotation(item.rotation)
          const valid = fits(item, room)
          const customStyle = item.color ? { background: item.color, color: '#fffdf8' } : undefined
          return (
            <button
              key={item.key}
              type="button"
              className={
                'plan-item ' +
                model +
                (selected === item.key ? ' selected' : '') +
                (valid ? '' : ' invalid') +
                (item.locked ? ' locked' : '')
              }
              style={{
                ...customStyle,
                left: (item.x / room.width + .5) * 100 + '%',
                top: (item.z / room.depth + .5) * 100 + '%',
                width: width / room.width * 100 + '%',
                height: depth / room.depth * 100 + '%',
                transform: `translate(-50%, -50%) rotate(${rot}deg)`,
              }}
              title={item.label + (item.locked ? ' (Locked)' : '')}
              aria-label={item.label + ' on floor plan'}
              aria-pressed={selected === item.key}
              onClick={event => {
                event.stopPropagation()
                onSelect(item.key)
              }}
              onPointerDown={event => begin(event, item)}
              onPointerMove={move}
              onPointerUp={stop}
              onPointerCancel={stop}
              onLostPointerCapture={stop}
            >
              <span>
                {item.locked && <Lock size={10} style={{ display: 'inline', marginRight: 3 }} />}
                {model === 'plant' ? '✳' : item.label}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
