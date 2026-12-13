import { useMemo, useState } from 'preact/hooks';
import { useGame } from '../hooks';
import { go } from '../router';
import { store } from '../../state/store';
import { Card, ElementTag, FactionName, Bar } from '../components/bits';
import { Sprite, pickVariant } from '../components/Sprite';
import { busyUids, deepHaulFor, isIncursion, launch, launchProblems, todaysRotation } from '../../core/expedition';
import { squadStats } from '../../core/squad';
import { forecastLaunch } from '../../core/forecast';
import { droidOf, fitFor, hpNow, robotMaxHp } from '../../core/droids';
import { FitPips, HpBar, PerkChip, RarityLabel, ResonanceChips, fitText } from '../components/DroidBits';
import { allPerkIds } from '../../core/droids';
import { equipWeapon } from '../../core/maintenance';
import { synergyPips } from '../../core/synergy';
import { chainFor, currentStep } from '../../core/signals';
import { sfx } from '../../platform/sfx';
import type { SaveState } from '../../state/types';
import { isContested } from '../../core/starMap';
import { isAdapted as isAdaptedFor } from '../../core/squad';

/** The most recent squad sent here (or anywhere, if none), trimmed to what is free to launch now. */
function lastSquad(state: SaveState, busy: Set<string>, locationId: string, reportId?: string) {
  const rep = (reportId && state.reports.find((r) => r.id === reportId)) || state.reports.find((r) => r.locationId === locationId) || state.reports[0];
  if (!rep) return null;
  const ship = state.jumpships.find((j) => j.uid === rep.jumpshipUid && !busy.has(j.uid) && j.durability > 0);
  const robots = rep.robotUids.filter((u) => state.robots.some((r) => r.uid === u && r.condition !== 'critical') && !busy.has(u));
  if (!ship && !robots.length) return null;
  return { shipUid: ship?.uid, robots };
}

