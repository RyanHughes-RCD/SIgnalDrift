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
  acceptPendingTrait, ascendCost, ascendRobot, buildMinutes, dismissPendingTrait, forgetTrait, reactivateCost, reactivateMinutes, repairMinutes, repairingUids, startAssemble, startReactivate, startRepair, traitProgress, withCoreCost,
} from '../../core/engineering';
import { allPerkIds, assemblable, droidOf, hpNow, rarityCfg, recalibrate, resolveDuplicate, resonanceFor, robotMaxHp, RARITIES } from '../../core/droids';
import { DoctrineLine, HpBar, PerkChip, PerkLine, RarityLabel, ResonanceChips, RollQuality } from '../components/DroidBits';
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

function PendingRoll({ data, r }: { data: GameData; r: Robot }) {
  if (!r.pendingRoll) return null;
  const cores = rarityCfg(data, droidOf(data, r).rarity).dupeCores;
  const sig = droidOf(data, r).signaturePerk;
  return (
    <Card alert>
      <div class="small event">Duplicate frame reactivated: compare rolls</div>
      <div class="tiny muted">Keep one set of bonus perks. The other becomes {cores} Recalibration Core{cores === 1 ? '' : 's'}.</div>
      <div class="row" style={{ alignItems: 'flex-start', marginTop: 6, gap: 8 }}>
        <div class="col" style={{ flex: 1 }}>
          <div class="tiny">Current</div>
          <div>{r.perks.map((p) => <PerkChip key={p} data={data} id={p} />)}</div>
          <ResonanceChips data={data} perkIds={[sig, ...r.perks]} />
          <button class="btn sm" style={{ marginTop: 6 }} onClick={() => store.act((s, d) => resolveDuplicate(d, s, r.uid, 'current'))}>Keep current</button>
        </div>
        <div class="col" style={{ flex: 1 }}>
          <div class="tiny">New roll</div>
          <div>{r.pendingRoll.map((p) => <PerkChip key={p} data={data} id={p} />)}</div>
          <ResonanceChips data={data} perkIds={[sig, ...r.pendingRoll]} />
          <button class="btn sm primary" style={{ marginTop: 6 }} onClick={() => store.act((s, d) => resolveDuplicate(d, s, r.uid, 'new'))}>Keep new</button>
        </div>
      </div>
    </Card>
  );
}

