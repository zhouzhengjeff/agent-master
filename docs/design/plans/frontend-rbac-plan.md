# 前端 RBAC 三级可见性实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 在前端实现 PRD §9 的三级可见性——登录后从 `/auth/me` 取权限集合，按权限过滤侧边栏菜单、拦截无 `read` 权限的路由（显示 403 页）、隐藏无权限的写操作按钮，并让 Mock 模式也能演示 admin/operator/viewer 三种视角。

**架构：** 权限数据在 `PermissionContext` 中一次性拉取并缓存在内存（刷新页面重新拉取），通过 `usePermissions()` hook 向菜单、路由守卫、页面按钮提供 `hasPerm(code)`；通配匹配规则在前端独立实现一份（`lib/perms.ts`），语义必须与后端 `permission_satisfies` 一致。后端仍是安全边界，前端只是体验（PRD §3.3 反目标 2、§15.4）。

**技术栈：** React 19 + TypeScript strict、React Router v7、原生 fetch 封装（`services/api/client.ts`）、Tailwind。**项目暂无 JS 测试运行器**，因此每个任务的验收 = `npm run build` + `npm run lint` 通过 + 指定人工场景清单（PRD §11.2）。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§9 全部、§8.1-②、§8.4、§13 A6/A7/A12/A13、§19-19）。

**依赖计划：** `rbac-core-plan.md`（401/403 真实状态码）、`auth-plan.md`（`GET /auth/me` 已上线）。Mock 相关任务（Task 8）可提前并行。

## 全局约束

- 分支 `Feat_RBAC_Frontend`；提交单行中文摘要 + 署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- TypeScript 严格模式不得放宽：`strict`、`noUnusedLocals`、`noUnusedParameters` 必须仍为 true（`tsconfig.app.json`）。
- 路径别名 `@/` → `app/src/`；页面组件 PascalCase、服务文件 camelCase 并导出单例。
- 不新增第三方依赖（不引入 React Query / Zustand / Vitest）。
- 只有 **401** 触发"清 token 跳 `/login`"；**403 不得登出用户**（§8.4、Review Focus 3）。
- 本版前端受控范围 = §7.1 的 9 个模块；工作台/对话日志/数据统计/API密钥/审计/告警/系统配置不做按钮控制、菜单可见性按 §19-19 的组规则处理。
- 每个任务收尾必须 `cd app && npm run build && npm run lint` 零错误（`noUnusedLocals` 会揪出为控制权限而留下的未使用变量）。

## Review Focus

1. **403 不得把用户登出**：`client.ts` 现在对任何非 2xx 抛 `API Error`；必须在 `handleResponse` 中区分 401（清 token + 跳登录）与 403（保留 token，把 message 抛给页面显示）——否则用户点一次无权限按钮就被踢回登录页（Task 2 钉住）。
2. **异步权限与同步守卫的时序**：直接输入 URL 或刷新页面时权限还没拉回来，守卫若按"无权限"立即渲染 403 会造成闪屏误报；必须显式 loading 态，权限到位前不渲染业务内容也不渲染 403（Task 4 钉住）。
3. **通配语义必须与后端一致**：持 `agent:*` 要满足 `agent:create`；持 `agent:read` 不能满足任何写。前后端各有一份实现，不一致会造成"按钮显示但接口 403"或反之（Task 1 钉住，用固定断言清单核对）。
4. **菜单组的连带隐藏**（§19-19）：operator 无 `user/role/permission` 任何权限时，"系统管理"整组消失，连带其中 API密钥/审计/告警/系统配置 4 页也不可见；viewer 则整组可见但只有 3 页有业务内容入口（Task 3 钉住）。
5. **Mock 与 API 两条实现路径行为一致**（A13）：`VITE_USE_MOCK=true` 时 `usePermissions()` 必须同样返回三账号的权限集合，否则无后端演示即失效（Task 8 钉住）。

---

### Task 1: 权限匹配纯函数与类型

