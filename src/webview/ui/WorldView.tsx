// Mounts the canvas world. It passes snapshots in and routes what the player uses to one function.
// The App gets a small handle to frame rooms, visit a table and tell the world a modal is open.

import { memo, useEffect, useRef, type MutableRefObject } from 'react';
import type { Slot, Snapshot } from '../../shared/types';
import { World } from '../engine/world';
import type { Interaction } from '../engine/interactables';

/** What the panels may ask of the world. None of it changes studio state. */
export interface WorldHandle {
  focusRoom(slot: Slot): void;
  toggleRoom(slot: Slot): void;
  /** Frames the Rookery. */
  focusRookery(): void;
  /** A second click on the framed Rookery returns to the overview. */
  toggleRookery(): void;
  /** Sends a crow to ring the Rookery's bell. */
  rookeryBell(): void;
  visit(sessionId: string): void;
  /** Leaves room focus. Returns false when the camera was not framing a room. */
  back(): boolean;
  setModal(open: boolean): void;
  /** Stops drawing completely, and starts again. Used while a game is open. */
  setPaused(paused: boolean): void;
  /** Rain streaks on the north windows. On while the ambience is rain. */
  setRain(on: boolean): void;
  /** A steaming mug appears by an agent's laptop, and the camera goes there. */
  deliverMug(sessionId: string): void;
  /** A golden note slides from the builder's seat to the reviewer's seat. */
  handoff(fromSessionId: string, toSessionId: string): void;
}

interface WorldViewProps {
  snapshot: Snapshot | null;
  toast: (text: string) => void;
  onInteract: (target: Interaction) => void;
  handle: MutableRefObject<WorldHandle | null>;
  /** Screen pixels at the edges that other UI covers. */
  insetTop: number;
  insetRight: number;
}

export const WorldView = memo(function WorldView({ snapshot, toast, onInteract, handle, insetTop, insetRight }: WorldViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<World | null>(null);
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const interactRef = useRef(onInteract);
  interactRef.current = onInteract;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const world = new World(canvas, {
      onInteract: (target) => interactRef.current(target),
      onToast: (text) => toastRef.current(text),
    });
    worldRef.current = world;
    handle.current = {
      focusRoom: (slot) => world.focusRoom(slot),
      toggleRoom: (slot) => world.toggleRoom(slot),
      focusRookery: () => world.focusRookery(),
      toggleRookery: () => world.toggleRookery(),
      rookeryBell: () => world.rookeryBell(),
      visit: (sessionId) => world.visit(sessionId),
      back: () => world.back(),
      setModal: (open) => world.setModal(open),
      setPaused: (paused) => world.setPaused(paused),
      setRain: (on) => world.setRain(on),
      deliverMug: (sessionId) => world.deliverMug(sessionId),
      handoff: (from, to) => world.handoff(from, to),
    };
    return () => {
      handle.current = null;
      world.dispose();
      worldRef.current = null;
    };
  }, [handle]);

  useEffect(() => {
    if (snapshot) {
      worldRef.current?.setSnapshot(snapshot);
    }
  }, [snapshot]);

  useEffect(() => {
    worldRef.current?.setInsets({ top: insetTop, right: insetRight });
  }, [insetTop, insetRight]);

  return (
    <div className="world">
      <canvas ref={canvasRef} className="world-canvas" aria-label="The Kiro Familiars house" />
      <p className="world-keys">
        WASD move &middot; E use &middot; 1-5 rooms &middot; H atrium &middot; V follow &middot; G grimoire &middot; Tab ready &middot; Esc back
      </p>
    </div>
  );
});