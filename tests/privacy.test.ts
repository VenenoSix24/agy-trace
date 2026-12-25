import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { handleHookEvent } from '../src/hooks/trace-hook.js';
import { fetchConversationMetaMap, localServerAddress } from '../src/server/conversation-titles.js';
import { createPanelHandler } from '../src/server/panel.js';
import { createTraceServer } from '../src/server/index.js';
import { safeDatabasePath, sanitizeError } from '../src/server/local-data.js';
import { buildOverviewSummary, buildSessionSnapshot, listAvailableSessions } from '../src/server/metrics.js';
import { loadHookStore, loadSettings, saveSettings } from '../src/server/state-store.js';
import { readTranscript } from '../src/server/transcript-reader.js';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'agy-privacy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, 'app');
  const data = join(root, 'data');
  const dbDir = join(app, 'conversations');
  const logs = join(app, 'brain', 'demo', '.system_generated', 'logs');
  mkdirSync(dbDir, { recursive: true });
  mkdirSync(logs, { recursive: true });
  const log = join(logs, 'transcript.jsonl');
  writeFileSync(log, [
    { type: 'USER_INPUT', step_index: 0, content: 'personal prompt' },
    { type: 'PLANNER_RESPONSE', step_index: 1, model: 'demo', input_tokens: 20,
      cache_read_tokens: 80, output_tokens: 100, tool_calls: [] },
  ].map((row) => JSON.stringify(row)).join('\n'));
  return { root, app, data, dbDir, log };
}

test('只向本机发送会话列表请求，并拒绝跟随重定向', async (t) => {
  for (const addr of ['localhost:1', '127.0.0.1:5387', '[::1]:65535']) assert.ok(localServerAddress(addr));
  for (const addr of ['localhost:0', 'localhost:65536', 'localhost:80/path', 'example.org:80', 'localhost@host:80']) {
    assert.equal(localServerAddress(addr), null);
  }
  const old = process.env;
  process.env = { ...old, ANTIGRAVITY_CSRF_TOKEN: 'demo', ANTIGRAVITY_LS_ADDRESS: 'example.org:80' };
  t.after(() => { process.env = old; });
  const requests = t.mock.method(globalThis, 'fetch', async () => new Response('{"conversations":[]}'));
  await fetchConversationMetaMap();
  assert.equal(requests.mock.callCount(), 0);
  process.env.ANTIGRAVITY_LS_ADDRESS = '127.0.0.1:5387';
  await fetchConversationMetaMap();
  const [url, init] = requests.mock.calls[0].arguments;
  assert.equal(url, 'http://127.0.0.1:5387/product.v1.ConversationService/ListConversations');
  assert.equal(init?.redirect, 'error');
});

test('拒绝越界会话、链接数据库、WAL 和日志目录', (t) => {
  const { root, app, dbDir } = fixture(t);
  const outside = join(root, 'other.db');
  writeFileSync(outside, 'example');
  symlinkSync(outside, join(dbDir, 'bad.db'));
  writeFileSync(join(dbDir, 'demo.db'), '');
  symlinkSync(outside, join(dbDir, 'demo.db-wal'));
  symlinkSync(join(app, 'brain', 'demo'), join(app, 'brain', 'alias'), 'junction');
  for (const id of ['../../other', 'bad', 'demo']) assert.equal(safeDatabasePath(app, id), null);
  assert.equal(readTranscript(app, 'alias'), null);
  assert.equal(readTranscript(app, '../demo'), null);
});

test('旧设置默认保留高级指标，关闭后会话、列表与总览都仅用日志', async (t) => {
  const { app, data, dbDir } = fixture(t);
  if (!process.getBuiltinModule('node:sqlite')) return t.skip('当前 Node 无内置 SQLite');
  const { DatabaseSync } = await import('node:sqlite');
  const file = join(dbDir, 'demo.db');
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE gen_metadata(idx INTEGER, data BLOB); INSERT INTO gen_metadata VALUES(1, X'0A082206100A1832285A')");
  db.close();
  const original = readFileSync(file);
  mkdirSync(data);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ inlineStatusStyle: 'text', refreshIntervalMs: 5000 }));
  assert.equal(loadSettings(data).advancedMetrics, true);
  assert.equal(loadSettings(data).hideTitles, false);
  assert.equal(loadSettings(data).compactLayout, false);
  saveSettings(data, { compactLayout: true });
  const snapshot = () => buildSessionSnapshot(app, data, loadSettings(data), 'demo');
  assert.equal(snapshot().dataSource, 'db');
  assert.equal(snapshot().tokens.total, 150);
  assert.equal(snapshot().tokens.cacheHitRate, 90);
  assert.equal(snapshot().conversationTitle, 'personal prompt');
  saveSettings(data, { advancedMetrics: false, hideTitles: true });
  assert.equal(snapshot().dataSource, 'transcript');
  assert.equal(snapshot().tokens.total, 200);
  assert.equal(snapshot().tokens.cacheHitRate, 80);
  assert.equal(snapshot().conversationTitle, '会话 demo');
  const meta = new Map([['demo', { title: 'private title', isRunning: true }]]);
  const [row] = listAvailableSessions(app, data, meta);
  assert.equal(row.title, '会话 demo');
  assert.equal(row.totalTokens, 200);
  assert.equal(buildOverviewSummary(app, data, 'all').tokens.total, 200);
  saveSettings(data, { advancedMetrics: true });
  assert.equal(snapshot().tokens.total, 150);
  assert.equal(loadSettings(data).compactLayout, true);
  assert.equal(loadSettings(data).inlineStatusStyle, 'text');
  assert.equal(loadSettings(data).refreshIntervalMs, 5000);
  assert.deepEqual(readFileSync(file), original);
});

