// The task board: a corkboard for one room. Notes pinned to it wait in the queue, sit at the table
// or are done. The form on the right pins a new note, with an engine, a mode, a persona and an
// optional reviewer.

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { send } from '../bridge';
import { playSound } from '../audio/sounds';
import { isStillWorking } from '../../shared/status';
import type { Engine, Note, NoteMode, Room, Session, Snapshot, SpecType } from '../../shared/types';
import { taskPrompt, type SpecModel, type SpecTask } from '../../shared/specModel';
import { CloseIcon } from './glyphs';
import { useFocusTrap } from './hooks';
import { nameOf, workingCount } from '../../shared/roomText';
import { effortOptions } from '../../shared/models';
import { ModelSelect } from './ModelSelect';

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

/** Most unchecked spec tasks the "From your specs" section lists. */
const SPEC_TASK_LIMIT = 6;

/** The Spec_Link of a note. Same shape as the `specLink` of note:create in protocol.ts. */
interface SpecLink {
  spec: string;
  lineIndex: number;
  title: string;
}

/** A spec task that Load put into the note form. Each Load makes a new object. */
interface SpecLoad {
  title: string;
  /** The note's prompt: the title, the detail bullets and the requirement refs. */
  prompt: string;
  specLink: SpecLink;
}

interface SpecOffer {
  spec: SpecModel;
  task: SpecTask;
}

/**
 * Up to six unchecked Leaf_Tasks of the specs, in file order. A Leaf_Task has no sub-tasks. Done
 * and optional tasks are left out. Specs whose readable name matches the room's name come first.
 */
function specOffers(specs: readonly SpecModel[], room: Room): SpecOffer[] {
  // A spec belongs to the room when its readable name or its folder name matches the room's name or folder.
  const roomKeys = new Set([room.name, room.folder.split('/').pop() ?? ''].map((key) => key.toLowerCase()).filter((key) => key !== ''));
  const matches = (spec: SpecModel): boolean => roomKeys.has(spec.name.toLowerCase()) || roomKeys.has(spec.folder.toLowerCase());
  const ordered = [...specs].sort((a, b) => Number(matches(b)) - Number(matches(a)));
  const offers: SpecOffer[] = [];
  for (const spec of ordered) {
    const parents = new Set(spec.tasks.map((task) => task.parentIndex));
    for (const [index, task] of spec.tasks.entries()) {
      if (offers.length === SPEC_TASK_LIMIT) {
        return offers;
      }
      if (task.status !== 'done' && !task.optional && !parents.has(index)) {
        offers.push({ spec, task });
      }
    }
  }
  return offers;
}

/** A to-do item given to this room: it fills the note form, and the note it makes is linked to the item. */
export interface BoardPrefill {
  title: string;
  prompt: string;
  todoLink: { id: string };
}

interface TaskBoardProps {
  snapshot: Snapshot;
  roomId: string;
  prefill?: BoardPrefill;
  onClose: () => void;
  /** Opens the dossier for the agent of a note. The board closes first. */
  onOpenDossier: (sessionId: string) => void;
}

