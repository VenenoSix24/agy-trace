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
  const receivedInitialRef = useRef(false);
  const noticeTimerRef = useRef<number | null>(null);

  const [connected, setConnected] = useState(false);
  const [canMessage, setCanMessage] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('session');
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [range, setRange] = useState<TimeRange>('day');

  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null);
  const [sessions, setSessions] = useState<SessionSummaryItem[]>([]);
  const [overview, setOverview] = useState<OverviewSummary | null>(null);
  const [settings, setSettings] = useState<TraceSettings>(DEFAULT_SETTINGS);
  const [version, setVersion] = useState('0.3.2');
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
      if (manual) setRefreshing(true);
      try {
        const target = convId !== undefined ? convId : selectedSessionId;
        const res = await callTool<{ snapshot?: SessionSnapshot }>(
          'get_snapshot',
          target ? { conversationId: target } : {},
        );
        if (res?.snapshot) {
          setSnapshot(res.snapshot);
          setLoading(false);
          if (manual) flashNotice('已刷新');
        }
      } finally {
        if (manual) window.setTimeout(() => setRefreshing(false), 300);
      }
    },
    [callTool, flashNotice, selectedSessionId],
  );

  const loadSessions = useCallback(async () => {
    const res = await callTool<{ sessions?: SessionSummaryItem[] }>('list_sessions');
    if (res?.sessions) setSessions(res.sessions);
  }, [callTool]);

  const refreshOverview = useCallback(
    async (nextRange?: TimeRange, manual = false) => {
      if (manual) setRefreshing(true);
      try {
        const targetRange = nextRange ?? range;
        const res = await callTool<{ overview?: OverviewSummary }>('get_overview', {
          range: targetRange,
        });
        if (res?.overview) {
          setOverview(res.overview);
          if (manual) flashNotice('已刷新');
        }
      } finally {
        if (manual) window.setTimeout(() => setRefreshing(false), 300);
      }
    },
    [callTool, flashNotice, range],
  );

  const updateSettings = useCallback(
    async (patch: Partial<TraceSettings>) => {
      const privacyChange = 'hideTitles' in patch || 'advancedMetrics' in patch;
      if (!privacyChange) setSettings((prev) => ({ ...prev, ...patch }));
      const res = await callTool<{ settings?: TraceSettings }>('update_settings', patch);
      if (res?.settings) {
        setSettings(res.settings);
        if (privacyChange) setSessions([]);
        if ('advancedMetrics' in patch) setOverview(null);
        flashNotice('设置已保存');
        void refreshSnapshot();
      } else if (privacyChange) {
        flashNotice('设置未保存，请重试');
      }
    },
    [callTool, flashNotice, refreshSnapshot],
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
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
        flashNotice(okTip);
      } catch {
        flashNotice(fallbackTip);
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
        const res = await callTool<{ update?: UpdateCheckResult }>('check_update');
        if (res?.update) {
          setUpdateInfo(res.update);
          if (res.update.currentVersion) setVersion(res.update.currentVersion);
          if (manual) {
            if (res.update.error) flashNotice(res.update.error);
            else if (res.update.hasUpdate) flashNotice(`发现新版本 v${res.update.latestVersion}`);
            else flashNotice('当前已是最新版本');
          }
        }
      } finally {
        setCheckingUpdate(false);
      }
    },
    [callTool, flashNotice],
  );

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
    setOverview(null);
    setSessions([]);
    flashNotice('已清空插件工具统计和报错记录');
    await refreshSnapshot();
  }, [callTool, flashNotice, refreshSnapshot]);

  const clearLoopAlert = useCallback(async () => {
    const convId = snapshot?.conversationId || selectedSessionId;
    const res = await callTool<{ snapshot?: SessionSnapshot }>('reset_loop_alert', {
      conversationId: convId,
    });
    if (res?.snapshot) {
      setSnapshot(res.snapshot);
      flashNotice('已清除提醒');
    }
  }, [callTool, flashNotice, selectedSessionId, snapshot?.conversationId]);

  useEffect(() => {
    const app = new App({ name: 'agy-trace', version: '0.3.2' }, {});
    appRef.current = app;

    app.ontoolresult = (result) => {
      const data = result?.structuredContent as InitialPayload | undefined;
      if (!data) return;
      receivedInitialRef.current = true;
      if (data.view === 'overview') setActiveTab('overview');
      if (data.snapshot) setSnapshot(data.snapshot);
      if (data.overview) setOverview(data.overview);
      if (data.settings) setSettings(data.settings);
      if (data.version) setVersion(data.version);
      setLoading(false);
    };

    app.onhostcontextchanged = (ctx) => syncHostTheme(ctx);

    let cancelled = false;
    app
      .connect()
      .then(async () => {
        if (cancelled) return;
        setConnected(true);
        syncHostTheme(app.getHostContext());
        const caps = app.getHostCapabilities() as Record<string, unknown> | undefined;
        setCanMessage(Boolean(caps?.message));

        // 仅在宿主未推送初始 toolresult 时立即兜底拉取当前会话与配置（总览页按需加载）
        if (cancelled || receivedInitialRef.current) return;

        const [snapRes, setRes] = await Promise.all([
          app.callServerTool({ name: 'get_snapshot', arguments: {} }).catch(() => null),
          app.callServerTool({ name: 'get_settings', arguments: {} }).catch(() => null),
        ]);
        if (cancelled || receivedInitialRef.current) return;

        const s = (snapRes?.structuredContent as { snapshot?: SessionSnapshot } | undefined)?.snapshot;
        const setData = setRes?.structuredContent as { settings?: TraceSettings; version?: string } | undefined;
        if (s) setSnapshot(s);
        if (setData?.settings) setSettings(setData.settings);
        if (setData?.version) setVersion(setData.version);
        setLoading(false);
      })
      .catch(() => setLoading(false));

    return () => {
      cancelled = true;
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!connected || activeTab !== 'session') return;
    const timer = window.setInterval(() => {
      void refreshSnapshot();
    }, settings.refreshIntervalMs);
    return () => window.clearInterval(timer);
  }, [activeTab, connected, refreshSnapshot, settings.refreshIntervalMs]);

  const handleSelectSession = useCallback(
    (id: string) => {
      setSelectedSessionId(id);
      void refreshSnapshot(id);
    },
    [refreshSnapshot],
  );

  const handleSelectRange = useCallback(
    (next: TimeRange) => {
      setRange(next);
      void refreshOverview(next);
    },
    [refreshOverview],
  );

  return {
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
