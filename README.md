# agy-trace

<p align="center">
  <img src="./media/cover.png" alt="agy-trace cover" width="720" />
</p>

Google Antigravity 桌面版零注入、纯本地状态追踪插件。

> **合规声明**：基于 Antigravity 官方 `Plugin + Hooks + MCP App` 机制与本机只读数据运行，不注入客户端、不修改宿主文件、不读取账号凭据、不抓取云端配额。

## 核心功能

- **当前会话信息**：上下文占用与构成、输出速度（TPS）、首字延迟（TTFT）、模型用时
- **Token与缓存**：总 Token、输入与输出、思考与正文、缓存命中率
- **关键节点提醒**：上下文压缩记录、缓存命中骤降、连续相同报错提醒
- **用量总览统计**：按今日、本周、本月、总计查看 Token、速度、模型分布与工具耗时
- **对话状态显示**：0-Token 展示每轮指标，支持图标/文字风格与自定义指标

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
npx github:VenenoSix24/agy-trace install
```

常用命令：

```bash
npx github:VenenoSix24/agy-trace doctor      # 检查安装与运行环境
npx github:VenenoSix24/agy-trace uninstall   # 一键卸载
```

### 方式 2：让 Antigravity / AI Agent 自动安装

将下面这段话发给 Antigravity 或其他 AI 即可：

```text
请帮我安装 agy-trace 插件：执行 npx github:VenenoSix24/agy-trace install，安装完成后运行 npx github:VenenoSix24/agy-trace doctor 检查环境并反馈结果。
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
