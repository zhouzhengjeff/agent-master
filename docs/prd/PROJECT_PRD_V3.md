# 辰光Agent平台 — 产品需求文档 V3（整合版）

| 项 | 内容 |
|---|---|
| 文档版本 | V3.0（整合版，待最终评审） |
| 日期 | 2026-12-01 |
| 整合来源 | `docs/PROJECT_SPEC.md`（V1 项目说明书，架构与开发状态）+ `docs/prd/PROJECT_PRD_V2.md`（V2 RBAC 权限控制需求） |
| 文档定位 | **今后唯一权威的需求与架构说明书**。V1/V2 原文保留作为历史档案，后续需求变更直接在本文件上迭代 |
| 本版主题 | 在 V1 全部已实现能力的基础上，整合 V2 的 RBAC 权限控制需求（仅需求定义，不含实现代码），并按 2026-12-01 代码核查更新全项目状态 |

---

## 1. 项目概述

### 1.1 平台定位

辰光Agent平台是一个**企业级 AI Agent 管理平台**，提供 Agent 全生命周期管理、知识库(RAG)管理、Prompt 工程、模型与供应商管理、工具编排、对话日志分析、RBAC 权限控制等能力。

项目采用**前后端分离**架构：

- **后端**：Python 3.13 + FastAPI（异步），位于根目录 `src/`
- **前端**：React 19 + TypeScript + Vite，位于 `app/` 目录
- **数据库**：SQLAlchemy 2.0 异步 ORM。本地开发免 Docker：`core/config.py` 硬编码 SQLite（`sqlite+aiosqlite:///./chenguang.db`）；`docker/docker-compose.yaml` 提供可选的 MySQL 8.4 / Redis / MinIO 真实服务
- **缓存**：本地用 fakeredis（内存实现，接口与 Redis 一致），docker 环境用真实 Redis
- **对象存储**：MinIO（知识库文档上传）
- **数据库迁移**：Alembic

### 1.2 当前开发状态（2026-12-01 代码核查）

| 层 | 状态 |
|---|---|
| 后端 — RBAC 基础模块（用户/角色/权限/认证/验证码） | ✅ 已实现（但"有数据、无控制"，见 §1.4） |
| 后端 — 六大业务模块（供应商/模型/Prompt/知识库/工具/Agent）CRUD | ✅ 已实现（含版本管理、MinIO 上传、分段处理、检索测试） |
| 后端 — 对话日志 / 数据统计 / 工作台接口 | ❌ 未实现 |
| 前端 — 全部页面 UI + Mock 数据 | ✅ 已实现 |
| 前端 — 登录/系统管理三页对接真实后端 | ✅ 已实现 |
| 前端 — 业务模块页面对接真实 API 类型 | ✅ 已实现（`app/.env.local` 已设 `VITE_USE_MOCK=false`、`VITE_API_BASE=http://localhost:8080/api/v1`） |
| 前端 — 路由守卫（未登录跳转 `/login`） | ✅ 已实现 |
| 权限强制执行（后端鉴权 + 前端可见性） | ❌ **本版（RBAC）核心待实现** |
| 表单校验（React Hook Form + Zod） | ❌ 待做 |
| 图表集成（Recharts 趋势图） | ❌ 待做 |

### 1.3 核心问题：RBAC "有数据、无控制"

经代码核实，当前权限体系存在三层缺口：

1. **权限校验完全缺失。** `Permission`、`Role` 表和分配接口都在（`src/modules/permission/`、`src/modules/role/`），但全后端没有任何接口在放行前检查"当前用户是否拥有某权限"。`get_current_user`（`src/core/deps.py`）只回答"登录了没有"，不回答"有没有资格"。
2. **大部分业务接口连登录都不要求。** 11 个路由模块中，仅知识库的 1 个接口和 `/users/me` 挂了 `get_current_user`；Agent、模型、Prompt、工具、供应商以及用户/角色/权限管理本身的 CRUD 均可匿名调用——未登录者可以直接删除 Agent 或用户。
3. **已有约定不生效。**
   - 种子数据（`init_data.py`）预置了 2 角色、12 权限（含 `agent:*` 通配写法），但运行时无人消费；`is_superuser` 字段没有任何鉴权语义。
   - 前端只在 `apiClient` 里监听 **HTTP 状态码 401** 做登录跳转，而后端 `BizException(code=401)` 实际返回 **HTTP 200 + 业务码 401**，两者对不上，token 过期后前端并不会跳转登录页。
   - 前端侧边栏、页面按钮对所有登录用户一视同仁，无权限区分。

### 1.4 本版目标场景

新建一个用户后：他登录平台，看到的菜单、可点击的按钮、可调用的接口，都由其角色决定；越权操作被明确拒绝并在界面上有清晰反馈。演示账号即可体现"管理员 / 运营 / 只读"三种视角的差异。

---

## 2. 术语定义

| 术语 | 定义 |
|---|---|
| RBAC | Role-Based Access Control，基于角色的访问控制：权限授予角色，角色授予用户，接口只认权限。 |
| 权限点（Permission） | 一个最小授权单元，编码为 `模块:操作`，如 `agent:create`、`knowledge:upload`。 |
| 通配权限 | 编码为 `模块:*`，语义是"该模块下全部权限点，含未来新增的"。 |
| 权限矩阵 | 角色 × 权限点的对照表，定义每个角色拥有哪些权限。 |
| 功能级权限 | 控制"能否调用某类操作"（本版范围）。 |
| 数据级权限 | 控制"能操作哪些数据"（如只能改自己创建的 Agent），本版**不做**，见 §16。 |
| 默认拒绝 | 未显式声明"公开"或授予权限的接口，一律拒绝。本版的基本安全原则。 |

---

## 3. 目标 / 非目标 / 反目标

### 3.1 目标

1. 全部业务接口要求**登录**（未登录 → 401）。
2. 全部业务接口要求**对应权限**（已登录但无权限 → 403），后端为准，前端为辅。
3. 预置三个角色（管理员/运营/只读访客），权限矩阵明确；管理员可自定义新角色。
4. 新用户创建即受控：默认获得只读角色，管理员可调整。
5. 前端按权限渲染：菜单、路由、按钮三级可见性。
6. 内置角色与超级管理员有保护规则，防止"自己把自己锁死"。
7. 修复 401 响应约定不一致的问题。

### 3.2 非目标

1. 数据级权限（所有权、部门隔离）。
2. 多租户、组织架构树。
3. API Key 的权限体系（前端有 API Key 页面，后端未实现，本版不覆盖其鉴权）。
4. 审计日志模块的完整实现（本版仅要求 403 事件写日志文件，见 §13）。
5. 对话日志、数据统计、工作台三个模块的后端接口（尚无后端，其 RBAC 在各自模块落地时按本版编码规范自然继承）。

### 3.3 反目标（做成了也不算成功）

1. 权限散落在各接口里的 if 判断，无法审计、无法复述——权限矩阵必须集中可查。
2. 前端隐藏了按钮但接口仍可匿名调用——**任何只在前端做的控制都不算控制**。
3. 管理员误删内置角色或禁用所有超级管理员后，系统无法再管理机构权限。

---

