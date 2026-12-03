-- =============================================================================
-- 辰光Agent平台 — 初始化数据脚本（种子数据 / 双方言共用）
-- -----------------------------------------------------------------------------
-- 文件      : docs/design/db/init_data.sql
-- 版本      : 1.0（2026-12-02）
-- 方言      : 语法为 MySQL 8.4 与 SQLite 3 的公共子集，两份 DDL 均可搭配本脚本
-- 配套文档  : docs/design/db/DATABASE_DESIGN.md
-- 规格依据  : docs/prd/PROJECT_PRD_V3.md §6 角色体系、§7.2 权限点目录、§7.3 权限矩阵、§10 种子数据
-- -----------------------------------------------------------------------------
-- 用法：
--   MySQL ： mysql -u root -p chenguang < docs/design/db/script.sql
--           mysql -u root -p chenguang < docs/design/db/init_data.sql
--   SQLite： sqlite3 chenguang.db < docs/design/db/script.sqlite.sql
--           sqlite3 chenguang.db < docs/design/db/init_data.sql
--
-- ⚠ 适用场景：本脚本面向**全新空库**（紧接 script.sql / script.sqlite.sql 执行）。
--   已有数据的开发库请勿执行本脚本——显式主键会与既有行冲突。
--   既有库的权限目录换血请改用 `python init_data.py`（幂等 upsert，
--   只删除 12 个已知旧权限编码、保留管理员自建权限，见 PRD §8.5、docs/design/plans/seed-data-plan.md）。
--
-- 内容统计：
--   权限 60 条（51 显式 + 9 模块通配）
--   角色 3 个（admin / operator / viewer，均 is_builtin = 1）
--   角色-权限绑定 24 行（admin 9 通配 + operator 6 通配 + viewer 9 显式 read）
--   用户 3 个（admin 为超级管理员 / operator / viewer，密码统一 123456，bcrypt cost 12）
--   用户-角色绑定 3 行
--   业务演示数据：供应商 5、模型 10、Prompt 4（+ 版本 4）、知识库 3、文档 4、分段 8、工具 4、Agent 4（+ 版本 4）
-- =============================================================================

-- $方言$ 共用（MySQL 8.4 / SQLite 3）

-- -----------------------------------------------------------------------------
-- 1. 清理业务数据（依赖逆序；仅在空库上执行时无副作用）
--    若不希望清空，请删除本段后按需插入。
-- -----------------------------------------------------------------------------
DELETE FROM agent_versions;
DELETE FROM agents;
DELETE FROM tools;
DELETE FROM segments;
DELETE FROM documents;
DELETE FROM knowledge_bases;
DELETE FROM prompt_versions;
DELETE FROM prompts;
DELETE FROM models;
DELETE FROM model_providers;
DELETE FROM role_permissions;
DELETE FROM permissions;
DELETE FROM user_roles;
DELETE FROM roles;
DELETE FROM users;

-- -----------------------------------------------------------------------------
-- 2. 权限点目录（60 条 = 51 显式 + 9 模块通配，PRD §7.2）
--    模块归类由 code 前缀推导，不额外存储 module 字段（PRD §8.3-2）。
-- -----------------------------------------------------------------------------

-- user（6 显式 + 1 通配）
INSERT INTO permissions (id, code, name, description) VALUES
(1,  'user:read',           '查看用户',       '用户列表与详情查询'),
(2,  'user:create',         '创建用户',       ''),
(3,  'user:update',         '修改用户',       ''),
(4,  'user:delete',         '删除用户',       ''),
(5,  'user:reset',          '重置密码',       '预留编码：重置密码接口尚未实现（PRD §19-11）'),
(6,  'user:assign_role',    '分配角色',       '为用户授予或移除角色'),
(7,  'user:*',              '用户管理（全部）', 'user 模块通配权限，含未来新增权限点');

-- role（5 显式 + 1 通配）
INSERT INTO permissions (id, code, name, description) VALUES
(8,  'role:read',            '查看角色',       '角色列表与详情查询'),
(9,  'role:create',          '创建角色',       ''),
(10, 'role:update',          '修改角色',       ''),
(11, 'role:delete',          '删除角色',       '内置 admin 角色受 R2 保护'),
(12, 'role:assign_permission','给角色配权限',   '为角色授予或回收权限点'),
(13, 'role:*',               '角色管理（全部）', 'role 模块通配权限');

