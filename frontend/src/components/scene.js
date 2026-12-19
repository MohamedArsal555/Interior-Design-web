import { PBRMetallicRoughnessMaterial } from '@babylonjs/core/Materials/PBR/pbrMetallicRoughnessMaterial.js'
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js'
import { Color3 } from '@babylonjs/core/Maths/math.color.js'
import { Curve3 } from '@babylonjs/core/Maths/math.path.js'
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js'
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js'
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder.js'
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder.js'
import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder.js'
import { CreateRibbon } from '@babylonjs/core/Meshes/Builders/ribbonBuilder.js'
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder.js'
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder.js'
import { CreateTube } from '@babylonjs/core/Meshes/Builders/tubeBuilder.js'
import { Mesh } from '@babylonjs/core/Meshes/mesh.js'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js'
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js'
import '@babylonjs/core/Meshes/thinInstanceMesh.js'
import { defaultDimensions, dimensionsOf, finishes, furnitureModel } from '../services/room.js'

const glbByteCache = new Map()
const MATERIAL_PRESETS = {
  matte: { roughness: .94, metallic: 0 },
  satin: { roughness: .42, metallic: .05 },
  wood: { roughness: .72, metallic: 0 },
  fabric: { roughness: .96, metallic: 0 },
}

const fabric = '#d5c4af'
const olive = '#72806c'
const timber = '#8a5b3d'
const lightWood = '#b68d64'
const cream = '#eee8dc'
const dark = '#474141'

function attach(group, mesh, color, x, y, z, options = {}) {
  mesh.parent = group
  mesh.position.set(x, y, z)
  const { roughness = .85, alpha = 1, texture, castsShadow = true } = options
  const materials = group.metadata.materials
  const key = [color, roughness, alpha, Boolean(texture)].join(':')
  if (!materials.has(key)) {
    const material = new PBRMetallicRoughnessMaterial(key, group.getScene())
    material.baseColor = Color3.FromHexString(color).toLinearSpace()
    material.metallic = 0
    material.roughness = roughness
    material.alpha = alpha
    if (alpha < 1) material.transparencyMode = PBRMetallicRoughnessMaterial.PBRMATERIAL_ALPHABLEND
    if (texture) {
      material.baseTexture = texture
      material.backFaceCulling = false
    }
    materials.set(key, material)
  }
  mesh.material = materials.get(key)
  mesh.metadata = { castsShadow }
  mesh.receiveShadows = alpha === 1
  return mesh
}

export function makeGroup(scene, name, parent = null) {
  const group = new TransformNode(name, scene)
  group.parent = parent
  group.metadata = { materials: parent?.metadata.materials ?? new Map() }
  return group
}

// Round the corners while keeping the same overall dimensions and flat faces.
function roundedBox(scene, width, height, depth, requestedRadius) {
  const half = [width / 2, height / 2, depth / 2]
  const radius = Math.min(requestedRadius, ...half)
  const inner = half.map(size => size - radius)
  const steps = half.map((size, axis) => [
    -size, -size + radius * .25, -size + radius * .5, -inner[axis],
    inner[axis], size - radius * .5, size - radius * .25, size,
  ].filter((value, index, values) => index === 0 || value > values[index - 1]))
  const positions = []
  const normals = []
  const indices = []
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3
    const v = (axis + 2) % 3
    for (const sign of [-1, 1]) {
      const offset = positions.length / 3
      const columns = steps[u].length
      for (const row of steps[v]) {
        for (const column of steps[u]) {
          const point = []
          point[axis] = sign * half[axis]
          point[u] = column
          point[v] = row
          const center = point.map((value, index) => Math.max(-inner[index], Math.min(inner[index], value)))
          const normal = Vector3.FromArray(point).subtractInPlace(Vector3.FromArray(center)).normalize()
          positions.push(center[0] + normal.x * radius, center[1] + normal.y * radius, center[2] + normal.z * radius)
          normals.push(normal.x, normal.y, normal.z)
        }
      }
      for (let row = 0; row < steps[v].length - 1; row++) {
        for (let column = 0; column < columns - 1; column++) {
          const a = offset + row * columns + column
          const b = a + 1
          const c = a + columns
          const d = c + 1
          if (sign > 0) indices.push(a, c, b, b, c, d)
          else indices.push(a, b, c, b, d, c)
        }
      }
    }
  }
  const mesh = new Mesh('rounded furniture', scene)
  const geometry = new VertexData()
  Object.assign(geometry, { positions, normals, indices })
  geometry.applyToMesh(mesh)
  return mesh
}

