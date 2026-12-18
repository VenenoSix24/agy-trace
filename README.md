# agy-trace

<!-- 封面横幅预留：替换为你的封面图路径 -->
<!-- ![agy-trace banner](./assets/banner.png) -->

Google Antigravity 桌面版零注入、纯本地状态追踪插件。

> **合规声明**：基于 Antigravity 官方 `Plugin + Hooks + MCP App` 机制与本机只读数据运行，不注入客户端、不修改宿主文件、不读取账号凭据、不抓取云端配额。

## 核心功能

- **当前会话**：上下文占用与构成、输出速度（TPS）、首字延迟（TTFT）、模型用时
- **Token 与缓存**：总 Token、输入与输出、思考与正文、缓存命中率
- **关键节点与提醒**：上下文压缩记录、缓存命中骤降、连续相同报错提醒
- **用量总览**：按今日、本周、本月、总计查看 Token、速度、模型分布与工具耗时
- **对话末尾状态条**：0-Token 展示每轮指标，支持图标/文字风格与自定义指标

## 预览截图

<!-- 截图 1：当前会话页面 -->
<!-- ![当前会话](./assets/screenshot-session.png) -->

<!-- 截图 2：用量总览页面 -->
<!-- ![用量总览](./assets/screenshot-overview.png) -->

<!-- 截图 3：底部 TRACE 状态条 -->
<!-- ![底部状态条](./assets/screenshot-status-bar.png) -->

## 安装方式

前置条件：Node.js >= 22。

### 方式 1：NPX 一键安装（推荐，全平台通用）

```bash
npx github:VenenoSix24/agy-trace install
```

常用命令：

```bash
npx github:VenenoSix24/agy-trace doctor      # 检查安装与运行环境
npx github:VenenoSix24/agy-trace uninstall   # 一键卸载
```

### 方式 2：从源码安装

**macOS / Linux：**

```bash
git clone https://github.com/VenenoSix24/agy-trace.git
cd agy-trace
chmod +x install.sh && ./install.sh
```

**Windows PowerShell：**

```powershell
git clone https://github.com/VenenoSix24/agy-trace.git
cd agy-trace
.\install.ps1
```

### 方式 3：下载 Release 免构建包

前往 [GitHub Releases](https://github.com/VenenoSix24/agy-trace/releases) 下载 `agy-trace-v*.zip`，解压到：

- **macOS / Linux**：`~/.gemini/config/plugins/agy-trace`
- **Windows**：`%USERPROFILE%\.gemini\config\plugins\agy-trace`

安装后在 Antigravity 右上角 **`⋯ → Plugins → agy-trace`** 即可打开右侧面板。
