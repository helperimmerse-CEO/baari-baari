export type Lang = 'en' | 'hi';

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
  karigarId?: string | null;
  isGuest?: boolean;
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
  { key: 'commissionTracker', en: 'Staff Commission Tracker', hi: 'कारीगर कमीशन हिसाब' },
];

export const t = (lang: Lang, en: string, hi: string) => (lang === 'hi' ? hi : en);
