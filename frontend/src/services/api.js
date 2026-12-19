import { useEffect, useState } from 'react'
import { furnitureModel } from './room.js'

const unavailable = 'Cannot reach the DesignSpace server. Check that it is running, then try again.'

export async function api(path, { method = 'GET', data, signal } = {}) {
  const upload = data instanceof FormData
  const body = data ? (upload ? data : JSON.stringify(data)) : undefined
  let response
  try {
    response = await fetch('/api' + path, {
      method, signal, credentials: 'same-origin',
      headers: data && !upload ? { 'Content-Type': 'application/json' } : undefined,
      body,
    })
  } catch (error) {
    if (!(error instanceof TypeError) || signal?.aborted) throw error
    throw new Error(unavailable, { cause: error })
  }
  if (response.status === 204) return null
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = Array.isArray(result?.detail) ? result.detail.map(item => item.msg).join(' ') : result?.detail
    const connectionFailure = [502, 503, 504].includes(response.status)
    const error = new Error(detail || (connectionFailure ? unavailable :
      'DesignSpace could not complete your request. Please try again.'))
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
    const customFallbacks = { rolling_chair: 'chair', mini_table: 'table', king_sofa: 'sofa' }
    const requiresUpgrade = error.status === 422 && error.validation?.some(issue =>
      issue.type === 'literal_error' && issue.loc?.at(-1) === 'model' &&
      Object.hasOwn(customFallbacks, issue.input) &&
      !issue.ctx?.expected?.includes(`'${issue.input}'`))
    if (!requiresUpgrade) throw error

    const entries = data.furniture ?? [data]
    // Only use the legacy value if the existing title-based renderer can recover the same model.
    if (entries.some(item => Object.hasOwn(customFallbacks, item.model) &&
      furnitureModel(customFallbacks[item.model], item.label ?? item.title) !== item.model)) {
      throw new Error('The backend is running an older version. Restart the DesignSpace backend on port 8000 to save this furniture item.')
    }
    const legacy = entries.map(item => Object.hasOwn(customFallbacks, item.model)
      ? { ...item, model: customFallbacks[item.model] } : item)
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
