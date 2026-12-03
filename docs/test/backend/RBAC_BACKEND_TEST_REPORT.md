# RBAC 后端单元测试报告

| 项 | 内容 |
|---|---|
| 报告日期 | 2026-12-03 |
| 测试范围 | RBAC 权限控制后端（核心机制 + 种子数据 + 全模块接线 + 一致性校验） |
| 规格基线 | `docs/prd/PROJECT_PRD_V3.md`、`docs/design/plans/*.md`（14 份计划书） |
| 运行环境 | Windows 11 / Python 3.15.2 / pytest 9.2.0 / pytest-asyncio 1.4.1 / httpx |
| 结果汇总 | **67 passed，1 skipped，0 failed**（耗时 2 分 28 秒） |

---

## 1. 执行结果

```
pytest test/ -q
67 passed, 1 skipped, 17 warnings in 148.44s
```

skipped 的 1 条为 `test_file_uploader.py::test_upload`——MinIO 外部集成用例，依赖真实
MinIO 服务（localhost:9000）与本机示例文件，按 test-infra-plan「测试不得依赖 Docker/MinIO」
的全局约束改为不可达时自动跳过，不属于 RBAC 范围。

## 2. 测试文件与用例分布

| 测试文件 | 用例数 | 覆盖内容 |
|---|---|---|
| `test/test_permissions_catalog.py` | 11 | 权限目录 60 条、通配语义、预留编码、expand_permissions 展开 |
| `test/test_rbac_exceptions.py` | 4 | AuthError→HTTP 401、PermissionDeniedError→HTTP 403（含权限点）、OAuth2 401 规范化、其余 HTTPException 保持 FastAPI 默认 |
| `test/test_rbac_checker.py` | 7 | R1 超管旁路、通配满足、viewer 403 含编码、多角色并集、权限实时生效（A10 最小形态）、DECLARED_PERMISSIONS 登记 |
| `test/test_smoke.py` | 3 | /health、A14（不存在路径 404 不踢登录）、登录返回 token |
| `test/test_seed_auth.py` | 5 | 目录换血 upsert、旧编码定向清理、自定义权限保留、内置矩阵、幂等重跑、演示账号 |
| `test/test_demo_login.py` | 1 | admin/operator/viewer 三演示账号登录 |
| `test/test_rbac_consistency.py` | 4 | A15 一致性三断言 + 受保护路由精确计数（72 条） |
| `test/test_rbac_modules.py` | 25 | A1–A12 模块级验收（见 §3） |
| `test/test_jwt.py` 等（既有） | 7 | JWT、密码哈希、异步样例（回归） |

## 3. PRD §13 验收标准映射（A1–A15）

| # | 场景 | 预期 | 证据（测试用例） | 结果 |
|---|---|---|---|---|
| A1 | 未登录 `DELETE /agents/1` | HTTP 401 | `test_anonymous_write_routes_return_401`（11 个模块全量） | ✅ |
| A2 | viewer 写操作 | 403 + message 含权限点 | `test_viewer_write_routes_403_with_required_code` | ✅ |
| A3 | operator 业务操作 | 成功 | `test_operator_provider_full_lifecycle`、`test_operator_agent_create_and_read` | ✅ |
| A4 | operator 分配角色 | 403 | `test_viewer_write_routes_403_with_required_code`（user:assign_role）、`test_operator_system_routes_403` | ✅ |
| A5 | admin 全接口成功 | 成功 | `test_admin_superuser_all_modules_ok` | ✅ |
| A6/A7 | 前端可见性 | 人工演示 | 属 frontend-rbac-plan 范围（本次为后端批次） | — |
| A8 | 删除内置 admin 角色 | 403"内置管理员角色受保护" | `test_delete_builtin_admin_role_returns_403` | ✅ |
| A9 | 新用户默认 viewer | 只读视角 | `test_created_user_defaults_to_viewer`、`test_default_viewer_user_is_read_only` | ✅ |
| A10 | 权限实时生效（不重登录） | 改角色后立即生效 | `test_role_change_takes_effect_without_relogin`、`test_permission_change_takes_effect_without_relogin` | ✅ |
| A11 | 删除最后超管 | 400 业务拒绝 | `test_delete_last_superuser_rejected`、`test_delete_one_of_two_superusers_ok` | ✅ |
| A12 | 过期 token | HTTP 401 | `test_expired_token_returns_http_401` | ✅ |
| A13 | Mock 三视角 | 人工演示 | 属 frontend-rbac-plan 范围 | — |
| A14 | 不存在接口 404 不踢登录 | 404 | `test_unmatched_route_is_404_not_401` | ✅ |
| A15 | 声明权限 ⊆ 权限目录 + 全路由分类 | 一致 | `test_declared_codes_are_subset_of_catalog`、`test_every_api_route_is_classified`、`test_protected_route_count_matches_expectation` | ✅ |

