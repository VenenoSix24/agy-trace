import type { TraceSettings } from '../../shared/types';

interface SettingsViewProps {
  settings: TraceSettings;
  onUpdate: (patch: Partial<TraceSettings>) => void;
}

/** 插件设置视图 */
export function SettingsView({ settings, onUpdate }: SettingsViewProps) {
  return (
    <div className="space-y-3 text-xs">
      <div className="card p-3.5 space-y-3">
        <div className="font-medium">对话状态条</div>

        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <div>
            <div>对话末尾 0-Token 状态条</div>
            <div className="text-[11px] mt-0.5" style={{ color: 'var(--fg-muted)' }}>
              每轮回复后附加一行紧凑指标（不发送给模型）
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.inlineStatusEnabled}
            onChange={(e) => onUpdate({ inlineStatusEnabled: e.target.checked })}
            className="w-4 h-4 accent-blue-500 cursor-pointer shrink-0"
          />
        </label>
      </div>

      <div className="card p-3.5 space-y-3">
        <div className="font-medium">连续相同报错提醒</div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span>触发阈值（连续相同报错次数）</span>
            <span className="num font-semibold">{settings.loopBreakerThreshold} 次</span>
          </div>
          <input
            type="range"
            min={3}
            max={10}
            step={1}
            value={settings.loopBreakerThreshold}
            onChange={(e) => onUpdate({ loopBreakerThreshold: Number(e.target.value) })}
            className="w-full accent-blue-500 cursor-pointer"
          />
        </div>

        <label className="flex items-center justify-between gap-3 cursor-pointer pt-1">
          <div>
            <div>触发时提醒模型更换思路</div>
            <div className="text-[11px] mt-0.5" style={{ color: 'var(--fg-muted)' }}>
              关闭时仅在右侧面板标红显示
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.loopBreakerInjectHint}
            onChange={(e) => onUpdate({ loopBreakerInjectHint: e.target.checked })}
            className="w-4 h-4 accent-blue-500 cursor-pointer shrink-0"
          />
        </label>
      </div>

      <div className="card p-3.5 space-y-3">
        <div className="font-medium">上下文警戒与刷新</div>

        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span style={{ color: 'var(--fg-secondary)' }}>预警阈值 (%)</span>
            <input
              type="number"
              min={40}
              max={90}
              value={settings.contextWarnPct}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 40 && v <= 90) onUpdate({ contextWarnPct: v });
              }}
              className="w-full px-2 py-1 rounded-md num"
              style={{
                background: 'var(--bg-subtle)',
                color: 'var(--fg-primary)',
                border: '1px solid var(--line-primary)',
              }}
            />
          </label>
          <label className="space-y-1">
            <span style={{ color: 'var(--fg-secondary)' }}>警戒阈值 (%)</span>
            <input
              type="number"
              min={50}
              max={98}
              value={settings.contextDangerPct}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 50 && v <= 98) onUpdate({ contextDangerPct: v });
              }}
              className="w-full px-2 py-1 rounded-md num"
              style={{
                background: 'var(--bg-subtle)',
                color: 'var(--fg-primary)',
                border: '1px solid var(--line-primary)',
              }}
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span>自动刷新间隔</span>
            <span className="num font-semibold">{(settings.refreshIntervalMs / 1000).toFixed(1)}s</span>
          </div>
          <input
            type="range"
            min={1000}
            max={10000}
            step={500}
            value={settings.refreshIntervalMs}
            onChange={(e) => onUpdate({ refreshIntervalMs: Number(e.target.value) })}
            className="w-full accent-blue-500 cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
}
