import { lstatSync, realpathSync } from 'node:fs';
import { join, relative } from 'node:path';

export function validConversationId(id: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(id) && !Object.hasOwn(Object.prototype, id);
}

export function localFile(root: string, ...parts: string[]): string | null {
  try {
    const base = realpathSync.native(root);
    const file = join(base, ...parts);
    if (relative(base, file).startsWith('..') || realpathSync.native(file) !== file) return null;
    return lstatSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

export function safeDatabasePath(root: string, id: string): string | null {
  if (!validConversationId(id)) return null;
  const file = localFile(root, 'conversations', id + '.db');
  if (!file) return null;
  for (const suffix of ['-wal', '-shm', '-journal']) {
    try {
      const stat = lstatSync(file + suffix, { throwIfNoEntry: false });
      if (stat && !stat.isFile()) return null;
    } catch {
      return null;
    }
  }
  return file;
}

export function sanitizeError(text: string): string {
  return text.slice(0, 1024)
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/\b(?:https?|ftp):\/\/\S+/gi, '[URL]')
    .replace(/\b(?:basic|bearer)\s+\S+/gi, '[已隐藏]')
    .replace(/\b(?:[\w-]*(?:key|token|secret|password|passwd|authorization|cookie))["']?\s*[:=]\s*.+/gi, '[已隐藏]')
    .replace(/--[\w-]*(?:key|token|secret|password|passwd)\s+.+/gi, '[已隐藏]')
    .replace(/(?:^|[\s"'(])(?:[A-Za-z]:[\\/]|~?\/)[^\s"']+/g, ' [路径]')
    .replace(/[\w.-]+@[\w.-]+\.[a-z]+/gi, '[邮箱]')
    .replace(/[\w-]{24,}/g, '[已隐藏]')
    .slice(0, 200);
}
