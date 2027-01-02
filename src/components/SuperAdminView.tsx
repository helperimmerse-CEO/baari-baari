import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  Store,
  IndianRupee,
  TrendingUp,
  AlertCircle,
  SlidersHorizontal,
  PauseCircle,
  PlayCircle,
  Plus,
  Layers,
  Trash2,
  Pencil,
  CheckCircle2,
  XCircle,
  Mail,
  Phone,
  MessageCircle,
  Clock,
  Copy,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api';
import { BusinessType, FEATURE_LIST, FeatureFlags, Lang, Plan, t } from '../types';
import { buildWhatsAppLink, copyText, formatMoney } from '../utils';

interface AdminSalon {
  _id: string;
  businessType?: BusinessType;
  name: string;
  slug: string;
  ownerName: string;
  ownerEmail: string;
  phone: string;
  city: string;
  address?: string;
  active: boolean;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  paymentDue: boolean;
  renewalDate?: string;
  planId: Plan;
  customPriceMonthly: number | null;
  effectivePriceMonthly: number;
  featureOverrides: Partial<FeatureFlags>;
  effectiveFeatures: FeatureFlags;
  totalBookingsLifetime: number;
  stats: { karigarCount: number; serviceCount: number; completedCount: number };
}

interface Overview {
  kpis: { totalSalons: number; salonCount?: number; medicalCount?: number; activeSalons: number; pendingRequests: number; totalMrr: number; totalBookings: number; dueCount: number };
  plans: Plan[];
  salons: AdminSalon[];
  pendingRequests: AdminSalon[];
  notifications: { _id: string; title: string; body: string; createdAt: string }[];
  emailLogs: { _id: string; to: string; subject: string; body: string; status: string; error?: string; createdAt: string }[];
}

