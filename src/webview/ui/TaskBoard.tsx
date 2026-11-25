// The task board: a corkboard for one room. Notes pinned to it wait in the queue, sit at the table
// or are done. The form on the right pins a new note, with an engine, a mode, a persona and an
// optional reviewer.

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { send } from '../bridge';
import { isStillWorking } from '../../shared/status';
import type { Engine, Note, NoteMode, Room, Session, Snapshot } from '../../shared/types';
import { CloseIcon } from './glyphs';
import { useFocusTrap } from './hooks';
import { nameOf, workingCount } from '../../shared/roomText';

const IDEAS: ReadonlyArray<{ label: string; prompt: string }> = [
  {
    label: 'Write a README section',
    prompt: 'Write a short README section describing what the code in this folder does and how to use it.',
  },
  {
    label: 'Add a small test',
    prompt: 'Add one small, focused test for the most important function in this folder.',
  },
  {
    label: 'Tidy up this folder',
    prompt: 'Tidy up this folder: remove dead code and unused files, and fix unclear names. Do not change behaviour.',
  },
];

const DEFAULT_REVIEWER = 'semantic_reviewer';

interface TaskBoardProps {
  snapshot: Snapshot;
  roomId: string;
  onClose: () => void;
  /** Opens the dossier for the agent of a note. The board closes first. */
  onOpenDossier: (sessionId: string) => void;
}

export function TaskBoard({ snapshot, roomId, onClose, onOpenDossier }: TaskBoardProps) {
  const room = snapshot.rooms.find((candidate) => candidate.id === roomId);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
  // Opening the board checks Kiro CLI and the personas again.
  useEffect(() => {
    send({ type: 'engines:refresh' });
  }, []);
  if (!room) return null;

  const notes = snapshot.notes.filter((note) => note.roomId === roomId);
  const sessionOf = (note: Note): Session | undefined => snapshot.sessions.find((s) => s.id === note.sessionId);
  const queued = notes.filter((note) => note.state === 'queued');
  const started = notes.filter((note) => note.state === 'started');
  const atWork = started.filter((note) => {
    const session = sessionOf(note);
    return session !== undefined && isStillWorking(session.state);
  });
  const finished = started.filter((note) => !atWork.includes(note));
  const signedOff = notes.filter((note) => note.state === 'signed-off').slice(-3);

  return (
    <div className="backdrop ui-layer" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="board" role="dialog" aria-modal="true" aria-label={`Task board of ${room.name}`} ref={box}>
        <header className="board-head">
          <div>
            <h2 className="board-title">Task board</h2>
            <p className="board-room">{room.name}/</p>
          </div>
          <button type="button" className="icon-close" aria-label="Close the task board" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>

        <div className="board-body">
          <div className="cork">
            <CorkSection title="Waiting in the queue" count={queued.length} empty="Nothing is waiting. Pin a note from the right.">
              {queued.map((note) => (
                <Slip key={note.id} note={note}>
                  <div className="slip-actions">
                    <button type="button" className="button-paper" onClick={() => send({ type: 'note:start', noteId: note.id })}>
                      Start now
                    </button>
                    <button type="button" className="button-paper button-paper-deny" onClick={() => send({ type: 'note:delete', noteId: note.id })}>
                      Remove
                    </button>
                  </div>
                </Slip>
              ))}
            </CorkSection>

            <CorkSection title="At the table" count={atWork.length} empty="No familiar is working here.">
              {atWork.map((note) => (
                <ActiveSlip key={note.id} note={note} session={sessionOf(note)} onOpen={onOpenDossier} />
              ))}
            </CorkSection>

            <CorkSection title="Done" count={finished.length + signedOff.length} empty="Nothing has finished yet.">
              {finished.map((note) => (
                <ActiveSlip key={note.id} note={note} session={sessionOf(note)} onOpen={onOpenDossier} done />
              ))}
              {signedOff.map((note) => (
                <Slip key={note.id} note={note} faded>
                  <p className="slip-meta">Signed off</p>
                </Slip>
              ))}
            </CorkSection>

            <CorkSection title="From your specs" count={0} empty="No specs yet. Unchecked tasks from .kiro/specs will be pinned here." />
          </div>

          <NoteForm key={room.id} snapshot={snapshot} room={room} onClose={onClose} />
        </div>
      </div>
    </div>
  );
}

function CorkSection({
  title,
  empty,
  count,
  children,
}: {
  title: string;
  empty: string;
  count: number;
  children?: ReactNode;
}) {
  return (
    <section className="cork-section">
      <h3 className="section-label cork-label">{title}</h3>
      {count === 0 ? <p className="cork-empty">{empty}</p> : <div className="cork-notes">{children}</div>}
    </section>
  );
}

function Slip({ note, faded, children }: { note: Note; faded?: boolean; children?: ReactNode }) {
  return (
    <div className={`slip${faded ? ' slip-faded' : ''}`}>
      <span className="pin" aria-hidden="true" />
      <p className="slip-title">{note.title}</p>
      <p className="slip-meta">
        {note.engine === 'demo' ? 'Demo' : 'Kiro CLI'} &middot; {note.mode === 'spec' ? 'spec-driven' : 'default'}
        {note.review ? ' \u00b7 then review' : ''}
        {note.overdrive ? ' \u00b7 overdrive' : ''}
      </p>
      {children}
    </div>
  );
}

