import React, { useCallback, useEffect, useState } from 'react';
import { Scissors, LogOut, Languages, CheckCircle2, AlertTriangle, X, Loader2, WifiOff } from 'lucide-react';
import { api, getToken, setOnSalonPausedHandler, setToken, subscribeRealtime } from './api';
import { AuthUser, Lang, UserRole, t } from './types';
import { AuthView } from './components/AuthView';
import { CustomerView } from './components/CustomerView';
import { KarigarView } from './components/KarigarView';
import { OwnerView } from './components/OwnerView';
import { SuperAdminView } from './components/SuperAdminView';
import { TvScreenView } from './components/TvScreenView';
import { playChime } from './utils';

function parseUrlParams() {
  if (typeof window === 'undefined') return { role: 'customer' as UserRole, salon: null as string | null, tv: null as string | null, isQr: false };
  const params = new URLSearchParams(window.location.search);
  const path = window.location.pathname;
  const tvPath = path.startsWith('/tv/') ? path.slice(4) : null;
  const salonPath = path.startsWith('/s/') ? path.slice(3) : null;
  return {
    role: (params.get('role') as UserRole | null) || 'customer',
    salon: params.get('salon') || salonPath || null,
    tv: params.get('tv') || tvPath || null,
    isQr: params.get('src') === 'qr',
  };
}