-- permission（4 显式 + 1 通配）
INSERT INTO permissions (id, code, name, description) VALUES
(14, 'permission:read',      '查看权限',       '权限列表与详情查询'),
(15, 'permission:create',    '创建权限',       ''),
(16, 'permission:update',    '修改权限',       ''),
(17, 'permission:delete',    '删除权限',       ''),
(18, 'permission:*',         '权限管理（全部）', 'permission 模块通配权限');

-- provider（5 显式 + 1 通配）
INSERT INTO permissions (id, code, name, description) VALUES
(19, 'provider:read',        '查看供应商',     '供应商列表与详情查询'),
(20, 'provider:create',      '创建供应商',     ''),
(21, 'provider:update',      '修改供应商',     ''),
(22, 'provider:delete',      '删除供应商',     ''),
(23, 'provider:test',        '连接测试',       '测试供应商 API 连通性'),
(24, 'provider:*',           '供应商管理（全部）', 'provider 模块通配权限');

-- model（5 显式 + 1 通配）
INSERT INTO permissions (id, code, name, description) VALUES
(25, 'model:read',           '查看模型',       '模型列表与详情查询'),
(26, 'model:create',         '创建模型',       ''),
(27, 'model:update',         '修改模型',       ''),
(28, 'model:delete',         '删除模型',       ''),
(29, 'model:set_default',    '设为默认模型',   '预留编码：设默认接口尚未实现（PRD §19-11）'),
(30, 'model:*',              '模型管理（全部）', 'model 模块通配权限');

-- prompt（7 显式 + 1 通配）
INSERT INTO permissions (id, code, name, description) VALUES
(31, 'prompt:read',          '查看Prompt',     'Prompt 列表、详情与版本列表查询'),
(32, 'prompt:create',        '创建Prompt',     ''),
(33, 'prompt:update',        '修改Prompt',     ''),
(34, 'prompt:delete',        '删除Prompt',     ''),
(35, 'prompt:publish',       '发布Prompt',     '发布为新版本'),
(36, 'prompt:rollback',      '回滚Prompt',     '回滚到历史版本'),
(37, 'prompt:test',          '测试Prompt',     '预留编码：测试接口尚未实现（PRD §19-11）'),
(38, 'prompt:*',             'Prompt管理（全部）', 'prompt 模块通配权限');

-- knowledge（7 显式 + 1 通配）
INSERT INTO permissions (id, code, name, description) VALUES
(39, 'knowledge:read',           '查看知识库',   '知识库、文档列表、分段列表查询'),
(40, 'knowledge:create',         '创建知识库',   ''),
(41, 'knowledge:update',         '修改知识库',   '含 PUT /{kb}/config 与分段内容编辑（PRD §19-9）'),
(42, 'knowledge:delete',         '删除知识库',   ''),
(43, 'knowledge:upload',         '上传文档',     '向知识库上传文档文件'),
(44, 'knowledge:reindex',        '重新索引',     '文档重试处理 / 重新分段（PRD §19-9）'),
(45, 'knowledge:retrieval_test', '检索测试',     'POST /{kb}/retrieval-test'),
(46, 'knowledge:*',              '知识库管理（全部）', 'knowledge 模块通配权限');

-- tool（5 显式 + 1 通配）
INSERT INTO permissions (id, code, name, description) VALUES
(47, 'tool:read',   '查看工具',     '工具列表与详情查询'),
(48, 'tool:create', '创建工具',     ''),
(49, 'tool:update', '修改工具',     '含启用/停用（PRD §19-10）'),
(50, 'tool:delete', '删除工具',     ''),
(51, 'tool:test',   '测试工具',     '调用工具连通性/功能测试'),
(52, 'tool:*',      '工具管理（全部）', 'tool 模块通配权限');

-- agent（7 显式 + 1 通配）
INSERT INTO permissions (id, code, name, description) VALUES
(53, 'agent:read',     '查看Agent',     'Agent 列表、详情与版本列表查询'),
(54, 'agent:create',   '创建Agent',     ''),
(55, 'agent:update',   '修改Agent',     '含启用/停用（PRD §19-10）'),
(56, 'agent:delete',   '删除Agent',     ''),
(57, 'agent:publish',  '发布Agent',     '发布为新版本'),
(58, 'agent:rollback', '回滚Agent',     '回滚到历史版本'),
(59, 'agent:test',     '测试Agent',     '预留编码：对话测试接口尚未实现（PRD §19-11）'),
(60, 'agent:*',        'Agent管理（全部）', 'agent 模块通配权限');