## 4. 系统架构现状（AS-IS）

> 本节整理自 V1 项目说明书，并按 2026-12-01 代码现状修正，作为 RBAC 落地的架构基准。

### 4.1 目录结构

```
chenguang-agent-platform-v4/
├── .env / .env.example          # 后端环境变量
├── alembic.ini / alembic/       # Alembic 配置与迁移脚本（env.py 复用 settings.DATABASE_URL）
├── requirements.txt             # Python 依赖
├── start.bat                    # 一键启动前后端（必须保持 GBK 编码 + CRLF 换行）
├── bootstrap_db.py              # 建库/迁移/损坏时备份重建
├── init_data.py                 # 演示种子数据（幂等）
├── docker/docker-compose.yaml   # 可选 MySQL/Redis/MinIO 服务
├── docs/                        # 项目说明书、PRD、UI 原型、设计文档
├── src/                         # ===== 后端源码 =====
│   ├── main.py                  # FastAPI 入口（create_app：lifespan/CORS/路由注册/异常处理）
│   ├── core/                    # 核心基础设施
│   │   ├── config.py            # 配置管理（pydantic-settings，get_settings 为 lru_cache 单例）
│   │   ├── base_model.py        # ORM 基类（id + created_at + updated_at）
│   │   ├── base_repository.py   # 通用 Repository（CRUD + 分页搜索）
│   │   ├── base_schema.py       # 通用响应 Schema（ResponseSchema + PageResult）
│   │   ├── deps.py              # 依赖注入（get_db / get_current_user / PageParams）
│   │   ├── exceptions.py        # BizException + 全局异常处理器
│   │   └── logger.py            # Loguru 日志配置
│   ├── infra/                   # database.py（异步引擎+会话工厂）、redis_cache.py、minio_client.py
│   ├── middlewares/logging.py   # 请求日志中间件
│   ├── modules/                 # ===== 业务模块（11 个） =====
│   │   ├── auth/ captcha/ user/ role/ permission/
│   │   └── provider/ model/ prompt/ knowledge/ tool/ agent/
│   └── utils/                   # jwt_utils.py、password_utils.py
├── test/                        # pytest 测试（test_jwt.py 等）
├── app/                         # ===== 前端源码 =====
│   ├── .env.local               # VITE_USE_MOCK=false、VITE_API_BASE=http://localhost:8080/api/v1
│   └── src/
│       ├── main.tsx / App.tsx   # 入口 / 路由定义（受保护路由包裹 AuthGuard）
│       ├── components/          # ui/（Shadcn）、AuthGuard.tsx、Pagination.tsx
│       ├── layouts/DashboardLayout.tsx  # 侧边栏 + 面包屑 + 内容区
│       ├── pages/               # 页面组件（按模块分目录，index.ts 统一导出）
│       ├── services/            # 数据服务层（Mock/API 切换，见 §4.6）
│       └── hooks/
└── README.md / AGENTS.md / CLAUDE.md
```

### 4.2 启动与常用命令

```bash
# 一键启动（前后端 + 数据库引导）
start.bat

# 后端开发服务器
uvicorn src.main:app --port 8080 --reload

# 前端开发服务器 / 构建 / 检查
cd app && npm run dev
cd app && npm run build
cd app && npm run lint

# 数据库引导
python bootstrap_db.py       # 建库/迁移，损坏时备份重建
python init_data.py          # 演示数据（幂等），演示账号 admin / 123456

# 迁移
alembic revision --autogenerate -m "描述本次变更"
alembic upgrade head         # 回滚：alembic downgrade -1

# 可选基础设施
docker compose -f docker/docker-compose.yaml up -d

# 后端测试
pytest
pytest test/test_jwt.py::test_encode_jwt
```

健康检查：`GET http://localhost:8080/health`；前端 `http://localhost:5173`。

### 4.3 分层架构（每个模块统一五件套）

```
src/modules/<module_name>/
├── api.py          # 路由层：接收请求 → 调用 Service → 封装 ResponseSchema 返回
├── service.py      # 业务层：业务逻辑 + 校验 → 调用 Repository
├── repository.py   # 数据层：继承 BaseRepository[Model]，定义 SEARCH_FIELDS 与特定查询
├── model.py        # ORM 模型：继承 BaseModel（自带 id/created_at/updated_at）
└── schema.py       # Pydantic 模型：请求体(Create/Update) + 响应体(Read)
```

**依赖注入链**：

```
API层 ← Depends(get_xxx_service)
  └── Service ← __init__(db: AsyncSession)
        └── Repository ← __init__(Model, db)
              └── BaseRepository（通用 CRUD + get_page(offset, limit, keyword, search_fields)）
```

**核心基类**：

- `BaseModel`：所有 ORM 模型继承；自带 `id`(BigInteger 自增主键)、`created_at`、`updated_at`。
- `BaseRepository[T]`：泛型，T 必须是 BaseModel 子类；提供 `get_by_id`、`get_all`、`create`、`update`、`delete`、`delete_by_id` 与通用分页 + 模糊搜索。
- `ResponseSchema` / `PageResult`：

```python
class ResponseSchema(BaseModel, Generic[T]):
    code: int = 200
    message: str = "success"
    data: Optional[T] = None

class PageResult(BaseModel, Generic[T]):
    items: list[T] = []
    total: int = 0
    page: int = 1
    page_size: int = 20
```

**统一响应格式**：

```json
{ "code": 200, "message": "success", "data": { ... } }
```

分页时 `data` 为 `{ "items": [...], "total": 100, "page": 1, "page_size": 20 }`。

**业务异常**：

```python
raise BizException(code=10001, message="验证码不存在或已过期")
# 返回 HTTP 200，body: {"code": 10001, "message": "...", "data": null}
```

> 注意：401/403 是例外，本版将改用真实 HTTP 状态码，见 §7.4。

### 4.4 已注册路由（11 个模块，统一 `/api/v1` 前缀）

| 前缀 | 模块 | 关键接口 | 现状鉴权 |
|------|------|---------|---------|
| `/api/v1/auth` | 认证 | `POST /login` | 公开 |
| `/api/v1/captcha` | 验证码 | `GET /`（获取） | 公开 |
| `/api/v1/users` | 用户 | CRUD、`GET /me`、`GET /search`、`PUT /{id}/roles` | 仅 `/me` 要求登录 |
| `/api/v1/roles` | 角色 | CRUD、`GET /search`、`PUT /{id}/permissions` | 无 |
| `/api/v1/permissions` | 权限 | CRUD、`GET /search` | 无 |
| `/api/v1/providers` | 供应商 | CRUD、连接测试 | 无 |
| `/api/v1/models` | 模型 | CRUD、搜索 | 无 |
| `/api/v1/prompts` | Prompt | CRUD、版本列表、发布、回滚、测试 | 无 |
| `/api/v1/knowledge-bases` | 知识库 | CRUD、文档上传/重试/分段、分段管理、`POST /{kb}/retrieval-test`、`PUT /{kb}/config` | 仅 1 个接口要求登录 |
| `/api/v1/tools` | 工具 | CRUD、测试、启停 | 无 |
| `/api/v1/agents` | Agent | CRUD、启停、版本列表、发布、回滚、测试 | 无 |
| `/health` | 健康检查 | `GET /health` → `{"status":"ok"}` | 公开 |

