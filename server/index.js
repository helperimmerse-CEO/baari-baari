import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  Plan,
  User,
  Salon,
  Karigar,
  Service,
  Holiday,
  LeaveRequest,
  Ticket,
  SwapSuggestion,
  Notification,
  EmailLog,
  DailySummary,
  Feedback,
  CustomerSalonStat,
} from './models.js';
import { sendEmail } from './mailer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

const PORT = Number(process.env.PORT) || 4000;
const MONGODB_URI = process.env.MONGODB_URI;
const MONGODB_DB_NAME = process.env.MONGODB_DB_NAME || 'baari_salon';
const JWT_SECRET = process.env.JWT_SECRET || 'baari_dev_secret_change_me';
const PUBLIC_APP_URL = process.env.PUBLIC_APP_URL || 'http://localhost:5173';
const AUTO_SWAP_MINUTES = 2;

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '2mb' }));

// Cached MongoDB connection & one-time seed (works for BOTH local Express AND Vercel Serverless!)
let connectPromise = null;
let seededOnce = false;

async function ensureConnected() {
  if (!MONGODB_URI) {
    throw new Error('MONGODB_URI environment variable is missing.');
  }
  if (mongoose.connection.readyState !== 1) {
    if (!connectPromise) {
      connectPromise = mongoose
        .connect(MONGODB_URI, { dbName: MONGODB_DB_NAME })
        .catch((err) => {
          connectPromise = null;
          throw err;
        });
    }
    await connectPromise;
  }
  if (!seededOnce) {
    seededOnce = true;
    await seedSystemDefaults().catch((err) => {
      seededOnce = false;
      console.error('Seed error:', err.message);
    });
  }
}

function getPublicAppUrl(req) {
  if (process.env.PUBLIC_APP_URL) return process.env.PUBLIC_APP_URL.replace(/\/$/, '');
  if (req) {
    const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const host = (req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
    if (host) return `${proto}://${host}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return PUBLIC_APP_URL;
}

// Run DB connect + overdue 2-min auto-swap sweep on API requests (serverless-safe!)
app.use('/api', async (req, res, next) => {
  if (req.path === '/health') {
    try {
      await ensureConnected();
      return res.json({
        ok: true,
        dbState: 'connected',
        dbName: mongoose.connection.name,
      });
    } catch (err) {
      return res.status(503).json({
        ok: false,
        dbState: 'disconnected',
        reason: err.message.includes('MONGODB_URI')
          ? 'MONGODB_URI is not configured on the host server.'
          : 'Cannot reach MongoDB Atlas (check Atlas Network Access whitelist).',
      });
    }
  }
  try {
    await ensureConnected();
    if (req.method === 'GET' || req.method === 'POST') {
      SwapSuggestion.find({ status: 'pending', autoApproveAt: { $lte: new Date() } })
        .then((due) => Promise.all(due.map((sw) => executeSwapApproval(sw, true))))
        .then(() => sweepNoShowAutoSwaps())
        .catch(() => {});
      const todayIst = getIstDateStr();
      if (lastAutoCleanupIst !== todayIst) {
        lastAutoCleanupIst = todayIst;
        runGarbageCleanup().catch(() => {});
      }
    }
    next();
  } catch (err) {
    res.status(500).json({ error: `Database connection error: ${err.message}` });
  }
});

// ==================== SSE REALTIME HUB ====================
const sseClients = new Set();

function broadcast(event, payload = {}) {
  const data = `event: ${event}\ndata: ${JSON.stringify({ ...payload, ts: Date.now() })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch {
      sseClients.delete(res);
    }
  }
}

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  sseClients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
    }
  }, 25000);
  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

// ==================== HELPERS ====================
function signToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      name: user.name,
      salonId: user.salonId ? String(user.salonId) : null,
      karigarId: user.karigarId ? String(user.karigarId) : null,
    },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
}

function auth(requiredRoles = []) {
  return async (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Authentication required' });
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      req.user = payload;
      if (requiredRoles.length > 0 && !requiredRoles.includes(payload.role)) {
        return res.status(403).json({ error: 'Forbidden: insufficient role permissions' });
      }
      // Enforce live Salon Pause / Expiry auto-logout for Owner & Karigar
      if ((payload.role === 'owner' || payload.role === 'karigar') && payload.salonId) {
        const salon = await Salon.findById(payload.salonId).select('active approvalStatus').lean();
        if (!salon || !salon.active || salon.approvalStatus === 'pending' || salon.approvalStatus === 'rejected') {
          return res.status(403).json({
            error: 'Please connect the app owner, your link expired.',
            code: 'SALON_PAUSED',
          });
        }
      }
      next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }
  };
}

function slugify(str) {
  return (
    String(str || 'salon')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || 'salon'
  );
}