**Files:**
- Create: `app/src/lib/perms.ts`
- Create: `app/src/services/types/authMe.ts`

**Interfaces:**
- Produces:
  - `app/src/lib/perms.ts`：`export function matchPerm(held: readonly string[], required: string): boolean`（命中显式编码，或 `held` 含 `required` 前缀模块的 `模块:*`）；`export function moduleOf(code: string): string`（取 `:` 前段）
  - `app/src/services/types/authMe.ts`：`AuthRole { id: number; code: string; name: string; is_builtin: boolean }`、`AuthMe { id: number; username: string; email: string; is_superuser: boolean; roles: AuthRole[]; permissions: string[]; expanded_permissions: string[] }`（字段名逐字镜像 auth-plan 的 `MeResponse`，snake_case）

- [ ] **Step 1: 实现 `lib/perms.ts`**

签名如上。实现要点：`required` 拆出模块段，检查 `held.includes(required)` 或 `held.includes(\`${module}:*\`)`。纯函数、无 IO（前端无测试运行器，靠 Task 1 Step 2 的人工断言清单核对）。

- [ ] **Step 2: 人工断言核对（写入代码注释区，作为可复核清单）**

在 `lib/perms.ts` 文件顶部注释列出并逐条自检（与后端 `permission_satisfies` 对齐）：

```
matchPerm(["agent:*"], "agent:create")            === true
matchPerm(["agent:*"], "agent:rollback")          === true
matchPerm(["agent:read"], "agent:create")         === false
matchPerm(["agent:read"], "agent:read")           === true
matchPerm(["agent:*"], "user:create")             === false
matchPerm([], "agent:read")                       === false
matchPerm(["knowledge:upload"], "knowledge:reindex") === false
```

Run: `cd app && npm run build`
Expected: 构建成功（无 TS 错误）

- [ ] **Step 3: 提交**

```bash
git add app/src/lib/perms.ts app/src/services/types/authMe.ts
git commit -m "前端权限匹配工具与类型完成"   # 追加署名行
```

---

### Task 2: `/auth/me` 服务接入与 401/403 分流

**Files:**
- Modify: `app/src/services/api/auth.ts`（新增 `getMe()`）
- Modify: `app/src/services/api/client.ts`（`handleResponse` 区分 401/403）
- Create: `app/src/services/api/errors.ts`（`PermissionError`）

**Interfaces:**
- Consumes: 后端 `GET /api/v1/auth/me`（auth-plan）。
- Produces:
  - `apiAuthService.getMe(): Promise<AuthMe>`（走 `apiClient.get('/auth/me')`，自动带 Bearer）
  - `class PermissionError extends Error`（`code = 403`）——`handleResponse` 在 `res.status === 403` 时抛该类型，message 取响应体 `message`（含所需权限点）
  - `handleResponse` 保持：401 → `tokenStorage.remove()` + 跳 `/login` + 抛 `Error('Unauthorized')`（现状不变）

- [ ] **Step 1: 写 403 分流实现**

`handleResponse` 在 `if (res.status === 401)` 之后新增：`if (res.status === 403) { const j = await res.json().catch(() => null); throw new PermissionError(j?.message ?? '无权限执行该操作') }`。**不得**在此清除 token（Review Focus 1）。

- [ ] **Step 2: 新增 `getMe`**

`async getMe(): Promise<AuthMe> { return apiClient.get<AuthMe>('/auth/me') }`（`apiAuthService` 对象内）。

- [ ] **Step 3: 验证**

Run: `cd app && npm run build && npm run lint`
Expected: 零错误。
人工核对（后端已起、`init_data.py` 已跑）：浏览器控制台 `await fetch('/api/v1/auth/me', {headers:{Authorization:'Bearer <operator token>'}})` 返回 200；无 token 返回 401 且 localStorage token 被清（A12 前半）。

- [ ] **Step 4: 提交**

