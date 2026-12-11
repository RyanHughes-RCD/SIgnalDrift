import { QuestTracker } from './Signals';
import { useGame } from '../hooks';
import { go } from '../router';
import { useState } from 'preact/hooks';
import { MothershipCanvas, nebulaStyleFor } from '../../render/MothershipCanvas';
import { todaysRotation } from '../../core/expedition';
import { store } from '../../state/store';
import type { Route } from '../router';
import { Cost } from '../components/bits';
import { canAfford } from '../../core/maintenance';
import {
  buildRoom, buildableRooms, canPlace, demolishRefund, demolishRoom, extendHull, extensionCost, gridSize,
  moveRoom, roomAt, shipEffects, upgradeCost, upgradeRoom, type ShipEffects,
} from '../../core/ship';
import { Bar, Card, FactionName, Timer, clockTime } from '../components/bits';
import { describeHold } from '../../core/loot';
import { daysSinceBackup } from '../../core/stats';
import type { Expedition } from '../../state/types';
import type { GameData } from '../../data';

export function statusLine(exp: Expedition, data: GameData, now: number) {
  const max = data.balance.expedition.maxPhases;
  switch (exp.status) {
    case 'inPhase': return <span>Phase {exp.phase}/{max}{exp.encountersInPhase !== undefined && ` · encounter ${(exp.encounter ?? 0) + 1}/${exp.encountersInPhase}`} · <Timer until={exp.phaseEndsAt} now={now} /></span>;
    case 'awaitingComms': return <span class="event">Comms window open · auto-extract in <Timer until={exp.commsDeadline} now={now} /></span>;
    case 'returning': return <span>{exp.extractReason === 'forced' ? <span class="bad">Forced extraction</span> : exp.extractReason === 'wiped' ? <span class="bad">Squad down, retreating</span> : 'Returning'} · home in <Timer until={exp.returnAt} now={now} /></span>;
    default: return <span class="muted">Complete</span>;
  }
}

const OPEN_ROUTE: Record<string, Route['name']> = {
  bridge: 'bridge',
  decryption_bay: 'decrypt',
  engineering_bay: 'crew',
  hangar: 'hangar',
  signal_decoder: 'hangar',
  cargo_hold: 'inventory',
  trophy_deck: 'trophies',
};

type Sel =
  | { kind: 'none' }
  | { kind: 'empty'; x: number; y: number }
  | { kind: 'room'; uid: string; manage: boolean }
  | { kind: 'move'; uid: string };

