import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildOverviewSummary,
  buildSessionSnapshot,
  computeCacheHitRate,
  computeTps,
  detectNodeEvents,
  getRangeStartMs,
} from '../src/server/metrics.js';
import { loadSettings, saveSettings } from '../src/server/state-store.js';
import { handleHookEvent } from '../src/hooks/trace-hook.js';
import type { TurnStat } from '../src/shared/types.js';

describe('metrics 计算与节点检测', () => {
  it('正确计算缓存命中率与纯解码 TPS', () => {
    assert.equal(computeCacheHitRate(2000, 8000), 80);
    assert.equal(computeCacheHitRate(0, 0), null);
    assert.equal(computeTps(500, 5000), 100);
    assert.equal(computeTps(500, 120), null);
    assert.equal(computeTps(10, 500), null);
  });

  it('正确识别上下文压缩与缓存骤降节点', () => {
    const turns: TurnStat[] = [
      {
        turnIndex: 1,
        model: 'Gemini 4 Neon (High)',
        timestampMs: 1000,
        inputTokens: 10_000,
        cacheReadTokens: 90_000,
        outputTokens: 500,
        thinkingTokens: 300,
        responseTokens: 200,
        cacheHitRate: 90,
        ttftMs: 800,
        streamingMs: 5000,
        durationMs: 5800,
        tps: 100,
      },
      {
        turnIndex: 2,
        model: 'Gemini 4 Neon (High)',
        timestampMs: 2000,
        inputTokens: 85_000,
        cacheReadTokens: 15_000,
        outputTokens: 400,
        thinkingTokens: 200,
        responseTokens: 200,
        cacheHitRate: 15,
        ttftMs: 900,
        streamingMs: 4000,
        durationMs: 4900,
        tps: 100,
      },
      {
        turnIndex: 3,
        model: 'Gemini 4 Neon (High)',
        timestampMs: 3000,
        inputTokens: 15_000,
        cacheReadTokens: 15_000,
        outputTokens: 300,
        thinkingTokens: 150,
        responseTokens: 150,
        cacheHitRate: 50,
        ttftMs: 700,
        streamingMs: 3000,
        durationMs: 3700,
        tps: 100,
      },
    ];

    const events = detectNodeEvents(turns);
    assert.equal(events.length, 2);
    assert.equal(events[0].type, 'compaction');
    assert.equal(events[1].type, 'cache_drop');
  });

  it('正确计算日/周/月时间筛选起点', () => {
    const fixed = new Date('2026-12-18T15:30:00').getTime();
    assert.equal(getRangeStartMs('all', fixed), 0);
    assert.equal(new Date(getRangeStartMs('day', fixed)).getDate(), 18);
    assert.equal(new Date(getRangeStartMs('week', fixed)).getDay(), 1);
    assert.equal(new Date(getRangeStartMs('month', fixed)).getDate(), 1);
  });
});

