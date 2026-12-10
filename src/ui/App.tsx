import { useEffect, useState } from 'preact/hooks';
import { useGame } from './hooks';
import { route, go, onRoute, type Route } from './router';
import { store } from '../state/store';
import { formatDuration } from '../core/clock';
import { Home } from './screens/Home';
import { Bridge } from './screens/Bridge';
import { SquadBuilder } from './screens/SquadBuilder';
import { ExpeditionScreen } from './screens/Expedition';
import { Crew } from './screens/Crew';
import { Inventory } from './screens/Inventory';
import { Settings } from './screens/Settings';
import { Decryption } from './screens/Decryption';
import { Hangar } from './screens/Hangar';
import { Signals } from './screens/Signals';
import { Logbook } from './screens/Logbook';
import { Trophies } from './screens/Trophies';
import { dayKeyFor } from '../core/rotation';
import { advanceTutorial, currentTutorialStep } from '../core/tutorial';

const TOP_MATERIALS = ['credits', 'scrap', 'cache_brood', 'cache_concord'];

export function App() {
  const { state, data, now } = useGame();
  const [r, setR] = useState<Route>(route());
  useEffect(() => {
    const unsub = onRoute(() => setR(route()));
    return () => {
      unsub();
    };
  }, []);

  useEffect(() => {
    document.body.classList.toggle('reduce-motion', state.settings.reduceMotion);
  }, [state.settings.reduceMotion]);

  // First-run guidance: tick off steps as their conditions are met.
  useEffect(() => {
    const probe = { ...state, tutorial: { done: [...state.tutorial.done], off: state.tutorial.off } };
    if (advanceTutorial(data, probe, r.name)) store.act((s, d) => { advanceTutorial(d, s, r.name); });
  }, [state, r.name]);
  const step = currentTutorialStep(data, state);
  const stepNo = step ? data.tutorial.indexOf(step) + 1 : 0;

  const comms = state.expeditions.filter((e) => e.status === 'awaitingComms').length;
  const toast = store.toast && Date.now() - store.toast.at < 3500 ? store.toast : null;

  let screen;
  switch (r.name) {
    case 'home': screen = <Home />; break;
    case 'bridge': screen = <Bridge />; break;
    case 'squad': screen = <SquadBuilder locationId={r.locationId} again={r.again} />; break;
    case 'expedition': screen = <ExpeditionScreen id={r.id} />; break;
    case 'crew': screen = <Crew />; break;
    case 'inventory': screen = <Inventory />; break;
    case 'settings': screen = <Settings />; break;
    case 'decrypt': screen = <Decryption />; break;
    case 'hangar': screen = <Hangar />; break;
    case 'signals': screen = <Signals />; break;
    case 'logbook': screen = <Logbook />; break;
    case 'trophies': screen = <Trophies />; break;
  }

  const tab = (name: Route['name'], label: string, badge?: number) => (
    <button class={r.name === name || (name === 'bridge' && r.name === 'squad') || (name === 'home' && (r.name === 'expedition' || r.name === 'hangar' || r.name === 'trophies')) || (name === 'bridge' && r.name === 'signals') || (name === 'settings' && r.name === 'logbook') ? 'on' : ''} onClick={() => go({ name } as Route)}>
      <span>{label}</span>
      {badge ? <span class="badge">{badge}</span> : <span style={{ height: 13 }} />}
    </button>
  );

  return (
    <>
      <header class="topbar">
        <div class="resources">
          {TOP_MATERIALS.map((id) => {
            const m = data.materials.get(id);
            return (
              <span class="res" key={id}>
                <i class="dot" style={{ background: m?.color }} />
                {state.materials[id] ?? 0}
                <span class="muted tiny">{m?.kind === 'cache' ? m.name.split(' ')[0] : m?.name}</span>
              </span>
            );
          })}
        </div>
        <div class="clockline">
          <span>
            {new Date(now).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })} · rotation {dayKeyFor(now, data.balance.rotation.resetHourLocal)}
          </span>
          {state.clock.multiplier !== 1 && <span class="speed">{state.clock.multiplier}× speed</span>}
        </div>
      </header>
      <main>
        {step && (
          <div class="card alert tutorial" style={{ margin: '8px 0' }}>
            <div class="row small"><strong>{stepNo}/{data.tutorial.length} · {step.title}</strong><button class="btn sm" onClick={() => store.act((s) => { s.tutorial.off = true; })}>Skip tutorial</button></div>
            <div class="tiny" style={{ marginTop: 4 }}>{step.text}</div>
            {r.name !== step.route && <button class="btn sm primary" style={{ marginTop: 6 }} onClick={() => go({ name: step.route } as Route)}>Show me</button>}
          </div>
        )}
        <div key={r.name} class="screen-enter">{screen}</div>
      </main>
      <nav class="nav">
        {tab('home', 'Ship', comms)}
        {tab('bridge', 'Bridge')}
        {tab('decrypt', 'Decrypt')}
        {tab('crew', 'Crew')}
        {tab('inventory', 'Hold')}
        {tab('settings', 'Settings')}
      </nav>
      {toast && <div class="toast">{toast.text}</div>}
      {(store.offline || store.loadError) && (
        <div class="modal-bg" onClick={() => store.dismissOffline()}>
          <div class="modal">
            {store.loadError && <p class="bad small">{store.loadError}</p>}
            {store.offline && (
              <>
                <h1>Welcome back</h1>
                <p class="small">
                  You were away {formatDuration(store.offline.awayMs)}. {store.offline.events} expedition event{store.offline.events === 1 ? '' : 's'} resolved while you were gone.
                </p>
                {comms > 0 && <p class="event small">{comms} squad{comms === 1 ? ' is' : 's are'} waiting for orders.</p>}
              </>
            )}
            <button class="btn primary" style={{ width: '100%' }}>Continue</button>
          </div>
        </div>
      )}
    </>
  );
}
