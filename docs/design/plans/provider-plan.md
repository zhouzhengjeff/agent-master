# 供应商模块 RBAC 接线实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 为 `src/modules/provider/api.py` 的全部 6 个路由挂接权限点，关闭"匿名可调"（PRD §4.4：provider 现状鉴权为"无"），并以自动化测试覆盖验收项 A1/A2/A3/A5 的供应商部分。

**架构：** 沿用 rbac-core 的 `require_permission(code)` 依赖工厂，逐路由声明 `dependencies=[Depends(require_permission("<编码>"))]`（PRD §14.3 方案 1）。service/repository 层零改动——鉴权完全在 api 层，业务逻辑（`get_by_name` 重名校验、`get_by_id` 不存在校验、连接测试）零变更。测试从 HTTP 层打接口，不走 UI（PRD §17 风险缓解）。

**技术栈：** FastAPI Depends、pytest/httpx（conftest 来自 test-infra-plan）。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§7.2 provider 行、§8.1-③、§8.4、§13 A1/A2/A3/A5/A15）。

**依赖计划：** `test-infra-plan.md`、`rbac-core-plan.md`、`seed-data-plan.md`。

## 全局约束

- 分支 `Feat_RBAC_Provider`；提交单行中文摘要 + 署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- 权限点必须逐条来自下表（PRD §7.2 provider 行：`provider:read` `provider:create` `provider:update` `provider:delete` `provider:test`），不得自行新增编码、不得改名；`provider:*` 通配属 catalog，不在 api 层出现。
- 鉴权只在 api 层：`src/modules/provider/service.py`、`repository.py`、`model.py`、`schema.py` **零改动**（连接测试的 TODO 实现不在本计划范围）。
- 禁止全局鉴权中间件 / 路径前缀拦截（§8.1、§19-16）：默认拒绝按逐路由声明实现；未匹配路径保持 FastAPI 原生 404，即 **404 优先于 401**。
- 401/403 走真实 HTTP 状态码（§8.4）：403 响应 message 必须含所需权限点（如 `缺少权限: provider:create`）；其余业务异常（如 `code=40002 供应商不存在`）维持 HTTP 200 + 业务码。
- `api_key` 是敏感字段（`model.py` 注释为"加密存储"）：403 message、任何异常 message 与日志（LoggingMiddleware / Loguru）均**不得回显**其值；`ProviderRead` 已不含 `api_key` 字段，挂权过程中不得把它加进响应或错误提示。
- `POST /providers/{provider_id}/test` 是**外呼连接测试**：RBAC 测试只断言鉴权层，明确禁止在测试中真实外呼、也禁止 mock/patch 外部 API 或 `ProviderService.test_connection`（见 Review Focus 2）。
- 挂权后必须删除 `test/test_rbac_consistency.py` 中 provider 的全部 allowlist 条目（6 条）。

## 路由 → 权限映射（本计划的规格真相）

| 方法 + 路径（`src/modules/provider/api.py`，前缀 `/api/v1/providers`） | 权限点 |
|---|---|
| `POST /providers` | `provider:create` |
| `GET /providers` | `provider:read` |
| `GET /providers/{provider_id}` | `provider:read` |
| `PUT /providers/{provider_id}` | `provider:update` |
| `DELETE /providers/{provider_id}` | `provider:delete` |
| `POST /providers/{provider_id}/test` | `provider:test` |

> 路径参数在 api.py 中的真实签名为 `provider_id: int`；两个空路径路由写作 `@router.post("")` / `@router.get("")`，挂权时不得改成 `"/"`（会新增一条 307 路由，破坏一致性测试的路径集合）。

## Review Focus