```bash
git add app/src/services/api/auth.ts app/src/services/api/client.ts app/src/services/api/errors.ts
git commit -m "前端接入 /auth/me 并区分 401 与 403"   # 追加署名行
```

---

### Task 3: PermissionContext 与菜单可见性

**Files:**
- Create: `app/src/contexts/PermissionContext.tsx`
- Modify: `app/src/layouts/DashboardLayout.tsx`（菜单过滤 + 组规则）
- Modify: `app/src/App.tsx`（在 `AuthGuard` 内侧包裹 Provider）

**Interfaces:**
- Consumes: `authService`（`services/auth.ts`）、Task 1 `matchPerm`、Task 2 `getMe`。
- Produces:
  - `app/src/contexts/PermissionContext.tsx`：`PermissionProvider`（登录态下挂载时调用 `authService.getMe()` 一次，内存缓存）与 `usePermissions(): { me: AuthMe | null; loading: boolean; hasPerm: (code: string) => boolean; hasModuleRead: (module: string) => boolean; isSuperuser: boolean; refresh: () => Promise<void> }`
  - `hasPerm(code)` = `isSuperuser || matchPerm(me.permissions, code)`（R1 旁路在前端同样成立）
  - `hasModuleRead(module)` = `hasPerm(\`${module}:read\`)`

- [ ] **Step 1: 实现 Provider 与 hook**

Provider 用 `useState` + `useEffect`（无全局状态库，符合现状）；`loading` 初始为 `true`（登录态下）；拉取失败（401 除外）时 `me = null`、`loading = false` 并 `console.error`。`usePermissions` 在 Provider 外调用时抛错（防止静默无权限）。

- [ ] **Step 2: 菜单过滤**

`DashboardLayout.tsx`：
- 给 `menuItems` 每项增加 `permModule` 字段：`/agents→agent`、`/models→model`、`/prompts→prompt`、`/knowledge→knowledge`、`/tools→tool`；`/`、`/conversations`、`/analytics` 无 `permModule`（维持登录即可见，§19-19）。
- 渲染前 `menuItems.filter(i => !i.permModule || hasModuleRead(i.permModule))`。
- `systemMenuItems`：分组可见性规则——组内 RBAC 三项（`/system/users→user`、`/system/roles→role`、`/system/permissions→permission`）任一 `hasModuleRead` 为真才渲染整组；组内 4 个非 RBAC 页（api-keys/audit/alerts/settings）跟随组可见性（operator 整组消失，viewer 整组可见）（Review Focus 4）。

- [ ] **Step 3: 人工验收（A6/A7 的菜单部分）**

后端起、种子跑好后，用三账号分别登录，逐项核对：

```
admin   : 全部菜单可见
operator: 工作台/Agent/模型/Prompt/知识库/工具/对话/统计 可见；"系统管理"整组消失（含 API密钥/审计/告警/系统配置）
viewer  : 与 admin 相同的可见集合；"系统管理"可见
```

Run: `cd app && npm run build && npm run lint`
Expected: 零错误

- [ ] **Step 4: 提交**

```bash
git add app/src/contexts/PermissionContext.tsx app/src/layouts/DashboardLayout.tsx app/src/App.tsx
git commit -m "前端权限上下文与菜单按权限渲染"   # 追加署名行
```

---

### Task 4: 路由守卫升级与 403 页面

**Files:**
- Create: `app/src/pages/Forbidden.tsx`
- Create: `app/src/lib/routePermissions.ts`
- Modify: `app/src/components/AuthGuard.tsx`
- Modify: `app/src/App.tsx`

**Interfaces:**
- Consumes: `usePermissions`（Task 3）。
- Produces:
  - `app/src/lib/routePermissions.ts`：`export const ROUTE_PERMISSIONS: { prefix: string; module: string }[]`——按 `App.tsx` 现有路由逐条列出前缀→模块（`/agents→agent`、`/models→model`、`/prompts→prompt`、`/knowledge→knowledge`、`/tools→tool`、`/system/users→user`、`/system/roles→role`、`/system/permissions→permission`）；未列出的前缀不受 RBAC 控制（§19-19）
  - `Forbidden` 组件：渲染 PRD §9.3 的 403 界面（角色名 + 目标页面名 + "返回工作台" 按钮跳 `/`）
  - `AuthGuard` 现签名不变（`{ children }`），内部新增权限判定

