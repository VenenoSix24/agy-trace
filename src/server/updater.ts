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
        version: typeof parsed.version === 'string' ? parsed.version : '0.3.2',
        repoSlug: parseRepoSlug(parsed.repository),
      };
    }
  } catch {
    // 使用默认值
  }
  return { version: '0.3.2', repoSlug: '' };
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

async function fetchLatestFromNpm(version: string): Promise<string | null> {
  try {
    const res = await fetch('https://registry.npmjs.org/agy-trace/latest', {
      headers: {
        Accept: 'application/json',
        'User-Agent': `agy-trace/${version}`,
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { version?: string };
    return typeof data.version === 'string' && data.version.trim() ? data.version.trim() : null;
  } catch {
    return null;
  }
}

export async function checkForUpdate(): Promise<UpdateCheckResult> {
  const { version, repoSlug } = readPluginMeta();
  const checkedAtMs = Date.now();
  const fallbackReleaseUrl = repoSlug
    ? `https://github.com/${repoSlug}/releases`
    : 'https://www.npmjs.com/package/agy-trace';

  // 优先查 npm registry（无匿名限流），失败时回退 GitHub Releases
  const npmLatest = await fetchLatestFromNpm(version);
  if (npmLatest) {
    return {
      currentVersion: version,
      latestVersion: npmLatest,
      hasUpdate: compareSemver(npmLatest, version) > 0,
      releaseUrl: repoSlug
        ? `https://github.com/${repoSlug}/releases/tag/v${npmLatest}`
        : fallbackReleaseUrl,
      checkedAtMs,
    };
  }

  if (!repoSlug) {
    return {
      currentVersion: version,
      latestVersion: null,
      hasUpdate: false,
      releaseUrl: fallbackReleaseUrl,
      checkedAtMs,
      error: '无法连接 npm，请稍后重试',
    };
  }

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
        releaseUrl: fallbackReleaseUrl,
        checkedAtMs,
      };
    }
    if (!res.ok) {
      return {
        currentVersion: version,
        latestVersion: null,
        hasUpdate: false,
        releaseUrl: fallbackReleaseUrl,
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
      releaseUrl: data.html_url || fallbackReleaseUrl,
      checkedAtMs,
    };
  } catch {
    return {
      currentVersion: version,
      latestVersion: null,
      hasUpdate: false,
      releaseUrl: fallbackReleaseUrl,
      checkedAtMs,
      error: '无法连接更新源，请稍后重试',
    };
  }
}
