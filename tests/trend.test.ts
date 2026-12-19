import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TurnStat } from '../src/shared/types.js';
import { plotTrend, trendLabel } from '../src/ui/utils/trend.js';

function call(turnIndex: number, tps: number | null): TurnStat {
  return {
    turnIndex, tps, model: 'demo', timestampMs: 0, inputTokens: 100, cacheReadTokens: 800,
    outputTokens: 100, thinkingTokens: 30, responseTokens: 70, cacheHitRate: 0,
    ttftMs: null, streamingMs: null, durationMs: null,
  };
}

test('趋势按调用顺序显示，缺失值断开，保留真实零值且不改变快照顺序', () => {
  const calls = [call(4, 60), call(3, null), call(2, 30), call(1, 0)];
  const trend = plotTrend('speed', calls);
  assert.deepEqual(trend.points.map(p => p.y), [100, 50, null, 0]);
  assert.equal(trend.path.match(/M/g)?.length, 2);
  assert.equal(trend.count, 3);
  assert.equal(calls[0].turnIndex, 4);
  assert.equal(plotTrend('latency', calls).count, 0);
  assert.equal(plotTrend('cache', calls).max, 100);
  assert.equal(plotTrend('tokens', calls).points[0].value, 1000);
  assert.equal(trendLabel('cache', 0), '0.0%');
  assert.equal(trendLabel('speed', null), '暂无数据');
});

test('趋势兼容空会话和单次调用', () => {
  assert.equal(plotTrend('cache', []).path, '');
  assert.equal(plotTrend('tokens', [call(8, null)]).points[0].x, 50);
});
