from src.core.exceptions import BizException
from src.core.security import PermissionDeniedError
from src.modules.role.schema import RoleUpdate
from src.modules.role.model import Role
from src.modules.role.schema import RoleCreate
from src.modules.permission.repository import PermissionRepository
from src.modules.role.repository import RoleRepository
from sqlalchemy.ext.asyncio import AsyncSession


class RoleService:
    def __init__(self, db: AsyncSession):
        self.repo = RoleRepository(db)
        self.permission_repo = PermissionRepository(db)

    @staticmethod
    def _guard_builtin_admin(role: Role) -> None:
        """R2：内置 admin 角色不可删除、权限集合不可修改（PRD §7.5，A8）。

        保护对象固定为 code == "admin" 且 is_builtin 的角色；
        operator / viewer 可改名、可删、可改权限（§6.1、§7.4）——过严即为缺陷。
        超级管理员同样不能绕过（R1 只放行鉴权，R2 是数据不变量）。
        """
        if role.is_builtin and role.code == "admin":
            raise PermissionDeniedError(message="内置管理员角色受保护")

    async def create_role(self, data: RoleCreate) -> Role:
        # 检查 code 是否已存在
        role = await self.repo.get_by_code(data.code)
        if role:
            raise BizException(code=400, message=f"角色 {data.code}-{data.name} 已经存在")

        role = Role(**data.model_dump())
        role = await self.repo.create(role)
        return role

    async def get_role(self, role_id: int) -> Role:
        # 查不到抛异常；显式预加载 permissions，避免异步懒加载
        role = await self.repo.get_with_permissions(role_id)
        if not role:
            raise BizException(code=404, message=f"角色 {role_id} 不存在")
        return role

    async def list_roles(self) -> list[Role]:
        roles = await self.repo.get_all()
        return roles

    async def update_role(self, role_id: int, data: RoleUpdate) -> Role:
        # R2 不约束改名/改描述（role-plan Global Constraints：§8.2 只把 DELETE 与
        # /{id}/permissions 纳入 R2），因此本方法不加内置守卫
        role = await self.get_role(role_id)
        role.name = data.name or role.name
        role.description = data.description or role.description
        role = await self.repo.update(role)
        return role

    async def delete_role(self, role_id: int) -> None:
        # 先取角色（不存在 → 业务错误），再执行内置守卫，最后删除
        role = await self.get_role(role_id)
        self._guard_builtin_admin(role)
        await self.repo.delete_by_id(role_id)
        return None

    async def assign_permissions(self, role_id: int, permission_ids: list[int]) -> Role:
        # 这是本节的重点方法！
        # 1. 查找角色，不存在抛异常
        role = await self.get_role(role_id)
        # 1.5 内置守卫必须在任何写操作之前（role-plan Review Focus 2：
        #     不能有"部分写入后才发现受保护"的中间态）
        self._guard_builtin_admin(role)
        # 2. 根据 permission_ids 批量查询 Permission 对象
        permission_list = await self.permission_repo.get_by_ids(permission_ids)

        # 3. 校验：如果查到的数量 != 传入的数量，说明有无效 ID，抛异常
        if len(permission_list) != len(permission_ids):
            raise BizException(code=400, message="权限 ID 列表中包含无效 ID")

        # 4. 直接替换角色的权限列表：role.permissions = permission_list
        role.permissions = permission_list

        # 5. flush + refresh
        await self.repo.update(role)
        # 6. 返回更新后的 role（会自动带上新的 permissions）
        return role

    async def search_page(self, offset: int,
                          limit: int,
                          keyword: str | None) -> tuple[list[Role], int]:
        return await self.repo.search_page(offset, limit, keyword)
