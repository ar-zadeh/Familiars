// The Crews panel: crews at work, crew cards, "Define a crew" and the orders form.

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { ORDERS_MAX, ROOKERY_ID, roleInfo, taskTitle } from '../../shared/crew';
import { sessionLabel, workingCount } from '../../shared/roomText';
import { roomStatus } from '../../shared/status';
import type { Crew, Engine, Snapshot } from '../../shared/types';
import { send } from '../bridge';
import { CrewEditor } from './CrewEditor';
import { CrowBadge } from './crowGlyph';
import { CloseIcon, Lamp } from './glyphs';
import { useFocusTrap } from './hooks';
import { StageLine } from './StageLine';

export interface CrewsPanelProps {
  snapshot: Snapshot;
  onClose: () => void;
  /** Opens the dossier of a crew session. The panel closes first. */
  onOpenDossier: (sessionId: string) => void;
  /** Called after "Send the crew" posts. The caller closes the panel and frames the Rookery. */
  onSent: () => void;
}

type Editing = { crewId?: string } | null;

export function CrewsPanel({ snapshot, onClose, onOpenDossier, onSent }: CrewsPanelProps) {
  const [editing, setEditing] = useState<Editing>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Opening the panel checks Kiro CLI again, as the task board does.
  useEffect(() => {
    send({ type: 'engines:refresh' });
  }, []);

  if (editing) {
    const crew = editing.crewId ? (snapshot.crews ?? []).find((c) => c.id === editing.crewId) : undefined;
    return <CrewEditor snapshot={snapshot} crew={crew} onDone={() => setEditing(null)} />;
  }

  return (
    <CrewsHome
      snapshot={snapshot}
      selectedId={selectedId}
      onSelect={setSelectedId}
      onEdit={(crewId) => setEditing({ crewId })}
      onDefine={() => setEditing({})}
      onClose={onClose}
      onOpenDossier={onOpenDossier}
      onSent={onSent}
    />
  );
}

function CrewsHome({
  snapshot,
  selectedId,
  onSelect,
  onEdit,
  onDefine,
  onClose,
  onOpenDossier,
  onSent,
}: CrewsPanelProps & {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onEdit: (crewId: string) => void;
  onDefine: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
  // The snapshot comes through a message channel, so read it as data that may be missing a field.
  const crews = snapshot.crews ?? [];
  const running = (snapshot.sessions ?? []).filter((s) => s.crew != null && s.roomId === ROOKERY_ID);
  const selected = crews.find((c) => c.id === selectedId);

  return (
    <div className="backdrop ui-layer" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="crews-panel" role="dialog" aria-modal="true" aria-label="The Rookery, Kiro crews" ref={box}>
        <button type="button" className="icon-close" aria-label="Close the Crews panel" onClick={onClose}>
          <CloseIcon />
        </button>
        <h2 className="crews-panel__title">The Rookery — Kiro crews</h2>

        <section className="crews-section">
          <h3 className="section-label">Crews at work</h3>
          {running.length === 0 ? <p className="crews-empty">No crew is at work.</p> : null}
          {running.map((session) => {
            const status = roomStatus([session]);
            const info = session.crew;
            if (!info) return null;
            return (
              <button
                key={session.id}
                type="button"
                className="crews-row"
                onClick={() => onOpenDossier(session.id)}
              >
                <Lamp status={status} size={13} />
                <span className="crews-row__title">{taskTitle(session.task)}</span>
                <StageLine stages={info.stages ?? []} models={snapshot.models} demo={session.runner === 'demo'} />
                <span className="field-label">{sessionLabel(status)}</span>
              </button>
            );
          })}
        </section>

        <section className="crews-section">
          <h3 className="section-label">Crews</h3>
          {crews.length === 0 ? <p className="crews-empty">No crews yet. Define one below.</p> : null}
          {crews.map((crew) => (
            <article key={crew.id} className="crews-card" aria-label={crew.name}>
              <div className="crews-row__title">{crew.name}</div>
              <ul className="crews-card__members">
                {(crew.members ?? []).map((m, i) => (
                  <li
                    key={`${i}-${m.name}`}
                    className="crews-chip"
                    style={{ '--role': roleInfo(m.role).colour } as CSSProperties}
                  >
                    <CrowBadge role={m.role} size={16} />
                    {m.name} · {roleInfo(m.role).label}
                  </li>
                ))}
              </ul>
              <div className="crews-card__actions">
                {crew.night === true ? (
                  <span className="field-label">Runs from the game shelf</span>
                ) : (
                  <button
                    type="button"
                    className={crew.id === selectedId ? 'button-candle' : 'button-outline'}
                    aria-pressed={crew.id === selectedId}
                    onClick={() => onSelect(crew.id === selectedId ? null : crew.id)}
                  >
                    Give orders
                  </button>
                )}
                <button type="button" className="button-outline" onClick={() => onEdit(crew.id)}>
                  Edit
                </button>
                {crew.night === true && snapshot.night.settings.enabled ? null : (
                  <RetireButton
                    onConfirm={() => {
                      if (crew.id === selectedId) onSelect(null);
                      send({ type: 'crew:retire', crewId: crew.id });
                    }}
                  />
                )}
                <span className="field-label" style={{ marginLeft: 'auto' }}>
                  runs: {crew.runs}
                </span>
              </div>
            </article>
          ))}
          <button type="button" className="button-outline" onClick={onDefine}>
            Define a crew
          </button>
        </section>

        {selected ? <OrdersForm key={selected.id} snapshot={snapshot} crew={selected} onSent={onSent} /> : null}
      </div>
    </div>
  );
}

/** Retire asks to be pressed twice. The second press sends the message. */
function RetireButton({ onConfirm }: { onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const id = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(id);
  }, [armed]);
  return (
    <button
      type="button"
      className={`button-outline button-rose${armed ? ' button-armed' : ''}`}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else {
          setArmed(true);
        }
      }}
    >
      {armed ? 'Confirm retire' : 'Retire'}
    </button>
  );
}

