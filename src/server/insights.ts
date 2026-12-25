import type { DecodedGeneration } from './db-reader.js';
import type { TranscriptCheckpoint } from './transcript-reader.js';
import type { CompressionStats, TurnStat } from '../shared/types.js';

export function compressionStats(checkpoints: TranscriptCheckpoint[], generations: DecodedGeneration[]): CompressionStats | null {
  const last = checkpoints.at(-1);
  if (!last) return null;
  const result: CompressionStats = { count: checkpoints.length, summaryTokens: last.outputTokens || null };
  const previous = checkpoints.at(-2);
  if (last.stepIndex < 0 || (previous && previous.stepIndex < 0)) return result;
  const next = generations.findIndex(g => g.stepIndices.some(i => i > last.stepIndex));
  if (next <= 0) return result;
  const before = generations[next - 1];
  const after = generations[next];
  if (!before.stepIndices.length || before.stepIndices.some(i => i >= last.stepIndex) ||
      after.stepIndices.some(i => i <= last.stepIndex) ||
      (previous && before.stepIndices.some(i => i <= previous.stepIndex))) return result;
  if (!before.modelName || before.modelName === 'Unknown' || before.modelName !== after.modelName) return result;
  const a = before.context;
  const b = after.context;
  if (!a || !b || a.maxTokens !== b.maxTokens || a.usedTokens <= 0 || b.usedTokens <= 0 ||
      a.usedTokens > a.maxTokens || b.usedTokens > b.maxTokens) return result;
  result.window = { before: a.usedTokens, after: b.usedTokens };
  return result;
}

export function latencyChanges(newestFirst: TurnStat[]) {
  const [latest, ...history] = newestFirst;
  if (!latest?.model || latest.model === 'Unknown' || history.length < 5) return [];
  const baseline = history.slice(0, 5);
  if (baseline.some(t => t.model !== latest.model)) return [];

  function median(metric: 'tps' | 'ttftMs') {
    const values = baseline.map(t => t[metric]).filter((v): v is number => v !== null && v > 0);
    return values.length === 5 ? values.sort((a, b) => a - b)[2] : null;
  }

  const changes: string[] = [];
  const speed = median('tps');
  const delay = median('ttftMs');
  if (speed && latest.tps !== null && latest.tps < speed / 2) {
    changes.push(`输出速度 ${latest.tps} t/s，前 5 次中位数 ${speed} t/s`);
  }
  if (delay && latest.ttftMs !== null && latest.ttftMs > delay * 2 && latest.ttftMs - delay >= 1000) {
    changes.push(`首字延迟 ${latest.ttftMs} ms，前 5 次中位数 ${delay} ms`);
  }
  return changes;
}
