import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Minimize2 } from 'lucide-react';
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

const RADIUS = 35;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const CAT_COLORS = [
  '#38bdf8',
  '#818cf8',
  '#34d399',
  '#fbbf24',
  '#f472b6',
  '#2dd4bf',
  '#fb923c',
  '#a78bfa',
];

/** 上下文窗口渐变圆环进度、一键压缩与可视化构成图 */
export function ContextRingCard({
  usedTokens,
  maxTokens,
  usedPct,
  level,
  categories,
  canCompact,
  onCompact,
}: ContextRingCardProps) {
  const [showCats, setShowCats] = useState(false);

  const { gradStart, gradEnd, badgeBg, badgeColor, statusText, offset, remainPct } = useMemo(() => {
    const clamped = Math.max(0, Math.min(100, usedPct));
    const dashOffset = CIRCUMFERENCE * (1 - clamped / 100);
    const remain = Math.max(0, Number((100 - clamped).toFixed(1)));
    if (level === 'danger') {
      return {
        gradStart: '#f87171',
        gradEnd: '#dc2626',
        badgeBg: 'var(--surface-danger)',
        badgeColor: 'var(--accent-danger)',
        statusText: '建议压缩',
        offset: dashOffset,
        remainPct: remain,
      };
    }
    if (level === 'warn') {
      return {
        gradStart: '#fbbf24',
        gradEnd: '#d97706',
        badgeBg: 'var(--surface-warn)',
        badgeColor: 'var(--accent-warn)',
        statusText: '接近上限',
        offset: dashOffset,
        remainPct: remain,
      };
    }
    return {
      gradStart: '#38bdf8',
      gradEnd: '#6366f1',
      badgeBg: 'var(--surface-info)',
      badgeColor: 'var(--accent-info)',
      statusText: '健康',
      offset: dashOffset,
      remainPct: remain,
    };
  }, [level, usedPct]);

  const sortedCategories = useMemo(() => {
    const sorted = [...categories].sort((a, b) => b.tokens - a.tokens).slice(0, 8);
    const totalCat = sorted.reduce((sum, c) => sum + c.tokens, 0) || usedTokens || 1;
    const maxCat = sorted[0]?.tokens || 1;
    return sorted.map((c, idx) => ({
      ...c,
      color: CAT_COLORS[idx % CAT_COLORS.length],
      sharePct: Number(((c.tokens / totalCat) * 100).toFixed(1)),
      barPct: Math.max(4, Math.round((c.tokens / maxCat) * 100)),
    }));
  }, [categories, usedTokens]);

  return (
    <div className="card p-4 space-y-3">
      <div className="flex items-center gap-4">
        <div
          className="relative w-[88px] h-[88px] shrink-0"
          title={`当前上下文已用 ${usedPct}%，剩余 ${remainPct}%`}
        >
          <svg width="88" height="88" viewBox="0 0 88 88" className="-rotate-90">
            <defs>
              <linearGradient id="ctxRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={gradStart} />
                <stop offset="100%" stopColor={gradEnd} />
              </linearGradient>
            </defs>
            <circle
              cx="44"
              cy="44"
              r={RADIUS}
              fill="none"
              stroke="var(--bg-subtle)"
              strokeWidth="7.5"
            />
            <circle
              cx="44"
              cy="44"
              r={RADIUS}
              fill="none"
              stroke="url(#ctxRingGrad)"
              strokeWidth="7.5"
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={offset}
              className="ring-progress"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="num text-[16px] font-semibold leading-none">{usedPct}%</span>
            <span className="text-[10px] mt-1" style={{ color: 'var(--fg-muted)' }}>
              余 {remainPct}%
            </span>
          </div>
        </div>

        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">上下文空间</span>
            <span
              className="text-[11px] font-medium px-2 py-0.5 rounded-full"
              style={{ background: badgeBg, color: badgeColor }}
            >
              {statusText}
            </span>
          </div>

          <div className="num text-xs" style={{ color: 'var(--fg-secondary)' }}>
            {formatTokens(usedTokens)} / {formatTokens(maxTokens)}
          </div>

          <button
            type="button"
            onClick={onCompact}
            disabled={!canCompact}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed hover:brightness-105 active:scale-[0.98]"
            style={
              level === 'danger'
                ? {
                    background: 'linear-gradient(135deg, #f87171, #ef4444)',
                    color: '#ffffff',
                    border: '1px solid transparent',
                  }
                : level === 'warn'
                  ? {
                      background: 'rgba(245, 158, 11, 0.14)',
                      color: '#d97706',
                      border: '1px solid rgba(245, 158, 11, 0.38)',
                    }
                  : {
                      background:
                        'linear-gradient(135deg, rgba(56, 189, 248, 0.14), rgba(99, 102, 241, 0.14))',
                      color: 'var(--accent-info)',
                      border: '1px solid rgba(99, 102, 241, 0.3)',
                    }
            }
          >
            <Minimize2 size={13} />
            <span>压缩上下文</span>
          </button>
        </div>
      </div>

      {sortedCategories.length > 0 && (
        <div className="pt-2.5" style={{ borderTop: '1px solid var(--line-subtle)' }}>
          <button
            type="button"
            onClick={() => setShowCats((v) => !v)}
            className="w-full flex items-center justify-between text-[11px] cursor-pointer"
            style={{ color: 'var(--fg-secondary)' }}
          >
            <span>上下文构成占比（{sortedCategories.length} 项）</span>
            {showCats ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>

          {showCats && (
            <div className="mt-2.5 space-y-2.5">
              {/* 多色堆叠总占比条 */}
              <div
                className="h-2 rounded-full overflow-hidden flex gap-[1px]"
                style={{ background: 'var(--bg-subtle)' }}
              >
                {sortedCategories.map((cat) => (
                  <div
                    key={cat.label}
                    title={`${cat.label}: ${formatTokens(cat.tokens)} (${cat.sharePct}%)`}
                    style={{
                      width: `${Math.max(2, cat.sharePct)}%`,
                      background: cat.color,
                    }}
                  />
                ))}
              </div>

              {/* 水平条形对比图 */}
              <div className="space-y-1.5">
                {sortedCategories.map((cat) => (
                  <div key={cat.label} className="space-y-0.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ background: cat.color }}
                        />
                        <span className="truncate">{cat.label}</span>
                      </span>
                      <span className="num shrink-0" style={{ color: 'var(--fg-secondary)' }}>
                        {formatTokens(cat.tokens)}{' '}
                        <span style={{ color: 'var(--fg-muted)' }}>({cat.sharePct}%)</span>
                      </span>
                    </div>
                    <div
                      className="h-1 rounded-full overflow-hidden"
                      style={{ background: 'var(--bg-subtle)' }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${cat.barPct}%`, background: cat.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
