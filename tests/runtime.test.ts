import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { fetchConversationMetaMap } from '../src/server/conversation-titles.js';
import { buildOverviewSummary, buildSessionSnapshot } from '../src/server/metrics.js';
import { readHookTranscript, readTranscript } from '../src/server/transcript-reader.js';
import { DEFAULT_SETTINGS } from '../src/shared/types.js';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'agy-runtime-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const data = join(root, 'data');
  const dir = join(root, 'brain', 'demo', '.system_generated', 'logs');
  mkdirSync(dir, { recursive: true });
  const log = join(dir, 'transcript.jsonl');
  return { root, data, log };
}

function line(index: number, extra = {}) {
  return JSON.stringify({ step_index: index, type: 'PLANNER_RESPONSE', created_at: '2026-12-19T00:00:00Z',
    input_tokens: 40, cache_read_tokens: 50, output_tokens: 10, ...extra }) + '\n';
}

test('增量读取与全量读取一致，处理半行、多字节字符、回滚、改写和替换', (t) => {
  const { root, log, data } = fixture(t);
  const check = (expected: number) => {
    const fresh = readTranscript(root, 'demo', false);
    assert.deepEqual(readTranscript(root, 'demo'), fresh);
    const pinned = buildSessionSnapshot(root, data, DEFAULT_SETTINGS, 'demo', false);
    assert.equal(pinned.tokens.total, expected);
    assert.equal(buildOverviewSummary(root, data, 'all').tokens.total, expected);
  };
  writeFileSync(log, line(0, { type: 'USER_INPUT', content: '你好' }) + line(1, { tool_calls: [{ name: 'read' }] }));
  check(100);
  appendFileSync(log, line(2) + line(3, { type: 'CHECKPOINT' }) + line(4, { type: 'USER_INPUT' }));
  check(200);
  const bytes = Buffer.from(line(5, { content: '完成' }));
  const split = bytes.indexOf('完') + 1;
  appendFileSync(log, bytes.subarray(0, split));
  check(200);
  appendFileSync(log, bytes.subarray(split));
  check(300);
  appendFileSync(log, line(1, { output_tokens: 20 }));
  check(110);
  writeFileSync(log, line(0, { content: 'x'.repeat(3000), output_tokens: 50 }));
  check(140);
  writeFileSync(log + '.new', line(0, { output_tokens: 21 }));
  renameSync(log + '.new', log);
  check(111);
  writeFileSync(log, line(0, { output_tokens: 20 }).trim());
  check(110);
  appendFileSync(log, '\n' + line(1));
  check(210);
  rmSync(log);
  check(0);
});

test('长日志的工具步骤只需末行，最终回复保留完整统计', (t) => {
  const { root, log } = fixture(t);
  writeFileSync(log, line(0, { content: '文'.repeat(40000) }) + line(1, { tool_calls: [{ name: 'read' }] }));
  const tool = readHookTranscript(root, 'demo');
  assert.equal(tool?.finalReply, false);
  assert.equal(tool?.plannerSteps.length, 1);
  assert.equal(tool?.plannerSteps[0].identity, readTranscript(root, 'demo')?.plannerSteps.at(-1)?.identity);
  appendFileSync(log, line(2));
  assert.deepEqual(readHookTranscript(root, 'demo'), readTranscript(root, 'demo'));
});

test('指定会话使用 GetConversation，列表与单会话分别缓存，接口不可用时兼容列表', async (t) => {
  const old = process.env;
  process.env = { ...old, ANTIGRAVITY_LS_ADDRESS: 'localhost:5551', ANTIGRAVITY_CSRF_TOKEN: 'dummy' };
  t.after(() => { process.env = old; });
  const calls = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    const { conversationId } = JSON.parse(String(options.body));
    if (conversationId === 'fallback') return new Response(null, { status: 404 });
    if (url.endsWith('/GetConversation')) {
      return Response.json({ id: conversationId, annotations: { title: 'locked' } });
    }
    return Response.json({ conversations: [{ id: 'fallback', annotations: { title: 'list' } }] });
  });
  assert.equal((await fetchConversationMetaMap('demo')).get('demo')?.title, 'locked');
  await fetchConversationMetaMap('demo');
  assert.equal(calls.mock.callCount(), 1);
  assert.equal((await fetchConversationMetaMap('fallback')).get('fallback')?.title, 'list');
  assert.equal((await fetchConversationMetaMap()).size, 1);
  assert.equal(calls.mock.callCount(), 3);
  assert.equal((await fetchConversationMetaMap('../other')).size, 0);
  assert.equal(calls.mock.callCount(), 3);
});

function installer(root: string) {
  const plugins = join(root, 'custom path');
  const target = join(plugins, 'agy-trace');
  const run = (args: string[], extra: string[] = []) => spawnSync(process.execPath,
    [...extra, 'bin/agy-trace.mjs', ...args, '--plugins-dir', plugins],
    { encoding: 'utf8', env: { ...process.env, ANTIGRAVITY_APP_DATA_DIR: root, ANTIGRAVITY_CONFIG_DIR: root } });
  return { run, plugins, target };
}

