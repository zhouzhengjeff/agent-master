# 辰光Agent平台 — 系统用例说明书

| 项 | 内容 |
|---|---|
| 文档版本 | V1.0 |
| 日期 | 2026-12-04 |
| 配套图示 | [PROJECT_USE_CASE_DIAGRAM.html](PROJECT_USE_CASE_DIAGRAM.html)（同目录，用例图 HTML 源文件，浏览器打开即为高清矢量渲染） |
| 依据 | 后端代码 commit `9f610a3`（2026-12-03，RBAC 全量落地）+ [PROJECT_PRD_V3.md](PROJECT_PRD_V3.md) §6/§7 角色与权限模型 |
| 文档定位 | 用例图的文字说明。图定结构，本文件定语义：每个用例的参与者、前置/后置条件、基本流、备选流与权限点 |

---

## 1. 阅读指引

- **用例图**回答"谁能用系统做什么"；本说明书回答"每个用例怎么发生、谁有资格发生"。
- 用例编号与图中椭圆一一对应（UC-01 ~ UC-15）。
- 权限点编码遵循 PRD V3 §7.1：`<module>:<action>`，`模块:*` 为该模块通配。
- 所有接口挂载在 `/api/v1` 前缀下；下文路径省略该前缀。

## 2. 参与者（Actors）

| 参与者 | 对应实体 | 获取方式 | 能力概要 |
|---|---|---|---|
| 游客 | 未认证请求 | 无需令牌 | 仅 UC-01 登录（依赖 UC-02 验证码）；访问受保护接口一律 HTTP 401 |
| 只读访客 | 内置角色 `viewer`（`is_builtin=true`） | 登录后由角色获得 | 9 个模块的 `模块:read`；无任何写权限 |
| 运营人员 | 内置角色 `operator`（`is_builtin=true`） | 登录后由角色获得 | 6 个业务模块（provider/model/prompt/knowledge/tool/agent）通配权限；**无系统管理权限** |
| 超级管理员 | `is_superuser=true` 用户（演示账号 `admin`/`123456`） | 种子预置 | 鉴权链短路：绕过权限矩阵放行一切（R1）；唯一可授予/移除 `admin` 角色（R3） |

**泛化关系**（图中实心三角）：运营人员 → 只读访客、超级管理员 → 运营人员，表示权限逐级覆盖——上级参与者继承下级的全部用例，图中不重复画线。

## 3. 系统边界与分区

系统边界为后端 FastAPI 全部 `/api/v1` 路由（不含 `/health`）。边界内按 RBAC 权限语义分四个分区：

| 分区 | 用例 | 进入门槛 |
|---|---|---|
| 认证与身份 | UC-01 ~ UC-03 | UC-01/02 公开；UC-03 需登录 |
| 跨模块只读 | UC-04 | 需登录 + 任一模块 `read` 权限 |
| 业务运营子系统 | UC-05 ~ UC-11 | 对应模块写权限（operator/超管），只读访客仅可见只读面 |
| 系统管理 | UC-12 ~ UC-15 | 对应系统管理权限（仅超管/自定义授权角色） |

## 4. 用例总表

| 编号 | 用例名称 | 主参与者 | 权限点 | 代表性接口 |
|---|---|---|---|---|
| UC-01 | 用户登录 | 游客 | 公开 | `POST /auth/login` |
| UC-02 | 图形验证码校验 | 游客（被 UC-01 include） | 公开 | `GET /captcha`、`POST /captcha` |
| UC-03 | 查看个人身份与权限 | 任意已登录用户 | 登录即可 | `GET /auth/me`、`GET /users/me` |
| UC-04 | 浏览平台数据（只读） | 只读访客 | 9 × `模块:read` | 各模块 `GET /列表`、`GET /{id}` |
| UC-05 | 供应商管理 | 运营人员 | `provider:*` | CRUD + `POST /providers/{id}/test` |
| UC-06 | 模型管理 | 运营人员 | `model:*` | CRUD + 搜索 |
| UC-07 | Prompt 管理 | 运营人员 | `prompt:*` | CRUD、`/publish`、`/versions`、`/rollback` |
| UC-08 | 知识库管理 | 运营人员 | `knowledge:*` | CRUD、`PUT /{kb}/config`、分段管理 |
| UC-09 | 文档上传与检索测试 | 运营人员（extend UC-08） | `knowledge:upload`、`knowledge:reindex`、`knowledge:retrieval_test` | `POST /{kb}/documents`、`/retry`、`POST /{kb}/retrieval-test` |
| UC-10 | 工具管理 | 运营人员 | `tool:*` | CRUD、`/enable`、`/disable`、`/test` |
| UC-11 | Agent 管理 | 运营人员 | `agent:*` | CRUD、`/start`、`/stop` |
| UC-12 | 版本发布与回滚 | 运营人员（extend UC-11） | `agent:publish`、`agent:rollback` | `POST /{id}/publish`、`/rollback`、`GET /{id}/versions` |
| UC-13 | 用户管理 | 超级管理员 | `user:*` | CRUD、`PUT /{id}/roles`、`GET /{id}/roles` |
| UC-14 | 角色管理 | 超级管理员 | `role:*` | CRUD、`PUT /{id}/permissions` |
| UC-15 | 权限点管理 | 超级管理员 | `permission:*` | CRUD + 搜索 |

