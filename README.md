# Agy Trace

Google Antigravity 桌面版零注入本地状态追踪插件。

## 功能

- **当前会话状态**：上下文窗口占比圆环（70% / 85% 阈值变色 + 一键 `/compact`）、纯解码 TPS、TTFT、单轮与总用时
- **Token 与缓存**：总 Token / 总输出（附思考与正文拆分）、总输入（附缓存读取与新输入拆分）、缓存命中率
- **节点监控**：掉缓存提醒、上下文压缩节点记录、连续相同报错死循环提醒（默认 5 次，可调 3~10 次）
- **工具统计**：工具调用次数、平均耗时、失败率排行
- **用量总览**：支持按 `总计 / 今日 / 本周 / 本月` 筛选总量与各模型分布
- **对话末尾 0-Token 状态条**：通过官方 Hook `metadata.user_markdown` 可选开启，不占模型上下文

## 合规说明

- 仅使用 Antigravity 官方 `Plugin + Hooks + MCP App` 机制与本机只读会话日志/数据库
- 不注入 Electron / CDP、不修改客户端文件、不读取账号凭据、不发起外部网络请求

## 构建与本地安装

```bash
npm install
npm run build
ln -s "$(pwd)" ~/.gemini/config/plugins/agy-trace
```

安装后在 Antigravity 桌面版右上角 `⋯ → Plugins` 或右侧辅助栏 `+` 打开 **Agy Trace**。
