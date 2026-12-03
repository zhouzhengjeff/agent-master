from src.core.deps import PageParams
from src.modules.role.schema import RoleRead
from src.modules.user.model import User
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from src.infra.database import get_db
from src.core.base_schema import ResponseSchema, PageResult
from src.modules.user.schema import UserCreate, UserRead, UserAssignRoles, UserWithRolesRead
from src.modules.user.service import UserService
# 路由 → 权限映射见 docs/design/plans/user-plan.md；默认拒绝逐路由声明（PRD §8.1/§14.3）
from src.core.security import require_permission, CurrentUser

router = APIRouter(prefix="/users", tags=["User"])

# 依赖注入 UserService
def get_user_service(db: AsyncSession = Depends(get_db)) -> UserService:
    return UserService(db)


# POST /users
@router.post(
    "",
    response_model=ResponseSchema[UserRead],
    summary="创建用户",
    dependencies=[Depends(require_permission("user:create"))],
)
async def create_user(
    data: UserCreate,
    current_user: CurrentUser,
    svc: UserService = Depends(get_user_service),
):
    # 由于返回的是 ORM 模型对象
    user = await svc.create_user(data, actor=current_user)

    return ResponseSchema(data=UserRead.model_validate(user))

@router.get(
    "/search",
    response_model=ResponseSchema[PageResult[UserRead]],
    summary="分页搜索用户",
    dependencies=[Depends(require_permission("user:read"))],
)
async def list_search_results(svc: UserService = Depends(get_user_service),
                              params: PageParams = Depends()):
    """分页搜索权限"""
    users, total_count = await svc.search_page(params.offset, params.page_size, params.keyword)

    # 列表推导式
    users = [UserRead.model_validate(p) for p in users]
    page_result =  PageResult(
        items=users,
        total=total_count,
        page=params.page,
        page_size=params.page_size,
    )
    return ResponseSchema(data=page_result)

@router.get("/me", response_model=ResponseSchema[UserRead], summary="获取当前登录用户信息")
async def read_me(
    current_user: CurrentUser
):
    # 注意：本函数原名 get_current_user，遮蔽了同名导入，已改名消除（user-plan Review Focus 6）
    # "仅登录"路由：不挂权限点（PRD §8.1-②）
    return ResponseSchema(data=UserRead.model_validate(current_user))

@router.get(
    "/{user_id}",
    response_model=ResponseSchema[UserWithRolesRead],
    dependencies=[Depends(require_permission("user:read"))],
)
async def get_user(
    user_id: int,
    svc: UserService = Depends(get_user_service),
):
    user = await svc.get_user_with_roles(user_id)
    return ResponseSchema(data=UserWithRolesRead.model_validate(user))


@router.get(
    "",
    response_model=ResponseSchema[list[UserRead]],
    dependencies=[Depends(require_permission("user:read"))],
)
async def list_users(
    offset: int = 0,
    limit: int = 100,
    svc: UserService = Depends(get_user_service),
):
    users = await svc.list_users(offset, limit)
    return ResponseSchema(data=[UserRead.model_validate(u) for u in users])

# PUT	/api/v1/users/{user_id}/roles	给用户分配角色
@router.put(
    "/{user_id}/roles",
    response_model=ResponseSchema[UserWithRolesRead],
    dependencies=[Depends(require_permission("user:assign_role"))],
)
async def user_assign_roles(
    user_id: int,
    roles: UserAssignRoles,
    current_user: CurrentUser,
    svc: UserService = Depends(get_user_service),
):
    # R3：授予/移除 admin 角色仅限超级管理员（在 service 内判定）
    user = await svc.assign_roles(user_id, roles.role_ids, actor=current_user)
    return ResponseSchema(data=UserWithRolesRead.model_validate(user))


# GET	/api/v1/users/{user_id}/roles	查看用户的角色列表
@router.get(
    "/{user_id}/roles",
    response_model=ResponseSchema[list[RoleRead]],
    dependencies=[Depends(require_permission("user:read"))],
)
async def get_user_roles_list(
    user_id: int,
    svc: UserService = Depends(get_user_service),
):
    user = await svc.get_user_with_roles(user_id)
    if user.roles:
        return ResponseSchema(data=[RoleRead.model_validate(r) for r in user.roles])
    return ResponseSchema(data=[])


@router.delete(
    "/{user_id}",
    response_model=ResponseSchema[bool],
    dependencies=[Depends(require_permission("user:delete"))],
)
async def delete_user(
    user_id: int,
    current_user: CurrentUser,
    svc: UserService = Depends(get_user_service),
):
    # R4：不可删除最后一个超级管理员（在 service 内判定）
    await svc.delete_user(user_id, actor=current_user)
    return ResponseSchema()