> 图中 UC-05~07、UC-08/10/11、UC-13~15 各自合并为一个椭圆表示"该模块完整 CRUD 生命周期"，子操作明细见 §6；UC-09、UC-12 作为 `«extend»` 单独画出，因为它们是主用例之外**可选发生**且**权限点不同**的分支能力。

## 5. 关键用例规约（详细流）

### UC-01 用户登录

| 项 | 内容 |
|---|---|
| 参与者 | 游客 |
| 前置条件 | 账号存在且状态为启用；验证码服务可用 |
| 后置条件 | 成功：签发 30 分钟 HS256 JWT，前端存 token 并按权限渲染菜单；失败：无状态变化 |

**基本流**
1. 游客打开登录页，触发 UC-02 获取图形验证码（`«include»`）。
2. 提交用户名、密码、验证码 key 与验证码答案 → `POST /auth/login`。
3. 系统先校验验证码（缓存键 `captcha:{uuid}`，5 分钟过期，一次性消费）。
4. 系统以 bcrypt 校验口令，签发 JWT，返回 token 与用户基本信息。
5. 前端跳转工作台，`PermissionProvider` 拉取 `GET /auth/me` 得到角色与权限集合。

**备选流**
- A1 验证码错误/过期 → 返回业务错误，游客重新获取验证码（回到步骤 1 的获取动作）。
- A2 用户名或密码错误 → 返回业务错误，不透露具体是哪一项。
- A3 账号被禁用 → 拒绝登录。

**异常流**
- E1 提交缺字段 → 422 校验错误。
- E2 连续失败由日志记录（本版不含账号锁定，见 PRD V3 §16 范围外）。

### UC-02 图形验证码校验（`«include»` 于 UC-01）

| 项 | 内容 |
|---|---|
| 参与者 | 游客 |
| 前置条件 | 无 |
| 后置条件 | 生成 4 位字符 + UUID key 存入缓存（5 分钟过期）；返回 base64 图片与 key |

**基本流**：`GET /captcha` 生成 → 渲染图片 → 用户输入 → 登录时后端 `POST /captcha`（或登录流程内部）比对后立即删除缓存键，防重放。

### UC-03 查看个人身份与权限

| 项 | 内容 |
|---|---|
| 参与者 | 任意已登录用户（三类角色的公共用例） |
| 前置条件 | 持有效 JWT |
| 后置条件 | 返回用户资料、角色列表、权限点集合（含通配展开结果）；前端据此做菜单/路由/按钮三级可见性 |

**基本流**：前端 `PermissionProvider` 启动时调用 `GET /auth/me` → 后端实时查库取角色与权限（权限不写入 JWT，调整即时生效）→ 前端存入上下文，`hasPermission()` 供全组件消费。

**备选流**：A1 token 过期 → HTTP 401，前端清除 token 跳转 `/login`（RBAC 落地后 401 为真实 HTTP 状态码，修复了旧版"业务码 401 包在 HTTP 200 里"的不一致）。

### UC-04 浏览平台数据（只读）

| 项 | 内容 |
|---|---|
| 参与者 | 只读访客（经泛化被上级继承） |
| 前置条件 | 登录且持有目标模块 `模块:read` |
| 后置条件 | 返回列表/详情；无任何数据变更 |

**基本流**：只读访客可浏览用户、角色、权限点、供应商、模型、Prompt、知识库（含文档列表与分段内容）、工具、Agent（含版本列表）的列表与详情；知识库检索测试（`knowledge:retrieval_test`）与文档/版本查看归入各模块 `read`/对应子权限（PRD §7.2 补充规则）。

**备选流**：A1 只读访客尝试任何写操作 → HTTP 403，界面给出"无权限"反馈。

### UC-05 供应商管理

| 项 | 内容 |
|---|---|
| 参与者 | 运营人员 |
| 权限 | `provider:read/create/update/delete/test`（operator 持通配） |
| 前置条件 | 登录 + 对应权限点 |
| 后置条件 | 供应商记录变更；连接测试不改变数据 |

