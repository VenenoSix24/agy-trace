import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type {
  ContextCategory,
  ModelUsageRow,
  NodeEvent,
  OverviewSummary,
  SessionSnapshot,
  SessionSummaryItem,
  TimeRange,
  TokenBreakdown,
  ToolStat,
  TraceSettings,
  TurnStat,
} from '../shared/types.js';
import { compressionStats, latencyChanges } from './insights.js';
import { DEFAULT_SETTINGS } from '../shared/types.js';
import { formatCompactTokens } from '../shared/format.js';
import { readConversationDb, type DecodedGeneration } from './db-reader.js';
import { getTranscriptPath, readTranscript, type TranscriptData, type TranscriptPlannerStep } from './transcript-reader.js';
import { safeDatabasePath, validConversationId } from './local-data.js';
import { loadHookStore, loadSettings, type HookStoreData, type ToolRecord } from './state-store.js';
import type { ConversationMeta } from './conversation-titles.js';

// 聚合单会话实时快照与跨会话用量总览

export function inferContextMaxTokens(modelName: string): number {
  const lower = modelName.toLowerCase();
  if (lower.includes('claude')) return 200_000;
  if (lower.includes('gpt')) return 128_000;
  return 1_000_000;
}

export function computeCacheHitRate(inputTokens: number, cacheReadTokens: number): number | null {
  const totalInput = inputTokens + cacheReadTokens;
  if (totalInput <= 0) return null;
  return Number(((cacheReadTokens / totalInput) * 100).toFixed(1));
}

export function computeTps(outputTokens: number, streamingMs: number | null): number | null {
  // 过滤极短缓冲或服务端整块下发导致的异常离群值
  if (!outputTokens || outputTokens < 30 || !streamingMs || streamingMs < 500) return null;
  const tps = (outputTokens * 1000) / streamingMs;
  if (tps > 600) return null;
  return Number(tps.toFixed(1));
}

function toToolStats(records: Record<string, ToolRecord>, fallbackCounts?: Map<string, number>): ToolStat[] {
  const merged = new Map<string, ToolStat>();
  for (const [name, rec] of Object.entries(records)) {
    if (rec.calls <= 0) continue;
    const timedCalls = rec.timedCalls ?? rec.calls;
    merged.set(name, {
      name,
      calls: rec.calls,
      failures: rec.failures,
      timedCalls,
      totalDurationMs: rec.totalDurationMs,
      countOnly: false,
      avgDurationMs: timedCalls ? Math.round(rec.totalDurationMs / timedCalls) : 0,
      maxDurationMs: Math.round(rec.maxDurationMs),
    });
  }
  if (fallbackCounts) {
    for (const [name, calls] of fallbackCounts.entries()) {
      if (!merged.has(name) && calls > 0) {
        merged.set(name, {
          name, calls, failures: 0, timedCalls: 0, totalDurationMs: 0,
          avgDurationMs: 0, maxDurationMs: 0, countOnly: true,
        });
      }
    }
  }
  return Array.from(merged.values()).sort(
    (a, b) => b.avgDurationMs - a.avgDurationMs || b.calls - a.calls,
  );
}

interface DiscoveredSession {
  id: string;
  updatedAtMs: number;
  revision: string;
}

function inspectSession(root: string, id: string, advanced: boolean, hasLog = true): DiscoveredSession | null {
  const db = advanced ? safeDatabasePath(root, id) : null;
  const log = hasLog ? getTranscriptPath(root, id) : null;
  const files = [db, db && db + '-wal', log];
  let updatedAtMs = 0;
  const revision = files.map((file) => {
    if (!file) return '';
    try {
      const st = lstatSync(file, { throwIfNoEntry: false });
      if (!st?.isFile()) return '';
      updatedAtMs = Math.max(updatedAtMs, st.mtimeMs);
      return [st.dev, st.ino, st.ctimeMs, st.mtimeMs, st.size].join(':');
    } catch {
      return '';
    }
  }).join('|');
  return revision === '||' ? null : { id, updatedAtMs, revision };
}

