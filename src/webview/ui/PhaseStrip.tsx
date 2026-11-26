import { type ReactNode } from 'react';
import { agentName } from '../../shared/roomText';
import { phaseStrip } from '../../shared/specFlow';
import type { StripMark } from '../../shared/specFlow';
import type { Session } from '../../shared/types';

const MARK: Record<StripMark, string> = {
  done: '\u2713',
  current: '\u25CF',
  waiting: '?',
  ahead: '\u25CB',
};

const WORD: Record<StripMark, string> = {
  done: 'done',
  current: 'in progress',
  waiting: 'waiting for you',
  ahead: 'not yet',
};

/** The spec run as four words: requirements, design, tasks, building. Every mark has its text. */
export function PhaseStrip({ session }: { session: Session }): ReactNode {
  const flow = session.specFlow;
  if (flow === undefined) return null;
  const steps = phaseStrip(flow, session.question?.kind === 'gate');
  return (
    <ol className="phase-strip" aria-label={`Phases of the spec${flow.spec !== undefined ? ` ${flow.spec}` : ''}, run by ${agentName(session)}`}>
      {steps.map(({ step, mark }) => (
        <li key={step} className={`phase-step phase-step--${mark}`} title={`${step}: ${WORD[mark]}`}>
          <span className="phase-mark" aria-hidden="true">
            {MARK[mark]}
          </span>
          <span className="phase-name">{step}</span>
          {mark === 'waiting' ? <span className="phase-note">waiting for you</span> : null}
        </li>
      ))}
    </ol>
  );
}
