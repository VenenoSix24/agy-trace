import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { UpdateCheckResult } from '../shared/types.js';

// 读取插件版本并通过 GitHub Releases API 检查更新

export interface PluginMeta {
  version: string;
  repoSlug: string;
}

function parseRepoSlug(raw: unknown): string {
  const url =
    typeof raw === 'string'
      ? raw
      : raw && typeof raw === 'object' && typeof (raw as { url?: unknown }).url === 'string'
        ? (raw as { url: string }).url
        : '';
  const match = url.match(/github\.com\/([^/\s]+\/[^/\s#?]+)/i);
  return match ? match[1].replace(/\.git$/i, '') : '';
}

export function readPluginMeta(): PluginMeta {
  const here = dirname(fileURLToPath(import.meta.url));
  const manifestPath = resolve(here, '..', '..', 'plugin.json');
  try {
    if (existsSync(manifestPath)) {
      const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
        version?: string;
        repository?: unknown;
      };
      return {
        version: typeof parsed.version === 'string' ? parsed.version : '0.3.1',
        repoSlug: parseRepoSlug(parsed.repository),
      };
    }
  } catch {
    // 使用默认值
  }
  return { version: '0.3.1', repoSlug: '' };
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

export async function checkForUpdate(): Promise<UpdateCheckResult> {
  const { version, repoSlug } = readPluginMeta();
  const checkedAtMs = Date.now();
  if (!repoSlug) {
    return {
      currentVersion: version,
      latestVersion: null,
      hasUpdate: false,
      releaseUrl: '',
      checkedAtMs,
      error: '尚未配置 GitHub 仓库地址（请在 plugin.json 的 repository 中填写）',
    };
  }

  const releaseUrl = `https://github.com/${repoSlug}/releases`;
  try {
    const res = await fetch(`https://api.github.com/repos/${repoSlug}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `agy-trace/${version}`,
      },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 404) {
      return {
        currentVersion: version,
        latestVersion: version,
        hasUpdate: false,
        releaseUrl,
        checkedAtMs,
      };
    }
    if (!res.ok) {
      return {
        currentVersion: version,
        latestVersion: null,
        hasUpdate: false,
        releaseUrl,
        checkedAtMs,
        error: `检查失败（HTTP ${res.status}）`,
      };
    }
    const data = (await res.json()) as { tag_name?: string; html_url?: string };
    const latest = (data.tag_name || '').replace(/^v/i, '').trim() || version;
    return {
      currentVersion: version,
      latestVersion: latest,
      hasUpdate: compareSemver(latest, version) > 0,
      releaseUrl: data.html_url || releaseUrl,
      checkedAtMs,
    };
  } catch {
    return {
      currentVersion: version,
      latestVersion: null,
      hasUpdate: false,
      releaseUrl,
      checkedAtMs,
      error: '无法连接 GitHub，请稍后重试',
    };
  }
}
