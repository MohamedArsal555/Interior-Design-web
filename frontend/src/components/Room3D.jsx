import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { buildRoom, disposeGroup, syncFurniture } from './scene.js'

export default function Room3D({ room }) {
  const container = useRef(null)
  const view = useRef(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const host = container.current
    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
    } catch {
      setError('3D needs WebGL 2. You can keep working in the floor plan.')
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D room model')
    host.append(renderer.domElement)
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#e9e3d7')
    const camera = new THREE.PerspectiveCamera(40, 1, .1, 70)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.enablePan = false
    controls.minPolarAngle = .22
    controls.maxPolarAngle = Math.PI / 2 - .10
    controls.target.set(0, .45, 0)
    scene.add(new THREE.HemisphereLight('#fff4e2', '#a18c77', 2.4))
    const sun = new THREE.DirectionalLight('#fff5e7', 2.3)
    sun.position.set(4, 8, 4)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, far: 25 })
    sun.shadow.normalBias = .025
    scene.add(sun)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(100, 100),
      new THREE.MeshStandardMaterial({ color: '#e9e3d7', roughness: 1 }))
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -.165
    ground.receiveShadow = true
    scene.add(ground)
    const furniture = new THREE.Group()
    scene.add(furniture)

    function reset() {
      const scale = Math.max(view.current.width, view.current.depth) / 5
      const narrow = Math.max(1, .95 / camera.aspect)
      camera.position.set(6.4 * scale * narrow, 5.5 * scale * narrow, 7.8 * scale * narrow)
      controls.target.set(0, .45, 0)
      controls.minDistance = 2.8
      controls.maxDistance = 28
      controls.update()
    }

    let frame = null
    function requestRender() {
      if (frame === null) frame = requestAnimationFrame(render)
    }
    function render() {
      frame = null
      controls.update()
      const model = view.current.model
      if (model) {
        const visibility = [camera.position.z >= -view.current.depth / 2, camera.position.x >= -view.current.width / 2]
        model.walls.forEach((wall, index) => {
          wall.visible = visibility[index]
          model.baseboards[index].visible = visibility[index]
        })
      }
      renderer.render(scene, camera)
    }
    controls.addEventListener('change', requestRender)
    view.current = { scene, model: null, furniture, meshes: new Map(), camera, controls, reset, requestRender,
      width: room.width, depth: room.depth, wall: null, floor: null }
    const observer = new ResizeObserver(() => {
      const width = host.clientWidth
      const height = host.clientHeight
      if (!width || !height) return
      const firstSize = camera.aspect === 1 && !renderer.domElement.dataset.ready
      renderer.setSize(width, height)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderer.domElement.dataset.ready = 'true'
      if (firstSize) reset()
      requestRender()
    })
    observer.observe(host)
    reset()

    function lost(event) {
      event.preventDefault()
      setError('The browser lost the 3D connection. Switch to the floor plan and reopen 3D to retry.')
    }
    renderer.domElement.addEventListener('webglcontextlost', lost)
    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
      observer.disconnect()
      controls.removeEventListener('change', requestRender)
      controls.dispose()
      renderer.domElement.removeEventListener('webglcontextlost', lost)
      disposeGroup(scene)
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
      view.current = null
    }
  }, [])

  useEffect(() => {
    const current = view.current
    if (!current) return
    const changedDimensions = current.width !== room.width || current.depth !== room.depth
    if (!current.model || changedDimensions || current.wall !== room.wall || current.floor !== room.floor) {
      if (current.model) {
        current.scene.remove(current.model.group)
        disposeGroup(current.model.group)
      }
      current.width = room.width
      current.depth = room.depth
      current.wall = room.wall
      current.floor = room.floor
      current.model = buildRoom(room)
      current.scene.add(current.model.group)
      if (changedDimensions) current.reset()
    }
    syncFurniture(current.furniture, current.meshes, room.furniture)
    current.requestRender()
  }, [room])

  function zoom(factor) {
    const current = view.current
    if (!current) return
    const { camera, controls } = current
    const direction = camera.position.clone().sub(controls.target)
    direction.setLength(THREE.MathUtils.clamp(direction.length() * factor, controls.minDistance, controls.maxDistance))
    camera.position.copy(controls.target).add(direction)
    controls.update()
  }

  return <div className="preview-shell">
    <div className="preview-canvas" ref={container} />
    {error ? <p className="preview-error" role="alert">{error}</p> : <div className="viewer-tools">
      <button type="button" className="icon-button" onClick={() => zoom(.82)} aria-label="Zoom in"><Plus size={17} /></button>
      <button type="button" className="icon-button" onClick={() => zoom(1.2)} aria-label="Zoom out"><Minus size={17} /></button>
      <button type="button" className="icon-button" onClick={() => view.current?.reset()} aria-label="Reset camera"><RotateCcw size={16} /></button>
    </div>}
  </div>
}
