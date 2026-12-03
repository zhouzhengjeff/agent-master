# RBAC 核心执行机制实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 落地 PRD §7.4 鉴权判定链与 §8.4 的 401/403 真实 HTTP 状态码约定：权限目录常量、`require_permission` 依赖工厂、统一鉴权异常、`roles.is_builtin` 字段迁移，以及 A15 权限表-路由一致性校验骨架。

**架构：** 新建 `src/core/permissions.py`（纯数据：权限目录与通配匹配）与 `src/core/security.py`（鉴权依赖工厂 + 鉴权专用异常）；`core/exceptions.py` 注册两个新异常处理器把 401/403 映射为真实 HTTP 状态码；`core/deps.py:get_current_user` 改抛鉴权异常。其余业务异常的"HTTP 200 + 业务码"行为不变。一致性测试维护一份"未挂权限路由白名单"，后续各模块计划书逐条将其清空。

**技术栈：** FastAPI（`Depends`、`HTTPException`）、SQLAlchemy 2.0 async、loguru、Alembic、pytest/httpx（来自 test-infra-plan）。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§7 权限模型、§8.1/8.4、§14、§19-4/5/16）。

**依赖计划：** `test-infra-plan.md`（conftest 的 `client`/`db` fixture、`login_as`）。

## 全局约束

- 分支命名 `Feat_xxx`（本计划建议 `Feat_RBAC_Core`）；提交单行中文摘要 + 署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- 统一响应体 `{code, message, data}`；**只有 401/403 使用真实 HTTP 状态码**，其余 BizException 维持 HTTP 200（PRD §8.4）。
- 默认拒绝按逐路由声明实现（§14.3 方案 1），**禁止**引入路径前缀式鉴权中间件；未匹配路径保持原生 404。
- 权限不写入 JWT，每请求实时查库（§7.4）。
- Python：PEP 8 / PEP 257、全类型提示；异步测试 `@pytest.mark.asyncio` / `@pytest_asyncio.fixture`。
- 不新增第三方依赖（jwt、fastapi 已有）。

## Review Focus

1. **缺失 Authorization 头**：`OAuth2PasswordBearer` 抛的是 FastAPI `HTTPException(401, "Not authenticated")`——必须也被规范化为 `{"code":401,"message":...,"data":null}` + 真实 401，否则前端 apiClient 拿到的 401 没有统一 body（Task 2 钉住）。
2. **过期 token**：`jwt.ExpiredSignatureError` 路径必须落到 401 而不是 500（Task 4 钉住）。
3. **通配语义**：持有 `agent:*` 满足任意 `agent:x`；`agent:read` 不满足 `agent:create`（§19-5，Task 1 钉住）。
4. **超级管理员旁路**：`is_superuser=true` 且无任何角色时仍放行（R1，Task 3 钉住）。
5. **权限实时性**：判定必须发生在请求时查库，而非解析 token 时（A10 的最小形态，Task 3 钉住；用户级集成形态在 user-plan）。

---

### Task 1: 权限目录常量与通配匹配

**Files:**
- Create: `src/core/permissions.py`
- Test: `test/test_permissions_catalog.py`

**Interfaces:**
- Produces:
  - `MODULES: tuple[str, ...]` — 9 个模块名（§7.1）
  - `PERMISSION_CATALOG: dict[str, tuple[str, str]]` — 60 条 `code -> (name, description)`
  - `def permission_satisfies(held: set[str], required: str) -> bool`

- [ ] **Step 1: 写失败测试** `test/test_permissions_catalog.py`

