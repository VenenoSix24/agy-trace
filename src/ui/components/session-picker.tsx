import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Radio, RefreshCw } from 'lucide-react';
import type { SessionSummaryItem } from '../../shared/types';
import { formatTimeShort, formatTokens } from '../utils/format';

interface SessionPickerProps {
  currentId: string;
  hideTitles: boolean;
  currentTitle: string;
  isManualLocked: boolean;
  isRunning: boolean;
  refreshing: boolean;
  sessions: SessionSummaryItem[];
  onSelect: (id: string) => void;
  onOpenDropdown: () => void;
  onRefresh: () => void;
}

/** 全宽自定义对话选择器（展示真实标题、运行态与跟随/锁定模式） */
export function SessionPicker({
  currentId,
  currentTitle,
  hideTitles,
  isManualLocked,
  isRunning,
  refreshing,
  sessions,
  onSelect,
  onOpenDropdown,
  onRefresh,
}: SessionPickerProps) {
  const titleFor = (id: string, title: string) => hideTitles && id ? '会话 ' + id.slice(0, 8) : title;
  const displayTitle = titleFor(currentId, currentTitle);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            const next = !open;
            setOpen(next);
            if (next) onOpenDropdown();
          }}
          aria-expanded={open}
          title={displayTitle}
          className="flex-1 min-w-0 px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
          style={{
            background: 'var(--bg-card)',
            border: `1px solid ${open ? 'var(--accent-info)' : 'var(--line-primary)'}`,
          }}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${isRunning ? 'dot-pulse' : ''}`}
              style={{
                background: isRunning ? 'var(--accent-info)' : 'var(--accent-success)',
              }}
            />
            <span className="text-[13px] font-medium truncate">{displayTitle}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className="text-[11px] font-medium px-1.5 py-0.5 rounded-md"
              style={{
                background: isManualLocked
                  ? 'var(--surface-warn)'
                  : 'var(--surface-info)',
                color: isManualLocked ? 'var(--accent-warn)' : 'var(--accent-info)',
              }}
            >
              {isManualLocked ? '已锁定' : '跟随活跃'}
            </span>
            <ChevronDown
              size={14}
              style={{
                color: 'var(--fg-muted)',
                transform: open ? 'rotate(180deg)' : 'none',
                transition: 'transform 0.15s ease',
              }}
            />
          </div>
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          title="立即刷新"
          aria-label="立即刷新"
          className="p-2 rounded-xl cursor-pointer transition-all hover:opacity-80 active:scale-95 shrink-0 disabled:opacity-60"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--line-primary)',
            color: refreshing ? 'var(--accent-info)' : 'var(--fg-secondary)',
          }}
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </div>

      {open && (
        <div
          className="absolute left-0 right-0 mt-1.5 rounded-xl overflow-hidden z-30"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--line-primary)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          <button
            type="button"
            onClick={() => {
              onSelect('');
              setOpen(false);
            }}
            className="w-full px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors"
            style={{
              background: !isManualLocked ? 'var(--surface-info)' : 'transparent',
              borderBottom: '1px solid var(--line-subtle)',
              color: !isManualLocked ? 'var(--accent-info)' : 'var(--fg-primary)',
            }}
          >
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Radio size={13} />
              <span>自动跟随最新活跃对话</span>
            </span>
            {!isManualLocked && <Check size={14} />}
          </button>

          <div className="max-h-64 overflow-y-auto py-1">
            {sessions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs" style={{ color: 'var(--fg-muted)' }}>
                暂无本地对话记录
              </div>
            ) : (
              sessions.map((s) => {
                const selected = isManualLocked && s.id === currentId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      onSelect(s.id);
                      setOpen(false);
                    }}
                    className="w-full px-3 py-2 text-left flex items-start justify-between gap-2 cursor-pointer transition-colors"
                    style={{
                      background: selected ? 'var(--bg-subtle)' : 'transparent',
                    }}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${s.isRunning ? 'dot-pulse' : ''}`}
                          style={{
                            background: s.isRunning ? 'var(--accent-info)' : 'var(--fg-muted)',
                            opacity: s.isRunning ? 1 : 0.45,
                          }}
                        />
                        <span className="text-xs font-medium truncate">{titleFor(s.id, s.title)}</span>
                      </div>
                      <div
                        className="pl-3 text-[11px] num truncate"
                        style={{ color: 'var(--fg-muted)' }}
                      >
                        {s.model} · {formatTokens(s.totalTokens)} · {formatTimeShort(s.updatedAtMs)}
                      </div>
                    </div>
                    {selected && (
                      <Check size={14} className="shrink-0 mt-0.5" style={{ color: 'var(--accent-info)' }} />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
