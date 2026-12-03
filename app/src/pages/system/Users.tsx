import { useState, useEffect, useCallback } from 'react'
import { Search, Plus, Trash2, ShieldCheck } from 'lucide-react'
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
import type { BackendUser, BackendRole } from '@/services/api/system'
import { mockSystemService } from '@/services/mock/system'
import type { User } from '@/services/types/system'

const PAGE_SIZE = 5

/** 页面统一行模型：真实后端与 Mock 都映射到这里 */
interface RoleRef {
  id: string | number
  code: string
  name: string
}

interface UserRow {
  id: string | number
  username: string
  email: string
  isActive: boolean
  roles: RoleRef[]
}

function toRow(u: BackendUser & { roles?: BackendRole[] }): UserRow {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    isActive: u.is_active,
    roles: (u.roles ?? []).map((r) => ({ id: r.id, code: r.code, name: r.name })),
  }
}

function toRowMock(u: User): UserRow {
  const code = u.role ?? 'viewer'
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    isActive: u.status === 'active',
    roles: [{ id: code, code, name: code }],
  }
}

/** 取全部角色供选择器使用 */
async function loadRoleOptions(): Promise<RoleRef[]> {
  if (USE_MOCK) {
    const roles = await mockSystemService.getRoles()
    return roles.map((r) => ({ id: r.id, code: r.name, name: r.displayName || r.name }))
  }
  const roles = await apiSystemService.getRoles()
  return roles.map((r) => ({ id: r.id, code: r.code, name: r.name }))
}

