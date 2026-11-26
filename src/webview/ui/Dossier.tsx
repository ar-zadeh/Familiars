// The dossier: a 392 px drawer for one familiar. Who it is, what it was asked, how full its
// context window is, what it changed, and the buttons to answer it.

import { useEffect, useState, type FormEvent } from 'react';
import { send } from '../bridge';
import { playSound } from '../audio/sounds';
import { isStillWorking, roomStatus, STATUS_COLOURS } from '../../shared/status';
import type { PendingApproval, Runner, Session, Snapshot } from '../../shared/types';
import { contextFill } from '../engine/placement';
import { BurningCandle, CloseIcon, Lamp } from './glyphs';
import { Portrait } from './Portrait';
import { personaOf, tagName } from '../../shared/costumes';
import { agentName, nameOf, plainText, sessionLabel } from '../../shared/roomText';
import { StageLine } from './StageLine';
import { ModelSelect } from './ModelSelect';
import { effortOptions, sessionModelLine } from '../../shared/models';
import type { ModelInfo } from '../../shared/types';
import { CrowBadge } from './crowGlyph';
import { Markdown } from './Markdown';
import { PhaseStrip } from './PhaseStrip';
import { QuestionPanel } from './QuestionPanel';
import { clipAtWord } from '../../shared/markdown';
import type { Finding } from '../../shared/verdict';
import type { ChangedFile } from '../../shared/review';
import type { CSSProperties } from 'react';

const RUNNER_LABEL: Record<Runner, string> = {
  'kiro-cli': 'Kiro CLI',
  'kiro-hook': 'Kiro IDE',
  demo: 'Demo',
};

/** The request text of a pending approval: its action, or "run <command>" for demo approvals. */
function approvalText(pending: PendingApproval | undefined): string {
  if (pending === undefined) return 'continue';
  return plainText(pending.action ?? `run ${pending.command}`);
}

interface DossierProps {
  snapshot: Snapshot;
  sessionId: string;
  onClose: () => void;
  /** Opens the Grimoire, on the spec when one is named. */
  onOpenSpec: (spec?: string) => void;
}

