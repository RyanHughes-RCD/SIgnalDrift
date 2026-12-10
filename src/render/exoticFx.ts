// Moving particle effects for exotic weapons. Each exotic names a style + colours in weapons.json (`fx`);
// this draws it on a small canvas laid over the weapon's sprite. Pure canvas, no assets.
import type { WeaponFx } from '../data/schemas';

export type FxStyle = WeaponFx['style'];

interface P {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  color: string;
  a: number; // angle / phase
  r: number; // radius / extra
  trail?: { x: number; y: number }[];
}

/**
 * Starts the effect on `canvas`. Coordinates are in units of the sprite's half-size (R = 1):
 * the sprite covers [-1, 1] and the canvas extends to `extent` in every direction.
 * Returns a stop function. `intensity` (0..1) thins the effect out, e.g. for a half-decoded signal.
 */
export function startFx(canvas: HTMLCanvasElement, fx: WeaponFx, spritePx: number, extent: number, intensity = 1): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssPx = spritePx * extent;
  canvas.width = Math.round(cssPx * dpr);
  canvas.height = Math.round(cssPx * dpr);
  const R = (spritePx / 2) * dpr; // pixels per unit
  const C = canvas.width / 2;
  const px = Math.max(1, Math.round(dpr * Math.max(1, spritePx / 24))); // one "pixel" of the pixel-art look
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
  const colors = fx.colors;
  const density = (fx.density ?? 1) * Math.max(0.05, intensity);
  const speed = fx.speed ?? 1;
  const ps: P[] = [];
  let spawnAcc = 0;
  let time = 0;
  let last = performance.now();
  let raf = 0;
  // Bolt / chain state for the lightning styles.
  let boltTimer = 0;
  let bolts: { pts: { x: number; y: number }[]; age: number; color: string }[] = [];

  const add = (p: Partial<P>) => ps.push({ x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, size: 1, color: pick(colors), a: 0, r: 0, ...p });
  const sx = (x: number) => C + x * R;
  const sy = (y: number) => C + y * R;
  const square = (x: number, y: number, s: number) => ctx.fillRect(Math.round(sx(x) - (s * px) / 2), Math.round(sy(y) - (s * px) / 2), s * px, s * px);
  const jag = (x0: number, y0: number, x1: number, y1: number, rough: number) => {
    const pts = [{ x: x0, y: y0 }];
    const n = 5;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      pts.push({ x: x0 + (x1 - x0) * t + rnd(-rough, rough), y: y0 + (y1 - y0) * t + rnd(-rough, rough) });
    }
    pts.push({ x: x1, y: y1 });
    return pts;
  };

  // How many particles per second each style spawns at density 1.
  const RATE: Record<FxStyle, number> = {
    embers: 14, bubbles: 7, sparks: 22, lightning: 0, chain: 0, burst: 0, notes: 2.2, inward: 16, orbit: 0, flock: 0, rays: 6, rings: 1.6, bounce: 0,
  };
  // Styles with a fixed population, created up front.
  const fixed = (n: number, make: (i: number) => Partial<P>) => {
    for (let i = 0; i < Math.max(1, Math.round(n * density)); i++) add({ life: Infinity, ...make(i) });
  };
  if (fx.style === 'orbit') fixed(10, (i) => ({ a: (i / 10) * Math.PI * 2, r: rnd(1.05, 1.45), vx: rnd(0.8, 1.4), size: pick([1, 1, 2]), trail: [] }));
  if (fx.style === 'flock') fixed(16, () => ({ x: rnd(-1, 1), y: rnd(-1, 1), a: rnd(0, 6.28), size: 1 }));
  if (fx.style === 'bounce') fixed(4, () => ({ x: rnd(-1, 1), y: rnd(-1, 1), vx: pick([-1, 1]) * rnd(1.6, 2.4), vy: pick([-1, 1]) * rnd(1.6, 2.4), size: 2, trail: [] }));

  const spawn = () => {
    switch (fx.style) {
      case 'embers':
        add({ x: rnd(-0.8, 0.8), y: rnd(0, 0.8), vy: -rnd(0.5, 0.9), a: rnd(0, 6.28), life: rnd(1, 1.8), size: pick([1, 1, 2]) });
        break;
      case 'bubbles':
        add({ x: rnd(-0.7, 0.7), y: rnd(0.2, 0.9), vy: -rnd(0.25, 0.45), a: rnd(0, 6.28), life: rnd(1.4, 2.2), size: pick([1, 2, 2]) });
        break;
      case 'sparks': {
        const ang = rnd(0, Math.PI * 2);
        add({ x: rnd(-0.6, 0.6), y: rnd(-0.6, 0.6), vx: Math.cos(ang) * rnd(1, 2), vy: Math.sin(ang) * rnd(1, 2), life: rnd(0.2, 0.45), size: 1 });
        break;
      }
      case 'notes':
        add({ x: rnd(-0.9, 0.9), y: rnd(0.2, 0.7), vy: -rnd(0.3, 0.5), a: rnd(0, 6.28), life: rnd(1.6, 2.4), size: 1 });
        break;
      case 'inward': {
        const ang = rnd(0, Math.PI * 2);
        add({ a: ang, r: rnd(1.4, 1.75), life: rnd(1.1, 1.6), size: pick([1, 1, 2]) });
        break;
      }
      case 'rays':
        add({ a: rnd(0, Math.PI * 2), life: rnd(0.9, 1.4), r: rnd(0.9, 1.5), size: 1 });
        break;
      case 'rings':
        add({ life: 1.3, size: 1 });
        break;
      default:
        break;
    }
  };

  const frame = (nowMs: number) => {
    const dt = Math.min(0.05, (nowMs - last) / 1000) * speed;
    last = nowMs;
    time += dt;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'lighter';

    spawnAcc += dt * RATE[fx.style] * density;
    while (spawnAcc >= 1) {
      spawnAcc -= 1;
      spawn();
    }
    // Burst: a bloom of petals every couple of seconds.
    if (fx.style === 'burst') {
      boltTimer -= dt;
      if (boltTimer <= 0) {
        boltTimer = rnd(1.6, 2.4);
        const n = Math.max(3, Math.round(9 * density));
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2 + rnd(-0.2, 0.2);
          const v = rnd(1.2, 1.8);
          add({ vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, life: rnd(0.9, 1.3), size: 2, a: ang });
        }
      }
    }
    // Lightning: a bolt strikes the weapon from above now and then. Chain: a bolt forks between 3-5 points.
    if (fx.style === 'lightning' || fx.style === 'chain') {
      boltTimer -= dt;
      if (boltTimer <= 0) {
        boltTimer = (fx.style === 'chain' ? rnd(0.35, 0.7) : rnd(0.8, 1.6)) / Math.max(0.3, density);
        if (fx.style === 'lightning') {
          const x = rnd(-0.6, 0.6);
          bolts.push({ pts: jag(x + rnd(-0.4, 0.4), -extent / 1.0, x, rnd(-0.2, 0.3), 0.18), age: 0, color: pick(colors) });
          for (let i = 0; i < 5; i++) add({ x, y: 0, vx: rnd(-1.5, 1.5), vy: rnd(-1.5, 0.5), life: 0.3, size: 1 });
        } else {
          // Hop target to target around the weapon, like a chain arc jumping through a swarm.
          const hops = Math.floor(rnd(3, 6));
          let ang = rnd(0, Math.PI * 2);
          let prev = { x: rnd(-0.4, 0.4), y: rnd(-0.3, 0.3) };
          const color = pick(colors);
          for (let i = 0; i < hops; i++) {
            ang += rnd(0.9, 1.8);
            const next = { x: Math.cos(ang) * rnd(0.9, 1.5), y: Math.sin(ang) * rnd(0.9, 1.5) };
            bolts.push({ pts: jag(prev.x, prev.y, next.x, next.y, 0.14), age: -i * 0.04, color });
            add({ x: next.x, y: next.y, life: 0.35, size: 2, r: 1 }); // the "target" flash
            prev = next;
          }
        }
      }
      for (const b of bolts) {
        b.age += dt;
        if (b.age < 0) continue;
        const alpha = Math.max(0, 1 - b.age / 0.22);
        ctx.strokeStyle = b.color;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = px;
        ctx.beginPath();
        b.pts.forEach((p, i) => (i ? ctx.lineTo(sx(p.x), sy(p.y)) : ctx.moveTo(sx(p.x), sy(p.y))));
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.35;
        ctx.lineWidth = px * 3;
        ctx.stroke();
      }
      bolts = bolts.filter((b) => b.age < 0.22);
    }
    // Flock target drifts on a lissajous curve around the weapon.
    const fxT = Math.sin(time * 1.3) * 1.1;
    const fyT = Math.sin(time * 2.1 + 1) * 0.9;

    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.age += dt;
      if (p.age >= p.life) {
        ps.splice(i, 1);
        continue;
      }
      const k = p.life === Infinity ? 1 : p.age / p.life; // 0..1
      const fade = p.life === Infinity ? 1 : Math.min(1, (1 - k) * 2.5, k * 8);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = fade;
      switch (fx.style) {
        case 'embers':
          p.x += (p.vx + Math.sin(time * 3 + p.a) * 0.25) * dt;
          p.y += p.vy * dt;
          square(p.x, p.y, p.size);
          break;
        case 'bubbles': {
          p.x += Math.sin(time * 2.5 + p.a) * 0.2 * dt;
          p.y += p.vy * dt;
          const rr = (p.size + 1) * px;
          ctx.lineWidth = Math.max(1, px * 0.75);
          ctx.beginPath();
          // Pops into a wider, fading ring at the end of its life.
          ctx.arc(sx(p.x), sy(p.y), k > 0.85 ? rr * (1 + (k - 0.85) * 8) : rr, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }
        case 'sparks':
        case 'lightning':
        case 'chain':
        case 'burst':
          p.vx *= 1 - (fx.style === 'burst' ? 2.2 : 0.5) * dt;
          p.vy = p.vy * (1 - (fx.style === 'burst' ? 2.2 : 0.5) * dt) + (fx.style === 'sparks' ? 1.5 : fx.style === 'burst' ? 0.4 : 0) * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (fx.style === 'burst') {
            // Petal: a short rotated bar.
            p.a += dt * 4;
            const l = 1.6 * px;
            ctx.save();
            ctx.translate(sx(p.x), sy(p.y));
            ctx.rotate(p.a);
            ctx.fillRect(-l, -px / 2, l * 2, px);
            ctx.restore();
          } else if (p.r === 1) {
            ctx.globalAlpha = fade * 0.8;
            square(p.x, p.y, 3 - Math.floor(k * 2));
          } else {
            ctx.lineWidth = px;
            ctx.beginPath();
            ctx.moveTo(sx(p.x), sy(p.y));
            ctx.lineTo(sx(p.x - p.vx * 0.04), sy(p.y - p.vy * 0.04));
            ctx.stroke();
          }
          break;
        case 'notes': {
          p.x += Math.sin(time * 2 + p.a) * 0.35 * dt;
          p.y += p.vy * dt;
          // A tiny pixel quaver: head + stem + flag.
          const x = Math.round(sx(p.x)), y = Math.round(sy(p.y));
          ctx.fillRect(x - px, y, px * 2, px * 2);
          ctx.fillRect(x + px, y - px * 4, px, px * 5);
          ctx.fillRect(x + px * 2, y - px * 4, px, px);
          break;
        }
        case 'inward': {
          const r = p.r * (1 - k);
          const ang = p.a + k * 2.4;
          p.x = Math.cos(ang) * r;
          p.y = Math.sin(ang) * r * 0.8;
          ctx.globalAlpha = Math.min(1, k * 3) * (1 - k * 0.6);
          square(p.x, p.y, p.size);
          break;
        }
        case 'orbit': {
          p.a += p.vx * dt * 1.6;
          p.x = Math.cos(p.a) * p.r;
          p.y = Math.sin(p.a) * p.r * 0.45 + Math.cos(p.a) * p.r * 0.2;
          p.trail!.push({ x: p.x, y: p.y });
          if (p.trail!.length > 6) p.trail!.shift();
          p.trail!.forEach((t, j) => {
            ctx.globalAlpha = ((j + 1) / p.trail!.length) * 0.5;
            square(t.x, t.y, 1);
          });
          // Dim on the far side of the orbit, so it reads as going behind the gun.
          ctx.globalAlpha = Math.sin(p.a) > 0 ? 1 : 0.35;
          square(p.x, p.y, p.size);
          break;
        }
        case 'flock': {
          const tx = fxT + Math.cos(p.a + time) * 0.3;
          const ty = fyT + Math.sin(p.a + time * 1.3) * 0.3;
          p.vx += (tx - p.x) * 3 * dt;
          p.vy += (ty - p.y) * 3 * dt;
          const v = Math.hypot(p.vx, p.vy);
          if (v > 1.6) {
            p.vx *= 1.6 / v;
            p.vy *= 1.6 / v;
          }
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          // Tiny chevron pointing where it flies.
          const ang = Math.atan2(p.vy, p.vx);
          ctx.save();
          ctx.translate(sx(p.x), sy(p.y));
          ctx.rotate(ang);
          ctx.fillRect(-px, -px, px, px);
          ctx.fillRect(-px, 0, px, px);
          ctx.fillRect(0, -px / 2, px, px);
          ctx.restore();
          break;
        }
        case 'rays': {
          const ang = p.a + time * 0.4;
          const r0 = 0.5 + k * 0.6;
          const r1 = r0 + 0.35 * p.r;
          ctx.globalAlpha = fade * 0.55;
          ctx.lineWidth = px;
          ctx.beginPath();
          ctx.moveTo(sx(Math.cos(ang) * r0), sy(Math.sin(ang) * r0));
          ctx.lineTo(sx(Math.cos(ang) * r1), sy(Math.sin(ang) * r1));
          ctx.stroke();
          break;
        }
        case 'rings': {
          const r = (0.4 + k * 1.3) * R;
          ctx.globalAlpha = (1 - k) * 0.8;
          ctx.lineWidth = px;
          ctx.beginPath();
          ctx.ellipse(C, C, r, r * 0.55, 0, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }
        case 'bounce': {
          const lim = extent * 0.9 - 0.05;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (Math.abs(p.x) > lim) { p.vx *= -1; p.x = Math.sign(p.x) * lim; p.color = pick(colors); }
          if (Math.abs(p.y) > lim) { p.vy *= -1; p.y = Math.sign(p.y) * lim; p.color = pick(colors); }
          p.trail!.push({ x: p.x, y: p.y });
          if (p.trail!.length > 8) p.trail!.shift();
          p.trail!.forEach((t, j) => {
            ctx.globalAlpha = ((j + 1) / p.trail!.length) * 0.6;
            square(t.x, t.y, 1);
          });
          ctx.globalAlpha = 1;
          square(p.x, p.y, p.size);
          break;
        }
      }
    }
    // Rays also get a soft pulsing core.
    if (fx.style === 'rays' || fx.style === 'inward') {
      const g = ctx.createRadialGradient(C, C, 0, C, C, R * 1.1);
      const pulse = 0.25 + Math.sin(time * 2.2) * 0.08;
      const col = fx.style === 'rays' ? colors[0] : colors[colors.length - 1];
      g.addColorStop(0, col + Math.round(pulse * 255).toString(16).padStart(2, '0'));
      g.addColorStop(1, col + '00');
      ctx.globalAlpha = Math.max(0.2, intensity);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}
