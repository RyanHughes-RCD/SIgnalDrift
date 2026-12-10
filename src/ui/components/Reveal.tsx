// Cache-cracking reveal: shake, rarity-coloured flash, then the results. Exotics get an extra beat.
import { useEffect, useState } from 'preact/hooks';
import type { GameData } from '../../data';
import type { PullResult } from '../../core/gacha';
import { RARITIES } from '../../core/gacha';
import { WeaponIcon } from './WeaponIcon';
import { Sprite } from './Sprite';
import { ElementTag, RarityTag } from './bits';
import { sfx } from '../../platform/sfx';

const RARITY_COLOR: Record<string, string> = { common: '#9a9aa8', rare: '#4f9dff', legendary: '#c77dff', exotic: '#ffd34d' };

export function Reveal({ data, results, cacheColor, cacheArt, reduceMotion, onClose }: { data: GameData; results: PullResult[]; cacheColor: string; cacheArt?: string; reduceMotion: boolean; onClose: () => void }) {
  const best = results.reduce((b, r) => (RARITIES.indexOf(r.rarity) > RARITIES.indexOf(b) ? r.rarity : b), 'common' as PullResult['rarity']);
  const hasExotic = best === 'exotic';
  const [stage, setStage] = useState<'charge' | 'exotic' | 'shown'>(reduceMotion ? 'shown' : 'charge');
  const [count, setCount] = useState(reduceMotion ? results.length : 0);

  useEffect(() => {
    if (stage === 'shown') sfx(({ common: 'pullCommon', rare: 'pullRare', legendary: 'pullLegendary', exotic: 'pullExotic' } as const)[best]);
  }, [stage === 'shown']);

  useEffect(() => {
    if (stage === 'charge') {
      const t = setTimeout(() => setStage(hasExotic ? 'exotic' : 'shown'), 900);
      return () => clearTimeout(t);
    }
    if (stage === 'exotic') {
      const t = setTimeout(() => setStage('shown'), 1400);
      return () => clearTimeout(t);
    }
    if (stage === 'shown' && count < results.length) {
      const t = setTimeout(() => setCount((c) => c + 1), results.length > 1 ? 140 : 0);
      return () => clearTimeout(t);
    }
  }, [stage, count]);

  const skip = () => {
    if (stage !== 'shown' || count < results.length) {
      setStage('shown');
      setCount(results.length);
    } else onClose();
  };

  return (
    <div class={`reveal-bg ${reduceMotion ? 'reduce-motion' : ''}`} onClick={skip}>
      {stage !== 'shown' ? (
        <>
          <div class={`reveal-cache ${stage === 'exotic' ? 'charge-exotic' : ''}`}>
            <Sprite kind="cache" color={stage === 'exotic' ? '#ffd34d' : cacheColor} accent="#111" size={120} art={cacheArt} />
          </div>
          <p class="small muted" style={{ marginTop: 20 }}>{stage === 'exotic' ? 'Anomalous signal detected…' : 'Decrypting…'}</p>
        </>
      ) : (
        <>
          <div class="flash" style={{ background: RARITY_COLOR[best] }} />
          <div class={`reveal-grid ${results.length === 1 ? 'single' : ''}`}>
            {results.slice(0, count).map((r, i) => {
              const w = data.weapons.get(r.weaponDefId)!;
              return (
                <div class={`reveal-card rarity-${r.rarity}`} key={i}>
                  <RarityTag rarity={r.rarity} />
                  <WeaponIcon data={data} def={w} size={48} />
                  <div class="wname">{w.name}</div>
                  {w.flavor && r.rarity === 'exotic' && <div class="tiny weapon-flavor">{w.flavor}</div>}
                  <div><ElementTag data={data} id={w.element} /> {r.featured && <span class="tag" style={{ color: 'var(--warn)' }}>featured</span>}</div>
                  <div class="tiny" style={{ marginTop: 6 }}>
                    {r.outcome === 'new' && (r.copies > 1 ? <span class="muted">Copy #{r.copies} (shard it in the Hold)</span> : <span class="good">New weapon</span>)}
                    {r.outcome === 'signal' && <span class="row gap" style={{ color: 'var(--exotic)', justifyContent: 'center' }}>{data.balance.signals.art && <Sprite kind="item" color="#ffd34d" size={24} art={data.balance.signals.art} />}Exotic Signal acquired</span>}
                  </div>
                </div>
              );
            })}
          </div>
          {count >= results.length && <button class="btn primary" style={{ marginTop: 20 }} onClick={onClose}>Done</button>}
        </>
      )}
    </div>
  );
}