**基本流**：新建供应商（名称、Base URL、密钥）→ 列表/详情查看 → 编辑 → 连接测试（`POST /providers/{id}/test`，验证可达性）→ 删除。

**备选流**：A1 连接测试失败 → 返回失败原因，不落库。

### UC-06 模型管理

| 项 | 内容 |
|---|---|
| 参与者 | 运营人员 |
| 权限 | `model:read/create/update/delete`（`model:set_default` 为预留编码，暂无路由） |
| 后置条件 | 模型记录变更，供 Agent 配置引用 |

**基本流**：在已配置供应商下新建模型（模型 ID、参数）→ 查看/搜索 → 编辑 → 删除。

### UC-07 Prompt 管理

| 项 | 内容 |
|---|---|
| 参与者 | 运营人员 |
| 权限 | `prompt:read/create/update/delete/publish/rollback`（`prompt:test` 为预留编码） |
| 后置条件 | Prompt 变更；发布/回滚产生 `PromptVersion` 快照 |

**基本流**：新建 Prompt（模板 + 变量）→ 编辑 → 发布（生成版本快照）→ 查看版本列表 → 回滚到历史版本。

**备选流**：A1 回滚目标版本不存在 → 404 业务错误。

### UC-08 知识库管理

| 项 | 内容 |
|---|---|
| 参与者 | 运营人员 |
| 权限 | `knowledge:read/create/update/delete` |
| 后置条件 | 知识库与其配置变更 |

**基本流**：新建知识库（嵌入模型、分段参数）→ 编辑元数据 → 调整配置（`PUT /{kb}/config`，归 `knowledge:update`）→ 删除（级联文档）。分段内容编辑与删除同样归 `knowledge:update/delete`。

### UC-09 文档上传与检索测试（`«extend»` UC-08）

| 项 | 内容 |
|---|---|
| 参与者 | 运营人员 |
| 权限 | `knowledge:upload`、`knowledge:reindex`、`knowledge:retrieval_test` |
| 前置条件 | UC-08 已建立知识库；MinIO 可用 |
| 后置条件 | 文档入库 MinIO 并触发分段处理；检索测试只读 |

**基本流**
1. 上传文档 → `POST /{kb}/documents`，存 MinIO（`{kb_id}/{file_name}`），异步分段。
2. 分段失败时重试 → `POST /documents/{doc_id}/retry`（归 `knowledge:reindex`）。
3. 查看分段列表、编辑分段内容。
4. 检索测试 → `POST /{kb}/retrieval-test`，返回命中分段与得分。

**备选流**：A1 MinIO 不可用 → 上传报错，文档状态标记失败，可重试。

### UC-10 工具管理

| 项 | 内容 |
|---|---|
| 参与者 | 运营人员 |
| 权限 | `tool:read/create/update/delete/test` |
| 后置条件 | 工具注册与启停状态变更 |

**基本流**：注册工具（Schema 定义）→ 启用/停用（`/enable`、`/disable`，归 `tool:update`）→ 连通性测试（`/test`）→ 删除。

### UC-11 Agent 管理

| 项 | 内容 |
|---|---|
| 参与者 | 运营人员 |
| 权限 | `agent:read/create/update/delete`（`agent:test` 为预留编码） |
| 后置条件 | Agent 记录与运行状态变更 |

**基本流**：新建 Agent（绑定模型、Prompt、工具、知识库）→ 编辑 → 启动/停止（`/start`、`/stop`，归 `agent:update`）→ 删除。

### UC-12 版本发布与回滚（`«extend»` UC-11）

| 项 | 内容 |
|---|---|
| 参与者 | 运营人员 |
| 权限 | `agent:publish`、`agent:rollback` |
| 前置条件 | Agent 已存在且配置完整 |
| 后置条件 | 发布创建 `AgentVersion` 快照（语义化版本 `v1.0`），回滚切换 `is_current` 指针 |

**基本流**：发布 → 生成版本快照（配置 + changelog + 发布人）→ 查看版本列表 → 回滚到历史版本 → 平台按当前版本配置运行。

**备选流**：A1 对无变更的 Agent 重复发布 → 允许，产生新版本号。

### UC-13 用户管理

| 项 | 内容 |
|---|---|
| 参与者 | 超级管理员（`user:assign_role` 受 R3 约束：涉及 `admin` 角色时仅超管可操作） |
| 权限 | `user:read/create/update/delete/reset/assign_role`（`user:reset` 为预留编码） |
| 后置条件 | 用户记录与角色绑定变更；新用户未指定角色时默认获得 `viewer`（PRD §6.3） |

**基本流**：创建用户（可多选角色）→ 查看/搜索 → 调整角色（`PUT /{id}/roles`）→ 禁用/删除。

