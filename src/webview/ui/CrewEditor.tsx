// The crew editor: name, Scope, Preset chips and one row per crow. Posts crew:save.

import { useRef, useState, type CSSProperties, type FormEvent } from 'react';
import {
  CROW_NAME_MAX,
  CREW_NAME_MAX,
  MAX_MEMBERS,
  PRESETS,
  ROLES,
  roleInfo,
  STANDING_ORDERS_MAX,
  pickCrowName,
  presetMembers,
  validateDraft,
  type CrewDraft,
} from '../../shared/crew';
import type { Crew, CrewScope, Role, Snapshot } from '../../shared/types';
import { send } from '../bridge';
import { effortOptions } from '../../shared/models';
import { CloseIcon } from './glyphs';
import { ModelSelect } from './ModelSelect';
import { useFocusTrap } from './hooks';

type DraftMember = CrewDraft['members'][number];

const WORKSPACE = '';

export interface CrewEditorProps {
  snapshot: Snapshot;
  /** The crew being edited. Omit to define a new one. */
  crew?: Crew;
  /** Called after Save posts, and on Cancel. */
  onDone: () => void;
}

function scopeValue(scope: CrewScope): string {
  return scope.kind === 'room' ? scope.path : WORKSPACE;
}

function startMembers(crew: Crew | undefined): DraftMember[] {
  if (crew) return (crew.members ?? []).map((m) => ({ ...m }));
  return presetMembers(PRESETS[0], '');
}

