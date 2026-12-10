// A weapon's sprite, plus its moving particle effect when the weapon has one (exotics).
import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { GameData } from '../../data';
import type { WeaponDef } from '../../data/schemas';
import { Sprite } from './Sprite';
import { startFx } from '../../render/exoticFx';

/** The canvas reaches this many sprite half-sizes out from the centre, so particles can leave the icon. */
const EXTENT = 1.9;

export function WeaponIcon({
  data, def, size = 32, intensity = 1, silhouette = false, children,
}: {
  data: GameData;
  def: WeaponDef;
  size?: number;
  /** 0..1: how much of the particle effect plays (e.g. a signal's quest progress). */
  intensity?: number;
  silhouette?: boolean;
  /** Draw these instead of the sprite (the particle effect still plays). */
  children?: ComponentChildren;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const fx = def.fx;
  useEffect(() => {
    if (!fx || !ref.current || intensity <= 0) return;
    if (document.body.classList.contains('reduce-motion') || matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    return startFx(ref.current, fx, size, EXTENT, intensity);
  }, [fx, size, intensity]);
  const elColor = data.elements.get(def.element)?.color ?? '#9fb3c8';
  const glow = fx ? `drop-shadow(0 0 ${Math.max(2, size / 10)}px ${fx.colors[0]})` : undefined;
  const canvasPx = size * EXTENT;
  return (
    <span class="weapon-icon" style={{ width: `${size}px`, height: `${size}px` }}>
      {fx && intensity > 0 && (
        <canvas
          ref={ref}
          class="weapon-fx"
          style={{ width: `${canvasPx}px`, height: `${canvasPx}px`, left: `${(size - canvasPx) / 2}px`, top: `${(size - canvasPx) / 2}px` }}
        />
      )}
      <span style={{ filter: silhouette ? 'brightness(0) drop-shadow(0 0 2px var(--exotic))' : glow, display: 'inline-flex' }}>
        {children ?? <Sprite kind="item" color={elColor} accent="#ffffff" size={size} art={def.art} alt={def.name} />}
      </span>
    </span>
  );
}
