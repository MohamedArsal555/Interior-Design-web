import { lazy, Suspense, useEffect, useState } from 'react'
import { Box, RefreshCw, Sparkles, Upload, XCircle } from 'lucide-react'
import { categories, ErrorNote, furnitureCategories, Modal, styles } from './UI.jsx'
import { api, saveWithChairModels } from '../services/api.js'
import { defaultDimensions, footprints } from '../services/room.js'

const ModelPreview3D = lazy(() => import('./ModelPreview3D.jsx'))

export const fieldsets = {
  designs: [['title', 'Title'], ['category', 'Room category', categories], ['style', 'Style', styles],
    ['description', 'Description', 'textarea'], ['image', 'Image URL']],
  furniture: [['title', 'Title'], ['category', 'Category', furnitureCategories], ['price', 'Price (INR)', 'number'],
    ['description', 'Description', 'textarea'], ['image', 'Image URL']],
  designers: [['name', 'Name'], ['specialty', 'Specialty'], ['bio', 'Biography', 'textarea'],
    ['image', 'Image URL'], ['active', 'Available for new bookings', 'checkbox']],
}

const CREATION_MODES = [
  ['ai_generated', 'Generate 3D from Image'],
  ['uploaded_glb', 'Upload Existing GLB'],
  ['template', 'Built-in Template'],
]

function initialMode(item) {
  if (!item) return 'ai_generated'
  if (item.model_source === 'ai_generated' || item.generation_job_id) return 'ai_generated'
  if (item.model_asset || item.model_source === 'uploaded_glb') return 'uploaded_glb'
  return 'template'
}

