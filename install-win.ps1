#Requires -Version 5.1
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

Write-Host "=== AGY Theme Pure (Windows / Codex Edition) 一键安装 ===" -ForegroundColor Cyan

# 1. Check Node.js >= 20.19
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    Write-Host "[错误] 未检测到 Node.js，请先安装 Node.js >= 20.19（推荐 Node 22/24 LTS）：https://nodejs.org/" -ForegroundColor Red
    exit 1
}
$verRaw = (& node -v).Trim().TrimStart('v')
$parts = $verRaw.Split('.')
$major = [int]$parts[0]
$minor = [int]$parts[1]
if ($major -lt 20 -or ($major -eq 20 -and $minor -lt 19)) {
    Write-Host "[错误] 当前 Node.js 版本为 v$verRaw，需要 >= 20.19。" -ForegroundColor Red
    exit 1
}
Write-Host "[OK] 检测到 Node.js v$verRaw" -ForegroundColor Green

# 2. Install runtime dependency (ws)
Write-Host ""
Write-Host "[1/3] 正在安装依赖 (npm ci)..." -ForegroundColor Yellow
& npm ci
if ($LASTEXITCODE -ne 0) {
    Write-Host "[错误] npm ci 执行失败，请检查网络或 npm 配置。" -ForegroundColor Red
    exit $LASTEXITCODE
}

# 3. Install Windows background service, auto-start, and shortcut flags
Write-Host ""
Write-Host "[2/3] 正在部署 Windows 后台服务与快捷方式调试参数..." -ForegroundColor Yellow
& node install.mjs install
if ($LASTEXITCODE -ne 0) {
    Write-Host "[错误] 安装后台服务失败。" -ForegroundColor Red
    exit $LASTEXITCODE
}

# 4. Run doctor check
Write-Host ""
Write-Host "[3/3] 环境诊断结果：" -ForegroundColor Yellow
& node install.mjs doctor

Write-Host ""
Write-Host "=== 安装完成 ===" -ForegroundColor Green
Write-Host "下一步：请先完全退出正在运行的 Antigravity（确认任务管理器无残留进程），再从任务栏或开始菜单重新打开 Antigravity，主题即会自动生效。" -ForegroundColor Cyan
