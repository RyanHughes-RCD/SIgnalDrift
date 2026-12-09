// Placeholder pixel sprites drawn from tiny bitmaps. Swap for real art later.
const ROBOT = ['..XXXX..', '..X##X..', '..XXXX..', '.XXXXXX.', 'X.XXXX.X', 'X.XXXX.X', '..X..X..', '.XX..XX.'];
const SHIP = ['...XX...', '..XXXX..', '..X##X..', '.XXXXXX.', 'XXXXXXXX', 'XX.XX.XX', 'X..XX..X', '...##...'];
const CACHE = ['.XXXXXX.', 'XX####XX', 'X#XXXX#X', 'X#X##X#X', 'X#X##X#X', 'X#XXXX#X', 'XX####XX', '.XXXXXX.'];

const MAPS = { robot: ROBOT, ship: SHIP, cache: CACHE };

export function Sprite({ kind, color, accent = '#ffffff', size = 24, dim = false }: { kind: keyof typeof MAPS; color: string; accent?: string; size?: number; dim?: boolean }) {
  const map = MAPS[kind];
  const rects = [];
  for (let y = 0; y < map.length; y++)
    for (let x = 0; x < map[y].length; x++) {
      const c = map[y][x];
      if (c === '.') continue;
      rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={c === '#' ? accent : color} />);
    }
  return (
    <svg class="sprite" width={size} height={size} viewBox="0 0 8 8" shape-rendering="crispEdges" style={{ opacity: dim ? 0.4 : 1 }}>
      {rects}
    </svg>
  );
}
