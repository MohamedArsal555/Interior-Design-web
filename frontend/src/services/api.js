import { useEffect, useState } from 'react'
import { furnitureModel } from './room.js'

export async function api(path, { method = 'GET', data, signal } = {}) {
  const upload = data instanceof FormData
  const response = await fetch('/api' + path, {
    method, signal, credentials: 'same-origin',
    headers: data && !upload ? { 'Content-Type': 'application/json' } : undefined,
    body: data ? (upload ? data : JSON.stringify(data)) : undefined,
  })
  if (response.status === 204) return null
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = Array.isArray(result?.detail) ? result.detail.map(item => item.msg).join(' ') : result?.detail
    const error = new Error(detail || 'DesignSpace could not complete your request. Please try again.')
    error.status = response.status
    error.validation = Array.isArray(result?.detail) ? result.detail : []
    throw error
  }
  if (result === null) throw new Error('The DesignSpace API returned an invalid response.')
  return result
}

export async function saveWithChairModels(path, method, data) {
  try {
    return await api(path, { method, data })
  } catch (error) {
    const requiresUpgrade = error.status === 422 && error.validation?.some(issue =>
      issue.type === 'literal_error' && issue.loc?.at(-1) === 'model' &&
      issue.input === 'rolling_chair' && issue.ctx?.expected?.includes("'chair'") &&
      !issue.ctx.expected.includes("'rolling_chair'"))
    if (!requiresUpgrade) throw error

    const entries = data.furniture ?? [data]
    // Only use the legacy value if the existing title-based renderer can recover the same model.
    if (entries.some(item => item.model === 'rolling_chair' &&
      furnitureModel('chair', item.label ?? item.title) !== 'rolling_chair')) {
      throw new Error('The backend is running an older version. Restart the DesignSpace backend on port 8000 to save this rolling chair.')
    }
    const legacy = entries.map(item => item.model === 'rolling_chair' ? { ...item, model: 'chair' } : item)
    return api(path, { method, data: data.furniture ? { ...data, furniture: legacy } : legacy[0] })
  }
}

export function queryString(fields) {
  const params = new URLSearchParams(Object.entries(fields).filter(([, value]) => value !== ''))
  return params.size ? '?' + params.toString() : ''
}

export function useResource(path) {
  const [result, setResult] = useState({ path: null, data: null, error: '' })
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!path) return
    const request = new AbortController()
    api(path, { signal: request.signal })
      .then(data => setResult({ path, data, error: '' }))
      .catch(error => {
        if (!request.signal.aborted) setResult({ path, data: null, error: error.message })
      })
    return () => request.abort()
  }, [path, revision])
  const current = path && result.path === path ? result : { data: null, error: '' }
  return { ...current, loading: Boolean(path && !current.data && !current.error),
    reload: () => {
      setResult({ path: null, data: null, error: '' })
      setRevision(value => value + 1)
    } }
}
