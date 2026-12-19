import { ChevronDown } from 'lucide-react';
import type { CompressionStats, SessionSnapshot } from '../../shared/types';
import { formatPct, formatTokens } from '../utils/format';

function Compression({ stats }: { stats: CompressionStats }) {
  const { count, summaryTokens, window } = stats;
  const difference = window ? window.before - window.after : 0;
  const change = window && difference !== 0
    ? `占用${difference > 0 ? '减少' : '增加'} ${Math.abs(difference).toLocaleString()} Token（${formatPct(Math.abs(difference) * 100 / window.before)}）`
    : '上下文占用未变';
  return (
    <div className="stack">
      <div className="row">
        <strong>上下文压缩</strong>
        <span>日志记录 {count} 次</span>
      </div>
      {summaryTokens !== null && <span>最近摘要 {summaryTokens.toLocaleString()} Token</span>}
      {window ? (
        <>
          <div>最近一次压缩前后　{window.before.toLocaleString()} → {window.after.toLocaleString()} Token</div>
          <div className="muted">
            {change}，包含两次调用之间的其他变化。
          </div>
        </>
      ) : <p className="muted">缺少可对比的压缩前后上下文读数。</p>}
    </div>
  );
}

export function SessionInsights({ snapshot }: { snapshot: SessionSnapshot }) {
  const { tokens, compression, turns } = snapshot;
  const latest = turns[0];
  if (!compression && tokens.cacheHitRate === null) return null;
  const recent = turns.slice(0, 5);
  const cached = recent.reduce((n, t) => n + t.cacheReadTokens, 0);
  const input = recent.reduce((n, t) => n + t.inputTokens + t.cacheReadTokens, 0);
  return (
    <details className="card">
      <summary className="row inset">
        <h2>缓存与压缩</h2>
        <ChevronDown size={15} />
      </summary>
      <div className="analysis stack figure">
        {tokens.cacheHitRate !== null && (
          <>
            <div className="row">
              <strong>缓存命中率</strong>
              <span>读取 {formatTokens(tokens.cacheRead)} Token</span>
            </div>
            <dl className="metric-strip">
              <div><dt>最新调用</dt><dd className="figure">{formatPct(latest?.cacheHitRate)}</dd></div>
              <div><dt>近 {recent.length} 次</dt><dd className="figure">{formatPct(input > 0 ? cached * 100 / input : null)}</dd></div>
              <div><dt>本会话</dt><dd className="figure">{formatPct(tokens.cacheHitRate)}</dd></div>
            </dl>
            <p className="muted">按缓存读取量占总输入量的比例计算。</p>
          </>
        )}
        {compression && <Compression stats={compression} />}
      </div>
    </details>
  );
}
