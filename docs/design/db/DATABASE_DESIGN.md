# 辰光Agent平台 — 数据库设计文档

| 项 | 内容 |
|---|---|
| 文档版本 | V1.0（2026-12-02） |
| 规格依据 | `docs/prd/PROJECT_PRD_V3.md` §4.3 分层架构、§5 数据模型速查、§6 角色体系、§7 权限模型、§8.3/§8.5 数据模型与迁移、§10 种子数据 |
| 配套脚本 | `script.sql`（MySQL 8.4 方言，**生产目标**）· `script.sqlite.sql`（SQLite 方言，**当前 MVP**）· `init_data.sql`（种子数据，双方言共用） |
| 现状基准 | `src/modules/*/model.py`（9 个 ORM 模块，15 张表）+ 开发库 `chenguang.db` + `alembic` head `d858feccac09` |
| 校验方式 | 脚本已在临时 SQLite 库实测执行（结果见 §11） |

---

## 1. 设计目标与范围

本文件定义辰光Agent平台关系型数据库的**目标结构**，并给出可直接执行的建库建表脚本与初始化数据脚本。范围覆盖：

- 15 张业务表的表结构、约束、索引与删除语义；
- SQLite（当前 MVP）与 MySQL（上线目标）的双方言映射；
- RBAC 版权限目录（60 条）与角色权限矩阵的种子数据；
- 与 SQLAlchemy ORM / Alembic 迁移链的一致性维持方式；
- 已知技术债与 MySQL 上线切换方案。

不在本文范围：MinIO 对象存储（文档文件本体）、Redis/fakeredis 缓存（登录态、验证码）、向量检索引擎（分段向量化）。这三者各有独立存储，不落关系型表，见 §10.4。

---

## 2. 选型决策

### 2.1 为什么是「同一套设计、两份脚本」

| 维度 | 决策 | 理由 |
|---|---|---|
| 上线目标库 | **MySQL 8.4**（InnoDB / utf8mb4） | PRD §1.1 既定；`docker/docker-compose.yaml` 已提供 mysql:8.4 服务；`requirements.txt` 已含 `asyncmy` 驱动 |
| 当前开发库 | **SQLite**（`sqlite+aiosqlite:///./chenguang.db`） | PRD §1.1 明确的免 Docker 开发栈；`src/core/config.py:DATABASE_URL` 硬编码该串 |
| 脚本形态 | **两份 DDL + 一份共用 DML** | 两库在自增语法、`ON UPDATE`、外键开关、类型名上语法不兼容；把差异收敛在 DDL 层，种子数据用两库共同支持的语法子集，避免维护两份种子 |
| 结构一致性基线 | **ORM 元数据为准** | 运行时真正使用的结构由 `Base.metadata` 决定；脚本必须与 ORM 可比对（§9 实测） |

### 2.2 关键取舍

| 取舍点 | 选择 | 放弃的方案 | 理由 |
|---|---|---|---|
| 主键策略 | 全表自增 `BIGINT`（SQLite 用 `INTEGER`） | UUID 公开 ID | 现有 `id` 已贯穿全部 API 路径、Repository、前端类型；换 UUID 属于破坏性重构，且本平台为内部管理后台，可枚举 ID 风险可接受。列为 §10.4 长期项 |
| 灵活配置存储 | `JSON` 列（agents.config / tools.config / prompts.variables 等） | 拆成子表 | 这些字段是"整块读写、不参与 SQL 过滤"的配置快照；拆表会带来大量空表与 JOIN，收益为零。注意 §8.5 的 JSON 方言差异 |
| 状态列类型 | `VARCHAR(50)` + 注释枚举 | MySQL ENUM / CHECK 约束 | 与现有 ORM（`String(50)`）一致；服务层已在写入这些值（`src/modules/agent/service.py:107` 等）。ENUM 改值需要 `ALTER TYPE`，迁移成本高 |
| `created_by` 等审计列 | `VARCHAR(100)` 用户名，**不加外键** | `created_by_id BIGINT REFERENCES users(id)` | 现有 ORM 即存用户名（`src/modules/*/model.py`），且历史数据无 user_id。列为 §10.1 技术债 |
| 权限模块归类 | 由 `permissions.code` 前缀推导，不加 `module` 列 | 新增 `module` 字段 | PRD §8.3-2 明确"不加新字段"；前端权限页已按前缀分组 |
| 多租户 | 不做 | 全表加 `tenant_id` | PRD §3.2 非目标。若后续引入，`tenant_id` 应为每张业务表首列并进入每个复合索引首位 |

---

## 3. 通用设计约定

沿用项目既有约定（`src/core/base_model.py`），本文所有表统一遵守：

1. **命名**：表名复数 `snake_case`；列名 `snake_case`；索引 `ix_<table>_<column>`；唯一约束 `ux_` 前缀（MySQL 脚本中显式命名）；外键 `fk_<table>_<column>`。
2. **三件套公共列**：每表 `id` / `created_at` / `updated_at`，由 `TimestampMixin` 提供。
3. **时间由数据库维护**：`created_at` 用 `DEFAULT CURRENT_TIMESTAMP`；`updated_at` 在 MySQL 用 `ON UPDATE CURRENT_TIMESTAMP`，在 SQLite 用触发器等价实现（§8.4）。
4. **NOT NULL 优先**：可为空的列只保留业务上确实允许为空的（描述、发布时间、错误信息、可选外键），全库共 32 个可空列，其余全部 NOT NULL。
5. **外键在库层面强制**，不只靠应用层：全部 11 条外键显式声明并带 `ON DELETE` 语义（§6）。
6. **字符集**：MySQL 统一 `utf8mb4 / utf8mb4_unicode_ci`（与 docker-compose 中 `MYSQL_CHARSET`/`MYSQL_COLLATION` 一致），可存中文与 emoji，避免 `utf8mb4_0900_ai_ci` 与旧版 MySQL 的兼容问题。
7. **种子脚本区分两类**：新库用 `init_data.sql`（显式主键、直插）；已有库用 `init_data.py`（幂等 upsert + 定向清理），两者不混用。

---

## 4. ER 总览

### 4.1 实体关系图

