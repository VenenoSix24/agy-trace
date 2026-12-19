import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DecodedGeneration } from '../src/server/db-reader.js';
import { compressionStats, latencyChanges } from '../src/server/insights.js';
import type { TurnStat } from '../src/shared/types.js';

function generation(idx: number, usedTokens: number): DecodedGeneration {
  return {
    idx, stepIndices: [idx], modelName: 'demo', inputTokens: 100, outputTokens: 100, cacheReadTokens: 100,
    responseTokens: 100, thinkingTokens: 0, streamingMs: null, ttftMs: null, timestampMs: null,
    context: { usedTokens, maxTokens: 100000, categories: [] },
  };
}

test('压缩对比只接受明确标记两侧可比的上下文读数', () => {
  const before = generation(1, 80000);
  const after = generation(3, 12000);
  const marker = { stepIndex: 2, outputTokens: 200, createdAtMs: 1000 };
  assert.equal(compressionStats([], [before, after]), null);
  assert.deepEqual(compressionStats([marker], [before, after]), {
    count: 1, summaryTokens: 200, window: { before: 80000, after: 12000 },
  });
  for (const rows of [
    [before], [before, { ...after, context: null }], [before, { ...after, modelName: 'other' }],
    [before, { ...after, stepIndices: [2, 3] }],
    [before, { ...after, context: { usedTokens: 12000, maxTokens: 50000, categories: [] } }],
  ]) {
    assert.equal(compressionStats([marker], rows)?.window, undefined);
  }
  assert.equal(compressionStats([marker, { ...marker, stepIndex: 3 }], [before, generation(4, 700)])?.window, undefined);
});

test('性能变化需要同模型的连续样本，缺测、模型切换和小幅波动不报警', () => {
  const sample: TurnStat = {
    turnIndex: 1, model: 'a', tps: 90, ttftMs: 500, durationMs: 1500, streamingMs: 1000,
    timestampMs: 1000, inputTokens: 300, cacheReadTokens: 500, outputTokens: 90,
    thinkingTokens: 0, responseTokens: 90, cacheHitRate: 62.5,
  };
  const history = Array.from({ length: 5 }, () => sample);
  const slow = { ...sample, tps: 20, ttftMs: 3000 };
  assert.equal(latencyChanges([slow, ...history]).length, 2);
  assert.deepEqual(latencyChanges([{ ...slow, model: 'b' }, ...history]), []);
  assert.deepEqual(latencyChanges([slow, ...history.slice(1)]), []);
  assert.deepEqual(latencyChanges([{ ...sample, tps: 80, ttftMs: 1100 }, ...history]), []);
  assert.deepEqual(latencyChanges([slow, { ...sample, tps: null, ttftMs: null }, ...history]), []);
});
