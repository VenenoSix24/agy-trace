import { Minus, Plus } from 'lucide-react';
import type { InlineStatusStyle, TraceSettings } from '../../shared/types';

interface SettingsViewProps {
  settings: TraceSettings;
  onUpdate: (patch: Partial<TraceSettings>) => void;
}

const REFRESH_OPTIONS = [
  { ms: 1000, label: '1s' },
  { ms: 2000, label: '2s' },
  { ms: 3000, label: '3s' },
  { ms: 5000, label: '5s' },
  { ms: 10000, label: '10s' },
];

const STYLE_OPTIONS: { id: InlineStatusStyle; label: string; preview: string }[] = [
  {
    id: 'icon',
    label: '图标版',
    preview: 'Neon · ⚡ 速度 64.5 t/s · ⏱ 首字 0.82s · ♻ 缓存 86% · ◉ 上下文 42% · Σ 总计 42.6k',
  },
  {
    id: 'text',
    label: '文字版',
    preview: 'Neon · 首字 0.82s · 64.5 t/s · 缓存 86% · 上下文 42% · 总 42.6k',
  },
];

const THRESHOLD_TICKS = [3, 4, 5, 6, 7, 8, 9, 10];

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}

/** 现代胶囊拨动开关 */
function ToggleSwitch({ checked, onChange, label }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer"
      style={{
        background: checked ? 'var(--accent-info)' : 'var(--bg-subtle)',
        border: `1px solid ${checked ? 'var(--accent-info)' : 'var(--line-primary)'}`,
      }}
    >
      <span
        className="inline-block h-4 w-4 rounded-full bg-white shadow transition-transform duration-200"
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
  step?: number;
  onChange: (next: number) => void;
}

/** 带增减步进按钮的现代数字微调器 */
function PctStepper({ label, value, min, max, step = 5, onChange }: StepperProps) {
  return (
    <div
      className="p-2.5 rounded-xl space-y-2"
      style={{ background: 'var(--bg-subtle)' }}
    >
      <div className="text-[11px]" style={{ color: 'var(--fg-secondary)' }}>
        {label}
      </div>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onChange(Math.max(min, value - step))}
          disabled={value <= min}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-35"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--line-primary)',
            color: 'var(--fg-primary)',
          }}
        >
          <Minus size={13} />
        </button>
        <span className="num text-sm font-semibold">{value}%</span>
        <button
          type="button"
          onClick={() => onChange(Math.min(max, value + step))}
          disabled={value >= max}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-35"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--line-primary)',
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
export function SettingsView({ settings, onUpdate }: SettingsViewProps) {
  const thresholdPct = ((settings.loopBreakerThreshold - 3) / (10 - 3)) * 100;
  const activeStyle =
    STYLE_OPTIONS.find((o) => o.id === settings.inlineStatusStyle) || STYLE_OPTIONS[0];

  return (
    <div className="space-y-3 text-xs">
      {/* 对话末尾 0-Token 状态条 */}
      <div className="card p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="font-semibold">对话末尾状态条</div>
            <div className="text-[11px] mt-0.5" style={{ color: 'var(--fg-muted)' }}>
              新回复末尾附一行 0-Token 指标（不发送给模型）
            </div>
          </div>
          <ToggleSwitch
            label="对话末尾状态条"
            checked={settings.inlineStatusEnabled}
            onChange={(v) => onUpdate({ inlineStatusEnabled: v })}
          />
        </div>

        <div
          className="pt-3 space-y-2.5"
          style={{
            borderTop: '1px solid var(--line-subtle)',
            opacity: settings.inlineStatusEnabled ? 1 : 0.55,
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span style={{ color: 'var(--fg-secondary)' }}>显示样式</span>
            <div
              className="inline-flex p-0.5 rounded-lg gap-0.5"
              style={{ background: 'var(--bg-subtle)', border: '1px solid var(--line-primary)' }}
            >
              {STYLE_OPTIONS.map((opt) => {
                const active = settings.inlineStatusStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ inlineStatusStyle: opt.id })}
                    className="px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors"
                    style={{
                      background: active ? 'var(--bg-card)' : 'transparent',
                      color: active ? 'var(--fg-primary)' : 'var(--fg-muted)',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div
            className="px-2.5 py-1.5 rounded-lg num text-[11px] truncate"
            style={{ background: 'var(--bg-subtle)', color: 'var(--fg-secondary)' }}
            title={activeStyle.preview}
          >
            {activeStyle.preview}
          </div>
          <div className="text-[10px]" style={{ color: 'var(--fg-muted)' }}>
            切换后对下一次新回复立即生效，不改动历史消息
          </div>
        </div>
      </div>

      {/* 连续相同报错提醒 */}
      <div className="card p-4 space-y-3.5">
        <div className="font-semibold">连续相同报错提醒</div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--fg-secondary)' }}>触发阈值</span>
            <span
              className="num text-[11px] font-semibold px-2 py-0.5 rounded-md"
              style={{ background: 'var(--surface-info)', color: 'var(--accent-info)' }}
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
              background: `linear-gradient(to right, var(--accent-info) 0%, var(--accent-info) ${thresholdPct}%, var(--bg-subtle) ${thresholdPct}%, var(--bg-subtle) 100%)`,
            }}
          />
          <div className="grid grid-cols-8 num text-[10px] pt-0.5">
            {THRESHOLD_TICKS.map((n) => {
              const isSelected = settings.loopBreakerThreshold === n;
              const align =
                n === 3 ? 'text-left' : n === 10 ? 'text-right' : 'text-center';
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => onUpdate({ loopBreakerThreshold: n })}
                  className={`${align} cursor-pointer transition-colors`}
                  style={{
                    color: isSelected ? 'var(--accent-info)' : 'var(--fg-muted)',
                    fontWeight: isSelected ? 600 : 400,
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
            onChange={(v) => onUpdate({ loopBreakerInjectHint: v })}
          />
        </div>
      </div>

      {/* 上下文警戒与刷新频率 */}
      <div className="card p-4 space-y-3.5">
        <div className="font-semibold">上下文阈值与刷新</div>

        <div className="grid grid-cols-2 gap-2.5">
          <PctStepper
            label="预警变黄"
            value={settings.contextWarnPct}
            min={40}
            max={Math.min(90, settings.contextDangerPct - 5)}
            onChange={(v) => onUpdate({ contextWarnPct: v })}
          />
          <PctStepper
            label="警戒变红"
            value={settings.contextDangerPct}
            min={Math.max(50, settings.contextWarnPct + 5)}
            max={95}
            onChange={(v) => onUpdate({ contextDangerPct: v })}
          />
        </div>

        <div className="pt-2 space-y-2" style={{ borderTop: '1px solid var(--line-subtle)' }}>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--fg-secondary)' }}>自动刷新频率</span>
            <span className="num text-[11px]" style={{ color: 'var(--fg-muted)' }}>
              每 {(settings.refreshIntervalMs / 1000).toFixed(0)} 秒
            </span>
          </div>
          <div
            className="grid grid-cols-5 p-0.5 rounded-xl gap-0.5"
            style={{ background: 'var(--bg-subtle)', border: '1px solid var(--line-primary)' }}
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
                    background: active ? 'var(--bg-card)' : 'transparent',
                    color: active ? 'var(--fg-primary)' : 'var(--fg-muted)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
