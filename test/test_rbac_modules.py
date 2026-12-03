"""
模块级 RBAC 验收测试（PRD §13 A1–A11）

覆盖各模块计划书的核心场景（HTTP 层打接口，不走 UI）：
- A1 匿名删除 Agent → 401
- A2 viewer 写操作 → 403，message 含所需权限点
- A3 operator 业务模块操作成功（provider 全生命周期）
- A4 operator 分配角色 → 403
- A8 admin 删除内置 admin 角色 → 403"内置管理员角色受保护"
- A9 新用户（不选角色）默认 viewer 视角
- A10 权限实时生效（改角色后不重新登录）
- A11 删除最后一个超级管理员 → 400（HTTP 200 + 业务码）
- /auth/me 三视角权限数据
- R2 保护 operator/viewer 可改可删（不过严）
"""
import pytest

from init_data import seed_auth
from test.conftest import login_as

AGENT_PAYLOAD = {
    "name": "RBAC 测试 Agent",
    "type": "conversation",
    "model_id": None,
    "config": {"model": {"temperature": 0.5}},
}

PROVIDER_PAYLOAD = {
    "name": "RBAC 测试供应商",
    "type": "openai",
    "endpoint": "http://127.0.0.1:1/v1",
    "api_key": "sk-rbac-secret-do-not-leak",
    "description": "rbac",
}


# ---------- A1：匿名写操作必须 401 ----------

@pytest.mark.asyncio
async def test_anonymous_write_routes_return_401(client, db):
    await seed_auth(db)
    assert (await client.delete("/api/v1/agents/1")).status_code == 401            # A1
    assert (await client.post("/api/v1/agents", json=AGENT_PAYLOAD)).status_code == 401
    assert (await client.delete("/api/v1/providers/1")).status_code == 401
    assert (await client.post("/api/v1/providers", json=PROVIDER_PAYLOAD)).status_code == 401
    assert (await client.delete("/api/v1/users/1")).status_code == 401
    assert (await client.delete("/api/v1/roles/1")).status_code == 401
    assert (await client.delete("/api/v1/permissions/1")).status_code == 401
    assert (await client.delete("/api/v1/prompts/1")).status_code == 401
    assert (await client.delete("/api/v1/tools/1")).status_code == 401
    assert (await client.delete("/api/v1/knowledge-bases/1")).status_code == 401
    assert (await client.delete("/api/v1/models/1")).status_code == 401


@pytest.mark.asyncio
async def test_anonymous_read_routes_return_401(client, db):
    """默认拒绝：读接口同样要求登录（§8.1-③）"""
    await seed_auth(db)
    assert (await client.get("/api/v1/agents")).status_code == 401
    assert (await client.get("/api/v1/providers")).status_code == 401
    assert (await client.get("/api/v1/roles/")).status_code == 401


# ---------- A2：viewer 写操作 403 且 message 含权限点 ----------

