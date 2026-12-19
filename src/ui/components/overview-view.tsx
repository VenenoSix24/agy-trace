import { MetricStrip } from './metric-strip';
import { RefreshCw } from 'lucide-react';
import type { OverviewSummary, TimeRange } from '../../shared/types';
import { formatDurationMs, formatPct, formatTokens, formatTps } from '../utils/format';
import { TokenBreakdownCard } from './token-breakdown-card';

interface OverviewViewProps {
  overview: OverviewSummary | null;
  error: boolean;
  range: TimeRange;
  refreshing?: boolean;
  onChangeRange: (range: TimeRange) => void;
  onRefresh: () => void;
}

const RANGE_OPTIONS: { id: TimeRange; label: string }[] = [
  { id: 'day', label: '今日' },
  { id: 'week', label: '本周' },
  { id: 'month', label: '本月' },
  { id: 'all', label: '总计' },
];

export function OverviewView({
  overview,
  error,
  range,
  refreshing,
  onChangeRange,
  onRefresh,
}: OverviewViewProps) {
  return (
    <div className="stack">
      <div className="row">
        <div className="segments grow" role="group" aria-label="统计区间">
          {RANGE_OPTIONS.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={id === range} onClick={() => onChangeRange(id)}>
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          title="刷新总览"
          aria-label="刷新总览"
          className="w-8 h-8 shrink-0 rounded-xl inline-flex items-center justify-center cursor-pointer transition-opacity hover:opacity-80 disabled:opacity-50"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--line-primary)',
            color: 'var(--fg-secondary)',
          }}
        >
          <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </div>

      {overview && error && <p role="status" className="data-notice">刷新失败，当前显示上次读取的总览。</p>}
      {!overview ? (
        <div className="card p-6 text-center text-xs" style={{ color: 'var(--fg-muted)' }}>
          {error ? '读取失败，请点击刷新重试' : '加载中…'}
        </div>
      ) : (
        <>
          <section className="card">
            <div className="overview-counts">
              <span>对话 <strong className="figure">{overview.sessionCount}</strong></span>
              <span>模型调用 <strong className="figure">{overview.requestCount}</strong></span>
            </div>
            <MetricStrip overview speed={overview.speed} />
          </section>
          <TokenBreakdownCard title="区间 Token 统计" tokens={overview.tokens} />

          {/* 按模型分布 */}
          <div className="card inset space-y-2.5">
            <div className="font-semibold">模型分布</div>
            {overview.models.length === 0 ? (
              <div className="text-xs" style={{ color: 'var(--fg-muted)' }}>
                当前区间暂无记录
              </div>
            ) : (
              <div className="space-y-2.5">
                {overview.models.map((m, idx) => (
                  <div key={m.name} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate font-medium">{m.name}</span>
                      <span className="num shrink-0" style={{ color: 'var(--fg-secondary)' }}>
                        {formatTokens(m.totalTokens)} ({m.sharePct}%)
                      </span>
                    </div>
                    <div
                      className="h-1.5 rounded-full overflow-hidden"
                      style={{ background: 'var(--bg-subtle)' }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${m.sharePct}%`,
                          background: `var(--plot-${idx % 6})`,
                        }}
                      />
                    </div>
                    <div
                      className="flex items-center justify-between text-[11px] figure"
                      style={{ color: 'var(--fg-muted)' }}
                    >
                      <span>{m.requests} 次调用</span>
                      <span>
                        缓存 {formatPct(m.cacheHitRate)} · {formatTps(m.avgTps)} t/s
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {overview.hasUndatedTools && (
            <div className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
              旧版工具记录没有日期，仅计入总计。
            </div>
          )}
          {overview.tools.length > 0 && (
            <div className="card inset space-y-2">
              <div className="text-xs font-medium">工具耗时与失败率</div>
              <div className="divide-y" style={{ borderColor: 'var(--line-subtle)' }}>
                {overview.tools.map((t) => {
                  const failRate = t.calls > 0 ? ((t.failures / t.calls) * 100).toFixed(1) : '0.0';
                  return (
                    <div
                      key={t.name}
                      className="py-1.5 flex items-center justify-between gap-2 text-[11px]"
                      style={{ borderColor: 'var(--line-subtle)' }}
                    >
                      <span className="num truncate">{t.name}</span>
                      <span className="num shrink-0" style={{ color: 'var(--fg-secondary)' }}>
                        {t.calls} 次 · {t.avgDurationMs > 0 ? formatDurationMs(t.avgDurationMs) : '--'} · 失败 {failRate}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
