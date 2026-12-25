import { Fragment } from 'react';
import { ALL_INLINE_METRICS, STATUS_STYLES, type InlineStatusStyle, type TraceSettings } from '../../shared/types';
import { STATUS_LABELS, statusLayout } from '../../shared/status';

const NAMES: Record<InlineStatusStyle, string> = {
  icon: '图标', text: '文字', tags: '标签', minimal: '极简', progress: '进度',
};

const SAMPLE = { tps: 64.5, ttftMs: 820, cacheHitRate: 86, usedPct: 42, estimated: false, total: 1200 };

export function StatusOptions({ settings, onUpdate }: {
  settings: TraceSettings;
  onUpdate: (patch: Partial<TraceSettings>) => void;
}) {
  const { inlineStatusStyle: style, inlineStatusMetrics: selected } = settings;
  const { prefix, parts, separator } = statusLayout(settings, SAMPLE);
  return (
    <div className="status-options">
      <div className="segments" role="group" aria-label="状态条风格">
        {STATUS_STYLES.map(id => (
          <button key={id} type="button" aria-pressed={id === style}
            onClick={() => onUpdate({ inlineStatusStyle: id })}>{NAMES[id]}</button>
        ))}
      </div>
      <div className="row muted"><span>展示指标</span><span>至少选择一项</span></div>
      <div className="metric-options" role="group" aria-label="展示指标">
        {ALL_INLINE_METRICS.map(id => {
          const active = selected.includes(id);
          const next = ALL_INLINE_METRICS.filter(key => key === id ? !active : selected.includes(key));
          return (
            <button key={id} type="button" disabled={!next.length} aria-pressed={active}
              onClick={() => onUpdate({ inlineStatusMetrics: next })}>{STATUS_LABELS[id]}</button>
          );
        })}
      </div>
      {style === 'progress' && !selected.includes('context') &&
        <p className="muted">选中「上下文」即可显示进度条。</p>}
      <div className="status-preview">
        <div className="row muted mb-2">
          <span>示例预览</span><span>{settings.inlineStatusEnabled ? '新回复生效' : '状态条已关闭'}</span>
        </div>
        {prefix && <strong><code>{prefix}</code> </strong>}
        {parts.map((part, i) => (
          <Fragment key={part}>{i > 0 && separator}<code>{part}</code></Fragment>
        ))}
      </div>
    </div>
  );
}
