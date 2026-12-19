import { localFile, validConversationId } from './local-data.js';
import { closeSync, fstatSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';

// 解析公开会话日志 transcript.jsonl

export interface TranscriptPlannerStep {
  userTurn?: number;
  recordedAtMs?: number;
  stepIndex: number;
  identity: string;
  createdAtMs: number;
  model: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  toolNames: string[];
  hasToolCalls: boolean;
}

function tokenCount(raw: unknown) {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function cleanUserPrompt(raw: string): string {
  // 剥离 Antigravity 包裹的 XML 包装标签与元数据块
  let text = raw
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, ' ')
    .replace(/<USER_REQUEST>/gi, ' ')
    .replace(/<\/USER_REQUEST>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // 跳过开头纯 URL，优先取后面的中文/自然语言描述
  const withoutLeadingUrls = text.replace(/^(https?:\/\/\S+\s*)+/i, '').trim();
  if (withoutLeadingUrls.length >= 6) {
    text = withoutLeadingUrls;
  }
  return text.slice(0, 40);
}
export interface TranscriptCheckpoint {
  stepIndex: number;
  outputTokens: number;
  createdAtMs: number;
}

export interface TranscriptData {
  plannerSteps: TranscriptPlannerStep[];
  finalReply: boolean;
  turnStart: number;
  userTurns: number;
  firstUserPrompt: string;
  toolCounts: Map<string, number>;
  lastUpdatedMs: number;
  lastCheckpoint: TranscriptCheckpoint | null;
}

interface CachedTranscript {
  stamp: string;
  size: number;
  digest: string;
  lastIndex: number;
  data: TranscriptData;
}

const TRANSCRIPT_CACHE = new Map<string, CachedTranscript>();
const CACHE_LIMIT = 64;

export function getTranscriptPath(appDataDir: string, conversationId: string): string | null {
  if (!validConversationId(conversationId)) return null;
  return localFile(appDataDir, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl');
}

export function readHookTranscript(root: string, id: string) {
  const path = getTranscriptPath(root, id);
  if (!path) return null;
  try {
    const fd = openSync(path, 'r');
    try {
      const { size, mtimeMs } = fstatSync(fd);
      if (size > 65536) {
        const tail = Buffer.alloc(65536);
        const count = readSync(fd, tail, 0, tail.length, size - tail.length);
        const text = tail.toString('utf8', 0, count).trimEnd();
        const split = text.lastIndexOf('\n');
        if (split >= 0) {
          const line = text.slice(split + 1);
          const step = JSON.parse(line);
          if (step.type === 'PLANNER_RESPONSE' && Number.isInteger(step.step_index) &&
              Array.isArray(step.tool_calls) && step.tool_calls.length) {
            return parseTranscript(line, mtimeMs).data;
          }
        }
      }
    } finally {
      closeSync(fd);
    }
  } catch {}
  return readTranscript(root, id, false);
}

export function readTranscript(appDataDir: string, conversationId: string, cache: boolean | 'reuse' = true): TranscriptData | null {
  const filePath = getTranscriptPath(appDataDir, conversationId);
  if (!filePath) return null;
  try {
    const st = statSync(filePath);
    const stamp = [st.dev, st.ino, st.ctimeMs, st.mtimeMs, st.size].join(':');
    const cached = cache ? TRANSCRIPT_CACHE.get(filePath) : undefined;
    if (cached?.stamp === stamp) return cached.data;

    const bytes = readFileSync(filePath);
    const hash = cache === true ? createHash('sha256') : null;
    const prefix = cached?.digest && bytes.length > cached.size &&
      (bytes[cached.size - 1] === 10 || bytes[cached.size] === 10) ? cached.size : 0;
    if (prefix) hash?.update(bytes.subarray(0, prefix));
    const append = cached && prefix && hash?.copy().digest('hex') === cached.digest;
    const parsed = append
      ? parseTranscript(bytes.toString('utf8', cached.size), st.mtimeMs, cached)
      : parseTranscript(bytes.toString('utf8'), st.mtimeMs);
    const result = parsed ?? parseTranscript(bytes.toString('utf8'), st.mtimeMs);
    if (hash) {
      TRANSCRIPT_CACHE.delete(filePath);
      if (TRANSCRIPT_CACHE.size >= CACHE_LIMIT) TRANSCRIPT_CACHE.delete(TRANSCRIPT_CACHE.keys().next().value!);
      TRANSCRIPT_CACHE.set(filePath, {
        stamp, size: bytes.length, data: result.data, lastIndex: result.lastIndex,
        digest: result.appendable ? hash.update(bytes.subarray(prefix)).digest('hex') : '',
      });
    }
    return result.data;
  } catch {
    return null;
  }
}

type ParsedTranscript = { data: TranscriptData; lastIndex: number; appendable: boolean };
function parseTranscript(content: string, mtimeMs: number): ParsedTranscript;
function parseTranscript(content: string, mtimeMs: number, previous: CachedTranscript): ParsedTranscript | null;
function parseTranscript(content: string, mtimeMs: number, previous?: CachedTranscript): ParsedTranscript | null {
  let appendable = true;
  let lastIndex = previous?.lastIndex ?? -1;
  let incomplete = false;
  const rawSteps: Record<string, unknown>[] = [];
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || !parsed.type) throw new Error('Invalid step');
      incomplete = false;
      const stepIndex = parsed.step_index;
      // 处理回滚/分支复用 step_index 的情况
      if (typeof stepIndex === 'number' && Number.isInteger(stepIndex)) {
        if (previous && stepIndex <= previous.lastIndex) return null;
        lastIndex = stepIndex;
        while (rawSteps.length > 0) {
          const lastIdx = rawSteps[rawSteps.length - 1].step_index;
          if (typeof lastIdx === 'number' && lastIdx >= stepIndex) {
            rawSteps.pop();
          } else {
            break;
          }
        }
      } else {
        appendable = false;
      }
      if ((parsed.type === 'PLANNER_RESPONSE' || parsed.type === 'CHECKPOINT') &&
          (typeof parsed.created_at !== 'string' || !Date.parse(parsed.created_at))) appendable = false;
      rawSteps.push(parsed);
    } catch {
      incomplete = true;
    }
  }

  const prior = previous?.data;
  const plannerSteps = prior?.plannerSteps.slice() ?? [];
  const toolCounts = new Map(prior?.toolCounts);
  let finalReply = prior?.finalReply ?? false;
  let turnStart = prior?.turnStart ?? 0;
  let userTurns = prior?.userTurns ?? 0;
  let firstUserPrompt = prior?.firstUserPrompt ?? '';
  let lastCheckpoint = prior?.lastCheckpoint ?? null;

  for (const step of rawSteps) {
    const type = String(step.type || '');
    if (type === 'SYSTEM_MESSAGE' && step.source === 'SYSTEM_SDK' && step.status === 'DONE' &&
        !step.error && !step.content && (!Array.isArray(step.media) || !step.media.length)) continue;
    finalReply = false;
    if (type === 'CHECKPOINT') {
      const createdAtMs =
        typeof step.created_at === 'string' ? Date.parse(step.created_at) || mtimeMs : mtimeMs;
      lastCheckpoint = {
        stepIndex: typeof step.step_index === 'number' ? step.step_index : -1,
        outputTokens: tokenCount(step.output_tokens),
        createdAtMs,
      };
      continue;
    }
    if (type === 'USER_INPUT') {
      userTurns += 1;
      turnStart = plannerSteps.length;
      if (!firstUserPrompt && typeof step.content === 'string') {
        firstUserPrompt = cleanUserPrompt(step.content);
      }
      continue;
    }
    if (type !== 'PLANNER_RESPONSE') continue;

    const recordedAtMs = typeof step.created_at === 'string' ? Date.parse(step.created_at) || undefined : undefined;
    const createdAtMs = recordedAtMs ?? mtimeMs;
    const toolCalls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
    const toolNames: string[] = [];
    for (const tc of toolCalls) {
      if (tc && typeof tc === 'object' && typeof (tc as { name?: unknown }).name === 'string') {
        const name = (tc as { name: string }).name;
        toolNames.push(name);
        toolCounts.set(name, (toolCounts.get(name) || 0) + 1);
      }
    }

    finalReply = !toolCalls.length && !step.error && (!step.status || step.status === 'DONE');
    plannerSteps.push({
      userTurn: userTurns || undefined,
      recordedAtMs,
      identity: [step.step_index ?? plannerSteps.length, step.created_at ? createdAtMs : 0,
        Number(step.input_tokens), Number(step.cache_read_tokens), Number(step.output_tokens)].join(':'),
      stepIndex: typeof step.step_index === 'number' ? step.step_index : plannerSteps.length,
      createdAtMs,
      model: typeof step.model === 'string' ? step.model : '',
      inputTokens: tokenCount(step.input_tokens),
      cacheReadTokens: tokenCount(step.cache_read_tokens),
      outputTokens: tokenCount(step.output_tokens),
      toolNames,
      hasToolCalls: toolCalls.length > 0,
    });
  }

  const data: TranscriptData = {
    plannerSteps,
    finalReply: finalReply && !incomplete,
    turnStart,
    userTurns,
    firstUserPrompt,
    toolCounts,
    lastUpdatedMs: mtimeMs,
    lastCheckpoint,
  };

  return { data, lastIndex, appendable: appendable && !incomplete };
}
