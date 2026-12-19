import { version as buildVersion } from '../../../package.json';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import {
  DEFAULT_SETTINGS,
  type OverviewSummary,
  type SessionSnapshot,
  type SessionSummaryItem,
  type TimeRange,
  type TraceSettings,
  type UpdateCheckResult,
} from '../../shared/types';

// 管理 MCP App 宿主桥接、定时刷新与配置同步

export type ActiveTab = 'session' | 'overview' | 'settings';

interface InitialPayload {
  view?: 'session' | 'overview';
  selectedSessionId?: string;
  snapshot?: SessionSnapshot;
  overview?: OverviewSummary;
  settings?: TraceSettings;
  version?: string;
}

function syncHostTheme(ctx?: ReturnType<App['getHostContext']>): void {
  if (!ctx) return;
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.setAttribute('data-theme', ctx.theme);
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
}

export function useTraceApp() {
  const appRef = useRef<App | null>(null);
  const requests = useRef({ snapshot: 0, overview: 0, sessions: 0 });
  const pendingSnapshot = useRef<number | null>(null);
  const selection = useRef('');
  const confirmed = useRef(DEFAULT_SETTINGS);
  const writes = useRef(Promise.resolve());
  const lastWrite = useRef(0);
  const [attempt, setAttempt] = useState(0);
  const [startupError, setStartupError] = useState(false);
  const [overviewError, setOverviewError] = useState(false);
  const noticeTimerRef = useRef<number | null>(null);

  const [connected, setConnected] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('session');
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [range, setRange] = useState<TimeRange>('day');

  const [snapshot, storeSnapshot] = useState<SessionSnapshot | null>(null);
  const [snapshotStale, setSnapshotStale] = useState(false);
  const setSnapshot = useCallback((value: SessionSnapshot | null) => {
    storeSnapshot(value);
    setSnapshotStale(false);
  }, []);
  const [sessions, setSessions] = useState<SessionSummaryItem[]>([]);
  const [overview, setOverview] = useState<OverviewSummary | null>(null);
  const [settings, setSettings] = useState<TraceSettings>(DEFAULT_SETTINGS);
  const [version, setVersion] = useState(buildVersion);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState('');

  const flashNotice = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice('');
      noticeTimerRef.current = null;
    }, 2400);
  }, []);

  const callTool = useCallback(
    async <T,>(name: string, args: Record<string, unknown> = {}): Promise<T | null> => {
      const app = appRef.current;
      if (!app) return null;
      try {
        const res = await app.callServerTool({ name, arguments: args });
        return (res?.structuredContent as T) || null;
      } catch {
        return null;
      }
    },
    [],
  );

  const refreshSnapshot = useCallback(
    async (convId?: string, manual = false) => {
      if (!manual && convId === undefined && pendingSnapshot.current === requests.current.snapshot) return;
      const seq = ++requests.current.snapshot;
      pendingSnapshot.current = seq;
      if (manual) setRefreshing(true);
      try {
        const target = convId ?? selection.current;
        const res = await callTool<{ snapshot?: SessionSnapshot }>(
          'get_snapshot',
          target ? { conversationId: target } : {},
        );
        if (seq !== requests.current.snapshot) return;
        setLoading(false);
        if (res?.snapshot && (!target || res.snapshot.conversationId === target)) {
          setSnapshot(res.snapshot);
          if (manual) flashNotice('已刷新');
          return true;
        }
        setSnapshotStale(true);
        if (manual || convId !== undefined) flashNotice('会话读取失败，请重试');
        return false;
      } finally {
        if (pendingSnapshot.current === seq) pendingSnapshot.current = null;
        if (manual) window.setTimeout(() => setRefreshing(false), 300);
      }
    },
    [callTool, flashNotice],
  );

  const loadSessions = useCallback(async () => {
    const seq = ++requests.current.sessions;
    const res = await callTool<{ sessions?: SessionSummaryItem[] }>('list_sessions');
    if (seq === requests.current.sessions && res?.sessions) setSessions(res.sessions);
  }, [callTool]);

  const refreshOverview = useCallback(
    async (nextRange?: TimeRange, manual = false) => {
      const seq = ++requests.current.overview;
      setOverviewError(false);
      if (manual) setRefreshing(true);
      try {
        const targetRange = nextRange ?? range;
        const res = await callTool<{ overview?: OverviewSummary }>('get_overview', {
          range: targetRange,
        });
        if (seq !== requests.current.overview) return;
        if (res?.overview?.range === targetRange) {
          setOverview(res.overview);
          if (manual) flashNotice('已刷新');
        } else {
          setOverviewError(true);
          flashNotice('总览读取失败，请重试');
        }
      } finally {
        if (manual) window.setTimeout(() => setRefreshing(false), 300);
      }
    },
    [callTool, flashNotice, range],
  );

  const invalidateStats = useCallback(() => {
    requests.current.sessions++;
    requests.current.overview++;
    requests.current.snapshot++;
    setOverview(null);
    setOverviewError(false);
    setSessions([]);
    void refreshSnapshot();
  }, [refreshSnapshot]);

  useEffect(() => {
    if (activeTab !== 'overview') {
      setOverview(null);
      setOverviewError(false);
      requests.current.overview++;
    } else if (connected && !overview && !overviewError && !startupError) {
      void refreshOverview();
    }
  }, [activeTab, overview, overviewError, refreshOverview, connected, startupError]);

  const updateSettings = useCallback(
    (patch: Partial<TraceSettings>) => {
      const seq = ++lastWrite.current;
      const privacy = 'hideTitles' in patch || 'advancedMetrics' in patch;
      if (!privacy && !('autoCheckUpdate' in patch)) setSettings((prev) => ({ ...prev, ...patch }));
      writes.current = writes.current.then(async () => {
        const res = await callTool<{ settings?: TraceSettings }>('update_settings', patch);
        if (res?.settings) {
          confirmed.current = res.settings;
          if (privacy) invalidateStats();
        } else {
          flashNotice('设置未保存，请重试');
        }
        if (seq !== lastWrite.current) return;
        setSettings(confirmed.current);
        if (res?.settings) {
          flashNotice('设置已保存');
          if (!privacy) void refreshSnapshot();
        }
      });
      return writes.current;
    },
    [callTool, flashNotice, refreshSnapshot, invalidateStats],
  );

  const copyText = useCallback(
    async (text: string, okTip: string, fallbackTip: string) => {
      try {
        await navigator.clipboard.writeText(text);
        flashNotice(okTip);
        return;
      } catch {
        // iframe 剪贴板受限时回退 execCommand
      }
      const textarea = document.createElement('textarea');
      try {
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        flashNotice(document.execCommand('copy') ? okTip : fallbackTip);
      } catch {
        flashNotice(fallbackTip);
      } finally {
        textarea.remove();
      }
    },
    [flashNotice],
  );

  const triggerCompact = useCallback(async () => {
    await copyText(
      '/compact',
      '已复制 /compact，请粘贴到输入框并选择压缩选项',
      '请在输入框输入 /compact 并选择压缩选项',
    );
  }, [copyText]);

  const copyUpdateCommand = useCallback(async () => {
    await copyText(
      'npx agy-trace install',
      '已复制 npx agy-trace install，在终端运行即可更新',
      '请在终端运行 npx agy-trace install 更新',
    );
  }, [copyText]);

  const checkUpdate = useCallback(
    async (manual = true) => {
      setCheckingUpdate(true);
      try {
        const res = await callTool<{ update?: UpdateCheckResult }>('check_update', { automatic: !manual });
        if (res?.update) {
          setUpdateInfo(res.update);
          if (res.update.currentVersion) setVersion(res.update.currentVersion);
          if (manual) {
            if (res.update.error) flashNotice(res.update.error);
            else if (res.update.hasUpdate) flashNotice(`发现新版本 v${res.update.latestVersion}`);
            else flashNotice('当前已是最新版本');
          }
        } else if (manual) {
          flashNotice('无法检查更新，请重试');
        }
      } finally {
        setCheckingUpdate(false);
      }
    },
    [callTool, flashNotice],
  );

  useEffect(() => {
    if (connected && settings.autoCheckUpdate) void checkUpdate(false);
  }, [connected, settings.autoCheckUpdate, checkUpdate]);

  const openExternalUrl = useCallback(async (url: string) => {
    if (!url) return;
    const app = appRef.current;
    try {
      await app?.openLink({ url });
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }, []);

  const clearToolStats = useCallback(async () => {
    const res = await callTool<{ cleared: boolean }>('clear_tool_stats', { confirmed: true });
    if (!res?.cleared) return flashNotice('清理失败，请检查面板连接');
    invalidateStats();
    flashNotice('已清空插件工具统计和报错记录');
  }, [callTool, flashNotice, invalidateStats]);

  const clearLoopAlert = useCallback(async () => {
    const seq = ++requests.current.snapshot;
    const convId = snapshot?.conversationId || selectedSessionId;
    const res = await callTool<{ snapshot?: SessionSnapshot }>('reset_loop_alert', {
      conversationId: convId,
    });
    if (seq === requests.current.snapshot && res?.snapshot) {
      setSnapshot(res.snapshot);
      flashNotice('已清除提醒');
    }
  }, [callTool, flashNotice, selectedSessionId, snapshot?.conversationId]);

  useEffect(() => {
    const app = new App({ name: 'agy-trace', version: buildVersion }, {});
    appRef.current = app;
    let cancelled = false;
    let receivedInitial = false;

    app.ontoolresult = (result) => {
      const data = result?.structuredContent as InitialPayload | undefined;
      if (cancelled || !data?.snapshot || !data.view) return;
      receivedInitial = true;
      requests.current.snapshot++;
      requests.current.overview++;
      requests.current.sessions++;
      selection.current = data.selectedSessionId ?? '';
      setSelectedSessionId(selection.current);
      setSessions([]);
      setStartupError(false);
      setActiveTab(data.view);
      setRange(data.overview?.range ?? 'day');
      setSnapshot(data.snapshot);
      setOverviewError(false);
      setOverview(data.overview ?? null);
      if (data.settings) setSettings(confirmed.current = data.settings);
      if (data.version) setVersion(data.version);
      setLoading(false);
    };

    app.onhostcontextchanged = (ctx) => syncHostTheme(ctx);

    app
      .connect()
      .then(async () => {
        if (cancelled) return;
        setConnected(true);
        syncHostTheme(app.getHostContext());
        // 仅在宿主未推送初始 toolresult 时立即兜底拉取当前会话与配置（总览页按需加载）
        if (cancelled || receivedInitial) return;

        const [snapRes, setRes] = await Promise.all([
          app.callServerTool({ name: 'get_snapshot', arguments: {} }).catch(() => null),
          app.callServerTool({ name: 'get_settings', arguments: {} }).catch(() => null),
        ]);
        if (cancelled || receivedInitial) return;

        const s = (snapRes?.structuredContent as { snapshot?: SessionSnapshot } | undefined)?.snapshot;
        const setData = setRes?.structuredContent as { settings?: TraceSettings; version?: string } | undefined;
        setStartupError(!s || !setData?.settings);
        if (s) setSnapshot(s);
        if (setData?.settings) setSettings(confirmed.current = setData.settings);
        if (setData?.version) setVersion(setData.version);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled || receivedInitial) return;
        setStartupError(true);
        setLoading(false);
      });

    return () => {
      cancelled = true;
      appRef.current = null;
      void app.close().catch(() => {});
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, [attempt]);

  const retry = () => {
    if (!startupError) {
      void refreshSnapshot(undefined, true);
      return;
    }
    setConnected(false);
    setLoading(true);
    setStartupError(false);
    setSnapshot(null);
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    if (!connected || startupError || loading || activeTab !== 'session') return;
    const interval = settings.refreshIntervalMs;
    let delay = interval;
    let timer: number;
    let stopped = false;
    let polling = false;
    const poll = async () => {
      if (stopped || document.hidden || polling) return;
      polling = true;
      const ok = await refreshSnapshot();
      polling = false;
      delay = ok === false ? Math.min(delay * 2, 30000) : interval;
      if (!stopped && !document.hidden) timer = window.setTimeout(poll, delay);
    };
    const visibilityChanged = () => {
      window.clearTimeout(timer);
      if (!document.hidden) void poll();
    };
    if (!document.hidden) timer = window.setTimeout(poll, interval);
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, [activeTab, connected, startupError, loading, refreshSnapshot, settings.refreshIntervalMs]);

  const handleSelectSession = useCallback(
    (id: string) => {
      selection.current = id;
      setSelectedSessionId(id);
      setLoading(true);
      setSnapshot(null);
      void refreshSnapshot(id);
    },
    [refreshSnapshot],
  );

  const handleSelectRange = (next: TimeRange) => {
    if (next === range) {
      void refreshOverview(next);
      return;
    }
    requests.current.overview++;
    setRange(next);
    setOverview(null);
    setOverviewError(false);
  };

  return {
    activeTab,
    setActiveTab,
    selectedSessionId,
    handleSelectSession,
    range,
    handleSelectRange,
    snapshot,
    snapshotStale,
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
  };
}
