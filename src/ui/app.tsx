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
    activeTab,
    setActiveTab,
    selectedSessionId,
    handleSelectSession,
    range,
    handleSelectRange,
    snapshot,
    snapshotStale,
    unbound,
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
    <div className="trace-panel" data-density={settings.compactLayout ? 'compact' : 'regular'}>
      <header className="panel-header">
        <span className="wordmark">agy-trace</span>
        <nav aria-label="插件导航">
          {TABS.map(({ id, label, Icon }) => (
            <button key={id} type="button" disabled={startupError || loading}
              aria-current={activeTab === id ? 'page' : undefined} onClick={() => handleTabChange(id)}>
              <Icon size={14} aria-hidden="true" />{label}
            </button>
          ))}
        </nav>
      </header>

      {notice && (
        <div
          role="status"
          className="fixed bottom-3 left-1/2 -translate-x-1/2 z-50 pointer-events-none w-max max-w-[92%] px-3 py-1.5 rounded-xl text-[11px] font-medium text-center leading-snug"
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
        <div role="status" className="card p-6 text-center text-xs" style={{ color: 'var(--fg-muted)' }}>
          正在读取本地会话数据…
        </div>
      ) : startupError || (activeTab === 'session' && !snapshot) ? (
        <div className="card p-6 text-center text-xs space-y-3">
          <div>{startupError ? '无法连接插件或读取设置' : unbound ? '当前页面尚未关联会话' : '无法读取当前会话'}</div>
          <button type="button" className="link-button" onClick={retry}>重试</button>
        </div>
      ) : activeTab === 'session' && snapshot ? (
        <SessionView
          snapshot={snapshot}
          stale={snapshotStale}
          advancedMetrics={settings.advancedMetrics}
          hideTitles={settings.hideTitles}
          sessions={sessions}
          selectedSessionId={selectedSessionId}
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
          onOpenLink={(url) => void openExternalUrl(url)}
        />
      )}
    </div>
  );
}