export function App() {
  const initial = parseUrlParams();
  const [lang, setLang] = useState<Lang>('en');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [apiOfflineReason, setApiOfflineReason] = useState<string>('');
  const [salonSlug, setSalonSlug] = useState<string | null>(initial.salon);
  const [reloadSignal, setReloadSignal] = useState(0);
  const [forcedAuthError, setForcedAuthError] = useState<string>('');
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'err' | 'warn' } | null>(null);

  const showToast = useCallback((text: string, tone: 'ok' | 'err' | 'warn' = 'ok') => {
    setToast({ text, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Check API/MongoDB health so offline DB shows a clear helpful banner
  useEffect(() => {
    const checkHealth = () => {
      fetch('/api/health')
        .then(async (r) => {
          const d = await r.json().catch(() => null);
          if (r.ok && d?.dbState === 'connected') {
            setApiOfflineReason('');
          } else if (d?.reason || d?.error) {
            setApiOfflineReason(d.reason || d.error);
          } else if (r.status === 404) {
            setApiOfflineReason('Backend API route (/api/health) returned 404 — backend is not deployed/running on this host.');
          } else {
            setApiOfflineReason(`API server error (HTTP ${r.status}).`);
          }
        })
        .catch(() => setApiOfflineReason('API server is unreachable.'));
    };
    checkHealth();
    const timer = setInterval(checkHealth, 15000);
    return () => clearInterval(timer);
  }, []);

  // Global handler: auto-logout Owner / Karigar if Super Admin pauses their salon!
  const handleForcedPauseLogout = useCallback(
    (msg?: string) => {
      const text = msg || 'Please connect the app owner, your link expired.';
      setToken(null);
      setUser(null);
      setForcedAuthError(text);
      showToast(text, 'err');
    },
    [showToast]
  );

  useEffect(() => {
    setOnSalonPausedHandler((msg) => {
      handleForcedPauseLogout(msg);
    });
    return () => setOnSalonPausedHandler(null);
  }, [handleForcedPauseLogout]);

  // Restore session
  useEffect(() => {
    const token = getToken();
    if (!token) {
      setChecking(false);
      return;
    }
    api<{ user: AuthUser }>('/api/auth/me')
      .then((res) => setUser(res.user))
      .catch((err) => {
        const msg = (err as Error)?.message || '';
        setToken(null);
        if (msg.toLowerCase().includes('link expired')) {
          setForcedAuthError(msg);
        }
      })
      .finally(() => setChecking(false));
  }, []);

  // Live SSE + continuous 3s polling updates
  useEffect(() => {
    if (!user) return;
    const unsub = subscribeRealtime((event, payload) => {
      if (event === 'salon:paused') {
        const data = payload as { salonId?: string; message?: string };
        if (
          (user.role === 'owner' || user.role === 'karigar') &&
          data?.salonId &&
          String(data.salonId) === String(user.salonId)
        ) {
          handleForcedPauseLogout(data.message);
          return;
        }
      }
      setReloadSignal((n) => n + 1);
      if (event === 'queue:updated' && (payload as { alarm?: boolean })?.alarm) {
        playChime('alarm');
      }
    });
    return unsub;
  }, [user, handleForcedPauseLogout]);

  const handleOpenSalonUrl = (slug: string) => {
    setSalonSlug(slug || null);
    const nextUrl = slug ? `/?salon=${slug}` : '/';
    window.history.pushState({}, '', nextUrl);
  };

  if (initial.tv) {
    return <TvScreenView slug={initial.tv} />;
  }

  const offlineBanner = apiOfflineReason ? (
    <div className="bg-rose-700 text-white text-xs font-semibold px-4 py-2 text-center flex items-center justify-center gap-2">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>{apiOfflineReason}</span>
    </div>
  ) : null;

  if (checking) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] flex flex-col">
        {offlineBanner}
        <div className="flex-1 flex items-center justify-center">
          <Loader2 className="w-7 h-7 animate-spin text-[#C2410C]" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        {offlineBanner}
        <AuthView
          lang={lang}
          setLang={setLang}
          initialRole={initial.role}
          initialSalonSlug={salonSlug}
          isQrScan={initial.isQr}
          initialError={forcedAuthError}
          onAuthenticated={(u) => {
            setForcedAuthError('');
            setUser(u);
          }}
          onOpenSalonUrl={handleOpenSalonUrl}
        />
      </>
    );
  }

  const roleBadge =
    user.role === 'super_admin'
      ? t(lang, 'Super Admin', 'सुपर एडमिन')
      : user.role === 'owner'
      ? t(lang, 'Salon Owner', 'मालिक')
      : user.role === 'karigar'
      ? t(lang, 'Staff (Karigar)', 'कारीगर')
      : t(lang, 'Customer', 'ग्राहक');

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F2] text-[#1C1917]">
      {offlineBanner}
      <header className="sticky top-0 z-40 bg-[#FAF7F2]/92 backdrop-blur-md border-b border-stone-200/80">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#C2410C] to-[#9A3412] flex items-center justify-center text-white shadow-sm">
              <Scissors className="w-4.5 h-4.5" />
            </div>
            <div className="leading-tight">
              <div className="font-extrabold text-[15px] text-stone-900">
                Baari <span className="text-[10px] font-bold px-2 py-0.5 ml-1 rounded-full bg-stone-900 text-white">{roleBadge}</span>
              </div>
              <div className="text-[11px] text-stone-500">{user.name}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button onClick={() => setLang(lang === 'en' ? 'hi' : 'en')} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-stone-200 text-xs font-bold cursor-pointer">
              <Languages className="w-3.5 h-3.5 text-[#C2410C]" />
              {lang === 'en' ? 'हिंदी' : 'English'}
            </button>
            <button
              onClick={() => { setForcedAuthError(''); setToken(null); setUser(null); }}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-stone-200 hover:border-rose-400 hover:text-rose-700 text-xs font-bold cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t(lang, 'Sign Out', 'लॉगआउट')}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 pb-12">
        {user.role === 'super_admin' && <SuperAdminView lang={lang} reloadSignal={reloadSignal} showToast={showToast} />}
        {user.role === 'owner' && <OwnerView lang={lang} reloadSignal={reloadSignal} showToast={showToast} />}
        {user.role === 'karigar' && <KarigarView lang={lang} reloadSignal={reloadSignal} showToast={showToast} />}
        {user.role === 'customer' && (
          <CustomerView user={user} lang={lang} initialSalonSlug={salonSlug} reloadSignal={reloadSignal} showToast={showToast} />
        )}
      </main>

      {toast && (
        <div className="fixed bottom-5 right-4 left-4 sm:left-auto sm:max-w-sm z-50">
          <div
            className={`rounded-2xl px-4 py-3 shadow-xl border flex items-center gap-2 text-xs font-bold ${
              toast.tone === 'err' ? 'bg-rose-700 text-white border-rose-800' : toast.tone === 'warn' ? 'bg-amber-400 text-stone-950 border-amber-500' : 'bg-emerald-900 text-white border-emerald-700'
            }`}
          >
            {toast.tone === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span className="flex-1">{toast.text}</span>
            <button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
