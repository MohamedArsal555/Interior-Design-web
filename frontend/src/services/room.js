export const footprints = {
  sofa: [2.15, .92],
  chair: [.76, .78],
  table: [1.1, .64],
  bed: [1.62, 2.05],
  desk: [1.35, .64],
  plant: [.46, .46],
  cabinet: [1.4, .48],
  rolling_chair: [.76, .78],
  mini_table: [.9, .9],
  king_sofa: [2.15, .92],
}

export const defaultDimensions = {
  sofa: [2.15, .78, .92],
  chair: [.76, .80, .78],
  table: [1.1, .47, .64],
  bed: [1.62, .93, 2.05],
  desk: [1.35, 1.05, .64],
  plant: [.46, .86, .46],
  cabinet: [1.4, .68, .48],
  rolling_chair: [.76, 1.05, .78],
  mini_table: [.9, .36, .9],
  king_sofa: [2.15, .82, .92],
}

export function furnitureModel(model) {
  return Object.hasOwn(footprints, model) ? model : 'chair'
}

export const finishes = {
  oak: { name: 'Natural oak', color: '#be986d', seam: '#aa8057' },
  walnut: { name: 'Warm walnut', color: '#8c6248', seam: '#704c39' },
  stone: { name: 'Sandstone', color: '#cbbfae', seam: '#a99d8e' },
  terrazzo: { name: 'Light terrazzo', color: '#d4cec0', seam: '#aaa497' },
}

export const palettes = [
  ['Chalk', '#f0e7d9'], ['Oat', '#d4c1a7'], ['Olive', '#929782'],
  ['Clay', '#b8836d'], ['Slate', '#89999b'], ['Charcoal', '#55514f'],
]

const presets = {
  'Living room': [
    ['Linen Sofa', 'sofa', 0, -1.35], ['Coffee Table', 'table', 0, -.12],
    ['Reading Chair', 'chair', 1.65, .42, 270], ['Planter', 'plant', -1.9, -1.45],
  ],
  Bedroom: [['Platform Bed', 'bed', 0, -.75], ['Sideboard', 'cabinet', 1.65, -1.65],
    ['Planter', 'plant', -1.8, -1.5]],
  Kitchen: [['Sideboard', 'cabinet', 0, -1.8], ['Table', 'table', 0, -.1],
    ['Chair', 'chair', 0, .78, 180], ['Planter', 'plant', -1.8, -1.5]],
  'Home office': [['Writing Desk', 'desk', 0, -1.52], ['Desk Chair', 'chair', 0, -.55, 180],
    ['Sideboard', 'cabinet', 1.7, -1.65], ['Planter', 'plant', -1.75, -1.5]],
}

export function makeRoom(category = 'Living room') {
  return {
    name: 'My ' + category.toLowerCase(),
    category,
    wall: palettes[0][1],
    floor: 'oak',
    width: 5,
    depth: 4.5,
    furniture: presets[category].map(([label, model, x, z, rotation = 0], index) => {
      const [width, height, depth] = defaultDimensions[model]
      return {
        key: 'preset-' + index,
        label,
        model,
        model_source: 'template',
        width,
        height,
        depth,
        scale: 1,
        x,
        z,
        rotation,
        color: null,
        material: 'default',
        locked: false,
      }
    }),
  }
}

export function normalizeRotation(deg) {
  const num = Number(deg) || 0
  return ((num % 360) + 360) % 360
}

export function baseDimensionsOf(item) {
  const model = furnitureModel(item.model)
  const [defW, defH, defD] = defaultDimensions[model]
  const width = Number(item.width ?? item.model_asset?.width ?? defW)
  const height = Number(item.height ?? item.model_asset?.height ?? defH)
  const depth = Number(item.depth ?? item.model_asset?.depth ?? defD)
  return [width, height, depth]
}

export function dimensionsOf(item) {
  const [baseW, baseH, baseD] = baseDimensionsOf(item)
  const scale = Number(item.scale ?? 1)
  return [
    Math.min(8, baseW * scale),
    Math.min(2.38, baseH * scale),
    Math.min(8, baseD * scale),
  ]
}

export function sizeOf(item) {
  const [width, , depth] = dimensionsOf(item)
  return [width, depth]
}

export function obbCorners(x, z, width, depth, rotationDeg = 0) {
  const rad = normalizeRotation(rotationDeg) * Math.PI / 180
  const cosA = Math.cos(rad)
  const sinA = Math.sin(rad)
  const hw = width / 2
  const hd = depth / 2
  const local = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]
  return local.map(([lx, lz]) => [x + lx * cosA - lz * sinA, z + lx * sinA + lz * cosA])
}

