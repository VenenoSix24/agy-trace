import { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, X } from 'lucide-react';
import type { SessionSnapshot, SessionSummaryItem } from '../../shared/types';
import {
  formatDurationMs,
  formatPct,
  formatTokens,
  formatTps,
} from '../utils/format';
import { ContextRingCard } from './context-ring-card';
import { TokenBreakdownCard } from './token-breakdown-card';
import { SessionPicker } from './session-picker';

interface SessionViewProps {
  snapshot: SessionSnapshot;
  sessions: SessionSummaryItem[];
  hideTitles: boolean;
  selectedSessionId: string;
  canCompact: boolean;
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
  hideTitles,
  selectedSessionId,
  canCompact,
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
    <div className="space-y-3">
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
        <div
          className="px-1 flex items-center justify-between gap-2 text-[11px]"
          style={{ color: 'var(--fg-muted)' }}
        >
          <span className="font-medium truncate" style={{ color: 'var(--fg-secondary)' }}>
            {snapshot.model}
          </span>
          <span className="num shrink-0">
            {phaseLabel} · {snapshot.turnCount} 轮 / {snapshot.requestCount} 步
          </span>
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

      {/* 上下文圆环 */}
      <ContextRingCard
        usedTokens={snapshot.context.usedTokens}
        maxTokens={snapshot.context.maxTokens}
        usedPct={snapshot.context.usedPct}
        estimated={snapshot.context.estimated}
        level={snapshot.context.level}
        categories={snapshot.context.categories}
        canCompact={canCompact}
        onCompact={onCompact}
      />

      {/* 核心速度与耗时三格（附悬停说明） */}
      <div className="grid grid-cols-3 gap-2">
        <div
          className="card p-3"
          title="纯流式输出速度（tokens/秒），已排除首字等待与极短缓冲抖动"
        >
          <div className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
            输出速度
          </div>
          <div className="num text-[16px] font-semibold mt-1 leading-tight">
            {formatTps(snapshot.speed.latestTps)}
            <span className="text-[10px] font-normal ml-0.5" style={{ color: 'var(--fg-muted)' }}>
              t/s
            </span>
          </div>
          <div className="num text-[10px] mt-1" style={{ color: 'var(--fg-muted)' }}>
            均值 {formatTps(snapshot.speed.avgTps)}
          </div>
        </div>

        <div className="card p-3" title="发出请求到收到模型首个 Token 的等待时间（TTFT）">
          <div className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
            首字延迟
          </div>
          <div className="num text-[16px] font-semibold mt-1 leading-tight">
            {formatDurationMs(snapshot.speed.latestTtftMs)}
          </div>
          <div className="num text-[10px] mt-1" style={{ color: 'var(--fg-muted)' }}>
            均值 {formatDurationMs(snapshot.speed.avgTtftMs)}
          </div>
        </div>

        <div className="card p-3" title="最近一次模型调用总耗时（首字延迟 + 生成时间）">
          <div className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
            最近用时
          </div>
          <div className="num text-[16px] font-semibold mt-1 leading-tight">
            {formatDurationMs(snapshot.speed.lastTurnDurationMs)}
          </div>
          <div className="num text-[10px] mt-1" style={{ color: 'var(--fg-muted)' }}>
            累计 {formatDurationMs(snapshot.speed.totalModelTimeMs || null)}
          </div>
        </div>
      </div>

      {/* Token 总量与拆分 */}
      <TokenBreakdownCard title="本会话 Token" tokens={snapshot.tokens} />

      {/* 掉缓存 / 上下文压缩节点（有事件才显示） */}
      {nonLoopEvents.length > 0 && (
        <div className="card p-3.5 space-y-2">
          <div className="text-xs font-medium">关键节点</div>
          <div className="space-y-1.5">
            {nonLoopEvents.slice(0, 5).map((ev, idx) => {
              const color = ev.type === 'cache_drop' ? '#f59e0b' : '#3b82f6';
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
