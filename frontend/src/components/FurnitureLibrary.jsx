import { lazy, Suspense, useMemo, useState } from 'react'
import { Eye, Plus, Replace, Search } from 'lucide-react'
import { currency, furnitureCategories, Media, Modal } from './UI.jsx'
import { defaultDimensions, furnitureModel } from '../services/room.js'

const ModelPreview3D = lazy(() => import('./ModelPreview3D.jsx'))

const SOURCE_LABELS = {
  template: 'Template',
  uploaded_glb: 'GLB',
  ai_generated: 'AI 3D',
}

function resolveDimensions(item) {
  const safeModel = furnitureModel(item.model)
  const [defW, defH, defD] = defaultDimensions[safeModel]
  return [
    Number(item.width ?? item.model_asset?.width ?? defW),
    Number(item.height ?? item.model_asset?.height ?? defH),
    Number(item.depth ?? item.model_asset?.depth ?? defD),
  ]
}

function resolveSource(item) {
  if (item.model_source) return item.model_source
  return item.model_asset ? 'uploaded_glb' : 'template'
}

export default function FurnitureLibrary({ items, loading, error, onRetry, onAdd, replaceTarget = null, onCancelReplace }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [source, setSource] = useState('')
  const [previewItem, setPreviewItem] = useState(null)

  const filtered = useMemo(() => {
    if (!items) return []
    const needle = query.trim().toLowerCase()
    return items.filter(item => {
      if (category && item.category !== category) return false
      const itemSource = resolveSource(item)
      if (source && itemSource !== source) return false
      if (!needle) return true
      return (
        item.title.toLowerCase().includes(needle) ||
        item.category.toLowerCase().includes(needle) ||
        (item.description || '').toLowerCase().includes(needle)
      )
    })
  }, [items, query, category, source])

  return (
    <section className="furniture-library" aria-label="Furniture library">
      <div className="library-head">
        <div>
          <h2>{replaceTarget ? `Replace "${replaceTarget.label}"` : 'Furniture library'}</h2>
          <small className="muted">
            {replaceTarget ? 'Choose a replacement piece or cancel.' : 'Browse templates, GLB assets, and AI models.'}
          </small>
        </div>
        {replaceTarget && (
          <button type="button" className="button outline" onClick={onCancelReplace}>Cancel</button>
        )}
      </div>

      {error && (
        <div className="notice error">
          {error}{' '}
          <button type="button" className="plain-button" onClick={onRetry}>Retry</button>
        </div>
      )}

      <div className="library-filters">
        <label className="search-field">
          <Search size={15} />
          <input
            type="search"
            aria-label="Search furniture library"
            placeholder="Search furniture"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        </label>
        <div className="library-selects">
          <select aria-label="Filter by category" value={category} onChange={event => setCategory(event.target.value)}>
            <option value="">All categories</option>
            {furnitureCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
          </select>
          <select aria-label="Filter by 3D source" value={source} onChange={event => setSource(event.target.value)}>
            <option value="">All sources</option>
            <option value="template">Built-in</option>
            <option value="uploaded_glb">GLB</option>
            <option value="ai_generated">AI 3D</option>
          </select>
        </div>
      </div>

      {loading ? (
        <p className="notice">Loading furniture library…</p>
      ) : !filtered.length ? (
        <p className="notice">No furniture pieces match these filters.</p>
      ) : (
        <div className="library-list">
          {filtered.map(item => {
            const [w, h, d] = resolveDimensions(item)
            const src = resolveSource(item)
            return (
              <article key={item.id} className="library-card">
                <div className="library-thumb">
                  <Media src={item.image} alt={item.title} />
                  <span className="source-badge">{SOURCE_LABELS[src] || 'Template'}</span>
                </div>
                <div className="library-body">
                  <strong>{item.title}</strong>
                  <small className="muted">
                    {item.category} · {w.toFixed(2)}×{d.toFixed(2)}×{h.toFixed(2)} m
                  </small>
                  <div className="library-card-actions">
                    <span>{currency.format(item.price)}</span>
                    <div className="inline-actions">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Preview ${item.title} in 3D`}
                        title="3D preview"
                        onClick={() => setPreviewItem(item)}
                      >
                        <Eye size={15} />
                      </button>
                      <button
                        type="button"
                        className="button dark compact-btn"
                        aria-label={`${replaceTarget ? 'Replace with' : 'Add'} ${item.title}`}
                        onClick={() => onAdd(item)}
                      >
                        {replaceTarget ? <><Replace size={14} /> Use</> : <><Plus size={14} /> Add</>}
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {previewItem && (() => {
        const [pw, ph, pd] = resolveDimensions(previewItem)
        return (
          <Modal title={previewItem.title} onClose={() => setPreviewItem(null)}>
            <Suspense fallback={<p className="notice">Preparing 3D preview…</p>}>
              <ModelPreview3D
                assetUrl={previewItem.model_asset?.url}
                model={previewItem.model}
                width={pw}
                height={ph}
                depth={pd}
                label={previewItem.title + ' 3D preview'}
              />
            </Suspense>
            <p>{previewItem.description}</p>
            <p className="muted">
              Dimensions: {pw.toFixed(2)} × {pd.toFixed(2)} × {ph.toFixed(2)} m · {currency.format(previewItem.price)}
            </p>
            <button
              type="button"
              className="button dark"
              onClick={() => {
                onAdd(previewItem)
                setPreviewItem(null)
              }}
            >
              {replaceTarget ? 'Replace with this piece' : 'Add to room'}
            </button>
          </Modal>
        )
      })()}
    </section>
  )
}
