// Placeholder mothership view: a downward-scrolling parallax starfield and a pixel ship.
// The full room grid replaces the ship sprite in Milestone 3.
import { useEffect, useRef } from 'preact/hooks';
import { artUrl } from '../ui/components/Sprite';

const SHIP = [
  '.....XX.....',
  '....XXXX....',
  '....X##X....',
  '...XXXXXX...',
  '...XX##XX...',
  '..XXXXXXXX..',
  '.XXX####XXX.',
  'XXXXXXXXXXXX',
  'XX.XXXXXX.XX',
  'X..XX..XX..X',
  '...O....O...',
];

export function Starfield({ planetColor, planetArt, planetSize = 40, reduceMotion }: { planetColor?: string; planetArt?: string; planetSize?: number; reduceMotion: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    let planetImg: HTMLImageElement | null = null;
    if (planetArt) {
      const img = new Image();
      img.onload = () => { planetImg = img; };
      img.src = artUrl(planetArt);
    }
    const pSize = Math.round(planetSize * 0.7);
    const W = 160, H = 105;
    canvas.width = W;
    canvas.height = H;
    ctx.imageSmoothingEnabled = false; // set after resizing: a resize resets context state
    const stars = Array.from({ length: 90 }, () => ({ x: Math.random() * W, y: Math.random() * H, z: 0.2 + Math.random() * 0.8 }));
    let raf = 0;
    let planetY = -30;
    let last = performance.now();
    const draw = (t: number) => {
      const dt = Math.min(50, t - last) / 16;
      last = t;
      ctx.fillStyle = '#02030a';
      ctx.fillRect(0, 0, W, H);
      if (planetColor || planetImg) {
        planetY += reduceMotion ? 0 : 0.03 * dt;
        if (planetY > H + 30) planetY = -30;
      }
      if (planetImg) {
        ctx.globalAlpha = 0.85;
        ctx.drawImage(planetImg, Math.round(30 - pSize / 2), Math.round(planetY - pSize / 2), pSize, pSize);
        ctx.globalAlpha = 1;
      } else if (planetColor) {
        ctx.fillStyle = planetColor;
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.arc(30, planetY, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      for (const s of stars) {
        if (!reduceMotion) s.y += s.z * 0.6 * dt;
        if (s.y > H) { s.y = 0; s.x = Math.random() * W; }
        ctx.fillStyle = s.z > 0.7 ? '#ffffff' : s.z > 0.4 ? '#8fa3c0' : '#3c4a63';
        ctx.fillRect(Math.round(s.x), Math.round(s.y), 1, s.z > 0.8 ? 2 : 1);
      }
      const sx = Math.round(W / 2 - 6 * 2), sy = 30;
      for (let y = 0; y < SHIP.length; y++)
        for (let x = 0; x < SHIP[y].length; x++) {
          const c = SHIP[y][x];
          if (c === '.') continue;
          ctx.fillStyle = c === '#' ? '#4fe3ff' : c === 'O' ? (Math.floor(t / 120) % 2 ? '#ffb84d' : '#ff5e7a') : '#9fb3c8';
          ctx.fillRect(sx + x * 2, sy + y * 2, 2, 2);
        }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [planetColor, planetArt, planetSize, reduceMotion]);
  return (
    <div class="sky">
      <canvas ref={ref} />
    </div>
  );
}
