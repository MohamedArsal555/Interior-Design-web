import { createContext, useContext, useEffect, useState } from 'react'
import { api } from '../services/api.js'

const Auth = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    api('/auth/me', { signal: controller.signal })
      .then(setUser).catch(() => {})
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])
  async function authenticate(mode, data) {
    const profile = await api('/auth/' + mode, { method: 'POST', data })
    setUser(profile)
  }
  async function logout() {
    await api('/auth/logout', { method: 'POST' })
    setUser(null)
  }
  return <Auth.Provider value={{ user, setUser, loading, authenticate, logout }}>{children}</Auth.Provider>
}

export function useAuth() {
  return useContext(Auth)
}
