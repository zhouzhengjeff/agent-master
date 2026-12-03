# 用户模块 RBAC 接线与保护规则实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 为用户模块 8 个路由挂接权限点，并实现 PRD 的三条用户侧保护规则：创建用户默认分配 viewer（§6.3/§19-1）、`admin` 角色仅超级管理员可授予/移除（R3）、不可删除最后一个超级管理员（R4），覆盖验收 A4/A9/A10/A11。

**架构：** 鉴权在 api 层用 `require_permission`；业务规则（默认角色、admin 授予限制、最后超管保护）落在 `user/service.py`——因为它们是数据不变量而非访问控制判定，且未来启用/禁用接口需自动继承 R4（§8.2）。`UserCreate` 新增可选 `role_ids`。

**技术栈：** FastAPI Depends、SQLAlchemy async、bcrypt、pytest/httpx。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§6.3、§7.5 R1–R4、§8.1-②③、§8.2、§13 A4/A9/A10/A11）。

**依赖计划：** `test-infra-plan.md`、`rbac-core-plan.md`、`seed-data-plan.md`、`auth-plan.md`（`/auth/me` 无关但同期）。

## 全局约束

- 分支 `Feat_RBAC_User`；提交单行中文摘要 + 署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- `GET /api/v1/users/me` 属"仅登录"分类：只用 `CurrentUser`，**禁止**挂权限点（§8.1-②）。
- 规则违反的状态码固定：R3 → HTTP 403（message 说明"仅超级管理员可授予/移除 admin 角色"）；R4 → HTTP 200 + `BizException(code=400, message="系统必须保留至少一个超级管理员")`（§7.5 表：400 属业务错误族，维持 HTTP 200）。
- 本版不新建用户启用/禁用接口（§8.2），R4 只挂在 `DELETE /users/{user_id}`。
- 本版不提供授予 `is_superuser` 的接口（R7）：任何请求体都不得包含 `is_superuser` 字段。
- 挂权后删除 `test/test_rbac_consistency.py` 中 user 的 allowlist 条目（`("GET","/api/v1/users/me")` 移入 `LOGIN_ONLY_ROUTES`）。

## 路由 → 权限映射

| 方法 + 路径（`src/modules/user/api.py`） | 权限点 |
|---|---|
| `POST /users` | `user:create` |
| `GET /users/search` | `user:read` |
| `GET /users/{user_id}` | `user:read` |
| `GET /users` | `user:read` |
| `GET /users/{user_id}/roles` | `user:read` |
| `PUT /users/{user_id}/roles` | `user:assign_role` |
| `DELETE /users/{user_id}` | `user:delete` |
| `GET /users/me` | **仅登录**（`CurrentUser`，无权限点） |

## Review Focus

1. **默认角色不能是 admin**（§19-1）：不传 `role_ids` 的新用户登录后必须是只读视角——Task 2 钉住；这是"新建即受控"的核心。
2. **viewer 角色缺失时不得报错**（§6.3）：viewer 被删除后创建用户必须成功且无角色——Task 2 钉住。
3. **R3 的双向性**：授予和移除 `admin` 角色都仅限超级管理员；operator 持 `user:assign_role` 也不能把任何人提权成 admin，也不能把 admin 降级——Task 3 钉住。
4. **R4 的边界是"最后一个"，不是"不能删超管"**：存在两个超管时删除其一必须成功——Task 4 钉住（过严会堵死管理员正常运维）。
5. **权限实时生效**（A10）：把 viewer 用户改为 operator 后，该用户**不重新登录**的下一个写请求必须成功——Task 5 钉住（证明权限不入 JWT、每请求查库）。
6. **命名遮蔽隐患**（现存代码缺陷）：`src/modules/user/api.py:47` 的路由函数名 `get_current_user` 遮蔽了同名导入，之后任何路由再写 `Depends(get_current_user)` 会注入路由函数本身——Task 1 顺手改名消除。

