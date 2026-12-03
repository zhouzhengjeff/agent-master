/**
 * 旧版演示类型（camelCase），仅供 Mock 层与部分页面使用。
 * 字段以 Mock 数据实际提供的形状为准；新代码请优先使用 services/api 下的
 * snake_case 类型（镜像后端 Pydantic Schema）。
 */
export interface User {
  id: string
  username: string
  name: string
  email: string
  avatar?: string
  /** 角色编码（Mock 演示用；真实后端走 user_roles 关联表） */
  role?: string
  roleId?: string
  roleName?: string
  status: 'active' | 'inactive' | 'disabled'
  department?: string
  lastLoginAt?: string
  createdAt: string
  updatedAt?: string
}

/** 角色：permissions 为权限编码数组，支持 `模块:*` 通配（PRD §7.1） */
export interface Role {
  id: string
  /** 角色编码，如 admin */
  name: string
  displayName?: string
  description: string
  permissions: string[]
  userCount: number
  /** 内置角色标记（PRD §19-6 的 is_builtin 在旧版演示类型中的对应字段） */
  is_builtin?: boolean
  createdAt?: string
  updatedAt?: string
}

export interface ApiKey {
  id: string
  name: string
  key: string
  permissions: 'all' | 'readonly' | 'agent_only'
  status: 'active' | 'disabled' | 'expired'
  rateLimit: number
  callCount: number
  lastUsedAt: string
  createdBy: string
  createdAt: string
}

export interface AuditLog {
  id: string
  userId: string
  username: string
  action: 'create' | 'update' | 'delete' | 'publish' | 'login' | 'logout' | 'config' | 'upload'
  module: 'agent' | 'model' | 'prompt' | 'knowledge' | 'tool' | 'system' | 'user'
  targetId?: string
  targetName?: string
  detail: string
  ipAddress: string
  createdAt: string
}

export interface AlertRule {
  id: string
  name: string
  description: string
  condition: {
    metric: string
    operator: 'gt' | 'lt' | 'eq' | 'gte' | 'lte'
    threshold: number
    duration: number
  }
  status: 'enabled' | 'disabled'
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface ActiveAlert {
  id: string
  ruleId: string
  ruleName: string
  level: 'info' | 'warning' | 'error' | 'critical'
  message: string
  triggeredAt: string
  duration: string
  status: 'active' | 'acknowledged' | 'resolved'
}

export interface SystemAlert {
  id: string
  type: 'error' | 'warning' | 'info'
  title: string
  message: string
  source: string
  severity: 'low' | 'medium' | 'high' | 'critical'
  status: 'active' | 'acknowledged' | 'resolved'
  count: number
  firstOccurredAt: string
  lastOccurredAt: string
  acknowledgedBy: string | null
  acknowledgedAt?: string
  resolvedAt?: string
}

export interface SystemSettings {
  systemName: string
  systemDescription: string
  defaultLanguage: string
  defaultModel: string
  defaultTemperature: number
  defaultMaxTokens: number
  smtpServer: string
  smtpPort: number
  senderEmail: string
}
