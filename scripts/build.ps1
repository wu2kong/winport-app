# WinPort 本地编译脚本（Windows PowerShell）
# 用法: .\scripts\build.ps1 [-Debug] [-NoBundle] [-SkipInstall]

param(
    [switch]$DebugBuild,
    [switch]$NoBundle,
    [switch]$SkipInstall,
    [switch]$Help
)

$ErrorActionPreference = "Stop"

function Write-Info($msg)  { Write-Host "[INFO] $msg" -ForegroundColor Green }
function Write-Warn($msg)  { Write-Host "[WARN] $msg" -ForegroundColor Yellow }
function Write-Err($msg)   { Write-Host "[ERROR] $msg" -ForegroundColor Red }

if ($Help) {
    @"
用法: .\scripts\build.ps1 [选项]

选项:
  -Help         显示帮助
  -DebugBuild   编译 debug 版本（默认 release）
  -NoBundle     仅编译二进制，不打包安装包
  -SkipInstall  跳过 npm install

示例:
  .\scripts\build.ps1
  .\scripts\build.ps1 -DebugBuild
  .\scripts\build.ps1 -NoBundle
"@
    exit 0
}

$RootDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $RootDir

function Test-Command($name) {
    return [bool](Get-Command $name -ErrorAction SilentlyContinue)
}

Write-Info "检查编译环境..."
$missing = $false
foreach ($cmd in @("node", "npm", "rustc", "cargo")) {
    if (-not (Test-Command $cmd)) {
        Write-Err "未找到命令: $cmd"
        $missing = $true
    }
}

if ($missing) {
    Write-Err "环境不完整，请先安装 Node.js 18+ 与 Rust 1.70+"
    exit 1
}

Write-Info "Node.js $(node -v)"
Write-Info "npm $(npm -v)"
Write-Info "Rust $(rustc --version)"

if (-not $SkipInstall) {
    if (-not (Test-Path "node_modules")) {
        Write-Info "安装前端依赖..."
        npm install
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } else {
        Write-Info "依赖已存在，跳过 npm install"
    }
} else {
    Write-Info "跳过 npm install"
}

$mode = if ($DebugBuild) { "debug" } else { "release" }
$tauriArgs = @("build")
if ($DebugBuild) { $tauriArgs += "--debug" }
if ($NoBundle) { $tauriArgs += "--no-bundle" }

Write-Info "开始编译（$mode）..."
npm run tauri -- @tauriArgs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$outDir = if ($DebugBuild) { "src-tauri\target\debug" } else { "src-tauri\target\release" }
$bundleDir = Join-Path $outDir "bundle"

Write-Host ""
Write-Info "编译完成"
Write-Info "二进制: $outDir\winport.exe"

if (-not $NoBundle -and (Test-Path $bundleDir)) {
    Write-Info "安装包目录: $bundleDir"
    foreach ($kind in @("msi", "nsis")) {
        $dir = Join-Path $bundleDir $kind
        if (Test-Path $dir) {
            Write-Info "$($kind.ToUpper()):"
            Get-ChildItem $dir -File | ForEach-Object { Write-Host "  - $($_.FullName)" }
        }
    }
}
