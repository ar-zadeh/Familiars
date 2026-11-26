// The Game_Frame: the bootstrap that runs inside the sealed iframe, the builder of its srcdoc, and the checks
// of the kf:1 messages in both directions. Plain TypeScript: no DOM types are used here.

import { assembleGame } from './staticCheck';
import { sha256Base64 } from './sha256';
import { LIMITS } from './types';

/**
 * Plain JavaScript for the frame. It gives the game its canvas, the 30 fps loop, virtual-clock timers, input,
 * saving, sound, pause and resume, and it posts messages to the page only through postMessage.
 * Written without backticks and without dollar-brace so it can sit in a raw template string.
 */
export const FRAME_BOOTSTRAP = String.raw`
(function () {
  'use strict';
  var W = 480, H = 360, MAXPX = 1920 * 1080, MAXSAVE = 16384, MAXHANDLERS = 32, MAXTIMERS = 64, MAXVOICES = 6;
  var TYPES = ['pointerdown', 'pointermove', 'pointerup', 'keydown', 'keyup'];
  var host = window.parent;
  var dead = false, paused = false, muted = false, reduced = false, started = false, factory = null;
  var onPause = [], onResume = [], handlers = {}, handlerCount = 0, game = null;
  var raf = [], timers = [], nid = 1, vt = 0, lastReal = 0, loopOn = false, loopId = 0;
  var saved = '', lastPost = 0, postTimer = 0, pendingSave = null, lastSent = null;
  var audio = null, voices = 0;
  var realRaf = window.requestAnimationFrame.bind(window);
  var realCaf = window.cancelAnimationFrame.bind(window);
  var realTimeout = window.setTimeout.bind(window);
  var canvas = document.getElementById('c');

  function post(m) { m.kf = 1; try { host.postMessage(m, '*'); } catch (e) {} }
  function fatal(text) {
    if (dead) { return; }
    dead = true; stopLoop();
    post({ type: 'error', text: String(text).slice(0, 200) });
  }
  window.onerror = function (msg) { fatal(msg); return true; };
  window.addEventListener('unhandledrejection', function (e) { fatal(e && e.reason && e.reason.message ? e.reason.message : 'unhandled rejection'); });

  // ---- canvas ----
  var scale = 1;
  function fit() {
    var rect = canvas.getBoundingClientRect();
    var css = rect.width > 0 ? rect.width / W : 1;
    var s = Math.min(3, Math.max(1, (window.devicePixelRatio || 1) * css));
    while (W * s * H * s > MAXPX && s > 1) { s -= 0.25; }
    scale = s;
    canvas.width = Math.round(W * s); canvas.height = Math.round(H * s);
    var c = canvas.getContext('2d');
    if (c) { c.setTransform(s, 0, 0, s, 0, 0); }
  }
  fit();
  window.addEventListener('resize', function () { if (!dead) { fit(); } });

  // ---- frame loop and virtual-clock timers ----
  function stopLoop() { loopOn = false; if (loopId) { realCaf(loopId); loopId = 0; } }
  function startLoop() { if (loopOn || dead || paused || !started) { return; } loopOn = true; lastReal = 0; loopId = realRaf(step); }
  function guard(fn, arg) { try { fn(arg); } catch (e) { fatal(e && e.message ? e.message : e); } }
  function step(t) {
    loopId = 0;
    if (!loopOn || dead || paused) { loopOn = false; return; }
    if (lastReal !== 0 && t - lastReal < 1000 / 30 - 2) { loopId = realRaf(step); return; }
    var dt = lastReal === 0 ? 1000 / 30 : Math.min(100, t - lastReal);
    lastReal = t; vt += dt;
    var list = raf; raf = [];
    for (var i = 0; i < list.length && !dead; i++) { guard(list[i].cb, vt); }
    var due = timers.filter(function (x) { return x.at <= vt; });
    for (var j = 0; j < due.length && !dead; j++) {
      var x = due[j];
      if (x.every > 0) { x.at += x.every; } else { timers = timers.filter(function (y) { return y !== x; }); }
      guard(x.cb);
    }
    if (loopOn && !dead && !paused) { loopId = realRaf(step); }
  }
  function gameRaf(cb) { if (typeof cb !== 'function') { return 0; } var id = nid++; raf.push({ id: id, cb: cb }); return id; }
  function gameCaf(id) { raf = raf.filter(function (r) { return r.id !== id; }); }
  function timerFn(repeat) {
    return function (cb, ms) {
      if (typeof cb !== 'function' || timers.length >= MAXTIMERS) { return 0; }
      var d = Math.max(16, Number(ms) || 0), id = nid++;
      timers.push({ id: id, at: vt + d, every: repeat ? d : 0, cb: cb });
      return id;
    };
  }
  function gameClear(id) { timers = timers.filter(function (t) { return t.id !== id; }); }

  // ---- input ----
  function point(e) {
    var r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * W / (r.width || W), y: (e.clientY - r.top) * H / (r.height || H) };
  }
  function dispatch(type, ev) {
    var list = handlers[type];
    if (!list || paused || dead) { return; }
    for (var i = 0; i < list.length && !dead; i++) { guard(list[i], ev); }
  }
  function wake() { if (audio === null && !dead) { try { var AC = window.AudioContext || window.webkitAudioContext; if (AC) { audio = new AC(); } } catch (e) { audio = false; } } }
  ['pointerdown', 'pointermove', 'pointerup'].forEach(function (type) {
    canvas.addEventListener(type, function (e) {
      if (type === 'pointerdown') { wake(); try { canvas.focus(); } catch (x) {} }
      var p = point(e);
      dispatch(type, { type: type, x: p.x, y: p.y, button: e.button | 0, buttons: e.buttons | 0 });
      if (type !== 'pointermove') { e.preventDefault(); }
    });
  });
  ['keydown', 'keyup'].forEach(function (type) {
    window.addEventListener(type, function (e) {
      if (type === 'keydown' && e.key === 'Escape') { e.preventDefault(); post({ type: 'escape' }); return; }
      if (type === 'keydown') { wake(); }
      if (handlers[type] && handlers[type].length > 0) {
        if (e.key === ' ' || e.key.indexOf('Arrow') === 0) { e.preventDefault(); }
      }
      dispatch(type, { type: type, key: String(e.key), code: String(e.code), repeat: !!e.repeat });
    });
  });

  // ---- saving ----
  function bytes(s) { return new TextEncoder().encode(s).length; }
  function flush() {
    postTimer = 0;
    if (pendingSave === null) { return; }
    var json = pendingSave; pendingSave = null;
    if (json === lastSent) { return; }
    lastSent = json; lastPost = Date.now();
    post({ type: 'save', json: json });
  }
  function save(state) {
    var s;
    try { s = JSON.stringify(state); } catch (e) { return false; }
    if (typeof s !== 'string' || bytes(s) > MAXSAVE) { return false; }
    saved = s; pendingSave = s;
    var wait = 100 - (Date.now() - lastPost);
    if (wait <= 0) { flush(); } else if (!postTimer) { postTimer = realTimeout(flush, wait); }
    return true;
  }
  function load() {
    if (saved === '') { return null; }
    try { return JSON.parse(saved); } catch (e) { return null; }
  }

  // ---- sound ----
  function tone(f, ms, delay) {
    if (muted || paused || dead || !audio || voices >= MAXVOICES) { return; }
    var freq = Math.min(4000, Math.max(40, Number(f) || 440));
    var len = Math.min(1500, Math.max(10, Number(ms) || 100)) / 1000;
    try {
      var t0 = audio.currentTime + (delay || 0) / 1000;
      var osc = audio.createOscillator(), gain = audio.createGain();
      osc.type = 'sine'; osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(0.05, t0 + 0.01);
      gain.gain.setValueAtTime(0.05, t0 + Math.max(0.01, len - 0.01));
      gain.gain.linearRampToValueAtTime(0, t0 + len);
      osc.connect(gain); gain.connect(audio.destination);
      voices++;
      osc.onended = function () { voices = Math.max(0, voices - 1); };
      osc.start(t0); osc.stop(t0 + len + 0.02);
    } catch (e) {}
  }
  var sound = {
    tone: function (f, ms) { tone(f, ms, 0); },
    click: function () { tone(220, 40, 0); },
    chime: function () { tone(659, 120, 0); tone(988, 200, 100); }
  };

  // ---- the game ----
  function makeApi() {
    var palette = Object.freeze({ ink: '#0e0a0f', ink2: '#151017', ink3: '#1e1621', outline: '#150f13', bone: '#efe4cc', bone2: '#cbbda4',
      muted: '#968a99', brass: '#d6b26e', candle: '#f2b45a', done: '#93e2b6', rose: '#ff8da2', spectral: '#b9aaff' });
    var api = {
      canvas: canvas, width: W, height: H, palette: palette, save: save, load: load,
      onPause: function (fn) { if (typeof fn === 'function' && onPause.length < MAXHANDLERS) { onPause.push(fn); } },
      onResume: function (fn) { if (typeof fn === 'function' && onResume.length < MAXHANDLERS) { onResume.push(fn); } },
      on: function (type, handler) {
        if (TYPES.indexOf(type) < 0) { throw new TypeError('api.on: unknown event type'); }
        if (typeof handler !== 'function') { throw new TypeError('api.on: the handler must be a function'); }
        if (handlerCount >= MAXHANDLERS) { return; }
        handlerCount++; (handlers[type] = handlers[type] || []).push(handler);
      },
      sound: Object.freeze(sound)
    };
    Object.defineProperty(api, 'reducedMotion', { get: function () { return reduced; }, enumerable: true });
    return Object.freeze(api);
  }
  function begin() {
    started = true;
    try {
      var create = factory(gameRaf, gameCaf, timerFn(false), gameClear, timerFn(true), gameClear);
      game = create(makeApi());
    } catch (e) { fatal(e && e.message ? e.message : e); return; }
    startLoop();
  }
  function pause() {
    if (paused || dead) { return; }
    paused = true;
    for (var i = 0; i < onPause.length; i++) { guard(onPause[i]); }
    stopLoop();
    if (audio && audio.suspend) { try { audio.suspend(); } catch (e) {} }
  }
  function resume() {
    if (!paused || dead) { return; }
    paused = false;
    for (var i = 0; i < onResume.length; i++) { guard(onResume[i]); }
    if (audio && audio.resume && !muted) { try { audio.resume(); } catch (e) {} }
    startLoop();
  }
  function teardown() {
    if (dead && game === null) { return; }
    if (game && typeof game.destroy === 'function') { try { game.destroy(); } catch (e) {} }
    dead = true; stopLoop(); raf = []; timers = [];
    if (audio && audio.close) { try { audio.close(); } catch (e) {} }
  }
  window.addEventListener('pagehide', teardown);

  // ---- messages from the page ----
  window.addEventListener('message', function (e) {
    if (e.source !== host) { return; }
    var m = e.data;
    if (typeof m !== 'object' || m === null || m.kf !== 1 || typeof m.type !== 'string') { return; }
    if (m.type === 'init') {
      if (started || typeof m.saved !== 'string' || m.saved.length > MAXSAVE * 4 || typeof m.reducedMotion !== 'boolean' || typeof m.muted !== 'boolean') { return; }
      saved = bytes(m.saved) <= MAXSAVE ? m.saved : '';
      reduced = m.reducedMotion; muted = m.muted;
      if (factory) { begin(); }
    } else if (m.type === 'prefs') {
      if (typeof m.reducedMotion === 'boolean') { reduced = m.reducedMotion; }
      if (typeof m.muted === 'boolean') { muted = m.muted; if (muted && audio && audio.suspend) { try { audio.suspend(); } catch (x) {} } }
    } else if (m.type === 'pause') { pause(); }
    else if (m.type === 'resume') { resume(); }
    else if (m.type === 'teardown') { teardown(); }
  });

  window.__kf = { load: function (f) { factory = f; post({ type: 'ready' }); } };
})();
`;

