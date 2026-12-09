// Game clock. All timers are stored in game-time milliseconds.
// gameNow = anchorGame + (realNow - anchorReal) * multiplier.
// While the app is closed, time counts at 1x (the dev multiplier only applies while it's open).

export interface ClockState {
  multiplier: number;
  anchorReal: number;
  anchorGame: number;
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

export function gameNow(clock: ClockState, realNow = Date.now()): number {
  return clock.anchorGame + (realNow - clock.anchorReal) * clock.multiplier;
}

/** Re-anchor at the current moment with a new multiplier, so game time doesn't jump. */
export function setMultiplier(clock: ClockState, multiplier: number, realNow = Date.now()): ClockState {
  return { multiplier, anchorReal: realNow, anchorGame: gameNow(clock, realNow) };
}

/** Move game time forward by deltaMs (dev skip). */
export function skipForward(clock: ClockState, deltaMs: number, realNow = Date.now()): ClockState {
  return { multiplier: clock.multiplier, anchorReal: realNow, anchorGame: gameNow(clock, realNow) + Math.max(0, deltaMs) };
}

/**
 * Clock to use after the app was closed. lastGame/lastReal are the last values seen while open.
 * Offline time counts at 1x, then the stored multiplier resumes.
 */
export function resumeClock(lastGame: number, lastReal: number, multiplier: number, realNow = Date.now()): ClockState {
  const offline = Math.max(0, realNow - lastReal);
  return { multiplier, anchorReal: realNow, anchorGame: lastGame + offline };
}

export function formatDuration(ms: number): string {
  if (ms <= 0) return '0s';
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m.toString().padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${sec.toString().padStart(2, '0')}s`;
  return `${sec}s`;
}
