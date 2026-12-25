# IC-RAG Workbench 一键启动脚本 (Windows PowerShell)
Set-Location -LiteralPath $PSScriptRoot

if (-not (Test-Path ".venv\Scripts\python.exe")) {
    Write-Host "[1/3] 正在创建 Python 虚拟环境 .venv ..." -ForegroundColor Cyan
    python -m venv .venv
}

if (-not (Test-Path ".venv\Lib\site-packages\fastapi")) {
    Write-Host "[2/3] 正在安装 Python 依赖 ..." -ForegroundColor Cyan
    .\.venv\Scripts\python.exe -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
}

if (-not (Test-Path "frontend\dist\index.html")) {
    Write-Host "[2.5/3] 未检测到前端构建产物，正在构建 frontend ..." -ForegroundColor Cyan
    Push-Location frontend
    if (-not (Test-Path "node_modules")) {
        npm install
    }
    npm run build
    Pop-Location
}

Write-Host "[3/3] 正在启动 IC-RAG Workbench Web 服务 ..." -ForegroundColor Green
.\.venv\Scripts\python.exe run_web.py