export function discoverSessions(appDataDir: string, limit = 60, advancedMetrics = true): DiscoveredSession[] {
  const databases = new Set<string>();

  function listFiles(name: string) {
    const dir = join(appDataDir, name);
    try {
      return lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() ? readdirSync(dir) : [];
    } catch {
      return [];
    }
  }

  if (advancedMetrics) {
    for (const name of listFiles('conversations')) {
      if (name.endsWith('.db')) databases.add(name.slice(0, -3));
    }
  }
  const logs = new Set(listFiles('brain'));
  const found = new Set([...databases, ...logs]);

  return Array.from(found, (id) => inspectSession(appDataDir, id, databases.has(id), logs.has(id)))
    .filter((item): item is DiscoveredSession => item !== null)
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .slice(0, limit);
}

export function detectNodeEvents(turns: TurnStat[]): NodeEvent[] {
  const events: NodeEvent[] = [];
  for (let i = 1; i < turns.length; i++) {
    const prev = turns[i - 1];
    const curr = turns[i];
    const prevPrompt = prev.inputTokens + prev.cacheReadTokens;
    const currPrompt = curr.inputTokens + curr.cacheReadTokens;

    const sameModel = curr.model !== 'Unknown' && !!curr.model && curr.model === prev.model;
    if (sameModel && prevPrompt >= 20_000 && currPrompt > 0 && currPrompt < prevPrompt * 0.65) {
      events.push({
        type: 'compaction',
        turn: curr.turnIndex,
        timestampMs: curr.timestampMs,
        summary: `第 ${curr.turnIndex} 步 · 疑似上下文压缩`,
        detail: `${formatCompactTokens(prevPrompt)} → ${formatCompactTokens(currPrompt)}`,
      });
      continue;
    }

    // 仅在同模型、非极小辅助请求且 5 分钟内短间隔下判定异常掉缓存
    const gapMs = Math.abs(curr.timestampMs - prev.timestampMs);
    const withinTtl = gapMs <= 5 * 60 * 1000;
    if (
      sameModel &&
      withinTtl &&
      currPrompt >= 5_000 &&
      prev.cacheHitRate !== null &&
      curr.cacheHitRate !== null &&
      prev.cacheHitRate >= 60 &&
      prev.cacheHitRate - curr.cacheHitRate >= 35
    ) {
      events.push({
        type: 'cache_drop',
        turn: curr.turnIndex,
        timestampMs: curr.timestampMs,
        summary: `第 ${curr.turnIndex} 步 · 缓存命中骤降`,
        detail: `${prev.cacheHitRate.toFixed(0)}% → ${curr.cacheHitRate.toFixed(0)}%`,
      });
    }
  }
  return events.reverse().slice(0, 12);
}

function buildTurnsFromDb(gens: DecodedGeneration[], fallbackTimeMs: number): TurnStat[] {
  return gens
    .filter((g) => g.inputTokens > 0 || g.cacheReadTokens > 0 || g.outputTokens > 0)
    .map((g, i) => {
      const durationMs =
        g.ttftMs !== null && g.streamingMs !== null
          ? Math.round(g.ttftMs + g.streamingMs)
          : g.streamingMs !== null
            ? Math.round(g.streamingMs)
            : null;
      const splitValid = g.thinkingTokens + g.responseTokens <= g.outputTokens;
      const thinking = splitValid ? g.thinkingTokens : 0;
      const response = splitValid ? g.responseTokens : 0;
      return {
        turnIndex: i + 1,
        model: g.modelName || 'Unknown',
        timestampMs: g.timestampMs || fallbackTimeMs,
        recordedAtMs: g.timestampMs || undefined,
        inputTokens: g.inputTokens,
        cacheReadTokens: g.cacheReadTokens,
        outputTokens: g.outputTokens,
        thinkingTokens: thinking,
        responseTokens: response,
        cacheHitRate: computeCacheHitRate(g.inputTokens, g.cacheReadTokens),
        ttftMs: g.ttftMs !== null ? Math.round(g.ttftMs) : null,
        streamingMs: g.streamingMs !== null ? Math.round(g.streamingMs) : null,
        durationMs,
        tps: computeTps(g.outputTokens, g.streamingMs),
      };
    });
}