function OrdersForm({ snapshot, crew, onSent }: { snapshot: Snapshot; crew: Crew; onSent: () => void }) {
  const [orders, setOrders] = useState(crew.lastOrders);
  const [picked, setPicked] = useState<Engine | null>(null);
  const [overdrive, setOverdrive] = useState(false);
  const [empty, setEmpty] = useState(false);

  // Until the user picks, the first engine that is ready is used (Kiro CLI first), so a late check still counts.
  const engines = snapshot.engines ?? [];
  const firstEngine: Engine = engines.find((info) => info.available)?.engine ?? 'demo';
  const engine: Engine = engines.some((info) => info.engine === picked && info.available)
    ? (picked as Engine)
    : firstEngine;
  const maxSlots = snapshot.config?.maxFocusSlots ?? 4;
  const full = workingCount(snapshot) >= maxSlots;

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (orders.trim() === '') {
      setEmpty(true);
      return;
    }
    send({ type: 'crew:send', crewId: crew.id, orders: orders.trim(), engine, overdrive: full && overdrive });
    onSent();
  };

  return (
    <form className="crews-form" onSubmit={submit} noValidate>
      <label className="crew-editor__field">
        <span className="field-label">What should {crew.name} do?</span>
        <textarea
          className="input input-area"
          rows={4}
          autoFocus
          maxLength={ORDERS_MAX}
          value={orders}
          onChange={(event) => {
            setEmpty(false);
            setOrders(event.target.value);
          }}
        />
      </label>
      {empty ? (
        <p className="crew-error" role="alert">
          Tell {crew.name} what to do first.
        </p>
      ) : null}

      <fieldset className="field field-set">
        <legend className="field-label">Engine</legend>
        <div className="segments">
          {engines.map((info) => (
            <button
              key={info.engine}
              type="button"
              className={`segment${engine === info.engine ? ' segment-on' : ''}`}
              aria-pressed={engine === info.engine}
              disabled={!info.available}
              onClick={() => setPicked(info.engine)}
            >
              {info.engine === 'demo' ? 'Demo' : 'Kiro CLI'}
              {info.note ? <small> {info.note}</small> : null}
            </button>
          ))}
        </div>
      </fieldset>

      {full ? (
        <div className="crews-warning" role="status">
          <p>All {maxSlots} focus slots are in use. The crew waits for a free slot unless you push it past the Rule of 4.</p>
          <label className="check">
            <input type="checkbox" checked={overdrive} onChange={(event) => setOverdrive(event.target.checked)} />
            <span className="check-box" aria-hidden="true" />
            <span>Overdrive: start now anyway</span>
          </label>
        </div>
      ) : null}

      <p>
        <button type="submit" className="button-candle">
          Send the crew
        </button>
      </p>
    </form>
  );
}