## 4. 保护规则测试覆盖（PRD §7.5）

| 规则 | 测试用例 | 结果 |
|---|---|---|
| R1 超管旁路（无角色也放行） | `test_superuser_without_roles_passes` | ✅ |
| R2 内置 admin 角色不可删/权限集合不可改；改名允许；operator/viewer 可改可删 | `test_delete_builtin_admin_role_returns_403`、`test_modify_builtin_admin_permissions_returns_403_and_unchanged`、`test_builtin_admin_rename_is_allowed`、`test_operator_viewer_roles_modifiable_and_deletable` | ✅ |
| R3 admin 角色授予/移除仅超管可执行（双向） | `test_non_superuser_cannot_assign_admin_role`、`test_superuser_can_assign_and_remove_admin_role` | ✅ |
| R4 不可删除最后一个超级管理员（边界=最后一个） | `test_delete_last_superuser_rejected`、`test_delete_one_of_two_superusers_ok` | ✅ |
| R5 未登录 → HTTP 401 | `test_anonymous_write_routes_return_401` 等 | ✅ |
| R6 无权限 → HTTP 403 + 权限点 | `test_viewer_write_routes_403_with_required_code` | ✅ |
| R7 请求体不接受 is_superuser | schema 无该字段（代码审查）；R4 测试间接验证 | ✅ |

## 5. 关键实现验证点

1. **401/403 真实 HTTP 状态码**：缺失 Authorization 头（OAuth2PasswordBearer 401）被规范化为统一 body `{"code":401,...}`；其余 HTTPException（如 404）保持 `{"detail": ...}` 不变（§8.4 改动范围仅两类）。
2. **通配语义**（§19-5）：`agent:*` 满足任意 `agent:x`；`agent:read` 不满足 `agent:create`；跨模块不满足。
3. **权限实时查库**：`get_current_user` 每请求 `selectinload` 单查询加载用户+角色+权限（§14-1 每请求至多一次加载，无 N+1）；权限不写入 JWT。
4. **种子幂等**：重跑计数一致；旧 4 个显式编码（user:list/role:list/role:assign/permission:list）删除且绑定连带清理；自定义权限（hr:read）保留（§8.5-2）；既有 admin 用户不重置密码。
5. **默认拒绝棘轮**：78 条路由中 72 条受保护（逐路由 `require_permission`）、4 条公开（/health、GET/POST /captcha、/auth/login）、2 条仅登录（/users/me、/auth/me）——无中间态。

## 6. 修复的既有问题（本批次顺带）

| 问题 | 修复 |
|---|---|
| `test_jwt.py::test_my_token` 硬编码 token 已过期（exp=2026-03-17） | 改为动态构造 token；同时适配 PyJWT 2.10+ 的 sub 必须为 string 的 RFC 7519 校验 |
| `get_current_user` 用 `db.get()` 遇身份映射缓存触发同步懒加载（MissingGreenlet） | 改为 `selectinload` 显式预加载的单查询 |
| `roles` 表迁移在 SQLite 上 ADD COLUMN NOT NULL 失败 | 迁移脚本补 `server_default=sa.text('0')` |
| `/health` 注册在 `create_app()` 之外导致测试 app 拿不到该路由 | 移入 `create_app()` |
| `user/api.py` 路由函数 `get_current_user` 遮蔽同名导入（user-plan Review Focus 6） | 改名 `read_me` |
| 知识库 `create_kb` 不传 `current_user` 导致 `created_by` 恒为 None | 路由注入 `CurrentUser` 并传 `current_user=str(user.id)` |

## 7. 遗留与说明

- 前端 A6/A7/A13（菜单/按钮可见性、Mock 三视角）按计划书属 `frontend-rbac-plan`，以人工演示验收，不在本报告范围。
- `test_file_uploader` 保持 skip 策略；若需启用，启动 `docker compose -f docker/docker-compose.yaml up -d` 后重跑。
- pytest-asyncio 的 loop-scope deprecation warning 为上游提示，不影响结果，后续可设 `asyncio_default_fixture_loop_scope` 消除。
