@echo off
chcp 936 >nul 2>nul
setlocal EnableDelayedExpansion
cd /d "%~dp0"

set "ROOT=%CD%"
set "PY=%ROOT%\.venv\Scripts\python.exe"
REM 让 Python 输出编码与控制台页面一致，避免输出乱码
set "PYTHONIOENCODING=gbk"

echo ================================================
echo   程光 Agent 平台 - 一键启动
echo   数据库: SQLite    缓存: fakeredis  (无需 Docker)
echo ================================================
echo.

REM ==================== 1. Python 环境 ====================
echo [1/5] 检查 Python 环境 ...
set "SYS_PY="

REM 依次尝试常见的 Python 稳定版本路径及命令，优先使用 3.10~3.13
set "CANDIDATES[0]=%LocalAppData%\Programs\Python\Python313\python.exe"
set "CANDIDATES[1]=%LocalAppData%\Programs\Python\Python312\python.exe"
set "CANDIDATES[2]=%LocalAppData%\Programs\Python\Python311\python.exe"
set "CANDIDATES[3]=%LocalAppData%\Programs\Python\Python310\python.exe"
set "CANDIDATES[4]=C:\Python313\python.exe"
set "CANDIDATES[5]=C:\Python312\python.exe"
set "CANDIDATES[6]=C:\Python311\python.exe"
set "CANDIDATES[7]=C:\Python310\python.exe"

for /L %%i in (0,1,7) do (
    if not defined SYS_PY (
        set "CAND=!CANDIDATES[%%i]!"
        if exist "!CAND!" (
            "!CAND!" -c "import sys" >nul 2>&1
            if not errorlevel 1 set "SYS_PY=!CAND!"
        )
    )
)

if not defined SYS_PY (
    where py >nul 2>&1
    if not errorlevel 1 (
        py -3.13 -c "import sys" >nul 2>&1
        if not errorlevel 1 (
            set "SYS_PY=py -3.13"
        ) else (
            py -3.10 -c "import sys" >nul 2>&1
            if not errorlevel 1 (
                set "SYS_PY=py -3.10"
            ) else (
                py -3 -c "import sys" >nul 2>&1
                if not errorlevel 1 set "SYS_PY=py -3"
            )
        )
    )
)

if not defined SYS_PY (
    where python >nul 2>&1
    if not errorlevel 1 (
        python -c "import sys" >nul 2>&1
        if not errorlevel 1 set "SYS_PY=python"
    )
)

if not defined SYS_PY (
    echo.
    echo [错误] 未检测到可用的 Python 3.10+。请安装 Python 3.10~3.13，
    echo        安装时勾选 "Add Python to PATH"，或安装 py 启动器后重试。
    echo.
    pause
    exit /b 1
)

REM 判断虚拟环境是否可用：python.exe 存在不代表可用。
REM 若 .venv 从其他机器拷贝/创建，pyvenv.cfg 指向的基础解释器在本机不存在，
REM 此时直接运行 "%PY%" 会报 "did not find executable"。
if exist "%PY%" (
    "%PY%" -c "import sys" >nul 2>&1
    if errorlevel 1 (
        echo       检测到虚拟环境 .venv 已损坏，正在重建 ...
        rmdir /s /q ".venv"
        set "PY_MISSING=1"
    ) else (
        echo       虚拟环境已就绪
    )
) else (
    set "PY_MISSING=1"
)

if defined PY_MISSING (
    echo       创建虚拟环境 .venv ...
    "%SYS_PY%" -m venv .venv
    if errorlevel 1 (
        echo.
        echo [错误] 创建虚拟环境失败，请确认所选 Python 安装完整。
        pause
        exit /b 1
    )
    echo       虚拟环境已创建
)

REM ==================== 2. 依赖安装 ====================
echo [2/5] 检查后端依赖 ...
"%PY%" -c "import fastapi, uvicorn, aiosqlite, fakeredis, alembic, sqlalchemy" >nul 2>&1
if errorlevel 1 (
    echo       正在安装后端依赖，首次运行可能需要几分钟 ...
    "%PY%" -m pip install -r requirements.txt
    if errorlevel 1 (
        echo.
        echo [错误] 依赖安装失败。可尝试切换国内镜像源后重试：
        echo        pip config set global.index-url https://pypi.tuna.tsinghua.edu.cn/simple
        echo.
        pause
        exit /b 1
    )
)
echo       依赖检查通过

REM ==================== 3. 数据库 ====================
echo [3/5] 准备数据库 ...
"%PY%" bootstrap_db.py
if errorlevel 1 (
    echo.
    echo [错误] 数据库初始化失败，请查看上方日志。
    pause
    exit /b 1
)

REM ==================== 4. 前端依赖 ====================
echo [4/5] 检查前端依赖 ...
if not exist "%ROOT%\app\node_modules" (
    echo       首次运行，正在安装 npm 依赖，请耐心等待 ...
    pushd "%ROOT%\app"
    call npm.cmd install
    popd
    if errorlevel 1 (
        echo.
        echo [错误] npm 依赖安装失败，请确认已安装 Node.js 18 及以上版本。
        pause
        exit /b 1
    )
) else (
    echo       前端依赖已就绪
)

REM ==================== 5. 启动服务 ====================
echo [5/5] 启动服务 ...

call :port_busy 8080
if "!BUSY!"=="1" (
    echo       端口 8080 已被占用，将继续使用已运行的后端服务。
) else (
    start "程光Agent-后端 8080" cmd /k "cd /d ""%ROOT%"" && ""%PY%"" -m uvicorn src.main:app --host 127.0.0.1 --port 8080"
    echo       后端启动中 ...
)

call :port_busy 5173
if "!BUSY!"=="1" (
    echo       端口 5173 已被占用，将继续使用已运行的前端服务。
) else (
    start "程光Agent-前端 5173" cmd /k "cd /d ""%ROOT%\app"" && npm.cmd run dev"
    echo       前端启动中 ...
)

echo.
echo       等待服务就绪 ...
"%PY%" wait_ready.py 120
set "READY=!ERRORLEVEL!"

echo.
echo ================================================
echo   API 文档:   http://localhost:8080/docs
echo   健康检查:   http://localhost:8080/health
echo   前端入口:   http://localhost:5173
echo   默认账号:   admin / 123456
echo.
if "!READY!"=="0" (
    echo   启动完成，正在打开浏览器 ...
    start "" "http://localhost:5173"
) else (
    echo   前端服务未能就绪，请查看上方两个控制台的日志排查。
)
echo.
echo   停止服务请关闭对应控制台窗口。
echo ================================================
echo.
pause
exit /b 0

REM ==================== 子程序：检测端口占用 ====================
:port_busy
set "BUSY=0"
netstat -ano | findstr /R /C:":%~1 .*LISTENING" >nul 2>&1
if not errorlevel 1 set "BUSY=1"
exit /b 0
