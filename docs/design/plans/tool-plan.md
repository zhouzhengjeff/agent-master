# 工具模块 RBAC 接线实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 为 `src/modules/tool/api.py` 的 8 个路由挂接权限点，其中启用/禁用两个路由按 PRD §19-10 共用 `tool:update`（不新增编码），连接测试独立编码 `tool:test`。

**架构：** 逐路由 `dependencies=[Depends(require_permission(...))]`；service/repository 层零改动。RBAC 测试只断言鉴权层结果——工具测试接口可能真实外呼第三方 HTTP，测试不得外呼也不得 mock 外部 API。

**技术栈：** FastAPI Depends、pytest/httpx。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§7.2、§8.1-③、§13 A1/A2/A3/A5、§19-10）。

**依赖计划：** `test-infra-plan.md`、`rbac-core-plan.md`、`seed-data-plan.md`。

## 全局约束

- 分支 `Feat_RBAC_Tool`；提交单行中文摘要 + 署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- 鉴权只在 api 层，service/repository 零改动；禁止全局鉴权中间件；404 优先于 401。
- `enable`/`disable` 归 `tool:update`（§19-10），不得新增 `tool:enable`/`tool:disable` 编码。
- **`POST /tools/{tool_id}/test` 的 RBAC 测试只断言鉴权层**：viewer → 403（权限判定必须发生在任何网络调用之前）；operator/admin → 允许进入 service，响应可以是业务错误（`success=false` 或业务码），但**不得**是 401/403。禁止在测试中真实外呼或 mock 外部 API（用 seed 中 `type="builtin"` 的工具做 operator/admin 用例，避免 http_api 外呼）。
- 工具 `config`（`src/modules/tool/model.py`：HttpApiConfig 的 url/headers 含密钥）与 `function_definition` 属敏感数据：403 message 与日志不得回显 config 内容。
- 挂权后删除 `test/test_rbac_consistency.py` 中 tool 的 allowlist 条目。

## 路由 → 权限映射

| 方法 + 路径（`src/modules/tool/api.py`） | 权限点 |
|---|---|
| `POST /tools` | `tool:create` |
| `GET /tools` | `tool:read` |
| `GET /tools/{tool_id}` | `tool:read` |
| `PUT /tools/{tool_id}` | `tool:update` |
| `DELETE /tools/{tool_id}` | `tool:delete` |
| `POST /tools/{tool_id}/enable` | `tool:update`（§19-10） |
| `POST /tools/{tool_id}/disable` | `tool:update`（§19-10） |
| `POST /tools/{tool_id}/test` | `tool:test` |

## Review Focus

1. **启停两个路由共用同一编码，容易只挂一半**：viewer 必须对 enable 和 disable **都** 403——Task 1 双路由用例钉住。
2. **权限判定必须先于网络调用**：若 `tool:test` 的先执行顺序是"外呼 → 再判定"，viewer 用例会产生真实外部请求与不可预测结果——Task 1 钉住"viewer → 403 且不产生外呼"（通过 builtin 工具 + 断言响应不含网络错误信息间接确认）。
3. **operator 可启停业务对象**（§19-10 的定位含义）：operator 的 enable/disable 必须 200，不能因"运营不该改状态"被误拒——Task 1 钉住。
4. **`created_by` 与所有权不参与判定**：本版只做功能级权限（§15.2），seed 工具 `created_by="admin"` 不得成为 operator 被拒的理由——Task 1 钉住。
5. **匿名写必须 401 而非 200**（A1，现状 8 个路由全部匿名可调）——Task 1 钉住。

---

### Task 1: 挂接权限点（TDD）

**Files:**
- Modify: `src/modules/tool/api.py`
- Test: `test/test_tool_rbac.py`

**Interfaces:**
- Consumes: `require_permission`、`seed_auth`、`login_as`；`ToolCreate` 字段（`name`/`type`/`config`/`function_definition`，见 `src/modules/tool/schema.py`）、`ToolTestRequest`（`input: dict`）。
- Produces: 无新对外接口。