@pytest.mark.asyncio
async def test_viewer_write_routes_403_with_required_code(client, db):
    await seed_auth(db)
    headers = await login_as(client, "viewer")

    r = await client.post("/api/v1/agents", json=AGENT_PAYLOAD, headers=headers)
    assert r.status_code == 403 and "agent:create" in r.json()["message"]

    r = await client.delete("/api/v1/agents/1", headers=headers)
    assert r.status_code == 403 and "agent:delete" in r.json()["message"]

    r = await client.post("/api/v1/providers", json=PROVIDER_PAYLOAD, headers=headers)
    assert r.status_code == 403 and "provider:create" in r.json()["message"]
    # api_key 不回显（provider-plan Review Focus 3）
    assert "sk-rbac-secret-do-not-leak" not in r.text

    r = await client.post("/api/v1/prompts", json={"name": "x", "content": "y"}, headers=headers)
    assert r.status_code == 403 and "prompt:create" in r.json()["message"]

    r = await client.post("/api/v1/tools", json={"name": "x", "type": "builtin"}, headers=headers)
    assert r.status_code == 403 and "tool:create" in r.json()["message"]

    r = await client.post("/api/v1/tools/1/enable", headers=headers)
    assert r.status_code == 403 and "tool:update" in r.json()["message"]
    r = await client.post("/api/v1/tools/1/disable", headers=headers)
    assert r.status_code == 403 and "tool:update" in r.json()["message"]

    r = await client.put("/api/v1/knowledge-bases/1/config", json={}, headers=headers)
    assert r.status_code == 403 and "knowledge:update" in r.json()["message"]

    r = await client.post("/api/v1/knowledge-bases/1/retrieval-test", json={"query": "x"}, headers=headers)
    assert r.status_code == 403 and "knowledge:retrieval_test" in r.json()["message"]

    r = await client.post("/api/v1/users", json={"username": "x", "email": "x@e.com", "password": "123456"}, headers=headers)
    assert r.status_code == 403 and "user:create" in r.json()["message"]

    r = await client.put("/api/v1/users/2/roles", json={"role_ids": [1]}, headers=headers)
    assert r.status_code == 403 and "user:assign_role" in r.json()["message"]       # A4


# ---------- viewer 可读（§19-3）----------

@pytest.mark.asyncio
async def test_viewer_can_read_all_modules(client, db):
    await seed_auth(db)
    headers = await login_as(client, "viewer")
    assert (await client.get("/api/v1/agents", headers=headers)).status_code == 200
    assert (await client.get("/api/v1/providers", headers=headers)).status_code == 200
    assert (await client.get("/api/v1/models", headers=headers)).status_code == 200
    assert (await client.get("/api/v1/prompts", headers=headers)).status_code == 200
    assert (await client.get("/api/v1/knowledge-bases", headers=headers)).status_code == 200
    assert (await client.get("/api/v1/tools", headers=headers)).status_code == 200
    # viewer 可读系统管理列表
    assert (await client.get("/api/v1/roles/", headers=headers)).status_code == 200
    assert (await client.get("/api/v1/permissions/", headers=headers)).status_code == 200
    assert (await client.get("/api/v1/users/search", headers=headers)).status_code == 200


# ---------- operator 无系统管理权限（A4 扩展形态）----------

@pytest.mark.asyncio
async def test_operator_system_routes_403(client, db):
    await seed_auth(db)
    headers = await login_as(client, "operator")
    assert (await client.get("/api/v1/users/search", headers=headers)).status_code == 403
    assert (await client.get("/api/v1/roles/", headers=headers)).status_code == 403
    assert (await client.get("/api/v1/permissions/", headers=headers)).status_code == 403


# ---------- A3：operator 业务模块全生命周期 ----------

@pytest.mark.asyncio
async def test_operator_provider_full_lifecycle(client, db):
    await seed_auth(db)
    headers = await login_as(client, "operator")

    created = await client.post("/api/v1/providers", json=PROVIDER_PAYLOAD, headers=headers)
    assert created.status_code == 200
    pid = created.json()["data"]["id"]

    assert (await client.put(f"/api/v1/providers/{pid}", json={"description": "rbac2"}, headers=headers)).status_code == 200
    # 连接测试只断言鉴权层：不得 401/403（外呼结果不作断言）
    test_resp = await client.post(f"/api/v1/providers/{pid}/test", headers=headers)
    assert test_resp.status_code not in (401, 403)
    assert (await client.delete(f"/api/v1/providers/{pid}", headers=headers)).status_code == 200


