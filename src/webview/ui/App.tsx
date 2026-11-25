// The webview's root. It owns the one message subscription: it keeps the latest snapshot, passes it
// to the canvas world and to the panels, and keeps the layer stack that Esc closes. It also keeps
// the debug view behind a small toggle (the ` key).
//
// The webview never changes studio state. Panels send typed messages, and the next snapshot shows
// the result. What lives here is only what is on screen: which panel is open and which toasts show.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { HostToWebview } from '../../shared/protocol';
import type { Notification, Room, Snapshot } from '../../shared/types';
import { onMessage, send } from '../bridge';
import { TOP_BAR_HEIGHT, DRAWER_WIDTH } from '../engine/camera';
import type { Interaction } from '../engine/interactables';
import { openInteraction } from '../interactions';
import { Book } from './Book';
import { CallingCards } from './CallingCards';
import { DebugView } from './DebugView';
import { Dossier } from './Dossier';
import { NewRoomDialog } from './NewRoomDialog';
import { TaskBoard } from './TaskBoard';
import { Toasts, type ToastItem } from './Toasts';
import { TopBar } from './TopBar';
import { WorldView, type WorldHandle } from './WorldView';

const EFFECT_LOG_LENGTH = 10;
const TOAST_MS = 3600;
/** Width of the debug drawer, in CSS pixels. The camera keeps this much of the canvas clear. */
const DEBUG_DRAWER_WIDTH = 440;

/** A panel that Esc can close. Room focus is the layer under all of these. */
type Layer =
  | { kind: 'new-room' }
  | { kind: 'board'; roomId: string }
  | { kind: 'book' }
  | { kind: 'dossier'; sessionId: string };

/**
 * Which layer closes first: the highest rank. Later panels (the games, the ledger) get a rank here
 * and a case in `render` below.
 */
const LAYER_RANK: Record<Layer['kind'], number> = {
  board: 1,
  book: 2,
  dossier: 3,
  'new-room': 4,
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

  const openBoard = useCallback((roomId: string) => openLayer({ kind: 'board', roomId }), [openLayer]);
  const openBook = useCallback(() => openLayer({ kind: 'book' }), [openLayer]);
  const openDossier = useCallback(
    (sessionId: string) => {
      // The board covers the table. Opening an agent from it puts the board away.
      setLayers((stack) => pushLayer(stack.filter((item) => item.kind !== 'board'), { kind: 'dossier', sessionId }));
    },
    [],
  );
  const closeDossier = useCallback(() => closeKind('dossier'), [closeKind]);

  const focusRoom = useCallback((room: Room) => world.current?.focusRoom(room.slot), []);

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
      if (message.type === 'state:snapshot') {
        setSnapshot(message.state);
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
        setEffects((previous) => [...previous, `golden note from ${message.fromSessionId} to ${message.toSessionId}`].slice(-EFFECT_LOG_LENGTH));
        return;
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
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
        return;
      }
      if (event.key === '`' && !event.ctrlKey && !event.metaKey && !event.altKey) {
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

  // While the board, the Book or the new-room dialog is open, the world ignores the keyboard.
  const modalOpen = layers.some((layer) => layer.kind === 'board' || layer.kind === 'book' || layer.kind === 'new-room');
  useEffect(() => {
    world.current?.setModal(modalOpen);
  }, [modalOpen]);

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
    (target: Interaction) => openInteraction(target, { toast, openBoard, openDossier, openBook }),
    [toast, openBoard, openDossier, openBook],
  );

  const visitCard = useCallback(
    (card: Notification) => {
      world.current?.visit(card.sessionId);
      openDossier(card.sessionId);
      send({ type: 'notification:dismiss', id: card.id });
    },
    [openDossier],
  );

  const dossier = layers.find((layer) => layer.kind === 'dossier');
  const board = layers.find((layer) => layer.kind === 'board');
  const topLayer = layers[layers.length - 1];
  const newRoom = layers.some((layer) => layer.kind === 'new-room');
  const debugWidth = debugOpen ? DEBUG_DRAWER_WIDTH : 0;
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
        onNewRoomFolder={() => openLayer({ kind: 'new-room' })}
      />

      {snapshot ? <CallingCards snapshot={snapshot} onVisit={visitCard} /> : null}

      {snapshot && dossier && dossier.kind === 'dossier' ? (
        <div className="dossier-slot" style={{ right: debugWidth }}>
          <Dossier snapshot={snapshot} sessionId={dossier.sessionId} onClose={closeDossier} />
        </div>
      ) : null}

      {snapshot && board && board.kind === 'board' ? (
        <TaskBoard
          snapshot={snapshot}
          roomId={board.roomId}
          onClose={() => closeKind('board')}
          onOpenDossier={openDossier}
        />
      ) : null}

      {snapshot && topLayer?.kind === 'book' ? <Book snapshot={snapshot} onClose={() => closeKind('book')} /> : null}

      {newRoom ? <NewRoomDialog onClose={() => closeKind('new-room')} /> : null}

      <button
        type="button"
        className={`debug-toggle${debugOpen ? ' debug-toggle-open' : ''}`}
        aria-pressed={debugOpen}
        title="Debug view (`)"
        onClick={() => setDebugOpen((open) => !open)}
      >
        `
      </button>
      {debugOpen ? (
        <aside className="debug-drawer" style={{ width: `min(${DEBUG_DRAWER_WIDTH}px, 100%)` }}>
          <DebugView snapshot={snapshot} effects={effects} />
        </aside>
      ) : null}

      <Toasts toasts={toasts} />
    </>
  );
}
