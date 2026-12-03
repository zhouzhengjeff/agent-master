# 种子数据与权限目录换血实施计划书

> **For agentic workers:** REQUIRED SUB-SKILL：使用 subagent-driven-development（推荐）或 executing-plans 逐任务执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 将 `init_data.py` 的 RBAC 种子重写为 PRD §10 目标形态：60 条权限目录、内置三角色（admin/operator/viewer + `is_builtin`）、矩阵绑定、演示三账号，并对已有库完成"只删已知旧编码、保留自定义权限"的定向换血（PRD §8.5、§19-12）。

**架构：** 换血逻辑全部收敛在 `init_data.py` 的 `seed_auth`（改为幂等 upsert，去掉"用户表非空即整体跳过"的旧守卫），重跑 `python init_data.py` 即把任意既有库收敛到目标状态；Alembic 只负责 schema（rbac-core 已完成），不做数据迁移。

**技术栈：** SQLAlchemy async、bcrypt、pytest（conftest fixture 来自 test-infra-plan）。

**Spec：** `docs/prd/PROJECT_PRD_V3.md`（§6、§7.2–7.4、§8.3、§8.5、§10、§19-1/2/3/6/7）。

**依赖计划：** `test-infra-plan.md`、`rbac-core-plan.md`（`PERMISSION_CATALOG`、`Role.is_builtin`）。

## 全局约束

- 分支 `Feat_RBAC_Seed`；提交单行中文摘要 + 署名行 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- 换血**只允许删除**旧 `PERM_DEFS` 列出的 12 个已知旧编码及其 `role_permissions` 绑定；目录外自定义权限/角色一律保留（§8.5-2，不可妥协）。
- 业务演示数据（供应商/模型/Prompt/知识库/工具/Agent/既有用户）不动（§8.5-1）。
- 种子必须幂等：重跑不报错、不产生重复行（按 code/username upsert）。
- 演示账号密码统一 `123456`（bcrypt hash）。

## Review Focus

1. **既有库重跑安全**：现行 `seed_auth` 以"User 表非空"整体跳过，换血必须对该守卫下的老库同样生效（Task 1 测试钉住）。
2. **旧编码绑定的连带删除**：只删权限行不删 `role_permissions` 绑定会留下悬空外键行（Task 1 钉住）。
3. **自定义权限保留**：不在目录、也不在旧 12 编码内的权限必须原样保留（§8.5-2，Task 1 钉住）。
4. **admin 用户既有绑定不被破坏**：老库里 admin 用户已绑旧角色数据，换血后仍持有 `admin` 角色且 `is_superuser=True`（Task 2 钉住）。
5. **viewer 角色绑定是 9 个显式 read，而非通配**（§7.4 存储形式，Task 1 钉住——否则 viewer 获得写权限，矩阵即失效）。

---

### Task 1: seed_auth 重写（目录换血 + 定向清理）

**Files:**
- Modify: `init_data.py`（`ROLE_DEFS`、`PERM_DEFS` 常量与 `seed_auth` 函数）
- Test: `test/test_seed_auth.py`

**Interfaces:**
- Consumes: `src.core.permissions.PERMISSION_CATALOG`、`Role.is_builtin`。
- Produces:
  - `ROLE_DEFS: list[tuple[str, str, str, bool]]` — `(code, name, description, is_builtin)`，三个内置角色
  - `async def seed_auth(db) -> None` — 幂等：权限按 code upsert 全目录；删除旧 12 编码及其绑定；角色按 code upsert 并按矩阵重建**内置三角色**的绑定（自定义角色的绑定不重建）；演示账号按 username upsert
  - `OLD_PERM_CODES: frozenset[str]` — 旧 `PERM_DEFS` 的 12 个编码

- [ ] **Step 1: 写失败测试** `test/test_seed_auth.py`

用 conftest `db` fixture 预置"老库形态"：12 个旧编码权限、admin/operator 两角色（非内置）、一条自定义权限 `hr:read` 且绑定在自定义角色 `hr` 上、admin 用户（is_superuser）绑定 admin 角色：

