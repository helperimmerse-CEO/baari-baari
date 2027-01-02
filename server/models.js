import mongoose from 'mongoose';

const FeatureFlagsSchema = new mongoose.Schema(
  {
    liveQueue: { type: Boolean, default: true },
    qrBooking: { type: Boolean, default: true },
    smartLocationSwap: { type: Boolean, default: false },
    staffLeave: { type: Boolean, default: true },
    onlinePayments: { type: Boolean, default: false },
    cashApproval: { type: Boolean, default: true },
    privateRatings: { type: Boolean, default: true },
    whatsappAlerts: { type: Boolean, default: true },
    commissionTracker: { type: Boolean, default: false },
  },
  { _id: false }
);

const PlanSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    priceMonthly: { type: Number, required: true, default: 0 },
    trialDays: { type: Number, default: 30 },
    maxKarigars: { type: Number, default: 3 },
    active: { type: Boolean, default: true },
    features: { type: FeatureFlagsSchema, default: () => ({}) },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const UserSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ['super_admin', 'owner', 'karigar', 'customer'],
      required: true,
    },
    name: { type: String, required: true, trim: true },
    email: { type: String, lowercase: true, trim: true, sparse: true, unique: true },
    phone: { type: String, trim: true, sparse: true },
    passwordHash: { type: String, default: null },
    salonId: { type: mongoose.Schema.Types.ObjectId, ref: 'Salon', default: null }, // primary salon for owner/karigar or creator salon for walk-in customer
    allowedSalonIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Salon' }], // strict multi-salon membership list for customers
    createdBySalonId: { type: mongoose.Schema.Types.ObjectId, ref: 'Salon', default: null }, // locks walk-in customer to that salon unless they join others via QR
    karigarId: { type: mongoose.Schema.Types.ObjectId, ref: 'Karigar', default: null },
    isGuest: { type: Boolean, default: false },
  },
  { timestamps: true }
);
UserSchema.index({ role: 1, phone: 1 });

const SalonSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    businessType: {
      type: String,
      enum: ['salon', 'medical'],
      default: 'salon',
      index: true,
    },
    name: { type: String, required: true, trim: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    ownerName: { type: String, required: true, trim: true },
    ownerEmail: { type: String, default: '' },
    phone: { type: String, required: true, trim: true },
    city: { type: String, default: '' },
    address: { type: String, default: '' },
    location: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
    },
    shopStatus: {
      type: String,
      enum: ['open', 'break', 'closed'],
      default: 'closed',
    },
    approvalStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
    },
    approvalNote: { type: String, default: '' },
    approvedAt: { type: Date, default: null },
    active: { type: Boolean, default: false },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', required: true },
    customPriceMonthly: { type: Number, default: null },
    featureOverrides: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    paymentDue: { type: Boolean, default: false },
    trialEndsAt: { type: Date, default: null },
    renewalDate: { type: Date, default: null },
    tokenCounter: { type: Number, default: 0 },
    lastTokenDate: { type: String, default: '' }, // YYYY-MM-DD (IST) for daily reset to #1
    totalBookingsLifetime: { type: Number, default: 0 },
    // Public Salon Rating (shown on main website & salon page!)
    salonRatingAvg: { type: Number, default: 0 },
    salonRatingCount: { type: Number, default: 0 },
    settings: {
      graceMinutes: { type: Number, default: 5 },
      distanceThresholdKm: { type: Number, default: 5 },
      autoSwapMinutes: { type: Number, default: 2 },
      defaultCommissionPercent: { type: Number, default: 30 },
      upiId: { type: String, default: '' },
      openTime: { type: String, default: '09:00' },
      closeTime: { type: String, default: '21:00' },
    },
  },
  { timestamps: true }
);

const KarigarSchema = new mongoose.Schema(
  {
    salonId: { type: mongoose.Schema.Types.ObjectId, ref: 'Salon', required: true, index: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    specialty: { type: String, default: 'Hair & Grooming' },
    avatarColor: { type: String, default: '#C2410C' },
    checkedInToday: { type: Boolean, default: false },
    availableToday: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['available', 'busy', 'break', 'offline', 'on_leave'],
      default: 'offline',
    },
    leaveBalance: { type: Number, default: 12 },
    usedLeaves: { type: Number, default: 0 },
    commissionPercent: { type: Number, default: 30 },
    loginPinHash: { type: String, required: true },
    // Private employee rating (visible to Salon Admin ONLY)
    ratingAvg: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    totalCuttingsLifetime: { type: Number, default: 0 },
  },
  { timestamps: true }
);
KarigarSchema.index({ salonId: 1, phone: 1 }, { unique: true });

