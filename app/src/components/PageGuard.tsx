import { Link, Outlet, useLocation } from 'react-router-dom'
import { ShieldAlert, Home } from 'lucide-react'
import { usePermissions } from '@/hooks/usePermissions'
import { matchRoutePermission } from '@/lib/routes'

/**
 * 页面级路由守卫（PRD §9.3）
 *
 * - 未登录 → /login（由外层 AuthGuard 处理）
 * - 已登录但无权限 → 渲染 403 页面（PRD §9.3 示意），不渲染业务内容
 *
 * 本组件挂在 DashboardLayout 的 <Outlet /> 之上，声明式路由权限见 lib/routes.ts
 */
export default function PageGuard() {
  const { pathname } = useLocation()
  const { hasPermission, roles, loading } = usePermissions()

  const matched = matchRoutePermission(pathname)

  // 未声明权限的路由（含 / 与 * 兜底页）直接放行
  if (!matched || matched.permission === null) {
    return <Outlet />
  }

  if (loading) {
    return (
      <div className="p-6 text-muted-foreground">
        权限加载中...
      </div>
    )
  }

  if (!hasPermission(matched.permission)) {
    const roleNames = roles.length > 0 ? roles.map((r) => r.name).join('、') : '当前'
    return (
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-md border rounded-lg bg-white shadow-sm">
          <div className="p-8 text-center space-y-4">
            <ShieldAlert className="h-12 w-12 text-amber-500 mx-auto" />
            <h1 className="text-2xl font-bold text-gray-900">无访问权限</h1>
            <p className="text-sm text-muted-foreground">
              你的角色（{roleNames}）没有权限访问「{matched.title}」。
            </p>
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-md bg-blue-500 px-4 py-2 text-sm font-medium text-white hover:bg-blue-600 transition-colors"
            >
              <Home className="h-4 w-4" />
              返回工作台
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return <Outlet />
}
