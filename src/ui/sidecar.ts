declare global {
  interface Window {
    sidecar?: {
      conversationId?: string;
      fetch(url: string, options: RequestInit): Promise<Response>;
    };
  }
}

export function pageSession(): string {
  return window.sidecar?.conversationId ?? '';
}

export async function callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T | null> {
  try {
    const res = await window.sidecar?.fetch('/trace', {
      method: 'POST',
      body: JSON.stringify({ name, args }),
    });
    return res?.ok ? await res.json() as T : null;
  } catch {
    return null;
  }
}

export function watchTheme() {
  const root = document.documentElement;
  const scheme = window.matchMedia('(prefers-color-scheme: dark)');
  const sync = () => {
    const color = getComputedStyle(document.body).backgroundColor;
    const rgb = color.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
    const dark = root.style.getPropertyValue('--background') && rgb
      ? Number(rgb[1]) * 0.299 + Number(rgb[2]) * 0.587 + Number(rgb[3]) * 0.114 < 128
      : scheme.matches;
    root.dataset.theme = dark ? 'dark' : 'light';
  };
  const observer = new MutationObserver(sync);
  observer.observe(root, { attributes: true, attributeFilter: ['style'] });
  scheme.addEventListener('change', sync);
  sync();
  return () => {
    observer.disconnect();
    scheme.removeEventListener('change', sync);
  };
}