function box(group, width, height, depth, color, x = 0, y = height / 2, z = 0, radius = 0) {
  const scene = group.getScene()
  const mesh = radius
    ? roundedBox(scene, width, height, depth, radius)
    : CreateBox('box', { width, height, depth }, scene)
  return attach(group, mesh, color, x, y, z)
}

function cylinder(group, radius, base, height, color, x, y, z, tessellation = 24, options) {
  const mesh = CreateCylinder('cylinder', {
    diameterTop: radius * 2, diameterBottom: base * 2, height, tessellation,
  }, group.getScene())
  return attach(group, mesh, color, x, y, z, options)
}

function sphere(group, radius, segments, color, x, y, z) {
  const mesh = CreateSphere('sphere', { diameter: radius * 2, segments }, group.getScene())
  return attach(group, mesh, color, x, y, z)
}

function tube(group, points, samples, radius, color, closed = false) {
  const path = Curve3.CreateCatmullRomSpline(points, samples, closed).getPoints()
  const mesh = CreateTube('trim', { path, radius, tessellation: 8 }, group.getScene())
  return attach(group, mesh, color, 0, 0, 0)
}

function settee(group, wide) {
  const width = wide ? 2.15 : .76
  const depth = wide ? .92 : .78
  const upholstery = wide ? fabric : olive
  box(group, width, .22, depth, upholstery, 0, .24, 0, .056)
  box(group, width, .52, .2, upholstery, 0, .55, -depth / 2 + .1, .065)
  for (const x of [-width / 2 + .075, width / 2 - .075]) {
    box(group, .15, .28, depth - .04, upholstery, x, .43, 0, .05)
    for (const z of [-depth / 2 + .12, depth / 2 - .12]) cylinder(group, .035, .027, .13, timber, x, .065, z)
  }
  const count = wide ? 3 : 1
  const cushionWidth = (width - .32) / count
  for (let column = 0; column < count; column++) {
    const x = (column - (count - 1) / 2) * cushionWidth
    box(group, cushionWidth - .014, .14, depth - .26, wide ? cream : '#a4ae94', x, .38, .065, .042)
  }
  if (wide) {
    box(group, .32, .33, .14, olive, -.65, .61, -.275, .05).rotation.z = -.19
    box(group, .29, .30, .14, '#b67556', .69, .59, -.27, .05).rotation.z = .14
  }
}

function kingSofa(group) {
  const leather = '#b65b2c'
  const seat = '#ca723b'
  const seam = '#86401f'
  box(group, 2.15, .23, .90, leather, 0, .26, 0, .108)
  box(group, 2.04, .048, .85, seam, 0, .24, 0, .024)
  for (const x of [-.49, .49]) {
    box(group, .97, .18, .61, seat, x, .407, .075, .084)
  }
  box(group, 1.87, .53, .20, leather, 0, .65, -.317, .10).rotation.x = -.11
  // Stagger the padded panels to suggest the diamond tufting in the catalog photo.
  for (let row = 0; row < 3; row++) {
    const count = row === 1 ? 5 : 6
    for (let column = 0; column < count; column++) {
      const x = (column - (count - 1) / 2) * .29
      box(group, .276, .234, .12, row === 1 ? seat : leather, x, .53 + row * .144,
        -.202 - row * .017, .058).rotation.z = Math.PI / 4
    }
  }
  for (const x of [-.94, .94]) {
    box(group, .23, .39, .65, leather, x, .54, -.002, .108).rotation.z = -Math.sign(x) * .18
    const roll = cylinder(group, .123, .123, .63, seat, x, .721, .04)
    roll.rotation.x = Math.PI / 2
    cylinder(group, .061, .061, .02, seam, x, .721, .365).rotation.x = Math.PI / 2
    for (const z of [-.29, .29]) cylinder(group, .048, .024, .17, '#39261e', x, .085, z)
  }
  cylinder(group, .035, .024, .16, '#39261e', 0, .08, .30)
}

