import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { ALL_INLINE_METRICS, STATUS_STYLES, type TimeRange, type TraceSettings } from '../shared/types.js';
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

const APP_URI = 'ui://agy-trace/app.html';
const APP_MIME = 'text/html;profile=mcp-app';

function parseCliDataDir(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--data-dir' && argv[i + 1]) return argv[i + 1];
    if (arg.startsWith('--data-dir=')) return arg.slice('--data-dir='.length);
  }
  return undefined;
}

function resolveUiHtmlPath(): string {
  if (process.env.AGY_TRACE_APP_HTML) {
    return resolve(process.env.AGY_TRACE_APP_HTML);
  }
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, '..', 'ui', 'index.html');
}

function loadAppHtml(): string {
  const htmlPath = resolveUiHtmlPath();
  if (existsSync(htmlPath)) {
    return readFileSync(htmlPath, 'utf8');
  }
  return '<!DOCTYPE html><html><body><p>Agy Trace UI 未构建，请运行 npm run build。</p></body></html>';
}

function formatSummaryText(
  snapshot: ReturnType<typeof buildSessionSnapshot>,
): string {
  const lines = [
    `模型: ${snapshot.model}`,
    `上下文${snapshot.context.estimated ? '（估算）' : ''}: ${snapshot.context.usedPct}% (${snapshot.context.usedTokens.toLocaleString()} / ${snapshot.context.maxTokens.toLocaleString()})`,
    `总 Token: ${snapshot.tokens.total.toLocaleString()}（输出 ${snapshot.tokens.totalOutput.toLocaleString()}，输入 ${snapshot.tokens.totalInput.toLocaleString()}）`,
  ];
  if (snapshot.tokens.cacheHitRate !== null) {
    lines.push(`缓存命中率: ${snapshot.tokens.cacheHitRate}%`);
  }
  if (snapshot.speed.latestTps !== null) {
    lines.push(`纯解码 TPS: ${snapshot.speed.latestTps} tok/s`);
  }
  if (snapshot.speed.latestTtftMs !== null) {
    lines.push(`首 Token: ${(snapshot.speed.latestTtftMs / 1000).toFixed(2)}s`);
  }
  return lines.join('\n');
}

const VALID_RANGES = new Set<TimeRange>(['all', 'day', 'week', 'month']);