### 4.5 现有认证机制

1. **登录**：`POST /api/v1/auth/login`，提交 `{username, password, captcha_key, captcha_code}`；先验证验证码（缓存存储，5 分钟过期），再校验用户名/密码（bcrypt）；成功返回 JWT（30 分钟有效期，HS256）。
2. **接口鉴权**：`Depends(get_current_user)`，从 `Authorization: Bearer <token>` 提取并解码 JWT 获取 `user_id`，查库返回完整 User 对象（角色 `lazy="selectin"` 立即加载）。
3. **验证码**：`GET /api/v1/captcha`，生成 4 位随机字符 + UUID key，存入缓存（`captcha:{uuid}`，5 分钟过期），返回 base64 图片 + key。

### 4.6 前端架构

**技术栈**：

| 类别 | 技术 | 版本 |
|------|------|------|
| 框架 | React + TypeScript | React 19, TS 5.9（strict、noUnusedLocals/noUnusedParameters） |
| 构建 | Vite | 7.x |
| 路由 | React Router | v7 |
| UI 组件库 | Shadcn UI (Radix UI) | 最新 |
| 样式 | Tailwind CSS | v4 |
| 图标 | Lucide React | 最新 |
| 状态管理 | React useState（无全局状态库） | — |
| HTTP 客户端 | 原生 fetch 封装（`services/api/client.ts`） | — |
| 路径别名 | `@/` → `app/src/` | — |

**路由结构**（受保护路由均包裹 `AuthGuard`）：

```
/login                          → Login（独立页面，无侧边栏）
/                               → DashboardLayout 包裹
  ├── /                         → Dashboard（工作台）
  ├── /profile /settings        → 个人信息 / 个人设置
  ├── /agents  /agents/create  /agents/:id  /agents/:id/edit
  │   /agents/:id/test  /agents/:id/versions  /agents/:id/monitor
  ├── /models  /models/providers
  ├── /prompts  /prompts/create  /prompts/:id  /prompts/:id/versions
  ├── /knowledge  /knowledge/create  /knowledge/:id
  │   /knowledge/:id/documents  /knowledge/:id/segments  /knowledge/:id/test
  ├── /tools  /tools/create  /tools/:id
  ├── /conversations  /conversations/:id
  ├── /analytics  /analytics/costs  /analytics/evaluation
  └── /system/users  /system/roles  /system/permissions
      /system/api-keys  /system/audit  /system/alerts  /system/settings
```

**数据服务层（Mock/API 无缝切换，前端核心设计）**：

```
app/src/services/
├── config.ts              # USE_MOCK 开关 + API_BASE
├── <module>.ts            # 对外暴露：export const xxxService = USE_MOCK ? mock : api
├── types/                 # 旧版类型定义（部分页面仍在用）
├── mock/ + mock/data/     # Mock 实现（模拟延迟、内存数据、中文演示数据）
└── api/                   # 真实 API 实现（apiClient 调用）
    └── client.ts          # fetch 封装：GET/POST/PUT/DELETE、自动解析 data 字段、
                           # 自动注入 Bearer token、401 → 清 token 跳 /login、
                           # code !== 200 抛 Error；tokenStorage 统一管理 token
```

```typescript
// services/config.ts
export const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false'
export const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8080/api'

// 页面统一调用方式
import { agentService } from '@/services/agent'
const data = await agentService.getAgentList({ page: 1, pageSize: 20 })
```

认证服务 `services/auth.ts`（`authService`）：`getCaptcha()`、`login(...)`（成功自动存 token）、`logout()`、`isLoggedIn()`。Mock 模式下验证码前端自生成、登录直接生成 mock token。

### 4.7 配置管理

`.env` + `pydantic-settings`（`core/config.py`）：

```env
APP_NAME=辰光Agent
APP_ENV=dev
APP_DEBUG=true
DB_HOST=127.0.0.1  DB_PORT=3306  DB_USER=root  DB_PASSWORD=123456  DB_NAME=chenguang
REDIS_HOST=localhost  REDIS_PORT=6379  REDIS_PASSWORD=123456  REDIS_DB=0
LOG_LEVEL=DEBUG  LOG_DIR=logs
```

docker/MySQL 环境的连接串自动拼接：`mysql+asyncmy://{user}:{password}@{host}:{port}/{db}?charset=utf8mb4`。**本地开发时 `DATABASE_URL` 被硬编码为 SQLite**（`sqlite+aiosqlite:///./chenguang.db`），缓存用 fakeredis——开发不依赖 Docker，但迁移与种子数据脚本两条路径都要兼容。

前端环境变量在 `app/.env.local`：`VITE_API_BASE=http://localhost:8080/api/v1`、`VITE_USE_MOCK=false`。

---

## 5. 数据模型速查

### 5.1 后端 ORM 表（全部已实现）

**RBAC（5 表）**：

| 表名 | 模型类 | 关键字段 |
|------|--------|---------|
| `users` | `User` | username, email, hashed_password, is_active, is_superuser, last_login, roles(M:N) |
| `roles` | `Role` | code, name, description, permissions(M:N)（本版新增 `is_builtin`，见 §7.3） |
| `permissions` | `Permission` | code, name, description |
| `user_roles` | 关联表 | user_id, role_id（复合主键） |
| `role_permissions` | 关联表 | role_id, permission_id（复合主键） |

**业务模块**：

| 表名 | 模块 | 说明 |
|------|------|------|
| `model_providers` | 供应商 | name, type, status, endpoint, api_key 等 |
| `models` | 模型 | name, provider_id, capabilities, context_length, 价格等 |
| `prompts` / `prompt_versions` | Prompt | 含变量定义、版本快照 |
| `knowledge_bases` / `documents` / `segments` | 知识库 | 分段策略、检索策略、MinIO 路径（`minio_path`） |
| `tools` | 工具 | type、config（HttpApiConfig/CustomFunctionConfig）、function_definition |
| `agents` / `agent_versions` | Agent | config（模型参数/系统提示词/RAG/工具）、语义化版本字符串（`v1.0`） |

关联关系（用户↔角色↔权限）使用 `lazy="selectin"` 立即加载。

### 5.2 前端类型定义

业务模块页面的类型现由各 API 服务直接导出（snake_case，镜像后端 Pydantic Schema）：`AgentRead`、`AgentConfig`、`AgentVersion`、`ModelRead`、`ModelProvider`、`PromptVariableSchema`、`KnowledgeBaseRead`、`KnowledgeBaseConfig`、`DocumentRead`、`RetrievalTestResult`、`ToolRead` 等；旧版 `services/types/`（camelCase）保留供 Mock 层与部分页面使用。

**System**（`types/system.ts`）：`User`（id, username, name, email, roleId, roleName, status）、`Role`（permissions[], userCount, isSystem）、`ApiKey`、`AuditLog`、`AlertRule`、`SystemSettings`。

---

## 6. 角色体系

### 6.1 预置角色（系统内置）