function rollingChair(group) {
  const frame = '#25272a'
  const seat = '#1c1d1f'
  const mesh = '#51555a'
  box(group, .51, .075, .49, seat, 0, .48, .035, .035)
  box(group, .32, .05, .34, frame, 0, .422, .027, .022)
  cylinder(group, .024, .024, .26, '#3d3f43', 0, .262, .02)
  cylinder(group, .043, .05, .14, frame, 0, .16, .02)

  for (let index = 0; index < 5; index++) {
    const spoke = makeGroup(group.getScene(), 'chair spoke', group)
    spoke.position.z = .02
    spoke.rotation.y = index * 2 * Math.PI / 5
    box(spoke, .05, .04, .30, frame, 0, .103, .153, .012).rotation.x = .13
    box(spoke, .031, .051, .04, frame, 0, .068, .296, .009)
    for (const x of [-.016, .016]) {
      cylinder(spoke, .03, .03, .016, seat, x, .03, .296).rotation.z = Math.PI / 2
    }
  }

  for (const x of [-.265, .265]) {
    box(group, .037, .215, .038, frame, x, .57, .012, .012).rotation.x = -.17
    box(group, .075, .032, .22, seat, x, .675, .036, .015)
  }

  // Tilt the mesh back and its surrounding frame together.
  const back = makeGroup(group.getScene(), 'chair back', group)
  back.position.set(0, .49, -.18)
  back.rotation.x = -.17
  const edge = [[-.22, .08], [-.204, .51], [-.176, .555], [.176, .555], [.204, .51], [.22, .08]]
    .map(([x, y]) => new Vector3(x, y, 0))
  tube(back, edge, 10, .02, frame, true)
  const strands = []
  for (let y = .1; y < .55; y += .017) {
    const half = y > .51 ? .176 : .219 - y * .025
    strands.push([new Vector3(-half, y, 0), new Vector3(half, y, 0)])
  }
  for (let x = -.196; x <= .197; x += .017) {
    strands.push([new Vector3(x, .082, 0), new Vector3(x, Math.abs(x) > .174 ? .515 : .55, 0)])
  }
  const weave = CreateLineSystem('chair weave', { lines: strands }, group.getScene())
  weave.color = Color3.FromHexString(mesh)
  weave.parent = back
  box(group, .09, .13, .055, frame, 0, .49, -.194, .016)
}

function createRattanTexture(scene) {
  const texture = new DynamicTexture('rattan weave', 64, scene, true)
  const ctx = texture.getContext()
  ctx.fillStyle = '#5f4428'
  ctx.fillRect(0, 0, 64, 64)
  ctx.strokeStyle = '#d3b784'
  ctx.lineWidth = 4
  for (let i = -64; i <= 128; i += 16) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 64, 64); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(i + 64, 0); ctx.lineTo(i, 64); ctx.stroke()
  }
  ctx.strokeStyle = '#c4a470'
  ctx.lineWidth = 3
  for (let pos = 8; pos < 64; pos += 16) {
    ctx.beginPath(); ctx.moveTo(pos, 0); ctx.lineTo(pos, 64); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(0, pos); ctx.lineTo(64, pos); ctx.stroke()
  }
  texture.uScale = 6
  texture.vScale = 2
  texture.update()
  return texture
}