```python
async def test_catalog_full_upsert(db):
    await seed_auth(db)
    codes = {c for (c,) in (await db.execute(select(Permission.code))).all()}
    assert len(codes) == 61            # 60 目录 + 保留的 hr:read
    assert not (OLD_PERM_CODES & codes)
    assert "hr:read" in codes                       # §8.5-2 保留

async def test_old_bindings_removed_custom_kept(db):
    await seed_auth(db)
    # role_permissions 中不再有指向旧 12 编码的行；hr 角色与 hr:read 的绑定仍在

async def test_builtin_matrix(db):
    await seed_auth(db)
    # admin 角色 is_builtin=True 且绑定恰为 9 个 "模块:*"
    # operator is_builtin=True 且绑定恰为 6 个业务模块通配（provider/model/prompt/knowledge/tool/agent）
    # viewer is_builtin=True 且绑定恰为 9 个显式 "模块:read"（不含通配）   # Review Focus 5

async def test_idempotent_rerun(db):
    await seed_auth(db); await seed_auth(db)
    # 权限/角色/用户计数与单次一致，无重复行

async def test_demo_accounts(db):
    await seed_auth(db)
    # admin：is_superuser=True 且角色含 admin；operator/viewer 用户存在并绑定同名角色
    # 三者 bcrypt verify "123456" 均通过
    # 既有 admin 用户不换号、is_superuser 保持 True                 # Review Focus 4
```

- [ ] **Step 2: 运行确认失败**

Run: `pytest test/test_seed_auth.py -v`
Expected: FAIL（现行 seed_auth 行为与断言不符 / 签名不匹配）

- [ ] **Step 3: 重写 `init_data.py`**

要点：
- `PERM_DEFS` 删除，改为从 `PERMISSION_CATALOG` 生成；新增 `OLD_PERM_CODES`（把旧 12 编码原样搬来）。
- `seed_auth` 流程：查权限表 → 目录内 code 不存在则 insert、存在则按目录更新 name/description → 删除 `OLD_PERM_CODES` 对应行（先删 `role_permissions` 绑定行再删权限行）→ 角色 upsert（含 `is_builtin=True`）→ 仅对三个内置角色删除旧绑定并按 §7.4 存储形式重新插入 → 演示账号 upsert（admin 已存在则只确保 admin 角色绑定与 is_superuser，不重置密码）。
- `main()` 调用方式不变；其余 seed_* 函数不动。

- [ ] **Step 4: 运行确认通过**

Run: `pytest test/test_seed_auth.py -v`
Expected: 5 passed

- [ ] **Step 5: 提交**

```bash
git add init_data.py test/test_seed_auth.py
git commit -m "种子数据权限目录换血完成"   # 追加署名行
```

---

### Task 2: 开发库收敛与演示账号登录验证

**Files:**
- 无代码改动（运行 `python init_data.py`）
- Test: `test/test_demo_login.py`

**Interfaces:**
- Consumes: conftest `login_as`。

- [ ] **Step 1: 写失败测试** `test/test_demo_login.py`

```python
async def test_three_demo_accounts_can_login(client, db):
    await seed_auth(db)
    for name in ("admin", "operator", "viewer"):
        headers = await login_as(client, name)
        assert headers["Authorization"].startswith("Bearer ")
```

- [ ] **Step 2: 运行确认通过**

Run: `pytest test/test_demo_login.py -v`
Expected: PASS（Task 1 已备好账号；若 FAIL 说明 seed 或登录链路有缺口，修复后重跑）

- [ ] **Step 3: 收敛开发库**

Run: `python init_data.py`
Expected: 打印各段统计；权限计数 60、角色 3、用户 ≥3；开发库既有业务演示数据计数不变。

- [ ] **Step 4: 提交**

```bash
git add test/test_demo_login.py
git commit -m "演示三账号种子登录验证"   # 追加署名行
```

## 自检清单（本计划完成时）

- [ ] `python init_data.py` 连跑两遍输出一致（幂等）。
- [ ] 老库场景：`hr` 自定义角色与其权限绑定仍在，旧 12 编码及其绑定消失。
- [ ] viewer 角色权限行全部是 `模块:read` 显式编码，无任何 `*`。