- [ ] **Step 1: 写失败测试** `test/test_tool_rbac.py`

```python
def builtin_tool_payload() -> dict:
    # {"name":"RBAC 计算器","type":"builtin","config":{"precision":6},
    #  "function_definition":{"name":"calc","description":"计算","parameters":{"type":"object","properties":{},"required":[]}}}

async def test_anonymous_write_routes_return_401(client, db):
    await seed_auth(db)
    # POST /tools、PUT /tools/1、DELETE /tools/1、POST /tools/1/enable、
    # POST /tools/1/disable、POST /tools/1/test -> 全部 401                          # A1

async def test_viewer_cannot_enable_or_disable(client, db):
    headers = await login_as(client, "viewer")
    for path in ("/api/v1/tools/1/enable", "/api/v1/tools/1/disable"):
        r = await client.post(path, headers=headers)
        assert r.status_code == 403 and "tool:update" in r.json()["message"]          # Review Focus 1

async def test_viewer_write_routes_403_with_required_code(client, db):
    # POST /tools -> "tool:create"；PUT -> "tool:update"；DELETE -> "tool:delete"；
    # POST /tools/1/test -> "tool:test"                                              # A2

async def test_viewer_reads_ok(client, db):
    headers = await login_as(client, "viewer")
    assert (await client.get("/api/v1/tools", headers=headers)).status_code == 200
    assert (await client.get("/api/v1/tools/1", headers=headers)).status_code == 200

async def test_operator_can_create_toggle_and_delete_builtin_tool(client, db):        # A3 + Review Focus 3/4
    headers = await login_as(client, "operator")
    created = await client.post("/api/v1/tools", json=builtin_tool_payload(), headers=headers)
    assert created.status_code == 200
    tid = created.json()["data"]["id"]
    assert (await client.post(f"/api/v1/tools/{tid}/disable", headers=headers)).status_code == 200
    assert (await client.post(f"/api/v1/tools/{tid}/enable", headers=headers)).status_code == 200
    assert (await client.put(f"/api/v1/tools/{tid}", json={"description":"改"}, headers=headers)).status_code == 200
    assert (await client.delete(f"/api/v1/tools/{tid}", headers=headers)).status_code == 200

async def test_tool_test_route_permission_layer_only(client, db):
    # builtin 工具：operator 调 POST /tools/{tid}/test json={"input":{}} -> status 200（允许进入 service）
    # viewer 调同一路由 -> 403 且 message 含 "tool:test"
    # 断言两者响应中均不含 tool.config 的任何值（不回显敏感配置）                    # Review Focus 2 + config 约束

async def test_admin_superuser_all_ok(client, db):                                     # A5
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_tool_rbac.py -v`
Expected: FAIL（viewer 写请求返回 200）

- [ ] **Step 3: 按映射表逐路由加 `dependencies=[Depends(require_permission("<编码>"))]`**

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_tool_rbac.py -v`
Expected: 7 passed

- [ ] **Step 5: 提交**

```bash
git add src/modules/tool/api.py test/test_tool_rbac.py
git commit -m "工具模块权限点挂接完成"   # 追加署名行
```

---

### Task 2: 一致性收敛

**Files:**
- Modify: `test/test_rbac_consistency.py`

- [ ] **Step 1: 删除 tool 的 8 条 allowlist 条目**

Run: `pytest test/test_rbac_consistency.py test/test_tool_rbac.py -v`
Expected: 全部 PASS；`DECLARED_PERMISSIONS` 中 tool 编码恰为 6 个（read/create/update/delete/test，**无** enable/disable）——加断言钉住 §19-10。

- [ ] **Step 2: 提交**

```bash
git add test/test_rbac_consistency.py
git commit -m "工具路由纳入默认拒绝校验"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `grep -c "require_permission" src/modules/tool/api.py` == 8。
- [ ] viewer 对 enable 与 disable 均 403；operator 启停均 200。
- [ ] `grep -rn "tool:enable\|tool:disable" src/` 零命中。
- [ ] tool allowlist 条目为 0。