function Perks({ data, r, deployed }: { data: GameData; r: Robot; deployed: boolean }) {
  const droid = droidOf(data, r);
  const cost = rarityCfg(data, droid.rarity).recalibrateCost;
  const res = resonanceFor(data, allPerkIds(data, r));
  return (
    <>
      <h2>Perks</h2>
      <PerkLine data={data} id={droid.signaturePerk} sig />
      {r.perks.map((p, i) => (
        <PerkLine key={p} data={data} id={p}>
          <button class="btn sm" disabled={deployed || !canAfford(store.state, cost)} title="Reroll this perk; the others stay" onClick={() => store.act((s, d, t) => { const n = recalibrate(d, s, r.uid, i, `recal:${r.uid}:${t}:${i}`); store.notify(`Rolled ${d.droidPerks.get(n)?.name}.`); })}>Recalibrate</button>
        </PerkLine>
      ))}
      <div class="row tiny" style={{ marginTop: 6 }}><RollQuality data={data} robot={r} /><span class="muted">Recalibrate: <Cost data={data} cost={cost} /></span></div>
      {res.length > 0 && (
        <div class="tiny" style={{ marginTop: 6 }}>
          {res.map((x) => {
            const tiers = data.resonance.get(x.tag)!.tiers;
            return (
              <div key={x.tag} style={{ marginTop: 3 }}>
                <span style={{ color: x.color }}>{x.name} Resonance {x.tier ? 'I'.repeat(x.tier) : ''}</span>{' '}
                <span class="muted">{x.count} perks{x.next ? `, next tier at ${x.next}` : ', max tier'}.</span>{' '}
                {x.tier > 0 && <span class="good">{x.modifiers.map((m) => describeMod(data, m)).join(', ')}</span>}
                {x.tier === 0 && <span class="muted">At {tiers[0].at}: {tiers[0].modifiers.map((m) => describeMod(data, m)).join(', ')}</span>}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function RobotDetail({ data, r, deployed = false }: { data: GameData; r: Robot; deployed?: boolean }) {
  const max = data.balance.robots.maxTraits;
  const [replace, setReplace] = useState(r.traits[0] ?? '');
  const chassis = data.chassis.get(r.chassisId)!;
  const droid = droidOf(data, r);
  const unearned = [...data.traits.values()].filter((t) => t.enabled && !r.traits.includes(t.id) && !r.pendingTraits.includes(t.id));
  return (
    <div style={{ marginTop: 10 }}>
      <div class="row small">
        <input type="text" value={r.name} onChange={(e) => store.act((s) => renameRobot(s, r.uid, (e.target as HTMLInputElement).value))} />
        <span class="tiny muted">tap to rename</span>
      </div>
      <div class="tiny" style={{ marginTop: 6 }}>{droid.bio}</div>
      <div class="tiny muted" style={{ marginTop: 4 }}>
        Base power {chassis.basePower} · cargo {chassis.cargo} · max health {robotMaxHp(data, r)} · draws fire ×{chassis.aggro} · runs {r.counters.runs ?? 0}
      </div>
      <DoctrineLine data={data} robot={r} />
      <Perks data={data} r={r} deployed={deployed} />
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
              : `${j.frame ? 'Reactivating' : 'Assembling'} ${data.droids.get(j.droidId)?.name ?? 'a droid'}${j.core ? ` with ${j.core.robotName}'s Memory Core` : ''}`;
            return (
              <Card key={j.uid}>
                <div class="row small"><span>{label}</span><Timer until={j.endsAt} now={now} /></div>
                <Bar value={now - j.startedAt} max={j.endsAt - j.startedAt} />
              </Card>
            );
          })}
        </>
      )}

      <h2>Droids ({state.robots.length})</h2>
      {state.robots.map((r) => {
        const chassis = data.chassis.get(r.chassisId)!;
        const droid = droidOf(data, r);
        const hp = hpNow(data, r, now);
        const maxHp = robotMaxHp(data, r);
        const w = state.weapons.find((x) => x.uid === r.weaponUid);
        const wdef = w ? data.weapons.get(w.defId) : undefined;
        const cost = robotRepairCost(data, state, r.uid, now);
        const mins = repairMinutes(data, state, r, now);
        const isOpen = open === r.uid;
        const deployed = busy.has(r.uid) && !repairing.has(r.uid);
        const countdown = r.destroyAt !== undefined && !repairing.has(r.uid);
        return (
          <Card key={r.uid} alert={countdown || r.pendingTraits.length > 0 || !!r.pendingRoll} class={`droid-card r-${droid.rarity}`}>
            <div class="row" onClick={() => setOpen(isOpen ? null : r.uid)} style={{ cursor: 'pointer' }}>
              <span class="row gap">
                <Sprite kind="robot" color={chassis.color} accent={wdef ? data.elements.get(wdef.element)!.color : '#333'} size={48} art={droid.art ?? pickVariant(chassis.art, r.uid)} condition={r.condition} />
                <span class="col">
                  <span>{r.name}{r.rank > 0 && <span style={{ color: '#ffd34d' }}>{stars(r.rank)}</span>} <RarityLabel rarity={droid.rarity} /></span>
                  <span class="tiny muted">Lv{r.level} {chassis.name} · {chassis.role}</span>
                  <span>{allPerkIds(data, r).map((p, i) => <PerkChip key={p} data={data} id={p} sig={i === 0} />)}</span>
                  <ResonanceChips data={data} perkIds={allPerkIds(data, r)} />
                  <span>{r.traits.map((t) => <TraitChip key={t} data={data} id={t} />)}</span>
                </span>
              </span>
              <span class="tiny">
                {repairing.has(r.uid) ? <span class="warn">In repair</span> : deployed ? <span class="muted">Deployed</span> : hp <= 0 ? <span class="bad">critical</span> : hp < maxHp * data.balance.robots.lowHpBelow ? <span class="warn">damaged</span> : <span class="good">Ready</span>}
              </span>
            </div>
            {countdown && (
              <div class="small bad" style={{ marginTop: 6 }}>
                Critical. Destroyed in <Timer until={r.destroyAt} now={now} /> unless a repair starts.
              </div>
            )}
            <div class="row tiny" style={{ marginTop: 6 }}><span class="muted">Health</span><span>{Math.round(hp)}/{maxHp}{hp < maxHp && hp > 0 && !busy.has(r.uid) ? <span class="muted"> · regenerating</span> : ''}</span></div>
            <HpBar hp={hp} max={maxHp} />
            {r.pendingRoll && <div class="tiny event" style={{ marginTop: 4 }}>Duplicate frame: a new roll is waiting. Open to compare.</div>}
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
            {isOpen && <PendingRoll data={data} r={r} />}
            {isOpen && <RobotDetail data={data} r={r} deployed={busy.has(r.uid)} />}
          </Card>
        );
      })}

      {state.frames.length > 0 && <h2>Dormant frames ({state.frames.length})</h2>}
      {state.frames.map((f) => {
        const d = data.droids.get(f.droidId)!;
        const owned = state.robots.some((r) => r.droidId === d.id);
        const cost = reactivateCost(data, d.id, !owned && !!core);
        const ch = data.chassis.get(d.chassisId)!;
        return (
          <Card key={f.uid} class={`droid-card r-${d.rarity}`}>
            <div class="row">
              <span class="row gap">
                <Sprite kind="robot" color={ch.color} accent="#333" size={40} art={d.art ?? ch.art?.[0]} dim />
                <span class="col">
                  <span>{d.name} <RarityLabel rarity={d.rarity} /></span>
                  <span class="tiny muted">{ch.name} · {rarityCfg(data, d.rarity).bonusPerks} bonus perk{rarityCfg(data, d.rarity).bonusPerks === 1 ? '' : 's'} · signature: {data.droidPerks.get(d.signaturePerk)?.name}</span>
                  <span class={`tiny ${owned ? 'event' : 'good'}`}>{owned ? 'Already on your roster: rolls a second set of perks to compare.' : 'New droid.'}</span>
                </span>
              </span>
              <button class="btn sm primary" disabled={!hasBay || slotsFree <= 0 || !canAfford(state, cost)} onClick={() => {
                if (store.act((s, dd, t) => startReactivate(dd, s, f.uid, t, owned ? undefined : coreUid || undefined, owned ? undefined : coreTrait || undefined))) { if (!owned) { setCoreUid(''); setCoreTrait(''); } }
              }}>Reactivate</button>
            </div>
            <div class="row" style={{ marginTop: 6 }}><Cost data={data} cost={cost} /><span class="tiny muted">{formatDuration(reactivateMinutes(data, state, d.id) * MINUTE)}</span></div>
          </Card>
        );
      })}

      <h2>Assemble a droid</h2>
      {state.memoryCores.length > 0 && (
        <Card>
          <div class="small row gap" style={{ justifyContent: 'flex-start' }}>{data.balance.robots.memoryCoreArt && <img class="sprite pixel" src={artUrl(data.balance.robots.memoryCoreArt)} width={24} height={24} alt="" draggable={false} />}Install a Memory Core (optional)</div>
          <div class="row wrap gap" style={{ marginTop: 6 }}>
            <select value={coreUid} onChange={(e) => { setCoreUid((e.target as HTMLSelectElement).value); setCoreTrait(''); }}>
              <option value="">No core</option>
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
              The next droid you assemble or reactivate (new droids only) keeps {core.robotName}'s {core.history.length} logged run{core.history.length === 1 ? '' : 's'} and one trait. Install cost adds <Cost data={data} cost={data.balance.robots.memoryCoreInstallCost} />.
            </div>
          )}
        </Card>
      )}
      {(() => {
        const pool = assemblable(data, state);
        const cost = withCoreCost(data, data.balance.droids.assembleCost, !!core);
        return (
          <Card>
            <div class="row">
              <span class="col">
                <span>Random Common droid</span>
                <span class="tiny muted">{pool.length ? `One of ${pool.length} Commons not on your roster yet. Rare and better droids only come from dormant frames found on deep runs.` : 'Every Common is on your roster. Find frames on deep runs.'}</span>
              </span>
              <button class="btn sm primary" disabled={!hasBay || slotsFree <= 0 || !pool.length || !canAfford(state, cost)} onClick={() => {
                if (store.act((s, d, t) => startAssemble(d, s, t, coreUid || undefined, coreTrait || undefined))) { setCoreUid(''); setCoreTrait(''); }
              }}>Assemble</button>
            </div>
            <div class="row" style={{ marginTop: 6 }}><Cost data={data} cost={cost} /><span class="tiny muted">{formatDuration(buildMinutes(data, state) * MINUTE)}</span></div>
          </Card>
        );
      })()}

      <details class="small" style={{ marginTop: 10 }}>
        <summary>Droid roster ({new Set(state.robots.map((r) => r.droidId)).size}/{data.droids.size} found)</summary>
        {RARITIES.map((rar) => (
          <div key={rar} style={{ marginTop: 6 }}>
            <RarityLabel rarity={rar} />
            {[...data.droids.values()].filter((d) => d.rarity === rar).map((d) => {
              const have = state.robots.some((r) => r.droidId === d.id);
              return (
                <div key={d.id} class={`tiny row gap ${have ? '' : 'muted'}`} style={{ marginTop: 3, justifyContent: 'flex-start' }}>
                  <Sprite kind="robot" color={data.chassis.get(d.chassisId)?.color ?? '#888'} accent="#333" size={24} art={d.art} dim={!have} />
                  <span>{have ? '●' : '○'} {d.name} · {data.chassis.get(d.chassisId)?.name} · {data.droidPerks.get(d.signaturePerk)?.name} · {d.doctrine.families.join('/')} · {d.doctrine.expeditionTypes.map((t) => data.expeditionTypes.get(t)?.name).join('/')}</span>
                </div>
              );
            })}
          </div>
        ))}
      </details>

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