function buildTurnsFromTranscript(tr: TranscriptData): TurnStat[] {
  return tr.plannerSteps.map((s, i) => ({
    turnIndex: i + 1,
    model: s.model || 'Unknown',
    timestampMs: s.createdAtMs,
    inputTokens: s.inputTokens,
    cacheReadTokens: s.cacheReadTokens,
    outputTokens: s.outputTokens,
    thinkingTokens: 0,
    responseTokens: 0,
    cacheHitRate: computeCacheHitRate(s.inputTokens, s.cacheReadTokens),
    ttftMs: null,
    streamingMs: null,
    durationMs: null,
    tps: null,
  }));
}

function loadSessionTurns(
  appDataDir: string,
  conversationId: string,
  fallbackUpdatedMs: number,
  settings: TraceSettings,
  transcript = conversationId ? readTranscript(appDataDir, conversationId) : null,
) {
  const db = settings.advancedMetrics && conversationId
    ? readConversationDb(appDataDir, conversationId)
    : null;
  const gens = (db?.generations || []).filter((g) =>
    [g.inputTokens, g.outputTokens, g.cacheReadTokens].every((n) => Number.isSafeInteger(n) && n >= 0)
    && (g.inputTokens || g.outputTokens || g.cacheReadTokens));
  const steps = transcript?.plannerSteps ?? [];
  const logged = transcript ? buildTurnsFromTranscript(transcript) : [];
  const turns = buildTurnsFromDb(gens, fallbackUpdatedMs);
  const byStep = new Map<number, TurnStat[]>();
  const stepMap = new Map(steps.map((s) => [s.stepIndex, s]));
  let lastIndex = -1;
  let indexedTail = false;
  for (const [i, gen] of gens.entries()) {
    const turn = turns[i];
    const indices = [...gen.stepIndices];
    const log = steps[i];
    if (!indices.some((index) => stepMap.has(index)) && log && log.inputTokens === turn.inputTokens &&
        log.cacheReadTokens === turn.cacheReadTokens && log.outputTokens === turn.outputTokens) {
      indices.push(log.stepIndex);
    }
    for (const index of indices) {
      const step = stepMap.get(index);
      if (step) {
        if (i === gens.length - 1) indexedTail = true;
        if (!gen.timestampMs) turn.timestampMs = step.createdAtMs;
        if (!gen.modelName && step.model) turn.model = step.model;
      }
      const group = byStep.get(index) ?? [];
      group.push(turn);
      byStep.set(index, group);
      lastIndex = Math.max(index, lastIndex);
    }
  }

  const lastDb = gens.at(-1);
  for (const [i, step] of steps.entries()) {
    if (!lastDb || (indexedTail && step.stepIndex > lastIndex)) {
      const turn = logged[i];
      turn.turnIndex = turns.length + 1;
      turns.push(turn);
      byStep.set(step.stepIndex, [turn]);
    }
  }
  const dataSource: SessionSnapshot['dataSource'] = lastDb
    ? turns.length > gens.length ? 'mixed' : 'db'
    : turns.length ? 'transcript' : 'empty';
  const last = turns.at(-1);
  const checkpoint = transcript?.checkpoints.at(-1);
  const compacted = checkpoint && checkpoint.stepIndex > Math.max(lastIndex, steps.at(-1)?.stepIndex ?? -1)
    && (!lastDb || indexedTail);
  const context = dataSource === 'db' ? lastDb?.context : null;
  let contextUsed = context?.usedTokens ?? (last ? last.inputTokens + last.cacheReadTokens : 0);
  let contextCategories = context?.categories ?? [];
  if (compacted) {
    const previous = [...gens].reverse().find((g) => g.context?.categories.length)?.context;
    contextCategories = (previous?.categories ?? []).filter((c) => !/chat\s*messages/i.test(c.label));
    if (checkpoint.outputTokens > 0) {
      contextCategories.push({ label: 'Compaction Summary', tokens: checkpoint.outputTokens });
    }
    contextUsed = contextCategories.reduce((sum, c) => sum + c.tokens, 0);
  }
  const knownMax = context?.maxTokens ?? (last && last.model !== 'Unknown'
    ? [...gens].reverse().find((g) => g.context && g.modelName === last.model)?.context?.maxTokens : undefined);
  const contextMax = knownMax ?? inferContextMaxTokens(last?.model || '');
  return {
    dataSource, turns, transcript, contextUsed, contextMax, contextCategories, gens,
    estimated: !context || Boolean(compacted), byStep, logged,
  };
}

