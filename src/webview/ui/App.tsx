// The webview's root. It owns the one message subscription: it keeps the latest snapshot, passes it
// to the canvas world and to the panels, and keeps the layer stack that Esc closes. It also keeps
// the debug view behind a small toggle (the ` key).
//
// The webview never changes studio state. Panels send typed messages, and the next snapshot shows
// the result. What lives here is only what is on screen: which panel is open and which toasts show.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { HostToWebview } from '../../shared/protocol';
import type { Notification, Room, Slot, Snapshot } from '../../shared/types';
import { hostIsStale, normaliseSnapshot } from '../../shared/snapshot';
import { onMessage, send } from '../bridge';
import { ROOKERY_ID } from '../../shared/crew';
import { ROOKERY_BELL_SLOT, playBell, playSound, setAmbience, setSoundEnabled } from '../audio/sounds';
import { crewCues } from './crewSounds';
import { TOP_BAR_HEIGHT, DRAWER_WIDTH } from '../engine/camera';
import type { Interaction } from '../engine/interactables';
import { openInteraction } from '../interactions';
import { Book } from './Book';
import { CallingCards } from './CallingCards';
import { DebugView } from './DebugView';
import { CrewsPanel } from './CrewsPanel';
import { Dossier } from './Dossier';
import { ErrorBoundary } from './ErrorBoundary';
import { Ledger } from './Ledger';
import { Todo } from './Todo';
import { GameOverlay, MINIGAMES_SLICE, readCurtain, type CurtainInfo } from './GameOverlay';
import { GameShelf } from './GameShelf';
import { GAMES, resolveGame } from '../games/registry';
import { publishNight } from './nightBus';
import { NewRoomDialog } from './NewRoomDialog';
import { TaskBoard, type BoardPrefill } from './TaskBoard';
import { Toasts, type ToastItem } from './Toasts';
import { TopBar } from './TopBar';
import { Welcome, onboardingSteps } from './Welcome';
import { WorldView, type WorldHandle } from './WorldView';

/** Set by the build: true only in the local preview and watch builds. The packaged extension and the pages demo have no debug view. */
declare const __DEBUG_VIEW__: boolean;

const EFFECT_LOG_LENGTH = 10;
const TOAST_MS = 3600;
/** Width of the debug drawer, in CSS pixels. The camera keeps this much of the canvas clear. */
const DEBUG_DRAWER_WIDTH = 440;

/** A panel that Esc can close. Room focus is the layer under all of these. */
type Layer =
  | { kind: 'new-room' }
  | { kind: 'board'; roomId: string; prefill?: BoardPrefill }
  | { kind: 'book'; /** The spec folder the Grimoire opens on. */ spec?: string }
  | { kind: 'ledger' }
  | { kind: 'todo' }
  | { kind: 'crews' }
  | { kind: 'dossier'; sessionId: string }
  | { kind: 'welcome' }
  | { kind: 'game'; gameId: string };

/** The OS "reduce motion" preference applies until the user or the setting chooses. Every consumer then sees one value. */
function withOsMotion(state: Snapshot): Snapshot {
  if (state.prefs.reducedMotionSet === true || typeof window.matchMedia !== 'function') {
    return state;
  }
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return state;
  }
  return { ...state, prefs: { ...state.prefs, reducedMotion: true } };
}

/**
 * Which layer closes first: the highest rank. A later panel (the ledger) gets a rank here and a
 * case in `render` below.
 */
const LAYER_RANK: Record<Layer['kind'], number> = {
  welcome: 0,
  board: 1,
  book: 2,
  crews: 3,
  ledger: 4,
  todo: 4.5,
  dossier: 5,
  'new-room': 6,
  game: 7,
};

/** Adds a layer to the stack, replacing one of the same kind. The stack stays sorted by rank, top last. */
function pushLayer(stack: readonly Layer[], layer: Layer): Layer[] {
  return [...stack.filter((item) => item.kind !== layer.kind), layer].sort((a, b) => LAYER_RANK[a.kind] - LAYER_RANK[b.kind]);
}

