# 权限模块 RBAC 接线实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 为 `src/modules/permission/api.py` 的 6 个路由挂接权限点，使"权限目录本身"也纳入受控范围（当前 6 个路由全部匿名可调，未登录者可直接删除权限行）。

**架构：** 逐路由 `dependencies=[Depends(require_permission(...))]`；service/repository 层零改动。唯一新增业务约束是"删除目录内权限点"的连带效应需要被测试揭示（`role_permissions` 外键 `ondelete="CASCADE"`，已核实 `src/modules/role/model.py:11`）。

**技术栈：** FastAPI Depends、pytest/httpx。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§7.2 permission 行、§8.1-③、§13 A1/A2/A5、§19-3）。

**依赖计划：** `test-infra-plan.md`、`rbac-core-plan.md`、`seed-data-plan.md`。

## 全局约束

- 分支 `Feat_RBAC_Permission`；提交单行中文摘要 + 署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- 鉴权只在 api 层，service/repository/model/schema 零改动；禁止全局鉴权中间件；404 优先于 401。
- 本模块只有 4 个显式权限点（`permission:read` / `create` / `update` / `delete`），**不新增**编码；`permission:*` 属 catalog（admin 通配行），不在 api 层出现。
- 不新增"权限目录只读保护"逻辑：目录 60 条的重建由 `seed-data-plan` 的幂等种子负责，本模块只做访问控制。
- 挂权后删除 `test/test_rbac_consistency.py` 中 permission 的 6 条 allowlist 条目。

## 路由 → 权限映射

| 方法 + 路径（`src/modules/permission/api.py`） | 权限点 |
|---|---|
| `GET /permissions/search` | `permission:read` |
| `GET /permissions/` | `permission:read` |
| `GET /permissions/{permission_id}` | `permission:read` |
| `POST /permissions` | `permission:create` |
| `PUT /permissions/{permission_id}` | `permission:update` |
| `DELETE /permissions/{permission_id}` | `permission:delete` |

> 两个读列表路由的真实路径分别是 `/api/v1/permissions/search` 与 `/api/v1/permissions/`（带尾斜杠，`@router.get("/")`）；测试 URL 照此写，不要改成无斜杠（会先命中 307 重定向，依赖未执行，测不到 401/403）。

## Review Focus

1. **权限目录自身必须受控**（§8.1-③）：当前任何匿名请求都能 `DELETE /permissions/{id}`，等于自废权限体系——Task 1 匿名 401 用例钉住。
2. **viewer 可读目录**（§19-3）：viewer 持 `permission:read`，三个读路由必须 200；写路由必须 403 且 message 含所需编码——Task 1 钉住。
3. **删除权限点会连带解除角色绑定**：`role_permissions` 外键是 `ondelete="CASCADE"`（`src/modules/role/model.py:11`），删除一个已被角色持有的权限点，该角色的对应权限立即消失。行为符合外键语义、本版不做拦截，但必须有测试把它显式化，避免执行者误以为"删了目录行而角色还有该权限"——Task 2 钉住。
4. **`DECLARED_PERMISSIONS` 与 catalog 的双向不对称**：catalog 中允许存在无路由的预留编码（`permission` 模块无预留编码，但全局有 4 个），而路由声明不得引用 catalog 外的编码——Task 2 的一致性断言钉住本模块侧。
5. **operator 对 permission 模块完全无权限**（§7.3 矩阵）：operator 持 6 个业务模块通配，但对 6 个 permission 路由必须全部 403——Task 1 钉住（防止误把 `permission:read` 加进 operator）。

---

### Task 1: 挂接权限点（TDD）

**Files:**
- Modify: `src/modules/permission/api.py`
- Test: `test/test_permission_rbac.py`

**Interfaces:**
- Consumes: `require_permission`（`src/core/security`）、`seed_auth`、`login_as`、fixture `app`/`db`/`client`。
- Produces: 无新对外接口（6 个路由的 `required_permission` 登记进 `DECLARED_PERMISSIONS`）。

- [ ] **Step 1: 写失败测试** `test/test_permission_rbac.py`

