// Engineering: robot roster, traits, history, timed repairs and builds, Memory Cores.
import { useState } from 'preact/hooks';
import { useGame } from '../hooks';
import { store } from '../../state/store';
import { Bar, Card, Cost, ElementTag, FactionName, Timer } from '../components/bits';
import { Sprite, pickVariant, artUrl } from '../components/Sprite';
import { busyUids } from '../../core/expedition';
import { shipEffects } from '../../core/ship';
import { robotRepairCost, canAfford, renameRobot } from '../../core/maintenance';
import {
  acceptPendingTrait, ascendCost, ascendRobot, buildCost, buildMinutes, dismissPendingTrait, forgetTrait, repairMinutes, repairingUids, startBuild, successorName, startRepair, traitProgress,
} from '../../core/engineering';
import { formatDuration, MINUTE } from '../../core/clock';
import { describeMod } from './Hangar';
import { helps } from '../../core/synergy';
import { go } from '../router';
import type { GameData } from '../../data';
import type { Robot } from '../../state/types';

function TraitChip({ data, id }: { data: GameData; id: string }) {
  const t = data.traits.get(id);
  return (
    <span class="tag" style={{ color: t?.color, marginRight: 4, display: 'inline-flex', alignItems: 'center', gap: '3px' }} title={t?.description}>
      {t?.art && <img class="sprite pixel" src={artUrl(t.art)} width={14} height={14} alt="" draggable={false} />}
      {t?.name ?? id}
    </span>
  );
}

function TraitLine({ data, id, children }: { data: GameData; id: string; children?: preact.ComponentChildren }) {
  const t = data.traits.get(id)!;
  return (
    <div class="tiny" style={{ marginTop: 6 }}>
      <div class="row">
        <TraitChip data={data} id={id} />
        <span class="btn-row">{children}</span>
      </div>
      <div class="muted" style={{ marginTop: 2 }}>{t.description} {t.modifiers.map((m, i) => <span key={i} class={helps(m) ? 'good' : 'bad'}>{i ? ', ' : ''}{describeMod(data, m)}</span>)}</div>
    </div>
  );
}

const stars = (rank: number) => (rank > 0 ? ` ${'★'.repeat(rank)}` : '');

function Ascension({ data, r, deployed }: { data: GameData; r: Robot; deployed: boolean }) {
  const a = data.balance.robots.ascension;
  const maxLvl = data.balance.robots.maxLevel;
  const cost = ascendCost(data, r);
  const bonus = Math.round(a.powerPerRank * 100);
  if (r.rank >= a.maxRank) return <div class="tiny good" style={{ marginTop: 6 }}>Max rank{stars(r.rank)}: +{bonus * r.rank}% power.</div>;
  return (
    <div class="tiny" style={{ marginTop: 6 }}>
      <div>
        Rank {r.rank}/{a.maxRank}{stars(r.rank)}{r.rank > 0 ? ` (+${bonus * r.rank}% power)` : ''}. At level {maxLvl}, ascend: back to level 1 for a permanent +{bonus}% power. Traits, history and weapon stay.
      </div>
      {r.level < maxLvl ? (
        <Bar value={r.level} max={maxLvl} />
      ) : (
        <div class="row" style={{ marginTop: 4 }}>
          {cost && <Cost data={data} cost={cost} />}
          <button class="btn sm primary" disabled={deployed || !cost || !canAfford(store.state, cost)} onClick={() => confirm(`Ascend ${r.name} to rank ${r.rank + 1}? It goes back to level 1.`) && store.act((s, d) => ascendRobot(d, s, r.uid, busyUids(s)))}>
            Ascend
          </button>
        </div>
      )}
    </div>
  );
}