export function Dossier({ snapshot, sessionId, onClose, onOpenSpec }: DossierProps) {
  const session = snapshot.sessions.find((candidate) => candidate.id === sessionId);
  const [undoArmed, setUndoArmed] = useState(false);
  // The findings that are ticked, by index. null means all of them, which is the starting point of each report.
  const [ticked, setTicked] = useState<ReadonlySet<number> | null>(null);
  const reportText = session?.report;
  useEffect(() => setTicked(null), [reportText, sessionId]);
  // A session that is signed off leaves the snapshot, and its dossier closes.
  useEffect(() => {
    if (!session) onClose();
  }, [session, onClose]);
  if (!session) return null;

  const { persona, reviewer } = personaOf(snapshot.notes, session.id);
  const crew = session.crew;
  // The Night Workshop has no diff, Undo, review, follow-up or sign-off: its scope is its own workbench.
  const isNight = session.night === true;
  const name = crew ? crew.crewName : tagName(nameOf(session.id), reviewer);
  const askerName = agentName(session);
  const room = snapshot.rooms.find((candidate) => candidate.id === session.roomId);
  const note = snapshot.notes.find((candidate) => candidate.sessionId === session.id);
  // A reviewer looked at another agent's work, so its changes are that agent's.
  const builderId = reviewer ? note?.handoffFrom : undefined;
  const builder = builderId !== undefined ? snapshot.sessions.find((candidate) => candidate.id === builderId) : undefined;
  const builderName = builderId !== undefined ? nameOf(builderId) : '';
  const owner: Session | undefined = reviewer ? builder : session;
  const verdict = reviewer ? session.verdict : undefined;  const status = roomStatus([session]);
  const working = isStillWorking(session.state);
  // A failed run has stopped. It takes a follow-up, Undo, a reviewer or a dismissal.
  const errored = session.state === 'error-recovery';
  const waiting = session.state === 'waiting-approval';
  const fill = contextFill(session);

  const review = owner?.review;
  const ownerDiff = owner?.diff ?? {};
  const ownerTouched = owner?.touched ?? [];
  // A finished session lists what the host found. Before that, the files the agent reported.
  const changed: ChangedFile[] = review ? review.files : [];
  const reported = Object.keys(ownerDiff);
  for (const file of ownerTouched) {
    if (!reported.includes(file)) reported.push(file);
  }
  const fileCount = review ? changed.length : reported.length;
  const counted = review ? changed.filter((file) => file.counted) : [];
  const added = review ? counted.reduce((sum, file) => sum + file.added, 0) : Object.values(ownerDiff).reduce((sum, d) => sum + d.added, 0);
  const removed = review ? counted.reduce((sum, file) => sum + file.removed, 0) : Object.values(ownerDiff).reduce((sum, d) => sum + d.removed, 0);
  const collecting = review?.collecting === true;
  const modelLine = sessionModelLine(session, snapshot.models);
  const crewReport = crew ? plainText(crew.report) : '';
  // The first line is all the log keeps. The whole answer is on the session.
  const report = crew ? crewReport : plainText(session.log.length > 0 ? session.log[session.log.length - 1] : session.statusLine);
  const fullReport = crew ? '' : (session.report ?? '');
  const taskFull = note?.title ?? session.task;
  const findings: readonly Finding[] = verdict?.findings ?? [];
  const chosen = findings.map((_, index) => index).filter((index) => ticked === null || ticked.has(index));
  // The reviewer of a builder: the one that took its work, or the one whose findings it is fixing.
  const reviewerId = note?.fixOf?.reviewer ?? snapshot.notes.find((candidate) => candidate.handoffFrom === session.id)?.sessionId;
  const reviewerName = reviewerId !== undefined ? nameOf(reviewerId) : 'the reviewer';
  const toggle = (index: number): void => {
    const next = new Set(chosen);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    setTicked(next);
  };  return (
    <aside className="dossier ui-layer" role="complementary" aria-label={`Dossier of ${name}`}>
      <header className="dossier-head">
        <Portrait sessionId={session.id} persona={persona} />
        <div className="dossier-who">
          <h2 className="dossier-name">{name}</h2>
          {crew ? (
            <p className="dossier-role">Crew &middot; {plainText(crew.scopeLabel)} &middot; {RUNNER_LABEL[session.runner]}</p>
          ) : (
          <p className="dossier-role">
            {reviewer ? 'Reviewer' : 'Builder'}{persona ? <> &middot; {persona}</> : null} &middot; {room ? room.name : 'no room'}/ &middot; {RUNNER_LABEL[session.runner]}
          </p>
          )}
          {modelLine !== undefined ? <p className="dossier-model">{modelLine}</p> : null}
          {crew ? (
            <div className="crew-badges" aria-hidden="true">
              {crew.stages.map((stage, i) => (
                <CrowBadge key={i} role={stage.role} size={18} />
              ))}
            </div>
          ) : null}
          <span className="pill" style={{ '--lamp': STATUS_COLOURS[status] } as CSSProperties}>
            <Lamp status={status} size={10} />
            {sessionLabel(status)}
          </span>
          {verdict ? (
            <span className={`verdict-chip verdict-`}>
              {verdict.verdict === 'approve'
                ? 'Approved'
                : `Changes needed${findings.length > 0 ? ` \u00b7 ${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}` : ''}`}
            </span>
          ) : null}
        </div>
        <button type="button" className="icon-close" aria-label="Close the dossier" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>

      <div className="dossier-body">
        {session.question !== undefined ? (
          <section className="dossier-section dossier-question">
            <h3 className="section-label">
              {session.question.kind === 'chat' ? 'Waiting in Kiro chat' : session.question.kind === 'gate' ? 'Your go-ahead' : 'A question'}
            </h3>
            <div className="question-text">
              <Markdown text={session.question.text} />
            </div>
            <QuestionPanel session={session} snapshot={snapshot} variant="dossier" onOpenSpec={onOpenSpec} />
            {session.question.context !== '' ? (
              <>
                <h3 className="section-label">The agent&rsquo;s words before it</h3>
                <div className="report-box" tabIndex={0} aria-label="What the agent said before it asked">
                  <Markdown text={session.question.context} />
                </div>
              </>
            ) : null}
          </section>
        ) : null}

        {session.specFlow !== undefined ? (
          <section className="dossier-section">
            <h3 className="section-label">The spec{session.specFlow.spec !== undefined ? ` \u00b7 ${session.specFlow.spec}` : ''}</h3>
            <PhaseStrip session={session} />
          </section>
        ) : null}

        {crew ? (
          <section className="dossier-section">
            <h3 className="section-label">The crew</h3>
            <StageLine
              stages={crew.stages}
              models={snapshot.models}
              demo={session.runner === 'demo'}
              asking={session.state === 'waiting-answer' ? crew.current : undefined}
            />
          </section>
        ) : null}

        <section className="dossier-section">
          <h3 className="section-label">The task</h3>
          <p className="dossier-task" title={taskFull}>{clipAtWord(taskFull, 90)}</p>
          {note?.handoffFrom !== undefined ? <p className="dossier-small">Reviews {builderName}&rsquo;s work.</p> : null}
          {note?.fixOf !== undefined ? (
            <p className="dossier-small">
              Fixes what {nameOf(note.fixOf.reviewer)} found in {nameOf(note.fixOf.builder)}&rsquo;s work.
            </p>
          ) : null}
          {note && note.title !== note.prompt && note.handoffFrom === undefined ? <p className="dossier-prompt">{note.prompt}</p> : null}
        </section>

        {verdict ? (
          <section className="dossier-section">
            <h3 className="section-label">Findings</h3>
            {verdict.verdict === 'approve' ? (
              <p className="dossier-small">No findings. {nameOf(session.id)} approves {builderName}&rsquo;s work.</p>
            ) : findings.length === 0 ? (
              <p className="dossier-small">
                {nameOf(session.id)} asks for changes but wrote no numbered list. Sending hands {builderName} the whole report.
              </p>
            ) : (
              <ul className="findings">
                {findings.map((finding, index) => (
                  <li key={index}>
                    <label className="check finding" title={finding.text}>
                      <input
                        type="checkbox"
                        checked={chosen.includes(index)}
                        disabled={session.findingsSent === true}
                        onChange={() => toggle(index)}
                      />
                      <span className="check-box" aria-hidden="true" />
                      <span className="finding-text">
                        <span className="finding-title">{finding.title}</span>
                        {finding.file !== '' ? <span className="finding-file">{finding.file}</span> : null}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {session.findingsSent === true ? <p className="dossier-small">Sent to {builderName}.</p> : null}
          </section>
        ) : null}

        <section className="dossier-section dossier-context">          <BurningCandle fill={fill} />
          <div>
            <h3 className="section-label">Context window</h3>
            <p className="dossier-big">{Math.round(fill * 100)}% full</p>
            <p className="dossier-small">The candle burns down as the window fills.</p>
          </div>
        </section>

        <section className="dossier-section" style={isNight ? { display: 'none' } : undefined}>
          <h3 className="section-label">Changes</h3>
          {reviewer ? (
            <p className="dossier-small dossier-reviewed">{builder ? <>{nameOf(session.id)} reviewed {builderName}&rsquo;s changes:</> : <>{builderName} has left, so there are no changes to show.</>}</p>
          ) : null}
          {collecting ? (
            <p className="dossier-small">Reading what changed&hellip;</p>
          ) : fileCount === 0 ? (
            <p className="dossier-small">{reviewer ? (builder ? "No files changed." : null) : review ? 'No files changed.' : 'No changes yet.'}</p>
          ) : (
            <p className="dossier-big">
              <span className="plus">+{added}</span> / <span className="minus">&minus;{removed}</span>
              <span className="dossier-across">
                {' '}
                across {fileCount} {fileCount === 1 ? 'file' : 'files'}
              </span>
            </p>
          )}
          {review?.undone ? <p className="dossier-small">Undone.</p> : null}
          {review && review.undoNote !== '' ? <p className="dossier-small dossier-note">{plainText(review.undoNote)}</p> : null}
          <div className="dossier-buttons">
            <button
              type="button"
              className="button-outline"
              disabled={owner === undefined || (!reviewer && working) || collecting || (reviewer && fileCount === 0)}
              onClick={() => (owner ? send({ type: 'review:diff', sessionId: owner.id }) : undefined)}
            >
              Open diff
            </button>
            {reviewer ? null : (
              <UndoButton
                disabled={working || !review || !review.undoable}
                onConfirm={() => send({ type: 'review:undo', sessionId: session.id })}
                onArmedChange={setUndoArmed}
              />
            )}
          </div>
          {undoArmed && review?.otherChanged && review.otherChanged.length > 0 ? (
            <div className="dossier-small dossier-note">
              <p>Another agent also changed files in this room; Undo will revert those too.</p>
              <ul className="files">
                {review.otherChanged.slice(0, 5).map((file) => (
                  <li key={file}>{plainText(file)}</li>
                ))}
                {review.otherChanged.length > 5 ? <li>and {review.otherChanged.length - 5} more</li> : null}
              </ul>
            </div>
          ) : null}
        </section>

        {fileCount > 0 && !collecting ? (
          <section className="dossier-section">
            <h3 className="section-label">Files touched</h3>
            <ul className="files">
              {review
                ? changed.map((file) => <ChangedRow key={file.path} file={file} sessionId={owner?.id ?? session.id} />)
                : reported.map((file) => {
                    const stat = ownerDiff[file];
                    return (
                      <li key={file}>
                        <button type="button" className="file-link" onClick={() => send({ type: 'file:open', path: file, sessionId: owner?.id ?? session.id })} title={`Open ${file}`}>
                          {file}
                        </button>
                        {stat ? (
                          <span className="file-stat">
                            <span className="plus">+{stat.added}</span> <span className="minus">&minus;{stat.removed}</span>
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
            </ul>
          </section>
        ) : null}
        <section className="dossier-section">
          <h3 className="section-label">{crew ? <>The crew&rsquo;s report</> : <>The agent&rsquo;s report</>}</h3>
          {fullReport !== '' ? (
            <>
              <div className="report-box" tabIndex={0} aria-label="The agent's whole report">
                <Markdown text={fullReport} />
              </div>
              <div className="dossier-buttons">
                <button type="button" className="button-outline" onClick={() => send({ type: 'report:open', sessionId: session.id })}>
                  Open full report
                </button>
              </div>
            </>
          ) : (
            <p className="dossier-report" style={crew ? { whiteSpace: 'pre-wrap' } : undefined}>{report || 'Nothing to report yet.'}</p>
          )}
        </section>

        <section className="dossier-section">
          <h3 className="section-label">Timeline</h3>
          {session.log.length === 0 && session.sentPrompt === undefined ? (
            <p className="dossier-small">Nothing has been written yet.</p>
          ) : (
            <ol className="timeline">
              {session.sentPrompt !== undefined ? (
                <li className="timeline-prompt">
                  <details>
                    <summary>{session.runner === 'demo' ? 'The prompt' : 'The exact prompt sent to Kiro CLI'}</summary>
                    <pre className="prompt-sent">{session.sentPrompt}</pre>
                  </details>
                </li>
              ) : null}
              {session.log.map((line, index) => (
                <li key={index}>{plainText(line)}</li>
              ))}
            </ol>
          )}
        </section>      </div>

      <footer className="dossier-foot">
        {waiting ? (
          <div className="dossier-ask">
            <p className="dossier-ask-text">
              {askerName} asks to {approvalText(session.pendingApproval)}
            </p>
            <div className="dossier-buttons">
              <button type="button" className="button-candle" onClick={() => send({ type: 'approval:answer', sessionId: session.id, allow: true })}>
                Approve
              </button>
              <button type="button" className="button-outline button-rose" onClick={() => send({ type: 'approval:answer', sessionId: session.id, allow: false })}>
                Deny
              </button>
            </div>
          </div>
        ) : null}

        {!working && verdict?.verdict === 'changes' ? (
          <div className="dossier-primary">
            <button
              type="button"
              className="button-candle button-big"
              disabled={session.findingsSent === true || (findings.length > 0 && chosen.length === 0)}
              onClick={() =>
                send({ type: 'review:send-findings', sessionId: session.id, findings: findings.length > 0 ? chosen : undefined })
              }
            >
              {session.findingsSent === true ? `Findings sent to ${builderName}` : `Send findings to ${builderName}`}
            </button>
            {builder === undefined && session.findingsSent !== true ? (
              <p className="dossier-small">{builderName} has left, so this pins a new note in the same room.</p>
            ) : null}
          </div>
        ) : null}
        {!working && verdict?.verdict === 'approve' ? (
          <div className="dossier-primary">
            <button
              type="button"
              className="button-candle button-big"
              disabled={builder !== undefined && isStillWorking(builder.state)}
              onClick={() => {
                send({ type: 'review:approve-both', sessionId: session.id });
                onClose();
              }}
            >
              Approve both &amp; sign off
            </button>
          </div>
        ) : null}
        {!reviewer && session.awaitingRereview === true && !working && !errored ? (
          <div className="dossier-primary">
            <button
              type="button"
              className="button-candle button-big"
              onClick={() => send({ type: 'review:rereview', sessionId: session.id })}
            >
              Ask {reviewerName} to review again
            </button>
          </div>
        ) : null}

        {session.question === undefined && !isNight ? <FollowUp session={session} models={snapshot.models} /> : null}
        {!working ? (
          <div className="dossier-buttons dossier-buttons-wrap">
            {errored ? (
              <button type="button" className="button-outline button-rose" onClick={() => { send({ type: 'session:dismiss', sessionId: session.id }); onClose(); }}>
                Dismiss
              </button>
            ) : isNight ? null : (
              <button type="button" className={verdict ? 'button-outline' : 'button-candle'} onClick={() => { send({ type: 'session:signoff', sessionId: session.id }); onClose(); }}>
                {verdict ? `Sign off ${nameOf(session.id)} alone` : 'Approve & sign off'}
              </button>
            )}
            {crew || reviewer ? null : (
            <button
              type="button"
              className="button-outline"
              disabled={session.handedOff === true}
              onClick={() => send({ type: 'session:handoff', sessionId: session.id })}
            >
              {session.handedOff === true ? 'Handed to reviewer' : 'Hand to reviewer'}
            </button>
            )}
            {session.state !== 'in-review' && !errored && !isNight ? (
              <button type="button" className="button-ghost" onClick={() => { send({ type: 'session:keep', sessionId: session.id }); onClose(); }}>
                Keep {name} at the table
              </button>
            ) : null}
          </div>
        ) : (
          <div className="dossier-buttons">
            <button type="button" className="button-outline button-rose" onClick={() => send({ type: 'session:stop', sessionId: session.id })}>
              Stop agent
            </button>
          </div>
        )}
      </footer>
    </aside>
  );
}

/** Undo asks to be pressed twice. The second press sends the message. */
function UndoButton({
  disabled,
  onConfirm,
  onArmedChange,
}: {
  disabled: boolean;
  onConfirm: () => void;
  onArmedChange: (armed: boolean) => void;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    onArmedChange(armed);
    return () => onArmedChange(false);
  }, [armed, onArmedChange]);
  useEffect(() => {
    if (!armed) return undefined;
    const id = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(id);
  }, [armed]);
  return (
    <button
      type="button"
      className={`button-outline button-rose${armed ? ' button-armed' : ''}`}
      disabled={disabled}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else {
          setArmed(true);
        }
      }}
    >
      {armed ? 'Confirm undo' : 'Undo'}
    </button>
  );
}

function FollowUp({ session, models }: { session: Session; models: readonly ModelInfo[] }) {
  const sessionId = session.id;
  const [text, setText] = useState('');
  // '' keeps the run's own model and effort.
  const [model, setModel] = useState('');
  const [effort, setEffort] = useState('');
  // A kiro-cli run can change model between turns. A crew and the other runners cannot.
  const choosable = session.runner === 'kiro-cli' && session.crew === undefined;
  const efforts = choosable ? effortOptions(models, model || session.model || '') : [];
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const line = text.trim();
    if (line === '') return;
    playSound('chalk-pin');
    send({
      type: 'session:followup',
      sessionId,
      text: line,
      model: choosable && model !== '' ? model : undefined,
      effort: choosable && efforts.includes(effort) ? effort : undefined,
    });
    setText('');
  };
  return (
    <form className="followup-wrap" onSubmit={submit}>
      <div className="followup">
        <input
          className="input"
          type="text"
          placeholder="A follow-up for the familiar"
          aria-label="Follow-up prompt"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="button-outline" disabled={text.trim() === ''}>
          Send
        </button>
      </div>
      {choosable ? (
        <div className="followup-model">
          <ModelSelect
            models={models}
            value={model}
            label="Model for this follow-up"
            blankLabel="Same model"
            className="input input-small"
            onChange={(value) => {
              setModel(value);
              setEffort('');
            }}
          />
          {efforts.length > 0 ? (
            <select className="input input-small" aria-label="Effort for this follow-up" value={efforts.includes(effort) ? effort : ''} onChange={(event) => setEffort(event.target.value)}>
              <option value="">Default effort</option>
              {efforts.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

const KIND_WORD: Record<ChangedFile['kind'], string> = {
  created: 'created',
  modified: 'modified',
  deleted: 'deleted',
};

/** One changed file: its name, what happened to it, its own counts, and a button for its diff. */
function ChangedRow({ file, sessionId }: { file: ChangedFile; sessionId: string }) {
  const gone = file.kind === 'deleted';
  return (
    <li>
      <span className="file-main">
        {gone ? (
          <span className="file-name">{file.path}</span>
        ) : (
          <button type="button" className="file-link" onClick={() => send({ type: 'file:open', path: file.path, sessionId })} title={`Open ${file.path}`}>
            {file.path}
          </button>
        )}
        <span className="file-kind">
          {KIND_WORD[file.kind]}
          {file.undone === true ? ', undone' : ''}
        </span>
      </span>
      <span className="file-stat">
        {file.binary ? (
          <span className="file-binary">binary</span>
        ) : file.counted ? (
          <>
            <span className="plus">+{file.added}</span> <span className="minus">&minus;{file.removed}</span>
          </>
        ) : (
          <span className="file-binary">no count</span>
        )}
      </span>
      <button
        type="button"
        className="file-diff"
        onClick={() => send({ type: 'review:diff', sessionId, path: file.path })}
        title={`Open the diff of ${file.path}`}
      >
        Diff
      </button>
      {!file.restorable && file.undone !== true ? (
        <span className="file-reason">Cannot be restored: {file.reason ?? 'no copy of the original'}.</span>
      ) : file.undone === false && file.reason ? (
        <span className="file-reason">Not undone: {file.reason}.</span>
      ) : null}
    </li>
  );
}