function miniTable(group) {
  const wood = '#96613b'
  const woodInner = '#aa7248'
  const woodDark = '#76492a'
  const radius = .45

  // Raised tray tabletop + inner disc + underside bevel
  cylinder(group, radius - .012, radius - .012, .024, woodInner, 0, .308, 0, 40)
  cylinder(group, radius, radius - .014, .016, woodDark, 0, .29, 0, 40)
  const rim = CreateTorus('tray rim', {
    diameter: (radius - .012) * 2, thickness: .032, tessellation: 48,
  }, group.getScene())
  attach(group, rim, wood, 0, .322, 0)

  // Curved rattan cane front-right apron + wood frame rails & stiles
  const start = -.25
  const span = 2.25
  const arcRadius = .412
  const railPts = y => Array.from({ length: 33 }, (_, index) => {
    const angle = start + span * index / 32
    return new Vector3(Math.sin(angle) * arcRadius, y, Math.cos(angle) * arcRadius)
  })
  const rattan = CreateRibbon('rattan apron', {
    pathArray: [railPts(.0625), railPts(.2875)], sideOrientation: Mesh.DOUBLESIDE,
  }, group.getScene())
  attach(group, rattan, '#ffffff', 0, 0, 0, {
    roughness: .88, texture: createRattanTexture(group.getScene()),
  })
  tube(group, railPts(.285), 1, .013, wood)
  tube(group, railPts(.048), 1, .015, wood)

  for (const t of [start, start + span]) {
    cylinder(group, .015, .015, .285, wood, Math.sin(t) * arcRadius, .148, Math.cos(t) * arcRadius, 12)
  }

  // Opposite left curved open legs + lower runner rail
  const legStart = 2.85
  const legEnd = 4.45
  for (const t of [legStart, legEnd]) {
    cylinder(group, .016, .014, .295, wood, Math.sin(t) * arcRadius, .148, Math.cos(t) * arcRadius, 12)
  }
  const runnerPts = Array.from({ length: 16 }, (_, idx) => {
    const t = legStart + (legEnd - legStart) * idx / 15
    return new Vector3(Math.sin(t) * arcRadius, .035, Math.cos(t) * arcRadius)
  })
  tube(group, runnerPts, 2, .013, wood)

  // Lower storage shelf + stacked books
  cylinder(group, .388, .388, .022, woodInner, 0, .125, 0, 36)
  const shelfBook1 = box(group, .22, .022, .16, '#4c4b46', -.14, .147, .05, .004)
  shelfBook1.rotation.y = .35
  const shelfBook2 = box(group, .19, .018, .14, '#e4ddd0', -.13, .167, .04, .004)
  shelfBook2.rotation.y = .32

  // Tabletop styling: books, dark plate with bites, glass cup & smoked vase with dried stems
  const topBook1 = box(group, .19, .015, .14, '#ebe6dc', -.15, .327, .05, .003)
  topBook1.rotation.y = -.24
  const topBook2 = box(group, .16, .012, .12, '#d5cec0', -.145, .341, .045, .003)
  topBook2.rotation.y = -.18

  cylinder(group, .075, .062, .012, '#3a3733', .04, .326, .09, 24)
  for (const [dx, dz] of [[-.016, .005], [.014, -.012], [.018, .014]]) {
    const bite = sphere(group, .014, 10, '#c79b6d', .04 + dx, .335, .09 + dz)
    bite.scaling.set(1, .65, 1)
  }

  cylinder(group, .026, .022, .044, '#d8cab4', -.01, .342, -.06, 16, { roughness: .25, alpha: .68 })
  cylinder(group, .022, .036, .145, '#6b6761', .18, .392, -.06, 18, { roughness: .2, alpha: .65 })

  for (const [dx, dz, leanX, leanZ, height] of [
    [-.006, .004, -.12, .08, .17],
    [.008, -.005, .14, -.09, .2],
    [0, .008, .04, .15, .18],
    [-.008, -.006, -.15, -.12, .15],
  ]) {
    const stem = cylinder(group, .003, .004, height, '#8f7d60', .18 + dx, .45 + height / 2 - .02, -.06 + dz, 6)
    stem.rotation.set(leanX, 0, leanZ)
    const plume = sphere(group, .022, 8, '#c9ba9e',
      .18 + dx + leanZ * .09, .45 + height - .015, -.06 + dz + leanX * .09)
    plume.scaling.set(.55, 1.5, .55)
    plume.rotation.set(leanX, 0, leanZ)
  }
}

