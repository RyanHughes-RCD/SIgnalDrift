import { WeaponIcon } from '../components/WeaponIcon';
import type { WeaponDef } from '../../data/schemas';
// Exotic Signals: decode in the Signal Decoder, then follow each breadcrumb step. Also exports the compact tracker.
import { useGame } from '../hooks';
import { store } from '../../state/store';
import { Card, FactionName, RarityTag, Timer } from '../components/bits';
import { go } from '../router';
import { artUrl } from '../components/Sprite';
import { chainFor, currentStep, describeStep, signalDecodeHours, startSignalDecode, stepForecast } from '../../core/signals';
import { decoderBusy } from '../../core/hangar';
import { formatDuration, HOUR } from '../../core/clock';
import type { GameData } from '../../data';
import type { ExoticSignal, SaveState } from '../../state/types';

function SignalIcon({ data, size }: { data: GameData; size: number }) {
  const a = data.balance.signals.art;
  return a ? <img class="sprite pixel" src={artUrl(a)} width={size} height={size} alt="" draggable={false} /> : null;
}

/** The reward weapon, dark until the chain is done and filling in as fragments come back. Its particle effect grows with it. */
function RewardSilhouette({ data, def, step, total }: { data: GameData; def?: WeaponDef; step: number; total: number }) {
  if (!def) return null;
  const p = step / total;
  if (!def.art) return <WeaponIcon data={data} def={def} size={48} intensity={p} silhouette />;
  return (
    <WeaponIcon data={data} def={def} size={48} intensity={p}>
      <span class="reward-sil" style={{ width: '48px', height: '48px' }}>
        <img class="sprite pixel" src={artUrl(def.art)} width={48} height={48} alt="" draggable={false} style={{ filter: 'brightness(0) drop-shadow(0 0 2px var(--exotic))' }} />
        <img class="sprite pixel" src={artUrl(def.art)} width={48} height={48} alt="" draggable={false} style={{ clipPath: `inset(${(1 - p) * 100}% 0 0 0)` }} />
      </span>
    </WeaponIcon>
  );
}

function Availability({ data, state, sig, now }: { data: GameData; state: SaveState; sig: ExoticSignal; now: number }) {
  const st = currentStep(data, sig);
  if (!st) return null;
  const days = stepForecast(data, state, st, now);
  const today = days.find((d) => d.day === 0);
  if (today) {
    return (
      <div class="small good" style={{ marginTop: 6 }}>
        Possible today at {today.locations.map((l) => data.locations.get(l)!.name).join(', ')}.{' '}
        <button class="btn sm primary" onClick={() => go({ name: 'squad', locationId: today.locations[0] })}>Launch →</button>
      </div>
    );
  }
  if (days.length) return <div class="small warn" style={{ marginTop: 6 }}>Not today. Next chance in {days[0].day} day{days[0].day === 1 ? '' : 's'} ({days[0].locations.map((l) => data.locations.get(l)!.name).join(', ')}).</div>;
  const need = st.faction === 'any' ? 'the right conditions' : data.factions.get(st.faction)!.name;
  return <div class="small warn" style={{ marginTop: 6 }}>Not in today's rotation. Waiting on {need}{st.location !== 'any' ? ` at ${data.locations.get(st.location)!.name}` : ''}. Upgrade the Bridge to see further ahead.</div>;
}

/** Compact tracker for Home and Bridge. Renders nothing if there are no signals. */
export function QuestTracker({ compact = false }: { compact?: boolean }) {
  const { state, data, now } = useGame();
  if (!state.signals.length) return null;
  return (
    <Card onClick={() => go({ name: 'signals' })} class="signal-card">
      <div class="row small"><span class="row gap" style={{ color: 'var(--exotic)', justifyContent: 'flex-start' }}><SignalIcon data={data} size={24} />Exotic Signals ({state.signals.length})</span><span class="tiny muted">tracker →</span></div>
      {state.signals.map((sig) => {
        const chain = chainFor(data, sig.weaponDefId);
        const st = currentStep(data, sig);
        const ready = st && stepForecast(data, state, st, now).some((d) => d.day === 0);
        return (
          <div key={sig.uid} class="tiny" style={{ marginTop: 4 }}>
            {sig.status === 'encrypted' && <span class="warn">{chain.name}: encrypted, decode it.</span>}
            {sig.status === 'decoding' && <span class="muted">{chain.name}: decoding, <Timer until={sig.decodeEndsAt} now={now} /></span>}
            {st && (
              <span>
                <span class={ready ? 'good' : 'muted'}>{ready ? '● ' : '○ '}</span>
                {chain.name} {sig.step + 1}/{chain.steps.length}{compact ? '' : `: ${describeStep(data, st)}`}
              </span>
            )}
          </div>
        );
      })}
    </Card>
  );
}

