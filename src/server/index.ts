import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { loadSettings, resolveAppDataDir, resolvePluginDataDir } from './state-store.js';
import { buildOverviewSummary, buildSessionSnapshot } from './metrics.js';
import { fetchConversationMetaMap } from './conversation-titles.js';
import { validConversationId } from './local-data.js';
import { readPluginMeta } from './updater.js';

function parseCliDataDir(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--data-dir' && argv[i + 1]) return argv[i + 1];
    if (arg.startsWith('--data-dir=')) return arg.slice('--data-dir='.length);
  }
  return undefined;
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

export function createTraceServer(appDataDir: string, dataDir: string): Server {
  const meta = readPluginMeta();
  const server = new Server(
    { name: 'agy-trace', version: meta.version },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [{
      name: 'open_trace',
      title: 'agy-trace',
      description: '查看指定或最近活跃会话的统计摘要并提供 agy-trace 侧栏入口。',
      inputSchema: {
        type: 'object',
        properties: {
          conversationId: { type: 'string', description: '可选，指定会话 ID' },
          view: { type: 'string', enum: ['session', 'overview'] },
        },
      },
    }],
  }));

  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    if (params.name !== 'open_trace') throw new Error('该操作仅在插件面板中可用');
    const id = params.arguments?.conversationId;
    if (id !== undefined && (typeof id !== 'string' || !validConversationId(id))) {
      throw new Error('会话 ID 无效');
    }
    const link = '[agy-trace](sidecar://agy-trace/panel/)';
    if (params.arguments?.view === 'overview') {
      const overview = buildOverviewSummary(appDataDir, dataDir, 'day');
      const text = `今日用量：${overview.sessionCount} 个会话，${overview.requestCount} 次模型调用，共 ${overview.tokens.total.toLocaleString()} Token。\n${link}`;
      return { content: [{ type: 'text', text }], structuredContent: { overview } };
    }
    const metaMap = await fetchConversationMetaMap(id);
    const snapshot = buildSessionSnapshot(appDataDir, dataDir, loadSettings(dataDir), id, false, metaMap);
    const label = id ? '指定会话' : '最近活跃会话';
    const text = label + '\n' + formatSummaryText(snapshot) + '\n' + link;
    return {
      content: [{ type: 'text', text }],
      structuredContent: { selectedSessionId: id ?? '' },
    };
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
