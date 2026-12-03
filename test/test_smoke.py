"""
测试脚手架烟测（test-infra-plan Task 1）
"""
import pytest

from init_data import seed_auth
from test.conftest import login_as


@pytest.mark.asyncio
async def test_health_ok(client):
    """健康检查"""
    r = await client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


@pytest.mark.asyncio
async def test_unmatched_route_is_404_not_401(client, db):
    """A14：不存在的路径返回 404 而不是 401（登录用户不会被踢出）"""
    await seed_auth(db)
    headers = await login_as(client, "admin")
    r = await client.get("/api/v1/dashboard-stats", headers=headers)
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_login_returns_token(client, db):
    """登录返回有效的 token（走种子演示账号）"""
    await seed_auth(db)
    headers = await login_as(client, "admin")
    assert headers["Authorization"].startswith("Bearer ")