---

### Task 1: 挂接权限点（TDD）

**Files:**
- Modify: `src/modules/user/api.py`（挂权限 + `/me` 路由函数改名 `read_me`）
- Test: `test/test_user_rbac.py`

**Interfaces:**
- Consumes: `require_permission`、`CurrentUser`（`src/core/security`）、`seed_auth`、`login_as`。
- Produces: 无新对外接口；`("GET","/api/v1/users/me")` 已在 rbac-core 的 `LOGIN_ONLY_ROUTES` 中。

- [ ] **Step 1: 写失败测试** `test/test_user_rbac.py`

```python
async def test_anonymous_create_user_returns_401(client, db):
    r = await client.post("/api/v1/users", json={"username":"x","email":"x@e.com","password":"123456"})
    assert r.status_code == 401

async def test_viewer_create_user_returns_403_with_code(client, db):
    headers = await login_as(client, "viewer")
    r = await client.post("/api/v1/users", json={...}, headers=headers)
    assert r.status_code == 403 and "user:create" in r.json()["message"]

async def test_viewer_can_read_users_search_detail_roles(client, db):
    # GET /users/search、GET /users、GET /users/1、GET /users/1/roles -> 200   # §19-3 viewer 可读系统管理列表

async def test_operator_all_user_routes_403(client, db):
    # operator 无任何 user:* 权限：8 个路由中除 /users/me 外全部 403    # A4 的扩展形态

async def test_users_me_requires_login_only(client, db):
    headers = await login_as(client, "operator")
    assert (await client.get("/api/v1/users/me", headers=headers)).status_code == 200   # §8.1-②
    assert (await client.get("/api/v1/users/me")).status_code == 401

async def test_admin_superuser_all_user_routes_ok(client, db):        # A5
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_user_rbac.py -v`
Expected: FAIL（viewer/operator 写请求 200）

- [ ] **Step 3: 按映射表挂 `dependencies=[Depends(require_permission(...))]`；`/me` 路由函数改名 `read_me`（消除 Review Focus 6 的遮蔽）**

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_user_rbac.py -v`
Expected: 6 passed

- [ ] **Step 5: 提交**

```bash
git add src/modules/user/api.py test/test_user_rbac.py
git commit -m "用户模块权限点挂接完成"   # 追加署名行
```

---

### Task 2: 创建用户默认分配 viewer 角色

**Files:**
- Modify: `src/modules/user/schema.py`（`UserCreate` 增 `role_ids: list[int] | None = None`）
- Modify: `src/modules/user/service.py`（`create_user` 分配角色）
- Test: `test/test_user_default_role.py`

**Interfaces:**
- Consumes: `Role`（按 `code=="viewer"` 查询）。
- Produces: `UserService.create_user(data: UserCreate) -> User` 现在保证"未指定角色 ⇒ 绑定内置 viewer；viewer 不存在 ⇒ 无角色、不报错"；`POST /users` 请求体接受可选 `role_ids`。

- [ ] **Step 1: 写失败测试** `test/test_user_default_role.py`

```python
async def test_created_user_defaults_to_viewer(client, db):
    headers = await login_as(client, "admin")
    await seed_auth(db)
    r = await client.post("/api/v1/users",
        json={"username":"newbie","email":"n@e.com","password":"123456"}, headers=headers)
    assert r.status_code == 200
    uid = r.json()["data"]["id"]
    roles = (await client.get(f"/api/v1/users/{uid}/roles", headers=headers)).json()["data"]
    assert [x["code"] for x in roles] == ["viewer"]                    # Review Focus 1

async def test_default_viewer_user_sees_read_only_view(client, db):
    # 用 newbie/123456 登录（login_as 支持任意已存在用户名）后 POST /agents -> 403   # A9

async def test_explicit_role_ids_are_honored(client, db):
    # 传 viewer 与（seed 后存在的）operator 角色 id -> 返回用户角色含二者

