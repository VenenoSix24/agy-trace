import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { sanitizeError, validConversationId } from './local-data.js';
import {
  ALL_INLINE_METRICS,
  DEFAULT_SETTINGS,
  type InlineStatusMetric,
  type TraceSettings,
} from '../shared/types.js';

// 插件配置与 Hooks 运行时状态的本地持久化读写

export interface ToolRecord {
  calls: number;
  timedCalls?: number;
  failures: number;
  totalDurationMs: number;
  maxDurationMs: number;
}

export interface ConversationHookState {
  phase: 'idle' | 'model' | 'tool';
  activeTool?: string;
  startedAtMs?: number;
  invocationCount: number;
  modelName?: string;
  lastUpdatedMs: number;
  pendingTools: Record<string, { name: string; startedAtMs: number }>;
  pendingInvocationStartMs?: number;
  turnStartStep?: number;
  lastInlineId?: string;
  lastInvocationId?: string;
  lastInvocationDurationMs?: number;
  tools: Record<string, ToolRecord>;
  loop: {
    lastSignature: string;
    toolName: string;
    count: number;
    lastError: string;
    hintInjectedForSig: string;
  };
}

export interface HookStoreData {
  lastConversationId: string;
  conversations: Record<string, ConversationHookState>;
  globalTools: Record<string, ToolRecord>;
  hasUndatedTools: boolean;
  dailyTools: Record<string, Record<string, ToolRecord>>;
}

const MAX_STORED_CONVERSATIONS = 40;

export function resolveAppDataDir(): string {
  return process.env.ANTIGRAVITY_APP_DATA_DIR || join(homedir(), '.gemini', 'antigravity');
}

export function resolvePluginDataDir(cliDataDir?: string): string {
  const candidates = [cliDataDir, process.env.PLUGIN_DATA, process.env.AGY_TRACE_DATA_DIR];
  for (const c of candidates) {
    if (c && c.trim() && !c.includes('${')) {
      return resolve(c.trim());
    }
  }
  return join(resolveAppDataDir(), 'plugin_data', 'agy-trace');
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!existsSync(filePath)) return fallback;
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath: string, value: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value) + '\n', { mode: 0o600, flag: 'wx' });
  renameSync(tmp, filePath);
}

export function clampSettings(raw: Partial<TraceSettings>): TraceSettings {
  const threshold = Number(raw.loopBreakerThreshold);
  const warnPct = Number(raw.contextWarnPct);
  const dangerPct = Number(raw.contextDangerPct);
  const refreshMs = Number(raw.refreshIntervalMs);

  const safeWarn = Number.isFinite(warnPct)
    ? Math.max(40, Math.min(90, Math.round(warnPct)))
    : DEFAULT_SETTINGS.contextWarnPct;
  const safeDanger = Number.isFinite(dangerPct)
    ? Math.max(safeWarn + 5, Math.min(98, Math.round(dangerPct)))
    : Math.max(safeWarn + 5, DEFAULT_SETTINGS.contextDangerPct);

  const rawStyle = raw.inlineStatusStyle;
  const validMetricSet = new Set<string>(ALL_INLINE_METRICS);
  const rawMetrics = Array.isArray(raw.inlineStatusMetrics)
    ? raw.inlineStatusMetrics.filter((m): m is InlineStatusMetric =>
        typeof m === 'string' && validMetricSet.has(m),
      )
    : null;

  return {
    advancedMetrics: raw.advancedMetrics !== false,
    hideTitles: raw.hideTitles === true,
    compactLayout: raw.compactLayout === true,
    inlineStatusEnabled:
      typeof raw.inlineStatusEnabled === 'boolean'
        ? raw.inlineStatusEnabled
        : DEFAULT_SETTINGS.inlineStatusEnabled,
    inlineStatusStyle:
      rawStyle === 'text' || rawStyle === 'icon'
        ? rawStyle
        : DEFAULT_SETTINGS.inlineStatusStyle,
    inlineStatusMetrics:
      rawMetrics && rawMetrics.length > 0 ? rawMetrics : DEFAULT_SETTINGS.inlineStatusMetrics,
    loopBreakerThreshold:
      Number.isInteger(threshold) && threshold >= 3 && threshold <= 10
        ? threshold
        : DEFAULT_SETTINGS.loopBreakerThreshold,
    loopBreakerInjectHint:
      typeof raw.loopBreakerInjectHint === 'boolean'
        ? raw.loopBreakerInjectHint
        : DEFAULT_SETTINGS.loopBreakerInjectHint,
    contextWarnPct: safeWarn,
    contextDangerPct: safeDanger,
    refreshIntervalMs:
      Number.isFinite(refreshMs) && refreshMs >= 1000 && refreshMs <= 15000
        ? Math.round(refreshMs)
        : DEFAULT_SETTINGS.refreshIntervalMs,
    autoCheckUpdate:
      typeof raw.autoCheckUpdate === 'boolean'
        ? raw.autoCheckUpdate
        : DEFAULT_SETTINGS.autoCheckUpdate,
  };
}

