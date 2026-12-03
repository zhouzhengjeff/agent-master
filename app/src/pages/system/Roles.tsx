import { useState, useEffect, useCallback } from 'react'
import { Search, Plus, Edit, Trash2, ShieldCheck, Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import Pagination from '@/components/Pagination'
import { usePermissions } from '@/hooks/usePermissions'
import { USE_MOCK } from '@/services/config'
import { apiSystemService } from '@/services/api/system'
import type { BackendRole, BackendPermission } from '@/services/api/system'
import { mockSystemService } from '@/services/mock/system'
import { permissionModule, MODULE_LABELS, type RbacModule } from '@/lib/permissions'
import type { Role } from '@/services/types/system'

const PAGE_SIZE = 5

interface RoleRow {
  id: string | number
  code: string
  name: string
  description: string | null
  /** 权限编码集合（真实后端取 permissions[].code，Mock 直接是编码数组） */
  permissionCodes: string[]
  isBuiltin: boolean
  userCount?: number
}

function toRow(r: BackendRole): RoleRow {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description,
    permissionCodes: (r.permissions ?? []).map((p) => p.code),
    isBuiltin: !!r.is_builtin || r.code === 'admin' || r.code === 'operator' || r.code === 'viewer',
    userCount: undefined,
  }
}

function toRowMock(r: Role): RoleRow {
  return {
    id: r.id,
    code: r.name,
    name: r.displayName || r.name,
    description: r.description || null,
    permissionCodes: r.permissions ?? [],
    isBuiltin: !!r.is_builtin,
    userCount: r.userCount,
  }
}

/** 内置 admin 角色受 R2 保护（PRD §7.5） */
function isAdminRole(r: RoleRow): boolean {
  return r.code === 'admin'
}

async function loadPermissionOptions(): Promise<BackendPermission[]> {
  if (USE_MOCK) {
    const perms = await mockSystemService.getPermissions()
    return perms.map((p) => ({ id: Number(p.id), code: p.code, name: p.name, description: p.description }))
  }
  return apiSystemService.getPermissions()
}

