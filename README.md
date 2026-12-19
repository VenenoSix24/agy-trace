# agy-trace

<p align="center">
  <img src="./media/cover.png" alt="agy-trace cover" width="720" />
</p>

Google Antigravity 桌面版零注入、本地运行的会话状态追踪插件。

> **合规声明**：基于 Antigravity 官方 Plugin、Hooks、MCP App 与本机会话接口运行，不注入客户端代码，不读取 Google 账号凭据，不抓取云端配额。会话统计在本机处理。高级指标依赖本地会话数据库的只读解析，可能随 Antigravity 版本变化。手动检查更新或开启自动检查后，插件会访问 npm，必要时访问 GitHub。

## 核心功能

- **当前会话信息**：上下文占用与构成、输出速度（TPS）、首字延迟（TTFT）、模型用时
- **Token与缓存**：总 Token、输入与输出、思考与正文、缓存命中率
- **关键节点提醒**：上下文压缩记录、缓存命中骤降、连续相同报错提醒
- **用量总览统计**：按今日、本周、本月、总计查看 Token、速度、模型分布与工具耗时
- **对话状态显示**：通过官方 Hooks 的 `user_markdown` 在回复末尾展示 0-Token 状态条。状态条文字仅供用户查看，不发送给模型，不额外触发模型调用。支持图标、文字风格与自定义指标。

## 预览截图

<p align="center">
  <img src="./media/p3.png" alt="对话末尾状态条" width="660" />
</p>

<p align="center">
  <img src="./media/p1.png" alt="当前会话" width="290" />
  &nbsp;&nbsp;&nbsp;
  <img src="./media/p2.png" alt="用量总览" width="290" />
</p>

## 安装方式

前置条件：Node.js >= 22。

### 方式 1：NPX 一键安装（推荐）

```bash
npx agy-trace install
```

常用命令：

```bash
npx agy-trace doctor      # 检查安装与运行环境
npx agy-trace uninstall   # 一键卸载
```

### 方式 2：让 Antigravity / AI Agent 自动安装

将下面这段话发给 Antigravity 或其他 AI 即可：

```text
请帮我安装 agy-trace 插件：执行 npx agy-trace install，安装完成后运行 npx agy-trace doctor 检查环境并反馈结果。
```

### 方式 3：从源码安装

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

### 方式 4：下载 Release 免构建包

前往 [GitHub Releases](https://github.com/VenenoSix24/agy-trace/releases) 下载 `agy-trace-v*.zip`，解压到：

- **macOS / Linux**：`~/.gemini/config/plugins/agy-trace`
- **Windows**：`%USERPROFILE%\.gemini\config\plugins\agy-trace`

安装后在 Antigravity 右上角 **`⋯ → Plugins → agy-trace`** 即可打开右侧面板。

## 致谢

感谢 [LINUX DO 社区](https://linux.do/)。

## 许可协议

本项目基于 [MIT License](./LICENSE) 开源。
