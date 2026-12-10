import type { ComponentChildren } from 'preact';
import type { GameData } from '../../data';
import { formatDuration } from '../../core/clock';
import { artUrl } from './Sprite';

export function Bar({ value, max, kind = '', marker }: { value: number; max: number; kind?: string; marker?: number }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div class={`bar ${kind}`}>
      <span style={{ width: `${pct}%` }} />
      {marker !== undefined && <i style={{ position: 'absolute', left: `${Math.min(100, (marker / max) * 100)}%`, top: 0, bottom: 0, width: 2, background: '#fff' }} />}
    </div>
  );
}

export function Timer({ until, now }: { until?: number; now: number }) {
  if (until === undefined) return null;
  return <span>{formatDuration(until - now)}</span>;
}

export function FactionName({ data, id }: { data: GameData; id: string }) {
  const f = data.factions.get(id);
  return (
    <span class="row gap" style={{ color: f?.color, display: 'inline-flex', gap: 4 }}>
      {f?.art && <img class="sprite" src={artUrl(f.art)} width={16} height={16} alt="" />}
      {f?.name ?? id}
    </span>
  );
}

export function ElementTag({ data, id }: { data: GameData; id: string | null | undefined }) {
  if (!id) return <span class="muted tiny">unarmed</span>;
  const el = data.elements.get(id);
  return (
    <span class="tag" style={{ color: el?.color }}>
      {el?.art && <img class="sprite" src={artUrl(el.art)} width={12} height={12} alt="" style={{ verticalAlign: '-2px', marginRight: 2 }} />}
      {el?.name ?? id}
    </span>
  );
}

export function RarityTag({ rarity }: { rarity: string }) {
  return <span class={`tag rarity-${rarity}`}>{rarity}</span>;
}

export function Card({ children, onClick, alert, class: cls = '' }: { children: ComponentChildren; onClick?: () => void; alert?: boolean; class?: string }) {
  return (
    <div class={`card ${onClick ? 'tap' : ''} ${alert ? 'alert' : ''} ${cls}`} onClick={onClick}>
      {children}
    </div>
  );
}

export function Cost({ data, cost }: { data: GameData; cost: Record<string, number> }) {
  return (
    <span class="tiny muted">
      {Object.entries(cost)
        .map(([id, n]) => `${n} ${data.materials.get(id)?.name ?? id}`)
        .join(', ')}
    </span>
  );
}

export function timeAgo(ms: number) {
  return formatDuration(ms);
}

export function clockTime(gameMs: number) {
  const d = new Date(gameMs);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