async def test_no_error_when_viewer_role_missing(client, db):
    # db fixture 删除 viewer 角色后创建用户 -> 200，且 /users/{id}/roles 返回 []   # Review Focus 2
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_user_default_role.py -v`
Expected: FAIL（新用户无角色）

- [ ] **Step 3: 实现**

`create_user` 在 `repo.create` 之后：若 `data.role_ids` 为空 → 用 `RoleRepository.get_by_code("viewer")` 查内置 viewer，命中则 `user.roles = [viewer]`；否则不动。若显式传入 `role_ids` → 复用 `assign_roles` 的校验路径（无效 id 报 30002），并沿用 Task 3 的 admin 授予校验。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_user_default_role.py -v`
Expected: 4 passed

- [ ] **Step 5: 提交**

```bash
git add src/modules/user/schema.py src/modules/user/service.py test/test_user_default_role.py
git commit -m "新用户默认分配 viewer 角色"   # 追加署名行
```

---

### Task 3: R3 —— admin 角色仅超级管理员可授予/移除

**Files:**
- Modify: `src/modules/user/service.py`（`assign_roles` 增规则）
- Test: `test/test_user_rbac.py`

- [ ] **Step 1: 写失败测试**

```python
async def test_operator_cannot_assign_admin_role(client, db):
    await seed_auth(db)
    headers = await login_as(client, "operator")
    # 前置：db fixture 造一个持 user:assign_role 权限的自定义角色绑定到临时用户？
    # 简化路径：直接用 operator（无 user:assign_role） -> PUT /users/{id}/roles 已 403；
    # 本用例真正要证明的是"即使有 user:assign_role 也不能碰 admin"，
    # 因此用 db fixture 建 user_op2，绑一个含 user:assign_role 的自定义角色，登录它：
    r = await client.put(f"/api/v1/users/{target_id}/roles", json={"role_ids":[admin_role_id]}, headers=h2)
    assert r.status_code == 403 and "admin" in r.json()["message"]      # R3 授予方向

async def test_non_superuser_cannot_remove_admin_role(client, db):
    # 同一 h2 对 admin 用户提交不含 admin 的 role_ids -> 403              # R3 移除方向

async def test_superuser_can_assign_and_remove_admin(client, db):
    # admin（is_superuser）提交 role_ids=[admin] 与 role_ids=[viewer] 均 200   # 过严即失败
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_user_rbac.py -k admin_role -v`
Expected: FAIL

- [ ] **Step 3: 实现**

`assign_roles(user_id, role_ids, actor: User)` 新增第三参数（调用方从 api 传入注入的当前用户）：
- 计算目标角色集合与 actor 当前角色集合中是否含 `code == "admin"`；
- 若"授予"或"移除"涉及 admin 角色而 `actor.is_superuser` 为 False → `raise PermissionDeniedError("admin 角色仅超级管理员可授予或移除")`（走 rbac-core 的 403 处理器）。
- api 层 `user_assign_roles` 与 `create_user` 把注入的 `CurrentUser` 传下去。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_user_rbac.py -v`
Expected: 全部 PASS（含 Task 1 回归）

- [ ] **Step 5: 提交**

```bash
git add src/modules/user/service.py src/modules/user/api.py test/test_user_rbac.py
git commit -m "admin 角色授予移除仅限超级管理员"   # 追加署名行
```

---

### Task 4: R4 —— 不可删除最后一个超级管理员

**Files:**
- Modify: `src/modules/user/service.py`（`delete_user` 增签名与规则）
- Modify: `src/modules/user/api.py`（传入 actor）
- Test: `test/test_user_rbac.py`

- [ ] **Step 1: 写失败测试**

```python
async def test_delete_last_superuser_rejected(client, db):
    await seed_auth(db)                                    # 仅 admin 一个超管
    headers = await login_as(client, "admin")
    admin_id = (await client.get("/api/v1/users/me", headers=headers)).json()["data"]["id"]
    r = await client.delete(f"/api/v1/users/{admin_id}", headers=headers)
    assert r.status_code == 200                            # 业务错误族维持 HTTP 200
    body = r.json()
    assert body["code"] == 400 and "超级管理员" in body["message"]   # A11