```mermaid
erDiagram
    users ||--o{ user_roles : "1:N 分配"
    roles ||--o{ user_roles : "1:N"
    roles ||--o{ role_permissions : "1:N 授权"
    permissions ||--o{ role_permissions : "1:N"

    model_providers ||--o{ models : "1:N provider_id CASCADE"
    models ||--o{ agents : "1:N model_id SET NULL"
    agents ||--o{ agent_versions : "1:N CASCADE"

    prompts ||--o{ prompt_versions : "1:N CASCADE"

    knowledge_bases ||--o{ documents : "1:N CASCADE"
    knowledge_bases ||--o{ segments : "1:N CASCADE（冗余直连）"
    documents ||--o{ segments : "1:N CASCADE"

    tools { }

    users {
        bigint id PK
        varchar username UK
        varchar email UK
        varchar hashed_password
        boolean is_active
        boolean is_superuser "R1 旁路"
        datetime last_login
    }
    roles {
        bigint id PK
        varchar code UK
        varchar name
        varchar description
        boolean is_builtin "新增：R2 保护依据"
    }
    permissions {
        bigint id PK
        varchar code UK "module:action / module:*"
        varchar name
        varchar description
    }
    model_providers {
        bigint id PK
        varchar name
        varchar type
        varchar status
        varchar endpoint
        text api_key
    }
    models {
        bigint id PK
        varchar name
        varchar model_id UK "供应商侧标识"
        bigint provider_id FK
        int context_length
        decimal input_price
        decimal output_price
        boolean is_default
    }
    prompts {
        bigint id PK
        varchar name
        varchar category
        json tags
        text content
        json variables
        varchar version
        varchar status
    }
    prompt_versions {
        bigint id PK
        bigint prompt_id FK
        varchar version
        text content "快照"
        boolean is_current
        datetime published_at
    }
    knowledge_bases {
        bigint id PK
        varchar name
        varchar status
        int document_count "应用维护"
        int segment_count "应用维护"
        varchar chunk_method
        varchar retrieval_strategy
        float similarity_threshold
    }
    documents {
        bigint id PK
        bigint knowledge_base_id FK
        varchar file_name
        varchar file_type
        varchar minio_path
        varchar status "处理状态机"
        datetime processed_at
    }
    segments {
        bigint id PK
        bigint knowledge_base_id FK
        bigint document_id FK
        int position
        text content
        int hit_count
    }
    tools {
        bigint id PK
        varchar name UK
        varchar type
        varchar status
        json config
        json function_definition
    }
    agents {
        bigint id PK
        varchar name
        varchar type
        varchar status
        bigint model_id FK
        json config "版本化配置"
        varchar version
    }
    agent_versions {
        bigint id PK
        bigint agent_id FK
        varchar version
        json config "快照"
        boolean is_current
        datetime published_at
    }
```

### 4.2 结构要点（读图前先读这段）

- **RBAC 三表两关联**：`users ↔ roles ↔ permissions` 通过 `user_roles`、`role_permissions` 两个复合主键关联表连接。复合主键 `(a_id, b_id)` 天然防止同一绑定重复插入，因此不再额外加唯一约束。
- **版本快照模式**：`prompts` / `agents` 各自挂一张版本表，发布时写入整块内容或配置的副本。版本表不是"审计日志"，是**可回滚的快照**——回滚即把快照写回主表。
- **知识库两级级联**：`documents` 和 `segments` 都直接引用 `knowledge_bases`。`segments.knowledge_base_id` 是对 `document_id → knowledge_base_id` 的**有意冗余**，目的是分段检索测试、按库统计命中时不必 JOIN 文档表。代价是插入分段时必须同时写两个键（`src/modules/knowledge/service.py` 已如此实现），并在 §10.2 记为一致性风险。
- **模型 → Agent 是 `SET NULL`**：删除模型不应连带删除 Agent（Agent 可能已发布多版本），因此该外键用 `ON DELETE SET NULL`，是全库唯一一条非 CASCADE 的外键。
- **`tools` 是孤岛表**：工具与 Agent 的关联目前只存在于 `agents.config` JSON 内部（`src/modules/agent/model.py:31`），没有 `agent_tools` 关联表。这是当前实现的既定事实，记入 §10.3。

---

## 5. 表结构详解

以下字段表同时给出 MySQL 与 SQLite 类型；两列都来自脚本原文。「空」列 = 是否允许 NULL。

### 5.1 RBAC 域（5 表）

#### users — 用户

| 列 | MySQL | SQLite | 空 | 默认 | 说明 |
|---|---|---|---|---|---|
| id | BIGINT PK AI | INTEGER PK AUTOINCREMENT | 否 | 自增 | 主键 |
| username | VARCHAR(50) UNIQUE | VARCHAR(50) | 否 | — | 登录名；登录接口按此查询 |
| email | VARCHAR(100) UNIQUE | VARCHAR(100) | 否 | — | 邮箱 |
| hashed_password | VARCHAR(255) | VARCHAR(255) | 否 | — | bcrypt 哈希（实际 60 字符，留 255 以容纳更强算法） |
| is_active | TINYINT(1) | BOOLEAN | 否 | 1 | 启用开关；PRD R4 待实现的启用/禁用接口将复用此列 |
| is_superuser | TINYINT(1) | BOOLEAN | 否 | 0 | 超管标志，鉴权链的 R1 旁路（PRD §7.5） |
| last_login | DATETIME | DATETIME | 是 | NULL | 最后登录时间，登录成功时写入 |
| created_at / updated_at | DATETIME | DATETIME | 否 | CURRENT_TIMESTAMP | 公共列 |

索引：`ux_users_username`、`ux_users_email`（SQLite 中为同名 UNIQUE INDEX，与 ORM 的 `index=True + unique=True` 生成名一致）。

#### roles — 角色

| 列 | MySQL | SQLite | 空 | 默认 | 说明 |
|---|---|---|---|---|---|
| id | BIGINT PK AI | INTEGER PK AUTOINCREMENT | 否 | 自增 | 主键 |
| code | VARCHAR(100) UNIQUE | VARCHAR(100) UNIQUE | 否 | — | `admin` / `operator` / `viewer` / 自定义 |
| name | VARCHAR(100) | VARCHAR(100) | 否 | — | 中文名 |
| description | VARCHAR(200) | VARCHAR(200) | 是 | NULL | 描述 |
| **is_builtin** | TINYINT(1) | BOOLEAN | 否 | 0 | **本文新增列**：内置角色标记，R2 保护与前端"内置"徽标的数据依据（PRD §8.3-1）。⚠ 尚未进入 ORM 与 Alembic，见 §9.2 |
| created_at / updated_at | DATETIME | DATETIME | 否 | CURRENT_TIMESTAMP | 公共列 |

索引：`ux_roles_code`。

#### permissions — 权限点

| 列 | MySQL | SQLite | 空 | 默认 | 说明 |
|---|---|---|---|---|---|
| id | BIGINT PK AI | INTEGER PK AUTOINCREMENT | 否 | 自增 | 主键 |
| code | VARCHAR(100) UNIQUE | VARCHAR(100) UNIQUE | 否 | — | `<module>:<action>` 或 `<module>:*` |
| name | VARCHAR(100) | VARCHAR(100) | 否 | — | 中文名 |
| description | VARCHAR(200) | VARCHAR(200) | 是 | NULL | 说明；预留编码在此写明"接口尚未实现" |
| created_at / updated_at | DATETIME | DATETIME | 否 | CURRENT_TIMESTAMP | 公共列 |

索引：`ux_permissions_code`。模块归属不建列，由 `code` 前缀推导（PRD §8.3-2）。

#### user_roles — 用户-角色关联

| 列 | MySQL | SQLite | 空 | 说明 |
|---|---|---|---|---|
| user_id | BIGINT FK→users ON DELETE CASCADE | BIGINT FK | 否 | 复合主键第 1 列 |
| role_id | BIGINT FK→roles ON DELETE CASCADE | BIGINT FK | 否 | 复合主键第 2 列 |

索引：主键覆盖 `(user_id)` 前缀查询；额外 `ix_user_roles_role_id` 支持"某角色下有哪些用户"（角色删除前统计受影响用户数，PRD §8.2）。

#### role_permissions — 角色-权限关联

| 列 | MySQL | SQLite | 空 | 说明 |
|---|---|---|---|---|
| role_id | BIGINT FK→roles CASCADE | BIGINT FK | 否 | 复合主键第 1 列 |
| permission_id | BIGINT FK→permissions CASCADE | BIGINT FK | 否 | 复合主键第 2 列 |

索引：额外 `ix_role_permissions_permission_id` 支持"某权限被哪些角色持有"（删除权限点前的连带检查）。

