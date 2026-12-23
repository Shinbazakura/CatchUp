import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { api, getStoredToken, setStoredToken, setUnauthorizedHandler } from '../api/client'
import type { AppConfig, User } from '../types'

const DEFAULT_CONFIG: AppConfig = {
  currency: 'IDR',
  locale: 'id-ID',
  allowRegistration: true,
  llmConfigured: false,
  presetCategories: [
    'Food',
    'Transport',
    'Groceries',
    'Bills',
    'Shopping',
    'Health',
    'Entertainment',
    'Salary',
    'Other',
  ],
}

interface AuthContextValue {
  user: User | null
  config: AppConfig
  loading: boolean
  login: (username: string, password: string) => Promise<void>
  register: (username: string, password: string) => Promise<void>
  logout: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG)
  const [loading, setLoading] = useState(true)

  const logout = useCallback(() => {
    setStoredToken(null)
    setUser(null)
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setStoredToken(null)
      setUser(null)
    })
    return () => setUnauthorizedHandler(null)
  }, [])

  useEffect(() => {
    let active = true
    async function bootstrap() {
      try {
        const cfg = await api.getConfig()
        if (active) setConfig(cfg)
      } catch {
        // Keep defaults if config endpoint fails temporarily
      }

      const token = getStoredToken()
      if (!token) {
        if (active) setLoading(false)
        return
      }

      try {
        const { user: me } = await api.me()
        if (active) setUser(me)
      } catch {
        setStoredToken(null)
        if (active) setUser(null)
      } finally {
        if (active) setLoading(false)
      }
    }
    void bootstrap()
    return () => {
      active = false
    }
  }, [])

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.login(username, password)
    setStoredToken(res.token)
    setUser(res.user)
  }, [])

  const register = useCallback(async (username: string, password: string) => {
    const res = await api.register(username, password)
    setStoredToken(res.token)
    setUser(res.user)
  }, [])

  return (
    <AuthContext.Provider value={{ user, config, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
