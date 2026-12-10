// First-run guidance (data: tutorial.json). Steps complete in order when their condition is met.
import type { GameData } from '../data';
import type { TutorialStep } from '../data/schemas';
import type { SaveState } from '../state/types';

function met(data: GameData, state: SaveState, step: TutorialStep, route: string): boolean {
  const d = step.done;
  switch (d.type) {
    case 'visited': return route === d.route;
    case 'launched': return state.expeditions.length > 0 || state.reports.length > 0;
    case 'commsAnswered': return state.reports.length > 0 || state.expeditions.some((e) => e.phase > 1 || e.status === 'returning');
    case 'returned': return state.reports.length > 0;
    case 'pulled': return state.gachaPulls > 0;
    case 'builtRoom': return state.ship.rooms.length > data.starter.ship.rooms.length;
  }
}

/** The step to show now, or null when the tutorial is finished or turned off. */
export function currentTutorialStep(data: GameData, state: SaveState): TutorialStep | null {
  if (state.tutorial.off) return null;
  return data.tutorial.find((s) => !state.tutorial.done.includes(s.id)) ?? null;
}

/** Mark every step whose condition is met, in order. Returns true if anything changed. */
export function advanceTutorial(data: GameData, state: SaveState, route: string): boolean {
  let changed = false;
  for (let step = currentTutorialStep(data, state); step && met(data, state, step, route); step = currentTutorialStep(data, state)) {
    state.tutorial.done.push(step.id);
    changed = true;
  }
  if (changed && !currentTutorialStep(data, state)) state.tutorial.off = true;
  return changed;
}
