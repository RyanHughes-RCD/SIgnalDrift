import type { Location } from '../../data/schemas';
import { QuestTracker } from './Signals';
import { currentStep } from '../../core/signals';
import { useGame } from '../hooks';
import { go } from '../router';
import { Card, Cost, ElementTag, FactionName } from '../components/bits';
import { artUrl } from '../components/Sprite';
import { todaysRotation } from '../../core/expedition';
import { nextResetAt, rotationForState, dayKeyFor, incursionFor, contestedNodes, nextPulse } from '../../core/rotation';
import { allSystems, currentSystem, jumpTo, systemsInRange } from '../../core/starMap';
import { canAfford } from '../../core/maintenance';
import { store } from '../../state/store';
import { describeMod } from './Hangar';
import { shipEffects } from '../../core/ship';
import { HOUR } from '../../core/clock';
import { formatDuration } from '../../core/clock';
import { ContractsCard } from '../components/ContractsCard';
import { describeSpecial } from '../../core/factionSpecials';

/** Small pixel badge from a data `art` path; nothing when the path is unset. */
function Badge({ art, size }: { art?: string; size: number }) {
  return art ? <img class="sprite pixel" src={artUrl(art)} width={size} height={size} alt="" draggable={false} style={{ verticalAlign: 'middle', marginRight: 4 }} /> : null;
}