### 5.2 模型域（2 表）

#### model_providers — 供应商

| 列 | MySQL | SQLite | 空 | 默认 | 说明 |
|---|---|---|---|---|---|
| id | BIGINT PK AI | INTEGER PK AUTOINCREMENT | 否 | 自增 | 主键 |
| name | VARCHAR(100) | VARCHAR(100) | 否 | — | 服务层按 name 查重（`provider/repository.py:16`） |
| type | VARCHAR(50) | VARCHAR(50) | 否 | — | openai / anthropic / aliyun / azure / local / custom |
| status | VARCHAR(50) | VARCHAR(50) | 否 | 'disconnected' | connected / disconnected / error（`provider/service.py:27,85,89`） |
| endpoint | VARCHAR(500) | VARCHAR(500) | 否 | — | API 端点 |
| api_key | TEXT | TEXT | 是 | NULL | ⚠ 注释要求"加密存储"，当前为明文，见 §10.5 |
| description | VARCHAR(500) | VARCHAR(500) | 是 | NULL | 描述 |

索引：仅主键。`ModelProvider.name` 有服务层查重，但无 UNIQUE 约束——保持与 ORM 一致，作为 §10.6 建议项而非本版改动。

#### models — 大语言模型

| 列 | MySQL | SQLite | 空 | 默认 | 说明 |
|---|---|---|---|---|---|
| id | BIGINT PK AI | INTEGER PK AUTOINCREMENT | 否 | 自增 | 主键 |
| name | VARCHAR(100) | VARCHAR(100) | 否 | — | 显示名 |
| model_id | VARCHAR(100) UNIQUE | VARCHAR(100) UNIQUE | 否 | — | 供应商侧标识，如 `gpt-4o`；唯一，防重复录入 |
| provider_id | BIGINT FK→model_providers CASCADE | BIGINT FK | 否 | — | 供应商删除时模型一并删除 |
| capabilities | VARCHAR(500) | VARCHAR(500) | 是 | NULL | 逗号分隔标签（见 §10.7） |
| context_length | INT | INTEGER | 否 | 4096 | 上下文窗口 |
| status | VARCHAR(50) | VARCHAR(50) | 否 | 'available' | available / unavailable / rate_limited |
| input_price | DECIMAL(10,6) | NUMERIC(10,6) | 否 | 0 | 每 1K tokens |
| output_price | DECIMAL(10,6) | NUMERIC(10,6) | 否 | 0 | 每 1K tokens |
| currency | VARCHAR(10) | VARCHAR(10) | 否 | 'USD' | 货币单位 |
| is_default | TINYINT(1) | BOOLEAN | 否 | 0 | 默认模型标记；服务层保证全局唯一（`model/service.py:46-49,120-126`） |
| description | TEXT | TEXT | 是 | NULL | 描述 |

索引：`ux_models_model_id`、`ix_models_provider_id`。

> `is_default` 的"全局至多一个"目前只由服务层保证。MySQL 可用函数索引或生成列强制（§10.8），SQLite 可用部分唯一索引 `CREATE UNIQUE INDEX ... WHERE is_default = 1`。本版本只记录建议，不改脚本，避免与现有服务层行为产生双重约束。

### 5.3 Prompt 域（2 表）

#### prompts

| 列 | MySQL | SQLite | 空 | 默认 | 说明 |
|---|---|---|---|---|---|
| id | BIGINT PK AI | INTEGER PK AUTOINCREMENT | 否 | 自增 | 主键 |
| name | VARCHAR(200) | VARCHAR(200) | 否 | — | 名称；服务层查重（`prompt/repository.py:15`） |
| description | VARCHAR(500) | VARCHAR(500) | 是 | NULL | 描述 |
| category | VARCHAR(50) | VARCHAR(50) | 否 | 'general' | 分类，也是搜索字段 |
| tags | JSON | JSON | 是 | NULL | 标签数组 |
| content | TEXT | TEXT | 否 | — | Prompt 正文 |
| variables | JSON | JSON | 是 | NULL | 变量定义数组 |
| version | VARCHAR(50) | VARCHAR(50) | 否 | 'v0.1' | 当前版本号 |
| status | VARCHAR(50) | VARCHAR(50) | 否 | 'draft' | draft / published（`prompt/service.py:42,123`） |
| created_by | VARCHAR(100) | VARCHAR(100) | 是 | NULL | 用户名，无外键（§10.1） |

#### prompt_versions — 版本快照

| 列 | MySQL | SQLite | 空 | 默认 | 说明 |
|---|---|---|---|---|---|
| id | BIGINT PK AI | INTEGER PK AUTOINCREMENT | 否 | 自增 | 主键 |
| prompt_id | BIGINT FK→prompts CASCADE | BIGINT FK | 否 | — | 版本随 Prompt 删除 |
| version | VARCHAR(50) | VARCHAR(50) | 否 | — | 版本号 |
| content | TEXT | TEXT | 否 | — | 该版本内容快照 |
| changelog | VARCHAR(500) | VARCHAR(500) | 是 | NULL | 变更说明 |
| is_current | TINYINT(1) | BOOLEAN | 否 | 0 | 当前生效版本 |
| published_by | VARCHAR(100) | VARCHAR(100) | 是 | NULL | 发布者用户名 |
| published_at | DATETIME | DATETIME | 是 | NULL | 发布时间 |

索引：`ix_prompt_versions_prompt_id`（版本列表按 `id DESC` 取，`prompt/repository.py:40`，主键即覆盖排序，此索引支撑按 Prompt 过滤）。

### 5.4 知识库域（3 表）

#### knowledge_bases

| 列 | MySQL | SQLite | 空 | 默认 | 说明 |
|---|---|---|---|---|---|
| id | BIGINT PK AI | INTEGER PK AUTOINCREMENT | 否 | 自增 | 主键 |
| name | VARCHAR(200) | VARCHAR(200) | 否 | — | 知识库名 |
| description | VARCHAR(500) | VARCHAR(500) | 是 | NULL | 描述 |
| status | VARCHAR(50) | VARCHAR(50) | 否 | 'empty' | ready / indexing / error / empty |
| document_count | INT | INTEGER | 否 | 0 | 统计列，应用维护（§10.9） |
| segment_count | INT | INTEGER | 否 | 0 | 统计列，应用维护 |
| embedding_model | VARCHAR(100) | VARCHAR(100) | 否 | 'text-embedding-ada-002' | 向量化模型 |
| chunk_method | VARCHAR(20) | VARCHAR(20) | 否 | 'fixed' | fixed / sentence / paragraph |
| chunk_size | INT | INTEGER | 否 | 500 | tokens |
| chunk_overlap | INT | INTEGER | 否 | 50 | tokens |
| retrieval_strategy | VARCHAR(20) | VARCHAR(20) | 否 | 'hybrid' | vector / fulltext / hybrid |
| top_k | INT | INTEGER | 否 | 5 | 返回结果数 |
| similarity_threshold | FLOAT | FLOAT | 否 | 0.7 | 相似度阈值 |
| created_by | VARCHAR(100) | VARCHAR(100) | 是 | NULL | 用户名 |

#### documents

