import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  MapPin,
  Clock,
  Check,
  Plus,
  QrCode,
  Banknote,
  BellRing,
  CheckCircle2,
  Timer,
  XCircle,
  Star,
  Sparkles,
  Navigation,
  Volume2,
  VolumeX,
  Trash2,
  Users,
} from 'lucide-react';
import { api } from '../api';
import { AuthUser, FeatureFlags, Lang, t } from '../types';
import {
  formatMoney,
  requestBrowserNotificationPermission,
  speakBilingualAlert,
  stopSpeechAlert,
  triggerNotification,
  unlockSpeechAudio,
} from '../utils';
import { QRCodeCanvas } from './QRCodeCanvas';

interface PublicSalonItem {
  _id: string;
  slug: string;
  name: string;
  city: string;
  shopStatus: string;
  salonRatingAvg?: number;
  salonRatingCount?: number;
}

interface SalonDetail {
  salon: {
    _id: string;
    slug: string;
    businessType?: 'salon' | 'medical';
    name: string;
    city: string;
    address: string;
    phone: string;
    shopStatus: string;
    salonRatingAvg: number;
    salonRatingCount: number;
    settings: { distanceThresholdKm: number; upiId: string };
    features: FeatureFlags;
    liveCrowd: number;
    hiddenLeaveCount: number;
  };
  services: { _id: string; name: string; nameHi?: string; price: number; durationMin: number }[];
  karigars: { _id: string; name: string; specialty: string; avatarColor: string; status: string; waitMin: number; waitingCount: number }[];
}

interface MyTicket {
  _id: string;
  tokenNumber: number;
  customerName: string;
  totalPrice: number;
  estimatedDurationMin: number;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  confirmedComing?: boolean;
  notifiedNext?: boolean;
  alarmSent?: boolean;
  swapReason?: string;
  rating?: number | null;
  salonRating?: number | null;
  ratingPrompted?: boolean;
  location?: { distanceKm?: number | null; permissionState?: string };
  salonId: { _id: string; name: string; slug: string; businessType?: 'salon' | 'medical'; settings?: { distanceThresholdKm: number } };
  karigarId?: { _id: string; name: string } | null;
  serviceSnapshots: { name: string }[];
  live: { position: number; peopleAhead: number; waitMin: number; isNextUp: boolean; nowServingToken?: number | null };
}

interface BookingMember {
  id: string;
  label: string;
  category: 'Man' | 'Woman' | 'Child' | 'Senior';
  serviceIds: string[];
  karigarId: string;
}

const makeMember = (index: number, defaultName = '', category: BookingMember['category'] = 'Man'): BookingMember => ({
  id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  label: defaultName || (index === 1 ? '' : ''),
  category,
  serviceIds: [],
  karigarId: '',
});