- [ ] **Step 1: 实现 403 页与路由映射表**

`Forbidden.tsx` 按 §9.3 文案："⛔ 无访问权限 / 你的角色（{roleName}）没有权限访问「{menuLabel}」 / [ 返回工作台 ]"。`ROUTE_PERMISSIONS` 覆盖 `App.tsx` 中全部业务前缀（含 `create`/`:id` 子路径，按前缀匹配）。

- [ ] **Step 2: 升级 AuthGuard**

判定顺序（Review Focus 2）：
1. `!authService.isLoggedIn()` → `<Navigate to="/login" state={{from: location}} replace />`（现状保留）
2. `loading` → 返回骨架/空白占位（不渲染业务内容、不渲染 403）
3. `ROUTE_PERMISSIONS` 命中当前 `location.pathname` 且 `!hasModuleRead(module)` → `<Forbidden />`
4. 否则渲染 children

- [ ] **Step 3: 人工验收（A7）**

```
operator 登录 → 地址栏直接输入 http://localhost:5173/system/users
  → 显示 403 页面，不渲染用户表格，未被登出（token 仍在）
operator → /agents → 正常渲染
刷新 /agents 页面 → 短暂 loading 后正常渲染，不出现 403 闪现
```

Run: `cd app && npm run build && npm run lint`
Expected: 零错误

- [ ] **Step 4: 提交**

```bash
git add app/src/pages/Forbidden.tsx app/src/lib/routePermissions.ts app/src/components/AuthGuard.tsx app/src/App.tsx
git commit -m "路由守卫权限拦截与 403 页面完成"   # 追加署名行
```

---

### Task 5: 按钮级控制——六大业务模块页面

**Files:**
- Modify: `app/src/pages/agent/List.tsx`、`Create.tsx`、`Detail.tsx`、`Versions.tsx`
- Modify: `app/src/pages/model/List.tsx`、`Providers.tsx`、`Create.tsx`
- Modify: `app/src/pages/prompt/List.tsx`、`Create.tsx`、`Versions.tsx`
- Modify: `app/src/pages/knowledge/List.tsx`、`Create.tsx`、`Detail.tsx`、`Documents.tsx`、`Segments.tsx`
- Modify: `app/src/pages/tool/List.tsx`、`Create.tsx`、`Detail.tsx`

**Interfaces:**
- Consumes: `usePermissions().hasPerm`。
- Produces: 无新对外接口。

- [ ] **Step 1: 按下表在各页面用 `hasPerm` 条件渲染写操作入口**

| 页面 | 受控入口 → 权限点 |
|---|---|
| `agent/List.tsx` | 新建 → `agent:create`；行内 编辑 → `agent:update`、删除 → `agent:delete`、启停 → `agent:update` |
| `agent/Detail.tsx` | 编辑/启停 → `agent:update`；删除 → `agent:delete` |
| `agent/Versions.tsx` | 发布 → `agent:publish`；回滚 → `agent:rollback` |
| `model/List.tsx` / `model/Providers.tsx` | 新建 → `model:create` / `provider:create`；编辑 → `model:update` / `provider:update`；删除 → `model:delete` / `provider:delete`；连接测试 → `provider:test` |
| `prompt/List.tsx` | 新建 → `prompt:create`；编辑 → `prompt:update`；删除 → `prompt:delete` |
| `prompt/Versions.tsx` | 发布 → `prompt:publish`；回滚 → `prompt:rollback` |
| `knowledge/List.tsx` | 新建 → `knowledge:create`；删除 → `knowledge:delete` |
| `knowledge/Detail.tsx` | 编辑配置（`PUT /{kb}/config`）→ `knowledge:update`；检索测试 → `knowledge:retrieval_test` |
| `knowledge/Documents.tsx` | 上传 → `knowledge:upload`；删除 → `knowledge:delete`；重试 → `knowledge:reindex` |
| `knowledge/Segments.tsx` | 编辑分段 → `knowledge:update`；删除分段 → `knowledge:delete` |
| `tool/List.tsx` | 新建 → `tool:create`；启停 → `tool:update`；删除 → `tool:delete` |
| `tool/Detail.tsx` | 编辑 → `tool:update`；测试 → `tool:test`；启停 → `tool:update` |

