import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { finishes, furnitureModel } from '../services/room.js'

const fabric = '#d5c4af'
const olive = '#72806c'
const timber = '#8a5b3d'
const lightWood = '#b68d64'
const cream = '#eee8dc'
const dark = '#474141'

function add(group, geometry, color, x, y, z) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: .85 }))
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  group.add(mesh)
  return mesh
}

function box(group, w, h, d, color, x = 0, y = h / 2, z = 0, radius = 0) {
  const geometry = radius ? new RoundedBoxGeometry(w, h, d, 2, radius) : new THREE.BoxGeometry(w, h, d)
  return add(group, geometry, color, x, y, z)
}

function cylinder(group, radius, base, height, color, x, y, z) {
  return add(group, new THREE.CylinderGeometry(radius, base, height, 24), color, x, y, z)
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

function rollingChair(group) {
  const frame = '#25272a'
  const seat = '#1c1d1f'
  const mesh = '#51555a'
  box(group, .51, .075, .49, seat, 0, .48, .035, .035)
  box(group, .32, .05, .34, frame, 0, .422, .027, .022)
  cylinder(group, .024, .024, .26, '#3d3f43', 0, .262, .02)
  cylinder(group, .043, .05, .14, frame, 0, .16, .02)

  for (let index = 0; index < 5; index++) {
    const spoke = new THREE.Group()
    spoke.position.z = .02
    spoke.rotation.y = index * 2 * Math.PI / 5
    box(spoke, .05, .04, .30, frame, 0, .103, .153, .012).rotation.x = .13
    box(spoke, .031, .051, .04, frame, 0, .068, .296, .009)
    for (const x of [-.016, .016]) {
      cylinder(spoke, .03, .03, .016, seat, x, .03, .296).rotation.z = Math.PI / 2
    }
    group.add(spoke)
  }

  for (const x of [-.265, .265]) {
    box(group, .037, .215, .038, frame, x, .57, .012, .012).rotation.x = -.17
    box(group, .075, .032, .22, seat, x, .675, .036, .015)
  }

  // Tilt the mesh back and its surrounding frame together.
  const back = new THREE.Group()
  back.position.set(0, .49, -.18)
  back.rotation.x = -.17
  const edge = [[-.22, .08], [-.204, .51], [-.176, .555], [.176, .555], [.204, .51], [.22, .08]]
    .map(([x, y]) => new THREE.Vector3(x, y, 0))
  const framePath = new THREE.CatmullRomCurve3(edge, true, 'centripetal')
  add(back, new THREE.TubeGeometry(framePath, 64, .02, 8, true), frame, 0, 0, 0)
  const strands = []
  for (let y = .1; y < .55; y += .017) {
    const half = y > .51 ? .176 : .219 - y * .025
    strands.push(-half, y, 0, half, y, 0)
  }
  for (let x = -.196; x <= .197; x += .017) {
    strands.push(x, .082, 0, x, Math.abs(x) > .174 ? .515 : .55, 0)
  }
  const weave = new THREE.BufferGeometry()
  weave.setAttribute('position', new THREE.Float32BufferAttribute(strands, 3))
  back.add(new THREE.LineSegments(weave, new THREE.LineBasicMaterial({ color: mesh })))
  group.add(back)
  box(group, .09, .13, .055, frame, 0, .49, -.194, .016)
}

export function buildFurniture(model) {
  const group = new THREE.Group()
  if (model === 'sofa' || model === 'chair') settee(group, model === 'sofa')
  if (model === 'rolling_chair') rollingChair(group)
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
      const leaf = add(group, new THREE.SphereGeometry(.12, 10, 8), index % 2 ? olive : '#49624a',
        Math.cos(angle) * .11, .52 + index * .038, Math.sin(angle) * .11)
      leaf.scale.set(1, .27, .48)
      leaf.rotation.set(0, angle, .5)
    }
  }
  return group
}

export function buildRoom(room) {
  const group = new THREE.Group()
  const { width, depth } = room
  const finish = finishes[room.floor]
  box(group, width, .16, depth, finish.color, 0, -.08, 0)
  const tiled = room.floor === 'stone' || room.floor === 'terrazzo'
  const spacing = tiled ? .62 : .25
  for (let x = -width / 2 + spacing; x < width / 2 - .01; x += spacing) {
    box(group, .009, .002, depth, finish.seam, x, .001, 0).castShadow = false
  }
  for (let z = -depth / 2 + (tiled ? spacing : 1.25); z < depth / 2 - .01; z += tiled ? spacing : 1.25) {
    box(group, width, .002, .009, finish.seam, 0, .001, z).castShadow = false
  }
  if (room.floor === 'terrazzo') {
    const flecks = new THREE.InstancedMesh(new THREE.CircleGeometry(.016, 5),
      new THREE.MeshStandardMaterial({ color: finish.seam }), 330)
    const transform = new THREE.Object3D()
    transform.rotation.x = -Math.PI / 2
    for (let index = 0; index < flecks.count; index++) {
      transform.position.set(((index * .6180339) % 1 - .5) * width, .003,
        ((index * .7548777) % 1 - .5) * depth)
      transform.updateMatrix()
      flecks.setMatrixAt(index, transform.matrix)
    }
    group.add(flecks)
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

export function syncFurniture(group, meshes, placed) {
  const remaining = new Set(placed.map(item => item.key))
  for (const [key, mesh] of meshes) {
    if (remaining.has(key)) continue
    group.remove(mesh)
    disposeGroup(mesh)
    meshes.delete(key)
  }
  for (const item of placed) {
    const model = furnitureModel(item.model, item.label)
    let mesh = meshes.get(item.key)
    if (mesh && mesh.userData.model !== model) {
      group.remove(mesh)
      disposeGroup(mesh)
      mesh = null
    }
    if (!mesh) {
      mesh = buildFurniture(model)
      mesh.userData.model = model
      meshes.set(item.key, mesh)
      group.add(mesh)
    }
    mesh.position.set(item.x, 0, item.z)
    mesh.rotation.y = -THREE.MathUtils.degToRad(item.rotation)
  }
}

export function disposeGroup(group) {
  group.traverse(object => {
    object.geometry?.dispose()
    object.material?.dispose()
  })
}
