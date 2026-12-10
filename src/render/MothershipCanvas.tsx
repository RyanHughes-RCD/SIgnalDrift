// Canvas mothership: top-down, bow at the top, over a downward-scrolling parallax starfield.
// Rooms sit on a grid of 2 columns x 3 rows per hull segment. Tap = select, long-press = manage.
import { useEffect, useRef } from 'preact/hooks';
import type { GameData } from '../data';
import type { SaveState } from '../state/types';
import type { ShipEffects } from '../core/ship';

export const CELL = 78;
const BOW = 104;
const STERN = 54;
const PAD_Y = 24;
const LONG_PRESS_MS = 480;

// Sprites named by `art` paths in the data files, loaded once and drawn when ready.
const images = new Map<string, HTMLImageElement>();
function sprite(path: string | undefined): HTMLImageElement | null {
  if (!path) return null;
  let img = images.get(path);
  if (!img) {
    img = new Image();
    img.src = import.meta.env.BASE_URL + path;
    images.set(path, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}


// ---- Space backdrop: soft nebula in blue, purple and green, drawn once at low resolution and smoothed when scaled up ----
const NEB_W = 120;
const NEB_H = 240;
/** Changes every time the game is opened; the dev panel can reroll it. */
let nebulaSeed = Math.floor(Math.random() * 2147483646) + 1;
export function rerollNebula() {
  nebulaSeed = Math.floor(Math.random() * 2147483646) + 1;
}

export interface NebulaStyle {
  colors: string[];
  clouds: number;
  alpha: [number, number];
  radius: [number, number];
}

/**
 * Nebula palette for today: the base colours plus the colours of the factions that hold the most
 * locations today (balance.ship.nebula.factionsShown). Ties are broken by a hash of the day's
 * rotation, so the mix changes from day to day even when every faction is out.
 */
export function nebulaStyleFor(data: GameData, rotation: Record<string, string>): NebulaStyle {
  const n = data.balance.ship.nebula;
  const counts = new Map<string, number>();
  for (const fid of Object.values(rotation)) counts.set(fid, (counts.get(fid) ?? 0) + 1);
  const dayHash = Object.entries(rotation).sort().map(([l, f]) => `${l}=${f}`).join(',');
  const tie = (fid: string) => hashString(`${dayHash}|${fid}`);
  const shown = [...counts.keys()]
    .sort((a, b) => counts.get(b)! - counts.get(a)! || tie(a) - tie(b))
    .slice(0, n.factionsShown);
  const colors = [...n.baseColors];
  for (const fid of shown) {
    const fc = data.factions.get(fid)?.nebula ?? [];
    for (let i = 0; i < counts.get(fid)!; i++) colors.push(...fc);
  }
  return { colors, clouds: n.clouds, alpha: n.alpha, radius: n.radius };
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function makeNebula(style: NebulaStyle, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = NEB_W;
  c.height = NEB_H;
  const g = c.getContext('2d')!;
  let st = seed;
  const rnd = () => ((st = (st * 16807) % 2147483647) / 2147483647);
  const hex = (a: number) => Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0');
  // Soft clouds. Drawn three times shifted by the height so the texture tiles vertically.
  for (let i = 0; i < style.clouds; i++) {
    const x = rnd() * NEB_W;
    const y = rnd() * NEB_H;
    const r = style.radius[0] + rnd() * (style.radius[1] - style.radius[0]);
    const col = style.colors[Math.floor(rnd() * style.colors.length)];
    const a = style.alpha[0] + rnd() * (style.alpha[1] - style.alpha[0]);
    for (const dy of [-NEB_H, 0, NEB_H]) {
      const grd = g.createRadialGradient(x, y + dy, 0, x, y + dy, r);
      grd.addColorStop(0, col + hex(a));
      grd.addColorStop(0.5, col + hex(a * 0.45));
      grd.addColorStop(1, col + '00');
      g.fillStyle = grd;
      g.fillRect(x - r, y + dy - r, r * 2, r * 2);
    }
  }
  return c;
}

const STAR_TINTS = ['#ffffff', '#ffffff', '#a8c4ff', '#c9a8ff', '#9dffcf'];

// ---- Hull plating texture ----
function makePlating(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 24;
  c.height = 24;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1c2639';
  g.fillRect(0, 0, 24, 24);
  g.fillStyle = '#222e44';
  g.fillRect(0, 0, 12, 12);
  g.fillRect(12, 12, 12, 12);
  g.fillStyle = '#111827'; // seams
  g.fillRect(0, 23, 24, 1);
  g.fillRect(23, 0, 1, 24);
  g.fillRect(0, 11, 12, 1);
  g.fillStyle = '#2d3b55'; // highlights
  g.fillRect(0, 0, 23, 1);
  g.fillStyle = '#3b4c6b'; // rivets
  g.fillRect(2, 2, 1, 1);
  g.fillRect(20, 2, 1, 1);
  g.fillRect(2, 20, 1, 1);
  g.fillRect(20, 20, 1, 1);
  return c;
}

export interface CanvasProps {
  data: GameData;
  state: SaveState;
  fx: ShipEffects;
  selectedUid: string | null;
  selectedCell: { x: number; y: number } | null;
  /** Cells to highlight as valid targets (move mode). */
  targets: { x: number; y: number }[];
  planetColor?: string;
  planetArt?: string;
  /** Today's nebula colours and shape settings. */
  nebula: NebulaStyle;
  reduceMotion: boolean;
  onTap: (cell: { x: number; y: number } | null) => void;
  onLongPress: (cell: { x: number; y: number }) => void;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

export function MothershipCanvas(props: CanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const geom = useRef({ x0: 0, y0: 0, cols: 2, rows: 3 });

  const cols = props.data.balance.ship.segmentCols;
  const rows = props.data.balance.ship.segmentRows * props.state.ship.segments;
  const height = BOW + rows * CELL + STERN + PAD_Y * 2;

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    const stars = Array.from({ length: 170 }, () => ({ x: Math.random(), y: Math.random(), z: 0.2 + Math.random() * 0.8, tint: STAR_TINTS[Math.floor(Math.random() * STAR_TINTS.length)] }));
    let nebula: HTMLCanvasElement | null = null;
    let nebulaKey = '';
    const plating = makePlating();
    let nebY = 0;
    let planetY = -0.2;
    let raf = 0;
    let last = performance.now();

    const draw = (t: number) => {
      const p = propsRef.current;
      const dpr = window.devicePixelRatio || 1;
      const W = canvas.clientWidth;
      const H = canvas.clientHeight;
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      const dt = Math.min(50, t - last) / 16;
      last = t;
      const moving = !p.reduceMotion;

      // Space: deep gradient, slow nebula layer, tinted stars
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#04030f');
      sky.addColorStop(0.5, '#02040c');
      sky.addColorStop(1, '#030a0c');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
      // Regenerate when the palette (rotation) or seed changes.
      const key = `${nebulaSeed}|${p.nebula.colors.join(',')}`;
      if (key !== nebulaKey || !nebula) {
        nebula = makeNebula(p.nebula, nebulaSeed);
        nebulaKey = key;
      }
      if (moving) nebY += 0.00012 * dt;
      if (nebY > 1) nebY -= 1;
      {
        const scale = Math.max(W / NEB_W, 3);
        const th = NEB_H * scale;
        const off = (nebY * th) % th;
        // Smooth scaling (and a blur where supported) keeps the cloud edges soft; pixel art elsewhere stays crisp.
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.filter = 'blur(6px)';
        for (let yy = off - th; yy < H; yy += th) ctx.drawImage(nebula, 0, Math.round(yy), Math.round(NEB_W * scale), Math.round(th));
        ctx.filter = 'none';
        ctx.imageSmoothingEnabled = false;
      }
      const planetImg = sprite(p.planetArt);
      if (p.planetColor || planetImg) {
        if (moving) planetY += 0.0004 * dt;
        if (planetY > 1.3) planetY = -0.3;
      }
      if (planetImg) {
        ctx.globalAlpha = 0.6;
        ctx.drawImage(planetImg, Math.round(W * 0.12 - 46), Math.round(planetY * H - 46), 92, 92);
        ctx.globalAlpha = 1;
      } else if (p.planetColor) {
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = p.planetColor;
        ctx.beginPath();
        ctx.arc(W * 0.12, planetY * H, 46, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      for (const s of stars) {
        if (moving) s.y += (s.z * 0.9 * dt) / H;
        if (s.y > 1) {
          s.y = 0;
          s.x = Math.random();
        }
        ctx.fillStyle = s.z > 0.45 ? s.tint : '#2e3a55';
        if (s.z > 0.45 && s.z <= 0.75) ctx.globalAlpha = 0.6;
        ctx.fillRect(Math.round(s.x * W), Math.round(s.y * H), s.z > 0.8 ? 2 : 1, s.z > 0.8 ? 3 : 1);
        ctx.globalAlpha = 1;
      }

      // Hull geometry
      const cols = p.data.balance.ship.segmentCols;
      const rows = p.data.balance.ship.segmentRows * p.state.ship.segments;
      const segRows = p.data.balance.ship.segmentRows;
      const gridW = cols * CELL;
      const x0 = Math.round((W - gridW) / 2);
      const y0 = PAD_Y + BOW;
      geom.current = { x0, y0, cols, rows };
      const hullPad = 16;
      const hx = x0 - hullPad;
      const hullW = gridW + hullPad * 2;
      const sternY = y0 + rows * CELL;
      const bodyTop = y0 - 14;
      const bodyBottom = sternY + 12;
      const bowImg = sprite(p.data.balance.ship.art?.bow);
      const sternImg = sprite(p.data.balance.ship.art?.stern);

      // Engines glow behind the stern
      const sh = sternImg ? Math.round((sternImg.height / sternImg.width) * hullW) : 30;
      // The stern sprite's widest row is ~a third of the way down; overlap the body so it reads as one piece.
      const sternTop = bodyBottom - Math.round(sh * 0.3);
      for (const fxp of [0.37, 0.63]) {
        const flick = moving ? 6 + Math.sin(t / 60 + fxp * 10) * 4 : 6;
        const ex = hx + hullW * fxp;
        ctx.fillStyle = '#ff5e7a';
        ctx.fillRect(ex - 6, sternTop + sh - 8, 12, 8 + flick);
        ctx.fillStyle = '#ffb84d';
        ctx.fillRect(ex - 3, sternTop + sh - 8, 6, 5 + flick);
      }

      // One continuous silhouette: tapered nose, armoured flanks (a plate per segment), stern block.
      // The bow sprite's opaque area is its middle 60/96 px, so the nose is cut to that width and the sprite sits on it.
      const bowW = Math.round(hullW * 0.9);
      const bowH = bowImg ? Math.round((bowImg.height / bowImg.width) * bowW) : 0;
      // The bow sprite is a diamond-shaped cockpit module: the nose tapers up to its widest row (half way down)
      // and the sprite is drawn over the join, so its front half is the tip of the ship.
      const noseW = bowImg ? Math.round(bowW * (56 / 96)) : 24;
      const noseTop = bowImg ? PAD_Y + Math.round(bowH / 2) : PAD_Y;
      ctx.beginPath();
      ctx.moveTo(x0 + gridW / 2 - noseW / 2, noseTop);
      ctx.lineTo(x0 + gridW / 2 + noseW / 2, noseTop);
      ctx.lineTo(hx + hullW, bodyTop);
      for (let sg = 0; sg < p.state.ship.segments; sg++) {
        const top = y0 + sg * segRows * CELL;
        const bot = top + segRows * CELL;
        ctx.lineTo(hx + hullW, top + 10);
        ctx.lineTo(hx + hullW + 7, top + 22);
        ctx.lineTo(hx + hullW + 7, bot - 22);
        ctx.lineTo(hx + hullW, bot - 10);
      }
      ctx.lineTo(hx + hullW, bodyBottom);
      ctx.lineTo(hx, bodyBottom);
      for (let sg = p.state.ship.segments - 1; sg >= 0; sg--) {
        const top = y0 + sg * segRows * CELL;
        const bot = top + segRows * CELL;
        ctx.lineTo(hx, bot - 10);
        ctx.lineTo(hx - 7, bot - 22);
        ctx.lineTo(hx - 7, top + 22);
        ctx.lineTo(hx, top + 10);
      }
      ctx.lineTo(hx, bodyTop);
      ctx.closePath();
      ctx.fillStyle = ctx.createPattern(plating, 'repeat')!;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#56698c';
      ctx.stroke();
      // Running lights on the flank plates
      for (let sg = 0; sg < p.state.ship.segments; sg++) {
        const mid = y0 + sg * segRows * CELL + (segRows * CELL) / 2;
        const on = !moving || Math.floor(t / 700 + sg) % 2 === 0;
        ctx.fillStyle = on ? '#ff5e7a' : '#5a2230';
        ctx.fillRect(hx - 6, mid, 3, 3);
        ctx.fillStyle = on ? '#6dff9e' : '#1f5a36';
        ctx.fillRect(hx + hullW + 3, mid, 3, 3);
      }
      if (sternImg) ctx.drawImage(sternImg, hx, sternTop, hullW, sh);
      if (bowImg) {
        ctx.drawImage(bowImg, Math.round(x0 + gridW / 2 - bowW / 2), noseTop - Math.round(bowH / 2), bowW, bowH);
      } else {
        ctx.fillStyle = '#4fe3ff';
        ctx.fillRect(x0 + gridW / 2 - 6, PAD_Y + 34, 12, 18);
      }

      // The deck: one recessed interior that every room sits in
      ctx.fillStyle = '#070b14';
      ctx.fillRect(x0 - 3, y0 - 3, gridW + 6, rows * CELL + 6);
      ctx.fillStyle = '#0d1424';
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) if ((x + y) % 2 === 0) ctx.fillRect(x0 + x * CELL, y0 + y * CELL, CELL, CELL);

      // Which room fills each cell
      const owner: (string | null)[][] = Array.from({ length: rows }, () => Array(cols).fill(null));
      for (const r of p.state.ship.rooms) {
        const [w, h] = p.data.rooms.get(r.roomId)!.size;
        for (let yy = r.y; yy < r.y + h && yy < rows; yy++) for (let xx = r.x; xx < r.x + w && xx < cols; xx++) owner[yy][xx] = r.uid;
      }

      // Empty bays: bare deck with a faint marker
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          if (owner[y][x]) continue;
          const cx = x0 + x * CELL, cy = y0 + y * CELL;
          const sel = p.selectedCell && p.selectedCell.x === x && p.selectedCell.y === y;
          ctx.fillStyle = '#1a2337';
          for (let k = 8; k < CELL - 4; k += 10) ctx.fillRect(cx + k, cy + CELL / 2, 4, 1);
          ctx.fillStyle = sel ? '#4fe3ff' : '#3a4a68';
          ctx.font = "18px 'Pixeloid Sans', ui-monospace, monospace";
          ctx.textAlign = 'center';
          ctx.fillText('+', cx + CELL / 2, cy + CELL / 2 + 5);
          if (sel) {
            ctx.strokeStyle = '#4fe3ff';
            ctx.lineWidth = 2;
            ctx.strokeRect(cx + 4, cy + 4, CELL - 8, CELL - 8);
          }
        }

      // Rooms: art set into the deck, edges shaded so it reads as a compartment, not a picture
      const status = new Map(p.fx.rooms.map((r) => [r.room.uid, r]));
      const W2 = 3; // half bulkhead thickness
      for (const room of p.state.ship.rooms) {
        const def = p.data.rooms.get(room.roomId)!;
        const [w, h] = def.size;
        const rx = x0 + room.x * CELL + W2, ry = y0 + room.y * CELL + W2;
        const rw = w * CELL - W2 * 2, rh = h * CELL - W2 * 2;
        const roomImg = sprite(def.art);
        if (roomImg) {
          ctx.drawImage(roomImg, rx, ry, rw, rh);
        } else {
          ctx.fillStyle = '#0c1220';
          ctx.fillRect(rx, ry, rw, rh);
          ctx.globalAlpha = 0.18;
          ctx.fillStyle = def.color;
          ctx.fillRect(rx, ry, rw, rh);
          ctx.globalAlpha = 1;
        }
        // Inner shadow: the hull overhangs the compartment
        const edge = 10;
        const shade = (x: number, y: number, ww: number, hh: number, x1: number, y1: number, x2: number, y2: number, a: number) => {
          const grd = ctx.createLinearGradient(x1, y1, x2, y2);
          grd.addColorStop(0, `rgba(3,5,12,${a})`);
          grd.addColorStop(1, 'rgba(3,5,12,0)');
          ctx.fillStyle = grd;
          ctx.fillRect(x, y, ww, hh);
        };
        shade(rx, ry, rw, edge, 0, ry, 0, ry + edge, 0.75);
        shade(rx, ry, edge, rh, rx, 0, rx + edge, 0, 0.6);
        shade(rx + rw - edge, ry, edge, rh, rx + rw, 0, rx + rw - edge, 0, 0.45);
        shade(rx, ry + rh - edge, rw, edge, 0, ry + rh, 0, ry + rh - edge, 0.35);
        // Room light: a strip in the room's colour along the top wall
        ctx.fillStyle = def.color;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(rx + 6, ry + 1, Math.min(18, rw / 4), 2);
        ctx.globalAlpha = 1;

        ctx.font = "9px 'Pixeloid Sans', ui-monospace, monospace";
        ctx.textAlign = 'center';
        // Name stencilled on a small plate at the bottom
        const lines = wrapText(ctx, def.name, rw - 12);
        const band = lines.length * 11 + 4;
        ctx.globalAlpha = 0.7;
        ctx.fillStyle = '#05070d';
        ctx.fillRect(rx + 4, ry + rh - band - 3, rw - 8, band);
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#dbe6f5';
        lines.forEach((ln, i) => ctx.fillText(ln, rx + rw / 2, ry + rh - band + 6 + i * 11));
        // Level pips, top right
        for (let l = 0; l < def.costs.length; l++) {
          ctx.fillStyle = l < room.level ? def.color : '#2a3550';
          ctx.fillRect(rx + rw - 8 - (def.costs.length - 1 - l) * 7, ry + 5, 5, 5);
        }
        // Power warning
        const st = status.get(room.uid);
        const drawsPower = (def.power[room.level - 1] ?? 0) > 0;
        if (st && drawsPower && p.fx.powerEfficiency < 1) {
          ctx.fillStyle = (Math.floor(t / 400) % 2 || !moving) ? '#ffc24d' : '#7a5a10';
          ctx.font = "9px 'Pixeloid Sans', ui-monospace, monospace";
          ctx.textAlign = 'left';
          ctx.fillText('⚡', rx + 5, ry + rh - band - 6);
        }
      }

      // Bulkheads: hull-plated walls between every compartment, with lit doorways where two rooms meet
      const wall = '#2b3954';
      const wallHi = '#41557a';
      ctx.fillStyle = wall;
      // Outer deck frame
      ctx.fillRect(x0 - 3, y0 - 3, gridW + 6, W2 * 2);
      ctx.fillRect(x0 - 3, sternY - W2, gridW + 6, W2 * 2);
      ctx.fillRect(x0 - 3, y0 - 3, W2 * 2, rows * CELL + 6);
      ctx.fillRect(x0 + gridW - W2, y0 - 3, W2 * 2, rows * CELL + 6);
      const door = (x: number, y: number, vertical: boolean, lit: boolean) => {
        ctx.fillStyle = '#05070d';
        if (vertical) ctx.fillRect(x - W2, y - 9, W2 * 2, 18);
        else ctx.fillRect(x - 9, y - W2, 18, W2 * 2);
        ctx.fillStyle = lit ? '#ffb84d' : '#3a4a68';
        if (vertical) { ctx.fillRect(x - W2, y - 10, W2 * 2, 1); ctx.fillRect(x - W2, y + 9, W2 * 2, 1); }
        else { ctx.fillRect(x - 10, y - W2, 1, W2 * 2); ctx.fillRect(x + 9, y - W2, 1, W2 * 2); }
      };
      const doors: [number, number, boolean, boolean][] = [];
      // Vertical walls between columns
      for (let y = 0; y < rows; y++)
        for (let x = 1; x < cols; x++) {
          const a = owner[y][x - 1], b2 = owner[y][x];
          if (a && a === b2) continue;
          const wx = x0 + x * CELL;
          ctx.fillStyle = wall;
          ctx.fillRect(wx - W2, y0 + y * CELL - W2, W2 * 2, CELL + W2 * 2);
          ctx.fillStyle = wallHi;
          ctx.fillRect(wx - W2, y0 + y * CELL - W2, 1, CELL + W2 * 2);
          if (a || b2) doors.push([wx, y0 + y * CELL + CELL / 2, true, !!(a && b2)]);
        }
      // Horizontal walls between rows (segment seams are heavier)
      for (let y = 1; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const a = owner[y - 1][x], b2 = owner[y][x];
          if (a && a === b2) continue;
          const wy = y0 + y * CELL;
          const seam = y % segRows === 0;
          ctx.fillStyle = seam ? '#34466a' : wall;
          ctx.fillRect(x0 + x * CELL - W2, wy - W2 - (seam ? 1 : 0), CELL + W2 * 2, W2 * 2 + (seam ? 2 : 0));
          ctx.fillStyle = wallHi;
          ctx.fillRect(x0 + x * CELL - W2, wy - W2 - (seam ? 1 : 0), CELL + W2 * 2, 1);
          if (a || b2) doors.push([x0 + x * CELL + CELL / 2, wy, false, !!(a && b2)]);
        }
      for (const d of doors) door(...d);
      // Selected room outline goes on top of the walls
      const selRoom = p.state.ship.rooms.find((r) => r.uid === p.selectedUid);
      if (selRoom) {
        const [w, h] = p.data.rooms.get(selRoom.roomId)!.size;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.strokeRect(x0 + selRoom.x * CELL + 2, y0 + selRoom.y * CELL + 2, w * CELL - 4, h * CELL - 4);
      }

      // Move targets
      for (const c of p.targets) {
        ctx.strokeStyle = '#6dff9e';
        ctx.lineWidth = 2;
        ctx.strokeRect(x0 + c.x * CELL + 6, y0 + c.y * CELL + 6, CELL - 12, CELL - 12);
      }

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Pointer handling: tap vs long-press
  const press = useRef<{ x: number; y: number; timer: number; long: boolean } | null>(null);
  const cellAt = (clientX: number, clientY: number) => {
    const rect = ref.current!.getBoundingClientRect();
    const { x0, y0, cols, rows } = geom.current;
    const cx = Math.floor((clientX - rect.left - x0) / CELL);
    const cy = Math.floor((clientY - rect.top - y0) / CELL);
    return cx >= 0 && cy >= 0 && cx < cols && cy < rows ? { x: cx, y: cy } : null;
  };
  const onDown = (e: PointerEvent) => {
    const x = e.clientX, y = e.clientY;
    const timer = window.setTimeout(() => {
      if (!press.current) return;
      press.current.long = true;
      const c = cellAt(x, y);
      if (c) propsRef.current.onLongPress(c);
    }, LONG_PRESS_MS);
    press.current = { x, y, timer, long: false };
  };
  const onMove = (e: PointerEvent) => {
    const pr = press.current;
    if (pr && Math.hypot(e.clientX - pr.x, e.clientY - pr.y) > 10) {
      clearTimeout(pr.timer);
      press.current = null;
    }
  };
  const onUp = (e: PointerEvent) => {
    const pr = press.current;
    press.current = null;
    if (!pr) return;
    clearTimeout(pr.timer);
    if (!pr.long) propsRef.current.onTap(cellAt(e.clientX, e.clientY));
  };

  return (
    <canvas
      ref={ref}
      class="mothership"
      style={{ width: '100%', height: `${height}px`, touchAction: 'pan-y', display: 'block', borderRadius: 10, border: '1px solid var(--line)' }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={() => { if (press.current) clearTimeout(press.current.timer); press.current = null; }}
      onContextMenu={(e) => e.preventDefault()}
      data-cols={cols}
    />
  );
}
