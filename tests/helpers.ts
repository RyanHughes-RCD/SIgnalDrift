import { gameData } from '../src/data';
import { newGame } from '../src/state/newGame';

export const data = gameData();
export const T0 = new Date(2026, 11, 9, 9, 0, 0).getTime(); // 9 Dec 2026, 09:00 local
export function fresh() {
  return newGame(data, T0, 'test');
}
