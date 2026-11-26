// The Stage_Line: one chip per crew member, in order, with a status mark, the Crow_Name and a Role-colour dot.

import { roleInfo } from '../../shared/crew';
import { stageModelText } from '../../shared/models';
import type { CrewStage, ModelInfo, StageStatus } from '../../shared/types';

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

export function StageLine({
  stages,
  models,
  demo,
  asking,
}: {
  stages: readonly CrewStage[];
  models?: readonly ModelInfo[];
  demo?: boolean;
  /** The index of the stage that waits for the user's answer. Its chip carries a violet "?". */
  asking?: number;
}) {
  return (
    <ol className="stage-line" aria-label="Crew stages">
      {stages.map((stage, i) => {
        const info = roleInfo(stage.role);
        const isAsking = asking === i;
        const base = `${stage.name}, ${info.label}: ${isAsking ? 'has a question' : (STATUS_TEXT[stage.status] ?? stage.status)}`;
        const text = models === undefined ? base : `${base}. Model: ${stageModelText(models, stage.model, demo === true)}`;
        return (
          <li
            key={`${i}-${stage.name}`}
            className={`stage-chip stage-chip--${stage.status}${isAsking ? ' stage-chip--asking' : ''}`}
            title={text}
            aria-label={text}
          >
            <span className="stage-chip__dot" style={{ background: info.colour }} aria-hidden="true" />
            <span className="stage-chip__mark" aria-hidden="true">
              {isAsking ? '?' : (MARKS[stage.status] ?? '')}
            </span>
            <span className="stage-chip__name">{stage.name}</span>
          </li>
        );
      })}
    </ol>
  );
}
