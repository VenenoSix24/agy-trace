import { createRequire } from 'node:module';
import { statSync } from 'node:fs';
import { safeDatabasePath } from './local-data.js';
import type { ContextCategory } from '../shared/types.js';
import {
  decodeFields,
  getBytesList,
  getDurationMs,
  getFirstInt,
  getIntList,
  getNested,
  getString,
} from './protobuf.js';

// 只读解析本地会话 SQLite（conversations/<id>.db）的生成元数据

export interface DecodedGeneration {
  idx: number;
  stepIndices: number[];
  modelName: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  responseTokens: number;
  ttftMs: number | null;
  streamingMs: number | null;
  timestampMs: number | null;
  context: {
    usedTokens: number;
    maxTokens: number;
    categories: ContextCategory[];
  } | null;
}

export interface DbConversationData {
  generations: DecodedGeneration[];
  stepTimestamps: Map<number, number>;
}

const KNOWN_MODEL_ENUMS = new Map<number, string>([
  [342, 'GPT-OSS 120B (Medium)'],
  [1016, 'Gemini 3.1 Pro (High)'],
  [1026, 'Claude Opus 4.6 (Thinking)'],
  [1035, 'Claude Sonnet 4.6 (Thinking)'],
  [1401, 'Claude Opus 5.5 (Medium)'],
  [1402, 'Claude Opus 5.5 (High)'],
  [1417, 'Gemini 4 Argon (High)'],
  [1418, 'Gemini 4 Argon (Medium)'],
  [1419, 'Gemini 4 Argon (Low)'],
  [1427, 'Gemini 4 Carbon (High)'],
  [1437, 'Gemini 4 Carbon (Medium)'],
  [1525, 'Gemini 4 Hydrogen (High)'],
  [1526, 'Gemini 4 Hydrogen (Medium)'],
  [1527, 'Gemini 4 Hydrogen (Low)'],
  [1528, 'Gemini 4 Hydrogen (XHigh)'],
  [1530, 'Gemini 4 Hydrogen (High)'],
  [1531, 'Gemini 4 Hydrogen (XHigh)'],
  [1532, 'Gemini 4 Neon (High)'],
  [1533, 'Gemini 4 Neon (Medium)'],
  [1535, 'Gemini 4 Neon (XHigh)'],
  [1537, 'Orchestrator (Neon)'],
  [1667, 'Orchestrator (Carbon)'],
  [1668, 'Orchestrator (Argon)'],
  [1669, 'Gemini 4 Hydrogen (Orchestrator)'],
]);

type SqliteModule = {
  DatabaseSync: new (path: string, opts?: { open?: boolean; readOnly?: boolean }) => {
    prepare: (sql: string) => { all: () => Record<string, unknown>[] };
    close: () => void;
  };
};

let sqliteMod: SqliteModule | null = null;
try {
  const builtin = (process as unknown as { getBuiltinModule?: (id: string) => SqliteModule }).getBuiltinModule;
  sqliteMod = builtin?.('node:sqlite') ?? createRequire(import.meta.url)('node:sqlite');
} catch {
  sqliteMod = null;
}

const DB_CACHE = new Map<string, { stamp: string; data: DbConversationData }>();
const DB_CACHE_MAX = 64;

function fileStamp(dbPath: string): string {
  const parts: string[] = [];
  for (const suffix of ['', '-wal']) {
    try {
      const st = statSync(dbPath + suffix);
      parts.push(`${st.ino}:${st.ctimeMs}:${st.mtimeMs}:${st.size}`);
    } catch {
      parts.push('0:0');
    }
  }
  return parts.join('|');
}

