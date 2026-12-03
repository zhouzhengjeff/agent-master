"""
RBAC 鉴权核心：权限依赖工厂
由 PRD §7.4 鉴权判定链、§8.4 401/403 响应约定定义

异常类定义在 src.core.exceptions 中（避免循环导入）
"""
from typing import Callable, Set, Annotated

from fastapi import Depends

from src.core.deps import get_current_user, oauth2_scheme  # noqa: F401
from src.core.exceptions import AuthError, PermissionDeniedError  # noqa: F401
from src.core.permissions import permission_satisfies
from src.modules.user.model import User

# 记录声明的权限点（供一致性测试使用）
DECLARED_PERMISSIONS: Set[str] = set()

# 公开路由白名单（免登录，PRD §8.1-①；POST /captcha 归公开见 rbac-core-plan Task 6）
PUBLIC_ROUTES: Set[tuple[str, str]] = {
    ("GET", "/health"),
    ("GET", "/api/v1/captcha"),
    ("POST", "/api/v1/captcha"),
    ("POST", "/api/v1/auth/login"),
}

# 仅登录路由（要身份不要权限点，PRD §8.1-②）
LOGIN_ONLY_ROUTES: Set[tuple[str, str]] = {
    ("GET", "/api/v1/users/me"),
    ("GET", "/api/v1/auth/me"),
}


# 类型别名：仅登录路由使用
CurrentUser = Annotated[User, Depends(get_current_user)]


def has_permission(user: User, required: str) -> bool:
    """
    检查用户是否拥有指定权限（PRD §7.4 鉴权判定链）。

    - is_superuser = True → 直接放行（R1）
    - 否则汇总用户角色的权限集合并集 → permission_satisfies 匹配
    - 权限不写入 JWT，每请求实时查库（roles/permissions 为 selectin 预加载，无 N+1）
    """
    # 超级管理员绕过（R1）
    if user.is_superuser:
        return True

    # 收集用户所有角色的权限编码并集
    held_permissions: Set[str] = set()
    for role in user.roles:
        for perm in role.permissions:
            held_permissions.add(perm.code)

    return permission_satisfies(held_permissions, required)


def require_permission(code: str) -> Callable:
    """
    权限依赖工厂（PRD §14.3 方案 1：接口级权限依赖）。

    返回一个 async 依赖：先走 get_current_user（未登录 → AuthError/401），
    再做权限判定（无权限 → PermissionDeniedError/403），通过则返回当前用户。

    用法：
        @router.post("", dependencies=[Depends(require_permission("agent:create"))])
    """
    # 登记声明的权限点，供 A15 一致性校验
    DECLARED_PERMISSIONS.add(code)

    async def permission_checker(
        user: User = Depends(get_current_user),
    ) -> User:
        if not has_permission(user, code):
            raise PermissionDeniedError(code)
        return user

    # 给依赖函数添加属性，供路由扫描识别（一致性测试用）
    permission_checker.required_permission = code  # type: ignore[attr-defined]

    return permission_checker