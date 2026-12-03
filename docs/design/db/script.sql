-- =============================================================================
-- 辰光Agent平台 — 建库建表脚本（MySQL 8.4 / 生产目标方言）
-- -----------------------------------------------------------------------------
-- 文件      : docs/design/db/script.sql
-- 版本      : 1.0（2026-12-02）
-- 引擎      : InnoDB，utf8mb4 / utf8mb4_unicode_ci
-- 配套文档  : docs/design/db/DATABASE_DESIGN.md（设计说明、ER 图、类型映射、演进）
-- 配套脚本  : script.sqlite.sql（当前 MVP 用的 SQLite 方言）、init_data.sql（种子数据）
-- -----------------------------------------------------------------------------
-- 用法：
--   mysql -u root -p < docs/design/db/script.sql
--   mysql -u root -p chenguang < docs/design/db/init_data.sql
-- 或通过 Docker：将本文件放入 docker/mysql/init/ 后 `docker compose up -d`
--   （容器首次启动会自动按文件名顺序执行 init 目录内的 .sql）。
--
-- 与 Alembic 的关系：
--   本脚本描述的是「目标结构」，与 src/ 下 ORM 元数据等价。开发库仍以
--   `alembic upgrade head` 为准；结构变更请先改 model.py 再生成迁移，最后回写本脚本，
--   三者（ORM / Alembic / script.sql）必须保持一致。
--
-- 幂等性：脚本可重复执行（先按依赖逆序 DROP，再建表），重复执行不会报错，
--         但会清空已有数据。已有环境请勿直接执行。
-- =============================================================================

SET NAMES utf8mb4;

-- MySQL 会跳过不认识的 `-- $方言$` 标记行；该标记仅用于文档化。
-- $方言$ mysql

CREATE DATABASE IF NOT EXISTS `chenguang`
    DEFAULT CHARACTER SET utf8mb4
    DEFAULT COLLATE utf8mb4_unicode_ci;

USE `chenguang`;

-- -----------------------------------------------------------------------------
-- 1. 清理（依赖逆序）
-- -----------------------------------------------------------------------------
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS `agent_versions`;
DROP TABLE IF EXISTS `agents`;
DROP TABLE IF EXISTS `tools`;
DROP TABLE IF EXISTS `segments`;
DROP TABLE IF EXISTS `documents`;
DROP TABLE IF EXISTS `knowledge_bases`;
DROP TABLE IF EXISTS `prompt_versions`;
DROP TABLE IF EXISTS `prompts`;
DROP TABLE IF EXISTS `models`;
DROP TABLE IF EXISTS `model_providers`;
DROP TABLE IF EXISTS `role_permissions`;
DROP TABLE IF EXISTS `permissions`;
DROP TABLE IF EXISTS `user_roles`;
DROP TABLE IF EXISTS `roles`;
DROP TABLE IF EXISTS `users`;

SET FOREIGN_KEY_CHECKS = 1;

-- -----------------------------------------------------------------------------
-- 2. RBAC 域（用户 / 角色 / 权限）
-- -----------------------------------------------------------------------------