export function obbOverlaps(a, b, eps = 1e-4) {
  const cornersA = obbCorners(...a)
  const cornersB = obbCorners(...b)
  const axes = []
  for (const corners of [cornersA, cornersB]) {
    for (let i = 0; i < 2; i++) {
      const dx = corners[i + 1][0] - corners[i][0]
      const dz = corners[i + 1][1] - corners[i][1]
      const len = Math.hypot(dx, dz)
      if (len > 1e-9) axes.push([dx / len, dz / len])
    }
  }
  for (const [ax, az] of axes) {
    const projA = cornersA.map(([px, pz]) => px * ax + pz * az)
    const projB = cornersB.map(([px, pz]) => px * ax + pz * az)
    if (Math.max(...projA) <= Math.min(...projB) + eps || Math.max(...projB) <= Math.min(...projA) + eps) {
      return false
    }
  }
  return true
}

export function fits(item, room, others = room.furniture) {
  const [width, , depth] = dimensionsOf(item)
  const rot = normalizeRotation(item.rotation)
  const corners = obbCorners(item.x, item.z, width, depth, rot)
  for (const [cx, cz] of corners) {
    if (Math.abs(cx) > room.width / 2 + 1e-4 || Math.abs(cz) > room.depth / 2 + 1e-4) {
      return false
    }
  }
  const box = [item.x, item.z, width, depth, rot]
  return others.every(other => {
    if (item.key === other.key) return true
    const [ow, , od] = dimensionsOf(other)
    return !obbOverlaps(box, [other.x, other.z, ow, od, normalizeRotation(other.rotation)])
  })
}

export function snapPlacement(x, z, item, room, { gridSnap = false, wallSnap = false } = {}) {
  let nx = x
  let nz = z
  if (gridSnap) {
    nx = Math.round(nx * 10) / 10
    nz = Math.round(nz * 10) / 10
  }
  if (wallSnap) {
    const [width, , depth] = dimensionsOf(item)
    const corners = obbCorners(0, 0, width, depth, normalizeRotation(item.rotation))
    const halfSpanX = Math.max(...corners.map(([cx]) => Math.abs(cx)))
    const halfSpanZ = Math.max(...corners.map(([, cz]) => Math.abs(cz)))
    const maxX = Math.max(0, room.width / 2 - halfSpanX)
    const maxZ = Math.max(0, room.depth / 2 - halfSpanZ)
    const threshold = 0.14
    if (Math.abs(nx - maxX) < threshold) nx = maxX
    else if (Math.abs(nx + maxX) < threshold) nx = -maxX
    if (Math.abs(nz - maxZ) < threshold) nz = maxZ
    else if (Math.abs(nz + maxZ) < threshold) nz = -maxZ
  }
  return [Math.round(nx * 1000) / 1000, Math.round(nz * 1000) / 1000]
}

export function findPlacement(item, room) {
  const [width, , depth] = dimensionsOf(item)
  if (width > room.width + 1e-4 || depth > room.depth + 1e-4) return null
  const xLimit = Math.max(0, (room.width - width) / 2)
  const zLimit = Math.max(0, (room.depth - depth) / 2)
  const xs = new Set([0, -xLimit, xLimit])
  const zs = new Set([0, -zLimit, zLimit])
  for (const other of room.furniture) {
    const [ow, , od] = dimensionsOf(other)
    const span = Math.max(ow, od)
    xs.add(other.x - (span + width) / 2).add(other.x + (span + width) / 2)
    zs.add(other.z - (span + depth) / 2).add(other.z + (span + depth) / 2)
  }
  let nearest = null
  let distance = Infinity
  for (const z of zs) {
    for (const x of xs) {
      const candidate = { ...item, x: Number(x.toFixed(4)), z: Number(z.toFixed(4)) }
      const sq = x * x + z * z
      if (sq < distance && fits(candidate, room)) {
        nearest = candidate
        distance = sq
      }
    }
  }
  if (nearest) return nearest

  // Fallback spiral grid search for rotated or dense rooms.
  for (let r = 0.25; r <= Math.max(room.width, room.depth); r += 0.25) {
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 6) {
      const cx = Number((Math.cos(angle) * r).toFixed(3))
      const cz = Number((Math.sin(angle) * r).toFixed(3))
      const candidate = { ...item, x: cx, z: cz }
      if (fits(candidate, room)) return candidate
    }
  }
  return null
}

export function payload(room) {
  const { name, category, wall, floor, width, depth, furniture } = room
  return {
    name,
    category,
    wall,
    floor,
    width,
    depth,
    furniture: furniture.map(item => ({
      ...item,
      model: furnitureModel(item.model),
      rotation: normalizeRotation(item.rotation),
      scale: Number(item.scale ?? 1),
      material: item.material || 'default',
      locked: Boolean(item.locked),
    })),
  }
}

export function readDraft(ownerId, roomId) {
  try {
    const draft = JSON.parse(sessionStorage.getItem('designspace-room'))
    if (!draft || (draft.ownerId != null && draft.ownerId !== ownerId)) return null
    if (roomId && String(draft.room.id) !== String(roomId)) return null
    return draft.room
  } catch {
    return null
  }
}

export function writeDraft(room, ownerId) {
  try {
    sessionStorage.setItem('designspace-room', JSON.stringify({ room, ownerId }))
  } catch {
    // The editor can still work when browser storage is disabled.
  }
}