function recentCalls({ turns, transcript, byStep }: ReturnType<typeof loadSessionTurns>): TurnStat[] {
  const calls = turns.slice(-20).reverse();
  if (!transcript || !calls.length) return calls;
  const recent = new Set(calls);
  const matches = new Map<TurnStat, TranscriptPlannerStep | null>();
  for (const step of transcript.plannerSteps) {
    const rows = byStep.get(step.stepIndex);
    if (!rows) continue;
    for (const row of rows) {
      if (!recent.has(row)) continue;
      matches.set(row, matches.has(row) || rows.length > 1 ? null : step);
    }
  }
  return calls.map(call => {
    const step = matches.get(call);
    if (!step) return call;
    return {
      ...call,
      userTurn: step.userTurn,
      recordedAtMs: call.recordedAtMs ?? step.recordedAtMs,
      toolRequests: step.toolNames.length,
    };
  });
}

export function getInlineMetrics(
  appDataDir: string, conversationId: string, settings: TraceSettings,
  transcript: TranscriptData, turnStartStep?: number,
) {
  const loaded = loadSessionTurns(appDataDir, conversationId, transcript.lastUpdatedMs, settings, transcript);
  const current = new Set<TurnStat>();
  for (let i = transcript.turnStart; i < transcript.plannerSteps.length; i++) {
    const step = transcript.plannerSteps[i];
    if (turnStartStep !== undefined && step.stepIndex < turnStartStep) continue;
    const rows = loaded.byStep.get(step.stepIndex) ?? [loaded.logged[i]];
    for (const row of rows) current.add(row);
  }
  const turns = Array.from(current);
  const latest = turns.at(-1);
  if (!latest) return null;
  const matched = latest === loaded.turns.at(-1);
  const used = matched ? loaded.contextUsed : latest.inputTokens + latest.cacheReadTokens;
  const max = matched ? loaded.contextMax : inferContextMaxTokens(latest.model);
  const tokens = aggregateTokens(turns);
  return {
    total: tokens.total,
    cacheHitRate: tokens.cacheHitRate,
    tps: aggregateSpeed(turns).avgTps,
    ttftMs: turns[0].ttftMs,
    usedPct: Number(Math.min(100, used * 100 / max).toFixed(1)),
    estimated: !matched || loaded.estimated,
  };
}

function aggregateTokens(turns: TurnStat[]): TokenBreakdown {
  let freshInput = 0;
  let cacheRead = 0;
  let totalOutput = 0;
  let thinking = 0;
  let response = 0;
  let hasThinkingSplit = false;

  for (const t of turns) {
    freshInput += t.inputTokens;
    cacheRead += t.cacheReadTokens;
    totalOutput += t.outputTokens;
    thinking += t.thinkingTokens;
    response += t.responseTokens;
    if (t.thinkingTokens > 0 || t.responseTokens > 0) {
      hasThinkingSplit = true;
    }
  }

  const totalInput = freshInput + cacheRead;
  return {
    total: totalInput + totalOutput,
    totalInput,
    freshInput,
    cacheRead,
    cacheHitRate: computeCacheHitRate(freshInput, cacheRead),
    totalOutput,
    thinking,
    response,
    unclassified: totalOutput - response - thinking,
    hasThinkingSplit,
  };
}