@pytest.mark.asyncio
async def test_operator_agent_create_and_read(client, db):
    await seed_auth(db)
    headers = await login_as(client, "operator")
    created = await client.post("/api/v1/agents", json=AGENT_PAYLOAD, headers=headers)
    assert created.status_code == 200
    agent_id = created.json()["data"]["id"]
    assert (await client.get(f"/api/v1/agents/{agent_id}", headers=headers)).status_code == 200
    assert (await client.get(f"/api/v1/agents/{agent_id}/versions", headers=headers)).status_code == 200
    assert (await client.post(f"/api/v1/agents/{agent_id}/start", headers=headers)).status_code == 200
    assert (await client.post(f"/api/v1/agents/{agent_id}/stop", headers=headers)).status_code == 200
    assert (await client.delete(f"/api/v1/agents/{agent_id}", headers=headers)).status_code == 200


# ---------- A8 / R2：内置 admin 角色保护 ----------

async def _get_role_id(client, headers, code):
    roles = (await client.get("/api/v1/roles/", headers=headers)).json()["data"]
    return next(r["id"] for r in roles if r["code"] == code)


@pytest.mark.asyncio
async def test_delete_builtin_admin_role_returns_403(client, db):
    await seed_auth(db)
    headers = await login_as(client, "admin")
    admin_role_id = await _get_role_id(client, headers, "admin")
    r = await client.delete(f"/api/v1/roles/{admin_role_id}", headers=headers)
    assert r.status_code == 403 and "内置管理员角色受保护" in r.json()["message"]


@pytest.mark.asyncio
async def test_modify_builtin_admin_permissions_returns_403_and_unchanged(client, db):
    await seed_auth(db)
    headers = await login_as(client, "admin")
    admin_role_id = await _get_role_id(client, headers, "admin")
    before = {p["code"] for p in
              (await client.get(f"/api/v1/roles/{admin_role_id}", headers=headers)).json()["data"]["permissions"]}
    perms = (await client.get("/api/v1/permissions/", headers=headers)).json()["data"]
    user_read = next(p["id"] for p in perms if p["code"] == "user:read")
    r = await client.put(f"/api/v1/roles/{admin_role_id}/permissions",
                         json={"permission_ids": [user_read]}, headers=headers)
    assert r.status_code == 403 and "内置管理员角色受保护" in r.json()["message"]
    after = {p["code"] for p in
             (await client.get(f"/api/v1/roles/{admin_role_id}", headers=headers)).json()["data"]["permissions"]}
    assert after == before


@pytest.mark.asyncio
async def test_builtin_admin_rename_is_allowed(client, db):
    """R2 只约束删除与权限集合修改；改名允许（role-plan Global Constraints）"""
    await seed_auth(db)
    headers = await login_as(client, "admin")
    admin_role_id = await _get_role_id(client, headers, "admin")
    r = await client.put(f"/api/v1/roles/{admin_role_id}", json={"name": "平台管理员"}, headers=headers)
    assert r.status_code == 200


@pytest.mark.asyncio
async def test_operator_viewer_roles_modifiable_and_deletable(client, db):
    """operator/viewer 角色可改可删（Review Focus 1：过严即为缺陷）"""
    await seed_auth(db)
    headers = await login_as(client, "admin")
    viewer_role_id = await _get_role_id(client, headers, "viewer")
    assert (await client.put(f"/api/v1/roles/{viewer_role_id}", json={"name": "只读访客"}, headers=headers)).status_code == 200
    assert (await client.delete(f"/api/v1/roles/{viewer_role_id}", headers=headers)).status_code == 200


# ---------- A5：admin 全通 ----------

@pytest.mark.asyncio
async def test_admin_superuser_all_modules_ok(client, db):
    await seed_auth(db)
    headers = await login_as(client, "admin")
    for path in ("/api/v1/agents", "/api/v1/providers", "/api/v1/models", "/api/v1/prompts",
                 "/api/v1/knowledge-bases", "/api/v1/tools", "/api/v1/roles/",
                 "/api/v1/permissions/", "/api/v1/users/search"):
        assert (await client.get(path, headers=headers)).status_code == 200, path


# ---------- A9：新用户默认 viewer ----------

