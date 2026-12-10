// Wires the platform layer (sound, haptics, notifications, PWA) to the store.
import { store } from '../state/store';
import { initSfx, sfx } from './sfx';
import { diffMoments } from './gameEvents';
import { showNotification } from './notify';
import { initPwa } from './pwa';

export function initPlatform() {
  initPwa();
  initSfx(() => store.data, () => store.state.settings);
  // Soft click on every button press.
  document.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement | null)?.closest?.('.btn, nav button')) sfx('tap');
  }, { passive: true });
  let prev = store.state;
  let gen = store.generation;
  const warned = new Set<string>();
  store.subscribe(() => {
    const next = store.state;
    if (next === prev) return;
    if (store.generation !== gen) {
      gen = store.generation;
      prev = next;
      return;
    }
    const moments = diffMoments(store.data, prev, next, store.now(), warned);
    prev = next;
    if (!moments.length) return;
    // One sound per batch (the first is the most important), but every notification.
    sfx(moments[0].sound);
    if (next.settings.notifications && document.visibilityState === 'hidden') {
      for (const m of moments) if (m.title) void showNotification(m.title, m.body ?? '', m.tag);
    }
  });
}
