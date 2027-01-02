import React, { useCallback, useEffect, useState } from 'react';
import { Play, CheckCircle2, Power, Coffee, Calendar, Send, AlertCircle, Sparkles } from 'lucide-react';
import { api } from '../api';
import { FeatureFlags, Lang, t } from '../types';
import { formatMoney, getTodayStr } from '../utils';

interface KarigarDash {
  karigar: { _id: string; name: string; specialty: string; status: string; checkedInToday: boolean; leaveBalance: number; usedLeaves: number; commissionPercent: number; avatarColor: string };
  salon: { _id: string; name: string; businessType?: 'salon' | 'medical'; shopStatus: string; features: FeatureFlags };
  queue: { _id: string; tokenNumber: number; customerName: string; serviceSnapshots: { name: string; price: number }[]; totalPrice: number; estimatedDurationMin: number; status: string; confirmedComing?: boolean }[];
  completedToday: { _id: string; tokenNumber: number; customerName: string; serviceSnapshots: { name: string; price: number }[]; totalPrice: number }[];
  summary: { completedCount: number; earnedForSalonToday: number; myCommissionToday: number | null };
  leaves: { _id: string; date: string; reason: string; status: string }[];
  holidays: { _id: string; date: string; name: string }[];
  notifications: { _id: string; title: string; body: string; type: string; createdAt: string }[];
}

