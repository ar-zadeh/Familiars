// The controlled component for one night game. It asks the host to check the game (night:play), builds a
// sealed iframe from the text the host sends back, and talks to it only through kf:1 postMessage. The frame has
// sandbox="allow-scripts" (no allow-same-origin), so it has no parent DOM, no storage and no network (the
// inherited CSP is default-src 'none'). The freeze curtain pauses it; Esc closes the overlay.

import { useEffect, useRef, useState } from 'react';
import { buildFrameHtml, parseFrameMessage } from '../../shared/night/frame';
import type { PageToFrame } from '../../shared/night/frame';
import { staticCheck } from '../../shared/night/staticCheck';
import { send, registerSealedWindow } from '../bridge';
import { onNightGame } from '../ui/nightBus';
import type { NightGameMessage } from '../ui/nightBus';
import type { GameProps } from './types';

const READY_MS = 3000;
const SAVE_EVERY_MS = 100;

type Phase = 'loading' | 'running' | 'stumbled' | 'no-start';

function frameAuth(): { kind: 'nonce'; nonce: string } | { kind: 'hash' } {
  const nonce = document.querySelector('meta[name="kf-nonce"]')?.getAttribute('content') ?? '';
  return nonce !== '' && !nonce.includes('{{') ? { kind: 'nonce', nonce } : { kind: 'hash' };
}

export function NightGameHost({ gameId, state, patch, snapshot, frozen }: GameProps & { gameId: string }) {
  const slot = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const info = snapshot.night.games.find((g) => g.id === gameId);
  const checking = snapshot.night.checking.includes(gameId);

  // The latest values, read by long-lived listeners.
  const live = useRef({ saved: '', patch, frozen, reduced: false, muted: false });
  live.current.saved = typeof state.saved === 'string' ? state.saved : '';
  live.current.patch = patch;
  live.current.frozen = frozen;
  live.current.reduced = snapshot.prefs.reducedMotion;
  live.current.muted = !snapshot.prefs.soundEnabled;

  const post = (message: PageToFrame): void => {
    frameRef.current?.contentWindow?.postMessage(message, '*');
  };

  useEffect(() => {
    let alive = true;
    let readyTimer = 0;
    let saveTimer = 0;
    let lastSave = 0;
    let pending: string | null = null;
    const flush = (): void => {
      saveTimer = 0;
      if (pending === null) return;
      lastSave = Date.now();
      const saved = pending;
      pending = null;
      live.current.patch({ saved });
    };
    const closeFrame = (): void => {
      const frame = frameRef.current;
      if (frame !== null) {
        try {
          frame.contentWindow?.postMessage({ kf: 1, type: 'teardown' } satisfies PageToFrame, '*');
        } catch {
          // The frame may already be gone.
        }
        registerSealedWindow(null);
        frame.remove();
        frameRef.current = null;
      }
    };

    const onFrameMessage = (event: MessageEvent): void => {
      const frame = frameRef.current;
      if (frame === null || event.source !== frame.contentWindow) return;
      const message = parseFrameMessage(event.data);
      if (message === undefined) return;
      switch (message.type) {
        case 'ready':
          window.clearTimeout(readyTimer);
          post({ kf: 1, type: 'init', saved: live.current.saved, reducedMotion: live.current.reduced, muted: live.current.muted });
          setPhase('running');
          if (live.current.frozen) post({ kf: 1, type: 'pause' });
          else frame.focus();
          break;
        case 'save':
          pending = message.json;
          if (Date.now() - lastSave >= SAVE_EVERY_MS) flush();
          else if (saveTimer === 0) saveTimer = window.setTimeout(flush, SAVE_EVERY_MS);
          break;
        case 'escape':
          // The overlay closes on Esc: hand it the key.
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          break;
        case 'error':
          closeFrame();
          setPhase('stumbled');
          break;
      }
    };
    window.addEventListener('message', onFrameMessage);

    const onGame = (message: NightGameMessage): void => {
      if (!alive || message.id !== gameId || frameRef.current !== null) return;
      let title = 'Night game';
      try {
        const manifest = JSON.parse(message.manifest) as { title?: unknown };
        if (typeof manifest.title === 'string') title = manifest.title;
      } catch {
        // staticCheck below reports a bad manifest.
      }
      // The same check again, in the page, so a host that sent bad text is caught here too.
      if (!staticCheck(message.manifest, message.source).ok || slot.current === null) {
        setPhase('stumbled');
        return;
      }
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('title', title);
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.className = 'night-frame';
      try {
        frame.srcdoc = buildFrameHtml({ title, source: message.source, auth: frameAuth() }).html;
      } catch {
        setPhase('stumbled');
        return;
      }
      slot.current.appendChild(frame);
      frameRef.current = frame;
      registerSealedWindow(frame.contentWindow);
      readyTimer = window.setTimeout(() => {
        closeFrame();
        setPhase('no-start');
      }, READY_MS);
    };
    const unsubscribe = onNightGame(onGame);
    send({ type: 'night:play', id: gameId });

    const onVisibility = (): void => {
      if (frameRef.current === null) return;
      if (document.hidden) post({ kf: 1, type: 'pause' });
      else if (!live.current.frozen) post({ kf: 1, type: 'resume' });
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      alive = false;
      unsubscribe();
      window.removeEventListener('message', onFrameMessage);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearTimeout(readyTimer);
      window.clearTimeout(saveTimer);
      if (pending !== null) flush();
      closeFrame();
    };
  }, [gameId]);

  // The freeze curtain: pause the frame and stop it taking pointer input; resume and refocus when it lifts.
  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) return;
    frame.style.pointerEvents = frozen ? 'none' : '';
    if (frozen) {
      post({ kf: 1, type: 'pause' });
    } else if (!document.hidden) {
      post({ kf: 1, type: 'resume' });
      frame.focus();
    }
  }, [frozen, phase]);

  // Sound and motion preferences follow the studio.
  useEffect(() => {
    post({ kf: 1, type: 'prefs', reducedMotion: snapshot.prefs.reducedMotion, muted: !snapshot.prefs.soundEnabled });
  }, [snapshot.prefs.reducedMotion, snapshot.prefs.soundEnabled]);

  let line = '';
  if (phase === 'stumbled') line = 'This game stumbled in the dark. It stays on the shelf.';
  else if (phase === 'no-start') line = 'This game could not start here.';
  else if (phase === 'loading' && checking) line = 'Checking the seal\u2026';
  else if (phase === 'loading' && info?.changed === true) line = 'This game changed since it was checked, so it will not play.';
  else if (phase === 'loading') line = 'Opening the game\u2026';

  return (
    <div className="night-host">
      <div className="night-frame-slot" ref={slot} />
      {phase !== 'running' ? (
        <p className="night-host-line" role="status">
          {line}
        </p>
      ) : null}
    </div>
  );
}