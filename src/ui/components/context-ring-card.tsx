import { useMemo } from 'react';
import { Minimize2 } from 'lucide-react';
import type { ContextCategory } from '../../shared/types';
import { formatTokens } from '../utils/format';

interface ContextRingCardProps {
  usedTokens: number;
  maxTokens: number;
  usedPct: number;
  level: 'normal' | 'warn' | 'danger';
  categories: ContextCategory[];
  canCompact: boolean;
  onCompact: () => void;
}

const RADIUS = 34;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** 上下文窗口圆环进度与一键压缩卡片 */
export function ContextRingCard({
  usedTokens,
  maxTokens,
  usedPct,
  level,
  categories,
  canCompact,
  onCompact,
}: ContextRingCardProps) {
  const { strokeColor, badgeBg, badgeColor, statusText, offset } = useMemo(() => {
    const clamped = Math.max(0, Math.min(100, usedPct));
    const dashOffset = CIRCUMFERENCE * (1 - clamped / 100);
    if (level === 'danger') {
      return {
        strokeColor: 'var(--accent-danger)',
        badgeBg: 'var(--surface-danger)',
        badgeColor: 'var(--accent-danger)',
        statusText: '建议压缩',
        offset: dashOffset,
      };
    }
    if (level === 'warn') {
      return {
        strokeColor: 'var(--accent-warn)',
        badgeBg: 'var(--surface-warn)',
        badgeColor: 'var(--accent-warn)',
        statusText: '接近上限',
        offset: dashOffset,
      };
    }
    return {
      strokeColor: 'var(--accent-info)',
      badgeBg: 'var(--surface-info)',
      badgeColor: 'var(--accent-info)',
      statusText: '正常',
      offset: dashOffset,
    };
  }, [level, usedPct]);

  return (
    <div className="card p-3.5 space-y-3">
      <div className="flex items-center gap-4">
        <div className="relative w-[84px] h-[84px] shrink-0">
          <svg width="84" height="84" viewBox="0 0 84 84" className="-rotate-90">
            <circle
              cx="42"
              cy="42"
              r={RADIUS}
              fill="none"
              stroke="var(--line-primary)"
              strokeWidth="7"
            />
            <circle
              cx="42"
              cy="42"
              r={RADIUS}
              fill="none"
              stroke={strokeColor}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={offset}
              className="ring-progress"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="num text-[15px] font-semibold leading-none">{usedPct}%</span>
            <span className="text-[10px] mt-1" style={{ color: 'var(--fg-muted)' }}>
              上下文
            </span>
          </div>
        </div>

        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium">上下文窗口</span>
            <span
              className="text-[11px] font-medium px-2 py-0.5 rounded-full"
              style={{ background: badgeBg, color: badgeColor }}
            >
              {statusText}
            </span>
          </div>

          <div className="num text-xs" style={{ color: 'var(--fg-secondary)' }}>
            {formatTokens(usedTokens)} / {formatTokens(maxTokens)} tokens
          </div>

          <button
            type="button"
            onClick={onCompact}
            disabled={!canCompact}
            className="w-full py-1.5 px-2.5 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            style={{
              background: level === 'danger' ? 'var(--accent-danger)' : 'var(--bg-subtle)',
              color: level === 'danger' ? '#ffffff' : 'var(--fg-primary)',
              border: `1px solid ${level === 'warn' ? 'var(--accent-warn)' : 'var(--line-primary)'}`,
            }}
          >
            <Minimize2 size={13} />
            <span>一键压缩 /compact</span>
          </button>
        </div>
      </div>

      {categories.length > 0 && (
        <div
          className="pt-2.5 flex flex-wrap gap-1.5"
          style={{ borderTop: '1px solid var(--line-subtle)' }}
        >
          {categories.slice(0, 6).map((cat) => (
            <span
              key={cat.label}
              className="text-[11px] px-2 py-0.5 rounded-md num"
              style={{ background: 'var(--bg-subtle)', color: 'var(--fg-secondary)' }}
            >
              {cat.label} {formatTokens(cat.tokens)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
