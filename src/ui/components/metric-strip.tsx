import type { SessionSnapshot } from '../../shared/types';
import { formatDurationMs, formatTps } from '../utils/format';

type Speed = SessionSnapshot['speed'];

interface Metric {
  label: string;
  value: string;
  unit?: string;
  detail?: string;
  hint?: string;
}

type Props = { speed: Speed; overview?: false }
  | { speed: Pick<Speed, 'avgTps' | 'peakTps' | 'avgTtftMs'>; overview: true };

export function MetricStrip({ speed, overview }: Props) {
  const metrics: Metric[] = overview ? [
    { label: '平均速度', value: formatTps(speed.avgTps), unit: 't/s' },
    { label: '峰值速度', value: formatTps(speed.peakTps), unit: 't/s' },
    { label: '平均首字', value: formatDurationMs(speed.avgTtftMs) },
  ] : [
    { label: '输出速度', value: formatTps(speed.latestTps), unit: 't/s',
      detail: '均值 ' + formatTps(speed.avgTps), hint: '最近一次调用的流式输出速度，不含首字等待' },
    { label: '首字延迟', value: formatDurationMs(speed.latestTtftMs),
      detail: '均值 ' + formatDurationMs(speed.avgTtftMs), hint: '请求发出到首个 Token 的等待时间' },
    { label: '最近用时', value: formatDurationMs(speed.lastTurnDurationMs),
      detail: '累计 ' + formatDurationMs(speed.totalModelTimeMs || null), hint: '最近一次调用用时，优先使用模型记录，缺失时使用本次调用的实测用时' },
  ];

  return (
    <dl className="metric-strip">
      {metrics.map(({ label, value, unit, detail, hint }) => (
        <div key={label} title={hint}>
          <dt>{label}</dt>
          <dd className="figure">{value}{unit && value !== '--' && <small> {unit}</small>}</dd>
          {detail && <dd className="metric-detail">{detail}</dd>}
        </div>
      ))}
    </dl>
  );
}