```python
READ_PATHS = ["/api/v1/permissions/search", "/api/v1/permissions/", "/api/v1/permissions/1"]

async def test_anonymous_all_routes_return_401(client, db):
    await seed_auth(db)
    # GET 三个读路径、POST /permissions、PUT /permissions/1、DELETE /permissions/1 -> 全部 401   # Review Focus 1

async def test_viewer_reads_ok(client, db):
    headers = await login_as(client, "viewer")
    for path in READ_PATHS:
        assert (await client.get(path, headers=headers)).status_code == 200                      # §19-3
    body = (await client.get("/api/v1/permissions/", headers=headers)).json()["data"]
    assert len(body) == 60 and any(p["code"] == "agent:*" for p in body)                         # 目录完整性顺带核对

async def test_viewer_write_routes_403_with_required_code(client, db):
    headers = await login_as(client, "viewer")
    r = await client.post("/api/v1/permissions",
                          json={"code": "custom:read", "name": "自定义读"}, headers=headers)
    assert r.status_code == 403 and "permission:create" in r.json()["message"]
    assert (await client.put("/api/v1/permissions/1", json={"name": "x"}, headers=headers)).status_code == 403
    dr = await client.delete("/api/v1/permissions/1", headers=headers)
    assert dr.status_code == 403 and "permission:delete" in dr.json()["message"]

async def test_operator_all_permission_routes_403(client, db):                                   # Review Focus 5
    headers = await login_as(client, "operator")
    for path in READ_PATHS:
        assert (await client.get(path, headers=headers)).status_code == 403
    for method, path in [("POST","/api/v1/permissions"), ("PUT","/api/v1/permissions/1"),
                         ("DELETE","/api/v1/permissions/1")]:
        assert (await client.request(method, path, json={"name": "x"}, headers=headers)).status_code == 403

async def test_admin_full_crud_on_custom_permission(client, db):                                 # A5（只动自定义行）
    headers = await login_as(client, "admin")
    created = await client.post("/api/v1/permissions",
                                json={"code": "custom:read", "name": "自定义读", "description": "hr"}, headers=headers)
    assert created.status_code == 200
    pid = created.json()["data"]["id"]
    assert (await client.put(f"/api/v1/permissions/{pid}", json={"name": "自定义读改名"}, headers=headers)).status_code == 200
    assert (await client.delete(f"/api/v1/permissions/{pid}", headers=headers)).status_code == 200
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_permission_rbac.py -v`
Expected: FAIL（匿名与 viewer/operator 请求返回 200）

- [ ] **Step 3: 按映射表逐路由加 `dependencies=[Depends(require_permission("<编码>"))]`**

三个读路由用 `permission:read`；写路由分别 `permission:create` / `permission:update` / `permission:delete`。现有 `svc: PermissionService = Depends(get_permission_service)`、`params: PageParams = Depends()` 注入方式与 `response_model` 不动。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_permission_rbac.py -v`
Expected: 5 passed

- [ ] **Step 5: 提交**

```bash
git add src/modules/permission/api.py test/test_permission_rbac.py
git commit -m "权限模块路由权限点挂接完成"   # 追加署名行
```

---

### Task 2: 级联删除语义显式化 + 一致性收敛

**Files:**
- Test: `test/test_permission_rbac.py`
- Modify: `test/test_rbac_consistency.py`

- [ ] **Step 1: 写测试**

```python
async def test_deleting_permission_removes_it_from_role_bindings(client, db):
    await seed_auth(db)
    headers = await login_as(client, "admin")
    perms = (await client.get("/api/v1/permissions/", headers=headers)).json()["data"]
    target = next(p for p in perms if p["code"] == "user:read")        # viewer 角色持有该显式权限
    roles = (await client.get("/api/v1/roles/", headers=headers)).json()["data"]
    viewer_role_id = next(r["id"] for r in roles if r["code"] == "viewer")
    assert "user:read" in {p["code"] for p in next(r for r in roles if r["id"] == viewer_role_id)["permissions"]}
    assert (await client.delete(f"/api/v1/permissions/{target['id']}", headers=headers)).status_code == 200
    after = (await client.get(f"/api/v1/roles/{viewer_role_id}", headers=headers)).json()["data"]["permissions"]
    assert "user:read" not in {p["code"] for p in after}               # Review Focus 3：CASCADE 生效，行为被显式记录
```

（本用例只验证"外键级联的既有语义 + 权限受控"，**不**为本版新增拦截；用例结束后测试库由 conftest 每用例重建，不污染开发库。若开发库被误跑此路径，`python init_data.py` 的幂等种子会恢复目录——把这句写进测试文件的注释。）

- [ ] **Step 2: 删除 permission 的 6 条 allowlist 条目并全量回归**

Run: `pytest test/test_permission_rbac.py test/test_rbac_consistency.py -v`
Expected: 全部 PASS（`DECLARED_PERMISSIONS ∩ {permission:*}` == 4 个显式编码）

- [ ] **Step 3: 提交**

```bash
git add test/test_permission_rbac.py test/test_rbac_consistency.py
git commit -m "权限路由默认拒绝校验与级联语义显式化"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `grep -c "require_permission" src/modules/permission/api.py` == 6。
- [ ] viewer 三读通、三写 403；operator 六路由全 403；admin 全通。
- [ ] `grep -rn "permission:" src/modules/permission/api.py` 只出现 read/create/update/delete 四种显式编码。
- [ ] permission allowlist 条目为 0。
