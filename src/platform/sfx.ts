// Sound + haptic hooks. Every event id lives in src/data/sounds.json; drop a file path in there to replace
// the placeholder synth blip with a real sound. Nothing here touches game state.
import type { GameData } from '../data';
import type { SoundId } from '../data/schemas';

interface SfxSettings { sound: boolean; volume: number; haptics: boolean }

let ctx: AudioContext | null = null;
const files = new Map<string, HTMLAudioElement>();
let getSettings: () => SfxSettings = () => ({ sound: false, volume: 0, haptics: false });
let getData: () => GameData | null = () => null;

export function initSfx(data: () => GameData, settings: () => SfxSettings) {
  getData = data;
  getSettings = settings;
  // Browsers only allow audio after a user gesture; unlock on the first tap.
  const unlock = () => {
    try {
      ctx ??= new AudioContext();
      if (ctx.state === 'suspended') void ctx.resume();
    } catch { /* no audio */ }
  };
  window.addEventListener('pointerdown', unlock, { once: false, passive: true });
}

/** Listeners for tests and future hooks (e.g. a music system). */
const listeners = new Set<(id: SoundId) => void>();
export function onSfx(fn: (id: SoundId) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function sfx(id: SoundId) {
  listeners.forEach((l) => l(id));
  const data = getData();
  const s = getSettings();
  const def = data?.sounds[id];
  if (!def) return;
  if (s.haptics && def.vibrate && 'vibrate' in navigator) {
    try { navigator.vibrate(def.vibrate); } catch { /* ignore */ }
  }
  if (!s.sound || s.volume <= 0) return;
  if (def.file) {
    let a = files.get(def.file);
    if (!a) {
      a = new Audio(`${import.meta.env.BASE_URL}${def.file}`);
      files.set(def.file, a);
    }
    a.volume = s.volume;
    a.currentTime = 0;
    void a.play().catch(() => {});
    return;
  }
  if (!ctx || ctx.state !== 'running') return;
  const { wave, notes, noteMs, gain } = def.synth;
  const t0 = ctx.currentTime;
  notes.forEach((f, i) => {
    if (f <= 0) return;
    const osc = ctx!.createOscillator();
    const g = ctx!.createGain();
    osc.type = wave;
    osc.frequency.value = f;
    const start = t0 + (i * noteMs) / 1000;
    const end = start + noteMs / 1000;
    g.gain.setValueAtTime(gain * s.volume, start);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(g).connect(ctx!.destination);
    osc.start(start);
    osc.stop(end + 0.02);
  });
}
