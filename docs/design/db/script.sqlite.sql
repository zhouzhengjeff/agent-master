-- =============================================================================
-- 辰光Agent平台 — 建库建表脚本（SQLite / 当前 MVP 方言）
-- -----------------------------------------------------------------------------
-- 文件      : docs/design/db/script.sqlite.sql
-- 版本      : 1.0（2026-12-02）
-- 数据库    : ./chenguang.db（由 src/core/config.py:DATABASE_URL 指定）
-- 配套文档  : docs/design/db/DATABASE_DESIGN.md
-- 配套脚本  : script.sql（MySQL 生产方言，目标结构）、init_data.sql（种子数据）
-- -----------------------------------------------------------------------------
-- 用法（任选其一）：
--   sqlite3 chenguang.db < docs/design/db/script.sqlite.sql
--   sqlite3 chenguang.db < docs/design/db/init_data.sql
-- Python 侧：
--   .venv/Scripts/python.exe -c "import sqlite3,pathlib; c=sqlite3.connect('chenguang.db');\
--   c.executescript(pathlib.Path('docs/design/db/script.sqlite.sql').read_text('utf-8'))"
--
-- 与现有开发库的关系：
--   当前 chenguang.db 已由 bootstrap_db.py / init_data.py（ORM create_all）建立，
--   本脚本描述的结构与其等价（列顺序不同不影响使用）。已有库请勿直接执行本脚本，
--   结构变更请走 `alembic revision --autogenerate` + `alembic upgrade head`。
--
-- 幂等性：可重复执行（先逆序 DROP 再建表），重复执行会清空已有数据。
--
-- ⚠ 关键前提：SQLite 默认不启用外键约束，必须在每个连接上执行
--   PRAGMA foreign_keys = ON;  否则 ON DELETE CASCADE 不生效。
--   本项目 src/infra/database.py 未显式打开该 PRAGMA，详见设计文档 §8-2。
-- =============================================================================

-- $方言$ sqlite

PRAGMA foreign_keys = ON;

-- -----------------------------------------------------------------------------
-- 1. 清理（依赖逆序）
-- -----------------------------------------------------------------------------
DROP TABLE IF EXISTS agent_versions;
DROP TABLE IF EXISTS agents;
DROP TABLE IF EXISTS tools;
DROP TABLE IF EXISTS segments;
DROP TABLE IF EXISTS documents;
DROP TABLE IF EXISTS knowledge_bases;
DROP TABLE IF EXISTS prompt_versions;
DROP TABLE IF EXISTS prompts;
DROP TABLE IF EXISTS models;
DROP TABLE IF EXISTS model_providers;
DROP TABLE IF EXISTS role_permissions;
DROP TABLE IF EXISTS permissions;
DROP TABLE IF EXISTS user_roles;
DROP TABLE IF EXISTS roles;
DROP TABLE IF EXISTS users;

-- -----------------------------------------------------------------------------
-- 2. RBAC 域（用户 / 角色 / 权限）
-- -----------------------------------------------------------------------------

-- 用户表
CREATE TABLE users (
    id              INTEGER      NOT NULL PRIMARY KEY AUTOINCREMENT,     -- 主键（SQLite 自增必须为 INTEGER）
    username        VARCHAR(50)  NOT NULL,                               -- 用户名（登录名）
    email           VARCHAR(100) NOT NULL,                               -- 邮箱
    hashed_password VARCHAR(255) NOT NULL,                               -- 密码哈希（bcrypt）
    is_active       BOOLEAN      NOT NULL DEFAULT 1,                     -- 是否启用
    is_superuser    BOOLEAN      NOT NULL DEFAULT 0,                     -- 是否超级管理员（R1 旁路权限矩阵）
    last_login      DATETIME     NULL,                                   -- 最后登录时间
    created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,     -- 创建时间
    updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP      -- 更新时间（由触发器维护）
);
-- 索引名与 ORM（unique=True + index=True）生成的名字保持一致，便于 Alembic 比对
CREATE UNIQUE INDEX ix_users_username ON users (username);
CREATE UNIQUE INDEX ix_users_email ON users (email);

