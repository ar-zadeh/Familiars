// The top bar: the crest and workspace, one lamp-token per pinned room, the focus candles,
// the Specs, ambience and sound buttons, and the overflow menu.

import { Crest, FlameIcon, FocusCandle, Lamp, BookIcon, RainIcon, SilenceIcon, SoundIcon } from './glyphs';
import { RoomMenu } from './RoomMenu';
import { roomLine, workingCount } from '../../shared/roomText';
import { send } from '../bridge';
import { STATUS_COLOURS } from '../../shared/status';
import type { Ambience, Room, Slot, Snapshot } from '../../shared/types';
import type { CSSProperties } from 'react';

const SLOTS: readonly Slot[] = [0, 1, 2, 3];
const NEXT_AMBIENCE: Record<Ambience, Ambience> = { off: 'hearth', hearth: 'rain', rain: 'off' };

interface TopBarProps {
  snapshot: Snapshot | null;
  onFocusRoom: (room: Room) => void;
  onSpecs: () => void;
  onNewRoomFolder: () => void;
}

export function TopBar({ snapshot, onFocusRoom, onSpecs, onNewRoomFolder }: TopBarProps) {
  const rooms = snapshot?.rooms ?? [];
  const max = snapshot?.config.maxFocusSlots ?? 4;
  const working = snapshot ? workingCount(snapshot) : 0;
  const ambience = snapshot?.prefs.ambience ?? 'hearth';
  const sound = snapshot?.prefs.soundEnabled ?? true;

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
        {SLOTS.map((slot) => {
          const room = rooms.find((candidate) => candidate.slot === slot);
          if (!room || !snapshot) {
            return (
              <button key={slot} type="button" className="room-token room-token-empty" onClick={onNewRoomFolder}>
                <span className="room-token-add">+ Room</span>
                <kbd className="key-chip">{slot + 1}</kbd>
              </button>
            );
          }
          const { status, line } = roomLine(snapshot, room);
          const style = { '--lamp': STATUS_COLOURS[status] } as CSSProperties;
          return (
            <button
              key={slot}
              type="button"
              className={`room-token room-token-${status}`}
              style={style}
              onClick={() => onFocusRoom(room)}
              title={`Focus ${room.name} (${slot + 1})`}
            >
              <Lamp status={status} size={13} />
              <span className="room-token-text">
                <span className="room-token-name">{room.name}</span>
                <span className="room-token-line">{line}</span>
              </span>
              <kbd className="key-chip">{slot + 1}</kbd>
            </button>
          );
        })}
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
        {snapshot ? <RoomMenu snapshot={snapshot} onNewRoomFolder={onNewRoomFolder} /> : null}
      </div>
    </header>
  );
}
