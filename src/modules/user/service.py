from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.role.repository import RoleRepository
from src.core.exceptions import BizException
from src.core.security import PermissionDeniedError
from src.modules.user.model import User
from src.modules.user.schema import UserCreate
from src.modules.user.repository import UserRepository
from src.utils.password_utils import hash_password


class UserService:
    def __init__(self, db: AsyncSession):
        self.repo = UserRepository(db)
        self.role_repo = RoleRepository(db)

    async def create_user(self, data: UserCreate, actor: User | None = None) -> User:
        if await self.repo.get_by_username(data.username):
            raise BizException(code=400, message="用户名已存在")
        if await self.repo.get_by_email(data.email):
            raise BizException(code=400, message="邮箱已存在")

        user = User(
            username=data.username,
            email=data.email,
            hashed_password=hash_password(data.password),  # 项目开发时用 bcrypt 等加密
        )

        # 角色分配（PRD §6.3 / §19-1）：
        # - 显式传 role_ids → 校验并绑定（沿用 R3：非超管不得授予 admin 角色）
        # - 未传 → 默认绑定内置 viewer；viewer 不存在则无角色、不报错
        requested_role_ids = data.role_ids or []
        roles = None
        if requested_role_ids:
            role_list = await self.role_repo.get_by_ids(requested_role_ids)
            if len(role_list) != len(requested_role_ids):
                raise BizException(code=30002, message="有部分角色不存在")
            if any(r.code == "admin" for r in role_list) and not (actor and actor.is_superuser):
                raise PermissionDeniedError(message="仅超级管理员可授予 admin 角色")  # R3
            roles = role_list
        else:
            viewer = await self.role_repo.get_by_code("viewer")
            roles = [viewer] if viewer else []

        if roles is not None:
            # 在 add 之前设置 relationship，避免异步懒加载
            user.roles = roles

        return await self.repo.create(user)

    async def get_user(self, user_id: int) -> User:
        user = await self.repo.get_by_id(user_id)
        if not user:
            raise BizException(code=404, message="用户不存在")
        return user

    async def list_users(self, offset: int = 0, limit: int = 100):
        return await self.repo.get_all(offset=offset, limit=limit)

    async def assign_roles(self, user_id: int, role_ids: list[int], actor: User) -> User:
        # 1. 查找用户（显式预加载旧角色集合，用于 R3 的"移除方向"判定），不存在抛异常
        user = await self.repo.get_with_roles(user_id)
        if not user:
            raise BizException(code=30001, message="用户不存在")

        # 2. 通过 RoleRepository.get_by_ids(role_ids) 批量查询角色
        role_list = await self.role_repo.get_by_ids(role_ids)

        # 3. 校验数量是否匹配
        if len(role_list) != len(role_ids):
            raise BizException(code=30002, message="有部分角色不存在")

        # 4. R3：授予或移除 admin 角色仅限超级管理员（PRD §7.5）
        target_has_admin = any(r.code == "admin" for r in role_list)
        current_has_admin = any(r.code == "admin" for r in user.roles)
        if (target_has_admin or current_has_admin) and not actor.is_superuser:
            raise PermissionDeniedError(message="仅超级管理员可授予或移除 admin 角色")

        # 5. user.roles = role_list（整体替换）
        user.roles = role_list
        # 6. flush + refresh
        await self.repo.update(user)
        # 7. 返回 user
        return user

    async def get_user_with_roles(self, user_id: int) -> User:
        # 返回的 User 对象显式预加载 roles（含权限），供 /users/{id} 与 /users/{id}/roles 使用
        user = await self.repo.get_with_roles(user_id)
        if not user:
            raise BizException(code=404, message="用户不存在")
        return user

    async def search_page(self, offset: int,
                          limit: int,
                          keyword: str | None) -> tuple[list[User], int]:
        return await self.repo.search_page(offset, limit, keyword)

    async def delete_user(self, user_id: int, actor: User) -> None:
        # R4：系统必须保留至少一个超级管理员（PRD §7.5，A11）。
        # 边界是"最后一个"：存在两个超管时删除其一必须成功。
        target = await self.repo.get_by_id(user_id)
        if not target:
            raise BizException(code=404, message="用户不存在")
        if target.is_superuser:
            total_superusers = await self.repo.count_superusers()
            if total_superusers <= 1:
                raise BizException(code=400, message="系统必须保留至少一个超级管理员")
        await self.repo.delete_by_id(user_id)