export function TaskBoard({ snapshot, roomId, prefill, onClose, onOpenDossier }: TaskBoardProps) {
  const room = snapshot.rooms.find((candidate) => candidate.id === roomId);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
  // Opening the board checks Kiro CLI and the personas again.
  useEffect(() => {
    send({ type: 'engines:refresh' });
  }, []);
  // The spec task last loaded with Load. NoteForm copies it into its fields once.
  const [loaded, setLoaded] = useState<SpecLoad | undefined>(undefined);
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
  const offers = specOffers(snapshot.specs, room);

  const loadSpecTask = (offer: SpecOffer): void => {
    setLoaded({
      title: offer.task.title,
      prompt: taskPrompt(offer.task),
      specLink: { spec: offer.spec.folder, lineIndex: offer.task.lineIndex, title: offer.task.title },
    });
  };

  return (
    <div className="backdrop ui-layer" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="board" role="dialog" aria-modal="true" aria-label={`Task board of ${room.name}`} ref={box}>
        <header className="board-head">
          <div>
            <h2 className="board-title">Task board</h2>
            <p className="board-room">{room.name}/</p>
            {room.external || room.missing ? (
              <p className="board-path" title={room.path}>
                {room.path}
              </p>
            ) : null}
          </div>
          <button type="button" className="icon-close" aria-label="Close the task board" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>

        {room.missing ? (
          <div className="board-closed" role="status">
            <p>
              This room is closed. Its folder is gone, so no agent can start here. Your notes wait until you give the room a folder.
            </p>
            <button type="button" className="button-outline" onClick={() => send({ type: 'room:assign', slot: room.slot })}>
              Assign a folder&hellip;
            </button>
          </div>
        ) : null}

        <div className="board-body">
          <div className="cork">
            <CorkSection title="Waiting in the queue" count={queued.length} empty="Nothing is waiting. Pin a note from the right.">
              {queued.map((note) => (
                <Slip key={note.id} note={note}>
                  <div className="slip-actions">
                    <button
                      type="button"
                      className="button-paper"
                      onClick={() => {
                        playSound('chalk-pin');
                        send({ type: 'note:start', noteId: note.id });
                      }}
                    >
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

            {offers.length > 0 ? (
              <CorkSection title="From your specs" count={offers.length} empty="No unchecked tasks.">
                {offers.map((offer) => (
                  <SpecOfferSlip key={`${offer.spec.folder}:${offer.task.lineIndex}`} offer={offer} onLoad={loadSpecTask} />
                ))}
              </CorkSection>
            ) : null}
          </div>

          <NoteForm key={room.id} snapshot={snapshot} room={room} loaded={loaded} prefill={prefill} onClose={onClose} />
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
        {note.engine === 'demo' ? 'Demo' : 'Kiro CLI'} &middot; {note.mode === 'spec' ? `spec-driven${note.specType !== undefined && note.specType !== 'ask' ? ` \u00b7 ${note.specType}` : ''}` : 'default'}
        {note.engine === 'kiro-cli' && note.model ? ` \u00b7 ${note.model}` : ''}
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

function SpecOfferSlip({ offer, onLoad }: { offer: SpecOffer; onLoad: (offer: SpecOffer) => void }) {
  const { spec, task } = offer;
  return (
    <div className="slip">
      <span className="pin" aria-hidden="true" />
      <p className="slip-title">{task.title}</p>
      <p className="slip-meta">
        {spec.name}
        {task.number !== undefined ? ` \u00b7 task ${task.number}` : ''}
      </p>
      <div className="slip-actions">
        <button type="button" className="button-paper" aria-label={`Load task: ${task.title}`} onClick={() => onLoad(offer)}>
          Load
        </button>
      </div>
    </div>
  );
}

function NoteForm({
  snapshot,
  room,
  loaded,
  prefill,
  onClose,
}: {
  snapshot: Snapshot;
  room: Room;
  loaded: SpecLoad | undefined;
  prefill: BoardPrefill | undefined;
  onClose: () => void;
}) {
  const firstEngine: Engine = snapshot.engines.find((info) => info.available)?.engine ?? 'demo';
  const [title, setTitle] = useState(prefill?.title ?? '');
  const [prompt, setPrompt] = useState(prefill?.prompt ?? '');
  // Set when a to-do was given to this room. The note made from this form is linked to it, once.
  const [todoLink, setTodoLink] = useState<BoardPrefill['todoLink'] | undefined>(prefill?.todoLink);
  // The engine the user picked. Until they pick one, the first engine that is ready is used, so a
  // Kiro CLI check that ends after the board opens still takes effect.
  const [picked, setPicked] = useState<Engine | null>(null);
  const engine: Engine = snapshot.engines.some((info) => info.engine === picked && info.available) ? (picked as Engine) : firstEngine;
  const [mode, setMode] = useState<NoteMode>(snapshot.config.defaultMode);
  const [specType, setSpecType] = useState<SpecType>('ask');
  const [persona, setPersona] = useState('');
  const [review, setReview] = useState(false);
  const [reviewer, setReviewer] = useState(DEFAULT_REVIEWER);
  // '' means the defaultModel setting, and for the reviewer, the builder's model.
  const [model, setModel] = useState('');
  const [effort, setEffort] = useState('');
  const [reviewerModel, setReviewerModel] = useState('');
  const [reviewerEffort, setReviewerEffort] = useState('');
  const [overdrive, setOverdrive] = useState(false);
  // Set by Load. Sent with the note only while the title still matches the task.
  const [specLink, setSpecLink] = useState<SpecLink | undefined>(undefined);
  // The load this form has applied. A load made before the form mounted belongs to another room, so
  // it is not applied here.
  const appliedLoad = useRef(loaded);
  useEffect(() => {
    if (loaded === undefined || loaded === appliedLoad.current) return;
    appliedLoad.current = loaded;
    setTitle(loaded.title);
    setPrompt(loaded.prompt);
    setSpecLink(loaded.specLink);
    setTodoLink(undefined);
  }, [loaded]);

  // kiro-cli reads personas from the folder it runs in: an outside room's own folder, else the workspace.
  const personas = room.external ? (snapshot.personasByRoom[room.id] ?? []) : snapshot.personas;
  const max = snapshot.config.maxFocusSlots;
  const full = workingCount(snapshot) >= max;
  const hasPrompt = prompt.trim() !== '';
  const chosenModel = model || snapshot.config.defaultModel;
  const efforts = effortOptions(snapshot.models, chosenModel);
  const effortValue = efforts.includes(effort) ? effort : '';
  // The reviewer has an effort of its own only when it has a model of its own.
  const reviewerEfforts = review && reviewerModel !== '' ? effortOptions(snapshot.models, reviewerModel) : [];
  const reviewerEffortValue = reviewerEfforts.includes(reviewerEffort) ? reviewerEffort : '';
  const reviewers = useMemo(
    () => [DEFAULT_REVIEWER, ...personas.filter((name) => name !== DEFAULT_REVIEWER)],
    [personas],
  );

  const create = (startNow: boolean): void => {
    if (!hasPrompt) return;
    const link = specLink !== undefined && title.trim() === specLink.title ? specLink : undefined;
    playSound('chalk-pin');
    send({
      type: 'note:create',
      roomId: room.id,
      title: title.trim() || undefined,
      prompt: prompt.trim(),
      startNow,
      overdrive,
      engine,
      mode,
      specType: mode === 'spec' ? specType : undefined,
      persona,
      review,
      reviewer,
      model: model || undefined,
      effort: effortValue || undefined,
      reviewerModel: review && reviewerModel !== '' ? reviewerModel : undefined,
      reviewerEffort: reviewerEffortValue || undefined,
      specLink: link,
      todoLink,
    });
    if (startNow) {
      onClose();
    } else {
      setTitle('');
      setPrompt('');
      setSpecLink(undefined);
      setTodoLink(undefined);
    }
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    create(false);
  };

  return (
    <form className="note-form" onSubmit={submit}>
      <h3 className="section-label">Pin a new note</h3>
      {todoLink !== undefined ? (
        <p className="todo-link-note" role="status">
          From your to-do list. Signing this note off ticks it there.
        </p>
      ) : null}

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

      {mode === 'spec' ? (
        <fieldset className="field field-set">
          <legend className="field-label">Spec type</legend>
          <div className="segments">
            {(
              [
                ['ask', 'Ask me'],
                ['feature', 'Feature'],
                ['bugfix', 'Bugfix'],
                ['quick', 'Quick spec'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`segment${specType === value ? ' segment-on' : ''}`}
                aria-pressed={specType === value}
                onClick={() => setSpecType(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="field-hint">
            {specType === 'ask'
              ? 'Kiro asks whether it is a feature or a bugfix, and you answer on a card.'
              : 'Kiro\u2019s opening questions are answered for you. You still approve each phase.'}
          </p>
        </fieldset>
      ) : null}

      <label className="field">
        <span className="field-label">Persona</span>
        <select className="input" value={persona} onChange={(event) => setPersona(event.target.value)}>
          <option value="">Default agent</option>
          {personas.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>

      <div className="field-row">
        <label className="field field-grow">
          <span className="field-label">
            Model{snapshot.modelsDemo ? <span className="demo-tag">demo</span> : null}
          </span>
          <ModelSelect
            models={snapshot.models}
            value={chosenModel}
            label="Model"
            onChange={(value) => {
              setModel(value);
              setEffort('');
            }}
          />
        </label>
        {efforts.length > 0 ? (
          <label className="field field-grow">
            <span className="field-label">Effort</span>
            <select className="input" aria-label="Effort" value={effortValue} onChange={(event) => setEffort(event.target.value)}>
              <option value="">Default</option>
              {efforts.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {engine === 'demo' && !snapshot.modelsDemo ? <p className="field-hint">A demo agent uses no model and no credits.</p> : null}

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
        <ModelSelect
          models={snapshot.models}
          value={reviewerModel}
          label="Reviewer model"
          blankLabel="Same model as builder"
          disabled={!review}
          className="input input-small"
          onChange={(value) => {
            setReviewerModel(value);
            setReviewerEffort('');
          }}
        />
        {reviewerEfforts.length > 0 ? (
          <select
            className="input input-small"
            aria-label="Reviewer effort"
            value={reviewerEffortValue}
            onChange={(event) => setReviewerEffort(event.target.value)}
          >
            <option value="">Default effort</option>
            {reviewerEfforts.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
        ) : null}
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
        <button type="submit" className="button-outline" disabled={!hasPrompt || room.missing}>
          Pin to Queue
        </button>
        <button
          type="button"
          className="button-candle"
          disabled={!hasPrompt || room.missing || (full && !overdrive)}
          onClick={() => create(true)}
        >
          Pin &amp; Summon
        </button>
      </div>
    </form>
  );
}
