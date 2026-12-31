const TOKEN_KEY = 'baari_live_jwt';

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
    const errMsg = (data as { error?: string })?.error || `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export function subscribeRealtime(onEvent: (event: string, payload: unknown) => void): () => void {
  let sseConnected = false;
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
    es.addEventListener('connected', () => {
      sseConnected = true;
    });
    es.addEventListener('queue:updated', handler('queue:updated'));
    es.addEventListener('salon:updated', handler('salon:updated'));
    es.addEventListener('plans:updated', handler('plans:updated'));
    es.onerror = () => {
      sseConnected = false;
    };
  } catch {
    sseConnected = false;
  }

  // Fallback polling for serverless hosts (e.g. Vercel) where long-lived SSE closes
  const poll = setInterval(() => {
    if (!sseConnected && document.visibilityState === 'visible') {
      onEvent('poll', {});
    }
  }, 8000);

  return () => {
    clearInterval(poll);
    try {
      es?.close();
    } catch {
      // ignore
    }
  };
}
