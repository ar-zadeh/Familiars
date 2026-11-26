// The first-run card: three small steps, each with its button and a tick when done. It opens on
// the first visit to a workspace and from "Getting started" in the menu. Nothing is assigned until
// the user confirms the folders they ticked.

import { useState } from 'react';
import { send } from '../bridge';
import type { Slot, Snapshot } from '../../shared/types';
import { CloseIcon } from './glyphs';

const SLOTS: readonly Slot[] = [0, 1, 2, 3];

interface WelcomeProps {
  snapshot: Snapshot;
  onClose: () => void;
}

/** The three steps and whether each is done. App uses it to decide whether the card opens by itself. */
export function onboardingSteps(snapshot: Snapshot): { rooms: boolean; demo: boolean; hooks: boolean } {
  return {
    rooms: snapshot.rooms.length > 0,
    demo: snapshot.onboarding.demoTried,
    hooks: snapshot.hooksConnected,
  };
}

export function Welcome({ snapshot, onClose }: WelcomeProps) {
  const done = onboardingSteps(snapshot);
  const taken = new Set(snapshot.rooms.map((room) => room.slot));
  const freeSlots = SLOTS.filter((slot) => !taken.has(slot));
  const rooms = [...snapshot.rooms].sort((a, b) => a.slot - b.slot);
  const folders = snapshot.otherFolders;

  // The folders the user can tick. Null while the list is closed.
  const [ticked, setTicked] = useState<string[] | null>(null);

  const openSuggestions = (): void => setTicked(folders.slice(0, freeSlots.length));
  const toggle = (folder: string): void =>
    setTicked((current) => {
      if (current === null) return current;
      if (current.includes(folder)) return current.filter((name) => name !== folder);
      return current.length < freeSlots.length ? [...current, folder] : current;
    });
  const confirm = (): void => {
    if (ticked === null || ticked.length === 0) return;
    send({ type: 'rooms:assign-folders', folders: ticked });
    setTicked(null);
  };

  return (
    <aside className="welcome ui-layer" role="complementary" aria-label="Getting started">
      <header className="welcome-head">
        <div>
          <h2 className="welcome-title">Getting started</h2>
          <p className="welcome-sub">Three small steps to light the first candle.</p>
        </div>
        <button type="button" className="icon-close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>

      <ol className="welcome-steps">
        <li className={`welcome-step${done.rooms ? ' welcome-step-done' : ''}`}>
          <Tick done={done.rooms} />
          <div className="welcome-step-body">
            <h3 className="welcome-step-title">Give your familiars rooms{done.rooms ? <span className="welcome-done-word">done</span> : null}</h3>
            <div className="welcome-actions">
              <button
                type="button"
                className="button-outline"
                disabled={freeSlots.length === 0}
                aria-expanded={ticked !== null}
                onClick={() => (ticked === null ? openSuggestions() : setTicked(null))}
              >
                Suggest rooms from my workspace
              </button>
              <button
                type="button"
                className="button-outline"
                disabled={freeSlots.length === 0}
                onClick={() => send({ type: 'room:assign', slot: freeSlots[0] })}
              >
                Assign a folder&hellip;
              </button>
            </div>
            {freeSlots.length === 0 ? <p className="welcome-note">All four rooms have a folder.</p> : null}
            {ticked !== null ? (
              <div className="welcome-pick">
                {folders.length === 0 ? (
                  <p className="welcome-note">This workspace has no other top-level folders. Use Assign a folder.</p>
                ) : (
                  <>
                    <p className="welcome-note">
                      Tick up to {freeSlots.length} {freeSlots.length === 1 ? 'folder' : 'folders'}. Nothing is assigned until you confirm.
                    </p>
                    <ul className="welcome-folders">
                      {folders.map((folder) => {
                        const on = ticked.includes(folder);
                        return (
                          <li key={folder}>
                            <label className="check">
                              <input
                                type="checkbox"
                                checked={on}
                                disabled={!on && ticked.length >= freeSlots.length}
                                onChange={() => toggle(folder)}
                              />
                              <span className="check-box" aria-hidden="true" />
                              <span className="welcome-folder">{folder}/</span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                    <div className="welcome-actions">
                      <button type="button" className="button-candle" disabled={ticked.length === 0} onClick={confirm}>
                        Assign {ticked.length} {ticked.length === 1 ? 'room' : 'rooms'}
                      </button>
                      <button type="button" className="button-ghost" onClick={() => setTicked(null)}>
                        Cancel
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : null}
          </div>
        </li>

        <li className={`welcome-step${done.demo ? ' welcome-step-done' : ''}`}>
          <Tick done={done.demo} />
          <div className="welcome-step-body">
            <h3 className="welcome-step-title">Watch a familiar work{done.demo ? <span className="welcome-done-word">done</span> : null}</h3>
            <div className="welcome-actions">
              <button
                type="button"
                className="button-outline"
                disabled={rooms.length === 0}
                onClick={() => send({ type: 'demo:add', roomId: rooms[0].id })}
              >
                Try a demo agent
              </button>
              <span className="welcome-note">{rooms.length === 0 ? 'Needs a room first. ' : ''}No credits.</span>
            </div>
          </div>
        </li>

        <li className={`welcome-step${done.hooks ? ' welcome-step-done' : ''}`}>
          <Tick done={done.hooks} />
          <div className="welcome-step-body">
            <h3 className="welcome-step-title">See your own Kiro chats{done.hooks ? <span className="welcome-done-word">done</span> : null}</h3>
            {snapshot.hooksStale ? <p className="welcome-hint">Reconnect hooks to see chat questions</p> : null}
            <div className="welcome-actions">
              <button type="button" className="button-outline" onClick={() => send({ type: 'hooks:connect' })}>
                Connect Kiro hooks
              </button>
            </div>
          </div>
        </li>
      </ol>

      <footer className="welcome-foot">
        <p className="welcome-dark">
          {snapshot.prefs.brighterHouse ? (
            <>Brighter house is on. Change it in the &#8943; menu.</>
          ) : (
            <>
              Too dark?{' '}
              <button type="button" className="link-button" onClick={() => send({ type: 'prefs:set', brighterHouse: true })}>
                Turn on Brighter house
              </button>{' '}
              in the &#8943; menu.
            </>
          )}
        </p>
        <button
          type="button"
          className="button-ghost"
          onClick={() => {
            send({ type: 'onboarding:dismiss' });
            onClose();
          }}
        >
          Don&rsquo;t show again
        </button>
      </footer>
    </aside>
  );
}

/** A brass ring that fills with a tick when the step is done. The text beside it says the same. */
function Tick({ done }: { done: boolean }) {
  return (
    <span className={`welcome-tick${done ? ' welcome-tick-done' : ''}`} role="img" aria-label={done ? 'done' : 'not done yet'}>
      {done ? (
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M3.2 8.4 6.6 11.6 12.8 4.6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
    </span>
  );
}
