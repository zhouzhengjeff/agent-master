import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react'
import { resolveAuthMe } from '@/services/authMe'
import { permissionSatisfies, type RbacModule } from '@/lib/permissions'
import type { AuthMeUser, RoleInfo } from '@/services/api/auth'

interface PermissionContextValue {
  /** 当前用户（未加载完成时为 null） */
  user: AuthMeUser | null
  /** 当前用户的角色列表 */
  roles: RoleInfo[]
  /** 当前用户持有的权限编码集合（通配按原样保留） */
  permissions: Set<string>
  /** 是否超级管理员（R1 旁路） */
  isSuperuser: boolean
  /** 权限数据是否加载中 */
  loading: boolean
  /** 加载失败信息 */
  error: string | null
  /** 判定单个权限点 */
  hasPermission: (code: string) => boolean
  /** 判定模块是否可访问（该模块下是否持有任意权限） */
  hasModuleAccess: (module: RbacModule) => boolean
  /** 重新拉取权限（角色调整后刷新用） */
  refresh: () => Promise<void>
}

const PermissionContext = createContext<PermissionContextValue | null>(null)

export function PermissionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthMeUser | null>(null)
  const [roles, setRoles] = useState<RoleInfo[]>([])
  const [permissions, setPermissions] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await resolveAuthMe()
      setUser(result.user)
      setRoles(result.user.roles ?? [])
      setPermissions(new Set(result.permissions ?? []))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '权限数据加载失败')
      setUser(null)
      setRoles([])
      setPermissions(new Set())
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const hasPermission = useCallback(
    (code: string) => {
      // R1：超级管理员拥有全部权限
      if (user?.is_superuser) return true
      return permissionSatisfies(permissions, code)
    },
    [permissions, user],
  )

  const hasModuleAccess = useCallback(
    (module: RbacModule) => {
      if (user?.is_superuser) return true
      if (permissions.has(`${module}:*`)) return true
      for (const code of permissions) {
        if (code.startsWith(`${module}:`)) return true
      }
      return false
    },
    [permissions, user],
  )

  return (
    <PermissionContext.Provider
      value={{ user, roles, permissions, isSuperuser: !!user?.is_superuser, loading, error, hasPermission, hasModuleAccess, refresh: load }}
    >
      {children}
    </PermissionContext.Provider>
  )
}

/**
 * 使用权限上下文。
 * 必须在 PermissionProvider 内部使用。
 */
export function usePermissions(): PermissionContextValue {
  const ctx = useContext(PermissionContext)
  if (!ctx) {
    throw new Error('usePermissions 必须在 PermissionProvider 内部使用')
  }
  return ctx
}