export function createTraceServer(appDataDir: string, dataDir: string): Server {
  const meta = readPluginMeta();
  const server = new Server(
    { name: 'agy-trace', version: meta.version },
    { capabilities: { tools: {}, resources: {} } },
  );

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [
      {
        uri: APP_URI,
        name: 'agy-trace',
        description: 'agy-trace 状态追踪面板',
        mimeType: APP_MIME,
        _meta: {
          ui: { prefersBorder: false },
        },
      },
    ],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    if (req.params.uri !== APP_URI) {
      throw new Error(`Unknown resource: ${req.params.uri}`);
    }
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: APP_MIME,
          text: loadAppHtml(),
          _meta: {
            ui: { prefersBorder: false },
          },
        },
      ],
    };
  });

  let recentUpdate: Awaited<ReturnType<typeof checkForUpdate>> | undefined;
  let checking: ReturnType<typeof checkForUpdate> | undefined;
  const supportsApp = () => {
    const extensions = server.getClientCapabilities()?.extensions;
    return Boolean(extensions?.['io.modelcontextprotocol/ui'] || extensions?.['com.google.antigravity/ui']);
  };
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: 'open_trace',
        title: 'agy-trace',
        description: '打开 agy-trace 面板查看当前会话上下文、Token、缓存命中率、TTFT、纯解码 TPS 与用量总览。',
        inputSchema: {
          type: 'object',
          properties: {
            conversationId: { type: 'string', description: '可选，指定会话 ID' },
            view: {
              type: 'string',
              enum: ['session', 'overview'],
              description: '可选，初始视图',
            },
          },
        },
        _meta: {
          ui: { resourceUri: APP_URI },
          'com.google.antigravity/ui': {
            entrypoints: [{ type: 'aux_pane', title: 'agy-trace' }],
          },
        },
      },
      {
        name: 'get_snapshot',
        title: '获取会话快照',
        description: '拉取指定或最新会话的实时状态快照。',
        inputSchema: {
          type: 'object',
          properties: {
            conversationId: { type: 'string' },
          },
        },
        _meta: { ui: { visibility: ['app'] } },
      },
      {
        name: 'list_sessions',
        title: '列出近期对话',
        description: '按需拉取近期对话列表用于切换。',
        inputSchema: { type: 'object', properties: {} },
        _meta: { ui: { visibility: ['app'] } },
      },
      {
        name: 'get_overview',
        title: '获取用量总览',
        description: '按时间范围聚合本地所有会话的 Token、速度与工具统计。',
        inputSchema: {
          type: 'object',
          properties: {
            range: { type: 'string', enum: ['all', 'day', 'week', 'month'] },
          },
        },
        _meta: { ui: { visibility: ['app'] } },
      },
      {
        name: 'get_settings',
        title: '读取插件设置',
        description: '读取本地配置项。',
        inputSchema: { type: 'object', properties: {} },
        _meta: { ui: { visibility: ['app'] } },
      },
      {
        name: 'update_settings',
        title: '更新插件设置',
        description: '保存插件配置项到本地目录。',
        inputSchema: {
          type: 'object',
          properties: {
            inlineStatusEnabled: { type: 'boolean' },
            inlineStatusStyle: { type: 'string', enum: [...STATUS_STYLES] },
            inlineStatusMetrics: {
              type: 'array',
              items: { type: 'string', enum: ALL_INLINE_METRICS },
            },
            loopBreakerThreshold: { type: 'integer', minimum: 3, maximum: 10 },
            loopBreakerInjectHint: { type: 'boolean' },
            contextWarnPct: { type: 'integer', minimum: 40, maximum: 90 },
            contextDangerPct: { type: 'integer', minimum: 45, maximum: 98 },
            refreshIntervalMs: { type: 'integer', minimum: 1000, maximum: 15000 },
            autoCheckUpdate: { type: 'boolean' },
            advancedMetrics: { type: 'boolean' },
            hideTitles: { type: 'boolean' },
            compactLayout: { type: 'boolean' },
          },
        },
        _meta: { ui: { visibility: ['app'] } },
      },
      {
        name: 'clear_tool_stats',
        description: '清空插件累计的工具统计和报错记录',
        inputSchema: {
          type: 'object',
          properties: { confirmed: { type: 'boolean' } },
          required: ['confirmed'],
        },
        _meta: { ui: { visibility: ['app'] } },
      },
      {
        name: 'check_update',
        title: '检查插件更新',
        description: '检查 npm 最新版本，必要时回退至 GitHub。',
        inputSchema: { type: 'object', properties: { automatic: { type: 'boolean' } } },
        _meta: { ui: { visibility: ['app'] } },
      },
      {
        name: 'reset_loop_alert',
        title: '清除死循环提醒',
        description: '手动重置当前会话的连续报错计数。',
        inputSchema: {
          type: 'object',
          properties: {
            conversationId: { type: 'string' },
          },
        },
        _meta: { ui: { visibility: ['app'] } },
      },
    ].filter((tool) => tool.name === 'open_trace' || supportsApp()),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const args = (req.params.arguments || {}) as Record<string, unknown>;
    const name = req.params.name;

    if (name !== 'open_trace' && !supportsApp()) throw new Error('该操作仅在插件面板中可用');

    const id = args.conversationId;
    if (id !== undefined && id !== '' && (typeof id !== 'string' || !validConversationId(id))) {
      throw new Error('会话 ID 无效');
    }

    if (name === 'open_trace') {
      const settings = loadSettings(dataDir);
      const convId = id || undefined;
      const view = args.view === 'overview' ? 'overview' : 'session';
      const metaMap = await fetchConversationMetaMap(convId);
      // 首屏不扫全量历史 SQLite，列表改为下拉展开时按需懒加载
      const snapshot = buildSessionSnapshot(appDataDir, dataDir, settings, convId, false, metaMap);
      const content = [{ type: 'text', text: formatSummaryText(snapshot) }];
      if (!supportsApp()) return { content };
      const overview = view === 'overview' ? buildOverviewSummary(appDataDir, dataDir, 'day') : null;
      return {
        content,
        structuredContent: { view, selectedSessionId: convId || '', snapshot, overview, settings, version: readPluginMeta().version },
      };
    }

    if (name === 'get_snapshot') {
      const settings = loadSettings(dataDir);
      const convId = id || undefined;
      const metaMap = await fetchConversationMetaMap(convId);
      const snapshot = buildSessionSnapshot(appDataDir, dataDir, settings, convId, false, metaMap);
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { snapshot },
      };
    }

    if (name === 'list_sessions') {
      const metaMap = await fetchConversationMetaMap();
      const sessions = listAvailableSessions(appDataDir, dataDir, metaMap);
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { sessions },
      };
    }

    if (name === 'check_update') {
      const automatic = args.automatic === true;
      if (automatic && !loadSettings(dataDir).autoCheckUpdate) {
        return { content: [], structuredContent: {} };
      }
      const cached = automatic && recentUpdate && Date.now() - recentUpdate.checkedAtMs < 6 * 3600_000;
      if (!cached) {
        checking ??= checkForUpdate().finally(() => { checking = undefined; });
        recentUpdate = await checking;
      }
      const update = recentUpdate;
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { update },
      };
    }

    if (name === 'get_overview') {
      const rawRange = typeof args.range === 'string' ? args.range : 'all';
      const range: TimeRange = VALID_RANGES.has(rawRange as TimeRange)
        ? (rawRange as TimeRange)
        : 'all';
      const overview = buildOverviewSummary(appDataDir, dataDir, range);
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { overview },
      };
    }

    if (name === 'get_settings') {
      const settings = loadSettings(dataDir);
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { settings, version: readPluginMeta().version },
      };
    }

    if (name === 'update_settings') {
      const settings = saveSettings(dataDir, args as Partial<TraceSettings>);
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { settings },
      };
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
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: { cleared: true } };
    }

    if (name === 'reset_loop_alert') {
      const target = updateHookStore(dataDir, (store) => {
        const key = id || store.lastConversationId;
        if (key && Object.hasOwn(store.conversations, key)) {
          store.conversations[key].loop = createEmptyConversationState(Date.now()).loop;
        }
        return key;
      });
      const settings = loadSettings(dataDir);
      const metaMap = await fetchConversationMetaMap();
      const snapshot = buildSessionSnapshot(
        appDataDir,
        dataDir,
        settings,
        target || undefined,
        true,
        metaMap,
      );
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { snapshot },
      };
    }

    throw new Error(`Unknown tool: ${name}`);
  });

  return server;
}

async function main(): Promise<void> {
  const appDataDir = resolveAppDataDir();
  const dataDir = resolvePluginDataDir(parseCliDataDir(process.argv.slice(2)));
  const server = createTraceServer(appDataDir, dataDir);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isEntry =
  process.argv[1] &&
  (process.argv[1].endsWith('index.mjs') || process.argv[1].endsWith('index.ts'));

if (isEntry) {
  main().catch((err) => {
    process.stderr.write(`[agy-trace] server error: ${String(err)}\n`);
    process.exit(1);
  });
}