function aggregateSpeed(turns: TurnStat[]) {
  let timedOut = 0;
  let timedStreamMs = 0;
  let sustainedPeakTps: number | null = null;
  let fallbackPeakTps: number | null = null;
  let ttftSum = 0;
  let ttftCount = 0;
  let totalModelTimeMs = 0;

  for (const t of turns) {
    if (t.tps !== null && t.streamingMs && t.outputTokens > 0) {
      timedOut += t.outputTokens;
      timedStreamMs += t.streamingMs;
      if (fallbackPeakTps === null || t.tps > fallbackPeakTps) fallbackPeakTps = t.tps;
      // 峰值 TPS 仅取持续流式输出（>=1s 且 >=80 tok），避免短缓冲突刺失真
      if (t.streamingMs >= 1000 && t.outputTokens >= 80) {
        if (sustainedPeakTps === null || t.tps > sustainedPeakTps) sustainedPeakTps = t.tps;
      }
    }
    if (t.ttftMs !== null && t.ttftMs > 0) {
      ttftSum += t.ttftMs;
      ttftCount += 1;
    }
    if (t.durationMs !== null) {
      totalModelTimeMs += t.durationMs;
    }
  }

  return {
    latestTps: turns.at(-1)?.tps ?? null,
    avgTps: timedStreamMs > 0 ? Number(((timedOut * 1000) / timedStreamMs).toFixed(1)) : null,
    peakTps: sustainedPeakTps ?? fallbackPeakTps,
    latestTtftMs: turns.at(-1)?.ttftMs ?? null,
    avgTtftMs: ttftCount > 0 ? Math.round(ttftSum / ttftCount) : null,
    totalModelTimeMs,
  };
}

function resolveSessionTitle(
  id: string,
  metaMap?: Map<string, ConversationMeta>,
  transcript?: TranscriptData | null,
): string {
  const fromApi = metaMap?.get(id)?.title;
  if (fromApi) return fromApi;
  if (transcript?.firstUserPrompt) return transcript.firstUserPrompt;
  return id ? `会话 ${id.slice(0, 8)}` : '未检测到会话';
}

/** 按真实最后发言/生成时间排序会话，避免被后台 SQLite WAL 刷新污染 */
function getRealSessionTimestamp(
  appDataDir: string,
  id: string,
  fallbackMtimeMs: number,
  settings: TraceSettings,
  hookUpdatedMs?: number,
): number {
  const loaded = loadSessionTurns(appDataDir, id, fallbackMtimeMs, settings);
  const lastTurnTs = loaded.turns[loaded.turns.length - 1]?.timestampMs || 0;
  return Math.max(lastTurnTs, hookUpdatedMs || 0);
}

export function buildAvailableSessions(
  appDataDir: string,
  discovered: DiscoveredSession[],
  metaMap?: Map<string, ConversationMeta>,
  hookConversations?: Record<string, { lastUpdatedMs?: number }>,
  settings: TraceSettings = DEFAULT_SETTINGS,
): SessionSummaryItem[] {
  return discovered
    .slice(0, 18)
    .map((item) => {
      const loaded = loadSessionTurns(appDataDir, item.id, item.updatedAtMs, settings);
      const totalTokens = loaded.turns.reduce(
        (sum, t) => sum + t.inputTokens + t.cacheReadTokens + t.outputTokens,
        0,
      );
      const model = loaded.turns[loaded.turns.length - 1]?.model || 'Unknown';
      const lastTurnTs = loaded.turns[loaded.turns.length - 1]?.timestampMs || 0;
      const hookTs = hookConversations?.[item.id]?.lastUpdatedMs || 0;
      const realTs = Math.max(lastTurnTs, hookTs) || item.updatedAtMs;
      return {
        id: item.id,
        title: settings.hideTitles
          ? resolveSessionTitle(item.id)
          : resolveSessionTitle(item.id, metaMap, loaded.transcript),
        updatedAtMs: realTs,
        model,
        totalTokens,
        isRunning: Boolean(metaMap?.get(item.id)?.isRunning),
      };
    })
    .sort((a, b) => Number(b.isRunning) - Number(a.isRunning) || b.updatedAtMs - a.updatedAtMs)
    .slice(0, 15);
}

