#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  createEmptyConversationState,
  loadHookStore,
  loadSettings,
  resolveAppDataDir,
  resolvePluginDataDir,
  updateHookStore,
  type ConversationHookState,
  type HookStoreData,
  type ToolRecord,
} from '../server/state-store.js';
import { sanitizeError, validConversationId } from '../server/local-data.js';
import { getInlineMetrics, getRangeStartMs } from '../server/metrics.js';
import { readHookTranscript, type TranscriptData } from '../server/transcript-reader.js';
import { formatCompactTokens } from '../shared/format.js';

// 官方 Lifecycle Hooks 入口（严格 Fail-Open，零外部请求）

interface HookPayload {
  hookEventName?: string;
  conversationId?: string;
  modelName?: string;
  invocationNum?: number;
  initialNumSteps?: number;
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
  durationMs: number | null,
  failed: boolean,
): void {
  const rec = Object.hasOwn(bucket, toolName)
    ? bucket[toolName]
    : { calls: 0, failures: 0, totalDurationMs: 0, maxDurationMs: 0 };
  rec.timedCalls = (rec.timedCalls ?? rec.calls) + Number(durationMs !== null);
  rec.calls += 1;
  if (failed) rec.failures += 1;
  rec.totalDurationMs += durationMs ?? 0;
  rec.maxDurationMs = Math.max(rec.maxDurationMs, durationMs ?? 0);
  Object.defineProperty(bucket, toolName, { value: rec, writable: true, enumerable: true, configurable: true });
}

function inlineStatus(
  appDataDir: string, convId: string, settings: ReturnType<typeof loadSettings>,
  tr: TranscriptData, turnStart?: number,
) {
  const metrics = getInlineMetrics(appDataDir, convId, settings, tr, turnStart);
  if (!metrics) return;
  const selected = new Set(settings.inlineStatusMetrics);
  const isIcon = settings.inlineStatusStyle === 'icon';
  const parts: string[] = [];

  if (selected.has('tps') && metrics.tps !== null) {
    parts.push(isIcon ? `🚀 速度 ${metrics.tps} t/s` : `速度 ${metrics.tps} t/s`);
  }
  if (selected.has('ttft') && metrics.ttftMs !== null) {
    const s = (metrics.ttftMs / 1000).toFixed(2);
    parts.push(isIcon ? `⏳ 首字 ${s}s` : `首字 ${s}s`);
  }
  if (selected.has('cache') && metrics.cacheHitRate !== null) {
    parts.push(isIcon ? `📦 缓存 ${metrics.cacheHitRate}%` : `缓存 ${metrics.cacheHitRate}%`);
  }
  if (selected.has('context')) {
    parts.push(`${isIcon ? '📊 ' : ''}上下文 ${metrics.estimated ? '≈' : ''}${metrics.usedPct}%`);
  }
  if (selected.has('turnTokens') && metrics.total > 0) {
    parts.push(
      isIcon
        ? `🪙 用量 ${formatCompactTokens(metrics.total)}`
        : `用量 ${formatCompactTokens(metrics.total)}`,
    );
  }
  if (!parts.length) return;
  return '**`TRACE`** `' + parts.join(' · ') + '`';
}

function resumePending(state: ConversationHookState) {
  const pending = Object.values(state.pendingTools).sort((a, b) => b.startedAtMs - a.startedAtMs)[0];
  state.phase = pending ? 'tool' : state.pendingInvocationStartMs !== undefined ? 'model' : 'idle';
  state.activeTool = pending?.name;
  state.startedAtMs = pending?.startedAtMs ?? state.pendingInvocationStartMs;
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
  const tr = event === 'PostInvocation' ? readHookTranscript(appDataDir, convId) : null;
  const last = tr?.plannerSteps.at(-1);
  const current = last && last.stepIndex >= (payload.initialNumSteps ?? 0) ? last : undefined;
  let markdown: string | undefined;
  if (current && tr?.finalReply && settings.inlineStatusEnabled) {
    const start = loadHookStore(dataDir).conversations[convId]?.turnStartStep;
    markdown = inlineStatus(appDataDir, convId, settings, tr, start);
  }
  return updateHookStore(dataDir, (store) =>
    applyEvent(store, convId, payload, nowMs, settings, current?.identity, markdown));
}

function applyEvent(
  store: HookStoreData, convId: string, payload: HookPayload, nowMs: number,
  settings: ReturnType<typeof loadSettings>, invocationId?: string, markdown?: string,
) {
  const event = payload.hookEventName;
  const state = store.conversations[convId] || createEmptyConversationState(nowMs);
  store.conversations[convId] = state;
  store.lastConversationId = convId;
  state.lastUpdatedMs = nowMs;
  if (payload.modelName) state.modelName = payload.modelName;

  let output: Record<string, unknown> = {};

  if (event === 'SessionStart') {
    state.phase = 'idle';
    state.invocationCount = 0;
    state.turnStartStep = undefined;
    state.pendingTools = {};
    state.pendingInvocationStartMs = undefined;
    resumePending(state);
  } else if (event === 'PreInvocation') {
    if (payload.invocationNum === 0) state.turnStartStep = payload.initialNumSteps;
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
    if (state.pendingInvocationStartMs !== undefined) {
      state.lastInvocationDurationMs = Math.max(0, nowMs - state.pendingInvocationStartMs);
      state.lastInvocationId = invocationId;
      state.pendingInvocationStartMs = undefined;
    }
    resumePending(state);
    const inlineId = payload.initialNumSteps === undefined && payload.invocationNum === undefined
      ? invocationId + ':' + settings.inlineStatusStyle : invocationId;
    if (markdown && inlineId && inlineId !== state.lastInlineId) {
      state.lastInlineId = inlineId;
      output = {
        injectSteps: [{ systemMessage: { systemMessage: '', metadata: { user_markdown: markdown } } }],
      };
    }
  } else if (event === 'PreToolUse') {
    const toolName = String(payload.toolCall?.name || 'unknown');
    const callId = String(payload.toolCall?.id || `${toolName}-${nowMs}`);
    state.phase = 'tool';
    state.activeTool = toolName;
    state.startedAtMs = nowMs;
    Object.defineProperty(state.pendingTools, callId, {
      value: { name: toolName, startedAtMs: nowMs }, enumerable: true, configurable: true,
    });
  } else if (event === 'PostToolUse') {
    const toolName = String(payload.toolCall?.name || 'unknown');
    let callId = String(payload.toolCall?.id || '');
    if (!callId) {
      const matched = Object.entries(state.pendingTools)
        .filter(([, entry]) => entry.name === toolName)
        .sort((a, b) => b[1].startedAtMs - a[1].startedAtMs)[0];
      if (matched) callId = matched[0];
    }
    const pending = callId && Object.hasOwn(state.pendingTools, callId) ? state.pendingTools[callId] : undefined;
    if (callId) delete state.pendingTools[callId];

    resumePending(state);
    const durationMs = pending ? Math.max(0, nowMs - pending.startedAtMs) : null;
    const errorText = typeof payload.error === 'string' ? payload.error.trim() : '';
    const failed = errorText.length > 0;

    recordToolMetric(state.tools, toolName, durationMs, failed);
    recordToolMetric(store.globalTools, toolName, durationMs, failed);
    const day = getRangeStartMs('day', nowMs);
    const today = store.dailyTools[day] ??= {};
    recordToolMetric(today, toolName, durationMs, failed);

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
    state.pendingInvocationStartMs = undefined;
    state.turnStartStep = undefined;
    state.pendingTools = {};
  }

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
