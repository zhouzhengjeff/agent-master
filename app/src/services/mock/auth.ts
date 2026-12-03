import type {
  LoginRequest,
  TokenResponse,
  CaptchaResponse,
  AuthMeResult,
  RoleInfo,
} from '../api/auth'
import { tokenStorage } from '../api/client'

/**
 * Mock 演示账号（PRD §10.4：admin / operator / viewer，密码统一 123456）
 *
 * 权限矩阵（PRD §7.3）：
 * - admin    ：9 个模块的通配权限（模块:*）
 * - operator ：6 个业务模块通配（provider/model/prompt/knowledge/tool/agent），无系统管理权限
 * - viewer   ：全部 9 个模块的 read，无写权限
 */

// admin 角色：9 个模块通配
const ADMIN_PERMISSIONS: string[] = [
  'user:*', 'role:*', 'permission:*', 'provider:*', 'model:*', 'prompt:*', 'knowledge:*', 'tool:*', 'agent:*',
]

// operator 角色：6 个业务模块通配
const OPERATOR_PERMISSIONS: string[] = [
  'provider:*', 'model:*', 'prompt:*', 'knowledge:*', 'tool:*', 'agent:*',
]

// viewer 角色：9 个模块 read
const VIEWER_PERMISSIONS: string[] = [
  'user:read', 'role:read', 'permission:read', 'provider:read', 'model:read', 'prompt:read', 'knowledge:read', 'tool:read', 'agent:read',
]

interface MockDemoAccount {
  username: string
  email: string
  is_superuser: boolean
  role: { code: string; name: string; description: string }
  permissions: string[]
}

const MOCK_ACCOUNTS: Record<string, MockDemoAccount> = {
  admin: {
    username: 'admin',
    email: 'admin@example.com',
    is_superuser: true,
    role: { code: 'admin', name: '管理员', description: '系统所有者，拥有全部模块权限' },
    permissions: ADMIN_PERMISSIONS,
  },
  operator: {
    username: 'operator',
    email: 'operator@example.com',
    is_superuser: false,
    role: { code: 'operator', name: '运营人员', description: '日常业务操作，无系统管理权限' },
    permissions: OPERATOR_PERMISSIONS,
  },
  viewer: {
    username: 'viewer',
    email: 'viewer@example.com',
    is_superuser: false,
    role: { code: 'viewer', name: '只读访客', description: '观摩/审计视角，仅只读权限' },
    permissions: VIEWER_PERMISSIONS,
  },
}

// 演示密码（PRD §10.4）
const MOCK_PASSWORD = '123456'

function buildRoleInfo(account: MockDemoAccount): RoleInfo {
  return {
    id: 1,
    code: account.role.code,
    name: account.role.name,
    description: account.role.description,
    is_builtin: true,
    permissions: account.permissions.map((code, i) => ({
      id: 100 + i,
      code,
      name: code.endsWith(':*') ? `${account.role.name} - 模块全部权限` : code,
      description: null,
    })),
  }
}

export const mockAuthService = {
  async getCaptcha(): Promise<CaptchaResponse> {
    await new Promise((r) => setTimeout(r, 200))
    // 返回一个固定 key，mock 模式下登录时不校验验证码
    return { key: 'mock-captcha-key', image: '' }
  },

  async login(data: LoginRequest): Promise<TokenResponse> {
    await new Promise((r) => setTimeout(r, 400))
    if (!data.username || !data.password) throw new Error('请输入用户名和密码')

    const account = MOCK_ACCOUNTS[data.username]
    if (account) {
      if (data.password !== MOCK_PASSWORD) {
        throw new Error('用户名或密码错误')
      }
    }
    // 未注册的演示用户名：密码任意，默认按 viewer 视角处理（PRD §6.3 新用户默认 viewer）
    const effectiveAccount = account ?? {
      ...MOCK_ACCOUNTS.viewer,
      username: data.username,
      email: `${data.username}@example.com`,
      role: { ...MOCK_ACCOUNTS.viewer.role, description: '默认只读访客（未分配角色）' },
    }

    const token = `mock-token-${effectiveAccount.username}-${Date.now()}`
    tokenStorage.set(token)
    localStorage.setItem(
      'user',
      JSON.stringify({
        id: 1,
        username: effectiveAccount.username,
        email: effectiveAccount.email,
        is_active: true,
        is_superuser: effectiveAccount.is_superuser,
      })
    )
    // 供 getAuthMe 读取（与真实后端 /auth/me 返回同构）
    localStorage.setItem(
      'auth_me',
      JSON.stringify({
        user: {
          id: 1,
          username: effectiveAccount.username,
          email: effectiveAccount.email,
          is_active: true,
          is_superuser: effectiveAccount.is_superuser,
          roles: [buildRoleInfo(effectiveAccount)],
        },
        permissions: effectiveAccount.permissions,
      } satisfies AuthMeResult)
    )
    return { access_token: token, token_type: 'bearer' }
  },

  /** 获取当前登录用户的角色与权限集合（Mock 实现：读登录时写入的快照） */
  async getAuthMe(): Promise<AuthMeResult> {
    await new Promise((r) => setTimeout(r, 150))
    const raw = localStorage.getItem('auth_me')
    if (!raw) throw new Error('未登录或会话已失效，请重新登录')
    return JSON.parse(raw) as AuthMeResult
  },

  logout() {
    tokenStorage.remove()
    localStorage.removeItem('user')
    localStorage.removeItem('auth_me')
  },

  isLoggedIn(): boolean {
    return !!tokenStorage.get()
  },
}

export { MOCK_ACCOUNTS, MOCK_PASSWORD }
