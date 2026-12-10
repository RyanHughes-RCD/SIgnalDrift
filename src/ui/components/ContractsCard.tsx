// Today's contracts and the weekly reward track, shown on the Bridge.
import { useGame } from '../hooks';
import { store } from '../../state/store';
import { Bar, Card, Cost } from './bits';
import { claimTrackStep, resolveReward, todaysContracts, weeklyTrack } from '../../core/contracts';
import { dayKeyFor } from '../../core/rotation';

export function ContractsCard() {
  const { state, data, now } = useGame();
  const list = todaysContracts(data, state, now);
  const week = weeklyTrack(data, state, now);
  const dayKey = dayKeyFor(now, data.balance.rotation.resetHourLocal);
  const max = week.steps[week.steps.length - 1].points;
  const next = week.steps.find((s) => !s.reached);
  return (
    <Card>
      <div class="row"><strong>Contracts</strong><span class="tiny muted">{list.filter((c) => c.done).length}/{list.length} today</span></div>
      {list.map((c) => (
        <div key={c.id} class="small" style={{ marginTop: 6, opacity: c.done ? 0.55 : 1 }}>
          <div class="row">
            <span>{c.done ? '✓ ' : '○ '}{c.text}</span>
            <span class="tiny warn" style={{ whiteSpace: 'nowrap', marginLeft: 6 }}>{c.template.points} pts</span>
          </div>
          <Cost data={data} cost={resolveReward(data, state, c.template.reward, dayKey, c.faction)} />
        </div>
      ))}
      <div class="row tiny" style={{ marginTop: 10 }}>
        <span>Weekly track · {week.points} pts</span>
        <span class="muted">{next ? `next at ${next.points}` : 'complete'}</span>
      </div>
      <Bar value={week.points} max={max} />
      {week.steps.filter((s) => s.reached && !s.claimed).map((s) => (
        <div class="row tiny" key={s.index} style={{ marginTop: 6 }}>
          <span class="good">{s.points} pts reached: <Cost data={data} cost={resolveReward(data, state, s.reward, dayKey)} /></span>
          <button class="btn sm primary" onClick={() => store.act((st, d, t) => { claimTrackStep(d, st, s.index, t); })}>Claim</button>
        </div>
      ))}
    </Card>
  );
}
