import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { handleHookEvent } from '../src/hooks/trace-hook.js';
import { fetchConversationMetaMap } from '../src/server/conversation-titles.js';
import { createPanelHandler } from '../src/server/panel.js';
import { createTraceServer } from '../src/server/index.js';
import { buildOverviewSummary, buildSessionSnapshot, detectNodeEvents, summarizeCategories } from '../src/server/metrics.js';
import { loadHookStore, loadSettings, saveSettings } from '../src/server/state-store.js';
import { formatDurationMs } from '../src/ui/utils/format.js';

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'trace-accuracy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const data = join(root, 'data');
  mkdirSync(data);
  const log = (id = 'demo') => {
    const dir = join(root, 'brain', id, '.system_generated', 'logs');
    mkdirSync(dir, { recursive: true });
    return join(dir, 'transcript.jsonl');
  };
  const append = (...steps: object[]) =>
    appendFileSync(log(), steps.map((s) => JSON.stringify(s)).join('\n') + '\n');
  const hook = (hookEventName: string, payload = {}, now?: number) =>
    handleHookEvent({ conversationId: 'demo', hookEventName, ...payload }, root, data, now);
  const snapshot = () => buildSessionSnapshot(root, data, loadSettings(data), 'demo', false);
  return { root, data, log, append, hook, snapshot };
}

const user = (step_index: number) => ({ type: 'USER_INPUT', step_index });
const reply = (step_index: number, input_tokens: number, cache_read_tokens: number, output_tokens: number) =>
  ({ type: 'PLANNER_RESPONSE', step_index, input_tokens, cache_read_tokens, output_tokens, model: 'demo' });

test('状态条按用户轮次汇总，忽略旧回复、重复事件、未完成日志及工具中间步骤', (t) => {
  const { append, hook, log, snapshot } = setup(t);
  append(user(0), reply(1, 50, 0, 50), user(2));
  hook('PreInvocation', { invocationNum: 0, initialNumSteps: 3 });
  const post = (initialNumSteps: number) => hook('PostInvocation', { initialNumSteps });
  assert.deepEqual(post(3), {});
  append({ ...reply(3, 100, 800, 100), tool_calls: [{ name: 'read' }] });
  assert.deepEqual(post(3), {});
  append({ type: 'GENERIC', step_index: 4 });
  hook('PreInvocation', { invocationNum: 1, initialNumSteps: 5 });
  append(reply(5, 200, 0, 100), { type: 'SYSTEM_MESSAGE', step_index: 6, source: 'SYSTEM_SDK', status: 'DONE' });
  const result = JSON.stringify(post(5));
  assert.match(result, /缓存 72.7%.*上下文 ≈.*用量 1.30k/);
  assert.doesNotMatch(result, /速度|首字/);
  assert.equal(snapshot().tokens.total, 1400);
  assert.deepEqual(post(5), {});
  append({ ...reply(5, 200, 0, 101), created_at: new Date().toISOString() });
  assert.match(JSON.stringify(post(5)), /TRACE/);
  append({ type: 'SYSTEM_MESSAGE', step_index: 6, content: 'wake' });
  assert.deepEqual(post(5), {});
  append(reply(7, 123, 0, 101));
  appendFileSync(log(), '{"type":');
  assert.deepEqual(post(7), {});
});

