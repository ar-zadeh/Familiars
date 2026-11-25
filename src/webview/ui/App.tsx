// The webview's root. It owns the one message subscription: it keeps the latest snapshot, passes it
// to the canvas world, and keeps the debug view behind a small toggle (the ` key).

import { useCallback, useEffect, useRef, useState } from 'react';
import type { HostToWebview } from '../../shared/protocol';
import type { Snapshot } from '../../shared/types';
import { onMessage, send } from '../bridge';
import { DebugView } from './DebugView';
import { WorldView } from './WorldView';

const EFFECT_LOG_LENGTH = 10;
const TOAST_MS = 3600;
/** Width of the debug drawer, in CSS pixels. The camera keeps this much of the canvas clear. */
const DEBUG_DRAWER_WIDTH = 440;

interface Toast {
  id: number;
  text: string;
}

export function App() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [effects, setEffects] = useState<string[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [debugOpen, setDebugOpen] = useState(false);
  const nextToast = useRef(1);

  const toast = useCallback((text: string) => {
    const id = nextToast.current;
    nextToast.current += 1;
    setToasts((previous) => [...previous.slice(-2), { id, text }]);
    window.setTimeout(() => setToasts((previous) => previous.filter((t) => t.id !== id)), TOAST_MS);
  }, []);

  useEffect(() => {
    const stop = onMessage((message: HostToWebview) => {
      if (message.type === 'state:snapshot') {
        setSnapshot(message.state);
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
  }, [toast]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
        return;
      }
      if (event.key === '`' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        setDebugOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <WorldView snapshot={snapshot} toast={toast} insetRight={debugOpen ? DEBUG_DRAWER_WIDTH : 0} />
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
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.text}
          </div>
        ))}
      </div>
    </>
  );
}
