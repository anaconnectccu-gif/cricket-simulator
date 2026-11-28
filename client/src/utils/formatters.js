import { io } from 'socket.io-client';

export const socket = io('/', {
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 800,
  reconnectionDelayMax: 4000,
  timeout: 20000,
  transports: ['websocket', 'polling']
});

export function formatLakhs(lakhs) {
  if (lakhs == null) return '—';
  if (lakhs >= 100) {
    const cr = lakhs / 100;
    return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2)} Cr`;
  }
  return `₹${lakhs} L`;
}

export function ballBadgeClass(badge) {
  const b = String(badge || '0');
  if (b === 'W') return 'bg-rose-600 text-white border-rose-400 shadow-rose-500/30 shadow-sm';
  if (b === '6') return 'bg-amber-400 text-slate-950 border-amber-200 font-black shadow-amber-400/30 shadow-sm';
  if (b === '4') return 'bg-emerald-500 text-slate-950 border-emerald-300 font-black';
  if (b.startsWith('WD') || b.startsWith('NB')) return 'bg-violet-600/90 text-white border-violet-400';
  if (b.endsWith('B') || b.endsWith('LB')) return 'bg-sky-700/80 text-sky-100 border-sky-400/50';
  if (b === '0') return 'bg-slate-800 text-slate-400 border-slate-700';
  return 'bg-slate-700 text-slate-100 border-slate-600';
}

export function speakCommentary(text, enabled) {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.08;
    utter.pitch = 1.0;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis browser restrictions
  }
}
