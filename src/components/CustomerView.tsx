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
} from 'lucide-react';
import { api } from '../api';
import { AuthUser, FeatureFlags, Lang, t } from '../types';
import { formatMoney, requestBrowserNotificationPermission, speakBilingualAlert } from '../utils';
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
  salon: { _id: string; slug: string; name: string; city: string; address: string; phone: string; shopStatus: string; salonRatingAvg: number; salonRatingCount: number; settings: { distanceThresholdKm: number; upiId: string }; features: FeatureFlags; liveCrowd: number; hiddenLeaveCount: number };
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
  swapReason?: string;
  rating?: number | null;
  salonRating?: number | null;
  ratingPrompted?: boolean;
  location?: { distanceKm?: number | null; permissionState?: string };
  salonId: { _id: string; name: string; slug: string; settings?: { distanceThresholdKm: number } };
  karigarId?: { _id: string; name: string } | null;
  serviceSnapshots: { name: string }[];
  live: { position: number; peopleAhead: number; waitMin: number; isNextUp: boolean };
}

export const CustomerView: React.FC<{
  user: AuthUser;
  lang: Lang;
  initialSalonSlug?: string | null;
  reloadSignal: number;
  showToast: (m: string, tone?: 'ok' | 'err' | 'warn') => void;
}> = ({ user, lang, initialSalonSlug, reloadSignal, showToast }) => {
  const [allowedSalons, setAllowedSalons] = useState<PublicSalonItem[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>(initialSalonSlug || '');
  const [detail, setDetail] = useState<SalonDetail | null>(null);
  const [myTickets, setMyTickets] = useState<MyTicket[]>([]);
  const [notifs, setNotifs] = useState<{ _id: string; title: string; body: string; type: string }[]>([]);
  const [mode, setMode] = useState<'book' | 'track'>('track');

  // Booking state
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [karigarId, setKarigarId] = useState<string>('');
  const [payMethod, setPayMethod] = useState<'upi_qr' | 'cash_now' | 'cash'>('cash');
  const [showQr, setShowQr] = useState(false);

  // Live GPS & voice dedup refs
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'active' | 'denied'>('idle');
  const spokenRef = useRef<Record<string, boolean>>({});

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
      if ((res.tickets || []).every((tk) => tk.status !== 'waiting' && tk.status !== 'in_service')) {
        // leave mode as user chose
      }
    } catch {
      // ignore
    }
  }, [initialSalonSlug, selectedSlug]);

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

  const activeTicket = myTickets.find((tk) => (tk.status === 'waiting' || tk.status === 'in_service') && (!initialSalonSlug || tk.salonId?.slug === initialSalonSlug)) || myTickets.find((tk) => !initialSalonSlug || tk.salonId?.slug === initialSalonSlug) || null;
  const pendingEmpRating = myTickets.find((tk) => tk.status === 'completed' && tk.ratingPrompted && !tk.rating && !dismissedIds.includes(tk._id));
  const pendingSalonRating = myTickets.find((tk) => tk.status === 'completed' && tk.rating && !tk.salonRating && !dismissedIds.includes(`salon_${tk._id}`));

  // Automatic Bilingual Hindi → English Voice Alert as waiting number drops!
  useEffect(() => {
    if (!activeTicket || activeTicket.status !== 'waiting') return;
    if (activeTicket.live.peopleAhead === 1) {
      const key = `${activeTicket._id}_next`;
      if (!spokenRef.current[key]) {
        spokenRef.current[key] = true;
        speakBilingualAlert('next', activeTicket.tokenNumber);
      }
    } else if (activeTicket.live.peopleAhead === 0 || (activeTicket.live.isNextUp && activeTicket.swapReason)) {
      const key = `${activeTicket._id}_now`;
      if (!spokenRef.current[key]) {
        spokenRef.current[key] = true;
        speakBilingualAlert('now', activeTicket.tokenNumber);
      }
    }
  }, [activeTicket?._id, activeTicket?.status, activeTicket?.live.peopleAhead, activeTicket?.live.isNextUp, activeTicket?.swapReason, activeTicket?.tokenNumber]);

  // REAL Live GPS Tracking via watchPosition
  useEffect(() => {
    if (!activeTicket || activeTicket.status !== 'waiting' || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsStatus('active');
        api(`/api/tickets/${activeTicket._id}/location`, {
          method: 'POST',
          body: JSON.stringify({ lat: pos.coords.latitude, lng: pos.coords.longitude, permissionState: 'granted' }),
        })
          .then(() => loadTickets())
          .catch(() => {});
      },
      () => {
        setGpsStatus('denied');
        api(`/api/tickets/${activeTicket._id}/location`, {
          method: 'POST',
          body: JSON.stringify({ permissionState: 'denied' }),
        }).catch(() => {});
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [activeTicket?._id, activeTicket?.status, loadTickets]);

  const chosenServices = detail?.services.filter((s) => serviceIds.includes(s._id)) || [];
  const totalPrice = chosenServices.reduce((s, x) => s + x.price, 0);
  const totalMin = chosenServices.reduce((s, x) => s + x.durationMin, 0);

  const handleBook = async () => {
    if (!detail || serviceIds.length === 0) return;
    if (payMethod === 'upi_qr' && !showQr) {
      setShowQr(true);
      return;
    }
    try {
      await api('/api/tickets', {
        method: 'POST',
        body: JSON.stringify({
          salonId: detail.salon._id,
          customerName: user.name,
          customerPhone: user.phone,
          serviceIds,
          karigarId: karigarId || null,
          source: initialSalonSlug ? 'qr' : 'app',
          paymentMethod: payMethod,
        }),
      });
      setShowQr(false);
      setServiceIds([]);
      setMode('track');
      showToast(t(lang, 'Token booked! Voice alarm & live tracking active.', 'टोकन लग गया!'), 'ok');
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

  const upiUri = detail ? `upi://pay?pa=${encodeURIComponent(detail.salon.settings.upiId || 'salon@ybl')}&pn=${encodeURIComponent(detail.salon.name)}&am=${totalPrice}&cu=INR` : '';

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-6 py-5 space-y-4">
      <div className="card-warm rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          {initialSalonSlug && detail ? (
            <div className="font-extrabold text-lg text-stone-900">{detail.salon.name}</div>
          ) : (
            <select
              value={selectedSlug}
              onChange={(e) => { setSelectedSlug(e.target.value); setServiceIds([]); setKarigarId(''); }}
              className="font-extrabold text-lg text-stone-900 bg-transparent border-b border-dashed border-stone-300 cursor-pointer"
            >
              {allowedSalons.length === 0 && <option value="">Scan a salon QR code to join</option>}
              {allowedSalons.map((s) => <option key={s._id} value={s.slug}>{s.name} ({s.city})</option>)}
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
          <button onClick={() => setMode('book')} className={`px-3 py-1.5 rounded-lg cursor-pointer ${mode === 'book' ? 'bg-stone-900 text-white' : 'text-stone-600'}`}>Book Token</button>
          <button onClick={() => setMode('track')} className={`px-3 py-1.5 rounded-lg cursor-pointer flex items-center gap-1 ${mode === 'track' ? 'bg-[#C2410C] text-white' : 'text-stone-600'}`}><BellRing className="w-3.5 h-3.5" /> My Token</button>
        </div>
      </div>

      {/* TRACKER */}
      {mode === 'track' && (
        <div className="space-y-4">
          {!activeTicket ? (
            <div className="card-warm rounded-2xl p-8 text-center space-y-3 text-xs text-stone-500">
              <div>No active token yet. Book one to track your turn live with Hindi &amp; English voice alerts!</div>
              <button onClick={() => setMode('book')} className="px-4 py-2 rounded-xl bg-[#C2410C] text-white font-bold cursor-pointer">Book Token</button>
            </div>
          ) : (
            <div className="card-hero rounded-3xl p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs text-stone-400">Your Live Token</div>
                  <div className="text-5xl font-extrabold text-orange-400">#{activeTicket.tokenNumber}</div>
                  <div className="text-xs text-stone-300 mt-1">{activeTicket.salonId?.name} • {activeTicket.karigarId?.name || 'Auto'}</div>
                </div>
                <div className="text-right text-xs space-y-2">
                  <div className="px-3 py-1 rounded-full bg-white/15 font-bold capitalize">{activeTicket.status.replace('_', ' ')}</div>
                  <div className="text-stone-300">{formatMoney(activeTicket.totalPrice)} • {activeTicket.paymentStatus}</div>
                  <button
                    onClick={() => speakBilingualAlert(activeTicket.live.peopleAhead === 0 ? 'now' : 'next', activeTicket.tokenNumber)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[10px] font-bold cursor-pointer"
                  >
                    <Volume2 className="w-3 h-3" /> Test Voice (HI + EN)
                  </button>
                </div>
              </div>

              {activeTicket.swapReason && (
                <div className="rounded-xl bg-sky-500/20 border border-sky-400/40 p-3 text-xs text-sky-100">{activeTicket.swapReason}</div>
              )}

              {activeTicket.status === 'waiting' && (
                <>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="bg-white/10 rounded-xl p-2.5"><div className="text-[10px] text-stone-300">Position</div><div className="text-xl font-extrabold">#{activeTicket.live.position}</div></div>
                    <div className="bg-white/10 rounded-xl p-2.5"><div className="text-[10px] text-stone-300">Ahead</div><div className="text-xl font-extrabold text-orange-300">{activeTicket.live.peopleAhead}</div></div>
                    <div className="bg-white/10 rounded-xl p-2.5"><div className="text-[10px] text-stone-300">Est. Wait</div><div className="text-xl font-extrabold text-emerald-300">{activeTicket.live.waitMin}m</div></div>
                  </div>
                  <div className="text-[11px] bg-white/8 rounded-xl px-3 py-2 flex items-center justify-between">
                    <span className="flex items-center gap-1.5"><Navigation className="w-3.5 h-3.5 text-emerald-400" /> Live GPS: {gpsStatus === 'active' ? 'Tracking Active ✓' : gpsStatus === 'denied' ? 'Denied — use Coming button' : 'Requesting permission...'}</span>
                    {activeTicket.location?.distanceKm != null && <b>{activeTicket.location.distanceKm} km away</b>}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs font-bold">
                    <button onClick={() => api(`/api/tickets/${activeTicket._id}/confirm-coming`, { method: 'POST' }).then(() => { showToast('Confirmed!', 'ok'); loadTickets(); })} className="py-2.5 rounded-xl bg-emerald-600 text-white cursor-pointer flex items-center justify-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Coming</button>
                    <button onClick={() => api(`/api/tickets/${activeTicket._id}/late`, { method: 'POST', body: JSON.stringify({ extraMin: 15 }) }).then(() => { showToast('Salon notified (+15m)', 'warn'); loadTickets(); })} className="py-2.5 rounded-xl bg-amber-400 text-stone-950 cursor-pointer flex items-center justify-center gap-1"><Timer className="w-3.5 h-3.5" /> Late +15m</button>
                    <button onClick={() => api(`/api/tickets/${activeTicket._id}/cancel`, { method: 'POST' }).then(() => { showToast('Cancelled', 'ok'); loadTickets(); })} className="py-2.5 rounded-xl bg-white/10 text-white cursor-pointer flex items-center justify-center gap-1"><XCircle className="w-3.5 h-3.5" /> Cancel</button>
                  </div>
                </>
              )}
            </div>
          )}

          {notifs.length > 0 && (
            <div className="card-warm rounded-2xl p-4 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-stone-500">Live Alerts</div>
              {notifs.map((n) => (
                <div key={n._id} className={`p-3 rounded-xl text-xs border ${n.type === 'alarm' ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                  <div className="font-bold">{n.title}</div><div>{n.body}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* BOOKING */}
      {mode === 'book' && detail && (
        <div className="space-y-4">
          <div className="card-warm rounded-2xl p-4 space-y-3">
            <h2 className="font-bold text-base">1. Select Services</h2>
            {detail.services.length === 0 ? (
              <div className="text-xs text-stone-400 py-4">Salon owner has not added services yet.</div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-2">
                {detail.services.map((s) => {
                  const on = serviceIds.includes(s._id);
                  return (
                    <button key={s._id} onClick={() => setServiceIds(on ? serviceIds.filter((x) => x !== s._id) : [...serviceIds, s._id])} className={`p-3 rounded-xl border text-left flex justify-between items-center cursor-pointer ${on ? 'bg-orange-50 border-[#C2410C]' : 'bg-white border-stone-200'}`}>
                      <div><div className="font-bold text-sm">{s.name}</div><div className="text-xs text-stone-500"><Clock className="w-3 h-3 inline" /> {s.durationMin} min • <b>{formatMoney(s.price)}</b></div></div>
                      <div className={`w-6 h-6 rounded-full border flex items-center justify-center ${on ? 'bg-[#C2410C] text-white border-[#C2410C]' : 'border-stone-300'}`}>{on ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}</div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="card-warm rounded-2xl p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="font-bold text-base">2. Choose Employee</h2>
              {detail.salon.hiddenLeaveCount > 0 && <span className="text-[11px] font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full">{detail.salon.hiddenLeaveCount} on leave (hidden)</span>}
            </div>
            <button onClick={() => setKarigarId('')} className={`w-full p-3 rounded-xl border text-left flex items-center gap-3 cursor-pointer ${karigarId === '' ? 'bg-emerald-50 border-emerald-600' : 'bg-white border-stone-200'}`}>
              <Sparkles className="w-5 h-5 text-emerald-600" />
              <div><div className="font-bold text-sm">Fastest Available (Auto)</div><div className="text-xs text-emerald-700">Automatically picks shortest live wait</div></div>
            </button>
            <div className="grid sm:grid-cols-2 gap-2">
              {detail.karigars.map((k) => (
                <button key={k._id} onClick={() => setKarigarId(k._id)} className={`p-3 rounded-xl border text-left cursor-pointer ${karigarId === k._id ? 'bg-orange-50 border-[#C2410C]' : 'bg-white border-stone-200'}`}>
                  <div className="font-bold text-sm">{k.name}</div>
                  <div className="text-[11px] text-stone-500">{k.specialty}</div>
                  <div className="text-xs font-semibold text-stone-700 mt-1 capitalize">{k.status} • ~{k.waitMin}m wait ({k.waitingCount} in line)</div>
                </button>
              ))}
            </div>
          </div>

          <div className="card-warm rounded-2xl p-4 space-y-3">
            <h2 className="font-bold text-base">3. Payment</h2>
            <div className="grid sm:grid-cols-3 gap-2 text-xs font-bold">
              {detail.salon.features.onlinePayments && (
                <button onClick={() => setPayMethod('upi_qr')} className={`p-3 rounded-xl border flex items-center gap-2 cursor-pointer ${payMethod === 'upi_qr' ? 'bg-orange-50 border-[#C2410C]' : 'bg-white border-stone-200'}`}><QrCode className="w-4 h-4 text-[#C2410C]" /> UPI QR Now</button>
              )}
              <button onClick={() => setPayMethod('cash_now')} className={`p-3 rounded-xl border flex items-center gap-2 cursor-pointer ${payMethod === 'cash_now' ? 'bg-amber-50 border-amber-600' : 'bg-white border-stone-200'}`}><Banknote className="w-4 h-4 text-amber-700" /> Cash Now</button>
              <button onClick={() => setPayMethod('cash')} className={`p-3 rounded-xl border flex items-center gap-2 cursor-pointer ${payMethod === 'cash' ? 'bg-emerald-50 border-emerald-600' : 'bg-white border-stone-200'}`}><Banknote className="w-4 h-4 text-emerald-700" /> Cash Later</button>
            </div>
            <div className="rounded-2xl bg-stone-900 text-white p-4 flex items-center justify-between gap-3">
              <div><div className="text-xs text-stone-400">Total Bill</div><div className="text-2xl font-extrabold text-orange-400">{formatMoney(totalPrice)} <span className="text-xs text-stone-300 font-normal">• {totalMin}m</span></div></div>
              <button disabled={serviceIds.length === 0 || detail.salon.shopStatus === 'closed'} onClick={handleBook} className="px-5 py-3 rounded-xl bg-[#C2410C] text-white font-bold text-sm cursor-pointer disabled:opacity-40">Book Token</button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 1: Private Employee Rating Popup */}
      {pendingEmpRating && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 text-center shadow-2xl">
            <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400">Step 1 of 2 • Private</div>
            <h3 className="font-extrabold text-lg">Rate {pendingEmpRating.karigarId?.name || 'Your Stylist'}</h3>
            <p className="text-xs text-stone-500">Only the salon owner sees this employee rating.</p>
            <div className="flex justify-center gap-2">
              {[1, 2, 3, 4, 5].map((st) => (
                <button key={st} onClick={() => setRatingScore(st)} className="cursor-pointer"><Star className={`w-8 h-8 ${st <= ratingScore ? 'fill-amber-400 text-amber-400' : 'text-stone-300'}`} /></button>
              ))}
            </div>
            <textarea value={reviewText} onChange={(e) => setReviewText(e.target.value)} rows={2} placeholder="Private feedback for owner (optional)" className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs" />
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setDismissedIds([...dismissedIds, pendingEmpRating._id])} className="py-2.5 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer">Skip</button>
              <button onClick={() => handleRateEmployee(pendingEmpRating._id)} className="py-2.5 rounded-xl bg-[#C2410C] text-white text-xs font-bold cursor-pointer">Next → Rate Salon</button>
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
                <button key={st} onClick={() => setSalonScore(st)} className="cursor-pointer"><Star className={`w-8 h-8 ${st <= salonScore ? 'fill-emerald-500 text-emerald-500' : 'text-stone-300'}`} /></button>
              ))}
            </div>
            <textarea value={salonReview} onChange={(e) => setSalonReview(e.target.value)} rows={2} placeholder="How was your experience at this salon?" className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs" />
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setDismissedIds([...dismissedIds, `salon_${pendingSalonRating._id}`])} className="py-2.5 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer">Later</button>
              <button onClick={() => handleRateSalon(pendingSalonRating._id)} className="py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">Submit Salon Rating</button>
            </div>
          </div>
        </div>
      )}

      {/* UPI QR Modal */}
      {showQr && detail && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full text-center space-y-4 shadow-2xl">
            <div className="font-extrabold text-lg">Scan &amp; Pay UPI</div>
            <div className="inline-block p-3 border rounded-2xl"><QRCodeCanvas value={upiUri} size={180} /></div>
            <div className="text-2xl font-extrabold text-[#C2410C]">{formatMoney(totalPrice)}</div>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setShowQr(false)} className="py-2.5 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer">Back</button>
              <button onClick={handleBook} className="py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">I Have Paid ✓</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
