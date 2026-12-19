// 通过官方公开 ConversationService 获取对话真实标题与运行状态

export interface ConversationMeta {
  title: string;
  isRunning: boolean;
}

export function localServerAddress(addr: string): string | null {
  const match = /^(localhost|127\.0\.0\.1|\[::1\]):([1-9]\d{0,4})$/i.exec(addr);
  if (!match || Number(match[2]) > 65535) return null;
  return match[1].toLowerCase() === 'localhost' ? '127.0.0.1:' + match[2] : addr;
}

let cachedMap = new Map<string, ConversationMeta>();
let cachedAtMs = 0;
let cachedAddress = '';
const CACHE_TTL_MS = 3000;

export async function fetchConversationMetaMap(): Promise<Map<string, ConversationMeta>> {
  const addr = localServerAddress(process.env.ANTIGRAVITY_LS_ADDRESS || '');
  const csrf = process.env.ANTIGRAVITY_CSRF_TOKEN || '';
  if (!addr || !csrf) return new Map();
  const now = Date.now();
  if (addr === cachedAddress && now - cachedAtMs < CACHE_TTL_MS) return cachedMap;

  try {
    const res = await fetch(
      `http://${addr}/product.v1.ConversationService/ListConversations`,
      {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': csrf,
        },
        body: JSON.stringify({ pageSize: 50, includeArchived: true }),
        signal: AbortSignal.timeout(250),
      },
    );
    if (!res.ok) return new Map();
    const data = (await res.json()) as {
      conversations?: {
        id?: string;
        annotations?: { title?: string };
        state?: { summary?: string; runState?: string };
      }[];
    };
    const next = new Map<string, ConversationMeta>();
    for (const c of data.conversations || []) {
      if (!c.id) continue;
      const title = (c.annotations?.title || c.state?.summary || '').trim();
      const isRunning = c.state?.runState === 'RUN_STATE_RUNNING';
      if (title || isRunning) {
        next.set(c.id, { title, isRunning });
      }
    }
    cachedAddress = addr;
    cachedMap = next;
    cachedAtMs = now;
    return cachedMap;
  } catch {
    return new Map();
  }
}
