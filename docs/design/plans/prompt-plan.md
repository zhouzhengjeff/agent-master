# Prompt 模块 RBAC 接线实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 为 `src/modules/prompt/api.py` 的 8 个路由挂接权限点（版本列表归 `read`、发布/回滚独立编码），覆盖验收 A2/A3 的 Prompt 部分。

**架构：** 逐路由 `dependencies=[Depends(require_permission(...))]`；service/repository 层零改动。版本链路（create → publish → update → rollback）作为测试主线，验证"读版本"与"改版本"的权限边界。

**技术栈：** FastAPI Depends、pytest/httpx。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§7.2、§8.1-③、§13 A2/A3、§19-9、§19-11）。

**依赖计划：** `test-infra-plan.md`、`rbac-core-plan.md`、`seed-data-plan.md`。

## 全局约束

- 分支 `Feat_RBAC_Prompt`；提交单行中文摘要 + 署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- 鉴权只在 api 层，service/repository 零改动；禁止全局鉴权中间件；404 优先于 401。
- **`prompt:test` 是预留编码，本模块不新增 Prompt 测试接口**（§19-11）：`prompt:test` 只存在于权限目录，不得出现在任何路由声明或 403 message 中。
- 挂权后删除 `test/test_rbac_consistency.py` 中 prompt 的 allowlist 条目。

## 路由 → 权限映射

| 方法 + 路径（`src/modules/prompt/api.py`） | 权限点 |
|---|---|
| `POST /prompts` | `prompt:create` |
| `GET /prompts` | `prompt:read` |
| `GET /prompts/{prompt_id}` | `prompt:read` |
| `PUT /prompts/{prompt_id}` | `prompt:update` |
| `DELETE /prompts/{prompt_id}` | `prompt:delete` |
| `POST /prompts/{prompt_id}/publish` | `prompt:publish` |
| `GET /prompts/{prompt_id}/versions` | `prompt:read`（§19-9 子资源归 read） |
| `POST /prompts/{prompt_id}/rollback` | `prompt:rollback` |

## Review Focus

1. **read 与写版本的边界**：viewer 可读 `GET /prompts/{id}/versions`，但同一资源的 `rollback` 必须 403 且 message 含 `prompt:rollback`——"能看版本"绝不等于"能改版本"（§19-9，Task 1 钉住）。
2. **publish 与 update 是两个编码**：只授予 `prompt:update` 的自定义角色不能 publish（Task 1 显式点用例钉住）。
3. **权限失败与业务失败必须可区分**：rollback 到不存在的版本号应返回业务错误（HTTP 200 + 业务码），不得伪装成 403；测试断言只把 401/403 当权限结果（Task 1 钉住）。
4. **版本链路要真实成立**：operator 的 rollback 用例必须先 publish 产生快照，否则测的是"资源不存在"而不是权限（Task 1 fixture 顺序钉住）。
5. **匿名写必须 401 而非 200**（A1，现状 8 个路由全部匿名可调）——Task 1 钉住。

---

### Task 1: 挂接权限点（TDD）

**Files:**
- Modify: `src/modules/prompt/api.py`
- Test: `test/test_prompt_rbac.py`

**Interfaces:**
- Consumes: `require_permission`、`seed_auth`、`login_as`；已核实的请求体形状（`src/modules/prompt/schema.py`）：`PromptCreate`（`name`、`content`、`variables: list[{name,type,description}]`，`type` 取 `string|number|boolean|text`）、`PublishRequest`（**仅** `changelog: str`，不含 content）、`RollbackRequest`（**仅** `version_id: int`）、`PromptVersionRead`（含 `id`、`version`）。
- Produces: 无新对外接口。

- [ ] **Step 1: 写失败测试** `test/test_prompt_rbac.py`

