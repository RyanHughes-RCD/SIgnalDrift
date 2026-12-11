// Small pieces for showing droids: rarity, perks, Resonance, health, ammo and Fit.
import type { GameData } from '../../data';
import type { Robot } from '../../state/types';
import { Bar } from './bits';
import { droidOf, resonanceFor, allPerkIds, rollQuality, type Fit } from '../../core/droids';
import { describeMod } from '../screens/Hangar';

export function tagColor(data: GameData, tag: string): string {
  return data.resonance.get(tag as never)?.color ?? 'var(--muted)';
}

export function PerkChip({ data, id, sig }: { data: GameData; id: string; sig?: boolean }) {
  const p = data.droidPerks.get(id);
  if (!p) return null;
  return (
    <span class={`perk ${sig ? 'sig' : ''}`} title={`${p.description} (${p.tags.join(', ')})`}>
      {p.tags.map((t) => <i key={t} class="dot" style={{ background: tagColor(data, t) }} />)}
      {p.name}
    </span>
  );
}

export function PerkLine({ data, id, sig, children }: { data: GameData; id: string; sig?: boolean; children?: preact.ComponentChildren }) {
  const p = data.droidPerks.get(id);
  if (!p) return null;
  return (
    <div class="tiny" style={{ marginTop: 4 }}>
      <div class="row">
        <span><PerkChip data={data} id={id} sig={sig} /> <span class="muted">{sig ? 'signature' : p.tags.map((t) => data.resonance.get(t)?.name ?? t).join(' · ')}</span></span>
        {children && <span class="btn-row">{children}</span>}
      </div>
      <div class="muted">{p.description}</div>
    </div>
  );
}

export function ResonanceChips({ data, perkIds }: { data: GameData; perkIds: string[] }) {
  const res = resonanceFor(data, perkIds);
  if (!res.length) return null;
  return (
    <span>
      {res.map((r) => (
        <span key={r.tag} class="tag" style={{ color: r.color, marginRight: 4, opacity: r.tier ? 1 : 0.55 }} title={r.modifiers.map((m) => describeMod(data, m)).join(', ')}>
          {r.name} {r.tier ? 'I'.repeat(r.tier) : `${r.count}/${r.next}`}
        </span>
      ))}
    </span>
  );
}

export function RarityLabel({ rarity }: { rarity: string }) {
  return <span class={`tag rarity-${rarity}`} style={rarity === 'common' ? { color: 'var(--common)' } : undefined}>{rarity}</span>;
}

/** "Marksman 3 of 4" style summary of how focused a roll is. */
export function RollQuality({ data, robot }: { data: GameData; robot: Robot }) {
  const q = rollQuality(data, allPerkIds(data, robot));
  if (!q.tag) return null;
  return (
    <span class="tiny muted">
      Roll focus: <span style={{ color: tagColor(data, q.tag) }}>{data.resonance.get(q.tag)?.name}</span> {q.count}/{q.total}
    </span>
  );
}

export function HpBar({ hp, max, thin }: { hp: number; max: number; thin?: boolean }) {
  const f = hp / max;
  return <Bar value={hp} max={max} kind={`hp ${f <= 0.25 ? 'crit' : f < 0.5 ? 'low' : ''} ${thin ? 'thin' : ''}`} />;
}

export function AmmoBar({ ammo, max, thin }: { ammo: number; max: number; thin?: boolean }) {
  return <Bar value={ammo} max={Math.max(1, max)} kind={`ammo ${thin ? 'thin' : ''}`} />;
}

/** Three dots: droid ↔ weapon, weapon ↔ expedition type, droid ↔ expedition type. Gold when all three line up. */
export function FitPips({ fit }: { fit: Fit }) {
  const title = [
    fit.droidWeapon ? 'Droid trusts this weapon' : 'Weapon outside its doctrine',
    fit.weaponType === 'favored' ? 'Weapon suits this run' : fit.weaponType === 'punished' ? 'Weapon punished on this run' : 'Weapon neutral here',
    fit.droidType ? 'Droid built for this run' : 'Droid not built for this run',
  ].join(' · ');
  return (
    <span class={`fitpips ${fit.perfect ? 'perfect' : ''}`} title={title}>
      <i class={fit.droidWeapon ? 'on' : ''} />
      <i class={fit.weaponType === 'favored' ? 'on' : fit.weaponType === 'punished' ? 'bad' : ''} />
      <i class={fit.droidType ? 'on' : ''} />
    </span>
  );
}

export function fitText(fit: Fit): string {
  if (fit.perfect) return `Perfect Fit ×${fit.mult.toFixed(2)}`;
  const parts = [];
  if (fit.droidWeapon) parts.push('trusted weapon');
  if (fit.weaponType === 'favored') parts.push('weapon suits run');
  if (fit.weaponType === 'punished') parts.push('weapon punished');
  if (fit.droidType) parts.push('built for this run');
  return parts.length ? `${parts.join(', ')} ×${fit.mult.toFixed(2)}` : 'no fit';
}

export function DoctrineLine({ data, robot }: { data: GameData; robot: Robot }) {
  const d = droidOf(data, robot);
  return (
    <div class="tiny muted">
      Doctrine: {d.doctrine.families.join(', ')} · {d.doctrine.expeditionTypes.map((t) => data.expeditionTypes.get(t)?.name ?? t).join(', ')}
    </div>
  );
}
