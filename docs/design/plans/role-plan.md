# 角色模块 RBAC 接线与内置保护实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 为角色模块 7 个路由挂接权限点，实现 R2（内置 `admin` 角色不可删除、权限集合不可修改），并把 `is_builtin` 透出到 `RoleRead` 供前端显示"内置"徽标。

**架构：** 鉴权在 api 层用 `require_permission`；R2 规则落在 `role/service.py`（数据不变量），判定依据 rbac-core 已迁移的 `Role.is_builtin` 字段与 `code == "admin"`。

**技术栈：** FastAPI Depends、SQLAlchemy async、pytest/httpx。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§6.1、§7.5 R2、§8.2、§9.5、§13 A8）。

**依赖计划：** `test-infra-plan.md`、`rbac-core-plan.md`（`Role.is_builtin` 已迁移）、`seed-data-plan.md`（内置标记已写入）。

## 全局约束

- 分支 `Feat_RBAC_Role`；提交单行中文摘要 + 署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- R2 违反 → **HTTP 403**，message 必须含 `内置管理员角色受保护`（§7.5 表：这是授权类拒绝，走真实 403，不是 HTTP 200 业务码族）。
- R2 的保护对象固定为 `code == "admin"` 的内置角色；`operator`/`viewer` **可**改名、可删、可改权限（§6.1、§7.4）——过严即为缺陷。
- `RoleUpdate`（`name`/`description`）对内置 admin 角色同样拒绝修改？——**否**：§7.5 R2 只约束"删除"与"权限集合修改"。`PUT /roles/{id}`（改名/改描述）对 admin 角色**允许**通过（§8.2 只列了 DELETE 与 `/{id}/permissions` 两条受 R2 约束的接口）。本计划按此实现，不得自行扩大保护面。
- 挂权后删除 `test/test_rbac_consistency.py` 中 role 的 allowlist 条目。

## 路由 → 权限映射

| 方法 + 路径（`src/modules/role/api.py`） | 权限点 |
|---|---|
| `GET /roles/search` | `role:read` |
| `GET /roles/` | `role:read` |
| `GET /roles/{role_id}` | `role:read` |
| `POST /roles` | `role:create` |
| `PUT /roles/{role_id}` | `role:update` |
| `DELETE /roles/{role_id}` | `role:delete` |
| `PUT /roles/{role_id}/permissions` | `role:assign_permission` |

## Review Focus

1. **保护只针对 admin，不针对 operator/viewer**：管理员必须仍能调整 operator 权限、仍能删除 viewer 角色（§6.1、§7.4 明确 operator/viewer 可改可删）——Task 2 钉住（过严会让权限矩阵无法维护）。
2. **admin 角色的权限集合修改必须 403，且发生在写库之前**：不能有"部分写入后才发现受保护"的中间态——Task 2 钉住（失败后 admin 权限集合逐条不变）。
3. **超级管理员也不能绕过 R2**：R1 让 superuser 通过鉴权，但 R2 是数据不变量，admin 自己删 admin 角色同样必须 403（A8 用的正是 admin 登录）——Task 2 钉住。
4. **viewer 可读角色列表**（§19-3）：viewer 对三个读路由必须 200，对四个写路由必须 403——Task 1 钉住。
5. **`is_builtin` 必须出现在列表与详情响应**：否则前端无法隐藏 admin 角色的删除/编辑按钮（§9.5）——Task 3 钉住。

---

### Task 1: 挂接权限点（TDD）

**Files:**
- Modify: `src/modules/role/api.py`
- Test: `test/test_role_rbac.py`

**Interfaces:**
- Consumes: `require_permission`、`seed_auth`、`login_as`。
- Produces: 无新对外接口。

- [ ] **Step 1: 写失败测试** `test/test_role_rbac.py`

```python
READ_ROUTES = ["/api/v1/roles/search", "/api/v1/roles/", "/api/v1/roles/1"]

async def test_anonymous_write_routes_return_401(client, db):
    await seed_auth(db)
    # POST /roles、PUT /roles/1、DELETE /roles/1、PUT /roles/1/permissions -> 全部 401

async def test_viewer_reads_ok_writes_403(client, db):                                 # §19-3 / A2 变体
    headers = await login_as(client, "viewer")
    for path in READ_ROUTES:
        assert (await client.get(path, headers=headers)).status_code == 200
    r = await client.post("/api/v1/roles", json={"code":"hr","name":"HR"}, headers=headers)
    assert r.status_code == 403 and "role:create" in r.json()["message"]
    assert (await client.put("/api/v1/roles/1", json={"name":"x"}, headers=headers)).status_code == 403
    assert (await client.delete("/api/v1/roles/1", headers=headers)).status_code == 403
    pr = await client.put("/api/v1/roles/1/permissions", json={"permission_ids":[1]}, headers=headers)
    assert pr.status_code == 403 and "role:assign_permission" in pr.json()["message"]

async def test_operator_all_role_routes_403(client, db):
    # operator 无任何 role:* 权限：7 个路由全部 403

async def test_admin_creates_custom_role_and_assigns_permissions(client, db):          # A5 / §6.2
    headers = await login_as(client, "admin")
    created = await client.post("/api/v1/roles", json={"code":"hr","name":"HR","description":"仅人事"}, headers=headers)
    assert created.status_code == 200
    rid = created.json()["data"]["id"]
    perms = (await client.get("/api/v1/permissions/", headers=headers)).json()["data"]
    user_read = next(p["id"] for p in perms if p["code"] == "user:read")
    put = await client.put(f"/api/v1/roles/{rid}/permissions", json={"permission_ids":[user_read]}, headers=headers)
    assert put.status_code == 200
    assert {p["code"] for p in put.json()["data"]["permissions"]} == {"user:read"}
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_role_rbac.py -v`
Expected: FAIL（viewer/operator 写请求 200）

