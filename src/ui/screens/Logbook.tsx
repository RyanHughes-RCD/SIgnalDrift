// Logbook: lifetime stats plus a codex of factions, exotics and locations the player has met.
import { useState } from 'preact/hooks';
import { useGame } from '../hooks';
import { Card, ElementTag, FactionName } from '../components/bits';
import { WeaponIcon } from '../components/WeaponIcon';
import { statLines } from '../../core/stats';

export function Logbook() {
  const { state, data } = useGame();
  const [tab, setTab] = useState<'stats' | 'factions' | 'exotics' | 'locations'>('stats');
  const n = (k: string) => state.stats[k] ?? 0;
  const owned = new Set(state.weapons.map((w) => w.defId));
  const signalled = new Set(state.signals.map((s) => s.weaponDefId));
  const metFaction = (id: string) => n(`vs_${id}`) > 0 || state.reports.some((r) => r.factionId === id);
  const visited = (id: string) => n(`loc_${id}`) > 0 || state.reports.some((r) => r.locationId === id);

  return (
    <div>
      <h1>Logbook</h1>
      <div class="btn-row" style={{ marginBottom: 8 }}>
        {(['stats', 'factions', 'exotics', 'locations'] as const).map((t) => (
          <button key={t} class={`btn sm ${tab === t ? 'primary' : ''}`} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
        ))}
      </div>

      {tab === 'stats' && (
        <Card>
          {statLines(data, state).map((l) => (
            <div class="row small" key={l.label} style={{ padding: '3px 0' }}><span class="muted">{l.label}</span><span>{l.value}</span></div>
          ))}
        </Card>
      )}

      {tab === 'factions' && [...data.factions.values()].filter((f) => f.enabled).map((f) => {
        const met = metFaction(f.id);
        const weak = Object.entries(f.elementMultipliers).filter(([, m]) => m > 1).map(([e]) => e);
        const res = Object.entries(f.elementMultipliers).filter(([, m]) => m < 1).map(([e]) => e);
        return (
          <Card key={f.id}>
            {met ? (
              <>
                <div class="row"><FactionName data={data} id={f.id} /><span class="tiny muted">{n(`vs_${f.id}`)} runs</span></div>
                <div class="tiny muted" style={{ marginTop: 4 }}>{f.theme}</div>
                <div class="tiny" style={{ marginTop: 4 }}>
                  {weak.length > 0 && <>Weak to {weak.map((e) => <ElementTag key={e} data={data} id={e} />)} </>}
                  {res.length > 0 && <>Resists {res.map((e) => <ElementTag key={e} data={data} id={e} />)}</>}
                </div>
              </>
            ) : <div class="muted small">Unknown signal. Meet this faction on an expedition.</div>}
          </Card>
        );
      })}

      {tab === 'exotics' && [...data.weapons.values()].filter((w) => w.rarity === 'exotic').map((w) => {
        const has = owned.has(w.id);
        return (
          <Card key={w.id}>
            <div class="row" style={{ justifyContent: 'flex-start', gap: 10 }}>
              <WeaponIcon data={data} def={w} size={32} intensity={has ? 1 : 0} silhouette={!has} />
              <span class="col">
                <strong style={{ color: has ? 'var(--exotic)' : undefined }} class={has ? '' : 'muted'}>{has ? w.name : signalled.has(w.id) ? `${w.name} (signal in progress)` : 'Unknown exotic'}</strong>
                {has && w.flavor && <span class="tiny muted">{w.flavor}</span>}
              </span>
            </div>
          </Card>
        );
      })}

      {tab === 'locations' && [...data.locations.values()].map((l) => (
        <Card key={l.id}>
          <div class="row"><span class={visited(l.id) ? '' : 'muted'}>{l.name} <span class="tiny muted">{l.system} · tier {l.tier}</span></span><span class="tiny muted">{visited(l.id) ? `${n(`loc_${l.id}`)} runs` : 'not visited'}</span></div>
          {visited(l.id) && l.description && <div class="tiny muted" style={{ marginTop: 4 }}>{l.description}</div>}
        </Card>
      ))}
    </div>
  );
}
