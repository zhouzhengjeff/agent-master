"""
统一异常定义
"""
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from loguru import logger
from starlette.status import HTTP_401_UNAUTHORIZED, HTTP_403_FORBIDDEN
from starlette.exceptions import HTTPException as StarletteHTTPException


# 定义常用的错误码，错误消息
ERROR_CODE_400 = 400
ERROR_MSG_400 = "请求参数错误"

ERROR_CODE_404 = 404
ERROR_MSG_404 = "资源不存在"

ERROR_CODE_500 = 500
ERROR_MSG_500 = "服务器内部错误"

ERR_PERM_NOT_FOUND = 40003
ERR_PERM_NOT_FOUND_MSG = "权限不存在"


class AuthError(Exception):
    """认证失败异常 → HTTP 401"""
    def __init__(self, message: str = "未登录或 token 已过期"):
        self.message = message


class PermissionDeniedError(Exception):
    """授权失败异常 → HTTP 403

    required: 所需权限点编码（用于日志审计）
    message:  可选自定义文案（如内置保护规则），默认为 "无权限执行该操作，缺少权限: {required}"
    """
    def __init__(self, required: str = "", message: str | None = None):
        self.required = required
        self.message = message or f"无权限执行该操作，缺少权限: {required}"


class BizException(Exception):
    """业务异常"""
    def __init__(self, code: int = 400, message: str = "业务异常"):
        self.code = code
        self.message = message


def register_exception_handlers(app: FastAPI) -> None:

    @app.exception_handler(BizException)
    async def biz_exception_handler(request: Request, exc: BizException):
        return JSONResponse(
            status_code=200,
            content={"code": exc.code, "message": exc.message, "data": None},
        )

    @app.exception_handler(AuthError)
    async def auth_error_handler(request: Request, exc: AuthError):
        """认证失败 → HTTP 401 + 统一响应体"""
        return JSONResponse(
            status_code=HTTP_401_UNAUTHORIZED,
            content={"code": 401, "message": exc.message, "data": None},
        )

    @app.exception_handler(PermissionDeniedError)
    async def permission_denied_handler(request: Request, exc: PermissionDeniedError):
        """授权失败 → HTTP 403 + 包含所需权限点的 message"""
        logger.warning(f"403 越权: path={request.url.path}, 需要权限={exc.required}")
        return JSONResponse(
            status_code=HTTP_403_FORBIDDEN,
            content={"code": 403, "message": exc.message, "data": None},
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(request: Request, exc: StarletteHTTPException):
        """
        规范化 401 响应：FastAPI 的 OAuth2PasswordBearer 抛出的 401
        必须转换为统一的响应体格式
        其余 HTTPException 维持 FastAPI 默认响应
        """
        if exc.status_code == HTTP_401_UNAUTHORIZED:
            return JSONResponse(
                status_code=HTTP_401_UNAUTHORIZED,
                content={"code": 401, "message": "未登录或 token 已过期", "data": None},
            )
        # 其余 HTTPException 维持 FastAPI 默认响应
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail},
        )

    @app.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception):
        logger.exception(f"Unhandled exception: {exc}")
        return JSONResponse(
            status_code=500,
            content={"code": 500, "message": "服务器内部错误", "data": None},
        )