1. **匿名写操作必须 401 而不是 200**（A1）：当前 `DELETE /providers/1`、`POST /providers` 匿名可调，挂权后必须 401——Task 1 钉住。
2. **连接测试路由只断言鉴权层**：viewer → 403 必须发生在任何网络调用之前（依赖链在 service 调用前短路）；operator/admin → 允许进入 service，可以返回业务错误（HTTP 200 + 业务码，或 `status="error"`）但**不得是 401/403**——测试不得真实外呼、也不得 mock 外部 API——Task 1 钉住。
3. **`api_key` 不回显**：403 message 只含所需权限点编码，不含请求体里的 `api_key` 值；写请求 body 中的 `api_key` 也不得出现在响应 data 中——Task 1 钉住。
4. **通配角色覆盖全部 6 个路由**：operator 持 `provider:*`（§7.3 矩阵）必须满足 create/update/delete/**test**，viewer 持显式 `provider:read` 只能读列表与详情——Task 1 钉住。
5. **权限漏挂即穿透**（§17 风险）：路由数量与权限声明数量必须一致（6 条路由 ↔ 6 处 `require_permission`），且 6 个编码均在 catalog 内——Task 2 一致性测试钉住（A15）。

---

### Task 1: 挂接权限点（TDD）

**Files:**
- Modify: `src/modules/provider/api.py`（6 个路由加 `dependencies=[Depends(require_permission(...))]`）
- Test: `test/test_provider_rbac.py`

**Interfaces:**
- Consumes: `require_permission`（`src/core.security`）、`CurrentUser`、`seed_auth`（`init_data.py`，演示账号 admin/operator/viewer，密码 123456）、`login_as`（`test/conftest.py`，返回 `{"Authorization": "Bearer ..."}`）、fixture `app`/`db`/`client`。
- Produces: 无新对外接口（仅 6 个 `required_permission` 属性登记进 `DECLARED_PERMISSIONS`，供 Task 2 与 A15 校验）。

- [ ] **Step 1: 写失败测试** `test/test_provider_rbac.py`

fixture：`provider_headers(role)` = `seed_auth(db)` + `login_as(client, role)`；`provider_payload()` = 一个合法创建体（按 `ProviderCreate` 字段填：`{"name": "RBAC 测试供应商", "type": "openai", "endpoint": "http://127.0.0.1:1/v1", "api_key": "sk-rbac-secret-do-not-leak", "description": "rbac"}`——`endpoint` 用不可达的本地地址即可，**测试不会真的连它**，见 Step 2 断言顺序）。

```python
async def test_anonymous_write_routes_return_401(client, db):        # A1
    await seed_auth(db)
    assert (await client.delete("/api/v1/providers/1")).status_code == 401
    assert (await client.put("/api/v1/providers/1", json={"name": "x"})).status_code == 401
    assert (await client.post("/api/v1/providers", json=provider_payload())).status_code == 401
    assert (await client.post("/api/v1/providers/1/test")).status_code == 401

async def test_viewer_create_update_delete_test_403_with_code(client, db):   # A2
    headers = await login_as(client, "viewer")
    r = await client.post("/api/v1/providers", json=provider_payload(), headers=headers)
    assert r.status_code == 403
    assert "provider:create" in r.json()["message"]
    assert "sk-rbac-secret-do-not-leak" not in r.text          # Review Focus 3：api_key 不回显
    for method, path, code in [
        ("PUT", "/api/v1/providers/1", "provider:update"),
        ("DELETE", "/api/v1/providers/1", "provider:delete"),
        ("POST", "/api/v1/providers/1/test", "provider:test"),
    ]:
        resp = await client.request(method, path, json={"name": "x"}, headers=headers)
        assert resp.status_code == 403
        assert code in resp.json()["message"]                  # 鉴权层先于 service / 网络调用   # Review Focus 2

async def test_viewer_can_read_list_and_detail(client, db):
    headers = await login_as(client, "viewer")
    assert (await client.get("/api/v1/providers", headers=headers)).status_code == 200
    assert (await client.get("/api/v1/providers/1", headers=headers)).status_code == 200
    # 列表/详情响应 data 中不得出现 api_key 字段              # Review Focus 3

async def test_operator_wildcard_full_lifecycle_ok(client, db):      # A3
    headers = await login_as(client, "operator")
    created = await client.post("/api/v1/providers", json=provider_payload(), headers=headers)
    assert created.status_code == 200
    pid = created.json()["data"]["id"]
    assert (await client.put(f"/api/v1/providers/{pid}", json={"description": "rbac2"}, headers=headers)).status_code == 200
    test_resp = await client.post(f"/api/v1/providers/{pid}/test", headers=headers)
    # 只断言鉴权层通过：不得 401/403；业务结果（success True/False、业务错误码）不作断言
    assert test_resp.status_code not in (401, 403)                  # Review Focus 2
    assert (await client.delete(f"/api/v1/providers/{pid}", headers=headers)).status_code == 200

async def test_admin_superuser_all_ok(client, db):                   # A5
    # admin 走完 operator 的同一串调用（create/update/test/delete 全部通过鉴权层）
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_provider_rbac.py -v`
Expected: FAIL（viewer 的写请求返回 200；匿名请求返回 200/404 而非 401）

- [ ] **Step 3: 按映射表挂 `require_permission`**

每个路由在现有 `svc: ProviderService = Depends(get_provider_service)` 之外加一层：
`@router.post("", response_model=ResponseSchema[ProviderRead], summary="创建供应商", dependencies=[Depends(require_permission("provider:create"))])`
（保持现有 service 注入与 `response_model` 不变；本模块不需要当前用户对象，故全部用 `dependencies=[...]`，不用 `user: CurrentUser`；`get_provider_service` 依赖顺序不变——鉴权依赖写在 `dependencies=` 里即可。）

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_provider_rbac.py -v`
Expected: 5 passed

- [ ] **Step 5: 提交**

```bash
git add src/modules/provider/api.py test/test_provider_rbac.py
git commit -m "供应商模块权限点挂接完成"   # 追加署名行
```

---

### Task 2: 一致性白名单收敛

**Files:**
- Modify: `test/test_rbac_consistency.py`

- [ ] **Step 1: 删除 provider 的 6 条 allowlist 条目**

删除 `UNPROTECTED_ALLOWLIST` 中 `("POST","/api/v1/providers")`、`("GET","/api/v1/providers")`、`("GET","/api/v1/providers/{provider_id}")`、`("PUT","/api/v1/providers/{provider_id}")`、`("DELETE","/api/v1/providers/{provider_id}")`、`("POST","/api/v1/providers/{provider_id}/test")` 六条（provider 无 PUBLIC/LOGIN_ONLY 路由，全部归"已挂权限"分类）。

Run: `pytest test/test_rbac_consistency.py test/test_provider_rbac.py -v`
Expected: 全部 PASS（`DECLARED_PERMISSIONS` 中的 6 个 provider 编码均在 catalog 内 → A15 成立；provider 前缀下不再有未分类路由）

- [ ] **Step 2: 提交**

```bash
git add test/test_rbac_consistency.py
git commit -m "供应商路由纳入默认拒绝校验"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `grep -c "require_permission" src/modules/provider/api.py` == 6。
- [ ] viewer 读通（列表 + 详情 200）、写全 403 且 message 含所需编码；operator 通配全通（含 `/test`）；admin 全通。
- [ ] `grep -c "api_key" test/test_provider_rbac.py` 只出现在 payload 构造与"不回显"断言中；`src/modules/provider/schema.py` 的 `ProviderRead` 未新增 `api_key` 字段。
- [ ] `grep -n "monkeypatch\|Mock\|respx\|test_connection" test/test_provider_rbac.py` 零命中（测试既不真实外呼，也不 mock 外部 API）。
- [ ] provider 相关 allowlist 条目为 0；`src/modules/provider/service.py`、`repository.py`、`model.py` 无 diff。