export function CrewEditor({ snapshot, crew, onDone }: CrewEditorProps) {
  const box = useRef<HTMLFormElement>(null);
  useFocusTrap(box);
  const isNew = crew === undefined;
  // The Night Workshop keeps its roles, order, persona, scope and models: only names and standing orders change.
  const locked = crew?.night === true;
  const [name, setName] = useState(crew?.name ?? '');
  const [scope, setScope] = useState<string>(crew ? scopeValue(crew.scope) : WORKSPACE);
  const [members, setMembers] = useState<DraftMember[]>(() => startMembers(crew));
  // '' is the defaultModel setting for the crew, and the crew's model for a member.
  const [crewModel, setCrewModel] = useState(crew?.model ?? '');
  const [error, setError] = useState<string | undefined>(undefined);

  const rooms = (snapshot.rooms ?? []).filter((room) => !room.missing);
  // A saved scope whose room is gone or unassigned stays selectable, so Save does not change it silently.
  const scopeKnown = scope === WORKSPACE || rooms.some((room) => room.path === scope);
  const scopeRoom = rooms.find((room) => room.path === scope);
  const personas = (scopeRoom?.external ? (snapshot.personasByRoom?.[scopeRoom.id] ?? snapshot.personas) : snapshot.personas) ?? [];

  const patch = (index: number, change: Partial<DraftMember>): void => {
    setError(undefined);
    setMembers((list) => list.map((m, i) => (i === index ? { ...m, ...change } : m)));
  };

  const namesExcept = (index: number): Set<string> =>
    new Set(members.filter((_, i) => i !== index).map((m) => m.name.trim()).filter((n) => n !== ''));

  const choosePreset = (id: string): void => {
    const preset = PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setError(undefined);
    setMembers(presetMembers(preset, name.trim()));
  };

  const addCrow = (): void => {
    if (members.length >= MAX_MEMBERS) return;
    setError(undefined);
    setMembers((list) => [...list, { name: '', role: 'builder', persona: '', orders: '' }]);
  };

  const removeCrow = (index: number): void => {
    setError(undefined);
    setMembers((list) => list.filter((_, i) => i !== index));
  };

  const save = (event: FormEvent): void => {
    event.preventDefault();
    const draft: CrewDraft = {
      name: name.trim(),
      scope: scope === WORKSPACE ? { kind: 'workspace' } : { kind: 'room', path: scope },
      members: members.map((m) => ({ ...m })),
      model: crewModel,
    };
    if (crew) draft.id = crew.id;
    const message = validateDraft(draft, { crewCount: (snapshot.crews ?? []).length, isNew });
    if (message) {
      setError(message);
      return;
    }
    send({ type: 'crew:save', draft });
    onDone();
  };

  const title = crew ? `Edit ${crew.name}` : 'Define a crew';

  return (
    <div className="backdrop ui-layer" onPointerDown={(event) => event.target === event.currentTarget && onDone()}>
      <form className="crew-editor" role="dialog" aria-modal="true" aria-label={title} ref={box} onSubmit={save} noValidate>
        <button type="button" className="icon-close" aria-label="Cancel" onClick={onDone}>
          <CloseIcon />
        </button>
        <h2 className="crews-panel__title">{title}</h2>
        {locked ? (
          <p className="crews-empty">
            The Night Workshop keeps its roles, order and scope. Its models, hour and credit cap are set on the game shelf. You can rename the crows and give them standing orders.
          </p>
        ) : null}

        <label className="crew-editor__field">
          <span className="field-label">Crew name</span>
          <input
            className="input"
            type="text"
            maxLength={CREW_NAME_MAX}
            autoFocus
            disabled={locked}
            placeholder="The Night Shift"
            value={name}
            onChange={(event) => {
              setError(undefined);
              setName(event.target.value);
            }}
          />
        </label>

        <label className="crew-editor__field">
          <span className="field-label">Scope</span>
          <select className="input" value={scope} disabled={locked} onChange={(event) => setScope(event.target.value)}>
            <option value={WORKSPACE}>The whole workspace</option>
            {rooms.map((room) => (
              <option key={room.id} value={room.path}>
                {room.name}/
              </option>
            ))}
            {scopeKnown ? null : <option value={scope}>{scope}</option>}
          </select>
        </label>

        <label className="crew-editor__field">
          <span className="field-label">
            Default model{snapshot.modelsDemo ? <span className="demo-tag">demo</span> : null}
          </span>
          <ModelSelect
            models={snapshot.models}
            value={crewModel}
            label="Crew default model"
            blankLabel={`Setting: ${snapshot.config.defaultModel}`}
            disabled={locked}
            onChange={setCrewModel}
          />
        </label>

        <div className="crew-presets" role="group" aria-label="Presets">
          {PRESETS.map((preset) => (
            <button key={preset.id} type="button" className="crew-preset" disabled={locked} onClick={() => choosePreset(preset.id)}>
              {preset.label}
            </button>
          ))}
        </div>

        <ol className="crew-editor__members">
          {members.map((member, i) => {
            const savedPersona = member.persona !== '' && !personas.includes(member.persona);
            // The effort choices follow the model this member will really run on.
            const efforts = effortOptions(snapshot.models, member.model || crewModel || snapshot.config.defaultModel);
            return (
              <li key={i} className="crew-member" style={{ '--role': roleInfo(member.role).colour } as CSSProperties}>
                <span className="crew-member__order" aria-label={`Crow ${i + 1}`}>
                  {i + 1}
                </span>
                <label>
                  <input
                    className="input"
                    type="text"
                    aria-label={`Crow ${i + 1} name`}
                    maxLength={CROW_NAME_MAX}
                    placeholder={pickCrowName(name.trim(), i, namesExcept(i))}
                    value={member.name}
                    onChange={(event) => patch(i, { name: event.target.value })}
                  />
                </label>
                <label>
                  <select
                    className="input"
                    aria-label={`Crow ${i + 1} role`}
                    disabled={locked}
                    value={member.role}
                    onChange={(event) => patch(i, { role: event.target.value as Role })}
                  >
                    {ROLES.map((role) => (
                      <option key={role} value={role}>
                        {roleInfo(role).label}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="icon-close"
                  style={{ position: 'static' }}
                  aria-label={`Remove crow ${i + 1}`}
                  disabled={locked}
                  onClick={() => removeCrow(i)}
                >
                  <CloseIcon />
                </button>
                <label className="crew-editor__field">
                  <span className="field-label">Persona</span>
                  <select className="input" value={member.persona} disabled={locked} onChange={(event) => patch(i, { persona: event.target.value })}>
                    <option value="">(default agent)</option>
                    {savedPersona ? <option value={member.persona}>{member.persona}</option> : null}
                    {personas.map((persona) => (
                      <option key={persona} value={persona}>
                        {persona}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="crew-editor__field crew-editor__pair">
                  <label className="crew-editor__field">
                    <span className="field-label">Model</span>
                    <ModelSelect
                      models={snapshot.models}
                      value={member.model ?? ''}
                      label={`Crow ${i + 1} model`}
                      blankLabel="Crew default"
                      disabled={locked}
                      onChange={(value) => patch(i, { model: value, effort: '' })}
                    />
                  </label>
                  {efforts.length > 0 ? (
                    <label className="crew-editor__field">
                      <span className="field-label">Effort</span>
                      <select
                        className="input"
                        aria-label={`Crow ${i + 1} effort`}
                        disabled={locked}
                        value={efforts.includes(member.effort ?? '') ? (member.effort ?? '') : ''}
                        onChange={(event) => patch(i, { effort: event.target.value })}
                      >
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
                <label className="crew-editor__field">
                  <span className="field-label">Standing orders</span>
                  <textarea
                    className="input input-area"
                    rows={2}
                    maxLength={STANDING_ORDERS_MAX}
                    placeholder={roleInfo(member.role).blurb}
                    value={member.orders}
                    onChange={(event) => patch(i, { orders: event.target.value })}
                  />
                </label>
              </li>
            );
          })}
        </ol>

        {members.length < MAX_MEMBERS && !locked ? (
          <p>
            <button type="button" className="button-outline" onClick={addCrow}>
              + Add a crow
            </button>
          </p>
        ) : null}

        {error ? (
          <p className="crew-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="crews-card__actions">
          <button type="submit" className="button-candle">
            Save
          </button>
          <button type="button" className="button-outline" onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
