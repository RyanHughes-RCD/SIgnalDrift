import { useState } from 'preact/hooks';
import { useGame } from '../hooks';
import { Card, ElementTag, RarityTag } from '../components/bits';
import { Sprite } from '../components/Sprite';
import { WeaponDetail } from '../components/WeaponDetail';
import { shipEffects } from '../../core/ship';

const KINDS = [
  ['currency', 'Currency'],
  ['cache', 'Encrypted caches'],
  ['material', 'Materials'],
  ['component', 'Rare components'],
  ['token', 'Upgrade tokens'],
] as const;

export function Inventory() {
  const { state, data } = useGame();
  const [el, setEl] = useState('all');
  const [rar, setRar] = useState('all');
  const [open, setOpen] = useState<string | null>(null);
  const weapons = state.weapons
    .map((w) => ({ w, d: data.weapons.get(w.defId)! }))
    .filter(({ d }) => (el === 'all' || d.element === el) && (rar === 'all' || d.rarity === rar));
  return (
    <div>
      <h1>Hold</h1>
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
      {state.signals.length > 0 && (
        <>
          <h2>Exotic Signals ({state.signals.length})</h2>
          {state.signals.map((sig) => (
            <Card key={sig.uid}>
              <div class="row"><span style={{ color: 'var(--exotic)' }}>Encrypted signal</span><RarityTag rarity="exotic" /></div>
              <div class="tiny muted" style={{ marginTop: 4 }}>Decodes into {data.weapons.get(sig.weaponDefId)?.name}. Needs the Signal Decoder room (coming with the mothership rooms and quest chain).</div>
            </Card>
          ))}
        </>
      )}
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
      {weapons.map(({ w, d }) => {
        const holder = state.robots.find((r) => r.weaponUid === w.uid);
        return (
          <Card key={w.uid} onClick={() => setOpen(open === w.uid ? null : w.uid)}>
            <div class="row">
              <span class="row gap">{d.art && <Sprite kind="item" color="#9fb3c8" size={32} art={d.art} />}<span>{d.name}{w.level > 1 && <span class="warn tiny"> MW{w.level}</span>}</span></span>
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
