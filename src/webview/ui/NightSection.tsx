// The Night Workshop section of the game shelf: the switch, the hour, the credit cap, the models, "Run one now",
// the crew while it works, the last note, and the list of night games with Play, Keep, Discard and the crew's notes.
// A controlled component: it sends typed messages and renders from the snapshot.

import { useEffect, useState } from 'react';
import { NIGHT_ROLES } from '../../shared/night/types';
import type { NightGameInfo, NightRole, NightState } from '../../shared/night/types';
import type { RoomStatus } from '../../shared/types';
import { send } from '../bridge';
import type { GameProps } from '../games/types';
import { ConsentCard } from './ConsentCard';
import { Lamp } from './glyphs';
import { Markdown } from './Markdown';
import { ModelSelect } from './ModelSelect';
import { onNightNotes } from './nightBus';
import type { NightNotesMessage } from './nightBus';
import { StageLine } from './StageLine';

const STATE_LAMP: Record<NightState, RoomStatus> = {
  off: 'idle',
  'needs-consent': 'approval',
  asleep: 'idle',
  'at-work': 'working',
  stopped: 'error',
};

const ROLE_LABEL: Record<NightRole, string> = { scout: 'Scout', builder: 'Builder', tester: 'Tester', reviewer: 'Reviewer' };
const MODEL_ORDER: readonly NightRole[] = ['builder', 'scout', 'tester', 'reviewer'];

function stateText(night: { state: NightState; hourLabel: string; stoppedReason: string }): string {
  switch (night.state) {
    case 'off':
      return 'Off';
    case 'needs-consent':
      return 'Waiting for your nod';
    case 'asleep':
      return `Asleep until ${night.hourLabel}`;
    case 'at-work':
      return 'At work';
    case 'stopped':
      return `Stopped: ${night.stoppedReason}`;
  }
}

function statusLabel(game: NightGameInfo): string {
  if (game.changed) return 'Changed since it was checked';
  if (game.status === 'new') return 'New';
  if (game.status === 'kept') return 'Kept';
  return "Didn't make it";
}

function DiscardButton({ onConfirm, disabled }: { onConfirm: () => void; disabled: boolean }) {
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
      {armed ? 'Confirm discard' : 'Discard'}
    </button>
  );
}

