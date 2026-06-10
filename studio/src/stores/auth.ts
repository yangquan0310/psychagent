/**
 * Auth store —— 持有当前 user + token
 *
 * 关键点：
 * - token 存到 localStorage（researcher 自己的草稿/登录态，AGENTS.md 允许）
 * - 启动时尝试用 token 拉一次 /api/auth/me 验证有效性
 * - 401 时由 apiClient 自动清 token；这里再清 user
 *
 * 不在 store 里存任何被试作答数据
 */

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import { fetchMe, login, register, type PublicUser } from '@/api/auth'
import { ApiError, getToken, setToken } from '@/lib/apiClient'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<PublicUser | null>(null)
  const token = ref<string | null>(getToken())
  const initializing = ref<boolean>(false)
  const lastError = ref<string>('')

  const isAuthenticated = computed<boolean>(() => Boolean(user.value && token.value))

  function clear(): void {
    user.value = null
    token.value = null
    setToken(null)
  }

  /** 启动时调用：有 token 就验证；没 token 就 no-op */
  async function bootstrap(): Promise<void> {
    if (initializing.value) return
    initializing.value = true
    try {
      if (!token.value) {
        // 没 token —— 留空，让路由守卫跳 /login
        return
      }
      try {
        const res = await fetchMe()
        user.value = res.user
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          // token 无效或过期
          clear()
        } else {
          // 网络错 —— 不清 token，让用户后续操作触发更明确的错误
          lastError.value = err instanceof Error ? err.message : String(err)
        }
      }
    } finally {
      initializing.value = false
    }
  }

  async function doRegister(input: {
    email: string
    password: string
    display_name?: string | null
  }): Promise<void> {
    lastError.value = ''
    try {
      const res = await register(input)
      token.value = res.token
      setToken(res.token)
      user.value = res.user
    } catch (err) {
      lastError.value = err instanceof ApiError ? err.message : (err as Error).message
      throw err
    }
  }

  async function doLogin(input: { email: string; password: string }): Promise<void> {
    lastError.value = ''
    try {
      const res = await login(input)
      token.value = res.token
      setToken(res.token)
      user.value = res.user
    } catch (err) {
      lastError.value = err instanceof ApiError ? err.message : (err as Error).message
      throw err
    }
  }

  function logout(): void {
    clear()
  }

  return {
    user,
    token,
    initializing,
    lastError,
    isAuthenticated,
    bootstrap,
    doRegister,
    doLogin,
    logout,
  }
})