export const KarigarView: React.FC<{ lang: Lang; reloadSignal: number; showToast: (m: string, tone?: 'ok' | 'err' | 'warn') => void }> = ({
  lang,
  reloadSignal,
  showToast,
}) => {
  const [data, setData] = useState<KarigarDash | null>(null);
  const [tab, setTab] = useState<'queue' | 'leave'>('queue');
  const [leaveForm, setLeaveForm] = useState({ date: getTodayStr(), reason: '' });

  const load = useCallback(async () => {
    try {
      const res = await api<KarigarDash>('/api/karigar/dashboard');
      setData(res);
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

  const setStatus = async (body: Record<string, unknown>) => {
    try {
      await api('/api/karigar/status', { method: 'PATCH', body: JSON.stringify(body) });
      showToast(t(lang, 'Status updated', 'स्टेटस अपडेट हुआ'), 'ok');
      load();
    } catch (err) {
      const msg = (err as Error).message || '';
      if (!msg.toLowerCase().includes('link expired')) {
        showToast(msg, 'err');
      }
    }
  };

  const ticketAction = async (id: string, act: 'start' | 'finish') => {
    try {
      await api(`/api/tickets/${id}/${act}`, { method: 'POST' });
      showToast(act === 'start' ? 'Service started — next customer alerted!' : 'Service completed — owner notified & customer prompted to rate!', 'ok');
      load();
    } catch (err) {
      const msg = (err as Error).message || '';
      if (!msg.toLowerCase().includes('link expired')) {
        showToast(msg, 'err');
      }
    }
  };

  const submitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/karigar/leaves', { method: 'POST', body: JSON.stringify(leaveForm) });
      setLeaveForm({ date: getTodayStr(), reason: '' });
      showToast(t(lang, 'Leave request sent to owner', 'छुट्टी का आवेदन मालिक को भेजा गया'), 'ok');
      load();
    } catch (err) {
      const msg = (err as Error).message || '';
      if (!msg.toLowerCase().includes('link expired')) {
        showToast(msg, 'err');
      }
    }
  };

  if (!data) {
    return <div className="max-w-2xl mx-auto p-10 text-center text-sm text-stone-500">Loading Staff Panel...</div>;
  }

  const inChair = data.queue.find((q) => q.status === 'in_service');
  const waiting = data.queue.filter((q) => q.status === 'waiting');
  const nextUp = waiting[0];
  const latestAlarm = data.notifications.find((n) => n.type === 'alarm' && Date.now() - new Date(n.createdAt).getTime() < 15 * 60 * 1000);

  const isMed = data.salon.businessType === 'medical';
  const spotLabel = isMed ? 'CABIN' : 'CHAIR';
  const actionLabel = isMed ? 'CONSULTATION' : 'SERVICE';
  const customerWord = isMed ? 'PATIENT' : 'CUSTOMER';
  const earnedLabel = isMed ? 'Earned for Hospital' : 'Earned for Salon';
  const holidayTitle = isMed ? 'Hospital / Medical Holiday Calendar' : 'Salon Holiday Calendar';

  return (
    <div className="max-w-2xl mx-auto px-3 sm:px-6 py-5 space-y-4">
      {/* Header */}
      <div className="card-warm rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl text-white font-extrabold flex items-center justify-center" style={{ backgroundColor: data.karigar.avatarColor }}>
              {data.karigar.name.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <div className="font-extrabold text-base text-stone-900">{data.karigar.name}</div>
              <div className="text-xs text-stone-500">{data.salon.name} • <span className="capitalize font-semibold">{data.karigar.status.replace('_', ' ')}</span></div>
            </div>
          </div>
          {data.karigar.status !== 'on_leave' && (
            <button
              onClick={() => setStatus({ checkedInToday: !data.karigar.checkedInToday })}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer ${
                data.karigar.checkedInToday ? 'bg-emerald-600 text-white' : 'bg-stone-200 text-stone-800'
              }`}
            >
              <Power className="w-4 h-4" />
              {data.karigar.checkedInToday ? t(lang, 'Available Today ✓', 'आज उपलब्ध हूँ ✓') : t(lang, 'Punch In', 'हाज़िरी लगाएँ')}
            </button>
          )}
        </div>
        {data.karigar.status !== 'on_leave' && (
          <div className="flex gap-2 flex-wrap">
            <button onClick={() => setStatus({ status: 'available' })} className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-stone-200 bg-white cursor-pointer">Free Now</button>
            <button onClick={() => setStatus({ status: 'break' })} className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-stone-200 bg-white cursor-pointer flex items-center gap-1"><Coffee className="w-3.5 h-3.5" /> Break</button>
            <button onClick={() => setStatus({ status: 'offline' })} className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-stone-200 bg-white cursor-pointer">Unavailable (Waitlist)</button>
          </div>
        )}
      </div>

      {/* Alarm Banner */}
      {latestAlarm && (
        <div className="rounded-2xl bg-rose-600 text-white p-4 pulse-alarm flex items-start gap-3">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="text-xs"><div className="font-extrabold text-sm">{latestAlarm.title}</div><div>{latestAlarm.body}</div></div>
        </div>
      )}

      {/* Earnings Given to Salon */}
      <div className={`grid ${data.summary.myCommissionToday !== null ? 'grid-cols-3' : 'grid-cols-2'} gap-2.5`}>
        <div className="card-warm rounded-2xl p-3.5 text-center"><div className="text-[11px] text-stone-500">{isMed ? 'Consultations Done' : 'Services Done'}</div><div className="text-2xl font-extrabold">{data.summary.completedCount}</div></div>
        <div className={`card-warm rounded-2xl p-3.5 text-center ${isMed ? 'bg-teal-50/70 border-teal-200' : 'bg-orange-50/70 border-orange-200'}`}><div className={`text-[11px] font-semibold ${isMed ? 'text-teal-700' : 'text-[#C2410C]'}`}>{earnedLabel}</div><div className={`text-xl font-extrabold ${isMed ? 'text-teal-700' : 'text-[#C2410C]'}`}>{formatMoney(data.summary.earnedForSalonToday)}</div></div>
        {data.summary.myCommissionToday !== null && (
          <div className="card-warm rounded-2xl p-3.5 text-center bg-emerald-50/70 border-emerald-200"><div className="text-[11px] text-emerald-700 font-semibold">My Commission</div><div className="text-xl font-extrabold text-emerald-800">{formatMoney(data.summary.myCommissionToday)}</div></div>
        )}
      </div>

      <div className="flex bg-stone-100 p-1 rounded-xl text-xs font-bold">
        <button onClick={() => setTab('queue')} className={`flex-1 py-2 rounded-lg cursor-pointer ${tab === 'queue' ? 'bg-stone-900 text-white' : 'text-stone-600'}`}>My Queue ({data.queue.length})</button>
        <button onClick={() => setTab('leave')} className={`flex-1 py-2 rounded-lg cursor-pointer flex items-center justify-center gap-1 ${tab === 'leave' ? 'bg-stone-900 text-white' : 'text-stone-600'}`}><Calendar className="w-3.5 h-3.5" /> Leave &amp; Holidays</button>
      </div>

      {tab === 'queue' && (
        <div className="space-y-4">
          {inChair ? (
            <div className="card-hero rounded-3xl p-5 space-y-4">
              <div>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-300"><Sparkles className="w-3 h-3" /> IN {spotLabel} NOW</span>
                <div className="text-3xl font-extrabold mt-1">#{inChair.tokenNumber} {inChair.customerName}</div>
                <div className="text-xs text-stone-300 mt-1">{inChair.serviceSnapshots.map((s) => s.name).join(' • ')} — {formatMoney(inChair.totalPrice)}</div>
              </div>
              <button onClick={() => ticketAction(inChair._id, 'finish')} className="w-full py-5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-extrabold text-lg flex items-center justify-center gap-2 cursor-pointer">
                <CheckCircle2 className="w-6 h-6" /> FINISH {actionLabel}
              </button>
            </div>
          ) : nextUp ? (
            <div className="card-warm rounded-3xl p-5 border-2 border-[#C2410C]/40 space-y-4">
              <div>
                <span className={`text-[11px] font-bold ${isMed ? 'text-teal-700' : 'text-[#C2410C]'}`}>NEXT {customerWord}</span>
                <div className="text-3xl font-extrabold mt-1">#{nextUp.tokenNumber} {nextUp.customerName}</div>
                <div className="text-xs text-stone-600 mt-1">{nextUp.serviceSnapshots.map((s) => s.name).join(' • ')} — {formatMoney(nextUp.totalPrice)}</div>
              </div>
              <button onClick={() => ticketAction(nextUp._id, 'start')} className={`w-full py-5 rounded-2xl text-white font-extrabold text-lg flex items-center justify-center gap-2 cursor-pointer ${isMed ? 'bg-teal-700 hover:bg-teal-600' : 'bg-[#C2410C] hover:bg-[#EA580C]'}`}>
                <Play className="w-6 h-6 fill-white" /> START {actionLabel}
              </button>
            </div>
          ) : (
            <div className="card-warm rounded-2xl p-8 text-center text-xs text-stone-400">Your queue is currently empty.</div>
          )}

          {waiting.length > 0 && (
            <div className="card-warm rounded-2xl p-4 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-stone-500">Waiting List (Name Only — Privacy Enabled)</div>
              {waiting.map((tk) => (
                <div key={tk._id} className="p-3 rounded-xl bg-[#FAF7F2] border border-stone-200 flex items-center justify-between text-xs">
                  <div><b>#{tk.tokenNumber} {tk.customerName}</b>{tk.confirmedComing && <span className="ml-2 text-emerald-700 font-bold">Coming ✓</span>}<div className="text-stone-500">{tk.serviceSnapshots.map((s) => s.name).join(', ')}</div></div>
                  <span className="font-bold">{formatMoney(tk.totalPrice)}</span>
                </div>
              ))}
            </div>
          )}

          {data.completedToday.length > 0 && (
            <div className="card-warm rounded-2xl p-4 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-stone-500">Completed Today (Name &amp; Price Only)</div>
              {data.completedToday.map((tk) => (
                <div key={tk._id} className="p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-100 flex items-center justify-between text-xs">
                  <div><b>#{tk.tokenNumber} {tk.customerName}</b><div className="text-stone-600">{tk.serviceSnapshots.map((s) => s.name).join(' • ')}</div></div>
                  <span className="font-extrabold text-emerald-800">{formatMoney(tk.totalPrice)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'leave' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="card-warm rounded-2xl p-4 text-center"><div className="text-xs text-stone-500">Leave Balance</div><div className="text-3xl font-extrabold text-emerald-700">{data.karigar.leaveBalance}</div></div>
            <div className="card-warm rounded-2xl p-4 text-center"><div className="text-xs text-stone-500">Used Leaves</div><div className="text-3xl font-extrabold">{data.karigar.usedLeaves}</div></div>
          </div>
          <form onSubmit={submitLeave} className="card-warm rounded-2xl p-4 space-y-3">
            <div className="font-bold text-sm">Apply for Leave</div>
            <input type="date" value={leaveForm.date} onChange={(e) => setLeaveForm({ ...leaveForm, date: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
            <input required value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} placeholder="Reason" className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#FAF7F2] text-sm" />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-stone-900 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"><Send className="w-3.5 h-3.5" /> Submit Request</button>
          </form>
          <div className="card-warm rounded-2xl p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-stone-500">{holidayTitle}</div>
            {data.holidays.length === 0 ? <div className="text-xs text-stone-400">No holidays set yet.</div> : data.holidays.map((h) => (
              <div key={h._id} className="p-2.5 rounded-xl bg-amber-50 border border-amber-100 flex justify-between text-xs"><b>{h.name}</b><span>{h.date}</span></div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
