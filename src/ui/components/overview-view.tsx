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

const MODEL_COLORS = ['#38bdf8', '#818cf8', '#4ade80', '#fbbf24', '#f472b6', '#2dd4bf'];

/** 跨会话用量总览页（今日 / 本周 / 本月 / 总计） */
export function OverviewView({
  overview,
  error,
  range,
  refreshing,
  onChangeRange,
  onRefresh,
}: OverviewViewProps) {
  return (
    <div className="space-y-3">
      {/* 时间筛选栏（窄屏不换行） */}
      <div className="flex items-center justify-between gap-2">
        <div
          className="inline-flex shrink-0 p-0.5 rounded-xl gap-0.5"
          style={{ background: 'var(--bg-subtle)', border: '1px solid var(--line-primary)' }}
        >
          {RANGE_OPTIONS.map((opt) => {
            const active = opt.id === range;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeRange(opt.id)}
                className="px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-colors"
                style={{
                  background: active ? 'var(--bg-card)' : 'transparent',
                  color: active ? 'var(--fg-primary)' : 'var(--fg-muted)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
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

      {!overview ? (
        <div className="card p-6 text-center text-xs" style={{ color: 'var(--fg-muted)' }}>
          {error ? '读取失败，请点击刷新重试' : '加载中…'}
        </div>
      ) : (
        <>
          {/* 会话与调用次数卡片（左右均衡排版） */}
          <div className="grid grid-cols-2 gap-2">
            <div className="card px-3 py-2.5 flex items-center justify-between gap-2">
              <span className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
                对话数
              </span>
              <span className="num text-[15px] font-semibold">
                {overview.sessionCount}
                <span className="text-[10px] font-normal ml-0.5" style={{ color: 'var(--fg-muted)' }}>
                  个
                </span>
              </span>
            </div>
            <div className="card px-3 py-2.5 flex items-center justify-between gap-2">
              <span className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
                模型调用
              </span>
              <span className="num text-[15px] font-semibold">
                {overview.requestCount}
                <span className="text-[10px] font-normal ml-0.5" style={{ color: 'var(--fg-muted)' }}>
                  次
                </span>
              </span>
            </div>
          </div>

          <TokenBreakdownCard title="区间 Token 统计" tokens={overview.tokens} />

          {/* 速度概览 */}
          <div className="grid grid-cols-3 gap-2">
            <div className="card p-3" title="当前时间区间内平均纯流式输出速度">
              <div className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
                平均速度
              </div>
              <div className="num text-[15px] font-semibold mt-1">
                {formatTps(overview.speed.avgTps)}
                <span className="text-[10px] font-normal ml-0.5" style={{ color: 'var(--fg-muted)' }}>
                  t/s
                </span>
              </div>
            </div>
            <div className="card p-3" title="当前时间区间内单次最高输出速度">
              <div className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
                峰值速度
              </div>
              <div className="num text-[15px] font-semibold mt-1">
                {formatTps(overview.speed.peakTps)}
                <span className="text-[10px] font-normal ml-0.5" style={{ color: 'var(--fg-muted)' }}>
                  t/s
                </span>
              </div>
            </div>
            <div className="card p-3" title="当前时间区间内平均首字延迟">
              <div className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
                平均首字
              </div>
              <div className="num text-[15px] font-semibold mt-1">
                {formatDurationMs(overview.speed.avgTtftMs)}
              </div>
            </div>
          </div>

          {/* 按模型分布 */}
          <div className="card p-3.5 space-y-2.5">
            <div className="text-xs font-medium">模型分布</div>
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
                          width: `${Math.max(2, m.sharePct)}%`,
                          background: MODEL_COLORS[idx % MODEL_COLORS.length],
                        }}
                      />
                    </div>
                    <div
                      className="flex items-center justify-between text-[10px] num"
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
            <div className="card p-3.5 space-y-2">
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
