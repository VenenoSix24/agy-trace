export { formatCompactTokens as formatTokens } from '../../shared/format';

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '--';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)}s`;
  const mins = Math.floor(ms / 60_000);
  const secs = Math.round((ms % 60_000) / 1000);
  return `${mins}m ${secs}s`;
}

export function formatTps(tps: number | null | undefined): string {
  if (tps === null || tps === undefined || !Number.isFinite(tps)) return '--';
  return `${tps.toFixed(1)}`;
}

export function formatPct(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '--';
  return `${pct.toFixed(1)}%`;
}

export function formatShortId(id: string): string {
  if (!id) return '无会话';
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

export function formatTimeShort(tsMs: number): string {
  if (!tsMs) return '';
  const d = new Date(tsMs);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