export function loadSettings(dataDir: string): TraceSettings {
  const raw = readJsonSafe<Partial<TraceSettings>>(join(dataDir, 'settings.json'), {});
  return clampSettings(raw);
}

function removeAbandonedLock(lock: string) {
  if (!lstatSync(lock, { throwIfNoEntry: false })?.isDirectory()) return;
  const [owner] = readdirSync(lock);
  if (owner) {
    if (!/^\d+-[a-zA-Z0-9]+$/.test(owner)) return;
    try {
      process.kill(Number(owner.split('-')[0]), 0);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') return;
    }
    rmdirSync(join(lock, owner));
  }
  rmdirSync(lock);
}

function withDataLock<T>(dataDir: string, name: string, work: () => T): T {
  mkdirSync(dataDir, { recursive: true });
  const lock = join(dataDir, name + '.lock');
  const candidate = mkdtempSync(lock + '-');
  const owner = process.pid + '-' + candidate.slice(-6);
  mkdirSync(join(candidate, owner));
  const deadline = performance.now() + 2500;
  const wait = new Int32Array(new SharedArrayBuffer(4));
  let held = false;
  try {
    while (!held) {
      try {
        renameSync(candidate, lock);
        held = true;
      } catch (error) {
        if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code || '')
            || performance.now() > deadline) throw error;
        try { removeAbandonedLock(lock); } catch {}
        Atomics.wait(wait, 0, 0, 8);
      }
    }
    return work();
  } finally {
    const dir = held ? lock : candidate;
    rmdirSync(join(dir, owner));
    try { rmdirSync(dir); } catch {}
  }
}

export function updateHookStore<T>(dataDir: string, update: (store: HookStoreData) => T): T {
  return withDataLock(dataDir, 'hook-state', () => {
    const store = loadHookStore(dataDir);
    const result = update(store);
    saveHookStore(dataDir, store);
    return result;
  });
}

export function saveSettings(dataDir: string, patch: Partial<TraceSettings>): TraceSettings {
  return withDataLock(dataDir, 'settings', () => {
    const merged = clampSettings({ ...loadSettings(dataDir), ...patch });
    writeJsonAtomic(join(dataDir, 'settings.json'), merged);
    return merged;
  });
}

export function createEmptyConversationState(nowMs: number): ConversationHookState {
  return {
    phase: 'idle',
    invocationCount: 0,
    lastUpdatedMs: nowMs,
    pendingTools: {},
    tools: {},
    loop: {
      lastSignature: '',
      toolName: '',
      count: 0,
      lastError: '',
      hintInjectedForSig: '',
    },
  };
}

export function loadHookStore(dataDir: string): HookStoreData {
  const raw = readJsonSafe<Partial<HookStoreData>>(join(dataDir, 'hook-state.json'), {});
  for (const state of Object.values(raw.conversations || {})) {
    if (typeof state?.loop?.lastError === 'string' && state.loop.lastError) {
      state.loop.lastError = sanitizeError(state.loop.lastError);
    }
  }
  return {
    lastConversationId:
      typeof raw.lastConversationId === 'string' && validConversationId(raw.lastConversationId)
        ? raw.lastConversationId
        : '',
    conversations:
      raw.conversations && typeof raw.conversations === 'object' ? raw.conversations : {},
    hasUndatedTools: raw.hasUndatedTools ?? (!raw.dailyTools && Object.keys(raw.globalTools ?? {}).length > 0),
    dailyTools: raw.dailyTools && typeof raw.dailyTools === 'object' ? raw.dailyTools : {},
    globalTools: raw.globalTools && typeof raw.globalTools === 'object' ? raw.globalTools : {},
  };
}

function saveHookStore(dataDir: string, store: HookStoreData): void {
  const days = Object.keys(store.dailyTools).sort((a, b) => Number(b) - Number(a));
  for (const day of days.slice(35)) delete store.dailyTools[day];
  const entries = Object.entries(store.conversations);
  if (entries.length > MAX_STORED_CONVERSATIONS) {
    entries.sort((a, b) => (b[1].lastUpdatedMs || 0) - (a[1].lastUpdatedMs || 0));
    store.conversations = Object.fromEntries(entries.slice(0, MAX_STORED_CONVERSATIONS));
  }
  writeJsonAtomic(join(dataDir, 'hook-state.json'), store);
}
