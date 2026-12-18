import {
  AlertTriangle,
  ExternalLink,
  Gauge,
  MessageSquareText,
  Minus,
  Plus,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type {
  InlineStatusMetric,
  InlineStatusStyle,
  TraceSettings,
  UpdateCheckResult,
} from '../../shared/types';

interface SettingsViewProps {
  settings: TraceSettings;
  version: string;
  updateInfo: UpdateCheckResult | null;
  checkingUpdate: boolean;
  onUpdate: (patch: Partial<TraceSettings>) => void;
  onCheckUpdate: () => void;
  onOpenRelease: (url: string) => void;
}

const REFRESH_OPTIONS = [
  { ms: 1000, label: '1s' },
  { ms: 2000, label: '2s' },
  { ms: 3000, label: '3s' },
  { ms: 5000, label: '5s' },
  { ms: 10000, label: '10s' },
];

const METRIC_CHIPS: { id: InlineStatusMetric; label: string; icon: string; sample: string }[] = [
  { id: 'tps', label: '速度', icon: '🚀', sample: '64.5 t/s' },
  { id: 'ttft', label: '首字', icon: '⏳', sample: '0.82s' },
  { id: 'cache', label: '缓存', icon: '💾', sample: '86%' },
  { id: 'context', label: '上下文', icon: '📊', sample: '42%' },
  { id: 'turnTokens', label: '本条用量', icon: '📝', sample: '1.2k' },
];

const THRESHOLD_TICKS = [3, 4, 5, 6, 7, 8, 9, 10];

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  accent?: string;
}

function ToggleSwitch({ checked, onChange, label, accent = '#3b82f6' }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full transition-all duration-200 cursor-pointer"
      style={{
        background: checked ? accent : 'rgba(148, 163, 184, 0.28)',
        border: `1px solid ${checked ? accent : 'rgba(148, 163, 184, 0.35)'}`,
      }}
    >
      <span
        className="inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200"
        style={{
          transform: checked ? 'translateX(19px)' : 'translateX(2px)',
        }}
      />
    </button>
  );
}

interface StepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  accent: string;
  tint: string;
  onChange: (next: number) => void;
}

function PctStepper({ label, value, min, max, accent, tint, onChange }: StepperProps) {
  return (
    <div
      className="p-3 rounded-xl space-y-2"
      style={{ background: tint, border: `1px solid ${accent}33` }}
    >
      <div className="text-[11px] font-medium" style={{ color: accent }}>
        {label}
      </div>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onChange(Math.max(min, value - 5))}
          disabled={value <= min}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-35 transition-opacity hover:opacity-85"
          style={{
            background: 'var(--bg-card)',
            border: `1px solid ${accent}40`,
            color: 'var(--fg-primary)',
          }}
        >
          <Minus size={13} />
        </button>
        <span className="num text-sm font-semibold" style={{ color: accent }}>
          {value}%
        </span>
        <button
          type="button"
          onClick={() => onChange(Math.min(max, value + 5))}
          disabled={value >= max}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-35 transition-opacity hover:opacity-85"
          style={{
            background: 'var(--bg-card)',
            border: `1px solid ${accent}40`,
            color: 'var(--fg-primary)',
          }}
        >
          <Plus size={13} />
        </button>
      </div>
    </div>
  );
}

