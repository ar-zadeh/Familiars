// A small dialog that asks for the name of a new room folder.

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { onMessage, send } from '../bridge';
import { CloseIcon } from './glyphs';
import { useFocusTrap } from './hooks';

export function NewRoomDialog({ onClose, workspaceName }: { onClose: () => void; workspaceName: string }) {
  const [name, setName] = useState('');
  /** The absolute folder chosen to create it in. Empty means the workspace root. */
  const [parent, setParent] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
  const trimmed = name.trim();
  const hasWorkspace = workspaceName !== '';

  // The folder the native picker returned.
  useEffect(
    () =>
      onMessage((message) => {
        if (message.type === 'folder:picked' && message.purpose === 'new-room-parent') setParent(message.path);
      }),
    [],
  );

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (trimmed === '' || (parent === '' && !hasWorkspace)) return;
    send({ type: 'room:create', name: trimmed, parent: parent === '' ? undefined : parent });
    onClose();
  };

  return (
    <div className="backdrop ui-layer" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label="New room folder" ref={box}>
        <button type="button" className="icon-close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
        <h2 className="dialog-title">New room folder</h2>
        <p className="dialog-hint">A folder with this name is made where you choose, and it opens as a room.</p>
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
          <div className="field">
            <span className="field-label">Create it in</span>
            <div className="field-row field-row-center">
              <span className="input input-mono input-readonly" title={parent === '' ? workspaceName : parent}>
                {parent !== '' ? parent : hasWorkspace ? `${workspaceName} (the workspace root)` : 'Choose a folder'}
              </span>
              <button type="button" className="button-ghost" onClick={() => send({ type: 'folder:pick', purpose: 'new-room-parent' })}>
                Choose&hellip;
              </button>
            </div>
            {parent !== '' && hasWorkspace ? (
              <button type="button" className="link-button" onClick={() => setParent('')}>
                Use the workspace root instead
              </button>
            ) : null}
          </div>
          <div className="dialog-actions">
            <button type="button" className="button-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button-candle" disabled={trimmed === '' || (parent === '' && !hasWorkspace)}>
              Open the room
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
