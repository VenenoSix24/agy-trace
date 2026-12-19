import { ChevronDown } from 'lucide-react';
import type { NodeEvent, TurnStat } from '../../shared/types';
import { formatDurationMs, formatPct, formatTokens, formatTps } from '../utils/format';
import { callTokens } from '../utils/trend';

function timestamp(time: number) {
  return new Date(time).toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
}

function CallDetail({ call }: { call: TurnStat }) {
  return (
    <div className="timeline-entry">
      <div className="row flex-wrap">
        <span className="font-medium">
          调用 #{call.turnIndex}{call.userTurn ? ` · 第 ${call.userTurn} 轮` : ''}
        </span>
        {call.recordedAtMs && <time className="muted" dateTime={new Date(call.recordedAtMs).toISOString()}>
          {timestamp(call.recordedAtMs)}
        </time>}
      </div>
      <div className="row">
        <span className="muted truncate" title={call.model}>{call.model}</span>
        <strong className="shrink-0" title={callTokens(call).toLocaleString()}>
          {formatTokens(callTokens(call))} Token
        </strong>
      </div>
      <div className="call-metrics">
        <span>输出 {formatTokens(call.outputTokens)}</span>
        <span>缓存 {formatPct(call.cacheHitRate)}</span>
        <span>首字 {formatDurationMs(call.ttftMs)}</span>
        <span>速度 {call.tps === null ? '--' : formatTps(call.tps) + ' t/s'}</span>
        {call.durationMs !== null && (
          <span>{call.ttftMs === null ? '生成' : '模型用时'} {formatDurationMs(call.durationMs)}</span>
        )}
        {!!call.toolRequests && <span>工具请求 {call.toolRequests} 次</span>}
      </div>
    </div>
  );
}

export function SessionTimeline({ turns, events }: { turns: TurnStat[]; events: NodeEvent[] }) {
  if (!turns.length) return null;
  return (
    <details className="card timeline">
      <summary className="row inset">
        <h2>会话时间线</h2>
        <span className="muted ml-auto">最近 {turns.length} 次调用</span>
        <ChevronDown size={15} />
      </summary>
      <ol className="figure">
        {turns.map(call => (
          <li key={call.turnIndex}>
            <CallDetail call={call} />
            {events.filter(e => e.turn === call.turnIndex).map((e, i) => (
              <p className="timeline-note" key={i}>{e.summary}　{e.detail}</p>
            ))}
          </li>
        ))}
      </ol>
    </details>
  );
}