/** 插件设置视图 */
export function SettingsView({
  settings,
  version,
  updateInfo,
  checkingUpdate,
  onUpdate,
  onCheckUpdate,
  onOpenRelease,
}: SettingsViewProps) {
  const thresholdPct = ((settings.loopBreakerThreshold - 3) / (10 - 3)) * 100;
  const selectedSet = new Set(settings.inlineStatusMetrics);

  const toggleMetric = (id: InlineStatusMetric) => {
    const next = new Set(selectedSet);
    if (next.has(id)) {
      if (next.size <= 1) return;
      next.delete(id);
    } else {
      next.add(id);
    }
    const ordered = METRIC_CHIPS.map((m) => m.id).filter((m) => next.has(m));
    onUpdate({ inlineStatusMetrics: ordered });
  };

  const previewText = METRIC_CHIPS.filter((m) => selectedSet.has(m.id))
    .map((m) => {
      const label = m.id === 'turnTokens' ? '本条' : m.label;
      return settings.inlineStatusStyle === 'icon'
        ? `${m.icon} ${label} ${m.sample}`
        : `${label} ${m.sample}`;
    })
    .join('  ｜  ');

  return (
    <div className="space-y-3 text-xs">
      {/* 1. 对话末尾 0-Token 状态条 */}
      <div className="card p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0"
              style={{ background: 'rgba(14, 165, 233, 0.14)', color: '#0284c7' }}
            >
              <MessageSquareText size={15} />
            </span>
            <div>
              <div className="font-semibold">对话末尾状态条</div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--fg-muted)' }}>
                新回复后附加 0-Token 指标（不发送给模型）
              </div>
            </div>
          </div>
          <ToggleSwitch
            label="对话末尾状态条"
            checked={settings.inlineStatusEnabled}
            accent="#0ea5e9"
            onChange={(v) => onUpdate({ inlineStatusEnabled: v })}
          />
        </div>

        <div
          className="pt-3 space-y-3"
          style={{
            borderTop: '1px solid var(--line-subtle)',
            opacity: settings.inlineStatusEnabled ? 1 : 0.55,
          }}
        >
          {/* 风格切换 */}
          <div className="flex items-center justify-between gap-2">
            <span style={{ color: 'var(--fg-secondary)' }}>展示风格</span>
            <div
              className="inline-flex p-0.5 rounded-lg gap-0.5"
              style={{
                background: 'rgba(14, 165, 233, 0.1)',
                border: '1px solid rgba(14, 165, 233, 0.22)',
              }}
            >
              {(['icon', 'text'] as InlineStatusStyle[]).map((styleId) => {
                const active = settings.inlineStatusStyle === styleId;
                return (
                  <button
                    key={styleId}
                    type="button"
                    onClick={() => onUpdate({ inlineStatusStyle: styleId })}
                    className="px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors"
                    style={{
                      background: active ? '#0ea5e9' : 'transparent',
                      color: active ? '#ffffff' : 'var(--fg-secondary)',
                    }}
                  >
                    {styleId === 'icon' ? '图标版' : '文字版'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 自定义显示指标 */}
          <div className="space-y-1.5">
            <span style={{ color: 'var(--fg-secondary)' }}>显示指标（点击开关）</span>
            <div className="flex flex-wrap gap-1.5">
              {METRIC_CHIPS.map((chip) => {
                const active = selectedSet.has(chip.id);
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => toggleMetric(chip.id)}
                    className="px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-all"
                    style={
                      active
                        ? {
                            background: 'rgba(14, 165, 233, 0.14)',
                            color: '#0284c7',
                            border: '1px solid rgba(14, 165, 233, 0.38)',
                          }
                        : {
                            background: 'transparent',
                            color: 'var(--fg-muted)',
                            border: '1px solid var(--line-primary)',
                          }
                    }
                  >
                    {chip.icon} {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 实时预览 */}
          <div
            className="px-3 py-2 rounded-lg text-[11px] leading-relaxed"
            style={{
              background: 'rgba(14, 165, 233, 0.08)',
              borderLeft: '3px solid #0ea5e9',
              color: 'var(--fg-primary)',
            }}
          >
            {previewText}
          </div>
          <div className="text-[10px]" style={{ color: 'var(--fg-muted)' }}>
            修改后对下一次新回复立即生效，不改动历史消息
          </div>
        </div>
      </div>

      {/* 2. 连续相同报错提醒 */}
      <div className="card p-4 space-y-3.5">
        <div className="flex items-center gap-2.5">
          <span
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0"
            style={{ background: 'rgba(245, 158, 11, 0.14)', color: '#d97706' }}
          >
            <AlertTriangle size={15} />
          </span>
          <div className="font-semibold">连续相同报错提醒</div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--fg-secondary)' }}>触发阈值</span>
            <span
              className="num text-[11px] font-semibold px-2 py-0.5 rounded-md"
              style={{ background: 'rgba(245, 158, 11, 0.14)', color: '#d97706' }}
            >
              {settings.loopBreakerThreshold} 次
            </span>
          </div>
          <input
            type="range"
            min={3}
            max={10}
            step={1}
            value={settings.loopBreakerThreshold}
            onChange={(e) => onUpdate({ loopBreakerThreshold: Number(e.target.value) })}
            className="modern-range"
            style={{
              background: `linear-gradient(to right, #f59e0b 0%, #f59e0b ${thresholdPct}%, rgba(148, 163, 184, 0.25) ${thresholdPct}%, rgba(148, 163, 184, 0.25) 100%)`,
            }}
          />
          <div className="grid grid-cols-8 num text-[10px] pt-0.5">
            {THRESHOLD_TICKS.map((n) => {
              const isSelected = settings.loopBreakerThreshold === n;
              const align = n === 3 ? 'text-left' : n === 10 ? 'text-right' : 'text-center';
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => onUpdate({ loopBreakerThreshold: n })}
                  className={`${align} cursor-pointer transition-colors`}
                  style={{
                    color: isSelected ? '#d97706' : 'var(--fg-muted)',
                    fontWeight: isSelected ? 700 : 400,
                  }}
                >
                  {n}
                </button>
              );
            })}
          </div>
        </div>

        <div
          className="pt-3 flex items-center justify-between gap-3"
          style={{ borderTop: '1px solid var(--line-subtle)' }}
        >
          <div>
            <div>触发时提醒模型更换思路</div>
            <div className="text-[11px] mt-0.5" style={{ color: 'var(--fg-muted)' }}>
              关闭时仅在右侧面板标红显示
            </div>
          </div>
          <ToggleSwitch
            label="触发时提醒模型更换思路"
            checked={settings.loopBreakerInjectHint}
            accent="#f59e0b"
            onChange={(v) => onUpdate({ loopBreakerInjectHint: v })}
          />
        </div>
      </div>

      {/* 3. 上下文阈值与刷新频率 */}
      <div className="card p-4 space-y-3.5">
        <div className="flex items-center gap-2.5">
          <span
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0"
            style={{ background: 'rgba(99, 102, 241, 0.14)', color: '#6366f1' }}
          >
            <Gauge size={15} />
          </span>
          <div className="font-semibold">上下文阈值与刷新</div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <PctStepper
            label="预警变黄"
            value={settings.contextWarnPct}
            min={40}
            max={Math.min(90, settings.contextDangerPct - 5)}
            accent="#d97706"
            tint="rgba(245, 158, 11, 0.08)"
            onChange={(v) => onUpdate({ contextWarnPct: v })}
          />
          <PctStepper
            label="警戒变红"
            value={settings.contextDangerPct}
            min={Math.max(50, settings.contextWarnPct + 5)}
            max={95}
            accent="#ef4444"
            tint="rgba(239, 68, 68, 0.08)"
            onChange={(v) => onUpdate({ contextDangerPct: v })}
          />
        </div>

        <div className="pt-2 space-y-2" style={{ borderTop: '1px solid var(--line-subtle)' }}>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--fg-secondary)' }}>自动刷新频率</span>
            <span className="num text-[11px] font-medium" style={{ color: '#6366f1' }}>
              每 {(settings.refreshIntervalMs / 1000).toFixed(0)} 秒
            </span>
          </div>
          <div
            className="grid grid-cols-5 p-0.5 rounded-xl gap-0.5"
            style={{
              background: 'rgba(99, 102, 241, 0.09)',
              border: '1px solid rgba(99, 102, 241, 0.2)',
            }}
          >
            {REFRESH_OPTIONS.map((opt) => {
              const active = settings.refreshIntervalMs === opt.ms;
              return (
                <button
                  key={opt.ms}
                  type="button"
                  onClick={() => onUpdate({ refreshIntervalMs: opt.ms })}
                  className="py-1.5 rounded-lg num text-xs font-medium cursor-pointer transition-colors"
                  style={{
                    background: active ? '#6366f1' : 'transparent',
                    color: active ? '#ffffff' : 'var(--fg-secondary)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. 版本与更新 */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span
              className="w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0"
              style={{ background: 'rgba(16, 185, 129, 0.14)', color: '#10b981' }}
            >
              <Sparkles size={15} />
            </span>
            <div>
              <div className="font-semibold">版本与更新</div>
              <div className="num text-[11px] mt-0.5" style={{ color: 'var(--fg-muted)' }}>
                agy-trace v{version}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onCheckUpdate}
            disabled={checkingUpdate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{
              background: 'rgba(16, 185, 129, 0.14)',
              color: '#059669',
              border: '1px solid rgba(16, 185, 129, 0.35)',
            }}
          >
            <RefreshCw size={12} className={checkingUpdate ? 'animate-spin' : ''} />
            <span>{checkingUpdate ? '检查中…' : '检查更新'}</span>
          </button>
        </div>

        {updateInfo && (
          <div
            className="px-3 py-2 rounded-lg text-[11px] flex items-center justify-between gap-2"
            style={{
              background: updateInfo.hasUpdate
                ? 'rgba(16, 185, 129, 0.12)'
                : 'var(--bg-subtle)',
              color: updateInfo.hasUpdate ? '#059669' : 'var(--fg-secondary)',
            }}
          >
            <span className="truncate">
              {updateInfo.error
                ? updateInfo.error
                : updateInfo.hasUpdate
                  ? `发现新版本 v${updateInfo.latestVersion}`
                  : `已是最新版本 v${updateInfo.currentVersion}`}
            </span>
            {updateInfo.hasUpdate && updateInfo.releaseUrl && (
              <button
                type="button"
                onClick={() => onOpenRelease(updateInfo.releaseUrl)}
                className="inline-flex items-center gap-1 font-medium shrink-0 cursor-pointer underline"
              >
                <span>前往下载</span>
                <ExternalLink size={11} />
              </button>
            )}
          </div>
        )}

        <div
          className="pt-2.5 flex items-center justify-between gap-3"
          style={{ borderTop: '1px solid var(--line-subtle)' }}
        >
          <div>
            <div>自动检查更新</div>
            <div className="text-[11px] mt-0.5" style={{ color: 'var(--fg-muted)' }}>
              开启后仅在检查版本时访问 GitHub Releases
            </div>
          </div>
          <ToggleSwitch
            label="自动检查更新"
            checked={settings.autoCheckUpdate}
            accent="#10b981"
            onChange={(v) => onUpdate({ autoCheckUpdate: v })}
          />
        </div>
      </div>
    </div>
  );
}