test('复制安装、诊断、软链接升级和卸载不影响源文件', (t) => {
  const { root } = fixture(t);
  const { run, target } = installer(root);
  const original = readFileSync('plugin.json');
  assert.equal(run(['install']).status, 0);
  assert.equal(lstatSync(target).isSymbolicLink(), false);
  assert.deepEqual(readFileSync(join(target, 'plugin.json')), original);
  const files = ['sidecars/panel/main.mjs', 'sidecars/panel/sidecar.json', 'dist/server/panel.mjs'];
  for (const file of files) assert.deepEqual(readFileSync(join(target, file)), readFileSync(file));
  rmSync(join(target, 'sidecars'), { recursive: true });
  rmSync(join(target, 'dist/server/panel.mjs'));
  assert.notEqual(run(['doctor']).status, 0);
  assert.equal(run(['install']).status, 0);
  for (const file of files) assert.deepEqual(readFileSync(join(target, file)), readFileSync(file));
  const doctor = run(['doctor']);
  assert.equal(doctor.status, 0);
  assert.match(doctor.stdout, /SQLite/);
  assert.match(doctor.stdout, /WARN/);
  assert.equal(run(['install', '--symlink']).status, 0);
  assert.equal(lstatSync(target).isSymbolicLink(), true);
  assert.equal(run(['install']).status, 0);
  assert.equal(lstatSync(target).isSymbolicLink(), false);
  assert.equal(run(['install', '--symlink']).status, 0);
  assert.equal(run(['uninstall']).status, 0);
  assert.equal(existsSync(target), false);
  assert.deepEqual(readFileSync('plugin.json'), original);
});

test('拒绝覆盖和卸载其他插件或额外文件', (t) => {
  const { root } = fixture(t);
  const { run, target } = installer(root);
  mkdirSync(target, { recursive: true });
  for (const name of ['other', 'agy-trace']) {
    writeFileSync(join(target, 'plugin.json'), JSON.stringify({ name }));
    const file = join(target, 'personal.txt');
    writeFileSync(file, 'keep');
    for (const cmd of ['install', 'uninstall']) {
      assert.notEqual(run([cmd]).status, 0);
      assert.equal(readFileSync(file, 'utf8'), 'keep');
    }
  }
});

test('模拟替换失败时恢复旧安装，恢复失败时保留备份并报告路径', (t) => {
  const { root } = fixture(t);
  const { run, plugins, target } = installer(root);
  assert.equal(run(['install']).status, 0);
  const old = join(target, 'dist', 'ui', 'index.html');
  writeFileSync(old, 'old');
  const patch = join(root, 'fault.mjs');
  for (const rollbackFails of [false, true]) {
    writeFileSync(patch, `
      import fs from 'node:fs';
      import { basename } from 'node:path';
      import { syncBuiltinESMExports } from 'node:module';
      const rename = fs.renameSync;
      fs.renameSync = (src, dest) => {
        if (basename(src) === 'new' || (${rollbackFails} && basename(src) === 'previous')) throw Error('mock failure');
        rename(src, dest);
      };
      syncBuiltinESMExports();
    `);
    const result = run(['install'], ['--import', pathToFileURL(patch).href]);
    assert.notEqual(result.status, 0);
    if (rollbackFails) {
      const backup = result.stderr.trim().split('原目录位于 ').at(-1)!;
      assert.ok(backup.startsWith(plugins));
      assert.equal(readFileSync(join(backup, 'dist', 'ui', 'index.html'), 'utf8'), 'old');
    } else {
      assert.equal(readFileSync(old, 'utf8'), 'old');
    }
  }
});

test('源码安装脚本沿用各平台的默认方式和自定义目录', (t) => {
  const { root } = fixture(t);
  const { plugins, target, run } = installer(root);
  for (const file of ['server/index.mjs', 'hooks/trace-hook.mjs', 'ui/index.html']) {
    assert.ok(existsSync(join('dist', file)), '请先构建插件');
  }
  const windows = process.platform === 'win32';
  const env = { ...process.env, HOME: root, USERPROFILE: root, ANTIGRAVITY_CONFIG_DIR: root };
  const command = windows ? 'pwsh' : 'bash';
  const args = windows ? ['-NoProfile', '-File', './install.ps1'] : ['./install.sh'];
  const install = spawnSync(command, [...args, '--plugins-dir', plugins], { encoding: 'utf8', env });
  assert.equal(install.status, 0, install.stderr);
  assert.equal(lstatSync(target).isSymbolicLink(), !windows);
  const uninstall = windows ? run(['uninstall']) :
    spawnSync('bash', ['./uninstall.sh', '--plugins-dir', plugins], { encoding: 'utf8', env });
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.equal(existsSync(target), false);
});

test('WAL 更新和高级指标开关都会刷新总览，数据库追平后没有重复统计', async (t) => {
  if (!process.getBuiltinModule('node:sqlite')) return t.skip('当前 Node 无内置 SQLite');
  const { root, log, data } = fixture(t);
  const { DatabaseSync } = await import('node:sqlite');
  const { saveSettings } = await import('../src/server/state-store.js');
  mkdirSync(join(root, 'conversations'));
  writeFileSync(log, line(1));
  const db = new DatabaseSync(join(root, 'conversations', 'demo.db'));
  try {
    db.exec("PRAGMA journal_mode=WAL; CREATE TABLE gen_metadata(idx INTEGER, data BLOB); INSERT INTO gen_metadata VALUES(1, X'0A082206100A1832285A1001')");
    const total = () => buildOverviewSummary(root, data, 'all').tokens.total;
    assert.equal(total(), 150);
    saveSettings(data, { advancedMetrics: false });
    assert.equal(total(), 100);
    saveSettings(data, { advancedMetrics: true });
    assert.equal(total(), 150);
    appendFileSync(log, line(2));
    assert.equal(total(), 250);
    db.exec("INSERT INTO gen_metadata VALUES(2, X'0A082206100A1832285A1002')");
    assert.equal(total(), 300);
    assert.equal(total(), buildSessionSnapshot(root, data, DEFAULT_SETTINGS, 'demo', false).tokens.total);
  } finally {
    db.close();
  }
});
