// Developer tools: time control, rotation control, grants, Threat, balance simulator.
import { useState } from 'preact/hooks';
import { useGame } from '../ui/hooks';
import { store } from '../state/store';
import { Card } from '../ui/components/bits';
import { setMultiplier, skipForward, gameNow, HOUR, formatDuration } from '../core/clock';
import { advance, nextAutoTimer, nextCommsWindow } from '../core/simulate';
import { todaysRotation } from '../core/expedition';
import { simulateRuns, type SimReport } from './balanceSim';
import { simulateGacha, unlockSignal, type GachaSimReport } from '../core/gacha';
import { acquireBlueprint, remaining } from '../core/hangar';
import { destroyRobot, grantTrait, startCriticalTimer } from '../core/engineering';
import { busyUids } from '../core/expedition';
import { acquireSignal, signalCandidates, chainFor } from '../core/signals';
import { unlockSignal as unlockSig } from '../core/gacha';
import { sfx } from '../platform/sfx';
import { newWeapon } from '../core/weapons';
import { Rng, newId } from '../core/rng';
import { RARITIES, robotMaxHp, setHp, settleHp } from '../core/droids';
import { rerollNebula } from '../render/MothershipCanvas';
import { showNotification } from '../platform/notify';
import { SoundId } from '../data/schemas';

