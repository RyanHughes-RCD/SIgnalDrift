import { useGame } from '../hooks';
import { go } from '../router';
import { Card, ElementTag, FactionName } from '../components/bits';
import { artUrl } from '../components/Sprite';
import { todaysRotation } from '../../core/expedition';
import { nextResetAt } from '../../core/rotation';
import { formatDuration } from '../../core/clock';

export function Bridge() {
  const { state, data, now } = useGame();
  const { dayKey, rotation } = todaysRotation(data, state, now);
  const reset = nextResetAt(now, data.balance.rotation.resetHourLocal);
  const overridden = state.rotation.overrides[dayKey];
  return (
    <div>
      <h1>Bridge</h1>
      <p class="small muted">
        Today's rotation ({dayKey}). Reroll in {formatDuration(reset - now)}.
        {overridden && <span class="warn"> Dev override active.</span>}
      </p>
      {[...data.locations.values()].map((loc) => {
        const fid = rotation[loc.id];
        const f = data.factions.get(fid)!;
        const weak = Object.entries(f.elementMultipliers).filter(([, m]) => m > 1);
        const res = Object.entries(f.elementMultipliers).filter(([, m]) => m < 1);
        return (
          <Card key={loc.id}>
            <div class="row">
              <span class="row gap">
                {loc.art && <img class="sprite" src={artUrl(loc.art)} width={32} height={32} alt="" />}
                <strong>{loc.name}</strong>
              </span>
              <FactionName data={data} id={fid} />
            </div>
            <div class="tiny muted" style={{ margin: '4px 0 8px' }}>{f.theme}</div>
            <div class="row small wrap">
              <span>Weak: {weak.map(([el, m]) => <span key={el}><ElementTag data={data} id={el} /> ×{m} </span>)}</span>
              <span>Resists: {res.map(([el, m]) => <span key={el}><ElementTag data={data} id={el} /> ×{m} </span>)}</span>
            </div>
            <div class="row" style={{ marginTop: 10 }}>
              <span class="tiny muted">Difficulty {loc.phaseDifficulty.join(' / ')} · {loc.phaseMinutes} min phases</span>
              <button class="btn sm primary" onClick={() => go({ name: 'squad', locationId: loc.id })}>Launch</button>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
