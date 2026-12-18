import { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, RefreshCw, X } from 'lucide-react';
import type { SessionSnapshot } from '../../shared/types';
import {
  formatDurationMs,
  formatPct,
  formatShortId,
  formatTimeShort,
  formatTokens,
  formatTps,
} from '../utils/format';
import { ContextRingCard } from './context-ring-card';
import { TokenBreakdownCard } from './token-breakdown-card';

interface SessionViewProps {
  snapshot: SessionSnapshot;
  selectedSessionId: string;
  canCompact: boolean;
  onSelectSession: (id: string) => void;
  onRefresh: () => void;
  onCompact: () => void;
  onClearLoopAlert: () => void;
}

/** 当前会话实时状态页 */
export function SessionView({
  snapshot,
  selectedSessionId,
  canCompact,
  onSelectSession,
  onRefresh,
  onCompact,
  onClearLoopAlert,
}: SessionViewProps) {
  const [turnsExpanded, setTurnsExpanded] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (snapshot.live.phase === 'idle') return;
    const t = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [snapshot.live.phase]);

  const liveElapsedMs =
    snapshot.live.phase !== 'idle' && snapshot.live.startedAtMs
      ? Math.max(0, nowMs - snapshot.live.startedAtMs)
      : null;

  const phaseLabel =
    snapshot.live.phase === 'model'
      ? `请求模型中 ${formatDurationMs(liveElapsedMs)}`
      : snapshot.live.phase === 'tool'
        ? `执行 ${snapshot.live.activeTool || '工具'} ${formatDurationMs(liveElapsedMs)}`
        : '空闲';

  const phaseDotColor =
    snapshot.live.phase === 'idle' ? 'var(--accent-success)' : 'var(--accent-info)';

  return (
    <div className="space-y-3">
      {/* 顶部会话切换与运行状态 */}
      <div className="card px-3 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ background: phaseDotColor }}
            />
            <span className="font-semibold text-xs truncate">{snapshot.model}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="num text-[11px]" style={{ color: 'var(--fg-muted)' }}>
              {phaseLabel}
            </span>
            <button
              type="button"
              onClick={onRefresh}
              title="立即刷新"
              className="p-1 rounded-md cursor-pointer hover:opacity-80"
              style={{ background: 'var(--bg-subtle)', color: 'var(--fg-secondary)' }}
            >
              <RefreshCw size={12} />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px]">
          <select
            value={selectedSessionId || snapshot.conversationId}
            onChange={(e) => onSelectSession(e.target.value)}
            className="flex-1 min-w-0 px-2 py-1 rounded-md num text-[11px] outline-none"
            style={{
              background: 'var(--bg-subtle)',
              color: 'var(--fg-primary)',
              border: '1px solid var(--line-primary)',
            }}
          >
            {snapshot.availableSessions.length === 0 ? (
              <option value="">暂无本地会话</option>
            ) : (
              snapshot.availableSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatShortId(s.id)} · {formatTokens(s.totalTokens)} · {formatTimeShort(s.updatedAtMs)}
                </option>
              ))
            )}
          </select>
          <span className="num shrink-0" style={{ color: 'var(--fg-muted)' }}>
            {snapshot.turnCount} 轮 / {snapshot.requestCount} 次调用
          </span>
        </div>
      </div>

      {/* 死循环连续报错提醒 */}
      {snapshot.loopAlert && (
        <div
          className="rounded-xl px-3 py-2.5 text-xs flex items-start justify-between gap-2"
          style={{
            background: 'var(--surface-danger)',
            border: '1px solid var(--accent-danger)',
          }}
        >
          <div className="space-y-0.5 min-w-0">
            <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--accent-danger)' }}>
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
        level={snapshot.context.level}
        categories={snapshot.context.categories}
        canCompact={canCompact}
        onCompact={onCompact}
      />

      {/* 速度与耗时三格 */}
      <div className="grid grid-cols-3 gap-2">
        <div className="card p-2.5">
          <div className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
            纯解码 TPS
          </div>
          <div className="num text-[15px] font-semibold mt-1">
            {formatTps(snapshot.speed.latestTps)}
          </div>
          <div className="num text-[10px] mt-0.5" style={{ color: 'var(--fg-muted)' }}>
            均值 {formatTps(snapshot.speed.avgTps)}
          </div>
        </div>
        <div className="card p-2.5">
          <div className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
            首 Token
          </div>
          <div className="num text-[15px] font-semibold mt-1">
            {formatDurationMs(snapshot.speed.latestTtftMs)}
          </div>
          <div className="num text-[10px] mt-0.5" style={{ color: 'var(--fg-muted)' }}>
            均值 {formatDurationMs(snapshot.speed.avgTtftMs)}
          </div>
        </div>
        <div className="card p-2.5">
          <div className="text-[11px]" style={{ color: 'var(--fg-muted)' }}>
            单次用时
          </div>
          <div className="num text-[15px] font-semibold mt-1">
            {formatDurationMs(snapshot.speed.lastTurnDurationMs)}
          </div>
          <div className="num text-[10px] mt-0.5" style={{ color: 'var(--fg-muted)' }}>
            累计 {formatDurationMs(snapshot.speed.totalModelTimeMs || null)}
          </div>
        </div>
      </div>

      {/* Token 总量与拆分 */}
      <TokenBreakdownCard title="本会话 Token" tokens={snapshot.tokens} />

      {/* 节点事件（掉缓存 / 压缩） */}
      {snapshot.events.length > 0 && (
        <div className="card p-3.5 space-y-2">
          <div className="text-xs font-medium">节点事件</div>
          <div className="space-y-1.5">
            {snapshot.events.slice(0, 6).map((ev, idx) => {
              const color =
                ev.type === 'loop_alert'
                  ? 'var(--accent-danger)'
                  : ev.type === 'cache_drop'
                    ? 'var(--accent-warn)'
                    : 'var(--accent-info)';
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

      {/* 工具耗时与失败率 */}
      {snapshot.tools.length > 0 && (
        <div className="card p-3.5 space-y-2">
          <div className="text-xs font-medium">工具耗时与失败</div>
          <div className="divide-y" style={{ borderColor: 'var(--line-subtle)' }}>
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
        </div>
      )}

      {/* 每轮明细（可折叠） */}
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
                    TTFT {formatDurationMs(t.ttftMs)} · {formatTps(t.tps)} t/s · 缓存{' '}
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
