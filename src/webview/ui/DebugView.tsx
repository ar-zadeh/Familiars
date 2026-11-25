// The Debug_View: a plain page that renders the latest snapshot and sends typed messages.
// It holds no studio state. Only the note form fields and the effect log live in React state.

import { useEffect, useState, type FormEvent } from 'react';
import type { HostToWebview } from '../../shared/protocol';
import { isStillWorking, plaqueText, roomStatus, STATUS_COLOURS } from '../../shared/status';
import type { Room, Slot, Snapshot } from '../../shared/types';
import { onMessage, send } from '../bridge';

const EFFECT_LOG_LENGTH = 10;
const SLOTS: readonly Slot[] = [0, 1, 2, 3];

export function DebugView() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [effects, setEffects] = useState<string[]>([]);

  useEffect(() => {
    const stop = onMessage((message: HostToWebview) => {
      if (message.type === 'state:snapshot') {
        setSnapshot(message.state);
        return;
      }
      const line =
        message.type === 'effect:bell' ? `bell rang in room ${message.roomId}` : `toast: ${message.text}`;
      setEffects((previous) => [...previous, line].slice(-EFFECT_LOG_LENGTH));
    });
    // The core builds the Rooms on the first ready and posts a snapshot back.
    send({ type: 'ready' });
    return stop;
  }, []);

  if (snapshot === null) {
    return (
      <section className="debug-view" aria-label="Debug view">
        <p className="debug-muted">Waiting for the studio core.</p>
      </section>
    );
  }

  const { rooms, notes, sessions, stats, config } = snapshot;
  const roomName = (roomId: string | null): string => rooms.find((room) => room.id === roomId)?.name ?? 'no room';
  const sortedRooms = [...rooms].sort((a, b) => a.slot - b.slot);

  return (
    <section className="debug-view" aria-label="Debug view">
      <h1 className="debug-title">Debug view</h1>
      <p className="debug-muted">
        Completed today: {stats.completedToday}. Rule of 4 limit: {config.maxFocusSlots}.
      </p>

      <h2 className="debug-heading">Rooms</h2>
      {sortedRooms.length === 0 ? <p className="debug-muted">No workspace folder.</p> : null}
      <ul className="debug-list">
        {sortedRooms.map((room) => {
          const roomSessions = sessions.filter((session) => session.roomId === room.id);
          const workingCount = roomSessions.filter((session) => isStillWorking(session.state)).length;
          const status = roomStatus(roomSessions);
          return (
            <li key={room.id} className="debug-row">
              <span className="debug-swatch" style={{ background: STATUS_COLOURS[status] }} aria-hidden="true" />
              <span className="debug-name">{room.name}</span>
              <span className="debug-muted">
                {' '}
                slot {room.slot}, {room.theme}, {room.folder}
              </span>
              <span className="debug-status"> {plaqueText(status, workingCount)}</span>
              <div className="debug-actions">
                <label className="debug-muted">
                  slot{' '}
                  <select
                    className="debug-input"
                    value={room.slot}
                    onChange={(event) => send({ type: 'room:pin', roomId: room.id, slot: Number(event.target.value) as Slot })}
                  >
                    {SLOTS.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="debug-button"
                  onClick={() => send({ type: 'demo:add', roomId: room.id })}
                >
                  Start demo agent
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <NoteForm rooms={sortedRooms} />

      <h2 className="debug-heading">Notes</h2>
      {notes.length === 0 ? <p className="debug-muted">No notes yet.</p> : null}
      <ul className="debug-list">
        {notes.map((note) => (
          <li key={note.id} className="debug-row">
            <span className="debug-name">{note.title}</span>
            <span className="debug-muted"> in {roomName(note.roomId)}, {note.state}</span>
            {note.overdrive ? <span className="debug-muted"> overdrive</span> : null}
            <div className="debug-actions">
              {note.state === 'queued' ? (
                <button
                  type="button"
                  className="debug-button"
                  onClick={() => send({ type: 'note:start', noteId: note.id })}
                >
                  Start note
                </button>
              ) : null}
              {note.state === 'started' ? (
                <button
                  type="button"
                  className="debug-button"
                  onClick={() => send({ type: 'note:signoff', noteId: note.id })}
                >
                  Sign off
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      <h2 className="debug-heading">Sessions</h2>
      {sessions.length === 0 ? <p className="debug-muted">No sessions.</p> : null}
      <ul className="debug-list">
        {sessions.map((session) => (
          <li key={session.id} className="debug-row">
            <span className="debug-name">{session.task}</span>
            <span className="debug-muted">
              {' '}
              {session.runner} in {roomName(session.roomId)}
            </span>
            <div className="debug-state">
              state: {session.state}. {session.statusLine}
            </div>
            {session.touched.length > 0 ? (
              <div className="debug-muted">files: {session.touched.join(', ')}</div>
            ) : null}
            {session.state === 'waiting-approval' ? (
              <div className="debug-approval">
                <span>Allow {session.pendingApproval?.command ?? 'this command'}?</span>
                <div className="debug-actions">
                  <button
                    type="button"
                    className="debug-button"
                    onClick={() => send({ type: 'approval:answer', sessionId: session.id, allow: true })}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="debug-button debug-button-deny"
                    onClick={() => send({ type: 'approval:answer', sessionId: session.id, allow: false })}
                  >
                    Deny
                  </button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      <h2 className="debug-heading">Messages from the host</h2>
      {effects.length === 0 ? <p className="debug-muted">None yet.</p> : null}
      <ul className="debug-list">
        {effects.map((line, index) => (
          <li key={index} className="debug-muted">
            {line}
          </li>
        ))}
      </ul>

      <details className="debug-details">
        <summary>Raw snapshot</summary>
        <pre className="debug-pre">{JSON.stringify(snapshot, null, 2)}</pre>
      </details>
    </section>
  );
}

interface NoteFormProps {
  rooms: readonly Room[];
}

/** Sends note:create. The core sets the title from the prompt when the title is empty. */
function NoteForm({ rooms }: NoteFormProps) {
  const [chosenRoomId, setChosenRoomId] = useState('');
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [startNow, setStartNow] = useState(false);
  const [overdrive, setOverdrive] = useState(false);

  // Falls back to the first room when the chosen room is no longer on the map.
  const roomId = rooms.some((room) => room.id === chosenRoomId) ? chosenRoomId : (rooms[0]?.id ?? '');
  const canSubmit = roomId !== '' && prompt.trim() !== '';

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    send({
      type: 'note:create',
      roomId,
      title: title.trim() || undefined,
      prompt: prompt.trim(),
      startNow,
      overdrive,
    });
    setTitle('');
    setPrompt('');
  }

  return (
    <form className="debug-form" onSubmit={submit}>
      <h2 className="debug-heading">New note</h2>
      <label className="debug-field">
        Room{' '}
        <select className="debug-input" value={roomId} onChange={(event) => setChosenRoomId(event.target.value)}>
          {rooms.map((room) => (
            <option key={room.id} value={room.id}>
              {room.name}
            </option>
          ))}
        </select>
      </label>
      <label className="debug-field">
        Title{' '}
        <input className="debug-input" type="text" value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="debug-field">
        Prompt{' '}
        <textarea
          className="debug-input"
          rows={3}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
        />
      </label>
      <label className="debug-field">
        <input type="checkbox" checked={startNow} onChange={(event) => setStartNow(event.target.checked)} /> Start now
      </label>
      <label className="debug-field">
        <input type="checkbox" checked={overdrive} onChange={(event) => setOverdrive(event.target.checked)} /> Overdrive
      </label>
      <div className="debug-actions">
        <button type="submit" className="debug-button" disabled={!canSubmit}>
          Create note
        </button>
      </div>
    </form>
  );
}