CREATE TABLE `users` (
    `id`              BIGINT       NOT NULL AUTO_INCREMENT COMMENT '主键',
    `username`        VARCHAR(50)  NOT NULL COMMENT '用户名（登录名）',
    `email`           VARCHAR(100) NOT NULL COMMENT '邮箱',
    `hashed_password` VARCHAR(255) NOT NULL COMMENT '密码哈希（bcrypt）',
    `is_active`       TINYINT(1)   NOT NULL DEFAULT 1 COMMENT '是否启用：1 启用 / 0 停用',
    `is_superuser`    TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否超级管理员：1 是（R1 旁路权限矩阵）',
    `last_login`      DATETIME     NULL COMMENT '最后登录时间',
    `created_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `ux_users_username` (`username`),
    UNIQUE KEY `ux_users_email` (`email`)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '用户表';

CREATE TABLE `roles` (
    `id`          BIGINT       NOT NULL AUTO_INCREMENT COMMENT '主键',
    `code`        VARCHAR(100) NOT NULL COMMENT '角色编码：admin / operator / viewer / 自定义',
    `name`        VARCHAR(100) NOT NULL COMMENT '角色名称',
    `description` VARCHAR(200) NULL COMMENT '角色描述',
    `is_builtin`  TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否系统内置角色：1 内置（触发 R2 保护）【RBAC 新增，待迁移】',
    `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `ux_roles_code` (`code`)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '角色表';

CREATE TABLE `permissions` (
    `id`          BIGINT       NOT NULL AUTO_INCREMENT COMMENT '主键',
    `code`        VARCHAR(100) NOT NULL COMMENT '权限编码：<module>:<action> 或 <module>:*',
    `name`        VARCHAR(100) NOT NULL COMMENT '权限名称',
    `description` VARCHAR(200) NULL COMMENT '权限描述',
    `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `ux_permissions_code` (`code`)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '权限点表（60 条目录，见 PRD §7.2）';

CREATE TABLE `user_roles` (
    `user_id` BIGINT NOT NULL COMMENT '用户ID',
    `role_id` BIGINT NOT NULL COMMENT '角色ID',
    PRIMARY KEY (`user_id`, `role_id`),
    KEY `ix_user_roles_role_id` (`role_id`),
    CONSTRAINT `fk_user_roles_user_id` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_user_roles_role_id` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '用户-角色关联表';

CREATE TABLE `role_permissions` (
    `role_id`       BIGINT NOT NULL COMMENT '角色ID',
    `permission_id` BIGINT NOT NULL COMMENT '权限ID',
    PRIMARY KEY (`role_id`, `permission_id`),
    KEY `ix_role_permissions_permission_id` (`permission_id`),
    CONSTRAINT `fk_role_permissions_role_id` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_role_permissions_permission_id` FOREIGN KEY (`permission_id`) REFERENCES `permissions` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '角色-权限关联表';

-- -----------------------------------------------------------------------------
-- 3. 模型域（供应商 / 模型）
-- -----------------------------------------------------------------------------

CREATE TABLE `model_providers` (
    `id`          BIGINT       NOT NULL AUTO_INCREMENT COMMENT '主键',
    `name`        VARCHAR(100) NOT NULL COMMENT '供应商名称',
    `type`        VARCHAR(50)  NOT NULL COMMENT '供应商类型：openai/anthropic/aliyun/azure/local/custom',
    `status`      VARCHAR(50)  NOT NULL DEFAULT 'disconnected' COMMENT '连接状态：connected/disconnected/error',
    `endpoint`    VARCHAR(500) NOT NULL COMMENT 'API 端点地址',
    `api_key`     TEXT         NULL COMMENT 'API 密钥（应加密存储，见设计文档 §8）',
    `description` VARCHAR(500) NULL COMMENT '供应商描述',
    `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '模型供应商表';

CREATE TABLE `models` (
    `id`             BIGINT        NOT NULL AUTO_INCREMENT COMMENT '主键',
    `name`           VARCHAR(100)  NOT NULL COMMENT '模型显示名称',
    `model_id`       VARCHAR(100)  NOT NULL COMMENT '模型标识符（供应商侧 ID），如 gpt-4o',
    `provider_id`    BIGINT        NOT NULL COMMENT '所属供应商ID',
    `capabilities`   VARCHAR(500)  NULL COMMENT '能力标签，逗号分隔：function_call,vision,streaming',
    `context_length` INT           NOT NULL DEFAULT 4096 COMMENT '上下文窗口大小（tokens）',
    `status`         VARCHAR(50)   NOT NULL DEFAULT 'available' COMMENT '状态：available/unavailable/rate_limited',
    `input_price`    DECIMAL(10,6) NOT NULL DEFAULT 0 COMMENT '输入价格（每 1K tokens）',
    `output_price`   DECIMAL(10,6) NOT NULL DEFAULT 0 COMMENT '输出价格（每 1K tokens）',
    `currency`       VARCHAR(10)   NOT NULL DEFAULT 'USD' COMMENT '货币单位',
    `is_default`     TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '是否为默认模型（全局至多一个，见设计文档 §8 建议）',
    `description`    TEXT          NULL COMMENT '模型描述',
    `created_at`     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at`     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `ux_models_model_id` (`model_id`),
    KEY `ix_models_provider_id` (`provider_id`),
    CONSTRAINT `fk_models_provider_id` FOREIGN KEY (`provider_id`) REFERENCES `model_providers` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '大语言模型表';

-- -----------------------------------------------------------------------------
-- 4. Prompt 域
-- -----------------------------------------------------------------------------

CREATE TABLE `prompts` (
    `id`          BIGINT       NOT NULL AUTO_INCREMENT COMMENT '主键',
    `name`        VARCHAR(200) NOT NULL COMMENT 'Prompt 名称',
    `description` VARCHAR(500) NULL COMMENT '描述',
    `category`    VARCHAR(50)  NOT NULL DEFAULT 'general' COMMENT '分类',
    `tags`        JSON         NULL COMMENT '标签列表（JSON 数组）',
    `content`     TEXT         NOT NULL COMMENT 'Prompt 正文内容',
    `variables`   JSON         NULL COMMENT '变量定义（JSON 数组）',
    `version`     VARCHAR(50)  NOT NULL DEFAULT 'v0.1' COMMENT '当前版本号',
    `status`      VARCHAR(50)  NOT NULL DEFAULT 'draft' COMMENT '状态：draft/published',
    `created_by`  VARCHAR(100) NULL COMMENT '创建者（用户名，非外键）',
    `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Prompt 模板表';

CREATE TABLE `prompt_versions` (
    `id`           BIGINT       NOT NULL AUTO_INCREMENT COMMENT '主键',
    `prompt_id`    BIGINT       NOT NULL COMMENT '所属 Prompt ID',
    `version`      VARCHAR(50)  NOT NULL COMMENT '版本号',
    `content`      TEXT         NOT NULL COMMENT '该版本的内容快照',
    `changelog`    VARCHAR(500) NULL COMMENT '变更说明',
    `is_current`   TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否为当前版本',
    `published_by` VARCHAR(100) NULL COMMENT '发布者（用户名）',
    `published_at` DATETIME     NULL COMMENT '发布时间',
    `created_at`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    KEY `ix_prompt_versions_prompt_id` (`prompt_id`),
    CONSTRAINT `fk_prompt_versions_prompt_id` FOREIGN KEY (`prompt_id`) REFERENCES `prompts` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Prompt 版本快照表';

-- -----------------------------------------------------------------------------
-- 5. 知识库域（知识库 / 文档 / 分段）
-- -----------------------------------------------------------------------------

CREATE TABLE `knowledge_bases` (
    `id`                   BIGINT        NOT NULL AUTO_INCREMENT COMMENT '主键',
    `name`                 VARCHAR(200)  NOT NULL COMMENT '知识库名称',
    `description`          VARCHAR(500)  NULL COMMENT '描述',
    `status`               VARCHAR(50)   NOT NULL DEFAULT 'empty' COMMENT '状态：ready/indexing/error/empty',
    `document_count`       INT           NOT NULL DEFAULT 0 COMMENT '文档数量（应用维护的统计列）',
    `segment_count`        INT           NOT NULL DEFAULT 0 COMMENT '分段数量（应用维护的统计列）',
    `embedding_model`      VARCHAR(100)  NOT NULL DEFAULT 'text-embedding-ada-002' COMMENT '向量化模型',
    `chunk_method`         VARCHAR(20)   NOT NULL DEFAULT 'fixed' COMMENT '分段方式：fixed/sentence/paragraph',
    `chunk_size`           INT           NOT NULL DEFAULT 500 COMMENT '分段大小（tokens）',
    `chunk_overlap`        INT           NOT NULL DEFAULT 50 COMMENT '重叠大小（tokens）',
    `retrieval_strategy`   VARCHAR(20)   NOT NULL DEFAULT 'hybrid' COMMENT '检索策略：vector/fulltext/hybrid',
    `top_k`                INT           NOT NULL DEFAULT 5 COMMENT '返回结果数',
    `similarity_threshold` FLOAT         NOT NULL DEFAULT 0.7 COMMENT '相似度阈值',
    `created_by`           VARCHAR(100)  NULL COMMENT '创建者（用户名）',
    `created_at`           DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at`           DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '知识库表（含分段与检索策略配置）';

CREATE TABLE `documents` (
    `id`                BIGINT        NOT NULL AUTO_INCREMENT COMMENT '主键',
    `knowledge_base_id` BIGINT        NOT NULL COMMENT '所属知识库ID',
    `file_name`         VARCHAR(500)  NOT NULL COMMENT '文件名',
    `file_type`         VARCHAR(50)   NOT NULL COMMENT '文件类型：pdf/docx/md/txt/html/csv',
    `file_size`         VARCHAR(50)   NULL COMMENT '文件大小（展示用字符串，如 4.2 KB）',
    `minio_path`        VARCHAR(1000) NULL COMMENT 'MinIO 对象路径',
    `status`            VARCHAR(50)   NOT NULL DEFAULT 'pending' COMMENT '处理状态：pending/processing/completed/failed',
    `segment_count`     INT           NOT NULL DEFAULT 0 COMMENT '分段数量',
    `word_count`        INT           NOT NULL DEFAULT 0 COMMENT '字数',
    `error_message`     TEXT          NULL COMMENT '处理失败时的错误信息',
    `uploaded_by`       VARCHAR(100)  NULL COMMENT '上传者（用户名）',
    `processed_at`      DATETIME      NULL COMMENT '处理完成时间',
    `created_at`        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at`        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    KEY `ix_documents_knowledge_base_id` (`knowledge_base_id`),
    CONSTRAINT `fk_documents_knowledge_base_id` FOREIGN KEY (`knowledge_base_id`) REFERENCES `knowledge_bases` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '知识库文档表';

CREATE TABLE `segments` (
    `id`                BIGINT      NOT NULL AUTO_INCREMENT COMMENT '主键',
    `knowledge_base_id` BIGINT      NOT NULL COMMENT '所属知识库ID（冗余列，便于按库直查）',
    `document_id`       BIGINT      NOT NULL COMMENT '所属文档ID',
    `position`          INT         NOT NULL COMMENT '在文档中的位置序号（从 1 开始）',
    `content`           TEXT        NOT NULL COMMENT '分段内容',
    `word_count`        INT         NOT NULL DEFAULT 0 COMMENT '字数',
    `token_count`       INT         NOT NULL DEFAULT 0 COMMENT 'Token 数',
    `hit_count`         INT         NOT NULL DEFAULT 0 COMMENT '检索命中次数',
    `created_at`        DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at`        DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    KEY `ix_segments_knowledge_base_id` (`knowledge_base_id`),
    KEY `ix_segments_document_position` (`document_id`, `position`),
    CONSTRAINT `fk_segments_knowledge_base_id` FOREIGN KEY (`knowledge_base_id`) REFERENCES `knowledge_bases` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_segments_document_id` FOREIGN KEY (`document_id`) REFERENCES `documents` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '文档分段表';

-- -----------------------------------------------------------------------------
-- 6. 工具域
-- -----------------------------------------------------------------------------

CREATE TABLE `tools` (
    `id`                  BIGINT       NOT NULL AUTO_INCREMENT COMMENT '主键',
    `name`                VARCHAR(200) NOT NULL COMMENT '工具名称（全局唯一）',
    `description`         TEXT         NULL COMMENT '工具描述',
    `type`                VARCHAR(50)  NOT NULL COMMENT '工具类型：builtin/http_api/custom_function',
    `status`              VARCHAR(50)  NOT NULL DEFAULT 'disabled' COMMENT '状态：enabled/disabled/error',
    `config`              JSON         NULL COMMENT '工具配置（因类型而异）',
    `function_definition` JSON         NULL COMMENT 'Function Calling 定义（OpenAI 格式）',
    `call_count_7d`       INT          NOT NULL DEFAULT 0 COMMENT '近 7 天调用次数',
    `success_rate`        DECIMAL(5,2) NOT NULL DEFAULT 0 COMMENT '成功率 %',
    `avg_latency`         INT          NOT NULL DEFAULT 0 COMMENT '平均延迟 ms',
    `created_by`          VARCHAR(100) NULL COMMENT '创建者（用户名）',
    `created_at`          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at`          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `ux_tools_name` (`name`)
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '工具表';

-- -----------------------------------------------------------------------------
-- 7. Agent 域
-- -----------------------------------------------------------------------------

CREATE TABLE `agents` (
    `id`             BIGINT       NOT NULL AUTO_INCREMENT COMMENT '主键',
    `name`           VARCHAR(200) NOT NULL COMMENT 'Agent 名称',
    `description`    TEXT         NULL COMMENT '描述',
    `type`           VARCHAR(50)  NOT NULL COMMENT '类型：conversation/tool/analysis/creative/workflow',
    `status`         VARCHAR(50)  NOT NULL DEFAULT 'draft' COMMENT '状态：active/inactive/error/draft',
    `model_id`       BIGINT       NULL COMMENT '关联的模型ID（模型删除时置空）',
    `config`         JSON         NULL COMMENT 'Agent 完整配置（模型参数/系统提示词/RAG/工具）',
    `success_rate`   DECIMAL(5,2) NOT NULL DEFAULT 0 COMMENT '成功率 %',
    `call_count_7d`  INT          NOT NULL DEFAULT 0 COMMENT '近 7 天调用次数',
    `version`        VARCHAR(50)  NOT NULL DEFAULT 'v0.1' COMMENT '当前版本号（语义化字符串）',
    `created_by`     VARCHAR(100) NULL COMMENT '创建者（用户名）',
    `created_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    KEY `ix_agents_model_id` (`model_id`),
    CONSTRAINT `fk_agents_model_id` FOREIGN KEY (`model_id`) REFERENCES `models` (`id`) ON DELETE SET NULL
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Agent 表';

CREATE TABLE `agent_versions` (
    `id`           BIGINT       NOT NULL AUTO_INCREMENT COMMENT '主键',
    `agent_id`     BIGINT       NOT NULL COMMENT '所属 Agent ID',
    `version`      VARCHAR(50)  NOT NULL COMMENT '版本号',
    `config`       JSON         NULL COMMENT '该版本的配置快照',
    `changelog`    VARCHAR(500) NULL COMMENT '变更说明',
    `is_current`   TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否为当前版本',
    `published_by` VARCHAR(100) NULL COMMENT '发布者（用户名）',
    `published_at` DATETIME     NULL COMMENT '发布时间',
    `created_at`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    KEY `ix_agent_versions_agent_id` (`agent_id`),
    CONSTRAINT `fk_agent_versions_agent_id` FOREIGN KEY (`agent_id`) REFERENCES `agents` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB
  DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Agent 版本快照表';

-- =============================================================================
-- 建表完成：15 张业务表（RBAC 5 + 业务 10）
-- 下一步：执行 init_data.sql 写入种子数据（60 权限 / 3 内置角色 / 3 演示账号 / 业务演示数据）
-- =============================================================================