| 列 | MySQL | SQLite | 空 | 默认 | 说明 |
|---|---|---|---|---|---|
| id | BIGINT PK AI | INTEGER PK AUTOINCREMENT | 否 | 自增 | 主键 |
| knowledge_base_id | BIGINT FK→knowledge_bases CASCADE | BIGINT FK | 否 | — | 文档随知识库删除 |
| file_name | VARCHAR(500) | VARCHAR(500) | 否 | — | 文件名，也是搜索字段（`knowledge/repository.py:31`） |
| file_type | VARCHAR(50) | VARCHAR(50) | 否 | — | pdf / docx / md / txt / html / csv |
| file_size | VARCHAR(50) | VARCHAR(50) | 是 | NULL | 展示用字符串，如 "4.2 KB"（§10.10） |
| minio_path | VARCHAR(1000) | VARCHAR(1000) | 是 | NULL | MinIO 对象路径，形如 `<kb_id>/<file_name>` |
| status | VARCHAR(50) | VARCHAR(50) | 否 | 'pending' | 处理状态机 pending → processing → completed / failed |
| segment_count | INT | INTEGER | 否 | 0 | 统计列 |
| word_count | INT | INTEGER | 否 | 0 | 字数 |
| error_message | TEXT | TEXT | 是 | NULL | 失败原因 |
| uploaded_by | VARCHAR(100) | VARCHAR(100) | 是 | NULL | 上传者用户名 |
| processed_at | DATETIME | DATETIME | 是 | NULL | 处理完成时间 |

索引：`ix_documents_knowledge_base_id`。

#### segments

| 列 | MySQL | SQLite | 空 | 默认 | 说明 |
|---|---|---|---|---|---|
| id | BIGINT PK AI | INTEGER PK AUTOINCREMENT | 否 | 自增 | 主键 |
| knowledge_base_id | BIGINT FK→knowledge_bases CASCADE | BIGINT FK | 否 | — | 冗余直连，见 §4.2 |
| document_id | BIGINT FK→documents CASCADE | BIGINT FK | 否 | — | 分段随文档删除 |
| position | INT | INTEGER | 否 | — | 文档内序号，从 1 开始 |
| content | TEXT | TEXT | 否 | — | 分段内容 |
| word_count | INT | INTEGER | 否 | 0 | 字数 |
| token_count | INT | INTEGER | 否 | 0 | Token 数 |
| hit_count | INT | INTEGER | 否 | 0 | 检索命中次数 |

索引：`ix_segments_knowledge_base_id`、`ix_segments_document_position(document_id, position)`——后者直接匹配 `knowledge/repository.py:68,83` 的 `ORDER BY document_id, position`。

### 5.5 工具域（1 表）

#### tools

| 列 | MySQL | SQLite | 空 | 默认 | 说明 |
|---|---|---|---|---|---|
| id | BIGINT PK AI | INTEGER PK AUTOINCREMENT | 否 | 自增 | 主键 |
| name | VARCHAR(200) UNIQUE | VARCHAR(200) UNIQUE | 否 | — | 全局唯一；服务层亦查重（`tool/repository.py:15`） |
| description | TEXT | TEXT | 是 | NULL | 描述 |
| type | VARCHAR(50) | VARCHAR(50) | 否 | — | builtin / http_api / custom_function |
| status | VARCHAR(50) | VARCHAR(50) | 否 | 'disabled' | enabled / disabled / error（`tool/service.py:44,97,105`） |
| config | JSON | JSON | 是 | NULL | 按 type 异构：HttpApiConfig / CustomFunctionConfig |
| function_definition | JSON | JSON | 是 | NULL | OpenAI Function Calling 定义 |
| call_count_7d | INT | INTEGER | 否 | 0 | 近 7 天调用次数 |
| success_rate | DECIMAL(5,2) | NUMERIC(5,2) | 否 | 0 | 成功率 % |
| avg_latency | INT | INTEGER | 否 | 0 | 平均延迟 ms |
| created_by | VARCHAR(100) | VARCHAR(100) | 是 | NULL | 用户名 |

### 5.6 Agent 域（2 表）

#### agents

| 列 | MySQL | SQLite | 空 | 默认 | 说明 |
|---|---|---|---|---|---|
| id | BIGINT PK AI | INTEGER PK AUTOINCREMENT | 否 | 自增 | 主键 |
| name | VARCHAR(200) | VARCHAR(200) | 否 | — | Agent 名 |
| description | TEXT | TEXT | 是 | NULL | 描述 |
| type | VARCHAR(50) | VARCHAR(50) | 否 | — | conversation / tool / analysis / creative / workflow |
| status | VARCHAR(50) | VARCHAR(50) | 否 | 'draft' | active / inactive / error / draft（`agent/service.py:45,107,118,145`） |
| model_id | BIGINT FK→models **SET NULL** | BIGINT FK | 是 | NULL | 全库唯一非 CASCADE 外键 |
| config | JSON | JSON | 是 | NULL | 模型参数 / 系统提示词 / RAG / 工具 |
| success_rate | DECIMAL(5,2) | NUMERIC(5,2) | 否 | 0 | 成功率 % |
| call_count_7d | INT | INTEGER | 否 | 0 | 近 7 天调用次数 |
| version | VARCHAR(50) | VARCHAR(50) | 否 | 'v0.1' | 语义化版本字符串 |
| created_by | VARCHAR(100) | VARCHAR(100) | 是 | NULL | 用户名 |

#### agent_versions

列结构与 `prompt_versions` 同构（`agent_id` FK CASCADE、`version`、`config` 快照、`changelog`、`is_current`、`published_by`、`published_at`）。索引：`ix_agent_versions_agent_id`。

---

## 6. 外键与删除语义

| 外键 | 父表 → 子表 | ON DELETE | 设计理由 |
|---|---|---|---|
| user_roles.user_id | users → user_roles | CASCADE | 用户删除，其角色绑定失去意义 |
| user_roles.role_id | roles → user_roles | CASCADE | 角色删除，绑定随之消失（PRD §6.3：viewer 被删则新用户无角色） |
| role_permissions.role_id | roles → role_permissions | CASCADE | 角色删除即回收其全部授权 |
| role_permissions.permission_id | permissions → role_permissions | CASCADE | 权限点删除即从所有角色回收（PRD §8.5 旧编码清理正是依赖此语义） |
| models.provider_id | model_providers → models | CASCADE | 模型必须依附供应商存在 |
| agents.model_id | models → agents | **SET NULL** | Agent 是已发布的业务资产，不应因模型下架而被删除；置空后 Agent 进入"待重选模型"状态 |
| prompt_versions.prompt_id | prompts → prompt_versions | CASCADE | 快照依附 Prompt |
| documents.knowledge_base_id | knowledge_bases → documents | CASCADE | 文档依附知识库 |
| segments.knowledge_base_id | knowledge_bases → segments | CASCADE | 冗余直连也级联，避免删库时留下孤儿分段 |
| segments.document_id | documents → segments | CASCADE | 分段依附文档 |
| agent_versions.agent_id | agents → agent_versions | CASCADE | 快照依附 Agent |

**SQLite 注意事项**：SQLite 默认**不启用**外键约束，必须每个连接执行 `PRAGMA foreign_keys = ON;`。`script.sqlite.sql` 已内置该行，但 `src/infra/database.py` 目前未设置该 PRAGMA（§10.11，这是真实的功能性缺口，不只是脚本问题）。

---

## 7. 索引策略

索引不是照抄列名清单，而是对着代码里真实存在的查询建的。证据来自 `src/core/base_repository.py` 与 9 个 `repository.py`。