| 角色编码 | 名称 | 定位 | 权限概要 |
|---|---|---|---|
| `admin` | 管理员 | 系统所有者 | 全部模块的通配权限（`模块:*`），含系统管理 |
| `operator` | 运营人员 | 日常业务操作 | 6 个业务模块（供应商/模型/Prompt/知识库/工具/Agent）的通配权限；**无任何系统管理权限** |
| `viewer` | 只读访客 | 观摩/审计视角 | 全部 9 个模块的 `read` 权限；无任何写权限 |

说明：

- 内置角色在数据上带"系统内置"标记（`roles` 表新增 `is_builtin` 字段，见 §7.3）。
- `admin` 角色不可删除、权限集合不可修改；`operator`/`viewer` 可调整、可删除（删除前界面提示影响）。

### 6.2 自定义角色

管理员可创建任意新角色并勾选权限点（例如创建"HR"角色，只授予 `user:*`）。自定义角色与内置角色在鉴权上完全等价，仅受"内置保护规则"区分。

### 6.3 新用户的角色归属

- 创建用户接口支持可选的角色分配（多选）。
- **未指定角色时，默认分配内置 `viewer` 角色**——保证"新建的用户即受控，至少只读"。（拍板，见 §19-1）
- 若 `viewer` 角色已被删除，则创建无角色用户，由管理员后续手动分配，接口不报错。
- `admin` 角色只能由超级管理员（`is_superuser=true`）授予或移除。

---

## 7. 权限模型

### 7.1 权限编码规范

- 格式：`<module>:<action>`，小写，冒号分隔。
- 模块枚举（9 个）：`user`、`role`、`permission`、`provider`、`model`、`prompt`、`knowledge`、`tool`、`agent`。
- 操作枚举：通用 `read`（列表+详情合一）、`create`、`update`、`delete`；模块特有操作见下表。
- 通配 `模块:*`：拥有该模块全部权限点。授权时建议内置角色用通配、自定义角色用显式勾选，避免"新增权限点自动落入"的不自觉扩权。

### 7.2 权限点目录（种子数据必须覆盖）

| 模块 | 权限点 |
|---|---|
| user | `user:read` `user:create` `user:update` `user:delete` `user:reset`（重置密码） `user:assign_role`（分配角色） |
| role | `role:read` `role:create` `role:update` `role:delete` `role:assign_permission`（给角色配权限） |
| permission | `permission:read` `permission:create` `permission:update` `permission:delete` |
| provider | `provider:read` `provider:create` `provider:update` `provider:delete` `provider:test`（连接测试） |
| model | `model:read` `model:create` `model:update` `model:delete` `model:set_default`（设为默认模型） |
| prompt | `prompt:read` `prompt:create` `prompt:update` `prompt:delete` `prompt:publish` `prompt:rollback` `prompt:test` |
| knowledge | `knowledge:read` `knowledge:create` `knowledge:update` `knowledge:delete` `knowledge:upload`（上传文档） `knowledge:reindex`（重新索引/重试处理） `knowledge:retrieval_test` |
| tool | `tool:read` `tool:create` `tool:update` `tool:delete` `tool:test` |
| agent | `agent:read` `agent:create` `agent:update` `agent:delete` `agent:publish` `agent:rollback` `agent:test` |

补充规则（拍板，见 §19-9~11）：

- **子资源与派生操作归属**：模块子资源的列表/详情（`/knowledge-bases/{kb}/documents`、`/segments`、`/prompts/{id}/versions`、`/agents/{id}/versions` 等）均归该模块 `read`；文档 `retry` 归 `knowledge:reindex`；分段内容编辑与 `PUT /{kb}/config` 归 `knowledge:update`；Agent 启停（start/stop）归 `agent:update`，工具启停（enable/disable）归 `tool:update`，不新增编码。
- **预留编码**：`user:reset`、`model:set_default`、`agent:test`、`prompt:test` 目前没有对应路由。它们作为预留编码入库种子，待接口实现时自动生效；本版不因它们触发接口开发（见 §7.5）。
- **目录总量**：51 个显式权限点 + 9 个模块通配 = 60 条权限记录。

> 现有种子（`init_data.py` 的 `PERM_DEFS`：`user:list`、`role:list`、`role:assign`、`agent:*` 等 12 个旧编码）由本目录统一替换，清理范围与策略见 §7.5。

### 7.3 角色权限矩阵

图例：●=通配（该模块全部权限）；◐=仅 read；空=无权限。

| 角色 | user | role | permission | provider | model | prompt | knowledge | tool | agent |
|---|---|---|---|---|---|---|---|---|---|
| admin | ● | ● | ● | ● | ● | ● | ● | ● | ● |
| operator | — | — | — | ● | ● | ● | ● | ● | ● |
| viewer | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ |

要点：

- operator 对业务模块可**删**（含发布/回滚/上传/重索引/设默认模型），这是其"日常运营"定位的一部分。（拍板，见 §19-2）
- viewer 可读取系统管理模块的列表（看到有哪些用户/角色，但仅此而已）。（拍板，见 §19-3）

### 7.4 鉴权判定链

```
请求 → 解析 JWT → 当前用户
        ├─ is_superuser = true ──────────────→ 放行（绕过权限检查）
        └─ 用户角色集合 → 角色权限集合（并集）
              ├─ 含请求所需权限点 或 对应模块通配 → 放行
              └─ 否则 → 403
```

- 权限**不写入 JWT**：每次请求实时查库判定。角色/权限的调整立即生效（下一个请求），无需用户重新登录。
- 一个用户可有多个角色，权限取并集；通配与显式点可并存，通配展开在判定时计算，不落库展开。
- 种子角色的存储形式：`admin` 存 9 个 `模块:*` 通配行；`operator` 存 6 个业务模块通配行；`viewer` 存 9 个显式 `模块:read` 行。角色管理页将通配行显示为"全部权限"标识；`operator`/`viewer` 可把通配/read 行改为显式勾选（改后权限集合以勾选结果为准）；`admin` 的行不可变更（R2）。

### 7.5 超级管理员与内置保护规则

| # | 规则 | 违反时的行为 |
|---|---|---|
| R1 | `is_superuser=true` 的用户拥有全部权限，不受权限矩阵限制 | — |
| R2 | 内置 `admin` 角色：不可删除、不可修改其权限集合 | 403，提示"内置管理员角色受保护" |
| R3 | `admin` 角色的授予/移除，仅 `is_superuser` 用户可执行 | 403 |
| R4 | 不可删除**最后一个**超级管理员账号（启用/禁用接口实现后，同样约束对其生效） | 400，提示"系统必须保留至少一个超级管理员" |
| R5 | 未登录访问受保护接口 | HTTP 401 |
| R6 | 已登录但权限不足 | HTTP 403 |
| R7 | 本版不提供授予/撤销 `is_superuser` 的接口，该字段仅种子 `admin` 为 true；超级管理员转移留待后续版本 | — |

---

## 8. 后端需求（行为级，不含实现代码）

### 8.1 访问控制覆盖

访问控制分**三类**：

**① 公开（白名单，免登录）——仅此三个：**

| 接口 | 用途 |
|---|---|
| `GET /health` | 健康检查 |
| `GET /api/v1/captcha` | 登录验证码 |
| `POST /api/v1/auth/login` | 登录 |