export function Home() {
  const { state, data, now } = useGame();
  const [sel, setSel] = useState<Sel>({ kind: 'none' });
  const [confirmDemolish, setConfirmDemolish] = useState(false);
  const fx = shipEffects(data, state);
  const active = state.expeditions;
  const firstLoc = active[0] ? data.locations.get(active[0].locationId) : undefined;
  const { cols, rows } = gridSize(data, state);

  const selectedRoom = sel.kind === 'room' || sel.kind === 'move' ? state.ship.rooms.find((r) => r.uid === sel.uid) : undefined;
  const targets: { x: number; y: number }[] = [];
  if (sel.kind === 'move' && selectedRoom) {
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (canPlace(data, state, selectedRoom.roomId, x, y, selectedRoom.uid)) targets.push({ x, y });
  }

  const onTap = (cell: { x: number; y: number } | null) => {
    setConfirmDemolish(false);
    if (!cell) return setSel({ kind: 'none' });
    if (sel.kind === 'move' && selectedRoom) {
      if (targets.some((t) => t.x === cell.x && t.y === cell.y)) store.act((s, d) => moveRoom(d, s, selectedRoom.uid, cell.x, cell.y));
      else store.notify("It doesn't fit there.");
      return setSel({ kind: 'room', uid: selectedRoom.uid, manage: false });
    }
    const room = roomAt(state, data, cell.x, cell.y);
    setSel(room ? { kind: 'room', uid: room.uid, manage: false } : { kind: 'empty', x: cell.x, y: cell.y });
  };
  const onLongPress = (cell: { x: number; y: number }) => {
    const room = roomAt(state, data, cell.x, cell.y);
    setConfirmDemolish(false);
    if (room) setSel({ kind: 'room', uid: room.uid, manage: true });
  };

  // Rooms that fit with their top-left at the tapped cell (or one column left for 2-wide rooms).
  const buildOptions =
    sel.kind === 'empty'
      ? buildableRooms(data, state)
          .map((def) => {
            const anchors = [{ x: sel.x, y: sel.y }, { x: sel.x - 1, y: sel.y }, { x: sel.x, y: sel.y - 1 }, { x: sel.x - 1, y: sel.y - 1 }];
            const at = anchors.find((a) => canPlace(data, state, def.id, a.x, a.y));
            return { def, at };
          })
          .filter((o) => o.at)
      : [];

  return (
    <div>
      {active.map((e) => {
        const loc = data.locations.get(e.locationId)!;
        return (
          <Card key={e.id} alert={e.status === 'awaitingComms'} onClick={() => go({ name: 'expedition', id: e.id })}>
            <div class="row"><strong>{loc.name}</strong><FactionName data={data} id={e.factionId} /></div>
            <div class="row small" style={{ margin: '4px 0' }}>{statusLine(e, data, now)}<span class="tiny muted">Threat {Math.round(e.threat)}</span></div>
            <Bar value={e.threat} max={data.balance.expedition.threatMax} kind={e.threat >= data.balance.expedition.threatMax * 0.7 ? 'threat hot' : 'threat'} />
          </Card>
        );
      })}
      {active.length === 0 && (
        <Card onClick={() => go({ name: 'bridge' })}>
          <div class="row"><span>No squads deployed.</span><span class="btn sm primary">Bridge →</span></div>
        </Card>
      )}

      <QuestTracker compact />

      <div class="row tiny" style={{ margin: '10px 0 6px' }}>
        <span class={fx.powerEfficiency < 1 ? 'warn' : 'muted'}>
          Power {fx.draw}/{fx.supply}{fx.powerEfficiency < 1 ? ` · rooms at ${Math.round(fx.powerEfficiency * 100)}%` : ''}
        </span>
        <span class="muted">Docking {active.length}/{fx.dockingBays} · Storage cap {fx.storageCap}</span>
      </div>
      <MothershipCanvas
        data={data}
        state={state}
        fx={fx}
        selectedUid={selectedRoom?.uid ?? null}
        selectedCell={sel.kind === 'empty' ? { x: sel.x, y: sel.y } : null}
        targets={targets}
        planetColor={firstLoc?.planet.color}
        planetArt={firstLoc?.art}
        nebula={nebulaStyleFor(data, todaysRotation(data, state, now).rotation)}
        reduceMotion={state.settings.reduceMotion}
        onTap={onTap}
        onLongPress={onLongPress}
      />
      <p class="tiny muted" style={{ marginTop: 6 }}>Tap an empty slot to build, tap a room to open it, long-press a room to move or demolish it.</p>

      {sel.kind === 'empty' && (
        <Card>
          <div class="row"><strong>Build</strong><button class="btn sm" onClick={() => setSel({ kind: 'none' })}>Close</button></div>
          {buildOptions.length === 0 && <p class="small muted">Nothing fits here. Extend the hull for more space.</p>}
          {buildOptions.map(({ def, at }) => {
            const ok = canAfford(state, def.costs[0]);
            const pw = def.power[0];
            return (
              <div class="perk row" key={def.id}>
                <span class="col">
                  <span class="name" style={{ color: def.color }}>{def.name} <span class="muted tiny">{def.size[0]}×{def.size[1]} · {pw < 0 ? `+${-pw}` : `-${pw}`} power</span></span>
                  <span class="tiny muted">{def.description}</span>
                  <Cost data={data} cost={def.costs[0]} />
                </span>
                <button class="btn sm primary" disabled={!ok} onClick={() => { if (store.act((s, d) => { buildRoom(d, s, def.id, at!.x, at!.y); })) setSel({ kind: 'none' }); }}>Build</button>
              </div>
            );
          })}
        </Card>
      )}

      {(sel.kind === 'room' || sel.kind === 'move') && selectedRoom && (() => {
        const def = data.rooms.get(selectedRoom.roomId)!;
        const st = fx.rooms.find((r) => r.room.uid === selectedRoom.uid)!;
        const up = upgradeCost(data, selectedRoom);
        const route = OPEN_ROUTE[def.id];
        const pw = def.power[selectedRoom.level - 1];
        return (
          <Card>
            <div class="row">
              <strong style={{ color: def.color }}>{def.name} · Lv{selectedRoom.level}/{def.costs.length}</strong>
              <button class="btn sm" onClick={() => setSel({ kind: 'none' })}>Close</button>
            </div>
            <div class="tiny muted" style={{ marginTop: 4 }}>{def.description}</div>
            <div class="tiny" style={{ marginTop: 6 }}>
              {pw < 0 ? <span class="good">Supplies {-pw} power</span> : <span>Draws {pw} power</span>} · Efficiency <span class={st.efficiency < 1 ? 'warn' : 'good'}>{Math.round(st.efficiency * 100)}%</span>
            </div>
            <div class="tiny" style={{ marginTop: 4 }}>{roomEffectText(data, fx, def.id, selectedRoom.level)}</div>
            {st.bonuses.map((b) => <div class="tiny good" key={b}>Adjacent {b}</div>)}
            {sel.kind === 'move' && <p class="small good">Tap a highlighted slot to move it here. Moving is free.</p>}
            {sel.kind === 'room' && !sel.manage && up && <div style={{ marginTop: 8 }}>Upgrade to Lv{selectedRoom.level + 1}: <Cost data={data} cost={up} /></div>}
            {sel.kind === 'room' && !sel.manage && (
              <div class="btn-row" style={{ marginTop: 10 }}>
                {route && <button class="btn primary" onClick={() => go({ name: route } as Route)}>Open</button>}
                {up ? (
                  <button class="btn" disabled={!canAfford(state, up)} onClick={() => store.act((s, d) => upgradeRoom(d, s, selectedRoom.uid))}>
                    Upgrade
                  </button>
                ) : <span class="tiny muted">Max level</span>}
              </div>
            )}
            {sel.kind === 'room' && sel.manage && (
              <div class="btn-row" style={{ marginTop: 10 }}>
                <button class="btn" onClick={() => setSel({ kind: 'move', uid: selectedRoom.uid })}>Move</button>
                {!confirmDemolish ? (
                  <button class="btn danger" onClick={() => setConfirmDemolish(true)}>Demolish</button>
                ) : (
                  <button class="btn danger" onClick={() => { if (store.act((s, d) => demolishRoom(d, s, selectedRoom.uid))) setSel({ kind: 'none' }); }}>
                    Confirm · refund <Cost data={data} cost={demolishRefund(data, selectedRoom)} />
                  </button>
                )}
              </div>
            )}
          </Card>
        );
      })()}

      {(() => {
        const cost = extensionCost(data, state);
        return (
          <Card>
            <div class="row">
              <span class="col">
                <strong>Hull extension</strong>
                <span class="tiny muted">Adds a {data.balance.ship.segmentCols}×{data.balance.ship.segmentRows} segment to the stern ({state.ship.segments}/{data.balance.ship.maxSegments} segments).</span>
                {cost ? <Cost data={data} cost={cost} /> : <span class="tiny muted">Maximum length reached.</span>}
              </span>
              {cost && <button class="btn sm primary" disabled={!canAfford(state, cost)} onClick={() => store.act((s, d) => extendHull(d, s))}>Extend</button>}
            </div>
          </Card>
        );
      })()}

      {daysSinceBackup(state) >= data.balance.backupReminderDays && (
        <Card alert onClick={() => go({ name: 'settings' })}>
          <div class="row small"><span>Your save lives only in this browser. Export a backup?</span><span class="tiny muted">Settings →</span></div>
        </Card>
      )}

      {state.reports.length > 0 && <h2>Recent returns</h2>}
      {state.reports.slice(0, 5).map((e) => (
        <Card key={e.id} onClick={() => go({ name: 'expedition', id: e.id })}>
          <div class="row">
            <span>{data.locations.get(e.locationId)?.name} · <FactionName data={data} id={e.factionId} /></span>
            <span class="row gap">
              <span class="tiny muted">{e.completedAt ? clockTime(e.completedAt) : ''}</span>
              <button class="btn sm" onClick={(ev) => { ev.stopPropagation(); go({ name: 'squad', locationId: e.locationId, again: e.id }); }}>Send again</button>
            </span>
          </div>
          <div class="tiny muted">
            Phase {e.phase} · {e.extractReason === 'forced' ? <span class="bad">forced extraction</span> : e.extractReason === 'wiped' ? <span class="bad">squad wiped</span> : e.extractReason === 'timeout' ? 'auto-extracted' : 'extracted'} · {describeHold(data, e.hold)}{e.deepHaul?.credits ? <span class="good"> · Deep Haul {e.deepHaul.credits} cr</span> : ''}
          </div>
        </Card>
      ))}
    </div>
  );
}

