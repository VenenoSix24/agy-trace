import type { TokenBreakdown } from '../../shared/types';
import { formatPct, formatTokens } from '../utils/format';

interface TokenBreakdownCardProps {
  title: string;
  tokens: TokenBreakdown;
}

/** Token 总量 + 输出（思考/正文）与输入（缓存/新输入）拆分卡片 */
export function TokenBreakdownCard({ title, tokens }: TokenBreakdownCardProps) {
  const percent = (n: number) => tokens.totalOutput ? Number((n * 100 / tokens.totalOutput).toFixed(1)) : 0;
  const thinkPct = percent(tokens.thinking);
  const responsePct = percent(tokens.response);
  const cachePct = tokens.cacheHitRate ?? 0;

  return (
    <div className="card p-3.5 space-y-3">
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-medium">{title}</span>
        <div className="flex items-baseline gap-1.5">
          <span className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
            总计
          </span>
          <span className="num text-base font-semibold">{formatTokens(tokens.total)}</span>
        </div>
      </div>

      {/* 总输出与思考/正文拆分 */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span style={{ color: 'var(--fg-secondary)' }}>总输出</span>
          <span className="num font-semibold">{formatTokens(tokens.totalOutput)}</span>
        </div>
        <div
          className="h-1.5 rounded-full overflow-hidden flex"
          style={{ background: 'var(--bg-subtle)' }}
        >
          {tokens.hasThinkingSplit && (
            <div style={{ width: `${thinkPct}%`, background: 'var(--accent-info)' }} />
          )}
          <div style={{ width: `${responsePct}%`, background: '#818cf8' }} />
        </div>
        {tokens.hasThinkingSplit ? (
          <div
            className="flex flex-wrap gap-x-2 items-center justify-between text-[11px] num"
            style={{ color: 'var(--fg-muted)' }}
          >
            <span>
              思考 {formatTokens(tokens.thinking)} ({thinkPct}%)
            </span>
            <span>
              正文 {formatTokens(tokens.response)} ({responsePct}%)
            </span>
            {tokens.unclassified > 0 && (
              <span>未分类 {formatTokens(tokens.unclassified)} ({percent(tokens.unclassified)}%)</span>
            )}
          </div>
        ) : (
          <div className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
            当前日志未区分思考与正文
          </div>
        )}
      </div>

      {/* 总输入与缓存命中拆分 */}
      <div className="space-y-1.5 pt-2.5" style={{ borderTop: '1px solid var(--line-subtle)' }}>
        <div className="flex items-center justify-between text-xs">
          <span style={{ color: 'var(--fg-secondary)' }}>
            总输入 · 缓存命中 <strong className="num">{formatPct(tokens.cacheHitRate)}</strong>
          </span>
          <span className="num font-semibold">{formatTokens(tokens.totalInput)}</span>
        </div>
        <div
          className="h-1.5 rounded-full overflow-hidden flex"
          style={{ background: 'var(--bg-subtle)' }}
        >
          <div style={{ width: `${cachePct}%`, background: 'var(--accent-success)' }} />
          <div
            style={{
              width: `${Math.max(0, 100 - cachePct)}%`,
              background: 'var(--accent-warn)',
            }}
          />
        </div>
        <div
          className="flex items-center justify-between text-[11px] num"
          style={{ color: 'var(--fg-muted)' }}
        >
          <span>缓存读取 {formatTokens(tokens.cacheRead)}</span>
          <span>新输入 {formatTokens(tokens.freshInput)}</span>
        </div>
      </div>
    </div>
  );
}