export function DevPanel() {
  const { state, data, now } = useGame();
  const { dayKey, rotation } = todaysRotation(data, state, now);
  const [sim, setSim] = useState<{ label: string; r: SimReport } | null>(null);
  const [simLoc, setSimLoc] = useState([...data.locations.keys()][0]);
  const [simFaction, setSimFaction] = useState('brood');
  const [simRuns, setSimRuns] = useState(100);
  const [pushTo, setPushTo] = useState(data.balance.expedition.maxPhases);
  const [frameDroid, setFrameDroid] = useState([...data.droids.keys()][0]);
  const enabledFactions = [...data.factions.values()].filter((f) => f.enabled);
  const [gsim, setGsim] = useState<{ label: string; r: GachaSimReport } | null>(null);
  const [gFaction, setGFaction] = useState('brood');

  const skipTo = (t: number | undefined, label: string) => {
    if (t === undefined) return store.notify(`No ${label} pending.`);
    store.act((s) => { s.clock = skipForward(s.clock, t - now + 1); });
  };
  const finishAll = () =>
    store.act((s, d) => {
      // Jump to each phase end / return in turn. Comms windows still wait for your orders.
      for (let i = 0; i < 50; i++) {
        const t = nextAutoTimer(s);
        if (t === undefined) break;
        const cur = gameNow(s.clock);
        if (t > cur) s.clock = skipForward(s.clock, t - cur + 1);
        advance(d, s, gameNow(s.clock));
      }
    });

  const runSim = () => {
    const ship = state.jumpships[0];
    const seats = data.jumpships.get(ship.defId)!.seats;
    const robots = state.robots.slice(0, seats).map((r) => r.uid);
    const r = simulateRuns(data, state, { locationId: simLoc, factionId: simFaction, jumpshipUid: ship.uid, robotUids: robots, runs: simRuns, pushTo });
    setSim({ label: `${simRuns} runs · ${data.locations.get(simLoc)!.name} vs ${data.factions.get(simFaction)!.name} · push to phase ${pushTo} · ${ship.name} + ${state.robots.slice(0, seats).map((x) => x.name).join(', ')}`, r });
  };

  return (
    <>
      <h2 style={{ color: 'var(--warn)' }}>Dev tools</h2>
      <Card class="devbox">
        <div class="small">Time multiplier (now {state.clock.multiplier}×)</div>
        <div class="btn-row" style={{ marginTop: 6 }}>
          {data.balance.dev.timeMultipliers.map((m) => (
            <button key={m} class={`btn sm ${state.clock.multiplier === m ? 'on' : ''}`} onClick={() => store.act((s) => { s.clock = setMultiplier(s.clock, m); })}>{m}×</button>
          ))}
        </div>
        <div class="btn-row" style={{ marginTop: 8 }}>
          <button class="btn sm" onClick={() => skipTo(nextCommsWindow(state), 'phase')}>Skip to next comms window</button>
          <button class="btn sm" onClick={finishAll}>Finish all timers</button>
          <button class="btn sm" onClick={() => store.act((s) => { s.clock = skipForward(s.clock, HOUR); })}>+1 hour</button>
          <button class="btn sm" onClick={() => store.act((s) => { s.clock = skipForward(s.clock, 24 * HOUR); })}>+1 day</button>
          <button class="btn sm" onClick={() => store.act((s) => { s.clock = { multiplier: s.clock.multiplier, anchorReal: Date.now(), anchorGame: Date.now() }; })}>Sync to real time</button>
        </div>
        <div class="tiny muted" style={{ marginTop: 6 }}>Game clock is {formatDuration(Math.abs(now - Date.now()))} {now >= Date.now() ? 'ahead of' : 'behind'} real time.</div>
      </Card>

      <Card class="devbox">
        <div class="small">Rotation for {dayKey}</div>
        {[...data.locations.values()].map((loc) => (
          <div class="row small" key={loc.id} style={{ marginTop: 6 }}>
            <span>{loc.name}</span>
            <select
              value={rotation[loc.id]}
              onChange={(e) => store.act((s) => {
                s.rotation.overrides[dayKey] = { ...(s.rotation.overrides[dayKey] ?? {}), [loc.id]: (e.target as HTMLSelectElement).value };
              })}
            >
              {loc.factionRoster.map((f) => <option key={f} value={f}>{data.factions.get(f)!.name}{data.factions.get(f)!.enabled ? '' : ' (disabled)'}</option>)}
            </select>
          </div>
        ))}
        <div class="btn-row" style={{ marginTop: 8 }}>
          <button class="btn sm" onClick={() => store.act((s) => { delete s.rotation.overrides[dayKey]; })}>Clear override</button>
          <button class="btn sm" onClick={() => { rerollNebula(); store.notify('New nebula generated (shape only; colours follow the rotation).'); }}>Reroll nebula</button>
          <button class="btn sm" onClick={() => store.act((s) => { s.rotation.seedSalt = Math.random().toString(36).slice(2, 8); })}>Reroll date seed</button>
          <button class="btn sm" onClick={() => store.act((s) => { s.rotation.seedSalt = 'signal-drift'; })}>Default seed</button>
        </div>
        <div class="tiny muted" style={{ marginTop: 4 }}>Seed salt: {state.rotation.seedSalt}</div>
      </Card>

      <Card class="devbox">
        <div class="small">Grant</div>
        <div class="btn-row" style={{ marginTop: 6 }}>
          <button class="btn sm" onClick={() => store.act((s, d) => { for (const m of d.materials.values()) if (m.kind === 'material' || m.kind === 'currency') s.materials[m.id] = (s.materials[m.id] ?? 0) + (m.kind === 'currency' ? 5000 : 250); })}>+250 materials, +5000 credits</button>
          <button class="btn sm" onClick={() => store.act((s, d) => { for (const m of d.materials.values()) if (m.kind === 'cache') s.materials[m.id] = (s.materials[m.id] ?? 0) + 10; })}>+10 caches each</button>
          <button class="btn sm" onClick={() => store.act((s, d) => { for (const m of d.materials.values()) if (m.kind === 'component') s.materials[m.id] = (s.materials[m.id] ?? 0) + 1; })}>+1 rare components</button>
          <button class="btn sm" onClick={() => store.act((s) => { s.materials.masterwork_shard = (s.materials.masterwork_shard ?? 0) + 20; s.materials.reroll_token = (s.materials.reroll_token ?? 0) + 5; })}>+20 shards, +5 tokens</button>
          <button class="btn sm" onClick={() => store.act((s, d) => { [...s.signals].forEach((sig) => unlockSignal(d, s, sig.uid)); })}>Unlock all Exotic Signals ({state.signals.length})</button>
          <button class="btn sm" onClick={() => store.act((s) => { s.pity = {}; })}>Reset pity</button>
          <button class="btn sm" onClick={() => store.act((s, d) => { if (s.ship.segments < d.balance.ship.maxSegments) s.ship.segments++; })}>+1 hull segment (free)</button>
          {[...data.blueprints.values()].filter((b) => b.dropWeight > 0).map((b) => (
            <button key={b.id} class="btn sm" onClick={() => store.act((s, d, t) => { const r = acquireBlueprint(d, s, b.id, t); store.notify(`${d.jumpships.get(b.jumpship)!.name} blueprint: ${r}`); })}>Force blueprint: {data.jumpships.get(b.jumpship)!.name}</button>
          ))}
          <button class="btn sm" onClick={() => store.act((s, d) => { for (const c of s.constructions) Object.entries(remaining(d, c)).forEach(([id, n]) => (c.deposited[id] = (c.deposited[id] ?? 0) + n)); })}>Fill all constructions</button>
          <button class="btn sm" onClick={() => store.act((s, d, t) => { s.robots.forEach((r) => { setHp(d, r, robotMaxHp(d, r)); if (r.hpAt !== undefined) r.hpAt = t; r.destroyAt = undefined; }); s.jumpships.forEach((j) => (j.durability = d.jumpships.get(j.defId)!.maxDurability)); })}>Heal all</button>
        </div>
      </Card>

      <Card class="devbox">
        <div class="small">Exotic Signals and polish (Milestone 6)</div>
        <div class="btn-row" style={{ marginTop: 6 }}>
          <button class="btn sm" onClick={() => store.act((s, d, t) => {
            const pool = signalCandidates(d, s);
            if (!pool.length) throw new Error('You already have or track every exotic.');
            acquireSignal(d, s, pool[0], t);
          })}>Grant an Exotic Signal</button>
          <button class="btn sm" onClick={() => store.act((s, d, t) => {
            const rng = new Rng(`dev-exotics:${t}`);
            for (const w of d.weapons.values()) if (w.rarity === 'exotic' && !s.weapons.some((x) => x.defId === w.id)) s.weapons.push(newWeapon(d, w.id, rng));
          })}>Grant every exotic weapon</button>
          <button class="btn sm" onClick={() => store.act((s) => {
            for (const sig of s.signals) {
              if (sig.status === 'encrypted' || sig.status === 'decoding') { sig.status = 'active'; sig.step = 0; sig.decodeEndsAt = undefined; }
            }
          })}>Decode all signals now</button>
          <button class="btn sm" onClick={() => store.act((s, d) => {
            for (const sig of [...s.signals]) {
              if (sig.status !== 'active') continue;
              sig.step++;
              if (sig.step >= chainFor(d, sig.weaponDefId).steps.length) unlockSig(d, s, sig.uid);
            }
          })}>Complete current signal steps</button>
          <button class="btn sm" onClick={() => SoundId.options.forEach((id, i) => setTimeout(() => sfx(id), i * 700))}>Play every sound</button>
          <button class="btn sm" onClick={() => showNotification('Comms window open', 'Dev test: squad at Luna Outpost is waiting for orders.', 'dev')}>Test notification</button>
        </div>
        <div class="tiny muted" style={{ marginTop: 4 }}>Real notifications only fire while the app is in the background, and only if enabled under Settings → App.</div>
      </Card>

      <Card class="devbox">
        <div class="small">Droids</div>
        <div class="btn-row" style={{ marginTop: 6 }}>
          <button class="btn sm" onClick={() => store.act((s, d, t) => {
            const busy = busyUids(s);
            const r = s.robots.find((x) => !busy.has(x.uid) && x.condition !== 'critical');
            if (!r) throw new Error('No idle healthy robot.');
            setHp(d, r, 0);
            startCriticalTimer(d, r, t);
          })}>Make an idle robot critical</button>
          <button class="btn sm" onClick={() => store.act((s, _d, t) => {
            const doomed = s.robots.filter((r) => r.destroyAt !== undefined && !s.workshop.some((j) => j.kind === 'repair' && j.robotUid === r.uid));
            if (!doomed.length) throw new Error('No robot is counting down.');
            doomed.forEach((r) => destroyRobot(s, r.uid, t));
          })}>Destroy counting-down robots now</button>
          <button class="btn sm" onClick={() => store.act((s, _d, t) => { s.workshop.forEach((j) => (j.endsAt = Math.min(j.endsAt, t))); })}>Finish workshop jobs</button>
          <button class="btn sm" onClick={() => store.act((s, d, t) => { const busy = busyUids(s); s.robots.forEach((r) => { if (!busy.has(r.uid)) { settleHp(d, r, t); setHp(d, r, Math.max(1, r.hp - robotMaxHp(d, r) * 0.5)); } }); })}>Idle droids -50% health</button>
          <button class="btn sm" onClick={() => store.act((s) => { s.materials.recalibration_core = (s.materials.recalibration_core ?? 0) + 10; })}>+10 Recalibration Cores</button>
          {[...data.traits.values()].map((tr) => (
            <button key={tr.id} class="btn sm" onClick={() => store.act((s, d) => { s.robots.forEach((r) => grantTrait(d, r, tr.id)); })}>Give all: {tr.name}</button>
          ))}
        </div>
        <div class="tiny muted" style={{ marginTop: 4 }}>"Finish all timers" also completes workshop jobs, but never runs a 24h countdown out. Use +1 day or the button above for that.</div>
      </Card>

      <Card class="devbox">
        <div class="small">Droid frames (grant a dormant frame; reactivate it in Engineering)</div>
        <div class="row wrap gap" style={{ marginTop: 6 }}>
          <select value={frameDroid} onChange={(e) => setFrameDroid((e.target as HTMLSelectElement).value)}>
            {RARITIES.map((r) => (
              <optgroup key={r} label={r}>
                {[...data.droids.values()].filter((dr) => dr.rarity === r).map((dr) => <option key={dr.id} value={dr.id}>{dr.name} ({data.chassis.get(dr.chassisId)?.name})</option>)}
              </optgroup>
            ))}
          </select>
          <button class="btn sm" onClick={() => store.act((s, _d, t) => { s.frames.push({ uid: newId('frame'), droidId: frameDroid, obtainedAt: t }); })}>Grant frame</button>
          <button class="btn sm" onClick={() => store.act((s, d, t) => { for (const dr of d.droids.values()) if (dr.rarity !== 'common') s.frames.push({ uid: newId('frame'), droidId: dr.id, obtainedAt: t }); })}>One of every Rare+</button>
        </div>
      </Card>

      {state.expeditions.length > 0 && (
        <Card class="devbox">
          <div class="small">Deployed squads: health and ammo</div>
          {state.expeditions.map((e) => (
            <div class="row small" key={e.id} style={{ marginTop: 6 }}>
              <span>{data.locations.get(e.locationId)!.name}</span>
              <span class="btn-row">
                <button class="btn sm" onClick={() => store.act((s, d) => { const x = s.expeditions.find((y) => y.id === e.id); x?.robotUids.forEach((u) => { const r = s.robots.find((q) => q.uid === u); if (r && !x.downed.includes(u)) setHp(d, r, robotMaxHp(d, r) * 0.2); }); })}>Squad to 20% health</button>
                <button class="btn sm" onClick={() => store.act((s) => { const x = s.expeditions.find((y) => y.id === e.id); if (x) for (const u of Object.keys(x.ammo)) x.ammo[u] = 5; })}>Ammo to 5</button>
              </span>
            </div>
          ))}
        </Card>
      )}

      {state.expeditions.length > 0 && (
        <Card class="devbox">
          <div class="small">Set Threat</div>
          {state.expeditions.map((e) => (
            <div class="row small" key={e.id} style={{ marginTop: 6 }}>
              <span>{data.locations.get(e.locationId)!.name} ({Math.round(e.threat)})</span>
              <span class="btn-row">
                {[0, 50, 80, 99].map((v) => (
                  <button key={v} class="btn sm" onClick={() => store.act((s) => { const x = s.expeditions.find((y) => y.id === e.id); if (x) x.threat = v; })}>{v}</button>
                ))}
              </span>
            </div>
          ))}
        </Card>
      )}

      <Card class="devbox">
        <div class="small">Gacha simulator (10,000 pulls with pity, no caches spent)</div>
        <div class="row wrap gap" style={{ marginTop: 6 }}>
          <select value={gFaction} onChange={(e) => setGFaction((e.target as HTMLSelectElement).value)}>
            <option value="">{data.balance.gacha.standardBannerName} (standard)</option>
            {enabledFactions.map((f) => <option key={f.id} value={f.id}>{f.name} banner</option>)}
          </select>
          <button class="btn sm" onClick={() => setGsim({ label: gFaction ? `${data.factions.get(gFaction)!.name} banner` : 'Standard banner', r: simulateGacha(data, gFaction || null, 10_000, String(Date.now())) })}>Run 10,000 pulls</button>
        </div>
        {gsim && (
          <pre class="report">
            {gsim.label} · {gsim.r.pulls} pulls{'\n'}
            {(['common', 'rare', 'legendary', 'exotic'] as const).map((r) => `${r.padEnd(10)} ${String(gsim.r.counts[r]).padStart(5)}  ${gsim.r.pct[r].toFixed(2)}%\n`).join('')}
            Avg pulls to Legendary+: {gsim.r.avgPullsToLegendary.toFixed(1)} (max {gsim.r.maxPullsToLegendary}){'\n'}
            Avg pulls to Exotic: {gsim.r.avgPullsToExotic.toFixed(1)} (max {gsim.r.maxPullsToExotic}){'\n'}
            Featured share of Legendary+: {gsim.r.featuredPctOfLegendaryPlus.toFixed(1)}%
          </pre>
        )}
      </Card>

      <Card class="devbox">
        <div class="small">Balance simulator (uses your first jumpship and its first robots, healed each run)</div>
        <div class="row wrap gap" style={{ marginTop: 6 }}>
          <select value={simLoc} onChange={(e) => setSimLoc((e.target as HTMLSelectElement).value)}>
            {[...data.locations.values()].map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <select value={simFaction} onChange={(e) => setSimFaction((e.target as HTMLSelectElement).value)}>
            {enabledFactions.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          <select value={pushTo} onChange={(e) => setPushTo(Number((e.target as HTMLSelectElement).value))}>
            {Array.from({ length: data.balance.expedition.maxPhases }, (_, i) => <option key={i} value={i + 1}>push to {i + 1}</option>)}
          </select>
          <input type="number" value={simRuns} min={10} max={10000} style={{ width: 80 }} onChange={(e) => setSimRuns(Number((e.target as HTMLInputElement).value))} />
          <button class="btn sm" onClick={runSim}>Run</button>
        </div>
        {sim && (
          <pre class="report">
            {sim.label + '\n'}
            Forced extraction: {sim.r.forcedPct.toFixed(1)}%{'\n'}
            Avg phase reached: {sim.r.avgPhaseReached.toFixed(2)} · avg final Threat {sim.r.avgThreat.toFixed(1)}{'\n'}
            Avg cargo units: {sim.r.avgCargoUnits.toFixed(1)} · credits {sim.r.avgCredits.toFixed(0)} · caches {sim.r.avgCaches.toFixed(2)}{'\n'}
            Runs with a rare component: {sim.r.rareComponentRuns} · with a blueprint: {sim.r.blueprintRuns}{'\n'}
            Squad wiped: {sim.r.wipedPct.toFixed(1)}% · avg fails {sim.r.avgFails.toFixed(1)} · health home {sim.r.avgEndHpPct.toFixed(0)}%{'\n'}
            Deep Haul credits: {sim.r.avgDeepHaulCredits.toFixed(0)} · runs with a frame: {sim.r.frameRuns}{'\n'}
            Droids damaged: {sim.r.damagedRobotPct.toFixed(1)}% · critical: {sim.r.criticalRobotPct.toFixed(1)}%
          </pre>
        )}
      </Card>
    </>
  );
}
