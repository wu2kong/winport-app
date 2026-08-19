# WinPort

轻量级网络管理工具，基于 **Tauri 2** 构建，支持 **Windows** 与 **macOS**。

## 功能

- **概览** — 查看本机主机名、IP 地址、MAC 地址等网络接口信息
- **端口** — 扫描系统监听端口，手动添加服务记录（账号、备注等）
- **转发** — 配置 SSH 隧道进行端口转发（本地/远程/动态代理）
- **Web** — 托管本地静态站点
- **蓝牙** — 查看适配器与已配对设备，开关蓝牙

## 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | React + TypeScript + Tailwind CSS |
| 后端 | Rust (Tauri 2) |
| 运行时 | 系统 WebView（Windows: WebView2，macOS: WKWebView） |

安装包体积约 **5–10 MB**，内存占用远低于 Electron。

## 环境要求

- Node.js 18+
- Rust 1.70+
- **Windows 10/11**（自带 WebView2 和 OpenSSH）
- **macOS 12+**（需安装 [Xcode Command Line Tools](https://developer.apple.com/xcode/resources/)，系统自带 OpenSSH）

## 开发

```bash
npm install
npm run tauri:dev
```

## 构建

推荐使用本地编译脚本（会检查环境、按需安装依赖并编译）：

```bash
# macOS / Linux
./scripts/build.sh

# 仅编译二进制，不打包
./scripts/build.sh --no-bundle

# debug 版本
./scripts/build.sh --debug
```

```powershell
# Windows PowerShell
.\scripts\build.ps1
.\scripts\build.ps1 -NoBundle
.\scripts\build.ps1 -DebugBuild
```

也可直接使用 npm：

```bash
npm run compile          # 等价于 ./scripts/build.sh
npm run tauri:build      # 直接调用 tauri build
```

产物位于 `src-tauri/target/release/bundle/`。

- Windows：`msi` / `nsis`
- macOS：`dmg` / `macos`（`.app`）

## 数据存储

用户数据（手动端口记录、隧道配置、站点）保存在：

- Windows：`%APPDATA%\com.winport.app\winport-data.json`
- macOS：`~/Library/Application Support/com.winport.app/winport-data.json`