test('多个工具乱序结束时恢复活动工具，跨日期仅汇总区间内记录，旧统计仅计入总计', (t) => {
  const { root, data, hook, snapshot } = setup(t);
  const old = { calls: 5, totalDurationMs: 500, maxDurationMs: 100, failures: 1 };
  writeFileSync(join(data, 'hook-state.json'), JSON.stringify({ globalTools: { read: old } }));
  const tool = (id: string, name: string) => ({ toolCall: { id, name } });
  const now = new Date(2026, 11, 16, 12).getTime();
  const yesterday = now - 86400000;
  hook('PreToolUse', tool('a', 'read'), yesterday);
  hook('PreToolUse', tool('b', 'write'), yesterday + 10);
  hook('PostToolUse', tool('b', 'write'), yesterday + 20);
  assert.equal(snapshot().live.activeTool, 'read');
  assert.equal(snapshot().live.startedAtMs, yesterday);
  hook('PostToolUse', tool('a', 'read'), yesterday + 40);
  assert.equal(snapshot().live.phase, 'idle');
  hook('PreToolUse', tool('x', 'read'), now - 300);
  hook('PostToolUse', { ...tool('x', 'read'), error: 'oops' }, now);
  const stats = (range: 'day' | 'week' | 'month' | 'all') => buildOverviewSummary(root, data, range, now);
  assert.equal(stats('day').tools.length, 1);
  assert.equal(stats('day').tools[0].calls, 1);
  assert.equal(stats('day').tools[0].failures, 1);
  assert.equal(stats('day').tools[0].avgDurationMs, 300);
  assert.equal(stats('week').tools[0].avgDurationMs, 170);
  assert.equal(stats('week').tools[0].totalDurationMs, 340);
  assert.equal(stats('week').tools[0].maxDurationMs, 300);
  assert.equal(stats('week').tools[0].timedCalls, 2);
  assert.equal(stats('week').tools[0].countOnly, false);
  assert.equal(stats('month').tools[0].calls, 2);
  assert.equal(stats('all').tools[0].calls, 7);
  assert.equal(stats('day').hasUndatedTools, true);
  hook('PreToolUse', tool('y', 'read'));
  hook('Stop');
  assert.equal(snapshot().live.activeTool, undefined);
  assert.deepEqual(loadHookStore(data).conversations.demo.pendingTools, {});
});

test('跨进程并发写入保留全部事件，失效的写锁能恢复', async (t) => {
  const { root, data } = setup(t);
  mkdirSync(join(data, 'hook-state.lock', '2147483647-old'), { recursive: true });
  const code = `
    import {handleHookEvent} from './src/hooks/trace-hook.ts';
    for (let i = 0; i < 15; i++) handleHookEvent({
      hookEventName: 'PostToolUse', conversationId: 'demo', toolCall: { name: 'read' }
    }, process.argv[1], process.argv[2]);
  `;
  await Promise.all(Array.from({ length: 6 }, () => promisify(execFile)(
    process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code, root, data],
  )));
  const store = loadHookStore(data);
  assert.equal(store.globalTools.read.calls, 90);
  assert.equal(store.conversations.demo.tools.read.calls, 90);
  assert.equal(Object.values(store.dailyTools).reduce((n, bucket) => n + bucket.read.calls, 0), 90);
});

test('总览无 200 条截断，分类先排序再合并，时长进位正确', (t) => {
  const { root, data, log } = setup(t);
  const line = JSON.stringify(reply(0, 1, 0, 2));
  for (let i = 0; i < 205; i++) writeFileSync(log('c' + i), line);
  const summary = buildOverviewSummary(root, data, 'all');
  assert.equal(summary.sessionCount, 205);
  assert.equal(summary.tokens.total, 615);
  const cats = summarizeCategories(Array.from({ length: 10 }, (_, i) => ({ label: String(i), tokens: i + 1 })));
  assert.equal(cats[0].tokens, 10);
  assert.deepEqual(cats.at(-1), { label: '其他', tokens: 3 });
  assert.equal(cats.reduce((sum, c) => sum + c.tokens, 0), 55);
  assert.equal(formatDurationMs(119_999), '2m 0s');
});

