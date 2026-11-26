// The body of a question card or of the dossier's question section. It is the only place that
// knows the three kinds: a question (option buttons and an answer box), a spec gate (the gate
// buttons) and a hooked chat that waits in Kiro's own chat (a button that focuses it).

import { useEffect, useState } from 'react';
import { send } from '../bridge';
import { agentName } from '../../shared/roomText';
import { GATE_PRIMARY } from '../../shared/specFlow';
import type { SpecFileKind } from '../../shared/specModel';
import type { Session, SessionQuestion, Snapshot } from '../../shared/types';

interface QuestionPanelProps {
  session: Session;
  snapshot: Snapshot;
  /** The card sits on parchment, the dossier on ink. */
  variant: 'card' | 'dossier';
  /** Opens the Grimoire, on the spec when one is named. */
  onOpenSpec: (spec?: string) => void;
}

const FILE_NAME: Record<SpecFileKind, string> = {
  requirements: 'requirements.md',
  design: 'design.md',
  tasks: 'tasks.md',
};

const NEXT_WORD: Record<SpecFileKind, string> = {
  requirements: 'Proceed to design',
  design: 'Proceed to tasks',
  tasks: 'Run the required tasks',
};

export function QuestionPanel({ session, snapshot, variant, onOpenSpec }: QuestionPanelProps) {
  const question = session.question;
  if (question === undefined) return null;
  const secondary = variant === 'card' ? 'button-paper' : 'button-outline';
  return (
    <div className={`question-panel question-panel--${variant}`}>
      {question.kind === 'chat' ? (
        <ChatBody session={session} question={question} snapshot={snapshot} variant={variant} secondary={secondary} />
      ) : question.kind === 'gate' && question.phase !== undefined ? (
        <GateBody session={session} question={question} phase={question.phase} secondary={secondary} onOpenSpec={onOpenSpec} />
      ) : (
        <AskBody session={session} question={question} secondary={secondary} />
      )}
      {question.queued > 0 ? <p className="question-more">+{question.queued} more waiting</p> : null}
    </div>
  );
}

/** A text box and a Send button. Send is off while the trimmed text is empty. */
function AnswerBox({
  label,
  placeholder,
  button,
  disabled,
  onSend,
}: {
  label: string;
  placeholder: string;
  button: string;
  disabled: boolean;
  onSend: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const trimmed = text.trim();
  const submit = (): void => {
    if (trimmed === '' || disabled) return;
    onSend(trimmed);
    setText('');
  };
  return (
    <form
      className="answer-box"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <label className="answer-label">
        <span>{label}</span>
        <textarea
          className="answer-input"
          rows={2}
          placeholder={placeholder}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              submit();
            }
          }}
        />
      </label>
      <button type="submit" className="button-candle" disabled={trimmed === '' || disabled}>
        {button}
      </button>
    </form>
  );
}

function AskBody({ session, question, secondary }: { session: Session; question: SessionQuestion; secondary: string }) {
  const [spent, setSpent] = useState('');
  // A button is spent from the click until the snapshot brings the next question.
  const disabled = spent === question.id;
  const answer = (text: string): void => {
    setSpent(question.id);
    send({ type: 'question:answer', sessionId: session.id, text });
  };
  return (
    <>
      {question.options.length > 0 ? (
        <ul className="question-options" aria-label="Answers">
          {question.options.map((option) => (
            <li key={option.title}>
              <button type="button" className={`question-option ${secondary}`} disabled={disabled} title={option.description} onClick={() => answer(option.title)}>
                {option.title}
                {option.recommended === true ? <span className="question-suggested">suggested</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <AnswerBox label="Or answer in your own words" placeholder="Type your answer" button="Send" disabled={disabled} onSend={answer} />
      {question.plain ? (
        <button type="button" className={`question-escape ${secondary}`} onClick={() => send({ type: 'question:not-a-question', sessionId: session.id })}>
          Not a question
        </button>
      ) : null}
    </>
  );
}

function GateBody({
  session,
  question,
  phase,
  secondary,
  onOpenSpec,
}: {
  session: Session;
  question: SessionQuestion;
  phase: SpecFileKind;
  secondary: string;
  onOpenSpec: (spec?: string) => void;
}) {
  const [reviseOpen, setReviseOpen] = useState(false);
  const [spent, setSpent] = useState('');
  useEffect(() => setReviseOpen(false), [question.id]);
  const disabled = spent === question.id;
  const spec = session.specFlow?.spec;
  const choose = (action: 'proceed' | 'run-tasks' | 'pin-tasks' | 'stop-here'): void => {
    setSpent(question.id);
    send({ type: 'gate:choose', sessionId: session.id, action });
    if (action === 'pin-tasks') onOpenSpec(spec);
  };
  const open = (): void => {
    // A demo agent has no file in an editor, so the Grimoire shows its spec instead.
    if (session.runner === 'demo') onOpenSpec(spec);
    else send({ type: 'spec:open-file', sessionId: session.id, file: phase });
  };
  return (
    <>
      <div className="gate-buttons">
        {phase === 'tasks' ? (
          <>
            <button type="button" className="button-candle" disabled={disabled} onClick={() => choose('run-tasks')}>
              {NEXT_WORD.tasks}
            </button>
            <button type="button" className={secondary} disabled={disabled} onClick={() => choose('pin-tasks')}>
              Pin tasks to task boards
            </button>
            <button type="button" className={secondary} disabled={disabled} onClick={() => choose('stop-here')}>
              Stop here
            </button>
          </>
        ) : (
          <button type="button" className="button-candle" disabled={disabled} title={GATE_PRIMARY[phase]} onClick={() => choose('proceed')}>
            {NEXT_WORD[phase]}
          </button>
        )}
        <button type="button" className={secondary} disabled={disabled} aria-expanded={reviseOpen} onClick={() => setReviseOpen(!reviseOpen)}>
          Revise&hellip;
        </button>
        <button type="button" className={secondary} onClick={open}>
          Open {FILE_NAME[phase]}
        </button>
        {phase !== 'tasks' ? (
          <button type="button" className={secondary} onClick={() => onOpenSpec(spec)}>
            Open in the Grimoire
          </button>
        ) : null}
      </div>
      {reviseOpen ? (
        <AnswerBox
          label="What should change?"
          placeholder={`Tell ${agentName(session)} what to change`}
          button="Send"
          disabled={disabled}
          onSend={(text) => {
            setSpent(question.id);
            send({ type: 'gate:choose', sessionId: session.id, action: 'revise', text });
          }}
        />
      ) : null}
    </>
  );
}

function ChatBody({
  session,
  question,
  snapshot,
  variant,
  secondary,
}: {
  session: Session;
  question: SessionQuestion;
  snapshot: Snapshot;
  variant: 'card' | 'dossier';
  secondary: string;
}) {
  return (
    <>
      <p className="question-chat-note">{agentName(session)} is waiting for you in Kiro chat. Familiars cannot answer there.</p>
      {variant === 'dossier' && question.options.length > 0 ? (
        <>
          <p className="answer-label">Answer in Kiro chat</p>
          <ul className="question-chat-options">
            {question.options.map((option) => (
              <li key={option.title}>{option.title}</li>
            ))}
          </ul>
        </>
      ) : null}
      {snapshot.canFocusChat ? (
        <button type="button" className={variant === 'card' ? 'button-candle' : secondary} onClick={() => send({ type: 'chat:focus' })}>
          Open Kiro chat
        </button>
      ) : null}
    </>
  );
}
