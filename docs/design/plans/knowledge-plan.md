# 知识库模块 RBAC 接线实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 为 `src/modules/knowledge/api.py` 的 15 个路由挂接权限点（含子资源归属与 upload 的 token 传递特殊性），覆盖验收 A2/A3 的知识库部分。

**架构：** 逐路由 `dependencies=[Depends(require_permission(...))]`；子资源（文档、分段）权限归属由 PRD §19-9 固定，不需要新编码。文档上传路由现有实现从 query/header 取用户，挂权后统一改用注入的 `CurrentUser`。

**技术栈：** FastAPI Depends、pytest/httpx、MinIO（测试不触发真实上传，仅断言鉴权层）。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§7.2、§8.1-③、§19-9）。

**依赖计划：** `test-infra-plan.md`、`rbac-core-plan.md`、`seed-data-plan.md`。

## 全局约束

- 分支 `Feat_RBAC_Knowledge`；提交单行中文摘要 + 署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- 子资源列表/详情归模块 `read`；文档 `retry` 归 `knowledge:reindex`；分段内容编辑与 `PUT /{kb}/config` 归 `knowledge:update`（§19-9，不得自行新增编码）。
- 401/403 走真实 HTTP 状态码。
- 挂权后删除 `test/test_rbac_consistency.py` 中 knowledge 的全部 allowlist 条目。

## 路由 → 权限映射

| 方法 + 路径 | 权限点 |
|---|---|
| `POST /knowledge-bases` | `knowledge:create` |
| `GET /knowledge-bases` | `knowledge:read` |
| `GET /knowledge-bases/{kb_id}` | `knowledge:read` |
| `PUT /knowledge-bases/{kb_id}` | `knowledge:update` |
| `PUT /knowledge-bases/{kb_id}/config` | `knowledge:update` |
| `DELETE /knowledge-bases/{kb_id}` | `knowledge:delete` |
| `POST /knowledge-bases/{kb_id}/documents` | `knowledge:upload` |
| `GET /knowledge-bases/{kb_id}/documents` | `knowledge:read` |
| `DELETE /knowledge-bases/{kb_id}/documents/{doc_id}` | `knowledge:delete` |
| `POST /knowledge-bases/{kb_id}/documents/{doc_id}/retry` | `knowledge:reindex` |
| `GET /knowledge-bases/{kb_id}/documents/{doc_id}/segments` | `knowledge:read` |
| `GET /knowledge-bases/{kb_id}/segments` | `knowledge:read` |
| `PUT /knowledge-bases/{kb_id}/segments/{seg_id}` | `knowledge:update` |
| `DELETE /knowledge-bases/{kb_id}/segments/{seg_id}` | `knowledge:delete` |
| `POST /knowledge-bases/{kb_id}/retrieval-test` | `knowledge:retrieval_test` |

## Review Focus

1. **现状"仅 1 个接口要求登录"是特例**：其余 14 个必须一并受控，不能只改那一个（PRD §4.4；Task 1 匿名 401 用例钉住）。
2. **通配与显式并存时子资源仍被覆盖**：operator 持 `knowledge:*` 必须满足 upload/reindex/retrieval_test（Task 1 operator 用例钉住）。
3. **文档删除与知识库删除同权限**：viewer 不得删文档/分段（§7.2 无独立 `knowledge:delete_doc`；Task 1 钉住）。
4. **retry 与 upload 不是同一权限**：只授予 `knowledge:upload` 的自定义角色不能 retry（Task 1 显式点用例钉住）。
5. **创建来源必须取自 token**：上传路由已用 `Depends(get_current_user)`（`api.py:85`），但 `create_kb` 未传 `current_user`，`created_by` 恒为 `None`——挂权后必须落到注入的当前用户，否则审计视角的"谁建的库"永远缺失（Task 2 钉住）。

---

### Task 1: 挂接权限点（TDD）

**Files:**
- Modify: `src/modules/knowledge/api.py`
- Test: `test/test_knowledge_rbac.py`

**Interfaces:**
- Consumes: `require_permission`、`CurrentUser`、`seed_auth`、`login_as`。
- Produces: 无新对外接口。

- [ ] **Step 1: 写失败测试** `test/test_knowledge_rbac.py`

