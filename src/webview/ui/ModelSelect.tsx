// A select of kiro-cli models, each shown as "name · rate×". Used by the task board, the dossier's
// follow-up row and the crew editor.

import type { ModelInfo } from '../../shared/types';
import { modelOptionLabel } from '../../shared/models';

interface ModelSelectProps {
  models: readonly ModelInfo[];
  value: string;
  onChange: (value: string) => void;
  /** The accessible name. */
  label: string;
  /** Adds a first option with value '' and this text, for "same as the builder" style choices. */
  blankLabel?: string;
  disabled?: boolean;
  className?: string;
}

export function ModelSelect({ models, value, onChange, label, blankLabel, disabled, className }: ModelSelectProps) {
  // A model that is chosen but not in the list (the list is not loaded, or the setting names another) stays selectable.
  const missing = value !== '' && !models.some((model) => model.id === value);
  return (
    <select
      className={className ?? 'input'}
      aria-label={label}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {blankLabel !== undefined ? <option value="">{blankLabel}</option> : null}
      {missing ? <option value={value}>{value}</option> : null}
      {models.map((model) => (
        <option key={model.id} value={model.id}>
          {modelOptionLabel(models, model.id)}
        </option>
      ))}
    </select>
  );
}
