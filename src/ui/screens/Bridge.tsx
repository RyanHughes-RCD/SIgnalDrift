import type { Location } from '../../data/schemas';
import { QuestTracker } from './Signals';
import { currentStep } from '../../core/signals';
import { useGame } from '../hooks';
import { go } from '../router';
import { Card, ElementTag, FactionName } from '../components/bits';
import { artUrl } from '../components/Sprite';
import { todaysRotation } from '../../core/expedition';
import { nextResetAt, rotationFor, dayKeyFor, incursionFor } from '../../core/rotation';
import { describeMod } from './Hangar';
import { shipEffects } from '../../core/ship';
import { HOUR } from '../../core/clock';
import { formatDuration } from '../../core/clock';
import { ContractsCard } from '../components/ContractsCard';
import { describeSpecial } from '../../core/factionSpecials';

export function Bridge() {
  const { state, data, now } = useGame();
  const { dayKey, rotation } = todaysRotation(data, state, now);
  const reset = nextResetAt(now, data.balance.rotation.resetHourLocal);
  const overridden = state.rotation.overrides[dayKey];
  const fx = shipEffects(data, state);
  const inc = incursionFor(data, state.rotation.seedSalt, dayKey);
  const incOnMap = inc && Object.values(rotation).includes(inc.factionId) ? inc : null;
  const preview = Array.from({ length: fx.previewDays }, (_, i) => {
    const key = dayKeyFor(now + (i + 1) * 24 * HOUR, data.balance.rotation.resetHourLocal);
    return { key, rot: rotationFor(data, state.rotation.seedSalt, state.rotation.overrides, key) };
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
          <div class="row"><strong class="warn">Weekly Incursion</strong><FactionName data={data} id={incOnMap.factionId} /></div>
          <div class="tiny" style={{ marginTop: 4 }}>
            Out in force at {incOnMap.locations.map((l) => data.locations.get(l)!.name).join(', ')} until the week resets. Runs against them: {data.balance.incursion.modifiers.map((m) => describeMod(data, m)).join(', ')}.
          </div>
          <div class="tiny muted" style={{ marginTop: 4 }}>A premium Incursion banner is open in Decrypt.</div>
        </Card>
      )}
      {fx.has('bridge') && <ContractsCard />}
      <QuestTracker />
      {systems.map(([system, locs]) => (
        <div key={system}>
          <h2>{system} system</h2>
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
                {incOnMap && incOnMap.factionId === fid && <span class="tag warn">Incursion</span>}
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
              <span class="tiny muted">Tier {loc.tier} · Difficulty {loc.phaseDifficulty.join(' / ')} · {loc.phaseMinutes} min phases</span>
              <button class="btn sm primary" disabled={!fx.has('bridge')} onClick={() => go({ name: 'squad', locationId: loc.id })}>Launch</button>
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
