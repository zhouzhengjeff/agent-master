"""
RBAC 测试脚手架（test-infra-plan）
- 独立测试库 test_chenguang.db，每用例 drop_all + create_all，与开发库物理隔离
- httpx.AsyncClient + ASGITransport（不触发 lifespan，不依赖 MinIO/Redis 真实服务）
- login_as：向应用实际使用的 fakeredis 实例预置已知验证码后走真实登录链路
"""
import os
import sys
from typing import AsyncGenerator

import pytest
import pytest_asyncio
from httpx import AsyncClient, ASGITransport
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine, async_sessionmaker

# 添加项目根目录到路径
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# 测试数据库名称（可用环境变量 TEST_DB_NAME 覆盖，便于并行执行互不干扰）
TEST_DB_NAME = os.environ.get("TEST_DB_NAME", "test_chenguang.db")

# 导入所有 ORM 模型，确保 Base.metadata 包含所有表（captcha/auth 模块无 model.py）
from src.core.base_model import Base
import src.modules.user.model  # noqa: F401
import src.modules.role.model  # noqa: F401
import src.modules.permission.model  # noqa: F401
import src.modules.provider.model  # noqa: F401
import src.modules.model.model  # noqa: F401
import src.modules.prompt.model  # noqa: F401
import src.modules.knowledge.model  # noqa: F401
import src.modules.tool.model  # noqa: F401
import src.modules.agent.model  # noqa: F401



# 创建测试用的数据库引擎（SQLite 不传 pool_size 等参数）
test_engine = create_async_engine(
    f"sqlite+aiosqlite:///./{TEST_DB_NAME}",
    echo=False,
)

# 创建会话工厂
TestSessionLocal = async_sessionmaker(
    test_engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


@pytest_asyncio.fixture
async def db() -> AsyncGenerator[AsyncSession, None]:
    """为每个测试创建干净的数据库（drop_all + create_all + 种子由用例自行调用）"""
    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)

    async with TestSessionLocal() as session:
        yield session


@pytest_asyncio.fixture
async def app():
    """获取 FastAPI 应用实例"""
    from src.main import create_app
    yield create_app()


@pytest_asyncio.fixture
async def client(app, db) -> AsyncGenerator[AsyncClient, None]:
    """创建 httpx 测试客户端，并把 get_db 指向测试会话"""
    from src.infra.database import get_db

    async def override_get_db():
        yield db

    app.dependency_overrides[get_db] = override_get_db
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as ac:
            yield ac
    finally:
        app.dependency_overrides.pop(get_db, None)


async def login_as(client: AsyncClient, username: str, password: str = "123456") -> dict:
    """
    登录并返回 {"Authorization": "Bearer <token>"} 请求头。

    验证码绕过方式：向应用实际使用的 fakeredis 实例（src.infra.redis_cache._redis_client）
    预置已知验证码，再携带该 key/code 走真实登录链路——不 mock 校验逻辑。
    """
    from src.infra.redis_cache import get_redis_client

    redis = await get_redis_client()
    captcha_key = "test-captcha-rbac"
    await redis.set(f"captcha:{captcha_key}", "TEST", ex=300)

    response = await client.post(
        "/api/v1/auth/login",
        json={
            "username": username,
            "password": password,
            "captcha_key": captcha_key,
            "captcha_code": "TEST",  # CaptchaService 用小写比对
        },
    )
    if response.status_code != 200:
        raise AssertionError(f"登录失败 [{username}]: {response.status_code} {response.text}")

    token = response.json()["data"]["access_token"]
    return {"Authorization": f"Bearer {token}"}


# 烟测用例见 test/test_smoke.py；本文件只提供 fixtures 与 login_as 辅助函数。