-- 角色表（is_builtin 为 RBAC 新增列，尚未进入 ORM/Alembic，见设计文档 §6/§10）
CREATE TABLE roles (
    id          INTEGER      NOT NULL PRIMARY KEY AUTOINCREMENT,
    code        VARCHAR(100) NOT NULL,                                   -- 角色编码：admin/operator/viewer/自定义
    name        VARCHAR(100) NOT NULL,                                   -- 角色名称
    description VARCHAR(200) NULL,                                       -- 角色描述
    is_builtin  BOOLEAN      NOT NULL DEFAULT 0,                         -- 是否系统内置角色（触发 R2 保护）
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (code)
);

-- 权限点表（60 条目录：51 显式 + 9 通配，PRD §7.2）
CREATE TABLE permissions (
    id          INTEGER      NOT NULL PRIMARY KEY AUTOINCREMENT,
    code        VARCHAR(100) NOT NULL,                                   -- 权限编码：<module>:<action> 或 <module>:*
    name        VARCHAR(100) NOT NULL,                                   -- 权限名称
    description VARCHAR(200) NULL,                                       -- 权限描述
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (code)
);

-- 用户-角色关联表（复合主键天然防重复绑定）
CREATE TABLE user_roles (
    user_id BIGINT NOT NULL,                                            -- 用户ID
    role_id BIGINT NOT NULL,                                            -- 角色ID
    PRIMARY KEY (user_id, role_id),
    CONSTRAINT fk_user_roles_user_id FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_user_roles_role_id FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE
);
CREATE INDEX ix_user_roles_role_id ON user_roles (role_id);

-- 角色-权限关联表
CREATE TABLE role_permissions (
    role_id       BIGINT NOT NULL,                                      -- 角色ID
    permission_id BIGINT NOT NULL,                                      -- 权限ID
    PRIMARY KEY (role_id, permission_id),
    CONSTRAINT fk_role_permissions_role_id FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
    CONSTRAINT fk_role_permissions_permission_id FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE
);
CREATE INDEX ix_role_permissions_permission_id ON role_permissions (permission_id);

-- -----------------------------------------------------------------------------
-- 3. 模型域（供应商 / 模型）
-- -----------------------------------------------------------------------------