test('SQLite 空记录、写入延迟及追平，整轮加权速度与首字延迟，未分类输出', async (t) => {
  if (!process.getBuiltinModule('node:sqlite')) return t.skip('当前 Node 无内置 SQLite');
  const { root, append, snapshot, hook } = setup(t);
  const { DatabaseSync } = await import('node:sqlite');
  mkdirSync(join(root, 'conversations'));
  const db = new DatabaseSync(join(root, 'conversations/demo.db'));
  try {
    db.exec("CREATE TABLE gen_metadata(idx INTEGER, data BLOB); INSERT INTO gen_metadata VALUES(0, X'00')");
    append(user(0), { ...reply(1, 10, 90, 100), tool_calls: [{ name: 'read' }] }, reply(2, 50, 0, 60));
    assert.equal(snapshot().dataSource, 'transcript');
    const insert = (idx: number, usage: number[], ttft: number, stream: number) => {
      const chat = [34, usage.length, ...usage, 90, 2, 8, ttft, 98, 2, 8, stream];
      db.prepare('INSERT INTO gen_metadata VALUES(?, ?)').run(idx, Buffer.from([10, chat.length, ...chat, 16, idx]));
    };
    insert(1, [16, 10, 24, 100, 40, 90, 72, 40, 80, 60], 1, 2);
    const lag = snapshot();
    assert.equal(lag.dataSource, 'mixed');
    assert.equal(lag.tokens.total, 310);
    assert.equal(lag.speed.latestTps, null);
    assert.equal(lag.speed.latestTtftMs, null);
    assert.equal(lag.speed.avgTps, 50);
    assert.equal(lag.tokens.unclassified, 60);
    insert(2, [16, 50, 24, 60], 2, 1);
    const synced = snapshot();
    assert.equal(synced.dataSource, 'db');
    assert.equal(synced.tokens.total, lag.tokens.total);
    assert.equal(synced.speed.latestTps, 60);
    assert.equal(synced.speed.latestTtftMs, 2000);
    assert.equal(synced.tokens.thinking, 40);
    assert.equal(synced.tokens.response, 60);
    assert.equal(synced.tokens.unclassified, 60);
    const text = JSON.stringify(hook('PostInvocation', { initialNumSteps: 2 }));
    assert.match(text, /速度 53.3 t\/s.*首字 1.00s.*缓存 60%.*用量 310/);
    const [last, first] = synced.turns;
    assert.deepEqual(detectNodeEvents([{ ...first, inputTokens: 60000 }, { ...last, model: 'other' }]), []);
  } finally {
    db.close();
  }
});

test('无步骤索引时仅合并能对齐的日志增量，状态条关闭时仍测量请求用时', async (t) => {
  if (!process.getBuiltinModule('node:sqlite')) return t.skip('当前 Node 无内置 SQLite');
  const { root, data, append, snapshot, hook } = setup(t);
  const { DatabaseSync } = await import('node:sqlite');
  mkdirSync(join(root, 'conversations'));
  const db = new DatabaseSync(join(root, 'conversations/demo.db'));
  db.exec("CREATE TABLE gen_metadata(idx INTEGER, data BLOB); INSERT INTO gen_metadata VALUES(1, X'0A082206100A1832285A')");
  db.close();
  saveSettings(data, { inlineStatusEnabled: false });
  append(user(0), reply(1, 10, 90, 50));
  assert.equal(snapshot().tokens.total, 150);
  hook('PreInvocation', { invocationNum: 0, initialNumSteps: 3 }, 1000);
  append(user(2), reply(3, 10, 0, 50));
  assert.deepEqual(hook('PostInvocation', { initialNumSteps: 3 }, 2500), {});
  assert.equal(snapshot().tokens.total, 210);
  assert.equal(snapshot().speed.lastTurnDurationMs, 1500);
  append(reply(4, 10, 0, 50));
  assert.equal(snapshot().speed.lastTurnDurationMs, null);
});

test('会话服务失败后不沿用过期的运行状态', async (t) => {
  const old = process.env;
  process.env = { ...old, ANTIGRAVITY_CSRF_TOKEN: 'demo', ANTIGRAVITY_LS_ADDRESS: 'localhost:5555' };
  t.after(() => { process.env = old; });
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  let online = true;
  t.mock.method(globalThis, 'fetch', async () => online ? Response.json({
    conversations: [{ id: 'demo', state: { runState: 'RUN_STATE_RUNNING' } }],
  }) : new Response(null, { status: 500 }));
  assert.equal((await fetchConversationMetaMap()).get('demo')?.isRunning, true);
  online = false;
  now += 3100;
  assert.equal((await fetchConversationMetaMap()).size, 0);
});