```python
def test_catalog_has_60_entries():
    assert len(PERMISSION_CATALOG) == 60          # 51 显式 + 9 通配

def test_all_wildcards_present():
    for m in MODULES:
        assert f"{m}:*" in PERMISSION_CATALOG

def test_reserved_codes_present():
    for c in ("user:reset", "model:set_default", "agent:test", "prompt:test"):
        assert c in PERMISSION_CATALOG            # §19-11 预留编码

def test_wildcard_satisfies_any_action_in_module():
    assert permission_satisfies({"agent:*"}, "agent:create") is True
    assert permission_satisfies({"agent:*"}, "agent:rollback") is True

def test_explicit_read_does_not_satisfy_write():
    assert permission_satisfies({"agent:read"}, "agent:create") is False
    assert permission_satisfies({"agent:read"}, "agent:read") is True

def test_other_module_not_satisfied():
    assert permission_satisfies({"agent:*"}, "user:create") is False
    assert permission_satisfies(set(), "agent:read") is False
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_permissions_catalog.py -v`
Expected: FAIL（ModuleNotFoundError: src.core.permissions）

- [ ] **Step 3: 实现 `src/core/permissions.py`**

`PERMISSION_CATALOG` 必须逐条使用下表（PRD §7.2，name 用中文、description 可空串；实现者按表录入即可，无需代码逻辑）：

| code | code | code |
|---|---|---|
| `user:read` `user:create` `user:update` `user:delete` `user:reset` `user:assign_role` `user:*` | `role:read` `role:create` `role:update` `role:delete` `role:assign_permission` `role:*` | `permission:read` `permission:create` `permission:update` `permission:delete` `permission:*` |
| `provider:read` `provider:create` `provider:update` `provider:delete` `provider:test` `provider:*` | `model:read` `model:create` `model:update` `model:delete` `model:set_default` `model:*` | `prompt:read` `prompt:create` `prompt:update` `prompt:delete` `prompt:publish` `prompt:rollback` `prompt:test` `prompt:*` |
| `knowledge:read` `knowledge:create` `knowledge:update` `knowledge:delete` `knowledge:upload` `knowledge:reindex` `knowledge:retrieval_test` `knowledge:*` | `tool:read` `tool:create` `tool:update` `tool:delete` `tool:test` `tool:*` | `agent:read` `agent:create` `agent:update` `agent:delete` `agent:publish` `agent:rollback` `agent:test` `agent:*` |

`permission_satisfies(held: set[str], required: str) -> bool`：命中显式点，或 `held` 含 `required` 所属模块的 `模块:*`。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_permissions_catalog.py -v`
Expected: 6 passed

- [ ] **Step 5: 提交**

```bash
git add src/core/permissions.py test/test_permissions_catalog.py
git commit -m "权限目录常量与通配匹配完成"   # 追加署名行
```

---

### Task 2: 鉴权异常与 401/403 状态码处理器

**Files:**
- Create: `src/core/security.py`（本任务只写异常类部分）
- Modify: `src/core/exceptions.py`（`register_exception_handlers` 内新增 3 个处理器）
- Test: `test/test_rbac_exceptions.py`

**Interfaces:**
- Produces:
  - `class AuthError(Exception)`（默认 `message="未登录或 token 已过期"`）
  - `class PermissionDeniedError(Exception)`（构造参数 `required: str`；`message` 默认为 `f"无权限执行该操作，缺少权限: {required}"`）
  - `register_exception_handlers` 新增处理器后：AuthError→HTTP 401、PermissionDeniedError→HTTP 403、FastAPI `HTTPException` 中 **status==401** 的规范化为统一 body；其余 HTTPException 维持 FastAPI 默认 JSON（`{"detail": ...}`）不变。

- [ ] **Step 1: 写失败测试** `test/test_rbac_exceptions.py`

用独立探针 app（不 import `src.main`，避免其它路由干扰）：

```python
# 探针 app 组装方式（写进测试文件顶部 helper）：
#   app = FastAPI(); register_exception_handlers(app)
#   @app.get("/probe-auth")   -> raise AuthError()
#   @app.get("/probe-perm")   -> raise PermissionDeniedError("agent:create")
#   @app.get("/probe-oauth")  -> 依赖 OAuth2PasswordBearer(tokenUrl="x") 且不带 Authorization 头调用
#   @app.get("/probe-404-like")-> raise HTTPException(status_code=404, detail="Not Found")  # 对照组
# 断言：
def test_auth_error_returns_http_401_unified_body():
    # r.status_code == 401; r.json() == {"code": 401, "message": "未登录或 token 已过期", "data": None}

