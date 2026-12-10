// Sprites. When a data entry has an `art` path the PNG is drawn; otherwise a placeholder
// is built from the tiny bitmaps below, so new content works before its art exists.
const ROBOT = ['..XXXX..', '..X##X..', '..XXXX..', '.XXXXXX.', 'X.XXXX.X', 'X.XXXX.X', '..X..X..', '.XX..XX.'];
const SHIP = ['...XX...', '..XXXX..', '..X##X..', '.XXXXXX.', 'XXXXXXXX', 'XX.XX.XX', 'X..XX..X', '...##...'];
const CACHE = ['.XXXXXX.', 'XX####XX', 'X#XXXX#X', 'X#X##X#X', 'X#X##X#X', 'X#XXXX#X', 'XX####XX', '.XXXXXX.'];
const ITEM = ['........', '..XXXX..', '.XX##XX.', '.X####X.', '.X####X.', '.XX##XX.', '..XXXX..', '........'];

const MAPS = { robot: ROBOT, ship: SHIP, cache: CACHE, item: ITEM };

/** Resolves an `art` path from the data files against the app's base URL. */
export function artUrl(path: string): string {
  return import.meta.env.BASE_URL + path;
}

/** Picks a stable art variant for one unit (e.g. a robot) from its uid. */
export function pickVariant(variants: string[] | undefined, uid: string): string | undefined {
  if (!variants || variants.length === 0) return undefined;
  let h = 0;
  for (let i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) | 0;
  return variants[Math.abs(h) % variants.length];
}

export function Sprite({
  kind,
  color,
  accent = '#ffffff',
  size = 24,
  dim = false,
  condition,
  art,
  alt = '',
}: {
  kind: keyof typeof MAPS;
  color: string;
  accent?: string;
  size?: number;
  dim?: boolean;
  /** Robot damage state: tints the sprite (see .sprite.damaged / .sprite.critical). */
  condition?: 'ok' | 'damaged' | 'critical';
  art?: string;
  alt?: string;
}) {
  if (art) {
    return <img class={`sprite pixel${condition && condition !== 'ok' ? ` ${condition}` : ''}`} src={artUrl(art)} width={size} height={size} alt={alt} draggable={false} style={{ opacity: dim ? 0.4 : 1 }} />;
  }
  const map = MAPS[kind];
  const rects = [];
  for (let y = 0; y < map.length; y++)
    for (let x = 0; x < map[y].length; x++) {
      const c = map[y][x];
      if (c === '.') continue;
      rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={c === '#' ? accent : color} />);
    }
  return (
    <svg class={`sprite${condition && condition !== 'ok' ? ` ${condition}` : ''}`} width={size} height={size} viewBox="0 0 8 8" shape-rendering="crispEdges" style={{ opacity: dim ? 0.4 : 1 }}>
      {rects}
    </svg>
  );
}
