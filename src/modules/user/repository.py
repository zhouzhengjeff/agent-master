from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from src.core.base_repository import BaseRepository
from src.modules.role.model import Role
from src.modules.user.model import User

class UserRepository(BaseRepository[User]):
    SEARCH_FIELDS = [
        'username',
        'email'
    ]
    def __init__(self, db: AsyncSession):
        super().__init__(User, db)

    async def get_by_username(self, username: str) -> User | None:
        stmt = select(User).where(User.username == username)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_email(self, email: str) -> User | None:
        stmt = select(User).where(User.email == email)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_with_roles(self, user_id: int) -> User | None:
        """带角色（及角色权限）显式预加载的用户查询。

        替换角色 / 保护规则判定都要读或写 user.roles；用 selectinload 显式加载，
        避免对象命中身份映射缓存时触发同步懒加载（异步会话下会抛 MissingGreenlet）。
        """
        stmt = (
            select(User)
            .options(selectinload(User.roles).selectinload(Role.permissions))
            .where(User.id == user_id)
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def count_superusers(self) -> int:
        """统计启用中的超级管理员数量（R4 判定用，单次聚合查询）"""
        stmt = select(func.count()).select_from(User).where(User.is_superuser == True)  # noqa: E712
        return (await self.db.execute(stmt)).scalar() or 0

    # 分页搜索
    async def search_page(self, offset: int,
                          limit: int,
                          keyword: str | None) -> tuple[list[User], int]:
        return await self.get_page(offset, limit, keyword, self.SEARCH_FIELDS)
