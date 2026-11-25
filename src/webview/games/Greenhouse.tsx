// Spirit Greenhouse & Slow Brew Bar. Three ghostly plants to mist and prune, and a slow brew that
// ends in a mug for one of the agents at work. Nothing decays, nothing is timed and nothing can be
// lost. Every action saves at once, as this game's own slice of state.

import { useEffect, useMemo, useRef, useState } from 'react';
import { nameOf } from '../../shared/roomText';
import { isStillWorking } from '../../shared/status';
import { playSound } from '../audio/sounds';
import { drawPlant, PLANT_H, PLANT_W, type PlantKind } from './plantArt';
import type { GameProps } from './types';
import { useSaved } from './useSaved';

const MAX_STAGE = 4;
const MIST_AMOUNT = 18;
/** A trimmed plant that is this wet grows a stage when it is misted. */
const GROW_WHEN_MISTED = 88;
/** Pruning a plant that is already this wet makes it grow at once. */
const GROW_WHEN_PRUNED = 80;
const NOTE_SAVE_MS = 600;

interface Plant {
  stage: number;
  hydration: number;
  trimmed: boolean;
}

type Plants = Record<PlantKind, Plant>;

const PLANT_KINDS: ReadonlyArray<{ kind: PlantKind; name: string; blurb: string }> = [
  { kind: 'moonfern', name: 'Moon Fern', blurb: 'Silver fronds that drink the moonlight.' },
  { kind: 'ghostivy', name: 'Ghost Ivy', blurb: 'A pale vine that climbs on nothing.' },
  { kind: 'lanternmoss', name: 'Lantern Moss', blurb: 'Soft moss hung with tiny lanterns.' },
];

const FLAVOURS = ['Spiced Matcha', 'Midnight Pour-Over', 'Chamomile Mist'] as const;
/** The four stages of a brew, four presses. The button names the next one, and the last press makes the mug ready. */
const BREW_STAGES = ['grind', 'steep', 'pour', 'garnish'] as const;
const BREW_VERBS = ['Grind the leaves', 'Let it steep', 'Pour', 'Garnish'] as const;

export const GREENHOUSE_DEFAULTS: Record<string, unknown> = {
  plants: {
    moonfern: { stage: 1, hydration: 30, trimmed: false },
    ghostivy: { stage: 1, hydration: 30, trimmed: false },
    lanternmoss: { stage: 1, hydration: 30, trimmed: false },
  },
  flavour: FLAVOURS[0],
  /** How many brew stages are done, 0 to 4. */
  brew: 0,
  note: '',
};

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function readPlants(raw: unknown): Plants {
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const out = {} as Plants;
  for (const { kind } of PLANT_KINDS) {
    const item = source[kind];
    const plant = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {};
    out[kind] = {
      stage: clamp(Math.round(Number(plant.stage) || 1), 1, MAX_STAGE),
      hydration: clamp(Math.round(Number(plant.hydration) || 0), 0, 100),
      trimmed: plant.trimmed === true,
    };
  }
  return out;
}

/** Mist adds hydration. A trimmed plant that is wet enough grows a stage, and is no longer trimmed. */
export function mist(plant: Plant): Plant {
  const hydration = Math.min(100, plant.hydration + MIST_AMOUNT);
  if (plant.trimmed && hydration >= GROW_WHEN_MISTED && plant.stage < MAX_STAGE) {
    return { stage: plant.stage + 1, hydration, trimmed: false };
  }
  return { ...plant, hydration };
}

/** Prune marks the plant as trimmed. A plant that is already wet grows at once. */
export function prune(plant: Plant): Plant {
  if (plant.stage >= MAX_STAGE) return plant;
  if (plant.hydration >= GROW_WHEN_PRUNED) {
    return { ...plant, stage: plant.stage + 1, trimmed: false };
  }
  return { ...plant, trimmed: true };
}

function PlantCard({
  kind,
  name,
  blurb,
  plant,
  frozen,
  onMist,
  onPrune,
}: {
  kind: PlantKind;
  name: string;
  blurb: string;
  plant: Plant;
  frozen: boolean;
  onMist: () => void;
  onPrune: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) drawPlant(canvas.current, kind, plant.stage, plant.hydration);
  }, [kind, plant.stage, plant.hydration]);

  const grown = plant.stage >= MAX_STAGE;
  return (
    <article className={`plant plant-${kind}`}>
      <div className="plant-stage">
        <span className="plant-glow" aria-hidden="true" />
        <canvas ref={canvas} className="plant-canvas" style={{ width: PLANT_W, height: PLANT_H }} aria-label={`${name}, stage ${plant.stage} of ${MAX_STAGE}`} />
      </div>
      <h4 className="plant-name">{name}</h4>
      <p className="plant-blurb">{blurb}</p>
      <p className="plant-line">
        Stage {plant.stage} of {MAX_STAGE}
        {plant.stage >= 3 ? <span className="plant-bloom"> &middot; in bloom</span> : null}
        {plant.trimmed ? <span className="plant-trim"> &middot; trimmed</span> : null}
      </p>
      <div className="meter" role="img" aria-label={`Hydration ${plant.hydration} of 100`}>
        <span className="meter-fill" style={{ width: `${plant.hydration}%` }} />
        <span className="meter-text">Hydration {plant.hydration}</span>
      </div>
      <div className="plant-actions">
        <button type="button" className="button-outline" disabled={frozen || plant.hydration >= 100} onClick={onMist}>
          {plant.hydration >= 100 ? 'Quenched' : 'Mist'}
        </button>
        <button type="button" className="button-outline" disabled={frozen || grown} onClick={onPrune}>
          {grown ? 'Full grown' : plant.trimmed ? 'Trimmed' : 'Prune'}
        </button>
      </div>
    </article>
  );
}