/** 仅按需列出近期对话（供下拉框展开时懒加载，避免拖慢首屏） */
export function listAvailableSessions(
  appDataDir: string,
  dataDir: string,
  metaMap?: Map<string, ConversationMeta>,
): SessionSummaryItem[] {
  const settings = loadSettings(dataDir);
  const discovered = discoverSessions(appDataDir, 20, settings.advancedMetrics);
  const hookStore = loadHookStore(dataDir);
  return buildAvailableSessions(appDataDir, discovered, metaMap, hookStore.conversations, settings);
}

/** 获取指定会话（或最新活跃会话）的实时状态快照 */
export function buildSessionSnapshot(
  appDataDir: string,
  dataDir: string,
  settings: TraceSettings,
  requestedConversationId?: string,
  includeSessionList = true,
  metaMap?: Map<string, ConversationMeta>,
): SessionSnapshot {
  const hookStore = loadHookStore(dataDir);
  let targetId =
    requestedConversationId && validConversationId(requestedConversationId)
      ? requestedConversationId
      : '';
  const discovered = targetId && !includeSessionList
    ? [inspectSession(appDataDir, targetId, settings.advancedMetrics)].filter((s): s is DiscoveredSession => !!s)
    : discoverSessions(appDataDir, includeSessionList ? 20 : 8, settings.advancedMetrics);
  if (!targetId) {
    // 优先级：1) 正在运行的对话 2) Hook 最近真实触发的对话 3) 真实最后发言时间最新的对话
    const runningId = metaMap
      ? discovered.find((d) => metaMap.get(d.id)?.isRunning)?.id
      : undefined;
    if (runningId) {
      targetId = runningId;
    } else if (
      hookStore.lastConversationId &&
      validConversationId(hookStore.lastConversationId) &&
      discovered.some((d) => d.id === hookStore.lastConversationId)
    ) {
      targetId = hookStore.lastConversationId;
    } else if (discovered.length > 0) {
      let bestId = discovered[0].id;
      let bestTs = -1;
      for (const d of discovered.slice(0, 6)) {
        const ts = getRealSessionTimestamp(
          appDataDir,
          d.id,
          d.updatedAtMs,
          settings,
          hookStore.conversations[d.id]?.lastUpdatedMs,
        );
        if (ts > bestTs) {
          bestTs = ts;
          bestId = d.id;
        }
      }
      targetId = bestId;
    } else {
      targetId = hookStore.lastConversationId || '';
    }
  }

  const hookState = targetId ? hookStore.conversations[targetId] : undefined;
  const fallbackUpdatedMs =
    discovered.find((d) => d.id === targetId)?.updatedAtMs || hookState?.lastUpdatedMs || Date.now();

  const loaded = loadSessionTurns(appDataDir, targetId, fallbackUpdatedMs, settings);
  const { turns, transcript } = loaded;
  const latestTurn = turns[turns.length - 1];
  const lastPlanner = transcript?.plannerSteps.at(-1);
  const measuredDuration = lastPlanner && hookState?.lastInvocationId === lastPlanner.identity &&
    latestTurn === loaded.byStep.get(lastPlanner.stepIndex)?.at(-1) ? hookState.lastInvocationDurationMs : null;
  const model = latestTurn?.model || hookState?.modelName || '未检测到会话';

  const usedPct =
    loaded.contextMax > 0
      ? Number(Math.min(100, (loaded.contextUsed / loaded.contextMax) * 100).toFixed(1))
      : 0;
  const level: SessionSnapshot['context']['level'] =
    usedPct >= settings.contextDangerPct
      ? 'danger'
      : usedPct >= settings.contextWarnPct
        ? 'warn'
        : 'normal';

  const speed = aggregateSpeed(turns);
  const events = detectNodeEvents(turns);
  const recent = recentCalls(loaded);
  const checkpoint = transcript?.checkpoints.at(-1);
  if (transcript && checkpoint) {
    const nextStep = transcript.plannerSteps.find((step) => step.stepIndex > checkpoint.stepIndex);
    const nextTurn = nextStep && loaded.byStep.get(nextStep.stepIndex)?.[0];
    const next = nextTurn ? nextTurn.turnIndex - 1 : turns.findIndex((turn) => turn.timestampMs > checkpoint.createdAtMs);
    const index = next < 0 ? turns.length : next;
    const inferred = events.find((event) => event.type === 'compaction' && event.turn === index + 1);
    if (inferred) inferred.summary = '上下文已压缩';
    else events.push({
      type: 'compaction', turn: index, timestampMs: checkpoint.createdAtMs,
      summary: '上下文已压缩', detail: '摘要 ' + formatCompactTokens(checkpoint.outputTokens) + ' Token',
    });
    events.sort((a, b) => b.timestampMs - a.timestampMs);
  }
  const loopAlert =
    hookState && hookState.loop.count >= settings.loopBreakerThreshold
      ? {
          active: true,
          toolName: hookState.loop.toolName,
          count: hookState.loop.count,
          threshold: settings.loopBreakerThreshold,
          lastError: hookState.loop.lastError,
        }
      : null;

  if (loopAlert) {
    events.unshift({
      type: 'loop_alert',
      turn: turns.length,
      timestampMs: hookState?.lastUpdatedMs || Date.now(),
      summary: `连续报错 ${loopAlert.count} 次 · ${loopAlert.toolName}`,
      detail: loopAlert.lastError.slice(0, 80),
    });
  }

  return {
    conversationId: targetId,
    conversationTitle: settings.hideTitles
      ? resolveSessionTitle(targetId)
      : resolveSessionTitle(targetId, metaMap, transcript),
    model,
    dataSource: loaded.dataSource,
    updatedAtMs: fallbackUpdatedMs,
    live: {
      phase:
        hookState?.phase && hookState.phase !== 'idle'
          ? hookState.phase
          : metaMap?.get(targetId)?.isRunning
            ? 'model'
            : 'idle',
      activeTool: hookState?.activeTool,
      startedAtMs: hookState?.startedAtMs,
      invocationCount: hookState?.invocationCount || turns.length,
    },
    context: {
      usedTokens: loaded.contextUsed,
      maxTokens: loaded.contextMax,
      usedPct,
      level,
      estimated: loaded.estimated,
      categories: summarizeCategories(loaded.contextCategories),
    },
    tokens: aggregateTokens(turns),
    speed: {
      ...speed,
      lastTurnDurationMs: latestTurn?.durationMs ?? measuredDuration ?? null,
    },
    turnCount: transcript?.userTurns ?? 0,
    requestCount: turns.length,
    turns: recent,
    compression: compressionStats(transcript?.checkpoints ?? [], loaded.gens),
    performanceChanges: latencyChanges(recent),
    events,
    loopAlert,
    tools: toToolStats(hookState?.tools || {}, transcript?.toolCounts),
    availableSessions: includeSessionList
      ? buildAvailableSessions(appDataDir, discovered, metaMap, hookStore.conversations, settings)
      : [],
  };
}

