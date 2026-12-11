import { useGame } from '../hooks';
import { store } from '../../state/store';
import { Bar, Card, Cost, RarityTag, Timer } from '../components/bits';
import { Wireframe } from '../components/Wireframe';
import { artUrl } from '../components/Sprite';
import { busyUids } from '../../core/expedition';
import { shipEffects } from '../../core/ship';
import { canAfford, repairShip, shipRepairCost } from '../../core/maintenance';
import { cancelConstruction, commission, deposit, progress, remaining, startConstruction, startDecode } from '../../core/hangar';
import type { GameData } from '../../data';
import type { Modifier } from '../../data/schemas';

export function describeMod(data: GameData, m: Modifier): string {
  const pct = (v: number) => `${v >= 1 ? '+' : '-'}${Math.round(Math.abs(v - 1) * 100)}%`;
  const label: Record<string, string> = {
    power: 'damage', threatGain: 'Threat gain', loot: 'loot', cargo: 'cargo', phaseTime: 'phase time',
    threatTolerance: 'Threat tolerance', commsWindows: 'comms window (extra divert)', damageTaken: 'damage taken',
    squadDamageTaken: 'squad damage taken', maxHp: 'max health', ammoCapacity: 'ammo capacity', ammoUse: 'ammo use',
    successChance: 'encounter success', frameOdds: 'frame odds',
  };
  const amount = m.op === 'mult' ? pct(m.value) : m.stat === 'successChance' ? `${m.value >= 0 ? '+' : ''}${Math.round(m.value * 100)}%` : `${m.value >= 0 ? '+' : ''}${m.value}`;
  const element = m.when?.element ? `${data.elements.get(m.when.element)?.name} ` : '';
  const cond = [
    m.when?.faction ? `vs ${data.factions.get(m.when.faction)?.name}` : '',
    m.when?.weakness ? 'vs a weak target' : '',
    m.when?.factionTag ? `vs ${m.when.factionTag} factions` : '',
    m.when?.solo ? 'when solo' : '',
    m.when?.squadSizeMin ? `in a squad of ${m.when.squadSizeMin}+` : '',
    m.when?.family ? `with a ${m.when.family}` : '',
    m.when?.expeditionType ? `on ${data.expeditionTypes.get(m.when.expeditionType)?.name ?? m.when.expeditionType}` : '',
    m.when?.hpBelow !== undefined ? `below ${Math.round(m.when.hpBelow * 100)}% health` : '',
    m.when?.hpAbove !== undefined ? `above ${Math.round(m.when.hpAbove * 100)}% health` : '',
  ].filter(Boolean);
  return [`${amount} ${element}${label[m.stat]}`, ...cond].join(' ');
}

