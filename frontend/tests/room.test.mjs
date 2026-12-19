import assert from 'node:assert/strict'
import test from 'node:test'

import {
  dimensionsOf,
  findPlacement,
  fits,
  furnitureModel,
  makeRoom,
  normalizeRotation,
  obbCorners,
  obbOverlaps,
  payload,
  snapPlacement,
} from '../src/services/room.js'

test('furnitureModel does not depend on hardcoded item names', () => {
  assert.equal(furnitureModel('rolling_chair'), 'rolling_chair')
  assert.equal(furnitureModel('mini_table'), 'mini_table')
  assert.equal(furnitureModel('king_sofa'), 'king_sofa')
  // Renaming an item keeps its explicit model type unchanged
  assert.equal(furnitureModel('chair', 'Rolling Chair'), 'chair')
  assert.equal(furnitureModel('table', 'Mini Table'), 'table')
  assert.equal(furnitureModel('unknown_model'), 'chair')
})

test('OBB SAT handles arbitrary 360-degree rotation and room bounds', () => {
  assert.equal(normalizeRotation(-30), 330)
  assert.equal(normalizeRotation(405), 45)

  assert.equal(obbOverlaps([0, 0, 2, .8, 45], [.7, -.7, 2, .8, 45]), false)
  assert.equal(obbOverlaps([0, 0, 2, .8, 30], [.5, .3, 2, .8, 60]), true)

  const room = makeRoom('Living room')
  room.furniture = []
  const rotatedSofa = {
    key: 's1',
    label: 'Sofa',
    model: 'sofa',
    width: 2.15,
    height: .78,
    depth: .92,
    scale: 1,
    x: 2.1,
    z: 1.9,
    rotation: 45,
  }
  assert.equal(fits(rotatedSofa, room), false)
  const corners = obbCorners(0, 0, 2, 1, 90)
  assert.ok(Math.abs(corners[0][0] - .5) < 1e-6)
})

test('dimensionsOf scales cleanly and findPlacement finds non-overlapping spot', () => {
  const room = makeRoom('Living room')
  const newChair = {
    key: 'custom-1',
    label: 'Accent Chair',
    model: 'chair',
    width: .8,
    height: .85,
    depth: .8,
    scale: 1.25,
    rotation: 0,
  }
  assert.deepEqual(dimensionsOf(newChair), [1, 1.0625, 1])
  const placed = findPlacement(newChair, room)
  assert.ok(placed !== null)
  assert.equal(fits(placed, room), true)
})

test('snapPlacement snaps to grid and room walls', () => {
  const room = makeRoom('Living room')
  room.width = 4
  room.depth = 4
  room.furniture = []
  const item = { key: 'c1', model: 'chair', width: 1, height: .8, depth: 1, scale: 1, rotation: 0 }

  const [gx, gz] = snapPlacement(0.44, -0.76, item, room, { gridSnap: true, wallSnap: false })
  assert.deepEqual([gx, gz], [0.4, -0.8])

  const [wx, wz] = snapPlacement(1.42, 0, item, room, { gridSnap: false, wallSnap: true })
  assert.deepEqual([wx, wz], [1.5, 0])
})

test('payload preserves canonical 3D customization fields', () => {
  const room = makeRoom('Living room')
  room.furniture[0].rotation = 135
  room.furniture[0].color = '#72806c'
  room.furniture[0].material = 'fabric'
  room.furniture[0].locked = true
  const out = payload(room)
  assert.equal(out.furniture[0].rotation, 135)
  assert.equal(out.furniture[0].color, '#72806c')
  assert.equal(out.furniture[0].material, 'fabric')
  assert.equal(out.furniture[0].locked, true)
})
