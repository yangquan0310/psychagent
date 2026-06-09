// auth store —— Pinia
// - token 存 localStorage（无 PII，仅 JWT）
// - user 走 /api/auth/me 拉取
// - 路由守卫在 main.ts 启动后调用 restore() 同步化
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import * as authApi from '../api/auth'

const TOKEN_KEY = 'eapp.token'
const USER_KEY = 'eapp.user.email'  // 仅缓存 email 用于 UI 显示，不缓存 PII

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string | null>(null)
  const user = ref<authApi.User | null>(null)
  const ready = ref<boolean>(false)
  const loading = ref<boolean>(false)
  const error = ref<string>('')

  const isAuthenticated = computed(() => !!token.value)

  function setToken(t: string | null) {
    token.value = t
    if (t) {
      localStorage.setItem(TOKEN_KEY, t)
    } else {
      localStorage.removeItem(TOKEN_KEY)
    }
  }

  function getToken(): string | null {
    return token.value
  }

  function clearUser() {
    user.value = null
    localStorage.removeItem(USER_KEY)
  }

  function setUser(u: authApi.User | null) {
    user.value = u
    if (u) {
      localStorage.setItem(USER_KEY, u.email)
    } else {
      localStorage.removeItem(USER_KEY)
    }
  }

  async function restore() {
    const t = localStorage.getItem(TOKEN_KEY)
    if (!t) {
      ready.value = true
      return
    }
    token.value = t
    try {
      const r = await authApi.me()
      user.value = r.user
    } catch {
      // token 失效：清掉
      setToken(null)
      clearUser()
    } finally {
      ready.value = true
    }
  }

  async function login(email: string, password: string) {
    loading.value = true
    error.value = ''
    try {
      const r = await authApi.login({ email, password })
      setToken(r.token)
      setUser(r.user)
    } catch (e) {
      error.value = (e as Error).message
      throw e
    } finally {
      loading.value = false
    }
  }

  async function register(email: string, password: string, displayName?: string) {
    loading.value = true
    error.value = ''
    try {
      const r = await authApi.register({
        email,
        password,
        ...(displayName ? { display_name: displayName } : {}),
      })
      setToken(r.token)
      setUser(r.user)
    } catch (e) {
      error.value = (e as Error).message
      throw e
    } finally {
      loading.value = false
    }
  }

  function logout() {
    setToken(null)
    clearUser()
  }

  return {
    token,
    user,
    ready,
    loading,
    error,
    isAuthenticated,
    restore,
    login,
    register,
    logout,
    getToken,
  }
})

/** 让 api/client 拿到 token —— 非组件场景也能用 */
export function getToken(): string | null {
  // 优先从 store（如果已挂载），否则直接读 localStorage
  try {
    const s = useAuthStore()
    return s.getToken()
  } catch {
    return localStorage.getItem(TOKEN_KEY)
  }
}