function generatePassword() {
  const num = Math.floor(1000 + Math.random() * 9000);
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  return `${letters[Math.floor(Math.random() * letters.length)]}${letters[Math.floor(Math.random() * letters.length)]}${num}`;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function getEffectiveFeatures(plan, salon) {
  const base = plan?.features?.toObject ? plan.features.toObject() : plan?.features || {};
  const overrides = salon?.featureOverrides || {};
  return {
    liveQueue: true,
    qrBooking: true,
    smartLocationSwap: false,
    staffLeave: true,
    onlinePayments: false,
    cashApproval: true,
    privateRatings: true,
    whatsappAlerts: true,
    commissionTracker: false,
    ...base,
    ...overrides,
  };
}

function getEffectivePrice(plan, salon) {
  return salon?.customPriceMonthly !== null && salon?.customPriceMonthly !== undefined
    ? salon.customPriceMonthly
    : plan?.priceMonthly ?? 0;
}

async function computeKarigarWait(karigar, salonId) {
  if (karigar.status === 'on_leave') return { waitMin: 9999, waitingCount: 0, inChair: false };
  const active = await Ticket.find({
    salonId,
    karigarId: karigar._id,
    status: { $in: ['in_service', 'waiting'] },
  })
    .sort({ queueOrderAt: 1, createdAt: 1 })
    .lean();

  let waitMin = 0;
  let inChair = false;
  let waitingCount = 0;
  const now = Date.now();
  for (const tk of active) {
    if (tk.status === 'in_service') {
      inChair = true;
      const elapsed = tk.startedAt ? (now - new Date(tk.startedAt).getTime()) / 60000 : 0;
      waitMin += Math.max(2, Math.round(tk.estimatedDurationMin - elapsed));
    } else {
      waitingCount += 1;
      waitMin += tk.estimatedDurationMin;
    }
  }
  if (karigar.status === 'break') waitMin += 10;
  if (karigar.status === 'offline' && waitMin === 0) waitMin += 20;
  return { waitMin, waitingCount, inChair };
}

function getIstDateStr(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function getStartOfToday() {
  const istDate = getIstDateStr();
  return new Date(`${istDate}T00:00:00+05:30`);
}

function addOneMonth(baseDate = new Date()) {
  const d = new Date(baseDate.getTime());
  const day = d.getDate();
  d.setMonth(d.getMonth() + 1);
  // Handle month-end overflow (e.g. Jan 31 -> Feb 28/29)
  if (d.getDate() < day) {
    d.setDate(0);
  }
  return d;
}

function computeRenewalDate(plan, baseDate = new Date()) {
  const base = new Date(baseDate.getTime());
  if (!plan || plan.code === 'demo' || Number(plan.priceMonthly) === 0) {
    return new Date(base.getTime() + (plan?.trialDays || 30) * 86400000);
  }
  return addOneMonth(base);
}

function ensureDailyTokenReset(salon) {
  const todayIst = getIstDateStr();
  if (salon.lastTokenDate !== todayIst) {
    salon.tokenCounter = 0;
    salon.lastTokenDate = todayIst;
    return true;
  }
  return false;
}

function buildMailtoUrl(to, subject, body) {
  if (!to) return '';
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// Reusable Swap Executor (used by BOTH Owner Approve button AND 2-min Auto-Swap Timer!)
async function executeSwapApproval(sw, isAuto = false) {
  const [late, next] = await Promise.all([Ticket.findById(sw.lateTicketId), Ticket.findById(sw.nextTicketId)]);
  if (!late || !next || late.status !== 'waiting' || next.status !== 'waiting') {
    sw.status = 'dismissed';
    await sw.save();
    return false;
  }

  late.queueOrderAt = new Date(new Date(next.queueOrderAt).getTime() + 2000);
  late.notifiedNext = false;
  late.alarmSent = false;
  late.swapReason = isAuto
    ? `Auto-swapped behind #${next.tokenNumber} after 2 min with no response. Your token is safe right after them.`
    : `Moved behind #${next.tokenNumber} due to delay. Your token is safe right after them.`;
  await late.save();

  next.notifiedNext = true;
  next.alarmSent = true;
  next.swapReason = '';
  next.waitStartedAt = new Date();
  await next.save();

  sw.status = 'approved';
  sw.autoApproved = isAuto;
  await sw.save();

  await Notification.insertMany([
    {
      salonId: sw.salonId,
      target: 'customer',
      targetId: String(next._id),
      title: `🚨 ALARM: ${isAuto ? 'Auto-Swapped — ' : ''}You Are Next! (#${next.tokenNumber})`,
      body: isAuto
        ? 'No response from the previous customer for 2 min — your turn moved up! Head to the chair now.'
        : 'Owner approved calling you next — head to the chair now!',
      type: 'alarm',
    },
    {
      salonId: sw.salonId,
      target: 'customer',
      targetId: String(late._id),
      title: `Position Updated (#${late.tokenNumber})`,
      body: `#${next.tokenNumber} was called ahead${isAuto ? ' automatically after 2 min' : ''}. Your token is safe right after them.`,
      type: 'swap',
    },
    {
      salonId: sw.salonId,
      target: 'karigar',
      targetId: String(sw.karigarId),
      title: `🚨 ALARM: Call #${next.tokenNumber} ${next.customerName}`,
      body: isAuto ? `Auto-swapped #${late.tokenNumber} behind after 2 min.` : `Owner approved swapping #${late.tokenNumber} behind.`,
      type: 'alarm',
    },
    ...(isAuto
      ? [
          {
            salonId: sw.salonId,
            target: 'owner',
            title: `⏱ Auto-Swapped #${late.tokenNumber} ↔ #${next.tokenNumber}`,
            body: 'No response within 2 minutes, so the queue automatically moved the next customer forward.',
            type: 'swap',
          },
        ]
      : []),
  ]);

  broadcast('queue:updated', { salonId: String(sw.salonId), alarm: true });
  return true;
}

// ==================== MONGODB GARBAGE CLEANUP (ROLLUP → PRUNE) ====================
// Preserves: Customers (+ visits/spent), Cash Flow (DailySummary), Ratings (Feedback), Employee Cuttings & Commission!
// Deletes: Old completed/cancelled tokens from previous IST days, resolved swaps >1d, old notifications >2d, old email logs >7d.
let lastAutoCleanupIst = '';

async function upsertFeedbackFromTicket(tk) {
  if (!tk || (tk.rating == null && tk.salonRating == null)) return;
  await Feedback.updateOne(
    { ticketId: tk._id },
    {
      $set: {
        salonId: tk.salonId,
        ticketId: tk._id,
        tokenNumber: tk.tokenNumber,
        karigarId: tk.karigarId || null,
        customerId: tk.customerId || null,
        customerName: tk.customerName || '',
        customerPhone: tk.customerPhone || '',
        servicesSummary: (tk.serviceSnapshots || []).map((s) => s.name).join(', '),
        rating: tk.rating ?? null,
        reviewText: tk.reviewText || '',
        ratedAt: tk.ratedAt || null,
        salonRating: tk.salonRating ?? null,
        salonReviewText: tk.salonReviewText || '',
        salonRatedAt: tk.salonRatedAt || null,
      },
    },
    { upsert: true }
  );
}

async function runGarbageCleanup({ salonId = null } = {}) {
  const startOfToday = getStartOfToday();
  const oneDayAgo = new Date(Date.now() - 86400000);
  const twoDaysAgo = new Date(Date.now() - 2 * 86400000);
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400000);

  const ticketFilter = {
    status: { $in: ['completed', 'cancelled', 'no_show'] },
    updatedAt: { $lt: startOfToday },
    ...(salonId ? { salonId } : {}),
  };

  const oldTickets = await Ticket.find(ticketFilter).lean();
  let deletedTickets = 0;

  if (oldTickets.length > 0) {
    // Load karigar names & commission rates for accurate permanent rollup
    const salonIds = [...new Set(oldTickets.map((t) => String(t.salonId)))];
    const karigars = await Karigar.find({ salonId: { $in: salonIds } }).select('name commissionPercent').lean();
    const kMap = new Map(karigars.map((k) => [String(k._id), k]));

    // Group rollups by salonId + IST date
    const summaryBuckets = new Map();
    const custBuckets = new Map();

    for (const tk of oldTickets) {
      // 1. Archive ratings permanently into Feedback
      if (tk.rating != null || tk.salonRating != null) {
        await upsertFeedbackFromTicket(tk);
      }

      // 2. Rollup DailySummary cash flow & commission
      const refDate = tk.completedAt || tk.updatedAt || tk.createdAt || new Date();
      const istDate = getIstDateStr(new Date(refDate));
      const sKey = `${tk.salonId}__${istDate}`;
      if (!summaryBuckets.has(sKey)) {
        summaryBuckets.set(sKey, {
          salonId: tk.salonId,
          date: istDate,
          completedCount: 0,
          cancelledCount: 0,
          totalRevenue: 0,
          upiRevenue: 0,
          cashApproved: 0,
          pendingCashAmount: 0,
          byKarigar: new Map(),
        });
      }
      const bucket = summaryBuckets.get(sKey);
      if (tk.status === 'completed') {
        bucket.completedCount += 1;
        bucket.totalRevenue += tk.totalPrice || 0;
        if (tk.paymentMethod === 'upi_qr' && tk.paymentStatus === 'paid') bucket.upiRevenue += tk.totalPrice || 0;
        else if (tk.paymentStatus === 'paid') bucket.cashApproved += tk.totalPrice || 0;
        else if (tk.paymentStatus === 'pending_approval') bucket.pendingCashAmount += tk.totalPrice || 0;

        if (tk.karigarId) {
          const kid = String(tk.karigarId);
          const kInfo = kMap.get(kid);
          const commPct = kInfo?.commissionPercent ?? 30;
          if (!bucket.byKarigar.has(kid)) {
            bucket.byKarigar.set(kid, {
              karigarId: tk.karigarId,
              name: kInfo?.name || 'Staff',
              completedCount: 0,
              revenue: 0,
              commission: 0,
            });
          }
          const kb = bucket.byKarigar.get(kid);
          kb.completedCount += 1;
          kb.revenue += tk.totalPrice || 0;
          kb.commission += Math.round(((tk.totalPrice || 0) * commPct) / 100);
        }

        // 3. Rollup per-salon customer lifetime visit & spend stats
        if (tk.customerId) {
          const cKey = `${tk.salonId}__${tk.customerId}`;
          if (!custBuckets.has(cKey)) {
            custBuckets.set(cKey, { salonId: tk.salonId, customerId: tk.customerId, visits: 0, totalSpent: 0, lastVisitAt: refDate });
          }
          const cb = custBuckets.get(cKey);
          cb.visits += 1;
          cb.totalSpent += tk.totalPrice || 0;
          if (new Date(refDate) > new Date(cb.lastVisitAt)) cb.lastVisitAt = refDate;
        }
      } else {
        bucket.cancelledCount += 1;
      }
    }

    // Persist DailySummary rollups
    for (const bucket of summaryBuckets.values()) {
      const existing = await DailySummary.findOne({ salonId: bucket.salonId, date: bucket.date });
      if (!existing) {
        await DailySummary.create({
          salonId: bucket.salonId,
          date: bucket.date,
          completedCount: bucket.completedCount,
          cancelledCount: bucket.cancelledCount,
          totalRevenue: bucket.totalRevenue,
          upiRevenue: bucket.upiRevenue,
          cashApproved: bucket.cashApproved,
          pendingCashAmount: bucket.pendingCashAmount,
          byKarigar: [...bucket.byKarigar.values()],
        });
      } else {
        existing.completedCount += bucket.completedCount;
        existing.cancelledCount += bucket.cancelledCount;
        existing.totalRevenue += bucket.totalRevenue;
        existing.upiRevenue += bucket.upiRevenue;
        existing.cashApproved += bucket.cashApproved;
        existing.pendingCashAmount += bucket.pendingCashAmount;
        const merged = new Map((existing.byKarigar || []).map((b) => [String(b.karigarId), { ...b.toObject() }]));
        for (const [kid, kb] of bucket.byKarigar.entries()) {
          if (merged.has(kid)) {
            const m = merged.get(kid);
            m.completedCount += kb.completedCount;
            m.revenue += kb.revenue;
            m.commission += kb.commission;
          } else {
            merged.set(kid, kb);
          }
        }
        existing.byKarigar = [...merged.values()];
        await existing.save();
      }
    }

    // Persist CustomerSalonStat rollups
    for (const cb of custBuckets.values()) {
      await CustomerSalonStat.updateOne(
        { salonId: cb.salonId, customerId: cb.customerId },
        { $inc: { visits: cb.visits, totalSpent: cb.totalSpent }, $max: { lastVisitAt: cb.lastVisitAt } },
        { upsert: true }
      );
    }

    // Now safely delete garbage old Ticket documents!
    const delRes = await Ticket.deleteMany({ _id: { $in: oldTickets.map((t) => t._id) } });
    deletedTickets = delRes.deletedCount || 0;
  }

  // Prune resolved swaps > 1d, old notifications > 2d, old email logs > 7d
  const baseScope = salonId ? { salonId } : {};
  const [swapsDel, notifsDel, emailsDel] = await Promise.all([
    SwapSuggestion.deleteMany({ ...baseScope, status: { $ne: 'pending' }, updatedAt: { $lt: oneDayAgo } }),
    Notification.deleteMany({ ...baseScope, createdAt: { $lt: twoDaysAgo } }),
    EmailLog.deleteMany({ ...baseScope, createdAt: { $lt: sevenDaysAgo } }),
  ]);

  return {
    deletedTickets,
    deletedSwaps: swapsDel.deletedCount || 0,
    deletedNotifications: notifsDel.deletedCount || 0,
    deletedEmailLogs: emailsDel.deletedCount || 0,
  };
}

function getAutoSwapMinutes(salon) {
  const val = Number(salon?.settings?.graceMinutes ?? salon?.settings?.autoSwapMinutes ?? AUTO_SWAP_MINUTES);
  return Number.isFinite(val) && val >= 1 ? val : AUTO_SWAP_MINUTES;
}

async function notifyIfChairFree(salon, ticket, karigar) {
  if (!karigar) return false;
  const aheadCount = await Ticket.countDocuments({
    salonId: salon._id,
    karigarId: karigar._id,
    status: { $in: ['in_service', 'waiting'] },
    _id: { $ne: ticket._id },
    queueOrderAt: { $lte: ticket.queueOrderAt },
  });
  if (aheadCount === 0) {
    ticket.notifiedNext = true;
    ticket.alarmSent = true;
    ticket.waitStartedAt = new Date();
    await ticket.save();
    await Notification.create({
      salonId: salon._id,
      target: 'customer',
      targetId: String(ticket._id),
      title: `🚨 YOUR TURN NOW: #${ticket.tokenNumber} (${ticket.customerName})`,
      body: `${karigar.name} is FREE right now — please proceed to the chair immediately!`,
      type: 'alarm',
    });
    return true;
  }
  return false;
}

async function sweepNoShowAutoSwaps() {
  const candidates = await Ticket.find({
    status: 'waiting',
    notifiedNext: true,
    confirmedComing: false,
    waitStartedAt: { $ne: null },
    karigarId: { $ne: null },
  })
    .sort({ waitStartedAt: 1 })
    .limit(30);

  if (candidates.length === 0) return;
  const salonIds = [...new Set(candidates.map((t) => String(t.salonId)))];
  const salons = await Salon.find({ _id: { $in: salonIds } }).select('settings').lean();
  const salonMap = new Map(salons.map((s) => [String(s._id), s]));

  const nowMs = Date.now();
  for (const late of candidates) {
    const salon = salonMap.get(String(late.salonId));
    const graceMin = getAutoSwapMinutes(salon);
    const waitedMs = nowMs - new Date(late.waitStartedAt).getTime();
    if (waitedMs < graceMin * 60 * 1000) continue;

    // Make sure karigar is actually free (not currently busy cutting someone else!)
    const chairBusy = await Ticket.exists({ salonId: late.salonId, karigarId: late.karigarId, status: 'in_service' });
    if (chairBusy) continue;

    const next = await Ticket.findOne({
      salonId: late.salonId,
      karigarId: late.karigarId,
      status: 'waiting',
      queueOrderAt: { $gt: late.queueOrderAt },
    }).sort({ queueOrderAt: 1 });
    if (!next) continue;

    await SwapSuggestion.updateMany({ lateTicketId: late._id, status: 'pending' }, { $set: { status: 'dismissed' } });
    const sw = await SwapSuggestion.create({
      salonId: late.salonId,
      karigarId: late.karigarId,
      lateTicketId: late._id,
      nextTicketId: next._id,
      reason: `#${late.tokenNumber} ${late.customerName} did not arrive within ${graceMin} min. Auto-swapped to #${next.tokenNumber} ${next.customerName}.`,
      distanceKm: late.location?.distanceKm ?? null,
      waitedMin: graceMin,
      autoApproveAt: new Date(),
    });
    await executeSwapApproval(sw, true);
  }
}

// Background Auto-Swap Escalation Sweep (runs every 10 seconds) + 6-hour garbage cleanup
function startAutoSwapWorker() {
  setInterval(async () => {
    try {
      if (mongoose.connection.readyState !== 1) return;
      const due = await SwapSuggestion.find({
        status: 'pending',
        autoApproveAt: { $lte: new Date() },
      });
      for (const sw of due) {
        await executeSwapApproval(sw, true);
      }
      await sweepNoShowAutoSwaps();
    } catch {
      // ignore transient errors
    }
  }, 10000);

  // Run cleanup on boot & every 6 hours
  setTimeout(() => runGarbageCleanup().catch(() => {}), 5000);
  setInterval(() => runGarbageCleanup().catch(() => {}), 6 * 60 * 60 * 1000);
}

// ==================== AUTO-SEED ONLY PLANS & SUPER ADMIN ====================
async function seedSystemDefaults() {
  const defaultPlans = [
    {
      code: 'demo',
      name: 'Demo (Free Trial)',
      description: '30-day free trial for salons to test live queue, QR booking, staff attendance & basic controls.',
      priceMonthly: 0,
      trialDays: 30,
      maxKarigars: 3,
      sortOrder: 1,
      features: {
        liveQueue: true,
        qrBooking: true,
        smartLocationSwap: false,
        staffLeave: true,
        onlinePayments: false,
        cashApproval: true,
        privateRatings: true,
        whatsappAlerts: true,
        commissionTracker: false,
      },
    },
    {
      code: 'starter',
      name: 'Starter',
      description: 'Perfect for small salons moving off paper registers into unified walk-in + QR queues.',
      priceMonthly: 199,
      trialDays: 14,
      maxKarigars: 4,
      sortOrder: 2,
      features: {
        liveQueue: true,
        qrBooking: true,
        smartLocationSwap: false,
        staffLeave: true,
        onlinePayments: false,
        cashApproval: true,
        privateRatings: true,
        whatsappAlerts: true,
        commissionTracker: false,
      },
    },
    {
      code: 'pro',
      name: 'Pro',
      description: 'Full smart salon experience with GPS late-customer alarm cascade, UPI QR payments & private ratings.',
      priceMonthly: 349,
      trialDays: 14,
      maxKarigars: 10,
      sortOrder: 3,
      features: {
        liveQueue: true,
        qrBooking: true,
        smartLocationSwap: true,
        staffLeave: true,
        onlinePayments: true,
        cashApproval: true,
        privateRatings: true,
        whatsappAlerts: true,
        commissionTracker: false,
      },
    },
    {
      code: 'advance',
      name: 'Advance',
      description: 'Power plan with GPS smart swaps, UPI payments, staff commission tracker & full analytics.',
      priceMonthly: 599,
      trialDays: 14,
      maxKarigars: 30,
      sortOrder: 4,
      features: {
        liveQueue: true,
        qrBooking: true,
        smartLocationSwap: true,
        staffLeave: true,
        onlinePayments: true,
        cashApproval: true,
        privateRatings: true,
        whatsappAlerts: true,
        commissionTracker: true,
      },
    },
  ];

  for (const plan of defaultPlans) {
    await Plan.updateOne({ code: plan.code }, { $setOnInsert: plan }, { upsert: true });
  }

  const adminEmail = (process.env.SUPER_ADMIN_EMAIL || 'laxmi.helperimmerse@gmail.com').toLowerCase().trim();
  const explicitAdminPassword = process.env.SUPER_ADMIN_PASSWORD || '';
  const adminPassword = explicitAdminPassword || '12345678';
  const adminName = process.env.SUPER_ADMIN_NAME || 'Laxmi Sharma';

  const existingAdmin = await User.findOne({ email: adminEmail });
  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash(adminPassword, 10);
    await User.create({
      role: 'super_admin',
      name: adminName,
      email: adminEmail,
      phone: '',
      passwordHash,
    });
    console.log(`✅ Created Super Admin account: ${adminEmail}`);
  } else if (explicitAdminPassword) {
    const matches = await bcrypt.compare(explicitAdminPassword, existingAdmin.passwordHash || '');
    if (!matches) {
      existingAdmin.passwordHash = await bcrypt.hash(explicitAdminPassword, 10);
      await existingAdmin.save();
      console.log(`✅ Synced Super Admin password from env for: ${adminEmail}`);
    }
  }

  // Auto-migrate any existing active salons created before approvalStatus existed
  const migrated = await Salon.updateMany(
    { active: true, $or: [{ approvalStatus: { $exists: false } }, { approvalStatus: null }] },
    { $set: { approvalStatus: 'approved', approvedAt: new Date() } }
  );
  if (migrated.modifiedCount > 0) {
    console.log(`✅ Migrated ${migrated.modifiedCount} existing active salon(s) to approved status`);
  }
}

// ==================== HEALTH & PUBLIC CATALOG ====================
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    dbState: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    dbName: mongoose.connection.name,
  });
});

app.get('/api/plans', async (_req, res) => {
  const plans = await Plan.find({ active: true }).sort({ sortOrder: 1, priceMonthly: 1 }).lean();
  res.json({ plans });
});

function isSalonApproved(salon) {
  return Boolean(salon && salon.active && salon.approvalStatus !== 'pending' && salon.approvalStatus !== 'rejected');
}

// List approved active salons/medicals (PUBLIC — strictly filtered by ?type=salon|medical when provided!)
app.get('/api/salons', async (req, res) => {
  const typeParam = String(req.query.type || '').toLowerCase().trim();
  const filter = {
    active: true,
    approvalStatus: { $nin: ['pending', 'rejected'] },
  };
  if (typeParam === 'medical') {
    filter.businessType = 'medical';
  } else if (typeParam === 'salon') {
    filter.businessType = { $ne: 'medical' };
  }
  const salons = await Salon.find(filter)
    .sort({ salonRatingAvg: -1, createdAt: -1 })
    .lean();
  const list = await Promise.all(
    salons.map(async (s) => {
      const liveCrowd = await Ticket.countDocuments({
        salonId: s._id,
        status: { $in: ['waiting', 'in_service'] },
      });
      return {
        _id: s._id,
        slug: s.slug,
        businessType: s.businessType === 'medical' ? 'medical' : 'salon',
        name: s.name,
        city: s.city,
        address: s.address,
        phone: s.phone,
        shopStatus: s.shopStatus,
        location: s.location,
        liveCrowd,
        salonRatingAvg: s.salonRatingAvg || 0,
        salonRatingCount: s.salonRatingCount || 0,
        openTime: s.settings?.openTime || '09:00',
        closeTime: s.settings?.closeTime || '21:00',
      };
    })
  );
  res.json({ salons: list });
});

// Public Salon Detail for Salon URL / QR Booking (HIDES employee ratings & on_leave karigars!)
app.get('/api/salons/:idOrSlug/public', async (req, res) => {
  const { idOrSlug } = req.params;
  const query = mongoose.isValidObjectId(idOrSlug)
    ? { $or: [{ _id: idOrSlug }, { slug: idOrSlug.toLowerCase() }] }
    : { slug: idOrSlug.toLowerCase() };

  const salon = await Salon.findOne(query).populate('planId').lean();
  if (!isSalonApproved(salon)) {
    return res.status(404).json({ error: 'Salon not found or awaiting approval' });
  }

  const features = getEffectiveFeatures(salon.planId, salon);
  const services = await Service.find({ salonId: salon._id, active: true }).sort({ createdAt: 1 }).lean();
  const allKarigars = await Karigar.find({ salonId: salon._id }).sort({ createdAt: 1 }).lean();

  const hiddenLeaveCount = allKarigars.filter((k) => k.status === 'on_leave').length;
  const bookableKarigars = await Promise.all(
    allKarigars
      .filter((k) => k.status !== 'on_leave')
      .map(async (k) => {
        const wait = await computeKarigarWait(k, salon._id);
        return {
          _id: k._id,
          name: k.name,
          specialty: k.specialty,
          avatarColor: k.avatarColor,
          status: k.status,
          waitMin: wait.waitMin,
          waitingCount: wait.waitingCount,
          inChair: wait.inChair,
        };
      })
  );

  const liveCrowd = await Ticket.countDocuments({
    salonId: salon._id,
    status: { $in: ['waiting', 'in_service'] },
  });

  res.json({
    salon: {
      _id: salon._id,
      slug: salon.slug,
      businessType: salon.businessType === 'medical' ? 'medical' : 'salon',
      name: salon.name,
      city: salon.city,
      address: salon.address,
      phone: salon.phone,
      shopStatus: salon.shopStatus,
      location: salon.location,
      salonRatingAvg: salon.salonRatingAvg || 0,
      salonRatingCount: salon.salonRatingCount || 0,
      settings: {
        graceMinutes: salon.settings?.graceMinutes ?? 5,
        distanceThresholdKm: salon.settings?.distanceThresholdKm ?? 5,
        upiId: salon.settings?.upiId ?? '',
        openTime: salon.settings?.openTime ?? '09:00',
        closeTime: salon.settings?.closeTime ?? '21:00',
      },
      features,
      liveCrowd,
      hiddenLeaveCount,
    },
    services,
    karigars: bookableKarigars,
  });
});