export const CustomerView: React.FC<{
  user: AuthUser;
  lang: Lang;
  businessType?: 'salon' | 'medical';
  initialSalonSlug?: string | null;
  reloadSignal: number;
  showToast: (m: string, tone?: 'ok' | 'err' | 'warn') => void;
}> = ({ user, lang, businessType = 'salon', initialSalonSlug, reloadSignal, showToast }) => {
  const [allowedSalons, setAllowedSalons] = useState<PublicSalonItem[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>(initialSalonSlug || '');
  const [detail, setDetail] = useState<SalonDetail | null>(null);
  const [myTickets, setMyTickets] = useState<MyTicket[]>([]);
  const [notifs, setNotifs] = useState<{ _id: string; title: string; body: string; type: string }[]>([]);
  const [mode, setMode] = useState<'book' | 'track'>('track');

  // Multi-member booking state (Man / Woman / Child / Senior)
  const [members, setMembers] = useState<BookingMember[]>([makeMember(1, user.name, 'Man')]);
  const [payMethod, setPayMethod] = useState<'upi_qr' | 'cash_now' | 'cash'>('cash');
  const [showQr, setShowQr] = useState(false);

  // Live GPS & fast repeating voice alert state
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'active' | 'denied'>('idle');
  const [voiceMuted, setVoiceMuted] = useState(false);
  const loadTicketsRef = useRef<() => void>(() => {});
  const lastNotifKeyRef = useRef<string>('');

  // Two-step Rating: Step 1 = Employee (Private), Step 2 = Salon (Public!)
  const [ratingScore, setRatingScore] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [salonScore, setSalonScore] = useState(5);
  const [salonReview, setSalonReview] = useState('');
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  const loadTickets = useCallback(async () => {
    try {
      const res = await api<{ tickets: MyTicket[]; notifications: typeof notifs; allowedSalons: PublicSalonItem[] }>('/api/customer/tickets');
      setMyTickets(res.tickets || []);
      setNotifs(res.notifications || []);
      setAllowedSalons(res.allowedSalons || []);
      if (!selectedSlug && (initialSalonSlug || res.allowedSalons?.[0]?.slug)) {
        setSelectedSlug(initialSalonSlug || res.allowedSalons[0].slug);
      }
    } catch {
      // ignore transient network errors
    }
  }, [initialSalonSlug, selectedSlug]);

  useEffect(() => {
    loadTicketsRef.current = loadTickets;
  }, [loadTickets]);

  useEffect(() => {
    loadTickets();
    requestBrowserNotificationPermission();
  }, [loadTickets, reloadSignal]);

  useEffect(() => {
    if (!selectedSlug) return;
    api<SalonDetail>(`/api/salons/${selectedSlug}/public`)
      .then(setDetail)
      .catch(() => setDetail(null));
  }, [selectedSlug, reloadSignal]);

  // ONLY show ACTIVE tokens (waiting / in_service) inside My Token! Completed/cancelled tokens disappear immediately.
  const activeTokens = myTickets.filter(
    (tk) =>
      (tk.status === 'waiting' || tk.status === 'in_service') &&
      (!initialSalonSlug || tk.salonId?.slug === initialSalonSlug)
  );
  // Keep a swapped-behind customer quiet ONLY while someone is still ahead of them; once they reach #1 (peopleAhead === 0) alert them again!
  const waitingTokens = activeTokens.filter(
    (tk) => tk.status === 'waiting' && (!tk.swapReason || tk.live.peopleAhead === 0)
  );

  // Group simultaneous ready/next tokens (e.g. 1 customer booked #1, #2, #3 for 3 free employees!)
  const nowReadyTokens = waitingTokens.filter((tk) => tk.live.peopleAhead === 0 || tk.alarmSent);
  const nextUpTokens = waitingTokens.filter(
    (tk) => !(tk.live.peopleAhead === 0 || tk.alarmSent) && (tk.live.peopleAhead === 1 || tk.notifiedNext)
  );
  const alertGroupTokens =
    nowReadyTokens.length > 0 ? nowReadyTokens : nextUpTokens.length > 0 ? nextUpTokens : waitingTokens.slice(0, 1);
  const alertStage: 'now' | 'next' | 'waiting' | null =
    nowReadyTokens.length > 0
      ? 'now'
      : nextUpTokens.length > 0
      ? 'next'
      : waitingTokens.length > 0
      ? 'waiting'
      : null;
  const primaryAlertToken = alertGroupTokens[0] || null;
  const alertTokenNums = alertGroupTokens.map((t) => t.tokenNumber);
  const alertTokenNumsKey = alertTokenNums.join(',');

  // Rating popups STILL work right after service finishes (independent of My Token list!)
  const pendingEmpRating = myTickets.find(
    (tk) => tk.status === 'completed' && tk.ratingPrompted && !tk.rating && !dismissedIds.includes(tk._id)
  );
  const pendingSalonRating = myTickets.find(
    (tk) => tk.status === 'completed' && tk.rating && !tk.salonRating && !dismissedIds.includes(`salon_${tk._id}`)
  );

  const resolvedType: 'salon' | 'medical' =
    detail?.salon.businessType === 'medical' || businessType === 'medical' ? 'medical' : 'salon';
  const isMed = resolvedType === 'medical';
  const spotWord = isMed ? 'cabin' : 'chair';
  const orgWord = isMed ? 'Hospital / Medical' : 'Salon';
  const staffWord = isMed ? 'Doctor / Staff' : 'Staff';

  // Bilingual Hindi → English Voice + Mobile Push Notification (repeats every 30s!)
  // Counts & announces ALL simultaneous tokens together when multiple employees are free!
  const alertTokenId = primaryAlertToken?._id || '';
  const alertTokenNumber = primaryAlertToken?.tokenNumber || 0;
  const alertTokenName = primaryAlertToken?.customerName || '';
  const alertNowServing = primaryAlertToken?.live.nowServingToken ?? null;
  const alertAhead = primaryAlertToken?.live.peopleAhead ?? 0;
  const alertWaitMin = primaryAlertToken?.live.waitMin ?? 0;

  useEffect(() => {
    if (!primaryAlertToken || !alertStage) {
      stopSpeechAlert();
      return;
    }

    const nums = alertTokenNumsKey ? alertTokenNumsKey.split(',').map(Number).filter(Boolean) : [alertTokenNumber];
    const isMulti = nums.length > 1;
    const notifKey = `${alertStage}_${alertTokenNumsKey}_${alertAhead}_${alertNowServing ?? 'none'}`;
    if (lastNotifKeyRef.current !== notifKey) {
      lastNotifKeyRef.current = notifKey;
      const servingTxt = alertNowServing ? (isMed ? `Now serving #${alertNowServing}` : `Now cutting #${alertNowServing}`) : `${isMed ? 'Cabin' : 'Chair'} free`;
      const title = isMulti
        ? alertStage === 'now'
          ? `🚨 ${nums.length} Tokens Ready Now: #${nums.join(', #')}`
          : `🔔 ${nums.length} Tokens Next Up: #${nums.join(', #')}`
        : alertStage === 'now'
        ? `🚨 Token #${alertTokenNumber} (${alertTokenName}) — YOUR TURN!`
        : alertStage === 'next'
        ? `🔔 Token #${alertTokenNumber} (${alertTokenName}) — NEXT UP!`
        : `⏳ Token #${alertTokenNumber} (${alertTokenName}) — ${alertAhead} ahead`;
      const body = isMulti ? `Multiple staff are free — please proceed to your ${spotWord}s!` : `${servingTxt} • Est. wait ~${alertWaitMin} min`;
      triggerNotification(title, body);
    }

    if (voiceMuted) {
      stopSpeechAlert();
      return;
    }

    const fireVoice = () => {
      speakBilingualAlert({
        stage: alertStage,
        tokenNumber: alertTokenNumber,
        tokenName: alertTokenName,
        tokenNumbers: isMulti ? nums : undefined,
        nowServingToken: alertNowServing,
        peopleAhead: alertAhead,
        waitMin: alertWaitMin,
        businessType: resolvedType,
      });
    };

    fireVoice();
    // Repeat notification every 30 seconds until service starts or turn swaps
    const repeatTimer = setInterval(fireVoice, 30000);
    return () => {
      clearInterval(repeatTimer);
      stopSpeechAlert();
    };
  }, [
    alertTokenId,
    alertStage,
    alertTokenNumber,
    alertTokenName,
    alertTokenNumsKey,
    alertNowServing,
    alertAhead,
    alertWaitMin,
    voiceMuted,
    Boolean(primaryAlertToken),
  ]);

  // REAL Live GPS Tracking via watchPosition on first waiting token
  const gpsTicketId = waitingTokens[0]?._id || '';
  useEffect(() => {
    if (!gpsTicketId || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsStatus('active');
        api(`/api/tickets/${gpsTicketId}/location`, {
          method: 'POST',
          body: JSON.stringify({ lat: pos.coords.latitude, lng: pos.coords.longitude, permissionState: 'granted' }),
        })
          .then(() => loadTicketsRef.current())
          .catch(() => {});
      },
      () => {
        setGpsStatus('denied');
        api(`/api/tickets/${gpsTicketId}/location`, {
          method: 'POST',
          body: JSON.stringify({ permissionState: 'denied' }),
        }).catch(() => {});
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [gpsTicketId]);

  // Multi-member totals
  const memberTotals = members.map((m) => {
    const svcs = detail?.services.filter((s) => m.serviceIds.includes(s._id)) || [];
    return {
      price: svcs.reduce((s, x) => s + x.price, 0),
      min: svcs.reduce((s, x) => s + x.durationMin, 0),
    };
  });
  const totalPrice = memberTotals.reduce((s, x) => s + x.price, 0);
  const totalMin = memberTotals.reduce((s, x) => s + x.min, 0);
  const allMembersValid = members.length > 0 && members.every((m) => m.serviceIds.length > 0);

  const updateMember = (id: string, patch: Partial<BookingMember>) => {
    setMembers((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };

  const toggleMemberService = (memberId: string, serviceId: string) => {
    setMembers((prev) =>
      prev.map((m) => {
        if (m.id !== memberId) return m;
        const on = m.serviceIds.includes(serviceId);
        return { ...m, serviceIds: on ? m.serviceIds.filter((x) => x !== serviceId) : [...m.serviceIds, serviceId] };
      })
    );
  };

  const handleBook = async () => {
    if (!detail || !allMembersValid) return;
    unlockSpeechAudio();
    requestBrowserNotificationPermission();
    if (payMethod === 'upi_qr' && !showQr) {
      setShowQr(true);
      return;
    }
    try {
      const res = await api<{ tickets: MyTicket[] }>('/api/tickets/batch', {
        method: 'POST',
        body: JSON.stringify({
          salonId: detail.salon._id,
          customerName: user.name,
          customerPhone: user.phone,
          members: members.map((m, i) => ({
            label: m.label.trim() || (i === 0 ? user.name : `${m.category} ${i + 1}`),
            category: m.category,
            serviceIds: m.serviceIds,
            karigarId: m.karigarId || null,
          })),
          source: initialSalonSlug ? 'qr' : 'app',
          paymentMethod: payMethod,
        }),
      });
      setShowQr(false);
      setMembers([makeMember(1, user.name, 'Man')]);
      setMode('track');
      const count = res.tickets?.length || 1;
      showToast(
        t(
          lang,
          `${count} token${count > 1 ? 's' : ''} booked! Live voice alerts active.`,
          `${count} टोकन बुक हो गए! वॉइस अलर्ट चालू है।`
        ),
        'ok'
      );
      loadTickets();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const handleRateEmployee = async (ticketId: string) => {
    try {
      await api(`/api/tickets/${ticketId}/rate`, { method: 'POST', body: JSON.stringify({ rating: ratingScore, reviewText }) });
      setReviewText('');
      showToast(t(lang, 'Employee rating saved privately! Now rate the salon.', 'कारीगर की रेटिंग सेव हुई! अब सैलून को रेट करें।'), 'ok');
      loadTickets();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const handleRateSalon = async (ticketId: string) => {
    try {
      await api(`/api/tickets/${ticketId}/rate-salon`, { method: 'POST', body: JSON.stringify({ rating: salonScore, reviewText: salonReview }) });
      setSalonReview('');
      showToast(t(lang, 'Thank you! Your salon rating is now live.', 'धन्यवाद! आपकी सैलून रेटिंग जुड़ गई।'), 'ok');
      loadTickets();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const upiUri = detail
    ? `upi://pay?pa=${encodeURIComponent(detail.salon.settings.upiId || 'salon@ybl')}&pn=${encodeURIComponent(detail.salon.name)}&am=${totalPrice}&cu=INR`
    : '';

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-6 py-5 space-y-4">
      <div className="card-warm rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          {initialSalonSlug && detail ? (
            <div className="font-extrabold text-lg text-stone-900">{detail.salon.name}</div>
          ) : (
              <select
                value={selectedSlug}
                onChange={(e) => {
                  setSelectedSlug(e.target.value);
                  setMembers([makeMember(1, user.name, 'Man')]);
                }}
                className="font-extrabold text-lg text-stone-900 bg-transparent border-b border-dashed border-stone-300 cursor-pointer"
              >
                {allowedSalons.length === 0 && <option value="">{isMed ? 'Scan a hospital/medical QR code to join' : 'Scan a salon QR code to join'}</option>}
              {allowedSalons.map((s) => (
                <option key={s._id} value={s.slug}>
                  {s.name} ({s.city})
                </option>
              ))}
            </select>
          )}
          {detail && (
            <div className="text-xs text-stone-500 flex items-center gap-2 flex-wrap mt-0.5">
              <span className="capitalize font-bold text-emerald-700">{detail.salon.shopStatus}</span>
              <span>• Live Crowd: <b>{detail.salon.liveCrowd}</b></span>
              <span>• <MapPin className="w-3 h-3 inline text-[#C2410C]" /> {detail.salon.city}</span>
            </div>
          )}
        </div>
        <div className="flex bg-stone-100 p-1 rounded-xl text-xs font-bold shrink-0">
          <button
            onClick={() => setMode('book')}
            className={`px-3 py-1.5 rounded-lg cursor-pointer ${mode === 'book' ? 'bg-stone-900 text-white' : 'text-stone-600'}`}
          >
            Book Token{members.length > 1 ? ` (${members.length})` : ''}
          </button>
          <button
            onClick={() => setMode('track')}
            className={`px-3 py-1.5 rounded-lg cursor-pointer flex items-center gap-1 ${mode === 'track' ? 'bg-[#C2410C] text-white' : 'text-stone-600'}`}
          >
            <BellRing className="w-3.5 h-3.5" /> My Tokens ({activeTokens.length})
          </button>
        </div>
      </div>

      {/* TRACKER — SHOWS ONLY ACTIVE TOKENS (COMPLETED TOKENS AUTOMATICALLY REMOVED!) */}
      {mode === 'track' && (
        <div className="space-y-4">
          {activeTokens.length === 0 ? (
            <div className="card-warm rounded-2xl p-8 text-center space-y-3 text-xs text-stone-500">
              <div>No active token right now. Completed tokens are automatically removed after service finishes.</div>
              <button onClick={() => setMode('book')} className="px-4 py-2 rounded-xl bg-[#C2410C] text-white font-bold cursor-pointer">
                + Book Token (Single / Family)
              </button>
            </div>
          ) : (
            <>
              {/* Global Voice Mute/Unlock Bar */}
              {primaryAlertToken && (
                <div className={`rounded-2xl p-3 border flex flex-wrap items-center justify-between gap-2 text-xs ${alertStage === 'now' ? 'bg-rose-600 text-white border-rose-700 pulse-alarm' : alertStage === 'next' ? 'bg-amber-400 text-stone-950 border-amber-500' : 'bg-stone-900 text-white border-stone-800'}`}>
                  <div className="font-bold">
                    {alertTokenNums.length > 1
                      ? alertStage === 'now'
                        ? `🚨 ${alertTokenNums.length} Tokens Ready NOW (#${alertTokenNums.join(', #')}) — Proceed to chairs! (Repeats every 30s)`
                        : `🔔 ${alertTokenNums.length} Tokens Next (#${alertTokenNums.join(', #')}) — Get ready! (Repeats every 30s)`
                      : alertStage === 'now'
                      ? `🚨 #${alertTokenNumber} (${alertTokenName}) — YOUR TURN NOW! (Repeats every 30s)`
                      : alertStage === 'next'
                      ? `🔔 #${alertTokenNumber} (${alertTokenName}) — NEXT UP! (Repeats every 30s)`
                      : `🔊 Live voice tracking #${alertTokenNumber} (${alertTokenName}) • ${alertAhead} ahead (Repeats every 30s)`}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => {
                        unlockSpeechAudio();
                        setVoiceMuted(!voiceMuted);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {voiceMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      {voiceMuted ? 'Unmute Voice' : 'Mute'}
                    </button>
                    <button
                      onClick={() => {
                        unlockSpeechAudio();
                        speakBilingualAlert({
                          stage: alertStage || 'waiting',
                          tokenNumber: alertTokenNumber,
                          tokenName: alertTokenName,
                          tokenNumbers: alertTokenNums.length > 1 ? alertTokenNums : undefined,
                          nowServingToken: alertNowServing,
                          peopleAhead: alertAhead,
                          waitMin: alertWaitMin,
                          businessType: resolvedType,
                        });
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 font-bold cursor-pointer"
                    >
                      Speak Now
                    </button>
                  </div>
                </div>
              )}

              {activeTokens.map((tk) => {
                const isAlert =
                  tk.status === 'waiting' &&
                  !tk.swapReason &&
                  (tk.live.peopleAhead === 0 || tk.live.peopleAhead === 1 || tk.notifiedNext || tk.alarmSent);
                return (
                  <div key={tk._id} className="card-hero rounded-3xl p-5 sm:p-6 space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs text-stone-400">
                          {tk.customerName} • {tk.salonId?.name}
                        </div>
                        <div className="text-5xl font-extrabold text-orange-400">#{tk.tokenNumber}</div>
                        <div className="text-xs text-stone-300 mt-1">
                          {tk.serviceSnapshots.map((s) => s.name).join(', ')} • Staff: <b>{tk.karigarId?.name || 'Auto'}</b>
                        </div>
                      </div>
                      <div className="text-right text-xs space-y-2">
                        <div className={`px-3 py-1 rounded-full font-bold capitalize ${tk.status === 'in_service' ? 'bg-emerald-500 text-stone-950' : isAlert ? 'bg-rose-600 text-white' : 'bg-white/15'}`}>
                          {tk.status.replace('_', ' ')}
                        </div>
                        <div className="text-stone-300">
                          {formatMoney(tk.totalPrice)} • {tk.paymentStatus}
                        </div>
                      </div>
                    </div>

                    {tk.swapReason && (
                      <div className="rounded-xl bg-sky-500/20 border border-sky-400/40 p-3 text-xs text-sky-100">{tk.swapReason}</div>
                    )}

                    {tk.status === 'in_service' && (
                      <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/40 p-3 text-xs text-emerald-100 font-semibold">
                        ✅ Service in progress! Once finished, this token will be cleared and rating popup will appear.
                      </div>
                    )}

                    {tk.status === 'waiting' && (
                      <>
                        <div className="grid grid-cols-4 gap-2 text-center">
                          <div className="bg-white/10 rounded-xl p-2.5">
                            <div className="text-[10px] text-stone-300">Cutting</div>
                            <div className="text-lg font-extrabold text-sky-300">
                              {tk.live.nowServingToken ? `#${tk.live.nowServingToken}` : 'Free'}
                            </div>
                          </div>
                          <div className="bg-white/10 rounded-xl p-2.5">
                            <div className="text-[10px] text-stone-300">Position</div>
                            <div className="text-lg font-extrabold">#{tk.live.position}</div>
                          </div>
                          <div className="bg-white/10 rounded-xl p-2.5">
                            <div className="text-[10px] text-stone-300">Ahead</div>
                            <div className="text-lg font-extrabold text-orange-300">{tk.live.peopleAhead}</div>
                          </div>
                          <div className="bg-white/10 rounded-xl p-2.5">
                            <div className="text-[10px] text-stone-300">Wait</div>
                            <div className="text-lg font-extrabold text-emerald-300">{tk.live.waitMin}m</div>
                          </div>
                        </div>

                        <div className="text-[11px] bg-white/8 rounded-xl px-3 py-2 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <Navigation className="w-3.5 h-3.5 text-emerald-400" /> Live GPS:{' '}
                            {gpsStatus === 'active' ? 'Tracking Active ✓' : gpsStatus === 'denied' ? 'Denied — use Coming button' : 'Requesting...'}
                          </span>
                          {tk.location?.distanceKm != null && <b>{tk.location.distanceKm} km away</b>}
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-xs font-bold">
                          <button
                            onClick={() =>
                              api(`/api/tickets/${tk._id}/confirm-coming`, { method: 'POST' }).then(() => {
                                showToast('Confirmed!', 'ok');
                                loadTickets();
                              })
                            }
                            className="py-2.5 rounded-xl bg-emerald-600 text-white cursor-pointer flex items-center justify-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Coming
                          </button>
                          <button
                            onClick={() =>
                              api(`/api/tickets/${tk._id}/late`, { method: 'POST', body: JSON.stringify({ extraMin: 15 }) }).then(() => {
                                showToast('Salon notified (+15m)', 'warn');
                                loadTickets();
                              })
                            }
                            className="py-2.5 rounded-xl bg-amber-400 text-stone-950 cursor-pointer flex items-center justify-center gap-1"
                          >
                            <Timer className="w-3.5 h-3.5" /> Late +15m
                          </button>
                          <button
                            onClick={() =>
                              api(`/api/tickets/${tk._id}/cancel`, { method: 'POST' }).then(() => {
                                showToast('Token cancelled', 'ok');
                                loadTickets();
                              })
                            }
                            className="py-2.5 rounded-xl bg-white/10 text-white cursor-pointer flex items-center justify-center gap-1"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Cancel
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </>
          )}

          {notifs.length > 0 && (
            <div className="card-warm rounded-2xl p-4 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-stone-500">Live Alerts</div>
              {notifs.map((n) => (
                <div key={n._id} className={`p-3 rounded-xl text-xs border ${n.type === 'alarm' ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                  <div className="font-bold">{n.title}</div>
                  <div>{n.body}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MULTI-MEMBER / FAMILY BOOKING */}
      {mode === 'book' && detail && (
        <div className="space-y-4">
          {detail.salon.shopStatus !== 'open' && (
            <div className="rounded-2xl bg-rose-50 border-2 border-rose-300 p-4 text-xs font-bold text-rose-900">
              {detail.salon.shopStatus === 'break'
                ? `⏸ ${orgWord} is currently on break. Booking will be enabled once it reopens.`
                : `🔒 ${orgWord} is currently closed. You can book a token only when status is Open.`}
            </div>
          )}
          <div className="flex items-center justify-between">
            <div className="font-bold text-sm text-stone-900 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#C2410C]" />
              Book for 1 or Multiple People ({members.length} token{members.length > 1 ? 's' : ''})
            </div>
            <button
              type="button"
              onClick={() => setMembers((prev) => [...prev, makeMember(prev.length + 1, '', 'Child')])}
              className="px-3 py-1.5 rounded-xl bg-stone-900 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Person / Child
            </button>
          </div>

          {detail.services.length === 0 ? (
            <div className="card-warm rounded-2xl p-6 text-center text-xs text-stone-400">
              Salon owner has not added services yet.
            </div>
          ) : (
            members.map((m, idx) => (
              <div key={m.id} className="card-warm rounded-2xl p-4 space-y-3 border-2 border-stone-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-extrabold text-sm text-[#C2410C]">
                    Person {idx + 1} • Token #{idx + 1}
                    {memberTotals[idx].price > 0 && (
                      <span className="ml-2 text-stone-600 font-semibold text-xs">
                        {formatMoney(memberTotals[idx].price)} • {memberTotals[idx].min}m
                      </span>
                    )}
                  </div>
                  {members.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setMembers((prev) => prev.filter((x) => x.id !== m.id))}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="grid sm:grid-cols-3 gap-2">
                  <select
                    value={m.category}
                    onChange={(e) => updateMember(m.id, { category: e.target.value as BookingMember['category'] })}
                    className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs font-bold"
                  >
                    <option value="Man">Man</option>
                    <option value="Woman">Woman</option>
                    <option value="Child">Child</option>
                    <option value="Senior">Senior</option>
                  </select>
                  <input
                    value={m.label}
                    onChange={(e) => updateMember(m.id, { label: e.target.value })}
                    placeholder={`Name (e.g. ${m.category === 'Child' ? 'Beta / Aarav' : idx === 0 ? user.name : 'Friend / Brother'})`}
                    className="sm:col-span-2 px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs"
                  />
                </div>

                <div className="grid sm:grid-cols-2 gap-2">
                  {detail.services.map((s) => {
                    const on = m.serviceIds.includes(s._id);
                    return (
                      <button
                        type="button"
                        key={s._id}
                        onClick={() => toggleMemberService(m.id, s._id)}
                        className={`p-2.5 rounded-xl border text-left flex justify-between items-center cursor-pointer ${
                          on ? 'bg-orange-50 border-[#C2410C]' : 'bg-white border-stone-200'
                        }`}
                      >
                        <div>
                          <div className="font-bold text-xs">{s.name}</div>
                          <div className="text-[11px] text-stone-500">
                            <Clock className="w-3 h-3 inline" /> {s.durationMin}m • <b>{formatMoney(s.price)}</b>
                          </div>
                        </div>
                        <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${on ? 'bg-[#C2410C] text-white border-[#C2410C]' : 'border-stone-300'}`}>
                          {on ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="text-xs font-bold uppercase tracking-wider text-stone-500">{staffWord}:</div>
                  <button
                    type="button"
                    onClick={() => updateMember(m.id, { karigarId: '' })}
                    className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer inline-flex items-center gap-1 ${
                      m.karigarId === '' ? 'bg-emerald-50 border-emerald-600 text-emerald-800' : 'bg-white border-stone-200'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" /> Fastest Auto
                  </button>
                  {detail.karigars.map((k) => (
                    <button
                      type="button"
                      key={k._id}
                      onClick={() => updateMember(m.id, { karigarId: k._id })}
                      className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
                        m.karigarId === k._id ? 'bg-orange-50 border-[#C2410C] text-[#C2410C]' : 'bg-white border-stone-200'
                      }`}
                    >
                      {k.name} (~{k.waitMin}m)
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}

          <div className="card-warm rounded-2xl p-4 space-y-3">
            <h2 className="font-bold text-base">Payment (All {members.length} Token{members.length > 1 ? 's' : ''})</h2>
            <div className="grid sm:grid-cols-3 gap-2 text-xs font-bold">
              {detail.salon.features.onlinePayments && (
                <button
                  onClick={() => setPayMethod('upi_qr')}
                  className={`p-3 rounded-xl border flex items-center gap-2 cursor-pointer ${payMethod === 'upi_qr' ? 'bg-orange-50 border-[#C2410C]' : 'bg-white border-stone-200'}`}
                >
                  <QrCode className="w-4 h-4 text-[#C2410C]" /> UPI QR Now
                </button>
              )}
              <button
                onClick={() => setPayMethod('cash_now')}
                className={`p-3 rounded-xl border flex items-center gap-2 cursor-pointer ${payMethod === 'cash_now' ? 'bg-amber-50 border-amber-600' : 'bg-white border-stone-200'}`}
              >
                <Banknote className="w-4 h-4 text-amber-700" /> Cash Now
              </button>
              <button
                onClick={() => setPayMethod('cash')}
                className={`p-3 rounded-xl border flex items-center gap-2 cursor-pointer ${payMethod === 'cash' ? 'bg-emerald-50 border-emerald-600' : 'bg-white border-stone-200'}`}
              >
                <Banknote className="w-4 h-4 text-emerald-700" /> Cash Later
              </button>
            </div>
            <div className="rounded-2xl bg-stone-900 text-white p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs text-stone-400">Grand Total ({members.length} token{members.length > 1 ? 's' : ''})</div>
                <div className="text-2xl font-extrabold text-orange-400">
                  {formatMoney(totalPrice)} <span className="text-xs text-stone-300 font-normal">• {totalMin}m</span>
                </div>
              </div>
              <button
                disabled={!allMembersValid || detail.salon.shopStatus !== 'open'}
                onClick={handleBook}
                className="px-5 py-3 rounded-xl bg-[#C2410C] text-white font-bold text-sm cursor-pointer disabled:opacity-40"
              >
                {detail.salon.shopStatus !== 'open'
                  ? detail.salon.shopStatus === 'break'
                    ? `${isMed ? 'Medical' : 'Salon'} On Break`
                    : `${isMed ? 'Medical' : 'Salon'} Closed`
                  : `Book ${members.length} Token${members.length > 1 ? 's' : ''}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 1: Private Employee Rating Popup */}
      {pendingEmpRating && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 text-center shadow-2xl">
            <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400">Step 1 of 2 • Private</div>
            <h3 className="font-extrabold text-lg">Rate {pendingEmpRating.karigarId?.name || (isMed ? 'Your Doctor' : 'Your Stylist')}</h3>
            <p className="text-xs text-stone-500">
              Token #{pendingEmpRating.tokenNumber} ({pendingEmpRating.customerName}) — only the {orgWord.toLowerCase()} admin sees this.
            </p>
            <div className="flex justify-center gap-2">
              {[1, 2, 3, 4, 5].map((st) => (
                <button key={st} onClick={() => setRatingScore(st)} className="cursor-pointer">
                  <Star className={`w-8 h-8 ${st <= ratingScore ? 'fill-amber-400 text-amber-400' : 'text-stone-300'}`} />
                </button>
              ))}
            </div>
            <textarea
              value={reviewText}
              onChange={(e) => setReviewText(e.target.value)}
              rows={2}
              placeholder="Private feedback for owner (optional)"
              className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setDismissedIds([...dismissedIds, pendingEmpRating._id])} className="py-2.5 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer">
                Skip
              </button>
              <button onClick={() => handleRateEmployee(pendingEmpRating._id)} className="py-2.5 rounded-xl bg-[#C2410C] text-white text-xs font-bold cursor-pointer">
                Next → Rate Salon
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: Public Salon Rating Popup */}
      {!pendingEmpRating && pendingSalonRating && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 text-center shadow-2xl">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Step 2 of 2 • Public Rating</div>
            <h3 className="font-extrabold text-lg">Rate {pendingSalonRating.salonId?.name}</h3>
            <p className="text-xs text-stone-500">Your rating helps update this salon’s average score on the main website!</p>
            <div className="flex justify-center gap-2">
              {[1, 2, 3, 4, 5].map((st) => (
                <button key={st} onClick={() => setSalonScore(st)} className="cursor-pointer">
                  <Star className={`w-8 h-8 ${st <= salonScore ? 'fill-emerald-500 text-emerald-500' : 'text-stone-300'}`} />
                </button>
              ))}
            </div>
            <textarea
              value={salonReview}
              onChange={(e) => setSalonReview(e.target.value)}
              rows={2}
              placeholder="How was your experience at this salon?"
              className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setDismissedIds([...dismissedIds, `salon_${pendingSalonRating._id}`])} className="py-2.5 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer">
                Later
              </button>
              <button onClick={() => handleRateSalon(pendingSalonRating._id)} className="py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">
                Submit Salon Rating
              </button>
            </div>
          </div>
        </div>
      )}

      {/* UPI QR Modal */}
      {showQr && detail && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full text-center space-y-4 shadow-2xl">
            <div className="font-extrabold text-lg">Scan &amp; Pay UPI</div>
            <div className="inline-block p-3 border rounded-2xl">
              <QRCodeCanvas value={upiUri} size={180} />
            </div>
            <div className="text-2xl font-extrabold text-[#C2410C]">{formatMoney(totalPrice)}</div>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setShowQr(false)} className="py-2.5 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer">
                Back
              </button>
              <button onClick={handleBook} className="py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">
                I Have Paid ✓
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
