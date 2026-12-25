import { version as buildVersion } from '../../../package.json';
import { useCallback, useEffect, useRef, useState } from 'react';
import { callTool, pageSession, watchTheme } from '../sidecar';
import {
  DEFAULT_SETTINGS,
  type OverviewSummary,
  type SessionSnapshot,
  type SessionSummaryItem,
  type TimeRange,
  type TraceSettings,
  type UpdateCheckResult,
} from '../../shared/types';

export type ActiveTab = 'session' | 'overview' | 'settings';

export function useTraceApp() {
  useEffect(watchTheme, []);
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

  const refreshSnapshot = useCallback(
    async (convId?: string, manual = false) => {
      if (document.hidden) return;
      if (!manual && convId === undefined && pendingSnapshot.current === requests.current.snapshot) return;
      const seq = ++requests.current.snapshot;
      pendingSnapshot.current = seq;
      if (manual) setRefreshing(true);
      try {
        const target = (convId ?? selection.current) || pageSession();
        const res = target
          ? await callTool<{ snapshot?: SessionSnapshot }>('get_snapshot', { conversationId: target })
          : null;
        if (seq !== requests.current.snapshot) return;
        setLoading(false);
        if (target !== (selection.current || pageSession())) {
          setSnapshot(null);
          return false;
        }
        if (res?.snapshot && res.snapshot.conversationId === target) {
          setSnapshot(res.snapshot);
          if (manual) flashNotice('已刷新');
          return true;
        }
        storeSnapshot(prev => target && prev?.conversationId === target ? prev : null);
        setSnapshotStale(true);
        if (!target) return false;
        if (manual || convId !== undefined) flashNotice('会话读取失败，请重试');
        return false;
      } finally {
        if (pendingSnapshot.current === seq) pendingSnapshot.current = null;
        if (manual) window.setTimeout(() => setRefreshing(false), 300);
      }
    },
    [flashNotice],
  );

  const loadSessions = useCallback(async () => {
    const seq = ++requests.current.sessions;
    const res = await callTool<{ sessions?: SessionSummaryItem[] }>('list_sessions');
    if (seq === requests.current.sessions && res?.sessions) setSessions(res.sessions);
  }, []);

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
    [flashNotice, range],
  );

  const invalidateStats = useCallback(() => {
    requests.current.sessions++;
    requests.current.overview++;
    requests.current.snapshot++;
    setOverview(null);
    setOverviewError(false);
    setSessions([]);
    setSnapshot(null);
    void refreshSnapshot();
  }, [refreshSnapshot, setSnapshot]);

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
    [flashNotice, refreshSnapshot, invalidateStats],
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
    [flashNotice],
  );

  useEffect(() => {
    if (connected && settings.autoCheckUpdate) void checkUpdate(false);
  }, [connected, settings.autoCheckUpdate, checkUpdate]);

  const openExternalUrl = useCallback(async (url: string) => {
    if (!url) return;
    window.open(url, '_blank', 'noopener,noreferrer');
  }, []);

  const clearToolStats = useCallback(async () => {
    const res = await callTool<{ cleared: boolean }>('clear_tool_stats', { confirmed: true });
    if (!res?.cleared) return flashNotice('清理失败，请检查面板连接');
    invalidateStats();
    flashNotice('已清空插件工具统计和报错记录');
  }, [flashNotice, invalidateStats]);

  const clearLoopAlert = useCallback(async () => {
    const seq = ++requests.current.snapshot;
    const convId = snapshot?.conversationId || selectedSessionId;
    const res = await callTool<{ snapshot?: SessionSnapshot }>('reset_loop_alert', {
      conversationId: convId,
    });
    if (seq === requests.current.snapshot && res?.snapshot && res.snapshot.conversationId === convId &&
        convId === (selection.current || pageSession())) {
      setSnapshot(res.snapshot);
      flashNotice('已清除提醒');
    }
  }, [flashNotice, selectedSessionId, snapshot?.conversationId]);

  useEffect(() => {
    let generation = 0;
    const restore = async () => {
      const seq = ++generation;
      if (document.hidden) {
        requests.current.snapshot++;
        requests.current.sessions++;
        requests.current.overview++;
        setConnected(false);
        setLoading(true);
        setSnapshot(null);
        setSessions([]);
        setOverview(null);
        setOverviewError(false);
        return;
      }
      await writes.current;
      if (seq !== generation) return;
      const data = await callTool<{ settings: TraceSettings; version: string }>('get_settings');
      if (seq !== generation) return;
      setStartupError(!data?.settings);
      if (!data?.settings) {
        setLoading(false);
        return;
      }
      setSettings(confirmed.current = data.settings);
      setVersion(data.version);
      setConnected(true);
      void refreshSnapshot();
    };
    void restore();
    document.addEventListener('visibilitychange', restore);
    return () => {
      generation++;
      document.removeEventListener('visibilitychange', restore);
      requests.current.snapshot++;
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, [attempt, refreshSnapshot, setSnapshot]);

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
    if (!document.hidden) timer = window.setTimeout(poll, interval);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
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
    unbound: !selectedSessionId && !pageSession(),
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