// Public TV Waiting Screen Feed (token + first name ONLY, zero phone/rating!)
app.get('/api/salons/:slug/tv', async (req, res) => {
  const salon = await Salon.findOne({ slug: req.params.slug.toLowerCase(), active: true, approvalStatus: { $nin: ['pending', 'rejected'] } }).lean();
  if (!salon) return res.status(404).json({ error: 'Salon not found' });
  const tickets = await Ticket.find({ salonId: salon._id, status: { $in: ['in_service', 'waiting'] } })
    .populate('karigarId', 'name')
    .sort({ queueOrderAt: 1, createdAt: 1 })
    .lean();
  res.json({
    salon: {
      name: salon.name,
      city: salon.city,
      shopStatus: salon.shopStatus,
      businessType: salon.businessType === 'medical' ? 'medical' : 'salon',
      salonRatingAvg: salon.salonRatingAvg || 0,
    },
    inChair: tickets.filter((t) => t.status === 'in_service').map((t) => ({ tokenNumber: t.tokenNumber, name: t.customerName, karigar: t.karigarId?.name || 'Staff' })),
    waiting: tickets.filter((t) => t.status === 'waiting').map((t) => ({ tokenNumber: t.tokenNumber, name: t.customerName, karigar: t.karigarId?.name || 'Auto', estMin: t.estimatedDurationMin })),
  });
});

// ==================== AUTH ROUTES (ALL 4 PERSONAS) ====================
app.get('/api/auth/me', auth(), async (req, res) => {
  const user = await User.findById(req.user.sub).select('-passwordHash').lean();
  if (!user) return res.status(401).json({ error: 'Account no longer exists' });
  let salon = null;
  let features = null;
  if (user.salonId) {
    salon = await Salon.findById(user.salonId).populate('planId').lean();
    if (salon) features = getEffectiveFeatures(salon.planId, salon);
  }
  const businessType = salon ? (salon.businessType === 'medical' ? 'medical' : 'salon') : null;
  res.json({
    user: { ...user, businessType },
    salon: salon ? { _id: salon._id, name: salon.name, slug: salon.slug, businessType, shopStatus: salon.shopStatus, active: salon.active, features } : null,
  });
});

// Check if customer already has an account (for Salon QR URL smart login vs signup!)
app.get('/api/auth/customer-check', async (req, res) => {
  const phone = String(req.query.phone || '').trim();
  if (!phone) return res.json({ exists: false });
  const user = await User.findOne({ role: 'customer', phone, isGuest: false }).select('_id name allowedSalonIds').lean();
  res.json({ exists: Boolean(user), name: user?.name || '' });
});

// Unified Login: Super Admin / Owner (Salon or Medical) / Customer (or Patient)
app.post('/api/auth/login', async (req, res) => {
  const { identifier, password, role, salonSlug, businessType } = req.body || {};
  if (!identifier || !password) return res.status(400).json({ error: 'Email/phone and password are required' });

  const idClean = String(identifier).trim();
  const isEmail = idClean.includes('@');
  const query = isEmail ? { email: idClean.toLowerCase() } : { phone: idClean };
  if (role) query.role = role;

  const user = await User.findOne(query);
  if (!user || !user.passwordHash) return res.status(401).json({ error: 'Invalid credentials' });

  const ok = await bcrypt.compare(String(password), user.passwordHash);
  if (!ok) return res.status(401).json({ error: 'Invalid credentials' });

  let resolvedBusinessType = null;
  // Block Owner login until Super Admin approves the request, AND enforce strict vertical isolation!
  if (user.role === 'owner' && user.salonId) {
    const salon = await Salon.findById(user.salonId).lean();
    if (!salon) return res.status(404).json({ error: 'Account record not found' });
    resolvedBusinessType = salon.businessType === 'medical' ? 'medical' : 'salon';
    if (businessType && (businessType === 'salon' || businessType === 'medical') && resolvedBusinessType !== businessType) {
      return res.status(403).json({
        error:
          resolvedBusinessType === 'medical'
            ? 'This account belongs to Hospital / Medical portal. Please switch role to Medical.'
            : 'This account belongs to Salon Owner portal. Please switch role to Salon owner.',
      });
    }
    if (salon.approvalStatus === 'pending') {
      return res.status(403).json({
        error:
          resolvedBusinessType === 'medical'
            ? 'Your Hospital / Medical registration request is pending Super Admin approval. You will receive an approval email once verified.'
            : 'Your salon registration request is pending Super Admin approval. You will receive an approval email once verified.',
      });
    }
    if (salon.approvalStatus === 'rejected') {
      return res.status(403).json({
        error: `Your registration request was declined. ${salon.approvalNote || 'Please contact support.'}`,
      });
    }
    if (!salon.active) {
      return res.status(403).json({
        error: 'Please connect the app owner, your link expired.',
        code: 'SALON_PAUSED',
      });
    }
  }

  // If customer/patient logs in via a specific QR URL, automatically add that listing to allowedSalonIds!
  if (user.role === 'customer' && salonSlug) {
    const targetSalon = await Salon.findOne({ slug: String(salonSlug).toLowerCase(), active: true, approvalStatus: { $nin: ['pending', 'rejected'] } });
    if (targetSalon) {
      resolvedBusinessType = targetSalon.businessType === 'medical' ? 'medical' : 'salon';
      const exists = (user.allowedSalonIds || []).some((id) => String(id) === String(targetSalon._id));
      if (!exists) {
        user.allowedSalonIds = [...(user.allowedSalonIds || []), targetSalon._id];
        await user.save();
      }
    }
  }

  const token = signToken(user);
  res.json({
    token,
    user: {
      _id: user._id,
      role: user.role,
      name: user.name,
      email: user.email,
      phone: user.phone,
      salonId: user.salonId,
      businessType: resolvedBusinessType,
      allowedSalonIds: user.allowedSalonIds,
      createdBySalonId: user.createdBySalonId,
      karigarId: user.karigarId,
    },
  });
});

// Owner Registration REQUEST (creates PENDING Salon OR Medical/Hospital — cannot login until Super Admin approves!)
app.post('/api/auth/register-owner', async (req, res) => {
  try {
    const { salonName, ownerName, email, phone, password, city, address, lat, lng, planCode, businessType } = req.body || {};
    const vType = businessType === 'medical' ? 'medical' : 'salon';
    const vLabel = vType === 'medical' ? 'Hospital / Medical' : 'Salon';
    if (!salonName || !ownerName || !email || !phone || !password) {
      return res.status(400).json({ error: `${vLabel} name, owner name, email, phone & password are required` });
    }
    const emailClean = String(email).toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailClean)) {
      return res.status(400).json({ error: 'Please enter a valid owner email address' });
    }
    const phoneClean = String(phone).trim();
    if (phoneClean.replace(/\D/g, '').length < 10) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit phone number' });
    }
    if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
      return res.status(400).json({ error: 'Live salon GPS location is mandatory before submitting the approval request.' });
    }
    if (await User.exists({ email: emailClean })) {
      return res.status(409).json({ error: 'Email already registered. Please sign in or wait for approval.' });
    }

    const plan =
      (planCode ? await Plan.findOne({ code: String(planCode).toLowerCase(), active: true }) : null) ||
      (await Plan.findOne({ code: 'demo' })) ||
      (await Plan.findOne({ active: true }).sort({ sortOrder: 1 }));
    if (!plan) return res.status(500).json({ error: 'No subscription plan configured yet' });

    const baseSlug = slugify(salonName);
    let slug = baseSlug;
    let suffix = 1;
    while (await Salon.exists({ slug })) {
      slug = `${baseSlug}-${suffix++}`;
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const owner = await User.create({
      role: 'owner',
      name: String(ownerName).trim(),
      email: emailClean,
      phone: phoneClean,
      passwordHash,
    });

    const salon = await Salon.create({
      slug,
      businessType: vType,
      name: String(salonName).trim(),
      ownerId: owner._id,
      ownerName: owner.name,
      ownerEmail: owner.email,
      phone: owner.phone,
      city: String(city || '').trim(),
      address: String(address || '').trim(),
      location: { lat, lng },
      shopStatus: 'closed',
      approvalStatus: 'pending',
      active: false,
      paymentDue: true,
      lastTokenDate: getIstDateStr(),
      planId: plan._id,
    });

    owner.salonId = salon._id;
    await owner.save();

    await Notification.create({
      target: 'super_admin',
      salonId: salon._id,
      title: `${vType === 'medical' ? '🏥 Medical' : '🆕 Salon'} Approval Request: ${salon.name}`,
      body: `${owner.name} (${owner.phone}, ${owner.email}) requested ${plan.name}. Call/send payment link & approve.`,
      type: 'info',
    });

    broadcast('salon:updated', { salonId: String(salon._id), request: true });

    res.status(201).json({
      pending: true,
      message:
        'Your registration request has been sent to Super Admin. You will receive payment details & an approval email before signing in.',
      salon: { _id: salon._id, name: salon.name, slug: salon.slug, businessType: vType, approvalStatus: 'pending' },
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Registration request failed' });
  }
});