-- -----------------------------------------------------------------------------
-- 3. 内置角色（3 个，PRD §6.1；is_builtin = 1 触发 R2 保护）
-- -----------------------------------------------------------------------------
INSERT INTO roles (id, code, name, description, is_builtin) VALUES
(1, 'admin',    '管理员',    '系统所有者，拥有全部模块的通配权限，含系统管理', 1),
(2, 'operator', '运营人员',  '日常业务操作，覆盖 6 个业务模块，无任何系统管理权限', 1),
(3, 'viewer',   '只读访客',  '观摩/审计视角，全部 9 个模块的 read 权限，无任何写权限', 1);

-- -----------------------------------------------------------------------------
-- 4. 角色-权限矩阵绑定（PRD §7.3 / §7.4 存储形式，共 24 行）
--    admin   → 9 个模块通配
--    operator→ 6 个业务模块通配（provider/model/prompt/knowledge/tool/agent）
--    viewer  → 9 个显式 模块:read（不含通配；若误用通配 viewer 将获得写权限）
-- -----------------------------------------------------------------------------

-- admin ← 9 个通配
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'user:*', 'role:*', 'permission:*',
    'provider:*', 'model:*', 'prompt:*', 'knowledge:*', 'tool:*', 'agent:*'
)
WHERE r.code = 'admin';

-- operator ← 6 个业务模块通配
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'provider:*', 'model:*', 'prompt:*', 'knowledge:*', 'tool:*', 'agent:*'
)
WHERE r.code = 'operator';

-- viewer ← 9 个显式 read
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'user:read', 'role:read', 'permission:read',
    'provider:read', 'model:read', 'prompt:read', 'knowledge:read', 'tool:read', 'agent:read'
)
WHERE r.code = 'viewer';

-- -----------------------------------------------------------------------------
-- 5. 演示账号（PRD §10-4，密码统一 123456，bcrypt cost 12）
--    admin 为超级管理员（is_superuser = 1，R1 旁路权限矩阵）。
--    哈希为演示用途；生产环境请让用户首次登录后修改密码。
-- -----------------------------------------------------------------------------
INSERT INTO users (id, username, email, hashed_password, is_active, is_superuser, last_login) VALUES
(1, 'admin',    'admin@example.com',    '$2b$12$o8uc2SswHrQMI01KZQqEGukBkfTpRLaF9YFsIOb3g7W7XnnOTOF1y', 1, 1, NULL),
(2, 'operator', 'operator@example.com', '$2b$12$oyHtCRg818qfsw4MNVn5KeRe/dUzALZIRogdRW4lt.MUXFhNopP/G', 1, 0, NULL),
(3, 'viewer',   'viewer@example.com',   '$2b$12$/NYp/XCGoHUJUMhZXPEiHef4qXblEfh.2bIaUppMK03GyndnqYJKy', 1, 0, NULL);

-- 用户-角色绑定：演示三账号各绑同名角色
INSERT INTO user_roles (user_id, role_id)
SELECT u.id, r.id FROM users u
JOIN roles r ON r.code = 'admin'
WHERE u.username = 'admin';

INSERT INTO user_roles (user_id, role_id)
SELECT u.id, r.id FROM users u
JOIN roles r ON r.code = 'operator'
WHERE u.username = 'operator';

INSERT INTO user_roles (user_id, role_id)
SELECT u.id, r.id FROM users u
JOIN roles r ON r.code = 'viewer'
WHERE u.username = 'viewer';