/** 解码 gen_metadata.data 的 protobuf 内容 */
export function decodeGenerationBlob(idx: number, bytes: Uint8Array): DecodedGeneration {
  const gen = decodeFields(bytes);
  const chat = getNested(gen, 1);
  const usage = getNested(chat, 4);
  const start = getNested(chat, 9);
  const ctx = getNested(start, 10);
  const breakdown = getNested(ctx, 3);

  const modelEnum = getFirstInt(chat, 3, 0);
  const modelName =
    getString(chat, 21) ||
    getString(chat, 19) ||
    KNOWN_MODEL_ENUMS.get(modelEnum) ||
    '';

  const inputTokens = getFirstInt(usage, 2, 0);
  const outputTokens = getFirstInt(usage, 3, 0);
  const cacheReadTokens = getFirstInt(usage, 5, 0);
  const thinkingTokens = getFirstInt(usage, 9, 0);
  const responseTokens = getFirstInt(usage, 10, 0);

  const ttftMs = getDurationMs(chat, 11);
  const streamingMs = getDurationMs(chat, 12);

  const maxTokens = getFirstInt(ctx, 4, 0);
  const usedTokens = getFirstInt(ctx, 1, 0);

  let context: DecodedGeneration['context'] = null;
  if (maxTokens > 0) {
    const categories: ContextCategory[] = [];
    for (const rawGroup of getBytesList(breakdown, 1)) {
      const group = decodeFields(rawGroup);
      const label = getString(group, 1);
      const tokens = getFirstInt(group, 4, 0);
      if (label && tokens > 0) {
        categories.push({ label, tokens });
      }
    }
    context = { usedTokens, maxTokens, categories };
  }

  return {
    idx,
    stepIndices: getIntList(gen, 2),
    modelName,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    thinkingTokens,
    responseTokens,
    ttftMs,
    streamingMs,
    timestampMs: null,
    context,
  };
}

function decodeStepTimestampMs(metadataBytes: Uint8Array | null | undefined): number | null {
  if (!metadataBytes || metadataBytes.length === 0) return null;
  const meta = decodeFields(metadataBytes);
  // StepMetadata.created_at 为 field 1 (Timestamp)
  const tsMs = getDurationMs(meta, 1);
  if (tsMs && tsMs > 1_577_836_800_000) {
    return Math.round(tsMs);
  }
  return null;
}

/** 只读加载指定会话的本地 SQLite 数据库 */
export function readConversationDb(appDataDir: string, conversationId: string): DbConversationData | null {
  if (!sqliteMod) return null;
  const dbPath = safeDatabasePath(appDataDir, conversationId);
  if (!dbPath) return null;

  const stamp = fileStamp(dbPath);
  const cached = DB_CACHE.get(dbPath);
  if (cached && cached.stamp === stamp) {
    return cached.data;
  }

  let db: InstanceType<SqliteModule['DatabaseSync']> | null = null;
  try {
    db = new sqliteMod.DatabaseSync(dbPath, { open: true, readOnly: true });
    const stepTimestamps = new Map<number, number>();
    try {
      const stepRows = db.prepare('SELECT idx, metadata FROM steps ORDER BY idx ASC').all();
      for (const row of stepRows) {
        const idx = Number(row.idx);
        const raw = row.metadata;
        if (raw instanceof Uint8Array) {
          const ts = decodeStepTimestampMs(raw);
          if (ts) stepTimestamps.set(idx, ts);
        }
      }
    } catch {
      // steps 表读取失败不影响 gen_metadata
    }

    const generations: DecodedGeneration[] = [];
    const genRows = db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx ASC').all();
    for (const row of genRows) {
      const idx = Number(row.idx);
      const raw = row.data;
      if (!(raw instanceof Uint8Array)) continue;
      const decoded = decodeGenerationBlob(idx, raw);
      for (const stepIdx of decoded.stepIndices) {
        const ts = stepTimestamps.get(stepIdx);
        if (ts) {
          decoded.timestampMs = ts;
          break;
        }
      }
      generations.push(decoded);
    }

    const data: DbConversationData = { generations, stepTimestamps };
    if (DB_CACHE.size >= DB_CACHE_MAX) {
      const oldest = DB_CACHE.keys().next().value;
      if (oldest) DB_CACHE.delete(oldest);
    }
    DB_CACHE.set(dbPath, { stamp, data });
    return data;
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
}
