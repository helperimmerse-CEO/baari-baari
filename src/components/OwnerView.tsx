import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Store,
  Plus,
  CheckCircle2,
  XCircle,
  BellRing,
  QrCode,
  Printer,
  Play,
  Users,
  IndianRupee,
  Settings,
  Trash2,
  Banknote,
  Calendar,
  ArrowRightLeft,
  Clock,
  Star,
  MapPin,
  MessageCircle,
  Download,
  Pencil,
  Copy,
  Tv,
  KeyRound,
  UserCheck,
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { api } from '../api';
import { FeatureFlags, Lang, t } from '../types';
import { buildWhatsAppLink, captureCurrentPosition, copyText, formatCountdown, formatMoney, getTodayStr, playChime } from '../utils';
import { QRCodeCanvas } from './QRCodeCanvas';

type Tab = 'queue' | 'walkin' | 'customers' | 'ledger' | 'staff' | 'ratings' | 'services' | 'qr';

interface OwnerData {
  salon: {
    _id: string;
    businessType?: 'salon' | 'medical';
    name: string;
    slug: string;
    ownerName: string;
    phone: string;
    city: string;
    address: string;
    shopStatus: 'open' | 'break' | 'closed';
    location?: { lat: number | null; lng: number | null };
    salonRatingAvg?: number;
    salonRatingCount?: number;
    settings: { graceMinutes: number; distanceThresholdKm: number; defaultCommissionPercent: number; upiId: string; openTime: string; closeTime: string };
    planId?: { name: string; code: string; maxKarigars: number };
    effectivePriceMonthly: number;
    features: FeatureFlags;
  };
  services: { _id: string; name: string; nameHi?: string; price: number; durationMin: number; active: boolean }[];
  karigars: { _id: string; name: string; phone: string; specialty: string; status: string; avatarColor: string; leaveBalance: number; usedLeaves: number; commissionPercent: number; ratingAvg: number; ratingCount: number }[];
  holidays: { _id: string; date: string; name: string }[];
  leaves: { _id: string; karigarId?: { _id: string; name: string }; date: string; reason: string; status: string }[];
  activeTickets: { _id: string; tokenNumber: number; customerName: string; customerPhone: string; totalPrice: number; estimatedDurationMin: number; source: string; status: string; paymentMethod: string; paymentStatus: string; karigarId?: string; confirmedComing?: boolean; location?: { distanceKm?: number | null } }[];
  todayCompleted: { _id: string; tokenNumber: number; customerName: string; totalPrice: number; paymentMethod: string; paymentStatus: string }[];
  pendingCash: { _id: string; tokenNumber: number; customerName: string; totalPrice: number }[];
  ratedTickets: { _id: string; tokenNumber: number; customerName: string; customerPhone: string; karigarId?: string; rating?: number | null; reviewText?: string; salonRating?: number | null; salonReviewText?: string }[];
  customers: { _id: string; name: string; phone: string; email?: string; isGuest?: boolean; visits: number; totalSpent: number }[];
  dailySummaries?: { _id: string; date: string; completedCount: number; cancelledCount: number; totalRevenue: number; upiRevenue: number; cashApproved: number; pendingCashAmount: number; byKarigar: { name: string; completedCount: number; revenue: number; commission: number }[] }[];
  oldTicketCount?: number;
  swaps: { _id: string; reason: string; distanceKm?: number | null; autoApproveAt?: string }[];
  notifications: { _id: string; title: string; body: string; type: string }[];
  stats: { inServiceCount: number; waitingCount: number; completedCount: number; totalRevenue: number; upiRevenue: number; cashApproved: number; pendingCashAmount: number; byKarigar: { karigarId: string; name: string; completedCount: number; lifetimeCount?: number; revenue: number; commission: number }[] };
}

interface EmployeeDetails {
  karigar: OwnerData['karigars'][number] & { totalCuttingsLifetime?: number };
  todayCount: number;
  todayRevenue: number;
  lifetimeCount: number;
  lifetimeRevenue: number;
  feedbacks: { _id: string; tokenNumber: number; customerName: string; customerPhone: string; rating: number; reviewText?: string; services: string }[];
  leaves: { _id: string; date: string; reason: string; status: string }[];
}

