import { formatCompactTokens } from './format.js';
import { ALL_INLINE_METRICS, type InlineStatusMetric, type InlineStatusStyle, type TraceSettings } from './types.js';

export const STATUS_LABELS: Record<InlineStatusMetric, string> = {
  tps: '速度', ttft: '首字', cache: '缓存', context: '上下文', turnTokens: '用量',
};

const ICONS = { tps: '🚀', ttft: '⏳', cache: '📦', context: '📊', turnTokens: '🪙' };

export interface StatusValues {
  tps: number | null;
  ttftMs: number | null;
  cacheHitRate: number | null;
  usedPct: number;
  estimated: boolean;
  total: number;
}

function statusValue(id: InlineStatusMetric, m: StatusValues): string | null {
  switch (id) {
    case 'tps': return m.tps === null ? null : m.tps + ' t/s';
    case 'ttft': return m.ttftMs === null ? null : (m.ttftMs / 1000).toFixed(2) + 's';
    case 'cache': return m.cacheHitRate === null ? null : m.cacheHitRate + '%';
    case 'context': return (m.estimated ? '≈' : '') + m.usedPct + '%';
    case 'turnTokens': return m.total > 0 ? formatCompactTokens(m.total) : null;
  }
}

function formatPart(style: InlineStatusStyle, id: InlineStatusMetric, value: string, pct: number) {
  const label = STATUS_LABELS[id];
  switch (style) {
    case 'icon': return `${ICONS[id]} ${label} ${value}`;
    case 'text': return `${label} ${value}`;
    case 'tags': return `${ICONS[id]} ${value}`;
    case 'minimal':
      if (id === 'cache' || id === 'context') return `${label} ${value}`;
      return id === 'turnTokens' ? value + ' Token' : value;
    case 'progress': {
      if (id !== 'context') return `${ICONS[id]} ${value}`;
      const filled = Math.floor(Math.max(0, Math.min(100, pct)) / 10);
      return '▰'.repeat(filled) + '▱'.repeat(10 - filled) + ' ' + value;
    }
  }
}

export function statusLayout(settings: Pick<TraceSettings, 'inlineStatusStyle' | 'inlineStatusMetrics'>, metrics: StatusValues) {
  const style = settings.inlineStatusStyle;
  const items: string[] = [];
  for (const id of ALL_INLINE_METRICS) {
    if (!settings.inlineStatusMetrics.includes(id)) continue;
    const value = statusValue(id, metrics);
    if (value !== null) items.push(formatPart(style, id, value, metrics.usedPct));
  }
  const classic = style === 'icon' || style === 'text';
  return {
    prefix: items.length ? 'TRACE' : '',
    parts: classic && items.length ? [items.join(' · ')] : items,
    separator: style === 'tags' ? ' ' : ' · ',
  };
}

export function statusMarkdown(settings: TraceSettings, metrics: StatusValues) {
  const { prefix, parts, separator } = statusLayout(settings, metrics);
  if (!parts.length) return;
  return '**`' + prefix + '`** ' + parts.map(part => '`' + part + '`').join(separator);
}
