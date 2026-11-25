// The Stage_Line: one chip per crew member, in order, with a status mark, the Crow_Name and a Role-colour dot.

import { roleInfo } from '../../shared/crew';
import type { CrewStage, StageStatus } from '../../shared/types';

const MARKS: Record<StageStatus, string> = {
  waiting: '·',
  working: '…',
  done: '✓',
  snag: '✕',
  skipped: '–',
};

const STATUS_TEXT: Record<StageStatus, string> = {
  waiting: 'waiting',
  working: 'working',
  done: 'done',
  snag: 'hit a snag',
  skipped: 'skipped',
};

export function StageLine({ stages }: { stages: readonly CrewStage[] }) {
  return (
    <ol className="stage-line" aria-label="Crew stages">
      {stages.map((stage, i) => {
        const info = roleInfo(stage.role);
        const text = `${stage.name}, ${info.label}: ${STATUS_TEXT[stage.status] ?? stage.status}`;
        return (
          <li key={`${i}-${stage.name}`} className={`stage-chip stage-chip--${stage.status}`} title={text} aria-label={text}>
            <span className="stage-chip__dot" style={{ background: info.colour }} aria-hidden="true" />
            <span className="stage-chip__mark" aria-hidden="true">
              {MARKS[stage.status] ?? ''}
            </span>
            <span className="stage-chip__name">{stage.name}</span>
          </li>
        );
      })}
    </ol>
  );
}