export function buildFurniture(scene, model) {
  const group = makeGroup(scene, model)
  if (model === 'sofa' || model === 'chair') settee(group, model === 'sofa')
  if (model === 'king_sofa') kingSofa(group)
  if (model === 'rolling_chair') rollingChair(group)
  if (model === 'mini_table') miniTable(group)
  if (model === 'table') {
    box(group, 1.1, .09, .64, lightWood, 0, .42, 0, .042)
    cylinder(group, .19, .24, .37, timber, 0, .185, 0)
    cylinder(group, .13, .13, .04, cream, .22, .48, .04)
  }
  if (model === 'bed') {
    box(group, 1.62, .27, 2.05, lightWood, 0, .19, 0, .05)
    box(group, 1.62, .88, .10, fabric, 0, .49, -.975, .04)
    box(group, 1.53, .20, 1.9, cream, 0, .38, .02, .06)
    box(group, 1.53, .08, 1.31, '#a4a993', 0, .49, .31, .026)
    for (const x of [-.37, .37]) box(group, .63, .13, .38, '#f7f3e9', x, .52, -.63, .04)
  }
  if (model === 'desk') {
    box(group, 1.35, .072, .64, lightWood, 0, .73, 0, .028)
    for (const x of [-.60, .60]) for (const z of [-.255, .255]) box(group, .065, .70, .065, timber, x, .35, z)
    box(group, .42, .035, .28, dark, -.15, .785, -.04, .01)
    box(group, .42, .27, .03, dark, -.15, .91, -.167, .01)
  }
  if (model === 'cabinet') {
    box(group, 1.4, .6, .45, timber, 0, .38, -.015, .023)
    for (const x of [-.45, 0, .45]) {
      box(group, .424, .54, .03, lightWood, x, .38, .216, .012)
      box(group, .09, .025, .016, dark, x, .41, .232)
    }
    for (const x of [-.62, .62]) for (const z of [-.18, .18]) box(group, .054, .12, .054, dark, x, .06, z)
  }
  if (model === 'plant') {
    cylinder(group, .19, .13, .24, '#b4775e', 0, .12, 0)
    cylinder(group, .166, .166, .015, '#624737', 0, .241, 0)
    cylinder(group, .014, .024, .52, timber, 0, .5, 0)
    for (let index = 0; index < 9; index++) {
      const angle = index * 2.4
      const leaf = sphere(group, .12, 10, index % 2 ? olive : '#49624a',
        Math.cos(angle) * .11, .52 + index * .038, Math.sin(angle) * .11)
      leaf.scaling.set(1, .27, .48)
      leaf.rotation.set(0, angle, .5)
    }
  }
  return group
}

export function buildRoom(scene, room) {
  const group = makeGroup(scene, 'room structure')
  const { width, depth } = room
  const finish = finishes[room.floor]
  box(group, width, .16, depth, finish.color, 0, -.08, 0)
  const tiled = room.floor === 'stone' || room.floor === 'terrazzo'
  const spacing = tiled ? .62 : .25
  for (let x = -width / 2 + spacing; x < width / 2 - .01; x += spacing) {
    box(group, .009, .002, depth, finish.seam, x, .001, 0).metadata.castsShadow = false
  }
  for (let z = -depth / 2 + (tiled ? spacing : 1.25); z < depth / 2 - .01; z += tiled ? spacing : 1.25) {
    box(group, width, .002, .009, finish.seam, 0, .001, z).metadata.castsShadow = false
  }
  if (room.floor === 'terrazzo') {
    const flecks = CreateDisc('terrazzo', { radius: .016, tessellation: 5 }, scene)
    attach(group, flecks, finish.seam, 0, 0, 0, { castsShadow: false })
    const matrices = new Float32Array(330 * 16)
    const matrix = Matrix.RotationX(Math.PI / 2)
    for (let index = 0; index < 330; index++) {
      matrix.setTranslationFromFloats(((index * .6180339) % 1 - .5) * width, .003,
        ((index * .7548777) % 1 - .5) * depth)
      matrix.copyToArray(matrices, index * 16)
    }
    flecks.thinInstanceSetBuffer('matrix', matrices, 16)
  }
  const walls = [
    box(group, width + .14, 2.38, .14, room.wall, 0, 1.19, -depth / 2 - .07),
    box(group, .14, 2.38, depth, room.wall, -width / 2 - .07, 1.19, 0),
  ]
  const baseboards = [
    box(group, width, .086, .035, '#f4eee2', 0, .043, -depth / 2 + .01),
    box(group, .035, .086, depth, '#f4eee2', -width / 2 + .01, .043, 0),
  ]
  return { group, walls, baseboards }
}