-- -----------------------------------------------------------------------------
-- 6. 模型供应商（5 个；api_key 为演示占位值，非真实密钥）
-- -----------------------------------------------------------------------------
INSERT INTO model_providers (id, name, type, status, endpoint, api_key, description) VALUES
(1, 'OpenAI',           'openai',   'connected', 'https://api.openai.com/v1',                     'sk-demo-openai-key',   'OpenAI 官方 API，支持 GPT-4o 等模型'),
(2, 'Anthropic',        'anthropic','connected', 'https://api.anthropic.com',                     'sk-ant-demo-key',      'Anthropic Claude 系列模型'),
(3, '阿里云通义千问',    'aliyun',   'connected', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'sk-demo-aliyun-key', '阿里云通义千问大模型服务'),
(4, '智谱AI',            'custom',   'connected', 'https://open.bigmodel.cn/api/paas/v4',          'sk-demo-zhipu-key',    '智谱 AI GLM 系列模型'),
(5, 'DeepSeek',         'custom',   'connected', 'https://api.deepseek.com',                      'sk-demo-deepseek-key', '深度求索 DeepSeek 大模型');

-- -----------------------------------------------------------------------------
-- 7. 模型（10 个；价格单位：每 1K tokens）
-- -----------------------------------------------------------------------------
INSERT INTO models (id, name, model_id, provider_id, capabilities, context_length, status, input_price, output_price, currency, is_default, description) VALUES
(1,  'GPT-4o',               'gpt-4o',                        1, 'function_call,vision,streaming', 128000, 'available', 5.00, 15.00,  'USD', 1, 'OpenAI 旗舰多模态模型，支持视觉与工具调用'),
(2,  'GPT-4o Mini',          'gpt-4o-mini',                   1, 'function_call,streaming',        128000, 'available', 0.15, 0.60,   'USD', 0, '轻量高效，适合日常对话与简单任务'),
(3,  'Claude 3.5 Sonnet',    'claude-3-5-sonnet-20241022',    2, 'function_call,streaming',        200000, 'available', 3.00, 15.00,  'USD', 0, 'Anthropic 新一代主力模型，长上下文表现优秀'),
(4,  'Claude 3.5 Haiku',     'claude-3-5-haiku-20241022',     2, 'streaming',                      200000, 'available', 0.80, 4.00,   'USD', 0, 'Anthropic 轻量快速模型'),
(5,  '通义千问 Qwen-Max',     'qwen-max',                      3, 'function_call,streaming',        32000,  'available', 0.80, 2.00,   'USD', 0, '阿里云旗舰推理模型'),
(6,  '通义千问 Qwen-Plus',    'qwen-plus',                     3, 'function_call,streaming',        128000, 'available', 0.28, 0.92,   'USD', 0, '通义千问高性价比模型'),
(7,  '智谱 GLM-4',            'glm-4',                         4, 'function_call,streaming',        128000, 'available', 1.00, 1.00,   'USD', 0, '智谱 AI 通用大模型'),
(8,  '智谱 GLM-4-Flash',      'glm-4-flash',                   4, 'streaming',                      128000, 'available', 0.05, 0.05,   'USD', 0, '智谱免费轻量模型'),
(9,  'DeepSeek Chat',        'deepseek-chat',                 5, 'function_call,streaming',        64000,  'available', 0.05, 0.28,   'USD', 0, 'DeepSeek 通用对话模型'),
(10, 'DeepSeek Coder',       'deepseek-coder',                5, 'function_call,streaming',        128000, 'available', 0.14, 0.28,   'USD', 0, 'DeepSeek 代码生成专用模型');

-- -----------------------------------------------------------------------------
-- 8. Prompt（4 个）+ 版本快照（4 个，各 1 个当前版本）
-- -----------------------------------------------------------------------------
-- 注意：字符串内的换行使用**真实换行**而非 \n 转义——MySQL 会把 '\n' 解释为换行，
--       SQLite 不会（会存成字面反斜杠）。真实换行在两种方言里都合法且结果一致。
INSERT INTO prompts (id, name, description, category, tags, content, variables, version, status, created_by) VALUES
(1, '智能客服助手', '通用智能客服系统提示词', 'customer_service',
 '["客服","问答","通用"]',
 '你是一位专业、耐心的智能客服助手。
请遵循以下原则：
1. 始终使用礼貌、友好的语气回复用户。
2. 当不确定答案时，诚实告知并建议联系人工客服。
3. 优先使用知识库中的信息回答，不要编造事实。
4. 回复简洁明了，避免长篇大论。

用户问题：{{question}}',
 '[{"name":"question","description":"用户提出的问题","type":"string"}]',
 'v1.0', 'published', 'admin'),
