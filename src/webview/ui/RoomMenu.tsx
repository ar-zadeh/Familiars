// The overflow menu in the top bar: unpinned folders, assigning any folder to a room, a new room folder, a demo agent and the hooks.

import { useEffect, useRef, useState } from 'react';
import { send } from '../bridge';
import type { Slot, Snapshot } from '../../shared/types';
import { DotsIcon } from './glyphs';

type View = { name: 'main' } | { name: 'pin'; folder: string } | { name: 'assign' } | { name: 'demo' };

interface RoomMenuProps {
  snapshot: Snapshot;
  onNewRoomFolder: () => void;
  onCrews?: () => void;
  onWelcome?: () => void;
}

export function RoomMenu({ snapshot, onNewRoomFolder, onCrews, onWelcome }: RoomMenuProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>({ name: 'main' });
  const wrap = useRef<HTMLDivElement>(null);

  const close = (): void => {
    setOpen(false);
    setView({ name: 'main' });
  };

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: PointerEvent): void => {
      if (wrap.current && !wrap.current.contains(event.target as Node)) close();
    };
    // Capture phase, so Esc closes the menu before it reaches the layer stack.
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        close();
      }
    };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const rooms = [...snapshot.rooms].sort((a, b) => a.slot - b.slot);

  return (
    <div className="menu-wrap ui-layer" ref={wrap}>
      <button
        type="button"
        className="bar-button bar-button-icon"
        aria-haspopup="menu"
        aria-expanded={open}
        title="More"
        onClick={() => (open ? close() : setOpen(true))}
      >
        <DotsIcon />
      </button>
      {open ? (
        <div className="menu" role="menu">
          {view.name === 'main' ? (
            <>
              <p className="section-label menu-label">Other folders</p>
              {snapshot.otherFolders.length === 0 ? (
                <p className="menu-empty">Every folder is already a room.</p>
              ) : (
                snapshot.otherFolders.map((folder) => (
                  <button key={folder} type="button" role="menuitem" className="menu-item" onClick={() => setView({ name: 'pin', folder })}>
                    <span className="menu-item-mono">{folder}/</span>
                    <span className="menu-item-hint">pin to a slot</span>
                  </button>
                ))
              )}
              <hr className="menu-rule" />
              <button type="button" role="menuitem" className="menu-item" onClick={() => setView({ name: 'assign' })}>
                Assign folder to a room&hellip;
              </button>
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  close();
                  onNewRoomFolder();
                }}
              >
                New room folder
              </button>
              {onCrews ? (
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => {
                    close();
                    onCrews();
                  }}
                >
                  Crews
                </button>
              ) : null}
              <button type="button" role="menuitem" className="menu-item" onClick={() => setView({ name: 'demo' })}>
                Demo agent
              </button>
              {onWelcome ? (
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => {
                    close();
                    onWelcome();
                  }}
                >
                  Getting started
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  send({ type: 'hooks:connect' });
                  close();
                }}
              >
                Connect Kiro hooks
                {snapshot.hooksStale ? <span className="menu-hint"> &middot; reconnect to see chat questions</span> : null}
              </button>
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  send({ type: 'hooks:remove' });
                  close();
                }}
              >
                Remove Kiro hooks
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={snapshot.prefs.reducedMotion}
                className="menu-item"
                onClick={() => {
                  send({ type: 'prefs:set', reducedMotion: !snapshot.prefs.reducedMotion });
                  close();
                }}
              >
                <span>Reduced motion</span>
                <span className="menu-item-hint">{snapshot.prefs.reducedMotion ? 'on' : 'off'}</span>
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={snapshot.prefs.brighterHouse}
                className="menu-item"
                onClick={() => {
                  send({ type: 'prefs:set', brighterHouse: !snapshot.prefs.brighterHouse });
                  close();
                }}
              >
                <span>Brighter house</span>
                <span className="menu-item-hint">{snapshot.prefs.brighterHouse ? 'on' : 'off'}</span>
              </button>
            </>
          ) : view.name === 'assign' ? (
            <>
              <p className="section-label menu-label">Assign a folder to</p>
              {([0, 1, 2, 3] as const).map((slot: Slot) => {
                const holder = rooms.find((room) => room.slot === slot);
                return (
                  <button
                    key={slot}
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={() => {
                      send({ type: 'room:assign', slot });
                      close();
                    }}
                  >
                    <span>
                      <kbd className="key-chip">{slot + 1}</kbd> {holder ? `replaces ${holder.name}` : 'free slot'}
                    </span>
                  </button>
                );
              })}
              <hr className="menu-rule" />
              <button type="button" className="menu-item menu-back" onClick={() => setView({ name: 'main' })}>
                Back
              </button>
            </>
          ) : view.name === 'pin' ? (
            <>
              <p className="section-label menu-label">Pin {view.folder}/ into</p>
              {([0, 1, 2, 3] as const).map((slot: Slot) => {
                const holder = rooms.find((room) => room.slot === slot);
                return (
                  <button
                    key={slot}
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={() => {
                      send({ type: 'room:pin-folder', folder: view.folder, slot });
                      close();
                    }}
                  >
                    <span>
                      <kbd className="key-chip">{slot + 1}</kbd> {holder ? `replaces ${holder.name}` : 'free slot'}
                    </span>
                  </button>
                );
              })}
              <hr className="menu-rule" />
              <button type="button" className="menu-item menu-back" onClick={() => setView({ name: 'main' })}>
                Back
              </button>
            </>
          ) : (
            <>
              <p className="section-label menu-label">Demo agent in</p>
              {rooms.length === 0 ? <p className="menu-empty">Assign a folder to a room first.</p> : null}
              {rooms.map((room) => (
                <button
                  key={room.id}
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => {
                    send({ type: 'demo:add', roomId: room.id });
                    close();
                  }}
                >
                  <span className="menu-item-mono">{room.name}/</span>
                </button>
              ))}
              <hr className="menu-rule" />
              <button type="button" className="menu-item menu-back" onClick={() => setView({ name: 'main' })}>
                Back
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