// ---- Building the page ------------------------------------------------------------------------------------

export type FrameAuth = { kind: 'nonce'; nonce: string } | { kind: 'hash' };

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** The script that loads the assembled game. */
export function loaderScript(source: string): string {
  return `__kf.load(${assembleGame(source)});`;
}

/**
 * The srcdoc of the Game_Frame. In nonce mode the scripts carry the page's nonce; in hash mode (the pages demo)
 * the meta CSP lists their SHA-256 hashes, which are returned.
 */
export function buildFrameHtml(a: { title: string; source: string; auth: FrameAuth }): {
  html: string;
  scriptHashes: string[];
} {
  if (/<\/script|<!--/i.test(a.source)) {
    throw new Error('the game text cannot sit in an inline script');
  }
  const scripts = [FRAME_BOOTSTRAP, loaderScript(a.source)];
  const hashes = a.auth.kind === 'hash' ? scripts.map((s) => sha256Base64(s)) : [];
  const scriptSrc =
    a.auth.kind === 'nonce'
      ? `'nonce-${a.auth.nonce}'`
      : hashes.map((h) => `'sha256-${h}'`).join(' ');
  const attr = a.auth.kind === 'nonce' ? ` nonce="${a.auth.nonce}"` : '';
  const csp =
    `default-src 'none'; script-src ${scriptSrc}; style-src 'unsafe-inline'; img-src data:; ` +
    `base-uri 'none'; form-action 'none'`;
  const html =
    `<!doctype html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<title>${escapeHtml(a.title)}</title>` +
    `<style>html,body{margin:0;height:100%;background:#0e0a0f;overflow:hidden}` +
    `body{display:flex;align-items:center;justify-content:center}` +
    `canvas{display:block;width:min(100vw,calc(100vh*4/3));height:min(100vh,calc(100vw*3/4));outline:none;touch-action:none}</style>` +
    `</head><body><canvas id="c" tabindex="0" width="${LIMITS.logicalW}" height="${LIMITS.logicalH}"></canvas>` +
    `<script${attr}>${scripts[0]}</script><script${attr}>${scripts[1]}</script></body></html>`;
  return { html, scriptHashes: hashes };
}