test('错误指纹保留重复计数，磁盘及面板隐藏常见敏感信息', (t) => {
  const { app, data } = fixture(t);
  const error = 'EACCES /Users/demo/private/file token=paper-secret';
  for (let i = 0; i < 5; i++) {
    handleHookEvent({ hookEventName: 'PostToolUse', conversationId: 'demo', error }, app, data);
  }
  const alert = buildSessionSnapshot(app, data, loadSettings(data), 'demo').loopAlert;
  assert.equal(alert?.count, 5);
  assert.match(alert!.lastError, /EACCES/);
  assert.doesNotMatch(readFileSync(join(data, 'hook-state.json'), 'utf8'), /paper-secret|private/);
  assert.doesNotMatch(sanitizeError('Bearer secret123 https://example.com a@b.com'), /secret123|example.com|a@b/);
});

test('状态条只输出 user_markdown，不发模型消息或强制续写', (t) => {
  const { app, data } = fixture(t);
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected network'); });
  const payload = { hookEventName: 'PostInvocation', conversationId: 'demo', initialNumSteps: 1 };
  const expected = {
    icon: '**`TRACE`** `🪙 用量 200`', text: '**`TRACE`** `用量 200`',
    tags: '**`TRACE`** `🪙 200`', minimal: '**`TRACE`** `200 Token`', progress: '**`TRACE`** `🪙 200`',
  };
  for (const inlineStatusStyle of Object.keys(expected) as (keyof typeof expected)[]) {
    const styleData = join(data, inlineStatusStyle);
    saveSettings(styleData, { inlineStatusStyle, inlineStatusMetrics: ['turnTokens'] });
    assert.equal(loadSettings(styleData).inlineStatusStyle, inlineStatusStyle);
    assert.deepEqual(handleHookEvent(payload, app, styleData), {
      injectSteps: [{ systemMessage: { systemMessage: '', metadata: { user_markdown: expected[inlineStatusStyle] } } }],
    });
  }
  saveSettings(data, { inlineStatusEnabled: false });
  assert.deepEqual(handleHookEvent(payload, app, data), {});
  assert.equal(fetch.mock.callCount(), 0);
});

test('面板确认后才清理统计，保留设置、会话日志和进行中的工具', async (t) => {
  const { app, data, log } = fixture(t);
  const before = readFileSync(log);
  const settings = saveSettings(data, { hideTitles: true });
  handleHookEvent({ hookEventName: 'PostToolUse', conversationId: 'demo', error: 'failure' }, app, data);
  handleHookEvent({ hookEventName: 'PreToolUse', conversationId: 'demo', toolCall: { id: 'pending', name: 'read_file' } }, app, data);
  for (const ui of [false, true]) {
    const [left, right] = InMemoryTransport.createLinkedPair();
    const server = createTraceServer(app, data);
    const client = new Client({ name: 'test', version: '1' }, {
      capabilities: ui ? { extensions: { 'io.modelcontextprotocol/ui': {} } } : {},
    });
    await server.connect(left);
    await client.connect(right);
    try {
      const names = (await client.listTools()).tools.map((tool) => tool.name);
      assert.deepEqual(names, ['open_trace']);
      await assert.rejects(client.callTool({ name: 'open_trace', arguments: { conversationId: '../other' } }));
      await assert.rejects(client.callTool({ name: 'clear_tool_stats', arguments: { confirmed: true } }));
      await assert.rejects(client.callTool({ name: 'update_settings', arguments: { hideTitles: false } }));
    } finally {
      await client.close();
      await server.close();
    }
  }
  const panel = createPanelHandler(app, data);
  await assert.rejects(panel('update_settings', { hideTitles: 'false' }));
  await assert.rejects(panel('update_settings', { unknown: true }));
  await assert.rejects(panel('clear_tool_stats', { confirmed: false }));
  assert.equal(loadHookStore(data).globalTools.unknown.calls, 1);
  await panel('clear_tool_stats', { confirmed: true });
  const state = loadHookStore(data);
  assert.deepEqual(state.globalTools, {});
  assert.deepEqual(state.dailyTools, {});
  assert.equal(state.hasUndatedTools, false);
  assert.equal(state.conversations.demo.loop.count, 0);
  assert.equal(state.conversations.demo.pendingTools.pending.name, 'read_file');
  assert.deepEqual(loadSettings(data), settings);
  assert.deepEqual(readFileSync(log), before);
});