function ActiveSlip({
  note,
  session,
  done,
  onOpen,
}: {
  note: Note;
  session: Session | undefined;
  done?: boolean;
  onOpen: (sessionId: string) => void;
}) {
  const sessionId = session?.id;
  return (
    <button
      type="button"
      className={`slip slip-button${done ? ' slip-done' : ''}`}
      disabled={sessionId === undefined}
      onClick={() => sessionId && onOpen(sessionId)}
    >
      <span className="pin" aria-hidden="true" />
      <span className="slip-title">{note.title}</span>
      <span className="slip-meta">
        {sessionId ? `${nameOf(sessionId)} \u00b7 ${done ? 'ready for review' : session?.statusLine || 'at work'}` : 'no agent'}
      </span>
    </button>
  );
}

function NoteForm({ snapshot, room, onClose }: { snapshot: Snapshot; room: Room; onClose: () => void }) {
  const firstEngine: Engine = snapshot.engines.find((info) => info.available)?.engine ?? 'demo';
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  // The engine the user picked. Until they pick one, the first engine that is ready is used, so a
  // Kiro CLI check that ends after the board opens still takes effect.
  const [picked, setPicked] = useState<Engine | null>(null);
  const engine: Engine = snapshot.engines.some((info) => info.engine === picked && info.available) ? (picked as Engine) : firstEngine;
  const [mode, setMode] = useState<NoteMode>(snapshot.config.defaultMode);
  const [persona, setPersona] = useState('');
  const [review, setReview] = useState(false);
  const [reviewer, setReviewer] = useState(DEFAULT_REVIEWER);
  const [overdrive, setOverdrive] = useState(false);

  const max = snapshot.config.maxFocusSlots;
  const full = workingCount(snapshot) >= max;
  const hasPrompt = prompt.trim() !== '';
  const reviewers = useMemo(
    () => [DEFAULT_REVIEWER, ...snapshot.personas.filter((name) => name !== DEFAULT_REVIEWER)],
    [snapshot.personas],
  );

  const create = (startNow: boolean): void => {
    if (!hasPrompt) return;
    send({
      type: 'note:create',
      roomId: room.id,
      title: title.trim() || undefined,
      prompt: prompt.trim(),
      startNow,
      overdrive,
      engine,
      mode,
      persona,
      review,
      reviewer,
    });
    if (startNow) {
      onClose();
    } else {
      setTitle('');
      setPrompt('');
    }
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    create(false);
  };

  return (
    <form className="note-form" onSubmit={submit}>
      <h3 className="section-label">Pin a new note</h3>

      <div className="chips" role="group" aria-label="Quick ideas">
        {IDEAS.map((idea) => (
          <button key={idea.label} type="button" className="chip" onClick={() => setPrompt(idea.prompt)}>
            {idea.label}
          </button>
        ))}
      </div>

      <label className="field">
        <span className="field-label">Title (optional)</span>
        <input className="input" type="text" maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>

      <label className="field">
        <span className="field-label">Instructions</span>
        <textarea
          className="input input-area"
          rows={5}
          autoFocus
          placeholder={`What should the familiar do in ${room.name}/?`}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
        />
      </label>

      <div className="field-row">
        <fieldset className="field field-set">
          <legend className="field-label">Engine</legend>
          <div className="segments">
            {snapshot.engines.map((info) => (
              <button
                key={info.engine}
                type="button"
                className={`segment${engine === info.engine ? ' segment-on' : ''}`}
                aria-pressed={engine === info.engine}
                disabled={!info.available}
                onClick={() => setPicked(info.engine)}
              >
                {info.engine === 'demo' ? 'Demo' : 'Kiro CLI'}
                {info.note !== '' ? <small> {info.note}</small> : null}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="field field-set">
          <legend className="field-label">Mode</legend>
          <div className="segments">
            {(['default', 'spec'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className={`segment${mode === value ? ' segment-on' : ''}`}
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
              >
                {value === 'default' ? 'Default' : 'Spec-driven'}
              </button>
            ))}
          </div>
        </fieldset>
      </div>

      <label className="field">
        <span className="field-label">Persona</span>
        <select className="input" value={persona} onChange={(event) => setPersona(event.target.value)}>
          <option value="">Default agent</option>
          {snapshot.personas.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>

      <div className="field-row field-row-center">
        <label className="check">
          <input type="checkbox" checked={review} onChange={(event) => setReview(event.target.checked)} />
          <span className="check-box" aria-hidden="true" />
          <span>Build &rarr; Review</span>
        </label>
        <select
          className="input input-small"
          aria-label="Reviewer"
          disabled={!review}
          value={reviewer}
          onChange={(event) => setReviewer(event.target.value)}
        >
          {reviewers.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>

      {full ? (
        <div className="rule-of-four" role="status">
          <p>
            All {max} seats are busy. Pin it to the queue and it starts when one frees.
          </p>
          <label className="check">
            <input type="checkbox" checked={overdrive} onChange={(event) => setOverdrive(event.target.checked)} />
            <span className="check-box" aria-hidden="true" />
            <span>Overdrive: start anyway</span>
          </label>
        </div>
      ) : null}

      <div className="form-actions">
        <button type="button" className="button-ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="button-outline" disabled={!hasPrompt}>
          Pin to Queue
        </button>
        <button
          type="button"
          className="button-candle"
          disabled={!hasPrompt || (full && !overdrive)}
          onClick={() => create(true)}
        >
          Pin &amp; Summon
        </button>
      </div>
    </form>
  );
}
