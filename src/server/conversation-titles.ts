// 通过官方公开 ConversationService 获取对话真实标题与运行状态

export interface ConversationMeta {
  title: string;
  isRunning: boolean;
}

let cachedMap = new Map<string, ConversationMeta>();
let cachedAtMs = 0;
const CACHE_TTL_MS = 3000;

export async function fetchConversationMetaMap(): Promise<Map<string, ConversationMeta>> {
  const now = Date.now();
  if (now - cachedAtMs < CACHE_TTL_MS && cachedMap.size > 0) {
    return cachedMap;
  }

  const addr = process.env.ANTIGRAVITY_LS_ADDRESS || 'localhost:5387';
  const csrf = process.env.ANTIGRAVITY_CSRF_TOKEN || '';
  if (!csrf) return cachedMap;

  try {
    const res = await fetch(
      `http://${addr}/product.v1.ConversationService/ListConversations`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': csrf,
        },
        body: JSON.stringify({ pageSize: 50, includeArchived: true }),
        signal: AbortSignal.timeout(250),
      },
    );
    if (!res.ok) return cachedMap;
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
    cachedMap = next;
    cachedAtMs = now;
    return cachedMap;
  } catch {
    return cachedMap;
  }
}
