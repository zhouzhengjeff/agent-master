@echo off
chcp 65001 >nul
title 辰光Agent平台 - 前端Mock测试启动
REM ============================================================
REM  辰光Agent平台 前端一键启动脚本（仅限前端 Mock 测试）
REM  - 强制 VITE_USE_MOCK=true（Mock 数据，无需后端）
REM  - 演示账号：admin / operator / viewer，密码均为 123456
REM  - 启动后访问 http://localhost:5173
REM ============================================================

cd /d %~dp0

echo [1/2] 检查依赖...
if not exist node_modules (
    echo       首次运行，正在安装依赖（可能需要几分钟）...
    call npm install
    if errorlevel 1 (
        echo       依赖安装失败，请检查 Node.js / npm 环境。
        pause
        exit /b 1
    )
) else (
    echo       依赖已就绪。
)

echo [2/2] 以 Mock 模式启动前端开发服务器...
echo.
echo   地址:     http://localhost:5173
echo   模式:     vite --mode mock（读取 .env.mock，Mock 数据，不连真实后端）
echo   演示账号: admin / operator / viewer （密码 123456）
echo.
echo   按 Ctrl+C 停止服务器。
echo.

call npm run dev:mock

pause