// Customer Signup — ALLOWED ONLY via a Salon QR / Salon-Specific URL (NOT on main website!)
app.post('/api/auth/register-customer', async (req, res) => {
  try {
    const { name, phone, email, password, salonSlug } = req.body || {};
    if (!salonSlug) {
      return res.status(403).json({
        error: 'Customer signup is only available through a salon QR code or salon link. Please login on the main website.',
      });
    }
    if (!name || !phone || !password) {
      return res.status(400).json({ error: 'Name, mobile number & password are required' });
    }

    const salon = await Salon.findOne({ slug: String(salonSlug).toLowerCase(), active: true, approvalStatus: { $nin: ['pending', 'rejected'] } });
    if (!salon) return res.status(404).json({ error: 'Invalid or inactive salon link' });

    const cleanPhone = String(phone).trim();
    const existingPhone = await User.findOne({ phone: cleanPhone, role: 'customer', isGuest: false });
    if (existingPhone) {
      // Allow joining this salon seamlessly after password verify!
      const ok = await bcrypt.compare(String(password), existingPhone.passwordHash || '');
      if (!ok) {
        return res.status(409).json({
          error: 'Account already exists with this mobile number. Please switch to Login with your password.',
        });
      }
      if (!existingPhone.allowedSalonIds.some((id) => String(id) === String(salon._id))) {
        existingPhone.allowedSalonIds.push(salon._id);
        await existingPhone.save();
      }
      return res.json({
        token: signToken(existingPhone),
        user: { _id: existingPhone._id, role: 'customer', name: existingPhone.name, phone: existingPhone.phone, allowedSalonIds: existingPhone.allowedSalonIds },
      });
    }

    const emailClean = email ? String(email).toLowerCase().trim() : undefined;
    if (emailClean && (await User.exists({ email: emailClean }))) {
      return res.status(409).json({ error: 'Email already in use.' });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const user = await User.create({
      role: 'customer',
      name: String(name).trim(),
      phone: cleanPhone,
      ...(emailClean ? { email: emailClean } : {}),
      passwordHash,
      salonId: salon._id,
      allowedSalonIds: [salon._id],
      isGuest: false,
    });
    res.status(201).json({
      token: signToken(user),
      user: { _id: user._id, role: user.role, name: user.name, phone: user.phone, allowedSalonIds: user.allowedSalonIds },
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Signup failed' });
  }
});

// Guest Customer QR Quick Join (requires salonSlug!)
app.post('/api/auth/guest-customer', async (req, res) => {
  const { name, phone, salonSlug } = req.body || {};
  if (!name || !phone || !salonSlug) return res.status(400).json({ error: 'Salon QR link, name & phone are required' });
  const salon = await Salon.findOne({ slug: String(salonSlug).toLowerCase(), active: true, approvalStatus: { $nin: ['pending', 'rejected'] } });
  if (!salon) return res.status(404).json({ error: 'Salon not found' });

  const user = await User.create({
    role: 'customer',
    name: String(name).trim(),
    phone: String(phone).trim(),
    salonId: salon._id,
    allowedSalonIds: [salon._id],
    isGuest: true,
  });
  res.status(201).json({
    token: signToken(user),
    user: { _id: user._id, role: user.role, name: user.name, phone: user.phone, allowedSalonIds: user.allowedSalonIds, isGuest: true },
  });
});

// Karigar Login (Salon + Registered Phone + 4-digit PIN set by Owner)
app.post('/api/auth/login-karigar', async (req, res) => {
  const { salonId, phone, pin } = req.body || {};
  if (!salonId || !phone || !pin) {
    return res.status(400).json({ error: 'Salon, mobile number & 4-digit PIN are required' });
  }
  const query = mongoose.isValidObjectId(salonId) ? { _id: salonId } : { slug: String(salonId).toLowerCase() };
  const salon = await Salon.findOne(query);
  if (!salon) return res.status(404).json({ error: 'Salon not found' });
  if (!salon.active || salon.approvalStatus === 'rejected') {
    return res.status(403).json({ error: 'Please connect the app owner, your link expired.', code: 'SALON_PAUSED' });
  }
  if (salon.approvalStatus === 'pending') {
    return res.status(403).json({ error: 'Your salon is pending Super Admin approval.' });
  }

  const karigar = await Karigar.findOne({ salonId: salon._id, phone: String(phone).trim() });
  if (!karigar) return res.status(401).json({ error: 'Employee mobile number not registered in this salon' });

  const ok = await bcrypt.compare(String(pin).trim(), karigar.loginPinHash);
  if (!ok) return res.status(401).json({ error: 'Incorrect 4-digit PIN' });

  let user = await User.findOne({ role: 'karigar', karigarId: karigar._id });
  if (!user) {
    user = await User.create({
      role: 'karigar',
      name: karigar.name,
      phone: karigar.phone,
      salonId: salon._id,
      karigarId: karigar._id,
    });
  }
  res.json({
    token: signToken(user),
    user: {
      _id: user._id,
      role: 'karigar',
      name: karigar.name,
      phone: karigar.phone,
      salonId: salon._id,
      businessType: salon.businessType === 'medical' ? 'medical' : 'salon',
      karigarId: karigar._id,
    },
  });
});

// ==================== SUPER ADMIN ROUTES ====================
app.get('/api/admin/overview', auth(['super_admin']), async (_req, res) => {
  const [plans, salons, notifications, emailLogs] = await Promise.all([
    Plan.find().sort({ sortOrder: 1, priceMonthly: 1 }).lean(),
    Salon.find().populate('planId').sort({ createdAt: -1 }).lean(),
    Notification.find({ target: 'super_admin' }).sort({ createdAt: -1 }).limit(15).lean(),
    EmailLog.find().sort({ createdAt: -1 }).limit(15).lean(),
  ]);

  const enrichedSalons = await Promise.all(
    salons.map(async (s) => {
      const [karigarCount, serviceCount, completedCount] = await Promise.all([
        Karigar.countDocuments({ salonId: s._id }),
        Service.countDocuments({ salonId: s._id }),
        Ticket.countDocuments({ salonId: s._id, status: 'completed' }),
      ]);
      return {
        ...s,
        businessType: s.businessType === 'medical' ? 'medical' : 'salon',
        effectivePriceMonthly: getEffectivePrice(s.planId, s),
        effectiveFeatures: getEffectiveFeatures(s.planId, s),
        stats: { karigarCount, serviceCount, completedCount },
      };
    })
  );

  const approvedActive = enrichedSalons.filter((s) => s.active && s.approvalStatus === 'approved');
  const pendingRequests = enrichedSalons.filter((s) => s.approvalStatus === 'pending');

  res.json({
    kpis: {
      totalSalons: enrichedSalons.length,
      salonCount: enrichedSalons.filter((s) => s.businessType !== 'medical').length,
      medicalCount: enrichedSalons.filter((s) => s.businessType === 'medical').length,
      activeSalons: approvedActive.length,
      pendingRequests: pendingRequests.length,
      totalMrr: approvedActive.reduce((sum, s) => sum + s.effectivePriceMonthly, 0),
      totalBookings: enrichedSalons.reduce((sum, s) => sum + (s.totalBookingsLifetime || 0), 0),
      dueCount: enrichedSalons.filter((s) => s.paymentDue || s.approvalStatus === 'pending').length,
    },
    plans,
    salons: enrichedSalons,
    pendingRequests,
    notifications,
    emailLogs,
  });
});

app.post('/api/admin/plans', auth(['super_admin']), async (req, res) => {
  const { code, name, description, priceMonthly, trialDays, maxKarigars, features } = req.body || {};
  if (!code || !name) return res.status(400).json({ error: 'Plan code & name required' });
  const plan = await Plan.create({
    code: slugify(code),
    name: String(name).trim(),
    description: String(description || ''),
    priceMonthly: Number(priceMonthly) || 0,
    trialDays: Number(trialDays) || 14,
    maxKarigars: Number(maxKarigars) || 5,
    features: features || {},
    sortOrder: 99,
  });
  broadcast('plans:updated', {});
  res.status(201).json({ plan });
});

app.patch('/api/admin/plans/:planId', auth(['super_admin']), async (req, res) => {
  const { name, description, priceMonthly, trialDays, maxKarigars, active, features } = req.body || {};
  const plan = await Plan.findById(req.params.planId);
  if (!plan) return res.status(404).json({ error: 'Plan not found' });
  if (name !== undefined) plan.name = String(name).trim();
  if (description !== undefined) plan.description = String(description);
  if (priceMonthly !== undefined) plan.priceMonthly = Math.max(0, Number(priceMonthly) || 0);
  if (trialDays !== undefined) plan.trialDays = Math.max(0, Number(trialDays) || 0);
  if (maxKarigars !== undefined) plan.maxKarigars = Math.max(1, Number(maxKarigars) || 1);
  if (active !== undefined) plan.active = Boolean(active);
  if (features && typeof features === 'object') {
    plan.features = { ...(plan.features.toObject ? plan.features.toObject() : plan.features), ...features };
  }
  await plan.save();
  broadcast('plans:updated', { planId: String(plan._id) });
  res.json({ plan });
});

// Super Admin adds Salon OR Hospital/Medical directly (pre-approved!)
app.post('/api/admin/salons', auth(['super_admin']), async (req, res) => {
  try {
    const { salonName, ownerName, ownerEmail, phone, password, city, address, planId, customPriceMonthly, businessType } = req.body || {};
    const vType = businessType === 'medical' ? 'medical' : 'salon';
    const vLabel = vType === 'medical' ? 'Hospital / Medical' : 'Salon';
    if (!salonName || !ownerName || !ownerEmail || !phone || !password) {
      return res.status(400).json({ error: `${vLabel} name, owner name, email, phone & password are required` });
    }
    const emailClean = String(ownerEmail).toLowerCase().trim();
    if (await User.exists({ email: emailClean })) return res.status(409).json({ error: 'Owner email is already registered' });

    const plan =
      (planId ? await Plan.findById(planId) : null) ||
      (await Plan.findOne({ code: 'demo' })) ||
      (await Plan.findOne({ active: true }).sort({ sortOrder: 1 }));
    if (!plan) return res.status(400).json({ error: 'Please create a subscription plan first' });

    const baseSlug = slugify(salonName);
    let slug = baseSlug;
    let suffix = 1;
    while (await Salon.exists({ slug })) slug = `${baseSlug}-${suffix++}`;

    const passwordHash = await bcrypt.hash(String(password), 10);
    const owner = await User.create({ role: 'owner', name: String(ownerName).trim(), email: emailClean, phone: String(phone).trim(), passwordHash });

    const now = new Date();
    const renewal = computeRenewalDate(plan, now);
    const salon = await Salon.create({
      slug,
      businessType: vType,
      name: String(salonName).trim(),
      ownerId: owner._id,
      ownerName: owner.name,
      ownerEmail: owner.email,
      phone: owner.phone,
      city: String(city || '').trim(),
      address: String(address || '').trim(),
      shopStatus: 'closed',
      approvalStatus: 'approved',
      approvedAt: now,
      active: true,
      paymentDue: false,
      lastTokenDate: getIstDateStr(now),
      planId: plan._id,
      customPriceMonthly: customPriceMonthly !== undefined && customPriceMonthly !== '' && customPriceMonthly !== null ? Number(customPriceMonthly) : null,
      trialEndsAt: plan.code === 'demo' || Number(plan.priceMonthly) === 0 ? renewal : null,
      renewalDate: renewal,
    });
    owner.salonId = salon._id;
    await owner.save();

    const appUrl = getPublicAppUrl(req);
    const emailSubject = `Welcome to Baari-Baari — ${salon.name} (${vLabel}) is Approved!`;
    const emailBody = `Hi ${owner.name},\n\nYour ${vLabel.toLowerCase()} "${salon.name}" has been created and approved on Baari-Baari.\n\nOwner Login: ${appUrl}\nYour Dedicated QR/Customer Link: ${appUrl}/?salon=${salon.slug}\nPlan: ${plan.name}\nNext Renewal: ${renewal.toISOString().slice(0, 10)}\n\nThank you,\nBaari-Baari Team`;
    const emailLog = await sendEmail({
      to: owner.email,
      subject: emailSubject,
      body: emailBody,
      salonId: salon._id,
    });

    broadcast('salon:updated', { salonId: String(salon._id) });
    res.status(201).json({
      salon,
      emailStatus: emailLog?.status || 'logged',
      emailTo: owner.email,
      emailSubject,
      emailBody,
      mailtoUrl: buildMailtoUrl(owner.email, emailSubject, emailBody),
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to add salon' });
  }
});

// Approve Pending Salon Request & Send Approval Email!
app.post('/api/admin/salons/:salonId/approve', auth(['super_admin']), async (req, res) => {
  const salon = await Salon.findById(req.params.salonId).populate('planId');
  if (!salon) return res.status(404).json({ error: 'Salon not found' });

  const now = new Date();
  const isFreePlan = !salon.planId || salon.planId.code === 'demo' || Number(salon.planId.priceMonthly) === 0;
  const markPaid = req.body?.markPaid === true || isFreePlan;
  const renewal = computeRenewalDate(salon.planId, now);
  salon.approvalStatus = 'approved';
  salon.approvedAt = now;
  salon.active = true;
  salon.paymentDue = !markPaid;
  salon.lastTokenDate = salon.lastTokenDate || getIstDateStr(now);
  salon.approvalNote = String(req.body?.note || '');
  salon.trialEndsAt = isFreePlan ? renewal : null;
  salon.renewalDate = renewal;
  await salon.save();

  const appUrl = getPublicAppUrl(req);
  const salonUrl = `${appUrl}/?salon=${salon.slug}`;
  const vLabel = salon.businessType === 'medical' ? 'Hospital / Medical' : 'Salon';
  const emailSubject = `Your ${vLabel} Request is Approved — ${salon.name} | Baari-Baari`;
  const emailBody = `Congratulations ${salon.ownerName}!\n\nYour registration request for "${salon.name}" (${vLabel}) has been APPROVED by Super Admin.\n\nYou can now log in to your Dashboard:\n${appUrl}\n\nYour dedicated Page / QR Link:\n${salonUrl}\n\nPlan: ${salon.planId?.name || 'Approved'}\nNext Renewal: ${renewal.toISOString().slice(0, 10)}\n\nWelcome to Baari-Baari!`;
  const emailLog = await sendEmail({
    to: salon.ownerEmail,
    subject: emailSubject,
    body: emailBody,
    salonId: salon._id,
  });

  broadcast('salon:updated', { salonId: String(salon._id) });
  res.json({
    ok: true,
    salon,
    salonUrl,
    emailStatus: emailLog?.status || 'logged',
    emailTo: salon.ownerEmail,
    emailSubject,
    emailBody,
    mailtoUrl: buildMailtoUrl(salon.ownerEmail, emailSubject, emailBody),
  });
});

app.post('/api/admin/salons/:salonId/reject', auth(['super_admin']), async (req, res) => {
  const salon = await Salon.findById(req.params.salonId);
  if (!salon) return res.status(404).json({ error: 'Salon not found' });
  salon.approvalStatus = 'rejected';
  salon.active = false;
  salon.approvalNote = String(req.body?.note || 'Please contact Super Admin for verification.');
  await salon.save();

  const vLabel = salon.businessType === 'medical' ? 'Hospital / Medical' : 'Salon';
  const emailSubject = `${vLabel} Registration Update — ${salon.name}`;
  const emailBody = `Hi ${salon.ownerName},\n\nYour registration request for "${salon.name}" (${vLabel}) could not be approved at this time.\nReason: ${salon.approvalNote}\n\nPlease contact our team for assistance.`;
  const emailLog = await sendEmail({
    to: salon.ownerEmail,
    subject: emailSubject,
    body: emailBody,
    salonId: salon._id,
  });

  broadcast('salon:updated', { salonId: String(salon._id) });
  res.json({
    ok: true,
    salon,
    emailStatus: emailLog?.status || 'logged',
    emailTo: salon.ownerEmail,
    emailSubject,
    emailBody,
    mailtoUrl: buildMailtoUrl(salon.ownerEmail, emailSubject, emailBody),
  });
});

app.delete('/api/admin/salons/:salonId', auth(['super_admin']), async (req, res) => {
  try {
    const salon = await Salon.findById(req.params.salonId);
    if (!salon) return res.status(404).json({ error: 'Salon not found' });
    const salonId = salon._id;
    await Promise.all([
      Ticket.deleteMany({ salonId }),
      SwapSuggestion.deleteMany({ salonId }),
      Notification.deleteMany({ salonId }),
      LeaveRequest.deleteMany({ salonId }),
      Holiday.deleteMany({ salonId }),
      Service.deleteMany({ salonId }),
      Karigar.deleteMany({ salonId }),
      EmailLog.deleteMany({ salonId }),
      User.deleteMany({ salonId, role: { $in: ['owner', 'karigar'] } }),
      Salon.deleteOne({ _id: salonId }),
    ]);
    broadcast('salon:updated', { salonId: String(salonId), deleted: true });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/admin/salons/:salonId', auth(['super_admin']), async (req, res) => {
  const salon = await Salon.findById(req.params.salonId);
  if (!salon) return res.status(404).json({ error: 'Salon not found' });
  const wasActive = salon.active;
  const { name, ownerName, ownerEmail, phone, city, address, active, planId, customPriceMonthly, paymentDue, renewalDate, renewOneMonth, featureOverrides, businessType } = req.body || {};
  if (businessType === 'salon' || businessType === 'medical') salon.businessType = businessType;
  if (name !== undefined && String(name).trim()) salon.name = String(name).trim();
  if (ownerName !== undefined && String(ownerName).trim()) salon.ownerName = String(ownerName).trim();
  if (ownerEmail !== undefined && String(ownerEmail).trim()) {
    const cleanEmail = String(ownerEmail).toLowerCase().trim();
    if (cleanEmail !== salon.ownerEmail && (await User.exists({ email: cleanEmail, _id: { $ne: salon.ownerId } }))) {
      return res.status(409).json({ error: 'Owner email is already in use' });
    }
    salon.ownerEmail = cleanEmail;
  }
  if (phone !== undefined && String(phone).trim()) salon.phone = String(phone).trim();
  if (city !== undefined) salon.city = String(city).trim();
  if (address !== undefined) salon.address = String(address).trim();
  if (active !== undefined) salon.active = Boolean(active);
  if (planId) salon.planId = planId;
  if (customPriceMonthly !== undefined) salon.customPriceMonthly = customPriceMonthly === null || customPriceMonthly === '' ? null : Number(customPriceMonthly);
  if (paymentDue !== undefined) salon.paymentDue = Boolean(paymentDue);
  if (renewOneMonth) {
    const now = new Date();
    const currentRenewal = salon.renewalDate && new Date(salon.renewalDate) > now ? new Date(salon.renewalDate) : now;
    salon.renewalDate = addOneMonth(currentRenewal);
    salon.paymentDue = false;
  } else if (renewalDate) {
    salon.renewalDate = new Date(renewalDate);
  }
  if (featureOverrides !== undefined && typeof featureOverrides === 'object') {
    salon.featureOverrides = featureOverrides;
    salon.markModified('featureOverrides');
  }
  await salon.save();
  if (salon.ownerId) {
    await User.updateOne({ _id: salon.ownerId }, { $set: { name: salon.ownerName, email: salon.ownerEmail, phone: salon.phone } });
  }
  if (wasActive && !salon.active) {
    broadcast('salon:paused', {
      salonId: String(salon._id),
      message: 'Please connect the app owner, your link expired.',
    });
  }
  broadcast('salon:updated', { salonId: String(salon._id) });
  res.json({ salon });
});

// ==================== OWNER / SALON ADMIN ROUTES ====================
app.get('/api/owner/dashboard', auth(['owner']), async (req, res) => {
  const salon = await Salon.findById(req.user.salonId).populate('planId').lean();
  if (!salon) return res.status(404).json({ error: 'Salon not found' });

  const features = getEffectiveFeatures(salon.planId, salon);
  const startOfToday = getStartOfToday();

  const [services, karigars, holidays, leaves, activeTickets, todayCompleted, swaps, notifications, salonCustomers, dailySummaries, archivedFeedbacks, customerStats] = await Promise.all([
    Service.find({ salonId: salon._id }).sort({ createdAt: 1 }).lean(),
    Karigar.find({ salonId: salon._id }).select('-loginPinHash').sort({ createdAt: 1 }).lean(),
    Holiday.find({ salonId: salon._id }).sort({ date: 1 }).lean(),
    LeaveRequest.find({ salonId: salon._id }).populate('karigarId', 'name').sort({ createdAt: -1 }).lean(),
    Ticket.find({ salonId: salon._id, status: { $in: ['waiting', 'in_service'] } }).sort({ queueOrderAt: 1, createdAt: 1 }).lean(),
    Ticket.find({ salonId: salon._id, status: 'completed', completedAt: { $gte: startOfToday } }).sort({ completedAt: -1 }).lean(),
    SwapSuggestion.find({ salonId: salon._id, status: 'pending' }).sort({ createdAt: -1 }).lean(),
    Notification.find({ salonId: salon._id, target: 'owner' }).sort({ createdAt: -1 }).limit(15).lean(),
    // Strict salon customer isolation: ONLY customers linked to THIS salon!
    User.find({ role: 'customer', $or: [{ allowedSalonIds: salon._id }, { createdBySalonId: salon._id }, { salonId: salon._id }] })
      .select('name phone email isGuest createdAt createdBySalonId')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
    DailySummary.find({ salonId: salon._id }).sort({ date: -1 }).limit(30).lean(),
    Feedback.find({ salonId: salon._id }).sort({ ratedAt: -1, salonRatedAt: -1 }).limit(80).lean(),
    CustomerSalonStat.find({ salonId: salon._id }).lean(),
  ]);

  const pendingCash = await Ticket.find({
    salonId: salon._id,
    paymentMethod: { $in: ['cash', 'cash_now'] },
    paymentStatus: 'pending_approval',
    status: { $ne: 'cancelled' },
  }).lean();

  const liveRatedTickets = await Ticket.find({
    salonId: salon._id,
    $or: [{ rating: { $ne: null } }, { salonRating: { $ne: null } }],
  })
    .sort({ ratedAt: -1, salonRatedAt: -1 })
    .limit(60)
    .lean();

  // Merge live rated tickets + permanently archived Feedback docs (dedup by ticketId)
  const feedbackMap = new Map();
  for (const fb of archivedFeedbacks) {
    feedbackMap.set(String(fb.ticketId || fb._id), fb);
  }
  for (const tk of liveRatedTickets) {
    feedbackMap.set(String(tk._id), tk);
  }
  const ratedTickets = [...feedbackMap.values()].slice(0, 80);

  const byKarigar = await Promise.all(
    karigars.map(async (k) => {
      const doneToday = todayCompleted.filter((t) => String(t.karigarId) === String(k._id));
      const revenue = doneToday.reduce((s, t) => s + t.totalPrice, 0);
      return {
        karigarId: k._id,
        name: k.name,
        completedCount: doneToday.length,
        lifetimeCount: Math.max(k.totalCuttingsLifetime || 0, doneToday.length),
        revenue,
        commission: Math.round((revenue * k.commissionPercent) / 100),
      };
    })
  );

  // Enrich customer directory combining permanent CustomerSalonStat + today's live completed tickets
  const statMap = new Map(customerStats.map((cs) => [String(cs.customerId), cs]));
  const startOfTodayMs = startOfToday.getTime();
  const customers = await Promise.all(
    salonCustomers.map(async (c) => {
      const archived = statMap.get(String(c._id)) || { visits: 0, totalSpent: 0 };
      const todayCTickets = todayCompleted.filter((t) => String(t.customerId) === String(c._id) && t.completedAt && new Date(t.completedAt).getTime() >= startOfTodayMs);
      return {
        ...c,
        visits: archived.visits + todayCTickets.length,
        totalSpent: archived.totalSpent + todayCTickets.reduce((s, x) => s + x.totalPrice, 0),
      };
    })
  );

  const oldTicketCount = await Ticket.countDocuments({
    salonId: salon._id,
    status: { $in: ['completed', 'cancelled', 'no_show'] },
    updatedAt: { $lt: startOfToday },
  });

  res.json({
    salon: { ...salon, effectivePriceMonthly: getEffectivePrice(salon.planId, salon), features },
    services,
    karigars,
    holidays,
    leaves,
    activeTickets,
    todayCompleted,
    pendingCash,
    ratedTickets,
    swaps,
    notifications,
    customers,
    dailySummaries,
    oldTicketCount,
    stats: {
      inServiceCount: activeTickets.filter((t) => t.status === 'in_service').length,
      waitingCount: activeTickets.filter((t) => t.status === 'waiting').length,
      completedCount: todayCompleted.length,
      totalRevenue: todayCompleted.reduce((s, t) => s + t.totalPrice, 0),
      upiRevenue: todayCompleted.filter((t) => t.paymentMethod === 'upi_qr' && t.paymentStatus === 'paid').reduce((s, t) => s + t.totalPrice, 0),
      cashApproved: todayCompleted.filter((t) => (t.paymentMethod === 'cash' || t.paymentMethod === 'cash_now') && t.paymentStatus === 'paid').reduce((s, t) => s + t.totalPrice, 0),
      pendingCashAmount: pendingCash.reduce((s, t) => s + t.totalPrice, 0),
      byKarigar,
    },
  });
});

// Clickable Employee Profile Details (lifetime cuttings, today earnings, ALL private ratings & feedbacks!)
app.get('/api/owner/karigars/:id/details', auth(['owner']), async (req, res) => {
  const k = await Karigar.findOne({ _id: req.params.id, salonId: req.user.salonId }).select('-loginPinHash').lean();
  if (!k) return res.status(404).json({ error: 'Employee not found' });

  const startOfToday = getStartOfToday();
  const [liveCompleted, archivedFeedbacks, summaries, leaves] = await Promise.all([
    Ticket.find({ salonId: req.user.salonId, karigarId: k._id, status: 'completed' }).sort({ completedAt: -1 }).lean(),
    Feedback.find({ salonId: req.user.salonId, karigarId: k._id, rating: { $ne: null } }).sort({ ratedAt: -1 }).lean(),
    DailySummary.find({ salonId: req.user.salonId, 'byKarigar.karigarId': k._id }).lean(),
    LeaveRequest.find({ salonId: req.user.salonId, karigarId: k._id }).sort({ createdAt: -1 }).lean(),
  ]);

  const todayDone = liveCompleted.filter((t) => t.completedAt && new Date(t.completedAt) >= startOfToday);
  const archivedRev = summaries.reduce((sum, ds) => {
    const row = (ds.byKarigar || []).find((b) => String(b.karigarId) === String(k._id));
    return sum + (row?.revenue || 0);
  }, 0);
  const archivedCount = summaries.reduce((sum, ds) => {
    const row = (ds.byKarigar || []).find((b) => String(b.karigarId) === String(k._id));
    return sum + (row?.completedCount || 0);
  }, 0);

  const fbMap = new Map();
  for (const fb of archivedFeedbacks) {
    fbMap.set(String(fb.ticketId || fb._id), {
      _id: fb._id,
      tokenNumber: fb.tokenNumber,
      customerName: fb.customerName,
      customerPhone: fb.customerPhone,
      rating: fb.rating,
      reviewText: fb.reviewText,
      ratedAt: fb.ratedAt,
      services: fb.servicesSummary || '',
    });
  }
  for (const t of liveCompleted.filter((x) => x.rating != null)) {
    fbMap.set(String(t._id), {
      _id: t._id,
      tokenNumber: t.tokenNumber,
      customerName: t.customerName,
      customerPhone: t.customerPhone,
      rating: t.rating,
      reviewText: t.reviewText,
      ratedAt: t.ratedAt,
      services: t.serviceSnapshots?.map((s) => s.name).join(', ') || '',
    });
  }

  res.json({
    karigar: k,
    todayCount: todayDone.length,
    todayRevenue: todayDone.reduce((s, t) => s + t.totalPrice, 0),
    lifetimeCount: Math.max(k.totalCuttingsLifetime || 0, archivedCount + liveCompleted.length),
    lifetimeRevenue: archivedRev + liveCompleted.reduce((s, t) => s + t.totalPrice, 0),
    feedbacks: [...fbMap.values()],
    leaves,
  });
});

// Owner manually triggers MongoDB garbage cleanup (rolls up cash flow, ratings & customer stats, deletes old tokens!)
app.post('/api/owner/cleanup', auth(['owner']), async (req, res) => {
  try {
    const result = await runGarbageCleanup({ salonId: req.user.salonId });
    broadcast('salon:updated', { salonId: String(req.user.salonId) });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Cleanup failed' });
  }
});

// Owner creates (or links existing) customer account strictly to THIS salon!
app.post('/api/owner/customers', auth(['owner']), async (req, res) => {
  try {
    const { name, phone, email } = req.body || {};
    const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10) || String(phone || '').trim();
    if (!name || !cleanPhone || cleanPhone.replace(/\D/g, '').length < 10) {
      return res.status(400).json({ error: 'Customer name and valid 10-digit mobile number are required' });
    }

    const salon = await Salon.findById(req.user.salonId).lean();
    if (!salon) return res.status(404).json({ error: 'Salon not found' });
    const inviteUrl = `${getPublicAppUrl(req)}/?salon=${salon.slug}`;

    let existing = await User.findOne({ role: 'customer', phone: cleanPhone, isGuest: false });
    if (existing) {
      const alreadyLinked = (existing.allowedSalonIds || []).some((id) => String(id) === String(salon._id));
      if (!alreadyLinked) {
        existing.allowedSalonIds = [...(existing.allowedSalonIds || []), salon._id];
        await existing.save();
      }
      return res.json({
        customer: { _id: existing._id, name: existing.name, phone: existing.phone, email: existing.email },
        credentials: {
          name: existing.name,
          phone: existing.phone,
          password: null,
          isNew: false,
          alreadyLinked,
          inviteUrl,
        },
      });
    }

    const rawPassword = generatePassword();
    const emailClean = email ? String(email).toLowerCase().trim() : undefined;
    if (emailClean && (await User.exists({ email: emailClean }))) {
      return res.status(409).json({ error: 'Email is already in use by another account' });
    }

    const created = await User.create({
      role: 'customer',
      name: String(name).trim(),
      phone: cleanPhone,
      ...(emailClean ? { email: emailClean } : {}),
      passwordHash: await bcrypt.hash(rawPassword, 10),
      salonId: salon._id,
      createdBySalonId: salon._id,
      allowedSalonIds: [salon._id],
      isGuest: false,
    });

    broadcast('salon:updated', { salonId: String(salon._id) });
    res.status(201).json({
      customer: { _id: created._id, name: created.name, phone: created.phone, email: created.email },
      credentials: {
        name: created.name,
        phone: created.phone,
        password: rawPassword,
        isNew: true,
        alreadyLinked: false,
        inviteUrl,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to create customer' });
  }
});

app.post('/api/owner/customers/:id/reset-password', auth(['owner']), async (req, res) => {
  const customer = await User.findOne({
    _id: req.params.id,
    role: 'customer',
    $or: [{ allowedSalonIds: req.user.salonId }, { createdBySalonId: req.user.salonId }],
  });
  if (!customer) return res.status(404).json({ error: 'Customer not found in your salon' });
  const newPassword = generatePassword();
  customer.passwordHash = await bcrypt.hash(newPassword, 10);
  customer.isGuest = false;
  await customer.save();
  res.json({ generatedPassword: newPassword, phone: customer.phone, name: customer.name });
});

app.delete('/api/owner/customers/:id', auth(['owner']), async (req, res) => {
  try {
    const salonId = req.user.salonId;
    const customer = await User.findOne({
      _id: req.params.id,
      role: 'customer',
      $or: [{ allowedSalonIds: salonId }, { createdBySalonId: salonId }, { salonId }],
    });
    if (!customer) return res.status(404).json({ error: 'Customer not found in your salon' });

    // Remove any waiting tokens for this customer in THIS salon
    await Ticket.deleteMany({ salonId, customerId: customer._id, status: 'waiting' });

    const remainingSalons = (customer.allowedSalonIds || []).filter((id) => String(id) !== String(salonId));
    const belongsToOtherSalon = remainingSalons.length > 0;
    const createdByOther = customer.createdBySalonId && String(customer.createdBySalonId) !== String(salonId);

    if (!belongsToOtherSalon && !createdByOther) {
      await User.deleteOne({ _id: customer._id });
    } else {
      customer.allowedSalonIds = remainingSalons;
      if (String(customer.salonId) === String(salonId)) {
        customer.salonId = remainingSalons[0] || null;
      }
      if (String(customer.createdBySalonId) === String(salonId)) {
        customer.createdBySalonId = remainingSalons[0] || null;
      }
      await customer.save();
    }

    broadcast('queue:updated', { salonId: String(salonId) });
    broadcast('salon:updated', { salonId: String(salonId) });
    res.json({ ok: true, deletedAccount: !belongsToOtherSalon && !createdByOther });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to delete customer' });
  }
});

app.patch('/api/owner/salon', auth(['owner']), async (req, res) => {
  const salon = await Salon.findById(req.user.salonId);
  if (!salon) return res.status(404).json({ error: 'Salon not found' });
  const { name, ownerName, phone, shopStatus, address, city, settings, location } = req.body || {};
  if (name !== undefined && String(name).trim()) salon.name = String(name).trim();
  if (ownerName !== undefined && String(ownerName).trim()) salon.ownerName = String(ownerName).trim();
  if (phone !== undefined && String(phone).trim()) salon.phone = String(phone).trim();
  if (shopStatus && ['open', 'break', 'closed'].includes(shopStatus)) {
    salon.shopStatus = shopStatus;
    if (shopStatus === 'open') ensureDailyTokenReset(salon);
  }
  if (address !== undefined) salon.address = String(address).trim();
  if (city !== undefined) salon.city = String(city).trim();
  if (location && typeof location.lat === 'number' && typeof location.lng === 'number') salon.location = { lat: location.lat, lng: location.lng };
  if (settings && typeof settings === 'object') salon.settings = { ...salon.settings.toObject(), ...settings };
  await salon.save();
  if (ownerName || phone) {
    const patch = {};
    if (ownerName && String(ownerName).trim()) patch.name = salon.ownerName;
    if (phone && String(phone).trim()) patch.phone = salon.phone;
    await User.updateOne({ _id: req.user.sub }, { $set: patch });
  }
  broadcast('salon:updated', { salonId: String(salon._id) });
  res.json({ salon });
});

// Services CRUD
app.post('/api/owner/services', auth(['owner']), async (req, res) => {
  const { name, nameHi, price, durationMin, category } = req.body || {};
  if (!name || price === undefined || durationMin === undefined) return res.status(400).json({ error: 'Service name, price & duration are required' });
  const service = await Service.create({
    salonId: req.user.salonId,
    name: String(name).trim(),
    nameHi: String(nameHi || '').trim(),
    price: Math.max(0, Number(price)),
    durationMin: Math.max(1, Number(durationMin)),
    category: category || 'hair',
  });
  broadcast('salon:updated', { salonId: req.user.salonId });
  res.status(201).json({ service });
});

app.patch('/api/owner/services/:id', auth(['owner']), async (req, res) => {
  const service = await Service.findOne({ _id: req.params.id, salonId: req.user.salonId });
  if (!service) return res.status(404).json({ error: 'Service not found' });
  const { name, nameHi, price, durationMin, active } = req.body || {};
  if (name !== undefined) service.name = String(name).trim();
  if (nameHi !== undefined) service.nameHi = String(nameHi).trim();
  if (price !== undefined) service.price = Math.max(0, Number(price));
  if (durationMin !== undefined) service.durationMin = Math.max(1, Number(durationMin));
  if (active !== undefined) service.active = Boolean(active);
  await service.save();
  broadcast('salon:updated', { salonId: req.user.salonId });
  res.json({ service });
});

app.delete('/api/owner/services/:id', auth(['owner']), async (req, res) => {
  await Service.deleteOne({ _id: req.params.id, salonId: req.user.salonId });
  broadcast('salon:updated', { salonId: req.user.salonId });
  res.json({ ok: true });
});

// Karigars CRUD
app.post('/api/owner/karigars', auth(['owner']), async (req, res) => {
  try {
    const salon = await Salon.findById(req.user.salonId).populate('planId');
    const currentCount = await Karigar.countDocuments({ salonId: salon._id });
    if (salon.planId?.maxKarigars && currentCount >= salon.planId.maxKarigars) {
      return res.status(403).json({ error: `Plan limit reached (${salon.planId.maxKarigars} employees on ${salon.planId.name}).` });
    }
    const { name, phone, specialty, commissionPercent, leaveBalance, pin } = req.body || {};
    if (!name || !phone || !pin) return res.status(400).json({ error: 'Name, phone & 4-digit PIN are required' });
    const palette = ['#C2410C', '#0F766E', '#B45309', '#6D28D9', '#0369A1', '#BE123C'];
    const karigar = await Karigar.create({
      salonId: req.user.salonId,
      name: String(name).trim(),
      phone: String(phone).trim(),
      specialty: String(specialty || 'Hair & Grooming').trim(),
      commissionPercent: Number(commissionPercent ?? salon.settings?.defaultCommissionPercent ?? 30),
      leaveBalance: Number(leaveBalance ?? 12),
      avatarColor: palette[currentCount % palette.length],
      loginPinHash: await bcrypt.hash(String(pin).trim(), 10),
    });
    broadcast('salon:updated', { salonId: req.user.salonId });
    res.status(201).json({ karigar: { ...karigar.toObject(), loginPinHash: undefined } });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Employee with this phone already exists in your salon' });
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/owner/karigars/:id', auth(['owner']), async (req, res) => {
  try {
    const k = await Karigar.findOne({ _id: req.params.id, salonId: req.user.salonId });
    if (!k) return res.status(404).json({ error: 'Employee not found' });
    const { name, phone, specialty, status, leaveBalance, commissionPercent, newPin } = req.body || {};
    if (name !== undefined && String(name).trim()) k.name = String(name).trim();
    if (phone !== undefined && String(phone).trim()) k.phone = String(phone).trim();
    if (specialty !== undefined) k.specialty = String(specialty).trim();
    if (status && ['available', 'busy', 'break', 'offline', 'on_leave'].includes(status)) {
      k.status = status;
      k.availableToday = status === 'available' || status === 'busy';
      if (status === 'on_leave') k.checkedInToday = false;
    }
    if (leaveBalance !== undefined) k.leaveBalance = Math.max(0, Number(leaveBalance));
    if (commissionPercent !== undefined) k.commissionPercent = Math.max(0, Number(commissionPercent));
    if (newPin && String(newPin).trim().length >= 4) k.loginPinHash = await bcrypt.hash(String(newPin).trim(), 10);
    await k.save();
    await User.updateOne({ karigarId: k._id, role: 'karigar' }, { $set: { name: k.name, phone: k.phone } });
    broadcast('salon:updated', { salonId: req.user.salonId });
    res.json({ karigar: { ...k.toObject(), loginPinHash: undefined } });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Another employee already uses this mobile number' });
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/owner/karigars/:id', auth(['owner']), async (req, res) => {
  const k = await Karigar.findOne({ _id: req.params.id, salonId: req.user.salonId });
  if (!k) return res.status(404).json({ error: 'Employee not found' });
  await Promise.all([
    LeaveRequest.deleteMany({ karigarId: k._id }),
    User.deleteMany({ karigarId: k._id, role: 'karigar' }),
    Ticket.updateMany({ karigarId: k._id, status: 'waiting' }, { $set: { karigarId: null } }),
    Karigar.deleteOne({ _id: k._id }),
  ]);
  broadcast('salon:updated', { salonId: req.user.salonId });
  res.json({ ok: true });
});

// Holidays & Leave
app.post('/api/owner/holidays', auth(['owner']), async (req, res) => {
  const { date, name } = req.body || {};
  if (!date || !name) return res.status(400).json({ error: 'Date & holiday name required' });
  const holiday = await Holiday.create({ salonId: req.user.salonId, date, name: String(name).trim() });
  broadcast('salon:updated', { salonId: req.user.salonId });
  res.status(201).json({ holiday });
});

app.delete('/api/owner/holidays/:id', auth(['owner']), async (req, res) => {
  await Holiday.deleteOne({ _id: req.params.id, salonId: req.user.salonId });
  broadcast('salon:updated', { salonId: req.user.salonId });
  res.json({ ok: true });
});

app.patch('/api/owner/leaves/:id', auth(['owner']), async (req, res) => {
  const { status } = req.body || {};
  if (!['approved', 'rejected'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const lv = await LeaveRequest.findOne({ _id: req.params.id, salonId: req.user.salonId });
  if (!lv) return res.status(404).json({ error: 'Leave request not found' });
  lv.status = status;
  await lv.save();
  if (status === 'approved') {
    const k = await Karigar.findById(lv.karigarId);
    if (k) {
      k.usedLeaves += 1;
      k.leaveBalance = Math.max(0, k.leaveBalance - 1);
      if (lv.date === new Date().toISOString().slice(0, 10)) {
        k.status = 'on_leave';
        k.checkedInToday = false;
        k.availableToday = false;
      }
      await k.save();
    }
  }
  broadcast('salon:updated', { salonId: req.user.salonId });
  res.json({ leave: lv });
});

app.post('/api/tickets/:id/approve-cash', auth(['owner']), async (req, res) => {
  const ticket = await Ticket.findOne({ _id: req.params.id, salonId: req.user.salonId });
  if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
  ticket.paymentStatus = 'paid';
  await ticket.save();
  broadcast('queue:updated', { salonId: req.user.salonId });
  res.json({ ticket });
});

// ==================== KARIGAR ROUTES (STRICT CUSTOMER PRIVACY!) ====================
app.get('/api/karigar/dashboard', auth(['karigar']), async (req, res) => {
  const karigar = await Karigar.findById(req.user.karigarId).select('-loginPinHash -ratingAvg -ratingCount').lean();
  if (!karigar) return res.status(404).json({ error: 'Karigar profile not found' });
  const salon = await Salon.findById(karigar.salonId).populate('planId').lean();
  const features = getEffectiveFeatures(salon.planId, salon);
  const startOfToday = getStartOfToday();

  const [activeTickets, completedToday, leaves, holidays, notifications] = await Promise.all([
    Ticket.find({ salonId: salon._id, karigarId: karigar._id, status: { $in: ['in_service', 'waiting'] } }).sort({ queueOrderAt: 1, createdAt: 1 }).lean(),
    Ticket.find({ salonId: salon._id, karigarId: karigar._id, status: 'completed', completedAt: { $gte: startOfToday } }).sort({ completedAt: -1 }).lean(),
    LeaveRequest.find({ karigarId: karigar._id }).sort({ createdAt: -1 }).lean(),
    Holiday.find({ salonId: salon._id }).sort({ date: 1 }).lean(),
    Notification.find({ salonId: salon._id, target: 'karigar', targetId: String(karigar._id) }).sort({ createdAt: -1 }).limit(8).lean(),
  ]);

  const sanitize = (tk) => ({
    _id: tk._id,
    tokenNumber: tk.tokenNumber,
    customerName: tk.customerName,
    serviceSnapshots: tk.serviceSnapshots,
    totalPrice: tk.totalPrice,
    estimatedDurationMin: tk.estimatedDurationMin,
    status: tk.status,
    startedAt: tk.startedAt,
    completedAt: tk.completedAt,
    confirmedComing: tk.confirmedComing,
  });

  const earnedForSalonToday = completedToday.reduce((s, tk) => s + tk.totalPrice, 0);
  res.json({
    karigar,
    salon: { _id: salon._id, name: salon.name, businessType: salon.businessType === 'medical' ? 'medical' : 'salon', shopStatus: salon.shopStatus, features },
    queue: activeTickets.map(sanitize),
    completedToday: completedToday.map(sanitize),
    summary: {
      completedCount: completedToday.length,
      earnedForSalonToday,
      myCommissionToday: features.commissionTracker ? Math.round((earnedForSalonToday * karigar.commissionPercent) / 100) : null,
    },
    leaves,
    holidays,
    notifications,
  });
});

app.patch('/api/karigar/status', auth(['karigar']), async (req, res) => {
  const k = await Karigar.findById(req.user.karigarId);
  if (!k) return res.status(404).json({ error: 'Not found' });
  if (k.status === 'on_leave') return res.status(400).json({ error: 'You are on approved leave today' });
  const { status, checkedInToday } = req.body || {};
  if (checkedInToday !== undefined) {
    k.checkedInToday = Boolean(checkedInToday);
    k.availableToday = Boolean(checkedInToday);
    k.status = checkedInToday ? 'available' : 'offline';
  }
  if (status && ['available', 'break', 'offline'].includes(status)) {
    k.status = status;
    k.availableToday = status === 'available';
    if (status === 'available' || status === 'break') k.checkedInToday = true;
  }
  await k.save();
  broadcast('salon:updated', { salonId: String(k.salonId) });
  res.json({ status: k.status, checkedInToday: k.checkedInToday });
});

app.post('/api/karigar/leaves', auth(['karigar']), async (req, res) => {
  const { date, reason } = req.body || {};
  if (!date || !reason) return res.status(400).json({ error: 'Date & reason required' });
  const k = await Karigar.findById(req.user.karigarId);
  const lv = await LeaveRequest.create({ salonId: k.salonId, karigarId: k._id, date, reason: String(reason).trim() });
  await Notification.create({ salonId: k.salonId, target: 'owner', title: `Leave Request: ${k.name}`, body: `${date} — ${reason}`, type: 'leave' });
  broadcast('salon:updated', { salonId: String(k.salonId) });
  res.status(201).json({ leave: lv });
});

// ==================== QUEUE TICKETS ====================
app.post('/api/tickets', auth(['customer', 'owner']), async (req, res) => {
  const { salonId, customerName, customerPhone, serviceIds, karigarId, source, paymentMethod, location } = req.body || {};
  const targetSalonId = req.user.role === 'owner' ? req.user.salonId : salonId;
  if (!targetSalonId || !Array.isArray(serviceIds) || serviceIds.length === 0) {
    return res.status(400).json({ error: 'Salon and at least one service are required' });
  }

  const salon = await Salon.findById(targetSalonId).populate('planId');
  if (!isSalonApproved(salon)) return res.status(404).json({ error: 'Salon unavailable' });
  if (req.user.role === 'customer' && salon.shopStatus !== 'open') {
    return res.status(400).json({
      error:
        salon.shopStatus === 'break'
          ? 'Salon is currently on break. You can book once the salon reopens.'
          : 'Salon is currently closed. You can book once the salon opens.',
    });
  }

  const features = getEffectiveFeatures(salon.planId, salon);
  const services = await Service.find({ _id: { $in: serviceIds }, salonId: salon._id, active: true }).lean();
  if (services.length === 0) return res.status(400).json({ error: 'Selected services not found' });

  const totalPrice = services.reduce((s, sv) => s + sv.price, 0);
  const estimatedDurationMin = services.reduce((s, sv) => s + sv.durationMin, 0);

  let assignedKarigar = null;
  let autoAssigned = false;
  if (karigarId) {
    assignedKarigar = await Karigar.findOne({ _id: karigarId, salonId: salon._id, status: { $ne: 'on_leave' } });
  }
  if (!assignedKarigar) {
    const bookable = await Karigar.find({ salonId: salon._id, status: { $ne: 'on_leave' } });
    if (bookable.length > 0) {
      const scored = await Promise.all(bookable.map(async (k) => ({ k, ...(await computeKarigarWait(k, salon._id)) })));
      scored.sort((a, b) => a.waitMin - b.waitMin);
      assignedKarigar = scored[0].k;
      autoAssigned = true;
    }
  }

  // When Owner adds a Walk-in/Phone customer with phone number, create/link scoped Customer Account & generate password!
  let customerId = req.user.role === 'customer' ? req.user.sub : null;
  let generatedCredentials = null;
  const cleanPhone = String(customerPhone || '').trim();
  if (req.user.role === 'owner' && cleanPhone.length >= 6) {
    let existingCust = await User.findOne({ role: 'customer', phone: cleanPhone, isGuest: false });
    if (!existingCust) {
      const rawPass = generatePassword();
      existingCust = await User.create({
        role: 'customer',
        name: String(customerName || 'Guest').trim(),
        phone: cleanPhone,
        passwordHash: await bcrypt.hash(rawPass, 10),
        salonId: salon._id,
        createdBySalonId: salon._id,
        allowedSalonIds: [salon._id],
        isGuest: false,
      });
      generatedCredentials = {
        phone: cleanPhone,
        password: rawPass,
        loginUrl: `${getPublicAppUrl(req)}/?salon=${salon.slug}`,
      };
    } else if (!existingCust.allowedSalonIds.some((id) => String(id) === String(salon._id))) {
      existingCust.allowedSalonIds.push(salon._id);
      await existingCust.save();
    }
    customerId = existingCust._id;
  }

  const effectivePayMethod = paymentMethod === 'upi_qr' && !features.onlinePayments ? 'cash_now' : paymentMethod || 'cash';
  const paymentStatus = effectivePayMethod === 'upi_qr' ? 'paid' : effectivePayMethod === 'cash_now' ? 'pending_approval' : 'unpaid';

  ensureDailyTokenReset(salon);
  salon.tokenCounter += 1;
  salon.totalBookingsLifetime += 1;
  await salon.save();

  let locObj = { lat: null, lng: null, distanceKm: null, permissionState: 'prompt', updatedAt: null };
  if (location && typeof location.lat === 'number' && typeof location.lng === 'number') {
    const dist =
      salon.location?.lat != null && salon.location?.lng != null
        ? haversineKm(location.lat, location.lng, salon.location.lat, salon.location.lng)
        : null;
    locObj = { lat: location.lat, lng: location.lng, distanceKm: dist, permissionState: 'granted', updatedAt: new Date() };
  }

  const ticket = await Ticket.create({
    salonId: salon._id,
    tokenNumber: salon.tokenCounter,
    customerId,
    customerName: String(customerName || req.user.name || 'Guest').trim(),
    customerPhone: cleanPhone,
    serviceIds: services.map((s) => s._id),
    serviceSnapshots: services.map((s) => ({ name: s.name, nameHi: s.nameHi, price: s.price, durationMin: s.durationMin })),
    totalPrice,
    estimatedDurationMin,
    karigarId: assignedKarigar?._id || null,
    autoAssigned,
    source: req.user.role === 'owner' ? source || 'walk_in' : source || 'app',
    paymentMethod: effectivePayMethod,
    paymentStatus,
    location: locObj,
  });

  const isChairFreeNow = await notifyIfChairFree(salon, ticket, assignedKarigar);

  await Notification.create({
    salonId: salon._id,
    target: 'owner',
    title: effectivePayMethod === 'cash_now' ? `💵 Cash-Now Approval — #${ticket.tokenNumber}` : `New Token #${ticket.tokenNumber}`,
    body: `${ticket.customerName} — ₹${totalPrice} (${assignedKarigar?.name || 'Auto'})${isChairFreeNow ? ' • Chair FREE!' : ''}`,
    type: effectivePayMethod === 'cash_now' ? 'payment' : 'info',
  });

  broadcast('queue:updated', { salonId: String(salon._id), ticketId: String(ticket._id), alarm: isChairFreeNow });
  res.status(201).json({ ticket, generatedCredentials });
});

// Batch / Multi-Member Family Token Booking (1 person generates multiple tokens for Man / Woman / Child etc.)
app.post('/api/tickets/batch', auth(['customer', 'owner']), async (req, res) => {
  try {
    const { salonId, customerName, customerPhone, members, source, paymentMethod, location } = req.body || {};
    const targetSalonId = req.user.role === 'owner' ? req.user.salonId : salonId;
    if (!targetSalonId || !Array.isArray(members) || members.length === 0) {
      return res.status(400).json({ error: 'Salon and at least one member with services are required' });
    }
    if (members.length > 10) {
      return res.status(400).json({ error: 'Maximum 10 tokens can be booked at once.' });
    }

    const salon = await Salon.findById(targetSalonId).populate('planId');
    if (!isSalonApproved(salon)) return res.status(404).json({ error: 'Salon unavailable' });
    if (req.user.role === 'customer' && salon.shopStatus !== 'open') {
    return res.status(400).json({
      error:
        salon.shopStatus === 'break'
          ? 'Salon is currently on break. You can book once the salon reopens.'
          : 'Salon is currently closed. You can book once the salon opens.',
    });
  }

    const features = getEffectiveFeatures(salon.planId, salon);
    const effectivePayMethod = paymentMethod === 'upi_qr' && !features.onlinePayments ? 'cash_now' : paymentMethod || 'cash';
    const paymentStatus = effectivePayMethod === 'upi_qr' ? 'paid' : effectivePayMethod === 'cash_now' ? 'pending_approval' : 'unpaid';

    // Link/create customer account when owner issues walk-in tokens with phone
    let customerId = req.user.role === 'customer' ? req.user.sub : null;
    let generatedCredentials = null;
    const cleanPhone = String(customerPhone || '').trim();
    if (req.user.role === 'owner' && cleanPhone.length >= 6) {
      let existingCust = await User.findOne({ role: 'customer', phone: cleanPhone, isGuest: false });
      if (!existingCust) {
        const rawPass = generatePassword();
        existingCust = await User.create({
          role: 'customer',
          name: String(customerName || members[0]?.label || 'Guest').trim(),
          phone: cleanPhone,
          passwordHash: await bcrypt.hash(rawPass, 10),
          salonId: salon._id,
          createdBySalonId: salon._id,
          allowedSalonIds: [salon._id],
          isGuest: false,
        });
        generatedCredentials = {
          phone: cleanPhone,
          password: rawPass,
          loginUrl: `${getPublicAppUrl(req)}/?salon=${salon.slug}`,
        };
      } else if (!existingCust.allowedSalonIds.some((id) => String(id) === String(salon._id))) {
        existingCust.allowedSalonIds.push(salon._id);
        await existingCust.save();
      }
      customerId = existingCust._id;
    }

    ensureDailyTokenReset(salon);

    let locObj = { lat: null, lng: null, distanceKm: null, permissionState: 'prompt', updatedAt: null };
    if (location && typeof location.lat === 'number' && typeof location.lng === 'number') {
      const dist =
        salon.location?.lat != null && salon.location?.lng != null
          ? haversineKm(location.lat, location.lng, salon.location.lat, salon.location.lng)
          : null;
      locObj = { lat: location.lat, lng: location.lng, distanceKm: dist, permissionState: 'granted', updatedAt: new Date() };
    }

    const createdTickets = [];
    const baseTime = Date.now();
    const baseName = String(customerName || req.user.name || 'Guest').trim();

    for (let i = 0; i < members.length; i++) {
      const m = members[i] || {};
      if (!Array.isArray(m.serviceIds) || m.serviceIds.length === 0) continue;
      const services = await Service.find({ _id: { $in: m.serviceIds }, salonId: salon._id, active: true }).lean();
      if (services.length === 0) continue;

      const totalPrice = services.reduce((s, sv) => s + sv.price, 0);
      const estimatedDurationMin = services.reduce((s, sv) => s + sv.durationMin, 0);

      let assignedKarigar = null;
      let autoAssigned = false;
      if (m.karigarId) {
        assignedKarigar = await Karigar.findOne({ _id: m.karigarId, salonId: salon._id, status: { $ne: 'on_leave' } });
      }
      if (!assignedKarigar) {
        const bookable = await Karigar.find({ salonId: salon._id, status: { $ne: 'on_leave' } });
        if (bookable.length > 0) {
          const scored = await Promise.all(bookable.map(async (k) => ({ k, ...(await computeKarigarWait(k, salon._id)) })));
          scored.sort((a, b) => a.waitMin - b.waitMin);
          assignedKarigar = scored[0].k;
          autoAssigned = true;
        }
      }

      salon.tokenCounter += 1;
      salon.totalBookingsLifetime += 1;
      const category = String(m.category || '').trim();
      const label = String(m.label || '').trim();
      const memberDisplayName =
        members.length === 1 && !label
          ? baseName
          : label
          ? category && !label.toLowerCase().includes(category.toLowerCase())
            ? `${label} (${category})`
            : label
          : `${baseName} - ${category || `Member ${i + 1}`}`;

      const tk = await Ticket.create({
        salonId: salon._id,
        tokenNumber: salon.tokenCounter,
        customerId,
        customerName: memberDisplayName,
        customerPhone: cleanPhone,
        serviceIds: services.map((s) => s._id),
        serviceSnapshots: services.map((s) => ({ name: s.name, nameHi: s.nameHi, price: s.price, durationMin: s.durationMin })),
        totalPrice,
        estimatedDurationMin,
        karigarId: assignedKarigar?._id || null,
        autoAssigned,
        source: req.user.role === 'owner' ? source || 'walk_in' : source || 'app',
        paymentMethod: effectivePayMethod,
        paymentStatus,
        queueOrderAt: new Date(baseTime + i * 50),
        location: locObj,
      });
      await notifyIfChairFree(salon, tk, assignedKarigar);
      createdTickets.push(tk);
    }

    if (createdTickets.length === 0) {
      return res.status(400).json({ error: 'Please select at least one valid service for a member' });
    }
    await salon.save();

    const anyFreeNow = createdTickets.some((t) => t.alarmSent);
    const tokenListStr = createdTickets.map((t) => `#${t.tokenNumber} ${t.customerName}`).join(', ');
    const grandTotal = createdTickets.reduce((s, t) => s + t.totalPrice, 0);
    await Notification.create({
      salonId: salon._id,
      target: 'owner',
      title:
        effectivePayMethod === 'cash_now'
          ? `💵 Cash-Now (${createdTickets.length} tokens) — ₹${grandTotal}`
          : `New Group Tokens (${createdTickets.length})`,
      body: `${tokenListStr} — Total ₹${grandTotal}`,
      type: effectivePayMethod === 'cash_now' ? 'payment' : 'info',
    });

    broadcast('queue:updated', { salonId: String(salon._id), count: createdTickets.length, alarm: anyFreeNow });
    res.status(201).json({ tickets: createdTickets, ticket: createdTickets[0], generatedCredentials });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Batch booking failed' });
  }
});

app.get('/api/customer/tickets', auth(['customer']), async (req, res) => {
  const user = await User.findById(req.user.sub).lean();
  const tickets = await Ticket.find({
    customerId: req.user.sub,
    // Return active tokens + only unrated completed tokens waiting for the 2-step rating popup
    $or: [
      { status: { $in: ['waiting', 'in_service'] } },
      { status: 'completed', ratingPrompted: true, $or: [{ rating: null }, { salonRating: null }] },
    ],
  })
    .populate('salonId', 'name slug businessType city address phone shopStatus location settings salonRatingAvg salonRatingCount')
    .populate('karigarId', 'name specialty status avatarColor')
    .sort({ queueOrderAt: 1, createdAt: -1 })
    .limit(20)
    .lean();

  const enriched = await Promise.all(
    tickets.map(async (tk) => {
      let position = 0;
      let peopleAhead = 0;
      let waitMin = 0;
      let isNextUp = false;
      let nowServingToken = null;
      if ((tk.status === 'waiting' || tk.status === 'in_service') && tk.karigarId && tk.salonId) {
        const line = await Ticket.find({
          salonId: tk.salonId._id,
          karigarId: tk.karigarId._id,
          status: { $in: ['in_service', 'waiting'] },
        })
          .sort({ queueOrderAt: 1, createdAt: 1 })
          .lean();
        const inChair = line.filter((x) => x.status === 'in_service');
        const waiting = line.filter((x) => x.status === 'waiting');
        nowServingToken = inChair[0]?.tokenNumber ?? null;
        if (tk.status === 'in_service') {
          position = 1;
        } else {
          const idx = waiting.findIndex((x) => String(x._id) === String(tk._id));
          if (idx >= 0) {
            peopleAhead = inChair.length + idx;
            position = peopleAhead + 1;
            isNextUp = idx === 0;
            for (const s of inChair) waitMin += s.estimatedDurationMin;
            for (let i = 0; i < idx; i++) waitMin += waiting[i].estimatedDurationMin;
          }
        }
      }
      return { ...tk, live: { position, peopleAhead, waitMin, isNextUp, nowServingToken } };
    })
  );

  // Scoped salons: if customer was created by a salon (or joined specific salons), return only their allowed salons!
  const allowedIds = user?.allowedSalonIds?.length ? user.allowedSalonIds : user?.salonId ? [user.salonId] : [];
  const allowedSalons = await Salon.find({
    _id: { $in: allowedIds },
    active: true,
    approvalStatus: { $nin: ['pending', 'rejected'] },
  })
    .select('name slug businessType city shopStatus salonRatingAvg salonRatingCount')
    .lean();

  const notifications = await Notification.find({
    target: 'customer',
    targetId: { $in: tickets.map((t) => String(t._id)) },
  })
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();

  res.json({ tickets: enriched, notifications, allowedSalons });
});

app.post('/api/tickets/:id/start', auth(['karigar', 'owner']), async (req, res) => {
  const ticket = await Ticket.findById(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
  const salon = await Salon.findById(ticket.salonId).populate('planId');
  const features = getEffectiveFeatures(salon.planId, salon);

  ticket.status = 'in_service';
  ticket.startedAt = new Date();
  await ticket.save();

  if (ticket.karigarId) {
    await Karigar.updateOne({ _id: ticket.karigarId }, { $set: { status: 'busy', checkedInToday: true, availableToday: true } });
    const nextTicket = await Ticket.findOne({
      salonId: ticket.salonId,
      karigarId: ticket.karigarId,
      status: 'waiting',
      _id: { $ne: ticket._id },
    }).sort({ queueOrderAt: 1, createdAt: 1 });

    if (nextTicket) {
      const dist = nextTicket.location?.distanceKm;
      const threshold = salon.settings?.distanceThresholdKm ?? 5;
      const isFar = features.smartLocationSwap && dist != null && dist >= threshold;
      nextTicket.notifiedNext = true;
      nextTicket.swapReason = '';
      nextTicket.waitStartedAt = new Date();
      if (isFar) nextTicket.alarmSent = true;
      await nextTicket.save();

      await Notification.create({
        salonId: ticket.salonId,
        target: 'customer',
        targetId: String(nextTicket._id),
        title: isFar
          ? `🚨 ALARM: #${nextTicket.tokenNumber} (${nextTicket.customerName}) Next & ${dist} km Away!`
          : `🔔 #${nextTicket.tokenNumber} (${nextTicket.customerName}) — You Are Next!`,
        body: `Now serving #${ticket.tokenNumber}. Please reach ${salon.name} immediately!`,
        type: isFar ? 'alarm' : 'turn',
      });
    }
  }

  broadcast('queue:updated', { salonId: String(ticket.salonId), alarm: true });
  res.json({ ticket });
});

app.post('/api/tickets/:id/finish', auth(['karigar', 'owner']), async (req, res) => {
  const ticket = await Ticket.findById(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
  const salon = await Salon.findById(ticket.salonId).populate('planId');
  const features = getEffectiveFeatures(salon.planId, salon);
  const karigar = ticket.karigarId ? await Karigar.findById(ticket.karigarId) : null;

  const now = new Date();
  const actualMin = ticket.startedAt ? Math.max(2, Math.round((now.getTime() - new Date(ticket.startedAt).getTime()) / 60000)) : ticket.estimatedDurationMin;

  ticket.status = 'completed';
  ticket.completedAt = now;
  ticket.actualDurationMin = actualMin;
  if ((ticket.paymentMethod === 'cash' || ticket.paymentMethod === 'cash_now') && ticket.paymentStatus === 'unpaid') {
    ticket.paymentStatus = 'pending_approval';
  }
  if (features.privateRatings) ticket.ratingPrompted = true;
  await ticket.save();

  if (karigar) {
    karigar.totalCuttingsLifetime = (karigar.totalCuttingsLifetime || 0) + 1;
    const stillBusy = await Ticket.exists({ karigarId: karigar._id, status: 'in_service' });
    if (karigar.status !== 'on_leave' && karigar.status !== 'break') {
      karigar.status = stillBusy ? 'busy' : 'available';
    }
    await karigar.save();

    // Wake up the next waiting customer (including any previously swapped-behind customer like Aaryan!)
    if (!stillBusy) {
      const nextWaiting = await Ticket.findOne({
        salonId: ticket.salonId,
        karigarId: karigar._id,
        status: 'waiting',
      }).sort({ queueOrderAt: 1, createdAt: 1 });

      if (nextWaiting) {
        nextWaiting.notifiedNext = true;
        nextWaiting.alarmSent = true;
        nextWaiting.swapReason = '';
        nextWaiting.waitStartedAt = new Date();
        await nextWaiting.save();

        await Notification.create({
          salonId: ticket.salonId,
          target: 'customer',
          targetId: String(nextWaiting._id),
          title: `🚨 YOUR TURN NOW: #${nextWaiting.tokenNumber} (${nextWaiting.customerName})`,
          body: `#${ticket.tokenNumber} is finished! ${karigar.name}'s chair is free — please come to the chair now.`,
          type: 'alarm',
        });
      }
    }
  }

  const empName = karigar?.name || 'Employee';
  await Notification.create({
    salonId: ticket.salonId,
    target: 'owner',
    title: `✅ Service Done by ${empName}`,
    body: `#${ticket.tokenNumber} ${ticket.customerName} completed (₹${ticket.totalPrice}, ${actualMin} min).`,
    type: 'info',
  });

  if (features.privateRatings) {
    await Notification.create({
      salonId: ticket.salonId,
      target: 'customer',
      targetId: String(ticket._id),
      title: `⭐ Rate ${empName} & ${salon.name}`,
      body: 'Your service is done! Share your private employee rating and public salon rating.',
      type: 'rating',
    });
  }

  broadcast('queue:updated', { salonId: String(ticket.salonId), ratingTicketId: String(ticket._id), alarm: true });
  res.json({ ticket });
});

app.post('/api/tickets/:id/confirm-coming', auth(['customer']), async (req, res) => {
  const ticket = await Ticket.findById(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Not found' });
  ticket.confirmedComing = true;
  ticket.confirmedAt = new Date();
  await ticket.save();
  await SwapSuggestion.updateMany({ lateTicketId: ticket._id, status: 'pending' }, { $set: { status: 'dismissed' } });
  broadcast('queue:updated', { salonId: String(ticket.salonId) });
  res.json({ ok: true });
});

app.post('/api/tickets/:id/late', auth(['customer']), async (req, res) => {
  const ticket = await Ticket.findById(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Not found' });
  ticket.lateRequestedMin = Number(req.body?.extraMin) || 15;
  ticket.confirmedComing = false;
  await ticket.save();

  if (ticket.karigarId) {
    const nextPerson = await Ticket.findOne({
      salonId: ticket.salonId,
      karigarId: ticket.karigarId,
      status: 'waiting',
      queueOrderAt: { $gt: ticket.queueOrderAt },
    }).sort({ queueOrderAt: 1 });

    if (nextPerson && !(await SwapSuggestion.exists({ lateTicketId: ticket._id, status: 'pending' }))) {
      const salon = await Salon.findById(ticket.salonId).select('settings').lean();
      const autoMin = getAutoSwapMinutes(salon);
      const autoApproveAt = new Date(Date.now() + autoMin * 60 * 1000);
      const reason = `#${ticket.tokenNumber} ${ticket.customerName} is +${ticket.lateRequestedMin}m late. Auto-swaps to #${nextPerson.tokenNumber} in ${autoMin} min if no action.`;
      await SwapSuggestion.create({
        salonId: ticket.salonId,
        karigarId: ticket.karigarId,
        lateTicketId: ticket._id,
        nextTicketId: nextPerson._id,
        reason,
        distanceKm: ticket.location?.distanceKm ?? null,
        waitedMin: ticket.lateRequestedMin,
        autoApproveAt,
      });
      await Notification.create({
        salonId: ticket.salonId,
        target: 'owner',
        title: `🚨 Admin Alarm: Swap #${ticket.tokenNumber} ↔ #${nextPerson.tokenNumber}? (${autoMin}m auto)`,
        body: reason,
        type: 'alarm',
      });
    }
  }
  broadcast('queue:updated', { salonId: String(ticket.salonId), alarm: true });
  res.json({ ok: true });
});

app.post('/api/tickets/:id/location', auth(['customer']), async (req, res) => {
  const { lat, lng, permissionState } = req.body || {};
  const ticket = await Ticket.findById(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

  const salon = await Salon.findById(ticket.salonId).populate('planId');
  const features = getEffectiveFeatures(salon.planId, salon);

  let distanceKm = null;
  if (typeof lat === 'number' && typeof lng === 'number') {
    if (salon.location?.lat != null && salon.location?.lng != null) {
      distanceKm = haversineKm(lat, lng, salon.location.lat, salon.location.lng);
    }
    ticket.location = { lat, lng, distanceKm, permissionState: 'granted', updatedAt: new Date() };
  } else if (permissionState) {
    ticket.location = { ...ticket.location, permissionState, updatedAt: new Date() };
  }
  await ticket.save();

  const threshold = salon.settings?.distanceThresholdKm ?? 5;
  if (
    features.smartLocationSwap &&
    ticket.notifiedNext &&
    !ticket.confirmedComing &&
    distanceKm != null &&
    distanceKm >= threshold &&
    ticket.karigarId
  ) {
    const nextPerson = await Ticket.findOne({
      salonId: ticket.salonId,
      karigarId: ticket.karigarId,
      status: 'waiting',
      queueOrderAt: { $gt: ticket.queueOrderAt },
    }).sort({ queueOrderAt: 1 });

    if (nextPerson && !(await SwapSuggestion.exists({ lateTicketId: ticket._id, status: 'pending' }))) {
      const autoMin = getAutoSwapMinutes(salon);
      const autoApproveAt = new Date(Date.now() + autoMin * 60 * 1000);
      const reason = `#${ticket.tokenNumber} ${ticket.customerName} is ${distanceKm} km away (limit ${threshold} km). Auto-swaps to #${nextPerson.tokenNumber} in ${autoMin} min!`;
      await SwapSuggestion.create({
        salonId: ticket.salonId,
        karigarId: ticket.karigarId,
        lateTicketId: ticket._id,
        nextTicketId: nextPerson._id,
        reason,
        distanceKm,
        autoApproveAt,
      });
      await Notification.create({
        salonId: ticket.salonId,
        target: 'owner',
        title: `🚨 Admin Alarm: #${ticket.tokenNumber} is ${distanceKm} km away (${autoMin}m auto)`,
        body: reason,
        type: 'alarm',
      });
      broadcast('queue:updated', { salonId: String(ticket.salonId), alarm: true });
    }
  }

  res.json({ distanceKm, thresholdKm: threshold });
});

app.post('/api/tickets/:id/cancel', auth(['customer', 'owner']), async (req, res) => {
  const ticket = await Ticket.findById(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Not found' });
  ticket.status = 'cancelled';
  await ticket.save();
  await SwapSuggestion.updateMany({ $or: [{ lateTicketId: ticket._id }, { nextTicketId: ticket._id }], status: 'pending' }, { $set: { status: 'dismissed' } });
  broadcast('queue:updated', { salonId: String(ticket.salonId) });
  res.json({ ok: true });
});

// Step 1: Private Employee Rating (Admin ONLY)
app.post('/api/tickets/:id/rate', auth(['customer']), async (req, res) => {
  const { rating, reviewText } = req.body || {};
  const score = Math.min(5, Math.max(1, Number(rating) || 5));
  const ticket = await Ticket.findOne({ _id: req.params.id, customerId: req.user.sub });
  if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
  ticket.rating = score;
  ticket.reviewText = String(reviewText || '').trim();
  ticket.ratedAt = new Date();
  await ticket.save();
  await upsertFeedbackFromTicket(ticket).catch(() => {});

  if (ticket.karigarId) {
    const k = await Karigar.findById(ticket.karigarId);
    if (k) {
      k.ratingAvg = Math.round(((k.ratingAvg * k.ratingCount + score) / (k.ratingCount + 1)) * 10) / 10;
      k.ratingCount += 1;
      await k.save();
    }
    await Notification.create({
      salonId: ticket.salonId,
      target: 'owner',
      title: `⭐ Private Employee Rating: ${score}/5`,
      body: `${ticket.customerName} rated ${k?.name || 'Employee'}${ticket.reviewText ? `: "${ticket.reviewText}"` : ''}`,
      type: 'rating',
    });
  }
  broadcast('queue:updated', { salonId: String(ticket.salonId) });
  res.json({ ok: true });
});

// Step 2: Public SALON Rating (Shown on Main Website & Owner Feedback Tab!)
app.post('/api/tickets/:id/rate-salon', auth(['customer']), async (req, res) => {
  const { rating, reviewText } = req.body || {};
  const score = Math.min(5, Math.max(1, Number(rating) || 5));
  const ticket = await Ticket.findOne({ _id: req.params.id, customerId: req.user.sub });
  if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
  ticket.salonRating = score;
  ticket.salonReviewText = String(reviewText || '').trim();
  ticket.salonRatedAt = new Date();
  await ticket.save();
  await upsertFeedbackFromTicket(ticket).catch(() => {});

  const salon = await Salon.findById(ticket.salonId);
  if (salon) {
    salon.salonRatingAvg = Math.round((((salon.salonRatingAvg || 0) * (salon.salonRatingCount || 0) + score) / ((salon.salonRatingCount || 0) + 1)) * 10) / 10;
    salon.salonRatingCount = (salon.salonRatingCount || 0) + 1;
    await salon.save();
  }
  await Notification.create({
    salonId: ticket.salonId,
    target: 'owner',
    title: `🏪 New Salon Rating: ${score}/5`,
    body: `${ticket.customerName}${ticket.salonReviewText ? `: "${ticket.salonReviewText}"` : ''}`,
    type: 'rating',
  });
  broadcast('salon:updated', { salonId: String(ticket.salonId) });
  res.json({ ok: true });
});

// Admin Swap IMMEDIATELY anytime (zero waiting!)
app.post('/api/tickets/:id/swap-now', auth(['owner']), async (req, res) => {
  const late = await Ticket.findOne({ _id: req.params.id, salonId: req.user.salonId, status: 'waiting' });
  if (!late || !late.karigarId) return res.status(404).json({ error: 'Waiting ticket not found' });
  const next = await Ticket.findOne({
    salonId: late.salonId,
    karigarId: late.karigarId,
    status: 'waiting',
    queueOrderAt: { $gt: late.queueOrderAt },
  }).sort({ queueOrderAt: 1 });
  if (!next) return res.status(400).json({ error: 'No waiting customer behind this token to swap' });

  await SwapSuggestion.updateMany({ lateTicketId: late._id, status: 'pending' }, { $set: { status: 'dismissed' } });
  const sw = await SwapSuggestion.create({
    salonId: late.salonId,
    karigarId: late.karigarId,
    lateTicketId: late._id,
    nextTicketId: next._id,
    reason: `Owner swapped #${late.tokenNumber} ${late.customerName} behind #${next.tokenNumber} ${next.customerName}.`,
    distanceKm: late.location?.distanceKm ?? null,
    autoApproveAt: new Date(),
  });
  await executeSwapApproval(sw, false);
  res.json({ ok: true, swappedWith: next.tokenNumber });
});

// Manual Swap Suggestion (uses salon's configured auto-swap wait minutes!)
app.post('/api/tickets/:id/suggest-swap', auth(['owner']), async (req, res) => {
  const late = await Ticket.findOne({ _id: req.params.id, salonId: req.user.salonId });
  if (!late || !late.karigarId) return res.status(404).json({ error: 'Ticket not found' });
  const next = await Ticket.findOne({
    salonId: late.salonId,
    karigarId: late.karigarId,
    status: 'waiting',
    queueOrderAt: { $gt: late.queueOrderAt },
  }).sort({ queueOrderAt: 1 });
  if (!next) return res.status(400).json({ error: 'No waiting customer behind this token to swap' });

  const salon = await Salon.findById(late.salonId).select('settings').lean();
  const autoMin = getAutoSwapMinutes(salon);

  if (!(await SwapSuggestion.exists({ lateTicketId: late._id, status: 'pending' }))) {
    await SwapSuggestion.create({
      salonId: late.salonId,
      karigarId: late.karigarId,
      lateTicketId: late._id,
      nextTicketId: next._id,
      reason: `#${late.tokenNumber} ${late.customerName} has not arrived. Auto-swaps to #${next.tokenNumber} ${next.customerName} in ${autoMin} min!`,
      distanceKm: late.location?.distanceKm ?? null,
      autoApproveAt: new Date(Date.now() + autoMin * 60 * 1000),
    });
  }
  broadcast('queue:updated', { salonId: String(late.salonId), alarm: true });
  res.json({ ok: true });
});

app.post('/api/swaps/:id/approve', auth(['owner']), async (req, res) => {
  const sw = await SwapSuggestion.findOne({ _id: req.params.id, salonId: req.user.salonId, status: 'pending' });
  if (!sw) return res.status(404).json({ error: 'Swap suggestion not found' });
  await executeSwapApproval(sw, false);
  res.json({ ok: true });
});

app.post('/api/swaps/:id/dismiss', auth(['owner']), async (req, res) => {
  await SwapSuggestion.updateOne({ _id: req.params.id, salonId: req.user.salonId }, { $set: { status: 'dismissed' } });
  broadcast('queue:updated', { salonId: req.user.salonId });
  res.json({ ok: true });
});

// ==================== SERVE BUILT FRONTEND ====================
const distDir = path.join(__dirname, '../dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api')) return res.status(404).json({ error: 'API route not found' });
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// ==================== BOOT (LOCAL / VPS ONLY — VERCEL USES /api/index.js) ====================
async function start() {
  try {
    await ensureConnected();
    console.log(`✅ Connected to MongoDB Atlas (database: ${MONGODB_DB_NAME})`);
    startAutoSwapWorker();
    app.listen(PORT, () => {
      console.log(`🚀 Baari API listening on http://localhost:${PORT}`);
      console.log(`⏱  Auto-swap escalation worker active (${AUTO_SWAP_MINUTES}-min timeout)`);
    });
  } catch (err) {
    console.error('\n❌ Failed to connect to MongoDB Atlas:', err.message);
    console.error('👉 Fix: Open MongoDB Atlas → Network Access → Add IP Address (your IP or 0.0.0.0/0)\n');
    process.exit(1);
  }
}

if (!process.env.VERCEL) {
  start();
}

export { app, ensureConnected };
export default app;