**② 仅登录（要求登录，不要求权限点）：**

| 接口 | 理由 |
|---|---|
| `GET /api/v1/auth/me` | 它是前端权限数据的来源。若挂权限点，operator（无任何 user/role/permission 权限）登录后取不到自己的权限集合，整个前端可见性层失效。 |
| `GET /api/v1/users/me` | 同上。 |

**③ 登录 + 权限（其余全部 `/api/v1/**`）**。**默认拒绝**：新加的接口若未声明公开、未挂权限点，则视为需要认证。

边界规则（拍板，见 §19-16/18）：默认拒绝按**逐路由声明**实现（见 §14.3 方案 1），不做路径前缀式中间件拦截；未匹配的路径保持 FastAPI 原生 **404**。即 **404 优先于 401**——前端调用尚不存在的 dashboard/conversation/analytics 接口时得到 404 并被现有代码 catch，不会触发"清 token 跳登录"，登录用户不会因此被踢出。

每个受保护接口必须声明其所需权限点（对照 §7.2 目录逐一分配），声明方式保持与现有 `Depends` 注入风格一致，具体实现方式留给开发阶段（见 §14）。

### 8.2 接口行为变化（新增/调整）

| 接口 | 变化 |
|---|---|
| `GET /api/v1/auth/me` | **新增**：返回当前登录用户的角色列表与**权限编码集合**（通配按原样返回，另可附展开后的完整权限点列表），供前端渲染菜单/按钮。 |
| `POST /api/v1/users` | 请求体新增可选 `role_ids`；不传则默认分配内置 `viewer`（见 §6.3）。 |
| `GET /api/v1/users/me` | 保留；与 `/auth/me` 同属"仅登录"分类（返回内容并入 `/auth/me` 或保持一致，实现细节留给开发）。 |
| `DELETE /api/v1/roles/{id}` | 内置 `admin` 角色拒绝删除（R2）；`operator`/`viewer` 可删但响应中提示受影响用户数（实现可选）。 |
| `PUT /api/v1/roles/{id}/permissions` | 内置 `admin` 角色拒绝修改（R2）。 |
| `PUT /api/v1/users/{id}/roles` | 授予/移除 `admin` 角色仅限超级管理员（R3）。 |
| `POST /api/v1/agents/{id}/start`、`/stop`；`POST /api/v1/tools/{id}/enable`、`/disable` | 按 §7.2 补充规则分别挂 `agent:update` / `tool:update`；operator 可启停。 |
| 用户启用/禁用接口 | **现状不存在，本版不新建**；R4 挂在现有 `DELETE /api/v1/users/{id}` 上生效，启用/禁用接口未来实现时自动继承 R4。 |
| 全部业务模块（provider/model/prompt/knowledge/tool/agent）的现有 CRUD | 逐一挂接 §7.2 权限点；现状"匿名可调"全部关闭。 |

### 8.3 数据模型需求（描述级）

现有 `users / roles / permissions / user_roles / role_permissions` 五表结构满足本版需求，需要两处增量：

1. `roles` 表新增 `is_builtin`（布尔，默认 false）：种子角色为 true，用于 R2 保护和前端"内置"标识。
2. `permissions` 表维持 `code/name/description` 三字段；模块归类由 `code` 前缀推导（前端权限管理页已按模块分组展示，沿用此约定，不加新字段）。

权限点目录（§7.2）作为权限表的种子内容重建（幂等：按 code upsert）。

### 8.4 401/403 响应约定（修复既有不一致）

- 保持统一响应体 `{code, message, data}`。
- **认证失败**：HTTP 状态码 **401** + `{"code":401, "message":"未登录或 token 已过期"}`。
- **授权失败**：HTTP 状态码 **403** + `{"code":403, "message":"无权限执行该操作"}`（message 建议带上所需权限点，便于排障，如 `缺少权限: agent:create`）。
- 其余业务异常维持现行"HTTP 200 + 业务错误码"不变。
- 理由：HTTP 语义化状态码让前端 `apiClient` 现有的"401 → 清除 token → 跳转登录"逻辑真正生效，也让网关/监控系统可识别；改动范围仅限 401/403 两类。

### 8.5 数据迁移与兼容策略（拍板，见 §19-12~14）

1. **库的定位**：当前开发库（SQLite `chenguang.db` 及 docker 里的 MySQL 演示库）均为演示数据。本版允许通过 Alembic 迁移 + 定向清理完成权限目录换血；迁移脚本必须保留现有业务演示数据（模型/Prompt/知识库/工具/Agent/用户），只动权限数据。
2. **旧权限清理范围**：仅删除现有种子已知的旧编码（`init_data.py` 中 `PERM_DEFS` 列出的 `user:list`…`tool:*` 共 12 个）及其在 `role_permissions` 中的绑定；**不得**删除不在 §7.2 目录中的其他权限行——管理员自建的自定义权限与角色绑定必须保留。此约束不可妥协（避免不可逆数据损失）。
3. **已签发 JWT**：不强制失效。存量 token（30 分钟有效期）在新鉴权上线后自然过期；新版鉴权按实时查库判定，旧 token 携带的 user_id 依旧有效。

---

## 9. 前端需求

### 9.1 权限数据获取

- 登录成功进入主布局后，调用 `/auth/me` 获取当前用户的角色 + 权限编码集合，缓存于内存（刷新页面重新拉取）。
- 权限集合提供统一的判定工具：`hasPerm('agent:create')`——模块通配按 §7.1 规则展开匹配。

### 9.2 菜单可见性（模块级）

侧边栏按权限过滤：用户对该模块连 `read` 都没有，则整个菜单项（含子菜单）隐藏。

覆盖范围约定（拍板，见 §19-19）：

- 本版受 RBAC 控制的模块即 §7.1 的 9 个。系统管理下暂无权限点的 4 页（API密钥、审计日志、告警规则、系统配置）以及工作台、对话日志、数据统计，维持既有行为（登录即可见）。
- operator 因无任何 `user/role/permission` 权限，"系统管理"整组对其隐藏——**连带**其中 4 个非 RBAC 页面一并隐藏（菜单组可见性按组内 RBAC 权限判定）。
- viewer 的"系统管理（只读）"仅指用户/角色/权限 3 页；其余 4 页对 viewer 登录可见（维持既有行为）。
- 工作台/对话日志/数据统计对全部登录用户可见（无后端接口，数据层失败不影响可见性）。

界面示意（同一侧边栏，三个视角）：

```
admin 视角                operator 视角             viewer 视角
├─ 工作台                ├─ 工作台                 ├─ 工作台
├─ Agent 管理            ├─ Agent 管理             ├─ Agent 管理
├─ 模型管理              ├─ 模型管理               ├─ 模型管理
├─ Prompt 管理           ├─ Prompt 管理            ├─ Prompt 管理
├─ 知识库管理            ├─ 知识库管理             ├─ 知识库管理
├─ 工具管理              ├─ 工具管理               ├─ 工具管理
├─ 对话日志*             ├─ 对话日志*              ├─ 对话日志*
├─ 数据统计*             ├─ 数据统计*              ├─ 数据统计*
└─ 系统管理              └─(无系统管理)            └─ 系统管理(只读)
   ├─ 用户管理                                      ├─ 用户管理(只读)
   ├─ 角色管理                                      ├─ 角色管理(只读)
   └─ 权限管理                                      └─ 权限管理(只读)
   * 对话日志/数据统计暂无后端，菜单存在性与现状相同，不在本版 RBAC 范围
```