-- 模型供应商表
CREATE TABLE model_providers (
    id          INTEGER      NOT NULL PRIMARY KEY AUTOINCREMENT,
    name        VARCHAR(100) NOT NULL,                                   -- 供应商名称
    type        VARCHAR(50)  NOT NULL,                                   -- openai/anthropic/aliyun/azure/local/custom
    status      VARCHAR(50)  NOT NULL DEFAULT 'disconnected',            -- connected/disconnected/error
    endpoint    VARCHAR(500) NOT NULL,                                   -- API 端点地址
    api_key     TEXT         NULL,                                       -- API 密钥（应加密存储）
    description VARCHAR(500) NULL,                                       -- 供应商描述
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 大语言模型表
CREATE TABLE models (
    id             INTEGER      NOT NULL PRIMARY KEY AUTOINCREMENT,
    name           VARCHAR(100) NOT NULL,                                -- 模型显示名称
    model_id       VARCHAR(100) NOT NULL,                                -- 模型标识符（供应商侧 ID），如 gpt-4o
    provider_id    BIGINT       NOT NULL,                                -- 所属供应商ID
    capabilities   VARCHAR(500) NULL,                                    -- 能力标签，逗号分隔
    context_length INTEGER      NOT NULL DEFAULT 4096,                   -- 上下文窗口（tokens）
    status         VARCHAR(50)  NOT NULL DEFAULT 'available',            -- available/unavailable/rate_limited
    input_price    NUMERIC(10, 6) NOT NULL DEFAULT 0,                    -- 输入价格（每 1K tokens）
    output_price   NUMERIC(10, 6) NOT NULL DEFAULT 0,                    -- 输出价格（每 1K tokens）
    currency       VARCHAR(10)  NOT NULL DEFAULT 'USD',                  -- 货币单位
    is_default     BOOLEAN      NOT NULL DEFAULT 0,                      -- 是否为默认模型
    description    TEXT         NULL,                                    -- 模型描述
    created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_models_provider_id FOREIGN KEY (provider_id) REFERENCES model_providers (id) ON DELETE CASCADE,
    UNIQUE (model_id)
);
CREATE INDEX ix_models_provider_id ON models (provider_id);

-- -----------------------------------------------------------------------------
-- 4. Prompt 域
-- -----------------------------------------------------------------------------

-- Prompt 模板表
CREATE TABLE prompts (
    id          INTEGER      NOT NULL PRIMARY KEY AUTOINCREMENT,
    name        VARCHAR(200) NOT NULL,                                   -- Prompt 名称
    description VARCHAR(500) NULL,                                       -- 描述
    category    VARCHAR(50)  NOT NULL DEFAULT 'general',                 -- 分类
    tags        JSON         NULL,                                       -- 标签列表（JSON 数组）
    content     TEXT         NOT NULL,                                   -- Prompt 正文
    variables   JSON         NULL,                                       -- 变量定义（JSON 数组）
    version     VARCHAR(50)  NOT NULL DEFAULT 'v0.1',                    -- 当前版本号
    status      VARCHAR(50)  NOT NULL DEFAULT 'draft',                   -- draft/published
    created_by  VARCHAR(100) NULL,                                       -- 创建者（用户名，非外键）
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Prompt 版本快照表
CREATE TABLE prompt_versions (
    id           INTEGER      NOT NULL PRIMARY KEY AUTOINCREMENT,
    prompt_id    BIGINT       NOT NULL,                                  -- 所属 Prompt ID
    version      VARCHAR(50)  NOT NULL,                                  -- 版本号
    content      TEXT         NOT NULL,                                  -- 该版本内容快照
    changelog    VARCHAR(500) NULL,                                      -- 变更说明
    is_current   BOOLEAN      NOT NULL DEFAULT 0,                        -- 是否为当前版本
    published_by VARCHAR(100) NULL,                                      -- 发布者（用户名）
    published_at DATETIME     NULL,                                      -- 发布时间
    created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_prompt_versions_prompt_id FOREIGN KEY (prompt_id) REFERENCES prompts (id) ON DELETE CASCADE
);
CREATE INDEX ix_prompt_versions_prompt_id ON prompt_versions (prompt_id);

-- -----------------------------------------------------------------------------
-- 5. 知识库域（知识库 / 文档 / 分段）
-- -----------------------------------------------------------------------------

-- 知识库表（含分段策略与检索策略配置）
CREATE TABLE knowledge_bases (
    id                   INTEGER      NOT NULL PRIMARY KEY AUTOINCREMENT,
    name                 VARCHAR(200) NOT NULL,                          -- 知识库名称
    description          VARCHAR(500) NULL,                              -- 描述
    status               VARCHAR(50)  NOT NULL DEFAULT 'empty',          -- ready/indexing/error/empty
    document_count       INTEGER      NOT NULL DEFAULT 0,                -- 文档数量（应用维护）
    segment_count        INTEGER      NOT NULL DEFAULT 0,                -- 分段数量（应用维护）
    embedding_model      VARCHAR(100) NOT NULL DEFAULT 'text-embedding-ada-002', -- 向量化模型
    chunk_method         VARCHAR(20)  NOT NULL DEFAULT 'fixed',          -- fixed/sentence/paragraph
    chunk_size           INTEGER      NOT NULL DEFAULT 500,              -- 分段大小（tokens）
    chunk_overlap        INTEGER      NOT NULL DEFAULT 50,               -- 重叠大小（tokens）
    retrieval_strategy   VARCHAR(20)  NOT NULL DEFAULT 'hybrid',         -- vector/fulltext/hybrid
    top_k                INTEGER      NOT NULL DEFAULT 5,                -- 返回结果数
    similarity_threshold FLOAT        NOT NULL DEFAULT 0.7,              -- 相似度阈值
    created_by           VARCHAR(100) NULL,                              -- 创建者（用户名）
    created_at           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 知识库文档表
CREATE TABLE documents (
    id                INTEGER       NOT NULL PRIMARY KEY AUTOINCREMENT,
    knowledge_base_id BIGINT       NOT NULL,                            -- 所属知识库ID
    file_name         VARCHAR(500)  NOT NULL,                            -- 文件名
    file_type         VARCHAR(50)   NOT NULL,                            -- pdf/docx/md/txt/html/csv
    file_size         VARCHAR(50)   NULL,                                -- 文件大小（展示用字符串）
    minio_path        VARCHAR(1000) NULL,                                -- MinIO 对象路径
    status            VARCHAR(50)   NOT NULL DEFAULT 'pending',          -- pending/processing/completed/failed
    segment_count     INTEGER       NOT NULL DEFAULT 0,                  -- 分段数量
    word_count        INTEGER       NOT NULL DEFAULT 0,                  -- 字数
    error_message     TEXT          NULL,                                -- 处理失败错误信息
    uploaded_by       VARCHAR(100)  NULL,                                -- 上传者（用户名）
    processed_at      DATETIME      NULL,                                -- 处理完成时间
    created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_documents_knowledge_base_id FOREIGN KEY (knowledge_base_id) REFERENCES knowledge_bases (id) ON DELETE CASCADE
);
CREATE INDEX ix_documents_knowledge_base_id ON documents (knowledge_base_id);

-- 文档分段表
CREATE TABLE segments (
    id                INTEGER   NOT NULL PRIMARY KEY AUTOINCREMENT,
    knowledge_base_id BIGINT      NOT NULL,                                -- 所属知识库ID（冗余列，便于按库直查）
    document_id       BIGINT      NOT NULL,                                -- 所属文档ID
    position          INTEGER   NOT NULL,                                -- 文档内位置序号（从 1 开始）
    content           TEXT      NOT NULL,                                -- 分段内容
    word_count        INTEGER   NOT NULL DEFAULT 0,                      -- 字数
    token_count       INTEGER   NOT NULL DEFAULT 0,                      -- Token 数
    hit_count         INTEGER   NOT NULL DEFAULT 0,                      -- 检索命中次数
    created_at        DATETIME  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        DATETIME  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_segments_knowledge_base_id FOREIGN KEY (knowledge_base_id) REFERENCES knowledge_bases (id) ON DELETE CASCADE,
    CONSTRAINT fk_segments_document_id FOREIGN KEY (document_id) REFERENCES documents (id) ON DELETE CASCADE
);
CREATE INDEX ix_segments_knowledge_base_id ON segments (knowledge_base_id);
-- 覆盖 repository 的 ORDER BY document_id, position（也满足按文档 JOIN）
CREATE INDEX ix_segments_document_position ON segments (document_id, position);

-- -----------------------------------------------------------------------------
-- 6. 工具域
-- -----------------------------------------------------------------------------

-- 工具表
CREATE TABLE tools (
    id                  INTEGER      NOT NULL PRIMARY KEY AUTOINCREMENT,
    name                VARCHAR(200) NOT NULL,                           -- 工具名称（全局唯一）
    description         TEXT         NULL,                               -- 工具描述
    type                VARCHAR(50)  NOT NULL,                           -- builtin/http_api/custom_function
    status              VARCHAR(50)  NOT NULL DEFAULT 'disabled',        -- enabled/disabled/error
    config              JSON         NULL,                               -- 工具配置（因类型而异）
    function_definition JSON         NULL,                               -- Function Calling 定义（OpenAI 格式）
    call_count_7d       INTEGER      NOT NULL DEFAULT 0,                 -- 近 7 天调用次数
    success_rate        NUMERIC(5, 2) NOT NULL DEFAULT 0,                -- 成功率 %
    avg_latency         INTEGER      NOT NULL DEFAULT 0,                 -- 平均延迟 ms
    created_by          VARCHAR(100) NULL,                               -- 创建者（用户名）
    created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (name)
);

-- -----------------------------------------------------------------------------
-- 7. Agent 域
-- -----------------------------------------------------------------------------

-- Agent 表
CREATE TABLE agents (
    id             INTEGER      NOT NULL PRIMARY KEY AUTOINCREMENT,
    name           VARCHAR(200) NOT NULL,                                -- Agent 名称
    description    TEXT         NULL,                                    -- 描述
    type           VARCHAR(50)  NOT NULL,                                -- conversation/tool/analysis/creative/workflow
    status         VARCHAR(50)  NOT NULL DEFAULT 'draft',                -- active/inactive/error/draft
    model_id       BIGINT       NULL,                                    -- 关联模型ID（模型删除时置空）
    config         JSON         NULL,                                    -- Agent 完整配置
    success_rate   NUMERIC(5, 2) NOT NULL DEFAULT 0,                     -- 成功率 %
    call_count_7d  INTEGER      NOT NULL DEFAULT 0,                      -- 近 7 天调用次数
    version        VARCHAR(50)  NOT NULL DEFAULT 'v0.1',                 -- 当前版本号（语义化字符串）
    created_by     VARCHAR(100) NULL,                                    -- 创建者（用户名）
    created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_agents_model_id FOREIGN KEY (model_id) REFERENCES models (id) ON DELETE SET NULL
);
CREATE INDEX ix_agents_model_id ON agents (model_id);

-- Agent 版本快照表
CREATE TABLE agent_versions (
    id           INTEGER      NOT NULL PRIMARY KEY AUTOINCREMENT,
    agent_id     BIGINT       NOT NULL,                                  -- 所属 Agent ID
    version      VARCHAR(50)  NOT NULL,                                  -- 版本号
    config       JSON         NULL,                                      -- 该版本配置快照
    changelog    VARCHAR(500) NULL,                                      -- 变更说明
    is_current   BOOLEAN      NOT NULL DEFAULT 0,                        -- 是否为当前版本
    published_by VARCHAR(100) NULL,                                      -- 发布者（用户名）
    published_at DATETIME     NULL,                                      -- 发布时间
    created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_agent_versions_agent_id FOREIGN KEY (agent_id) REFERENCES agents (id) ON DELETE CASCADE
);
CREATE INDEX ix_agent_versions_agent_id ON agent_versions (agent_id);

-- -----------------------------------------------------------------------------
-- 8. updated_at 自动维护触发器
--    SQLite 没有 MySQL 的 ON UPDATE CURRENT_TIMESTAMP，用触发器等价实现。
--    recursive_triggers 默认关闭，触发器内部的 UPDATE 不会递归触发自身。
-- -----------------------------------------------------------------------------
CREATE TRIGGER trg_users_updated_at          AFTER UPDATE ON users          FOR EACH ROW BEGIN UPDATE users          SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;
CREATE TRIGGER trg_roles_updated_at          AFTER UPDATE ON roles          FOR EACH ROW BEGIN UPDATE roles          SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;
CREATE TRIGGER trg_permissions_updated_at    AFTER UPDATE ON permissions    FOR EACH ROW BEGIN UPDATE permissions    SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;
CREATE TRIGGER trg_model_providers_updated_at AFTER UPDATE ON model_providers FOR EACH ROW BEGIN UPDATE model_providers SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;
CREATE TRIGGER trg_models_updated_at         AFTER UPDATE ON models         FOR EACH ROW BEGIN UPDATE models         SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;
CREATE TRIGGER trg_prompts_updated_at        AFTER UPDATE ON prompts        FOR EACH ROW BEGIN UPDATE prompts        SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;
CREATE TRIGGER trg_prompt_versions_updated_at AFTER UPDATE ON prompt_versions FOR EACH ROW BEGIN UPDATE prompt_versions SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;
CREATE TRIGGER trg_knowledge_bases_updated_at AFTER UPDATE ON knowledge_bases FOR EACH ROW BEGIN UPDATE knowledge_bases SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;
CREATE TRIGGER trg_documents_updated_at      AFTER UPDATE ON documents      FOR EACH ROW BEGIN UPDATE documents      SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;
CREATE TRIGGER trg_segments_updated_at       AFTER UPDATE ON segments       FOR EACH ROW BEGIN UPDATE segments       SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;
CREATE TRIGGER trg_tools_updated_at          AFTER UPDATE ON tools          FOR EACH ROW BEGIN UPDATE tools          SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;
CREATE TRIGGER trg_agents_updated_at         AFTER UPDATE ON agents         FOR EACH ROW BEGIN UPDATE agents         SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;
CREATE TRIGGER trg_agent_versions_updated_at AFTER UPDATE ON agent_versions FOR EACH ROW BEGIN UPDATE agent_versions SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id; END;

-- =============================================================================
-- 建表完成：15 张业务表（RBAC 5 + 业务 10）+ 13 个 updated_at 触发器
-- 下一步：执行 init_data.sql 写入种子数据
-- 说明：alembic_version 表由 `alembic stamp head` / `alembic upgrade head` 自行维护，
--       本脚本不创建该表（与 bootstrap_db.py 的行为保持一致）。
-- =============================================================================
