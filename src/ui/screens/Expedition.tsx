import { useRef } from 'preact/hooks';
import { artUrl } from '../components/Sprite';
import { useGame } from '../hooks';
import { go } from '../router';
import { store } from '../../state/store';
import { Bar, Card, FactionName, Timer, clockTime } from '../components/bits';
import { canDivert, chooseComms } from '../../core/expedition';
import { holdLoad, describeHold } from '../../core/loot';
import { squadStats } from '../../core/squad';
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
  const stats = squadStats(data, state, exp.jumpshipUid, exp.robotUids, exp.factionId);
  const forcedAt = data.balance.expedition.threatMax + stats.threatTolerance;
  const phaseMs = loc.phaseMinutes * 60_000 * stats.phaseTimeMult;
  const phaseProgress = exp.status === 'inPhase' && exp.phaseEndsAt ? 1 - (exp.phaseEndsAt - now) / phaseMs : exp.status === 'inPhase' ? 0 : 1;
  const act = (c: 'push' | 'divert' | 'extract') => store.act((s, d, t) => chooseComms(d, s, exp.id, c, t));

  return (
    <div>
      <button class="btn sm" onClick={() => go({ name: 'home' })}>← Ship</button>
      <h1 style={{ marginTop: 10 }}>{loc.name} · <FactionName data={data} id={exp.factionId} /></h1>
      <div class="small muted">
        {ship?.name} · {exp.robotUids.map((u) => state.robots.find((r) => r.uid === u)?.name ?? 'lost unit').join(', ')}
      </div>

      <Card class="" >
        <div class="small" style={{ marginBottom: 6 }}>{statusLine(exp, data, now)}</div>
        <div class="tiny muted">Phase {exp.phase} of {max}</div>
        <Bar value={(exp.phase - 1 + Math.max(0, Math.min(1, phaseProgress))) } max={max} />
        <div class="row tiny" style={{ marginTop: 10 }}>
          <span>Threat <strong class={exp.threat >= forcedAt * 0.75 ? 'bad' : ''}>{Math.round(exp.threat)}</strong> / {forcedAt}</span>
          {exp.adapted && <span class="bad">Concord adapted</span>}
        </div>
        <Bar value={exp.threat} max={Math.max(forcedAt, exp.threat)} kind={exp.threat >= forcedAt * 0.7 ? 'threat hot' : 'threat'} />
      </Card>

      {exp.status === 'awaitingComms' && (
        <Card alert>
          <div class="row"><strong class="event">Comms window</strong><span class="tiny muted">auto-extract in <Timer until={exp.commsDeadline} now={now} /></span></div>
          <p class="small muted">Push deeper for better loot and more Threat, divert for a side event, or bring the hold home.</p>
          <div class="btn-row">
            <button class="btn primary" disabled={exp.phase >= max} onClick={() => act('push')}>Push to phase {exp.phase + 1}</button>
            <button class="btn event" disabled={!canDivert(data, exp, state)} onClick={() => act('divert')}>Divert</button>
            <button class="btn" onClick={() => act('extract')}>Extract</button>
          </div>
        </Card>
      )}

      <h2>Hold ({holdLoad(data, exp.hold)}/{stats.cargo})</h2>
      <Card>
        <div class="small">{describeHold(data, exp.hold)}</div>
        {exp.lostOnForced && <div class="tiny bad" style={{ marginTop: 6 }}>Lost in forced extraction: {describeHold(data, exp.lostOnForced)}</div>}
      </Card>

      <h2>Log</h2>
      <div class="card log">
        {exp.log.map((l, idx) => ({ l, idx })).reverse().map(({ l, idx }) => (
          <div key={idx} class={`${l.tone ?? ''} ${idx >= seenLog.current ? 'fresh' : ''}`}>
            <span class="t">{clockTime(l.at)}</span>
            {l.art && <img class="sprite pixel log-art" src={artUrl(l.art)} width={32} height={32} alt="" draggable={false} />}
            {l.text}
          </div>
        ))}
      </div>
    </div>
  );
}
