import { useState } from 'preact/hooks';
import { useGame } from '../hooks';
import { Card, ElementTag, RarityTag } from '../components/bits';
import { Sprite } from '../components/Sprite';

const KINDS = [
  ['currency', 'Currency'],
  ['cache', 'Encrypted caches'],
  ['material', 'Materials'],
  ['component', 'Rare components'],
] as const;

export function Inventory() {
  const { state, data } = useGame();
  const [el, setEl] = useState('all');
  const [rar, setRar] = useState('all');
  const weapons = state.weapons
    .map((w) => ({ w, d: data.weapons.get(w.defId)! }))
    .filter(({ d }) => (el === 'all' || d.element === el) && (rar === 'all' || d.rarity === rar));
  return (
    <div>
      <h1>Hold</h1>
      {KINDS.map(([kind, label]) => {
        const mats = [...data.materials.values()].filter((m) => m.kind === kind);
        return (
          <div key={kind}>
            <h2>{label}</h2>
            <Card>
              {mats.map((m) => (
                <div class="row small" key={m.id} style={{ padding: '3px 0' }}>
                  <span class="row gap">
                    {kind === 'cache' ? <Sprite kind="cache" color={m.color} accent="#111" size={16} /> : <i class="dot" style={{ background: m.color }} />}
                    {m.name}
                  </span>
                  <span class={(state.materials[m.id] ?? 0) > 0 ? '' : 'muted'}>{state.materials[m.id] ?? 0}</span>
                </div>
              ))}
            </Card>
          </div>
        );
      })}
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
          <Card key={w.uid}>
            <div class="row">
              <span>{d.name}</span>
              <span class="row gap"><ElementTag data={data} id={d.element} /><RarityTag rarity={d.rarity} /></span>
            </div>
            <div class="row tiny muted" style={{ marginTop: 4 }}>
              <span>{d.family} · damage {d.baseDamage}</span>
              <span>{holder ? `Equipped: ${holder.name}` : 'Unequipped'}</span>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
