import { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, X } from 'lucide-react';
import type { SessionSnapshot, SessionSummaryItem } from '../../shared/types';
import {
  formatDurationMs,
  formatPct,
  formatTokens,
  formatTps,
} from '../utils/format';
import { PerformanceTrend } from './performance-trend';
import { MetricStrip } from './metric-strip';
import { ContextRingCard } from './context-ring-card';
import { TokenBreakdownCard } from './token-breakdown-card';
import { SessionPicker } from './session-picker';

interface SessionViewProps {
  snapshot: SessionSnapshot;
  sessions: SessionSummaryItem[];
  hideTitles: boolean;
  stale: boolean;
  advancedMetrics: boolean;
  selectedSessionId: string;
  refreshing: boolean;
  onSelectSession: (id: string) => void;
  onLoadSessions: () => void;
  onRefresh: () => void;
  onCompact: () => void;
  onClearLoopAlert: () => void;
}

/** 当前会话实时状态页 */
export function SessionView({
  snapshot,
  sessions,
  stale,
  advancedMetrics,
  hideTitles,
  selectedSessionId,
  refreshing,
  onSelectSession,
  onLoadSessions,
  onRefresh,
  onCompact,
  onClearLoopAlert,
}: SessionViewProps) {
  const [toolsExpanded, setToolsExpanded] = useState(false);
  const [turnsExpanded, setTurnsExpanded] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isRunning = snapshot.live.phase !== 'idle';

  useEffect(() => {
    if (!isRunning) return;
    let timer: number;
    const syncTimer = () => {
      window.clearInterval(timer);
      if (document.hidden) return;
      setNowMs(Date.now());
      timer = window.setInterval(() => setNowMs(Date.now()), 500);
    };
    syncTimer();
    document.addEventListener('visibilitychange', syncTimer);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', syncTimer);
    };
  }, [isRunning]);

  const liveElapsedMs =
    isRunning && snapshot.live.startedAtMs
      ? Math.max(0, nowMs - snapshot.live.startedAtMs)
      : null;

  const phaseLabel =
    snapshot.live.phase === 'model'
      ? liveElapsedMs !== null
        ? `思考与生成中 ${formatDurationMs(liveElapsedMs)}`
        : '运行中'
      : snapshot.live.phase === 'tool'
        ? `执行 ${snapshot.live.activeTool || '工具'} ${formatDurationMs(liveElapsedMs)}`
        : '空闲';

  const nonLoopEvents = snapshot.events.filter((e) => e.type !== 'loop_alert');

  return (
    <div className="stack">
      {/* 顶部全宽对话选择器 + 精简状态副行 */}
      <div className="space-y-1.5">
        <SessionPicker
          currentId={snapshot.conversationId}
          hideTitles={hideTitles}
          currentTitle={snapshot.conversationTitle}
          isManualLocked={Boolean(selectedSessionId)}
          isRunning={isRunning}
          refreshing={refreshing}
          sessions={sessions.length > 0 ? sessions : snapshot.availableSessions}
          onSelect={onSelectSession}
          onOpenDropdown={onLoadSessions}
          onRefresh={onRefresh}
        />
        <div className="session-meta">
          <span title={snapshot.model} className="truncate">{snapshot.model}</span>
          <span>{phaseLabel}</span>
          <span>{snapshot.turnCount} 轮 / {snapshot.requestCount} 次调用</span>
        </div>
      </div>

      {/* 异常优先置顶：死循环报错 */}
      {snapshot.loopAlert && (
        <div
          className="rounded-xl px-3.5 py-2.5 text-xs flex items-start justify-between gap-2"
          style={{
            background: 'var(--surface-danger)',
            border: '1px solid var(--accent-danger)',
          }}
        >
          <div className="space-y-0.5 min-w-0">
            <div
              className="font-semibold flex items-center gap-1.5"
              style={{ color: 'var(--accent-danger)' }}
            >
              <AlertTriangle size={14} />
              <span>
                {snapshot.loopAlert.toolName} 连续相同报错 {snapshot.loopAlert.count} 次
              </span>
            </div>
            <div className="num text-[11px] truncate" style={{ color: 'var(--fg-secondary)' }}>
              {snapshot.loopAlert.lastError}
            </div>
          </div>
          <button
            type="button"
            onClick={onClearLoopAlert}
            title="清除提醒"
            className="p-1 rounded cursor-pointer shrink-0"
            style={{ color: 'var(--accent-danger)' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {stale && <p role="status" className="data-notice">刷新失败，当前显示上次读取的数据。</p>}
      {snapshot.dataSource === 'empty' ? (
        <div className="card p-5 text-center muted" role="status">
          暂无模型调用数据。发送消息后，统计将在这里更新。
        </div>
      ) : (
        <>
          {(!advancedMetrics || snapshot.dataSource === 'transcript' || snapshot.dataSource === 'mixed') && (
            <p className="data-notice">
              {!advancedMetrics ? '高级性能指标已关闭，速度和首字延迟不可用。'
                : snapshot.dataSource === 'transcript' ? '当前仅有会话日志，速度和首字延迟暂不可用。'
                : '部分调用仅有日志，缺失的速度和延迟显示为 --。'}
            </p>
          )}
          <section className="card">
            <ContextRingCard context={snapshot.context} onCompact={onCompact} />
            <MetricStrip speed={snapshot.speed} />
          </section>
          <PerformanceTrend key={snapshot.conversationId} turns={snapshot.turns} />
          <TokenBreakdownCard title="本会话 Token" tokens={snapshot.tokens} />
        </>
      )}

      {/* 掉缓存 / 上下文压缩节点（有事件才显示） */}
      {nonLoopEvents.length > 0 && (
        <div className="card p-3.5 space-y-2">
          <div className="text-xs font-medium">关键节点</div>
          <div className="space-y-1.5">
            {nonLoopEvents.slice(0, 5).map((ev, idx) => {
              const color = ev.type === 'cache_drop' ? 'var(--accent-warn)' : 'var(--accent-info)';
              return (
                <div
                  key={`${ev.type}-${ev.turn}-${idx}`}
                  className="px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-[11px]"
                  style={{ background: 'var(--bg-subtle)' }}
                >
                  <span className="font-medium truncate" style={{ color }}>
                    {ev.summary}
                  </span>
                  <span className="num shrink-0" style={{ color: 'var(--fg-secondary)' }}>
                    {ev.detail}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 次级信息收敛：工具排行（可折叠） */}
      {snapshot.tools.length > 0 && (
        <div className="card overflow-hidden">
          <button
            type="button"
            onClick={() => setToolsExpanded((v) => !v)}
            className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium cursor-pointer"
          >
            <span>工具耗时与失败（{snapshot.tools.length}）</span>
            {toolsExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {toolsExpanded && (
            <div
              className="px-3.5 pb-2.5 divide-y"
              style={{ borderTop: '1px solid var(--line-subtle)', borderColor: 'var(--line-subtle)' }}
            >
              {snapshot.tools.map((tool) => (
                <div
                  key={tool.name}
                  className="py-1.5 flex items-center justify-between gap-2 text-[11px]"
                  style={{ borderColor: 'var(--line-subtle)' }}
                >
                  <span className="num truncate">{tool.name}</span>
                  <span className="num shrink-0" style={{ color: 'var(--fg-secondary)' }}>
                    {tool.calls} 次
                    {tool.avgDurationMs > 0 ? ` · ${formatDurationMs(tool.avgDurationMs)}` : ''}
                    {tool.failures > 0 ? (
                      <span style={{ color: 'var(--accent-danger)' }}> · 失败 {tool.failures}</span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 次级信息收敛：近期调用明细（可折叠） */}
      {snapshot.turns.length > 0 && (
        <div className="card overflow-hidden">
          <button
            type="button"
            onClick={() => setTurnsExpanded((v) => !v)}
            className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium cursor-pointer"
          >
            <span>近期调用明细（{snapshot.turns.length}）</span>
            {turnsExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {turnsExpanded && (
            <div
              className="px-3.5 pb-3 space-y-1.5"
              style={{ borderTop: '1px solid var(--line-subtle)' }}
            >
              {snapshot.turns.map((t) => (
                <div
                  key={t.turnIndex}
                  className="pt-2 flex items-center justify-between gap-2 text-[11px] num"
                >
                  <span style={{ color: 'var(--fg-secondary)' }}>#{t.turnIndex}</span>
                  <span style={{ color: 'var(--fg-muted)' }}>
                    首字 {formatDurationMs(t.ttftMs)} · {formatTps(t.tps)} t/s · 缓存{' '}
                    {formatPct(t.cacheHitRate)} · 输出 {formatTokens(t.outputTokens)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
