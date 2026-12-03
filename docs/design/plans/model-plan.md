# 模型模块 RBAC 接线实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 为 `src/modules/model/api.py` 的全部 5 个路由挂接权限点，关闭"匿名可调"，并以自动化测试覆盖验收项 A1/A2/A3/A5 的模型部分（含列表接口的 `provider_id` 筛选与 `keyword` 搜索变体）。

**架构：** 沿用 rbac-core 的 `require_permission(code)` 依赖工厂，逐路由声明（PRD §14.3 方案 1）。service/repository 层不改——鉴权完全在 api 层，业务逻辑零变更（`ModelService` 的 `_to_read` 关联展开、默认模型互斥逻辑、`ModelRepository.get_by_provider`/`get_default_model` 原样保留）。测试从 HTTP 层打接口，不走 UI（PRD §17 风险缓解）。

**技术栈：** FastAPI Depends、pytest/httpx（conftest 来自 test-infra-plan）。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§7.2 model 行、§8.1-③、§8.4、§13 A1/A2/A3/A5、§19-2/5/11）。

**依赖计划：** `test-infra-plan.md`、`rbac-core-plan.md`、`seed-data-plan.md`。

## 全局约束

- 分支 `Feat_RBAC_Model`；提交单行中文摘要 + 署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- 权限点必须逐条来自下表（PRD §7.2 model 共 4 个显式点 + `model:*`），**不得**新增编码、不得改名。
- **`model:set_default` 是预留编码（PRD §7.2 补充规则、§19-11）：本模块不新增"设为默认模型"接口。**已核实：`ModelCreate.is_default: bool = False`、`ModelUpdate.is_default: bool | None = None`（字段名就叫 `is_default`，ORM 列 `models.is_default` Boolean 默认 False），即"设为默认模型"这件事**当前是通过 `POST /models` 与 `PUT /models/{model_id}` 的请求体完成的**，因此按 `model:create` / `model:update` 判定（operator 持 `model:*` 天然满足，符合 §19-2"operator 可设默认模型"）。`model:set_default` 只作为权限目录中的一条预留编码存在（由 seed-data-plan 入库），**不得出现在任何路由声明、`DECLARED_PERMISSIONS` 或测试断言里**。执行者切勿"顺手"补一个 `PUT /models/{id}/default` 路由。
- 鉴权只在 api 层用 `dependencies=[Depends(require_permission("<编码>"))]`；`src/modules/model/service.py`、`repository.py`、`schema.py`、`model.py` **零改动**（PRD §14.3 方案 1）。禁止引入全局鉴权中间件；未匹配路径保持原生 404（404 优先于 401，§8.1、§19-16）。
- 403 响应必须真实 HTTP 403 且 `message` 含所需权限点（§8.4）；401 走 rbac-core 已就绪的统一 body。**测试断言一律用 HTTP 状态码，不用业务码**（`BizException` 仍是 HTTP 200 + `code=41001/41002/41003`）。
- 挂权后必须删除 `test/test_rbac_consistency.py` 中 model 的 5 条 UNPROTECTED_ALLOWLIST 条目。
- 请求路径不要带尾斜杠：路由声明为 `@router.post("")` / `@router.get("")`，实际路径是 `/api/v1/models`；写成 `/api/v1/models/` 会先命中 FastAPI 的 307 重定向（依赖尚未执行），测不到 401/403。
- 命名陷阱：路径参数 `{model_id}` 是 **int 主键**（`get_model(model_id: int)`），而 `ModelCreate`/`ModelRead` 里的 `model_id` 是 **str 模型标识符**（如 `gpt-4`，唯一约束）。测试构造 URL 时只能用整型主键。
- Python：PEP 8 / PEP 257、全类型提示；测试显式 `@pytest.mark.asyncio`（无全局 pytest 配置文件，不新增 asyncio_mode）。

## 路由 → 权限映射（本计划的规格真相）