export const OwnerView: React.FC<{ lang: Lang; reloadSignal: number; showToast: (m: string, tone?: 'ok' | 'err' | 'warn') => void }> = ({
  lang,
  reloadSignal,
  showToast,
}) => {
  const [data, setData] = useState<OwnerData | null>(null);
  const [tab, setTab] = useState<Tab>('queue');

  // Forms
  const [srvForm, setSrvForm] = useState({ name: '', nameHi: '', price: '120', durationMin: '25' });
  const [kForm, setKForm] = useState({ name: '', phone: '', specialty: '', commissionPercent: '30', leaveBalance: '12', pin: '' });
  const [editingKarigar, setEditingKarigar] = useState<OwnerData['karigars'][number] | null>(null);
  const [empDetails, setEmpDetails] = useState<EmployeeDetails | null>(null);
  const [createdCreds, setCreatedCreds] = useState<{ phone: string; password: string | null; name: string; loginUrl: string; isNew?: boolean } | null>(null);
  const [custForm, setCustForm] = useState({ name: '', phone: '', email: '' });
  const [, setTick] = useState(0);
  const [kEditForm, setKEditForm] = useState({ name: '', phone: '', specialty: '', commissionPercent: '30', leaveBalance: '12', newPin: '' });
  const [salonForm, setSalonForm] = useState({ name: '', ownerName: '', phone: '', city: '', address: '', openTime: '09:00', closeTime: '21:00' });
  const [hForm, setHForm] = useState({ date: getTodayStr(), name: '' });
  const [wForm, setWForm] = useState({ name: '', phone: '', source: 'walk_in', paymentMethod: 'cash' });
  const [wMembers, setWMembers] = useState<{ id: string; category: 'Man' | 'Woman' | 'Child' | 'Senior'; label: string; karigarId: string; serviceIds: string[] }[]>([
    { id: 'wm_1', category: 'Man', label: '', karigarId: '', serviceIds: [] },
  ]);
  const [cleaning, setCleaning] = useState(false);
  const salonFormInitRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await api<OwnerData>('/api/owner/dashboard');
      setData(res);
      if (!salonFormInitRef.current) {
        salonFormInitRef.current = true;
        setSalonForm({
          name: res.salon.name || '',
          ownerName: res.salon.ownerName || '',
          phone: res.salon.phone || '',
          city: res.salon.city || '',
          address: res.salon.address || '',
          openTime: res.salon.settings?.openTime || '09:00',
          closeTime: res.salon.settings?.closeTime || '21:00',
        });
      }
    } catch (err) {
      const msg = (err as Error).message || '';
      if (!msg.toLowerCase().includes('link expired')) {
        showToast(msg, 'err');
      }
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load, reloadSignal]);

  // Live 1-second tick for 2-minute auto-swap countdowns
  useEffect(() => {
    if (!data?.swaps?.length) return;
    const tmr = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(tmr);
  }, [data?.swaps?.length]);

  const openEmployeeDetails = async (karigarId: string) => {
    try {
      const res = await api<EmployeeDetails>(`/api/owner/karigars/${karigarId}/details`);
      setEmpDetails(res);
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api<{
        credentials: { name: string; phone: string; password: string | null; isNew: boolean; inviteUrl: string };
      }>('/api/owner/customers', {
        method: 'POST',
        body: JSON.stringify(custForm),
      });
      setCreatedCreds({
        name: res.credentials.name,
        phone: res.credentials.phone,
        password: res.credentials.password,
        loginUrl: res.credentials.inviteUrl,
        isNew: res.credentials.isNew,
      });
      setCustForm({ name: '', phone: '', email: '' });
      showToast(
        res.credentials.isNew
          ? t(lang, 'Customer account created!', 'ग्राहक अकाउंट बन गया!')
          : t(lang, 'Existing customer added to your salon list!', 'मौजूदा ग्राहक आपके सैलून से जुड़ गया!'),
        'ok'
      );
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const resetCustomerPassword = async (customerId: string) => {
    try {
      const res = await api<{ generatedPassword: string; phone: string; name: string }>(`/api/owner/customers/${customerId}/reset-password`, { method: 'POST' });
      const loginUrl = `${window.location.origin}/?salon=${data?.salon.slug}`;
      setCreatedCreds({ name: res.name, phone: res.phone, password: res.generatedPassword, loginUrl });
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const handleDeleteCustomer = async (c: OwnerData['customers'][number]) => {
    const confirmed = window.confirm(
      t(
        lang,
        `Remove customer "${c.name}" (${c.phone}) from your salon? Any active waiting token for them will also be deleted.`,
        `क्या ग्राहक "${c.name}" (${c.phone}) को अपने सैलून से हटाना है? उनकी वेटिंग टिकट भी हट जाएगी।`
      )
    );
    if (!confirmed) return;
    try {
      await api(`/api/owner/customers/${c._id}`, { method: 'DELETE' });
      showToast(t(lang, 'Customer deleted from your salon', 'ग्राहक हटा दिया गया'), 'ok');
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const setShopStatus = async (shopStatus: 'open' | 'break' | 'closed') => {
    try {
      await api('/api/owner/salon', { method: 'PATCH', body: JSON.stringify({ shopStatus }) });
      showToast(`Shop marked ${shopStatus}`, 'ok');
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const captureSalonGps = async () => {
    try {
      const pos = await captureCurrentPosition();
      await api('/api/owner/salon', { method: 'PATCH', body: JSON.stringify({ location: pos }) });
      showToast(t(lang, 'Salon GPS coordinates saved ✓', 'सैलून की GPS लोकेशन सेव हो गई ✓'), 'ok');
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const addService = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/owner/services', {
        method: 'POST',
        body: JSON.stringify({
          name: srvForm.name,
          nameHi: srvForm.nameHi,
          price: Number(srvForm.price),
          durationMin: Number(srvForm.durationMin),
        }),
      });
      setSrvForm({ name: '', nameHi: '', price: '120', durationMin: '25' });
      showToast(t(lang, 'Service added', 'सर्विस जुड़ गई'), 'ok');
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const updateService = async (id: string, patch: Record<string, unknown>) => {
    try {
      await api(`/api/owner/services/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const addKarigar = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/owner/karigars', {
        method: 'POST',
        body: JSON.stringify({
          ...kForm,
          commissionPercent: Number(kForm.commissionPercent),
          leaveBalance: Number(kForm.leaveBalance),
        }),
      });
      setKForm({ name: '', phone: '', specialty: '', commissionPercent: '30', leaveBalance: '12', pin: '' });
      showToast(t(lang, 'Employee added with PIN login', 'कारीगर जुड़ गया'), 'ok');
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const handleDeleteKarigar = async (k: OwnerData['karigars'][number]) => {
    if (!window.confirm(t(lang, `Remove employee "${k.name}" permanently?`, `क्या "${k.name}" को हमेशा के लिए हटाना है?`))) return;
    await action(`/api/owner/karigars/${k._id}`, 'DELETE', undefined, 'Employee removed');
  };

  const handleSaveKarigar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingKarigar) return;
    await action(
      `/api/owner/karigars/${editingKarigar._id}`,
      'PATCH',
      {
        name: kEditForm.name,
        phone: kEditForm.phone,
        specialty: kEditForm.specialty,
        commissionPercent: Number(kEditForm.commissionPercent),
        leaveBalance: Number(kEditForm.leaveBalance),
        ...(kEditForm.newPin.trim().length >= 4 ? { newPin: kEditForm.newPin.trim() } : {}),
      },
      'Employee updated'
    );
    setEditingKarigar(null);
  };

  const handleSaveSalonDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    await action(
      '/api/owner/salon',
      'PATCH',
      {
        name: salonForm.name,
        ownerName: salonForm.ownerName,
        phone: salonForm.phone,
        city: salonForm.city,
        address: salonForm.address,
        settings: {
          ...data?.salon.settings,
          openTime: salonForm.openTime,
          closeTime: salonForm.closeTime,
        },
      },
      t(lang, 'Salon details updated ✓', 'सैलून जानकारी अपडेट हुई ✓')
    );
  };

  const bookWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api<{ tickets?: { _id: string }[]; generatedCredentials?: { phone: string; password: string; loginUrl: string } | null }>('/api/tickets/batch', {
        method: 'POST',
        body: JSON.stringify({
          customerName: wForm.name || 'Walk-in Guest',
          customerPhone: wForm.phone,
          members: wMembers.map((m, i) => ({
            label: m.label.trim() || (i === 0 ? wForm.name || 'Walk-in Guest' : `${m.category} ${i + 1}`),
            category: m.category,
            serviceIds: m.serviceIds,
            karigarId: m.karigarId || null,
          })),
          source: wForm.source,
          paymentMethod: wForm.paymentMethod,
        }),
      });
      if (res.generatedCredentials) {
        setCreatedCreds({ name: wForm.name || 'Customer', ...res.generatedCredentials });
      }
      setWForm({ name: '', phone: '', source: 'walk_in', paymentMethod: 'cash' });
      setWMembers([{ id: `wm_${Date.now()}`, category: 'Man', label: '', karigarId: '', serviceIds: [] }]);
      setTab('queue');
      const count = res.tickets?.length || 1;
      showToast(t(lang, `${count} token${count > 1 ? 's' : ''} issued!`, `${count} टोकन जारी हो गए!`), 'ok');
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const handleCleanupOldData = async () => {
    setCleaning(true);
    try {
      const res = await api<{ deletedTickets: number; deletedSwaps: number; deletedNotifications: number; deletedEmailLogs: number }>('/api/owner/cleanup', { method: 'POST' });
      showToast(
        `Cleaned ${res.deletedTickets} old tokens, ${res.deletedSwaps} swaps, ${res.deletedNotifications} alerts! Customers, cash flow & ratings kept safe.`,
        'ok'
      );
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    } finally {
      setCleaning(false);
    }
  };

  const action = async (url: string, method = 'POST', body?: Record<string, unknown>, msg?: string) => {
    try {
      await api(url, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (msg) showToast(msg, 'ok');
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  if (!data) {
    return <div className="max-w-7xl mx-auto p-10 text-center text-sm text-stone-500">Loading Owner Dashboard...</div>;
  }

  const { salon } = data;
  const isMed = salon.businessType === 'medical';
  const orgWord = isMed ? 'Hospital / Medical' : 'Salon';
  const customerWord = isMed ? 'Patient' : 'Customer';
  const staffWord = isMed ? 'Doctor / Staff' : 'Employee';
  const features = salon.features;
  const bookingUrl = typeof window !== 'undefined' ? `${window.location.origin}/?salon=${salon.slug}` : '';
  const qrSignupUrl = typeof window !== 'undefined' ? `${window.location.origin}/?salon=${salon.slug}&src=qr` : '';
  const tvUrl = typeof window !== 'undefined' ? `${window.location.origin}/?tv=${salon.slug}` : '';

  const tabs: { id: Tab; en: string; hi: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'queue', en: 'Live Queue', hi: 'लाइव लाइन', icon: <Clock className="w-3.5 h-3.5" />, badge: data.swaps.length },
    { id: 'walkin', en: 'Walk-in', hi: 'वॉक-इन', icon: <Plus className="w-3.5 h-3.5" /> },
    { id: 'customers', en: isMed ? 'Patients' : 'Customers', hi: isMed ? 'मरीज़' : 'ग्राहक', icon: <UserCheck className="w-3.5 h-3.5" /> },
    { id: 'ledger', en: 'Earnings', hi: 'कमाई व कैश', icon: <IndianRupee className="w-3.5 h-3.5" />, badge: data.pendingCash.length },
    { id: 'staff', en: isMed ? 'Doctors & Leave' : 'Staff & Leave', hi: isMed ? 'डॉक्टर व छुट्टी' : 'कारीगर व छुट्टी', icon: <Users className="w-3.5 h-3.5" /> },
    ...(features.privateRatings ? [{ id: 'ratings' as Tab, en: 'Ratings & Feedback', hi: 'रेटिंग व फीडबैक', icon: <Star className="w-3.5 h-3.5" /> }] : []),
    { id: 'services', en: isMed ? 'Services & Clinic' : 'Services & Salon', hi: isMed ? 'सर्विस व मेडिकल' : 'सर्विस व सैलून', icon: <Settings className="w-3.5 h-3.5" /> },
    ...(features.qrBooking ? [{ id: 'qr' as Tab, en: 'QR Poster', hi: 'QR पोस्टर', icon: <QrCode className="w-3.5 h-3.5" /> }] : []),
  ];

  const exportCsv = () => {
    const rows = [
      'Token,Customer,Price,Payment,Status',
      ...data.todayCompleted.map((tk) => `${tk.tokenNumber},"${tk.customerName}",${tk.totalPrice},${tk.paymentMethod}:${tk.paymentStatus},completed`),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${salon.slug}-today.csv`;
    a.click();
  };

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 py-5 space-y-5">
      {/* Header + Shop Status */}
      <div className="card-warm rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[#C2410C] flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5" />
            {salon.planId?.name || 'Plan'} • {formatMoney(salon.effectivePriceMonthly)}/mo
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-stone-900">{salon.name}</h1>
          <div className="text-xs text-stone-500 flex items-center gap-2 flex-wrap mt-0.5">
            <span>{salon.city || 'Add city in settings'}</span>
            {salon.salonRatingAvg ? <span className="text-amber-600 font-bold inline-flex items-center gap-0.5"><Star className="w-3 h-3 fill-amber-400" /> {salon.salonRatingAvg} ({salon.salonRatingCount})</span> : null}
            <span className={salon.location?.lat != null ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
              {salon.location?.lat != null ? '• GPS Saved ✓' : '• GPS Not Set'}
            </span>
          </div>
          <div className="flex flex-wrap gap-2 mt-2">
            <button onClick={() => { copyText(bookingUrl); showToast(`${orgWord} URL copied!`, 'ok'); }} className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border inline-flex items-center gap-1 cursor-pointer ${isMed ? 'bg-teal-50 border-teal-200 text-teal-700' : 'bg-orange-50 border-orange-200 text-[#C2410C]'}`}>
              <Copy className="w-3 h-3" /> Copy {isMed ? 'Medical' : 'Salon'} URL
            </button>
            <a href={tvUrl} target="_blank" rel="noreferrer" className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-stone-900 text-white inline-flex items-center gap-1">
              <Tv className="w-3 h-3" /> Open TV Screen
            </a>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['open', 'break', 'closed'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setShopStatus(st)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer capitalize flex items-center gap-1.5 ${
                salon.shopStatus === st ? 'bg-stone-900 text-white border-stone-900' : 'bg-white border-stone-200 text-stone-700'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${st === 'open' ? 'bg-emerald-500' : st === 'break' ? 'bg-amber-500' : 'bg-rose-500'}`} />
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Onboarding Helper if empty */}
      {(data.services.length === 0 || data.karigars.length === 0) && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 p-4 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3">
          <div>
            <b>{isMed ? t(lang, 'First-time Medical Setup:', 'पहली बार मेडिकल सेटअप:') : t(lang, 'First-time Salon Setup:', 'पहली बार सैलून सेटअप:')}</b>{' '}
            {data.services.length === 0 && t(lang, 'Add your services & fees. ', 'अपनी सर्विस व फीस जोड़ें। ')}
            {data.karigars.length === 0 && t(lang, `Add ${staffWord.toLowerCase()} (with 4-digit PIN login). `, 'स्टाफ व 4-अंक PIN जोड़ें। ')}
            {salon.location?.lat == null && t(lang, `Capture ${orgWord} GPS for live distance tracking.`, 'GPS लोकेशन सेव करें।')}
          </div>
          <div className="flex gap-2">
            {data.services.length === 0 && (
              <button onClick={() => setTab('services')} className="px-3 py-1.5 rounded-lg bg-stone-900 text-white font-bold cursor-pointer">
                + Add Services
              </button>
            )}
            {data.karigars.length === 0 && (
              <button onClick={() => setTab('staff')} className="px-3 py-1.5 rounded-lg bg-[#C2410C] text-white font-bold cursor-pointer">
                + Add Staff
              </button>
            )}
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            onClick={() => setTab(tb.id)}
            className={`shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
              tab === tb.id ? 'bg-[#C2410C] text-white border-[#C2410C]' : 'bg-white text-stone-700 border-stone-200'
            }`}
          >
            {tb.icon} {t(lang, tb.en, tb.hi)}
            {tb.badge && tb.badge > 0 ? <span className="px-1.5 rounded-full bg-amber-400 text-stone-950 text-[10px]">{tb.badge}</span> : null}
          </button>
        ))}
      </div>

      {/* ==================== QUEUE TAB ==================== */}
      {tab === 'queue' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="card-warm rounded-2xl p-4"><div className="text-xs text-stone-500">{isMed ? 'In Cabin' : 'In Chair'}</div><div className="text-2xl font-extrabold text-emerald-700 mt-1">{data.stats.inServiceCount}</div></div>
            <div className="card-warm rounded-2xl p-4"><div className="text-xs text-stone-500">Waiting</div><div className="text-2xl font-extrabold text-[#C2410C] mt-1">{data.stats.waitingCount}</div></div>
            <div className="card-warm rounded-2xl p-4"><div className="text-xs text-stone-500">Today Revenue</div><div className="text-2xl font-extrabold text-stone-900 mt-1">{formatMoney(data.stats.totalRevenue)}</div></div>
            <div className="card-warm rounded-2xl p-4 bg-amber-50/70 border-amber-200"><div className="text-xs text-amber-800">Pending Cash</div><div className="text-2xl font-extrabold text-amber-900 mt-1">{formatMoney(data.stats.pendingCashAmount)}</div></div>
          </div>

          {/* Admin Alarm Swap Suggestions */}
          {data.swaps.map((sw) => (
            <div key={sw._id} className="rounded-2xl bg-rose-50 border-2 border-rose-500 p-4 pulse-alarm flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <BellRing className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold text-sm text-rose-900 flex items-center gap-2 flex-wrap">
                    🚨 Admin Alarm: Smart Swap Suggestion
                    {sw.autoApproveAt && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-rose-600 text-white">
                        ⏱ Auto-swap in {formatCountdown(sw.autoApproveAt)}
                      </span>
                    )}
                    <button onClick={() => playChime('alarm')} className="text-[10px] px-2 py-0.5 rounded bg-rose-200 cursor-pointer">Test Sound</button>
                  </div>
                  <p className="text-xs text-stone-800 mt-0.5">{sw.reason}</p>
                </div>
              </div>
              <div className="flex gap-2 shrink-0">
                <button onClick={() => action(`/api/swaps/${sw._id}/approve`, 'POST', undefined, 'Approved! Alarm sent to next customer & karigar.')} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">
                  Approve Swap
                </button>
                <button onClick={() => action(`/api/swaps/${sw._id}/dismiss`)} className="px-3 py-2 rounded-xl bg-white border border-stone-300 text-xs font-semibold cursor-pointer">
                  Keep Waiting
                </button>
              </div>
            </div>
          ))}

          {/* Pending Cash Quick Strip */}
          {data.pendingCash.length > 0 && (
            <div className="card-warm rounded-2xl p-4 bg-emerald-50/50 border-emerald-200 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                <Banknote className="w-4 h-4" /> Cash Approvals Needed
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                {data.pendingCash.map((tk) => (
                  <div key={tk._id} className="bg-white p-3 rounded-xl border border-emerald-200 flex items-center justify-between text-xs">
                    <span><b>#{tk.tokenNumber} {tk.customerName}</b> — {formatMoney(tk.totalPrice)}</span>
                    <button onClick={() => action(`/api/tickets/${tk._id}/approve-cash`, 'POST', undefined, 'Cash approved ✓')} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">
                      Approve ✓
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live Queue List */}
          <div className="card-warm rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-extrabold text-base text-stone-900">Unified Live Queue</h2>
              <button onClick={() => setTab('walkin')} className="px-3 py-1.5 rounded-lg bg-[#C2410C] text-white text-xs font-bold cursor-pointer">+ Walk-in</button>
            </div>
            {data.activeTickets.length === 0 ? (
              <div className="py-10 text-center text-xs text-stone-400">No active customers in the queue right now.</div>
            ) : (
              data.activeTickets.map((tk) => {
                const kName = data.karigars.find((k) => k._id === tk.karigarId)?.name || 'Auto';
                const dist = tk.location?.distanceKm;
                return (
                  <div key={tk._id} className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${tk.status === 'in_service' ? 'bg-emerald-50/70 border-emerald-300' : 'bg-[#FAF7F2] border-stone-200'}`}>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold text-lg">#{tk.tokenNumber}</span>
                        <span className="font-bold text-sm">{tk.customerName}</span>
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white border border-stone-200">{tk.source}</span>
                        {tk.confirmedComing && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Coming ✓</span>}
                        {dist != null && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">📍 {dist} km</span>}
                      </div>
                      <div className="text-xs text-stone-600 mt-0.5">
                        Staff: <b>{kName}</b> • {formatMoney(tk.totalPrice)} ({tk.paymentMethod} • {tk.paymentStatus}) • {tk.estimatedDurationMin} min
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {tk.status === 'waiting' && (
                        <>
                          <button onClick={() => action(`/api/tickets/${tk._id}/start`, 'POST', undefined, 'Service started!')} className="px-3 py-1.5 rounded-lg bg-[#C2410C] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"><Play className="w-3 h-3 fill-white" /> Start</button>
                          <button onClick={() => action(`/api/tickets/${tk._id}/swap-now`, 'POST', undefined, 'Swapped immediately! Next customer & staff alerted.')} className="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold flex items-center gap-1 cursor-pointer" title="Swap this token behind the next waiting customer immediately"><ArrowRightLeft className="w-3.5 h-3.5" /> Swap Now</button>
                        </>
                      )}
                      {tk.status === 'in_service' && (
                        <button onClick={() => action(`/api/tickets/${tk._id}/finish`, 'POST', undefined, 'Service finished!')} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"><CheckCircle2 className="w-3.5 h-3.5" /> Finish</button>
                      )}
                      {features.whatsappAlerts && tk.customerPhone && (
                        <a href={buildWhatsAppLink(tk.customerPhone, `Namaste ${tk.customerName}, your token #${tk.tokenNumber} at ${salon.name} is coming up!`)} target="_blank" rel="noreferrer" className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700"><MessageCircle className="w-4 h-4" /></a>
                      )}
                      <button onClick={() => action(`/api/tickets/${tk._id}/cancel`, 'POST', undefined, 'Cancelled')} className="p-1.5 rounded-lg border border-stone-200 text-stone-400 hover:text-rose-600 cursor-pointer"><XCircle className="w-4 h-4" /></button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {data.notifications.length > 0 && (
            <div className="card-warm rounded-2xl p-4 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-stone-500">Recent Admin Alerts</div>
              <div className="grid sm:grid-cols-2 gap-2">
                {data.notifications.slice(0, 6).map((n) => (
                  <div key={n._id} className={`p-2.5 rounded-xl text-xs border ${n.type === 'alarm' ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-[#FAF7F2] border-stone-200'}`}>
                    <div className="font-bold">{n.title}</div>
                    <div className="opacity-85 mt-0.5">{n.body}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== WALK-IN (SINGLE / FAMILY MULTI-TOKEN) ==================== */}
      {tab === 'walkin' && (
        <form onSubmit={bookWalkIn} className="card-warm rounded-3xl p-5 max-w-2xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-extrabold text-lg">Add Walk-in / Family Tokens ({wMembers.length})</h2>
            <button
              type="button"
              onClick={() => setWMembers((prev) => [...prev, { id: `wm_${Date.now()}_${prev.length}`, category: 'Child', label: '', karigarId: '', serviceIds: [] }])}
              className="px-3 py-1.5 rounded-xl bg-stone-900 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Person / Child
            </button>
          </div>
          {data.services.length === 0 ? (
            <div className="text-xs text-amber-800 bg-amber-50 p-3 rounded-xl">Please add services first in the Services tab.</div>
          ) : (
            <>
              <div className="grid sm:grid-cols-2 gap-3">
                <input required value={wForm.name} onChange={(e) => setWForm({ ...wForm, name: e.target.value })} placeholder="Customer / Family Head Name" className="px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                <input required pattern="[0-9]{10,}" value={wForm.phone} onChange={(e) => setWForm({ ...wForm, phone: e.target.value })} placeholder="10-digit Mobile (for Call/WhatsApp)" className="px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              </div>

              <div className="space-y-3">
                {wMembers.map((m, idx) => (
                  <div key={m.id} className="p-3.5 rounded-2xl bg-[#FAF7F2] border border-stone-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#C2410C]">Person {idx + 1}</span>
                      {wMembers.length > 1 && (
                        <button type="button" onClick={() => setWMembers((prev) => prev.filter((x) => x.id !== m.id))} className="text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </div>
                    <div className="grid sm:grid-cols-3 gap-2">
                      <select
                        value={m.category}
                        onChange={(e) => setWMembers((prev) => prev.map((x) => x.id === m.id ? { ...x, category: e.target.value as 'Man' | 'Woman' | 'Child' | 'Senior' } : x))}
                        className="px-2.5 py-1.5 rounded-xl border border-stone-200 bg-white text-xs font-bold"
                      >
                        <option value="Man">Man</option>
                        <option value="Woman">Woman</option>
                        <option value="Child">Child</option>
                        <option value="Senior">Senior</option>
                      </select>
                      <input
                        value={m.label}
                        onChange={(e) => setWMembers((prev) => prev.map((x) => x.id === m.id ? { ...x, label: e.target.value } : x))}
                        placeholder={`Label (optional, e.g. ${m.category === 'Child' ? 'Beta' : 'Name'})`}
                        className="px-2.5 py-1.5 rounded-xl border border-stone-200 bg-white text-xs"
                      />
                      <select
                        value={m.karigarId}
                        onChange={(e) => setWMembers((prev) => prev.map((x) => x.id === m.id ? { ...x, karigarId: e.target.value } : x))}
                        className="px-2.5 py-1.5 rounded-xl border border-stone-200 bg-white text-xs font-semibold"
                      >
                        <option value="">Fastest Available (Auto)</option>
                        {data.karigars.filter((k) => k.status !== 'on_leave').map((k) => <option key={k._id} value={k._id}>{k.name}</option>)}
                      </select>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {data.services.map((s) => {
                        const on = m.serviceIds.includes(s._id);
                        return (
                          <button
                            type="button"
                            key={s._id}
                            onClick={() =>
                              setWMembers((prev) =>
                                prev.map((x) =>
                                  x.id === m.id ? { ...x, serviceIds: on ? x.serviceIds.filter((id) => id !== s._id) : [...x.serviceIds, s._id] } : x
                                )
                              )
                            }
                            className={`px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${on ? 'bg-orange-50 border-[#C2410C] text-[#C2410C]' : 'bg-white border-stone-200'}`}
                          >
                            {s.name} • ₹{s.price}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid sm:grid-cols-2 gap-2">
                <select value={wForm.source} onChange={(e) => setWForm({ ...wForm, source: e.target.value })} className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs font-semibold">
                  <option value="walk_in">Walk-in</option>
                  <option value="phone">Phone Call</option>
                </select>
                <select value={wForm.paymentMethod} onChange={(e) => setWForm({ ...wForm, paymentMethod: e.target.value })} className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs font-semibold">
                  <option value="cash">Cash Later</option>
                  <option value="cash_now">Cash Now</option>
                  <option value="upi_qr">UPI Paid</option>
                </select>
              </div>
              <button disabled={wMembers.some((m) => m.serviceIds.length === 0)} type="submit" className="px-6 py-3 rounded-xl bg-[#C2410C] text-white font-bold text-sm cursor-pointer disabled:opacity-40">
                Issue {wMembers.length} Token{wMembers.length > 1 ? 's' : ''}
              </button>
            </>
          )}
        </form>
      )}

      {/* ==================== CUSTOMERS (STRICTLY THIS SALON ONLY) ==================== */}
      {tab === 'customers' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateCustomer} className="card-warm rounded-2xl p-4 sm:p-5 space-y-3 border-2 border-[#C2410C]/25">
            <div>
              <h2 className="font-extrabold text-base text-stone-900">+ Add {customerWord} Account to Your {orgWord}</h2>
              <p className="text-xs text-stone-500">
                If this mobile number already has a Baari-Baari account elsewhere, your {orgWord.toLowerCase()} is safely added to their list without duplication.
              </p>
            </div>
            <div className="grid sm:grid-cols-3 gap-2.5">
              <input required value={custForm.name} onChange={(e) => setCustForm({ ...custForm, name: e.target.value })} placeholder="Customer Full Name" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <input required pattern="[0-9]{10}" title="Enter 10-digit mobile number" value={custForm.phone} onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })} placeholder="10-digit Mobile Number" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <input type="email" value={custForm.email} onChange={(e) => setCustForm({ ...custForm, email: e.target.value })} placeholder="Email (optional)" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
            </div>
            <button type="submit" className="px-5 py-2.5 rounded-xl bg-[#C2410C] text-white text-xs font-bold cursor-pointer">
              Create / Link Customer Account
            </button>
          </form>

          <div className="card-warm rounded-2xl p-4 sm:p-5 space-y-3 overflow-x-auto">
            <div>
              <h2 className="font-extrabold text-base text-stone-900">Your {orgWord} {customerWord}s ({data.customers.length})</h2>
              <p className="text-xs text-stone-500">Strictly private to your {orgWord.toLowerCase()} — invite links open only your live queue.</p>
            </div>
            {data.customers.length === 0 ? (
              <div className="py-8 text-center text-xs text-stone-400">No customers yet. Add one above or share your Salon QR URL!</div>
            ) : (
              <table className="w-full text-xs sm:text-sm min-w-[680px]">
                <thead>
                  <tr className="border-b border-stone-200 text-left text-[11px] uppercase tracking-wider text-stone-500">
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 px-3">Mobile</th>
                    <th className="py-2 px-3">Visits</th>
                    <th className="py-2 px-3">Spent</th>
                    <th className="py-2 pl-3 text-right">Invite / Contact</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.customers.map((c) => {
                    const inviteMsg = `Namaste ${c.name}, ${salon.name} ki live waiting line aur booking ke liye is link par login karein:\n${bookingUrl}\nMobile: ${c.phone}`;
                    return (
                      <tr key={c._id}>
                        <td className="py-2.5 pr-3 font-bold text-stone-900">{c.name}</td>
                        <td className="py-2.5 px-3 text-stone-600">{c.phone}</td>
                        <td className="py-2.5 px-3 font-semibold">{c.visits}</td>
                        <td className="py-2.5 px-3 font-bold text-[#C2410C]">{formatMoney(c.totalSpent)}</td>
                        <td className="py-2.5 pl-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <a href={`tel:${c.phone}`} className="px-2 py-1 rounded-lg bg-stone-100 text-stone-800 text-[11px] font-bold">Call</a>
                            <button onClick={() => { copyText(bookingUrl); showToast('Salon invite link copied!', 'ok'); }} className="px-2 py-1 rounded-lg bg-orange-50 text-[#C2410C] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"><Copy className="w-3 h-3" /> Invite</button>
                            <a href={buildWhatsAppLink(c.phone, inviteMsg)} target="_blank" rel="noreferrer" className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-bold inline-flex items-center gap-1"><MessageCircle className="w-3 h-3" /> WA</a>
                            <button onClick={() => resetCustomerPassword(c._id)} className="px-2 py-1 rounded-lg bg-stone-900 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"><KeyRound className="w-3 h-3" /> PIN/Pass</button>
                            <button onClick={() => handleDeleteCustomer(c)} className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer" title="Delete customer"><Trash2 className="w-3.5 h-3.5" /></button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ==================== LEDGER ==================== */}
      {tab === 'ledger' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h2 className="font-extrabold text-lg">Today's Earnings &amp; Cash Ledger</h2>
            <button onClick={exportCsv} className="px-3 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"><Download className="w-3.5 h-3.5" /> CSV</button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="card-warm rounded-2xl p-4"><div className="text-xs text-stone-500">Total Revenue</div><div className="text-2xl font-extrabold">{formatMoney(data.stats.totalRevenue)}</div></div>
            <div className="card-warm rounded-2xl p-4"><div className="text-xs text-stone-500">UPI QR</div><div className="text-2xl font-extrabold text-[#C2410C]">{formatMoney(data.stats.upiRevenue)}</div></div>
            <div className="card-warm rounded-2xl p-4"><div className="text-xs text-stone-500">Cash Approved</div><div className="text-2xl font-extrabold text-emerald-700">{formatMoney(data.stats.cashApproved)}</div></div>
            <div className="card-warm rounded-2xl p-4"><div className="text-xs text-stone-500">Pending Cash</div><div className="text-2xl font-extrabold text-amber-700">{formatMoney(data.stats.pendingCashAmount)}</div></div>
          </div>
          {data.stats.byKarigar.length > 0 && (
            <div className="card-warm rounded-2xl p-4 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.stats.byKarigar}>
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip formatter={(v) => `₹${v}`} />
                  <Bar dataKey="revenue" name="Earned for Salon" fill="#C2410C" radius={[6, 6, 0, 0]} />
                  {features.commissionTracker && <Bar dataKey="commission" name="Commission" fill="#0F766E" radius={[6, 6, 0, 0]} />}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Permanent Archived Daily Cash Flow & Commission (survives garbage token cleanup!) */}
          {(data.dailySummaries?.length || 0) > 0 && (
            <div className="card-warm rounded-2xl p-4 space-y-2.5 overflow-x-auto">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-stone-900">Archived Daily Cash Flow &amp; Staff Commission</h3>
                <span className="text-[11px] text-emerald-700 font-semibold">Saved permanently ✓</span>
              </div>
              <table className="w-full text-xs min-w-[600px]">
                <thead>
                  <tr className="border-b border-stone-200 text-left text-[10px] uppercase text-stone-500">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 px-3">Done</th>
                    <th className="py-2 px-3">Revenue</th>
                    <th className="py-2 px-3">UPI</th>
                    <th className="py-2 px-3">Cash</th>
                    <th className="py-2 pl-3">Staff Commission</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.dailySummaries!.map((ds) => (
                    <tr key={ds._id}>
                      <td className="py-2 pr-3 font-bold">{ds.date}</td>
                      <td className="py-2 px-3">{ds.completedCount}</td>
                      <td className="py-2 px-3 font-bold text-[#C2410C]">{formatMoney(ds.totalRevenue)}</td>
                      <td className="py-2 px-3">{formatMoney(ds.upiRevenue)}</td>
                      <td className="py-2 px-3 text-emerald-700 font-semibold">{formatMoney(ds.cashApproved)}</td>
                      <td className="py-2 pl-3 text-stone-600">
                        {(ds.byKarigar || []).map((b) => `${b.name}: ${b.completedCount} (${formatMoney(b.commission)})`).join(' • ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ==================== STAFF & LEAVE ==================== */}
      {tab === 'staff' && (
        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 space-y-4">
            <div className="card-warm rounded-2xl p-4 space-y-2.5">
              <h2 className="font-bold text-base">{staffWord}s ({data.karigars.length} / {salon.planId?.maxKarigars ?? '∞'})</h2>
              {data.karigars.length === 0 ? (
                <div className="text-xs text-stone-400 py-4">No {staffWord.toLowerCase()} added yet. Add your first on the right.</div>
              ) : (
                data.karigars.map((k) => (
                  <div key={k._id} className="p-3 rounded-xl bg-[#FAF7F2] border border-stone-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <button
                        type="button"
                        onClick={() => openEmployeeDetails(k._id)}
                        className="font-bold text-sm text-[#C2410C] hover:underline cursor-pointer text-left"
                      >
                        {k.name}
                      </button>
                      <span className="text-stone-400 font-normal ml-1">({k.phone})</span>
                      <div className="text-stone-500">
                        {k.specialty} • Leaves left: {k.leaveBalance} • Cuttings: <b>{data.stats.byKarigar.find((b) => b.karigarId === k._id)?.lifetimeCount ?? 0}</b> • Rating: <b>{k.ratingAvg || '—'}★</b>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={k.status}
                        onChange={(e) => action(`/api/owner/karigars/${k._id}`, 'PATCH', { status: e.target.value })}
                        className="px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white font-semibold"
                      >
                        <option value="available">Available (Free)</option>
                        <option value="busy">Busy</option>
                        <option value="break">Break</option>
                        <option value="offline">Unavailable (Show Waitlist)</option>
                        <option value="on_leave">On Leave (Hide)</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingKarigar(k);
                          setKEditForm({
                            name: k.name,
                            phone: k.phone,
                            specialty: k.specialty,
                            commissionPercent: String(k.commissionPercent),
                            leaveBalance: String(k.leaveBalance),
                            newPin: '',
                          });
                        }}
                        className="p-1.5 rounded-lg text-stone-700 hover:bg-stone-200 cursor-pointer"
                        title="Edit Employee"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteKarigar(k)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Delete Employee"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="card-warm rounded-2xl p-4 space-y-2">
              <h2 className="font-bold text-base">Leave Requests</h2>
              {data.leaves.length === 0 ? (
                <div className="text-xs text-stone-400">No leave requests yet.</div>
              ) : (
                data.leaves.map((lv) => (
                  <div key={lv._id} className="p-3 rounded-xl bg-[#FAF7F2] border border-stone-200 flex items-center justify-between text-xs gap-2">
                    <div><b>{lv.karigarId?.name || 'Staff'}</b> — {lv.date}<div className="text-stone-600">{lv.reason}</div></div>
                    {lv.status === 'pending' ? (
                      <div className="flex gap-1.5">
                        <button onClick={() => action(`/api/owner/leaves/${lv._id}`, 'PATCH', { status: 'approved' }, 'Leave approved')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">Approve</button>
                        <button onClick={() => action(`/api/owner/leaves/${lv._id}`, 'PATCH', { status: 'rejected' })} className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 font-bold cursor-pointer">Reject</button>
                      </div>
                    ) : <span className="font-bold capitalize">{lv.status}</span>}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <form onSubmit={addKarigar} className="card-warm rounded-2xl p-4 space-y-2.5">
              <div className="font-bold text-sm">+ Add {staffWord} (Sets Login PIN)</div>
              <input required value={kForm.name} onChange={(e) => setKForm({ ...kForm, name: e.target.value })} placeholder="Full Name" className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <input required value={kForm.phone} onChange={(e) => setKForm({ ...kForm, phone: e.target.value })} placeholder="Mobile Number (for login)" className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <input value={kForm.specialty} onChange={(e) => setKForm({ ...kForm, specialty: e.target.value })} placeholder={isMed ? 'Specialty (e.g. General Physician / Dental)' : 'Specialty (e.g. Fade & Beard)'} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <div className="grid grid-cols-3 gap-2">
                <input required minLength={4} value={kForm.pin} onChange={(e) => setKForm({ ...kForm, pin: e.target.value })} placeholder="4-digit PIN" className="px-2.5 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs font-bold" />
                <input type="number" value={kForm.commissionPercent} onChange={(e) => setKForm({ ...kForm, commissionPercent: e.target.value })} placeholder="Comm %" className="px-2.5 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs" />
                <input type="number" value={kForm.leaveBalance} onChange={(e) => setKForm({ ...kForm, leaveBalance: e.target.value })} placeholder="Leaves" className="px-2.5 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs" />
              </div>
              <button type="submit" className="w-full py-2.5 rounded-xl bg-stone-900 text-white font-bold text-xs cursor-pointer">Add Employee</button>
            </form>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                action('/api/owner/holidays', 'POST', hForm, 'Holiday added');
                setHForm({ date: getTodayStr(), name: '' });
              }}
              className="card-warm rounded-2xl p-4 space-y-2.5"
            >
              <div className="font-bold text-sm flex items-center gap-1.5"><Calendar className="w-4 h-4 text-[#C2410C]" /> Holiday Calendar</div>
              <input type="date" value={hForm.date} onChange={(e) => setHForm({ ...hForm, date: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <input required value={hForm.name} onChange={(e) => setHForm({ ...hForm, name: e.target.value })} placeholder="Holiday Name" className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <button type="submit" className="w-full py-2 rounded-xl bg-[#C2410C] text-white font-bold text-xs cursor-pointer">Add Holiday</button>
              {data.holidays.map((h) => (
                <div key={h._id} className="flex items-center justify-between text-xs bg-amber-50 px-3 py-2 rounded-lg">
                  <span><b>{h.date}</b> — {h.name}</span>
                  <button type="button" onClick={() => action(`/api/owner/holidays/${h._id}`, 'DELETE')} className="text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
            </form>
          </div>
        </div>
      )}

      {/* ==================== RATINGS & FEEDBACK (EMPLOYEE + SALON) ==================== */}
      {tab === 'ratings' && features.privateRatings && (
        <div className="space-y-4">
          <div className="card-hero rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-extrabold text-base flex items-center gap-2"><Star className="w-5 h-5 fill-amber-400 text-amber-400" /> {staffWord} Ratings (Private) &amp; {orgWord} Ratings (Public)</div>
              <p className="text-xs text-stone-300 mt-0.5">Click any {staffWord.toLowerCase()} below to view all their feedback &amp; completed count.</p>
            </div>
            <div className="bg-white/15 px-4 py-2 rounded-xl text-center">
              <div className="text-[10px] text-stone-300">Public {isMed ? 'Medical' : 'Salon'} Rating</div>
              <div className="text-xl font-extrabold text-amber-400">{salon.salonRatingAvg || '—'} ★ <span className="text-xs text-white font-normal">({salon.salonRatingCount || 0})</span></div>
            </div>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {data.karigars.map((k) => (
              <button key={k._id} onClick={() => openEmployeeDetails(k._id)} className="card-warm rounded-2xl p-4 text-left hover:border-[#C2410C]/50 cursor-pointer">
                <div className="font-bold text-sm text-[#C2410C]">{k.name}</div>
                <div className="flex items-center gap-1.5 mt-1">
                  <Star className="w-5 h-5 fill-amber-400 text-amber-400" />
                  <span className="text-2xl font-extrabold">{k.ratingAvg || '—'}</span>
                  <span className="text-xs text-stone-400">({k.ratingCount})</span>
                </div>
                <div className="text-[11px] text-stone-500 mt-1">Lifetime cuttings: {data.stats.byKarigar.find((b) => b.karigarId === k._id)?.lifetimeCount ?? 0}</div>
              </button>
            ))}
          </div>
          <div className="grid lg:grid-cols-2 gap-4">
            <div className="card-warm rounded-2xl p-4 space-y-2">
              <div className="font-bold text-sm">Employee Feedback (Private)</div>
              {data.ratedTickets.filter((t) => t.rating).length === 0 ? <div className="text-xs text-stone-400 py-4 text-center">No employee ratings yet.</div> : data.ratedTickets.filter((t) => t.rating).map((tk) => (
                <div key={tk._id} className="p-3 rounded-xl bg-[#FAF7F2] border border-stone-200 flex items-center justify-between gap-2 text-xs">
                  <div><b>#{tk.tokenNumber} {tk.customerName}</b> → <b>{data.karigars.find((k) => k._id === tk.karigarId)?.name || 'Staff'}</b>{tk.reviewText && <div className="italic text-stone-600 mt-0.5">“{tk.reviewText}”</div>}</div>
                  <span className="font-bold text-amber-600 shrink-0">{tk.rating} ★</span>
                </div>
              ))}
            </div>
            <div className="card-warm rounded-2xl p-4 space-y-2">
              <div className="font-bold text-sm">Salon Feedback (Public Score)</div>
              {data.ratedTickets.filter((t) => t.salonRating).length === 0 ? <div className="text-xs text-stone-400 py-4 text-center">No salon ratings yet.</div> : data.ratedTickets.filter((t) => t.salonRating).map((tk) => (
                <div key={`sr_${tk._id}`} className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
                  <div><b>#{tk.tokenNumber} {tk.customerName}</b>{tk.salonReviewText && <div className="italic text-stone-600 mt-0.5">“{tk.salonReviewText}”</div>}</div>
                  <span className="font-bold text-emerald-700 shrink-0">{tk.salonRating} ★</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== SERVICES & SETTINGS ==================== */}
      {tab === 'services' && (
        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 space-y-4">
            <div className="card-warm rounded-2xl p-4 space-y-2.5">
              <h2 className="font-bold text-base">Services, Prices &amp; Duration</h2>
              {data.services.length === 0 ? (
                <div className="text-xs text-stone-400 py-4">No services yet. Add your menu below.</div>
              ) : (
                data.services.map((s) => (
                  <div key={s._id} className="p-3 rounded-xl bg-[#FAF7F2] border border-stone-200 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div className="font-bold text-stone-900">{s.name} {s.nameHi && <span className="text-xs text-stone-500 font-normal">({s.nameHi})</span>}</div>
                    <div className="flex items-center gap-2 text-xs">
                      <label>₹ <input type="number" defaultValue={s.price} onBlur={(e) => updateService(s._id, { price: Number(e.target.value) })} className="w-16 px-2 py-1 rounded border border-stone-300 bg-white font-bold text-[#C2410C]" /></label>
                      <label><input type="number" defaultValue={s.durationMin} onBlur={(e) => updateService(s._id, { durationMin: Number(e.target.value) })} className="w-12 px-2 py-1 rounded border border-stone-300 bg-white font-semibold" /> m</label>
                      <button onClick={() => action(`/api/owner/services/${s._id}`, 'DELETE')} className="text-stone-400 hover:text-rose-600 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={addService} className="card-warm rounded-2xl p-4 space-y-2.5">
              <div className="font-bold text-sm">+ Add Service</div>
              <div className="grid sm:grid-cols-2 gap-2">
                <input required value={srvForm.name} onChange={(e) => setSrvForm({ ...srvForm, name: e.target.value })} placeholder="Service Name (English)" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                <input value={srvForm.nameHi} onChange={(e) => setSrvForm({ ...srvForm, nameHi: e.target.value })} placeholder="Hindi Name (optional)" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                <input required type="number" value={srvForm.price} onChange={(e) => setSrvForm({ ...srvForm, price: e.target.value })} placeholder="Price ₹" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                <input required type="number" value={srvForm.durationMin} onChange={(e) => setSrvForm({ ...srvForm, durationMin: e.target.value })} placeholder="Duration (min)" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              </div>
              <button type="submit" className="px-5 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-bold cursor-pointer">Save Service</button>
            </form>
          </div>
          <div className="lg:col-span-5 space-y-4">
            <form onSubmit={handleSaveSalonDetails} className="card-warm rounded-2xl p-4 space-y-2.5 text-xs">
              <h2 className="font-bold text-base">{orgWord} Profile &amp; Details</h2>
              <input required value={salonForm.name} onChange={(e) => setSalonForm({ ...salonForm, name: e.target.value })} placeholder={`${orgWord} Name`} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <input required value={salonForm.ownerName} onChange={(e) => setSalonForm({ ...salonForm, ownerName: e.target.value })} placeholder="Owner Name" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                <input required value={salonForm.phone} onChange={(e) => setSalonForm({ ...salonForm, phone: e.target.value })} placeholder="Phone" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              </div>
              <input value={salonForm.city} onChange={(e) => setSalonForm({ ...salonForm, city: e.target.value })} placeholder="City / Town" className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <input value={salonForm.address} onChange={(e) => setSalonForm({ ...salonForm, address: e.target.value })} placeholder="Full Shop Address" className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1"><span className="font-semibold">Open Time</span><input type="time" value={salonForm.openTime} onChange={(e) => setSalonForm({ ...salonForm, openTime: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" /></label>
                <label className="block space-y-1"><span className="font-semibold">Close Time</span><input type="time" value={salonForm.closeTime} onChange={(e) => setSalonForm({ ...salonForm, closeTime: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" /></label>
              </div>
              <button type="submit" className="w-full py-2.5 rounded-xl bg-[#C2410C] text-white font-bold cursor-pointer">Save Salon Details</button>
            </form>

            <div className="card-warm rounded-2xl p-4 space-y-3 text-xs">
              <h2 className="font-bold text-base">{orgWord} GPS &amp; Smart Queue Settings</h2>
              <button onClick={captureSalonGps} className="w-full py-2.5 rounded-xl bg-stone-900 text-white font-bold flex items-center justify-center gap-2 cursor-pointer">
                <MapPin className="w-4 h-4 text-orange-400" />
                {salon.location?.lat != null ? `Update GPS (${salon.location.lat.toFixed(4)}, ${salon.location.lng?.toFixed(4)})` : `Capture Current ${orgWord} GPS Location`}
              </button>
              <label className="block space-y-1">
                <span className="font-semibold">Auto-Swap Wait Time (min)</span>
                <span className="block text-[10px] text-stone-500">If customer doesn’t arrive within this time (and admin doesn’t swap manually), queue auto-swaps to next customer.</span>
                <input type="number" min={1} defaultValue={salon.settings.graceMinutes} onBlur={(e) => action('/api/owner/salon', 'PATCH', { settings: { graceMinutes: Math.max(1, Number(e.target.value) || 2) } }, 'Auto-swap timeout saved ✓')} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm font-bold" />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold">Alarm Distance Threshold (km)</span>
                <input type="number" defaultValue={salon.settings.distanceThresholdKm} onBlur={(e) => action('/api/owner/salon', 'PATCH', { settings: { distanceThresholdKm: Number(e.target.value) } }, 'Saved')} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm font-bold" />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold">UPI ID (for QR Advance Payments)</span>
                <input defaultValue={salon.settings.upiId} onBlur={(e) => action('/api/owner/salon', 'PATCH', { settings: { upiId: e.target.value } }, 'Saved')} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              </label>
              <div className="pt-2 border-t border-stone-200 space-y-2">
                <div className="text-[11px] text-stone-500">
                  Auto-cleanup runs daily to delete old finished tokens while keeping <b>Customers, Cash Flow, Ratings &amp; Employee Commissions</b> safe.
                  {data.oldTicketCount ? <b className="text-[#C2410C]"> ({data.oldTicketCount} old tokens ready to clean)</b> : null}
                </div>
                <button
                  type="button"
                  disabled={cleaning}
                  onClick={handleCleanupOldData}
                  className="w-full py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 border border-stone-300 text-stone-800 font-bold cursor-pointer disabled:opacity-50"
                >
                  {cleaning ? 'Cleaning old data...' : 'Clean Old Tokens Now (Keep Cash & Ratings)'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== QR POSTER ==================== */}
      {tab === 'qr' && features.qrBooking && (
        <div className="max-w-xl mx-auto space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold text-lg">Printable {orgWord} QR Poster</h2>
            <button onClick={() => window.print()} className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"><Printer className="w-4 h-4" /> Print</button>
          </div>
          <div id="qr-poster-print" className="bg-white border-4 border-[#C2410C] rounded-3xl p-8 text-center space-y-5 shadow-lg">
            <div className="inline-block px-4 py-1 rounded-full bg-[#C2410C] text-white text-xs font-bold uppercase tracking-widest">Baari • Live Queue</div>
            <h3 className="text-3xl font-extrabold">{salon.name}</h3>
            <p className="text-sm font-bold text-[#C2410C]">Scan to join the live queue — no app download required!</p>
            <div className="inline-block p-4 rounded-3xl border-2 border-dashed border-stone-300 bg-[#FAF7F2]">
              <QRCodeCanvas value={qrSignupUrl} size={220} />
            </div>
            <div className="text-xs text-stone-500">{salon.address} {salon.city} • {salon.phone}</div>
          </div>
        </div>
      )}
      {/* Generated Customer Credentials / Invite Modal */}
      {createdCreds && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 text-center shadow-2xl">
            <div className="font-extrabold text-lg text-stone-900">
              {createdCreds.password ? 'Customer Login Ready!' : 'Existing Customer Linked!'}
            </div>
            <p className="text-xs text-stone-500">
              {createdCreds.password
                ? <>Share these login details with <b>{createdCreds.name}</b>. Clicking the invite link opens <b>only {salon.name}’s</b> live queue.</>
                : <><b>{createdCreds.name}</b> already had an account — <b>{salon.name}</b> has been added to their salon list! Share your invite link below.</>}
            </p>
            <div className="bg-[#FAF7F2] border border-stone-200 rounded-2xl p-4 text-left text-xs space-y-1.5">
              <div>Mobile: <b>{createdCreds.phone}</b></div>
              {createdCreds.password ? (
                <div>Password: <b className="text-[#C2410C] text-base">{createdCreds.password}</b></div>
              ) : (
                <div className="text-emerald-700 font-semibold">Uses their existing password (or click Reset Password).</div>
              )}
              <div className="break-all text-stone-500">Invite Link: {createdCreds.loginUrl}</div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={() => { copyText(createdCreds.loginUrl); showToast('Invite link copied!', 'ok'); }}
                className="py-2.5 rounded-xl bg-orange-50 text-[#C2410C] text-xs font-bold cursor-pointer"
              >
                Copy Link
              </button>
              <a
                href={buildWhatsAppLink(
                  createdCreds.phone,
                  createdCreds.password
                    ? `Namaste ${createdCreds.name}, ${salon.name} me aapka account ban gaya hai!\nLink: ${createdCreds.loginUrl}\nMobile: ${createdCreds.phone}\nPassword: ${createdCreds.password}`
                    : `Namaste ${createdCreds.name}, ${salon.name} ki live waiting line aur booking ke liye login karein:\n${createdCreds.loginUrl}\nMobile: ${createdCreds.phone}`
                )}
                target="_blank"
                rel="noreferrer"
                className="py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1"
              >
                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
              </a>
              <button onClick={() => setCreatedCreds(null)} className="py-2.5 rounded-xl bg-stone-900 text-white text-xs font-bold cursor-pointer">Done</button>
            </div>
          </div>
        </div>
      )}

      {/* Clickable Employee Details Modal */}
      {empDetails && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-lg w-full max-h-[85vh] overflow-y-auto space-y-4 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-extrabold text-xl text-stone-900">{empDetails.karigar.name}</h3>
                <div className="text-xs text-stone-500">{empDetails.karigar.specialty} • {empDetails.karigar.phone}</div>
              </div>
              <button onClick={() => setEmpDetails(null)} className="p-1.5 rounded-lg bg-stone-100 cursor-pointer"><XCircle className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
              <div className="bg-[#FAF7F2] rounded-xl p-3"><div className="text-stone-500">Today Cuts</div><div className="text-xl font-extrabold">{empDetails.todayCount}</div></div>
              <div className="bg-[#FAF7F2] rounded-xl p-3"><div className="text-stone-500">Total Cuts</div><div className="text-xl font-extrabold">{empDetails.lifetimeCount}</div></div>
              <div className="bg-orange-50 rounded-xl p-3"><div className="text-[#C2410C]">Lifetime ₹</div><div className="text-lg font-extrabold text-[#C2410C]">{formatMoney(empDetails.lifetimeRevenue)}</div></div>
              <div className="bg-amber-50 rounded-xl p-3"><div className="text-amber-700">Avg Rating</div><div className="text-xl font-extrabold text-amber-600">{empDetails.karigar.ratingAvg || '—'}★</div></div>
            </div>
            <div className="space-y-2">
              <div className="font-bold text-sm">All Customer Feedback (Private)</div>
              {empDetails.feedbacks.length === 0 ? (
                <div className="text-xs text-stone-400 py-4 text-center">No ratings for this employee yet.</div>
              ) : (
                empDetails.feedbacks.map((fb) => (
                  <div key={fb._id} className="p-3 rounded-xl bg-[#FAF7F2] border border-stone-200 text-xs space-y-0.5">
                    <div className="flex justify-between"><b>#{fb.tokenNumber} {fb.customerName} ({fb.customerPhone})</b><span className="font-bold text-amber-600">{fb.rating} ★</span></div>
                    <div className="text-stone-500">{fb.services}</div>
                    {fb.reviewText && <div className="italic text-stone-800">“{fb.reviewText}”</div>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Employee Modal */}
      {editingKarigar && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSaveKarigar} className="bg-white rounded-3xl p-6 max-w-md w-full space-y-3.5 shadow-2xl">
            <div className="font-extrabold text-lg text-stone-900">Edit Employee</div>
            <input required value={kEditForm.name} onChange={(e) => setKEditForm({ ...kEditForm, name: e.target.value })} placeholder="Full Name" className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
            <input required value={kEditForm.phone} onChange={(e) => setKEditForm({ ...kEditForm, phone: e.target.value })} placeholder="Mobile Number" className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
            <input value={kEditForm.specialty} onChange={(e) => setKEditForm({ ...kEditForm, specialty: e.target.value })} placeholder="Specialty" className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
            <div className="grid grid-cols-3 gap-2">
              <label className="text-[11px] font-semibold text-stone-500">Comm %<input type="number" value={kEditForm.commissionPercent} onChange={(e) => setKEditForm({ ...kEditForm, commissionPercent: e.target.value })} className="w-full mt-0.5 px-2.5 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs font-bold text-stone-900" /></label>
              <label className="text-[11px] font-semibold text-stone-500">Leaves<input type="number" value={kEditForm.leaveBalance} onChange={(e) => setKEditForm({ ...kEditForm, leaveBalance: e.target.value })} className="w-full mt-0.5 px-2.5 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs font-bold text-stone-900" /></label>
              <label className="text-[11px] font-semibold text-stone-500">New PIN<input type="password" value={kEditForm.newPin} onChange={(e) => setKEditForm({ ...kEditForm, newPin: e.target.value })} placeholder="Keep" className="w-full mt-0.5 px-2.5 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-xs font-bold text-stone-900" /></label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setEditingKarigar(null)} className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-[#C2410C] text-white text-xs font-bold cursor-pointer">Save Changes</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