def test_permission_denied_returns_http_403_with_required_code():
    # r.status_code == 403; r.json()["code"] == 403; "agent:create" in r.json()["message"]   # A2

def test_missing_header_oauth_401_is_normalized():
    # 不带 Authorization 调 /probe-oauth -> r.status_code == 401
    # r.json() == {"code": 401, "message": ..., "data": None}（message 内容不限，key 必须是 code/message/data）

def test_other_http_exception_keeps_fastapi_default():
    # /probe-404-like -> r.status_code == 404 且 body 仍是 {"detail": "Not Found"}（§8.4 改动范围仅两类）
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_rbac_exceptions.py -v`
Expected: FAIL（AuthError 未定义）

- [ ] **Step 3: 实现**

`src/core/security.py` 顶部定义两个异常类；`src/core/exceptions.py` 中 `register_exception_handlers` 内新增：
- `@app.exception_handler(AuthError)` → `JSONResponse(401, {"code":401,"message":exc.message,"data":None})`
- `@app.exception_handler(PermissionDeniedError)` → `logger.warning(f"403 越权: path=..., 需要权限=...")`（§14-2 最小审计）后返回 `JSONResponse(403, {"code":403,"message":exc.message,"data":None})`
- `@app.exception_handler(HTTPException)` → 仅当 `exc.status_code == 401` 返回统一 401 body；否则返回与 FastAPI 默认一致的 `JSONResponse(exc.status_code, {"detail": exc.detail})`。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_rbac_exceptions.py -v`
Expected: 4 passed

- [ ] **Step 5: 提交**

```bash
git add src/core/security.py src/core/exceptions.py test/test_rbac_exceptions.py
git commit -m "401/403 真实状态码与统一鉴权异常完成"   # 追加署名行
```

---

### Task 3: 鉴权判定链与 require_permission 依赖工厂

**Files:**
- Modify: `src/core/security.py`（追加判定函数与工厂）
- Test: `test/test_rbac_checker.py`

**Interfaces:**
- Produces:
  - `DECLARED_PERMISSIONS: set[str]`（模块级集合，`require_permission` 创建时登记 code，供 Task 6 一致性校验）
  - `def has_permission(user: User, required: str) -> bool`
  - `def require_permission(code: str) -> Callable`：返回 async 依赖，行为 = `get_current_user` 之后做权限判定；返回的依赖函数带属性 `required_permission: str = code`（供路由扫描识别）。
  - `CurrentUser = Annotated[User, Depends(get_current_user)]`（login-only 路由用）

- [ ] **Step 1: 写失败测试** `test/test_rbac_checker.py`

探针 app + conftest 的 `db` fixture（override `get_db`），造三种用户（密码均 `hash_password("123456")`）：
- `su`：`is_superuser=True`，无角色；
- `op`：角色持 `agent:*`；
- `vw`：角色持 `agent:read`；
- `multi`：两角色，分别持 `agent:read` 与 `prompt:*`。

探针路由：`GET /probe-agent-create` → `require_permission("agent:create")`；`GET /probe-agent-read` → `require_permission("agent:read")`。请求携带手工构造的 token（`encode_jwt({"sub": str(user.id)})`）。

```python
def test_superuser_without_roles_passes():          # R1 旁路
def test_wildcard_role_can_create():                # op -> probe-agent-create == 200
def test_viewer_cannot_create_gets_403():           # vw -> 403, "agent:create" in message
def test_viewer_can_read():                         # vw -> probe-agent-read == 200
def test_multi_role_union():                        # multi -> agent:read 200 且 prompt:* 探针 200、user:create 403
def test_permission_change_takes_effect_without_relogin():
    # 用 vw 的 token 调 create -> 403；随后给 vw 的角色追加 agent:* 权限行并 commit；
    # 同一 token 再调 create -> 200（实时查库，A10 最小形态）
def test_factory_registers_code_in_declared_permissions():
    require_permission("knowledge:upload")
    assert "knowledge:upload" in DECLARED_PERMISSIONS
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_rbac_checker.py -v`
Expected: FAIL（require_permission 未定义）

