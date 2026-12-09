import { useState } from 'preact/hooks';
import { useGame } from '../hooks';
import { store } from '../../state/store';
import { exportSave } from '../../state/save';
import { Card } from '../components/bits';
import { DevPanel } from '../../dev/DevPanel';

export const DEV_TOOLS_AVAILABLE = import.meta.env.VITE_DEVTOOLS !== 'false';

export function Settings() {
  const { state } = useGame();
  const [confirmReset, setConfirmReset] = useState(false);
  const [msg, setMsg] = useState('');

  const doExport = () => {
    const blob = new Blob([exportSave(state)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `signal-drift-save-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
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
      <h2>Save</h2>
      <Card>
        <div class="btn-row">
          <button class="btn" onClick={doExport}>Export save (JSON)</button>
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
      <h2>Options</h2>
      <Card>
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
      <p class="tiny muted" style={{ marginTop: 20 }}>Signal Drift · Milestone 2 · save v{state.version}</p>
    </div>
  );
}
