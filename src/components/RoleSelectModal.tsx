import React, { useState } from 'react';
import { ArrowRight, Layers, Languages } from 'lucide-react';
import { Lang, PortalMode, t } from '../types';

interface Props {
  lang: Lang;
  setLang: (l: Lang) => void;
  onSelect: (mode: PortalMode) => void;
}

export const RoleSelectModal: React.FC<Props> = ({ lang, setLang, onSelect }) => {
  const [choice, setChoice] = useState<'' | PortalMode>('');

  const handleContinue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!choice) return;
    onSelect(choice);
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-stone-950/60 backdrop-blur-sm" />
      <form
        onSubmit={handleContinue}
        className="relative z-10 w-full max-w-md bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-stone-200 space-y-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-stone-900 to-stone-700 flex items-center justify-center text-white shadow-sm">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <div className="font-extrabold text-xl leading-none text-stone-900">Baari-Baari</div>
              <div className="text-[11px] text-stone-500 mt-1">
                {t(lang, 'Live Queue & Token Platform', 'लाइव क्यू और टोकन प्लेटफ़ॉर्म')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-100 border border-stone-200 text-[11px] font-bold text-stone-700 cursor-pointer"
          >
            <Languages className="w-3.5 h-3.5" />
            {lang === 'en' ? 'हिंदी' : 'EN'}
          </button>
        </div>

        <div className="space-y-1.5">
          <h1 className="text-2xl font-extrabold text-stone-900 leading-tight">
            {t(lang, 'Welcome! Who are you?', 'स्वागत है! आपका रोल क्या है?')}
          </h1>
          <p className="text-xs text-stone-500">
            {t(
              lang,
              'Choose your portal from the dropdown below to continue.',
              'आगे बढ़ने के लिए नीचे ड्रॉपडाउन से अपना रोल चुनें।'
            )}
          </p>
        </div>

        <label className="block space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-stone-600">
            {t(lang, "What's your role?", 'आपका रोल चुनें')}
          </span>
          <select
            required
            value={choice}
            onChange={(e) => setChoice(e.target.value as '' | PortalMode)}
            className="w-full px-4 py-3.5 rounded-2xl border-2 border-stone-300 focus:border-stone-900 bg-[#FAF7F2] text-sm font-bold text-stone-900 outline-none cursor-pointer"
          >
            <option value="">{t(lang, '-- Select your role --', '-- अपना रोल चुनें --')}</option>
            <option value="medical">{t(lang, 'Medical', 'मेडिकल / अस्पताल')}</option>
            <option value="salon">{t(lang, 'Salon owner', 'सैलून मालिक')}</option>
            <option value="super_admin">{t(lang, "I'm the super admin", 'मैं सुपर एडमिन हूँ')}</option>
          </select>
        </label>

        <button
          type="submit"
          disabled={!choice}
          className={`w-full py-3.5 rounded-2xl text-white font-extrabold text-sm flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-md ${
            choice === 'medical'
              ? 'bg-teal-700 hover:bg-teal-600'
              : choice === 'salon'
              ? 'bg-[#C2410C] hover:bg-[#EA580C]'
              : 'bg-stone-900 hover:bg-stone-800'
          }`}
        >
          <span>{t(lang, 'Continue', 'आगे बढ़ें')}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
