#!/usr/bin/env bash
# WinPort 本地编译脚本（macOS / Linux）
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

info()  { echo -e "${GREEN}[INFO]${NC} $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC} $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*" >&2; }

usage() {
  cat <<'EOF'
用法: ./scripts/build.sh [选项]

选项:
  -h, --help     显示帮助
  --debug        编译 debug 版本（默认 release）
  --no-bundle    仅编译二进制，不打包安装包
  --skip-install 跳过 npm install

示例:
  ./scripts/build.sh
  ./scripts/build.sh --debug
  ./scripts/build.sh --no-bundle
EOF
}

MODE="release"
NO_BUNDLE=0
SKIP_INSTALL=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --debug)
      MODE="debug"
      shift
      ;;
    --no-bundle)
      NO_BUNDLE=1
      shift
      ;;
    --skip-install)
      SKIP_INSTALL=1
      shift
      ;;
    *)
      error "未知参数: $1"
      usage
      exit 1
      ;;
  esac
done

check_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    error "未找到命令: $1"
    return 1
  fi
}

info "检查编译环境..."
MISSING=0
check_cmd node || MISSING=1
check_cmd npm || MISSING=1
check_cmd rustc || MISSING=1
check_cmd cargo || MISSING=1

if [[ "$(uname -s)" == "Darwin" ]]; then
  if ! xcode-select -p >/dev/null 2>&1; then
    error "未安装 Xcode Command Line Tools，请执行: xcode-select --install"
    MISSING=1
  fi
fi

if [[ "${MISSING}" -ne 0 ]]; then
  error "环境不完整，请先安装 Node.js 18+ 与 Rust 1.70+"
  exit 1
fi

info "Node.js $(node -v)"
info "npm $(npm -v)"
info "Rust $(rustc --version)"

if [[ "${SKIP_INSTALL}" -eq 0 ]]; then
  if [[ ! -d node_modules ]]; then
    info "安装前端依赖..."
    npm install
  else
    info "依赖已存在，跳过 npm install"
  fi
else
  info "跳过 npm install"
fi

TAURI_ARGS=(build)
if [[ "${MODE}" == "debug" ]]; then
  TAURI_ARGS+=(--debug)
fi
if [[ "${NO_BUNDLE}" -eq 1 ]]; then
  TAURI_ARGS+=(--no-bundle)
fi

info "开始编译 (${MODE})..."
npm run tauri -- "${TAURI_ARGS[@]}"

TARGET_DIR="src-tauri/target"
if [[ "${MODE}" == "debug" ]]; then
  OUT_DIR="${TARGET_DIR}/debug"
  BUNDLE_DIR="${TARGET_DIR}/debug/bundle"
else
  OUT_DIR="${TARGET_DIR}/release"
  BUNDLE_DIR="${TARGET_DIR}/release/bundle"
fi

echo
info "编译完成"
info "二进制: ${OUT_DIR}/winport"

if [[ "${NO_BUNDLE}" -eq 0 && -d "${BUNDLE_DIR}" ]]; then
  info "安装包目录: ${BUNDLE_DIR}"
  if [[ -d "${BUNDLE_DIR}/dmg" ]]; then
    info "DMG:"
    find "${BUNDLE_DIR}/dmg" -maxdepth 1 -type f -name "*.dmg" -print 2>/dev/null | sed 's/^/  - /' || true
  fi
  if [[ -d "${BUNDLE_DIR}/macos" ]]; then
    info "App:"
    find "${BUNDLE_DIR}/macos" -maxdepth 1 -name "*.app" -print 2>/dev/null | sed 's/^/  - /' || true
  fi
  if [[ -d "${BUNDLE_DIR}/msi" ]]; then
    info "MSI:"
    find "${BUNDLE_DIR}/msi" -maxdepth 1 -type f -name "*.msi" -print 2>/dev/null | sed 's/^/  - /' || true
  fi
  if [[ -d "${BUNDLE_DIR}/nsis" ]]; then
    info "NSIS:"
    find "${BUNDLE_DIR}/nsis" -maxdepth 1 -type f \( -name "*.exe" -o -name "*.nsis" \) -print 2>/dev/null | sed 's/^/  - /' || true
  fi
fi
