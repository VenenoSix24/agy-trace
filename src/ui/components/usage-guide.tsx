import { ChevronDown, CircleGauge, ExternalLink } from 'lucide-react';

const GUIDE_URL = 'https://antigravity.google/docs/settings/#context-and-quota-indicator';

export function UsageGuide({ onOpen }: { onOpen: (url: string) => void }) {
  return (
    <details className="card usage-guide">
      <summary className="row inset">
        <CircleGauge size={17} color="var(--accent-info)" />
        <span className="grow font-semibold">如何开启原生用量圆环？</span>
        <ChevronDown size={15} />
      </summary>
      <div className="usage-steps">
        <p>使用个人 Google 账号登录 Antigravity 桌面版后，按以下步骤开启。</p>
        <ol>
          <li>在 Antigravity 的 Settings 中打开 Appearance，展开 Advanced Settings。</li>
          <li>在 Chat Layout 下开启 <strong lang="en">Context and quota indicator</strong>。</li>
          <li>会话收到首次模型回复后，点击发送按钮旁的圆环，查看上下文和模型配额。</li>
        </ol>
        <p>插件圆环只展示本地会话的上下文占用，不读取账号配额。</p>
        <button type="button" className="link-button" onClick={() => onOpen(GUIDE_URL)}>
          查看官方设置指南 <ExternalLink size={12} />
        </button>
      </div>
    </details>
  );
}
