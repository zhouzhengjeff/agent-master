from pydantic import BaseModel, Field
from typing import List

# {
#   "username": "testuser",
#   "password": "123456",
#   "captcha_key": "550e8400-e29b-41d4-a716-446655440000",
#   "captcha_code": "A3BX"
# }
class LoginRequest(BaseModel):
    username: str
    password: str
    captcha_key: str
    captcha_code: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class MeRole(BaseModel):
    """当前用户的角色信息"""
    id: int
    code: str
    name: str
    is_builtin: bool = False

    model_config = {"from_attributes": True}


class MeResponse(BaseModel):
    """当前用户身份与权限响应"""
    id: int
    username: str
    email: str
    is_superuser: bool
    roles: List[MeRole]
    permissions: List[str]  # 角色权限编码原样并集，包含通配
    expanded_permissions: List[str]  # 展开后的显式权限列表

    model_config = {"from_attributes": True}