// ---- 创建/编辑角色弹窗 ----
function RoleFormDialog({ open, role, onClose, onSaved }: {
  open: boolean; role?: RoleRow | null; onClose: () => void; onSaved: () => void
}) {
  const [form, setForm] = useState({ code: '', name: '', description: '' })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) {
      setForm({ code: role ? String(role.code) : '', name: role?.name || '', description: role?.description || '' })
      setError('')
    }
  }, [open, role])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.code || !form.name) { setError('请填写角色编码和名称'); return }
    setLoading(true); setError('')
    try {
      if (USE_MOCK) {
        if (role) await mockSystemService.updateRole(String(role.id), { name: form.name, description: form.description })
        else await mockSystemService.createRole({ name: form.code, displayName: form.name, description: form.description })
      } else {
        if (role) await apiSystemService.updateRole(role.id as number, { name: form.name, description: form.description || undefined })
        else await apiSystemService.createRole({ code: form.code, name: form.name, description: form.description || undefined })
      }
      onSaved(); onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '操作失败')
    } finally { setLoading(false) }
  }

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <Card className="w-full max-w-md shadow-2xl">
        <CardHeader><CardTitle>{role ? '编辑角色' : '创建角色'}</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <Label>角色编码</Label>
              <Input value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value }))}
                placeholder="如: hr" disabled={loading || !!role} />
              {!role && <p className="text-xs text-muted-foreground">小写英文，作为角色的唯一标识</p>}
            </div>
            <div className="space-y-1">
              <Label>角色名称</Label>
              <Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder="如: 人事专员" disabled={loading} />
            </div>
            <div className="space-y-1">
              <Label>描述</Label>
              <Input value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                placeholder="可选" disabled={loading} />
            </div>
            {role && isAdminRole(role) && (
              <p className="text-sm text-amber-600">内置管理员角色受保护（R2），不可修改。</p>
            )}
            {error && <p className="text-sm text-red-500">{error}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={loading}>取消</Button>
              <Button type="submit" disabled={loading || (role ? isAdminRole(role) : false)}>
                {loading ? '保存中...' : '保存'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

// ---- 分配权限弹窗（按模块分组勾选，PRD §9.5）----
function AssignPermissionsDialog({ open, role, onClose, onSaved }: {
  open: boolean; role: RoleRow | null; onClose: () => void; onSaved: () => void
}) {
  const [allPerms, setAllPerms] = useState<BackendPermission[]>([])
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !role) return
    loadPermissionOptions()
      .then((perms) => {
        setAllPerms(perms)
        const held = new Set(role.permissionCodes)
        setSelectedIds(perms.filter((p) => held.has(p.code)).map((p) => p.id))
      })
      .catch(() => setAllPerms([]))
  }, [open, role])

  const toggle = (id: number) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  // 按模块分组；非受控模块归入 other
  const grouped = allPerms.reduce<Record<string, BackendPermission[]>>((acc, p) => {
    const mod = permissionModule(p.code) ?? 'other'
    ;(acc[mod] ??= []).push(p)
    return acc
  }, {})
  const groupOrder = Object.keys(grouped).sort((a, b) =>
    a === 'other' ? 1 : b === 'other' ? -1 : a.localeCompare(b))

  const handleSave = async () => {
    if (!role) return
    setLoading(true); setError('')
    try {
      if (USE_MOCK) {
        const codes = allPerms.filter((p) => selectedIds.includes(p.id)).map((p) => p.code)
        await mockSystemService.assignRolePermissions(String(role.id), codes)
      } else {
        await apiSystemService.assignRolePermissions(role.id as number, selectedIds)
      }
      onSaved(); onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally { setLoading(false) }
  }

  if (!open || !role) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <Card className="w-full max-w-2xl shadow-2xl">
        <CardHeader><CardTitle>分配权限 — {role.name}</CardTitle></CardHeader>
        <CardContent>
          <div className="max-h-[60vh] overflow-y-auto mb-4 grid gap-4 md:grid-cols-3">
            {allPerms.length === 0 && <p className="text-sm text-muted-foreground">暂无权限数据</p>}
            {groupOrder.map((mod) => (
              <div key={mod} className="space-y-1">
                <div className="text-xs font-semibold text-gray-400">
                  {mod === 'other' ? '其他' : MODULE_LABELS[mod as RbacModule] || mod}
                </div>
                {(grouped[mod] ?? []).map((p) => (
                  <label key={p.id} className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={selectedIds.includes(p.id)} onChange={() => toggle(p.id)} />
                    <span className="text-sm">{p.name}</span>
                    <code className="text-xs text-muted-foreground">{p.code}</code>
                  </label>
                ))}
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground mb-3">
            提示：自定义角色建议显式勾选权限点，不要用模块通配（避免新增权限点自动落入，PRD §7.1）。
          </p>
          {error && <p className="text-sm text-red-500 mb-2">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={loading}>取消</Button>
            <Button onClick={handleSave} disabled={loading}>{loading ? '保存中...' : '保存'}</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

// ---- 主页面 ----
export default function SystemRoles() {
  const { hasPermission } = usePermissions()
  const canCreate = hasPermission('role:create')
  const canUpdate = hasPermission('role:update')
  const canDelete = hasPermission('role:delete')
  const canAssignPermission = hasPermission('role:assign_permission')
  const hasActions = canUpdate || canAssignPermission || canDelete

  const [roles, setRoles] = useState<RoleRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const [formOpen, setFormOpen] = useState(false)
  const [editRole, setEditRole] = useState<RoleRow | null>(null)
  const [assignOpen, setAssignOpen] = useState(false)
  const [assignRole, setAssignRole] = useState<RoleRow | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<RoleRow | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      if (USE_MOCK) {
        const res = await mockSystemService.getRolesPaged({ page, pageSize: PAGE_SIZE, keyword: search || undefined })
        setRoles((res.data as unknown as Role[]).map(toRowMock))
        setTotal((res as unknown as { total: number }).total)
      } else {
        const res = await apiSystemService.searchRoles({ page, page_size: PAGE_SIZE, keyword: search || undefined })
        setRoles(res.items.map(toRow))
        setTotal(res.total)
      }
    } catch (err) { console.error(err) }
    finally { setLoading(false) }
  }, [page, search])

  useEffect(() => { load() }, [load])

  const handleSearch = (v: string) => { setSearch(v); setPage(1) }

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      if (USE_MOCK) await mockSystemService.deleteRole(String(deleteTarget.id))
      else await apiSystemService.deleteRole(deleteTarget.id as number)
      load()
    } catch (err) {
      alert(err instanceof Error ? err.message : '删除失败')
    } finally { setDeleteOpen(false); setDeleteTarget(null) }
  }

  const colCount = hasActions ? 6 : 5

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">角色管理</h1>
          <p className="text-muted-foreground mt-1">管理系统角色和权限分配</p>
        </div>
        {canCreate && (
          <Button onClick={() => { setEditRole(null); setFormOpen(true) }}>
            <Plus className="h-4 w-4 mr-2" />创建角色
          </Button>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">角色总数</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{total}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">当前页权限绑定数</CardTitle></CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{roles.reduce((s, r) => s + r.permissionCodes.length, 0)}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="搜索角色名称、编码..." value={search}
              onChange={e => handleSearch(e.target.value)} className="pl-9" />
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">ID</TableHead>
                <TableHead className="w-32">编码</TableHead>
                <TableHead>名称</TableHead>
                <TableHead>描述</TableHead>
                <TableHead className="w-24">权限数</TableHead>
                {hasActions && <TableHead className="w-40">操作</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={colCount} className="text-center py-8 text-muted-foreground">加载中...</TableCell></TableRow>
              ) : roles.length === 0 ? (
                <TableRow><TableCell colSpan={colCount} className="text-center py-8 text-muted-foreground">暂无数据</TableCell></TableRow>
              ) : roles.map(r => (
                <TableRow key={r.id}>
                  <TableCell className="text-muted-foreground text-sm">{r.id}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <Badge variant="outline">{r.code}</Badge>
                      {r.isBuiltin && <Badge className="bg-gray-200 text-gray-700">内置</Badge>}
                    </div>
                  </TableCell>
                  <TableCell className="font-medium">{r.name}</TableCell>
                  <TableCell className="text-muted-foreground text-sm">{r.description || '-'}</TableCell>
                  <TableCell>
                    {r.permissionCodes.includes('*') || r.permissionCodes.some((c) => c.endsWith(':*'))
                      ? <span title={r.permissionCodes.join(', ')}>全部权限</span>
                      : r.permissionCodes.length}
                  </TableCell>
                  {hasActions && (
                  <TableCell>
                    <div className="flex items-center gap-1">
                      {canUpdate && !isAdminRole(r) && (
                        <Button variant="ghost" size="sm" title="编辑"
                          onClick={() => { setEditRole(r); setFormOpen(true) }}>
                          <Edit className="h-4 w-4" />
                        </Button>
                      )}
                      {canAssignPermission && !isAdminRole(r) && (
                        <Button variant="ghost" size="sm" title="分配权限"
                          onClick={() => { setAssignRole(r); setAssignOpen(true) }}>
                          <ShieldCheck className="h-4 w-4" />
                        </Button>
                      )}
                      {canDelete && !isAdminRole(r) && (
                        <Button variant="ghost" size="sm" title="删除"
                          onClick={() => { setDeleteTarget(r); setDeleteOpen(true) }}>
                          <Trash2 className="h-4 w-4 text-red-500" />
                        </Button>
                      )}
                      {isAdminRole(r) && (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground" title="内置管理员角色受保护（R2）">
                          <Lock className="h-3.5 w-3.5" />受保护
                        </span>
                      )}
                    </div>
                  </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pagination page={page} total={total} pageSize={PAGE_SIZE} onChange={setPage} />
        </CardContent>
      </Card>

      <RoleFormDialog open={formOpen} role={editRole} onClose={() => setFormOpen(false)} onSaved={load} />
      <AssignPermissionsDialog open={assignOpen} role={assignRole}
        onClose={() => setAssignOpen(false)} onSaved={load} />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除</AlertDialogTitle>
            <AlertDialogDescription>
              确定要删除角色「{deleteTarget?.name}」吗？
              {deleteTarget?.userCount ? `当前有 ${deleteTarget.userCount} 个用户归属该角色，删除后他们将失去对应权限。` : ''}
              此操作无法撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-600 text-white hover:bg-red-700">删除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