- [ ] **Step 3: 实现**

`src/core/security.py` 追加：
- `has_permission`：`user.is_superuser` 为 True 直接 True；否则汇总 `user.roles[*].permissions[*].code` 为 set，调用 `permission_satisfies`（§7.4；`lazy="selectin"` 已保证无 N+1，禁止循环内查库——§14-1）。
- `require_permission(code)`：记录 `code` 进 `DECLARED_PERMISSIONS`；返回 async 闭包 `(user: User = Depends(get_current_user)) -> User`，判定失败 `raise PermissionDeniedError(code)`，通过则返回 user；给闭包设置 `required_permission = code` 属性。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_rbac_checker.py -v`
Expected: 7 passed

- [ ] **Step 5: 提交**

```bash
git add src/core/security.py test/test_rbac_checker.py
git commit -m "RBAC 鉴权判定链与权限依赖工厂完成"   # 追加署名行
```

---

### Task 4: get_current_user 改抛 AuthError（真实 401）

**Files:**
- Modify: `src/core/deps.py`（`get_current_user` 内 3 处 `BizException(code=401, ...)` → `AuthError(...)`；删除调试 print）
- Test: `test/test_auth_required.py`

**Interfaces:**
- Consumes: Task 2 的 `AuthError`、Task 3 的探针组装方式。
- Produces: `get_current_user` 失败路径统一抛 `AuthError`（对外 HTTP 401）。业务代码其它位置不得再抛 `BizException(code=401)`。

- [ ] **Step 1: 写失败测试** `test/test_auth_required.py`

探针路由 `GET /probe-me` → `CurrentUser` 依赖：

```python
def test_invalid_token_returns_http_401():
    # "Bearer not-a-jwt" -> status 401, body {"code":401,...}
def test_expired_token_returns_http_401_not_500():
    # 手工 jwt.encode 一个 exp 已过期的 token（jwt 库直接构造）-> 401
def test_deleted_user_token_returns_http_401():
    # 合法 token 但库中删除该用户 -> 401 "用户不存在"
