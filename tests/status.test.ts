import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, STATUS_STYLES, type InlineStatusStyle } from '../src/shared/types.js';
import { statusMarkdown } from '../src/shared/status.js';

const metrics = { tps: 60, ttftMs: 720, cacheHitRate: 80, estimated: true, usedPct: 42, total: 1300 };

test('两种原样式保持逐字兼容，新样式保留估算标记和整轮用量', () => {
  const render = (inlineStatusStyle: InlineStatusStyle) => statusMarkdown({ ...DEFAULT_SETTINGS, inlineStatusStyle }, metrics);
  assert.equal(render('icon'), '**`TRACE`** `🚀 速度 60 t/s · ⏳ 首字 0.72s · 📦 缓存 80% · 📊 上下文 ≈42% · 🪙 用量 1.30k`');
  assert.equal(render('text'), '**`TRACE`** `速度 60 t/s · 首字 0.72s · 缓存 80% · 上下文 ≈42% · 用量 1.30k`');
  assert.equal(render('tags'), '**`TRACE`** `🚀 60 t/s` `⏳ 0.72s` `📦 80%` `📊 ≈42%` `🪙 1.30k`');
  assert.equal(render('minimal'), '**`TRACE`** `60 t/s` · `0.72s` · `缓存 80%` · `上下文 ≈42%` · `1.30k Token`');
  assert.equal(render('progress'), '**`TRACE`** `🚀 60 t/s` · `⏳ 0.72s` · `📦 80%` · `▰▰▰▰▱▱▱▱▱▱ ≈42%` · `🪙 1.30k`');
});

test('所有状态样式都跳过空数据，并保留 0% 命中', () => {
  for (const inlineStatusStyle of STATUS_STYLES) {
    const settings = { ...DEFAULT_SETTINGS, inlineStatusStyle };
    const missing = { ...metrics, tps: null, cacheHitRate: 0 };
    assert.equal(statusMarkdown({ ...settings, inlineStatusMetrics: ['tps'] }, missing), undefined);
    assert.match(statusMarkdown({ ...settings, inlineStatusMetrics: ['cache'] }, missing)!, /0%/);
  }
});