async function fetchGlbBytes(url, signal) {
  if (glbByteCache.has(url)) return glbByteCache.get(url)
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('Furniture model unavailable')
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (glbByteCache.size > 32) {
    const firstKey = glbByteCache.keys().next().value
    glbByteCache.delete(firstKey)
  }
  glbByteCache.set(url, bytes)
  return bytes
}

function tagFurnitureMeshes(group, key) {
  for (const child of group.getChildMeshes(false)) {
    if (child.metadata?.isSelectionOutline) continue
    child.metadata = { ...(child.metadata || {}), furnitureKey: key }
    child.isPickable = true
  }
}

function applyMaterialOverrides(group, colorHex, materialPreset) {
  const hasColor = Boolean(colorHex)
  const preset = MATERIAL_PRESETS[materialPreset] || null
  if (!hasColor && !preset) return

  const scene = group.getScene()
  const overrideTint = hasColor ? Color3.FromHexString(colorHex).toLinearSpace() : null
  const seen = new Map()

  for (const mesh of group.getChildMeshes(false)) {
    if (mesh.metadata?.isSelectionOutline || !mesh.material) continue
    if (!seen.has(mesh.material)) {
      const cloned = mesh.material.clone(`${mesh.material.name || 'mat'}:override`, false) || mesh.material
      if (overrideTint) {
        if ('baseColor' in cloned) cloned.baseColor = overrideTint.clone()
        else if ('albedoColor' in cloned) cloned.albedoColor = overrideTint.clone()
        else if ('diffuseColor' in cloned) cloned.diffuseColor = overrideTint.clone()
      }
      if (preset) {
        if ('roughness' in cloned) cloned.roughness = preset.roughness
        if ('metallic' in cloned) cloned.metallic = preset.metallic
      }
      seen.set(mesh.material, cloned)
      group.metadata.overrideMaterials.push(cloned)
    }
    mesh.material = seen.get(mesh.material)
  }
}

function updateSelectionOutline(group, width, depth, isSelected, isValid = true) {
  const existing = group.metadata.selectionOutline
  if (existing) {
    existing.dispose()
    group.metadata.selectionOutline = null
  }
  if (!isSelected) return

  const scene = group.getScene()
  const hw = width / 2 + .035
  const hd = depth / 2 + .035
  const y = .012
  const lines = CreateLineSystem('selectionOutline', {
    lines: [[
      new Vector3(-hw, y, -hd),
      new Vector3(hw, y, -hd),
      new Vector3(hw, y, hd),
      new Vector3(-hw, y, hd),
      new Vector3(-hw, y, -hd),
    ]],
  }, scene)
  lines.color = Color3.FromHexString(isValid ? '#4c6f3c' : '#b83c32')
  lines.isPickable = false
  lines.metadata = { castsShadow: false, isSelectionOutline: true }
  lines.parent = group
  group.metadata.selectionOutline = lines
}