| 方法 + 路径（`src/modules/model/api.py`） | 权限点 |
|---|---|
| `POST /models` | `model:create` |
| `GET /models` | `model:read` |
| `GET /models/{model_id}` | `model:read` |
| `PUT /models/{model_id}` | `model:update` |
| `DELETE /models/{model_id}` | `model:delete` |

> 核对结论（2026-12-01 读源码）：`api.py` 实际就是这 5 个路由，与映射表一一对应，无多余路由（**没有** `/{id}/default`、没有 `/{id}/test`）、无缺失路由。列表接口除 `PageParams`（`page`/`page_size`/`keyword`）外还带一个显式查询参数 `provider_id: int | None = Query(None, description="按供应商筛选")`。
> 目录中的 `model:set_default` 无对应路由（预留编码，§19-11）——它不出现在本表任何一行。

## Review Focus

1. **不新增"设为默认模型"接口**：`is_default` 已能被 `POST`/`PUT` 写入（schema 已核实），`ModelService` 还带有"设默认前先取消旧默认"的互斥逻辑（`get_default_model`）。挂权任务只做鉴权声明，**不得**为 `model:set_default` 添加路由、分支或特殊判定；该操作全程按 `model:create`/`model:update` 判定（Task 1 钉住：operator 用 `PUT {"is_default": true}` 应通过鉴权；测试中不得出现 `model:set_default` 断言）。
2. **viewer 的读必须覆盖列表的参数变体**：`GET /models`（裸）、`?page=1&page_size=5`、`?keyword=gpt`（走 `ModelRepository.SEARCH_FIELDS = ["name", "model_id"]`）、`?provider_id=<id>`（走 `get_by_provider` 分支，返回 `page=1`/`page_size=len(items)` 的非常规分页）——四个变体都必须 200，挂权不得把任一变体挡住，也不得因 `provider_id` 是"过滤参数"而误判为需要别的权限（Task 1 钉住）。
3. **权限不足与资源不存在是两回事**：viewer 对真实存在的模型写操作 → 真实 HTTP 403；不存在的主键 → HTTP 200 + `code=41003`（`BizException`）。测试断言只看 HTTP 状态码，绝不能把 403 与 200 业务码混为一谈，也不能把 41003 断言成 404（§8.4；Task 1 钉住）。
4. **跨模块前置数据**：`ModelService.create_model` 会校验 `provider_id` 是否存在（否则 HTTP 200 + `code=41002`），且 `models.provider_id` 外键指向 `model_providers.id`（`ondelete="CASCADE"`）。测试的前置供应商必须经 API 用 admin（`provider:create`）创建；同时这构成一条隐含依赖——**本计划的测试必须在 provider-plan 合入后运行**（否则匿名建供应商仍可行，前置数据能凑出来但语义不对）。
5. **权限漏挂即穿透**（§17 风险）：路由数量（5）与权限声明数量必须一致——Task 2 一致性测试钉住；`DECLARED_PERMISSIONS` 只应新增 4 个 model 显式编码，不应出现 `model:set_default`（§19-11；Task 2 钉住）。

---

### Task 1: 挂接权限点（TDD）

**Files:**
- Modify: `src/modules/model/api.py`（5 个路由各加一层 `dependencies=[Depends(require_permission(...))]`，从 `src.core.security` 导入 `require_permission`）
- Test: `test/test_model_rbac.py`

**Interfaces:**
- Consumes: `require_permission`（`src.core.security`）、`CurrentUser`（本模块不需要当前用户对象，一律用 `dependencies=[...]`）、`seed_auth`（`init_data.py`）、`login_as`（`test/conftest.py`）、fixture `app`/`db`/`client`；前置数据依赖 provider 路由（用 admin 创建供应商）。
- Produces: 无新对外接口（仅 4 个 `required_permission` 属性登记进 `src.core.security.DECLARED_PERMISSIONS`：`model:create`/`read`/`update`/`delete`）。

