import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ABYSSAL_TREASURES_PER_DAY,
  localDayKey,
  recordTreasureFound,
  rollAbyssalDay,
  scoreboardDays,
  type AbyssalQuality,
  type AbyssalState,
} from '../../shared/abyssal';
import { AbyssalEngine, type EnginePhase } from '../games/abyssal/engine';

export interface AbyssalGardenGameProps {
  state: AbyssalState;
  /** Save a new state; the overlay sends it to the host as `minigame:patch { abyssal }`. */
  onChange: (next: AbyssalState) => void;
  /** True while the freeze curtain is down: stop rendering and input, keep GPU resources. */
  paused: boolean;
  /** The manor's sound setting; the dive is silent when it is off. */
  soundEnabled: boolean;
  reducedMotion: boolean;
}

const QUALITIES: Array<{ id: AbyssalQuality; label: string }> = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
];

/** The host's state with this session's finds folded in: its echo can lag a find or two behind. */
function withFinds(state: AbyssalState, today: string, finds: ReadonlySet<string>): AbyssalState {
  let s = rollAbyssalDay(state, today);
  for (const id of finds) s = recordTreasureFound(s, id, today);
  return s;
}

function dayParts(day: string): { num: string; long: string } {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return { num: String(d), long: date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }) };
}

/**
 * Abyssal Garden: a WebGL2 port of Maksymilian Dendura's underwater world (src/webview/games/abyssal/), with a
 * daily hunt for ten hand-sized treasures. Swim within ~1.8 m of one (or click it from up to 6 m) to collect it.
 * No timer and nothing to lose; it freezes behind the curtain and remembers where the diver was.
 */
