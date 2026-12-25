# agy-trace

<p align="center">
  <img src="./media/cover.png" alt="agy-trace cover" width="720" />
</p>

Google Antigravity 桌面版零注入、本地运行的会话状态追踪与用量分析插件。

> **合规声明**：基于 Antigravity 官方 Plugin、Hooks、Sidecar、MCP 与本机会话接口运行，不注入客户端代码，不读取 Google 账号凭据，不抓取云端配额。会话统计在本机处理。高级指标依赖本地会话数据库的只读解析，可能随 Antigravity 版本变化。手动检查更新或开启自动检查后，插件会访问 npm，必要时访问 GitHub。

## 核心功能

- **自动跟随会话**：自动跟随当前页面的对话，支持手动切换与锁定历史会话。
- **当前会话信息**：上下文占用与构成、输出速度（TPS）、首字延迟（TTFT）、模型用时。
- **Token 与缓存**：总 Token、输入与输出、思考与正文、缓存命中率。
- **调用趋势**：通过折线图查看近期模型调用的输出速度、首字延迟、Token 用量与缓存命中率变化。
- **会话时间线**：按调用顺序查看模型、耗时、Token 消耗及缓存情况。
- **缓存与压缩分析**：查看缓存命中率、上下文压缩记录及压缩前后的上下文占用变化。
- **关键节点提醒**：上下文压缩、缓存命中骤降、连续相同报错提醒。
- **用量总览**：按今日、本周、本月、总计查看 Token 消耗、模型调用次数、速度与模型分布。
- **工具性能分析**：查看工具调用次数、耗时与失败率，支持按累计耗时、平均耗时、最长耗时及调用次数排序。
- **对话状态显示**：通过官方 Hooks 的 `user_markdown` 在回复末尾展示 0-Token 状态条。状态条文字仅供用户查看，不额外触发模型调用。支持图标、文字、标签、极简、进度五种风格。
- **个性化与隐私设置**：支持紧凑布局、隐藏对话标题、关闭高级性能指标及清空插件采集的工具统计和报错记录。

## 预览截图

<p align="center">
  <img src="./media/p3.png" alt="对话末尾状态条" width="660" />
</p>

<table align="center">
  <tr>
    <td align="center"><img src="./media/p1.png" alt="当前会话" width="290" /></td>
    <td align="center"><img src="./media/p2.png" alt="用量总览" width="290" /></td>
  </tr>
</table>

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

## 使用说明

安装完成后，重启 Antigravity，在右上角 **`⋯ → Plugins → agy-trace`** 打开右侧面板。

- **自动跟随**：面板默认跟随当前页面的会话。首次在某个对话中使用时，需要手动打开面板，之后切换回该对话时可自动恢复显示。
- **锁定会话**：点击面板顶部的会话选择器，可手动查看其他会话，选择「自动跟随当前页面」即可恢复跟随。
- **状态条设置**：在「设置」中自定义回复末尾状态条的展示风格与指标，修改后对新回复生效。
- **原生用量圆环**：在「设置」中查看 Antigravity 原生用量圆环的开启指引。

> 对话末尾状态条中的用量、缓存命中率和输出速度按本轮模型调用汇总，「当前会话」面板中的 Token 用量按整个会话累计统计。

## 致谢

感谢 [LINUX DO 社区](https://linux.do/)。

## 许可协议

本项目基于 [MIT License](./LICENSE) 开源。