(2, '代码审查专家', '对代码进行专业审查并给出改进建议', 'development',
 '["代码","审查","开发"]',
 '你是一位资深代码审查专家。请对以下代码进行审查：

代码：
```{{language}}
{{code}}
```

请从以下维度分析：
1. 正确性：是否存在逻辑错误或边界问题
2. 性能：是否有可优化的空间
3. 安全性：是否存在潜在安全隐患
4. 可读性：命名、结构是否清晰
5. 给出具体改进建议',
 '[{"name":"language","description":"编程语言","type":"string"},{"name":"code","description":"待审查的代码","type":"text"}]',
 'v1.0', 'published', 'admin'),
(3, '文案润色助手', '润色和优化中文文案', 'writing',
 '["文案","润色","中文"]',
 '你是一位资深中文文案编辑。请对以下文案进行润色优化：

原文：
{{text}}

要求：
- 保持原意不变
- 语言更流畅、专业
- 突出核心卖点
- 控制在 {{max_length}} 字以内',
 '[{"name":"text","description":"原始文案","type":"text"},{"name":"max_length","description":"最大字数","type":"number"}]',
 'v1.0', 'published', 'admin'),
(4, '多语言翻译', '将文本翻译为指定语言', 'translation',
 '["翻译","多语言"]',
 '你是一位专业翻译。请将以下文本翻译为 {{target_language}}。
要求：
- 准确传达原意
- 符合目标语言表达习惯
- 保留专业术语

原文：
{{text}}',
 '[{"name":"target_language","description":"目标语言","type":"string"},{"name":"text","description":"待翻译文本","type":"text"}]',
 'v1.0', 'draft', 'admin');