export function App() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [effects, setEffects] = useState<string[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [debugOpen, setDebugOpen] = useState(false);
  const [layers, setLayers] = useState<Layer[]>([]);
  const nextToast = useRef(1);
  const world = useRef<WorldHandle | null>(null);
  const layersRef = useRef<Layer[]>([]);
  layersRef.current = layers;
  const snapshotRef = useRef<Snapshot | null>(null);
  snapshotRef.current = snapshot;
  /** A room the host asked to frame before its snapshot or the world was ready. */
  const pendingFocus = useRef<string | null>(null);

  const toast = useCallback((text: string) => {
    const id = nextToast.current;
    nextToast.current += 1;
    setToasts((previous) => [...previous.slice(-2), { id, text }]);
    window.setTimeout(() => setToasts((previous) => previous.filter((t) => t.id !== id)), TOAST_MS);
  }, []);

  const openLayer = useCallback((layer: Layer) => setLayers((stack) => pushLayer(stack, layer)), []);
  const closeKind = useCallback(
    (kind: Layer['kind']) => setLayers((stack) => stack.filter((item) => item.kind !== kind)),
    [],
  );

  const openBoard = useCallback(
    (roomId: string) => {
      playSound('wood-tap');
      openLayer({ kind: 'board', roomId });
    },
    [openLayer],
  );
  const openWing = useCallback((slot: Slot) => send({ type: 'room:assign', slot }), []);
  // The book and the ledger cover the house, so they put the board and the dossier away first.
  const openBook = useCallback(
    (spec?: unknown) =>
      setLayers((stack) =>
        pushLayer(stack.filter((item) => item.kind !== 'board' && item.kind !== 'dossier'), {
          kind: 'book',
          ...(typeof spec === 'string' ? { spec } : {}),
        }),
      ),
    [],
  );
  const openLedger = useCallback(
    () => setLayers((stack) => pushLayer(stack.filter((item) => item.kind !== 'board' && item.kind !== 'dossier'), { kind: 'ledger' })),
    [],
  );
  const openTodo = useCallback(
    () => setLayers((stack) => pushLayer(stack.filter((item) => item.kind !== 'board' && item.kind !== 'dossier'), { kind: 'todo' })),
    [],
  );
  /** The to-do list gives a task to a room: the list closes and the room's board opens with the task filled in. */
  const giveTodo = useCallback(
    (roomId: string, prefill: BoardPrefill) => {
      playSound('wood-tap');
      setLayers((stack) => pushLayer(stack.filter((item) => item.kind !== 'todo'), { kind: 'board', roomId, prefill }));
    },
    [],
  );
  const openCrews = useCallback(
    () => setLayers((stack) => pushLayer(stack.filter((item) => item.kind !== 'board' && item.kind !== 'dossier'), { kind: 'crews' })),
    [],
  );
  const openDossier = useCallback(
    (sessionId: string) => {
      playSound('wood-tap');
      // The board covers the table. Opening an agent from it puts the board away.
      setLayers((stack) => pushLayer(stack.filter((item) => item.kind !== 'board'), { kind: 'dossier', sessionId }));
    },
    [],
  );
  const closeDossier = useCallback(() => closeKind('dossier'), [closeKind]);
  const openGame = useCallback(
    (gameId: string) => {
      playSound('wood-tap');
      openLayer({ kind: 'game', gameId });
    },
    [openLayer],
  );

  const focusRoom = useCallback((room: Room) => world.current?.toggleRoom(room.slot), []);

  const applyPendingFocus = useCallback(() => {
    const roomId = pendingFocus.current;
    const room = snapshotRef.current?.rooms.find((candidate) => candidate.id === roomId);
    if (room && world.current) {
      pendingFocus.current = null;
      world.current.focusRoom(room.slot);
    }
  }, []);

  useEffect(() => {
    const stop = onMessage((message: HostToWebview) => {
      if (message.type === 'folder:picked') {
        // The new-room dialog listens for this itself.
        return;
      }
      if (message.type === 'night:game' || message.type === 'night:notes') {
        // One-off data for the open night game or the notes view; never part of the snapshot.
        publishNight(message);
        return;
      }
      if (message.type === 'state:snapshot') {
        // Every snapshot passes through normaliseSnapshot first, so an older host cannot crash a panel.
        setSnapshot(withOsMotion(normaliseSnapshot(message.state)));
        return;
      }
      if (message.type === 'effect:focus-room') {
        pendingFocus.current = message.roomId;
        applyPendingFocus();
        return;
      }
      if (message.type === 'effect:open-dossier') {
        openDossier(message.sessionId);
        return;
      }
      if (message.type === 'effect:handoff') {
        world.current?.handoff(message.fromSessionId, message.toSessionId);
        playSound('paper-slide');
        setEffects((previous) => [...previous, `golden note from ${message.fromSessionId} to ${message.toSessionId}`].slice(-EFFECT_LOG_LENGTH));
        return;
      }
      if (message.type === 'effect:bell') {
        if (message.roomId === ROOKERY_ID) {
          playBell(ROOKERY_BELL_SLOT);
          world.current?.rookeryBell();
        }
        // Each room rings its own pitch. The room is found in the last snapshot the webview holds.
        const room = snapshotRef.current?.rooms.find((candidate) => candidate.id === message.roomId);
        if (room) playBell(room.slot);
      }
      if (message.type === 'effect:toast') {
        toast(message.text);
      }
      const line =
        message.type === 'effect:bell' ? `bell rang in room ${message.roomId}` : `toast: ${message.text}`;
      setEffects((previous) => [...previous, line].slice(-EFFECT_LOG_LENGTH));
    });
    // The core builds the Rooms on the first ready and posts a snapshot back.
    send({ type: 'ready' });
    return stop;
  }, [toast, applyPendingFocus, openDossier]);

  useEffect(() => {
    if (snapshot) applyPendingFocus();
  }, [snapshot, applyPendingFocus]);

  // The welcome card opens by itself once, on the first snapshot the host marks as loaded, if the
  // workspace has not dismissed it and a step is still open. Later it opens only from the menu.
  const welcomed = useRef(false);
  useEffect(() => {
    if (!snapshot || !snapshot.loaded || welcomed.current) return;
    welcomed.current = true;
    const steps = onboardingSteps(snapshot);
    const allDone = steps.rooms && steps.demo && steps.hooks;
    if (!snapshot.onboarding.dismissed && !allDone) {
      openLayer({ kind: 'welcome' });
    }
  }, [snapshot, openLayer]);

  // Esc closes the top layer. With no layer open, it leaves room focus.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        const stack = layersRef.current;
        if (stack.length > 0) {
          event.preventDefault();
          const top = stack[stack.length - 1];
          closeKind(top.kind);
        } else {
          world.current?.back();
        }
        return;
      }
      // With a game open, Esc is the only key that does anything to the house.
      if (layersRef.current.some((layer) => layer.kind === 'game')) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
        return;
      }
      if (__DEBUG_VIEW__ && event.key === '`' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        setDebugOpen((open) => !open);
        return;
      }
      if (event.key.toLowerCase() === 'g' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        openBook();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeKind, openBook]);

  const reducedMotion = snapshot?.prefs.reducedMotion ?? false;
  useEffect(() => {
    document.documentElement.dataset.reducedMotion = String(reducedMotion);
  }, [reducedMotion]);

  // Sound and ambience follow their settings. Each effect runs only when its own setting changes, so
  // a snapshot that leaves the settings alone starts and stops nothing.
  const soundEnabled = snapshot?.prefs.soundEnabled;
  useEffect(() => {
    if (soundEnabled !== undefined) setSoundEnabled(soundEnabled);
  }, [soundEnabled]);
  const ambience = snapshot?.prefs.ambience;
  useEffect(() => {
    if (ambience === undefined) return;
    setAmbience(ambience);
    world.current?.setRain(ambience === 'rain');
  }, [ambience]);

  // A familiar whose hood lifts shimmers. The first snapshot only records each state, so reloading
  // the house does not replay the arrivals already on the table.
  const seenStates = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    if (!snapshot) return;
    const previous = seenStates.current;
    seenStates.current = new Map(snapshot.sessions.map((session): [string, string] => [session.id, session.state]));
    if (previous === null) return;
    const arrived = snapshot.sessions.some(
      (session) => session.state === 'hood-reveal' && previous.get(session.id) !== 'hood-reveal',
    );
    if (arrived) playSound('hood-shimmer');
  }, [snapshot]);

  // The crows caw when a crew session arrives or a stage starts. The first snapshot plays nothing.
  const lastCrewSnapshot = useRef<Snapshot | null>(null);
  useEffect(() => {
    if (!snapshot) return;
    const previous = lastCrewSnapshot.current;
    lastCrewSnapshot.current = snapshot;
    for (const cue of crewCues(previous, snapshot)) playSound(cue);
  }, [snapshot]);

  // While the board, the Book or the new-room dialog is open, the world ignores the keyboard.
  const gameLayer = layers.find((layer) => layer.kind === 'game');
  const gameOpen = gameLayer !== undefined;
  const modalOpen = gameOpen || layers.some((layer) => layer.kind === 'board' || layer.kind === 'book' || layer.kind === 'ledger' || layer.kind === 'todo' || layer.kind === 'crews' || layer.kind === 'new-room');
  useEffect(() => {
    world.current?.setModal(modalOpen);
  }, [modalOpen]);

  // While a game is open the house does not draw at all.
  useEffect(() => {
    world.current?.setPaused(gameOpen);
  }, [gameOpen]);

  // The freeze curtain. A card that arrives while a game is open drops it. The flag is saved in the
  // minigames slice, so it survives a reload. Cards already on the table when a game opens do not.
  const seenCards = useRef<Set<string> | null>(null);
  const freezeSent = useRef(false);
  useEffect(() => {
    if (!snapshot) return;
    const seen = seenCards.current ?? new Set(snapshot.notifications.map((card) => card.id));
    const fresh = snapshot.notifications.filter((card) => !seen.has(card.id));
    for (const card of snapshot.notifications) seen.add(card.id);
    seenCards.current = seen;
    const game = layersRef.current.find((layer) => layer.kind === 'game');
    if (game && game.kind === 'game' && fresh.length > 0 && !readCurtain(snapshot).frozen) {
      const card = fresh[fresh.length - 1];
      freezeSent.current = true;
      send({
        type: 'minigame:patch',
        game: MINIGAMES_SLICE,
        patch: {
          autoPause: true,
          open: game.gameId,
          paused: { kind: card.kind, name: card.name, sessionId: card.sessionId, cardId: card.id, chat: card.ask === 'chat' },
        },
      });
    }
  }, [snapshot]);

  // A game that was frozen when the webview reloaded opens again, behind its curtain.
  const restored = useRef(false);
  useEffect(() => {
    if (!snapshot || restored.current) return;
    restored.current = true;
    const saved = readCurtain(snapshot);
    if (saved.frozen) {
      // The agent behind the curtain is gone after a reload, so the curtain goes too.
      const alive = saved.info !== null && snapshot.sessions.some((session) => session.id === saved.info?.sessionId);
      if (alive) {
        openLayer({ kind: 'game', gameId: resolveGame(snapshot, saved.game)?.id ?? GAMES[0].id });
      } else {
        send({ type: 'minigame:patch', game: MINIGAMES_SLICE, patch: { autoPause: false, paused: null } });
      }
    }
  }, [snapshot, openLayer]);

  // Closing a game, by any route, takes the curtain away, so a reload does not bring it back.
  const wasOpen = useRef(false);
  useEffect(() => {
    const frozen = snapshotRef.current !== null && readCurtain(snapshotRef.current).frozen;
    if (wasOpen.current && !gameOpen && (frozen || freezeSent.current)) {
      send({ type: 'minigame:patch', game: MINIGAMES_SLICE, patch: { autoPause: false, paused: null } });
    }
    if (!gameOpen) freezeSent.current = false;
    wasOpen.current = gameOpen;
  }, [gameOpen]);

  // Dossier and board layers whose target is gone close by themselves.
  useEffect(() => {
    if (!snapshot) return;
    for (const layer of layersRef.current) {
      if (layer.kind === 'board' && !snapshot.rooms.some((room) => room.id === layer.roomId)) {
        closeKind('board');
      }
    }
  }, [snapshot, closeKind]);

  const onInteract = useCallback(
    (target: Interaction) => openInteraction(target, { toast, openBoard, openWing, openDossier, openBook, openLedger, openTodo, openCrews, openGame }),
    [toast, openBoard, openWing, openDossier, openBook, openLedger, openTodo, openCrews, openGame],
  );

  const visitCard = useCallback(
    (card: Notification) => {
      world.current?.visit(card.sessionId);
      openDossier(card.sessionId);
      send({ type: 'notification:dismiss', id: card.id });
    },
    [openDossier],
  );

  /** Visit the table: the game closes and the agent's dossier opens. */
  const visitFromGame = useCallback(
    (info: CurtainInfo | null) => {
      closeKind('game');
      if (!info) return;
      world.current?.visit(info.sessionId);
      openDossier(info.sessionId);
      if (info.cardId !== '') send({ type: 'notification:dismiss', id: info.cardId });
    },
    [closeKind, openDossier],
  );

  /** A brewed mug: the game closes, a mug steams by the agent's laptop and the camera goes there. */
  const deliverMug = useCallback(
    (sessionId: string, flavour: string) => {
      closeKind('game');
      world.current?.deliverMug(sessionId);
      send({ type: 'mug:deliver', sessionId, flavour });
    },
    [closeKind],
  );

  const dossier = layers.find((layer) => layer.kind === 'dossier');
  const board = layers.find((layer) => layer.kind === 'board');
  const welcome = layers.some((layer) => layer.kind === 'welcome');
  const topLayer = layers[layers.length - 1];
  const newRoom = layers.some((layer) => layer.kind === 'new-room');
  const debugWidth = __DEBUG_VIEW__ && debugOpen ? DEBUG_DRAWER_WIDTH : 0;
  const dossierWidth = dossier ? DRAWER_WIDTH : 0;

  return (
    <>
      <WorldView
        snapshot={snapshot}
        toast={toast}
        onInteract={onInteract}
        handle={world}
        insetTop={TOP_BAR_HEIGHT}
        insetRight={debugWidth + dossierWidth}
      />

      <TopBar
        snapshot={snapshot}
        onFocusRoom={focusRoom}
        onSpecs={openBook}
        onLedger={openLedger}
        onTodo={openTodo}
        onRookery={() => world.current?.toggleRookery()}
        onCrews={openCrews}
        onNewRoomFolder={() => openLayer({ kind: 'new-room' })}
        onWelcome={() => openLayer({ kind: 'welcome' })}
      />

      {snapshot && welcome ? <Welcome snapshot={snapshot} onClose={() => closeKind('welcome')} /> : null}

      {snapshot && hostIsStale(snapshot) ? (
        <p className="stale-note ui-layer" role="status">
          Kiro Familiars was updated &mdash; run Developer: Reload Window to finish.
        </p>
      ) : null}

      {snapshot ? <CallingCards snapshot={snapshot} onVisit={visitCard} onOpenSpec={openBook} onPlayNight={openGame} /> : null}

      {snapshot && dossier && dossier.kind === 'dossier' ? (
        <div className="dossier-slot" style={{ right: debugWidth }}>
          <Dossier snapshot={snapshot} sessionId={dossier.sessionId} onClose={closeDossier} onOpenSpec={openBook} />
        </div>
      ) : null}

      {snapshot && board && board.kind === 'board' ? (
        <TaskBoard
          snapshot={snapshot}
          roomId={board.roomId}
          prefill={board.prefill}
          onClose={() => closeKind('board')}
          onOpenDossier={openDossier}
        />
      ) : null}

      {snapshot && topLayer?.kind === 'book' ? (
        <Book key={topLayer.spec ?? ''} snapshot={snapshot} initialSpec={topLayer.spec} onClose={() => closeKind('book')} toast={toast} />
      ) : null}

      {snapshot && topLayer?.kind === 'ledger' ? <Ledger snapshot={snapshot} onClose={() => closeKind('ledger')} /> : null}

      {snapshot && topLayer?.kind === 'todo' ? <Todo snapshot={snapshot} onClose={() => closeKind('todo')} onGive={giveTodo} toast={toast} /> : null}

      {snapshot && topLayer?.kind === 'crews' ? (
        <ErrorBoundary onClose={() => closeKind('crews')}>
          <CrewsPanel
            snapshot={snapshot}
            onClose={() => closeKind('crews')}
            onOpenDossier={(sessionId) => {
              closeKind('crews');
              openDossier(sessionId);
            }}
            onSent={() => {
              closeKind('crews');
              world.current?.focusRookery();
            }}
          />
        </ErrorBoundary>
      ) : null}

      {newRoom ? <NewRoomDialog workspaceName={snapshot?.workspaceName ?? ''} onClose={() => closeKind('new-room')} /> : null}

      <GameShelf onOpen={openGame} unopened={snapshot?.night.parcels.length ?? 0} />

      {snapshot && gameLayer && gameLayer.kind === 'game' ? (
        <GameOverlay
          snapshot={snapshot}
          gameId={gameLayer.gameId}
          onSelect={openGame}
          onClose={() => closeKind('game')}
          onVisit={visitFromGame}
          onDeliver={deliverMug}
        />
      ) : null}

      {__DEBUG_VIEW__ ? (
      <button
        type="button"
        className={`debug-toggle${debugOpen ? ' debug-toggle-open' : ''}`}
        aria-pressed={debugOpen}
        title="Debug view (`)"
        onClick={() => setDebugOpen((open) => !open)}
      >
        `
      </button>
      ) : null}
      {__DEBUG_VIEW__ && debugOpen ? (
        <aside className="debug-drawer" style={{ width: `min(${DEBUG_DRAWER_WIDTH}px, 100%)` }}>
          <DebugView snapshot={snapshot} effects={effects} />
        </aside>
      ) : null}

      <Toasts toasts={toasts} />
    </>
  );
}
