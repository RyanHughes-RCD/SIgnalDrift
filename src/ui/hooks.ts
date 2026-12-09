import { useEffect, useState } from 'preact/hooks';
import { store } from '../state/store';

/** Re-render on every store change (including clock ticks). */
export function useGame() {
  const [, setN] = useState(0);
  useEffect(() => {
    const unsub = store.subscribe(() => setN((n) => n + 1));
    return () => {
      unsub();
    };
  }, []);
  return { state: store.state, data: store.data, now: store.now() };
}
