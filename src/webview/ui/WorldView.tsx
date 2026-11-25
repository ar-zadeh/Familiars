// Mounts the canvas world. It passes snapshots in and routes what the player uses to one function.

import { memo, useEffect, useRef } from 'react';
import type { Snapshot } from '../../shared/types';
import { World } from '../engine/world';
import { openInteraction } from '../interactions';

interface WorldViewProps {
  snapshot: Snapshot | null;
  toast: (text: string) => void;
  /** Screen pixels at the right edge that other UI covers. */
  insetRight: number;
}

export const WorldView = memo(function WorldView({ snapshot, toast, insetRight }: WorldViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<World | null>(null);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const world = new World(canvas, {
      onInteract: (target) => openInteraction(target, { toast: (text) => toastRef.current(text) }),
      onToast: (text) => toastRef.current(text),
    });
    worldRef.current = world;
    return () => {
      world.dispose();
      worldRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (snapshot) {
      worldRef.current?.setSnapshot(snapshot);
    }
  }, [snapshot]);

  useEffect(() => {
    worldRef.current?.setInsets({ right: insetRight });
  }, [insetRight]);

  return (
    <div className="world">
      <canvas ref={canvasRef} className="world-canvas" aria-label="The Kiro Familiars house" />
      <p className="world-keys">
        WASD move &middot; E use &middot; 1-4 rooms &middot; H atrium &middot; V follow &middot; G grimoire &middot; Tab ready &middot; Esc back
      </p>
    </div>
  );
});
