"""
权限表与路由声明一致性校验（A15，rbac-core-plan Task 6）

三条断言：
1. DECLARED_PERMISSIONS ⊆ PERMISSION_CATALOG —— 路由声明的编码必须存在于权限表
2. 每个 /api/v1/** 路由必须落在 三分类之一：
   公开白名单 / 仅登录白名单 / 已挂 required_permission 的路由
   —— 新加路由若未声明，则视为需要认证，allowlist 之外不得有遗漏
3. catalog 中的通配编码前缀必须属于 MODULES

UNPROTECTED_ALLOWLIST 是"棘轮"：记录当前尚未挂权限点的 (method, path)。
各模块计划书完成挂权任务后删除自己前缀对应的条目；条目清空之日即 §8.1 默认拒绝全覆盖达成。
"""
from fastapi.routing import APIRoute

from src.main import app
from src.core.security import DECLARED_PERMISSIONS, PUBLIC_ROUTES, LOGIN_ONLY_ROUTES
from src.core.permissions import PERMISSION_CATALOG, MODULES
from src.core.deps import get_current_user


# 当前（本计划完成时）尚无鉴权声明的路由全集
UNPROTECTED_ALLOWLIST = {
    # ---- auth（/auth/me 已收口到 LOGIN_ONLY_ROUTES，auth/captcha 属公开）----
    ("POST", "/captcha"),
    # ---- user ----
    ("POST", "/users"),
    ("GET", "/users/search"),
    ("GET", "/users/{user_id}"),
    ("GET", "/users"),
    ("PUT", "/users/{user_id}/roles"),
    ("GET", "/users/{user_id}/roles"),
    ("DELETE", "/users/{user_id}"),
    # ---- permission ----
    ("GET", "/permissions/search"),
    ("GET", "/permissions/{permission_id}"),
    ("GET", "/permissions/"),
    ("POST", "/permissions"),
    ("PUT", "/permissions/{permission_id}"),
    ("DELETE", "/permissions/{permission_id}"),
    # ---- role ----
    ("GET", "/roles/search"),
    ("POST", "/roles"),
    ("GET", "/roles/{role_id}"),
    ("GET", "/roles/"),
    ("PUT", "/roles/{role_id}"),
    ("DELETE", "/roles/{role_id}"),
    ("PUT", "/roles/{role_id}/permissions"),
    # ---- provider ----
    ("POST", "/providers"),
    ("GET", "/providers"),
    ("GET", "/providers/{provider_id}"),
    ("PUT", "/providers/{provider_id}"),
    ("DELETE", "/providers/{provider_id}"),
    ("POST", "/providers/{provider_id}/test"),
    # ---- model ----
    ("POST", "/models"),
    ("GET", "/models"),
    ("GET", "/models/{model_id}"),
    ("PUT", "/models/{model_id}"),
    ("DELETE", "/models/{model_id}"),
    # ---- prompt ----
    ("POST", "/prompts"),
    ("GET", "/prompts"),
    ("GET", "/prompts/{prompt_id}"),
    ("PUT", "/prompts/{prompt_id}"),
    ("DELETE", "/prompts/{prompt_id}"),
    ("POST", "/prompts/{prompt_id}/publish"),
    ("GET", "/prompts/{prompt_id}/versions"),
    ("POST", "/prompts/{prompt_id}/rollback"),
    # ---- knowledge ----
    ("POST", "/knowledge-bases"),
    ("GET", "/knowledge-bases"),
    ("GET", "/knowledge-bases/{kb_id}"),
    ("PUT", "/knowledge-bases/{kb_id}"),
    ("PUT", "/knowledge-bases/{kb_id}/config"),
    ("DELETE", "/knowledge-bases/{kb_id}"),
    ("POST", "/knowledge-bases/{kb_id}/documents"),
    ("GET", "/knowledge-bases/{kb_id}/documents"),
    ("DELETE", "/knowledge-bases/{kb_id}/documents/{doc_id}"),
    ("POST", "/knowledge-bases/{kb_id}/documents/{doc_id}/retry"),
    ("GET", "/knowledge-bases/{kb_id}/documents/{doc_id}/segments"),
    ("GET", "/knowledge-bases/{kb_id}/segments"),
    ("PUT", "/knowledge-bases/{kb_id}/segments/{seg_id}"),
    ("DELETE", "/knowledge-bases/{kb_id}/segments/{seg_id}"),
    ("POST", "/knowledge-bases/{kb_id}/retrieval-test"),
    # ---- tool ----
    ("POST", "/tools"),
    ("GET", "/tools"),
    ("GET", "/tools/{tool_id}"),
    ("PUT", "/tools/{tool_id}"),
    ("DELETE", "/tools/{tool_id}"),
    ("POST", "/tools/{tool_id}/enable"),
    ("POST", "/tools/{tool_id}/disable"),
    ("POST", "/tools/{tool_id}/test"),
    # ---- agent ----
    ("POST", "/agents"),
    ("GET", "/agents"),
    ("GET", "/agents/{agent_id}"),
    ("PUT", "/agents/{agent_id}"),
    ("DELETE", "/agents/{agent_id}"),
    ("POST", "/agents/{agent_id}/start"),
    ("POST", "/agents/{agent_id}/stop"),
    ("POST", "/agents/{agent_id}/publish"),
    ("GET", "/agents/{agent_id}/versions"),
    ("POST", "/agents/{agent_id}/rollback"),
}


