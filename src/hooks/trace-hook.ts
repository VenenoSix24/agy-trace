#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  createEmptyConversationState,
  loadHookStore,
  loadSettings,
  resolveAppDataDir,
  resolvePluginDataDir,
  saveHookStore,
  type ToolRecord,
} from '../server/state-store.js';
import { sanitizeError, validConversationId } from '../server/local-data.js';
import { buildSessionSnapshot } from '../server/metrics.js';
import { readTranscript } from '../server/transcript-reader.js';
import { formatCompactTokens } from '../shared/format.js';

// 官方 Lifecycle Hooks 入口（严格 Fail-Open，零外部请求）

interface HookPayload {
  hookEventName?: string;
  conversationId?: string;
  modelName?: string;
  invocationNum?: number;
  toolCall?: {
    id?: string;
    name?: string;
    args?: Record<string, unknown>;
  };
  error?: string;
}

/** 归一化工具报错签名，确保相同错误才累计死循环次数 */
export function buildErrorSignature(
  toolCall: HookPayload['toolCall'],
  errorText: string,
): string {
  const name = String(toolCall?.name || 'unknown').trim().toLowerCase();
  const args = toolCall?.args || {};
  const target = String(
    args.CommandLine || args.commandLine || args.Path || args.path || args.TargetFile || '',
  )
    .trim()
    .slice(0, 120)
    .toLowerCase();
  const normError = errorText
    .trim()
    .replace(/\b\d{3,}\b/g, '#')
    .replace(/\s+/g, ' ')
    .slice(0, 180)
    .toLowerCase();
  return createHash('sha1').update(`${name}|${target}|${normError}`).digest('hex').slice(0, 16);
}

function recordToolMetric(
  bucket: Record<string, ToolRecord>,
  toolName: string,
  durationMs: number,
  failed: boolean,
): void {
  const rec = Object.hasOwn(bucket, toolName)
    ? bucket[toolName]
    : { calls: 0, failures: 0, totalDurationMs: 0, maxDurationMs: 0 };
  rec.calls += 1;
  if (failed) rec.failures += 1;
  rec.totalDurationMs += durationMs;
  if (durationMs > rec.maxDurationMs) rec.maxDurationMs = durationMs;
  bucket[toolName] = rec;
}

