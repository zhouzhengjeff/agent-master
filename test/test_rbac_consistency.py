"""
权限表与路由声明一致性校验（A15，rbac-core-plan Task 6）

四条断言：
1. DECLARED_PERMISSIONS ⊆ PERMISSION_CATALOG —— 路由声明的编码必须存在于权限表
2. 每个 /api/v1/** 路由必须落在三分类之一：公开白名单 / 仅登录白名单 / 已挂
   required_permission 的路由——新加路由若未声明，则视为需要认证（默认拒绝）
3. catalog 中的通配编码前缀必须属于 MODULES
4. 本版全部业务路由已挂权（PRD §8.1 默认拒绝全覆盖达成）：
   未来新增路由若未声明访问控制，test_every_api_route_is_classified 会失败。

注：本项目所用 FastAPI 版本中，include_router 产出的路由元数据 path 不含挂载前缀，
完整路径 = include_context.prefix + route.path，_iter_routes 已做还原。
"""
from fastapi.routing import APIRoute

from src.main import app
from src.core.security import DECLARED_PERMISSIONS, PUBLIC_ROUTES, LOGIN_ONLY_ROUTES
from src.core.permissions import PERMISSION_CATALOG, MODULES
from src.core.deps import get_current_user


def _iter_routes(prefix: str = ""):
    """递归遍历 app 全部 APIRoute，返回 (method, 完整路径, route)"""
    for route in app.routes:
        if isinstance(route, APIRoute):
            full_path = prefix + route.path
            for method in route.methods:
                if method != "HEAD":
                    yield method, full_path, route
            continue
        # 新版 FastAPI：include_router 生成 _IncludedRouter，前缀在其 include_context 中
        included = getattr(route, "original_router", None)
        ctx = getattr(route, "include_context", None)
        if included is not None and ctx is not None:
            child_prefix = prefix + (getattr(ctx, "prefix", "") or "")
            yield from _iter_routes_in_router(included, child_prefix)


def _iter_routes_in_router(router, prefix: str):
    for route in router.routes:
        if isinstance(route, APIRoute):
            full_path = prefix + route.path
            for method in route.methods:
                if method != "HEAD":
                    yield method, full_path, route
            continue
        included = getattr(route, "original_router", None)
        ctx = getattr(route, "include_context", None)
        if included is not None and ctx is not None:
            child_prefix = prefix + (getattr(ctx, "prefix", "") or "")
            yield from _iter_routes_in_router(included, child_prefix)


def _route_has_permission_declaration(route: APIRoute) -> bool:
    """递归检查路由依赖链：带 required_permission 属性（require_permission 产出）
    或依赖 get_current_user（仅登录路由）"""

    def scan_dependant(dep):
        if dep is None:
            return False
        call = dep.call
        if call is get_current_user:
            return True
        if call is not None and hasattr(call, "required_permission"):
            return True
        for inner in dep.dependencies or []:
            if scan_dependant(inner):
                return True
        return False

    # 路由级依赖与端点参数 Depends 都已汇入 dependant.dependencies
    for dep in route.dependant.dependencies or []:
        if scan_dependant(dep):
            return True

    return False


def test_declared_codes_are_subset_of_catalog():
    """A15：路由声明的权限编码必须都在权限目录里"""
    unknown = DECLARED_PERMISSIONS - set(PERMISSION_CATALOG.keys())
    assert not unknown, f"路由声明了权限表中不存在的编码: {sorted(unknown)}"


def test_every_api_route_is_classified():
    """每个 /api/v1/** 路由必须归入三分类之一（默认拒绝全覆盖，§8.1）"""
    allowed = PUBLIC_ROUTES | LOGIN_ONLY_ROUTES
    offenders = []
    for method, full_path, route in _iter_routes():
        if not full_path.startswith("/api/v1"):
            continue
        key = (method, full_path)
        if key in allowed:
            continue
        if _route_has_permission_declaration(route):
            continue
        offenders.append(key)
    assert not offenders, f"未声明访问控制的路由（默认拒绝要求挂权限点或进白名单）: {offenders}"


def test_wildcards_in_catalog_use_module_prefixes():
    bad = {
        code: f"{code} 的模块前缀不属于 MODULES"
        for code in PERMISSION_CATALOG
        if code.endswith(":*") and code[:-2] not in MODULES
    }
    assert not bad, bad


def test_protected_route_count_matches_expectation():
    """已挂权限的路由数应为 72（78 个路由 - GET/POST /captcha - /auth/login - /users/me - /auth/me - /health）

    精确计数防"顺手加路由不挂权限"的回归；新增路由时同步更新此数。
    """
    protected = {
        (method, full_path)
        for method, full_path, route in _iter_routes()
        if full_path.startswith("/api/v1")
        and (method, full_path) not in PUBLIC_ROUTES
        and (method, full_path) not in LOGIN_ONLY_ROUTES
        and _route_has_permission_declaration(route)
    }
    assert len(protected) == 72, f"期望 72 条受保护路由，实际 {len(protected)}: {sorted(protected)}"
