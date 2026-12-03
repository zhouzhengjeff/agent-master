# 测试基础设施（RBAC 验收脚手架）实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 搭建 pytest + httpx AsyncClient + 独立测试库 + 三种角色登录 fixture 的 API 测试脚手架，使 PRD §13 的 A1–A5、A10–A12、A15 能以自动化测试作为验收证据。

**架构：** 测试用独立的 SQLite 文件库（`test_chenguang.db`）与每用例重建表结构，保证用例互不污染；通过 FastAPI `app.dependency_overrides` 把 `get_db` 指向测试引擎；HTTP 层用 `httpx.AsyncClient(transport=ASGITransport(app))`（不触发 lifespan，因此不依赖 MinIO/Redis 真实服务，验证码 fixture 直接预置进 fakeredis）。

**技术栈：** pytest、pytest-asyncio、httpx、SQLAlchemy async、fakeredis（均为现有依赖，见 PRD §21）。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§13 验收标准、§11.1 测试规范）。

**依赖计划：** 无（本计划是全链路第一份）。

## 全局约束

- 分支命名 `Feat_xxx`；提交为单行中文摘要，并按仓库规范追加署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- 统一响应体 `{code, message, data}`；仅 401/403 使用真实 HTTP 状态码（PRD §8.4）。
- 未匹配路径保持 FastAPI 原生 404，不引入任何全局鉴权中间件（PRD §8.1）。
- Python：PEP 8 / PEP 257、全类型提示；异步测试显式 `@pytest.mark.asyncio`、异步 fixture 用 `@pytest_asyncio.fixture`（项目无全局 pytest 配置文件，不新增 pytest.ini 的 asyncio_mode，保持现有约定）。
- 测试不得依赖 Docker（MySQL/Redis/MinIO）；不得读写开发库 `chenguang.db`。

## Review Focus

规格隐含、但单模块任务测试未必覆盖、最可能在打包阶段咬人的输入/行为，本计划先钉住：

1. **不存在的路径必须 404 而非 401**（A14）：登录用户调用尚无后端的 dashboard/analytics 接口不被清 token——Task 1 烟测钉住。
2. **登录链路可在测试中免人工过验证码**：验证码值由服务端生成、客户端拿不到，fixture 必须通过"预置已知 captcha 值"绕过而不是 mock 校验逻辑——Task 1 登录烟测钉住。
3. **测试库与开发库物理隔离**：任何用例写脏 `chenguang.db` 都会污染演示数据——Task 1 的 `test_chenguang.db` + 每用例 drop/create 钉住。
4. **httpx ASGITransport 不执行 lifespan**：测试不会触发 MinIO 桶创建与 engine.dispose，业务代码不应为测试加特殊分支——Task 1 fixture 选型钉住（后续计划不得改成 TestClient 等触发 lifespan 的方案）。
5. **分页参数边界复用现有 `PageParams`（page_size ≤ 100）**：后续各模块 RBAC 测试大量走列表接口，脚手架的 header/参数注入方式必须与真实前端 `apiClient` 一致（Bearer 头，而非 query token）——Task 1 的 `auth_headers` 形态钉住。

---

### Task 1: conftest 基础 fixture 与烟测

**Files:**
- Create: `test/conftest.py`
- Create: `test/test_smoke.py`
- Modify: `requirements.txt`（仅当确认 httpx / pytest-asyncio 缺失时补 `httpx>=0.27`、`pytest-asyncio>=0.24`）

**Interfaces:**
- Produces:
  - fixture `app` → `FastAPI`（来自 `src.main.app`）
  - fixture `db` → `AsyncSession`（绑定测试引擎与测试库，每用例前 `drop_all`+`create_all`）
  - fixture `client` → `httpx.AsyncClient`（`base_url="http://test"`，已注入 `dependency_overrides[get_db]`，请求头无 token）
  - `async def login_as(client, username: str, password: str = "123456") -> dict`（返回 `{"Authorization": "Bearer <token>"}` 请求头字典；内部先向 fakeredis 预置 `captcha:test-captcha = "TEST"`，再 `POST /api/v1/auth/login` 携带 `captcha_key="test-captcha", captcha_code="TEST"`）
  - 测试库文件名常量 `TEST_DB_NAME = "test_chenguang.db"`

- [ ] **Step 1: 写失败烟测** `test/test_smoke.py`

```python
# test_health_ok: GET /health -> status 200, body == {"status": "ok"}
# test_unmatched_route_is_404_not_401（钉住 A14）:
#   携带非法 Bearer token（或无 token）请求 GET /api/v1/dashboard-stats
#   -> response.status_code == 404（绝不能是 401/200）
# test_login_returns_token: await login_as(client, "smoke_user") 之前先经 db fixture 建一个
#   username="smoke_user"、hashed_password=hash_password("123456")、is_active=True 的 User；
#   POST /api/v1/auth/login 返回 200 且 json()["data"]["access_token"] 非空
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_smoke.py -v`
Expected: FAIL（`login_as` / fixture 未定义，collection error）

- [ ] **Step 3: 实现 `test/conftest.py`**

要点（实现者自行写函数体）：
- 模块顶部 import `src.modules.*.model` 全部模型（镜像 `init_data.py:18-24` 的做法），保证 `Base.metadata` 齐全。
- 测试引擎：`create_async_engine("sqlite+aiosqlite:///./test_chenguang.db")`——**不传** pool_size 等参数（SQLite 不适用）。
- `@pytest_asyncio.fixture async def db()`：先 `async with engine.begin(): drop_all` 再 `create_all`，然后 yield session（commit 语义与 `src/infra/database.get_db` 一致）。
- `@pytest_asyncio.fixture async def client(app, db)`：`app.dependency_overrides[get_db] = _override`（`_override` 直接 yield 同一个 `db`），构造 `httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")`，finally 中 `await client.aclose()` 并清空 overrides。
- `login_as` 按 Interfaces 中的描述实现；验证码缓存通过 `await get_redis_client()` 取到 fakeredis 实例后 `set("captcha:test-captcha", "TEST")`（`CaptchaService.verify_captcha` 用小写比对，"TEST"/"test" 匹配成立）。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_smoke.py -v`
Expected: 3 passed

- [ ] **Step 5: 提交**

```bash
git add test/conftest.py test/test_smoke.py
git commit -m "RBAC 测试脚手架与烟测完成"   # 追加署名行
```

---

### Task 2: 清理与运行说明

**Files:**
- Modify: `.gitignore`（追加 `test_chenguang.db`）
- Modify: `test/conftest.py`

**Interfaces:**
- Produces: 无新增（仅收尾）。

- [ ] **Step 1: 确认测试库文件不入库**

在 `.gitignore` 追加一行 `test_chenguang.db`。

- [ ] **Step 2: 全量回归**

Run: `pytest test/ -v`
Expected: 全部既有测试（test_jwt、test_password 等）与新增烟测全部 PASS（证明脚手架未破坏现有测试）。

- [ ] **Step 3: 提交**

```bash
git add .gitignore test/conftest.py
git commit -m "测试库文件忽略与脚手架回归"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `pytest test/test_smoke.py` 三用例通过，且 `chenguang.db` 的 mtime 未变化（物理隔离成立）。
- [ ] `login_as` 返回的 header 形态为 `{"Authorization": "Bearer ..."}`——后续所有模块计划书按此形态传参。
- [ ] conftest 中没有任何 lifespan / TestClient / MinIO 调用。