export function Bridge() {
  const { state, data, now } = useGame();
  const { dayKey, rotation } = todaysRotation(data, state, now);
  const reset = nextResetAt(now, data.balance.rotation.resetHourLocal);
  const overridden = state.rotation.overrides[dayKey];
  const fx = shipEffects(data, state);
  const inc = incursionFor(data, state.rotation.seedSalt, dayKey);
  const incOnMap = inc && Object.values(rotation).includes(inc.factionId) ? inc : null;
  const here = currentSystem(data, state);
  const reach = systemsInRange(data, state);
  const contested = new Set(contestedNodes(data, state.rotation.seedSalt, state.starMap.clearedAt, dayKey));
  const pulse = nextPulse(data, state.rotation.seedSalt, dayKey);
  const S = data.balance.static;
  const earned = S.rewards.slice(0, state.starMap.cleared);
  const preview = Array.from({ length: fx.previewDays }, (_, i) => {
    const key = dayKeyFor(now + (i + 1) * 24 * HOUR, data.balance.rotation.resetHourLocal);
    return { key, rot: rotationForState(data, state, key) };
  });
  // Locations grouped by star system (in data order), easiest tier first.
  const bySystem = new Map<string, Location[]>();
  for (const l of data.locations.values()) bySystem.set(l.system, [...(bySystem.get(l.system) ?? []), l]);
  const systems = [...bySystem].map(([system, locs]) => [system, locs.sort((a, b) => a.tier - b.tier)] as const);
  return (
    <div>
      <h1>Bridge</h1>
      {!fx.has('bridge') && <Card alert><span class="small">No Bridge on the mothership. Build one to launch expeditions.</span></Card>}
      <p class="tiny muted">Docking bays in use: {state.expeditions.length}/{fx.dockingBays}{fx.dockingBays === 0 ? ' (build a Hangar)' : ''}</p>
      <p class="small muted">
        Today's rotation ({dayKey}). Reroll in {formatDuration(reset - now)}.
        {overridden && <span class="warn"> Dev override active.</span>}
      </p>
      {incOnMap && (
        <Card alert>
          <div class="row"><strong class="warn"><Badge art={data.balance.incursion.art} size={24} />Weekly Incursion</strong><FactionName data={data} id={incOnMap.factionId} /></div>
          <div class="tiny" style={{ marginTop: 4 }}>
            Out in force at {incOnMap.locations.map((l) => data.locations.get(l)!.name).join(', ')} until the week resets. Runs against them: {data.balance.incursion.modifiers.map((m) => describeMod(data, m)).join(', ')}.
          </div>
          <div class="tiny muted" style={{ marginTop: 4 }}>A premium Incursion banner is open in Decrypt.</div>
        </Card>
      )}
      <Card>
        <div class="row"><strong><Badge art={data.balance.starMap.art} size={24} />Star map</strong><span class="tiny muted">Mothership in {here} · jump range {fx.jumpRange}</span></div>
        <div class="row small wrap" style={{ marginTop: 6, gap: 6 }}>
          {allSystems(data).map((sys) => {
            const linked = (data.balance.starMap.links[here] ?? []).includes(sys);
            return (
              <span key={sys} class="row gap">
                <span class={sys === here ? 'good' : reach.has(sys) ? '' : 'muted'}>{sys}{sys === here ? ' (here)' : reach.has(sys) ? ' (in range)' : ''}</span>
                {linked && <button class="btn sm" disabled={!canAfford(state, data.balance.starMap.jumpCost)} onClick={() => store.act((st, d) => jumpTo(d, st, sys))}>Jump</button>}
              </span>
            );
          })}
        </div>
        <div class="tiny muted" style={{ marginTop: 4 }}>Jump cost: <Cost data={data} cost={data.balance.starMap.jumpCost} />. Upgrade the Bridge to launch further without jumping.</div>
      </Card>
      {S.enabled && (
        <Card alert={contested.size > 0}>
          <div class="row"><strong style={{ color: data.factions.get(S.faction)?.color }}><Badge art={S.art} size={24} />The Static</strong><span class="tiny muted">{contested.size} contested · {state.starMap.cleared} cleared</span></div>
          <div class="tiny" style={{ marginTop: 4 }}>
            {contested.size ? <>Contested: {[...contested].map((l) => data.locations.get(l)!.name).join(', ')}. </> : 'No sector is contested right now. '}
            Only there does {data.factions.get(S.faction)?.name} appear. Runs there: {S.modifiers.map((m) => describeMod(data, m)).join(', ')}{fx.contestedLoot > 1 ? ` (Sensor Array: loot ×${fx.contestedLoot})` : ''}.
          </div>
          <div class="tiny" style={{ marginTop: 4 }}>Reach phase {S.clearMinPhase} at a contested node and extract cleanly to push the Static back for a permanent upgrade.</div>
          <div class="tiny muted" style={{ marginTop: 4 }}>
            Next spread {pulse.dayKey}{fx.has('sensor_array') ? ` → ${data.locations.get(pulse.location)!.name}` : ' (build a Sensor Array to see where)'}.
          </div>
          {earned.length > 0 && <div class="tiny good" style={{ marginTop: 4 }}>Upgrades: {earned.map((r) => r.label).join(', ')}.</div>}
        </Card>
      )}
      {fx.has('bridge') && <ContractsCard />}
      <QuestTracker />
      {systems.map(([system, locs]) => (
        <div key={system}>
          <h2>{system} system{!reach.has(system) && <span class="tiny muted"> · out of jump range</span>}</h2>
          {locs.map((loc) => {
        const fid = rotation[loc.id];
        const signalHere = state.signals.some((sig) => {
          const st = currentStep(data, sig);
          return st && (st.location === 'any' || st.location === loc.id) && (st.faction === 'any' || st.faction === fid);
        });
        const f = data.factions.get(fid)!;
        const weak = Object.entries(f.elementMultipliers).filter(([, m]) => m > 1);
        const res = Object.entries(f.elementMultipliers).filter(([, m]) => m < 1);
        return (
          <Card key={loc.id}>
            <div class="row">
              <span class="row gap">
                {loc.art && <img class="sprite" src={artUrl(loc.art)} width={32} height={32} alt="" />}
                <strong>{loc.name}</strong>
                {signalHere && <span class="tag" style={{ color: 'var(--exotic)' }}>◆ signal step</span>}
                {incOnMap && incOnMap.factionId === fid && <span class="tag warn"><Badge art={data.balance.incursion.art} size={12} />Incursion</span>}
                {contested.has(loc.id) && <span class="tag" style={{ color: data.factions.get(S.faction)?.color }}><Badge art={S.art} size={12} />Static</span>}
              </span>
              <FactionName data={data} id={fid} />
            </div>
            {loc.description && <div class="tiny" style={{ margin: '4px 0 0' }}>{loc.description}</div>}
            <div class="tiny muted" style={{ margin: '4px 0 8px' }}>
              {f.theme}
              {f.tags.length > 0 && <span> · {f.tags.map((t) => t[0].toUpperCase() + t.slice(1)).join(', ')}</span>}
              {f.specials.length > 0 && <span class="warn"> · {f.specials.map(describeSpecial).join(', ')}</span>}
            </div>
            <div class="row small wrap">
              <span>Weak: {weak.map(([el, m]) => <span key={el}><ElementTag data={data} id={el} /> ×{m} </span>)}</span>
              <span>Resists: {res.map(([el, m]) => <span key={el}><ElementTag data={data} id={el} /> ×{m} </span>)}</span>
            </div>
            <div class="row" style={{ marginTop: 10 }}>
              <span class="tiny muted"><span style={{ color: data.expeditionTypes.get(loc.type)?.color }}>{data.expeditionTypes.get(loc.type)?.name}</span> · Tier {loc.tier} · Difficulty {loc.phaseDifficulty.join(' / ')} · {loc.phaseMinutes} min phases</span>
              <button class="btn sm primary" disabled={!fx.has('bridge') || !reach.has(loc.system)} onClick={() => go({ name: 'squad', locationId: loc.id })}>{reach.has(loc.system) ? 'Launch' : 'Out of range'}</button>
            </div>
          </Card>
        );
          })}
        </div>
      ))}
      {preview.length > 0 && <h2>Forecast (Bridge Lv{shipEffects(data, state).rooms.find((r) => r.room.roomId === 'bridge')?.room.level})</h2>}
      {preview.map((p) => (
        <Card key={p.key}>
          <div class="small muted">{p.key}</div>
          {systems.flatMap(([, locs]) => locs).map((loc) => (
            <div class="row small" key={loc.id}><span>{loc.name}</span><FactionName data={data} id={p.rot[loc.id]} /></div>
          ))}
        </Card>
      ))}
      {fx.has('bridge') && preview.length === 0 && <p class="tiny muted">Upgrade the Bridge to see tomorrow's rotation.</p>}
    </div>
  );
}