export const SuperAdminView: React.FC<{ lang: Lang; reloadSignal: number; showToast: (m: string, tone?: 'ok' | 'err' | 'warn') => void }> = ({
  lang,
  reloadSignal,
  showToast,
}) => {
  const [data, setData] = useState<Overview | null>(null);
  const [tab, setTab] = useState<'salons' | 'requests' | 'plans' | 'emails'>('salons');
  const [typeFilter, setTypeFilter] = useState<'all' | BusinessType>('all');
  const [expandedSalonId, setExpandedSalonId] = useState<string | null>(null);
  const [showNewPlan, setShowNewPlan] = useState(false);
  const [showAddSalon, setShowAddSalon] = useState(false);
  const [editingSalon, setEditingSalon] = useState<AdminSalon | null>(null);
  const [paidChecks, setPaidChecks] = useState<Record<string, boolean>>({});
  const [emailPrompt, setEmailPrompt] = useState<{ to: string; subject: string; body: string; mailtoUrl: string; phone?: string; status: string } | null>(null);
  const [editSalonForm, setEditSalonForm] = useState({
    businessType: 'salon' as BusinessType,
    name: '',
    ownerName: '',
    ownerEmail: '',
    phone: '',
    city: '',
    address: '',
    renewalDate: '',
  });
  const [newPlan, setNewPlan] = useState({ code: '', name: '', description: '', priceMonthly: 299, maxKarigars: 6, trialDays: 14 });
  const [newSalon, setNewSalon] = useState({
    businessType: 'salon' as BusinessType,
    salonName: '',
    ownerName: '',
    ownerEmail: '',
    phone: '',
    password: '',
    city: '',
    address: '',
    planId: '',
    customPriceMonthly: '',
  });

  const load = useCallback(async () => {
    try {
      const res = await api<Overview>('/api/admin/overview');
      setData(res);
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load, reloadSignal]);

  const updatePlan = async (planId: string, patch: Partial<Plan>) => {
    try {
      await api(`/api/admin/plans/${planId}`, { method: 'PATCH', body: JSON.stringify(patch) });
      showToast(t(lang, 'Plan updated', 'प्लान अपडेट हुआ'), 'ok');
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const togglePlanFeature = async (plan: Plan, key: keyof FeatureFlags) => {
    await updatePlan(plan._id, { features: { ...plan.features, [key]: !plan.features[key] } });
  };

  const updateSalon = async (salonId: string, patch: Record<string, unknown>) => {
    try {
      await api(`/api/admin/salons/${salonId}`, { method: 'PATCH', body: JSON.stringify(patch) });
      showToast(t(lang, 'Salon updated', 'सैलून अपडेट हुआ'), 'ok');
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const toggleSalonOverride = async (s: AdminSalon, key: keyof FeatureFlags) => {
    const nextVal = !s.effectiveFeatures[key];
    const nextOverrides = { ...(s.featureOverrides || {}), [key]: nextVal };
    await updateSalon(s._id, { featureOverrides: nextOverrides });
  };

  const openEditSalon = (s: AdminSalon) => {
    setEditingSalon(s);
    setEditSalonForm({
      businessType: s.businessType === 'medical' ? 'medical' : 'salon',
      name: s.name || '',
      ownerName: s.ownerName || '',
      ownerEmail: s.ownerEmail || '',
      phone: s.phone || '',
      city: s.city || '',
      address: s.address || '',
      renewalDate: s.renewalDate ? s.renewalDate.slice(0, 10) : '',
    });
  };

  const handleSaveEditSalon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSalon) return;
    await updateSalon(editingSalon._id, {
      ...editSalonForm,
      renewalDate: editSalonForm.renewalDate || undefined,
    });
    setEditingSalon(null);
  };

  const handleDeleteSalon = async (salon: AdminSalon) => {
    const confirmed = window.confirm(
      t(
        lang,
        `Delete "${salon.name}" permanently? All its staff, services, bookings & owner login will be removed.`,
        `क्या "${salon.name}" को हमेशा के लिए डिलीट करना है? इसके सभी स्टाफ, सर्विस और बुकिंग हट जाएंगे।`
      )
    );
    if (!confirmed) return;
    try {
      await api(`/api/admin/salons/${salon._id}`, { method: 'DELETE' });
      showToast(t(lang, 'Salon deleted permanently', 'सैलून डिलीट हो गया'), 'ok');
      if (expandedSalonId === salon._id) setExpandedSalonId(null);
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const handleApproveRequest = async (s: AdminSalon) => {
    try {
      const isFree = !s.planId || s.planId.code === 'demo' || Number(s.planId.priceMonthly) === 0;
      const markPaid = isFree || Boolean(paidChecks[s._id]);
      const res = await api<{ emailStatus?: string; emailTo?: string; emailSubject?: string; emailBody?: string; mailtoUrl?: string }>(
        `/api/admin/salons/${s._id}/approve`,
        { method: 'POST', body: JSON.stringify({ note: 'Approved by Super Admin', markPaid }) }
      );
      if (res.emailTo && res.emailSubject && res.emailBody) {
        setEmailPrompt({
          to: res.emailTo,
          subject: res.emailSubject,
          body: res.emailBody,
          mailtoUrl: res.mailtoUrl || '',
          phone: s.phone,
          status: res.emailStatus || 'logged',
        });
      }
      showToast(
        res.emailStatus === 'sent'
          ? t(lang, `Approved ${s.name}! Email delivered automatically.`, `${s.name} मंज़ूर हुआ! ईमेल चला गया।`)
          : t(lang, `Approved ${s.name}! Tap "Send Email" below to deliver.`, `${s.name} मंज़ूर हुआ! नीचे से ईमेल भेजें।`),
        'ok'
      );
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const handleRejectRequest = async (s: AdminSalon) => {
    const note = window.prompt(t(lang, 'Reason for rejection (optional):', 'अस्वीकृति का कारण:')) ?? 'Contact admin for details';
    try {
      const res = await api<{ emailStatus?: string; emailTo?: string; emailSubject?: string; emailBody?: string; mailtoUrl?: string }>(
        `/api/admin/salons/${s._id}/reject`,
        { method: 'POST', body: JSON.stringify({ note }) }
      );
      if (res.emailTo && res.emailSubject && res.emailBody) {
        setEmailPrompt({
          to: res.emailTo,
          subject: res.emailSubject,
          body: res.emailBody,
          mailtoUrl: res.mailtoUrl || '',
          phone: s.phone,
          status: res.emailStatus || 'logged',
        });
      }
      showToast(t(lang, 'Request rejected.', 'अनुरोध अस्वीकृत हुआ।'), 'warn');
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const handleCreateSalon = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api<{ emailStatus?: string; emailTo?: string; emailSubject?: string; emailBody?: string; mailtoUrl?: string }>('/api/admin/salons', {
        method: 'POST',
        body: JSON.stringify({
          ...newSalon,
          planId: newSalon.planId || data?.plans[0]?._id,
          customPriceMonthly: newSalon.customPriceMonthly === '' ? null : Number(newSalon.customPriceMonthly),
        }),
      });
      if (res.emailTo && res.emailSubject && res.emailBody) {
        setEmailPrompt({
          to: res.emailTo,
          subject: res.emailSubject,
          body: res.emailBody,
          mailtoUrl: res.mailtoUrl || '',
          phone: newSalon.phone,
          status: res.emailStatus || 'logged',
        });
      }
      setNewSalon({ businessType: 'salon', salonName: '', ownerName: '', ownerEmail: '', phone: '', password: '', city: '', address: '', planId: '', customPriceMonthly: '' });
      setShowAddSalon(false);
      showToast(t(lang, `${newSalon.businessType === 'medical' ? 'Hospital / Medical' : 'Salon'} onboarded & auto-approved!`, 'नया अकाउंट जुड़ गया और तुरंत अप्रूव हो गया!'), 'ok');
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/admin/plans', { method: 'POST', body: JSON.stringify(newPlan) });
      setNewPlan({ code: '', name: '', description: '', priceMonthly: 299, maxKarigars: 6, trialDays: 14 });
      setShowNewPlan(false);
      showToast(t(lang, 'New plan created', 'नया प्लान बन गया'), 'ok');
      load();
    } catch (err) {
      showToast((err as Error).message, 'err');
    }
  };

  if (!data) {
    return <div className="max-w-7xl mx-auto p-10 text-center text-sm text-stone-500">Loading Super Admin console...</div>;
  }

  const filteredSalons = data.salons.filter((s) =>
    typeFilter === 'all' ? true : (s.businessType === 'medical' ? 'medical' : 'salon') === typeFilter
  );

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 py-5 space-y-5">
      <div className="card-hero rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-300 uppercase tracking-wider">
            <ShieldCheck className="w-4 h-4" />
            <span>{t(lang, 'Super Admin Console', 'सुपर एडमिन कंसोल')}</span>
          </div>
          <h1 className="text-2xl font-extrabold mt-1">
            {t(lang, 'Salons, Medicals, Plans & Access Control', 'सैलून, मेडिकल, प्लान और एक्सेस कंट्रोल')}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => { setTab('salons'); setNewSalon((p) => ({ ...p, businessType: 'salon' })); setShowAddSalon(true); }}
            className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Plus className="w-4 h-4" />
            {t(lang, 'Add Salon', 'नया सैलून')}
          </button>
          <button
            onClick={() => { setTab('salons'); setNewSalon((p) => ({ ...p, businessType: 'medical' })); setShowAddSalon(true); }}
            className="px-3.5 py-2 rounded-xl bg-teal-400 hover:bg-teal-300 text-stone-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Plus className="w-4 h-4" />
            {t(lang, 'Add Medical', 'नया मेडिकल')}
          </button>
          <div className="flex flex-wrap bg-white/10 p-1 rounded-xl text-xs font-bold gap-1">
          <button
            onClick={() => setTab('requests')}
            className={`px-3 py-2 rounded-lg cursor-pointer flex items-center gap-1.5 ${tab === 'requests' ? 'bg-[#C2410C] text-white' : 'text-stone-200'}`}
          >
            <Clock className="w-3.5 h-3.5" /> Requests
            {data.kpis.pendingRequests > 0 && <span className="px-1.5 rounded-full bg-amber-400 text-stone-950 text-[10px]">{data.kpis.pendingRequests}</span>}
          </button>
          <button
            onClick={() => setTab('salons')}
            className={`px-3 py-2 rounded-lg cursor-pointer flex items-center gap-1.5 ${tab === 'salons' ? 'bg-[#C2410C] text-white' : 'text-stone-200'}`}
          >
            <Store className="w-3.5 h-3.5" /> {t(lang, 'Listings', 'सैलून / मेडिकल')} ({data.salons.length})
          </button>
          <button
            onClick={() => setTab('plans')}
            className={`px-3 py-2 rounded-lg cursor-pointer flex items-center gap-1.5 ${tab === 'plans' ? 'bg-[#C2410C] text-white' : 'text-stone-200'}`}
          >
            <Layers className="w-3.5 h-3.5" /> {t(lang, 'Plans', 'प्लान')} ({data.plans.length})
          </button>
          <button
            onClick={() => setTab('emails')}
            className={`px-3 py-2 rounded-lg cursor-pointer flex items-center gap-1.5 ${tab === 'emails' ? 'bg-[#C2410C] text-white' : 'text-stone-200'}`}
          >
            <Mail className="w-3.5 h-3.5" /> Emails
          </button>
          </div>
        </div>
      </div>

      {/* 1-Tap Email / WhatsApp Delivery Helper */}
      {emailPrompt && (
        <div className={`rounded-2xl p-4 border-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${emailPrompt.status === 'sent' ? 'bg-emerald-50 border-emerald-400 text-emerald-950' : 'bg-amber-50 border-amber-400 text-amber-950'}`}>
          <div className="text-xs space-y-0.5">
            <div className="font-extrabold text-sm">
              {emailPrompt.status === 'sent' ? '✅ Email delivered automatically!' : '📧 Ready to deliver approval email (1-tap)'}
            </div>
            <div>To: <b>{emailPrompt.to}</b> — {emailPrompt.subject}</div>
            {emailPrompt.status !== 'sent' && (
              <div className="text-[11px] opacity-80">SMTP not configured yet — tap <b>Send Email</b> to open your mail app pre-filled, or send via WhatsApp.</div>
            )}
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {emailPrompt.mailtoUrl && (
              <a href={emailPrompt.mailtoUrl} className="px-3 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold inline-flex items-center gap-1">
                <Mail className="w-3.5 h-3.5" /> Send Email
              </a>
            )}
            <button onClick={() => { copyText(emailPrompt.body); showToast('Email message copied!', 'ok'); }} className="px-3 py-2 rounded-xl bg-white border border-stone-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer">
              <Copy className="w-3.5 h-3.5" /> Copy
            </button>
            {emailPrompt.phone && (
              <a href={buildWhatsAppLink(emailPrompt.phone, emailPrompt.body)} target="_blank" rel="noreferrer" className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1">
                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
              </a>
            )}
            <button onClick={() => setEmailPrompt(null)} className="px-2.5 py-2 rounded-xl text-xs font-bold opacity-70 hover:opacity-100 cursor-pointer">Dismiss</button>
          </div>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card-warm rounded-2xl p-4">
          <div className="text-xs text-stone-500 flex items-center gap-1"><Store className="w-3.5 h-3.5" /> {t(lang, 'Registered Salons', 'कुल सैलून')}</div>
          <div className="text-2xl font-extrabold text-stone-900 mt-1">{data.kpis.activeSalons} / {data.kpis.totalSalons}</div>
        </div>
        <div className="card-warm rounded-2xl p-4">
          <div className="text-xs text-stone-500 flex items-center gap-1"><IndianRupee className="w-3.5 h-3.5" /> {t(lang, 'Monthly Revenue (MRR)', 'मंथली MRR')}</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">{formatMoney(data.kpis.totalMrr)}</div>
        </div>
        <div className="card-warm rounded-2xl p-4">
          <div className="text-xs text-stone-500 flex items-center gap-1"><TrendingUp className="w-3.5 h-3.5" /> {t(lang, 'Lifetime Bookings', 'कुल बुकिंग्स')}</div>
          <div className="text-2xl font-extrabold text-[#C2410C] mt-1">{data.kpis.totalBookings}</div>
        </div>
        <div className="card-warm rounded-2xl p-4 bg-rose-50/70 border-rose-200">
          <div className="text-xs text-rose-700 flex items-center gap-1"><AlertCircle className="w-3.5 h-3.5" /> {t(lang, 'Payment Due', 'पेमेंट बाकी')}</div>
          <div className="text-2xl font-extrabold text-rose-800 mt-1">{data.kpis.dueCount}</div>
        </div>
      </div>

      {/* ==================== PENDING APPROVAL REQUESTS ==================== */}
      {tab === 'requests' && (
        <div className="card-warm rounded-2xl p-5 space-y-3">
          <h2 className="font-extrabold text-base text-stone-900">
            Pending Registration Requests — Salons &amp; Medicals ({data.pendingRequests.length})
          </h2>
          {data.pendingRequests.length === 0 ? (
            <div className="py-10 text-center text-xs text-stone-400">No pending requests right now.</div>
          ) : (
            data.pendingRequests.map((s) => (
              <div key={s._id} className="p-4 rounded-2xl bg-amber-50 border border-amber-300 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-extrabold text-base text-stone-900 flex flex-wrap items-center gap-1.5">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${s.businessType === 'medical' ? 'bg-teal-100 text-teal-800' : 'bg-orange-100 text-[#C2410C]'}`}>
                      {s.businessType === 'medical' ? 'Medical' : 'Salon'}
                    </span>
                    <span>{s.name}</span>
                    <span className="text-xs font-bold text-[#C2410C]">({s.planId?.name} • ₹{s.effectivePriceMonthly}/mo)</span>
                  </div>
                  <div className="text-xs text-stone-700">Owner: <b>{s.ownerName}</b> • {s.ownerEmail} • {s.phone} • {s.city}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {s.planId && Number(s.planId.priceMonthly) > 0 && (
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-amber-300 text-[11px] font-bold text-stone-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(paidChecks[s._id])}
                        onChange={(e) => setPaidChecks({ ...paidChecks, [s._id]: e.target.checked })}
                      />
                      Paid
                    </label>
                  )}
                  <a href={`tel:${s.phone}`} className="px-3 py-2 rounded-xl bg-white border border-stone-300 text-xs font-bold flex items-center gap-1"><Phone className="w-3.5 h-3.5" /> Call</a>
                  <a href={buildWhatsAppLink(s.phone, `Namaste ${s.ownerName}, your Baari-Baari ${s.businessType === 'medical' ? 'Hospital/Medical' : 'Salon'} request for "${s.name}" is received! Plan: ${s.planId?.name} (Rs.${s.effectivePriceMonthly}/mo). Please complete payment so we can approve your account.`)} target="_blank" rel="noreferrer" className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-bold flex items-center gap-1"><MessageCircle className="w-3.5 h-3.5" /> Send Payment Link</a>
                  <button onClick={() => handleApproveRequest(s)} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"><CheckCircle2 className="w-4 h-4" /> Approve &amp; Email</button>
                  <button onClick={() => handleRejectRequest(s)} className="px-3 py-2 rounded-xl bg-rose-100 text-rose-800 text-xs font-bold flex items-center gap-1 cursor-pointer"><XCircle className="w-4 h-4" /> Reject</button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ==================== EMAIL LOGS ==================== */}
      {tab === 'emails' && (
        <div className="card-warm rounded-2xl p-5 space-y-3">
          <h2 className="font-extrabold text-base text-stone-900">Approval &amp; System Email Log</h2>
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-950">
            <b>Free automatic email setup (Gmail SMTP):</b> Add <code>GMAIL_USER</code> &amp; <code>GMAIL_APP_PASSWORD</code> (free 16-char Google App Password) in your host environment variables + install <code>nodemailer</code> — or click <b>Send Email (mailto:)</b> on any row below for instant 1-tap delivery!
          </div>
          {data.emailLogs.length === 0 ? (
            <div className="py-8 text-center text-xs text-stone-400">No emails sent yet.</div>
          ) : (
            data.emailLogs.map((em) => {
              const mailto = `mailto:${encodeURIComponent(em.to)}?subject=${encodeURIComponent(em.subject)}&body=${encodeURIComponent(em.body)}`;
              return (
                <div key={em._id} className="p-3.5 rounded-xl bg-[#FAF7F2] border border-stone-200 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <b>To: {em.to} — {em.subject}</b>
                    <div className="flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${em.status === 'sent' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{em.status}</span>
                      <a href={mailto} className="px-2 py-0.5 rounded-lg bg-stone-900 text-white text-[10px] font-bold inline-flex items-center gap-1"><Mail className="w-3 h-3" /> Send</a>
                      <button onClick={() => { copyText(em.body); showToast('Email body copied!', 'ok'); }} className="px-2 py-0.5 rounded-lg bg-white border border-stone-300 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"><Copy className="w-3 h-3" /> Copy</button>
                    </div>
                  </div>
                  {em.error && <div className="text-[11px] text-amber-800 font-semibold">Note: {em.error}</div>}
                  <pre className="whitespace-pre-wrap font-sans text-stone-600">{em.body}</pre>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ==================== PLANS & ACCESS MANAGER ==================== */}
      {tab === 'plans' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold text-lg text-stone-900">
              {t(lang, 'Manage Subscription Plans (Demo / Starter / Pro / Advance)', 'सब्सक्रिप्शन प्लान मैनेज करें')}
            </h2>
            <button
              onClick={() => setShowNewPlan(!showNewPlan)}
              className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> {t(lang, 'New Plan', 'नया प्लान')}
            </button>
          </div>

          {showNewPlan && (
            <form onSubmit={handleCreatePlan} className="card-warm rounded-2xl p-4 grid sm:grid-cols-3 gap-3 border-2 border-[#C2410C]/40">
              <input required value={newPlan.code} onChange={(e) => setNewPlan({ ...newPlan, code: e.target.value })} placeholder="Code (e.g. enterprise)" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <input required value={newPlan.name} onChange={(e) => setNewPlan({ ...newPlan, name: e.target.value })} placeholder="Plan Name" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <input type="number" value={newPlan.priceMonthly} onChange={(e) => setNewPlan({ ...newPlan, priceMonthly: Number(e.target.value) })} placeholder="Price ₹/mo" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <input type="number" value={newPlan.maxKarigars} onChange={(e) => setNewPlan({ ...newPlan, maxKarigars: Number(e.target.value) })} placeholder="Max Staff" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <input type="number" value={newPlan.trialDays} onChange={(e) => setNewPlan({ ...newPlan, trialDays: Number(e.target.value) })} placeholder="Trial Days" className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#C2410C] text-white font-bold text-xs cursor-pointer">
                {t(lang, 'Create Plan', 'प्लान बनाएँ')}
              </button>
            </form>
          )}

          <div className="grid md:grid-cols-2 gap-4">
            {data.plans.map((p) => (
              <div key={p._id} className="card-warm rounded-2xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-lg text-stone-900">{p.name}</span>
                      <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-stone-100 text-stone-600">{p.code}</span>
                    </div>
                    <p className="text-xs text-stone-500 mt-0.5">{p.description}</p>
                  </div>
                  <label className="text-right shrink-0">
                    <div className="text-[10px] text-stone-500 font-semibold">₹ / month</div>
                    <input
                      type="number"
                      min={0}
                      defaultValue={p.priceMonthly}
                      onBlur={(e) => updatePlan(p._id, { priceMonthly: Number(e.target.value) || 0 })}
                      className="w-20 px-2 py-1 rounded-lg border border-stone-300 bg-[#FAF7F2] font-extrabold text-sm text-[#C2410C] text-right"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="flex items-center justify-between bg-[#FAF7F2] px-3 py-2 rounded-xl border border-stone-200/70">
                    <span className="text-stone-600">{t(lang, 'Max Staff', 'अधिकतम स्टाफ')}</span>
                    <input
                      type="number"
                      min={1}
                      defaultValue={p.maxKarigars}
                      onBlur={(e) => updatePlan(p._id, { maxKarigars: Number(e.target.value) || 1 })}
                      className="w-12 text-right font-bold bg-transparent"
                    />
                  </label>
                  <label className="flex items-center justify-between bg-[#FAF7F2] px-3 py-2 rounded-xl border border-stone-200/70">
                    <span className="text-stone-600">{t(lang, 'Trial Days', 'ट्रायल दिन')}</span>
                    <input
                      type="number"
                      min={0}
                      defaultValue={p.trialDays}
                      onBlur={(e) => updatePlan(p._id, { trialDays: Number(e.target.value) || 0 })}
                      className="w-12 text-right font-bold bg-transparent"
                    />
                  </label>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                    {t(lang, 'Included Feature Access', 'प्लान में शामिल एक्सेस')}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {FEATURE_LIST.map((f) => {
                      const on = Boolean(p.features?.[f.key]);
                      return (
                        <button
                          key={f.key}
                          onClick={() => togglePlanFeature(p, f.key)}
                          className={`px-2.5 py-2 rounded-xl border text-left text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition ${
                            on ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-white border-stone-200 text-stone-400'
                          }`}
                        >
                          <span className="truncate">{t(lang, f.en, f.hi)}</span>
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${on ? 'bg-emerald-500' : 'bg-stone-300'}`} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== REGISTERED SALONS DIRECTORY ==================== */}
      {tab === 'salons' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-extrabold text-base text-stone-900">
                {t(lang, 'Registered Salons & Medicals', 'रजिस्टर्ड सैलून और मेडिकल')}
              </h2>
              <div className="flex bg-stone-200/70 p-0.5 rounded-xl text-[11px] font-bold">
                <button onClick={() => setTypeFilter('all')} className={`px-2.5 py-1 rounded-lg cursor-pointer ${typeFilter === 'all' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'}`}>All ({data.salons.length})</button>
                <button onClick={() => setTypeFilter('salon')} className={`px-2.5 py-1 rounded-lg cursor-pointer ${typeFilter === 'salon' ? 'bg-[#C2410C] text-white shadow-sm' : 'text-stone-600'}`}>Salons ({data.kpis.salonCount ?? data.salons.filter((s) => s.businessType !== 'medical').length})</button>
                <button onClick={() => setTypeFilter('medical')} className={`px-2.5 py-1 rounded-lg cursor-pointer ${typeFilter === 'medical' ? 'bg-teal-700 text-white shadow-sm' : 'text-stone-600'}`}>Medical ({data.kpis.medicalCount ?? data.salons.filter((s) => s.businessType === 'medical').length})</button>
              </div>
            </div>
            <button
              onClick={() => setShowAddSalon(!showAddSalon)}
              className="px-4 py-2 rounded-xl bg-[#C2410C] hover:bg-[#EA580C] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {t(lang, 'Add Salon / Medical', 'सैलून / मेडिकल जोड़ें')}
            </button>
          </div>

          {showAddSalon && (
            <form onSubmit={handleCreateSalon} className="card-warm rounded-2xl p-5 space-y-3 border-2 border-[#C2410C]/40">
              <div className="font-bold text-sm text-stone-900">
                {newSalon.businessType === 'medical'
                  ? t(lang, 'Onboard New Hospital / Medical (Auto-Approved)', 'नया अस्पताल / मेडिकल जोड़ें')
                  : t(lang, 'Onboard New Salon (Auto-Approved)', 'नया सैलून जोड़ें')}
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <select
                  value={newSalon.businessType}
                  onChange={(e) => setNewSalon({ ...newSalon, businessType: e.target.value as BusinessType })}
                  className="px-3 py-2 rounded-xl border-2 border-stone-300 bg-white text-sm font-bold"
                >
                  <option value="salon">Salon</option>
                  <option value="medical">Medical / Hospital</option>
                </select>
                <input required value={newSalon.salonName} onChange={(e) => setNewSalon({ ...newSalon, salonName: e.target.value })} placeholder={newSalon.businessType === 'medical' ? 'Hospital / Medical Name' : 'Salon Name'} className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                <input required value={newSalon.ownerName} onChange={(e) => setNewSalon({ ...newSalon, ownerName: e.target.value })} placeholder={t(lang, 'Owner Full Name', 'मालिक का नाम')} className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                <input required type="email" value={newSalon.ownerEmail} onChange={(e) => setNewSalon({ ...newSalon, ownerEmail: e.target.value })} placeholder={t(lang, 'Owner Email (Login)', 'मालिक का ईमेल')} className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                <input required value={newSalon.phone} onChange={(e) => setNewSalon({ ...newSalon, phone: e.target.value })} placeholder={t(lang, 'Phone Number', 'मोबाइल नंबर')} className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                <input required type="password" value={newSalon.password} onChange={(e) => setNewSalon({ ...newSalon, password: e.target.value })} placeholder={t(lang, 'Owner Password', 'पासवर्ड')} className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                <input value={newSalon.city} onChange={(e) => setNewSalon({ ...newSalon, city: e.target.value })} placeholder={t(lang, 'City / Town', 'शहर / कस्बा')} className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                <input value={newSalon.address} onChange={(e) => setNewSalon({ ...newSalon, address: e.target.value })} placeholder={t(lang, 'Address', 'पता')} className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                <select value={newSalon.planId || data.plans[0]?._id || ''} onChange={(e) => setNewSalon({ ...newSalon, planId: e.target.value })} className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm font-semibold">
                  {data.plans.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name} ({p.priceMonthly === 0 ? 'Free' : `₹${p.priceMonthly}/mo`}{p.trialDays > 0 ? ` • ${p.trialDays} days` : ''})
                    </option>
                  ))}
                </select>
                <input type="number" min={0} value={newSalon.customPriceMonthly} onChange={(e) => setNewSalon({ ...newSalon, customPriceMonthly: e.target.value })} placeholder={t(lang, 'Custom Price ₹/mo (optional)', 'कस्टम प्राइस ₹ (वैकल्पिक)')} className="px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddSalon(false)} className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer">
                  {t(lang, 'Cancel', 'बंद करें')}
                </button>
                <button type="submit" className={`px-5 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${newSalon.businessType === 'medical' ? 'bg-teal-700' : 'bg-[#C2410C]'}`}>
                  {newSalon.businessType === 'medical' ? t(lang, 'Create Medical / Hospital', 'मेडिकल जोड़ें') : t(lang, 'Create Salon', 'सैलून जोड़ें')}
                </button>
              </div>
            </form>
          )}

          <div className="card-warm rounded-2xl p-4 sm:p-5 overflow-x-auto space-y-3">
          {filteredSalons.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <Store className="w-10 h-10 text-stone-300 mx-auto" />
              <div className="font-bold text-stone-700">{t(lang, 'No salons added yet', 'अभी कोई सैलून नहीं जोड़ा गया है')}</div>
              <p className="text-xs text-stone-500 max-w-md mx-auto">
                {t(
                  lang,
                  'Click "Add Salon" above to onboard your first salon, or owners can sign up directly from the Salon Owner login screen.',
                  'अपना पहला सैलून जोड़ने के लिए ऊपर "नया सैलून जोड़ें" पर क्लिक करें।'
                )}
              </p>
              <button
                onClick={() => setShowAddSalon(true)}
                className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> {t(lang, 'Add First Salon', 'पहला सैलून जोड़ें')}
              </button>
            </div>
          ) : (
            <table className="w-full text-xs sm:text-sm min-w-[900px]">
              <thead>
                <tr className="border-b border-stone-200 text-left text-[11px] uppercase tracking-wider text-stone-500">
                  <th className="py-2.5 pr-3">Salon / Medical</th>
                  <th className="py-2.5 px-3">Plan</th>
                  <th className="py-2.5 px-3">Monthly ₹</th>
                  <th className="py-2.5 px-3">Renewal</th>
                  <th className="py-2.5 px-3">Staff / Services / Done</th>
                  <th className="py-2.5 px-3">Payment</th>
                  <th className="py-2.5 pl-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredSalons.map((s) => (
                  <React.Fragment key={s._id}>
                    <tr className="hover:bg-stone-50">
                      <td className="py-3 pr-3">
                        <div className="font-bold text-stone-900 flex flex-wrap items-center gap-1.5">
                          <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase ${s.businessType === 'medical' ? 'bg-teal-100 text-teal-800' : 'bg-orange-100 text-[#C2410C]'}`}>
                            {s.businessType === 'medical' ? 'MEDICAL' : 'SALON'}
                          </span>
                          <span>{s.name}</span>
                          {s.approvalStatus === 'pending' ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">PENDING</span>
                          ) : !s.active ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold">PAUSED</span>
                          ) : null}
                        </div>
                        <div className="text-[11px] text-stone-500">{s.ownerName} • {s.phone} • {s.city}</div>
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={s.planId?._id || ''}
                          onChange={(e) => updateSalon(s._id, { planId: e.target.value, customPriceMonthly: null, featureOverrides: {} })}
                          className="px-2 py-1 rounded-lg bg-stone-100 text-xs font-bold border border-stone-200"
                        >
                          {data.plans.map((p) => (
                            <option key={p._id} value={p._id}>{p.name} (₹{p.priceMonthly}/mo)</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="number"
                          min={0}
                          defaultValue={s.effectivePriceMonthly}
                          onBlur={(e) => updateSalon(s._id, { customPriceMonthly: Number(e.target.value) })}
                          className="w-20 px-2 py-1 rounded-lg border border-stone-300 bg-[#FAF7F2] text-xs font-extrabold text-[#C2410C]"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-xs font-semibold text-stone-800 whitespace-nowrap">
                          {s.renewalDate ? s.renewalDate.slice(0, 10) : '—'}
                        </div>
                        {s.approvalStatus === 'approved' && (
                          <button
                            onClick={() => updateSalon(s._id, { renewOneMonth: true })}
                            className="mt-0.5 px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-800 text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                            title="Add 1 calendar month & mark Paid"
                          >
                            <RefreshCw className="w-2.5 h-2.5" /> +1 Mo
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-stone-700">
                        {s.stats.karigarCount} staff • {s.stats.serviceCount} services • {s.stats.completedCount} done
                      </td>
                      <td className="py-3 px-3">
                        {s.approvalStatus === 'pending' ? (
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 whitespace-nowrap">
                            Due (Pending)
                          </span>
                        ) : (
                          <button
                            onClick={() => updateSalon(s._id, { paymentDue: !s.paymentDue })}
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer whitespace-nowrap ${
                              s.paymentDue ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {s.paymentDue ? 'Due' : 'Paid ✓'}
                          </button>
                        )}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => openEditSalon(s)}
                            className="p-1.5 rounded-lg text-stone-700 hover:bg-stone-200 cursor-pointer"
                            title={t(lang, 'Edit salon details', 'सैलून जानकारी बदलें')}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setExpandedSalonId(expandedSalonId === s._id ? null : s._id)}
                            className="px-2.5 py-1 rounded-lg bg-orange-50 text-[#C2410C] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <SlidersHorizontal className="w-3 h-3" /> Access
                          </button>
                          <button
                            onClick={() => updateSalon(s._id, { active: !s.active })}
                            className={`p-1.5 rounded-lg cursor-pointer ${s.active ? 'text-amber-600 hover:bg-amber-50' : 'text-emerald-600 hover:bg-emerald-50'}`}
                            title={s.active ? t(lang, 'Pause salon', 'सैलून रोकें') : t(lang, 'Activate salon', 'चालू करें')}
                          >
                            {s.active ? <PauseCircle className="w-4 h-4" /> : <PlayCircle className="w-4 h-4" />}
                          </button>
                          <button
                            onClick={() => handleDeleteSalon(s)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title={t(lang, 'Delete salon permanently', 'सैलून डिलीट करें')}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {expandedSalonId === s._id && (
                      <tr className="bg-[#FAF7F2]">
                        <td colSpan={7} className="p-4">
                          <div className="text-xs font-bold text-stone-800 mb-2">
                            {t(lang, `Custom Feature Overrides for ${s.name}`, `${s.name} के लिए कस्टम एक्सेस`)}
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            {FEATURE_LIST.map((f) => {
                              const on = Boolean(s.effectiveFeatures[f.key]);
                              return (
                                <button
                                  key={f.key}
                                  onClick={() => toggleSalonOverride(s, f.key)}
                                  className={`p-2 rounded-xl border text-left text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer ${
                                    on ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-white border-stone-200 text-stone-400'
                                  }`}
                                >
                                  <span className="truncate">{t(lang, f.en, f.hi)}</span>
                                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${on ? 'bg-emerald-500' : 'bg-stone-300'}`} />
                                </button>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          )}
          </div>
        </div>
      )}

      {/* Edit Salon Details Modal */}
      {editingSalon && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSaveEditSalon} className="bg-white rounded-3xl p-6 max-w-lg w-full space-y-4 shadow-2xl">
            <div className="font-extrabold text-lg text-stone-900">
              {t(lang, 'Edit Salon / Medical Details', 'जानकारी अपडेट करें')}
            </div>
            <div className="grid sm:grid-cols-2 gap-3 text-sm">
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-[11px] font-bold text-stone-500">Business Type</span>
                <select
                  value={editSalonForm.businessType}
                  onChange={(e) => setEditSalonForm({ ...editSalonForm, businessType: e.target.value as BusinessType })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] font-bold"
                >
                  <option value="salon">Salon</option>
                  <option value="medical">Medical / Hospital</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-stone-500">{editSalonForm.businessType === 'medical' ? 'Hospital / Medical Name' : 'Salon Name'}</span>
                <input required value={editSalonForm.name} onChange={(e) => setEditSalonForm({ ...editSalonForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2]" />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-stone-500">Owner Name</span>
                <input required value={editSalonForm.ownerName} onChange={(e) => setEditSalonForm({ ...editSalonForm, ownerName: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2]" />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-stone-500">Owner Email</span>
                <input required type="email" value={editSalonForm.ownerEmail} onChange={(e) => setEditSalonForm({ ...editSalonForm, ownerEmail: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2]" />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-stone-500">Phone</span>
                <input required value={editSalonForm.phone} onChange={(e) => setEditSalonForm({ ...editSalonForm, phone: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2]" />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-stone-500">City</span>
                <input value={editSalonForm.city} onChange={(e) => setEditSalonForm({ ...editSalonForm, city: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2]" />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-stone-500">Renewal Date</span>
                <input type="date" value={editSalonForm.renewalDate} onChange={(e) => setEditSalonForm({ ...editSalonForm, renewalDate: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2]" />
              </label>
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-[11px] font-bold text-stone-500">Address</span>
                <input value={editSalonForm.address} onChange={(e) => setEditSalonForm({ ...editSalonForm, address: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2]" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setEditingSalon(null)} className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer">
                {t(lang, 'Cancel', 'बंद करें')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-[#C2410C] text-white text-xs font-bold cursor-pointer">
                {t(lang, 'Save Changes', 'सेव करें')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