| 索引 | 支撑的查询模式 | 证据 |
|---|---|---|
| users.username UNIQUE（MySQL `ux_users_username` / SQLite `ix_users_username`） | 登录按用户名取用户 | `user/repository.py:15` |
| users.email UNIQUE（MySQL `ux_users_email` / SQLite `ix_users_email`） | 注册查重、按邮箱取用户 | `user/repository.py:20` |
| roles.code / permissions.code UNIQUE | 按 code 取角色/权限；权限实时判定链的入口 | `role/repository.py:14`、`permission/repository.py:17` |
| ix_user_roles_role_id | "某角色有哪些用户"：角色删除前统计、`PUT /users/{id}/roles` 校验 | `role/repository.py:21`（`id.in_(ids)`）、PRD §8.2 |
| ix_role_permissions_permission_id | "某权限被哪些角色持有"：删除权限点前检查 | PRD §8.5 旧编码清理 |
| ix_models_provider_id | JOIN 取供应商、按供应商列模型 | `model/model.py:23`（lazy=selectin） |
| models.model_id UNIQUE | 模型标识唯一性；按 model_id 搜索 | `model/repository.py:9` SEARCH_FIELDS 含 model_id |
| ix_prompt_versions_prompt_id | 版本列表按 prompt 过滤 | `prompt/repository.py:40` |
| ix_documents_knowledge_base_id | 文档列表按知识库过滤 | `knowledge/repository.py:41` |
| ix_segments_knowledge_base_id | 按库直查分段、按库统计命中 | `knowledge/repository.py:76` |
| ix_segments_document_position | `ORDER BY document_id, position` | `knowledge/repository.py:68,83` |
| ix_agents_model_id | JOIN 取模型；按模型反查 Agent | `agent/model.py:24` |
| ix_agent_versions_agent_id | 版本列表按 agent 过滤 | `agent/repository.py:39` |
| tools.name UNIQUE | 工具名唯一 + 按名查重 | `tool/repository.py:15` |

> users 的两个索引在两份脚本里名字不同，这是刻意的：ORM 对 `unique=True, index=True` 的列生成的是**命名 UNIQUE INDEX**（`ix_users_username`、`ix_users_email`），SQLite 脚本照抄该名字以便 `compare_metadata` 归零；MySQL 脚本按 MySQL 惯例把唯一性写成表内 `UNIQUE KEY`，MySQL 会自动为唯一列建索引，因此不需要额外 KEY。

**刻意不建的索引**（依据 skill db-schema 的 "When NOT to Index"）：

- `is_active`、`is_superuser`、`is_default`、`is_current` 这类低基数布尔列——选择性太差，优化器更倾向全表扫，且当前表行数远低于值得建索引的量级；
- 各 `status` 列：虽有 `agent/repository.py:15`、`tool/repository.py:21` 按状态过滤，但本平台数据量为演示级（Agent 4 行、工具 4 行）。**数据量上到万级时**应补 `ix_agents_status`、`ix_tools_status`、`ix_documents_status`，这是 §10.12 的容量路线项；
- `created_at`：分页统一按 `id ASC` 排序（`base_repository.py:90`），不按时间排序，因此不给时间列建索引。

**通配权限的索引问题**：鉴权时 `agent:*` 是否满足 `agent:create` 由应用层 `permission_satisfies` 判定（`docs/design/plans/rbac-core-plan.md` Task 1），**不在 SQL 里做 LIKE 匹配**，因此 `permissions.code` 不需要为通配匹配额外建索引——判定走的是"取到用户全部权限集合后在内存比对"。

---

## 8. 双方言差异与映射表

这是本文最需要长期维护的一节：任何 DDL 改动都要同时回答"两边怎么写"。

### 8.1 类型映射

| 语义 | SQLAlchemy | MySQL 8.4 | SQLite | 说明 |
|---|---|---|---|---|
| 主键 | `BigInteger().with_variant(Integer, "sqlite")` | BIGINT AUTO_INCREMENT | INTEGER PRIMARY KEY AUTOINCREMENT | SQLite 只有 `INTEGER PRIMARY KEY` 才自增，这是 `base_model.py:26-28` 已处理的关键点 |
| 外键列 | `BigInteger` | BIGINT | BIGINT | SQLite 接受 `BIGINT` 类型名并归入 INTEGER 亲和性；脚本用它以保持与 ORM 反射结果一致（§9.1） |
| 布尔 | `Boolean` | TINYINT(1) | BOOLEAN | SQLite 以 0/1 存储 |
| 短文本 | `String(n)` | VARCHAR(n) | VARCHAR(n) | — |
| 长文本 | `Text` | TEXT | TEXT | MySQL TEXT 上限 64KB；Prompt 正文与分段内容在此范围内。若单文档分段可能超 64KB，改 LONGTEXT（§10.13） |
| 金额/比率 | `Numeric(p,s)` | DECIMAL(p,s) | NUMERIC(p,s) | ⚠ SQLite 对 Decimal 非原生支持，SQLAlchemy 会转 float 存取（§10.14） |
| 浮点阈值 | `Float` | FLOAT | FLOAT | — |
| JSON | `JSON` | JSON（原生，5.7+） | TEXT（应用层序列化） | ⚠ SQLite 无法在 SQL 里查询 JSON 内部字段；MySQL 可用 `JSON_EXTRACT`/函数索引（§10.15） |
| 时间 | `DateTime` | DATETIME | DATETIME | MySQL 建议确认 `time_zone`；SQLite 存文本，`CURRENT_TIMESTAMP` 为 UTC，MySQL 为会话时区——见 §10.16 |

### 8.2 语法差异

