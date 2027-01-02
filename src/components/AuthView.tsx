import React, { useEffect, useState } from 'react';
import {
  Scissors,
  Stethoscope,
  User,
  Wrench,
  Store,
  Hospital,
  ShieldCheck,
  MapPin,
  Loader2,
  Eye,
  EyeOff,
  Languages,
  CheckCircle2,
  QrCode,
  Star,
  Search,
  Clock,
  ArrowRight,
  Phone,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';
import { api, setToken } from '../api';
import { AuthUser, BusinessType, Lang, Plan, PortalMode, UserRole, getVerticalCopy, t } from '../types';
import { buildWhatsAppLink, captureCurrentPosition, formatMoney } from '../utils';

interface PublicSalon {
  _id: string;
  slug: string;
  businessType?: BusinessType;
  name: string;
  city: string;
  address?: string;
  phone?: string;
  openTime?: string;
  closeTime?: string;
  shopStatus: string;
  liveCrowd: number;
  salonRatingAvg?: number;
  salonRatingCount?: number;
}

interface Props {
  lang: Lang;
  setLang: (l: Lang) => void;
  portalMode: PortalMode;
  onSwitchRole: () => void;
  initialRole?: UserRole;
  initialSalonSlug?: string | null;
  isQrScan?: boolean;
  initialError?: string;
  onAuthenticated: (user: AuthUser) => void;
  onOpenSalonUrl: (slug: string) => void;
}

export const AuthView: React.FC<Props> = ({
  lang,
  setLang,
  portalMode,
  onSwitchRole,
  initialRole = 'customer',
  initialSalonSlug,
  isQrScan = false,
  initialError = '',
  onAuthenticated,
  onOpenSalonUrl,
}) => {
  const isMedical = portalMode === 'medical';
  const isSuperAdminPortal = portalMode === 'super_admin';
  const copy = getVerticalCopy(isMedical ? 'medical' : 'salon');

  const safeInitialRole: UserRole =
    isSuperAdminPortal
      ? initialRole
      : initialRole === 'super_admin'
      ? 'customer'
      : initialRole;

  const [role, setRole] = useState<UserRole>(safeInitialRole);
  const [mode, setMode] = useState<'login' | 'signup' | 'guest'>(
    initialSalonSlug && isQrScan && safeInitialRole === 'customer' ? 'signup' : 'login'
  );
  const [salons, setSalons] = useState<PublicSalon[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(initialError);
  const [pendingMsg, setPendingMsg] = useState('');
  const [showPass, setShowPass] = useState(false);

  useEffect(() => {
    if (initialError) setError(initialError);
  }, [initialError]);

  // Login inputs
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // Customer / Patient signup or guest (ONLY on QR URL!)
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [existingCustomerName, setExistingCustomerName] = useState('');

  // Staff / Doctor PIN login
  const [kSalonId, setKSalonId] = useState('');
  const [kPhone, setKPhone] = useState('');
  const [kPin, setKPin] = useState('');

  // Owner (Salon / Hospital-Medical) registration request
  const [salonName, setSalonName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerCity, setOwnerCity] = useState('');
  const [ownerAddress, setOwnerAddress] = useState('');
  const [selectedPlan, setSelectedPlan] = useState('demo');
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);

  useEffect(() => {
    const query = isSuperAdminPortal ? '' : `?type=${isMedical ? 'medical' : 'salon'}`;
    api<{ salons: PublicSalon[] }>(`/api/salons${query}`)
      .then((d) => {
        const list = d.salons || [];
        setSalons(list);
        if (initialSalonSlug) {
          const found = list.find((s) => s.slug === initialSalonSlug);
          if (found) setKSalonId(found._id);
        } else if (list[0]) {
          setKSalonId(list[0]._id);
        } else {
          setKSalonId('');
        }
      })
      .catch(() => {});
    api<{ plans: Plan[] }>('/api/plans')
      .then((d) => {
        setPlans(d.plans || []);
        if (d.plans[0]) setSelectedPlan(d.plans[0].code);
      })
      .catch(() => {});
  }, [initialSalonSlug, isMedical, isSuperAdminPortal]);

  useEffect(() => {
    if (!initialSalonSlug || !isQrScan) setMode('login');
  }, [initialSalonSlug, isQrScan]);

  // Smart check: on QR URL, if mobile already exists, prompt to Login!
  useEffect(() => {
    if (!initialSalonSlug || cPhone.trim().length < 10) {
      setExistingCustomerName('');
      return;
    }
    api<{ exists: boolean; name: string }>(`/api/auth/customer-check?phone=${encodeURIComponent(cPhone.trim())}`)
      .then((d) => setExistingCustomerName(d.exists ? d.name : ''))
      .catch(() => {});
  }, [cPhone, initialSalonSlug]);

  const currentSalon = initialSalonSlug ? salons.find((s) => s.slug === initialSalonSlug) : null;
  const filteredSalons = salons.filter((s) =>
    `${s.name} ${s.city}`.toLowerCase().includes(search.toLowerCase())
  );

  const handleCaptureGps = async () => {
    setGpsBusy(true);
    setError('');
    try {
      const pos = await captureCurrentPosition();
      setGps(pos);
      // Free OpenStreetMap Nominatim reverse geocoding (no API key, free forever)
      try {
        const resp = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${pos.lat}&lon=${pos.lng}&addressdetails=1`,
          { headers: { Accept: 'application/json' } }
        );
        if (resp.ok) {
          const geo = (await resp.json()) as {
            display_name?: string;
            address?: {
              city?: string;
              town?: string;
              village?: string;
              suburb?: string;
              county?: string;
              state_district?: string;
              road?: string;
              neighbourhood?: string;
            };
          };
          const detectedCity =
            geo.address?.city ||
            geo.address?.town ||
            geo.address?.village ||
            geo.address?.state_district ||
            geo.address?.county ||
            '';
          if (geo.display_name) {
            setOwnerAddress(geo.display_name);
          } else if (geo.address?.road) {
            setOwnerAddress([geo.address.road, geo.address.suburb, detectedCity].filter(Boolean).join(', '));
          }
          if (detectedCity) {
            setOwnerCity(detectedCity);
          }
        }
      } catch {
        // GPS coordinates are still saved; user can type address manually
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGpsBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setPendingMsg('');
    setLoading(true);
    try {
      if (role === 'customer' && mode === 'guest' && initialSalonSlug) {
        const res = await api<{ token: string; user: AuthUser }>('/api/auth/guest-customer', {
          method: 'POST',
          body: JSON.stringify({ name: cName, phone: cPhone, salonSlug: initialSalonSlug }),
        });
        setToken(res.token);
        onAuthenticated(res.user);
      } else if (role === 'customer' && mode === 'signup' && initialSalonSlug) {
        const res = await api<{ token: string; user: AuthUser }>('/api/auth/register-customer', {
          method: 'POST',
          body: JSON.stringify({ name: cName, phone: cPhone, email: cEmail || undefined, password, salonSlug: initialSalonSlug }),
        });
        setToken(res.token);
        onAuthenticated(res.user);
      } else if (role === 'karigar') {
        const res = await api<{ token: string; user: AuthUser }>('/api/auth/login-karigar', {
          method: 'POST',
          body: JSON.stringify({ salonId: kSalonId, phone: kPhone, pin: kPin }),
        });
        setToken(res.token);
        onAuthenticated(res.user);
      } else if (role === 'owner' && mode === 'signup') {
        if (!ownerEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail.trim())) {
          setError('Please enter a valid mandatory owner email address.');
          setLoading(false);
          return;
        }
        if (ownerPhone.replace(/\D/g, '').length < 10) {
          setError('Please enter a valid mandatory 10-digit mobile number.');
          setLoading(false);
          return;
        }
        if (!gps) {
          setError(`Please capture your ${copy.org.toLowerCase()}’s live GPS location before submitting the approval request.`);
          setLoading(false);
          return;
        }
        const res = await api<{ pending: boolean; message: string }>('/api/auth/register-owner', {
          method: 'POST',
          body: JSON.stringify({
            businessType: isMedical ? 'medical' : 'salon',
            salonName,
            ownerName,
            email: ownerEmail.trim(),
            phone: ownerPhone.trim(),
            password,
            city: ownerCity,
            address: ownerAddress,
            planCode: selectedPlan,
            lat: gps.lat,
            lng: gps.lng,
          }),
        });
        setPendingMsg(res.message);
        setSalonName('');
        setOwnerName('');
        setOwnerEmail('');
        setOwnerPhone('');
        setOwnerCity('');
        setOwnerAddress('');
        setPassword('');
        setGps(null);
      } else {
        const res = await api<{ token: string; user: AuthUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            identifier,
            password,
            role,
            salonSlug: initialSalonSlug || undefined,
            businessType: isSuperAdminPortal ? undefined : isMedical ? 'medical' : 'salon',
          }),
        });
        setToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const roles: { id: UserRole; en: string; hi: string; icon: React.ReactNode }[] = isSuperAdminPortal
    ? [
        { id: 'customer', en: 'Customer', hi: 'ग्राहक', icon: <User className="w-4 h-4" /> },
        { id: 'karigar', en: 'Staff', hi: 'स्टाफ', icon: <Wrench className="w-4 h-4" /> },
        { id: 'owner', en: 'Owner', hi: 'मालिक', icon: <Store className="w-4 h-4" /> },
        { id: 'super_admin', en: 'Super Admin', hi: 'सुपर एडमिन', icon: <ShieldCheck className="w-4 h-4" /> },
      ]
    : [
        { id: 'customer', en: copy.customerRole, hi: copy.customerRoleHi, icon: <User className="w-4 h-4" /> },
        {
          id: 'karigar',
          en: copy.staffRole,
          hi: copy.staffRoleHi,
          icon: isMedical ? <Stethoscope className="w-4 h-4" /> : <Wrench className="w-4 h-4" />,
        },
        {
          id: 'owner',
          en: copy.ownerRole,
          hi: copy.ownerRoleHi,
          icon: isMedical ? <Hospital className="w-4 h-4" /> : <Store className="w-4 h-4" />,
        },
      ];

  const primaryBtnClass = isMedical
    ? 'bg-teal-700 hover:bg-teal-600'
    : 'bg-[#C2410C] hover:bg-[#EA580C]';

  const brandIcon = isMedical ? (
    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-700 to-teal-900 flex items-center justify-center text-white shadow-sm">
      <Stethoscope className="w-5 h-5" />
    </div>
  ) : (
    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#C2410C] to-[#9A3412] flex items-center justify-center text-white shadow-sm">
      <Scissors className="w-5 h-5" />
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAF7F2] flex flex-col">
      <header className="max-w-6xl w-full mx-auto px-4 py-4 flex items-center justify-between gap-2">
        <button
          onClick={() => onOpenSalonUrl('')}
          className="flex items-center gap-2.5 cursor-pointer text-left"
        >
          {brandIcon}
          <div>
            <div className="font-extrabold text-lg leading-none text-stone-900">
              {currentSalon ? currentSalon.name : isMedical ? 'Baari-Baari Medical' : 'Baari-Baari'}
            </div>
            <div className="text-[11px] text-stone-500">
              {currentSalon
                ? `${currentSalon.city} • ${isMedical ? 'Live Hospital / Medical Queue' : 'Live Salon Queue'}`
                : isMedical
                ? t(lang, 'Live Hospital & Medical Queue', 'लाइव अस्पताल और मेडिकल टोकन लाइन')
                : t(lang, 'Live Queue & Token Booking', 'लाइव क्यू और टोकन बुकिंग')}
            </div>
          </div>
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSwitchRole}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-stone-200 text-xs font-bold text-stone-700 hover:border-stone-500 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t(lang, 'Switch Role', 'रोल बदलें')}</span>
          </button>
          <button
            onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-stone-200 text-xs font-bold text-stone-800 hover:border-stone-400 cursor-pointer"
          >
            <Languages className={`w-3.5 h-3.5 ${isMedical ? 'text-teal-700' : 'text-[#C2410C]'}`} />
            {lang === 'en' ? 'हिंदी' : 'English'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 pb-12 space-y-10">
        <div className="grid lg:grid-cols-12 gap-8 items-start">
          {/* Left Hero / Branded Card */}
          <div className="lg:col-span-5 space-y-5">
            {currentSalon ? (
              <div className="card-hero rounded-3xl p-6 sm:p-8 space-y-4">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold uppercase">
                  <QrCode className="w-3.5 h-3.5" /> {isQrScan ? 'QR Check-In' : `Official ${copy.orgShort} Login`}
                </span>
                <h1 className="text-3xl font-extrabold">{currentSalon.name}</h1>
                <div className="text-sm text-stone-300 flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className={`w-4 h-4 ${isMedical ? 'text-teal-400' : 'text-orange-400'}`} />
                    {currentSalon.address || currentSalon.city}
                  </span>
                </div>
                <div className="flex items-center gap-3 pt-1">
                  <div className="bg-white/10 rounded-xl px-5 py-3">
                    <div className="text-[11px] text-stone-300">Live Crowd Right Now</div>
                    <div className="text-2xl font-extrabold text-emerald-300 flex items-center gap-1.5 mt-0.5">
                      <Clock className="w-5 h-5" /> {currentSalon.liveCrowd} waiting
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="card-hero rounded-3xl p-6 sm:p-8 space-y-4">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-xs font-bold ${
                    isMedical ? 'text-teal-300' : 'text-orange-300'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  {isMedical
                    ? t(lang, 'Smart Hospital & Medical Queue Platform', 'स्मार्ट अस्पताल व मेडिकल क्यू प्लेटफ़ॉर्म')
                    : t(lang, 'Smart Salon Queue & Booking Platform', 'स्मार्ट सैलून क्यू और बुकिंग प्लेटफ़ॉर्म')}
                </span>
                <h1 className="text-3xl font-extrabold leading-tight">
                  {t(lang, 'Zero waiting lines. Arrive right on your turn.', 'लाइन में इंतज़ार नहीं। अपनी बारी पर पहुँचें।')}
                </h1>
                <p className="text-sm text-stone-300 leading-relaxed">
                  {isMedical
                    ? t(
                        lang,
                        'Patients check hospital timings & ratings, get live token tracking with Hindi/English voice alerts, GPS distance check, and smooth cabin flow.',
                        'मरीज़ अस्पताल व मेडिकल की रेटिंग देखें, हिंदी व अंग्रेज़ी वॉइस अलार्म के साथ अपनी बारी पर केबिन पहुँचें।'
                      )
                    : t(
                        lang,
                        'Check live crowd & public ratings, track your queue with bilingual Hindi/English voice alarms, GPS distance check, and transparent booking.',
                        'घर से भीड़ और रेटिंग देखें, हिंदी व अंग्रेज़ी वॉइस अलार्म के साथ अपनी बारी पर पहुँचें।'
                      )}
                </p>
              </div>
            )}

            {/* Plans Preview on Main Site */}
            {!currentSalon && plans.length > 0 && (
              <div className="card-warm rounded-2xl p-4 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-stone-500">
                  {isMedical
                    ? t(lang, 'For Hospitals & Medicals — Subscription Plans', 'अस्पताल व मेडिकल के लिए प्लान')
                    : t(lang, 'For Salon Owners — Subscription Plans', 'सैलून मालिकों के लिए प्लान')}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {plans.map((p) => (
                    <div key={p._id} className="p-2.5 rounded-xl bg-[#FAF7F2] border border-stone-200/70">
                      <div className="font-bold text-xs text-stone-900">{p.name}</div>
                      <div className={`text-sm font-extrabold ${isMedical ? 'text-teal-700' : 'text-[#C2410C]'}`}>
                        {p.priceMonthly === 0 ? 'Free Trial' : `${formatMoney(p.priceMonthly)}/mo`}
                      </div>
                      <div className="text-[10px] text-stone-500">
                        Up to {p.maxKarigars} staff
                        {p.trialDays > 0 ? <span className="font-bold text-stone-700"> • {p.trialDays} days</span> : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Auth Card */}
          <div className="lg:col-span-7">
            <div className="card-warm rounded-3xl p-5 sm:p-8 space-y-5 shadow-lg">
              <div className={`grid gap-2 ${isSuperAdminPortal ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
                {roles.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setRole(r.id);
                      setMode(r.id === 'customer' && initialSalonSlug && isQrScan ? 'signup' : 'login');
                      setError('');
                      setPendingMsg('');
                    }}
                    className={`py-2.5 px-2 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition cursor-pointer ${
                      role === r.id ? 'bg-stone-900 text-white border-stone-900' : 'bg-[#FAF7F2] text-stone-600 border-stone-200'
                    }`}
                  >
                    {r.icon}
                    <span>{t(lang, r.en, r.hi)}</span>
                  </button>
                ))}
              </div>

              {/* Customer/Patient Tabs: ONLY actual QR Scan (?src=qr) shows Signup/Guest; Main site & Invite URL = LOGIN ONLY! */}
              {role === 'customer' && initialSalonSlug && isQrScan && (
                <div className="flex bg-stone-100 p-1 rounded-xl text-xs font-bold">
                  <button type="button" onClick={() => { setMode('login'); setError(''); }} className={`flex-1 py-2 rounded-lg cursor-pointer ${mode === 'login' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500'}`}>Login</button>
                  <button type="button" onClick={() => { setMode('signup'); setError(''); }} className={`flex-1 py-2 rounded-lg cursor-pointer ${mode === 'signup' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500'}`}>Sign Up (QR)</button>
                  <button type="button" onClick={() => { setMode('guest'); setError(''); }} className={`flex-1 py-2 rounded-lg cursor-pointer ${mode === 'guest' ? `${isMedical ? 'bg-teal-700' : 'bg-[#C2410C]'} text-white shadow-sm` : 'text-stone-500'}`}>Quick Guest</button>
                </div>
              )}

              {role === 'customer' && !(initialSalonSlug && isQrScan) && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                  <b>{isMedical ? t(lang, 'Patient Login Only:', 'मरीज़ के लिए केवल लॉगिन:') : t(lang, 'Customer Login Only:', 'ग्राहक के लिए केवल लॉगिन:')}</b>{' '}
                  {isMedical
                    ? t(
                        lang,
                        'New patients can register by scanning the hospital/medical QR code or calling/messaging the desk to create their account.',
                        'नया अकाउंट सिर्फ अस्पताल/मेडिकल के QR कोड को स्कैन करके या कॉल/मैसेज करके बनवा सकते हैं।'
                      )
                    : t(
                        lang,
                        'New customers can register by scanning the salon’s QR code or calling/messaging the salon owner to create their account.',
                        'नया अकाउंट सिर्फ सैलून के QR कोड को स्कैन करके या सैलून मालिक को कॉल/मैसेज करके बनवा सकते हैं।'
                      )}
                </div>
              )}

              {role === 'owner' && (
                <div className="flex bg-stone-100 p-1 rounded-xl text-xs font-bold">
                  <button type="button" onClick={() => { setMode('login'); setError(''); setPendingMsg(''); }} className={`flex-1 py-2 rounded-lg cursor-pointer ${mode === 'login' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500'}`}>
                    {isMedical ? 'Medical Login' : 'Owner Login'}
                  </button>
                  <button type="button" onClick={() => { setMode('signup'); setError(''); setPendingMsg(''); }} className={`flex-1 py-2 rounded-lg cursor-pointer ${mode === 'signup' ? `${isMedical ? 'bg-teal-700' : 'bg-[#C2410C]'} text-white shadow-sm` : 'text-stone-500'}`}>
                    {isMedical ? 'Register Hospital / Medical' : 'Request Salon Registration'}
                  </button>
                </div>
              )}

              {pendingMsg && (
                <div className="rounded-2xl bg-emerald-50 border border-emerald-300 p-4 text-xs text-emerald-900 flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div>
                    <div className="font-extrabold text-sm">Request Sent to Super Admin!</div>
                    <p className="mt-1">{pendingMsg}</p>
                  </div>
                </div>
              )}

              {error && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-800">{error}</div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5">
                {role === 'customer' && mode === 'guest' && initialSalonSlug && (
                  <>
                    <input required value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Full Name" className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                    <input required pattern="[0-9]{10,}" title="Enter valid 10-digit mobile number" value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="10-digit Mobile Number (for Call/WhatsApp)" className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                  </>
                )}

                {role === 'customer' && mode === 'signup' && initialSalonSlug && (
                  <>
                    <input required value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Full Name" className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                    <div className="grid sm:grid-cols-2 gap-3">
                      <input required pattern="[0-9]{10,}" title="Enter valid 10-digit mobile number" value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="10-digit Mobile (Call/WhatsApp)" className="px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                      <input type="email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} placeholder="Email (optional)" className="px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                    </div>
                    {existingCustomerName && (
                      <div className="text-[11px] bg-sky-50 border border-sky-200 text-sky-900 rounded-xl px-3 py-2">
                        Account already exists for <b>{existingCustomerName}</b> — enter your password to join, or switch to Login!
                      </div>
                    )}
                    <div className="relative">
                      <input required type={showPass ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm pr-10" />
                      <button type="button" onClick={() => setShowPass(!showPass)} className="absolute right-3 top-2.5 text-stone-400 cursor-pointer">{showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
                    </div>
                  </>
                )}

                {role === 'karigar' && (
                  <>
                    <select required value={kSalonId} onChange={(e) => setKSalonId(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm">
                      <option value="">{isMedical ? 'Select Hospital / Medical' : 'Select Your Salon'}</option>
                      {salons.map((s) => <option key={s._id} value={s._id}>{s.name} ({s.city})</option>)}
                    </select>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <input required value={kPhone} onChange={(e) => setKPhone(e.target.value)} placeholder="Registered Mobile" className="px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                      <input required type="password" value={kPin} onChange={(e) => setKPin(e.target.value)} placeholder="4-digit PIN" className="px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                    </div>
                  </>
                )}

                {role === 'owner' && mode === 'signup' && (
                  <>
                    <p className="text-xs text-stone-500">
                      Submit a request — Super Admin will call or send your payment link/QR, then email you once approved!
                    </p>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <input required value={salonName} onChange={(e) => setSalonName(e.target.value)} placeholder={isMedical ? 'Hospital / Medical Name *' : 'Salon Name *'} className="px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                      <input required value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder={isMedical ? 'Admin / Owner Full Name *' : 'Owner Full Name *'} className="px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                      <input required type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} placeholder="Owner Email (mandatory) *" className="px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                      <input required type="tel" pattern="[0-9]{10,}" title="Enter valid 10-digit phone number" value={ownerPhone} onChange={(e) => setOwnerPhone(e.target.value)} placeholder="Phone Number (10 digits) *" className="px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                      <input required value={ownerCity} onChange={(e) => setOwnerCity(e.target.value)} placeholder="City / Town *" className="px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                      <div className="flex gap-1.5">
                        <input required value={ownerAddress} onChange={(e) => setOwnerAddress(e.target.value)} placeholder={isMedical ? 'Address (manual or GPS) *' : 'Shop Address (manual or GPS) *'} className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                        <button
                          type="button"
                          onClick={handleCaptureGps}
                          disabled={gpsBusy}
                          title="Use current GPS location to auto-fill address"
                          className="shrink-0 px-2.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          {gpsBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MapPin className={`w-3.5 h-3.5 ${isMedical ? 'text-teal-400' : 'text-orange-400'}`} />}
                          <span className="hidden sm:inline">Use GPS</span>
                        </button>
                      </div>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <select value={selectedPlan} onChange={(e) => setSelectedPlan(e.target.value)} className="px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm font-semibold">
                        {plans.map((p) => (
                          <option key={p._id} value={p.code}>
                            {p.name} — {p.priceMonthly === 0 ? 'Free' : `₹${p.priceMonthly}/mo`}
                            {p.trialDays > 0 ? ` (${p.trialDays} days)` : ''}
                          </option>
                        ))}
                      </select>
                      <div className="relative">
                        <input required type={showPass ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Create Password *" className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm pr-10" />
                        <button type="button" onClick={() => setShowPass(!showPass)} className="absolute right-3 top-2.5 text-stone-400 cursor-pointer">{showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleCaptureGps}
                      disabled={gpsBusy}
                      className={`w-full py-2.5 rounded-xl border-2 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition ${
                        gps
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                          : 'bg-amber-50 border-amber-400 text-amber-950 hover:bg-amber-100'
                      }`}
                    >
                      {gpsBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <MapPin className={`w-4 h-4 ${gps ? 'text-emerald-600' : isMedical ? 'text-teal-700' : 'text-[#C2410C]'}`} />}
                      {gpsBusy
                        ? 'Capturing Live GPS & Auto-filling Address...'
                        : gps
                        ? `Live ${copy.orgShort} GPS Captured (${gps.lat.toFixed(4)}, ${gps.lng.toFixed(4)}) ✓`
                        : 'Use Current Location (Mandatory GPS Capture) *'}
                    </button>
                  </>
                )}

                {((role === 'customer' && mode === 'login') || (role === 'owner' && mode === 'login') || role === 'super_admin') && (
                  <>
                    <input required value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder={role === 'super_admin' ? 'Super Admin Email' : 'Email or Mobile Number'} className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
                    <div className="relative">
                      <input required type={showPass ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm pr-10" />
                      <button type="button" onClick={() => setShowPass(!showPass)} className="absolute right-3 top-2.5 text-stone-400 cursor-pointer">{showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
                    </div>
                  </>
                )}

                <button disabled={loading} type="submit" className={`w-full py-3 rounded-xl disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-md ${primaryBtnClass}`}>
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  {role === 'owner' && mode === 'signup'
                    ? 'Submit Approval Request'
                    : role === 'customer' && mode === 'signup'
                    ? `Sign Up & Join ${currentSalon?.name || copy.orgShort}`
                    : role === 'customer' && mode === 'guest'
                    ? 'Continue to Live Queue'
                    : 'Sign In'}
                </button>
              </form>
            </div>
          </div>
        </div>

        {/* PUBLIC DISCOVERY DIRECTORY WITH PUBLIC AVERAGE RATINGS (STRICTLY SEPARATED BY VERTICAL!) */}
        {!currentSalon && (
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <h2 className="text-xl sm:text-2xl font-extrabold text-stone-900">
                  {isMedical
                    ? t(lang, 'Explore Top-Rated Hospitals & Medicals', 'लोकप्रिय अस्पताल और मेडिकल')
                    : isSuperAdminPortal
                    ? t(lang, 'Explore Listed Salons & Medicals', 'सभी रजिस्टर्ड सैलून और मेडिकल')
                    : t(lang, 'Explore Top-Rated Salons', 'लोकप्रिय सैलून और उनकी रेटिंग')}
                </h2>
                <p className="text-xs text-stone-500">
                  {isMedical
                    ? t(lang, 'Call or message a hospital/medical to get your patient login or open its dedicated page.', 'अस्पताल/मेडिकल पर कॉल या मैसेज करके अपना मरीज़ लॉगिन प्राप्त करें।')
                    : t(lang, 'Click any listing to open its dedicated page & login.', 'किसी भी लिस्टिंग पर क्लिक करके लॉगिन खोलें।')}
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={isMedical ? 'Search hospital, medical or city...' : isSuperAdminPortal ? 'Search salon, medical or city...' : 'Search salon or city...'}
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-200 bg-white text-xs"
                />
              </div>
            </div>

            {filteredSalons.length === 0 ? (
              <div className="card-warm rounded-2xl p-10 text-center text-xs text-stone-400">
                {isMedical ? 'No approved hospitals or medicals listed yet.' : isSuperAdminPortal ? 'No approved salons or medicals listed yet.' : 'No approved salons listed yet.'}
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredSalons.map((s) => {
                  const cardIsMed = s.businessType === 'medical';
                  return (
                  <div
                    key={s._id}
                    className={`card-warm rounded-2xl p-5 text-left transition space-y-3 flex flex-col justify-between ${
                      cardIsMed ? 'hover:border-teal-400/60' : 'hover:border-[#C2410C]/40'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-extrabold text-base text-stone-900">
                            {s.name}{' '}
                            {isSuperAdminPortal && (
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase ml-1 ${
                                  cardIsMed ? 'bg-teal-100 text-teal-800' : 'bg-orange-100 text-[#C2410C]'
                                }`}
                              >
                                {cardIsMed ? 'Medical' : 'Salon'}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-stone-500 flex items-center gap-1 mt-0.5">
                            <MapPin className={`w-3 h-3 ${cardIsMed ? 'text-teal-700' : 'text-[#C2410C]'}`} />
                            {s.address ? `${s.address}, ` : ''}{s.city || 'India'}
                          </div>
                          {s.openTime && s.closeTime && (
                            <div className="text-[11px] text-stone-400 mt-0.5">Hours: {s.openTime} – {s.closeTime}</div>
                          )}
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${s.shopStatus === 'open' ? 'bg-emerald-100 text-emerald-800' : s.shopStatus === 'break' ? 'bg-amber-100 text-amber-800' : 'bg-stone-200 text-stone-700'}`}>
                          {s.shopStatus}
                        </span>
                      </div>
                      <div className="inline-flex items-center gap-1 font-bold text-amber-600 text-sm bg-amber-50 px-2.5 py-1 rounded-lg">
                        <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                        {s.salonRatingAvg ? `${s.salonRatingAvg} / 5 (${s.salonRatingCount})` : `New ${cardIsMed ? 'Medical' : 'Salon'}`}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-stone-100 flex flex-wrap items-center gap-2 text-xs">
                      {s.phone && (
                        <>
                          <a href={`tel:${s.phone}`} className="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold inline-flex items-center gap-1">
                            <Phone className="w-3 h-3" /> Call
                          </a>
                          <a href={buildWhatsAppLink(s.phone, `Namaste ${s.name}, mujhe booking/account ke baare me baat karni hai.`)} target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold inline-flex items-center gap-1">
                            <MessageCircle className="w-3 h-3" /> Message
                          </a>
                        </>
                      )}
                      <button
                        onClick={() => onOpenSalonUrl(s.slug)}
                        className={`ml-auto font-bold inline-flex items-center gap-0.5 cursor-pointer ${cardIsMed ? 'text-teal-700' : 'text-[#C2410C]'}`}
                      >
                        Login <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
};
