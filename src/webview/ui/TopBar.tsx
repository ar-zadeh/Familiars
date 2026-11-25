// The top bar: the crest and workspace, one lamp-token per pinned room, the focus candles,
// the Specs, ambience and sound buttons, and the overflow menu.

import { Crest, FlameIcon, FocusCandle, BookIcon, LedgerIcon, RainIcon, ScrollIcon, SilenceIcon, SoundIcon } from './glyphs';
import { RoomMenu } from './RoomMenu';
import { RookeryToken } from './RookeryToken';
import { RoomSlot } from './RoomSlot';
import { workingCount } from '../../shared/roomText';
import { openCount } from '../../shared/todo';
import { send } from '../bridge';
import type { Ambience, Room, Slot, Snapshot } from '../../shared/types';

const SLOTS: readonly Slot[] = [0, 1, 2, 3];
const NEXT_AMBIENCE: Record<Ambience, Ambience> = { off: 'hearth', hearth: 'rain', rain: 'off' };

interface TopBarProps {
  snapshot: Snapshot | null;
  onFocusRoom: (room: Room) => void;
  onSpecs: () => void;
  onLedger: () => void;
  onTodo: () => void;
  onNewRoomFolder: () => void;
  onRookery?: () => void;
  onCrews?: () => void;
  onWelcome?: () => void;
}

export function TopBar({ snapshot, onFocusRoom, onSpecs, onLedger, onTodo, onNewRoomFolder, onRookery, onCrews, onWelcome }: TopBarProps) {
  const rooms = snapshot?.rooms ?? [];
  const max = snapshot?.config.maxFocusSlots ?? 4;
  const working = snapshot ? workingCount(snapshot) : 0;
  const ambience = snapshot?.prefs.ambience ?? 'hearth';
  const sound = snapshot?.prefs.soundEnabled ?? true;
  const todosOpen = snapshot ? openCount(snapshot.todos) : 0;

  return (
    <header className="topbar ui-layer">
      <div className="topbar-brand">
        <Crest />
        <div className="topbar-title">
          <span className="topbar-name">Kiro Familiars</span>
          <span className="topbar-sub">
            {snapshot ? `${snapshot.workspaceName || 'workspace'} \u00b7 ${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'}` : 'waking the house\u2026'}
          </span>
        </div>
      </div>

      <nav className="topbar-rooms" aria-label="Rooms">
        {SLOTS.map((slot) =>
          snapshot ? (
            <RoomSlot
              key={slot}
              slot={slot}
              room={rooms.find((candidate) => candidate.slot === slot)}
              snapshot={snapshot}
              onFocusRoom={onFocusRoom}
              onNewRoomFolder={onNewRoomFolder}
            />
          ) : null,
        )}
        {snapshot && onRookery ? <RookeryToken snapshot={snapshot} onFocus={onRookery} /> : null}
      </nav>

      <div className="topbar-right">
        <div className="focus-candles" title="Rule of 4: agents at work, and seats">
          <div className="focus-candle-row">
            {Array.from({ length: max }, (_, index) => (
              <FocusCandle key={index} lit={index < working} />
            ))}
          </div>
          <span className="focus-count">
            <b>{working}</b> of <b>{max}</b> slots
          </span>
        </div>

        <button type="button" className="bar-button" onClick={onSpecs} title="Spec Grimoire (G)">
          <BookIcon />
          <span>Specs</span>
        </button>
        <button
          type="button"
          className="bar-button bar-button-todo"
          onClick={onTodo}
          title={todosOpen === 0 ? 'Your to-do list' : `Your to-do list: ${todosOpen} open`}
          aria-label={todosOpen === 0 ? 'To-do' : `To-do, ${todosOpen} open`}
        >
          <ScrollIcon />
          <span>To-do</span>
          {todosOpen > 0 ? (
            <b className="bar-count" aria-hidden="true">
              {todosOpen}
            </b>
          ) : null}
        </button>
        <button type="button" className="bar-button" onClick={onLedger} title="Evening Focus Ledger">
          <LedgerIcon />
          <span>Ledger</span>
        </button>
        <button
          type="button"
          className="bar-button"
          onClick={() => send({ type: 'prefs:set', ambience: NEXT_AMBIENCE[ambience] })}
          title={`Ambience: ${ambience}. Click to change.`}
        >
          {ambience === 'hearth' ? <FlameIcon /> : ambience === 'rain' ? <RainIcon /> : <SilenceIcon />}
          <span>{ambience}</span>
        </button>
        <button
          type="button"
          className="bar-button"
          aria-pressed={sound}
          onClick={() => send({ type: 'prefs:set', soundEnabled: !sound })}
          title={sound ? 'Sound is on' : 'Sound is off'}
        >
          <SoundIcon on={sound} />
          <span>{sound ? 'sound on' : 'sound off'}</span>
        </button>
        {snapshot ? <RoomMenu snapshot={snapshot} onNewRoomFolder={onNewRoomFolder} onCrews={onCrews} onWelcome={onWelcome} /> : null}
      </div>
    </header>
  );
}
