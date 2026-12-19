import { Activity, BarChart3, Settings } from 'lucide-react';
import { useTraceApp, type ActiveTab } from './hooks/use-trace-app';
import { SessionView } from './components/session-view';
import { OverviewView } from './components/overview-view';
import { SettingsView } from './components/settings-view';

const TABS: { id: ActiveTab; label: string; Icon: typeof Activity }[] = [
  { id: 'session', label: '当前会话', Icon: Activity },
  { id: 'overview', label: '用量总览', Icon: BarChart3 },
  { id: 'settings', label: '设置', Icon: Settings },
];

export function App() {
  const {
    canMessage,
    activeTab,
    setActiveTab,
    selectedSessionId,
    handleSelectSession,
    range,
    handleSelectRange,
    snapshot,
    sessions,
    overview,
    settings,
    version,
    updateInfo,
    checkingUpdate,
    retry,
    startupError,
    overviewError,
    loading,
    refreshing,
    notice,
    refreshSnapshot,
    loadSessions,
    refreshOverview,
    updateSettings,
    triggerCompact,
    copyUpdateCommand,
    clearLoopAlert,
    clearToolStats,
    checkUpdate,
    openExternalUrl,
  } = useTraceApp();

  const handleTabChange = (next: ActiveTab) => {
    setActiveTab(next);
    if (next === 'overview' && activeTab === 'overview') void refreshOverview();
    if (next === 'session') void refreshSnapshot();
  };

  return (
    <div className="min-h-screen p-3 max-w-2xl mx-auto space-y-3">
      {/* 顶部导航栏 */}
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-sm font-semibold tracking-tight">agy-trace</span>
        </div>
        <nav
          className="inline-flex p-0.5 rounded-lg gap-0.5"
          style={{ background: 'var(--bg-subtle)', border: '1px solid var(--line-primary)' }}
        >
          {TABS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                disabled={startupError || loading}
                onClick={() => handleTabChange(id)}
                className="px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                style={{
                  background: active ? 'var(--bg-card)' : 'transparent',
                  color: active ? 'var(--fg-primary)' : 'var(--fg-muted)',
                }}
              >
                <Icon size={13} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {notice && (
        <div
          className="fixed top-3 left-1/2 -translate-x-1/2 z-50 pointer-events-none max-w-[92%] px-3 py-1.5 rounded-xl text-[11px] font-medium text-center leading-snug"
          style={{
            background: 'var(--bg-card)',
            color: 'var(--fg-primary)',
            border: '1px solid var(--line-primary)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          {notice}
        </div>
      )}

      {loading && !snapshot ? (
        <div className="card p-6 text-center text-xs" style={{ color: 'var(--fg-muted)' }}>
          正在读取本地会话数据…
        </div>
      ) : startupError || (activeTab === 'session' && !snapshot) ? (
        <div className="card p-6 text-center text-xs space-y-3">
          <div>{startupError ? '无法连接插件或读取设置' : '无法读取当前会话'}</div>
          <button type="button" onClick={retry}>重试</button>
        </div>
      ) : activeTab === 'session' && snapshot ? (
        <SessionView
          snapshot={snapshot}
          hideTitles={settings.hideTitles}
          sessions={sessions}
          selectedSessionId={selectedSessionId}
          canCompact={canMessage}
          refreshing={refreshing}
          onSelectSession={handleSelectSession}
          onLoadSessions={() => void loadSessions()}
          onRefresh={() => void refreshSnapshot(undefined, true)}
          onCompact={() => void triggerCompact()}
          onClearLoopAlert={() => void clearLoopAlert()}
        />
      ) : activeTab === 'overview' ? (
        <OverviewView
          error={overviewError}
          overview={overview}
          range={range}
          refreshing={refreshing}
          onChangeRange={handleSelectRange}
          onRefresh={() => void refreshOverview(range, true)}
        />
      ) : (
        <SettingsView
          settings={settings}
          version={version}
          updateInfo={updateInfo}
          checkingUpdate={checkingUpdate}
          onClearToolStats={() => void clearToolStats()}
          onUpdate={(patch) => void updateSettings(patch)}
          onCheckUpdate={() => void checkUpdate(true)}
          onCopyUpdateCmd={() => void copyUpdateCommand()}
          onOpenRelease={(url) => void openExternalUrl(url)}
        />
      )}
    </div>
  );
}