-- prompt_versions.content 必须与对应 prompts.content 完全一致（版本快照语义）
INSERT INTO prompt_versions (id, prompt_id, version, content, changelog, is_current, published_by, published_at) VALUES
(1, 1, 'v1.0', '你是一位专业、耐心的智能客服助手。
请遵循以下原则：
1. 始终使用礼貌、友好的语气回复用户。
2. 当不确定答案时，诚实告知并建议联系人工客服。
3. 优先使用知识库中的信息回答，不要编造事实。
4. 回复简洁明了，避免长篇大论。

用户问题：{{question}}', '初始版本', 1, 'admin', '2026-12-02 10:00:00'),
(2, 2, 'v1.0', '你是一位资深代码审查专家。请对以下代码进行审查：

代码：
```{{language}}
{{code}}
```

请从以下维度分析：
1. 正确性：是否存在逻辑错误或边界问题
2. 性能：是否有可优化的空间
3. 安全性：是否存在潜在安全隐患
4. 可读性：命名、结构是否清晰
5. 给出具体改进建议', '初始版本', 1, 'admin', '2026-12-02 10:00:00'),
(3, 3, 'v1.0', '你是一位资深中文文案编辑。请对以下文案进行润色优化：

原文：
{{text}}

要求：
- 保持原意不变
- 语言更流畅、专业
- 突出核心卖点
- 控制在 {{max_length}} 字以内', '初始版本', 1, 'admin', '2026-12-02 10:00:00'),
(4, 4, 'v1.0', '你是一位专业翻译。请将以下文本翻译为 {{target_language}}。
要求：
- 准确传达原意
- 符合目标语言表达习惯
- 保留专业术语

原文：
{{text}}', '初始版本', 1, 'admin', '2026-12-02 10:00:00');

-- -----------------------------------------------------------------------------
-- 9. 知识库（3 个）→ 文档（4 个）→ 分段（8 个）
--    document_count / segment_count 为应用维护的统计列，此处与明细行数一致。
-- -----------------------------------------------------------------------------
INSERT INTO knowledge_bases (id, name, description, status, document_count, segment_count, embedding_model, chunk_method, chunk_size, chunk_overlap, retrieval_strategy, top_k, similarity_threshold, created_by) VALUES
(1, '产品帮助中心', '产品使用文档、常见问题与操作指南',   'ready',    2, 4, 'text-embedding-ada-002', 'paragraph', 500, 50, 'hybrid', 5, 0.70, 'admin'),
(2, '公司规章制度', '公司内部制度、考勤、报销等规范文档', 'ready',    1, 2, 'text-embedding-ada-002', 'fixed',     500, 50, 'vector', 3, 0.75, 'admin'),
(3, '技术知识库',   '研发团队技术文档、架构设计与最佳实践', 'indexing', 1, 2, 'text-embedding-ada-002', 'sentence',  300, 30, 'hybrid', 5, 0.70, 'admin');

INSERT INTO documents (id, knowledge_base_id, file_name, file_type, file_size, minio_path, status, segment_count, word_count, error_message, uploaded_by, processed_at) VALUES
(1, 1, '快速入门指南.md',   'md',  '4.2 KB',  '1/快速入门指南.md',   'completed', 2, 171, NULL, 'admin', '2026-12-02 10:00:00'),
(2, 1, '常见问题FAQ.md',    'md',  '2.8 KB',  '1/常见问题FAQ.md',    'completed', 2, 127, NULL, 'admin', '2026-12-02 10:00:00'),
(3, 2, '员工考勤制度.pdf',  'pdf', '156 KB',  '2/员工考勤制度.pdf',  'completed', 2, 158, NULL, 'admin', '2026-12-02 10:00:00'),
(4, 3, '后端架构设计.md',   'md',  '6.5 KB',  '3/后端架构设计.md',   'completed', 2, 231, NULL, 'admin', '2026-12-02 10:00:00');

INSERT INTO segments (id, knowledge_base_id, document_id, position, content, word_count, token_count, hit_count) VALUES
(1, 1, 1, 1, '辰光Agent平台是一个一站式 AI Agent 管理平台，支持模型管理、Prompt 编排、知识库 RAG、工具调用和 Agent 版本发布。登录后，管理员可在左侧导航栏进入各模块。', 92,  46, 7),
(2, 1, 1, 2, '快速创建第一个 Agent：进入「Agent 管理」点击「新建」，填写名称、选择绑定模型和知识库，配置系统提示词后保存即可。发布版本后可在对话测试中体验效果。',     79,  39, 4),
(3, 1, 2, 1, '如何重置密码？管理员可在「用户管理」中对指定用户执行重置密码操作，重置后密码为 123456，建议用户首次登录后修改。',                                       59,  29, 7),
(4, 1, 2, 2, '知识库支持哪些文件格式？目前支持 TXT、Markdown、PDF、DOCX、HTML、CSV 六种格式，单个文件建议不超过 10MB。',                                              68,  34, 4),
(5, 2, 3, 1, '公司实行标准工时制，工作日为周一至周五，上午 9:00 至下午 18:00，午休 12:00-13:30。迟到 30 分钟以内扣半天年假，超过 30 分钟计旷工半天。',              83,  41, 7),
(6, 2, 3, 2, '报销流程：员工在 OA 系统提交报销单，附发票原件照片，经部门主管审批后转交财务复核，一般 5 个工作日内到账。单次报销超过 5000 元需总监加签。',          75,  37, 4),
(7, 3, 4, 1, '后端采用 FastAPI + SQLAlchemy 2.0 异步架构，按模块划分 model/schema/repository/service/api 五层结构。数据库支持 MySQL 8.4，缓存使用 Redis，对象存储使用 MinIO。', 122, 61, 7),
(8, 3, 4, 2, '认证采用 JWT Bearer Token，登录态与验证码存储于 Redis。接口统一返回 ResponseSchema 结构 {code, message, data}，业务异常通过 BizException 抛出。',            109, 54, 4);

-- -----------------------------------------------------------------------------
-- 10. 工具（4 个）
-- -----------------------------------------------------------------------------
INSERT INTO tools (id, name, description, type, status, config, function_definition, call_count_7d, success_rate, avg_latency, created_by) VALUES
(1, '天气查询', '查询指定城市的实时天气信息', 'http_api', 'enabled',
 '{"method":"GET","url":"https://api.weather.example.com/current","headers":{"X-API-Key":"demo-key"}}',
 '{"name":"get_weather","description":"查询指定城市的天气","parameters":{"type":"object","properties":{"city":{"type":"string","description":"城市名称，如 北京"}},"required":["city"]}}',
 128, 98.50, 230, 'admin'),
(2, '网络搜索', '调用搜索引擎获取最新信息', 'http_api', 'enabled',
 '{"method":"POST","url":"https://api.search.example.com/v1/search"}',
 '{"name":"web_search","description":"搜索互联网信息","parameters":{"type":"object","properties":{"query":{"type":"string","description":"搜索关键词"},"num":{"type":"integer","description":"返回结果数","default":5}},"required":["query"]}}',
 356, 95.20, 480, 'admin'),
(3, '计算器', '执行数学表达式计算', 'builtin', 'enabled',
 '{"precision":10}',
 '{"name":"calculator","description":"计算数学表达式","parameters":{"type":"object","properties":{"expression":{"type":"string","description":"数学表达式，如 2+3*4"}},"required":["expression"]}}',
 89, 99.80, 12, 'admin'),
(4, '代码执行器', '在沙箱环境中执行 Python 代码并返回结果', 'builtin', 'disabled',
 '{"timeout":30,"memory_limit":"512M"}',
 '{"name":"run_code","description":"执行 Python 代码","parameters":{"type":"object","properties":{"code":{"type":"string","description":"Python 代码"}},"required":["code"]}}',
 0, 0.00, 0, 'admin');

-- -----------------------------------------------------------------------------
-- 11. Agent（4 个）+ 版本快照（4 个，各 1 个当前版本）
-- -----------------------------------------------------------------------------
INSERT INTO agents (id, name, description, type, status, model_id, config, success_rate, call_count_7d, version, created_by) VALUES
(1, '智能客服助手',     '基于知识库的智能客服，回答产品使用问题', 'conversation', 'active', 1,
 '{"system_prompt":"你是辰光Agent平台的智能客服助手，请基于知识库回答用户问题。","temperature":0.7,"max_tokens":2048,"knowledge_base":"产品帮助中心"}',
 96.80, 1240, 'v1.2', 'admin'),
(2, '代码审查助手',     '自动审查代码质量并给出改进建议',         'analysis',     'active', 9,
 '{"system_prompt":"你是资深代码审查专家，从正确性、性能、安全、可读性维度审查代码。","temperature":0.3,"max_tokens":4096}',
 92.30, 568,  'v1.0', 'admin'),
(3, '营销文案生成器',   '根据产品信息生成营销推广文案',           'creative',     'active', 6,
 '{"system_prompt":"你是资深营销文案编辑，擅长撰写吸引人的产品推广文案。","temperature":0.9,"max_tokens":1500}',
 88.50, 320,  'v1.1', 'admin'),
(4, '数据分析助手',     '帮助分析数据并生成可视化报告建议',       'analysis',     'draft',  3,
 '{"system_prompt":"你是数据分析专家，能够解读数据并给出业务洞察。","temperature":0.5,"max_tokens":3000}',
 0.00,  0,    'v0.1', 'admin');

INSERT INTO agent_versions (id, agent_id, version, config, changelog, is_current, published_by, published_at) VALUES
(1, 1, 'v1.2', '{"system_prompt":"你是辰光Agent平台的智能客服助手，请基于知识库回答用户问题。","temperature":0.7,"max_tokens":2048,"knowledge_base":"产品帮助中心"}', '初始发布版本', 1, 'admin', '2026-12-02 10:00:00'),
(2, 2, 'v1.0', '{"system_prompt":"你是资深代码审查专家，从正确性、性能、安全、可读性维度审查代码。","temperature":0.3,"max_tokens":4096}', '初始发布版本', 1, 'admin', '2026-12-02 10:00:00'),
(3, 3, 'v1.1', '{"system_prompt":"你是资深营销文案编辑，擅长撰写吸引人的产品推广文案。","temperature":0.9,"max_tokens":1500}', '初始发布版本', 1, 'admin', '2026-12-02 10:00:00'),
(4, 4, 'v0.1', '{"system_prompt":"你是数据分析专家，能够解读数据并给出业务洞察。","temperature":0.5,"max_tokens":3000}', '初始发布版本', 1, 'admin', '2026-12-02 10:00:00');

-- =============================================================================
-- 种子数据完成。核对查询（可选）：
--   SELECT COUNT(*) FROM permissions;              -- 期望 60
--   SELECT code, is_builtin FROM roles ORDER BY id; -- 期望 admin/operator/viewer，均 1
--   SELECT r.code, COUNT(*) FROM role_permissions rp
--     JOIN roles r ON r.id = rp.role_id GROUP BY r.code;  -- 期望 admin 9 / operator 6 / viewer 9
--   SELECT username, is_superuser FROM users ORDER BY id; -- 期望 admin 1 / operator 0 / viewer 0
-- =============================================================================