def test_inactive_user_token_returns_http_401():
    # is_active=False 的用户 -> 401 "账号已被禁用"
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_auth_required.py -v`
Expected: FAIL（status 200 而非 401——现行 BizException 行为）

- [ ] **Step 3: 实现**

替换 `deps.py` 中三处 401 异常为 `AuthError`（message 保持原文案）。全库检查确认无其它 `BizException(code=401` 残留：`grep -rn "code=401" src/` 应为 0 命中。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_auth_required.py -v`
Expected: 4 passed

- [ ] **Step 5: 提交**

```bash
git add src/core/deps.py test/test_auth_required.py
git commit -m "未登录判定改为真实 HTTP 401"   # 追加署名行
```

---

### Task 5: roles.is_builtin 字段与 Alembic 迁移

**Files:**
- Modify: `src/modules/role/model.py`（`Role` 新增字段）
- Create: `alembic/versions/<autogenerate 生成>.py`
- Test: `test/test_role_builtin.py`

**Interfaces:**
- Produces: `Role.is_builtin: Mapped[bool]`（`mapped_column(default=False, comment="是否系统内置角色")`）。本任务不改 schema/api（role-plan 负责）。

- [ ] **Step 1: 写失败测试** `test/test_role_builtin.py`

```python
def test_role_model_has_is_builtin_column():
    assert "is_builtin" in Role.__table__.columns

def test_new_role_defaults_to_not_builtin(db):
    # db.add(Role(code="hr", name="HR")) commit 后 is_builtin is False
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_role_builtin.py -v`
Expected: FAIL（column 不存在）

- [ ] **Step 3: 实现模型字段 + 生成并应用迁移**

1. `role/model.py` 加字段。
2. `alembic revision --autogenerate -m "roles表新增is_builtin字段"`（alembic env 复用 `settings.DATABASE_URL`，会打到开发库——这是期望行为，本迁移即生产路径）。
3. `alembic upgrade head`。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_role_builtin.py -v`
Expected: 2 passed（conftest 的 create_all 基于最新模型，天然含新列）

再验证迁移链：`alembic heads` 只有一个 head。

- [ ] **Step 5: 提交**

```bash
git add src/modules/role/model.py alembic/versions/
git commit -m "roles表新增is_builtin字段迁移"   # 追加署名行
```

---

### Task 6: 权限声明一致性校验（A15 骨架 + 默认拒绝棘轮）

**Files:**
- Create: `test/test_rbac_consistency.py`

**Interfaces:**
- Consumes: `DECLARED_PERMISSIONS`（Task 3）、`PERMISSION_CATALOG`（Task 1）、`src.main.app`。
- Produces: 测试文件中的常量 `PUBLIC_ROUTES`、`LOGIN_ONLY_ROUTES`、`UNPROTECTED_ALLOWLIST`——后续每个模块计划书都必须删除自己前缀对应的条目，全部清空之日即 §8.1 默认拒绝全覆盖达成之日（A15 硬门禁）。

- [ ] **Step 1: 写测试** `test/test_rbac_consistency.py`

```python
PUBLIC_ROUTES = {("GET", "/health"), ("GET", "/api/v1/captcha"),
                 ("POST", "/api/v1/captcha"), ("POST", "/api/v1/auth/login")}
LOGIN_ONLY_ROUTES = {("GET", "/api/v1/users/me")}          # auth-plan 合入后加入 ("GET","/api/v1/auth/me")

# UNPROTECTED_ALLOWLIST: 当前（本计划完成时）尚无鉴权声明的 (method, path) 全集，
# 按 src/main.py 路由注册 + 各模块 api.py 逐一枚举填入（约 70 条）。
# 每个业务/系统模块计划书在挂权限任务中删除自己全部条目；最终必须为空。

def test_declared_codes_are_subset_of_catalog():
    # DECLARED_PERMISSIONS ⊆ PERMISSION_CATALOG 的 key 集合        # A15 前半

def test_every_api_route_is_classified(app):
    # 遍历 app.routes（APIRoute），(method, path) 必须落在
    # PUBLIC_ROUTES ∪ LOGIN_ONLY_ROUTES ∪ UNPROTECTED_ALLOWLIST ∪ 已挂 required_permission 的路由；
    # 依赖扫描：递归 route.dependant.dependencies 找带 required_permission 属性或 get_current_user 的依赖。
    # 断言：allowlist 之外的 /api/v1/** 路由全部已挂权限声明。

def test_wildcards_in_catalog_use_module_prefixes():
    # catalog 中每个 "*" 条目前缀 ∈ MODULES
```

- [ ] **Step 2: 运行确认通过（此刻 allowlist 收录全部未挂权限路由）**

Run: `pytest test/test_rbac_consistency.py -v`
Expected: 3 passed

- [ ] **Step 3: 提交**

```bash
git add test/test_rbac_consistency.py
git commit -m "权限目录与路由声明一致性校验骨架"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `grep -rn "code=401" src/` 零命中；`grep -rn "require_permission" src/` 仅 security.py（P2 阶段业务模块尚未接线，属预期）。
- [ ] 探针测试证明：无角色 superuser 放行、通配满足、403 message 含权限点、权限变更即时生效。
- [ ] `alembic heads` 单 head；开发库 `roles` 表已含 `is_builtin`。
- [ ] `test_rbac_consistency.py` 通过且 UNPROTECTED_ALLOWLIST 条目数与当前未挂权限路由数一致（不多不少）。