```python
READ_ONLY = [("GET", "/api/v1/knowledge-bases"), ("GET", "/api/v1/knowledge-bases/1"),
             ("GET", "/api/v1/knowledge-bases/1/documents"), ("GET", "/api/v1/knowledge-bases/1/segments")]

async def test_anonymous_all_routes_401(client, db):
    await seed_auth(db)
    # 对映射表中每个路由（写路由用空 body）发起请求，断言 401；
    # 遍历式断言可直接读映射表常量，避免逐条手写遗漏        # Review Focus 1

async def test_viewer_write_routes_403_with_required_code(client, db):
    # viewer 对全部写路由 -> 403，且 message 含该路由所需编码

async def test_viewer_reads_ok(client, db):
    # READ_ONLY 全部 200

async def test_operator_wildcard_covers_upload_reindex_retrieval(client, db):
    # operator（持 knowledge:*）-> retrieval-test 200；
    # documents/retry、segments PUT/DELETE 至少鉴权层通过（不因权限被拒；
    # 资源不存在导致的业务错误码不算权限失败）              # Review Focus 2

async def test_explicit_upload_role_cannot_retry(client, db):
    # 用 db fixture 造自定义角色，只绑 knowledge:upload；绑定到新建用户并登录；
    # POST .../retry -> 403，message 含 "knowledge:reindex"   # Review Focus 4
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_knowledge_rbac.py -v`
Expected: FAIL（viewer 写请求 200）

- [ ] **Step 3: 按映射表逐路由加 `dependencies=[Depends(require_permission("<编码>"))]`**

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_knowledge_rbac.py -v`
Expected: 5 passed

- [ ] **Step 5: 提交**

```bash
git add src/modules/knowledge/api.py test/test_knowledge_rbac.py
git commit -m "知识库模块权限点挂接完成"   # 追加署名行
```

---

### Task 2: 创建来源取自登录身份 + 一致性收敛

**Files:**
- Modify: `src/modules/knowledge/api.py`（`create_kb`）
- Modify: `test/test_rbac_consistency.py`
- Test: `test/test_knowledge_rbac.py`

**已核实的现状（供执行者对照，不要臆测）**：`src/modules/knowledge/api.py:85` 的上传路由**已经**用 `user: User = Depends(get_current_user)`，并在 `api.py:96` 传 `current_user=str(user.id)`——上传的身份来源本来就是 token，本任务不改这条路径。真正的缺口是 `api.py:26-31` 的 `create_kb` 调用 `svc.create_kb(data)` 时不传 `current_user`，导致 `KnowledgeBase.created_by` 恒为 `None`（`service.py:42`）。

- [ ] **Step 1: 写失败测试**

```python
async def test_created_kb_records_token_user_as_created_by(client, db):
    headers = await login_as(client, "operator")
    r = await client.post("/api/v1/knowledge-bases",
                          json={"name": "RBAC 知识库"}, headers=headers)
    assert r.status_code == 200
    kb_id = r.json()["data"]["id"]
    detail = (await client.get(f"/api/v1/knowledge-bases/{kb_id}", headers=headers)).json()["data"]
    # created_by 必须是 operator 的用户身份（id 或 username 之一，与实现选定值一致），
    # 断言 detail["created_by"] is not None 且 与 /auth/me 返回的该用户身份一致      # Review Focus 5
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_knowledge_rbac.py::test_created_kb_records_token_user_as_created_by -v`
Expected: FAIL（`created_by` 为 `None`）

- [ ] **Step 3: 实现**

`create_kb` 路由增加注入参数 `user: CurrentUser`（从 `src.core.security` 导入），调用改为 `svc.create_kb(data, current_user=str(user.id))`（与 `api.py:96` 上传路由的取值形式保持一致）。上传路由的身份来源不动。删除 knowledge 的全部 allowlist 条目。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_knowledge_rbac.py test/test_rbac_consistency.py -v`
Expected: 全部 PASS

- [ ] **Step 5: 提交**

```bash
git add src/modules/knowledge/api.py test/test_rbac_consistency.py test/test_knowledge_rbac.py
git commit -m "知识库创建来源收紧与默认拒绝校验"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `grep -c "require_permission" src/modules/knowledge/api.py` == 15。
- [ ] viewer 全部写路由 403 且 message 含所需编码；operator 通配全覆盖。
- [ ] `grep -n "Depends(get_current_user)" src/modules/knowledge/api.py` 仅剩上传路由 1 处（`create_kb` 已改用 `CurrentUser`）。
- [ ] knowledge allowlist 条目为 0。
