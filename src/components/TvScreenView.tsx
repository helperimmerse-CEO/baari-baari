import React, { useEffect, useState } from 'react';
import { Star, Clock, Users } from 'lucide-react';
import { api, subscribeRealtime } from '../api';

interface TvData {
  salon: { name: string; city: string; businessType?: 'salon' | 'medical'; shopStatus: string; salonRatingAvg: number };
  inChair: { tokenNumber: number; name: string; karigar: string }[];
  waiting: { tokenNumber: number; name: string; karigar: string; estMin: number }[];
}

export const TvScreenView: React.FC<{ slug: string }> = ({ slug }) => {
  const [data, setData] = useState<TvData | null>(null);

  const load = () => {
    api<TvData>(`/api/salons/${slug}/tv`)
      .then(setData)
      .catch(() => {});
  };

  useEffect(() => {
    load();
    const unsub = subscribeRealtime(() => load());
    const timer = setInterval(load, 15000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, [slug]);

  if (!data) {
    return (
      <div className="min-h-screen bg-stone-950 text-white flex items-center justify-center text-xl font-bold">
        Loading Live Waiting Screen...
      </div>
    );
  }

  const isMed = data.salon.businessType === 'medical';

  return (
    <div className="min-h-screen bg-stone-950 text-white p-6 sm:p-10 flex flex-col gap-8">
      <div className="flex items-center justify-between border-b border-stone-800 pb-6">
        <div>
          <div className={`${isMed ? 'text-teal-400' : 'text-orange-400'} text-sm font-bold uppercase tracking-widest`}>
            {isMed ? 'Baari-Baari Medical Live Queue' : 'Baari-Baari Live Queue'}
          </div>
          <h1 className="text-4xl sm:text-5xl font-extrabold mt-1">{data.salon.name}</h1>
          <div className="text-stone-400 text-lg mt-1 flex items-center gap-3">
            <span>{data.salon.city}</span>
            {data.salon.salonRatingAvg > 0 && (
              <span className="inline-flex items-center gap-1 text-amber-400 font-bold">
                <Star className="w-5 h-5 fill-amber-400" /> {data.salon.salonRatingAvg}
              </span>
            )}
          </div>
        </div>
        <div
          className={`px-6 py-3 rounded-2xl text-xl font-extrabold uppercase ${
            data.salon.shopStatus === 'open'
              ? 'bg-emerald-600 text-white'
              : data.salon.shopStatus === 'break'
              ? 'bg-amber-500 text-stone-950'
              : 'bg-rose-600 text-white'
          }`}
        >
          {data.salon.shopStatus}
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-8 flex-1">
        <div className="bg-emerald-950/60 border border-emerald-700/60 rounded-3xl p-6 space-y-4">
          <div className="text-emerald-300 text-xl font-extrabold uppercase tracking-wider flex items-center gap-2">
            <Users className="w-6 h-6" /> {isMed ? 'Now Serving (In Cabin)' : 'Now Serving (In Chair)'}
          </div>
          {data.inChair.length === 0 ? (
            <div className="text-stone-400 text-xl py-10">{isMed ? 'Cabin is ready!' : 'Chair is ready!'}</div>
          ) : (
            data.inChair.map((c) => (
              <div key={c.tokenNumber} className="bg-emerald-900/50 rounded-2xl p-5 flex items-center justify-between">
                <div>
                  <div className="text-5xl font-extrabold text-emerald-300">#{c.tokenNumber}</div>
                  <div className="text-2xl font-bold mt-1">{c.name}</div>
                </div>
                <div className="text-right text-lg text-emerald-200 font-semibold">{c.karigar}</div>
              </div>
            ))
          )}
        </div>

        <div className="bg-stone-900 border border-stone-800 rounded-3xl p-6 space-y-4">
          <div className="text-orange-400 text-xl font-extrabold uppercase tracking-wider flex items-center gap-2">
            <Clock className="w-6 h-6" /> Waiting Line ({data.waiting.length})
          </div>
          {data.waiting.length === 0 ? (
            <div className="text-stone-500 text-xl py-10">No wait right now!</div>
          ) : (
            <div className="space-y-3">
              {data.waiting.slice(0, 8).map((w, i) => (
                <div key={w.tokenNumber} className={`rounded-2xl p-4 flex items-center justify-between ${i === 0 ? 'bg-orange-600/30 border border-orange-500' : 'bg-stone-800/70'}`}>
                  <div className="flex items-center gap-4">
                    <span className="text-3xl font-extrabold text-orange-400">#{w.tokenNumber}</span>
                    <div>
                      <div className="text-xl font-bold">{w.name}</div>
                      <div className="text-sm text-stone-400">{w.karigar}</div>
                    </div>
                  </div>
                  <span className={`px-3 py-1 rounded-full text-sm font-bold ${i === 0 ? 'bg-orange-500 text-white' : 'bg-stone-700 text-stone-200'}`}>
                    {i === 0 ? 'NEXT UP' : `~${w.estMin}m`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