```python
def prompt_payload() -> dict:
    # {"name": "RBAC 测试 Prompt", "content": "你好 {{name}}",
    #  "variables": [{"name":"name","type":"string","description":"人名"}]}

async def test_anonymous_write_routes_return_401(client, db):
    await seed_auth(db)
    # POST /prompts、PUT /prompts/1、DELETE /prompts/1、
    # POST /prompts/1/publish、POST /prompts/1/rollback  -> 全部 401                    # A1

async def test_viewer_write_routes_403_with_required_code(client, db):
    headers = await login_as(client, "viewer")
    # POST -> message 含 "prompt:create"；PUT -> "prompt:update"；DELETE -> "prompt:delete"；
    # publish -> "prompt:publish"；rollback -> "prompt:rollback"                        # A2 / Review Focus 1

async def test_viewer_can_read_list_detail_versions(client, db):
    headers = await login_as(client, "viewer")
    # GET /prompts、GET /prompts/1、GET /prompts/1/versions -> 200

async def test_operator_full_version_lifecycle_ok(client, db):                          # A3
    headers = await login_as(client, "operator")
    created = await client.post("/api/v1/prompts", json=prompt_payload(), headers=headers)
    assert created.status_code == 200
    pid = created.json()["data"]["id"]
    pub = await client.post(f"/api/v1/prompts/{pid}/publish",
                            json={"changelog": "RBAC 首次发布"}, headers=headers)
    assert pub.status_code == 200
    ver = (await client.get(f"/api/v1/prompts/{pid}/versions", headers=headers)).json()["data"]
    assert len(ver) >= 1
    upd = await client.put(f"/api/v1/prompts/{pid}", json={"content": "改过的内容"}, headers=headers)
    assert upd.status_code == 200
    rb = await client.post(f"/api/v1/prompts/{pid}/rollback",
                           json={"version_id": ver[0]["id"]}, headers=headers)   # RollbackRequest 只有 version_id(int)
    assert rb.status_code == 200                                                # Review Focus 4
    assert (await client.delete(f"/api/v1/prompts/{pid}", headers=headers)).status_code == 200

async def test_rollback_missing_version_is_business_error_not_403(client, db):
    headers = await login_as(client, "operator")
    # 先 create（无 publish），再 rollback json={"version_id": 999999}
    # -> r.status_code == 200 且 r.json()["code"] != 200；断言 r.status_code not in (401, 403)   # Review Focus 3

async def test_update_only_role_cannot_publish(client, db):
    # db fixture 建自定义角色，只绑 prompt:create + prompt:update 的权限行，绑定新用户并登录；
    # POST /prompts -> 200；POST /prompts/{id}/publish -> 403 且 message 含 "prompt:publish"   # Review Focus 2

async def test_admin_superuser_all_ok(client, db):                                       # A5
```

（请求体形状已按 `src/modules/prompt/schema.py` 核实：`PublishRequest` 只有 `changelog`，`RollbackRequest` 只有 `version_id: int`——不要臆造额外字段。）

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_prompt_rbac.py -v`
Expected: FAIL（viewer 写请求返回 200）

- [ ] **Step 3: 按映射表逐路由加 `dependencies=[Depends(require_permission("<编码>"))]`**

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_prompt_rbac.py -v`
Expected: 7 passed

- [ ] **Step 5: 提交**

```bash
git add src/modules/prompt/api.py test/test_prompt_rbac.py
git commit -m "Prompt 模块权限点挂接完成"   # 追加署名行
```

---

### Task 2: 一致性收敛

**Files:**
- Modify: `test/test_rbac_consistency.py`

- [ ] **Step 1: 删除 prompt 的 8 条 allowlist 条目**

Run: `pytest test/test_rbac_consistency.py test/test_prompt_rbac.py -v`
Expected: 全部 PASS；并加断言 `"prompt:test" not in DECLARED_PERMISSIONS`（钉住 Global Constraints 的预留编码边界）

- [ ] **Step 2: 提交**

```bash
git add test/test_rbac_consistency.py
git commit -m "Prompt 路由纳入默认拒绝校验"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `grep -c "require_permission" src/modules/prompt/api.py` == 8。
- [ ] viewer：读 3 通、写 5 全 403 且 message 含对应编码。
- [ ] `grep -rn "prompt:test" src/modules/` 零命中（预留编码未被顺手实现）。
- [ ] prompt allowlist 条目为 0。
