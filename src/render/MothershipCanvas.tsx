// Canvas mothership: top-down, bow at the top, over a downward-scrolling parallax starfield.
// Rooms sit on a grid of 2 columns x 3 rows per hull segment. Tap = select, long-press = manage.
import { useEffect, useRef } from 'preact/hooks';
import type { GameData } from '../data';
import type { SaveState } from '../state/types';
import type { ShipEffects } from '../core/ship';

export const CELL = 78;
const BOW = 86;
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
    const stars = Array.from({ length: 160 }, () => ({ x: Math.random(), y: Math.random(), z: 0.2 + Math.random() * 0.8 }));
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

      // Space
      ctx.fillStyle = '#02030a';
      ctx.fillRect(0, 0, W, H);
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
        ctx.fillStyle = s.z > 0.75 ? '#ffffff' : s.z > 0.45 ? '#8fa3c0' : '#3c4a63';
        ctx.fillRect(Math.round(s.x * W), Math.round(s.y * H), s.z > 0.8 ? 2 : 1, s.z > 0.8 ? 3 : 1);
      }

      // Hull geometry
      const cols = p.data.balance.ship.segmentCols;
      const rows = p.data.balance.ship.segmentRows * p.state.ship.segments;
      const gridW = cols * CELL;
      const x0 = Math.round((W - gridW) / 2);
      const y0 = PAD_Y + BOW;
      geom.current = { x0, y0, cols, rows };
      const hullPad = 14;

      const sternY = y0 + rows * CELL;
      const hullW = gridW + hullPad * 2;
      const bowImg = sprite(p.data.balance.ship.art?.bow);
      const sternImg = sprite(p.data.balance.ship.art?.stern);
      if (bowImg && sternImg) {
        // Sprite hull: bow and stern art around a plated body.
        const sh = Math.round((sternImg.height / sternImg.width) * hullW);
        const sternTop = sternY + 10;
        for (const fx of [0.37, 0.63]) {
          const flick = moving ? 5 + Math.sin(t / 60 + fx * 10) * 4 : 5;
          const ex = x0 - hullPad + hullW * fx;
          ctx.fillStyle = '#ff5e7a';
          ctx.fillRect(ex - 6, sternTop + sh - 8, 12, 8 + flick);
          ctx.fillStyle = '#ffb84d';
          ctx.fillRect(ex - 3, sternTop + sh - 8, 6, 5 + flick);
        }
        ctx.fillStyle = '#1a2436';
        ctx.strokeStyle = '#4b5d7a';
        ctx.lineWidth = 2;
        ctx.fillRect(x0 - hullPad, y0 - 10, hullW, sternTop - (y0 - 10) + 4);
        ctx.strokeRect(x0 - hullPad, y0 - 10, hullW, sternTop - (y0 - 10) + 4);
        ctx.drawImage(sternImg, x0 - hullPad, sternTop, hullW, sh);
        const bh = Math.round((bowImg.height / bowImg.width) * hullW);
        ctx.drawImage(bowImg, x0 - hullPad, y0 - 6 - bh, hullW, bh);
      } else {
      // Engines (stern, flickering)
      for (const ex of [x0 + CELL * 0.45, x0 + gridW - CELL * 0.45]) {
        const flick = moving ? 6 + Math.sin(t / 60 + ex) * 4 : 6;
        ctx.fillStyle = '#ff5e7a';
        ctx.fillRect(ex - 8, sternY + STERN - 18, 16, 10 + flick);
        ctx.fillStyle = '#ffb84d';
        ctx.fillRect(ex - 4, sternY + STERN - 18, 8, 6 + flick);
      }
      // Body
      ctx.fillStyle = '#1a2436';
      ctx.strokeStyle = '#4b5d7a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0 + gridW / 2, PAD_Y);
      ctx.lineTo(x0 + gridW + hullPad, y0 - 10);
      ctx.lineTo(x0 + gridW + hullPad, sternY + STERN - 20);
      ctx.lineTo(x0 - hullPad, sternY + STERN - 20);
      ctx.lineTo(x0 - hullPad, y0 - 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Bow window
      ctx.fillStyle = '#4fe3ff';
      ctx.fillRect(x0 + gridW / 2 - 6, PAD_Y + 34, 12, 18);
      }
      // Segment seams
      ctx.strokeStyle = '#2c3a55';
      for (let sgm = 1; sgm < p.state.ship.segments; sgm++) {
        const yy = y0 + sgm * p.data.balance.ship.segmentRows * CELL;
        ctx.beginPath();
        ctx.moveTo(x0 - hullPad, yy);
        ctx.lineTo(x0 + gridW + hullPad, yy);
        ctx.stroke();
      }

      // Empty slots
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const occupied = p.state.ship.rooms.some((r) => {
            const [w, h] = p.data.rooms.get(r.roomId)!.size;
            return x >= r.x && x < r.x + w && y >= r.y && y < r.y + h;
          });
          if (occupied) continue;
          const cx = x0 + x * CELL + 4, cy = y0 + y * CELL + 4;
          const sel = p.selectedCell && p.selectedCell.x === x && p.selectedCell.y === y;
          ctx.strokeStyle = sel ? '#4fe3ff' : '#33415c';
          ctx.strokeRect(cx, cy, CELL - 8, CELL - 8);
          ctx.fillStyle = sel ? '#4fe3ff' : '#33415c';
          ctx.font = '18px ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.fillText('+', cx + (CELL - 8) / 2, cy + (CELL - 8) / 2 + 6);
        }
      ctx.setLineDash([]);

      // Rooms
      const status = new Map(p.fx.rooms.map((r) => [r.room.uid, r]));
      for (const room of p.state.ship.rooms) {
        const def = p.data.rooms.get(room.roomId)!;
        const [w, h] = def.size;
        const rx = x0 + room.x * CELL + 3, ry = y0 + room.y * CELL + 3;
        const rw = w * CELL - 6, rh = h * CELL - 6;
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
          // Pixel icon: a little block pattern in the room colour
          ctx.fillStyle = def.color;
          for (let i = 0; i < 3; i++) ctx.fillRect(rx + 6 + i * 5, ry + 6, 3, 3);
        }
        ctx.lineWidth = room.uid === p.selectedUid ? 3 : 1.5;
        ctx.strokeStyle = room.uid === p.selectedUid ? '#ffffff' : def.color;
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.font = '11px ui-monospace, monospace';
        ctx.textAlign = 'center';
        if (roomImg) {
          // Name on a dark strip along the bottom so the art stays visible
          const lines = wrapText(ctx, def.name, rw - 8);
          const band = lines.length * 12 + 4;
          ctx.globalAlpha = 0.72;
          ctx.fillStyle = '#05070d';
          ctx.fillRect(rx + 1, ry + rh - band - 1, rw - 2, band);
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#dbe6f5';
          lines.forEach((ln, i) => ctx.fillText(ln, rx + rw / 2, ry + rh - band + 10 + i * 12));
        } else {
          ctx.fillStyle = '#dbe6f5';
          const lines = wrapText(ctx, def.name, rw - 10);
          lines.forEach((ln, i) => ctx.fillText(ln, rx + rw / 2, ry + rh / 2 - ((lines.length - 1) * 13) / 2 + i * 13 + 4));
        }
        // Level pips (top right when the room has art, so they clear the name strip)
        const pipY = roomImg ? ry + 4 : ry + rh - 9;
        for (let l = 0; l < def.costs.length; l++) {
          ctx.fillStyle = l < room.level ? def.color : '#2a3550';
          ctx.fillRect(rx + rw - 8 - (def.costs.length - 1 - l) * 7, pipY, 5, 5);
        }
        // Power warning
        const st = status.get(room.uid);
        const drawsPower = (def.power[room.level - 1] ?? 0) > 0;
        if (st && drawsPower && p.fx.powerEfficiency < 1) {
          ctx.fillStyle = (Math.floor(t / 400) % 2 || !moving) ? '#ffc24d' : '#7a5a10';
          ctx.font = '12px ui-monospace, monospace';
          ctx.textAlign = 'left';
          ctx.fillText('⚡', rx + 5, ry + rh - 5);
        }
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