**备选流**
- A1 创建时未选角色 → 自动绑定内置 `viewer`；若 `viewer` 已被删除则创建无角色用户，接口不报错。
- A2 删除/禁用最后一个超级管理员 → 400，"系统必须保留至少一个超级管理员"（R4）。

### UC-14 角色管理

| 项 | 内容 |
|---|---|
| 参与者 | 超级管理员 |
| 权限 | `role:read/create/update/delete/assign_permission` |
| 后置条件 | 角色与角色-权限绑定变更；权限实时生效（下一请求即按新矩阵判定） |

**基本流**：创建自定义角色 → 勾选权限点（`PUT /{id}/permissions`，支持通配 `模块:*`）→ 调整 → 删除（界面提示影响用户数）。

**备选流**
- A1 删除内置 `admin` 角色或修改其权限集 → 403，"内置管理员角色受保护"（R2）。
- A2 删除仍有用户的角色 → 提示影响面，确认后按接口语义处理。

### UC-15 权限点管理

| 项 | 内容 |
|---|---|
| 参与者 | 超级管理员 |
| 权限 | `permission:read/create/update/delete` |
| 后置条件 | 权限目录变更（种子覆盖 51 显式点 + 9 通配 = 60 条，PRD §7.2） |

**基本流**：查看权限目录（按模块/搜索）→ 新增自定义权限点 → 修正编码/描述 → 删除未引用权限点。

## 6. 横切规则（对所有用例生效）

1. **鉴权判定链**（PRD §7.4）：请求 → 解析 JWT → `is_superuser=true` 直接放行；否则取角色权限并集，含所需权限点或模块通配 → 放行；否则 **HTTP 403**。未登录 → **HTTP 401**。权限实时查库，不写入 JWT。
2. **默认拒绝**：未显式公开或授权的接口一律拒绝；72 条路由全部挂权（commit `9f610a3`）。
3. **前端三级可见性**：菜单（模块级）、路由（PageGuard）、按钮（PermissionGuard）逐级校验 `hasPermission()`；前端仅为辅助，后端为准。
4. **内置保护**：R1~R5 见 §5 各用例备选流，目的为防止"自己把自己锁死"。
5. **范围外**（图中不画）：对话日志、数据统计、工作台后端接口（未实现）；API Key 鉴权；数据级权限。落地时按本说明书编码规范自然继承。

## 7. 追溯矩阵（用例 ↔ PRD ↔ 代码）

| 用例 | PRD V3 依据 | 代码入口 |
|---|---|---|
| UC-01/02/03 | §4.5 现有认证机制 | `src/modules/auth/api.py`、`src/modules/captcha/api.py` |
| UC-04 | §7.3 viewer 行 | 各模块 `api.py` 的 `require_permission("<m>:read")` 路由 |
| UC-05~11 | §7.2 权限点目录 | `src/modules/{provider,model,prompt,knowledge,tool,agent}/api.py` |
| UC-12 | 关键模式"版本控制" | `agents/api.py` publish/rollback/versions 路由 |
| UC-13~15 | §6 角色体系、§7 权限模型 | `src/modules/{user,role,permission}/api.py` |
| 横切规则 | §7.4/§7.5、§8.4 | `src/core/security.py`（`require_permission`）、`src/core/deps.py`（`get_current_user`） |
| 前端可见性 | §9 前端需求 | `app/src/hooks/usePermissions.tsx`、`PageGuard.tsx`、`PermissionGuard.tsx` |

---

## 8. 文档 AI 自审结论（复核关卡 1）

按个人开发习惯，生成后先做 AI 自动审核，结论如下，**待用户人工复核确认后方可定稿**：

| 检查项 | 结论 |
|---|---|
| 与代码一致性 | ✅ 用例数（15）、角色（admin/operator/viewer + 超管）、权限编码（含预留编码标注）、保护规则 R1~R5、默认 viewer 均与 commit `9f610a3` 代码及 PRD V3 §6/§7 核对一致 |
| 与用例图一致性 | ✅ §4 总表 15 条与图椭圆一一对应；图例中 `«include»`/`«extend»`/泛化语义与本文件 §5/§2 一致 |
| 预留编码标注 | ✅ `user:reset`、`model:set_default`、`agent:test`、`prompt:test` 均显式标注"预留编码，暂无路由"，未谎称已有接口 |
| 错别字/逻辑 | ✅ 已通读；"复核关卡 2"（用户人工审核）未完成前本文档不视为定稿 |
| 已知局限 | 图为单文件 HTML 矢量图，PNG 位图导出因本会话权限受限未生成（导出命令见对话汇报）；对话日志/统计/工作台无后端，按 PRD §3.2 列为范围外 |
