import { useGame } from '../hooks';
import { go } from '../router';
import { Starfield } from '../../render/Starfield';
import { Bar, Card, FactionName, Timer, clockTime } from '../components/bits';
import { describeHold } from '../../core/loot';
import type { Expedition } from '../../state/types';
import type { GameData } from '../../data';

export function statusLine(exp: Expedition, data: GameData, now: number) {
  const max = data.balance.expedition.maxPhases;
  switch (exp.status) {
    case 'inPhase': return <span>Phase {exp.phase}/{max} · <Timer until={exp.phaseEndsAt} now={now} /></span>;
    case 'awaitingComms': return <span class="event">Comms window open · auto-extract in <Timer until={exp.commsDeadline} now={now} /></span>;
    case 'returning': return <span>{exp.extractReason === 'forced' ? <span class="bad">Forced extraction</span> : 'Returning'} · home in <Timer until={exp.returnAt} now={now} /></span>;
    default: return <span class="muted">Complete</span>;
  }
}

export function Home() {
  const { state, data, now } = useGame();
  const active = state.expeditions;
  const firstLoc = active[0] ? data.locations.get(active[0].locationId) : undefined;
  return (
    <div>
      <Starfield planetColor={firstLoc?.planet.color} planetArt={firstLoc?.art} planetSize={firstLoc?.planet.size} reduceMotion={state.settings.reduceMotion} />
      <h2>Expeditions</h2>
      {active.length === 0 && (
        <Card onClick={() => go({ name: 'bridge' })}>
          <div class="row"><span>No squads deployed.</span><span class="btn sm primary">Bridge →</span></div>
        </Card>
      )}
      {active.map((e) => {
        const loc = data.locations.get(e.locationId)!;
        const ship = state.jumpships.find((j) => j.uid === e.jumpshipUid);
        return (
          <Card key={e.id} alert={e.status === 'awaitingComms'} onClick={() => go({ name: 'expedition', id: e.id })}>
            <div class="row"><strong>{loc.name}</strong><FactionName data={data} id={e.factionId} /></div>
            <div class="small muted">{ship?.name} · {e.robotUids.length} robot{e.robotUids.length > 1 ? 's' : ''}</div>
            <div class="small" style={{ margin: '6px 0' }}>{statusLine(e, data, now)}</div>
            <div class="row tiny muted"><span>Threat {Math.round(e.threat)}</span></div>
            <Bar value={e.threat} max={data.balance.expedition.threatMax} kind="threat" />
          </Card>
        );
      })}
      {state.reports.length > 0 && <h2>Recent returns</h2>}
      {state.reports.slice(0, 5).map((e) => (
        <Card key={e.id} onClick={() => go({ name: 'expedition', id: e.id })}>
          <div class="row">
            <span>{data.locations.get(e.locationId)?.name} · <FactionName data={data} id={e.factionId} /></span>
            <span class="tiny muted">{e.completedAt ? clockTime(e.completedAt) : ''}</span>
          </div>
          <div class="tiny muted">
            Phase {e.phase} · {e.extractReason === 'forced' ? <span class="bad">forced extraction</span> : e.extractReason === 'timeout' ? 'auto-extracted' : 'extracted'} · {describeHold(data, e.hold)}
          </div>
        </Card>
      ))}
    </div>
  );
}