// ---- Messages ---------------------------------------------------------------------------------------------

export type FrameToPage =
  | { kf: 1; type: 'ready' }
  | { kf: 1; type: 'save'; json: string }
  | { kf: 1; type: 'escape' }
  | { kf: 1; type: 'error'; text: string };

export type PageToFrame =
  | { kf: 1; type: 'init'; saved: string; reducedMotion: boolean; muted: boolean }
  | { kf: 1; type: 'prefs'; reducedMotion: boolean; muted: boolean }
  | { kf: 1; type: 'pause' }
  | { kf: 1; type: 'resume' }
  | { kf: 1; type: 'teardown' };

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** A message from the frame that has the right shape and size, or undefined. */
export function parseFrameMessage(data: unknown): FrameToPage | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const m = data as Record<string, unknown>;
  if (m.kf !== 1) return undefined;
  switch (m.type) {
    case 'ready':
      return { kf: 1, type: 'ready' };
    case 'escape':
      return { kf: 1, type: 'escape' };
    case 'save':
      return typeof m.json === 'string' && m.json.length <= LIMITS.saveBytes * 4 && utf8Length(m.json) <= LIMITS.saveBytes
        ? { kf: 1, type: 'save', json: m.json }
        : undefined;
    case 'error':
      return typeof m.text === 'string' ? { kf: 1, type: 'error', text: m.text.slice(0, 200) } : undefined;
    default:
      return undefined;
  }
}

/** A message to the frame that has the right shape and size, or undefined. */
export function parsePageMessage(data: unknown): PageToFrame | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const m = data as Record<string, unknown>;
  if (m.kf !== 1) return undefined;
  switch (m.type) {
    case 'init':
      return typeof m.saved === 'string' &&
        utf8Length(m.saved) <= LIMITS.saveBytes &&
        typeof m.reducedMotion === 'boolean' &&
        typeof m.muted === 'boolean'
        ? { kf: 1, type: 'init', saved: m.saved, reducedMotion: m.reducedMotion, muted: m.muted }
        : undefined;
    case 'prefs':
      return typeof m.reducedMotion === 'boolean' && typeof m.muted === 'boolean'
        ? { kf: 1, type: 'prefs', reducedMotion: m.reducedMotion, muted: m.muted }
        : undefined;
    case 'pause':
    case 'resume':
    case 'teardown':
      return { kf: 1, type: m.type };
    default:
      return undefined;
  }
}