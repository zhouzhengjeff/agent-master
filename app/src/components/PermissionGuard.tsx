import type { ReactNode } from 'react'
import { usePermissions } from '@/hooks/usePermissions'

export interface PermissionGuardProps {
  /** 所需权限点（§7.2 编码） */
  permission: string
  children: ReactNode
  /** 无权限时的处理：隐藏（默认，PRD §9.4 首选）或禁用（用于批量入口按钮） */
  whenDenied?: 'hide' | 'disabled'
  /** disabled 模式的悬停提示 */
  deniedTitle?: string
  /** 包裹元素的 class（disabled 模式用于置灰样式） */
  className?: string
}

/**
 * 按钮/入口级权限控制（PRD §9.4）
 *
 * - whenDenied='hide'（默认）：无权限时整块不渲染，保持界面干净
 * - whenDenied='disabled'：无权限时置灰并悬停提示所需权限点
 *
 * 明确约定（PRD §3.3 反目标 2）：前端隐藏只是体验优化，不是安全措施，
 * 真正的强制在后端逐路由权限声明。
 */
export default function PermissionGuard({
  permission,
  children,
  whenDenied = 'hide',
  deniedTitle,
  className,
}: PermissionGuardProps) {
  const { hasPermission } = usePermissions()

  if (hasPermission(permission)) return <>{children}</>

  if (whenDenied === 'hide') return null

  return (
    <span title={deniedTitle || `无权限：缺少 ${permission}`} className={className ?? 'opacity-50 pointer-events-none'}>
      {children}
    </span>
  )
}