function RobotDetail({ data, r, deployed = false }: { data: GameData; r: Robot; deployed?: boolean }) {
  const max = data.balance.robots.maxTraits;
  const [replace, setReplace] = useState(r.traits[0] ?? '');
  const chassis = data.chassis.get(r.chassisId)!;
  const unearned = [...data.traits.values()].filter((t) => t.enabled && !r.traits.includes(t.id) && !r.pendingTraits.includes(t.id));
  return (
    <div style={{ marginTop: 10 }}>
      <div class="row small">
        <input type="text" value={r.name} onChange={(e) => store.act((s) => renameRobot(s, r.uid, (e.target as HTMLInputElement).value))} />
        <span class="tiny muted">tap to rename</span>
      </div>
      <div class="tiny muted" style={{ marginTop: 6 }}>
        Base power {chassis.basePower} · cargo {chassis.cargo} · runs {r.counters.runs ?? 0}
      </div>
      <Ascension data={data} r={r} deployed={deployed} />
      {r.lineage.length > 0 && <div class="tiny" style={{ marginTop: 4 }}>Carries the memories of {r.lineage.join(' → ')}.</div>}

      <h2>Traits ({r.traits.length}/{max})</h2>
      {r.traits.length === 0 && <div class="tiny muted">None yet.</div>}
      {r.traits.map((id) => (
        <TraitLine key={id} data={data} id={id}>
          <button class="btn sm" onClick={() => confirm(`Forget ${data.traits.get(id)?.name} for good?`) && store.act((s) => forgetTrait(s, r.uid, id))}>Forget</button>
        </TraitLine>
      ))}
      {r.pendingTraits.length > 0 && (
        <>
          <h2 class="warn">New trait earned, no free slot</h2>
          {r.traits.length >= max && (
            <div class="row small">
              <span class="tiny">Replace</span>
              <select value={replace} onChange={(e) => setReplace((e.target as HTMLSelectElement).value)}>
                {r.traits.map((id) => <option key={id} value={id}>{data.traits.get(id)?.name}</option>)}
              </select>
            </div>
          )}
          {r.pendingTraits.map((id) => (
            <TraitLine key={id} data={data} id={id}>
              <button class="btn sm primary" onClick={() => store.act((s, d) => acceptPendingTrait(d, s, r.uid, id, replace))}>Take it</button>
              <button class="btn sm" onClick={() => store.act((s) => dismissPendingTrait(s, r.uid, id))}>Dismiss</button>
            </TraitLine>
          ))}
        </>
      )}
      {unearned.length > 0 && (
        <details class="tiny" style={{ marginTop: 8 }}>
          <summary>Trait progress</summary>
          {unearned.map((t) => {
            const [have, need] = traitProgress(r, t.id, t.earn);
            return (
              <div key={t.id} style={{ marginTop: 6 }}>
                <div class="row"><TraitChip data={data} id={t.id} /><span class="muted">{Math.min(have, need)}/{need}</span></div>
                <Bar value={have} max={need} />
                <div class="muted">{t.description}</div>
              </div>
            );
          })}
        </details>
      )}

      <h2>History</h2>
      {r.history.length === 0 && <div class="tiny muted">No runs yet.</div>}
      {r.history.map((h) => (
        <details key={h.expeditionId + h.at} class="tiny" style={{ marginBottom: 6 }}>
          <summary>
            {new Date(h.at).toLocaleDateString()} · {data.locations.get(h.locationId)?.name} · <FactionName data={data} id={h.factionId} />
          </summary>
          <div class="log">{h.lines.map((l, i) => <div key={i}>{l}</div>)}</div>
        </details>
      ))}
    </div>
  );
}