@pytest.mark.asyncio
async def test_created_user_defaults_to_viewer(client, db):
    await seed_auth(db)
    headers = await login_as(client, "admin")
    r = await client.post("/api/v1/users",
                          json={"username": "newbie", "email": "n@e.com", "password": "123456"},
                          headers=headers)
    assert r.status_code == 200
    uid = r.json()["data"]["id"]
    roles = (await client.get(f"/api/v1/users/{uid}/roles", headers=headers)).json()["data"]
    assert [x["code"] for x in roles] == ["viewer"]


@pytest.mark.asyncio
async def test_default_viewer_user_is_read_only(client, db):
    """A9：默认 viewer 用户登录后写操作 403"""
    await seed_auth(db)
    admin_headers = await login_as(client, "admin")
    await client.post("/api/v1/users",
                      json={"username": "ro_user", "email": "ro@e.com", "password": "123456"},
                      headers=admin_headers)
    headers = await login_as(client, "ro_user")
    r = await client.post("/api/v1/agents", json=AGENT_PAYLOAD, headers=headers)
    assert r.status_code == 403


# ---------- A10：权限实时生效 ----------

@pytest.mark.asyncio
async def test_role_change_takes_effect_without_relogin(client, db):
    await seed_auth(db)
    headers = await login_as(client, "viewer")     # 登录一次，token 固定复用
    assert (await client.post("/api/v1/agents", json=AGENT_PAYLOAD, headers=headers)).status_code == 403

    me = (await client.get("/api/v1/auth/me", headers=headers)).json()["data"]
    admin_headers = await login_as(client, "admin")
    operator_role_id = await _get_role_id(client, admin_headers, "operator")
    put = await client.put(f"/api/v1/users/{me['id']}/roles",
                           json={"role_ids": [operator_role_id]}, headers=admin_headers)
    assert put.status_code == 200

    again = await client.post("/api/v1/agents", json=AGENT_PAYLOAD, headers=headers)  # 同一 token
    assert again.status_code == 200                                                    # A10


# ---------- A11：最后一个超级管理员不可删除 ----------

@pytest.mark.asyncio
async def test_delete_last_superuser_rejected(client, db):
    await seed_auth(db)
    headers = await login_as(client, "admin")
    admin_id = (await client.get("/api/v1/users/me", headers=headers)).json()["data"]["id"]
    r = await client.delete(f"/api/v1/users/{admin_id}", headers=headers)
    assert r.status_code == 200                            # 业务错误族维持 HTTP 200
    body = r.json()
    assert body["code"] == 400 and "超级管理员" in body["message"]


@pytest.mark.asyncio
async def test_delete_one_of_two_superusers_ok(client, db):
    """R4 边界是"最后一个"而非"不能删超管"：两个超管删其一必须成功"""
    await seed_auth(db)
    headers = await login_as(client, "admin")
    # 建第二个超管（直接造库：本版无授予 is_superuser 的接口，R7）
    # 复用 db fixture 的会话，避免第二个连接在 SQLite 上锁库
    from src.modules.user.model import User
    from src.utils.password_utils import hash_password
    second = User(username="second_su", email="s2@e.com",
                  hashed_password=hash_password("123456"), is_superuser=True, is_active=True)
    db.add(second)
    await db.commit()
    await db.refresh(second)
    second_id = second.id
    r = await client.delete(f"/api/v1/users/{second_id}", headers=headers)
    assert r.status_code == 200 and r.json()["code"] == 200


# ---------- /auth/me 三视角 ----------

@pytest.mark.asyncio
async def test_auth_me_operator_permissions(client, db):
    await seed_auth(db)
    headers = await login_as(client, "operator")
    r = await client.get("/api/v1/auth/me", headers=headers)
    assert r.status_code == 200
    data = r.json()["data"]
    assert "agent:*" in data["permissions"]
    assert "agent:create" in data["expanded_permissions"]
    assert "user:create" not in data["expanded_permissions"]
    assert data["roles"][0]["code"] == "operator"
    assert data["is_superuser"] is False