// ---- 创建用户弹窗（PRD §9.5：角色多选，默认预选 viewer）----
function CreateUserDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({ username: '', email: '', password: '' })
  const [roleOptions, setRoleOptions] = useState<RoleRef[]>([])
  const [selectedCodes, setSelectedCodes] = useState<string[]>(['viewer'])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    loadRoleOptions()
      .then((opts) => {
        setRoleOptions(opts)
        // 默认分配内置 viewer（PRD §6.3 / §19-1）；viewer 不存在时不预选
        setSelectedCodes(opts.some((r) => r.code === 'viewer') ? ['viewer'] : [])
      })
      .catch(() => setRoleOptions([]))
  }, [open])

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const toggleRole = (code: string) =>
    setSelectedCodes((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.username || !form.email || !form.password) { setError('请填写所有字段'); return }
    setLoading(true); setError('')
    try {
      if (USE_MOCK) {
        await mockSystemService.createUser({
          username: form.username,
          email: form.email,
          role: selectedCodes[0] ?? 'viewer',
        } as User)
      } else {
        // 后端 POST /users 支持可选 role_ids（PRD §8.2）；未落地前该字段被忽略
        const roleIds = roleOptions
          .filter((r) => selectedCodes.includes(r.code) && typeof r.id === 'number')
          .map((r) => r.id as number)
        await apiSystemService.createUser({ ...form, role_ids: roleIds })
      }
      onCreated(); onClose()
      setForm({ username: '', email: '', password: '' })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '创建失败')
    } finally { setLoading(false) }
  }

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <Card className="w-full max-w-md shadow-2xl">
        <CardHeader><CardTitle>添加用户</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {(['username', 'email', 'password'] as const).map((k) => (
              <div key={k} className="space-y-1">
                <Label>{k === 'username' ? '用户名' : k === 'email' ? '邮箱' : '初始密码'}</Label>
                <Input type={k === 'password' ? 'password' : k === 'email' ? 'email' : 'text'}
                  value={form[k]} onChange={set(k)} disabled={loading} />
              </div>
            ))}

            <div className="space-y-1">
              <Label>角色（可多选，默认只读访客）</Label>
              <div className="max-h-40 overflow-y-auto space-y-1 border rounded-md p-2">
                {roleOptions.length === 0 && (
                  <p className="text-sm text-muted-foreground">暂无角色数据</p>
                )}
                {roleOptions.map((r) => (
                  <label key={r.code} className="flex items-center gap-2 cursor-pointer text-sm">
                    <input type="checkbox" checked={selectedCodes.includes(r.code)} onChange={() => toggleRole(r.code)} />
                    <span>{r.name}</span>
                    <span className="text-xs text-muted-foreground">({r.code})</span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                不选角色时默认分配内置 viewer，保证新建用户即受控（至少只读）。
              </p>
            </div>

            {error && <p className="text-sm text-red-500">{error}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={loading}>取消</Button>
              <Button type="submit" disabled={loading}>{loading ? '创建中...' : '创建'}</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

// ---- 分配角色弹窗 ----
function AssignRolesDialog({ open, user, onClose, onSaved }: {
  open: boolean; user: UserRow | null; onClose: () => void; onSaved: () => void
}) {
  const [roleOptions, setRoleOptions] = useState<RoleRef[]>([])
  const [selectedCodes, setSelectedCodes] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !user) return
    setSelectedCodes(user.roles.map((r) => r.code))
    loadRoleOptions().then(setRoleOptions).catch(() => setRoleOptions([]))
  }, [open, user])

  const toggleRole = (code: string) =>
    setSelectedCodes((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]))

  const handleSave = async () => {
    if (!user) return
    setLoading(true); setError('')
    try {
      if (USE_MOCK) {
        await mockSystemService.assignUserRoles(String(user.id), selectedCodes)
      } else {
        const roleIds = roleOptions
          .filter((r) => selectedCodes.includes(r.code) && typeof r.id === 'number')
          .map((r) => r.id as number)
        await apiSystemService.assignUserRoles(user.id as number, roleIds)
      }
      onSaved(); onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally { setLoading(false) }
  }

  if (!open || !user) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <Card className="w-full max-w-sm shadow-2xl">
        <CardHeader><CardTitle>分配角色 — {user.username}</CardTitle></CardHeader>
        <CardContent>
          <div className="space-y-2 max-h-60 overflow-y-auto mb-4">
            {roleOptions.length === 0 && <p className="text-sm text-muted-foreground">暂无角色数据</p>}
            {roleOptions.map((r) => (
              <label key={r.code} className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={selectedCodes.includes(r.code)} onChange={() => toggleRole(r.code)} />
                <span>{r.name}</span>
                <span className="text-xs text-muted-foreground">({r.code})</span>
              </label>
            ))}
          </div>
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
export default function SystemUsers() {
  const { hasPermission } = usePermissions()
  // 系统管理三页写操作门控（PRD §9.4 / §9.5）
  const canCreate = hasPermission('user:create')
  const canDelete = hasPermission('user:delete')
  const canAssignRole = hasPermission('user:assign_role')
  const hasActions = canAssignRole || canDelete

  const [users, setUsers] = useState<UserRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const [createOpen, setCreateOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null)
  const [assignOpen, setAssignOpen] = useState(false)
  const [assignUser, setAssignUser] = useState<UserRow | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      if (USE_MOCK) {
        const res = await mockSystemService.getUsers({ page, pageSize: PAGE_SIZE, search: search || undefined })
        setUsers((res.data as unknown as User[]).map(toRowMock))
        setTotal((res as unknown as { total: number }).total)
      } else {
        const res = await apiSystemService.getUsers({ page, page_size: PAGE_SIZE, keyword: search || undefined })
        setUsers(res.items.map(toRow))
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
      if (USE_MOCK) await mockSystemService.deleteUser(String(deleteTarget.id))
      else await apiSystemService.deleteUser(deleteTarget.id as number)
      load()
    } catch (err) { console.error(err) }
    finally { setDeleteOpen(false); setDeleteTarget(null) }
  }

  const activeCount = users.filter((u) => u.isActive).length
  const colCount = hasActions ? 5 : 4

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">用户管理</h1>
          <p className="text-muted-foreground mt-1">管理系统用户账号</p>
        </div>
        {canCreate && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />添加用户
          </Button>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">总用户数</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{total}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">活跃用户</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-green-600">{activeCount}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">停用用户</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-muted-foreground">{users.length - activeCount}</div></CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="搜索用户名、邮箱..." value={search}
              onChange={e => handleSearch(e.target.value)} className="pl-9" />
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">ID</TableHead>
                <TableHead>用户名</TableHead>
                <TableHead>邮箱</TableHead>
                <TableHead>角色</TableHead>
                <TableHead className="w-24">状态</TableHead>
                {hasActions && <TableHead className="w-28">操作</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={colCount} className="text-center py-8 text-muted-foreground">加载中...</TableCell></TableRow>
              ) : users.length === 0 ? (
                <TableRow><TableCell colSpan={colCount} className="text-center py-8 text-muted-foreground">暂无数据</TableCell></TableRow>
              ) : users.map(u => (
                <TableRow key={u.id}>
                  <TableCell className="text-muted-foreground text-sm">{u.id}</TableCell>
                  <TableCell className="font-medium">{u.username}</TableCell>
                  <TableCell>{u.email}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {u.roles.length === 0
                        ? <span className="text-xs text-muted-foreground">未分配</span>
                        : u.roles.map((r) => <Badge key={r.code} variant="outline">{r.name}</Badge>)}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={u.isActive ? 'default' : 'secondary'}>
                      {u.isActive ? '活跃' : '停用'}
                    </Badge>
                  </TableCell>
                  {hasActions && (
                  <TableCell>
                    <div className="flex items-center gap-1">
                      {canAssignRole && (
                        <Button variant="ghost" size="sm" title="分配角色"
                          onClick={() => { setAssignUser(u); setAssignOpen(true) }}>
                          <ShieldCheck className="h-4 w-4" />
                        </Button>
                      )}
                      {canDelete && (
                        <Button variant="ghost" size="sm" title="删除"
                          onClick={() => { setDeleteTarget(u); setDeleteOpen(true) }}>
                          <Trash2 className="h-4 w-4 text-red-500" />
                        </Button>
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

      <CreateUserDialog open={createOpen} onClose={() => setCreateOpen(false)} onCreated={load} />
      <AssignRolesDialog open={assignOpen} user={assignUser}
        onClose={() => setAssignOpen(false)} onSaved={load} />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除</AlertDialogTitle>
            <AlertDialogDescription>
              确定要删除用户「{deleteTarget?.username}」吗？此操作无法撤销。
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
