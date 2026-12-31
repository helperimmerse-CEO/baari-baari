const TOKEN_KEY = 'baari_live_jwt';

let onSalonPausedHandler: ((message: string) => void) | null = null;

export function setOnSalonPausedHandler(fn: ((message: string) => void) | null) {
  onSalonPausedHandler = fn;
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

export async function api<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...options, headers });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text || 'Unexpected server response' };
  }
  if (!res.ok) {
    const payload = data as { error?: string; code?: string };
    const errMsg = payload?.error || `Request failed (${res.status})`;
    if (
      res.status === 403 &&
      (payload?.code === 'SALON_PAUSED' || errMsg.toLowerCase().includes('link expired')) &&
      onSalonPausedHandler &&
      !path.startsWith('/api/auth/login')
    ) {
      onSalonPausedHandler(errMsg);
    }
    throw new Error(errMsg);
  }
  return data as T;
}

export function subscribeRealtime(onEvent: (event: string, payload: unknown) => void): () => void {
  let es: EventSource | null = null;
  try {
    es = new EventSource('/api/events');
    const handler = (name: string) => (e: MessageEvent) => {
      try {
        onEvent(name, JSON.parse(e.data));
      } catch {
        onEvent(name, {});
      }
    };
    es.addEventListener('queue:updated', handler('queue:updated'));
    es.addEventListener('salon:updated', handler('salon:updated'));
    es.addEventListener('salon:paused', handler('salon:paused'));
    es.addEventListener('plans:updated', handler('plans:updated'));
    es.onerror = () => {
      // silent fallback polling always keeps UI fresh
    };
  } catch {
    // silent fallback polling always keeps UI fresh
  }

  // Always poll every 2s while tab is visible (fast voice alerts + Vercel serverless safe!)
  const poll = setInterval(() => {
    if (document.visibilityState === 'visible') {
      onEvent('poll', {});
    }
  }, 2000);

  const onVisible = () => {
    if (document.visibilityState === 'visible') {
      onEvent('poll', {});
    }
  };
  document.addEventListener('visibilitychange', onVisible);

  return () => {
    clearInterval(poll);
    document.removeEventListener('visibilitychange', onVisible);
    try {
      es?.close();
    } catch {
      // ignore
    }
  };
}
