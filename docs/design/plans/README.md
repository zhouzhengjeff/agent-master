# RBAC 计划书索引（执行顺序与依赖）

> 规格基线：`docs/prd/PROJECT_PRD_V3.md`。本目录 14 份计划书覆盖 RBAC 版全部需求；每份计划书自含头部、全局约束、Review Focus 与任务清单。

## 执行顺序（必须按序，同层内可并行）

| 批次 | 计划书 | 内容 | 依赖 |
|---|---|---|---|
| P1 | `test-infra-plan.md` | pytest + httpx 测试脚手架（独立测试库、登录 fixture、404 边界烟测） | 无 |
| P2 | `rbac-core-plan.md` | 鉴权判定链：`security.py`、401/403 真实 HTTP 状态码、`require_permission` 依赖工厂、权限目录常量、`roles.is_builtin` 迁移、目录一致性测试 | P1 |
| P3 | `seed-data-plan.md` | 60 条权限目录换血、内置三角色、演示三账号、Alembic 数据迁移 | P2 |
| P4 | `auth-plan.md` | 新增 `GET /auth/me`、公开/仅登录白名单收尾 | P1–P3 |
| P5 | `user-plan.md` | 用户路由挂权限 + R3/R4 + 创建默认 viewer | P1–P3 |
| P6 | `role-plan.md` | 角色路由挂权限 + R2 内置保护 + RoleRead.is_builtin | P1–P3 |
| P7 | `permission-plan.md` | 权限路由挂权限 | P1–P3 |
| P4 | `provider-plan.md` | 供应商路由挂权限 | P1–P3 |
| P4 | `model-plan.md` | 模型路由挂权限 | P1–P3 |
| P4 | `prompt-plan.md` | Prompt 路由挂权限 | P1–P3 |
| P4 | `knowledge-plan.md` | 知识库路由挂权限 | P1–P3 |
| P4 | `tool-plan.md` | 工具路由挂权限 | P1–P3 |
| P4 | `agent-plan.md` | Agent 路由挂权限 | P1–P3 |
| P5 | `frontend-rbac-plan.md` | 前端权限上下文、菜单过滤、403 路由守卫、按钮级控制、Mock 三演示账号 | P2–P4（至少需 `auth-plan` 的 `/auth/me` 上线；Mock 部分可提前并行） |

> P4 各业务模块计划书结构同构（挂权限 + RBAC API 测试），可由不同执行人并行领取；但合入顺序建议按 P5（用户/角色）→ P4 业务模块，保证验收场景 A4/A10 所需接口先就绪。

## 验收映射（PRD §13）

| 验收项 | 证据所在计划书 |
|---|---|
| A1 匿名删除 Agent → 401 | agent-plan（同构于各模块测试） |
| A2 viewer 写操作 → 403 含权限点 | agent-plan / knowledge-plan |
| A3 operator 全业务操作成功 | provider/model/prompt/knowledge/tool/agent 各 plan |
| A4 operator 分配角色 → 403 | user-plan |
| A5 admin（超级管理员）全部接口成功 | rbac-core-plan（探测路由）+ 各模块测试中的 admin 用例 |
| A6/A7 前端可见性（人工） | frontend-rbac-plan 验收场景 |
| A8 删除 admin 角色 → 403 | role-plan |
| A9 新用户默认 viewer | user-plan |
| A10 权限实时生效 | user-plan |
| A11 删除最后超管 → 400 | user-plan |
| A12 token 过期 → 401 + 前端跳转 | rbac-core-plan（后端）+ frontend-rbac-plan（前端） |
| A13 Mock 三视角（人工） | frontend-rbac-plan |
| A14 不存在接口 → 404 不踢登录 | test-infra-plan（烟测） |
| A15 声明权限 ⊆ 权限目录 | rbac-core-plan（一致性测试，P4 全部合入后必须通过） |

## 全局约定（适用于所有计划书）

- 分支命名 `Feat_xxx`（建议 `Feat_RBAC_<模块>`）；提交为单行中文摘要，并按仓库规范追加署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- 统一响应体 `{code, message, data}`；**仅 401/403 使用真实 HTTP 状态码**，其余业务异常维持 HTTP 200 + 业务码（PRD §8.4）。
- 默认拒绝按逐路由声明实现，不做路径前缀中间件；未匹配路径保持 404（404 优先于 401，PRD §8.1、§19-16）。
- Python：PEP 8 / PEP 257、全类型提示、`Depends` 注入风格；测试用 pytest + pytest-asyncio（显式 `@pytest.mark.asyncio` / `@pytest_asyncio.fixture`），位于 `test/`。
- TypeScript：strict、noUnusedLocals、noUnusedParameters；前端验证命令 `cd app && npm run build && npm run lint`（项目暂无 JS 测试运行器，前端任务以构建 + 指定人工场景为验收）。
- 迁移与种子只动权限数据，保留现有业务演示数据（PRD §8.5）。
