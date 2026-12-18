# agy-trace

Google Antigravity 桌面版 **零注入、纯本地** 状态追踪插件。

> **合规声明**：仅基于 Antigravity 官方 `Plugin + Hooks + MCP App` 机制与本机只读日志/数据库运行。不注入 Electron/CDP、不修改客户端文件、不读取账号凭据、不抓取云端配额、不主动发起外部请求（检查更新需手动点击或主动开启）。

## 核心功能

- **当前会话状态**：上下文窗口渐变圆环（阈值变色 + 一键复制 `/compact` + 构成占比图表）、纯解码速度（TPS）、首字延迟（TTFT）、单次与累计用时
- **Token 与缓存**：总 Token / 总输出（思考与正文拆分）、总输入（缓存读取与新输入拆分）、缓存命中率
- **关键节点与保护**：上下文压缩记录、同模型短间隔掉缓存检测、连续相同报错提醒（默认 5 次，可调 3~10 次）
- **用量总览**：支持按 `今日 / 本周 / 本月 / 总计` 查看 Token、速度、模型分布与工具耗时
- **对话末尾 0-Token 状态条**：通过官方 Hook `metadata.user_markdown` 可选开启，默认图标版，支持自由勾选指标

## 安装方式

前置条件：Node.js >= 22。

### 方式 1：NPM 一键安装（推荐，全平台通用）

```bash
npx agy-trace install
```

常用命令：

```bash
npx agy-trace doctor      # 检查安装与运行环境
npx agy-trace uninstall   # 一键卸载
```

### 方式 2：从源码安装

```bash
git clone https://github.com/VenenoSix24/agy-trace.git
cd agy-trace
chmod +x install.sh && ./install.sh
```

Windows PowerShell：

```powershell
git clone https://github.com/VenenoSix24/agy-trace.git
cd agy-trace
.\install.ps1
```

### 方式 3：下载 Release 免构建包

前往 [GitHub Releases](https://github.com/VenenoSix24/agy-trace/releases) 下载 `agy-trace-v*.zip`，解压到 `~/.gemini/config/plugins/agy-trace`（Windows 为 `%USERPROFILE%\.gemini\config\plugins\agy-trace`）。

安装后在 Antigravity 右上角 **`⋯ → Plugins → agy-trace`** 即可打开右侧面板。
