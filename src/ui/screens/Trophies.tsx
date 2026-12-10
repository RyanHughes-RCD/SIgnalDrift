// Trophy Deck: pick which owned exotics are on display. Each displayed exotic gives its trophy bonus to every squad.
import { useGame } from '../hooks';
import { store } from '../../state/store';
import { Card, ElementTag } from '../components/bits';
import { WeaponIcon } from '../components/WeaponIcon';
import { go } from '../router';
import { shipEffects } from '../../core/ship';
import { displayedTrophies, ownedExotics, toggleTrophy } from '../../core/trophies';
import { describeMod } from './Hangar';

export function Trophies() {
  const { state, data } = useGame();
  const slots = shipEffects(data, state).trophySlots;
  if (!slots) {
    return (
      <div>
        <h1>Trophy Deck</h1>
        <Card><p class="small">Build a Trophy Deck on the ship to put exotic weapons on display.</p><button class="btn" onClick={() => go({ name: 'home' })}>Back to ship</button></Card>
      </div>
    );
  }
  const shown = new Set(displayedTrophies(data, state));
  const owned = ownedExotics(data, state);
  const exotics = [...data.weapons.values()].filter((w) => w.rarity === 'exotic');
  return (
    <div>
      <h1>Trophy Deck</h1>
      <p class="small muted">On display: {shown.size}/{slots}. Each exotic on display gives every squad its bonus.</p>
      {exotics.map((def) => {
        const has = owned.includes(def.id);
        const on = shown.has(def.id);
        const bonus = (def.trophy ?? []).map((m) => describeMod(data, m)).join(', ');
        return (
          <Card key={def.id} class={on ? 'trophy-on' : ''}>
            <div class="row" style={{ opacity: has ? 1 : 0.45 }}>
              <span class="row gap" style={{ justifyContent: 'flex-start' }}>
                <WeaponIcon data={data} def={def} size={32} intensity={on ? 1 : 0} silhouette={!has} />
                <span class="col">
                  <strong style={{ color: 'var(--exotic)' }}>{has ? def.name : 'Unknown exotic'}</strong>
                  <span class="tiny">{has ? <ElementTag data={data} id={def.element} /> : null} {bonus && <span class={on ? 'good' : 'muted'}>{bonus}</span>}</span>
                </span>
              </span>
              {has && (
                <button class={`btn sm ${on ? '' : 'primary'}`} disabled={!on && shown.size >= slots} onClick={() => store.act((s, d) => toggleTrophy(d, s, def.id))}>
                  {on ? 'Take down' : 'Display'}
                </button>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