规则（§9.4）：无权限时**整块不渲染**（首选）；表格行内操作列对无任何写权限的用户整列不渲染；批量入口按钮可改为禁用 + `title` 提示。`agent/Test.tsx`、`agent/Monitor.tsx`、`model/Test.tsx`、`knowledge/Test.tsx` 中的**读**用途部分不加控制（`agent:test`/`prompt:test` 是预留编码，不得出现在前端判定里）。

- [ ] **Step 2: 403 反馈**

各页面的 `catch` 分支把 `PermissionError` 的 message 直接展示（沿用各页现有错误提示方式；无则用页面内红色文本条），确保"越权被明确拒绝并在界面上有清晰反馈"（§1.4）。

- [ ] **Step 3: 人工验收（A6）**

viewer 登录后逐页检查：Agent/模型/Prompt/知识库/工具列表页无"新建"按钮、表格无操作列；详情页无编辑/删除；版本页无发布/回滚；知识库文档页无上传/重试。operator 登录：以上按钮全部存在。

Run: `cd app && npm run build && npm run lint`
Expected: 零错误（若 `noUnusedLocals` 报错，说明留下了未使用的 `hasPerm` 或 import，须清理）

- [ ] **Step 4: 提交**

```bash
git add app/src/pages/agent app/src/pages/model app/src/pages/prompt app/src/pages/knowledge app/src/pages/tool
git commit -m "业务模块按钮级权限控制完成"   # 追加署名行
```

---

### Task 6: 系统管理三页调整（§9.5）

**Files:**
- Modify: `app/src/services/api/system.ts`（`createUser` 支持 `role_ids`；`BackendRole` 增 `is_builtin`）
- Modify: `app/src/pages/system/Users.tsx`、`Roles.tsx`、`Permissions.tsx`

**Interfaces:**
- Consumes: `usePermissions`；user-plan 的 `POST /users` `role_ids`；role-plan 的 `RoleRead.is_builtin`。
- Produces: `apiSystemService.createUser(data: { username: string; email: string; password: string; role_ids?: number[] })`。

- [ ] **Step 1: 服务层类型与参数**

`BackendRole` 增 `is_builtin: boolean`；`createUser` 参数增可选 `role_ids`（透传到请求体）。

- [ ] **Step 2: 用户管理页**

- 创建弹窗新增"角色"多选（`Checkbox`/`Select` 现有 Shadcn 组件），默认预选 code 为 `viewer` 的角色（从 `getRoles()` 结果中定位）。
- 列表增加"角色"列（`getUser(id)` 或列表接口返回的 roles；若列表接口不含 roles，则在行展开/详情处展示，不得为此新增后端接口）。
- "分配角色"入口 `hasPerm('user:assign_role')` 才渲染；"新建用户" `hasPerm('user:create')`；"删除" `hasPerm('user:delete')`。

- [ ] **Step 3: 角色管理页**

- 内置角色显示"内置"徽标（依据 `is_builtin`）。
- `code === 'admin'` 的行隐藏删除按钮与"分配权限"按钮（后端 R2 兜底，前端只是体验）。
- 权限分配弹窗按模块分组（`moduleOf(code)` 分组）勾选权限点；保存调用 `assignRolePermissions`。

- [ ] **Step 4: 权限管理页**

