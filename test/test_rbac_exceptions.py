"""
RBAC 异常与 HTTP 状态码处理器测试
"""
import pytest
from fastapi import FastAPI, Depends
from fastapi.security import OAuth2PasswordBearer
from httpx import AsyncClient, ASGITransport

from src.core.security import AuthError, PermissionDeniedError, require_permission
from src.core.exceptions import register_exception_handlers
from src.core.deps import get_current_user


def create_test_app():
    """创建一个用于探针测试的独立应用"""
    app = FastAPI()
    register_exception_handlers(app)

    # 探针路由
    @app.get("/probe-auth")
    async def probe_auth():
        raise AuthError()

    @app.get("/probe-perm")
    async def probe_perm():
        raise PermissionDeniedError("agent:create")

    @app.get("/probe-oauth")
    async def probe_oauth(user=Depends(OAuth2PasswordBearer(tokenUrl="x"))):
        return {"user": user}

    @app.get("/probe-404")
    async def probe_404():
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Not Found")

    return app


@pytest.mark.asyncio
async def test_auth_error_returns_http_401_unified_body():
    """AuthError 应该返回 HTTP 401 + 统一响应体"""
    app = create_test_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        r = await client.get("/probe-auth")
        assert r.status_code == 401
        body = r.json()
        assert body["code"] == 401
        assert "message" in body
        assert body["data"] is None


@pytest.mark.asyncio
async def test_permission_denied_returns_http_403_with_required_code():
    """PermissionDeniedError 应该返回 HTTP 403 + 包含所需权限点的 message"""
    app = create_test_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        r = await client.get("/probe-perm")
        assert r.status_code == 403
        body = r.json()
        assert body["code"] == 403
        assert "agent:create" in body["message"]


@pytest.mark.asyncio
async def test_missing_header_oauth_401_is_normalized():
    """缺失的 Authorization 头应该返回统一的 401 响应体"""
    app = create_test_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        r = await client.get("/probe-oauth")
        assert r.status_code == 401
        body = r.json()
        assert "code" in body
        assert "message" in body
        assert "data" in body


@pytest.mark.asyncio
async def test_other_http_exception_keeps_fastapi_default():
    """除 401 外的 HTTPException 应该保持 FastAPI 默认响应"""
    app = create_test_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        r = await client.get("/probe-404")
        assert r.status_code == 404
        body = r.json()
        assert "detail" in body