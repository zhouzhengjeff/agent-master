# Agent 模块 RBAC 接线实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 为 `src/modules/agent/api.py` 的全部 10 个路由挂接权限点，关闭"匿名可调"，并以自动化测试覆盖验收项 A1/A2/A3/A5。

**架构：** 沿用 rbac-core 的 `require_permission(code)` 依赖工厂，逐路由声明（PRD §14.3 方案 1）。service/repository 层不改——鉴权完全在 api 层，业务逻辑零变更。测试从 HTTP 层打接口，不走 UI（PRD §17 风险缓解）。

**技术栈：** FastAPI Depends、pytest/httpx（conftest 来自 test-infra-plan）。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§7.2、§8.1-③、§8.2、§13 A1/A2/A3/A5、§19-10）。

**依赖计划：** `test-infra-plan.md`、`rbac-core-plan.md`、`seed-data-plan.md`。

## 全局约束

- 分支 `Feat_RBAC_Agent`；提交单行中文摘要 + 署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- 权限点必须逐条来自下表（PRD §7.2 + §19-10：start/stop 归 `agent:update`，不新增编码）。
- 不新增 `agent:test` 路由（`agent:test` 是预留编码，§19-11）。
- 403 响应必须真实 HTTP 403 且 message 含所需权限点（§8.4）。
- 挂权后必须删除 `test/test_rbac_consistency.py` 中 agent 的 UNPROTECTED_ALLOWLIST 条目。

## 路由 → 权限映射（本计划的规格真相）

| 方法 + 路径（`src/modules/agent/api.py`） | 权限点 |
|---|---|
| `POST /agents` | `agent:create` |
| `GET /agents` | `agent:read` |
| `GET /agents/{agent_id}` | `agent:read` |
| `PUT /agents/{agent_id}` | `agent:update` |
| `DELETE /agents/{agent_id}` | `agent:delete` |
| `POST /agents/{agent_id}/start` | `agent:update` |
| `POST /agents/{agent_id}/stop` | `agent:update` |
| `POST /agents/{agent_id}/publish` | `agent:publish` |
| `GET /agents/{agent_id}/versions` | `agent:read`（§19-9 子资源归属） |
| `POST /agents/{agent_id}/rollback` | `agent:rollback` |

## Review Focus

1. **匿名写操作必须 401 而不是 200**（A1）：当前 `DELETE /agents/1` 匿名可调，挂权后必须 401——Task 1 钉住。
2. **启停归 `agent:update`**：operator 可启停，viewer 不可（§19-10）——Task 1 钉住。
3. **版本列表归 read**：viewer 能读 `/agents/{id}/versions`，但不能 rollback（§19-9）——Task 1 钉住。
4. **超级管理员旁路对全部 10 个路由生效**（A5）——Task 1 的 admin 全绿用例钉住。
5. **权限漏挂即穿透**（§17 风险）：路由数量与权限声明数量必须一致——Task 2 一致性测试钉住。

---

### Task 1: 挂接权限点（TDD）

**Files:**
- Modify: `src/modules/agent/api.py`（10 个路由加 `Depends(require_permission(...))`）
- Test: `test/test_agent_rbac.py`

**Interfaces:**
- Consumes: `require_permission`（`src/core.security`）、`CurrentUser`、`seed_auth`、`login_as`。
- Produces: 无新对外接口（仅 `required_permission` 属性登记进 `DECLARED_PERMISSIONS`）。

- [ ] **Step 1: 写失败测试** `test/test_agent_rbac.py`

fixture：`agent_headers` = seed + `login_as` 三种角色；`agent_payload()`（已按 `src/modules/agent/schema.py` 核实）：

```python
def agent_payload() -> dict:
    # {"name": "RBAC 测试 Agent", "type": "conversation", "model_id": None,
    #  "config": {"model": {"temperature": 0.5}, "prompt": {"systemPrompt": "测试"}}}
    # AgentCreate 字段：name(必填) / description / type(必填) / model_id(int|None) / config(AgentConfigSchema|None)
    # AgentConfigSchema 字段：model / prompt / rag / tools / advanced（均为 dict|None）
```

> 两个列表/创建路由写作 `@router.post("")` / `@router.get("")`，实际路径是 `/api/v1/agents`（**无尾斜杠**）；测试 URL 写成 `/api/v1/agents/` 会先命中 FastAPI 307 重定向（鉴权依赖尚未执行），测不到 401/403。`RollbackRequest` 只有 `version_id: int`，`PublishRequest` 只有 `changelog: str`。

```python
async def test_anonymous_delete_agent_returns_401(client, db):     # A1
    await seed_auth(db)
    r = await client.delete("/api/v1/agents/1")
    assert r.status_code == 401

async def test_viewer_create_agent_returns_403_with_code(client, db):   # A2
    headers = await login_as(client, "viewer")
    r = await client.post("/api/v1/agents", json=agent_payload, headers=headers)
    assert r.status_code == 403
    assert "agent:create" in r.json()["message"]

async def test_viewer_can_read_list_detail_versions(client, db):
    # GET /agents、GET /agents/1、GET /agents/1/versions 均 200

async def test_viewer_cannot_start_stop_update_delete(client, db):
    # POST /agents/1/start、/stop、PUT /agents/1、DELETE /agents/1 均 403

async def test_operator_full_lifecycle_ok(client, db):            # A3
    # create -> 200；update -> 200；start -> 200；stop -> 200；publish -> 200；
    # rollback 到已发布版本 -> 200；delete -> 200

async def test_admin_superuser_all_ok(client, db):                # A5
    # admin 走完 operator 的同一串调用
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_agent_rbac.py -v`
Expected: FAIL（viewer 的写请求返回 200）

- [ ] **Step 3: 按映射表挂 `require_permission`**

每个路由加 `svc: AgentService = Depends(...)` 之外的一层，例如：
`@router.post("", ..., dependencies=[Depends(require_permission("agent:create"))])`
（保持现有 service 注入方式不变；若某路由需要当前用户对象，用 `user: CurrentUser`，否则用 `dependencies=[...]`。）

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_agent_rbac.py -v`
Expected: 6 passed

- [ ] **Step 5: 提交**

```bash
git add src/modules/agent/api.py test/test_agent_rbac.py
git commit -m "Agent 模块权限点挂接完成"   # 追加署名行
```

---

### Task 2: 一致性白名单收敛

**Files:**
- Modify: `test/test_rbac_consistency.py`

- [ ] **Step 1: 删除 agent 的 10 条 allowlist 条目**

Run: `pytest test/test_rbac_consistency.py test/test_agent_rbac.py -v`
Expected: 全部 PASS（`DECLARED_PERMISSIONS` 中的 6 个 agent 编码均在 catalog 内 → A15 成立）

- [ ] **Step 2: 提交**

```bash
git add test/test_rbac_consistency.py
git commit -m "Agent 路由纳入默认拒绝校验"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `grep -c "require_permission" src/modules/agent/api.py` == 10。
- [ ] viewer 读通、写全 403；operator 全生命周期通；admin 全通。
- [ ] agent 相关 allowlist 条目为 0。
