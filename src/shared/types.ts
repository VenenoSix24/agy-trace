export type TimeRange = 'all' | 'day' | 'week' | 'month';

export const STATUS_STYLES = ['icon', 'text', 'tags', 'minimal', 'progress'] as const;
export type InlineStatusStyle = typeof STATUS_STYLES[number];
export type InlineStatusMetric = 'tps' | 'ttft' | 'cache' | 'context' | 'turnTokens';

export const ALL_INLINE_METRICS: InlineStatusMetric[] = [
  'tps',
  'ttft',
  'cache',
  'context',
  'turnTokens',
];

export interface TraceSettings {
  inlineStatusEnabled: boolean;
  inlineStatusStyle: InlineStatusStyle;
  inlineStatusMetrics: InlineStatusMetric[];
  loopBreakerThreshold: number;
  loopBreakerInjectHint: boolean;
  contextWarnPct: number;
  contextDangerPct: number;
  refreshIntervalMs: number;
  autoCheckUpdate: boolean;
  advancedMetrics: boolean;
  hideTitles: boolean;
  compactLayout: boolean;
}

export const DEFAULT_SETTINGS: TraceSettings = {
  inlineStatusEnabled: true,
  inlineStatusStyle: 'icon',
  inlineStatusMetrics: ['tps', 'ttft', 'cache', 'context', 'turnTokens'],
  loopBreakerThreshold: 5,
  loopBreakerInjectHint: false,
  contextWarnPct: 70,
  contextDangerPct: 85,
  refreshIntervalMs: 3000,
  autoCheckUpdate: false,
  advancedMetrics: true,
  hideTitles: false,
  compactLayout: false,
};

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  releaseUrl: string;
  checkedAtMs: number;
  error?: string;
}

export interface ContextCategory {
  label: string;
  tokens: number;
}

export interface NodeEvent {
  type: 'cache_drop' | 'compaction' | 'loop_alert';
  turn: number;
  timestampMs: number;
  summary: string;
  detail: string;
}

export interface CompressionStats {
  count: number;
  summaryTokens: number | null;
  window?: { before: number; after: number };
}

export interface ToolStat {
  timedCalls: number;
  totalDurationMs: number;
  countOnly: boolean;
  name: string;
  calls: number;
  failures: number;
  avgDurationMs: number;
  maxDurationMs: number;
}

export interface TurnStat {
  userTurn?: number;
  recordedAtMs?: number;
  toolRequests?: number;
  turnIndex: number;
  model: string;
  timestampMs: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  responseTokens: number;
  cacheHitRate: number | null;
  ttftMs: number | null;
  streamingMs: number | null;
  durationMs: number | null;
  tps: number | null;
}

export interface SessionSummaryItem {
  id: string;
  title: string;
  updatedAtMs: number;
  model: string;
  totalTokens: number;
  isRunning: boolean;
}

export interface LoopAlertState {
  active: boolean;
  toolName: string;
  count: number;
  threshold: number;
  lastError: string;
}

export interface TokenBreakdown {
  total: number;
  totalInput: number;
  freshInput: number;
  cacheRead: number;
  cacheHitRate: number | null;
  totalOutput: number;
  thinking: number;
  response: number;
  unclassified: number;
  hasThinkingSplit: boolean;
}

export interface SessionSnapshot {
  conversationId: string;
  conversationTitle: string;
  model: string;
  dataSource: 'mixed' | 'db' | 'transcript' | 'empty';
  updatedAtMs: number;
  live: {
    phase: 'idle' | 'model' | 'tool';
    activeTool?: string;
    startedAtMs?: number;
    invocationCount: number;
  };
  context: {
    estimated: boolean;
    usedTokens: number;
    maxTokens: number;
    usedPct: number;
    level: 'normal' | 'warn' | 'danger';
    categories: ContextCategory[];
  };
  tokens: TokenBreakdown;
  speed: {
    latestTps: number | null;
    avgTps: number | null;
    peakTps: number | null;
    latestTtftMs: number | null;
    avgTtftMs: number | null;
    lastTurnDurationMs: number | null;
    totalModelTimeMs: number;
  };
  turnCount: number;
  requestCount: number;
  turns: TurnStat[];
  events: NodeEvent[];
  compression: CompressionStats | null;
  performanceChanges: string[];
  loopAlert: LoopAlertState | null;
  tools: ToolStat[];
  availableSessions: SessionSummaryItem[];
}

export interface ModelUsageRow {
  name: string;
  totalTokens: number;
  sharePct: number;
  requests: number;
  avgTps: number | null;
  cacheHitRate: number | null;
}

export interface OverviewSummary {
  range: TimeRange;
  sessionCount: number;
  requestCount: number;
  tokens: TokenBreakdown;
  speed: {
    avgTps: number | null;
    peakTps: number | null;
    avgTtftMs: number | null;
  };
  models: ModelUsageRow[];
  hasUndatedTools: boolean;
  tools: ToolStat[];
}
