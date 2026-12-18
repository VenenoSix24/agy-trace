#!/usr/bin/env node
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// agy-trace 跨平台 NPM 安装 / 卸载 / 自检 CLI

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(HERE, '..');
const PLUGIN_NAME = 'agy-trace';
const RUNTIME_ENTRIES = ['plugin.json', 'hooks.json', 'mcp_config.json', 'assets', 'dist'];

function getPluginsDir() {
  const configDir = process.env.ANTIGRAVITY_CONFIG_DIR || process.env.GEMINI_CONFIG_DIR;
  if (configDir) return join(configDir, 'plugins');
  return join(homedir(), '.gemini', 'config', 'plugins');
}

function getTargetDir() {
  return join(getPluginsDir(), PLUGIN_NAME);
}

function readVersion() {
  try {
    const raw = JSON.parse(readFileSync(join(PKG_ROOT, 'plugin.json'), 'utf8'));
    return String(raw.version || '0.0.0');
  } catch {
    return '0.0.0';
  }
}

function checkNodeVersion() {
  const major = Number(process.versions.node.split('.')[0] || 0);
  if (major < 22) {
    console.error(`需要 Node.js >= 22，当前版本为 ${process.version}`);
    process.exit(1);
  }
}

function removeExisting(targetDir) {
  try {
    const st = lstatSync(targetDir);
    if (st.isSymbolicLink() || st.isFile()) {
      rmSync(targetDir, { force: true });
    } else if (st.isDirectory()) {
      rmSync(targetDir, { recursive: true, force: true });
    }
  } catch {
    // 目录不存在时忽略
  }
}

function cmdInstall(useSymlink) {
  checkNodeVersion();
  const serverEntry = join(PKG_ROOT, 'dist', 'server', 'index.mjs');
  const uiEntry = join(PKG_ROOT, 'dist', 'ui', 'index.html');
  if (!existsSync(serverEntry) || !existsSync(uiEntry)) {
    console.error('未找到构建产物 dist/，请先在源码目录执行 npm run build');
    process.exit(1);
  }

  const pluginsDir = getPluginsDir();
  const targetDir = getTargetDir();
  mkdirSync(pluginsDir, { recursive: true });
  removeExisting(targetDir);

  if (useSymlink) {
    symlinkSync(PKG_ROOT, targetDir, process.platform === 'win32' ? 'junction' : 'dir');
  } else {
    mkdirSync(targetDir, { recursive: true });
    for (const entry of RUNTIME_ENTRIES) {
      const src = join(PKG_ROOT, entry);
      if (existsSync(src)) {
        cpSync(src, join(targetDir, entry), { recursive: true });
      }
    }
  }

  console.log(`agy-trace v${readVersion()} 安装完成：${targetDir}`);
  console.log('在 Antigravity 右上角「⋯ -> Plugins -> agy-trace」打开侧边栏（若未出现请重启客户端）。');
}

function cmdUninstall() {
  const targetDir = getTargetDir();
  if (!existsSync(targetDir)) {
    console.log(`未检测到已安装的 agy-trace：${targetDir}`);
    return;
  }
  removeExisting(targetDir);
  console.log(`已卸载 agy-trace：${targetDir}`);
}

function cmdDoctor() {
  const major = Number(process.versions.node.split('.')[0] || 0);
  const targetDir = getTargetDir();
  const appDataDir = join(homedir(), '.gemini', 'antigravity');
  const checks = [
    ['Node.js >= 22', major >= 22, process.version],
    ['插件安装目录', existsSync(targetDir), targetDir],
    ['Server 产物', existsSync(join(targetDir, 'dist', 'server', 'index.mjs')), 'dist/server/index.mjs'],
    ['Hook 产物', existsSync(join(targetDir, 'dist', 'hooks', 'trace-hook.mjs')), 'dist/hooks/trace-hook.mjs'],
    ['UI 产物', existsSync(join(targetDir, 'dist', 'ui', 'index.html')), 'dist/ui/index.html'],
    ['Antigravity 数据目录', existsSync(appDataDir), appDataDir],
  ];

  console.log(`agy-trace v${readVersion()} 环境检查：`);
  let allOk = true;
  for (const [label, ok, detail] of checks) {
    if (!ok) allOk = false;
    console.log(`  [${ok ? 'OK' : 'FAIL'}] ${label}: ${detail}`);
  }
  process.exit(allOk ? 0 : 1);
}

function printHelp() {
  console.log(`agy-trace v${readVersion()}

用法:
  npx agy-trace install              安装或更新插件到 Antigravity
  npx agy-trace install --symlink    以软链接方式安装（本地开发用）
  npx agy-trace uninstall            卸载插件
  npx agy-trace doctor               检查安装与运行环境
`);
}

const args = process.argv.slice(2);
const cmd = args[0] || 'help';

if (cmd === 'install') {
  cmdInstall(args.includes('--symlink'));
} else if (cmd === 'uninstall') {
  cmdUninstall();
} else if (cmd === 'doctor') {
  cmdDoctor();
} else {
  printHelp();
}