export async function attachFurnitureAsset(group, asset, refresh, options = {}) {
  const scene = group.getScene()
  const request = new AbortController()
  group.metadata.assetRequest = request
  let container
  try {
    const [{ LoadAssetContainerAsync }] = await Promise.all([
      import('@babylonjs/core/Loading/sceneLoader.js'),
      import('@babylonjs/loaders/glTF/2.0/index.js'),
      import('@babylonjs/loaders/glTF/glTFFileLoader.js'),
    ])
    if (group.isDisposed() || scene.isDisposed) return
    if (!/^\/uploads\/(?:generated_models\/)?[a-f0-9]{32}\.glb$/.test(asset.url)) throw new Error('Invalid model URL')
    const bytes = await fetchGlbBytes(asset.url, request.signal)
    if (group.isDisposed() || scene.isDisposed) return
    container = await LoadAssetContainerAsync(bytes.slice(), scene, {
      pluginExtension: '.glb',
      pluginOptions: { glTF: { loadAllMaterials: false, animationStartMode: 0 } },
    })
    if (group.isDisposed() || scene.isDisposed) {
      container.dispose()
      return
    }
    if (container.lights.length || container.cameras.length) throw new Error('Only furniture meshes are supported')
    const content = new TransformNode('custom furniture geometry', scene)
    const mount = new TransformNode('custom furniture mount', scene)
    group.metadata.assetContent = mount
    group.metadata.contentNode = content
    content.parent = mount
    container.addAllToScene()
    for (const root of container.rootNodes) root.parent = content
    const { min, max } = content.getHierarchyBoundingVectors(true)
    const dimensions = max.subtract(min)
    if (!dimensions.asArray().every(value => Number.isFinite(value) && value > .0001)) {
      throw new Error('The furniture model has no usable volume')
    }
    const center = min.add(max).scaleInPlace(.5)
    content.position.set(-center.x, -min.y, -center.z)
    group.metadata.rawDimensions = dimensions
    const targetW = options.width ?? asset.width
    const targetH = options.height ?? asset.height
    const targetD = options.depth ?? asset.depth
    mount.scaling.set(targetW / dimensions.x, targetH / dimensions.y, targetD / dimensions.z)
    mount.parent = group
    for (const mesh of container.meshes) {
      mesh.metadata = { castsShadow: mesh.getTotalVertices() > 0, furnitureKey: options.furnitureKey }
      mesh.receiveShadows = true
      mesh.isPickable = Boolean(options.pickable)
    }
    group.metadata.container = container
    if (options.color || (options.material && options.material !== 'default')) {
      applyMaterialOverrides(group, options.color, options.material)
    }
  } catch {
    container?.dispose()
    if (!group.isDisposed() && !scene.isDisposed) {
      group.metadata.assetContent?.dispose()
      group.metadata.assetError = true
    }
  }
  if (!group.isDisposed() && !scene.isDisposed) {
    group.metadata.assetRequest = null
    group.metadata.assetLoading = false
    refresh()
  }
}

export function syncFurniture(group, meshes, placed, refresh = () => {}, state = {}) {
  const { selected = null, invalidKeys = new Set() } = state
  const remaining = new Set(placed.map(item => item.key))
  for (const [key, mesh] of meshes) {
    if (remaining.has(key)) continue
    disposeGroup(mesh)
    meshes.delete(key)
  }
  for (const item of placed) {
    const model = furnitureModel(item.model)
    const asset = item.model_asset
    const [effW, effH, effD] = dimensionsOf(item)
    const appearanceKey = [item.color || '', item.material || 'default'].join(':')
    const modelKey = (asset ? asset.url : model) + '|' + appearanceKey
    let mesh = meshes.get(item.key)
    if (mesh && mesh.metadata.modelKey !== modelKey) {
      disposeGroup(mesh)
      mesh = null
    }
    if (!mesh) {
      mesh = asset ? makeGroup(group.getScene(), item.label) : buildFurniture(group.getScene(), model)
      mesh.metadata.overrideMaterials = mesh.metadata.overrideMaterials || []
      mesh.metadata.model = model
      mesh.metadata.modelKey = modelKey
      mesh.parent = group
      meshes.set(item.key, mesh)
      if (asset) {
        mesh.metadata.assetLoading = true
        attachFurnitureAsset(mesh, asset, refresh, {
          width: effW,
          height: effH,
          depth: effD,
          furnitureKey: item.key,
          pickable: true,
          color: item.color,
          material: item.material,
        })
      } else {
        applyMaterialOverrides(mesh, item.color, item.material)
        tagFurnitureMeshes(mesh, item.key)
      }
    }

    if (asset && mesh.metadata.assetContent && mesh.metadata.rawDimensions) {
      const dims = mesh.metadata.rawDimensions
      mesh.metadata.assetContent.scaling.set(effW / dims.x, effH / dims.y, effD / dims.z)
    } else if (!asset) {
      const [defW, defH, defD] = defaultDimensions[model]
      mesh.scaling.set(effW / defW, effH / defH, effD / defD)
    }

    mesh.metadata.label = item.label
    mesh.position.set(item.x, 0, item.z)
    mesh.rotation.y = -item.rotation * Math.PI / 180
    updateSelectionOutline(mesh, effW, effD, selected === item.key, !invalidKeys.has(item.key))
  }
}

export function disposeGroup(group) {
  const { materials, overrideMaterials = [], container, assetRequest, selectionOutline } = group.metadata
  assetRequest?.abort()
  selectionOutline?.dispose()
  container?.dispose()
  group.dispose()
  for (const material of overrideMaterials) material.dispose(false, true)
  for (const material of materials.values()) material.dispose(false, true)
}