export function NightSection({ snapshot, frozen, onOpen }: GameProps) {
  const { night } = snapshot;
  const { settings } = night;
  const [capText, setCapText] = useState(String(settings.creditCap));
  const [notes, setNotes] = useState<NightNotesMessage | null>(null);
  const [notesFor, setNotesFor] = useState<string | null>(null);

  useEffect(() => setCapText(String(settings.creditCap)), [settings.creditCap]);
  useEffect(() => onNightNotes((message) => setNotes(message)), []);

  const session = snapshot.sessions.find((s) => s.night === true);
  const commitCap = (): void => {
    const value = Number(capText);
    if (Number.isFinite(value) && value !== settings.creditCap) {
      send({ type: 'night:settings', creditCap: value });
    } else {
      setCapText(String(settings.creditCap));
    }
  };
  const showConsent = night.consentOpen || night.state === 'needs-consent';
  const running = night.state === 'at-work';

  return (
    <div className="night-section">
      <header className="game-title-block">
        <h3 className="game-title">Night Workshop</h3>
        <p className="game-lede">
          A crew of crows makes one calm little game a night while Kiro is open. New games wait here, on trial, until you keep them.
        </p>
      </header>

      <p className="game-label">The crew</p>
      <div className="night-status">
        <Lamp status={STATE_LAMP[night.state]} size={14} />
        <span className="night-state-text">{stateText(night)}</span>
        <label className="night-switch">
          <input
            type="checkbox"
            role="switch"
            aria-label="Night Workshop"
            checked={settings.enabled}
            disabled={frozen}
            onChange={(event) => send({ type: 'night:switch', on: event.target.checked })}
          />
          <span className="night-switch-track" aria-hidden="true" />
          <span className="night-switch-text">{settings.enabled ? 'On' : 'Off'}</span>
        </label>
      </div>

      {showConsent ? <ConsentCard night={night} /> : null}

      {running && session?.crew !== undefined ? (
        <div className="night-run">
          <p className="night-run-line">{session.statusLine !== '' ? session.statusLine : 'The Night Workshop at work'}</p>
          <StageLine stages={session.crew.stages} models={snapshot.models} demo={night.demo} />
        </div>
      ) : null}

      <div className="night-settings">
        <label className="night-field">
          <span className="field-label">Runs at</span>
          <select
            className="input"
            aria-label="Hour"
            value={settings.hour}
            disabled={frozen}
            onChange={(event) => send({ type: 'night:settings', hour: Number(event.target.value) })}
          >
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, '0')}:00
              </option>
            ))}
          </select>
        </label>
        <label className="night-field">
          <span className="field-label">Credits a night</span>
          <input
            className="input input-small"
            type="number"
            min={1}
            max={50}
            step={0.5}
            aria-label="Credit cap a night"
            value={capText}
            disabled={frozen}
            onChange={(event) => setCapText(event.target.value)}
            onBlur={commitCap}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitCap();
            }}
          />
        </label>
        {MODEL_ORDER.map((role) => (
          <label className="night-field" key={role}>
            <span className="field-label">{ROLE_LABEL[role]}</span>
            <ModelSelect
              models={snapshot.models}
              value={settings.models[role]}
              label={`${ROLE_LABEL[role]} model`}
              disabled={frozen}
              onChange={(value) => send({ type: 'night:settings', models: { [role]: value } })}
            />
          </label>
        ))}
      </div>

      <div className="night-actions">
        <button
          type="button"
          className="button-candle"
          disabled={frozen || running || settings.enabled === false || night.consent !== 'valid'}
          onClick={() => send({ type: 'night:run-now' })}
        >
          Run one now
        </button>
        <span className="night-used">
          Used tonight: {night.usedCredits} of {settings.creditCap} credits
        </span>
      </div>
      {night.demo ? <p className="game-hint">Browser demo: the crew plays a scripted night and uses no credits.</p> : null}
      {night.note !== null ? (
        <p className="night-note">
          <span className="night-note-date">{new Date(night.note.at).toLocaleDateString()}</span> {night.note.text}
        </p>
      ) : null}

      <p className="game-label">Night games</p>
      {night.games.length === 0 ? <p className="game-hint">Nothing yet. The first game arrives after the first night.</p> : null}
      <ul className="night-list">
        {night.games.map((game) => {
          const checking = night.checking.includes(game.id);
          return (
            <li key={game.id} className={`night-game night-game--${game.changed ? 'changed' : game.status}`}>
              <div className="night-game-head">
                <span className="night-game-title">{game.title}</span>
                <span className="night-game-status">{statusLabel(game)}</span>
              </div>
              {game.blurb !== '' ? <p className="night-game-blurb">{game.blurb}</p> : null}
              <p className="night-game-date">{game.created}</p>
              <div className="night-game-actions">
                {game.status !== 'failed' ? (
                  <button type="button" className="button-candle" disabled={frozen || checking} onClick={() => onOpen?.(game.id)}>
                    {checking ? 'Checking\u2026' : 'Play'}
                  </button>
                ) : null}
                {game.status === 'new' ? (
                  <button type="button" className="button-outline" disabled={frozen} onClick={() => send({ type: 'night:keep', id: game.id })}>
                    Keep
                  </button>
                ) : null}
                <DiscardButton disabled={frozen} onConfirm={() => send({ type: 'night:discard', id: game.id })} />
                <button
                  type="button"
                  className="button-outline"
                  onClick={() => {
                    if (notesFor === game.id) {
                      setNotesFor(null);
                      return;
                    }
                    setNotes(null);
                    setNotesFor(game.id);
                    send({ type: 'night:notes', id: game.id });
                  }}
                >
                  {notesFor === game.id ? 'Close the notes' : "Read the crew's notes"}
                </button>
              </div>
              {notesFor === game.id ? (
                <div className="night-notes">
                  {notes === null || notes.id !== game.id ? (
                    <p className="game-hint">{'Reading\u2026'}</p>
                  ) : (
                    <>
                      {notes.morning !== '' ? (
                        <section>
                          <h4 className="night-notes-head">Morning note</h4>
                          <Markdown text={notes.morning} />
                        </section>
                      ) : null}
                      {notes.design !== '' ? (
                        <section>
                          <h4 className="night-notes-head">Design note</h4>
                          <Markdown text={notes.design} />
                        </section>
                      ) : null}
                      {notes.report !== '' ? (
                        <section>
                          <h4 className="night-notes-head">Crew report</h4>
                          <Markdown text={notes.report} />
                        </section>
                      ) : null}
                      {notes.validation !== '' ? (
                        <section>
                          <h4 className="night-notes-head">Validation report</h4>
                          <pre className="night-notes-pre">{notes.validation}</pre>
                        </section>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}