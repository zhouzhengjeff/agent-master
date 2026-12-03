"""
RBAC 鉴权判定链测试（rbac-core-plan Task 3）

用探针 app 验证 has_permission / require_permission 的核心语义：
R1 超管旁路、通配满足、403 含权限点、多角色并集、权限实时生效。
"""
import pytest
import pytest_asyncio
from fastapi import Depends
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select, delete
from sqlalchemy.orm import selectinload
from datetime import datetime, timezone, timedelta
import jwt

from src.core.security import has_permission, require_permission, DECLARED_PERMISSIONS
from src.modules.user.model import User
from src.modules.role.model import Role, role_permissions, user_roles
from src.modules.permission.model import Permission
from src.utils.password_utils import hash_password
from src.utils.jwt_utils import SECRET_KEY, ALGORITHM
from src.main import create_app
from src.infra.database import get_db

from test.conftest import TestSessionLocal, test_engine
from src.core.base_model import Base


@pytest_asyncio.fixture
async def db():
    """每用例重建测试库"""
    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    async with TestSessionLocal() as session:
        yield session


@pytest_asyncio.fixture
async def app(db):
    """创建带探针路由的应用"""
    app = create_app()

    async def override_get_db():
        yield db

    app.dependency_overrides[get_db] = override_get_db

    # 探针路由
    @app.get("/probe-agent-create")
    async def probe_agent_create(user=Depends(require_permission("agent:create"))):
        return {"user_id": user.id}

    @app.get("/probe-agent-read")
    async def probe_agent_read(user=Depends(require_permission("agent:read"))):
        return {"user_id": user.id}

    @app.get("/probe-prompt-create")
    async def probe_prompt_create(user=Depends(require_permission("prompt:create"))):
        return {"user_id": user.id}

    yield app


@pytest_asyncio.fixture
async def client(app):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


def encode_test_jwt(user_id: int, expired: bool = False) -> str:
    exp = datetime.now(timezone.utc) - timedelta(minutes=1) if expired else datetime.now(timezone.utc) + timedelta(minutes=30)
    return jwt.encode({"sub": str(user_id), "exp": exp, "iat": datetime.now(timezone.utc)}, key=SECRET_KEY, algorithm=ALGORITHM)


async def load_user_with_perms(db, user_id: int) -> User:
    """与 get_current_user 相同的 eager-load 方式加载用户（避免测试内懒加载）"""
    stmt = (
        select(User)
        .options(selectinload(User.roles).selectinload(Role.permissions))
        .where(User.id == user_id)
    )
    return (await db.execute(stmt)).scalar_one()


async def make_user_with_perms(db, username: str, *, is_superuser: bool = False, perm_codes: list[str] | None = None) -> User:
    """造一个用户；perm_codes 非空时建一个角色并绑定这些权限"""
    role = None
    if perm_codes:
        role = Role(code=f"role_{username}", name=username, description="")
        db.add(role)
        await db.flush()
        for code in perm_codes:
            perm = (await db.execute(select(Permission).where(Permission.code == code))).scalar_one_or_none()
            if not perm:
                perm = Permission(code=code, name=code, description="")
                db.add(perm)
                await db.flush()
            await db.execute(role_permissions.insert().values(role_id=role.id, permission_id=perm.id))
    user = User(
        username=username,
        email=f"{username}@test.com",
        hashed_password=hash_password("123456"),
        is_active=True,
        is_superuser=is_superuser,
    )
    if role:
        user.roles = [role]
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


@pytest.mark.asyncio
async def test_superuser_without_roles_passes(app, db, client):
    """R1：无任何角色的超管也放行"""
    su = await make_user_with_perms(db, "su_probe", is_superuser=True)
    r = await client.get("/probe-agent-create", headers={"Authorization": f"Bearer {encode_test_jwt(su.id)}"})
    assert r.status_code == 200


@pytest.mark.asyncio
async def test_wildcard_role_can_create(app, db, client):
    """持有 agent:* 满足 agent:create（§19-5）"""
    op = await make_user_with_perms(db, "op_probe", perm_codes=["agent:*"])
    r = await client.get("/probe-agent-create", headers={"Authorization": f"Bearer {encode_test_jwt(op.id)}"})
    assert r.status_code == 200


@pytest.mark.asyncio
async def test_viewer_cannot_create_gets_403(app, db, client):
    """只读角色写操作 → 403，message 含所需权限点（A2 最小形态）"""
    vw = await make_user_with_perms(db, "vw_probe", perm_codes=["agent:read"])
    r = await client.get("/probe-agent-create", headers={"Authorization": f"Bearer {encode_test_jwt(vw.id)}"})
    assert r.status_code == 403
    assert "agent:create" in r.json()["message"]


@pytest.mark.asyncio
async def test_viewer_can_read(app, db, client):
    vw = await make_user_with_perms(db, "vw_read", perm_codes=["agent:read"])
    r = await client.get("/probe-agent-read", headers={"Authorization": f"Bearer {encode_test_jwt(vw.id)}"})
    assert r.status_code == 200


@pytest.mark.asyncio
async def test_multi_role_union(app, db, client):
    """多角色权限取并集：agent:read + prompt:* → 两个探针都过，user:create 不过"""
    r1 = Role(code="m1", name="m1", description="")
    r2 = Role(code="m2", name="m2", description="")
    db.add_all([r1, r2])
    await db.flush()
    p1 = Permission(code="agent:read", name="agent:read")
    p2 = Permission(code="prompt:*", name="prompt:*")
    db.add_all([p1, p2])
    await db.flush()
    await db.execute(role_permissions.insert().values(role_id=r1.id, permission_id=p1.id))
    await db.execute(role_permissions.insert().values(role_id=r2.id, permission_id=p2.id))
    user = User(username="multi", email="multi@test.com", hashed_password=hash_password("123456"), is_active=True)
    user.roles = [r1, r2]
    db.add(user)
    await db.commit()
    user = await load_user_with_perms(db, user.id)

    assert has_permission(user, "agent:read") is True
    assert has_permission(user, "prompt:create") is True
    assert has_permission(user, "user:create") is False


@pytest.mark.asyncio
async def test_permission_change_takes_effect_without_relogin(app, db, client):
    """A10 最小形态：判定实时查库，改角色权限后同一 token 立即生效"""
    vw = await make_user_with_perms(db, "vw_live", perm_codes=["agent:read"])
    headers = {"Authorization": f"Bearer {encode_test_jwt(vw.id)}"}

    r1 = await client.get("/probe-agent-create", headers=headers)
    assert r1.status_code == 403

    # 给 vw 的角色追加 agent:*
    role = (await db.execute(select(Role).where(Role.code == "role_vw_live"))).scalar_one()
    wc = (await db.execute(select(Permission).where(Permission.code == "agent:*"))).scalar_one_or_none()
    if wc is None:
        wc = Permission(code="agent:*", name="Agent管理", description="")
        db.add(wc)
        await db.flush()
    await db.execute(role_permissions.insert().values(role_id=role.id, permission_id=wc.id))
    await db.commit()

    # 真实场景中 get_current_user 每请求 eager-load（无缓存）；
    # 测试共享同一 session，显式失效以模拟"下一请求重新查库"
    db.expire_all()

    r2 = await client.get("/probe-agent-create", headers=headers)
    assert r2.status_code == 200


@pytest.mark.asyncio
async def test_factory_registers_code_in_declared_permissions():
    require_permission("knowledge:upload")
    assert "knowledge:upload" in DECLARED_PERMISSIONS