### 9.3 路由守卫升级（页面级）

- 未登录 → 跳转 `/login`（现状保留）。
- 已登录但直接输入 URL 访问无 `read` 权限的页面 → 显示 **403 页面**，不再渲染业务内容：

```
┌──────────────────────────────────────┐
│        ⛔  无访问权限                │
│                                      │
│   你的角色（运营人员）没有权限        │
│   访问「用户管理」。                 │
│                                      │
│   [ 返回工作台 ]                     │
└──────────────────────────────────────┘
```

### 9.4 按钮级控制

- 写操作按钮（新建/编辑/删除/发布/回滚/上传/重试/分配角色/分配权限/设默认）在用户缺少对应权限点时**隐藏**（保持界面干净，首选）；因无权限而不可用的批量入口按钮可用"禁用+悬停提示"。
- 表格行内操作列对无权限用户整列不渲染。
- 明确约定：按钮隐藏只是体验优化，**不是安全措施**。
- 覆盖范围：本版按钮级控制覆盖 §7.2 权限点已有对应路由的写操作入口——Agent（新建/编辑/删除/发布/回滚/启停）、Prompt（新建/编辑/删除/发布/回滚）、知识库（新建/编辑/删除/上传/重索引/重试）、工具（新建/编辑/删除/启停）、模型与供应商（新建/编辑/删除/连接测试）、系统管理 3 页的写操作入口。暂无后端的页面（工作台/对话/统计/API密钥/审计/告警/系统配置）不做按钮控制。

### 9.5 系统管理页面调整

- **用户管理**：创建用户弹窗增加"角色"多选（默认预选 `viewer`）；列表中展示用户角色名；"分配角色"入口对无 `user:assign_role` 权限者隐藏。
- **角色管理**：内置角色显示"内置"徽标；`admin` 角色的删除/编辑权限按钮隐藏（后端仍有 R2 兜底）；权限分配弹窗按模块分组勾选权限点。
- **权限管理**：沿用现有按模块分组展示（模块名由 code 前缀推导）。

### 9.6 Mock 模式

Mock 数据同步本版权限模型：提供 admin / operator / viewer 三个模拟账号及对应权限集合，使前端在无后端时也能演示三种视角（登录页可快速切换演示账号）。

---

## 10. 种子数据需求（init_data.py 调整方向）

1. 角色：`admin`（内置）、`operator`（内置）、`viewer`（内置）——现有 `init_data.py` 已有 admin/operator 两个，需新增 viewer 并为全部三个补 `is_builtin` 标记。
2. 权限：§7.2 权限点目录全量（51 个显式权限点 + 9 个模块通配 = 60 条权限记录），替换现有 12 个旧编码。
3. 角色-权限绑定：admin ← 9 个 `模块:*`；operator ← 6 个业务模块 `模块:*`；viewer ← 9 个 `模块:read`。
4. 演示账号（均密码 `123456`，与现有 admin 习惯一致）：
   - `admin`：`is_superuser=true` + admin 角色；
   - `operator`：operator 角色；
   - `viewer`：viewer 角色。
5. 种子脚本保持幂等（已存在则跳过/按 code 更新）。

---

## 11. 开发约定与规范

### 11.1 后端

**新增业务模块的标准步骤**：

1. 在 `src/modules/` 下创建模块目录，建五件套：`model.py`（继承 `BaseModel`）→ `schema.py`（Create/Update/Read）→ `repository.py`（继承 `BaseRepository[Model]`，定义 `SEARCH_FIELDS`）→ `service.py` → `api.py`
2. 在 `src/main.py` 中注册路由：`app.include_router(router, prefix="/api/v1")`
3. 在种子/迁移脚本中导入新模型，执行 `alembic revision --autogenerate -m "xxx"` + `alembic upgrade head`
4. **按本版规范，每个新路由必须声明访问控制分类与所需权限点（§8.1、§7.2）**——默认拒绝，新模块（如未来的 conversation/analytics）直接沿用 `模块:read` 等编码规范。

**API 响应 / 分页 / 业务异常格式**：见 §4.3；401/403 例外见 §8.4。

**代码风格**：PEP 8 / PEP 257，必须使用类型提示（Pydantic v2、SQLAlchemy 2.0 类型化）；`Depends` 依赖注入；自定义异常 `BizException(code, message)`。

**提交与 PR**：提交为单行中文摘要（如"知识库文件上传完成"）；分支命名 `Feat_xxx`；PR 流程：Fork → 功能分支 → 提交 → 创建 PR。

### 11.2 前端

**新增页面的标准步骤**：

1. 在 `app/src/pages/<module>/` 下创建页面组件，在 `index.ts` 中导出
2. 在 `App.tsx` 中添加路由（受保护路由包裹 `AuthGuard`）
3. 在 `DashboardLayout.tsx` 中添加导航菜单项（如需要）

**新增服务接口的标准步骤**：

1. 定义类型（新模块直接镜像后端 Pydantic Schema，snake_case）
2. 在 `services/mock/<module>.ts` 实现 Mock 版本
3. 在 `services/api/<module>.ts` 实现 API 版本
4. 在 `services/<module>.ts` 做 Mock/API 切换导出

**文件命名**：页面组件 PascalCase（`AgentList.tsx`）；服务/类型文件 camelCase（`agent.ts`）。路径别名 `@/` → `app/src/`。

**代码检查**：ESLint 扁平配置（`eslint.config.js`）；TypeScript 严格模式（`strict`、`noUnusedLocals`、`noUnusedParameters`）。

**测试**：后端 pytest + pytest-asyncio，测试在 `test/`，异步测试需 `@pytest.mark.asyncio`；前端暂未配置测试运行器（Vitest/Jest 尚未引入）。

---

## 12. 环境搭建

### 后端

```bash
# 1. 创建 Python 环境
conda create -n chenguang python=3.13
conda activate chenguang

# 2. 安装依赖
pip install -r requirements.txt

# 3. 配置环境变量（本地 SQLite 开发可跳过 docker）
cp .env.example .env

# 4. 建库 + 迁移 + 演示数据
python bootstrap_db.py
alembic upgrade head
python init_data.py

# 5. 启动
uvicorn src.main:app --port 8080 --reload

# 可选：真实 MySQL/Redis/MinIO
docker compose -f docker/docker-compose.yaml up -d
```

### 前端

```bash
cd app
npm install
npm run dev    # 读取 app/.env.local；默认 Mock 模式，访问 http://localhost:5173
```

或一键启动前后端：双击根目录 `start.bat`（此文件必须保持 GBK 编码 + CRLF 换行，否则 CMD 解析错乱）。

---

## 13. 验收标准