def _iter_routes():
    """递归遍历 app 全部 APIRoute（含 include_router 的嵌套路由）"""
    for route in app.routes:
        if isinstance(route, APIRoute):
            for method in route.methods:
                if method != "HEAD":
                    yield method, route
        # 新版 FastAPI 的 include_router 会生成 _IncludedRouter，需经 original_router 下钻
        original = getattr(route, "original_router", None)
        if original is not None:
            yield from _iter_routes_of(original)


def _iter_routes_of(router):
    for route in router.routes:
        if isinstance(route, APIRoute):
            for method in route.methods:
                if method != "HEAD":
                    yield method, route
        original = getattr(route, "original_router", None)
        if original is not None:
            yield from _iter_routes_of(original)


def _route_has_permission_declaration(route: APIRoute) -> bool:
    """递归检查路由的依赖链：带 required_permission 属性（require_permission 产出）或 get_current_user"""

    def scan_dependant(dep):
        if dep is None:
            return False
        # 依赖函数本身
        call = dep.call
        if call is get_current_user:
            return True
        if call is not None and hasattr(call, "required_permission"):
            return True
        # 依赖链中的子依赖
        for inner in dep.dependencies or []:
            if scan_dependant(inner):
                return True
        return False

    # 1. 路由级依赖 (router.dependencies=[] 或 route.dependant.dependencies)
    for dep in route.dependant.dependencies or []:
        if scan_dependant(dep):
            return True

    # 2. 端点函数参数中的 Depends
    for param in route.dependant.params or []:
        for dep in param.dependencies or []:
            if scan_dependant(dep):
                return True

    return False


def test_declared_codes_are_subset_of_catalog():
    """A15：路由声明的权限编码必须都在权限目录里"""
    unknown = DECLARED_PERMISSIONS - set(PERMISSION_CATALOG.keys())
    assert not unknown, f"路由声明了权限表中不存在的编码: {sorted(unknown)}"


def test_every_api_route_is_classified():
    """每个 /api/v1/** 路由必须归入三分类之一（默认拒绝棘轮）"""
    allowed = PUBLIC_ROUTES | LOGIN_ONLY_ROUTES | UNPROTECTED_ALLOWLIST
    offenders = []
    for method, route in _iter_routes():
        if not route.path.startswith("/api/v1"):
            continue
        key = (method, route.path)
        if key in allowed:
            continue
        if _route_has_permission_declaration(route):
            continue
        offenders.append(key)
    assert not offenders, f"未声明访问控制的路由: {offenders}"


def test_wildcards_in_catalog_use_module_prefixes():
    bad = {
        code: f"{code} 的模块前缀不属于 MODULES"
        for code in PERMISSION_CATALOG
        if code.endswith(":*") and code[:-2] not in MODULES
    }
    assert not bad, bad


def test_allowlist_matches_current_unprotected_routes():
    """allowlist 条目数与实际未挂权限路由数一致（不多不少）"""
    actual_unprotected = set()
    for method, route in _iter_routes():
        if not route.path.startswith("/api/v1"):
            continue
        key = (method, route.path)
        if key in PUBLIC_ROUTES or key in LOGIN_ONLY_ROUTES:
            continue
        if _route_has_permission_declaration(route):
            continue
        actual_unprotected.add(key)

    missing = actual_unprotected - UNPROTECTED_ALLOWLIST
    stale = UNPROTECTED_ALLOWLIST - actual_unprotected
    assert not missing, f"allowlist 漏记了未挂权限的路由: {sorted(missing)}"
    assert not stale, f"allowlist 含已挂权限或不存在的路由（模块计划书应删除这些条目）: {sorted(stale)}"