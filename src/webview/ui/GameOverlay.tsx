// The game overlay: a dark panel with brass hairlines. A strip of room lamps stays at the top so the
// user always knows what the agents are doing. Under it come the tabs, the game itself, and a
// velvet curtain that drops when an agent finishes, hits a snag or needs an answer.
//
// While it is open the house does not draw, and Esc (handled by the App) closes it. The game saves
// every action. The curtain is the `minigames` slice of the saved state, so it survives a reload.

import { useEffect, useRef, type CSSProperties } from 'react';
import { roomLine, workingCount } from '../../shared/roomText';
import { STATUS_COLOURS } from '../../shared/status';
import type { NotificationKind, RoomStatus, Snapshot } from '../../shared/types';
import { playSound } from '../audio/sounds';
import { send } from '../bridge';
import { gameState, GAMES, nightGameDefs, resolveGame } from '../games/registry';
import { Lamp } from './glyphs';
import { useFocusTrap } from './hooks';

/** Id of the slice that holds the curtain. It is not a game, so it has no registry entry. */
export const MINIGAMES_SLICE = 'minigames';
/** Seconds between posts of protected wait time. */
const PROTECT_EVERY_MS = 5000;
const PROTECT_MAX_SECONDS = 30;

/** Who made the curtain fall. Saved with the auto-pause flag. */
export interface CurtainInfo {
  kind: NotificationKind;
  name: string;
  sessionId: string;
  cardId: string;
  /** True for a hooked chat that waits in Kiro chat. */
  chat?: boolean;
}

/** Reads the saved curtain: frozen only while the flag is on and the saved reason is well formed. */
export function readCurtain(snapshot: Snapshot | null): { frozen: boolean; game: string; info: CurtainInfo | null } {
  const slice = snapshot?.games[MINIGAMES_SLICE];
  const frozen = slice?.autoPause === true;
  const raw = slice?.paused as Partial<CurtainInfo> | null | undefined;
  const kind = raw?.kind;
  const info: CurtainInfo | null =
    raw && (kind === 'done' || kind === 'error' || kind === 'approval' || kind === 'question') && typeof raw.sessionId === 'string'
      ? { kind, name: String(raw.name ?? 'An agent'), sessionId: raw.sessionId, cardId: String(raw.cardId ?? ''), chat: raw.chat === true }
      : null;
  return { frozen, game: typeof slice?.open === 'string' ? slice.open : '', info };
}

const CURTAIN_STATUS: Record<NotificationKind, RoomStatus> = {
  done: 'ready',
  error: 'error',
  approval: 'approval',
  question: 'question',
};

function curtainTitle(info: CurtainInfo | null): string {
  if (!info) return 'An agent needs you';
  switch (info.kind) {
    case 'done':
      return `${info.name} is ready for review!`;
    case 'error':
      return `${info.name} hit a snag`;
    case 'approval':
      return `${info.name} needs your nod`;
    case 'question':
      return info.chat === true ? `${info.name} is waiting for you in Kiro chat` : `${info.name} has a question`;
  }
}

interface GameOverlayProps {
  snapshot: Snapshot;
  gameId: string;
  onSelect: (gameId: string) => void;
  onClose: () => void;
  /** Closes the game and opens the agent's dossier. */
  onVisit: (info: CurtainInfo | null) => void;
  onDeliver: (sessionId: string, flavour: string) => void;
}

/** Every pinned room's lamp and status line, always in view. */
function RoomStrip({ snapshot }: { snapshot: Snapshot }) {
  return (
    <ul className="game-strip" aria-label="Rooms">
      {snapshot.rooms.length === 0 ? <li className="strip-empty">No rooms are pinned yet.</li> : null}
      {snapshot.rooms.map((room) => {
        const { status, line } = roomLine(snapshot, room);
        const style = { '--lamp': STATUS_COLOURS[status] } as CSSProperties;
        return (
          <li key={room.id} className={`strip-room strip-${status}`} style={style}>
            <Lamp status={status} size={12} />
            <span className="strip-name">{room.name}</span>
            <span className="strip-line">{line}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function GameOverlay({ snapshot, gameId, onSelect, onClose, onVisit, onDeliver }: GameOverlayProps) {
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
  const game = resolveGame(snapshot, gameId) ?? GAMES[0];
  const tabs = [...GAMES, ...nightGameDefs(snapshot.night.games)];
  const curtain = readCurtain(snapshot);
  const frozen = curtain.frozen;

  // The game's opening sound plays when the game opens, and when the tab changes.
  useEffect(() => {
    playSound(game.sound);
  }, [game.sound]);

  // With many tabs the strip scrolls: keep the picked one in view.
  useEffect(() => {
    box.current?.querySelector('.game-tab-picked')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [game.id]);

  // Protected wait time: every 5 seconds the game is open, not frozen, and an agent works.
  const working = useRef(0);
  working.current = workingCount(snapshot);
  useEffect(() => {
    if (frozen) return undefined;
    let last = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      const seconds = Math.min(PROTECT_MAX_SECONDS, Math.round((now - last) / 1000));
      last = now;
      if (working.current > 0 && seconds > 0) {
        send({ type: 'focus:protect', seconds });
      }
    }, PROTECT_EVERY_MS);
    return () => window.clearInterval(id);
  }, [frozen]);

  const Component = game.component;
  const state = gameState(game, snapshot.games[game.id]);
  const status = curtain.info ? CURTAIN_STATUS[curtain.info.kind] : 'ready';

  return (
    <div className="backdrop ui-layer game-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className={`game-panel${game.wide ? ' game-panel-wide' : ''}`} role="dialog" aria-modal="true" aria-label="While you wait" ref={box}>
        <RoomStrip snapshot={snapshot} />
        <header className="game-head">
          <div className="game-tabs" role="tablist" aria-label="Games">
            {tabs.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={entry.id === game.id}
                className={`game-tab${entry.id === game.id ? ' game-tab-picked' : ''}`}
                disabled={frozen}
                onClick={() => onSelect(entry.id)}
              >
                <entry.icon size={18} />
                {entry.tab}
              </button>
            ))}
          </div>
          <button type="button" className="button-outline" onClick={onClose}>
            Back to the house
          </button>
        </header>

        <div className="game-stage">
          <div className="game-body">
            <Component
              key={game.id}
              state={state}
              snapshot={snapshot}
              frozen={frozen}
              patch={(fields) => send({ type: 'minigame:patch', game: game.id, patch: fields })}
              onDeliver={onDeliver}
              onOpen={onSelect}
            />
          </div>

          {frozen ? (
            <div className="curtain" role="alertdialog" aria-live="assertive" aria-label={curtainTitle(curtain.info)}>
              <span className="curtain-rod" aria-hidden="true" />
              <div className="curtain-card">
                <Lamp status={status} size={30} />
                <h3 className="curtain-title">{curtainTitle(curtain.info)}</h3>
                <p className="curtain-text">Your game is frozen and saved right where you left it.</p>
                <div className="curtain-actions">
                  <button type="button" className="button-candle" autoFocus onClick={() => onVisit(curtain.info)}>
                    Visit the table
                  </button>
                  <button
                    type="button"
                    className="button-outline"
                    onClick={() => send({ type: 'minigame:patch', game: MINIGAMES_SLICE, patch: { autoPause: false, paused: null } })}
                  >
                    Keep playing
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
