from src.utils.jwt_utils import encode_jwt, verify_jwt

import pytest


def test_encode_jwt():
    payload = {"id": 123, "username": "leifengyang"}
    token = encode_jwt(payload)
    print(f"token: {token}")
    assert token is not None

def test_verify_jwt():
    payload = {"sub": "123", "username": "leifengyang"}
    token = encode_jwt(payload)
    payload2 = verify_jwt(token)
    print(f"payload: {payload2}")
    assert payload2 is not None
    assert payload2["sub"] == "123"
    assert payload2["username"] == "leifengyang"

def test_my_token():
    # 原用例使用硬编码 token，其 exp 已随时间过期（2026-03-17）；
    # 改为动态构造合法 token 验证 verify_jwt 的解析语义。
    # 注意：PyJWT 2.10+ 要求 sub 声明必须是字符串（RFC 7519），
    # int 型 sub 会在 decode 时抛 InvalidSubjectError → "非法token"。
    payload = {"sub": "2", "username": "leifengyang", "email": "lfy@example.com"}
    token = encode_jwt(payload)
    payload2 = verify_jwt(token)
    print(f"payload: {payload2}")
    assert payload2 is not None
    assert payload2["sub"] == "2"
    assert payload2["username"] == "leifengyang"

