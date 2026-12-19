import { lstatSync, readdirSync, statSync } from 'node:fs';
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
import { DEFAULT_SETTINGS } from '../shared/types.js';
import { formatCompactTokens } from '../shared/format.js';
import { readConversationDb, type DecodedGeneration } from './db-reader.js';
import { getTranscriptPath, readTranscript, type TranscriptData } from './transcript-reader.js';
import { safeDatabasePath, validConversationId } from './local-data.js';
import { loadHookStore, loadSettings, type ToolRecord } from './state-store.js';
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
    merged.set(name, {
      name,
      calls: rec.calls,
      failures: rec.failures,
      avgDurationMs: Math.round(rec.totalDurationMs / rec.calls),
      maxDurationMs: Math.round(rec.maxDurationMs),
    });
  }
  if (fallbackCounts) {
    for (const [name, calls] of fallbackCounts.entries()) {
      if (!merged.has(name) && calls > 0) {
        merged.set(name, { name, calls, failures: 0, avgDurationMs: 0, maxDurationMs: 0 });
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
}

export function discoverSessions(appDataDir: string, limit = 60, advancedMetrics = true): DiscoveredSession[] {
  const found = new Map<string, number>();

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
      if (!name.endsWith('.db')) continue;
      const id = name.slice(0, -3);
      const file = safeDatabasePath(appDataDir, id);
      if (!file) continue;
      try {
        const db = statSync(file);
        const wal = lstatSync(file + '-wal', { throwIfNoEntry: false });
        found.set(id, Math.max(db.mtimeMs, wal?.mtimeMs || 0));
      } catch {
        continue;
      }
    }
  }

  for (const id of listFiles('brain')) {
    const file = getTranscriptPath(appDataDir, id);
    if (!file) continue;
    try {
      found.set(id, Math.max(found.get(id) || 0, statSync(file).mtimeMs));
    } catch {
      continue;
    }
  }

  return Array.from(found.entries())
    .map(([id, updatedAtMs]) => ({ id, updatedAtMs }))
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

    // 上下文显著回落视为压缩节点
    if (prevPrompt >= 20_000 && currPrompt > 0 && currPrompt < prevPrompt * 0.65) {
      events.push({
        type: 'compaction',
        turn: curr.turnIndex,
        timestampMs: curr.timestampMs,
        summary: `第 ${curr.turnIndex} 步 · 上下文已压缩`,
        detail: `${formatCompactTokens(prevPrompt)} → ${formatCompactTokens(currPrompt)}`,
      });
      continue;
    }

    // 仅在同模型、非极小辅助请求且 5 分钟内短间隔下判定异常掉缓存
    const gapMs = Math.abs(curr.timestampMs - prev.timestampMs);
    const sameModel = !prev.model || !curr.model || prev.model === curr.model;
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
      const thinking = g.thinkingTokens;
      const response =
        g.responseTokens > 0
          ? g.responseTokens
          : thinking > 0
            ? Math.max(0, g.outputTokens - thinking)
            : 0;
      return {
        turnIndex: i + 1,
        model: g.modelName || 'Unknown',
        timestampMs: g.timestampMs || fallbackTimeMs,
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

interface LoadedSessionTurns {
  dataSource: SessionSnapshot['dataSource'];
  turns: TurnStat[];
  transcript: TranscriptData | null;
  contextUsed: number;
  contextMax: number;
  contextCategories: ContextCategory[];
}

function loadSessionTurns(
  appDataDir: string,
  conversationId: string,
  fallbackUpdatedMs: number,
  settings: TraceSettings,
): LoadedSessionTurns {
  const db = settings.advancedMetrics && conversationId
    ? readConversationDb(appDataDir, conversationId)
    : null;
  const transcript = conversationId ? readTranscript(appDataDir, conversationId) : null;

  if (db && db.generations.length > 0) {
    const turns = buildTurnsFromDb(db.generations, fallbackUpdatedMs);
    const lastCtxGen = [...db.generations].reverse().find((g) => g.context && g.context.maxTokens > 0);
    const lastGen = db.generations[db.generations.length - 1];
    const lastGenMaxStep = lastGen.stepIndices.length > 0 ? Math.max(...lastGen.stepIndices) : -1;
    const checkpoint = transcript?.lastCheckpoint ?? null;
    const compactedAfterLastGen = Boolean(checkpoint && checkpoint.stepIndex > lastGenMaxStep);

    if (lastCtxGen?.context) {
      if (compactedAfterLastGen && checkpoint) {
        // 刚刚完成 /compact 尚未发起新请求时，用固定系统开销 + 摘要估算当前上下文
        const latestCatsGen = [...db.generations]
          .reverse()
          .find((g) => g.context && g.context.categories.length > 0);
        const fixedCats = (latestCatsGen?.context?.categories ?? []).filter(
          (c) => !/chat\s*messages/i.test(c.label),
        );
        const fixedSum = fixedCats.reduce((acc, c) => acc + c.tokens, 0);
        const summaryTokens = checkpoint.outputTokens;
        const postCompactCategories: ContextCategory[] = [
          ...fixedCats,
          ...(summaryTokens > 0 ? [{ label: 'Compaction Summary', tokens: summaryTokens }] : []),
        ];
        const postCompactUsed = Math.min(
          lastCtxGen.context.maxTokens,
          fixedSum + summaryTokens,
        );
        return {
          dataSource: 'db',
          turns,
          transcript,
          contextUsed: postCompactUsed,
          contextMax: lastCtxGen.context.maxTokens,
          contextCategories: postCompactCategories,
        };
      }

      return {
        dataSource: 'db',
        turns,
        transcript,
        contextUsed: lastCtxGen.context.usedTokens,
        contextMax: lastCtxGen.context.maxTokens,
        contextCategories: lastCtxGen.context.categories,
      };
    }
    const last = turns[turns.length - 1];
    const maxTokens = last ? inferContextMaxTokens(last.model) : 1_000_000;
    return {
      dataSource: 'db',
      turns,
      transcript,
      contextUsed:
        compactedAfterLastGen && checkpoint
          ? checkpoint.outputTokens
          : last
            ? last.inputTokens + last.cacheReadTokens
            : 0,
      contextMax: maxTokens,
      contextCategories: [],
    };
  }

  if (transcript && transcript.plannerSteps.length > 0) {
    const turns = buildTurnsFromTranscript(transcript);
    const last = turns[turns.length - 1];
    const lastPlannerStep = transcript.plannerSteps[transcript.plannerSteps.length - 1];
    const checkpoint = transcript.lastCheckpoint;
    const compactedAfterLast = Boolean(checkpoint && checkpoint.stepIndex > lastPlannerStep.stepIndex);
    return {
      dataSource: 'transcript',
      turns,
      transcript,
      contextUsed:
        compactedAfterLast && checkpoint
          ? checkpoint.outputTokens
          : last.inputTokens + last.cacheReadTokens,
      contextMax: inferContextMaxTokens(last.model),
      contextCategories: [],
    };
  }

  return {
    dataSource: 'empty',
    turns: [],
    transcript,
    contextUsed: 0,
    contextMax: 1_000_000,
    contextCategories: [],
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
    response: hasThinkingSplit ? response : totalOutput,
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
    latestTps: [...turns].reverse().find((t) => t.tps !== null)?.tps ?? null,
    avgTps: timedStreamMs > 0 ? Number(((timedOut * 1000) / timedStreamMs).toFixed(1)) : null,
    peakTps: sustainedPeakTps ?? fallbackPeakTps,
    latestTtftMs: [...turns].reverse().find((t) => t.ttftMs !== null)?.ttftMs ?? null,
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
  const discovered = discoverSessions(appDataDir, includeSessionList ? 20 : 8, settings.advancedMetrics);

  let targetId =
    requestedConversationId && validConversationId(requestedConversationId)
      ? requestedConversationId
      : '';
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
      categories: loaded.contextCategories.slice(0, 8),
    },
    tokens: aggregateTokens(turns),
    speed: {
      ...speed,
      lastTurnDurationMs: latestTurn?.durationMs ?? hookState?.lastInvocationDurationMs ?? null,
    },
    turnCount: transcript?.userTurns || turns.length,
    requestCount: turns.length,
    turns: turns.slice(-20).reverse(),
    events,
    loopAlert,
    tools: toToolStats(hookState?.tools || {}, transcript?.toolCounts).slice(0, 10),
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

/** 聚合跨会话用量总览（支持 总计 / 今日 / 本周 / 本月） */
export function buildOverviewSummary(
  appDataDir: string,
  dataDir: string,
  range: TimeRange,
  nowMs = Date.now(),
): OverviewSummary {
  const startMs = getRangeStartMs(range, nowMs);
  const settings = loadSettings(dataDir);
  const sessions = discoverSessions(appDataDir, 200, settings.advancedMetrics);
  const hookStore = loadHookStore(dataDir);

  let sessionCount = 0;
  const allTurns: TurnStat[] = [];

  for (const s of sessions) {
    if (startMs > 0 && s.updatedAtMs < startMs) continue;
    const loaded = loadSessionTurns(appDataDir, s.id, s.updatedAtMs, settings);
    const filtered =
      startMs > 0 ? loaded.turns.filter((t) => t.timestampMs >= startMs) : loaded.turns;
    if (filtered.length > 0) {
      sessionCount += 1;
      allTurns.push(...filtered);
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
    tools: toToolStats(hookStore.globalTools).slice(0, 10),
  };
}
