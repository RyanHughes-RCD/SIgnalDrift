import { gameData } from '../src/data';
import { newGame } from '../src/state/newGame';

export const data = gameData();
export const T0 = new Date(2026, 11, 9, 9, 0, 0).getTime(); // 9 Dec 2026, 09:00 local
export function fresh() {
  return newGame(data, T0, 'test');
}

/** A fresh save with only the Bridge and Hangar, two hull segments, and the given rooms placed (free). */
export function withRooms(rooms: { room: string; x: number; y: number; level?: number }[], segments = 2) {
  const s = fresh();
  s.ship.segments = segments;
  s.ship.rooms = s.ship.rooms.filter((r) => r.roomId === 'bridge' || r.roomId === 'hangar');
  for (const r of rooms) s.ship.rooms.push({ uid: `room_${r.room}_${r.x}_${r.y}`, roomId: r.room, x: r.x, y: r.y, level: r.level ?? 1, spent: {} });
  return s;
}