function fmtMinutes(min: number) {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

export function SquadBuilder({ locationId, again }: { locationId: string; again?: string }) {
  const { state, data, now } = useGame();
  const busy = busyUids(state);
  const idleShips = state.jumpships.filter((j) => !busy.has(j.uid));
  const last = lastSquad(state, busy, locationId, again);
  const [shipUid, setShipUid] = useState<string>((again && last?.shipUid) || (idleShips.find((s) => s.durability > 0)?.uid ?? idleShips[0]?.uid ?? ''));
  const [picked, setPicked] = useState<string[]>(again && last ? last.robots : []);
  const [crates, setCrates] = useState(0);
  const [phases, setPhases] = useState(1);
  const loc = data.locations.get(locationId)!;
  const type = data.expeditionTypes.get(loc.type);
  const { rotation } = todaysRotation(data, state, now);
  const factionId = rotation[locationId];
  const ship = state.jumpships.find((j) => j.uid === shipUid);
  const shipDef = ship ? data.jumpships.get(ship.defId) : undefined;
  const seats = shipDef?.seats ?? 0;
  const robots = picked.filter((u) => state.robots.some((r) => r.uid === u));

  const toggle = (uid: string) => {
    if (robots.includes(uid)) setPicked(robots.filter((u) => u !== uid));
    else if (robots.length < seats) setPicked([...robots, uid]);
    else store.notify(`${ship?.name} has ${seats} seats.`);
  };

  const req = { locationId, jumpshipUid: shipUid, robotUids: robots, crates, phases };
  const problems = launchProblems(data, state, req);
  const incursion = isIncursion(data, state, factionId, now);
  const contested = isContested(data, state, locationId, now);
  const stats = ship && robots.length ? squadStats(data, state, shipUid, robots, factionId, { incursion, contested, locationId, now }) : null;
  const pips = stats ? synergyPips(data, state, shipUid, robots, factionId, locationId) : [];
  const weaponsKey = robots.map((u) => state.robots.find((r) => r.uid === u)?.weaponUid ?? '-').join(',');
  // Re-simulate only when the loadout changes (not every clock tick).
  const forecast = useMemo(
    () => (problems.length === 0 && robots.length ? forecastLaunch(data, state, req, now) : null),
    [shipUid, robots.join(','), weaponsKey, crates, locationId, factionId, problems.length, Math.floor(now / 600_000)],
  );
  const signalSteps = state.signals.flatMap((sig) => {
    const st = currentStep(data, sig);
    if (!st || (st.location !== 'any' && st.location !== locationId) || (st.faction !== 'any' && st.faction !== factionId)) return [];
    const elementOk = !st.element || (stats?.robots ?? []).some((p) => p.element === st.element);
    return [{ name: chainFor(data, sig.weaponDefId).name, st, elementOk }];
  });
  const safePhase = forecast ? forecast.filter((p) => p.wipePct + p.forcedPct < 0.1).length : 0;
  const crate = data.balance.ammo.crate;
  const maxPhases = data.balance.expedition.maxPhases;
  const phaseMin = loc.phaseMinutes * (stats?.phaseTimeMult ?? 1);
  // The squad's likely state when the flight plan ends. Rounded to 5% so it reads as an estimate.
  const planned = forecast?.[phases - 1];
  const approx = (f: number) => Math.round(f * 20) * 5;
  const deployableWeapons = state.weapons.filter((w) => {
    const holder = state.robots.find((r) => r.weaponUid === w.uid);
    return !holder || !busy.has(holder.uid);
  });

  return (
    <div>
      <button class="btn sm" onClick={() => go({ name: 'bridge' })}>← Bridge</button>
      <h1 style={{ marginTop: 10 }}>
        {loc.name} · <FactionName data={data} id={factionId} />
      </h1>
      {contested && <p class="small warn">The Static holds this sector: tougher, richer. Reach phase {data.balance.static.clearMinPhase} and extract cleanly to clear it.</p>}
      {incursion && <p class="small warn">Incursion week: tougher fights, richer holds. Projections include it.</p>}
      {type && (
        <Card>
          <div class="row small"><span style={{ color: type.color }}>{type.name}</span><span class="tiny muted">favours {type.favoredFamilies.join(', ')} · punishes {type.punishedFamilies.join(', ')}</span></div>
          <div class="tiny muted" style={{ marginTop: 4 }}>{type.description}</div>
        </Card>
      )}

      {last && (
        <button class="btn sm" style={{ marginBottom: 6 }} onClick={() => { if (last.shipUid) setShipUid(last.shipUid); setPicked(last.robots); }}>
          ↺ Last squad
        </button>
      )}
      <h2>Jumpship</h2>
      {state.jumpships.map((j) => {
        const def = data.jumpships.get(j.defId)!;
        const cls = data.jumpshipClasses.get(def.class)!;
        const isBusy = busy.has(j.uid);
        return (
          <Card key={j.uid} onClick={isBusy ? undefined : () => setShipUid(j.uid)} class={j.uid === shipUid ? 'alert' : ''}>
            <div class="row">
              <span class="row gap"><Sprite kind="ship" color="#9fb3c8" accent="#4fe3ff" dim={isBusy} size={32} art={def.art} /> {j.name}</span>
              <span class="tiny muted">{cls.name} · {def.seats} seats · cargo {def.cargo}</span>
            </div>
            <div class="row tiny muted" style={{ marginTop: 4 }}>
              <span>{isBusy ? 'Deployed' : `Durability ${Math.round(j.durability)}/${def.maxDurability}`}</span>
            </div>
            {!isBusy && <Bar value={j.durability} max={def.maxDurability} kind="dur" />}
          </Card>
        );
      })}

      <h2>Squad ({robots.length}/{seats})</h2>
      {state.robots.map((r) => {
        const chassis = data.chassis.get(r.chassisId)!;
        const droid = droidOf(data, r);
        const hp = hpNow(data, r, now);
        const maxHp = robotMaxHp(data, r);
        const isBusy = busy.has(r.uid);
        const on = robots.includes(r.uid);
        const weapon = state.weapons.find((w) => w.uid === r.weaponUid);
        const wdef = weapon ? data.weapons.get(weapon.defId) : undefined;
        const mult = wdef ? data.factions.get(factionId)!.elementMultipliers[wdef.element] ?? 1 : 1;
        const fit = fitFor(data, droid, wdef?.family, loc.type);
        return (
          <Card key={r.uid} class={`droid-card r-${droid.rarity} ${on ? 'alert' : ''}`}>
            <div class="row" onClick={() => !isBusy && r.condition !== 'critical' && toggle(r.uid)} style={{ cursor: 'pointer' }}>
              <span class="row gap">
                <Sprite kind="robot" color={chassis.color} accent={wdef ? data.elements.get(wdef.element)!.color : '#333'} dim={isBusy} size={32} art={droid.art ?? pickVariant(chassis.art, r.uid)} condition={r.condition} />
                <span class="col">
                  <span>{r.name} <RarityLabel rarity={droid.rarity} /> <span class="tiny muted">Lv{r.level} {chassis.name}</span></span>
                  <span class="tiny">
                    <FitPips fit={fit} /> <span class={fit.perfect ? 'warn' : fit.weaponType === 'punished' ? 'bad' : 'muted'}>{fitText(fit)}</span>
                  </span>
                  <span class="tiny">
                    {isBusy ? <span class="muted">{state.workshop.some((j) => j.kind === 'repair' && j.robotUid === r.uid) ? 'In repair' : 'Deployed'}</span> : hp <= 0 ? <span class="bad">critical</span> : <span class={hp < maxHp * data.balance.robots.lowHpBelow ? 'warn' : 'good'}>{Math.round(hp)}/{maxHp} health</span>}
                    {mult > 1 && <span class="good"> · weakness ×{mult}</span>}
                    {mult < 1 && <span class="bad"> · resisted ×{mult}</span>}
                  </span>
                  <span>{allPerkIds(data, r).map((p, i) => <PerkChip key={p} data={data} id={p} sig={i === 0} />)}</span>
                  <ResonanceChips data={data} perkIds={allPerkIds(data, r)} />
                  {r.traits.length > 0 && (
                    <span class="tiny">{r.traits.map((t) => <span key={t} class="tag" style={{ color: data.traits.get(t)?.color, marginRight: 4 }}>{data.traits.get(t)?.name}</span>)}</span>
                  )}
                </span>
              </span>
              <span class={`btn sm ${on ? 'on' : ''}`}>{on ? 'Assigned' : isBusy ? '—' : 'Assign'}</span>
            </div>
            {!isBusy && hp > 0 && <div style={{ marginTop: 6 }}><HpBar hp={hp} max={maxHp} thin /></div>}
            {!isBusy && (
              <div class="row small" style={{ marginTop: 8 }}>
                <span class="muted tiny">Weapon</span>
                <select
                  style={{ flex: 1, minWidth: 0 }}
                  value={r.weaponUid ?? ''}
                  onChange={(e) => store.act((s) => equipWeapon(s, r.uid, (e.target as HTMLSelectElement).value || null))}
                >
                  <option value="">Unarmed</option>
                  {deployableWeapons.map((w) => {
                    const d = data.weapons.get(w.defId)!;
                    const holder = state.robots.find((x) => x.weaponUid === w.uid);
                    return (
                      <option key={w.uid} value={w.uid}>
                        {d.name} ({d.family}, {data.elements.get(d.element)?.name} {d.baseDamage}){fitFor(data, droid, d.family, loc.type).perfect ? ' ★' : ''}{holder && holder.uid !== r.uid ? ` · ${holder.name}` : ''}
                      </option>
                    );
                  })}
                </select>
                {wdef && <ElementTag data={data} id={wdef.element} />}
              </div>
            )}
            {!isBusy && weapon && weapon.perks.length > 0 && (
              <div class="tiny muted" style={{ marginTop: 4 }}>
                {weapon.level > 1 && <span class="warn">MW{weapon.level} · </span>}
                {weapon.perks.map((p) => data.perks.get(p)?.name).join(' · ')}
              </div>
            )}
          </Card>
        );
      })}

      <h2>Ammo crates</h2>
      <Card>
        <div class="row small">
          <span>Spare crates: <strong>{crates}</strong> <span class="tiny muted">each refills a dry droid by {crate.units} and takes {crate.cargo} cargo until used</span></span>
          <span class="btn-row">
            <button class="btn sm" disabled={crates <= 0} onClick={() => setCrates(crates - 1)}>−</button>
            <button class="btn sm" disabled={crates >= crate.max} onClick={() => setCrates(crates + 1)}>+</button>
          </span>
        </div>
      </Card>

      <h2>Duration</h2>
      <Card>
        <div class="tiny muted" style={{ marginBottom: 6 }}>Phases to push through before the first comms window. You can still push deeper or extract once it opens.</div>
        <div class="btn-row">
          {Array.from({ length: maxPhases }, (_, i) => i + 1).map((n) => (
            <button key={n} class={`btn sm ${n === phases ? 'on' : ''}`} onClick={() => setPhases(n)}>{n}</button>
          ))}
        </div>
        <div class="small" style={{ marginTop: 6 }}>
          {phases} phase{phases > 1 ? 's' : ''} · about {fmtMinutes(phases * phaseMin)} in the field
          {phases > 1 && <span class="tiny muted"> · no orders needed until then; Threat can still force an early extraction</span>}
        </div>
        {planned && (
          <div class="duration-preview" style={{ marginTop: 8 }}>
            <div class="tiny muted">Estimated squad at the end of phase {phases} (rough guide, not exact):</div>
            {planned.droids.map((d) => (
              <div class="row tiny" key={d.uid} style={{ marginTop: 3 }}>
                <span>{d.name}</span>
                <span>
                  <span class={d.hpFrac < 0.3 ? 'bad' : d.hpFrac < 0.55 ? 'warn' : 'good'}>~{approx(d.hpFrac)}% health</span>
                  {' · '}
                  {d.ammoFrac === null ? <span class="muted">unarmed</span> : <span class={d.ammoFrac < 0.15 ? 'bad' : d.ammoFrac < 0.4 ? 'warn' : 'good'}>~{approx(d.ammoFrac)}% ammo</span>}
                  {d.downPct >= 0.1 && <span class={d.downPct >= 0.4 ? 'bad' : 'warn'}> · may go down</span>}
                </span>
              </div>
            ))}
            {(planned.wipePct + planned.forcedPct) >= 0.1 && (
              <div class="tiny warn" style={{ marginTop: 4 }}>Real risk of not making it: about {approx(planned.wipePct + planned.forcedPct)}% of runs wipe or get forced out by then.</div>
            )}
          </div>
        )}
        {!planned && robots.length === 0 && <div class="tiny muted" style={{ marginTop: 6 }}>Assign a squad to see how they'd likely finish.</div>}
      </Card>

      {stats && (
        <>
          <h2>Synergy</h2>
          <Card>
            <div class="row">
              <span class="pips">{pips.map((p) => <i key={p.id} class={p.lit ? 'on' : ''} title={p.label} />)}</span>
              <span class="small">{pips.filter((p) => p.lit).length}/{pips.length} · safe depth: <strong>{safePhase === 0 ? 'none' : `Phase ${safePhase}`}</strong></span>
            </div>
            {pips.map((p) => (
              <div class="tiny" key={p.id} style={{ marginTop: 4 }}>
                <span class={p.lit ? 'good' : 'muted'}>{p.lit ? '●' : '○'} {p.label}:</span> <span class="muted">{p.detail}</span>
              </div>
            ))}
          </Card>
          {signalSteps.length > 0 && (
            <Card class="signal-card">
              {signalSteps.map(({ name, st, elementOk }) => (
                <div class="tiny" key={name}>
                  <span style={{ color: 'var(--exotic)' }}>◆ {name}:</span> this run advances the signal if you reach Phase {st.minPhase}
                  {st.noForced ? ' and avoid forced extraction' : ''}.
                  {!elementOk && <span class="warn"> Needs an {data.elements.get(st.element!)?.name} weapon aboard.</span>}
                </div>
              ))}
            </Card>
          )}
          <h2>Forecast</h2>
          <Card>
            <div class="row small">
              <span>Squad power <strong>{Math.round(stats.power)}</strong></span>
              <span>Cargo {Math.max(0, stats.cargo - crates * crate.cargo)}</span>
              <span>Phase {Math.round(loc.phaseMinutes * stats.phaseTimeMult)} min</span>
            </div>
            {isAdaptedFor(data, state, factionId, stats.loadoutKey) && <p class="bad tiny">The Concord has seen this loadout recently. Expect faster Threat.</p>}
            {forecast ? (
              <table class="grid forecast" style={{ marginTop: 8 }}>
                <thead><tr><th>Phase</th><th>Win</th><th>Health</th><th>Wiped</th><th>Forced</th><th>Loot ×</th><th>Deep Haul</th></tr></thead>
                <tbody>
                  {forecast.map((p) => {
                    const hpAvg = p.droids.reduce((x, d) => x + d.hpFrac, 0) / Math.max(1, p.droids.length);
                    const risk = p.wipePct + p.forcedPct;
                    return (
                      <tr key={p.phase} class={p.phase === phases ? 'planned' : ''}>
                        <td>{p.phase}</td>
                        <td class={p.success >= 0.75 ? 'good' : p.success < 0.55 ? 'bad' : ''}>{Math.round(p.success * 100)}%</td>
                        <td class={hpAvg < 0.3 ? 'bad' : hpAvg < 0.55 ? 'warn' : ''}>{Math.round(hpAvg * 100)}%</td>
                        <td class={p.wipePct >= 0.2 ? 'bad' : p.wipePct >= 0.05 ? 'warn' : ''}>{Math.round(p.wipePct * 100)}%</td>
                        <td class={p.forcedPct >= 0.2 ? 'bad' : p.forcedPct >= 0.05 ? 'warn' : ''}>{Math.round(p.forcedPct * 100)}%</td>
                        <td>{p.lootMult.toFixed(2)}</td>
                        <td class={risk >= 0.5 ? 'muted' : ''}>{deepHaulFor(data, factionId, p.phase).credits || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : <p class="tiny muted">Pick a ship and a squad to see the forecast.</p>}
            <p class="tiny muted">Simulated runs pushing all the way. Health is the squad average at the end of the phase. Wiped means every droid down: the squad comes home but loses {Math.round(data.balance.expedition.wipe.holdLossPct * 100)}% of the hold. Deep Haul credits are paid only if you extract cleanly.</p>
          </Card>
        </>
      )}

      {problems.length > 0 && robots.length > 0 && <p class="bad small">{problems.join(' ')}</p>}
      <button
        class="btn primary"
        style={{ width: '100%', marginTop: 8 }}
        disabled={problems.length > 0}
        onClick={() => {
          let id = '';
          if (store.act((s, d, t) => { id = launch(d, s, req, t).id; })) { sfx('launch'); go({ name: 'expedition', id }); }
        }}
      >
        Launch expedition
      </button>
    </div>
  );
}
