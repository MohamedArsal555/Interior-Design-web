import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera.js'
import { Engine } from '@babylonjs/core/Engines/engine.js'
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents.js'
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js'
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js'
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator.js'
import { PBRMetallicRoughnessMaterial } from '@babylonjs/core/Materials/PBR/pbrMetallicRoughnessMaterial.js'
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js'
import { Plane } from '@babylonjs/core/Maths/math.plane.js'
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js'
import '@babylonjs/core/Culling/ray.js'
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder.js'
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js'
import '@babylonjs/core/Shaders/color.fragment.js'
import '@babylonjs/core/Shaders/color.vertex.js'
import '@babylonjs/core/Shaders/pbr.fragment.js'
import '@babylonjs/core/Shaders/pbr.vertex.js'
import '@babylonjs/core/Shaders/postprocess.vertex.js'
import '@babylonjs/core/Shaders/rgbdDecode.fragment.js'
import '@babylonjs/core/Shaders/shadowMap.fragment.js'
import '@babylonjs/core/Shaders/shadowMap.vertex.js'
import '@babylonjs/core/Shaders/ShadersInclude/shadowMapFragmentSoftTransparentShadow.js'
import { Scene } from '@babylonjs/core/scene.js'
import { fits } from '../services/room.js'
import { buildRoom, disposeGroup, syncFurniture } from './scene.js'

