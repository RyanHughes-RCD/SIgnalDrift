import { useState } from 'preact/hooks';
import { useGame } from '../hooks';
import { store } from '../../state/store';
import { Bar, Card, Cost, ElementTag, FactionName } from '../components/bits';
import { Sprite, pickVariant } from '../components/Sprite';
import { busyUids } from '../../core/expedition';
import { shipEffects } from '../../core/ship';
import { repairRobot, robotRepairCost, repairShip, shipRepairCost, canAfford, renameRobot } from '../../core/maintenance';

export function Crew() {
  const { state, data } = useGame();
  const busy = busyUids(state);
  const [open, setOpen] = useState<string | null>(null);
  const fx = shipEffects(data, state);
  return (
    <div>
      <h1>Crew & hangar</h1>
      <h2>Robots</h2>
      {state.robots.map((r) => {
        const chassis = data.chassis.get(r.chassisId)!;
        const w = state.weapons.find((x) => x.uid === r.weaponUid);
        const wdef = w ? data.weapons.get(w.defId) : undefined;
        const cost = robotRepairCost(data, state, r.uid);
        const isOpen = open === r.uid;
        return (
          <Card key={r.uid}>
            <div class="row" onClick={() => setOpen(isOpen ? null : r.uid)} style={{ cursor: 'pointer' }}>
              <span class="row gap">
                <Sprite kind="robot" color={chassis.color} accent={wdef ? data.elements.get(wdef.element)!.color : '#333'} size={48} art={pickVariant(chassis.art, r.uid)} />
                <span class="col">
                  <span>{r.name}</span>
                  <span class="tiny muted">Lv{r.level} {chassis.name} · {chassis.role}</span>
                </span>
              </span>
              <span class="tiny">
                {busy.has(r.uid) ? <span class="muted">Deployed</span> : r.condition === 'ok' ? <span class="good">Ready</span> : <span class="bad">{r.condition}</span>}
              </span>
            </div>
            <div class="row tiny" style={{ marginTop: 6 }}>
              <span>{wdef ? wdef.name : 'Unarmed'} <ElementTag data={data} id={wdef?.element} /></span>
              <span class="muted">XP {r.xp}/{data.balance.robots.xpPerLevel}</span>
            </div>
            {cost && !busy.has(r.uid) && (
              <div class="row" style={{ marginTop: 8 }}>
                <Cost data={data} cost={cost} />
                {fx.has('engineering_bay') ? (
                  <button class="btn sm" disabled={!canAfford(state, cost)} onClick={() => store.act((s, d) => repairRobot(d, s, r.uid))}>Repair</button>
                ) : <span class="tiny warn">Needs an Engineering Bay</span>}
              </div>
            )}
            {isOpen && (
              <div style={{ marginTop: 10 }}>
                <div class="row small">
                  <input type="text" value={r.name} onChange={(e) => store.act((s) => renameRobot(s, r.uid, (e.target as HTMLInputElement).value))} />
                  <span class="tiny muted">tap to rename</span>
                </div>
                <div class="tiny muted" style={{ marginTop: 6 }}>
                  Base power {chassis.basePower} · cargo {chassis.cargo}
                  {' · '}runs {r.counters.runs ?? 0}
                </div>
                <h2>History</h2>
                {r.history.length === 0 && <div class="tiny muted">No runs yet.</div>}
                {r.history.map((h) => (
                  <details key={h.expeditionId} class="tiny" style={{ marginBottom: 6 }}>
                    <summary>
                      {new Date(h.at).toLocaleDateString()} · {data.locations.get(h.locationId)?.name} · <FactionName data={data} id={h.factionId} />
                    </summary>
                    <div class="log">{h.lines.map((l, i) => <div key={i}>{l}</div>)}</div>
                  </details>
                ))}
              </div>
            )}
          </Card>
        );
      })}
      <h2>Jumpships</h2>
      {state.jumpships.map((j) => {
        const def = data.jumpships.get(j.defId)!;
        const cost = shipRepairCost(data, state, j.uid);
        return (
          <Card key={j.uid}>
            <div class="row">
              <span class="row gap"><Sprite kind="ship" color="#9fb3c8" accent="#4fe3ff" size={48} art={def.art} /> {j.name}</span>
              <span class="tiny muted">{data.jumpshipClasses.get(def.class)?.name} · {def.seats} seats</span>
            </div>
            <div class="row tiny muted" style={{ marginTop: 6 }}>
              <span>Durability {Math.round(j.durability)}/{def.maxDurability}</span>
              <span>{busy.has(j.uid) ? 'Deployed' : ''}</span>
            </div>
            <Bar value={j.durability} max={def.maxDurability} kind="dur" />
            {cost && !busy.has(j.uid) && (
              <div class="row" style={{ marginTop: 8 }}>
                <Cost data={data} cost={cost} />
                {fx.has('hangar') ? (
                  <button class="btn sm" disabled={!canAfford(state, cost)} onClick={() => store.act((s, d) => repairShip(d, s, j.uid))}>Repair</button>
                ) : <span class="tiny warn">Needs a Hangar</span>}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