/** 处理单个 Hook 事件并返回合法 protojson 响应对象 */
export function handleHookEvent(
  payload: HookPayload,
  appDataDir: string,
  dataDir: string,
  nowMs = Date.now(),
): Record<string, unknown> {
  const event = String(payload.hookEventName || '');
  const convId = String(payload.conversationId || '').trim();
  if (!validConversationId(convId)) return {};

  const settings = loadSettings(dataDir);
  const store = loadHookStore(dataDir);
  const state = store.conversations[convId] || createEmptyConversationState(nowMs);
  store.conversations[convId] = state;
  store.lastConversationId = convId;
  state.lastUpdatedMs = nowMs;
  if (payload.modelName) state.modelName = payload.modelName;

  let output: Record<string, unknown> = {};

  if (event === 'SessionStart') {
    state.phase = 'idle';
    state.invocationCount = 0;
  } else if (event === 'PreInvocation') {
    state.phase = 'model';
    state.activeTool = undefined;
    state.startedAtMs = nowMs;
    state.pendingInvocationStartMs = nowMs;
    state.invocationCount += 1;

    if (
      settings.loopBreakerInjectHint &&
      state.loop.count >= settings.loopBreakerThreshold &&
      state.loop.lastSignature &&
      state.loop.hintInjectedForSig !== state.loop.lastSignature
    ) {
      state.loop.hintInjectedForSig = state.loop.lastSignature;
      output = {
        injectSteps: [
          {
            systemMessage: {
              systemMessage: `[Agy Trace] 工具 ${state.loop.toolName} 已连续出现 ${state.loop.count} 次相同报错，请停止重复重试并改用其他排查思路。`,
            },
          },
        ],
      };
    }
  } else if (event === 'PostInvocation') {
    if (state.pendingInvocationStartMs) {
      state.lastInvocationDurationMs = Math.max(0, nowMs - state.pendingInvocationStartMs);
      state.pendingInvocationStartMs = undefined;
    }
    state.phase = 'idle';

    // 仅在开启开关且为本轮最终回复（无 tool_calls）时输出 0-Token 状态行
    if (settings.inlineStatusEnabled) {
      const tr = readTranscript(appDataDir, convId);
      const lastPlanner = tr?.plannerSteps[tr.plannerSteps.length - 1];
      if (lastPlanner && !lastPlanner.hasToolCalls) {
        const snap = buildSessionSnapshot(appDataDir, dataDir, settings, convId, false);
        const lastTurn = snap.turns[0];
        const turnTotal = lastTurn
          ? lastTurn.inputTokens + lastTurn.cacheReadTokens + lastTurn.outputTokens
          : lastPlanner.inputTokens + lastPlanner.cacheReadTokens + lastPlanner.outputTokens;
        const selected = new Set(settings.inlineStatusMetrics);
        const isIcon = settings.inlineStatusStyle === 'icon';
        const parts: string[] = [];

        if (selected.has('tps') && snap.speed.latestTps !== null) {
          parts.push(isIcon ? `🚀 速度 ${snap.speed.latestTps} t/s` : `速度 ${snap.speed.latestTps} t/s`);
        }
        if (selected.has('ttft') && snap.speed.latestTtftMs !== null) {
          const s = (snap.speed.latestTtftMs / 1000).toFixed(2);
          parts.push(isIcon ? `⏳ 首字 ${s}s` : `首字 ${s}s`);
        }
        if (selected.has('cache') && snap.tokens.cacheHitRate !== null) {
          parts.push(isIcon ? `📦 缓存 ${snap.tokens.cacheHitRate}%` : `缓存 ${snap.tokens.cacheHitRate}%`);
        }
        if (selected.has('context')) {
          parts.push(isIcon ? `📊 上下文 ${snap.context.usedPct}%` : `上下文 ${snap.context.usedPct}%`);
        }
        if (selected.has('turnTokens') && turnTotal > 0) {
          parts.push(
            isIcon
              ? `🪙 用量 ${formatCompactTokens(turnTotal)}`
              : `用量 ${formatCompactTokens(turnTotal)}`,
          );
        }

        if (parts.length > 0) {
          output = {
            injectSteps: [
              {
                systemMessage: {
                  systemMessage: '',
                  metadata: {
                    user_markdown: `**\`TRACE\`** \`${parts.join(' · ')}\``,
                  },
                },
              },
            ],
          };
        }
      }
    }
  } else if (event === 'PreToolUse') {
    const toolName = String(payload.toolCall?.name || 'unknown');
    const callId = String(payload.toolCall?.id || `${toolName}-${nowMs}`);
    state.phase = 'tool';
    state.activeTool = toolName;
    state.startedAtMs = nowMs;
    state.pendingTools[callId] = { name: toolName, startedAtMs: nowMs };
  } else if (event === 'PostToolUse') {
    const toolName = String(payload.toolCall?.name || 'unknown');
    let callId = String(payload.toolCall?.id || '');
    if (!callId) {
      const matched = Object.entries(state.pendingTools)
        .filter(([, entry]) => entry.name === toolName)
        .sort((a, b) => b[1].startedAtMs - a[1].startedAtMs)[0];
      if (matched) callId = matched[0];
    }
    const pending = callId ? state.pendingTools[callId] : undefined;
    if (callId) delete state.pendingTools[callId];

    const durationMs = pending ? Math.max(0, nowMs - pending.startedAtMs) : 0;
    const errorText = typeof payload.error === 'string' ? payload.error.trim() : '';
    const failed = errorText.length > 0;

    recordToolMetric(state.tools, toolName, durationMs, failed);
    recordToolMetric(store.globalTools, toolName, durationMs, failed);

    if (failed) {
      const sig = buildErrorSignature(payload.toolCall, errorText);
      if (state.loop.lastSignature === sig) {
        state.loop.count += 1;
      } else {
        state.loop.lastSignature = sig;
        state.loop.toolName = toolName;
        state.loop.count = 1;
        state.loop.hintInjectedForSig = '';
      }
      state.loop.lastError = sanitizeError(errorText);
    } else {
      state.loop.lastSignature = '';
      state.loop.count = 0;
      state.loop.lastError = '';
      state.loop.hintInjectedForSig = '';
    }
  } else if (event === 'Stop') {
    state.phase = 'idle';
    state.activeTool = undefined;
    state.startedAtMs = undefined;
    state.pendingTools = {};
  }

  saveHookStore(dataDir, store);
  return output;
}

function main(): void {
  try {
    const raw = readFileSync(0, 'utf8').trim();
    if (!raw) {
      process.stdout.write('{}\n');
      return;
    }
    const payload = JSON.parse(raw) as HookPayload;
    const result = handleHookEvent(payload, resolveAppDataDir(), resolvePluginDataDir());
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch {
    process.stdout.write('{}\n');
  }
}

const isEntry =
  process.argv[1] &&
  (process.argv[1].endsWith('trace-hook.mjs') || process.argv[1].endsWith('trace-hook.ts'));

if (isEntry) {
  main();
}
