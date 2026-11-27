/**
 * Lightweight Broadcast Sound Effects Engine (Web Audio API)
 * Zero external audio assets required; muted safely if disabled or unsupported.
 */

let audioCtx = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

function tone(freq, duration, type = 'sine', volume = 0.08, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);
  gain.gain.setValueAtTime(volume, ctx.currentTime + delay);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + delay);
  osc.stop(ctx.currentTime + delay + duration);
}

export const sfx = {
  bid(enabled) {
    if (!enabled) return;
    tone(660, 0.09, 'triangle', 0.07, 0);
    tone(880, 0.11, 'triangle', 0.06, 0.06);
  },
  sold(enabled) {
    if (!enabled) return;
    tone(180, 0.16, 'square', 0.09, 0);
    tone(120, 0.22, 'sawtooth', 0.08, 0.12);
    tone(523.25, 0.18, 'triangle', 0.08, 0.22);
    tone(659.25, 0.28, 'triangle', 0.09, 0.32);
  },
  unsold(enabled) {
    if (!enabled) return;
    tone(320, 0.14, 'sine', 0.07, 0);
    tone(220, 0.25, 'sine', 0.07, 0.12);
  },
  boundary(enabled, isSix = false) {
    if (!enabled) return;
    tone(523.25, 0.1, 'triangle', 0.08, 0);
    tone(659.25, 0.1, 'triangle', 0.08, 0.07);
    tone(783.99, 0.14, 'triangle', 0.09, 0.14);
    if (isSix) tone(1046.5, 0.25, 'triangle', 0.1, 0.21);
  },
  wicket(enabled) {
    if (!enabled) return;
    tone(240, 0.12, 'sawtooth', 0.1, 0);
    tone(140, 0.22, 'sawtooth', 0.1, 0.08);
    tone(90, 0.3, 'square', 0.08, 0.18);
  },
  coin(enabled) {
    if (!enabled) return;
    tone(1200, 0.08, 'sine', 0.06, 0);
    tone(1600, 0.08, 'sine', 0.05, 0.08);
    tone(1400, 0.12, 'sine', 0.06, 0.16);
  },
  drs(enabled) {
    if (!enabled) return;
    tone(440, 0.12, 'sine', 0.07, 0);
    tone(554, 0.12, 'sine', 0.07, 0.12);
    tone(659, 0.2, 'sine', 0.08, 0.24);
  }
};
