import { localFile, validConversationId } from './local-data.js';
import { readFileSync, statSync } from 'node:fs';

// 解析公开会话日志 transcript.jsonl

export interface TranscriptPlannerStep {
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

const TRANSCRIPT_CACHE = new Map<string, { stamp: string; data: TranscriptData }>();
const CACHE_LIMIT = 64;

export function getTranscriptPath(appDataDir: string, conversationId: string): string | null {
  if (!validConversationId(conversationId)) return null;
  return localFile(appDataDir, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl');
}

export function readTranscript(appDataDir: string, conversationId: string): TranscriptData | null {
  const filePath = getTranscriptPath(appDataDir, conversationId);
  if (!filePath) return null;

  let stamp = '';
  let mtimeMs = Date.now();
  try {
    const st = statSync(filePath);
    stamp = `${st.ino}:${st.ctimeMs}:${st.mtimeMs}:${st.size}`;
    mtimeMs = st.mtimeMs;
  } catch {
    return null;
  }

  const cached = TRANSCRIPT_CACHE.get(filePath);
  if (cached && cached.stamp === stamp) {
    return cached.data;
  }

  let content = '';
  try {
    content = readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }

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
        while (rawSteps.length > 0) {
          const lastIdx = rawSteps[rawSteps.length - 1].step_index;
          if (typeof lastIdx === 'number' && lastIdx >= stepIndex) {
            rawSteps.pop();
          } else {
            break;
          }
        }
      }
      rawSteps.push(parsed);
    } catch {
      incomplete = true;
    }
  }

  const plannerSteps: TranscriptPlannerStep[] = [];
  const toolCounts = new Map<string, number>();
  let finalReply = false;
  let turnStart = 0;
  let userTurns = 0;
  let firstUserPrompt = '';
  let lastCheckpoint: TranscriptCheckpoint | null = null;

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

    const createdAtMs =
      typeof step.created_at === 'string' ? Date.parse(step.created_at) || mtimeMs : mtimeMs;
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

  if (TRANSCRIPT_CACHE.size >= CACHE_LIMIT) {
    const oldest = TRANSCRIPT_CACHE.keys().next().value;
    if (oldest) TRANSCRIPT_CACHE.delete(oldest);
  }
  TRANSCRIPT_CACHE.set(filePath, { stamp, data });
  return data;
}