test('Sidecar 指定页面优先于最近活跃会话，缺失或非法 ID 时拒绝回退', async (t) => {
  const { root, data, log, append, hook } = setup(t);
  append(reply(0, 100, 0, 20));
  writeFileSync(log('other'), JSON.stringify(reply(0, 300, 0, 40)) + '\n');
  hook('PreInvocation', { conversationId: 'other' });
  assert.equal(loadHookStore(data).lastConversationId, 'other');
  const panel = createPanelHandler(root, data);
  for (const [conversationId, tokens] of [['demo', 120], ['other', 340], ['demo', 120]] as const) {
    const result = await panel('get_snapshot', { conversationId });
    assert.equal(result?.snapshot?.conversationId, conversationId);
    assert.equal(result?.snapshot?.tokens.total, tokens);
  }
  for (const name of ['get_snapshot', 'reset_loop_alert']) {
    for (const conversationId of [undefined, '', '../other']) {
      await assert.rejects(panel(name, { conversationId }), /未关联有效会话/);
    }
  }
  await assert.rejects(panel('open_trace'), /不支持/);
});

test('面板按指定会话打开，自动检查默认不联网，开启后节流，404 不误报最新', async (t) => {
  const { root, data } = setup(t);
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 404 }));
  const server = createTraceServer(root, data);
  const client = new Client({ name: 'demo', version: '1' }, {
    capabilities: { extensions: { 'io.modelcontextprotocol/ui': {} } },
  });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(left);
  await client.connect(right);
  t.after(async () => { await client.close(); await server.close(); });
  const call = async (name: string, args: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: args })).structuredContent as { selectedSessionId?: string } | undefined;
  const panel = createPanelHandler(root, data);
  const check = () => panel('check_update', { automatic: true });
  await check();
  assert.equal(mock.mock.callCount(), 0);
  saveSettings(data, { autoCheckUpdate: true });
  assert.match(JSON.stringify(await check()), /HTTP 404/);
  await check();
  assert.equal(mock.mock.callCount(), 2);
  assert.equal((await call('open_trace', { conversationId: 'other' }))?.selectedSessionId, 'other');
  assert.equal((await call('open_trace', {}))?.selectedSessionId, '');
});

test('时间线按模型调用呈现，仅对已关联的用户输入和真实时间标注轮次及时间', (t) => {
  const { append, snapshot } = setup(t);
  const at = '2026-10-20T12:00:06.000Z';
  append(reply(0, 40, 10, 50));
  const initial = snapshot();
  assert.equal(initial.turnCount, 0);
  assert.equal(initial.requestCount, 1);
  assert.equal(initial.turns[0].recordedAtMs, undefined);
  append(user(1), { ...reply(2, 100, 800, 100), tool_calls: [{ name: 'read' }] },
    { ...reply(3, 200, 0, 100), created_at: at }, user(4), reply(5, 15, 0, 5));
  const s = snapshot();
  assert.equal(s.turnCount, 2);
  assert.equal(s.requestCount, 4);
  assert.deepEqual(s.turns.map(c => c.userTurn), [2, 1, 1, undefined]);
  assert.equal(s.turns[1].recordedAtMs, Date.parse(at));
  assert.equal(s.turns[2].toolRequests, 1);
  assert.equal(s.tokens.total, 1420);
  append(...Array.from({ length: 22 }, (_, i) => reply(6 + i, 10, 0, 10)));
  const latest = snapshot();
  assert.equal(latest.turns.length, 20);
  assert.equal(latest.turns[0].turnIndex, 26);
  assert.equal(latest.tokens.total, 1860);
});

test('日志追加压缩记录并回退时重新计数，只有日志的工具不推断耗时或失败率', (t) => {
  const { append, snapshot } = setup(t);
  const created_at = '2026-10-20T12:00:06.000Z';
  const checkpoint = (step_index: number) => ({ type: 'CHECKPOINT', created_at, step_index, output_tokens: 200 });
  append(user(0), { ...reply(1, 50, 0, 50), created_at, tool_calls: [{ name: 'read' }] }, checkpoint(2));
  const initial = snapshot();
  assert.equal(initial.tools[0].countOnly, true);
  assert.equal(initial.tools[0].timedCalls, 0);
  assert.deepEqual(initial.compression, { count: 1, summaryTokens: 200 });
  append({ ...reply(3, 100, 800, 100), created_at }, checkpoint(4));
  assert.equal(snapshot().compression?.count, 2);
  append({ ...reply(2, 200, 0, 100), created_at });
  assert.equal(snapshot().compression, null);
});
