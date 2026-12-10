import { useState } from 'preact/hooks';
import { QuestTracker } from './Signals';
import { useGame } from '../hooks';
import { Card, ElementTag, RarityTag } from '../components/bits';
import { WeaponIcon } from '../components/WeaponIcon';
import { Sprite } from '../components/Sprite';
import { WeaponDetail } from '../components/WeaponDetail';
import { shipEffects } from '../../core/ship';
import { todaysRotation } from '../../core/expedition';
import { go } from '../router';

const KINDS = [
  ['currency', 'Currency'],
  ['cache', 'Encrypted caches'],
  ['material', 'Materials'],
  ['component', 'Rare components'],
  ['token', 'Upgrade tokens'],
] as const;

export function Inventory() {
  const { state, data, now } = useGame();
  const [el, setEl] = useState('all');
  const [rar, setRar] = useState('all');
  const [open, setOpen] = useState<string | null>(null);
  const [use, setUse] = useState<'all' | 'equipped' | 'spare' | 'today'>('all');
  const [sort, setSort] = useState<'rarity' | 'damage' | 'name' | 'newest'>('rarity');
  const { rotation } = todaysRotation(data, state, now);
  const todays = [...new Set(Object.values(rotation))];
  // Elements some faction on today's map is weak to.
  const strongToday = new Set(todays.flatMap((f) => Object.entries(data.factions.get(f)?.elementMultipliers ?? {}).filter(([, m]) => m > 1).map(([e]) => e)));
  const holderOf = new Map(state.robots.filter((r) => r.weaponUid).map((r) => [r.weaponUid!, r]));
  const RANK: Record<string, number> = { exotic: 0, legendary: 1, rare: 2, common: 3 };
  const weapons = state.weapons
    .map((w, i) => ({ w, d: data.weapons.get(w.defId)!, i }))
    .filter(({ d }) => (el === 'all' || d.element === el) && (rar === 'all' || d.rarity === rar))
    .filter(({ w, d }) => use === 'all' || (use === 'equipped' ? holderOf.has(w.uid) : use === 'spare' ? !holderOf.has(w.uid) : strongToday.has(d.element)))
    .sort((a, b) =>
      sort === 'damage' ? b.d.baseDamage * b.w.level - a.d.baseDamage * a.w.level
        : sort === 'name' ? a.d.name.localeCompare(b.d.name)
          : sort === 'newest' ? b.i - a.i
            : RANK[a.d.rarity] - RANK[b.d.rarity] || b.d.baseDamage - a.d.baseDamage);
  return (
    <div>
      <div class="row"><h1>Hold</h1><button class="btn sm" onClick={() => go({ name: 'logbook' })}>Logbook</button></div>
      <p class="tiny muted">Storage cap: {shipEffects(data, state).storageCap} per material (Cargo Holds raise it). Extra materials from returning squads are lost.</p>
      {KINDS.map(([kind, label]) => {
        const mats = [...data.materials.values()].filter((m) => m.kind === kind);
        return (
          <div key={kind}>
            <h2>{label}</h2>
            <Card>
              {mats.map((m) => (
                <div class="row small" key={m.id} style={{ padding: '3px 0' }}>
                  <span class="row gap">
                    {m.art ? <Sprite kind="item" color={m.color} size={24} art={m.art} alt="" /> : kind === 'cache' ? <Sprite kind="cache" color={m.color} accent="#111" size={16} /> : <i class="dot" style={{ background: m.color }} />}
                    {m.name}
                  </span>
                  <span class={(state.materials[m.id] ?? 0) > 0 ? '' : 'muted'}>{state.materials[m.id] ?? 0}</span>
                </div>
              ))}
            </Card>
          </div>
        );
      })}
      <QuestTracker />
      <h2>Weapons ({state.weapons.length})</h2>
      <div class="row gap" style={{ marginBottom: 8 }}>
        <select value={el} onChange={(e) => setEl((e.target as HTMLSelectElement).value)}>
          <option value="all">All elements</option>
          {[...data.elements.values()].map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <select value={rar} onChange={(e) => setRar((e.target as HTMLSelectElement).value)}>
          <option value="all">All rarities</option>
          {['common', 'rare', 'legendary', 'exotic'].map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </div>
      <div class="row gap" style={{ marginBottom: 8 }}>
        <select value={use} onChange={(e) => setUse((e.target as HTMLSelectElement).value as typeof use)}>
          <option value="all">Equipped and spare</option>
          <option value="equipped">Equipped</option>
          <option value="spare">Spare</option>
          <option value="today">Strong vs today's map</option>
        </select>
        <select value={sort} onChange={(e) => setSort((e.target as HTMLSelectElement).value as typeof sort)}>
          <option value="rarity">Sort: rarity</option>
          <option value="damage">Sort: damage</option>
          <option value="name">Sort: name</option>
          <option value="newest">Sort: newest</option>
        </select>
        <span class="tiny muted">{weapons.length} shown</span>
      </div>
      {weapons.map(({ w, d }) => {
        const holder = holderOf.get(w.uid);
        return (
          <Card key={w.uid} onClick={() => setOpen(open === w.uid ? null : w.uid)}>
            <div class="row">
              <span class="row gap"><WeaponIcon data={data} def={d} size={32} /><span>{d.name}{w.level > 1 && <span class="warn tiny"> MW{w.level}</span>}</span></span>
              <span class="row gap"><ElementTag data={data} id={d.element} /><RarityTag rarity={d.rarity} /></span>
            </div>
            <div class="row tiny muted" style={{ marginTop: 4 }}>
              <span>{d.family} · damage {d.baseDamage}</span>
              <span>{holder ? `Equipped: ${holder.name}` : 'Unequipped'}</span>
            </div>
            {open === w.uid ? (
              <div onClick={(e) => e.stopPropagation()}><WeaponDetail data={data} state={state} weaponUid={w.uid} /></div>
            ) : (
              <div class="tiny muted" style={{ marginTop: 4 }}>{w.perks.map((p) => data.perks.get(p)?.name).join(' · ')}</div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
