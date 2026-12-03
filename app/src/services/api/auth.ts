import { API_BASE } from '../config'
import { tokenStorage } from './client'

export interface LoginRequest {
  username: string
  password: string
  captcha_key: string
  captcha_code: string
}

export interface TokenResponse {
  access_token: string
  token_type: string
}

export interface CaptchaResponse {
  key: string
  image: string // base64
}

// ---- RBAC 权限相关类型（镜像后端 /auth/me 返回，PRD V3 §8.2）----

/** 权限点信息 */
export interface PermissionInfo {
  id: number
  code: string
  name: string
  description: string | null
}

/** 角色信息（含 is_builtin 内置标记，PRD §7.3） */
export interface RoleInfo {
  id: number
  code: string
  name: string
  description: string | null
  is_builtin: boolean
  permissions: PermissionInfo[]
}

/** 当前登录用户信息 */
export interface AuthMeUser {
  id: number
  username: string
  email: string
  is_active: boolean
  is_superuser: boolean
  roles: RoleInfo[]
}

/** GET /auth/me 响应：用户 + 权限编码集合（通配原样返回） */
export interface AuthMeResult {
  user: AuthMeUser
  permissions: string[]
}

const RAW_BASE = API_BASE

async function rawPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${RAW_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json()
  if (!res.ok || (json.code !== undefined && json.code !== 200 && json.code !== 0)) {
    throw new Error(json.message || '请求失败')
  }
  return json.data !== undefined ? json.data : json
}

async function rawGet<T>(path: string): Promise<T> {
  const res = await fetch(`${RAW_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.message || '请求失败')
  return json.data !== undefined ? json.data : json
}

export const apiAuthService = {
  async getCaptcha(): Promise<CaptchaResponse> {
    return rawGet<CaptchaResponse>('/captcha')
  },

  async login(data: LoginRequest): Promise<TokenResponse> {
    const result = await rawPost<TokenResponse>('/auth/login', data)
    tokenStorage.set(result.access_token)
    return result
  },

  /** 获取当前登录用户的角色与权限集合（PRD §8.2） */
  async getAuthMe(): Promise<AuthMeResult> {
    return rawGet<AuthMeResult>('/auth/me')
  },

  logout() {
    tokenStorage.remove()
    localStorage.removeItem('user')
  },

  isLoggedIn(): boolean {
    return !!tokenStorage.get()
  },
}
