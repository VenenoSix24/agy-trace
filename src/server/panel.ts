import { ALL_INLINE_METRICS, DEFAULT_SETTINGS, STATUS_STYLES, type TimeRange, type TraceSettings } from '../shared/types.js';
import {
  createEmptyConversationState,
  updateHookStore,
  loadSettings,
  resolveAppDataDir,
  resolvePluginDataDir,
  saveSettings,
} from './state-store.js';
import {
  buildOverviewSummary,
  buildSessionSnapshot,
  listAvailableSessions,
} from './metrics.js';
import { fetchConversationMetaMap } from './conversation-titles.js';
import { validConversationId } from './local-data.js';
import { checkForUpdate, readPluginMeta } from './updater.js';

const VALID_RANGES = new Set<TimeRange>(['all', 'day', 'week', 'month']);

function settingsPatch(args: Record<string, unknown>): Partial<TraceSettings> {
  for (const [key, value] of Object.entries(args)) {
    const sample = DEFAULT_SETTINGS[key as keyof TraceSettings];
    if (!Object.hasOwn(DEFAULT_SETTINGS, key) || typeof value !== typeof sample ||
        (typeof sample === 'number' && !Number.isInteger(value)) ||
        (key === 'inlineStatusStyle' && !STATUS_STYLES.some(style => style === value)) ||
        (key === 'inlineStatusMetrics' && (!Array.isArray(value) || !value.length ||
          !value.every(metric => ALL_INLINE_METRICS.includes(metric))))) {
      throw new Error('无效的设置项');
    }
  }
  return args as Partial<TraceSettings>;
}

export function createPanelHandler(
  appDataDir = resolveAppDataDir(),
  dataDir = resolvePluginDataDir(),
) {
  let recentUpdate: Awaited<ReturnType<typeof checkForUpdate>> | undefined;
  let checking: ReturnType<typeof checkForUpdate> | undefined;

  return async (name: string, args: Record<string, unknown> = {}) => {
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('请求参数无效');
    if (name === 'get_snapshot' || name === 'reset_loop_alert') {
      const id = args.conversationId;
      if (typeof id !== 'string' || !validConversationId(id)) throw new Error('未关联有效会话');
      if (name === 'reset_loop_alert') {
        updateHookStore(dataDir, (store) => {
          if (Object.hasOwn(store.conversations, id)) {
            store.conversations[id].loop = createEmptyConversationState(Date.now()).loop;
          }
        });
      }
      const metaMap = await fetchConversationMetaMap(id);
      const snapshot = buildSessionSnapshot(appDataDir, dataDir, loadSettings(dataDir), id, false, metaMap);
      return { snapshot };
    }

    if (name === 'list_sessions') {
      const metaMap = await fetchConversationMetaMap();
      return { sessions: listAvailableSessions(appDataDir, dataDir, metaMap) };
    }

    if (name === 'check_update') {
      const automatic = args.automatic === true;
      if (automatic && !loadSettings(dataDir).autoCheckUpdate) return { update: undefined };
      if (!automatic || !recentUpdate || Date.now() - recentUpdate.checkedAtMs >= 6 * 3600_000) {
        checking ??= checkForUpdate().finally(() => { checking = undefined; });
        recentUpdate = await checking;
      }
      return { update: recentUpdate };
    }

    if (name === 'get_overview') {
      const range = args.range as TimeRange;
      return { overview: buildOverviewSummary(appDataDir, dataDir, VALID_RANGES.has(range) ? range : 'all') };
    }

    if (name === 'get_settings') {
      return { settings: loadSettings(dataDir), version: readPluginMeta().version };
    }

    if (name === 'update_settings') {
      return { settings: saveSettings(dataDir, settingsPatch(args)) };
    }

    if (name === 'clear_tool_stats') {
      if (args.confirmed !== true) throw new Error('需要在面板中确认清理');
      updateHookStore(dataDir, (store) => {
        store.globalTools = {};
        store.dailyTools = {};
        store.hasUndatedTools = false;
        for (const state of Object.values(store.conversations)) {
          state.tools = {};
          state.loop = createEmptyConversationState(state.lastUpdatedMs).loop;
        }
      });
      return { cleared: true };
    }

    throw new Error('面板不支持此操作');
  };
}