function roomEffectText(data: GameData, fx: ShipEffects, roomId: string, level: number): string {
  const e = data.rooms.get(roomId)!.effects;
  const at = (a?: number[]) => (a ? a[level - 1] : undefined);
  switch (roomId) {
    case 'bridge': return `${at(e.previewDays) ? `Previews the rotation ${at(e.previewDays)} day(s) ahead.` : 'Upgrade to preview tomorrow\'s rotation.'} Jump range ${fx.jumpRange}.`;
    case 'hangar': return `${fx.dockingBays} docking bay(s): that many expeditions at once. Repairs jumpships.`;
    case 'decryption_bay': return `Standard banner: ${fx.standardCachesPerPull?.toFixed(2).replace(/\.?0+$/, '')} caches per pull.`;
    case 'engineering_bay': return `Robot repairs cost ${Math.round((fx.robotRepairMult ?? 1) * 100)}% of base.`;
    case 'cargo_hold': return `Storage cap is now ${fx.storageCap} per material.`;
    case 'signal_decoder': return `Decodes exotic blueprints in ${fx.decodeHours?.toFixed(1)} h.`;
    case 'reactor': return 'Neighbouring rooms run 10% more efficiently.';
    case 'sensor_array': return `Shows where the Static spreads next. Contested runs: loot ×${fx.contestedLoot}.`;
    case 'trophy_deck': return `Displays up to ${fx.trophySlots} exotics; each gives every squad its trophy bonus.`;
    default: return '';
  }
}
