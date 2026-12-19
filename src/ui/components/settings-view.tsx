import { useState } from 'react';
import { Copy, ExternalLink, Minus, Plus, RefreshCw } from 'lucide-react';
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
  onClearToolStats: () => void;
  onUpdate: (patch: Partial<TraceSettings>) => void;
  onCheckUpdate: () => void;
  onCopyUpdateCmd: () => void;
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
  { id: 'cache', label: '缓存', icon: '📦', sample: '86%' },
  { id: 'context', label: '上下文', icon: '📊', sample: '42%' },
  { id: 'turnTokens', label: '用量', icon: '🪙', sample: '1.2k' },
];

const THRESHOLD_TICKS = [3, 4, 5, 6, 7, 8, 9, 10];

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}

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
        background: checked ? '#3b82f6' : 'var(--line-primary)',
      }}
    >
      <span
        className="inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-200"
        style={{
          transform: checked ? 'translateX(20px)' : 'translateX(2px)',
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
  onChange: (next: number) => void;
}

function PctStepper({ label, value, min, max, accent, onChange }: StepperProps) {
  return (
    <div
      className="p-3 rounded-xl space-y-2"
      style={{ background: 'var(--bg-subtle)', border: '1px solid var(--line-subtle)' }}
    >
      <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--fg-secondary)' }}>
        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: accent }} />
        <span>{label}</span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onChange(Math.max(min, value - 5))}
          disabled={value <= min}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-35 transition-opacity hover:opacity-80"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--line-primary)',
            color: 'var(--fg-primary)',
          }}
        >
          <Minus size={13} />
        </button>
        <span className="num text-sm font-semibold" style={{ color: 'var(--fg-primary)' }}>
          {value}%
        </span>
        <button
          type="button"
          onClick={() => onChange(Math.min(max, value + 5))}
          disabled={value >= max}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-35 transition-opacity hover:opacity-80"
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
export function SettingsView({
  settings,
  version,
  updateInfo,
  checkingUpdate,
  onUpdate,
  onClearToolStats,
  onCheckUpdate,
  onCopyUpdateCmd,
  onOpenRelease,
}: SettingsViewProps) {
  const [confirmClear, setConfirmClear] = useState(false);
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
    .map((m) =>
      settings.inlineStatusStyle === 'icon'
        ? `${m.icon} ${m.label} ${m.sample}`
        : `${m.label} ${m.sample}`,
    )
    .join(' · ');

  return (
    <div className="space-y-3 text-xs">
      {/* 1. 对话末尾 0-Token 状态条 */}
      <div className="card p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="font-semibold">对话末尾状态条</div>
            <div className="text-[11px] mt-0.5" style={{ color: 'var(--fg-muted)' }}>
              0-Token 状态条按整轮统计，包含工具调用前后的模型请求
            </div>
          </div>
          <ToggleSwitch
            label="对话末尾状态条"
            checked={settings.inlineStatusEnabled}
            onChange={(v) => onUpdate({ inlineStatusEnabled: v })}
          />
        </div>

        <div
          className="pt-3.5 space-y-3.5"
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
                background: 'var(--bg-subtle)',
                border: '1px solid var(--line-subtle)',
              }}
            >
              {(['icon', 'text'] as InlineStatusStyle[]).map((styleId) => {
                const active = settings.inlineStatusStyle === styleId;
                return (
                  <button
                    key={styleId}
                    type="button"
                    onClick={() => onUpdate({ inlineStatusStyle: styleId })}
                    className="px-3 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors"
                    style={{
                      background: active ? '#3b82f6' : 'transparent',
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
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--fg-secondary)' }}>显示指标</span>
              <span className="num text-[10px]" style={{ color: 'var(--fg-muted)' }}>
                已选 {selectedSet.size}/{METRIC_CHIPS.length}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {METRIC_CHIPS.map((chip) => {
                const active = selectedSet.has(chip.id);
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => toggleMetric(chip.id)}
                    className="py-1.5 rounded-lg text-[11px] font-medium text-center cursor-pointer transition-colors"
                    style={
                      active
                        ? {
                            background: 'rgba(59, 130, 246, 0.14)',
                            color: '#3b82f6',
                            border: '1px solid rgba(59, 130, 246, 0.32)',
                          }
                        : {
                            background: 'var(--bg-subtle)',
                            color: 'var(--fg-muted)',
                            border: '1px solid var(--line-subtle)',
                          }
                    }
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 独立预览框 */}
          <div
            className="p-2.5 rounded-xl space-y-1.5"
            style={{
              background: 'var(--bg-subtle)',
              border: '1px solid var(--line-subtle)',
            }}
          >
            <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--fg-muted)' }}>
              <span>效果预览</span>
              <span>新回复生效</span>
            </div>
            <div className="flex items-start gap-1.5 font-mono text-[11px] leading-relaxed">
              <span
                className="px-1.5 py-0.5 rounded font-bold shrink-0"
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--line-primary)',
                  color: 'var(--fg-primary)',
                }}
              >
                TRACE
              </span>
              <span
                className="px-2 py-0.5 rounded flex-1 min-w-0 break-words"
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--line-subtle)',
                  color: 'var(--fg-primary)',
                }}
              >
                {previewText}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. 连续相同报错提醒 */}
      <div className="card p-4 space-y-3.5">
        <div className="font-semibold">连续相同报错提醒</div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--fg-secondary)' }}>触发阈值</span>
            <span className="num text-xs font-semibold" style={{ color: 'var(--accent-info)' }}>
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
              background: `linear-gradient(to right, #3b82f6 0%, #3b82f6 ${thresholdPct}%, var(--line-primary) ${thresholdPct}%, var(--line-primary) 100%)`,
            }}
          />
          <div className="relative h-4 num text-[10px]">
            {THRESHOLD_TICKS.map((n, idx) => {
              const isSelected = settings.loopBreakerThreshold === n;
              const ratio = idx / (THRESHOLD_TICKS.length - 1);
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => onUpdate({ loopBreakerThreshold: n })}
                  className="absolute top-0 -translate-x-1/2 cursor-pointer transition-colors px-0.5"
                  style={{
                    left: `calc(8px + (100% - 16px) * ${ratio})`,
                    color: isSelected ? '#3b82f6' : 'var(--fg-muted)',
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
              关闭时仅在面板标红显示
            </div>
          </div>
          <ToggleSwitch
            label="触发时提醒模型更换思路"
            checked={settings.loopBreakerInjectHint}
            onChange={(v) => onUpdate({ loopBreakerInjectHint: v })}
          />
        </div>
      </div>

      {/* 3. 上下文阈值与刷新频率 */}
      <div className="card p-4 space-y-3.5">
        <div className="font-semibold">上下文阈值与刷新</div>

        <div className="grid grid-cols-2 gap-2.5">
          <PctStepper
            label="预警变黄"
            value={settings.contextWarnPct}
            min={40}
            max={Math.min(90, settings.contextDangerPct - 5)}
            accent="#f59e0b"
            onChange={(v) => onUpdate({ contextWarnPct: v })}
          />
          <PctStepper
            label="警戒变红"
            value={settings.contextDangerPct}
            min={Math.max(50, settings.contextWarnPct + 5)}
            max={95}
            accent="#ef4444"
            onChange={(v) => onUpdate({ contextDangerPct: v })}
          />
        </div>

        <div className="pt-2.5 space-y-2" style={{ borderTop: '1px solid var(--line-subtle)' }}>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--fg-secondary)' }}>自动刷新频率</span>
            <span className="num text-[11px]" style={{ color: 'var(--fg-muted)' }}>
              每 {(settings.refreshIntervalMs / 1000).toFixed(0)} 秒
            </span>
          </div>
          <div
            className="grid grid-cols-5 p-0.5 rounded-lg gap-0.5"
            style={{
              background: 'var(--bg-subtle)',
              border: '1px solid var(--line-subtle)',
            }}
          >
            {REFRESH_OPTIONS.map((opt) => {
              const active = settings.refreshIntervalMs === opt.ms;
              return (
                <button
                  key={opt.ms}
                  type="button"
                  onClick={() => onUpdate({ refreshIntervalMs: opt.ms })}
                  className="py-1.5 rounded-md num text-xs font-medium cursor-pointer transition-colors"
                  style={{
                    background: active ? '#3b82f6' : 'transparent',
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

      <div className="card p-4 space-y-3.5">
        <div className="font-semibold">数据来源与隐私</div>
        <div className="flex items-center justify-between gap-3">
          <div>
            <div>高级性能指标</div>
            <div className="text-[11px] mt-1" style={{ color: 'var(--fg-muted)' }}>
              只读使用本机会话数据库。关闭后仅使用日志和 Hooks 统计，部分指标与历史会话可能不可用。
            </div>
          </div>
          <ToggleSwitch label="高级性能指标" checked={settings.advancedMetrics}
            onChange={(advancedMetrics) => onUpdate({ advancedMetrics })} />
        </div>
        <div className="flex items-center justify-between gap-3">
          <span>隐藏面板中的对话标题</span>
          <ToggleSwitch label="隐藏面板中的对话标题" checked={settings.hideTitles}
            onChange={(hideTitles) => onUpdate({ hideTitles })} />
        </div>
        {confirmClear ? (
          <div className="space-y-2">
            <div>清空插件采集的工具次数、耗时和报错记录？此操作无法撤销。保留设置和 Antigravity 会话，日志中的调用次数仍可显示。</div>
            <div className="flex gap-4">
              <button type="button" onClick={() => setConfirmClear(false)}>取消</button>
              <button type="button" style={{ color: 'var(--accent-danger)' }}
                onClick={() => { setConfirmClear(false); onClearToolStats(); }}>确认清空</button>
            </div>
          </div>
        ) : (
          <button type="button" style={{ color: 'var(--accent-danger)' }}
            onClick={() => setConfirmClear(true)}>清空插件工具统计和报错记录</button>
        )}
      </div>

      {/* 4. 版本与更新 */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="font-semibold">版本与更新</div>
            <div className="num text-[11px] mt-0.5" style={{ color: 'var(--fg-muted)' }}>
              agy-trace v{version}
            </div>
          </div>

          <button
            type="button"
            onClick={onCheckUpdate}
            disabled={checkingUpdate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-opacity hover:opacity-85 disabled:opacity-50"
            style={{
              background: 'var(--bg-subtle)',
              color: 'var(--fg-primary)',
              border: '1px solid var(--line-primary)',
            }}
          >
            <RefreshCw size={12} className={checkingUpdate ? 'animate-spin' : ''} />
            <span>{checkingUpdate ? '检查中…' : '检查更新'}</span>
          </button>
        </div>

        {updateInfo && (
          <div
            className="px-3 py-2 rounded-lg text-[11px] space-y-2"
            style={{
              background: updateInfo.hasUpdate
                ? 'rgba(16, 185, 129, 0.12)'
                : 'var(--bg-subtle)',
              color: updateInfo.hasUpdate ? '#10b981' : 'var(--fg-secondary)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium">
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
                  <span>发布页</span>
                  <ExternalLink size={11} />
                </button>
              )}
            </div>
            {updateInfo.hasUpdate && (
              <div
                className="flex items-center justify-between gap-2 px-2 py-1 rounded-md font-mono text-[10px]"
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--line-subtle)',
                  color: 'var(--fg-primary)',
                }}
              >
                <span className="truncate">npx agy-trace install</span>
                <button
                  type="button"
                  onClick={onCopyUpdateCmd}
                  className="inline-flex items-center gap-1 shrink-0 cursor-pointer hover:opacity-80"
                  style={{ color: '#3b82f6' }}
                >
                  <Copy size={11} />
                  <span>复制</span>
                </button>
              </div>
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
              打开面板时检查，优先访问 npm，必要时访问 GitHub
            </div>
          </div>
          <ToggleSwitch
            label="自动检查更新"
            checked={settings.autoCheckUpdate}
            onChange={(v) => onUpdate({ autoCheckUpdate: v })}
          />
        </div>
      </div>
    </div>
  );
}
