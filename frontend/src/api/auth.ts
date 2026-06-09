// 鉴权 API
// - register / login / me —— 与 backend /api/auth/* 契约一致
import { request } from './client'

export interface User {
  id: string
  email: string
  display_name: string | null
  created_at: string
}

export interface AuthResponse {
  user: User
  token: string
}

export interface RegisterBody {
  email: string
  password: string
  display_name?: string
}

export interface LoginBody {
  email: string
  password: string
}

export function register(body: RegisterBody): Promise<AuthResponse> {
  return request<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body,
    auth: false,
  })
}

export function login(body: LoginBody): Promise<AuthResponse> {
  return request<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body,
    auth: false,
  })
}

export function me(): Promise<{ user: User }> {
  return request<{ user: User }>('/api/auth/me', { method: 'GET' })
}
