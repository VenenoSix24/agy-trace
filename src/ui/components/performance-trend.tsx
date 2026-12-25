import { useState } from 'react';
import type { TurnStat } from '../../shared/types';
import { plotTrend, TREND_LABELS, trendLabel, type TrendMetric } from '../utils/trend';

const metrics = Object.keys(TREND_LABELS) as TrendMetric[];

export function PerformanceTrend({ turns }: { turns: TurnStat[] }) {
  const [metric, setMetric] = useState<TrendMetric>(turns.some(t => t.tps !== null) ? 'speed' : 'tokens');
  const [selected, setSelected] = useState<number | null>(null);
  const { max, points, path, gapPath, count } = plotTrend(metric, turns);
  const current = points.find(p => p.call.turnIndex === selected) ?? points.at(-1);
  if (!current) return null;
  const value = trendLabel(metric, current.value, true);
  const tint = { speed: 0, latency: 2, tokens: 3, cache: 1 }[metric];

  return (
    <section className="card inset trend">
      <div className="row flex-wrap">
        <h2>调用趋势</h2>
        <span className="muted">最近 {points.length} 次模型调用</span>
      </div>
      <div className="segments" role="group" aria-label="趋势指标">
        {metrics.map(key => (
          <button type="button" key={key} aria-pressed={metric === key} onClick={() => setMetric(key)}>
            {TREND_LABELS[key]}
          </button>
        ))}
      </div>
      {count === 0 ? (
        <p className="muted py-3">近期调用没有记录{TREND_LABELS[metric]}，可切换到其他指标。</p>
      ) : (
        <>
          <div className="row">
            <span className="truncate muted" title={current.call.model}>
              #{current.call.turnIndex}　{current.call.model}
            </span>
            <strong className="figure shrink-0">{value}</strong>
          </div>
          <div className="plot" style={{ color: `var(--plot-${tint})` }}>
            <div className="plot-scale"><span>{trendLabel(metric, max)}</span><span>0</span></div>
            <div className="plot-area">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path d="M0,0 H100 M0,50 H100 M0,100 H100" stroke="var(--track)"
                  strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
                {gapPath && (
                  <path d={gapPath} stroke="currentColor" fill="none" strokeWidth="1.5"
                    strokeOpacity=".5" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
                )}
                <path d={path} stroke="currentColor" fill="none" strokeWidth="2"
                  strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </svg>
              <i className="cursor-line" style={{ left: current.x + '%' }} />
              {points.map(p => p.y !== null && (
                <i key={p.call.turnIndex} className="plot-dot" data-active={current === p}
                  style={{ left: p.x + '%', top: p.y + '%' }} />
              ))}
              {points.length > 1 && (
                <input type="range" min={0} max={points.length - 1} value={points.indexOf(current)}
                  aria-label={TREND_LABELS[metric] + '趋势，按左右方向键查看调用'}
                  aria-valuetext={`第 ${current.call.turnIndex} 次调用，${value}`}
                  onChange={e => setSelected(points[e.currentTarget.valueAsNumber].call.turnIndex)}
                  onPointerMove={e => {
                    if (e.pointerType !== 'mouse' || e.buttons) return;
                    const box = e.currentTarget.getBoundingClientRect();
                    const ratio = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width));
                    setSelected(points[Math.round(ratio * (points.length - 1))].call.turnIndex);
                  }}
                  onPointerLeave={e => {
                    if (e.pointerType === 'mouse' && !e.currentTarget.matches(':focus-visible')) setSelected(null);
                  }}
                  onBlur={() => setSelected(null)} />
              )}
            </div>
          </div>
          <div className="row muted flex-wrap">
            <span>{points.length === 1 ? '仅一次调用' : `调用 #${points[0].call.turnIndex} – #${points.at(-1)!.call.turnIndex}`}</span>
            {count < points.length && (
              <span>缺少 {points.length - count} 次数据{gapPath && '，虚线仅作连接'}</span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