export const AbyssalGardenGame: React.FC<AbyssalGardenGameProps> = ({ state, onChange, paused, soundEnabled, reducedMotion }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<AbyssalEngine | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const finds = useRef<Set<string>>(new Set());
  const [findsVersion, setFindsVersion] = useState(0);
  const [today, setToday] = useState(() => localDayKey());
  const [phase, setPhase] = useState<EnginePhase>('loading');
  const [progress, setProgress] = useState({ stage: 'Preparing the dive…', value: 0 });
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const [boardOpen, setBoardOpen] = useState(false);
  const [muted, setMuted] = useState(false);

  const latest = useCallback((): AbyssalState => withFinds(stateRef.current, localDayKey(), finds.current), []);
  // findsVersion re-derives the view after a local find, before the host echoes it
  const shown = useMemo(() => withFinds(state, today, finds.current), [state, today, findsVersion]);

  // The engine lives as long as the component: built on mount, freed (with its GL context) on unmount.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return undefined;
    }
    const engine = new AbyssalEngine(canvas, {
      quality: stateRef.current.quality,
      pose: stateRef.current.pose,
      soundEnabled,
      reducedMotion,
      onPhase: setPhase,
      onProgress: (stage, value) => setProgress({ stage, value }),
      onError: setError,
      onMute: setMuted,
      onCollect: (t) => {
        finds.current.add(t.id);
        setFindsVersion((v) => v + 1);
        const next = withFinds(stateRef.current, localDayKey(), finds.current);
        onChangeRef.current(next);
        const n = next.foundToday.length;
        setToast({ text: `Found a ${t.kind.name} · ${n} of ${ABYSSAL_TREASURES_PER_DAY} today`, key: Date.now() });
        if (n >= ABYSSAL_TREASURES_PER_DAY) {
          setBoardOpen(true);
        }
      },
    });
    engineRef.current = engine;
    canvas.focus({ preventScroll: true });
    return () => {
      const pose = engine.getPose();
      engine.dispose();
      engineRef.current = null;
      if (pose) {
        onChangeRef.current({ ...withFinds(stateRef.current, localDayKey(), finds.current), pose });
      }
    };
    // Mount only; later prop changes go through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engineRef.current?.setTreasureDay(today, shown.day === today ? shown.foundToday : []);
  }, [today, shown]);

  // Once the water is ready, the dive takes the keyboard (unless the player is typing somewhere).
  useEffect(() => {
    const canvas = canvasRef.current;
    const active = document.activeElement as HTMLElement | null;
    const typing = !!active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
    if (phase === 'ready' && canvas && !typing) {
      canvas.focus({ preventScroll: true });
    }
  }, [phase]);

  useEffect(() => {
    engineRef.current?.setQuality(state.quality);
  }, [state.quality]);

  useEffect(() => {
    engineRef.current?.setSoundEnabled(soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    engineRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  // Freeze behind the curtain, and remember where the diver was.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    engine.setPaused(paused);
    if (paused) {
      const pose = engine.getPose();
      if (pose) {
        onChangeRef.current({ ...latest(), pose });
      }
    }
  }, [paused, latest]);

  // Midnight: a new day brings new treasures (checked once a minute; no pressure, no countdown).
  useEffect(() => {
    const roll = (): void => {
      const now = localDayKey();
      setToday((d) => (d === now ? d : now));
      const s = stateRef.current;
      if (s.day !== now) {
        finds.current = new Set();
        onChangeRef.current(rollAbyssalDay(s, now));
      }
    };
    roll();
    const id = window.setInterval(roll, 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!toast) {
      return undefined;
    }
    const id = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(id);
  }, [toast]);

  const chooseQuality = (q: AbyssalQuality): void => {
    if (q === stateRef.current.quality) {
      return;
    }
    const pose = engineRef.current?.getPose();
    onChangeRef.current({ ...latest(), quality: q, ...(pose ? { pose } : {}) });
  };

  const foundToday = shown.day === today ? shown.foundToday.length : 0;
  const allFound = foundToday >= ABYSSAL_TREASURES_PER_DAY;
  const days = scoreboardDays(shown, today, 14);
  const best = Math.max(ABYSSAL_TREASURES_PER_DAY, ...days.map((d) => d.found));

  return (
    <div className="game game-abyssal">
      <div className="game-head">
        <div className="game-head-text">
          <h3 className="game-title">Abyssal Garden</h3>
          <p className="game-sub">
            Swim the kelp garden and gather today&rsquo;s ten drifting treasures. No timer, nothing to lose.
          </p>
          <p className="game-sub abyssal-keys">
            <span>Drag to look</span>
            <span>
              <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> swim
            </span>
            <span>
              <kbd>E</kbd> <kbd>Q</kbd> up / down
            </span>
            <span>
              <kbd>Shift</kbd> faster
            </span>
            <span>
              <kbd>←</kbd> <kbd>→</kbd> turn
            </span>
            <span>
              <kbd>1</kbd>–<kbd>6</kbd> viewpoints
            </span>
            <span>
              <kbd>M</kbd> sound
            </span>
          </p>
        </div>
        <div className="game-controls">
          <span className="abyssal-detail" id="abyssal-detail-label">
            Detail
          </span>
          <span className="abyssal-quality" role="group" aria-labelledby="abyssal-detail-label">
            {QUALITIES.map((q) => (
              <button
                key={q.id}
                type="button"
                className={`btn btn-sm${state.quality === q.id ? ' is-active' : ''}`}
                aria-pressed={state.quality === q.id}
                onClick={() => chooseQuality(q.id)}
              >
                {q.label}
              </button>
            ))}
          </span>
          <button
            type="button"
            className={`btn btn-sm${boardOpen ? ' is-active' : ''}`}
            aria-pressed={boardOpen}
            onClick={() => setBoardOpen((o) => !o)}
          >
            Tide ledger
          </button>
        </div>
      </div>

      <div className="abyssal-stage" data-phase={phase}>
        <canvas
          ref={canvasRef}
          className="abyssal-canvas"
          tabIndex={0}
          aria-label="Abyssal Garden. Drag to look; W, A, S, D to swim; E and Q to rise and sink."
        />

        {phase === 'ready' && (
          <div className="abyssal-hud">
            <span className="abyssal-hud-label">Today</span>{' '}
            <span className="abyssal-hud-count">
              {foundToday} / {ABYSSAL_TREASURES_PER_DAY}
            </span>
            {muted && soundEnabled && <span className="abyssal-hud-note">Sound off · M</span>}
          </div>
        )}

        {phase === 'loading' && (
          <div className="abyssal-veil" role="status">
            <div className="abyssal-card">
              <div className="abyssal-card-title">Building the abyss…</div>
              <div className="abyssal-card-stage">{progress.stage}</div>
              <div className="abyssal-progress" aria-hidden>
                <span style={{ transform: `scaleX(${Math.max(0.02, Math.min(1, progress.value))})` }} />
              </div>
            </div>
          </div>
        )}

        {phase === 'error' && (
          <div className="abyssal-veil" role="alert">
            <div className="abyssal-card is-error">
              <div className="abyssal-card-title">The water stays dark</div>
              <div className="abyssal-card-stage">{error}</div>
            </div>
          </div>
        )}

        {toast && phase === 'ready' && (
          <div className="abyssal-toast" role="status" key={toast.key}>
            {toast.text}
          </div>
        )}

        {boardOpen && phase !== 'error' && (
          <aside className="abyssal-board" aria-label="Tide ledger: treasures found each day">
            <div className="abyssal-board-head">
              <h4 className="rule">Tide ledger</h4>
              <button type="button" className="close-x" aria-label="Close the tide ledger" onClick={() => setBoardOpen(false)}>
                ×
              </button>
            </div>
            <p className="abyssal-board-sub">Treasures found, the last fourteen days</p>
            <ol className="abyssal-bars">
              {days.map((d) => {
                const parts = dayParts(d.day);
                return (
                  <li
                    key={d.day}
                    className={`abyssal-bar${d.isToday ? ' is-today' : ''}${d.found ? '' : ' is-empty'}`}
                    title={`${d.isToday ? 'Today' : parts.long}: ${d.found} found`}
                  >
                    <span className="abyssal-bar-count">{d.found || '·'}</span>
                    <span className="abyssal-bar-track">
                      <span className="abyssal-bar-fill" style={{ height: `${(d.found / best) * 100}%` }} />
                    </span>
                    <span className="abyssal-bar-day">{parts.num}</span>
                  </li>
                );
              })}
            </ol>
            <div className="abyssal-board-foot">
              <span>
                Today <b className="abyssal-num">{foundToday}</b> of {ABYSSAL_TREASURES_PER_DAY}
              </span>
              <span>
                Total found <b className="abyssal-num">{shown.totalFound}</b>
              </span>
            </div>
            {allFound ? (
              <p className="abyssal-done">All ten found today. New treasures drift in tomorrow.</p>
            ) : (
              <p className="abyssal-hint">
                Look for a soft glow on the kelp floor, around the shipwreck and the whale tail, by the stone arches, in
                the purple grotto and on the floating boulders.
              </p>
            )}
          </aside>
        )}
      </div>
    </div>
  );
};
