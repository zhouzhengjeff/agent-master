import { USE_MOCK } from './config'
import { authService } from './auth'
import { apiSystemService, type BackendUserWithRoles } from './api/system'
import type { AuthMeResult, RoleInfo } from './api/auth'

/** 由角色的权限列表汇总权限编码集合 */
export function collectPermissionCodes(roles: { permissions: { code: string }[] }[]): string[] {
  const codes = new Set<string>()
  for (const role of roles ?? []) {
    for (const perm of role.permissions ?? []) {
      if (perm?.code) codes.add(perm.code)
    }
  }
  return Array.from(codes)
}

/**
 * 获取当前用户的角色与权限集合。
 *
 * 首选 `GET /auth/me`（PRD §8.2 新增接口）。后端尚未落地该接口时降级为
 * `GET /users/me` + `GET /users/{id}`（后者返回 UserWithRolesRead，含角色与权限），
 * 由前端汇总权限编码——两者产出同构结果，接口上线后自动改走首选路径。
 */
export async function resolveAuthMe(): Promise<AuthMeResult> {
  try {
    return await authService.getAuthMe()
  } catch (err: unknown) {
    // Mock 模式的失败即真失败（快照缺失 = 会话失效），不做真实接口降级
    if (USE_MOCK) throw err

    const message = err instanceof Error ? err.message : ''
    // 明确的认证失败交给上层处理（清 token 跳登录）
    if (/未登录|过期|401|403/.test(message)) throw err

    const me = await apiSystemService.getCurrentUser()
    const detail: BackendUserWithRoles = await apiSystemService.getUser(me.id)
    const roles = (detail.roles ?? []) as unknown as RoleInfo[]
    return {
      user: {
        id: detail.id,
        username: detail.username,
        email: detail.email,
        is_active: detail.is_active,
        is_superuser: false,
        roles,
      },
      permissions: collectPermissionCodes(roles),
    }
  }
}