@pytest.mark.asyncio
async def test_auth_me_admin_superuser_flags(client, db):
    await seed_auth(db)
    headers = await login_as(client, "admin")
    data = (await client.get("/api/v1/auth/me", headers=headers)).json()["data"]
    assert data["is_superuser"] is True


@pytest.mark.asyncio
async def test_auth_me_viewer_read_only(client, db):
    await seed_auth(db)
    headers = await login_as(client, "viewer")
    data = (await client.get("/api/v1/auth/me", headers=headers)).json()["data"]
    assert set(data["permissions"]) == {
        f"{m}:read" for m in ("user", "role", "permission", "provider", "model", "prompt", "knowledge", "tool", "agent")
    }


@pytest.mark.asyncio
async def test_auth_me_anonymous_401(client, db):
    await seed_auth(db)
    r = await client.get("/api/v1/auth/me")
    assert r.status_code == 401 and r.json()["code"] == 401


# ---------- R3：admin 角色授予/移除仅限超级管理员 ----------

@pytest.mark.asyncio
async def test_non_superuser_cannot_assign_admin_role(client, db):
    """即使持有 user:assign_role，非超管也不能授予 admin 角色（R3）"""
    await seed_auth(db)
    admin_headers = await login_as(client, "admin")
    # 造一个持 user:assign_role 的自定义角色用户
    perms = (await client.get("/api/v1/permissions/", headers=admin_headers)).json()["data"]
    assign_perm_id = next(p["id"] for p in perms if p["code"] == "user:assign_role")
    role = await client.post("/api/v1/roles", json={"code": "hr", "name": "HR"}, headers=admin_headers)
    role_id = role.json()["data"]["id"]
    await client.put(f"/api/v1/roles/{role_id}/permissions",
                     json={"permission_ids": [assign_perm_id]}, headers=admin_headers)
    user = await client.post("/api/v1/users",
                             json={"username": "hr_mgr", "email": "hr@e.com", "password": "123456",
                                   "role_ids": [role_id]},
                             headers=admin_headers)
    hr_headers = await login_as(client, "hr_mgr")

    admin_role_id = await _get_role_id(client, admin_headers, "admin")
    target_uid = user.json()["data"]["id"]
    r = await client.put(f"/api/v1/users/{target_uid}/roles",
                         json={"role_ids": [admin_role_id]}, headers=hr_headers)
    assert r.status_code == 403 and "admin" in r.json()["message"]


@pytest.mark.asyncio
async def test_superuser_can_assign_and_remove_admin_role(client, db):
    """超管授予/移除 admin 均可（R3 双向、不过严）"""
    await seed_auth(db)
    headers = await login_as(client, "admin")
    admin_role_id = await _get_role_id(client, headers, "admin")
    viewer_role_id = await _get_role_id(client, headers, "viewer")
    user = await client.post("/api/v1/users",
                             json={"username": "promo", "email": "p@e.com", "password": "123456"},
                             headers=headers)
    uid = user.json()["data"]["id"]
    assert (await client.put(f"/api/v1/users/{uid}/roles",
                             json={"role_ids": [admin_role_id]}, headers=headers)).status_code == 200
    assert (await client.put(f"/api/v1/users/{uid}/roles",
                             json={"role_ids": [viewer_role_id]}, headers=headers)).status_code == 200


# ---------- A12：过期 token → 401 ----------

@pytest.mark.asyncio
async def test_expired_token_returns_http_401(client, db):
    await seed_auth(db)
    import jwt as pyjwt
    from datetime import datetime, timezone, timedelta
    from src.utils.jwt_utils import SECRET_KEY, ALGORITHM
    token = pyjwt.encode(
        {"sub": "1", "exp": datetime.now(timezone.utc) - timedelta(minutes=1)},
        key=SECRET_KEY, algorithm=ALGORITHM,
    )
    r = await client.get("/api/v1/agents", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 401 and r.json()["code"] == 401
