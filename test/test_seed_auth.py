"""
种子数据换血测试（seed-data-plan Task 1）

用"老库形态"预置：旧 12 编码权限、非内置 admin/operator 角色、自定义权限 hr:read
绑定在自定义角色 hr 上、admin 超管用户绑 admin 角色。验证 seed_auth 幂等换血：
目录 upsert、旧编码定向清理、自定义权限保留、内置矩阵、演示账号。
"""
import pytest
from sqlalchemy import select, func

from init_data import seed_auth, OLD_PERM_CODES, DELETABLE_OLD_CODES
from src.core.permissions import PERMISSION_CATALOG
from src.modules.permission.model import Permission
from src.modules.role.model import Role, role_permissions
from src.modules.user.model import User, user_roles
from src.utils.password_utils import hash_password, verify_password


async def build_old_db(db):
    """预置老库形态"""
    # 旧 12 编码权限
    old_perms = {}
    for code in OLD_PERM_CODES:
        p = Permission(code=code, name=f"旧-{code}", description="旧")
        db.add(p)
        old_perms[code] = p
    # 自定义权限 hr:read
    hr_perm = Permission(code="hr:read", name="人事阅读", description="自定义")
    db.add(hr_perm)
    await db.flush()

    # 旧角色（非内置）
    admin_role = Role(code="admin", name="旧管理员", description="旧", is_builtin=False)
    op_role = Role(code="operator", name="旧运营", description="旧", is_builtin=False)
    hr_role = Role(code="hr", name="HR", description="自定义角色", is_builtin=False)
    db.add_all([admin_role, op_role, hr_role])
    await db.flush()

    # hr 角色绑定 hr:read
    await db.execute(role_permissions.insert().values(role_id=hr_role.id, permission_id=hr_perm.id))
    # admin 角色绑定一个旧编码
    await db.execute(role_permissions.insert().values(role_id=admin_role.id, permission_id=old_perms["user:list"].id))

    # admin 超管用户
    admin_user = User(
        username="admin", email="admin@example.com",
        hashed_password=hash_password("old-password"),
        is_superuser=True, is_active=True,
    )
    db.add(admin_user)
    await db.flush()
    await db.execute(user_roles.insert().values(user_id=admin_user.id, role_id=admin_role.id))
    await db.commit()
    return {"hr_role_id": hr_role.id, "hr_perm_id": hr_perm.id}


@pytest.mark.asyncio
async def test_catalog_full_upsert(db):
    await build_old_db(db)
    await seed_auth(db)
    codes = {c for (c,) in (await db.execute(select(Permission.code))).all()}
    assert len(codes) == 61                      # 60 目录 + 保留的 hr:read
    assert not (DELETABLE_OLD_CODES & codes)     # 4 个旧显式编码已删
    assert "hr:read" in codes                    # §8.5-2 自定义权限保留


@pytest.mark.asyncio
async def test_old_bindings_removed_custom_kept(db):
    await build_old_db(db)
    await seed_auth(db)
    # role_permissions 中不再有指向已删除旧编码的行
    deleted_ids = {p.id for p in (await db.execute(select(Permission))).scalars().all()
                   if p.code in DELETABLE_OLD_CODES}
    assert deleted_ids == set()
    # hr 角色与 hr:read 的绑定仍在
    hr_role = (await db.execute(select(Role).where(Role.code == "hr"))).scalar_one()
    bound = {p.code for p in hr_role.permissions}
    assert "hr:read" in bound


@pytest.mark.asyncio
async def test_builtin_matrix(db):
    await build_old_db(db)
    await seed_auth(db)
    admin = (await db.execute(select(Role).where(Role.code == "admin"))).scalar_one()
    operator = (await db.execute(select(Role).where(Role.code == "operator"))).scalar_one()
    viewer = (await db.execute(select(Role).where(Role.code == "viewer"))).scalar_one()

    assert admin.is_builtin and operator.is_builtin and viewer.is_builtin
    assert {p.code for p in admin.permissions} == {
        f"{m}:*" for m in ("user", "role", "permission", "provider", "model", "prompt", "knowledge", "tool", "agent")
    }
    assert {p.code for p in operator.permissions} == {
        f"{m}:*" for m in ("provider", "model", "prompt", "knowledge", "tool", "agent")
    }
    # viewer 恰为 9 个显式 read，不含通配（Review Focus 5）
    viewer_codes = {p.code for p in viewer.permissions}
    assert viewer_codes == {
        f"{m}:read" for m in ("user", "role", "permission", "provider", "model", "prompt", "knowledge", "tool", "agent")
    }
    assert not any("*" in c for c in viewer_codes)


@pytest.mark.asyncio
async def test_idempotent_rerun(db):
    await build_old_db(db)
    await seed_auth(db)
    counts_once = {
        "perm": (await db.execute(select(func.count()).select_from(Permission))).scalar(),
        "role": (await db.execute(select(func.count()).select_from(Role))).scalar(),
        "user": (await db.execute(select(func.count()).select_from(User))).scalar(),
    }
    await seed_auth(db)
    counts_twice = {
        "perm": (await db.execute(select(func.count()).select_from(Permission))).scalar(),
        "role": (await db.execute(select(func.count()).select_from(Role))).scalar(),
        "user": (await db.execute(select(func.count()).select_from(User))).scalar(),
    }
    assert counts_once == counts_twice


@pytest.mark.asyncio
async def test_demo_accounts(db):
    await build_old_db(db)
    await seed_auth(db)
    for username, role_code, is_super in (("admin", "admin", True), ("operator", "operator", False), ("viewer", "viewer", False)):
        user = (await db.execute(select(User).where(User.username == username))).scalar_one()
        assert user.is_superuser is is_super
        assert role_code in {r.code for r in user.roles}
    # 既有 admin 不重置密码（老库密码 old-password 仍可验证）
    admin = (await db.execute(select(User).where(User.username == "admin"))).scalar_one()
    assert verify_password("old-password", admin.hashed_password)
    # 新演示账号密码 123456
    for username in ("operator", "viewer"):
        user = (await db.execute(select(User).where(User.username == username))).scalar_one()
        assert verify_password("123456", user.hashed_password)
