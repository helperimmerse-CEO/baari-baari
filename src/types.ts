export type Lang = 'en' | 'hi';

export type BusinessType = 'salon' | 'medical';
export type PortalMode = 'salon' | 'medical' | 'super_admin';
export type UserRole = 'super_admin' | 'owner' | 'karigar' | 'customer';

export interface FeatureFlags {
  liveQueue: boolean;
  qrBooking: boolean;
  smartLocationSwap: boolean;
  staffLeave: boolean;
  onlinePayments: boolean;
  cashApproval: boolean;
  privateRatings: boolean;
  whatsappAlerts: boolean;
  commissionTracker: boolean;
}

export interface Plan {
  _id: string;
  code: string;
  name: string;
  description: string;
  priceMonthly: number;
  trialDays: number;
  maxKarigars: number;
  active: boolean;
  features: FeatureFlags;
}

export interface AuthUser {
  _id: string;
  role: UserRole;
  name: string;
  email?: string;
  phone?: string;
  salonId?: string | null;
  businessType?: BusinessType | null;
  karigarId?: string | null;
  isGuest?: boolean;
}

export interface VerticalCopy {
  type: BusinessType;
  org: string;
  orgShort: string;
  orgs: string;
  orgHi: string;
  ownerRole: string;
  ownerRoleHi: string;
  staffRole: string;
  staffRoleHi: string;
  staffSingle: string;
  staffPlural: string;
  customerRole: string;
  customerRoleHi: string;
  customerPlural: string;
  spot: string;
  action: string;
  registerTitle: string;
  accentBg: string;
  accentHover: string;
  accentText: string;
  accentSoft: string;
  accentBorder: string;
}

export function getVerticalCopy(type: BusinessType = 'salon'): VerticalCopy {
  if (type === 'medical') {
    return {
      type: 'medical',
      org: 'Hospital / Medical',
      orgShort: 'Medical',
      orgs: 'Hospitals & Medicals',
      orgHi: 'अस्पताल / मेडिकल',
      ownerRole: 'Hospital / Medical',
      ownerRoleHi: 'अस्पताल / मेडिकल',
      staffRole: 'Doctor / Staff',
      staffRoleHi: 'डॉक्टर / स्टाफ',
      staffSingle: 'Doctor',
      staffPlural: 'Doctors / Staff',
      customerRole: 'Patient',
      customerRoleHi: 'मरीज़',
      customerPlural: 'Patients',
      spot: 'Cabin',
      action: 'Consultation',
      registerTitle: 'Request Hospital / Medical Registration',
      accentBg: 'bg-teal-700',
      accentHover: 'hover:bg-teal-600',
      accentText: 'text-teal-700',
      accentSoft: 'bg-teal-50',
      accentBorder: 'border-teal-300',
    };
  }
  return {
    type: 'salon',
    org: 'Salon',
    orgShort: 'Salon',
    orgs: 'Salons',
    orgHi: 'सैलून',
    ownerRole: 'Salon Owner',
    ownerRoleHi: 'मालिक',
    staffRole: 'Staff (Karigar)',
    staffRoleHi: 'कारीगर',
    staffSingle: 'Stylist',
    staffPlural: 'Employees',
    customerRole: 'Customer',
    customerRoleHi: 'ग्राहक',
    customerPlural: 'Customers',
    spot: 'Chair',
    action: 'Service',
    registerTitle: 'Request Salon Registration',
    accentBg: 'bg-[#C2410C]',
    accentHover: 'hover:bg-[#EA580C]',
    accentText: 'text-[#C2410C]',
    accentSoft: 'bg-orange-50',
    accentBorder: 'border-[#C2410C]',
  };
}

export const FEATURE_LIST: { key: keyof FeatureFlags; en: string; hi: string }[] = [
  { key: 'liveQueue', en: 'Live Queue & Tokens', hi: 'लाइव लाइन व टोकन' },
  { key: 'qrBooking', en: 'QR Self-Booking & Poster', hi: 'QR बुकिंग व पोस्टर' },
  { key: 'smartLocationSwap', en: 'Live GPS & Late-Swap Alarm', hi: 'GPS व लेट स्वैप अलार्म' },
  { key: 'staffLeave', en: 'Attendance, Leave & Holidays', hi: 'हाज़िरी, छुट्टी व कैलेंडर' },
  { key: 'onlinePayments', en: 'UPI QR Advance Payments', hi: 'UPI QR ऑनलाइन पेमेंट' },
  { key: 'cashApproval', en: 'Cash Approval & Ledger', hi: 'कैश अप्रूवल व हिसाब' },
  { key: 'privateRatings', en: 'Private Ratings (Admin Only)', hi: 'प्राइवेट रेटिंग (सिर्फ एडमिन)' },
  { key: 'whatsappAlerts', en: 'WhatsApp Turn Alerts', hi: 'WhatsApp अलर्ट' },
  { key: 'commissionTracker', en: 'Staff Commission Tracker', hi: 'स्टाफ कमीशन हिसाब' },
];

export const t = (lang: Lang, en: string, hi: string) => (lang === 'hi' ? hi : en);