const ServiceSchema = new mongoose.Schema(
  {
    salonId: { type: mongoose.Schema.Types.ObjectId, ref: 'Salon', required: true, index: true },
    name: { type: String, required: true, trim: true },
    nameHi: { type: String, default: '' },
    price: { type: Number, required: true, min: 0 },
    durationMin: { type: Number, required: true, min: 1 },
    category: {
      type: String,
      enum: ['hair', 'beard', 'facial', 'massage', 'combo', 'consultation', 'checkup', 'lab', 'dental', 'pharmacy', 'other'],
      default: 'hair',
    },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const HolidaySchema = new mongoose.Schema(
  {
    salonId: { type: mongoose.Schema.Types.ObjectId, ref: 'Salon', required: true, index: true },
    date: { type: String, required: true },
    name: { type: String, required: true, trim: true },
  },
  { timestamps: true }
);

const LeaveRequestSchema = new mongoose.Schema(
  {
    salonId: { type: mongoose.Schema.Types.ObjectId, ref: 'Salon', required: true, index: true },
    karigarId: { type: mongoose.Schema.Types.ObjectId, ref: 'Karigar', required: true },
    date: { type: String, required: true },
    reason: { type: String, required: true, trim: true },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  },
  { timestamps: true }
);

const TicketSchema = new mongoose.Schema(
  {
    salonId: { type: mongoose.Schema.Types.ObjectId, ref: 'Salon', required: true, index: true },
    tokenNumber: { type: Number, required: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, default: '' },
    serviceIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Service' }],
    serviceSnapshots: [
      {
        name: String,
        nameHi: String,
        price: Number,
        durationMin: Number,
      },
    ],
    totalPrice: { type: Number, required: true },
    estimatedDurationMin: { type: Number, required: true },
    actualDurationMin: { type: Number, default: null },
    karigarId: { type: mongoose.Schema.Types.ObjectId, ref: 'Karigar', default: null },
    autoAssigned: { type: Boolean, default: false },
    source: { type: String, enum: ['qr', 'app', 'walk_in', 'phone'], default: 'app' },
    status: {
      type: String,
      enum: ['waiting', 'in_service', 'completed', 'cancelled', 'no_show'],
      default: 'waiting',
      index: true,
    },
    paymentMethod: { type: String, enum: ['upi_qr', 'cash_now', 'cash'], default: 'cash' },
    paymentStatus: { type: String, enum: ['paid', 'pending_approval', 'unpaid'], default: 'unpaid' },
    queueOrderAt: { type: Date, default: Date.now },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    notifiedNext: { type: Boolean, default: false },
    alarmSent: { type: Boolean, default: false },
    confirmedComing: { type: Boolean, default: false },
    confirmedAt: { type: Date, default: null },
    lateRequestedMin: { type: Number, default: null },
    waitStartedAt: { type: Date, default: null },
    swapReason: { type: String, default: '' },
    location: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      distanceKm: { type: Number, default: null },
      permissionState: { type: String, enum: ['prompt', 'granted', 'denied', 'unsupported'], default: 'prompt' },
      updatedAt: { type: Date, default: null },
    },
    // Private EMPLOYEE rating (Admin ONLY)
    rating: { type: Number, min: 1, max: 5, default: null },
    reviewText: { type: String, default: '' },
    ratingPrompted: { type: Boolean, default: false },
    ratedAt: { type: Date, default: null },
    // Public SALON rating (Admin + main website public average!)
    salonRating: { type: Number, min: 1, max: 5, default: null },
    salonReviewText: { type: String, default: '' },
    salonRatedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const SwapSuggestionSchema = new mongoose.Schema(
  {
    salonId: { type: mongoose.Schema.Types.ObjectId, ref: 'Salon', required: true, index: true },
    karigarId: { type: mongoose.Schema.Types.ObjectId, ref: 'Karigar', required: true },
    lateTicketId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ticket', required: true },
    nextTicketId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ticket', required: true },
    reason: { type: String, required: true },
    distanceKm: { type: Number, default: null },
    waitedMin: { type: Number, default: 0 },
    autoApproveAt: { type: Date, required: true }, // Auto-swaps after 2 min if admin doesn't act!
    autoApproved: { type: Boolean, default: false },
    status: { type: String, enum: ['pending', 'approved', 'dismissed'], default: 'pending' },
  },
  { timestamps: true }
);

const NotificationSchema = new mongoose.Schema(
  {
    salonId: { type: mongoose.Schema.Types.ObjectId, ref: 'Salon', default: null, index: true },
    target: { type: String, enum: ['customer', 'karigar', 'owner', 'super_admin'], required: true },
    targetId: { type: String, default: '' },
    title: { type: String, required: true },
    body: { type: String, required: true },
    type: { type: String, enum: ['info', 'turn', 'alarm', 'swap', 'payment', 'leave', 'rating'], default: 'info' },
    read: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const EmailLogSchema = new mongoose.Schema(
  {
    to: { type: String, required: true },
    subject: { type: String, required: true },
    body: { type: String, required: true },
    status: { type: String, enum: ['sent', 'logged'], default: 'logged' },
    salonId: { type: mongoose.Schema.Types.ObjectId, ref: 'Salon', default: null },
    error: { type: String, default: '' },
  },
  { timestamps: true }
);

// Compact permanent daily cash flow + employee commission ledger (survives ticket cleanup!)
const DailySummarySchema = new mongoose.Schema(
  {
    salonId: { type: mongoose.Schema.Types.ObjectId, ref: 'Salon', required: true },
    date: { type: String, required: true }, // YYYY-MM-DD (IST)
    completedCount: { type: Number, default: 0 },
    cancelledCount: { type: Number, default: 0 },
    totalRevenue: { type: Number, default: 0 },
    upiRevenue: { type: Number, default: 0 },
    cashApproved: { type: Number, default: 0 },
    pendingCashAmount: { type: Number, default: 0 },
    byKarigar: [
      {
        karigarId: { type: mongoose.Schema.Types.ObjectId, ref: 'Karigar', default: null },
        name: { type: String, default: '' },
        completedCount: { type: Number, default: 0 },
        revenue: { type: Number, default: 0 },
        commission: { type: Number, default: 0 },
      },
    ],
  },
  { timestamps: true }
);
DailySummarySchema.index({ salonId: 1, date: 1 }, { unique: true });

// Permanent compact feedback/rating archive (survives ticket cleanup!)
const FeedbackSchema = new mongoose.Schema(
  {
    salonId: { type: mongoose.Schema.Types.ObjectId, ref: 'Salon', required: true, index: true },
    ticketId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    tokenNumber: { type: Number, default: 0 },
    karigarId: { type: mongoose.Schema.Types.ObjectId, ref: 'Karigar', default: null, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    customerName: { type: String, default: '' },
    customerPhone: { type: String, default: '' },
    servicesSummary: { type: String, default: '' },
    rating: { type: Number, min: 1, max: 5, default: null },
    reviewText: { type: String, default: '' },
    ratedAt: { type: Date, default: null },
    salonRating: { type: Number, min: 1, max: 5, default: null },
    salonReviewText: { type: String, default: '' },
    salonRatedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Permanent per-salon customer lifetime visit & spend counters (survives ticket cleanup!)
const CustomerSalonStatSchema = new mongoose.Schema(
  {
    salonId: { type: mongoose.Schema.Types.ObjectId, ref: 'Salon', required: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    visits: { type: Number, default: 0 },
    totalSpent: { type: Number, default: 0 },
    lastVisitAt: { type: Date, default: null },
  },
  { timestamps: true }
);
CustomerSalonStatSchema.index({ salonId: 1, customerId: 1 }, { unique: true });

export const Plan = mongoose.models.Plan || mongoose.model('Plan', PlanSchema);
export const User = mongoose.models.User || mongoose.model('User', UserSchema);
export const Salon = mongoose.models.Salon || mongoose.model('Salon', SalonSchema);
export const Karigar = mongoose.models.Karigar || mongoose.model('Karigar', KarigarSchema);
export const Service = mongoose.models.Service || mongoose.model('Service', ServiceSchema);
export const Holiday = mongoose.models.Holiday || mongoose.model('Holiday', HolidaySchema);
export const LeaveRequest = mongoose.models.LeaveRequest || mongoose.model('LeaveRequest', LeaveRequestSchema);
export const Ticket = mongoose.models.Ticket || mongoose.model('Ticket', TicketSchema);
export const SwapSuggestion = mongoose.models.SwapSuggestion || mongoose.model('SwapSuggestion', SwapSuggestionSchema);
export const Notification = mongoose.models.Notification || mongoose.model('Notification', NotificationSchema);
export const EmailLog = mongoose.models.EmailLog || mongoose.model('EmailLog', EmailLogSchema);
export const DailySummary = mongoose.models.DailySummary || mongoose.model('DailySummary', DailySummarySchema);
export const Feedback = mongoose.models.Feedback || mongoose.model('Feedback', FeedbackSchema);
export const CustomerSalonStat = mongoose.models.CustomerSalonStat || mongoose.model('CustomerSalonStat', CustomerSalonStatSchema);