export default function CatalogForm({ group, item, onClose, onSaved }) {
  const [image, setImage] = useState(item?.image || '')
  const [imagePreviewUrl, setImagePreviewUrl] = useState(item?.image || '')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Furniture 3D creation state
  const [mode, setMode] = useState(() => initialMode(item))
  const [templateModel, setTemplateModel] = useState(item?.model || 'chair')
  const [provider, setProvider] = useState('triposr')
  const [remoteUrl, setRemoteUrl] = useState(() => {
    try { return localStorage.getItem('designspace-gpu-url') || '' } catch { return '' }
  })
  const [aiStatus, setAiStatus] = useState(null)
  const [checkingAi, setCheckingAi] = useState(false)
  const [modelFile, setModelFile] = useState(null)
  const [modelAsset, setModelAsset] = useState(item?.model_asset || null)
  const [dims, setDims] = useState(() => {
    const def = defaultDimensions[item?.model || 'chair']
    return {
      width: item?.width ?? item?.model_asset?.width ?? def[0],
      height: item?.height ?? item?.model_asset?.height ?? def[1],
      depth: item?.depth ?? item?.model_asset?.depth ?? def[2],
    }
  })
  const [job, setJob] = useState(null)
  const [uploadingGlb, setUploadingGlb] = useState(false)

  async function checkAiConnection(nextProvider = provider, nextUrl = remoteUrl) {
    if (group !== 'furniture') return
    setCheckingAi(true)
    try {
      const params = new URLSearchParams({ provider: nextProvider })
      const cleaned = (nextUrl || '').trim()
      if (cleaned) params.set('remote_url', cleaned)
      const status = await api('/admin/ai/status?' + params.toString())
      setAiStatus(status)
    } catch (problem) {
      setAiStatus({ available: false, mode: 'unavailable', message: problem.message })
    } finally {
      setCheckingAi(false)
    }
  }

  useEffect(() => {
    if (group !== 'furniture' || mode !== 'ai_generated') return undefined
    checkAiConnection(provider, remoteUrl)
    return undefined
  }, [group, mode, provider])

  useEffect(() => {
    if (!file) {
      setImagePreviewUrl(image)
      return undefined
    }
    const url = URL.createObjectURL(file)
    setImagePreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file, image])

  // Poll active generation job status without fabricated progress percentages.
  useEffect(() => {
    if (!job || ['Completed', 'Failed', 'Cancelled'].includes(job.status)) return undefined
    const timer = window.setInterval(async () => {
      try {
        const latest = await api('/admin/generation-jobs/' + job.id)
        setJob(latest)
        if (latest.status === 'Completed' && latest.glb_url) {
          setModelAsset({
            asset_id: latest.model_asset_id,
            url: latest.glb_url,
            width: latest.bbox_width,
            height: latest.bbox_height,
            depth: latest.bbox_depth,
          })
          setDims({
            width: latest.bbox_width,
            height: latest.bbox_height,
            depth: latest.bbox_depth,
          })
        }
      } catch (problem) {
        setError(problem.message)
      }
    }, 1100)
    return () => window.clearInterval(timer)
  }, [job?.id, job?.status])

  function switchMode(nextMode) {
    setMode(nextMode)
    setError('')
    if (nextMode === 'template') {
      const def = defaultDimensions[templateModel] || [1, .8, 1]
      setDims({ width: def[0], height: def[1], depth: def[2] })
    }
  }

  function onTemplateChange(nextTemplate) {
    setTemplateModel(nextTemplate)
    const def = defaultDimensions[nextTemplate] || [1, .8, 1]
    setDims({ width: def[0], height: def[1], depth: def[2] })
  }

  async function handleGlbUpload(selectedFile) {
    setModelFile(selectedFile)
    if (!selectedFile) return
    setUploadingGlb(true)
    setError('')
    try {
      const formData = new FormData()
      formData.append('file', selectedFile)
      const uploaded = await api('/admin/furniture-models', { method: 'POST', data: formData })
      setModelAsset({
        asset_id: uploaded.asset_id,
        url: uploaded.url,
        width: uploaded.width,
        height: uploaded.height,
        depth: uploaded.depth,
        vertex_count: uploaded.vertex_count,
        triangle_count: uploaded.triangle_count,
        file_size: uploaded.file_size,
      })
      setDims({ width: uploaded.width, height: uploaded.height, depth: uploaded.depth })
    } catch (problem) {
      setError(problem.message)
      setModelFile(null)
    } finally {
      setUploadingGlb(false)
    }
  }

  async function startGeneration() {
    setError('')
    let sourceFile = file
    if (!sourceFile && image) {
      try {
        const resp = await fetch(image)
        if (!resp.ok) throw new Error('Could not read the specified furniture image for 3D generation.')
        const blob = await resp.blob()
        sourceFile = new File([blob], 'furniture.webp', { type: blob.type || 'image/webp' })
      } catch (problem) {
        setError(problem.message)
        return
      }
    }
    if (!sourceFile) {
      setError('Upload or select a furniture photograph before generating a 3D model.')
      return
    }
    try {
      const cleanedUrl = remoteUrl.trim()
      try {
        if (cleanedUrl) localStorage.setItem('designspace-gpu-url', cleanedUrl)
        else localStorage.removeItem('designspace-gpu-url')
      } catch {}
      const formData = new FormData()
      formData.append('file', sourceFile)
      formData.append('provider', provider)
      if (cleanedUrl) formData.append('remote_url', cleanedUrl)
      const created = await api('/admin/generation-jobs', { method: 'POST', data: formData })
      setJob(created)
    } catch (problem) {
      setError(problem.message)
    }
  }

  async function cancelGeneration() {
    if (!job) return
    try {
      const updated = await api(`/admin/generation-jobs/${job.id}/cancel`, { method: 'POST' })
      setJob(updated)
    } catch (problem) {
      setError(problem.message)
    }
  }

  async function retryGeneration() {
    if (!job) return
    setError('')
    try {
      const updated = await api(`/admin/generation-jobs/${job.id}/retry`, { method: 'POST' })
      setJob(updated)
    } catch (problem) {
      setError(problem.message)
    }
  }

  async function save(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = Object.fromEntries(new FormData(form))
    delete data.upload
    delete data.model_upload
    if (group === 'designers') data.active = form.elements.active.checked

    setBusy(true)
    setError('')
    try {
      if (file) {
        const upload = new FormData()
        upload.append('file', file)
        const result = await api('/admin/images', { method: 'POST', data: upload })
        data.image = result.image
        setImage(result.image)
        setFile(null)
        if (form.elements.upload) form.elements.upload.value = ''
      }

      if (group === 'furniture') {
        data.price = Number(data.price)
        const w = Number(dims.width)
        const h = Number(dims.height)
        const d = Number(dims.depth)
        if (!(w >= .05 && w <= 8 && h >= .05 && h <= 2.38 && d >= .05 && d <= 8)) {
          throw new Error('Confirm valid furniture dimensions (Width/Depth: 0.05–8 m, Height: 0.05–2.38 m).')
        }
        data.width = w
        data.height = h
        data.depth = d
        data.model = templateModel
        data.model_source = mode

        if (mode === 'template') {
          data.model_asset = null
          data.model_asset_id = null
          data.generation_job_id = null
        } else {
          if (!modelAsset?.url) {
            throw new Error(
              mode === 'ai_generated'
                ? 'Generate and verify a 3D GLB model first (or switch explicitly to Upload GLB or Built-in Template).'
                : 'Upload and validate a GLB model before saving.',
            )
          }
          data.model_asset = {
            asset_id: modelAsset.asset_id || null,
            url: modelAsset.url,
            width: w,
            depth: d,
            height: h,
          }
          data.model_asset_id = modelAsset.asset_id || null
          if (job?.original_image) data.original_image = job.original_image
          if (job?.processed_image) data.processed_image = job.processed_image
          if (job?.model_version) data.model_version = job.model_version
          if (job?.id) data.generation_job_id = job.id
        }
      }

      const path = '/admin/' + group + (item ? '/' + item.id : '')
      const method = item ? 'PUT' : 'POST'
      if (group === 'furniture') await saveWithChairModels(path, method, data)
      else await api(path, { method, data })
      onSaved()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  const title = group === 'designers' ? (item ? 'Edit designer profile' : 'Add designer') : (item ? 'Edit entry' : 'Add entry')
  const isJobActive = Boolean(job && !['Completed', 'Failed', 'Cancelled'].includes(job.status))

  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <form className="stack" onSubmit={save}>
        {fieldsets[group].map(([key, label, type]) => {
          if (type === 'checkbox') {
            return (
              <label className="check-field" key={key}>
                <input type="checkbox" name={key} defaultChecked={item?.[key] ?? true} />
                {label}
              </label>
            )
          }
          return (
            <label key={key}>
              {label}
              {Array.isArray(type) ? (
                <select name={key} defaultValue={item?.[key] ?? type[0]}>
                  {type.map(value => <option key={value} value={value}>{value}</option>)}
                </select>
              ) : type === 'textarea' ? (
                <textarea name={key} rows={3} required minLength={3} maxLength={3000} defaultValue={item?.[key]} />
              ) : key === 'image' ? (
                <input
                  name={key}
                  value={image}
                  onChange={event => setImage(event.target.value)}
                  maxLength={1000}
                  placeholder="https://… or upload below"
                />
              ) : (
                <input
                  name={key}
                  type={type || 'text'}
                  required
                  defaultValue={item?.[key]}
                  min={type === 'number' ? 0 : undefined}
                  max={type === 'number' ? 10000000 : undefined}
                  minLength={type === 'number' ? undefined : 2}
                  maxLength={key === 'name' ? 100 : 120}
                />
              )}
            </label>
          )
        })}

        <label>
          <span className="inline-label"><Upload size={15} /> Upload furniture photo (JPEG, PNG, WebP)</span>
          <input
            type="file"
            name="upload"
            accept="image/jpeg,image/png,image/webp"
            onChange={event => setFile(event.target.files[0] ?? null)}
          />
        </label>

        {group === 'furniture' && (
          <div className="panel stack">
            <strong>3D Model Source</strong>
            <div className="pills" role="group" aria-label="3D model source">
              {CREATION_MODES.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={mode === id}
                  onClick={() => switchMode(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            {mode === 'ai_generated' && (
              <div className="stack">
                <div className="image-pair-preview">
                  <div>
                    <small className="muted">Original image</small>
                    {imagePreviewUrl ? (
                      <img className="preview-thumb" src={imagePreviewUrl} alt="Original furniture" />
                    ) : (
                      <div className="preview-thumb media-placeholder">No photo selected</div>
                    )}
                  </div>
                  <div>
                    <small className="muted">Background removed</small>
                    {job?.processed_image || item?.processed_image ? (
                      <img
                        className="preview-thumb checkerboard"
                        src={job?.processed_image || item?.processed_image}
                        alt="Background-removed furniture"
                      />
                    ) : (
                      <div className="preview-thumb media-placeholder">Generated on run</div>
                    )}
                  </div>
                </div>

                <label>
                  Reconstruction method
                  <select value={provider} onChange={event => setProvider(event.target.value)} disabled={isJobActive}>
                    <option value="dining_set">Six-seat dining set (structured preset)</option>
                    <option value="triposr">TripoSR (stabilityai/TripoSR)</option>
                    <option value="sf3d">Stable Fast 3D (stabilityai/stable-fast-3d)</option>
                  </select>
                </label>

                {provider !== 'dining_set' && <label>
                  Remote GPU Worker URL (Kaggle / Colab / Cloud GPU)
                  <div className="add-piece">
                    <input
                      type="url"
                      value={remoteUrl}
                      disabled={isJobActive}
                      placeholder="https://your-worker.trycloudflare.com"
                      onChange={event => {
                        setRemoteUrl(event.target.value)
                        setAiStatus(null)
                      }}
                    />
                    <button
                      type="button"
                      className="button outline"
                      disabled={checkingAi || isJobActive}
                      onClick={() => checkAiConnection(provider, remoteUrl)}
                    >
                      {checkingAi ? 'Checking…' : 'Check connection'}
                    </button>
                  </div>
                </label>}

                <div
                  className={'notice' + (aiStatus?.available ? ' success' : aiStatus ? ' error' : '')}
                  role="status"
                >
                  {checkingAi ? (
                    <span>Checking AI 3D inference engine availability…</span>
                  ) : aiStatus ? (
                    <>
                      <div>
                        <strong>{aiStatus.mode === 'structured' ? 'Structured preset' : aiStatus.available ? 'AI Engine Ready' : 'AI Engine Unavailable'}</strong>
                        {' — '}
                        {aiStatus.message}
                      </div>
                      {!aiStatus.available && (
                        <small>
                          Option 1: Open{' '}
                          <code>backend/ai_ml/notebooks/{provider === 'sf3d' ? 'StableFast3D_Furniture_Generation.ipynb' : 'TripoSR_Furniture_Generation.ipynb'}</code>{' '}
                          (or <code>TripoSR_Furniture_Colab.ipynb</code>) with GPU enabled, export the GLB, then switch to{' '}
                          <strong>Upload Existing GLB</strong>.
                          {' '}Option 2: Run the worker cell inside the notebook, paste the{' '}
                          <code>https://*.trycloudflare.com</code> URL above, and click <strong>Check connection</strong>.
                        </small>
                      )}
                    </>
                  ) : (
                    <span>Click <strong>Check connection</strong> to verify AI engine availability before generating.</span>
                  )}
                </div>

                <div className="inline-actions">
                  <button
                    type="button"
                    className="button dark"
                    disabled={!aiStatus?.available || checkingAi || isJobActive || busy}
                    title={!aiStatus?.available ? 'Connect a CUDA GPU worker or local GPU runtime first' : undefined}
                    onClick={startGeneration}
                  >
                    <Sparkles size={15} /> {modelAsset?.url ? 'Regenerate 3D' : 'Generate 3D'}
                  </button>
                  {(job?.processed_image || item?.processed_image) && (
                    <a
                      className="button outline"
                      href={job?.processed_image || item?.processed_image}
                      download="furniture-foreground.png"
                    >
                      Download cleaned PNG
                    </a>
                  )}
                  {isJobActive && (
                    <button type="button" className="button outline" onClick={cancelGeneration}>
                      <XCircle size={15} /> Cancel
                    </button>
                  )}
                  {job && ['Failed', 'Cancelled'].includes(job.status) && (
                    <button type="button" className="button outline" onClick={retryGeneration}>
                      <RefreshCw size={15} /> Retry
                    </button>
                  )}
                </div>

                {job && (
                  <div className="notice" role="status">
                    <div>
                      <strong>Status: {job.status}</strong> — {job.stage_message}
                    </div>
                    {job.status === 'Completed' && (
                      <small>
                        Triangles: {job.triangle_count?.toLocaleString()} · Vertices: {job.vertex_count?.toLocaleString()}
                        {job.inference_seconds != null ? ` · ${job.inference_seconds}s` : ''}
                        {job.memory_mb ? ` · ${job.memory_mb} MB VRAM` : ''}
                      </small>
                    )}
                    {job.error_message && <p className="danger">{job.error_message}</p>}
                  </div>
                )}
              </div>
            )}

            {mode === 'uploaded_glb' && (
              <div className="stack">
                <label>
                  <span className="inline-label">
                    <Upload size={15} /> {modelAsset?.url ? 'Replace GLB model (optional)' : 'Upload GLB model (.glb)'}
                  </span>
                  <input
                    type="file"
                    name="model_upload"
                    accept=".glb,model/gltf-binary"
                    disabled={uploadingGlb}
                    onChange={event => handleGlbUpload(event.target.files[0] ?? null)}
                  />
                </label>
                {uploadingGlb && <p className="notice">Validating and floor-aligning GLB…</p>}
                {modelAsset?.triangle_count && (
                  <small className="muted">
                    Validated GLB: {modelAsset.triangle_count.toLocaleString()} triangles · {(modelAsset.file_size / 1024).toFixed(1)} KB
                  </small>
                )}
              </div>
            )}

            {mode === 'template' && (
              <label>
                <span className="inline-label"><Box size={15} /> Built-in 3D template</span>
                <select value={templateModel} onChange={event => onTemplateChange(event.target.value)}>
                  {Object.keys(footprints).map(value => (
                    <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>
                  ))}
                </select>
              </label>
            )}

            {(mode === 'template' || modelAsset?.url) && (
              <Suspense fallback={<p className="notice">Loading interactive 3D preview…</p>}>
                <ModelPreview3D
                  assetUrl={mode === 'template' ? null : modelAsset?.url}
                  model={templateModel}
                  width={dims.width}
                  height={dims.height}
                  depth={dims.depth}
                  label="Catalog furniture 3D preview"
                />
              </Suspense>
            )}

            <div className="dimension-grid">
              {['width', 'height', 'depth'].map(dim => (
                <label key={dim}>
                  {dim[0].toUpperCase() + dim.slice(1)} (m)
                  <input
                    type="number"
                    min=".05"
                    max={dim === 'height' ? 2.38 : 8}
                    step=".01"
                    required
                    value={dims[dim]}
                    onChange={event => setDims(prev => ({ ...prev, [dim]: event.target.value }))}
                  />
                </label>
              ))}
            </div>
            <small className="muted">Confirm physical real-world dimensions (metres) for accurate room scale & collision checks.</small>
          </div>
        )}

        <ErrorNote message={error} />
        <button
          type="submit"
          className="button dark"
          disabled={
            busy ||
            uploadingGlb ||
            isJobActive ||
            (group === 'furniture' && mode !== 'template' && !modelAsset?.url)
          }
        >
          {busy ? 'Saving…' : group === 'designers' ? 'Save designer' : 'Approve & save entry'}
        </button>
        {group === 'furniture' && mode === 'ai_generated' && !modelAsset?.url && (
          <small className="muted">
            Generate and preview a valid GLB model first, or switch to <strong>Upload Existing GLB</strong> or <strong>Built-in Template</strong>.
          </small>
        )}
      </form>
    </Modal>
  )
}
