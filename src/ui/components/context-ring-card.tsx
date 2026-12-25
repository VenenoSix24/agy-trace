import { ChevronDown, Copy } from 'lucide-react';
import type { SessionSnapshot } from '../../shared/types';
import { formatTokens } from '../utils/format';

const LEVELS = { normal: '充足', warn: '接近上限', danger: '建议压缩' };

export function ContextRingCard({ context, onCompact }: {
  context: SessionSnapshot['context'];
  onCompact: () => void;
}) {
  const { usedTokens, maxTokens, usedPct, estimated, level, categories } = context;
  const total = categories.reduce((sum, c) => sum + c.tokens, 0);
  const used = Math.min(100, Math.max(0, usedPct));
  const remaining = Number((100 - used).toFixed(1));

  return (
    <div className="context" data-level={level}>
      <div className="context-main">
        <div className="dial" title={`剩余 ${remaining}%`}>
          <svg viewBox="0 0 100 100" aria-hidden="true" fill="none" strokeWidth="7">
            <circle cx="50" cy="50" r="45" stroke="var(--track)" />
            <circle cx="50" cy="50" r="45" stroke="currentColor" pathLength="100"
              className="ring-progress" strokeDasharray="100" strokeDashoffset={100 - used}
              transform="rotate(-90 50 50)" />
            <circle cx="50" cy="50" r="37" stroke="var(--fg-muted)" opacity=".65"
              strokeWidth="2" pathLength="100" strokeDasharray=".28 1.72" />
          </svg>
          <strong className="figure">{estimated && '≈'}{usedPct}%</strong>
        </div>
        <div className="min-w-0">
          <div className="flex items-center flex-wrap gap-x-2 gap-y-1">
            <h2>上下文{estimated && '估算'}</h2>
            <span className="level-label">{LEVELS[level]}</span>
          </div>
          <div className="context-numbers figure" title={`${usedTokens.toLocaleString()} / ${maxTokens.toLocaleString()} Token`}>
            <strong>{formatTokens(usedTokens)}</strong> / {formatTokens(maxTokens)}
          </div>
          <div className="flex items-center gap-x-3 flex-wrap">
            <span className="muted">剩余 {remaining}%</span>
            <button className="link-button" type="button" onClick={onCompact} title="复制 /compact，在对话框中粘贴使用">
              <Copy size={12} /> 压缩上下文
            </button>
          </div>
        </div>
      </div>
      {total > 0 && (
        <details className="composition">
          <summary>
            上下文构成
            <span className="distribution" aria-hidden="true">
              {categories.map((c, i) => (
                <i key={c.label} style={{ flex: c.tokens, background: `var(--plot-${i % 6})` }} />
              ))}
            </span>
            <ChevronDown size={14} />
          </summary>
          {categories.map((c, i) => (
            <div className="category-row" key={c.label}>
              <span className="truncate" title={c.label}>{c.label}</span>
              <span className="figure">{formatTokens(c.tokens)}</span>
              <span className="figure muted">{(c.tokens / total * 100).toFixed(1)}%</span>
              <div className="distribution col-span-full">
                <i style={{ width: c.tokens / total * 100 + '%', background: `var(--plot-${i % 6})` }} />
              </div>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
