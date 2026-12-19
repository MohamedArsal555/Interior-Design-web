import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera.js'
import { Engine } from '@babylonjs/core/Engines/engine.js'
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js'
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js'
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js'
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js'
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder.js'
import { PBRMetallicRoughnessMaterial } from '@babylonjs/core/Materials/PBR/pbrMetallicRoughnessMaterial.js'
import '@babylonjs/core/Shaders/color.fragment.js'
import '@babylonjs/core/Shaders/color.vertex.js'
import '@babylonjs/core/Shaders/pbr.fragment.js'
import '@babylonjs/core/Shaders/pbr.vertex.js'
import { Scene } from '@babylonjs/core/scene.js'
import { attachFurnitureAsset, buildFurniture, disposeGroup, makeGroup } from './scene.js'
import { defaultDimensions, furnitureModel } from '../services/room.js'

export default function ModelPreview3D({ assetUrl, model = 'chair', width, height, depth, label = 'Furniture preview' }) {
  const hostRef = useRef(null)
  const viewRef = useRef(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const host = hostRef.current
    if (!host) return undefined
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-label', label)

    let engine
    try {
      engine = new Engine(canvas, true, { alpha: false })
    } catch {
      engine?.dispose()
      setError('WebGL 2 is required for interactive 3D preview.')
      return undefined
    }

    host.append(canvas)
    engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5))
    const scene = new Scene(engine)
    scene.useRightHandedSystem = true
    scene.clearColor = Color4.FromHexString('#eee8dcff')

    const camera = new ArcRotateCamera('preview orbit', Math.PI / 4, 1.1, 2.6, new Vector3(0, .35, 0), scene)
    camera.fov = 38 * Math.PI / 180
    camera.minZ = .05
    camera.maxZ = 30
    camera.lowerBetaLimit = .15
    camera.upperBetaLimit = Math.PI / 2 - .05
    camera.lowerRadiusLimit = .8
    camera.upperRadiusLimit = 10
    camera.panningSensibility = 0
    camera.wheelDeltaPercentage = .03
    camera.attachControl(canvas)

    const ambient = new HemisphericLight('ambient', Vector3.Up(), scene)
    ambient.diffuse = Color3.FromHexString('#fff6e8').toLinearSpace()
    ambient.groundColor = Color3.FromHexString('#9b8976').toLinearSpace()
    ambient.intensity = 1.15
    const key = new DirectionalLight('key', new Vector3(-3, -6, -4).normalize(), scene)
    key.position.set(3, 6, 4)
    key.intensity = 1.85

    const floor = CreateDisc('turntable', { radius: 1.8, tessellation: 40 }, scene)
    floor.rotation.x = Math.PI / 2
    const floorMat = new PBRMetallicRoughnessMaterial('turntable', scene)
    floorMat.baseColor = Color3.FromHexString('#e4ddd0').toLinearSpace()
    floorMat.metallic = 0
    floorMat.roughness = .95
    floor.material = floorMat

    let frame = null
    let alive = true
    function requestRender() {
      if (frame === null && alive) frame = requestAnimationFrame(render)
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

    scene.onPointerObservable.add(requestRender)
    const observer = new ResizeObserver(() => {
      if (!host.clientWidth || !host.clientHeight) return
      engine.resize()
      requestRender()
    })
    observer.observe(host)

    viewRef.current = { scene, camera, requestRender, group: null }
    requestRender()

    return () => {
      alive = false
      if (frame !== null) cancelAnimationFrame(frame)
      observer.disconnect()
      camera.detachControl()
      if (viewRef.current?.group) disposeGroup(viewRef.current.group)
      scene.dispose()
      engine.dispose()
      canvas.remove()
      viewRef.current = null
    }
  }, [label])

  useEffect(() => {
    const current = viewRef.current
    if (!current) return
    if (current.group) {
      disposeGroup(current.group)
      current.group = null
    }
    setError('')
    setStatus('')

    const safeModel = furnitureModel(model)
    const [defW, defH, defD] = defaultDimensions[safeModel]
    const w = Number(width || defW)
    const h = Number(height || defH)
    const d = Number(depth || defD)

    const fitCamera = () => {
      const maxDim = Math.max(w, h, d, .5)
      current.camera.setTarget(new Vector3(0, h * .45, 0))
      current.camera.radius = maxDim * 2.15
      current.requestRender()
      current.scene.executeWhenReady(current.requestRender)
    }

    if (assetUrl) {
      setStatus('Loading 3D model…')
      const group = makeGroup(current.scene, label)
      current.group = group
      group.metadata.overrideMaterials = []
      group.metadata.assetLoading = true
      attachFurnitureAsset(
        group,
        { url: assetUrl, width: w, height: h, depth: d },
        () => {
          if (viewRef.current !== current) return
          if (group.metadata.assetError) {
            setStatus('')
            setError('Could not load this 3D GLB model.')
          } else {
            setStatus('')
            fitCamera()
          }
        },
        { width: w, height: h, depth: d },
      )
    } else {
      const group = buildFurniture(current.scene, safeModel)
      group.scaling.set(w / defW, h / defH, d / defD)
      current.group = group
      fitCamera()
    }
  }, [assetUrl, model, width, height, depth, label])

  function zoom(factor) {
    const current = viewRef.current
    if (!current) return
    current.camera.radius = Math.max(
      current.camera.lowerRadiusLimit,
      Math.min(current.camera.upperRadiusLimit, current.camera.radius * factor),
    )
    current.requestRender()
  }

  return (
    <div className="model-preview-shell">
      <div className="model-preview-canvas" ref={hostRef} />
      {status && <p className="preview-model-status" role="status">{status}</p>}
      {error ? (
        <p className="preview-error" role="alert">{error}</p>
      ) : (
        <div className="viewer-tools">
          <button type="button" className="icon-button" onClick={() => zoom(.82)} aria-label="Zoom in"><Plus size={16} /></button>
          <button type="button" className="icon-button" onClick={() => zoom(1.22)} aria-label="Zoom out"><Minus size={16} /></button>
          <button
            type="button"
            className="icon-button"
            onClick={() => {
              const c = viewRef.current
              if (!c) return
              c.camera.alpha = Math.PI / 4
              c.camera.beta = 1.1
              c.requestRender()
            }}
            aria-label="Reset camera"
          >
            <RotateCcw size={15} />
          </button>
        </div>
      )}
    </div>
  )
}
