// The single game store: holds state, runs the clock, saves, and notifies the UI.
import { gameData, type GameData } from '../data';
import type { SaveState } from './types';
import { loadSave, writeSave, parseSave, clearSave } from './save';
import { newGame } from './newGame';
import { gameNow, resumeClock } from '../core/clock';
import { advance, nextDueAt } from '../core/simulate';

type Listener = () => void;

export interface OfflineReport {
  awayMs: number;
  events: number;
}

class Store {
  data!: GameData;
  state!: SaveState;
  offline: OfflineReport | null = null;
  loadError: string | null = null;
  private listeners = new Set<Listener>();
  private lastWrite = 0;
  toast: { text: string; at: number } | null = null;
  /** Bumped when the whole save is replaced (import/reset), so watchers don't diff unrelated states. */
  generation = 0;

  init() {
    this.data = gameData();
    const realNow = Date.now();
    let save: SaveState | null = null;
    try {
      save = loadSave();
    } catch (e) {
      this.loadError = `Could not load your save (${(e as Error).message}). Started a new game; the old save is still in storage under signaldrift.save.`;
      localStorage.setItem('signaldrift.save.broken', localStorage.getItem('signaldrift.save') ?? '');
    }
    if (save) {
      save.clock = resumeClock(save.lastSeen.game, save.lastSeen.real, save.clock.multiplier, realNow);
      const now = gameNow(save.clock, realNow);
      const events = advance(this.data, save, now);
      const awayMs = realNow - save.lastSeen.real;
      if (awayMs > 60_000 || events > 0) this.offline = { awayMs, events };
      this.state = save;
    } else {
      this.state = newGame(this.data, realNow);
    }
    this.persist(true);
    setInterval(() => this.tick(), 250);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.persist(true);
    });
    window.addEventListener('pagehide', () => this.persist(true));
  }

  now(): number {
    return gameNow(this.state.clock);
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }

  private tick() {
    const now = this.now();
    // Anything due: phases, comms timeouts, returns, decodes, workshop jobs, critical countdowns.
    const nextAt = nextDueAt(this.state);
    const due = nextAt !== undefined && nextAt <= now;
    if (due) {
      const draft = structuredClone(this.state);
      advance(this.data, draft, now);
      this.state = draft;
      this.persist(true);
    } else {
      this.state.lastSimulatedAt = now;
      this.persist(false);
    }
    this.emit();
  }

  persist(force: boolean) {
    const real = Date.now();
    this.state.lastSeen = { real, game: gameNow(this.state.clock, real) };
    if (force || real - this.lastWrite > 2000) {
      writeSave(this.state);
      this.lastWrite = real;
    }
  }

  /** Apply a change to a copy of the state, then commit it. Errors are shown as a toast. */
  act(fn: (draft: SaveState, data: GameData, now: number) => void): boolean {
    const draft = structuredClone(this.state);
    try {
      const now = gameNow(draft.clock);
      fn(draft, this.data, now);
      advance(this.data, draft, gameNow(draft.clock));
    } catch (e) {
      this.notify((e as Error).message);
      return false;
    }
    this.state = draft;
    this.persist(true);
    this.emit();
    return true;
  }

  notify(text: string) {
    this.toast = { text, at: Date.now() };
    this.emit();
  }

  importSave(json: string) {
    const save = parseSave(json);
    save.clock = { multiplier: save.clock.multiplier, anchorReal: Date.now(), anchorGame: save.lastSeen.game };
    this.state = save;
    this.generation++;
    advance(this.data, this.state, this.now());
    this.persist(true);
    this.emit();
  }

  reset() {
    clearSave();
    this.state = newGame(this.data);
    this.generation++;
    this.offline = null;
    this.persist(true);
    this.emit();
  }

  dismissOffline() {
    this.offline = null;
    this.loadError = null;
    this.emit();
  }
}

export const store = new Store();
