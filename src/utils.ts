export function formatMoney(amount: number): string {
  return `₹${(amount || 0).toLocaleString('en-IN')}`;
}

export function buildWhatsAppLink(phone: string, message: string): string {
  const cleaned = String(phone || '').replace(/\D/g, '');
  const full = cleaned.length === 10 ? `91${cleaned}` : cleaned;
  return `https://wa.me/${full}?text=${encodeURIComponent(message)}`;
}

export function playChime(type: 'turn' | 'alarm' | 'soft' = 'soft') {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = type === 'alarm' ? [880, 660, 880, 1046, 880] : type === 'turn' ? [523, 659, 784] : [587];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type === 'alarm' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.16);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(type === 'alarm' ? 0.28 : 0.14, ctx.currentTime + i * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.16 + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.16);
      osc.stop(ctx.currentTime + i * 0.16 + 0.16);
    });
  } catch {
    // ignore autoplay restriction
  }
}

let cachedVoices: SpeechSynthesisVoice[] = [];
let englishFallbackTimer: ReturnType<typeof setTimeout> | null = null;

function refreshVoices() {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      cachedVoices = window.speechSynthesis.getVoices() || [];
    }
  } catch {
    // ignore
  }
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  refreshVoices();
  try {
    window.speechSynthesis.onvoiceschanged = refreshVoices;
  } catch {
    // ignore
  }
}

function pickVoice(langPrefix: string): SpeechSynthesisVoice | undefined {
  if (!cachedVoices.length) refreshVoices();
  return (
    cachedVoices.find((v) => v.lang.toLowerCase() === langPrefix.toLowerCase()) ||
    cachedVoices.find((v) => v.lang.toLowerCase().startsWith(langPrefix.slice(0, 2).toLowerCase()))
  );
}

/** Call once on a button tap on mobile browsers to unlock instant audio/TTS */
export function unlockSpeechAudio() {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.resume();
      const silent = new SpeechSynthesisUtterance('');
      silent.volume = 0;
      window.speechSynthesis.speak(silent);
    }
  } catch {
    // ignore
  }
}

/** Immediately stop any active spoken alert */
export function stopSpeechAlert() {
  if (englishFallbackTimer) {
    clearTimeout(englishFallbackTimer);
    englishFallbackTimer = null;
  }
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // ignore
  }
}

export interface BilingualAlertOptions {
  stage: 'waiting' | 'next' | 'now';
  tokenNumber: number;
  tokenName?: string;
  tokenNumbers?: number[];
  nowServingToken?: number | null;
  peopleAhead?: number;
  waitMin?: number;
  businessType?: 'salon' | 'medical';
}

