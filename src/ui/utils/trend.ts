import type { TurnStat } from '../../shared/types';
import { formatDurationMs, formatPct, formatTokens } from './format';

export const TREND_LABELS = {
  speed: '速度',
  latency: '首字延迟',
  tokens: '用量',
  cache: '缓存',
};

export type TrendMetric = keyof typeof TREND_LABELS;

export function callTokens(t: TurnStat) {
  return t.inputTokens + t.cacheReadTokens + t.outputTokens;
}

export function trendValue(metric: TrendMetric, t: TurnStat) {
  switch (metric) {
    case 'speed': return t.tps;
    case 'latency': return t.ttftMs;
    case 'tokens': return callTokens(t);
    case 'cache': return t.cacheHitRate;
  }
}

export function trendLabel(metric: TrendMetric, value: number | null, exact = false) {
  if (value === null) return '暂无数据';
  switch (metric) {
    case 'speed': return value + ' t/s';
    case 'latency': return exact ? value.toLocaleString() + ' ms' : formatDurationMs(value);
    case 'tokens': return exact ? value.toLocaleString() + ' Token' : formatTokens(value);
    case 'cache': return formatPct(value);
  }
}

export function plotTrend(metric: TrendMetric, newestFirst: TurnStat[]) {
  const calls = newestFirst.slice().reverse();
  const values = calls.map(t => trendValue(metric, t));
  const valid = values.filter((v): v is number => v !== null);
  const max = metric === 'cache' ? 100 : Math.max(1, ...valid);
  const points = calls.map((call, i) => ({
    call,
    value: values[i],
    x: calls.length > 1 ? i * 100 / (calls.length - 1) : 50,
    y: values[i] === null ? null : 100 - 100 * values[i] / max,
  }));
  let path = '';
  let gapPath = '';
  let previous = '';
  for (const [i, { x, y }] of points.entries()) {
    if (y === null) continue;
    const point = `${x},${y}`;
    const afterGap = i > 0 && points[i - 1].y === null;
    if (metric === 'speed' && afterGap && previous) {
      gapPath += `M${previous}L${point}`;
    }
    path += (previous && !afterGap ? 'L' : 'M') + point;
    previous = point;
  }
  return { max, points, path, gapPath, count: valid.length };
}
