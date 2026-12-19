import { validConversationId } from './local-data.js';

export interface ConversationMeta {
  title: string;
  isRunning: boolean;
}

export function localServerAddress(addr: string): string | null {
  const match = /^(localhost|127\.0\.0\.1|\[::1\]):([1-9]\d{0,4})$/i.exec(addr);
  if (!match || Number(match[2]) > 65535) return null;
  return match[1].toLowerCase() === 'localhost' ? '127.0.0.1:' + match[2] : addr;
}

interface Conversation {
  id?: string;
  annotations?: { title?: string };
  state?: { summary?: string; runState?: string };
}

const cache = new Map<string, { at: number; data: Map<string, ConversationMeta> }>();
const CACHE_TTL_MS = 3000;

export async function fetchConversationMetaMap(id?: string): Promise<Map<string, ConversationMeta>> {
  if (id && !validConversationId(id)) return new Map();
  const addr = localServerAddress(process.env.ANTIGRAVITY_LS_ADDRESS || '');
  const csrf = process.env.ANTIGRAVITY_CSRF_TOKEN || '';
  if (!addr || !csrf) return new Map();
  const now = Date.now();
  const key = addr + '/' + (id ?? '');
  const cached = cache.get(key);
  if (cached && now - cached.at < CACHE_TTL_MS) return cached.data;
  const method = id ? 'GetConversation' : 'ListConversations';

  try {
    const res = await fetch(
      `http://${addr}/product.v1.ConversationService/${method}`,
      {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': csrf,
        },
        body: JSON.stringify(id ? { conversationId: id } : { pageSize: 50, includeArchived: true }),
        signal: AbortSignal.timeout(250),
      },
    );
    if (!res.ok) return id ? fetchConversationMetaMap() : new Map();
    const data = await res.json() as Conversation & { conversations?: Conversation[] };
    if (id && data.id !== id) return fetchConversationMetaMap();
    const next = new Map<string, ConversationMeta>();
    for (const c of id ? [data] : data.conversations || []) {
      if (!c.id) continue;
      const title = (c.annotations?.title || c.state?.summary || '').trim();
      const isRunning = c.state?.runState === 'RUN_STATE_RUNNING';
      if (title || isRunning) {
        next.set(c.id, { title, isRunning });
      }
    }
    cache.delete(key);
    if (cache.size >= 32) cache.delete(cache.keys().next().value!);
    cache.set(key, { at: now, data: next });
    return next;
  } catch {
    return new Map();
  }
}