/** Speak fast, clear turn announcement FIRST in Hindi, THEN in English — supports single OR grouped simultaneous tokens! */
export function speakBilingualAlert(
  stageOrOpts: 'waiting' | 'next' | 'now' | BilingualAlertOptions,
  tokenNumberArg?: number
) {
  const opts: BilingualAlertOptions =
    typeof stageOrOpts === 'string'
      ? { stage: stageOrOpts, tokenNumber: tokenNumberArg ?? 0 }
      : stageOrOpts;
  const { stage, tokenNumber, tokenName, tokenNumbers, nowServingToken, peopleAhead = 0, waitMin = 0, businessType = 'salon' } = opts;
  const isMed = businessType === 'medical';

  playChime(stage === 'now' ? 'alarm' : stage === 'next' ? 'turn' : 'soft');
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    stopSpeechAlert();
    window.speechSynthesis.resume();

    const isMulti = Array.isArray(tokenNumbers) && tokenNumbers.length > 1;
    const multiCount = isMulti ? tokenNumbers!.length : 1;
    const multiHiList = isMulti
      ? tokenNumbers!.slice(0, -1).join(', ') + ' और ' + tokenNumbers![tokenNumbers!.length - 1]
      : '';
    const multiEnList = isMulti
      ? tokenNumbers!.slice(0, -1).join(', ') + ', and ' + tokenNumbers![tokenNumbers!.length - 1]
      : '';

    const cleanName = tokenName ? tokenName.replace(/[()]/g, ' ').trim() : '';
    const nameHi = cleanName ? `, ${cleanName}` : '';
    const nameEn = cleanName ? `, ${cleanName}` : '';
    const spotHi = isMed ? 'केबिन' : 'कुर्सी';
    const spotEn = isMed ? 'cabin' : 'chair';
    const servingHi = nowServingToken
      ? isMed
        ? ` अभी टोकन नंबर ${nowServingToken} चल रहा है।`
        : ` अभी टोकन नंबर ${nowServingToken} की कटिंग चल रही है।`
      : '';
    const servingEn = nowServingToken
      ? isMed
        ? ` Now serving token ${nowServingToken}.`
        : ` Now cutting token ${nowServingToken}.`
      : '';

    let hiText = '';
    let enText = '';

    if (isMulti && stage === 'now') {
      hiText = `ध्यान दें! ${multiCount} टोकन का नंबर आ गया है — टोकन नंबर ${multiHiList}। कृपया अपनी-अपनी ${spotHi} पर जाएँ।`;
      enText = `Attention! ${multiCount} tokens are ready now — token numbers ${multiEnList}. Please proceed to your ${spotEn}s.`;
    } else if (isMulti && stage === 'next') {
      hiText = `ध्यान दें! ${multiCount} टोकन का अगला नंबर है — टोकन नंबर ${multiHiList}। तैयार रहें।`;
      enText = `Attention! ${multiCount} tokens are next — token numbers ${multiEnList}. Please get ready.`;
    } else if (stage === 'now') {
      hiText = `टोकन नंबर ${tokenNumber}${nameHi} — आपका नंबर आ गया है! तुरंत ${spotHi} पर पहुँचें।${servingHi}`;
      enText = `Token ${tokenNumber}${nameEn} — your turn NOW! Proceed to the ${spotEn}.${servingEn}`;
    } else if (stage === 'next') {
      hiText = `टोकन नंबर ${tokenNumber}${nameHi} — अगला नंबर आपका है!${servingHi} तैयार रहें।`;
      enText = `Token ${tokenNumber}${nameEn} — you are NEXT!${servingEn} Get ready.`;
    } else {
      hiText = `टोकन नंबर ${tokenNumber}${nameHi} — ${peopleAhead} लोग आगे हैं, लगभग ${waitMin} मिनट।${servingHi}`;
      enText = `Token ${tokenNumber}${nameEn} — ${peopleAhead} ahead, about ${waitMin} min.${servingEn}`;
    }

    const hiUtter = new SpeechSynthesisUtterance(hiText);
    hiUtter.lang = 'hi-IN';
    const hiVoice = pickVoice('hi-IN');
    if (hiVoice) hiUtter.voice = hiVoice;
    hiUtter.rate = 1.1;
    hiUtter.volume = 1;

    const enUtter = new SpeechSynthesisUtterance(enText);
    enUtter.lang = 'en-IN';
    const enVoice = pickVoice('en-IN');
    if (enVoice) enUtter.voice = enVoice;
    enUtter.rate = 1.12;
    enUtter.volume = 1;

    let enStarted = false;
    const playEnglish = () => {
      if (enStarted) return;
      enStarted = true;
      if (englishFallbackTimer) {
        clearTimeout(englishFallbackTimer);
        englishFallbackTimer = null;
      }
      try {
        window.speechSynthesis.speak(enUtter);
      } catch {
        // ignore
      }
    };

    hiUtter.onend = playEnglish;
    hiUtter.onerror = playEnglish;
    // Fallback if mobile browser fails to emit onend quickly
    englishFallbackTimer = setTimeout(playEnglish, 5500);
    window.speechSynthesis.speak(hiUtter);
  } catch {
    // ignore speech synthesis restrictions
  }
}

export function triggerNotification(title: string, body: string) {
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body });
    }
  } catch {
    // ignore
  }
}

export function requestBrowserNotificationPermission() {
  try {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  } catch {
    // ignore
  }
}

export function getTodayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export function formatCountdown(targetIso?: string): string {
  if (!targetIso) return '00:00';
  const diffSec = Math.max(0, Math.floor((new Date(targetIso).getTime() - Date.now()) / 1000));
  const m = String(Math.floor(diffSec / 60)).padStart(2, '0');
  const s = String(diffSec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function copyText(text: string) {
  try {
    navigator.clipboard.writeText(text);
  } catch {
    // fallback ignored
  }
}

export function captureCurrentPosition(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation is not supported on this device'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => reject(new Error(err.message || 'Location permission denied')),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
}
