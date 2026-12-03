# Auth 模块（/auth/me 与访问控制白名单收尾）实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 新增 `GET /api/v1/auth/me`（返回当前用户的角色与权限编码集合，作为前端权限数据的唯一来源），并把 auth/captcha 路由正式归入"公开/仅登录"白名单（PRD §8.1-②、§8.2）。

**架构：** `/auth/me` 挂在 auth 模块（`Depends(get_current_user)`，不挂权限点——PRD §8.1 明确理由：operator 无任何 user/role/permission 权限，必须仍能取到自己）。权限通配展开函数放在 `src/core/permissions.py`，供后端返回 `expanded_permissions` 复用；前端有同构 TS 实现（frontend-rbac-plan）。

**技术栈：** FastAPI、SQLAlchemy async、pytest/httpx。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§7.4、§8.1、§8.2、§9.1）。

**依赖计划：** `test-infra-plan.md`、`rbac-core-plan.md`、`seed-data-plan.md`。

## 全局约束

- 分支 `Feat_RBAC_Auth`；提交单行中文摘要 + 署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- `/auth/me` 属"仅登录"分类：可 `CurrentUser`，**禁止**挂 `require_permission`。
- 401 走 `AuthError`/统一 body（rbac-core 已就绪）；响应体仍为 `ResponseSchema` 包裹。
- 通配按原样返回 + 另附展开列表（§8.2），两者都在响应里。
- 一致性测试白名单必须同步更新（A15 棘轮）：auth/captcha 路由从 UNPROTECTED_ALLOWLIST 移除，`LOGIN_ONLY_ROUTES` 增加 `("GET", "/api/v1/auth/me")`。

## Review Focus

1. **operator 取自身权限不 403**：它是前端可见性层的生命线（§8.1 括注理由），Task 1 钉住。
2. **通配返回与展开并存**：`permissions` 原样含 `agent:*`，`expanded_permissions` 含展开后的显式点全集，两者语义不同不可互相替代（§8.2，Task 1 钉住）。
3. **无角色用户**：新用户未分配角色且 viewer 已被删除时（§6.3），`/auth/me` 必须返回空权限而不是 500（Task 1 钉住）。
4. **过期 token**：`/auth/me` 的 401 必须是真实 401（前端启动依赖它清 token，Task 1 钉住）。
5. **超级管理员无角色也可见**：`roles=[]` 时 expanded 权限不应误导前端为"无权限"——响应中 `is_superuser` 字段必须存在（Task 1 钉住）。

---

### Task 1: GET /auth/me

**Files:**
- Modify: `src/modules/auth/schema.py`（新增 `MeRole`、`MeResponse`）
- Modify: `src/modules/auth/service.py`（新增 `get_me`）
- Modify: `src/modules/auth/api.py`（新增路由）
- Modify: `src/core/permissions.py`（新增 `expand_permissions`）
- Test: `test/test_auth_me.py`

**Interfaces:**
- Consumes: `CurrentUser`（rbac-core）、seed 后的三角色演示用户、`permission_satisfies` 所在的 catalog。
- Produces:
  - `def expand_permissions(held: set[str]) -> list[str]`（`src/core/permissions.py`；把每个 `模块:*` 展开为目录中该模块全部显式编码，去重排序）
  - `class MeRole(BaseModel): id: int; code: str; name: str; is_builtin: bool`
  - `class MeResponse(BaseModel): id: int; username: str; email: str; is_superuser: bool; roles: list[MeRole]; permissions: list[str]; expanded_permissions: list[str]`（`permissions` = 角色权限编码原样并集，排序去重）
  - `AuthService.get_me(user: User) -> MeResponse`

- [ ] **Step 1: 写失败测试** `test/test_auth_me.py`

复用 `login_as`（seed 通过 `seed_auth(db)` 预置）：

```python
async def test_operator_self_permissions_ok(client, db):
    await seed_auth(db)
    headers = await login_as(client, "operator")
    r = await client.get("/api/v1/auth/me", headers=headers)
    assert r.status_code == 200
    data = r.json()["data"]
    assert "agent:*" in data["permissions"]
    assert "agent:create" in data["expanded_permissions"]
    assert "user:create" not in data["expanded_permissions"]
    assert data["roles"][0]["code"] == "operator"

async def test_admin_superuser_flags(client, db):
    # admin 登录 -> data["is_superuser"] is True

async def test_viewer_permissions_are_read_only(client, db):
    # viewer 登录 -> permissions == 9 个 "模块:read"（无 "*"）

async def test_anonymous_returns_http_401(client):
    # 无 Authorization -> 401 且 body {"code":401,...}

async def test_expired_token_returns_http_401(client, db):
    # 手工构造过期 token -> 401（Review Focus 4）

async def test_user_without_roles_ok(client, db):
    # 建一个无角色用户登录 -> 200; roles == []; permissions == []
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_auth_me.py -v`
Expected: FAIL（路由 404 / expand_permissions 不存在）

- [ ] **Step 3: 实现**

- `expand_permissions`：遍历 catalog keys，对每个 held 通配取该模块全部显式编码（`code != f"{module}:*"`），并入显式命中，`sorted(set(...))`。
- `get_me`：`permissions = sorted({p.code for r in user.roles for p in r.permissions})`；`expanded_permissions = expand_permissions(set(permissions))`；roles 映射为 MeRole（依赖 `Role.is_builtin`）。
- api：`@router.get("/me", response_model=ResponseSchema[MeResponse], summary="当前用户身份与权限")`，参数 `user: CurrentUser`（从 `src.core.security` 导入），调用 `svc.get_me(user)`。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_auth_me.py -v`
Expected: 6 passed

- [ ] **Step 5: 更新一致性白名单并提交**

`test/test_rbac_consistency.py`：`LOGIN_ONLY_ROUTES` 增加 `("GET", "/api/v1/auth/me")`；从 UNPROTECTED_ALLOWLIST 删除 auth/captcha 全部条目（login/captcha 在 PUBLIC_ROUTES，/auth/me 在 LOGIN_ONLY）。

Run: `pytest test/test_rbac_consistency.py -v` → PASS
`test/test_auth_required.py` → 仍 PASS（回归）。

```bash
git add src/modules/auth/ src/core/permissions.py test/test_auth_me.py test/test_rbac_consistency.py
git commit -m "新增 /auth/me 权限身份接口"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `/auth/me` 响应含 `is_superuser`、`permissions`（原样含通配）、`expanded_permissions`（无通配）。
- [ ] operator 视角取自身权限 200（前端可见性数据源打通）。
- [ ] 一致性测试中 auth 模块不再有 allowlist 条目。