- [ ] **Step 1: 写失败测试** `test/test_model_rbac.py`

顶部 helper（`client`/`db` 来自 conftest；`@pytest.mark.asyncio` 逐个标注）：

```python
async def make_provider(client, headers, name) -> int:
    # POST /api/v1/providers {"name": name, "type": "openai",
    #   "endpoint": "https://api.openai.com/v1"} -> 断言 200，返回 data["id"]

async def make_model(client, headers, provider_id, model_id: str) -> int:
    # POST /api/v1/models {"name": "GPT-4", "model_id": model_id,
    #   "provider_id": provider_id, "capabilities": ["vision"],
    #   "context_length": 8192, "input_price": 0.03, "output_price": 0.06,
    #   "currency": "USD", "is_default": False, "description": "rbac 测试模型"}
    # 断言 r.status_code == 200，返回 r.json()["data"]["id"]     # 整型主键

async def test_anonymous_write_returns_401(client, db):            # A1
    await seed_auth(db)
    # POST /api/v1/models（合法 body）-> 401
    # PUT /api/v1/models/1 -> 401
    # DELETE /api/v1/models/1 -> 401
    # GET /api/v1/models、GET /api/v1/models/1 匿名 -> 同样 401（§8.1-③ 默认拒绝）

async def test_viewer_write_returns_403_with_required_code(client, db):   # A2
    await seed_auth(db)
    admin = await login_as(client, "admin")
    pid = await make_provider(client, admin, "model-403-provider")
    mid = await make_model(client, admin, pid, "rbac-403-model")
    headers = await login_as(client, "viewer")
    # POST /api/v1/models -> 403 且 "model:create" in r.json()["message"]
    # PUT /api/v1/models/{mid} -> 403 且 "model:update" in message
    # DELETE /api/v1/models/{mid} -> 403 且 "model:delete" in message

async def test_viewer_reads_ok_including_parameter_variants(client, db):  # Review Focus 2
    headers = await login_as(client, "viewer")
    # GET /api/v1/models -> 200
    # GET /api/v1/models?page=1&page_size=5 -> 200
    # GET /api/v1/models?keyword=rbac -> 200
    # GET /api/v1/models?provider_id={pid} -> 200（get_by_provider 分支）
    # GET /api/v1/models/{mid} -> 200

async def test_viewer_cannot_set_default_via_update(client, db):
    # PUT /api/v1/models/{mid} body {"is_default": True} -> 403 且 "model:update" in message
    # 断言中不得出现 "model:set_default"                                  # Review Focus 1/5

async def test_operator_wildcard_full_lifecycle_ok(client, db):   # A3
    headers = await login_as(client, "operator")   # 持 model:*（也持 provider:*）
    pid = await make_provider(client, headers, "model-op-provider")
    mid = await make_model(client, headers, pid, "rbac-op-model")
    # detail -> 200；list（含 ?provider_id / ?keyword）-> 200
    # PUT {"name": "改名", "status": "available"} -> 200
    # PUT {"is_default": True} -> 200（按 model:update 判定；不得新增专用接口）  # Review Focus 1
    #   随后 GET /api/v1/models?provider_id={pid} 断言 data 中该项 is_default is True
    # DELETE -> 200

async def test_business_error_is_http_200_not_403_or_404(client, db):   # Review Focus 3
    headers = await login_as(client, "operator")
    # GET /api/v1/models/999999 -> r.status_code == 200 且 r.json()["code"] == 41003
    # POST 重复 model_id -> 200 + code 41001；provider_id 不存在 -> 200 + code 41002

async def test_admin_superuser_all_ok(client, db):                 # A5
    headers = await login_as(client, "admin")
    # 走完 operator 的同一串调用，全部鉴权通过
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_model_rbac.py -v`
Expected: FAIL（5 个路由现状全部匿名可调：viewer 的写请求返回 200、匿名 DELETE 返回 200）

