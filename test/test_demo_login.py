"""
演示三账号登录验证（seed-data-plan Task 2）
"""
import pytest

from init_data import seed_auth
from test.conftest import login_as


@pytest.mark.asyncio
async def test_three_demo_accounts_can_login(client, db):
    await seed_auth(db)
    for name in ("admin", "operator", "viewer"):
        headers = await login_as(client, name)
        assert headers["Authorization"].startswith("Bearer ")
