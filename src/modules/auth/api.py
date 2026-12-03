from src.modules.captcha.api import get_captcha_service
from src.modules.captcha.service import CaptchaService
from src.modules.auth.service import AuthService
from src.infra.redis_cache import get_redis_client
from redis.asyncio.client import Redis
from src.infra.database import get_db
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import APIRouter, Depends
from src.modules.auth.schema import LoginRequest, TokenResponse, MeResponse
from src.core.base_schema import ResponseSchema
from src.core.security import CurrentUser, get_current_user
from src.core.permissions import expand_permissions


router = APIRouter(prefix="/auth", tags=["Auth"])

# 依赖注入 AuthService
def get_auth_service(db: AsyncSession = Depends(get_db),
        redis: Redis = Depends(get_redis_client)) -> AuthService:
    return AuthService(db,redis)

@router.post("/login", response_model=ResponseSchema[TokenResponse], summary="用户登录")
async def login(
    data: LoginRequest,
    svc: AuthService = Depends(get_auth_service),
):
    resp =  await svc.login(data)
    return ResponseSchema(data=resp)


@router.get("/me", response_model=ResponseSchema[MeResponse], summary="当前用户身份与权限")
async def get_me(
    user: CurrentUser,
):
    """
    获取当前登录用户的角色与权限编码集合。
    这是一个"仅登录"路由，不挂权限点（operator 无任何 user/role/permission 权限也能获取）。
    """
    from src.core.permissions import expand_permissions

    # 收集用户权限
    permissions_set = set()
    for role in user.roles:
        for perm in role.permissions:
            permissions_set.add(perm.code)

    permissions = sorted(permissions_set)
    expanded_permissions = expand_permissions(permissions_set)

    roles = [
        {
            "id": role.id,
            "code": role.code,
            "name": role.name,
            "is_builtin": getattr(role, "is_builtin", False),
        }
        for role in user.roles
    ]

    me_response = MeResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        is_superuser=user.is_superuser,
        roles=roles,
        permissions=permissions,
        expanded_permissions=expanded_permissions,
    )

    return ResponseSchema(data=me_response)