async def test_delete_one_of_two_superusers_ok(client, db):
    # db fixture 再造 is_superuser=True 的 second；admin 删除 second -> code 200   # Review Focus 4

async def test_superuser_can_delete_normal_user(client, db):
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_user_rbac.py -k superuser -v`
Expected: FAIL（当前 `delete_user` 无任何保护）

- [ ] **Step 3: 实现**

`delete_user(user_id: int, actor: User)`：先取目标用户；若目标 `is_superuser` 为 True，统计库中 `is_superuser == True` 的用户数（一次 `select(func.count())`，不在循环内查——§14-1），若"删除后为 0" → `raise BizException(code=400, message="系统必须保留至少一个超级管理员")`；否则删除。目标不存在时抛 `BizException(code=404, message="用户不存在")`（现状 `delete_by_id` 静默成功，需补显式判定）。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_user_rbac.py -v`
Expected: 全部 PASS

- [ ] **Step 5: 提交**

```bash
git add src/modules/user/service.py src/modules/user/api.py test/test_user_rbac.py
git commit -m "最后一个超级管理员不可删除"   # 追加署名行
```

---

### Task 5: A10 权限实时生效集成验证 + 一致性收敛

**Files:**
- Test: `test/test_user_rbac.py`
- Modify: `test/test_rbac_consistency.py`

- [ ] **Step 1: 写测试**

```python
AGENT_PAYLOAD = {"name": "A10 测试 Agent", "type": "conversation", "model_id": None,
                 "config": {"model": {"temperature": 0.5}}}     # 形状见 agent-plan.md Interfaces 块 / AgentCreate

async def test_role_change_takes_effect_without_relogin(client, db):
    await seed_auth(db)
    headers = await login_as(client, "viewer")            # 登录一次，token 固定复用
    assert (await client.post("/api/v1/agents", json=AGENT_PAYLOAD, headers=headers)).status_code == 403
    me = (await client.get("/api/v1/auth/me", headers=headers)).json()["data"]
    admin_headers = await login_as(client, "admin")
    operator_role_id = next(r["id"] for r in (await client.get("/api/v1/roles/", headers=admin_headers)).json()["data"]
                            if r["code"] == "operator")
    put = await client.put(f"/api/v1/users/{me['id']}/roles", json={"role_ids": [operator_role_id]},
                           headers=admin_headers)
    assert put.status_code == 200
    again = await client.post("/api/v1/agents", json=AGENT_PAYLOAD, headers=headers)   # 同一 viewer token，不重新登录
    assert again.status_code == 200                                                    # A10
```

（依赖 `agent-plan.md` 已合入——Agent 路由已挂权。若 agent-plan 尚未合入，本用例改用 `POST /api/v1/prompts` 或其它已挂权业务接口，并在注释中标注替换理由。）

- [ ] **Step 2: 删除 user 的 allowlist 条目并全量回归**

Run: `pytest test/test_user_rbac.py test/test_user_default_role.py test/test_rbac_consistency.py -v`
Expected: 全部 PASS

- [ ] **Step 3: 提交**

```bash
git add test/test_user_rbac.py test/test_rbac_consistency.py
git commit -m "权限实时生效验证与用户路由默认拒绝校验"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `grep -c "require_permission" src/modules/user/api.py` == 7；`grep -c "CurrentUser" src/modules/user/api.py` 覆盖 `/me`。
- [ ] A4/A9/A10/A11 四个验收场景各有对应测试。
- [ ] `grep -n "is_superuser" src/modules/user/schema.py` 无命中（请求体不接受该字段，R7）。
- [ ] user allowlist 条目为 0。
