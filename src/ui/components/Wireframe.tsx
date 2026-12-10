// Jumpship wireframe that fills in (bottom to top) as materials are deposited.
// With `art`, the ship's sprite is shown as a faint blueprint and fills in with full colour.
import { artUrl } from './Sprite';

const SHAPES: Record<string, string[]> = {
  scout: ['.....XX.....', '....XXXX....', '....X##X....', '...XXXXXX...', '..XXXXXXXX..', '.XX.XXXX.XX.', 'XX..XXXX..XX', '....X..X....', '....O..O....'],
  gunship: ['....XXXX....', '...XX##XX...', '..XXXXXXXX..', 'XXXXXXXXXXXX', 'XX.XXXXXX.XX', 'XX.XX##XX.XX', 'XXXXXXXXXXXX', '..XX....XX..', '..OO....OO..'],
  hauler: ['....XXXX....', '...X####X...', '..XXXXXXXX..', '..XXXXXXXX..', '..XXXXXXXX..', '..XXXXXXXX..', '.XXXXXXXXXX.', '.XX......XX.', '.OO......OO.'],
  stealth: ['.....XX.....', '....XXXX....', '...XX##XX...', '..XXXXXXXX..', '.XXXXXXXXXX.', 'XXXX.XX.XXXX', 'XX...XX...XX', '.....XX.....', '.....OO.....'],
};

export function Wireframe({ shipClass, progress, color = '#4fe3ff', size = 96, art }: { shipClass: string; progress: number; color?: string; size?: number; art?: string }) {
  if (art) {
    const p = Math.max(0, Math.min(1, progress));
    const img = { position: 'absolute', inset: 0, width: '100%', height: '100%' } as const;
    return (
      <span class="sprite" style={{ position: 'relative', display: 'inline-block', width: `${size}px`, height: `${size}px` }}>
        {p < 1 && <img class="sprite" src={artUrl(art)} alt="" draggable={false} style={{ ...img, filter: 'grayscale(1) brightness(1.8) sepia(1) hue-rotate(150deg) saturate(4)', opacity: 0.35 }} />}
        {p > 0 && <img class="sprite" src={artUrl(art)} alt="" draggable={false} style={{ ...img, clipPath: `inset(${(1 - p) * 100}% 0 0 0)` }} />}
      </span>
    );
  }
  const map = SHAPES[shipClass] ?? SHAPES.hauler;
  const cells: { x: number; y: number; c: string }[] = [];
  for (let y = map.length - 1; y >= 0; y--) for (let x = 0; x < map[y].length; x++) if (map[y][x] !== '.') cells.push({ x, y, c: map[y][x] });
  const filled = Math.round(cells.length * Math.max(0, Math.min(1, progress)));
  const w = map[0].length, h = map.length;
  return (
    <svg width={size} height={(size * h) / w} viewBox={`0 0 ${w} ${h}`} shape-rendering="crispEdges" class="sprite">
      {cells.map((cell, i) =>
        i < filled ? (
          <rect key={i} x={cell.x} y={cell.y} width={1} height={1} fill={cell.c === '#' ? '#ffffff' : cell.c === 'O' ? '#ffb84d' : color} />
        ) : (
          <rect key={i} x={cell.x + 0.1} y={cell.y + 0.1} width={0.8} height={0.8} fill="none" stroke={color} stroke-width={0.08} opacity={0.6} />
        ),
      )}
    </svg>
  );
}
