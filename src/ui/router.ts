// Minimal in-memory router.
export type Route =
  | { name: 'home' }
  | { name: 'bridge' }
  | { name: 'squad'; locationId: string; /** Report id whose squad to pre-select. */ again?: string }
  | { name: 'expedition'; id: string }
  | { name: 'crew' }
  | { name: 'inventory' }
  | { name: 'decrypt' }
  | { name: 'hangar' }
  | { name: 'signals' }
  | { name: 'logbook' }
  | { name: 'trophies' }
  | { name: 'settings' };

let current: Route = { name: 'home' };
const listeners = new Set<() => void>();

export function route() {
  return current;
}
export function go(r: Route) {
  current = r;
  window.scrollTo(0, 0);
  listeners.forEach((l) => l());
}
export function onRoute(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
