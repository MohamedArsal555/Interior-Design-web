export const footprints = {
  sofa: [2.15, .92], chair: [.76, .78], table: [1.1, .64], bed: [1.62, 2.05],
  desk: [1.35, .64], plant: [.46, .46], cabinet: [1.4, .48], rolling_chair: [.76, .78],
}

export function furnitureModel(model, label) {
  return model === 'chair' && label?.trim().toLowerCase() === 'rolling chair' ? 'rolling_chair' : model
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
    name: 'My ' + category.toLowerCase(), category, wall: palettes[0][1], floor: 'oak', width: 5, depth: 4.5,
    furniture: presets[category].map(([label, model, x, z, rotation = 0], index) =>
      ({ key: 'preset-' + index, label, model, x, z, rotation })),
  }
}

export function sizeOf(item) {
  const [width, depth] = footprints[furnitureModel(item.model, item.label)]
  return item.rotation % 180 ? [depth, width] : [width, depth]
}

export function fits(item, room, others = room.furniture) {
  const [width, depth] = sizeOf(item)
  if (Math.abs(item.x) + width / 2 > room.width / 2 + .00001 ||
      Math.abs(item.z) + depth / 2 > room.depth / 2 + .00001) return false
  return others.every(other => {
    if (item.key === other.key) return true
    const [otherWidth, otherDepth] = sizeOf(other)
    return Math.abs(item.x - other.x) >= (width + otherWidth) / 2 - .00001 ||
      Math.abs(item.z - other.z) >= (depth + otherDepth) / 2 - .00001
  })
}

export function findPlacement(item, room) {
  const [width, depth] = sizeOf(item)
  if (width > room.width || depth > room.depth) return null
  const xLimit = (room.width - width) / 2
  const zLimit = (room.depth - depth) / 2
  // Feasible positions can begin at a wall or at the edge of an existing piece.
  const xs = new Set([0, -xLimit, xLimit])
  const zs = new Set([0, -zLimit, zLimit])
  for (const other of room.furniture) {
    const [otherWidth, otherDepth] = sizeOf(other)
    xs.add(other.x - (otherWidth + width) / 2).add(other.x + (otherWidth + width) / 2)
    zs.add(other.z - (otherDepth + depth) / 2).add(other.z + (otherDepth + depth) / 2)
  }
  let nearest = null
  let distance = Infinity
  for (const z of zs) {
    for (const x of xs) {
      const candidate = { ...item, x: Number(x.toFixed(5)), z: Number(z.toFixed(5)) }
      const squaredDistance = x * x + z * z
      if (squaredDistance < distance && fits(candidate, room)) {
        nearest = candidate
        distance = squaredDistance
      }
    }
  }
  return nearest
}

export function payload(room) {
  const { name, category, wall, floor, width, depth, furniture } = room
  return { name, category, wall, floor, width, depth,
    furniture: furniture.map(item => ({ ...item, model: furnitureModel(item.model, item.label) })) }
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