- [ ] **Step 3: 按映射表挂 `require_permission`**

逐路由在装饰器上加 `dependencies`，其余参数（`data`、`params: PageParams = Depends()`、`provider_id: int | None = Query(...)`、`svc`）位置不动：

| 装饰器 | 追加参数 |
|---|---|
| `@router.post("", response_model=ResponseSchema[ModelRead], summary="添加模型", ...)` | `dependencies=[Depends(require_permission("model:create"))]` |
| `@router.get("", response_model=ResponseSchema[PageResult[ModelRead]], summary="模型列表", ...)` | `dependencies=[Depends(require_permission("model:read"))]` |
| `@router.get("/{model_id}", response_model=ResponseSchema[ModelRead], summary="模型详情")` | `dependencies=[Depends(require_permission("model:read"))]` |
| `@router.put("/{model_id}", response_model=ResponseSchema[ModelRead], summary="更新模型")` | `dependencies=[Depends(require_permission("model:update"))]` |
| `@router.delete("/{model_id}", response_model=ResponseSchema, summary="删除模型")` | `dependencies=[Depends(require_permission("model:delete"))]` |

注意：`model:set_default` **不在**这张表里，不得挂到任何路由（全局约束）。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_model_rbac.py -v`
Expected: 7 passed

- [ ] **Step 5: 提交**

```bash
git add src/modules/model/api.py test/test_model_rbac.py
git commit -m "模型模块权限点挂接完成"   # 追加署名行
```

---

### Task 2: 一致性白名单收敛（A15 棘轮）

**Files:**
- Modify: `test/test_rbac_consistency.py`（删除 model 的 5 条 UNPROTECTED_ALLOWLIST 条目）
- Test: `test/test_model_rbac.py`（回归）

- [ ] **Step 1: 删除 allowlist 条目并回归**

从 `UNPROTECTED_ALLOWLIST` 删除以下 5 条（元组集合成员）：

```python
("POST",   "/api/v1/models"),
("GET",    "/api/v1/models"),
("GET",    "/api/v1/models/{model_id}"),
("PUT",    "/api/v1/models/{model_id}"),
("DELETE", "/api/v1/models/{model_id}")
```

Run: `pytest test/test_rbac_consistency.py test/test_model_rbac.py -v`
Expected: 全部 PASS（`DECLARED_PERMISSIONS` 中的 4 个 model 显式编码均在 `PERMISSION_CATALOG` 内 → A15 成立；`model:set_default` **不在** `DECLARED_PERMISSIONS` 中，因为没有任何路由引用它 → Review Focus 5）

- [ ] **Step 2: 全量回归确认未破坏既有测试**

Run: `pytest test/ -v`
Expected: 全部 PASS（尤其 `test/test_permissions_catalog.py` 的"60 条目录"断言仍成立——`model:set_default` 作为预留编码继续在目录中，本计划不删它）

- [ ] **Step 3: 提交**

```bash
git add test/test_rbac_consistency.py
git commit -m "模型路由纳入默认拒绝校验"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `grep -c "require_permission" src/modules/model/api.py` == 5。
- [ ] `grep -n "set_default" src/modules/model/api.py` 零命中；`src/modules/model/schema.py`、`model.py`、`service.py`、`repository.py` 无 diff（`is_default` 字段与默认互斥逻辑未被改动）。
- [ ] 匿名 3 个写路由 + 2 个读路由全 401；viewer 读通（裸列表 / 分页 / `keyword` / `provider_id` 四变体）、写全 403 且 message 含所需编码（含 `{"is_default": true}` 走 `model:update`）。
- [ ] operator（`model:*`）全部业务操作 200；admin 全通；不存在资源的业务错误仍是 HTTP 200 + 41001/41002/41003。
- [ ] model 相关 allowlist 条目为 0；`test/test_model_rbac.py` 7 用例通过。