export function Crew() {
  const { state, data, now } = useGame();
  const busy = busyUids(state);
  const repairing = repairingUids(state);
  const [open, setOpen] = useState<string | null>(null);
  const [coreUid, setCoreUid] = useState('');
  const [coreTrait, setCoreTrait] = useState('');
  const fx = shipEffects(data, state);
  const hasBay = fx.has('engineering_bay');
  const slotsFree = fx.workshopSlots - state.workshop.length;
  const core = state.memoryCores.find((c) => c.uid === coreUid);

  return (
    <div>
      <h1>Engineering</h1>
      {!hasBay ? (
        <Card alert><div class="small warn">No Engineering Bay. Build one on the Ship screen to repair and build robots.</div></Card>
      ) : (
        <div class="tiny muted">Workshop slots {state.workshop.length}/{fx.workshopSlots}{fx.workshopTimeMult && fx.workshopTimeMult > 1.01 ? ` · low power, jobs take ${Math.round((fx.workshopTimeMult - 1) * 100)}% longer` : ''}</div>
      )}

      {state.workshop.length > 0 && (
        <>
          <h2>Workshop</h2>
          {state.workshop.map((j) => {
            const label = j.kind === 'repair'
              ? `Repairing ${state.robots.find((r) => r.uid === j.robotUid)?.name ?? 'robot'}`
              : `Building a ${data.chassis.get(j.chassisId)?.name}${j.core ? ` with ${j.core.robotName}'s Memory Core` : ''}`;
            return (
              <Card key={j.uid}>
                <div class="row small"><span>{label}</span><Timer until={j.endsAt} now={now} /></div>
                <Bar value={now - j.startedAt} max={j.endsAt - j.startedAt} />
              </Card>
            );
          })}
        </>
      )}

      <h2>Robots ({state.robots.length})</h2>
      {state.robots.map((r) => {
        const chassis = data.chassis.get(r.chassisId)!;
        const w = state.weapons.find((x) => x.uid === r.weaponUid);
        const wdef = w ? data.weapons.get(w.defId) : undefined;
        const cost = robotRepairCost(data, state, r.uid);
        const mins = repairMinutes(data, state, r);
        const isOpen = open === r.uid;
        const deployed = busy.has(r.uid) && !repairing.has(r.uid);
        const countdown = r.destroyAt !== undefined && !repairing.has(r.uid);
        return (
          <Card key={r.uid} alert={countdown || r.pendingTraits.length > 0}>
            <div class="row" onClick={() => setOpen(isOpen ? null : r.uid)} style={{ cursor: 'pointer' }}>
              <span class="row gap">
                <Sprite kind="robot" color={chassis.color} accent={wdef ? data.elements.get(wdef.element)!.color : '#333'} size={48} art={pickVariant(chassis.art, r.uid)} condition={r.condition} />
                <span class="col">
                  <span>{r.name}{r.rank > 0 && <span style={{ color: '#ffd34d' }}>{stars(r.rank)}</span>}</span>
                  <span class="tiny muted">Lv{r.level} {chassis.name} · {chassis.role}</span>
                  <span>{r.traits.map((t) => <TraitChip key={t} data={data} id={t} />)}</span>
                </span>
              </span>
              <span class="tiny">
                {repairing.has(r.uid) ? <span class="warn">In repair</span> : deployed ? <span class="muted">Deployed</span> : r.condition === 'ok' ? <span class="good">Ready</span> : <span class="bad">{r.condition}</span>}
              </span>
            </div>
            {countdown && (
              <div class="small bad" style={{ marginTop: 6 }}>
                Critical. Destroyed in <Timer until={r.destroyAt} now={now} /> unless a repair starts.
              </div>
            )}
            {r.pendingTraits.length > 0 && <div class="tiny warn" style={{ marginTop: 4 }}>Earned {r.pendingTraits.map((t) => data.traits.get(t)?.name).join(', ')}. Every trait slot is full: open to choose.</div>}
            <div class="row tiny" style={{ marginTop: 6 }}>
              <span>{wdef ? wdef.name : 'Unarmed'} <ElementTag data={data} id={wdef?.element} /></span>
              <span class="muted">XP {r.xp}/{data.balance.robots.xpPerLevel}</span>
            </div>
            {cost && !busy.has(r.uid) && (
              <div class="row" style={{ marginTop: 8 }}>
                <span class="col"><Cost data={data} cost={cost} />{mins !== null && <span class="tiny muted">{formatDuration(mins * MINUTE)}</span>}</span>
                {hasBay ? (
                  <button class="btn sm" disabled={!canAfford(state, cost) || slotsFree <= 0} onClick={() => store.act((s, d, t) => startRepair(d, s, r.uid, t))}>
                    {slotsFree <= 0 ? 'Slots busy' : 'Repair'}
                  </button>
                ) : <span class="tiny warn">Needs an Engineering Bay</span>}
              </div>
            )}
            {isOpen && <RobotDetail data={data} r={r} deployed={busy.has(r.uid)} />}
          </Card>
        );
      })}

      <h2>Build a robot</h2>
      {state.memoryCores.length > 0 && (
        <Card>
          <div class="small row gap" style={{ justifyContent: 'flex-start' }}>{data.balance.robots.memoryCoreArt && <img class="sprite pixel" src={artUrl(data.balance.robots.memoryCoreArt)} width={24} height={24} alt="" draggable={false} />}Install a Memory Core (optional)</div>
          <div class="row wrap gap" style={{ marginTop: 6 }}>
            <select value={coreUid} onChange={(e) => { setCoreUid((e.target as HTMLSelectElement).value); setCoreTrait(''); }}>
              <option value="">No core (new robot)</option>
              {state.memoryCores.map((c) => <option key={c.uid} value={c.uid}>{c.robotName} (Lv{c.level} {data.chassis.get(c.chassisId)?.name})</option>)}
            </select>
            {core && core.traits.length > 0 && (
              <select value={coreTrait} onChange={(e) => setCoreTrait((e.target as HTMLSelectElement).value)}>
                <option value="">Carry no trait</option>
                {core.traits.map((t) => <option key={t} value={t}>Carry {data.traits.get(t)?.name}</option>)}
              </select>
            )}
          </div>
          {core && (
            <div class="tiny muted" style={{ marginTop: 6 }}>
              The new robot is named {successorName(core.robotName)}, keeps {core.history.length} logged run{core.history.length === 1 ? '' : 's'} and carries one trait. Install cost adds <Cost data={data} cost={data.balance.robots.memoryCoreInstallCost} />.
            </div>
          )}
        </Card>
      )}
      {[...data.chassis.values()].map((c) => {
        const cost = buildCost(data, c.id, !!core);
        return (
          <Card key={c.id}>
            <div class="row">
              <span class="row gap">
                <Sprite kind="robot" color={c.color} accent="#333" size={40} art={c.art?.[0]} />
                <span class="col">
                  <span>{c.name}</span>
                  <span class="tiny muted">{c.role} · power {c.basePower} · cargo {c.cargo}</span>
                  {c.modifiers.length > 0 && <span class="tiny good">{c.modifiers.map((m) => describeMod(data, m)).join(', ')}</span>}
                </span>
              </span>
              <button class="btn sm primary" disabled={!hasBay || slotsFree <= 0 || !canAfford(state, cost)} onClick={() => {
                if (store.act((s, d, t) => startBuild(d, s, c.id, t, coreUid || undefined, coreTrait || undefined))) { setCoreUid(''); setCoreTrait(''); }
              }}>Build</button>
            </div>
            <div class="row" style={{ marginTop: 6 }}><Cost data={data} cost={cost} /><span class="tiny muted">{formatDuration(buildMinutes(data, state) * MINUTE)}</span></div>
          </Card>
        );
      })}

      {state.memoryCores.length > 0 && (
        <>
          <h2>Memory Cores</h2>
          {state.memoryCores.map((c) => (
            <Card key={c.uid}>
              <div class="row small">
                <span class="row gap" style={{ justifyContent: 'flex-start' }}>{data.balance.robots.memoryCoreArt && <img class="sprite pixel" src={artUrl(data.balance.robots.memoryCoreArt)} width={32} height={32} alt="Memory Core" draggable={false} />}<span>{c.robotName} <span class="tiny muted">Lv{c.level} {data.chassis.get(c.chassisId)?.name} · lost {new Date(c.destroyedAt).toLocaleDateString()}</span></span></span>
                <button class="btn sm" onClick={() => { setCoreUid(c.uid); setCoreTrait(c.traits[0] ?? ''); }}>Install</button>
              </div>
              <div style={{ marginTop: 4 }}>{c.traits.length ? c.traits.map((t) => <TraitChip key={t} data={data} id={t} />) : <span class="tiny muted">No traits</span>}</div>
              <div class="tiny muted">{c.history.length} logged run{c.history.length === 1 ? '' : 's'}{c.lineage.length ? ` · carries ${c.lineage.join(' → ')}` : ''}</div>
            </Card>
          ))}
        </>
      )}

      <h2>Jumpships</h2>
      <Card onClick={() => go({ name: 'hangar' })}>
        <div class="row"><span>{state.jumpships.length} jumpship{state.jumpships.length === 1 ? '' : 's'} · {state.constructions.length} under construction</span><span class="btn sm primary">Hangar →</span></div>
      </Card>
    </div>
  );
}
