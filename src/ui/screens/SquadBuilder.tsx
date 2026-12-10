import { useState } from 'preact/hooks';
import { useGame } from '../hooks';
import { go } from '../router';
import { store } from '../../state/store';
import { Card, ElementTag, FactionName, Bar } from '../components/bits';
import { Sprite, pickVariant } from '../components/Sprite';
import { busyUids, isIncursion, launch, launchProblems, todaysRotation } from '../../core/expedition';
import { squadStats, projectRun } from '../../core/squad';
import { equipWeapon } from '../../core/maintenance';
import { synergyPips } from '../../core/synergy';
import { chainFor, currentStep } from '../../core/signals';
import { sfx } from '../../platform/sfx';
import type { SaveState } from '../../state/types';
import { isContested } from '../../core/starMap';

/** The most recent squad sent here (or anywhere, if none), trimmed to what is free to launch now. */
function lastSquad(state: SaveState, busy: Set<string>, locationId: string, reportId?: string) {
  const rep = (reportId && state.reports.find((r) => r.id === reportId)) || state.reports.find((r) => r.locationId === locationId) || state.reports[0];
  if (!rep) return null;
  const ship = state.jumpships.find((j) => j.uid === rep.jumpshipUid && !busy.has(j.uid) && j.durability > 0);
  const robots = rep.robotUids.filter((u) => state.robots.some((r) => r.uid === u && r.condition !== 'critical') && !busy.has(u));
  if (!ship && !robots.length) return null;
  return { shipUid: ship?.uid, robots };
}

export function SquadBuilder({ locationId, again }: { locationId: string; again?: string }) {
  const { state, data, now } = useGame();
  const busy = busyUids(state);
  const idleShips = state.jumpships.filter((j) => !busy.has(j.uid));
  const last = lastSquad(state, busy, locationId, again);
  const [shipUid, setShipUid] = useState<string>((again && last?.shipUid) || (idleShips.find((s) => s.durability > 0)?.uid ?? idleShips[0]?.uid ?? ''));
  const [picked, setPicked] = useState<string[]>(again && last ? last.robots : []);
  const loc = data.locations.get(locationId)!;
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

  const req = { locationId, jumpshipUid: shipUid, robotUids: robots };
  const problems = launchProblems(data, state, req);
  const incursion = isIncursion(data, state, factionId, now);
  const contested = isContested(data, state, locationId, now);
  const stats = ship && robots.length ? squadStats(data, state, shipUid, robots, factionId, { incursion, contested }) : null;
  const proj = stats ? projectRun(data, state, locationId, factionId, stats) : null;
  const pips = stats ? synergyPips(data, state, shipUid, robots, factionId) : [];
  const signalSteps = state.signals.flatMap((sig) => {
    const st = currentStep(data, sig);
    if (!st || (st.location !== 'any' && st.location !== locationId) || (st.faction !== 'any' && st.faction !== factionId)) return [];
    const elementOk = !st.element || (stats?.robots ?? []).some((p) => p.element === st.element);
    return [{ name: chainFor(data, sig.weaponDefId).name, st, elementOk }];
  });
  const safePhase = proj ? proj.phases.filter((p) => p.threatTotal < proj.forcedAt).length : 0;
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

      <h2>Crew ({robots.length}/{seats})</h2>
      {state.robots.map((r) => {
        const chassis = data.chassis.get(r.chassisId)!;
        const isBusy = busy.has(r.uid);
        const on = robots.includes(r.uid);
        const weapon = state.weapons.find((w) => w.uid === r.weaponUid);
        const wdef = weapon ? data.weapons.get(weapon.defId) : undefined;
        const mult = wdef ? data.factions.get(factionId)!.elementMultipliers[wdef.element] ?? 1 : 1;
        return (
          <Card key={r.uid} class={on ? 'alert' : ''}>
            <div class="row" onClick={() => !isBusy && r.condition !== 'critical' && toggle(r.uid)} style={{ cursor: 'pointer' }}>
              <span class="row gap">
                <Sprite kind="robot" color={chassis.color} accent={wdef ? data.elements.get(wdef.element)!.color : '#333'} dim={isBusy} size={32} art={pickVariant(chassis.art, r.uid)} condition={r.condition} />
                <span class="col">
                  <span>{r.name} <span class="tiny muted">Lv{r.level} {chassis.name}</span></span>
                  <span class="tiny">
                    {isBusy ? <span class="muted">{state.workshop.some((j) => j.kind === 'repair' && j.robotUid === r.uid) ? 'In repair' : 'Deployed'}</span> : r.condition === 'ok' ? <span class="good">Ready</span> : <span class="bad">{r.condition}</span>}
                    {mult > 1 && <span class="good"> · weakness ×{mult}</span>}
                    {mult < 1 && <span class="bad"> · resisted ×{mult}</span>}
                  </span>
                  {r.traits.length > 0 && (
                    <span class="tiny">{r.traits.map((t) => <span key={t} class="tag" style={{ color: data.traits.get(t)?.color, marginRight: 4 }}>{data.traits.get(t)?.name}</span>)}</span>
                  )}
                </span>
              </span>
              <span class={`btn sm ${on ? 'on' : ''}`}>{on ? 'Assigned' : isBusy ? '—' : 'Assign'}</span>
            </div>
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
                        {d.name} ({data.elements.get(d.element)?.name} {d.baseDamage}){holder && holder.uid !== r.uid ? ` · ${holder.name}` : ''}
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

      {stats && proj && (
        <>
          <h2>Synergy</h2>
          <Card>
            <div class="row">
              <span class="pips">{pips.map((p) => <i key={p.id} class={p.lit ? 'on' : ''} title={p.label} />)}</span>
              <span class="small">{pips.filter((p) => p.lit).length}/4 · projected loot tier: <strong>{safePhase === 0 ? 'none safe' : `Phase ${safePhase}`}</strong></span>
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
          <h2>Projection</h2>
          <Card>
            <div class="row small">
              <span>Squad power <strong>{Math.round(stats.power)}</strong></span>
              <span>Cargo {stats.cargo}</span>
              <span>Phase {Math.round(proj.phaseMinutes)} min</span>
            </div>
            {proj.adapted && <p class="bad tiny">The Concord has seen this loadout recently. Threat gain ×{(data.factions.get(factionId)!.threatBehaviour as { sameLoadoutMult: number }).sameLoadoutMult}.</p>}
            <table class="grid" style={{ marginTop: 8 }}>
              <thead><tr><th>Phase</th><th>Power ratio</th><th>Loot ×</th><th>Threat +</th><th>Threat total</th><th>Damage</th></tr></thead>
              <tbody>
                {proj.phases.map((p) => (
                  <tr key={p.phase}>
                    <td>{p.phase}</td>
                    <td class={p.ratio >= 1 ? 'good' : 'bad'}>{p.ratio.toFixed(2)}</td>
                    <td>{p.lootMult.toFixed(2)}</td>
                    <td>{Math.round(p.threatGain)}</td>
                    <td class={p.threatTotal >= proj.forcedAt ? 'bad' : p.threatTotal >= proj.forcedAt * 0.75 ? 'warn' : ''}>{Math.round(p.threatTotal)}</td>
                    <td>{Math.round(p.damageChance * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p class="tiny muted">Forced extraction at Threat {proj.forcedAt}. Values are averages; each phase rolls ±20%.</p>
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