| 能力 | MySQL 写法 | SQLite 写法 |
|---|---|---|
| 自增主键 | `BIGINT NOT NULL AUTO_INCREMENT` | `INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT` |
| 建库 | `CREATE DATABASE IF NOT EXISTS chenguang ... USE chenguang` | 无库概念，由连接的文件决定 |
| 引擎与字符集 | `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci` | 不适用 |
| updated_at 自动更新 | `DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | 13 个 `AFTER UPDATE` 触发器（§8.4） |
| 唯一约束 | `UNIQUE KEY ux_xxx (col)` | 表级 `UNIQUE (col)` |
| 注释 | 表 `COMMENT=`、列 `COMMENT '...'` | 行尾 `--` 注释（SQLite 不支持列注释元数据） |
| 外键开关 | 默认开启 | 需 `PRAGMA foreign_keys = ON;` |
| 清理既有表 | `DROP TABLE IF EXISTS` + `SET FOREIGN_KEY_CHECKS 0/1` | `DROP TABLE IF EXISTS`（按依赖逆序即可） |
| 标识符引用 | 反引号 `` `name` `` | 不用引号（避免与 SQLite 双引号语义混用） |

### 8.3 种子脚本的双方言处理

`init_data.sql` 只用两个引擎都支持的语法子集：

- 只用 `INSERT INTO t (cols) VALUES ...`、`INSERT ... SELECT`、`DELETE FROM t`、`JOIN`；
- **不用** `REPLACE INTO`（MySQL 专属）、`INSERT OR IGNORE`（SQLite 专属）、`ON DUPLICATE KEY UPDATE`（MySQL 专属）、`ON CONFLICT`（SQLite 专属）——因此它不适合作为幂等脚本重复运行在已有数据的库上，脚本头部已写明；
- **不用** `NOW()`（MySQL）/ `datetime('now')`（SQLite）：时间戳写为字面量 `'2026-12-02 10:00:00'`，两库都能解析；
- **不用** 前缀索引、AUTO_INCREMENT 起点设置；
- 字符串里的换行使用**真实换行**，不用 `\n` 转义：MySQL 会把 `'\n'` 解释为换行而 SQLite 不会，真实换行在两边结果一致。这是种子脚本里最容易踩的坑，脚本注释已固化该规则；
- JSON 值写成标准 JSON 字面量字符串，SQLite 存文本、MySQL 解析为 JSON，两边读出内容相同；
- 角色-权限、用户-角色绑定用 `INSERT ... SELECT ... JOIN`（按 code/username 定位 id），避免硬编码 id 对应关系，即使权限表 id 顺序变化也不会绑错。

### 8.4 SQLite 的 updated_at 触发器

`script.sqlite.sql` 为 13 张含 `updated_at` 的表各建一个触发器，例如：

```sql
CREATE TRIGGER trg_users_updated_at AFTER UPDATE ON users FOR EACH ROW
BEGIN UPDATE users SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;
```

实测确认生效：更新 `tools` 后 `created_at` 不变、`updated_at` 前进。`recursive_triggers` 默认关闭，触发器内部的 UPDATE 不会递归触发自身；SQLite 亦无 MySQL 的 `TRIGGER` 与 `ON UPDATE` 冲突问题。若未来 SQLite 版本升级导致 `recursive_triggers` 被开启，需要改成 `WHEN OLD.updated_at = NEW.updated_at` 形式（记入 §10.17）。

---

## 9. 与 ORM / Alembic 的一致性

本平台真正生效的结构来自 `Base.metadata`，脚本只是它的另一份表达。本节记录**实测**结论。

### 9.1 实测方法

用 `alembic.autogenerate.compare_metadata` 把 `Base.metadata` 分别与两个库对比：

| 对比对象 | 差异条数 | 结论 |
|---|---|---|
| 现有开发库 `chenguang.db`（`bootstrap_db.py` + `init_data.py` 建出） | **0** | 现有库与 ORM 完全一致；也反证 `roles.is_builtin` 目前**确实不存在**于开发库 |
| 由 `script.sqlite.sql` 新建的库 | **10** | 全部为脚本相对 ORM 的**有意超集**：9 个 ORM 未声明的索引 + `roles.is_builtin` 列；无缺失列、无类型不一致、无缺失约束 |

那 9 个"ORM 未声明的索引"是：`ix_user_roles_role_id`、`ix_role_permissions_permission_id`、`ix_models_provider_id`、`ix_prompt_versions_prompt_id`、`ix_documents_knowledge_base_id`、`ix_segments_knowledge_base_id`、`ix_segments_document_position`、`ix_agents_model_id`、`ix_agent_versions_agent_id`。

它们的来源是 §7 的索引策略（SQLAlchemy **不会**自动为外键列建索引，MySQL 会，SQLite 不会）。也就是说脚本比 ORM 更安全，而 ORM 侧是待补齐的一方。

> 对齐过程说明：脚本初版与 ORM 比对得到 33 条差异（外键列写成 INTEGER 而 ORM 是 BIGINT、唯一性写成独立 UNIQUE INDEX 而 ORM 生成表级 UNIQUE 约束、索引名 `ux_/ix_` 不一致）。逐一改为与 SQLAlchemy 生成规则相同后降到 10 条。**后续修改脚本请沿用这套命名与写法**，否则一致性检查会重新出现噪声。

### 9.2 roles.is_builtin：脚本领先于 ORM

PRD §8.3-1 要求新增 `roles.is_builtin`，`docs/design/plans/rbac-core-plan.md` 已把它列为待做迁移，但当前 `src/modules/role/model.py` 尚未添加该列，开发库也不存在（§9.1 实测差异为 0 即可证）。

因此本文的脚本把 `is_builtin` 写进了两份 DDL 与种子数据，形成"脚本领先于 ORM"的状态。这带来一个必须说清的操作性后果：

- 用 `script.sqlite.sql` 建的新库 → 有 `is_builtin`，`init_data.sql` 可正常灌入内置标记；
- 用现有 `bootstrap_db.py`/`init_data.py` 流程的库 → **没有** `is_builtin`，此时若直接跑 `init_data.sql` 会因"未知列"失败。

**建议的执行顺序**（择一）：

1. **推荐**：先按 rbac-core-plan 给 `Role` 加 `is_builtin` 并生成 Alembic 迁移（ORM 与库同步），此后脚本与 ORM 归一；
2. 若只想先要一份可跑的库：用 `script.sqlite.sql` 建新库，同时把 ORM 补列排进下一个迭代，勿混用两套初始化路径。

### 9.3 一致性维持规则（写给后续改动的人）

1. 结构变更的**唯一入口**是 `src/modules/*/model.py`；
2. `alembic revision --autogenerate -m "..."` 生成迁移，`alembic upgrade head` 应用；
3. 迁移合入后，**同步回写** `script.sql` 与 `script.sqlite.sql`（新库必须能靠脚本一步建出与老库相同的结构，否则新成员/新环境会漂）；
4. 用一个只读脚本做校验：分别对"开发库"和"脚本新建的临时库"跑 `compare_metadata`，前者差异应为 0，后者差异应只有 §9.1 列出的有意超集；
5. 索引与约束命名沿用 §3 与 §9.1 的规则；新增索引优先补进 ORM（`index=True`），让三个来源自然收敛。

---

## 10. 已知风险与技术债

按"影响 × 修复成本"排序，每条给出建议动作。**这些都不阻塞本版，但会影响上线质量。**

| # | 问题 | 影响 | 建议 |
|---|---|---|---|
| 10.1 | `created_by` / `uploaded_by` / `published_by` 存用户名而非 user_id | 用户改名后历史记录指向错误的名字；无法按用户统计操作量；无法用外键阻止悬空引用 | 保持现状到 RBAC 版收尾，之后统一改为 `<field>_id BIGINT REFERENCES users(id) ON DELETE SET NULL` 并回填；改名操作应禁止或同步更新 |
| 10.2 | `segments.knowledge_base_id` 是冗余列，与 `document_id` 的父库可能不一致 | 若应用写入时两个键取自不同来源，会出现"分段属于 A 库但挂在 B 库文档下"的脏数据，按库检索会捞到错内容 | 应用层保证两键同源（现状已如此）；MySQL 上线后可加触发器校验，或改为只保留 `document_id` 并靠 JOIN 查询 |
| 10.3 | Agent 与 Tool 的关联只存在于 `agents.config` JSON 内 | 无法回答"这个工具被哪些 Agent 使用"，删除工具不会阻止，工具被删后 Agent 配置里残留失效引用 | 需要 `agent_tools(agent_id, tool_id)` 关联表，在工具编排功能落地时一并做 |
| 10.4 | 自增 id 直接暴露在 REST 路径 | 可枚举资源、可猜测他人资源 ID。配合 RBAC 后风险下降，但数据级权限上线时会成为主要攻击面 | 数据级权限版（PRD V4）引入对外 `public_id`（UUID v7），内部 id 仅作 FK，分两步走（skill db-schema 的 ADD→MIGRATE→REMOVE 模式） |
| 10.5 | `model_providers.api_key` 明文存储（列注释已声明应加密） | 库被读走即所有供应商凭据泄露；演示数据用的是假 key 所以暂时看不出问题 | 上线前必须处理：应用层用 KMS/环境密钥加密后入库，或把密钥移到环境变量、库里只存引用 |
| 10.6 | `model_providers.name`、`prompts.name` 无 UNIQUE（只有服务层查重） | 并发创建可产生同名记录；服务层查重重叠时仍会插入 | 与 ORM 一起补 UNIQUE（`model_providers.name` 可考虑只对 `name+type` 组合唯一） |
| 10.7 | `models.capabilities` 是逗号分隔字符串 | 违反 1NF，无法用 SQL 按能力筛选（"支持 vision 的模型"只能 LIKE，且会误匹配） | 模型数量小时可容忍；需要按能力检索时改为 `model_capabilities` 关联表或 JSON + MySQL 多值索引 |
| 10.8 | `models.is_default` 全局唯一只由服务层保证 | 并发设默认或手工改库可出现两个默认模型，Agent 选默认模型时行为不确定 | MySQL：`CREATE UNIQUE INDEX ux_models_single_default ON models((CASE WHEN is_default THEN 1 ELSE NULL END));`（生成列方案更稳）；SQLite：`CREATE UNIQUE INDEX ... WHERE is_default = 1` |
| 10.9 | `knowledge_bases.document_count/segment_count`、`documents.segment_count` 是应用维护的统计列 | 上传/删除失败重试时计数与明细不一致，界面显示错误数量 | 改为视图或按需 `COUNT(*)`；若为性能保留缓存列，则在上传/删除路径用事务同时更新，并加定期对账任务 |
| 10.10 | `documents.file_size` 是展示字符串（"4.2 KB"） | 无法按大小排序/限制/统计；单位不统一 | 新增 `file_bytes BIGINT` 承载真实值，保留原列做展示或前端格式化 |
| 10.11 | `src/infra/database.py` 未设置 `PRAGMA foreign_keys = ON` | **SQLite 下所有外键约束与 ON DELETE CASCADE 实际不生效**：删知识库不会自动删文档/分段，删权限行会留下 `role_permissions` 悬空绑定行。PRD §8.5 的旧权限清理、以及 `docs/design/plans/seed-data-plan.md` Review Focus 2 担心的正是这个 | 在 engine 创建处加 `connect_args`/`event.listens_for(engine.sync_engine, "connect")` 执行该 PRAGMA；加一条测试断言级联真的发生 |
| 10.12 | status 类列无索引 | 演示数据量下无感；Agent/文档/对话到万级后按状态过滤会全表扫 | 容量增长后补 `ix_agents_status`、`ix_documents_status`、`ix_tools_status`，并按 §7 的复合索引原则组合 `(status, id)` |
| 10.13 | MySQL 的 `TEXT` 上限 64KB | 单个分段或超长 Prompt 超限会被截断或报错 | 确认分段策略上限后决定；必要时把 `segments.content`、`prompts.content` 升为 `LONGTEXT` |
| 10.14 | SQLite 对 `Numeric` 非原生（转 float 存取） | 价格、成功率在 SQLite 下可能有微小浮点误差；MySQL 下是精确 DECIMAL | 金额计算与对账务必在 MySQL 上做；测试断言避免比较浮点尾数 |
| 10.15 | SQLite 的 JSON 列只是文本 | 无法用 SQL 查 `agents.config` 内部字段（例如"哪些 Agent 开了 RAG"），这类需求只能在 Python 里过滤 | 复杂配置检索需求出现时，把可查询字段提为独立列（如 `agents.rag_enabled BOOLEAN`），MySQL 侧也可用函数索引过渡 |
| 10.16 | 两库 `CURRENT_TIMESTAMP` 时区语义不同（SQLite 为 UTC，MySQL 为会话时区） | 迁移后同一行的 `created_at` 显示相差一个时区；跨库对账时时间戳不可直接比较 | 统一存 UTC：MySQL 连接设 `time_zone='+00:00'`，前端展示时再转本地时区 |
| 10.17 | SQLite 触发器依赖 `recursive_triggers=OFF`（默认） | 若被开启，触发器内 UPDATE 递归，可能死循环或报 depth 超限 | 加 `WHEN OLD.updated_at IS NOT NEW.updated_at` 守卫，或改由应用层写 `updated_at` |
| 10.18 | 仓库里已存在一份旧的 MySQL 数据目录（`docker/docker/mysql/data/chenguang/` 有 15 张 InnoDB 表） | `script.sql` 会 DROP 这些表。它不是空库，直接执行会丢数据 | 上线切换前先备份（`mysqldump`），再决定是否用脚本重建还是走 Alembic 增量迁移 |

---

## 11. 实测结果（本文档不是纸面设计）

在临时 SQLite 库中依次执行 `script.sqlite.sql` → `init_data.sql`，结果如下（全部为实际执行输出）。

### 11.1 结构与数据

| 表 | 行数 | 期望 |
|---|---|---|
| users | 3 | 3 ✅ |
| roles | 3 | 3（均 is_builtin=1）✅ |
| permissions | 60 | 51 显式 + 9 通配 ✅（分别计数为 51 / 9） |
| role_permissions | 24 | admin 9 / operator 6 / viewer 9 ✅ |
| user_roles | 3 | 3 ✅ |
| model_providers | 5 | 5 ✅ |
| models | 10 | 10 ✅ |
| prompts / prompt_versions | 4 / 4 | ✅ |
| knowledge_bases / documents / segments | 3 / 4 / 8 | ✅ |
| tools | 4 | 4 ✅ |
| agents / agent_versions | 4 / 4 | ✅ |

- `PRAGMA integrity_check` → `ok`；`PRAGMA foreign_key_check` → 无违规行。
- viewer 角色绑定中含通配权限的行数 = **0**（守住 PRD §7.4 与 seed-data-plan Review Focus 5：viewer 必须是 9 个显式 read，否则只读角色会获得写权限）。

### 11.2 行为验证

| 验证项 | 操作 | 结果 |
|---|---|---|
| bcrypt 哈希可用 | 用 `bcrypt.checkpw(b'123456', hash)` 校验 admin / operator / viewer 三行 | 三个都 `True` ✅ |
| 外键 CASCADE | `DELETE FROM knowledge_bases WHERE id=1` | 该库的 2 条文档、4 条分段全部消失（计数 4→0）✅ |
| 外键 SET NULL | `DELETE FROM models WHERE id=1` | `agents.id=1` 的 `model_id` 变为 `NULL`，Agent 行保留 ✅ |
| updated_at 触发器 | `UPDATE tools SET description='触发器测试' WHERE id=3` | `created_at` 不变、`updated_at` 前进 ✅ |
| 与 ORM 结构比对 | `compare_metadata` | 10 条差异，全部为有意超集（§9.1）✅ |

### 11.3 未能在本机完成的部分（如实说明）

- **MySQL 脚本未实测执行**。本机 `docker` 守护进程未运行；本地另有 MySQL 5.7 客户端但 root 密码不可用，而 `script.sql` 依赖 MySQL 8.4（`JSON` 列类型）。因此 `script.sql` 目前是**按 MySQL 8.4 语法与本项目 ORM 逐列撰写并人工核对**的产物，没有跑通验证。可用以下命令自行验证：

```bash
docker compose -f docker/docker-compose.yaml up -d mysql      # 起 mysql:8.4
# 把脚本挂进容器初始化目录（注意 §10.18：该目录已有一份旧库数据，先备份）
docker cp docs/design/db/script.sql  mysql-8.4:/docker-entrypoint-initdb.d/01-script.sql
docker cp docs/design/db/init_data.sql mysql-8.4:/docker-entrypoint-initdb.d/02-init_data.sql
docker compose -f docker/docker-compose.yaml restart mysql     # 首次初始化时自动执行
# 或手动：mysql -u root -p < docs/design/db/script.sql
```

- 注意 `docker/docker-compose.yaml` 里卷路径写作 `./docker/mysql/...`，而 compose 文件位于 `docker/` 下，实际数据落在 `docker/docker/mysql/...`（§10.18 的旧数据即在此）。若依赖 init 目录挂载，需要把 compose 里的相对路径改为 `./mysql/init`，或从仓库根目录执行 compose。这一点在实测 MySQL 之前应先修正。

### 11.4 人工核对 SQL（交付后可随时复查）

```sql
SELECT COUNT(*) FROM permissions;                              -- 60
SELECT COUNT(*) FROM permissions WHERE code LIKE '%:*';        -- 9
SELECT code, is_builtin FROM roles ORDER BY id;                 -- admin/operator/viewer，均 1
SELECT r.code, COUNT(*) AS perms
  FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
 GROUP BY r.code;                                               -- admin 9 / operator 6 / viewer 9
SELECT COUNT(*) FROM role_permissions rp
  JOIN roles r ON r.id = rp.role_id
  JOIN permissions p ON p.id = rp.permission_id
 WHERE r.code = 'viewer' AND p.code LIKE '%:*';                 -- 0（viewer 不得含通配）
SELECT username, is_superuser FROM users ORDER BY id;           -- admin 1 / operator 0 / viewer 0
```

---

## 12. 使用方式

### 12.1 全新 SQLite 库（MVP / 本地开发）

```bash
sqlite3 chenguang.db < docs/design/db/script.sqlite.sql
sqlite3 chenguang.db < docs/design/db/init_data.sql
```

无 `sqlite3` 命令行时：

```bash
.venv/Scripts/python.exe -c "import sqlite3,pathlib;c=sqlite3.connect('chenguang.db');c.execute('PRAGMA foreign_keys=ON');c.executescript(pathlib.Path('docs/design/db/script.sqlite.sql').read_text('utf-8'));c.executescript(pathlib.Path('docs/design/db/init_data.sql').read_text('utf-8'));c.commit()"
```

⚠ 现有 `chenguang.db` 已有数据（用户 3、模型 10、Agent 4 等）。脚本会 DROP 重建，请勿直接对既有库执行；既有库请继续用 `bootstrap_db.py` + `alembic upgrade head` + `python init_data.py`。

### 12.2 全新 MySQL 库（上线 / 联调）

```bash
mysql -u root -p < docs/design/db/script.sql
mysql -u root -p chenguang < docs/design/db/init_data.sql
```

上线时把 `src/core/config.py:DATABASE_URL` 从硬编码 SQLite 改回由 `.env` 的 `DB_*` 拼接：
`mysql+asyncmy://{user}:{password}@{host}:{port}/{db}?charset=utf8mb4`
（该分支代码在 PRD §4.7 已描述，当前被硬编码覆盖，见 §13 步骤 2）。

### 12.3 既有库的权限目录换血

不要用 `init_data.sql`。用 `python init_data.py`（幂等 upsert），它按 PRD §8.5 只删除 12 个已知旧权限编码及其 `role_permissions` 绑定，保留管理员自建权限与全部业务演示数据。计划细节见 `docs/design/plans/seed-data-plan.md`。

---

## 13. MySQL 上线切换方案

按"加 → 迁数据 → 删旧"的可回退步骤执行，不在一次变更里做破坏性动作。

1. **备份**：`mysqldump` 现有 MySQL 库（含 §10.18 的旧目录数据）与 `chenguang.db` 各一份。
2. **让配置可切换**：把 `config.py:DATABASE_URL` 从硬编码 SQLite 改为读环境变量，SQLite 仅作为 `APP_ENV=dev` 的默认值，使本地/测试/生产三套环境用同一份代码。
3. **校对迁移链**：现有 12 个 Alembic 版本中 `970adb756ea9` 与 `aaef35a014e7` 都叫"创建models表"，存在分叉嫌疑。上线前用 `alembic heads`（当前单一 head `d858feccac09`）与 `alembic branches` 确认无多 head，如有则先 merge。
4. **MySQL 侧结构核对**：在 MySQL 上跑 `alembic upgrade head`，再与 `script.sql` 逐表 diff（`SHOW CREATE TABLE`），确认脚本与迁移产物一致。
5. **数据迁移**：SQLite → MySQL 用一次性脚本按表导出导入，注意 ①自增序列重置（`ALTER TABLE ... AUTO_INCREMENT = N`）②`created_at` 时区（§10.16）③`api_key` 在迁移过程中完成加密改造（§10.5）。
6. **索引补齐**：MySQL 上按 §7 建脚本声明的索引，并把它们补进 ORM（§9.1 的 10 条差异归零）。
7. **回滚预案**：保留 SQLite 只读副本至少一个发布周期；出问题即把 `DATABASE_URL` 指回 SQLite。

---

## 14. 后续版本演进建议（对应 PRD §16）

| 方向 | 数据库侧要做什么 |
|---|---|
| 数据级权限 | 业务表加 `owner_id BIGINT REFERENCES users(id)`（或 `created_by_id` 改造承接）；查询层统一注入所有权过滤；权限编码沿用现有目录，不需新增列 |
| 多租户 / 组织架构 | 每张业务表加 `tenant_id`（或 `org_id`）并置于所有复合索引首位 |
| 审计日志模块 | 采用独立 `audit_log(table_name, record_id, action, old_data JSON, new_data JSON, changed_by, changed_at)` + `(table_name, record_id)` 与 `changed_at DESC` 索引；比在每表加 created_by/updated_by 更可查 |
| 对话日志 / 数据统计 | 新表按现有编码规范接入 RBAC（`conversation:read`、`analytics:read`）；`conversation` 建议按 `created_at` 做范围分区（月粒度），并只保留 2–3 个索引（写多读少） |
| 向量检索 | 分段向量不塞进 `segments`。SQLite 用 sqlite-vec / faiss 侧车，MySQL 侧考虑迁移 PostgreSQL + pgvector（`knowledge/service.py:280` 已注明"生产环境应替换为 pgvector"）——这是一个真实的选型分叉点，建议在数据量超过 10 万分段时决策 |
| 软删除 | 若需要可恢复删除，加 `deleted_at DATETIME` + 查询层过滤 + 部分索引；不要继续只依赖 CASCADE 硬删 |

---

## 15. 交付物清单

| 文件 | 内容 |
|---|---|
| `docs/design/db/script.sql` | MySQL 8.4 建库建表脚本：15 表，含索引、外键、表/列注释，幂等（先逆序 DROP） |
| `docs/design/db/script.sqlite.sql` | SQLite 建表脚本：15 表 + 13 个 `updated_at` 触发器 + `PRAGMA foreign_keys` |
| `docs/design/db/init_data.sql` | 种子数据：权限 60 / 内置角色 3 / 角色权限绑定 24 / 演示账号 3 / 用户角色绑定 3 / 业务演示数据 46 行 |
| `docs/design/db/DATABASE_DESIGN.md` | 本文档 |

**核对提醒**：本次校验在仓库内建了一个临时库目录 `.tmp_dbtest/`（含 `cg_test.db`）。它不在 `.gitignore` 中，提交前请删除，不要入库。