export function Signals() {
  const { state, data, now } = useGame();
  const hours = signalDecodeHours(data, state);
  const busy = decoderBusy(state);
  return (
    <div>
      <h1>Exotic Signals</h1>
      <p class="tiny muted">
        Exotic pulls and some deep runs give a signal instead of the weapon. Decode it in the Signal Decoder, then follow its steps. Each step is a run you must finish. The weapon unlocks after the last one.
      </p>
      {state.signals.length === 0 && <Card><div class="small muted">No signals yet. Pull an exotic, or push deep (Phase 3+) and hope the static answers.</div></Card>}
      {state.signals.map((sig) => {
        const chain = chainFor(data, sig.weaponDefId);
        const w = data.weapons.get(sig.weaponDefId);
        return (
          <Card key={sig.uid} class="signal-card">
            <div class="row">
              <span class="row gap" style={{ color: 'var(--exotic)', justifyContent: 'flex-start' }}>
                {sig.status === 'active' ? <RewardSilhouette data={data} def={w} step={sig.step} total={chain.steps.length} /> : <SignalIcon data={data} size={48} />}
                {chain.name}
              </span>
              <RarityTag rarity="exotic" />
            </div>
            <div class="tiny muted" style={{ marginTop: 4 }}><i>{chain.intro}</i></div>
            {sig.status === 'encrypted' && (
              <div class="row" style={{ marginTop: 8 }}>
                <span class="tiny">{hours === null ? <span class="warn">Needs a Signal Decoder room.</span> : `Decodes in ${formatDuration(hours * HOUR)}.`}</span>
                <button class="btn sm primary" disabled={hours === null || busy} onClick={() => store.act((s, d, t) => startSignalDecode(d, s, sig.uid, t))}>{busy ? 'Decoder busy' : 'Decode'}</button>
              </div>
            )}
            {sig.status === 'decoding' && <div class="small" style={{ marginTop: 8 }}>Decoding… <Timer until={sig.decodeEndsAt} now={now} /></div>}
            {sig.status === 'active' && (
              <>
                <ol class="steps">
                  {chain.steps.map((st, i) => (
                    <li key={i} class={i < sig.step ? 'done' : i === sig.step ? 'current' : 'locked'}>
                      {i < sig.step && <><span class="good">✓ </span><span class="tiny">{st.fragment}</span></>}
                      {i === sig.step && (
                        <>
                          <span class="small">{describeStep(data, st)}</span>
                          {st.faction !== 'any' && <span class="tiny"> <FactionName data={data} id={st.faction} /></span>}
                          <Availability data={data} state={state} sig={sig} now={now} />
                        </>
                      )}
                      {i > sig.step && <span class="tiny muted">??? Encrypted fragment</span>}
                    </li>
                  ))}
                </ol>
                <div class="tiny muted">Reward: {w?.name ?? 'an exotic weapon'}{sig.step === 0 ? '' : ` (${sig.step}/${chain.steps.length} fragments)`}</div>
              </>
            )}
          </Card>
        );
      })}
      <h2>{data.balance.signals.archiveArt && <img class="sprite pixel" src={artUrl(data.balance.signals.archiveArt)} width={24} height={24} alt="" draggable={false} style={{ verticalAlign: 'middle', marginRight: 6 }} />}Choir Archive ({state.lore.length}/{data.lore.size})</h2>
      {state.lore.length === 0 && <Card><div class="small muted">Nothing yet. The Choir sometimes sings into your comms during runs against them.</div></Card>}
      {state.lore.map((id) => {
        const l = data.lore.get(id);
        return l ? (
          <Card key={id}>
            <strong class="small" style={{ color: 'var(--exotic)' }}>{l.title}</strong>
            <div class="tiny" style={{ marginTop: 4 }}><i>{l.text}</i></div>
          </Card>
        ) : null;
      })}
    </div>
  );
}