/** 计算时间筛选起点（本地自然日 / 周一 / 月初） */
export function getRangeStartMs(range: TimeRange, nowMs = Date.now()): number {
  if (range === 'all') return 0;
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  if (range === 'day') return d.getTime();
  if (range === 'week') {
    const day = d.getDay();
    d.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
    return d.getTime();
  }
  d.setDate(1);
  return d.getTime();
}

export function summarizeCategories(categories: ContextCategory[]) {
  const result = [...categories].sort((a, b) => b.tokens - a.tokens);
  if (result.length > 8) {
    const rest = result.splice(8);
    result.push({ label: '其他', tokens: rest.reduce((sum, c) => sum + c.tokens, 0) });
  }
  return result;
}

function toolsInRange(store: HookStoreData, start: number, end: number) {
  const records: Record<string, ToolRecord> = Object.create(null);
  for (const [date, tools] of Object.entries(store.dailyTools)) {
    if (Number(date) < start || Number(date) > end) continue;
    for (const [name, tool] of Object.entries(tools)) {
      const rec = records[name] ??= { calls: 0, failures: 0, totalDurationMs: 0, maxDurationMs: 0 };
      rec.calls += tool.calls;
      rec.timedCalls = (rec.timedCalls ?? 0) + (tool.timedCalls ?? tool.calls);
      rec.failures += tool.failures;
      rec.totalDurationMs += tool.totalDurationMs;
      rec.maxDurationMs = Math.max(rec.maxDurationMs, tool.maxDurationMs);
    }
  }
  return records;
}

