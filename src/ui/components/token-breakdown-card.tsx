import type { TokenBreakdown } from '../../shared/types';
import { formatPct, formatTokens } from '../utils/format';

type Segment = [label: string, amount: number, color: string];

function Breakdown({ label, total, segments, rate }: {
  label: string;
  total: number;
  segments: Segment[];
  rate?: number | null;
}) {
  return (
    <div className="breakdown">
      <div className="row">
        <span>{label} {rate != null && <span className="cache-rate">命中 {formatPct(rate)}</span>}</span>
        <strong className="figure" title={total.toLocaleString()}>{formatTokens(total)}</strong>
      </div>
      <div className="distribution" aria-hidden="true">
        {segments.map(([name, amount, color]) => (
          <i key={name} style={{ flex: amount, background: color }} />
        ))}
      </div>
      <div className="breakdown-legend">
        {segments.length === 0 && '暂无思考与正文拆分数据'}
        {segments.map(([name, amount, color]) => (
          <span key={name} title={amount.toLocaleString()}>
            <i style={{ background: color }} />{name} {formatTokens(amount)}
            {rate === undefined && total > 0 && ` (${Number((amount * 100 / total).toFixed(1))}%)`}
          </span>
        ))}
      </div>
    </div>
  );
}

export function TokenBreakdownCard({ title, tokens }: { title: string; tokens: TokenBreakdown }) {
  const output: Segment[] = [];
  if (tokens.hasThinkingSplit) {
    output.push(['思考', tokens.thinking, 'var(--plot-2)'], ['正文', tokens.response, 'var(--plot-0)']);
    if (tokens.unclassified > 0) output.push(['未分类', tokens.unclassified, 'var(--plot-4)']);
  }

  return (
    <section className="card inset stack">
      <div className="row">
        <h2>{title}</h2>
        <strong className="figure total" title={tokens.total.toLocaleString()}>{formatTokens(tokens.total)}</strong>
      </div>
      <Breakdown label="总输入" total={tokens.totalInput} rate={tokens.cacheHitRate} segments={[
        ['缓存读取', tokens.cacheRead, 'var(--plot-1)'], ['新输入', tokens.freshInput, 'var(--plot-3)'],
      ]} />
      <Breakdown label="总输出" total={tokens.totalOutput} segments={output} />
    </section>
  );
}
