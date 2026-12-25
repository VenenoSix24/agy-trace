#!/usr/bin/env node
import {
  accessSync,
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// agy-trace 跨平台原子化 NPM 安装 / 卸载 / 自检 CLI

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(HERE, '..');
const PLUGIN_NAME = 'agy-trace';
const REQUIRED_JSON = ['plugin.json', 'hooks.json', 'mcp_config.json', 'sidecars/panel/sidecar.json'];
const REQUIRED_FILES = [
  'dist/server/index.mjs',
  'dist/server/panel.mjs',
  'sidecars/panel/main.mjs',
  'dist/hooks/trace-hook.mjs',
  'dist/ui/index.html',
  'assets/logo.svg',
];

function pluginsOption(args) {
  const idx = args.indexOf('--plugins-dir');
  const inline = args.find((arg) => arg.startsWith('--plugins-dir='));
  if (idx < 0 && !inline) return;
  const value = inline ? inline.slice('--plugins-dir='.length) : args[idx + 1];
  if (!value?.trim() || value.startsWith('--')) throw new Error('请指定有效的 --plugins-dir 路径');
  return value;
}

function getPluginsDir(customDir) {
  if (customDir) return resolve(customDir);
  const configDir = process.env.ANTIGRAVITY_CONFIG_DIR || process.env.GEMINI_CONFIG_DIR;
  if (configDir) return join(configDir, 'plugins');
  return join(homedir(), '.gemini', 'config', 'plugins');
}

function getTargetDir(customDir) {
  return join(getPluginsDir(customDir), PLUGIN_NAME);
}

function readVersion(root = PKG_ROOT) {
  try {
    const raw = JSON.parse(readFileSync(join(root, 'plugin.json'), 'utf8'));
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

function validateBundle(rootDir) {
  for (const rel of [...REQUIRED_JSON, ...REQUIRED_FILES]) {
    const full = join(rootDir, rel);
    const stat = statSync(full, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size === 0) {
      throw new Error('缺少或损坏的运行文件 ' + rel);
    }
    if (REQUIRED_JSON.includes(rel)) {
      const parsed = JSON.parse(readFileSync(full, 'utf8'));
      if (rel === 'sidecars/panel/sidecar.json' &&
          (parsed.command !== 'node' || parsed.args?.[0] !== 'main.mjs' || parsed.has_web_ui !== true ||
           !parsed.ui_config?.views?.some(view => view.path === '/' && view.entrypoint === 'SIDECAR_UI_ENTRYPOINT_AUX_PANE'))) {
        throw new Error('Sidecar 面板入口无效');
      }
      if (rel === 'plugin.json' && (parsed.name !== PLUGIN_NAME || !parsed.version)) {
        throw new Error('插件名称或版本无效');
      }
    }
  }
}

function assertOwned(target) {
  const stat = lstatSync(target, { throwIfNoEntry: false });
  if (!stat) return false;
  const manifest = join(target, 'plugin.json');
  if (!stat.isDirectory() && !stat.isSymbolicLink()) throw new Error('安装位置已被其他文件占用');
  if (stat.isSymbolicLink() && !statSync(target, { throwIfNoEntry: false })) {
    throw new Error('安装位置是失效的软链接，请先确认链接目标 ' + target);
  }
  if (!lstatSync(manifest, { throwIfNoEntry: false })?.isFile() ||
      JSON.parse(readFileSync(manifest, 'utf8')).name !== PLUGIN_NAME) {
    throw new Error('无法确认安装目录属于 agy-trace，已保留原目录 ' + target);
  }
  if (stat.isSymbolicLink()) return true;
  const allowed = [...REQUIRED_JSON, ...REQUIRED_FILES, 'README.md', 'LICENSE'];
  function inspect(dir, prefix = '') {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix + entry.name;
      if (entry.isFile() && (allowed.includes(rel) || entry.name === '.DS_Store')) continue;
      if (entry.isDirectory() && allowed.some((file) => file.startsWith(rel + '/'))) {
        inspect(join(dir, entry.name), rel + '/');
        continue;
      }
      throw new Error('发现额外文件，已保留原目录 ' + join(target, rel));
    }
  }
  inspect(target);
  return true;
}

function removeInstall(target) {
  if (lstatSync(target).isSymbolicLink()) unlinkSync(target);
  else rmSync(target, { recursive: true });
}

function cmdInstall(args) {
  checkNodeVersion();
  const useSymlink = args.includes('--symlink');
  const customDir = pluginsOption(args);
  validateBundle(PKG_ROOT);
  const pluginsDir = getPluginsDir(customDir);
  const targetDir = getTargetDir(customDir);
  mkdirSync(pluginsDir, { recursive: true });
  const target = join(realpathSync(pluginsDir), PLUGIN_NAME);
  const source = realpathSync(PKG_ROOT);
  const inside = relative(target, source);
  if (!isAbsolute(inside) && inside !== '..' && !inside.startsWith('..' + sep)) {
    throw new Error('安装目标包含当前安装源，已取消');
  }
  const existing = assertOwned(targetDir);
  const temp = mkdtempSync(join(pluginsDir, '.' + PLUGIN_NAME + '-'));
  const staging = join(temp, 'new');
  const backup = join(temp, 'previous');
  let retained = false;
  try {
    if (useSymlink) {
      symlinkSync(PKG_ROOT, staging, process.platform === 'win32' ? 'junction' : 'dir');
    } else {
      for (const entry of [...REQUIRED_JSON, ...REQUIRED_FILES]) {
        const dest = join(staging, entry);
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(join(PKG_ROOT, entry), dest);
      }
    }
    validateBundle(staging);
    if (existing) renameSync(targetDir, backup);
    try {
      renameSync(staging, targetDir);
    } catch (error) {
      if (existing) {
        retained = true;
        try {
          renameSync(backup, targetDir);
          retained = false;
        } catch (rollback) {
          throw new Error('安装失败 ' + error.message + '，恢复失败 ' + rollback.message + '，原目录位于 ' + backup);
        }
      }
      throw error;
    }
  } finally {
    if (!retained) {
      try { rmSync(temp, { recursive: true }); }
      catch (error) { console.warn('未能清理临时目录 ' + temp + '，' + error.message); }
    }
  }

  console.log(`agy-trace v${readVersion()} 安装完成：${targetDir}`);
  console.log('在 Antigravity 右上角「⋯ -> Plugins -> agy-trace」打开侧边栏（若未显示请重启客户端）。');
}

function cmdUninstall(args) {
  const customDir = pluginsOption(args);
  const targetDir = getTargetDir(customDir);
  if (!assertOwned(targetDir)) {
    console.log(`未检测到已安装的 agy-trace：${targetDir}`);
    return;
  }
  removeInstall(targetDir);
  console.log(`已卸载 agy-trace：${targetDir}`);
}

function cmdDoctor(args) {
  const customDir = pluginsOption(args);
  const major = Number(process.versions.node.split('.')[0] || 0);
  const targetDir = getTargetDir(customDir);
  const appDataDir = process.env.ANTIGRAVITY_APP_DATA_DIR || join(homedir(), '.gemini', 'antigravity');
  const readable = (path) => {
    try {
      accessSync(path, constants.R_OK);
      return statSync(path).isDirectory();
    } catch { return false; }
  };
  let sqlite = false;
  try { sqlite = !!createRequire(import.meta.url)('node:sqlite').DatabaseSync; } catch {}
  let bundleOk = false;
  let bundleDetail = '完整';
  try {
    validateBundle(targetDir);
    bundleOk = true;
  } catch (err) {
    bundleDetail = err instanceof Error ? err.message : String(err);
  }

  const checks = [
    ['Node.js >= 22', major >= 22, process.version],
    ['插件安装目录', existsSync(targetDir), targetDir],
    ['产物与配置完整性', bundleOk, bundleDetail],
    ['已安装版本', bundleOk, `v${readVersion(targetDir)}`],
    ['Antigravity 数据目录', readable(appDataDir), appDataDir],
  ];

  console.log(`agy-trace v${readVersion()} 环境检查：`);
  let allOk = true;
  for (const [label, ok, detail] of checks) {
    if (!ok) allOk = false;
    console.log(`  [${ok ? 'OK' : 'FAIL'}] ${label}: ${detail}`);
  }
  const logs = readable(join(appDataDir, 'brain'));
  const databases = readable(join(appDataDir, 'conversations'));
  console.log(sqlite ? '  [OK] Node SQLite 可用' : '  [WARN] Node SQLite 不可用，高级指标将回退到日志');
  if (!databases) console.log('  [WARN] 会话数据库目录不可读，部分高级指标不可用');
  if (!logs) console.log('  [WARN] 会话日志目录不可读，对话末尾状态条可能不可用');
  process.exitCode = allOk ? 0 : 1;
}

function printHelp() {
  console.log(`agy-trace v${readVersion()}

用法:
  npx agy-trace install              安装或更新插件到 Antigravity
  npx agy-trace install --symlink    以软链接方式安装（本地开发用）
  npx agy-trace uninstall            卸载插件
  npx agy-trace doctor               检查安装与运行环境

可选参数:
  --plugins-dir <path>               指定自定义插件目录
`);
}

const args = process.argv.slice(2);
const cmd = args[0] || 'help';

try {
  if (cmd === 'validate') validateBundle(PKG_ROOT);
  else if (cmd === 'install') cmdInstall(args.slice(1));
  else if (cmd === 'uninstall') cmdUninstall(args.slice(1));
  else if (cmd === 'doctor') cmdDoctor(args.slice(1));
  else printHelp();
} catch (error) {
  console.error('agy-trace ' + cmd + ' 失败，' + error.message);
  process.exitCode = 1;
}
