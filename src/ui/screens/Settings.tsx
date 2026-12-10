import { useState } from 'preact/hooks';
import { useGame } from '../hooks';
import { store } from '../../state/store';
import { exportSave } from '../../state/save';
import { Card } from '../components/bits';
import { go } from '../router';
import { DevPanel } from '../../dev/DevPanel';
import { permission, requestPermission, showNotification } from '../../platform/notify';
import { canInstall, isStandalone, onInstallChange, promptInstall } from '../../platform/pwa';
import { sfx } from '../../platform/sfx';
import { useEffect } from 'preact/hooks';

export const DEV_TOOLS_AVAILABLE = import.meta.env.VITE_DEVTOOLS !== 'false';

export function Settings() {
  const { state } = useGame();
  const [confirmReset, setConfirmReset] = useState(false);
  const [msg, setMsg] = useState('');
  const [perm, setPerm] = useState(permission());
  const [, bump] = useState(0);
  useEffect(() => onInstallChange(() => bump((n) => n + 1)), []);

  const toggleNotifications = async (on: boolean) => {
    if (on) {
      const p = await requestPermission();
      setPerm(p);
      if (p !== 'granted') {
        setMsg(p === 'unsupported' ? 'This browser has no notifications.' : 'Notifications are blocked. Allow them in the browser or app settings.');
        return;
      }
    }
    store.act((st) => { st.settings.notifications = on; });
  };

  const doExport = () => {
    const blob = new Blob([exportSave(state)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `signal-drift-save-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    store.act((st) => { st.settings.lastExportAt = Date.now(); });
    setMsg('Save exported.');
  };

  const doImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      store.importSave(await file.text());
      setMsg('Save imported.');
    } catch (e) {
      setMsg(`Import failed: ${(e as Error).message}`);
    }
  };

  return (
    <div>
      <h1>Settings</h1>
      <Card onClick={() => go({ name: 'logbook' })}>
        <div class="row"><span>Logbook</span><span class="tiny muted">stats and codex →</span></div>
      </Card>
      <h2>Save</h2>
      <Card>
        <div class="btn-row">
          <button class="btn" onClick={doExport}>Export save (JSON)</button>
          <button class="btn" onClick={() => store.act((st) => { st.tutorial = { done: [], off: false }; })}>Restart tutorial</button>
          <label class="btn" style={{ textAlign: 'center' }}>
            Import save
            <input type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={(e) => doImport((e.target as HTMLInputElement).files?.[0])} />
          </label>
        </div>
        <div class="btn-row" style={{ marginTop: 8 }}>
          {!confirmReset ? (
            <button class="btn danger" onClick={() => setConfirmReset(true)}>Reset game</button>
          ) : (
            <>
              <button class="btn danger" onClick={() => { store.reset(); setConfirmReset(false); setMsg('New game started.'); }}>Yes, erase everything</button>
              <button class="btn" onClick={() => setConfirmReset(false)}>Cancel</button>
            </>
          )}
        </div>
        {msg && <p class="small">{msg}</p>}
      </Card>
      <h2>App</h2>
      <Card>
        {isStandalone() ? (
          <div class="small good">Installed. Signal Drift runs as an app and works offline.</div>
        ) : canInstall() ? (
          <div class="row small"><span>Install Signal Drift as an app (offline play, home-screen icon).</span><button class="btn sm primary" onClick={() => promptInstall()}>Install</button></div>
        ) : (
          <div class="tiny muted">To install: open the browser menu and choose "Install app" or "Add to Home screen". (The install button appears here when the browser offers it.)</div>
        )}
        <label class="row small" style={{ marginTop: 10 }}>
          <span>Notifications<br /><span class="tiny muted">Comms windows, returns, finished jobs, robots about to be lost. Only while the app is open or in the background.</span></span>
          <input type="checkbox" checked={state.settings.notifications && perm === 'granted'} disabled={perm === 'unsupported'} onChange={(e) => toggleNotifications((e.target as HTMLInputElement).checked)} />
        </label>
        {state.settings.notifications && perm === 'granted' && (
          <button class="btn sm" style={{ marginTop: 6 }} onClick={() => showNotification('Signal Drift', 'Test notification. Comms are working.', 'test')}>Send a test notification</button>
        )}
      </Card>
      <h2>Options</h2>
      <Card>
        <label class="row small">
          <span>Sound</span>
          <input type="checkbox" checked={state.settings.sound} onChange={(e) => store.act((st) => { st.settings.sound = (e.target as HTMLInputElement).checked; })} />
        </label>
        <label class="row small" style={{ marginTop: 8 }}>
          <span>Volume</span>
          <input type="range" min={0} max={1} step={0.05} value={state.settings.volume} disabled={!state.settings.sound}
            onChange={(e) => { store.act((st) => { st.settings.volume = Number((e.target as HTMLInputElement).value); }); sfx('returnHome'); }} />
        </label>
        <label class="row small" style={{ marginTop: 8 }}>
          <span>Vibration</span>
          <input type="checkbox" checked={state.settings.haptics} onChange={(e) => store.act((st) => { st.settings.haptics = (e.target as HTMLInputElement).checked; })} />
        </label>
        <div style={{ marginTop: 8 }} />
        <label class="row small">
          <span>Reduce motion</span>
          <input type="checkbox" checked={state.settings.reduceMotion} onChange={(e) => store.act((s) => { s.settings.reduceMotion = (e.target as HTMLInputElement).checked; })} />
        </label>
        {DEV_TOOLS_AVAILABLE && (
          <label class="row small" style={{ marginTop: 8 }}>
            <span>Dev tools</span>
            <input type="checkbox" checked={state.settings.devTools} onChange={(e) => store.act((s) => { s.settings.devTools = (e.target as HTMLInputElement).checked; })} />
          </label>
        )}
      </Card>
      {DEV_TOOLS_AVAILABLE && state.settings.devTools && <DevPanel />}
      <p class="tiny muted" style={{ marginTop: 20 }}>Signal Drift · Milestone 6 · save v{state.version}</p>
    </div>
  );
}