export function Hangar() {
  const { state, data, now } = useGame();
  const fx = shipEffects(data, state);
  const busy = busyUids(state);
  const known = state.blueprints.filter((b) => b.status === 'known');
  const locked = state.blueprints.filter((b) => b.status !== 'known');
  const decoding = state.blueprints.some((b) => b.status === 'decoding');

  if (!fx.has('hangar')) {
    return (
      <div>
        <h1>Hangar</h1>
        <Card alert><span class="small">No Hangar on the mothership. Build one to dock, repair and construct jumpships.</span></Card>
      </div>
    );
  }

  return (
    <div>
      <h1>Hangar</h1>
      <p class="tiny muted">Docking bays: {state.expeditions.length} squads out · {state.constructions.length} building · {fx.dockingBays} bays (one construction per bay).</p>

      <h2>Jumpships</h2>
      {state.jumpships.map((j) => {
        const def = data.jumpships.get(j.defId)!;
        const cls = data.jumpshipClasses.get(def.class)!;
        const cost = shipRepairCost(data, state, j.uid);
        return (
          <Card key={j.uid}>
            <div class="row">
              <span class="row gap"><Wireframe shipClass={def.class} progress={1} size={48} color="#9fb3c8" art={def.art} /> {j.name}</span>
              <span class="tiny muted">{cls.name} · {def.seats} seats · cargo {def.cargo}</span>
            </div>
            <div class="tiny" style={{ marginTop: 4 }}>
              <span class="muted">Class: </span>{cls.modifiers.map((m) => describeMod(data, m)).join(', ') || 'none'}
              {def.affinity.length > 0 && <><span class="muted"> · Affinity: </span><span class="good">{def.affinity.map((m) => describeMod(data, m)).join(', ')}</span></>}
            </div>
            <div class="row tiny muted" style={{ marginTop: 6 }}>
              <span>Durability {Math.round(j.durability)}/{def.maxDurability}{j.durability <= 0 ? ' · cannot launch' : ''}</span>
              <span>{busy.has(j.uid) ? 'Deployed' : ''}</span>
            </div>
            <Bar value={j.durability} max={def.maxDurability} kind="dur" />
            {cost && !busy.has(j.uid) && (
              <div class="row" style={{ marginTop: 8 }}>
                <Cost data={data} cost={cost} />
                <button class="btn sm" disabled={!canAfford(state, cost)} onClick={() => store.act((s, d) => repairShip(d, s, j.uid))}>Repair</button>
              </div>
            )}
          </Card>
        );
      })}

      {state.constructions.length > 0 && <h2>Under construction</h2>}
      {state.constructions.map((c) => {
        const bp = data.blueprints.get(c.blueprintId)!;
        const def = data.jumpships.get(bp.jumpship)!;
        const p = progress(data, c);
        const left = remaining(data, c);
        const done = Object.keys(left).length === 0;
        return (
          <Card key={c.uid} alert={done}>
            <div class="row">
              <strong>{def.name}</strong>
              <span class="tiny">{Math.round(p * 100)}%</span>
            </div>
            <div style={{ textAlign: 'center', margin: '8px 0' }}>
              <Wireframe shipClass={def.class} progress={p} size={128} color={done ? '#6dff9e' : '#4fe3ff'} art={def.art} />
            </div>
            {Object.entries(bp.cost).map(([id, n]) => {
              const have = c.deposited[id] ?? 0;
              const owned = state.materials[id] ?? 0;
              return (
                <div class="row tiny" key={id} style={{ padding: '2px 0' }}>
                  <span>{data.materials.get(id)?.name}</span>
                  <span class="row gap">
                    <span class={have >= n ? 'good' : ''}>{have}/{n}</span>
                    {have < n && <button class="btn sm" disabled={owned <= 0} onClick={() => store.act((s, d) => deposit(d, s, c.uid, id))}>+{Math.min(owned, n - have)}</button>}
                  </span>
                </div>
              );
            })}
            <div class="btn-row" style={{ marginTop: 8 }}>
              {done ? (
                <button class="btn primary" onClick={() => store.act((s, d) => commission(d, s, c.uid))}>Commission {def.name}</button>
              ) : (
                <button class="btn primary" onClick={() => store.act((s, d) => deposit(d, s, c.uid))}>Deposit everything I have</button>
              )}
              <button class="btn danger" onClick={() => store.act((s) => cancelConstruction(s, c.uid))}>Cancel (refund)</button>
            </div>
          </Card>
        );
      })}

      <h2>Blueprints</h2>
      {known.map((b) => {
        const bp = data.blueprints.get(b.blueprintId)!;
        const def = data.jumpships.get(bp.jumpship)!;
        const full = state.constructions.length >= fx.dockingBays;
        return (
          <Card key={b.uid}>
            <div class="row">
              <span class="row gap"><Wireframe shipClass={def.class} progress={0} size={48} art={def.art} /> {def.name}</span>
              <RarityTag rarity={bp.rarity} />
            </div>
            <div class="tiny muted" style={{ marginTop: 4 }}>
              {data.jumpshipClasses.get(def.class)?.name} · {def.seats} seats · cargo {def.cargo} · durability {def.maxDurability}
              {def.affinity.length > 0 && ` · ${def.affinity.map((m) => describeMod(data, m)).join(', ')}`}
            </div>
            <div class="row" style={{ marginTop: 6 }}>
              <Cost data={data} cost={bp.cost} />
              <button class="btn sm primary" disabled={full} title={full ? 'All hangar bays busy' : ''} onClick={() => store.act((s, d, t) => { startConstruction(d, s, b.blueprintId, t); })}>Build</button>
            </div>
          </Card>
        );
      })}
      {locked.map((b) => {
        const bp = data.blueprints.get(b.blueprintId)!;
        const def = data.jumpships.get(bp.jumpship)!;
        return (
          <Card key={b.uid} alert>
            <div class="row"><span class="row gap" style={{ color: 'var(--exotic)' }}>{bp.art && <img class="sprite" src={artUrl(bp.art)} width={32} height={32} alt="" />}Encrypted: {def.name}</span><RarityTag rarity={bp.rarity} /></div>
            {b.status === 'decoding' ? (
              <div class="small" style={{ marginTop: 6 }}>Decoding… <Timer until={b.decodeEndsAt} now={now} /></div>
            ) : fx.decodeHours === null ? (
              <div class="tiny warn" style={{ marginTop: 6 }}>Build a Signal Decoder to decode this blueprint.</div>
            ) : (
              <div class="row" style={{ marginTop: 6 }}>
                <span class="tiny muted">Takes {fx.decodeHours.toFixed(1)} h in the Signal Decoder.</span>
                <button class="btn sm primary" disabled={decoding} onClick={() => store.act((s, d, t) => startDecode(d, s, b.uid, t))}>{decoding ? 'Decoder busy' : 'Decode'}</button>
              </div>
            )}
          </Card>
        );
      })}
      <p class="tiny muted">Blueprints drop from Phase 2+ ({Math.round(data.balance.loot.blueprintChanceByPhase[2] * 100)}% in Phase 3, {Math.round(data.balance.loot.blueprintChanceByPhase[3] * 100)}% in Phase 4, more above 50 Threat).</p>
    </div>
  );
}