| # | 场景 | 预期 |
|---|---|---|
| A1 | 未登录 `DELETE /api/v1/agents/1` | HTTP 401 |
| A2 | viewer 登录，`POST /api/v1/agents` | HTTP 403，message 含所需权限点 |
| A3 | operator 登录，创建/更新/删除 Agent、发布版本、回滚 | 成功 |
| A4 | operator 登录，`PUT /api/v1/users/2/roles` | HTTP 403 |
| A5 | admin 登录，全部接口 | 成功 |
| A6 | viewer 登录 | 侧边栏无写操作按钮；系统管理菜单只读可见 |
| A7 | operator 登录 | 侧边栏整个"系统管理"消失；直接输 URL `/system/users` → 403 页面 |
| A8 | admin 删除 `admin` 角色 | 403"内置管理员角色受保护" |
| A9 | 创建一个不选角色的新用户，该用户登录 | 默认 viewer 视角（只读） |
| A10 | admin 把某 viewer 用户改为 operator，该用户**不重新登录**发起写操作 | 立即成功（权限实时查库） |
| A11 | 删除系统中最后一个超级管理员（`DELETE /api/v1/users/1`） | 400，拒绝 |
| A12 | token 过期后任意请求 | HTTP 401，前端清 token 并跳转登录页（修复既有失效逻辑） |
| A13 | Mock 模式登录三个演示账号 | 三种视角的菜单/按钮差异与矩阵一致 |
| A14 | operator 登录后打开工作台（前端会请求尚不存在的 dashboard 接口） | 页面正常渲染，用户**不会**被登出（不存在的接口返回 404，不触发 401 跳转逻辑） |
| A15 | 全部受保护路由声明的权限点编码 | 均存在于权限表（§14.3 一致性校验通过） |

**验收基础设施**：A1–A5、A10–A12、A15 应以自动化 API 测试作为验收证据（pytest + httpx AsyncClient + 独立测试库 + 三种角色登录 fixture；登录验证码在测试中通过预置 fakeredis 数据绕过）。仅 A6/A7/A13 以人工/演示方式验收。（拍板，见 §19-17）

---

## 14. 非功能需求

1. **判定开销**：每请求至多一次用户+角色+权限加载（现有 `lazy="selectin"` 机制已具备）；不允许在循环内逐条查询权限。
2. **安全审计（最小版）**：403 事件写应用日志（loguru warning：用户 ID、路径、所需权限点）。完整审计日志模块不在本版。
3. **可审计性**：权限矩阵（§7.3）与权限点目录（§7.2）即验收与后续开发的对照基准，改矩阵必须改文档。**权限表与路由声明的一致性为本版验收项**：所有受保护路由声明的权限点编码必须存在于权限表（§7.2 目录）中，不得出现"路由引用了表里没有的编码"或"403 message 引用不存在的编码"；启动期校验或测试期校验均可，方式留给开发。
4. **兼容性**：除 §8.4 所述 401/403 外，现有接口路径、响应结构不变；已对接前端的用户/角色/权限 CRUD 不破坏。

---

## 15. 方案对比与选型

### 15.1 角色体系怎么定

| 方案 | 说明 | 取舍 | 结论 |
|---|---|---|---|
| A. 预置角色 + 可自定义（**选定**） | 内置三角色开箱即用，管理员可增改自定义角色 | 演示友好、矩阵清晰；保留了自定义能力 | ✅ 已确认 |
| B. 完全自定义角色 | 不预置任何角色语义 | 灵活但种子数据/前端交互复杂，演示即空白 | ❌ |
| C. 用户直挂权限（无角色） | 跳过角色层 | 违背 RBAC 主题 | ❌ |

### 15.2 权限粒度

功能级（选定）vs 数据级。当前用户量与演示场景下数据级性价比低；本版预留：权限点目录不变，未来加数据级只需扩展判定链，不改编码。（已确认只做功能级。）

### 15.3 后端强制方式（留给开发阶段的方向性建议，非本 PRD 约束）

1. **接口级权限依赖（推荐）**：每个路由显式声明所需权限点（与现有 FastAPI `Depends` 风格一致），可读、可审计、默认拒绝容易实现。
2. 中央路由映射表：集中配置"路径+方法→权限点"，一处可查但有与路由脱节的风险。
3. 全局中间件匹配：粒度粗，难处理 `/users/{id}/roles` 这类嵌套语义。

推荐 1；具体机制（依赖工厂、异常码复用等）由后续开发计划决定。

### 15.4 前端控制定位

"前端可见性 + 后端强制"双层（选定）：前端负责体验（隐藏无权限入口），后端负责安全。纯后端方案（前端全显、点了才报错）体验差，已排除。

---

## 16. 范围边界与后续版本

本版**不做**、留待后续版本（暂定 V4）评估：

- 数据级权限（Agent/知识库所有权、仅本人可编辑等）
- API Key 鉴权体系（机器身份，与用户 JWT 并行的访问路径）
- 审计日志模块完整落地（登录/操作审计入库并在 `/system/audit` 页面可查）
- 对话日志、数据统计、工作台三个模块的后端实现及其 RBAC 接入（届时直接复用本版权限编码规范：`conversation:read`、`analytics:read` 等）
- 登录失败锁定、密码策略、多因子认证
- 超级管理员授予/转移接口（R7 留待项）
- 前端表单校验（React Hook Form + Zod）
- 图表集成（Recharts 展示趋势图）

---

## 17. 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 通配权限自动覆盖未来新增权限点 | operator/admin 对新增操作不自觉扩权 | 内置角色才用通配；自定义角色一律显式勾选（§7.1） |
| 401/403 改用真实 HTTP 状态码 | 前端已上线代码需同步适配（现有 401 监听恰好因此才生效） | §8.4 明确改动范围仅两类；验收 A12 专项验证 |
| 种子权限编码整体换血（旧编码作废） | 已入库的旧权限数据残留 | 种子脚本按新目录 upsert；旧编码由迁移脚本清理（§8.5） |
| admin 角色授予失控 | 普通人被提权成系统管理员 | R3：仅超级管理员可授予 admin 角色 |
| 前端隐藏≠安全，易被绕过直调接口 | 若后端漏挂权限点即穿透 | 验收 A1–A5 直接打接口，不走 UI |

---

## 18. 前端 API 接口对接约定

前端 `apiClient` 会自动提取响应中的 `data` 字段，后端返回 `{"code": 200, "message": "success", "data": {...}}`，前端拿到的就是 `data` 部分。前端调用的完整接口清单以各 `services/api/<module>.ts` 为准（与后端路由一一对应）；新增接口须遵循 §8.1 的访问控制分类与 §7.2 权限点分配。

**切换到真实后端的两种前端配置**：

```bash
# 默认读取 app/.env.local（VITE_USE_MOCK=false，即已连真实后端）
cd app && npm run dev

# 临时切回 Mock 演示
VITE_USE_MOCK=true npm run dev
```

---

## 19. 拍板清单（RBAC 已确认决策）

