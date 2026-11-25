// One slot of the top bar: the room token (or the empty "+ Room" token) and its small menu. The
// menu opens from the small button on the token or from a right-click, and offers to assign any
// folder to the slot or to clear it.

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { send } from '../bridge';
import { roomLine } from '../../shared/roomText';
import { STATUS_COLOURS } from '../../shared/status';
import type { Room, Slot, Snapshot } from '../../shared/types';
import { DotsIcon, Lamp } from './glyphs';

interface RoomSlotProps {
  slot: Slot;
  room: Room | undefined;
  snapshot: Snapshot;
  onFocusRoom: (room: Room) => void;
  onNewRoomFolder: () => void;
}

export function RoomSlot({ slot, room, snapshot, onFocusRoom, onNewRoomFolder }: RoomSlotProps) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: PointerEvent): void => {
      if (wrap.current && !wrap.current.contains(event.target as Node)) setOpen(false);
    };
    // Capture phase, so Esc closes the menu before it reaches the layer stack.
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const openMenu = (event: MouseEvent): void => {
    event.preventDefault();
    setOpen(true);
  };

  const assign = (): void => {
    setOpen(false);
    send({ type: 'room:assign', slot });
  };

  const token = (() => {
    if (!room) {
      return (
        <button type="button" className="room-token room-token-empty" onClick={assign} title={`+ add a room: assign a folder to room ${slot + 1}`}>
          <Lamp status="idle" size={13} />
          <span className="room-token-text">
            <span className="room-token-name">closed wing</span>
            <span className="room-token-line room-token-add">
              <span className="add-long">+ add a room</span>
              <span className="add-short">+ Room</span>
            </span>
          </span>
          <kbd className="key-chip">{slot + 1}</kbd>
        </button>
      );
    }
    const { status, line } = roomLine(snapshot, room);
    const style = { '--lamp': STATUS_COLOURS[status] } as CSSProperties;
    return (
      <button
        type="button"
        className={`room-token room-token-${status}${room.missing ? ' room-token-closed' : ''}`}
        style={style}
        onClick={() => onFocusRoom(room)}
        title={`Focus ${room.name} (${slot + 1})${room.external || room.missing ? `\n${room.path}` : ''}`}
      >
        <Lamp status={status} size={13} />
        <span className="room-token-text">
          <span className="room-token-name">{room.name}</span>
          <span className="room-token-line">{line}</span>
        </span>
        <kbd className="key-chip">{slot + 1}</kbd>
      </button>
    );
  })();

  return (
    <div className={`room-slot ui-layer${room ? '' : ' room-slot-empty'}`} ref={wrap} onContextMenu={openMenu}>
      {token}
      <button
        type="button"
        className="room-slot-more"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Room ${slot + 1} menu`}
        title={`Room ${slot + 1} menu`}
        onClick={() => setOpen((was) => !was)}
      >
        <DotsIcon />
      </button>
      {open ? (
        <div className="menu room-slot-menu" role="menu">
          <p className="section-label menu-label">Room {slot + 1}</p>
          {room ? (
            <p className="menu-path" title={room.path}>
              {room.path}
            </p>
          ) : (
            <p className="menu-empty">No folder yet.</p>
          )}
          {room?.missing ? <p className="menu-note">This folder is gone, so the room is closed.</p> : null}
          <hr className="menu-rule" />
          <button type="button" role="menuitem" className="menu-item" onClick={assign}>
            Assign folder&hellip;
          </button>
          {room ? (
            <button
              type="button"
              role="menuitem"
              className="menu-item menu-item-danger"
              onClick={() => {
                setOpen(false);
                send({ type: 'room:clear', slot });
              }}
            >
              Clear room
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                setOpen(false);
                onNewRoomFolder();
              }}
            >
              New room folder&hellip;
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
