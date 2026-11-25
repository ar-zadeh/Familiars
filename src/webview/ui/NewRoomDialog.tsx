// A small dialog that asks for the name of a new room folder.

import { useRef, useState, type FormEvent } from 'react';
import { send } from '../bridge';
import { CloseIcon } from './glyphs';
import { useFocusTrap } from './hooks';

export function NewRoomDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
  const trimmed = name.trim();

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (trimmed === '') return;
    send({ type: 'room:create', name: trimmed });
    onClose();
  };

  return (
    <div className="backdrop ui-layer" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label="New room folder" ref={box}>
        <button type="button" className="icon-close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
        <h2 className="dialog-title">New room folder</h2>
        <p className="dialog-hint">A folder with this name is made in the workspace, and it opens as a room.</p>
        <form onSubmit={submit}>
          <label className="field">
            <span className="field-label">Folder name</span>
            <input
              className="input input-mono"
              type="text"
              autoFocus
              maxLength={60}
              placeholder="for example docs"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className="dialog-actions">
            <button type="button" className="button-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button-candle" disabled={trimmed === ''}>
              Open the room
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