1. **新用户默认角色 = viewer**（不选就是只读，防止"新建即裸奔"）。
2. **operator 对业务模块可删除**（含发布/回滚/上传/重索引/设默认模型）。
3. **viewer 可读取系统管理列表**（用户/角色/权限的 read；不可见任何写操作）。
4. **401/403 返回真实 HTTP 状态码**，其余业务错误维持 HTTP 200 + 业务码。
5. **通配匹配语义**：持有 `agent:*` 即满足任意 `agent:x`；自定义角色不用通配。
6. **`roles` 表加 `is_builtin` 字段**用于内置保护与前端标识。
7. **演示账号三件套** admin/operator/viewer（密码 123456）。
8. **对话日志/数据统计/工作台、API Key、审计模块**不进本版 RBAC 范围。
9. **子资源归属**：版本列表/文档列表/分段列表归 `read`；文档 retry 归 `knowledge:reindex`；`PUT /{kb}/config` 与分段编辑归 `knowledge:update`。
10. **启停操作不新增编码**：Agent start/stop 归 `agent:update`，工具 enable/disable 归 `tool:update`；operator 可启停业务对象。
11. **预留编码**：`user:reset`、`model:set_default`、`agent:test`、`prompt:test` 入库但不触发本版接口开发。
12. **旧权限清理只删已知旧编码**，管理员自建权限一律保留。
13. **存量 JWT 不强制失效**，30 分钟自然过期。
14. **本版允许 Alembic 迁移保数据换血**，不重建整库。
15. **本版不提供授予 is_superuser 的接口**（R7），超管转移留待后续版本。
16. **访问控制三分类**：公开 / 仅登录（`/auth/me`、`/users/me`）/ 登录+权限；默认拒绝逐路由声明，404 优先于 401。
17. **A1–A5、A10–A12、A15 以自动化 API 测试验收**，需要搭测试脚手架。
18. 见 §8.1 边界规则（与 16 同条展开）。
19. **前端覆盖范围**：菜单组可见性按 RBAC 权限判定（operator 的"系统管理"整组连带 4 个非 RBAC 页隐藏）；按钮级控制只覆盖已有后端路由的写操作入口；工作台/对话/统计等无后端页面维持既有行为。

---

## 20. 设计文档索引

| 文件 | 内容 |
|------|------|
| `docs/PROJECT_SPEC.md` | V1 项目说明书（历史档案，本文档的前身之一） |
| `docs/prd/PROJECT_PRD_V2.md` | V2 RBAC 需求草案（历史档案，本文档的前身之一） |
| `app/docs/00-架构总览.md` | 前端架构、路由、技术栈、数据服务层设计、开发约定 |
| `app/docs/01-工作台.md` | Dashboard 数据大盘设计 |
| `app/docs/02-Agent管理.md` | Agent 全生命周期管理设计 |
| `app/docs/03-模型管理.md` | 模型和供应商管理设计 |
| `app/docs/04-Prompt管理.md` | Prompt 工程化管理设计 |
| `app/docs/05-知识库管理.md` | RAG 知识库全流程设计 |
| `app/docs/06-工具管理.md` | 工具注册和编排设计 |
| `app/docs/07-对话日志.md` | 对话记录和链路追踪设计 |
| `app/docs/08-数据统计.md` | 用量、费用、效果评估设计 |
| `app/docs/09-系统管理.md` | 用户、角色、安全、审计设计 |
| `app/docs/10-API接口规范.md` | 完整接口定义、Mock 层设计、切换方案 |
| `app/docs/知识库后端开发流程.md` | 后端完整开发流程（MinIO、异步分段处理、向量检索） |
| `docs/ui/` | v1–v9 各模块 UI 原型 HTML |
| `docs/design/` | 设计文档 |

---

## 21. 关键依赖清单

### 后端 (Python)

| 包 | 用途 |
|---|---|
| fastapi / uvicorn | Web 框架 / ASGI 服务器 |
| sqlalchemy[asyncio] / aiosqlite | 异步 ORM / SQLite 异步驱动（本地开发默认） |
| asyncmy | MySQL 异步驱动（docker 环境） |
| alembic | 数据库迁移 |
| pydantic / pydantic-settings | 数据校验 / 配置管理 |
| redis / fakeredis | 缓存客户端 / 内存缓存（本地开发默认） |
| minio | 对象存储客户端（知识库文档） |
| PyJWT | JWT 编解码 |
| bcrypt | 密码加密 |
| captcha + pillow | 图片验证码生成 |
| loguru | 日志 |
| pytest / pytest-asyncio / httpx | 测试（RBAC 验收脚手架，见 §13） |

### 前端 (Node.js)

| 包 | 用途 |
|---|---|
| react / react-dom | UI 框架 |
| react-router-dom | 路由 |
| radix-ui | 无样式 UI 原语（Shadcn 底层） |
| tailwindcss | 原子 CSS |
| lucide-react | 图标库 |
| class-variance-authority + clsx + tailwind-merge | 样式工具 |
| vite / typescript | 构建 / 类型系统 |

---

## 22. 变更记录

### 2026-12-01 — V3.0 整合版（本文档）

- 合并 `docs/PROJECT_SPEC.md`（V1 项目说明书）与 `docs/prd/PROJECT_PRD_V2.md`（V2 RBAC 需求）为单一权威文档；V1/V2 保留为历史档案。
- 按当日代码核查更新全项目状态（§1.2、§4）：六大业务模块后端已全部实现；前端业务模块页面已对接真实 API 类型；`app/.env.local` 已连真实后端；本地开发栈为 SQLite + fakeredis（免 Docker）。
- 数据模型速查（§5）补全业务模块 ORM 表清单。
- V2 全部 RBAC 需求、验收标准（A1–A15）、19 条拍板决策原样保留（§5–§10、§13–§15、§17、§19）。
- V2 中"留待 V3"的后续项统一改称"后续版本（暂定 V4）"（§16），避免与本文档版本号混淆。
- 并入 V1 遗留的未完成项：表单校验（React Hook Form + Zod）、Recharts 图表集成（§1.2、§16）。

### 历史沿革（摘自 V1/V2）

- **V1 期间（2026-03）**：搭建前后端分离框架与 RBAC 基础模块；前端全部页面 + Mock 完成；前端对接真实后端（认证 + 系统管理三页：验证码登录、JWT token 注入、401 跳转、AuthGuard 路由守卫、用户/角色/权限 CRUD + 分页 + `Pagination` 组件）；业务模块页面全面对接新 API 类型（snake_case 字段、Agent/Prompt 版本回滚、Tool 测试、知识库创建）；知识库完整功能落地（MinIO 上传、分段策略/检索策略配置、分段预览 Sheet、检索测试）；六大业务模块后端 CRUD 全部实现。
- **2026-12-01 V2.0 草案**：基于 V1 与代码现状核查撰写 RBAC 需求；确定角色体系（预置三角色+自定义）、权限点目录、角色权限矩阵、401/403 约定修复、前端三级可见性、验收标准。
- **2026-12-01 V2.0 自动审核修订**：经 builder-check 审核补入——权限点子目录（启停归属、子资源归属、预留编码、目录总量 60）；访问控制三分类与 404 优先规则；R4 改挂 DELETE 用户、新增 R7（超管不可授予）；数据迁移与兼容策略；种子计数修正；前端覆盖范围约定；权限表-路由一致性验收与场景 A14/A15；拍板清单补充 9–19。