沿用按模块分组展示；把分组依据从旧 `Permission.module`（`services/types/system.ts`）切到 `moduleOf(backendCode)`，使分组数据源为后端真实 60 条目录。写操作入口按 `permission:create/update/delete` 控制。

- [ ] **Step 5: 人工验收**

```
viewer → /system/users：有列表、无"新建/删除/分配角色"按钮（A6）
operator → /system/roles：整组菜单已隐藏；直接 URL 进入是 403 页（A7）
admin → 创建用户不选角色 → 新用户登录后是只读视角（A9 前端侧）
admin → 角色页 admin 行无删除按钮、有"内置"徽标
```

Run: `cd app && npm run build && npm run lint`
Expected: 零错误

- [ ] **Step 6: 提交**

```bash
git add app/src/services/api/system.ts app/src/pages/system/Users.tsx app/src/pages/system/Roles.tsx app/src/pages/system/Permissions.tsx
git commit -m "系统管理三页权限化改造完成"   # 追加署名行
```

---

### Task 7: Mock 模式三演示账号（A13）

**Files:**
- Modify: `app/src/services/mock/auth.ts`
- Create: `app/src/services/mock/data/rbac.ts`
- Modify: `app/src/services/api/auth.ts`（导出类型供 mock 复用，避免重复定义）
- Modify: `app/src/pages/Login.tsx`

**Interfaces:**
- Consumes: Task 1 类型、Task 2/3 的 `getMe` 契约。
- Produces:
  - `app/src/services/mock/data/rbac.ts`：`MOCK_ACCOUNTS: Record<string, AuthMe>`，键为 `admin`/`operator`/`viewer`，`permissions` 与 §7.4 存储形式一致（admin 9 个通配、operator 6 个业务通配、viewer 9 个显式 read）
  - `mockAuthService.getMe(): Promise<AuthMe>`（按登录时保存的 mock 用户名返回对应条目）
  - Mock 登录接受三个演示账号任意密码（保持现状宽松），并在 `localStorage` 记录用户名供 `getMe` 使用

- [ ] **Step 1: 写 `mock/data/rbac.ts` 与 `getMe`**

`MOCK_ACCOUNTS` 三条目字段完整（`is_superuser`：admin true、其余 false；`roles[0].is_builtin: true`）。`mockAuthService` 增 `getMe`，未登录时返回 `null` 或抛错（与 `apiAuthService.getMe` 行为一致，供 Provider 统一处理）。

- [ ] **Step 2: 登录页演示账号快捷切换**

`Login.tsx` 加三个按钮（admin / operator / viewer），点击填充用户名与密码 `123456`。不改登录逻辑。

- [ ] **Step 3: 人工验收（A13）**

```
VITE_USE_MOCK=true npm run dev
分别登录 admin / operator / viewer：
  菜单差异与 §9.2 界面示意一致；
  operator 无"系统管理"；viewer 系统管理只读（无写按钮）；
  越权按钮全部缺失。
VITE_USE_MOCK=false npm run dev：同样三场景与 Mock 一致（§19-19 与后端一致）
```

Run: `cd app && npm run build && npm run lint`
Expected: 零错误

- [ ] **Step 4: 提交**

```bash
git add app/src/services/mock/auth.ts app/src/services/mock/data/rbac.ts app/src/pages/Login.tsx
git commit -m "Mock 模式三种角色演示账号完成"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `grep -rn "agent:test\|prompt:test" app/src/` 零命中（预留编码未被前端按钮误用）。
- [ ] `grep -n "status === 403" app/src/services/api/client.ts` 有命中，且该分支内没有 `tokenStorage.remove()`（Review Focus 1）。
- [ ] `grep -c "hasPerm\|hasModuleRead" app/src/layouts/DashboardLayout.tsx` > 0；六大业务页面各有 `hasPerm` 调用。
- [ ] A6/A7/A12/A13 四个人工场景全部走查通过，并在 PRD §13 表格旁记录验收日期。
- [ ] `cd app && npm run build && npm run lint` 零错误零警告。
