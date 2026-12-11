import { useMemo, useRef } from 'preact/hooks';
import { artUrl } from '../components/Sprite';
import { useGame } from '../hooks';
import { go } from '../router';
import { store } from '../../state/store';
import { Bar, Card, FactionName, Timer, clockTime } from '../components/bits';
import { canDivert, cargoFor, chooseComms, deepHaulFor, expStats, isRough, nextEncounterAt } from '../../core/expedition';
import { holdLoad, describeHoldMasked, findChips } from '../../core/loot';
import { depthLootMult } from '../../core/squad';
import { forecastExpedition } from '../../core/forecast';
import { droidOf } from '../../core/droids';
import { AmmoBar, FitPips, HpBar, RarityLabel } from '../components/DroidBits';
import { statusLine } from './Home';

export function ExpeditionScreen({ id }: { id: string }) {
  const { state, data, now } = useGame();
  const exp = state.expeditions.find((e) => e.id === id) ?? state.reports.find((e) => e.id === id);
  // Lines that existed when the screen opened don't animate; new ones slide in.
  const seenLog = useRef(exp?.log.length ?? 0);
  if (!exp) {
    return (
      <div>
        <p>Expedition not found.</p>
        <button class="btn" onClick={() => go({ name: 'home' })}>Back</button>
      </div>
    );
  }
  const loc = data.locations.get(exp.locationId)!;
  const ship = state.jumpships.find((j) => j.uid === exp.jumpshipUid);
  const max = data.balance.expedition.maxPhases;
  const stats = expStats(data, state, exp);
  const cargo = cargoFor(data, exp, stats);
  const type = data.expeditionTypes.get(loc.type);
  // The wager: simulate the next phase from exactly where the squad stands.
  const commsKey = exp.status === 'awaitingComms' ? `${exp.phase}:${exp.divertsThisWindow}:${exp.log.length}` : '';
  const forecast = useMemo(() => (exp.status === 'awaitingComms' && exp.phase < data.balance.expedition.maxPhases ? forecastExpedition(data, state, exp, 1)[0] : undefined), [commsKey]);
  const haulNow = deepHaulFor(data, exp.factionId, exp.phase);
  const haulNext = deepHaulFor(data, exp.factionId, exp.phase + 1);
  const forcedAt = data.balance.expedition.threatMax + stats.threatTolerance;
  const phaseMs = loc.phaseMinutes * 60_000 * stats.phaseTimeMult;
  const phaseProgress = exp.status === 'inPhase' && exp.phaseEndsAt ? 1 - (exp.phaseEndsAt - now) / phaseMs : exp.status === 'inPhase' ? 0 : 1;
  // Rarer finds stay "?" until the squad is home.
  const revealed = exp.status === 'complete';
  const nextEnc = nextEncounterAt(exp);
  const act = (c: 'push' | 'divert' | 'extract') => store.act((s, d, t) => chooseComms(d, s, exp.id, c, t));

  return (
    <div>
      <button class="btn sm" onClick={() => go({ name: 'home' })}>← Ship</button>
      <h1 style={{ marginTop: 10 }}>{loc.name} · <FactionName data={data} id={exp.factionId} /></h1>
      <div class="small muted">
        {ship?.name}{type && <> · <span style={{ color: type.color }}>{type.name}</span></>} · won {exp.wins} · lost {exp.fails}
      </div>

      <Card class="" >
        <div class="small" style={{ marginBottom: 6 }}>{statusLine(exp, data, now)}</div>
        <div class="row tiny muted">
          <span>Phase {exp.phase} of {max}</span>
          {exp.status === 'inPhase' && exp.encountersInPhase !== undefined && (
            <span>Encounter {(exp.encounter ?? 0) + 1} of {exp.encountersInPhase}{nextEnc !== undefined && <> · next in <Timer until={nextEnc} now={now} /></>}</span>
          )}
        </div>
        <Bar value={(exp.phase - 1 + Math.max(0, Math.min(1, phaseProgress))) } max={max} />
        <div class="row tiny" style={{ marginTop: 10 }}>
          <span>Threat <strong class={exp.threat >= forcedAt * 0.75 ? 'bad' : ''}>{Math.round(exp.threat)}</strong> / {forcedAt}</span>
          {exp.adapted && <span class="bad">Concord adapted</span>}
        </div>
        <Bar value={exp.threat} max={Math.max(forcedAt, exp.threat)} kind={exp.threat >= forcedAt * 0.7 ? 'threat hot' : 'threat'} />
      </Card>

      <h2>Squad</h2>
      <Card>
        {stats.robots.map((p) => {
          const r = state.robots.find((x) => x.uid === p.uid);
          const ammo = exp.ammo[p.uid] ?? p.ammoCap;
          return (
            <div key={p.uid} style={{ marginBottom: 8 }}>
              <div class="row tiny">
                <span>{r?.name ?? 'lost unit'} {r && <RarityLabel rarity={droidOf(data, r).rarity} />} <FitPips fit={p.fit} /></span>
                <span>{p.downed ? <span class="bad">DOWN</span> : <>{Math.round(p.hp)}/{p.maxHp} hp{p.family ? <> · ammo {Math.round(ammo)}{p.dry ? <span class="bad"> dry</span> : ''}</> : ' · unarmed'}</>}</span>
              </div>
              <HpBar hp={p.downed ? 0 : p.hp} max={p.maxHp} thin />
              {p.family && <div style={{ marginTop: 2 }}><AmmoBar ammo={ammo} max={p.ammoCap} thin /></div>}
            </div>
          );
        })}
        {exp.crates > 0 && <div class="tiny muted">{exp.crates} spare ammo crate{exp.crates > 1 ? 's' : ''} aboard.</div>}
      </Card>

      {exp.status === 'awaitingComms' && (
        <Card alert class="wager">
          <div class="row"><strong class="event">Comms window: push or return?</strong><span class="tiny muted">auto-extract in <Timer until={exp.commsDeadline} now={now} /></span></div>
          <div class="small" style={{ marginTop: 6 }}>
            <strong>Extract now:</strong> bring home {describeHoldMasked(data, exp.hold, false)}
            {haulNow.credits > 0 && <> + Deep Haul {haulNow.credits} credits{haulNow.caches ? `, ${haulNow.caches} cache${haulNow.caches > 1 ? 's' : ''}` : ''}{haulNow.frameChance ? `, ${Math.round(haulNow.frameChance * 100)}% frame chance` : ''}</>}.
            {data.balance.expedition.exfil.enabled && <span class="muted"> One exfil fight on the way out.</span>}
          </div>
          {forecast && (
            <div class="small" style={{ marginTop: 8 }}>
              <strong>Push to phase {forecast.phase}:</strong>{' '}
              ~{Math.round(forecast.success * 100)}% per encounter · expect {forecast.avgFails.toFixed(1)} lost fights ·{' '}
              <span class={forecast.wipePct >= 0.2 ? 'bad' : forecast.wipePct >= 0.05 ? 'warn' : 'good'}>wipe risk {Math.round(forecast.wipePct * 100)}%</span>
              {forecast.forcedPct >= 0.01 && <> · <span class={forecast.forcedPct >= 0.2 ? 'bad' : 'warn'}>forced out {Math.round(forecast.forcedPct * 100)}%</span></>}
              <div class="tiny" style={{ marginTop: 4 }}>
                {forecast.droids.map((d) => (
                  <div key={d.uid}>
                    {d.name}: ends ~{Math.round(d.hpFrac * 100)}% health{d.downPct >= 0.05 ? <span class={d.downPct >= 0.4 ? 'bad' : 'warn'}> · {Math.round(d.downPct * 100)}% chance down</span> : ''}{d.dryPct >= 0.1 ? <span class="warn"> · {Math.round(d.dryPct * 100)}% runs dry</span> : ''}
                  </div>
                ))}
              </div>
              <div class="tiny good" style={{ marginTop: 4 }}>
                Rewards: loot ×{depthLootMult(data, exp.phase).toFixed(2)} → ×{forecast.lootMult.toFixed(2)}{haulNext.credits > haulNow.credits ? ` · Deep Haul ${haulNow.credits || 0} → ${haulNext.credits} credits` : ''}{haulNext.caches > haulNow.caches ? `, ${haulNext.caches} cache${haulNext.caches > 1 ? 's' : ''}` : ''}{haulNext.frameChance > haulNow.frameChance ? `, ${Math.round(haulNext.frameChance * 100)}% frame` : ''}
              </div>
              <div class="tiny muted">A wipe loses {Math.round(data.balance.expedition.wipe.holdLossPct * 100)}% of the hold and the Deep Haul. Forced extraction loses {Math.round(data.balance.expedition.forcedExtraction.holdLossPct * 100)}%.</div>
            </div>
          )}
          <div class="btn-row" style={{ marginTop: 8 }}>
            <button class="btn primary" disabled={exp.phase >= max} onClick={() => act('push')}>Push to phase {exp.phase + 1}</button>
            <button class="btn event" disabled={!canDivert(data, exp, state)} onClick={() => act('divert')}>Divert</button>
            <button class="btn" onClick={() => act('extract')}>Extract</button>
          </div>
        </Card>
      )}

      <h2>Hold ({holdLoad(data, exp.hold)}/{cargo})</h2>
      <Card>
        <div class="small">{describeHoldMasked(data, exp.hold, revealed)}</div>
        {!revealed && <div class="tiny muted" style={{ marginTop: 4 }}>Rarer finds show as ? until the squad is home.</div>}
        {exp.lostOnForced && <div class="tiny bad" style={{ marginTop: 6 }}>Lost {exp.extractReason === 'wiped' ? 'when the squad went down' : 'in forced extraction'}: {describeHoldMasked(data, exp.lostOnForced, revealed)}</div>}
        {exp.deepHaul && <div class="tiny good" style={{ marginTop: 6 }}>Deep Haul bonus: {describeHoldMasked(data, { items: exp.deepHaul, weapons: [], blueprints: [], signals: [] }, true)}</div>}
        {isRough(exp) && exp.status !== 'complete' && <div class="tiny bad" style={{ marginTop: 6 }}>No Deep Haul bonus after a {exp.extractReason === 'wiped' ? 'wipe' : 'forced extraction'}.</div>}
      </Card>

      <h2>Log</h2>
      <div class="card log">
        {exp.log.map((l, idx) => ({ l, idx })).reverse().map(({ l, idx }) => (
          <div key={idx} class={`${l.tone ?? ''} ${idx >= seenLog.current ? 'fresh' : ''}`}>
            <span class="t">{clockTime(l.at)}</span>
            {l.art && <img class="sprite pixel log-art" src={artUrl(l.art)} width={32} height={32} alt="" draggable={false} />}
            {l.text}
            {l.finds && (
              <span class="finds">
                {findChips(data, l.finds, revealed).map((c, i) =>
                  c.hidden ? (
                    <span key={i} class="find hidden" title="Revealed when the squad gets home">?</span>
                  ) : (
                    <span key={i} class={`find ${revealed && findChips(data, l.finds!, false)[i].hidden ? 'revealed' : ''}`}>{c.label}</span>
                  ),
                )}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