export default function Room3D({ room, selected = null, onSelect, onMove, interactive = true }) {
  const container = useRef(null)
  const view = useRef(null)
  const roomRef = useRef(room)
  const selectedRef = useRef(selected)
  const callbacksRef = useRef({ onSelect, onMove, interactive })
  const [error, setError] = useState('')
  const [modelStatus, setModelStatus] = useState('')

  roomRef.current = room
  selectedRef.current = selected
  callbacksRef.current = { onSelect, onMove, interactive }

  useEffect(() => {
    const host = container.current
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-label', 'Interactive 3D room model')

    let engine
    try {
      engine = new Engine(canvas, true, { alpha: false })
      if (engine.webGLVersion < 2) throw new Error('WebGL 2 unavailable')
    } catch {
      engine?.dispose()
      setError('3D needs WebGL 2. You can keep working in the floor plan.')
      return undefined
    }

    host.append(canvas)
    engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.6))
    const scene = new Scene(engine)
    scene.useRightHandedSystem = true
    scene.skipPointerMovePicking = true
    scene.clearColor = Color4.FromHexString('#e9e3d7ff')

    const target = new Vector3(0, .45, 0)
    const camera = new ArcRotateCamera('room orbit', 0, 1, 10, target.clone(), scene)
    camera.fov = 40 * Math.PI / 180
    camera.minZ = .1
    camera.maxZ = 70
    camera.lowerBetaLimit = .22
    camera.upperBetaLimit = Math.PI / 2 - .10
    camera.lowerRadiusLimit = 2.8
    camera.upperRadiusLimit = 28
    camera.panningSensibility = 0
    camera.wheelDeltaPercentage = .025
    camera.inertia = .85
    camera.inputs.removeByType('ArcRotateCameraKeyboardMoveInput')
    camera.attachControl(canvas)

    const ambient = new HemisphericLight('ambient', Vector3.Up(), scene)
    ambient.diffuse = Color3.FromHexString('#fff4e2').toLinearSpace()
    ambient.groundColor = Color3.FromHexString('#a18c77').toLinearSpace()
    ambient.intensity = 1.05
    const sun = new DirectionalLight('sun', new Vector3(-4, -8, -4).normalize(), scene)
    sun.position.set(4, 8, 4)
    sun.diffuse = Color3.FromHexString('#fff5e7').toLinearSpace()
    sun.intensity = 2
    sun.shadowFrustumSize = 15
    sun.shadowMinZ = .1
    sun.shadowMaxZ = 28
    const shadows = new ShadowGenerator(1024, sun)
    shadows.usePercentageCloserFiltering = true
    shadows.normalBias = .025

    const ground = CreateGround('surround', { width: 100, height: 100 }, scene)
    const material = new PBRMetallicRoughnessMaterial('surround', scene)
    material.baseColor = Color3.FromHexString('#e9e3d7').toLinearSpace()
    material.metallic = 0
    material.roughness = 1
    ground.material = material
    ground.position.y = -.165
    ground.receiveShadows = true
    ground.isPickable = false

    const furniture = new TransformNode('placed furniture', scene)
    const floorPlane = Plane.FromPositionAndNormal(Vector3.Zero(), Vector3.Up())

    let frame = null
    let canRender = true
    function requestRender() {
      if (frame === null && canRender) frame = requestAnimationFrame(render)
    }

    function render() {
      frame = null
      engine.beginFrame()
      try {
        scene.render()
      } finally {
        engine.endFrame()
      }
      if (camera.inertialAlphaOffset || camera.inertialBetaOffset || camera.inertialRadiusOffset) {
        requestRender()
      }
    }

    scene.onBeforeCameraRenderObservable.add(() => {
      const current = view.current
      if (!current?.model) return
      const { walls, baseboards } = current.model
      const visibility = [camera.position.z >= -current.depth / 2, camera.position.x >= -current.width / 2]
      walls.forEach((wall, index) => {
        wall.isVisible = visibility[index]
        baseboards[index].isVisible = visibility[index]
      })
    })

    function floorIntersection(clientX, clientY) {
      const rect = canvas.getBoundingClientRect()
      const px = (clientX - rect.left) * engine.getHardwareScalingLevel()
      const py = (clientY - rect.top) * engine.getHardwareScalingLevel()
      const ray = scene.createPickingRay(px, py, Matrix.Identity(), camera)
      const dist = ray.intersectsPlane(floorPlane)
      if (dist === null || dist <= 0) return null
      return ray.origin.add(ray.direction.scale(dist))
    }

    let drag = null
    let cameraDetached = false

    function endDrag() {
      if (cameraDetached) {
        camera.attachControl(canvas)
        cameraDetached = false
      }
      drag = null
      canvas.style.cursor = ''
    }

    scene.onPointerObservable.add(pointerInfo => {
      requestRender()
      const { interactive: canEdit, onSelect: selectFn, onMove: moveFn } = callbacksRef.current
      if (!canEdit) return

      if (pointerInfo.type === PointerEventTypes.POINTERDOWN) {
        const evt = pointerInfo.event
        if (evt.button !== 0) return
        const pick = scene.pick(scene.pointerX, scene.pointerY, mesh => Boolean(mesh.metadata?.furnitureKey))
        const hitKey = pick?.hit ? pick.pickedMesh?.metadata?.furnitureKey : null
        if (!hitKey) {
          selectFn?.(null)
          return
        }
        selectFn?.(hitKey)
        const item = roomRef.current.furniture.find(entry => entry.key === hitKey)
        if (!item || item.locked || !moveFn) return
        const pt = floorIntersection(evt.clientX, evt.clientY)
        if (!pt) return
        camera.detachControl()
        cameraDetached = true
        drag = { key: hitKey, offsetX: item.x - pt.x, offsetZ: item.z - pt.z }
        canvas.style.cursor = 'grabbing'
      } else if (pointerInfo.type === PointerEventTypes.POINTERMOVE && drag) {
        const evt = pointerInfo.event
        const pt = floorIntersection(evt.clientX, evt.clientY)
        if (!pt) return
        callbacksRef.current.onMove?.(drag.key, pt.x + drag.offsetX, pt.z + drag.offsetZ, true)
      } else if (pointerInfo.type === PointerEventTypes.POINTERUP && drag) {
        endDrag()
      }
    })

    window.addEventListener('pointerup', endDrag)
    window.addEventListener('pointercancel', endDrag)

    function reset() {
      const scale = Math.max(view.current.width, view.current.depth) / 5
      const aspect = host.clientWidth / (host.clientHeight || 1)
      const narrow = aspect > 0 ? Math.max(1, .95 / aspect) : 1
      camera.inertialAlphaOffset = 0
      camera.inertialBetaOffset = 0
      camera.inertialRadiusOffset = 0
      camera.setTarget(target.clone())
      camera.setPosition(new Vector3(6.4, 5.5, 7.8).scaleInPlace(scale * narrow))
      requestRender()
    }

    view.current = {
      scene, model: null, furniture, shadows, meshes: new Map(), camera, reset, requestRender,
      width: room.width, depth: room.depth, wall: null, floor: null,
    }

    let sized = false
    const observer = new ResizeObserver(() => {
      if (!host.clientWidth || !host.clientHeight) return
      engine.resize()
      if (!sized) {
        sized = true
        reset()
      }
      requestRender()
    })
    observer.observe(host)
    engine.resize()
    reset()

    function lost(event) {
      event.preventDefault()
      canRender = false
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      endDrag()
      setError('The browser lost the 3D connection. Switch to the floor plan and reopen 3D to retry.')
    }
    canvas.addEventListener('webglcontextlost', lost)
    return () => {
      canRender = false
      if (frame !== null) cancelAnimationFrame(frame)
      window.removeEventListener('pointerup', endDrag)
      window.removeEventListener('pointercancel', endDrag)
      observer.disconnect()
      canvas.removeEventListener('webglcontextlost', lost)
      camera.detachControl()
      for (const mesh of view.current.meshes.values()) disposeGroup(mesh)
      scene.dispose()
      engine.dispose()
      canvas.remove()
      view.current = null
    }
  }, [])

  useEffect(() => {
    const current = view.current
    if (!current) return
    const changedDimensions = current.width !== room.width || current.depth !== room.depth
    if (!current.model || changedDimensions || current.wall !== room.wall || current.floor !== room.floor) {
      if (current.model) disposeGroup(current.model.group)
      current.width = room.width
      current.depth = room.depth
      current.wall = room.wall
      current.floor = room.floor
      current.model = buildRoom(current.scene, room)
      if (changedDimensions) current.reset()
    }

    const invalidKeys = new Set(
      room.furniture.filter(item => !fits(item, room)).map(item => item.key),
    )

    function refreshModels() {
      if (view.current !== current) return
      const entries = [...current.meshes.values()].map(mesh => mesh.metadata)
      const failed = entries.filter(entry => entry.assetError).map(entry => entry.label)
      const loading = entries.some(entry => entry.assetLoading)
      setModelStatus(
        failed.length
          ? '3D model unavailable for ' + failed.join(', ') + '.'
          : loading ? 'Loading furniture models…' : '',
      )
      current.shadows.getShadowMap().renderList = current.scene.meshes.filter(mesh => mesh.metadata?.castsShadow)
      current.requestRender()
      current.scene.executeWhenReady(current.requestRender)
    }

    syncFurniture(current.furniture, current.meshes, room.furniture, refreshModels, {
      selected,
      invalidKeys,
    })
    refreshModels()
  }, [room, selected])

  function zoom(factor) {
    const current = view.current
    if (!current) return
    const { camera } = current
    camera.radius = Math.max(camera.lowerRadiusLimit, Math.min(camera.upperRadiusLimit, camera.radius * factor))
    current.requestRender()
  }

  return (
    <div className="preview-shell">
      <div className="preview-canvas" ref={container} />
      {modelStatus && <p className="preview-model-status" role="status">{modelStatus}</p>}
      {error ? (
        <p className="preview-error" role="alert">{error}</p>
      ) : (
        <div className="viewer-tools">
          <button type="button" className="icon-button" onClick={() => zoom(.82)} aria-label="Zoom in"><Plus size={17} /></button>
          <button type="button" className="icon-button" onClick={() => zoom(1.2)} aria-label="Zoom out"><Minus size={17} /></button>
          <button type="button" className="icon-button" onClick={() => view.current?.reset()} aria-label="Reset camera"><RotateCcw size={16} /></button>
        </div>
      )}
    </div>
  )
}
