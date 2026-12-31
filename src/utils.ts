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

/** Speak loud turn announcement FIRST in Hindi, THEN in English */
export function speakBilingualAlert(stage: 'next' | 'now', tokenNumber?: number) {
  playChime(stage === 'now' ? 'alarm' : 'turn');
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();

    const hiText =
      stage === 'now'
        ? `ध्यान दें। टोकन नंबर ${tokenNumber ?? ''} — आपका नंबर आ गया है! कृपया तुरंत कुर्सी पर पहुँचें।`
        : `ध्यान दें। टोकन नंबर ${tokenNumber ?? ''} — सिर्फ एक ग्राहक के बाद आपका नंबर आने वाला है। कृपया सैलून पहुँचें।`;
    const enText =
      stage === 'now'
        ? `Attention. Token number ${tokenNumber ?? ''} — it is your turn now! Please proceed to the chair immediately.`
        : `Attention. Token number ${tokenNumber ?? ''} — your turn is next, after just one customer. Please reach the salon.`;

    const hiUtter = new SpeechSynthesisUtterance(hiText);
    hiUtter.lang = 'hi-IN';
    hiUtter.rate = 0.95;
    hiUtter.volume = 1;

    const enUtter = new SpeechSynthesisUtterance(enText);
    enUtter.lang = 'en-IN';
    enUtter.rate = 0.95;
    enUtter.volume = 1;

    hiUtter.onend = () => {
      try {
        window.speechSynthesis.speak(enUtter);
      } catch {
        // ignore
      }
    };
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
