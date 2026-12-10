import type { GameData } from '../../data';
import type { SaveState } from '../../state/types';
import { store } from '../../state/store';
import { Cost } from './bits';
import { useState } from 'preact/hooks';
import { masterwork, masterworkCost, rerollPerk, shardWeapon, shardYield } from '../../core/weapons';
import { canAfford, equipWeapon } from '../../core/maintenance';
import { busyUids } from '../../core/expedition';

export function WeaponDetail({ data, state, weaponUid }: { data: GameData; state: SaveState; weaponUid: string }) {
  const w = state.weapons.find((x) => x.uid === weaponUid);
  if (!w) return null;
  const def = data.weapons.get(w.defId)!;
  const mwCost = masterworkCost(data, w);
  const rr = data.balance.weapons.rerollCost;
  const busy = busyUids(state);
  const holder = state.robots.find((r) => r.weaponUid === w.uid);
  const holderBusy = holder && busy.has(holder.uid);
  const mw = data.balance.weapons.masterwork;
  const [confirmShard, setConfirmShard] = useState(false);
  const copies = state.weapons.filter((x) => x.defId === w.defId).length;
  return (
    <div style={{ marginTop: 8 }}>
      {def.flavor && <div class="tiny weapon-flavor" style={{ marginBottom: 6 }}>{def.flavor}</div>}
      {w.perks.map((id, slot) => {
        const p = data.perks.get(id);
        if (!p) return null;
        return (
          <div class={`perk row ${p.intrinsic ? 'intrinsic' : ''}`} key={slot}>
            <span class="col">
              <span class="name">{p.name}</span>
              <span class="muted tiny">{p.description}</span>
            </span>
            {!p.intrinsic && (
              <button class="btn sm" disabled={!canAfford(state, rr)} title="Spend a Reroll Token" onClick={(e) => { e.stopPropagation(); store.act((s, d) => rerollPerk(d, s, w.uid, slot)); }}>
                Reroll
              </button>
            )}
          </div>
        );
      })}
      <div class="perk row">
        <span class="col">
          <span class="name">Masterwork {w.level}/{mw.maxLevel}</span>
          <span class="muted tiny">+{Math.round(mw.powerPerLevel * 100)}% power per level · {mwCost ? <Cost data={data} cost={mwCost} /> : 'maxed'}</span>
        </span>
        {mwCost && (
          <button class="btn sm" disabled={!canAfford(state, mwCost)} onClick={(e) => { e.stopPropagation(); store.act((s, d) => masterwork(d, s, w.uid)); }}>
            Upgrade
          </button>
        )}
      </div>
      <div class="perk row">
        <span class="name">Equip</span>
        {holderBusy ? (
          <span class="tiny muted">On expedition with {holder!.name}</span>
        ) : (
          <select
            value={holder?.uid ?? ''}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              const robotUid = (e.target as HTMLSelectElement).value;
              store.act((s) => {
                if (robotUid) equipWeapon(s, robotUid, w.uid);
                else if (holder) equipWeapon(s, holder.uid, null);
              });
            }}
          >
            <option value="">Nobody</option>
            {state.robots.filter((r) => !busy.has(r.uid)).map((r) => (
              <option key={r.uid} value={r.uid}>{r.name} ({data.chassis.get(r.chassisId)?.name})</option>
            ))}
          </select>
        )}
      </div>
      <div class="perk row">
        <span class="col">
          <span class="name">Shard</span>
          <span class="muted tiny">You own {copies} {copies === 1 ? 'copy' : 'copies'}. Shard for <Cost data={data} cost={shardYield(data, w.defId)} />.</span>
        </span>
        {holderBusy ? null : !confirmShard ? (
          <button class="btn sm danger" onClick={(e) => { e.stopPropagation(); setConfirmShard(true); }}>Shard</button>
        ) : (
          <span class="row gap">
            <button class="btn sm danger" onClick={(e) => { e.stopPropagation(); store.act((s, d) => shardWeapon(d, s, w.uid)); }}>Confirm</button>
            <button class="btn sm" onClick={(e) => { e.stopPropagation(); setConfirmShard(false); }}>Cancel</button>
          </span>
        )}
      </div>
      <div class="tiny muted" style={{ marginTop: 4 }}>{def.family} · base damage {def.baseDamage}{def.faction ? ` · ${data.factions.get(def.faction)?.name} tech` : ''}</div>
    </div>
  );
}
