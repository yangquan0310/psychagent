/**
 * Auth API —— 注册 / 登录 / 取当前用户
 * 契约（backend v0.3.0+）：
 *   POST /api/auth/register  body: { email, password, display_name? } → 201 { user, token }
 *   POST /api/auth/login     body: { email, password }              → 200 { user, token }
 *   GET  /api/auth/me        (Bearer)                              → 200 { user }
 */

import { apiFetch } from '@/lib/apiClient'

export interface PublicUser {
  id: string
  email: string
  display_name: string | null
  created_at: string
}

interface AuthResponse {
  user: PublicUser
  token: string
}

export function register(input: {
  email: string
  password: string
  display_name?: string | null
}): Promise<AuthResponse> {
  return apiFetch<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: input,
    anonymous: true,
  })
}

export function login(input: { email: string; password: string }): Promise<AuthResponse> {
  return apiFetch<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: input,
    anonymous: true,
  })
}

export function fetchMe(): Promise<{ user: PublicUser }> {
  return apiFetch<{ user: PublicUser }>('/api/auth/me', { method: 'GET' })
}
