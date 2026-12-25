import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(name, 'utf8'));
const pkg = read('package.json');
const manifest = read('plugin.json');
const lock = read('package-lock.json');
if (process.argv.includes('--sync')) {
  manifest.version = pkg.version;
  writeFileSync('plugin.json', JSON.stringify(manifest, null, 2) + '\n');
} else {
  if (pkg.name !== manifest.name || [manifest.version, lock.version, lock.packages[''].version]
      .some((version) => version !== pkg.version)) {
    throw new Error('请核对 package.json、plugin.json 和 package-lock.json 的名称及版本');
  }
  if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== 'v' + pkg.version) {
    throw new Error('发布标签与 package.json 的版本不一致');
  }
  const bundle = spawnSync(process.execPath, ['bin/agy-trace.mjs', 'validate'], { stdio: 'inherit' });
  if (bundle.status !== 0) throw bundle.error ?? new Error('运行文件校验失败');
  const result = spawnSync('agy', ['plugin', 'validate', '--strict', '.'], { stdio: 'inherit' });
  if (result.error?.code === 'ENOENT') console.warn('未找到 agy，跳过官方严格校验');
  else if (result.error) throw result.error;
  else process.exitCode = result.status ?? 1;
}