const overviewCache = new Map<string, { revision: string; turns: TurnStat[] }>();
let cachedTurns = 0;

function overviewTurns(root: string, session: DiscoveredSession, settings: TraceSettings) {
  const key = join(root, session.id);
  const cached = overviewCache.get(key);
  if (cached?.revision === session.revision) return cached.turns;

  const [db, , log] = session.revision.split('|');
  const transcript = log ? readTranscript(root, session.id, 'reuse') : null;
  const loaded = loadSessionTurns(root, session.id, session.updatedAtMs,
    db ? settings : { ...settings, advancedMetrics: false }, transcript);
  const { turns } = loaded;
  if (cached) {
    cachedTurns -= cached.turns.length;
    overviewCache.delete(key);
  }
  if ((db && loaded.dataSource !== 'db' && loaded.dataSource !== 'mixed') ||
      (log && !loaded.transcript) || !turns.length || turns.length > 50000) return turns;
  while (cachedTurns + turns.length > 50000 || overviewCache.size >= 2048) {
    const [oldest, entry] = overviewCache.entries().next().value!;
    cachedTurns -= entry.turns.length;
    overviewCache.delete(oldest);
  }
  overviewCache.set(key, { revision: session.revision, turns });
  cachedTurns += turns.length;
  return turns;
}

/** 聚合跨会话用量总览（支持 总计 / 今日 / 本周 / 本月） */
export function buildOverviewSummary(
  appDataDir: string,
  dataDir: string,
  range: TimeRange,
  nowMs = Date.now(),
): OverviewSummary {
  const startMs = getRangeStartMs(range, nowMs);
  const settings = loadSettings(dataDir);
  const sessions = discoverSessions(appDataDir, Infinity, settings.advancedMetrics);
  const hookStore = loadHookStore(dataDir);

  let sessionCount = 0;
  const allTurns: TurnStat[] = [];

  for (const s of sessions) {
    if (startMs > 0 && s.updatedAtMs < startMs) continue;
    const turns = overviewTurns(appDataDir, s, settings);
    const filtered = startMs > 0 ? turns.filter((t) => t.timestampMs >= startMs) : turns;
    if (filtered.length > 0) {
      sessionCount += 1;
      for (const turn of filtered) allTurns.push(turn);
    }
  }

  const tokens = aggregateTokens(allTurns);
  const speed = aggregateSpeed(allTurns);
  const byModel = new Map<string, TurnStat[]>();

  for (const t of allTurns) {
    const list = byModel.get(t.model);
    if (list) list.push(t);
    else byModel.set(t.model, [t]);
  }

  const models: ModelUsageRow[] = Array.from(byModel.entries())
    .map(([name, list]) => {
      const mTokens = aggregateTokens(list);
      const mSpeed = aggregateSpeed(list);
      return {
        name,
        totalTokens: mTokens.total,
        sharePct: tokens.total > 0 ? Number(((mTokens.total / tokens.total) * 100).toFixed(1)) : 0,
        requests: list.length,
        avgTps: mSpeed.avgTps,
        cacheHitRate: mTokens.cacheHitRate,
      };
    })
    .sort((a, b) => b.totalTokens - a.totalTokens)
    .slice(0, 10);

  return {
    range,
    sessionCount,
    requestCount: allTurns.length,
    tokens,
    speed: {
      avgTps: speed.avgTps,
      peakTps: speed.peakTps,
      avgTtftMs: speed.avgTtftMs,
    },
    models,
    hasUndatedTools: range !== 'all' && hookStore.hasUndatedTools,
    tools: toToolStats(range === 'all' ? hookStore.globalTools : toolsInRange(hookStore, startMs, nowMs)),
  };
}