export function Greenhouse({ state, patch, snapshot, frozen, onDeliver }: GameProps) {
  const { current, save } = useSaved(state, patch);
  const view = current();

  const plants = readPlants(view.plants);
  const flavour = FLAVOURS.find((candidate) => candidate === view.flavour) ?? FLAVOURS[0];
  const brew = clamp(Math.round(Number(view.brew) || 0), 0, BREW_STAGES.length);

  const changePlant = (kind: PlantKind, change: (plant: Plant) => Plant): void => {
    const now = readPlants(current().plants);
    const next = change(now[kind]);
    // A plant that reaches full growth gets the finishing arpeggio.
    if (next.stage === MAX_STAGE && now[kind].stage < MAX_STAGE) playSound('arpeggio');
    save({ plants: { ...now, [kind]: next } });
  };

  const agents = useMemo(
    () =>
      snapshot.sessions
        .filter((session) => session.roomId !== null && isStillWorking(session.state))
        .map((session) => ({
          id: session.id,
          name: nameOf(session.id),
          room: snapshot.rooms.find((room) => room.id === session.roomId)?.name ?? '',
        })),
    [snapshot.sessions, snapshot.rooms],
  );

  // The scratchpad keeps its own text while it is typed, and saves a moment after the last key.
  const [note, setNote] = useState(typeof state.note === 'string' ? state.note : '');
  const pendingNote = useRef<string | null>(null);
  const patchRef = useRef(patch);
  patchRef.current = patch;
  const timer = useRef(0);
  const onNote = (text: string): void => {
    setNote(text);
    pendingNote.current = text;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (pendingNote.current !== null) patchRef.current({ note: pendingNote.current });
      pendingNote.current = null;
    }, NOTE_SAVE_MS);
  };
  // Closing the game, or hiding the panel, saves what was typed. A hidden panel is torn down without an unmount.
  useEffect(() => {
    const flush = (): void => {
      window.clearTimeout(timer.current);
      if (pendingNote.current !== null) patchRef.current({ note: pendingNote.current });
      pendingNote.current = null;
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  const ready = brew >= BREW_STAGES.length;
  return (
    <div className="greenhouse">
      <header className="game-title-block">
        <h3 className="game-title">Spirit Greenhouse</h3>
        <p className="game-lede">Mist the plants and prune them when they are damp. They grow at their own pace, and they never wilt.</p>
      </header>
      <div className="plants">
        {PLANT_KINDS.map(({ kind, name, blurb }) => (
          <PlantCard
            key={kind}
            kind={kind}
            name={name}
            blurb={blurb}
            plant={plants[kind]}
            frozen={frozen}
            onMist={() => {
              changePlant(kind, mist);
              playSound('mist');
            }}
            onPrune={() => changePlant(kind, prune)}
          />
        ))}
      </div>

      <section className="brew" aria-label="Slow Brew Bar">
        <h3 className="game-title game-title-small">Slow Brew Bar</h3>
        <div className="flavours" role="group" aria-label="Flavour">
          {FLAVOURS.map((name) => (
            <button
              key={name}
              type="button"
              className={`flavour${name === flavour ? ' flavour-picked' : ''}`}
              aria-pressed={name === flavour}
              disabled={frozen}
              onClick={() => {
                if (name !== flavour) save({ flavour: name, brew: 0 });
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <ol className="brew-steps" aria-label="Brewing steps">
          {BREW_STAGES.map((stage, index) => (
            <li key={stage} className={`brew-step${index < brew ? ' brew-step-done' : ''}${index === brew ? ' brew-step-next' : ''}`}>
              <span className="brew-pip" aria-hidden="true" />
              {stage}
            </li>
          ))}
        </ol>
        {ready ? (
          <p className="brew-ready">
            A mug of {flavour} is ready.{' '}
            <button type="button" className="button-ghost" disabled={frozen} onClick={() => save({ brew: 0 })}>
              Brew another
            </button>
          </p>
        ) : (
          <button
            type="button"
            className="button-candle"
            disabled={frozen}
            onClick={() => {
              // The last step finishes the mug, so it gets the arpeggio rather than a bubble.
              playSound(brew + 1 === BREW_STAGES.length ? 'arpeggio' : 'brew');
              save({ brew: brew + 1 });
            }}
          >
            {BREW_VERBS[brew]}
          </button>
        )}

        <div className="deliver">
          <p className="game-label">Deliver to</p>
          {agents.length === 0 ? (
            <p className="game-hint">No agent is at work at a table right now.</p>
          ) : (
            <div className="deliver-row">
              {agents.map((agent) => (
                <button
                  key={agent.id}
                  type="button"
                  className="button-outline"
                  disabled={frozen || !ready}
                  title={ready ? `Leave the mug by ${agent.name}'s laptop` : 'Finish brewing first'}
                  onClick={() => {
                    save({ brew: 0 });
                    onDeliver(agent.id, flavour);
                  }}
                >
                  {agent.name}
                  {agent.room !== '' ? <span className="deliver-room"> {agent.room}</span> : null}
                </button>
              ))}
            </div>
          )}
        </div>

        <label className="scratch">
          <span className="game-label">Wait-time scratchpad</span>
          <textarea
            className="scratch-text"
            rows={4}
            value={note}
            placeholder="Jot down the next task while they work…"
            onChange={(event) => onNote(event.target.value)}
            disabled={frozen}
          />
        </label>
      </section>
    </div>
  );
}
