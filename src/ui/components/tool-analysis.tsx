import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ToolStat } from '../../shared/types';
import { formatDurationMs, formatPct } from '../utils/format';

const SORTS = [
  ['totalDurationMs', '累计耗时'], ['avgDurationMs', '平均耗时'],
  ['maxDurationMs', '最长耗时'], ['calls', '次数'],
] as const;

type ToolSort = typeof SORTS[number][0];

export function ToolAnalysis({ tools, expanded = false }: { tools: ToolStat[]; expanded?: boolean }) {
  const [sort, setSort] = useState<ToolSort>('totalDurationMs');
  const [showAll, setShowAll] = useState(false);
  if (!tools.length) return null;
  const sorted = tools.slice().sort((a, b) => b[sort] - a[sort] || b.calls - a.calls);
  const total = tools.reduce((sum, tool) => sum + tool.totalDurationMs, 0);
  const visible = showAll ? sorted : sorted.slice(0, 10);

  return (
    <details className="card" open={expanded}>
      <summary className="row inset">
        <h2>工具耗时与失败率</h2>
        <span className="muted ml-auto">{tools.length} 项</span>
        <ChevronDown size={15} />
      </summary>
      <div className="analysis stack">
        <div className="segments" role="group" aria-label="工具排序">
          {SORTS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={key === sort} onClick={() => setSort(key)}>{label}</button>
          ))}
        </div>
        {total > 0 && <p className="muted">占比按各工具累计耗时计算，并行任务的耗时会重叠。</p>}
        {visible.map(tool => {
          const share = total && tool.timedCalls ? tool.totalDurationMs / total * 100 : null;
          return (
            <div key={tool.name} className="tool-stat">
              <div className="row">
                <span className="font-semibold truncate" title={tool.name}>{tool.name}</span>
                <span className="shrink-0 figure">
                  {tool.calls} 次{share !== null && ` · ${formatDurationMs(tool.totalDurationMs)} (${formatPct(share)})`}
                </span>
              </div>
              {share !== null && (
                <div className="distribution"><i style={{ width: share + '%', background: 'var(--plot-0)' }} /></div>
              )}
              <div className="call-metrics figure">
                {tool.timedCalls > 0 && (
                  <>
                    <span>平均 {formatDurationMs(tool.avgDurationMs)}</span>
                    <span>最长 {formatDurationMs(tool.maxDurationMs)}</span>
                    {tool.timedCalls < tool.calls && <span>已计时 {tool.timedCalls} 次</span>}
                  </>
                )}
                {tool.countOnly ? <span>仅有日志调用次数</span> : (
                  <span className={tool.failures ? 'tool-failures' : ''}>
                    失败 {tool.failures} 次 ({formatPct(tool.failures / tool.calls * 100)})
                  </span>
                )}
              </div>
            </div>
          );
        })}
        {tools.length > 10 && (
          <button className="link-button" type="button" onClick={() => setShowAll(v => !v)}>
            {showAll ? '仅显示前 10 项' : `查看全部 ${tools.length} 项`}
          </button>
        )}
      </div>
    </details>
  );
}
