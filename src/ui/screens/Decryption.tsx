import { WeaponIcon } from '../components/WeaponIcon';
import { useState } from 'preact/hooks';
import { useGame } from '../hooks';
import { store } from '../../state/store';
import { Card, ElementTag, RarityTag } from '../components/bits';
import { Sprite } from '../components/Sprite';
import { Reveal } from '../components/Reveal';
import { activeBanners, affordablePulls, emptyPity, exoticChance, ownsWeaponOrSignal, pull, type PullResult } from '../../core/gacha';
import { nextResetAt } from '../../core/rotation';
import { formatDuration } from '../../core/clock';
import { shipEffects } from '../../core/ship';
import { go } from '../router';

export function Decryption() {
  const { state, data, now } = useGame();
  const banners = activeBanners(data, state, now);
  const [sel, setSel] = useState(banners[0]?.id);
  const [reveal, setReveal] = useState<{ results: PullResult[]; color: string; art?: string } | null>(null);
  const banner = banners.find((b) => b.id === sel) ?? banners[0];
  const g = data.balance.gacha;
  const pity = state.pity[banner.id] ?? emptyPity();
  const can = affordablePulls(state, banner);
  const faction = banner.factionId ? data.factions.get(banner.factionId) : undefined;
  const color = faction?.color ?? '#9fb3c8';
  const cacheArt = faction
    ? [...data.materials.values()].find((m) => m.kind === 'cache' && m.faction === faction.id)?.art
    : g.standardBannerArt;
  const featured = banner.factionId
    ? [...data.weapons.values()].filter((w) => w.faction === banner.factionId && (w.rarity === 'legendary' || w.rarity === 'exotic'))
    : [];
  const doPull = (n: number) => {
    let results: PullResult[] = [];
    if (store.act((s, d, t) => { results = pull(d, s, banner.id, n, t); })) setReveal({ results, color, art: cacheArt });
  };
  const reset = nextResetAt(now, data.balance.rotation.resetHourLocal);
  if (!shipEffects(data, state).has('decryption_bay')) {
    return (
      <div>
        <h1>Weapon Decryption</h1>
        <Card alert>
          <p class="small">The mothership has no Weapon Decryption Bay. Build one to decrypt caches.</p>
          <p class="tiny muted">You have {banners.flatMap((b) => b.accepts).filter((v, i, a) => a.indexOf(v) === i).map((id) => `${state.materials[id] ?? 0} ${data.materials.get(id)?.name}`).join(', ')}.</p>
          <button class="btn primary" onClick={() => go({ name: 'home' })}>Go to the ship</button>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <h1>Weapon Decryption</h1>
      <div class="tabs">
        {banners.map((b) => (
          <button key={b.id} class={`btn sm ${b.id === banner.id ? 'on' : ''}`} style={b.factionId ? { color: data.factions.get(b.factionId)?.color } : {}} onClick={() => setSel(b.id)}>
            {b.name}
          </button>
        ))}
      </div>
      <Card>
        <div class="row">
          <span class="row gap">
            <Sprite kind="cache" color={color} accent="#111" size={40} art={cacheArt} />
            <span class="col">
              <strong style={{ color }}>{banner.name}</strong>
              <span class="tiny muted">{banner.id === 'incursion' ? `Premium: legendary guaranteed by pull ${banner.legendaryHard}. Open all Incursion week.` : faction ? `Rotates out in ${formatDuration(reset - now)} unless ${faction.name} hold a sector tomorrow.` : 'Always open. Any faction cache works.'}</span>
            </span>
          </span>
        </div>
        <div class="tiny" style={{ marginTop: 8 }}>
          Cost: {Number(banner.cachesPerPull.toFixed(2))} {banner.factionId ? data.materials.get(banner.accepts[0])?.name : 'faction caches (any)'} per pull.{' '}
          {banner.accepts.map((id) => `${state.materials[id] ?? 0} ${data.materials.get(id)?.name.replace(' Encrypted Cache', '')}`).join(' · ')} → <strong>{can}</strong> pull{can === 1 ? '' : 's'}
        </div>
        {featured.length > 0 && (
          <div style={{ marginTop: 10 }}>
            <div class="tiny muted">Featured ({Math.round((banner.featuredShare ?? g.featuredShare) * 100)}% of results at each rarity come from {faction?.name} tech)</div>
            {featured.map((w) => (
              <div class="row tiny" key={w.id} style={{ marginTop: 4 }}>
                <span class="row gap" style={{ justifyContent: 'flex-start' }}><WeaponIcon data={data} def={w} size={20} />{w.name} <ElementTag data={data} id={w.element} /></span>
                <span><RarityTag rarity={w.rarity} /> {ownsWeaponOrSignal(state, w.id) && <span class="muted">owned</span>}</span>
              </div>
            ))}
          </div>
        )}
        <div class="btn-row" style={{ marginTop: 12 }}>
          <button class="btn primary" disabled={can < 1} onClick={() => doPull(1)}>Decrypt ×1</button>
          <button class="btn primary" disabled={can < g.multiPull.count} onClick={() => doPull(g.multiPull.count)}>Decrypt ×{g.multiPull.count}</button>
        </div>
        {g.multiPull.guaranteeRareOrBetter && <div class="tiny muted" style={{ marginTop: 6 }}>×{g.multiPull.count} guarantees at least one Rare or better.</div>}
      </Card>

      <h2>Pity (this banner)</h2>
      <Card>
        <div class="row small"><span>Legendary guaranteed in</span><strong>{Math.max(1, (banner.legendaryHard ?? g.pity.legendaryHard) - pity.sinceLegendary)} pulls</strong></div>
        <div class="row small" style={{ marginTop: 4 }}><span>Pulls since Exotic</span><strong>{pity.sinceExotic} / {g.pity.exoticHard}</strong></div>
        <div class="row small" style={{ marginTop: 4 }}><span>Next pull Exotic chance</span><strong>{(exoticChance(data, pity) * 100).toFixed(1)}%</strong></div>
        <div class="tiny muted" style={{ marginTop: 6 }}>Soft pity from pull {g.pity.exoticSoftStart} (+{Math.round(g.pity.exoticSoftStep * 100)}% per pull). Pity is kept per banner, even when it rotates out. Total pulls here: {pity.pulls}.</div>
      </Card>

      <h2>Rates</h2>
      <Card>
        {(['common', 'rare', 'legendary', 'exotic'] as const).map((r) => (
          <div class="row small" key={r}><RarityTag rarity={r} /><span>{(g.rates[r] * 100).toFixed(1)}%</span></div>
        ))}
        <div class="tiny muted" style={{ marginTop: 6 }}>Duplicates are kept as extra copies. Shard any weapon in the Hold for Masterwork Shards and Reroll Tokens. A new Exotic arrives as an Exotic Signal to decode.</div>
      </Card>

      {reveal && <Reveal data={data} results={reveal.results} cacheColor={reveal.color} cacheArt={reveal.art} reduceMotion={state.settings.reduceMotion} onClose={() => setReveal(null)} />}
    </div>
  );
}
