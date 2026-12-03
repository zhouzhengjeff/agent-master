from fastapi import Depends
from fastapi.params import Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from src.infra.database import get_db
from src.core.exceptions import BizException, AuthError
from src.utils.jwt_utils import verify_jwt
from src.modules.role.model import Role
from src.modules.user.model import User


# oauth2_scheme  是  fastapi 自带的功能，从 Authorization 头中提取 bearer 开头的 token
# 以后前端发送请求；
# GET xxx
# Authorization: Bearer <你的令牌>
from src.utils.jwt_utils import oauth2_scheme  # noqa: E402

# 根据 token 的用户id ，查询用户的详细信息（含角色与权限，供 RBAC 判定）
async def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    """从 JWT token 中解析当前登录用户，用于保护接口

    角色与权限用 selectinload 显式预加载：RBAC 判定链要读 user.roles[*].permissions，
    单条带 eager-load 的查询即完成加载（PRD §14-1：每请求至多一次用户+角色+权限加载）。
    不用 db.get()，避免对象命中身份映射缓存时权限集合未加载而触发同步懒加载。
    """
    try:
        payload = verify_jwt(token)
        user_id = int(payload.get("sub"))
    except Exception as e:
        raise AuthError("未登录或 token 已过期")

    stmt = (
        select(User)
        .options(selectinload(User.roles).selectinload(Role.permissions))
        .where(User.id == user_id)
    )
    user = (await db.execute(stmt)).scalar_one_or_none()
    if not user:
        raise AuthError("用户不存在")
    if not user.is_active:
        raise AuthError("账号已被禁用")

    return user

# api/v1/users?page=1&page_size=10&keyword=张三
# select * from users where name like '%张三%' limit 20,10
class PageParams:
    """通用分页参数，通过 Depends 注入到接口中"""
    def __init__(
        self,
        page: int = Query(1, ge=1, description="页码，从1开始"),
        page_size: int = Query(10, ge=1, le=100, description="每页条数"),
        keyword: str | None = Query(None, description="搜索关键词"),
    ):
        self.page = page
        self.page_size = page_size
        self.keyword = keyword

    # 动态计算 offset 值，用于 SQL 查询中的 LIMIT 子句
    @property
    def offset(self) -> int:
        """计算 SQL OFFSET"""
        return (self.page - 1) * self.page_size