describe('Hooks 采集、死循环提醒与 0-Token 状态条', () => {
  it('相同报错累计到默认 5 次才报警，不同报错自动重置', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'agy-trace-test-'));
    const appDir = join(tmp, 'app');
    const dataDir = join(tmp, 'data');
    const convId = 'conv-loop-1';

    try {
      // 3 次相同报错不触发报警
      for (let i = 0; i < 3; i++) {
        handleHookEvent(
          {
            hookEventName: 'PreToolUse',
            conversationId: convId,
            toolCall: { id: `c${i}`, name: 'run_command', args: { CommandLine: 'npm test' } },
          },
          appDir,
          dataDir,
          1000 + i * 100,
        );
        handleHookEvent(
          {
            hookEventName: 'PostToolUse',
            conversationId: convId,
            toolCall: { id: `c${i}`, name: 'run_command', args: { CommandLine: 'npm test' } },
            error: 'exit status 1: failing test A',
          },
          appDir,
          dataDir,
          1050 + i * 100,
        );
      }

      let snap = buildSessionSnapshot(appDir, dataDir, loadSettings(dataDir), convId);
      assert.equal(snap.loopAlert, null);

      // 报错变化 -> 重置计数为 1
      handleHookEvent(
        {
          hookEventName: 'PostToolUse',
          conversationId: convId,
          toolCall: { id: 'c-diff', name: 'run_command', args: { CommandLine: 'npm test' } },
          error: 'exit status 1: completely different error B',
        },
        appDir,
        dataDir,
        2000,
      );

      // 再来 4 次相同报错 B -> 共 5 次，触发面板报警
      for (let i = 0; i < 4; i++) {
        handleHookEvent(
          {
            hookEventName: 'PostToolUse',
            conversationId: convId,
            toolCall: { id: `b${i}`, name: 'run_command', args: { CommandLine: 'npm test' } },
            error: 'exit status 1: completely different error B',
          },
          appDir,
          dataDir,
          2100 + i * 100,
        );
      }

      snap = buildSessionSnapshot(appDir, dataDir, loadSettings(dataDir), convId);
      assert.ok(snap.loopAlert?.active);
      assert.equal(snap.loopAlert?.count, 5);

      // 默认不注入提示
      const resDefault = handleHookEvent(
        { hookEventName: 'PreInvocation', conversationId: convId },
        appDir,
        dataDir,
        3000,
      );
      assert.deepEqual(resDefault, {});

      // 开启开关后仅注入一次
      saveSettings(dataDir, { loopBreakerInjectHint: true });
      const resHint1 = handleHookEvent(
        { hookEventName: 'PreInvocation', conversationId: convId },
        appDir,
        dataDir,
        3100,
      );
      assert.ok(Array.isArray(resHint1.injectSteps));
      const resHint2 = handleHookEvent(
        { hookEventName: 'PreInvocation', conversationId: convId },
        appDir,
        dataDir,
        3200,
      );
      assert.deepEqual(resHint2, {});
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('开启 inlineStatusEnabled 后在最终回复输出 0-Token user_markdown', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'agy-trace-inline-'));
    const appDir = join(tmp, 'app');
    const dataDir = join(tmp, 'data');
    const convId = 'conv-inline-1';

    try {
      const logDir = join(appDir, 'brain', convId, '.system_generated', 'logs');
      mkdirSync(logDir, { recursive: true });
      writeFileSync(
        join(logDir, 'transcript.jsonl'),
        [
          JSON.stringify({
            step_index: 0,
            type: 'USER_INPUT',
            created_at: new Date().toISOString(),
          }),
          JSON.stringify({
            step_index: 1,
            type: 'PLANNER_RESPONSE',
            created_at: new Date().toISOString(),
            model: 'gemini-4-neon-high',
            input_tokens: 10000,
            cache_read_tokens: 40000,
            output_tokens: 600,
            tool_calls: [],
          }),
        ].join('\n') + '\n',
        'utf8',
      );

      saveSettings(dataDir, { inlineStatusEnabled: true, inlineStatusStyle: 'text' });
      const resText = handleHookEvent(
        { hookEventName: 'PostInvocation', conversationId: convId },
        appDir,
        dataDir,
      ) as { injectSteps?: { systemMessage?: { systemMessage: string; metadata?: { user_markdown?: string } } }[] };

      assert.equal(resText.injectSteps?.[0]?.systemMessage?.systemMessage, '');
      assert.match(resText.injectSteps?.[0]?.systemMessage?.metadata?.user_markdown || '', /缓存 80%/);

      saveSettings(dataDir, { inlineStatusEnabled: true, inlineStatusStyle: 'icon' });
      const resIcon = handleHookEvent(
        { hookEventName: 'PostInvocation', conversationId: convId },
        appDir,
        dataDir,
      ) as { injectSteps?: { systemMessage?: { systemMessage: string; metadata?: { user_markdown?: string } } }[] };
      assert.match(resIcon.injectSteps?.[0]?.systemMessage?.metadata?.user_markdown || '', /\*\*`TRACE`\*\*.*📦 缓存 80%.*🪙 用量/);

      const ov = buildOverviewSummary(appDir, dataDir, 'day');
      assert.equal(ov.sessionCount, 1);
      assert.equal(ov.tokens.total, 50600);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