- [ ] **Step 3: 按映射表逐路由加 `dependencies=[Depends(require_permission("<编码>"))]`**

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_role_rbac.py -v`
Expected: 4 passed

- [ ] **Step 5: 提交**

```bash
git add src/modules/role/api.py test/test_role_rbac.py
git commit -m "角色模块权限点挂接完成"   # 追加署名行
```

---

### Task 2: R2 —— 内置 admin 角色保护

**Files:**
- Modify: `src/modules/role/service.py`（`delete_role`、`assign_permissions`）
- Test: `test/test_role_rbac.py`

- [ ] **Step 1: 写失败测试**

```python
async def test_delete_builtin_admin_role_returns_403(client, db):
    await seed_auth(db)
    headers = await login_as(client, "admin")
    roles = (await client.get("/api/v1/roles/", headers=headers)).json()["data"]
    admin_role_id = next(r["id"] for r in roles if r["code"] == "admin")
    r = await client.delete(f"/api/v1/roles/{admin_role_id}", headers=headers)
    assert r.status_code == 403 and "内置管理员角色受保护" in r.json()["message"]      # A8
    # 保护不可绕过：admin 用户是 is_superuser，仍然 403                                # Review Focus 3

async def test_modify_builtin_admin_permissions_returns_403_and_unchanged(client, db):
    headers = await login_as(client, "admin")
    admin_role_id = ...
    before = {p["code"] for p in (await client.get(f"/api/v1/roles/{admin_role_id}", headers=headers)).json()["data"]["permissions"]}
    perms = (await client.get("/api/v1/permissions/", headers=headers)).json()["data"]
    r = await client.put(f"/api/v1/roles/{admin_role_id}/permissions",
                         json={"permission_ids":[next(p["id"] for p in perms if p["code"]=="user:read")]}, headers=headers)
    assert r.status_code == 403 and "内置管理员角色受保护" in r.json()["message"]
    after = {p["code"] for p in (await client.get(f"/api/v1/roles/{admin_role_id}", headers=headers)).json()["data"]["permissions"]}
    assert after == before                                                            # Review Focus 2

async def test_builtin_admin_rename_is_allowed(client, db):
    # PUT /roles/{admin_role_id} json={"name":"平台管理员"} -> 200（§8.2 未把该接口纳入 R2）  # Global Constraints

async def test_operator_role_and_viewer_role_are_modifiable_and_deletable(client, db):
    headers = await login_as(client, "admin")
    viewer_role_id = next(r["id"] for r in roles if r["code"] == "viewer")
    assert (await client.put(f"/api/v1/roles/{viewer_role_id}", json={"name":"只读访客"}, headers=headers)).status_code == 200
    assert (await client.delete(f"/api/v1/roles/{viewer_role_id}", headers=headers)).status_code == 200   # Review Focus 1
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_role_rbac.py -k builtin -v`
Expected: FAIL（当前无保护，删除成功）

- [ ] **Step 3: 实现**

`RoleService` 新增私有 `_guard_builtin_admin(role: Role) -> None`：当 `role.is_builtin and role.code == "admin"` 时 `raise PermissionDeniedError("内置管理员角色受保护")`。在 `delete_role` 与 `assign_permissions` 取到角色后立即调用（在任何写操作之前）。`update_role` 不加该守卫（按 Global Constraints）。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_role_rbac.py -v`
Expected: 全部 PASS（含 Task 1 回归）

- [ ] **Step 5: 提交**

```bash
git add src/modules/role/service.py test/test_role_rbac.py
git commit -m "内置管理员角色保护规则完成"   # 追加署名行
```

---

### Task 3: RoleRead 透出 is_builtin + 一致性收敛

**Files:**
- Modify: `src/modules/role/schema.py`（`RoleRead` 增 `is_builtin: bool = False`）
- Modify: `test/test_rbac_consistency.py`
- Test: `test/test_role_rbac.py`

- [ ] **Step 1: 写测试**

```python
async def test_role_read_exposes_is_builtin_in_list_and_detail(client, db):
    headers = await login_as(client, "admin")
    lst = (await client.get("/api/v1/roles/", headers=headers)).json()["data"]
    assert all("is_builtin" in r for r in lst)
    assert {r["code"]: r["is_builtin"] for r in lst} == {"admin": True, "operator": True, "viewer": True}   # Review Focus 5
    detail = (await client.get(f"/api/v1/roles/{next(r['id'] for r in lst if r['code']=='admin')}", headers=headers)).json()["data"]
    assert detail["is_builtin"] is True

async def test_custom_role_is_not_builtin(client, db):
    # Task 2 之前创建的 hr 角色 -> is_builtin is False（默认值生效）
```

- [ ] **Step 2: 删除 role 的 7 条 allowlist 条目并全量回归**

Run: `pytest test/test_role_rbac.py test/test_rbac_consistency.py -v`
Expected: 全部 PASS

- [ ] **Step 3: 提交**

```bash
git add src/modules/role/schema.py test/test_role_rbac.py test/test_rbac_consistency.py
git commit -m "角色响应新增内置标识并纳入默认拒绝校验"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `grep -c "require_permission" src/modules/role/api.py` == 7。
- [ ] A8（删 admin 角色 403）有对应测试；operator/viewer 可改可删有对应测试。
- [ ] `grep -rn "is_builtin" src/modules/role/` 覆盖 model.py 与 schema.py。
- [ ] role allowlist 条目为 0。
