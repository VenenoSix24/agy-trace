#!/usr/bin/env node
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// agy-trace 跨平台原子化 NPM 安装 / 卸载 / 自检 CLI

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(HERE, '..');
const PLUGIN_NAME = 'agy-trace';
const RUNTIME_ENTRIES = ['plugin.json', 'hooks.json', 'mcp_config.json', 'assets', 'dist'];
const REQUIRED_JSON = ['plugin.json', 'hooks.json', 'mcp_config.json'];
const REQUIRED_FILES = [
  'dist/server/index.mjs',
  'dist/hooks/trace-hook.mjs',
  'dist/ui/index.html',
  'assets/logo.svg',
];

function parseFlagValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx >= 0 && args[idx + 1]) return args[idx + 1];
  const prefix = `${flag}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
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
  for (const rel of REQUIRED_JSON) {
    const full = join(rootDir, rel);
    if (!existsSync(full)) {
      throw new Error(`缺少配置文件: ${rel}`);
    }
    JSON.parse(readFileSync(full, 'utf8'));
  }
  for (const rel of REQUIRED_FILES) {
    const full = join(rootDir, rel);
    if (!existsSync(full) || statSync(full).size === 0) {
      throw new Error(`缺少或损坏的运行产物: ${rel}`);
    }
  }
}

function removePathSafe(target) {
  try {
    const st = lstatSync(target);
    if (st.isSymbolicLink() || st.isFile()) {
      rmSync(target, { force: true });
    } else if (st.isDirectory()) {
      rmSync(target, { recursive: true, force: true });
    }
  } catch {
    // 路径不存在时忽略
  }
}

function pathExistsOrLink(target) {
  try {
    lstatSync(target);
    return true;
  } catch {
    return false;
  }
}

function cmdInstall(args) {
  checkNodeVersion();
  const useSymlink = args.includes('--symlink');
  const customDir = parseFlagValue(args, '--plugins-dir');

  try {
    validateBundle(PKG_ROOT);
  } catch (err) {
    console.error(`安装包完整性校验失败: ${err instanceof Error ? err.message : String(err)}`);
    console.error('若在源码目录运行，请先执行 npm run build。');
    process.exit(1);
  }

  const pluginsDir = getPluginsDir(customDir);
  const targetDir = getTargetDir(customDir);
  mkdirSync(pluginsDir, { recursive: true });

  const suffix = `${process.pid}-${Date.now()}`;
  const stagingDir = join(pluginsDir, `.${PLUGIN_NAME}.staging-${suffix}`);
  const backupDir = join(pluginsDir, `.${PLUGIN_NAME}.backup-${suffix}`);
  let backedUp = false;

  try {
    if (useSymlink) {
      symlinkSync(PKG_ROOT, stagingDir, process.platform === 'win32' ? 'junction' : 'dir');
    } else {
      mkdirSync(stagingDir, { recursive: true });
      for (const entry of RUNTIME_ENTRIES) {
        const src = join(PKG_ROOT, entry);
        if (existsSync(src)) {
          cpSync(src, join(stagingDir, entry), { recursive: true });
        }
      }
      validateBundle(stagingDir);
    }

    if (pathExistsOrLink(targetDir)) {
      renameSync(targetDir, backupDir);
      backedUp = true;
    }

    renameSync(stagingDir, targetDir);

    if (backedUp) {
      removePathSafe(backupDir);
    }
  } catch (err) {
    removePathSafe(stagingDir);
    if (backedUp && !pathExistsOrLink(targetDir) && pathExistsOrLink(backupDir)) {
      try {
        renameSync(backupDir, targetDir);
      } catch {
        // 回滚失败交由下方报错提示
      }
    }
    console.error(`安装失败（已回滚）: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  console.log(`agy-trace v${readVersion()} 安装完成：${targetDir}`);
  console.log('在 Antigravity 右上角「⋯ -> Plugins -> agy-trace」打开侧边栏（若未显示请重启客户端）。');
}

function cmdUninstall(args) {
  const customDir = parseFlagValue(args, '--plugins-dir');
  const targetDir = getTargetDir(customDir);
  if (!pathExistsOrLink(targetDir)) {
    console.log(`未检测到已安装的 agy-trace：${targetDir}`);
    return;
  }
  removePathSafe(targetDir);
  console.log(`已卸载 agy-trace：${targetDir}`);
}

function cmdDoctor(args) {
  const customDir = parseFlagValue(args, '--plugins-dir');
  const major = Number(process.versions.node.split('.')[0] || 0);
  const targetDir = getTargetDir(customDir);
  const appDataDir = join(homedir(), '.gemini', 'antigravity');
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
    ['插件安装目录', pathExistsOrLink(targetDir), targetDir],
    ['产物与配置完整性', bundleOk, bundleDetail],
    ['已安装版本', bundleOk, `v${readVersion(targetDir)}`],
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

可选参数:
  --plugins-dir <path>               指定自定义插件目录
`);
}

const args = process.argv.slice(2);
const cmd = args[0] || 'help';

if (cmd === 'install') {
  cmdInstall(args.slice(1));
} else if (cmd === 'uninstall') {
  cmdUninstall(args.slice(1));
} else if (cmd === 'doctor') {
  cmdDoctor(args.slice(1));
} else {
  printHelp();
}
