// The Run_Check driver: plain JavaScript that runs INSIDE the vm context, so no host object is ever passed in.
// The child process calls into it one step at a time (each call has its own time limit) and every function
// returns a primitive. Plain TypeScript: the script is a string.

export const DRIVER_SOURCE = String.raw`
var __R = { handlers: 0, draws: 0, saves: 0, failures: [] };
var __raf = [], __timers = [], __nid = 1, __vt = 0;
var __on = {}, __pauseCbs = [], __resumeCbs = [], __game = null, __seed = 20261031, __down = false;
var __TYPES = ['pointerdown', 'pointermove', 'pointerup', 'keydown', 'keyup'];
var __KEYS = ['Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'a', 'b', 'c', 'd', '1', '2', '+', '-'];

function __fail(m) { if (__R.failures.length < 20) { __R.failures.push(String(m).slice(0, 200)); } }
function __msg(e) { return String(e && e.message ? e.message : e).slice(0, 200); }
function __guard(fn, label) { try { fn(); } catch (e) { __fail(label + ': ' + __msg(e)); } }
function __bytes(s) {
  var n = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c < 128) { n += 1; } else if (c < 2048) { n += 2; } else if (c >= 55296 && c < 56320) { n += 4; i++; } else { n += 3; }
  }
  return n;
}
function __call(cb, arg) { __guard(function () { cb(arg); }, 'callback'); }

function __makeCtx() {
  var c = {
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '10px sans-serif', textAlign: 'start',
    textBaseline: 'alphabetic', globalAlpha: 1, globalCompositeOperation: 'source-over', lineCap: 'butt',
    lineJoin: 'miter', shadowBlur: 0, shadowColor: 'rgba(0,0,0,0)', shadowOffsetX: 0, shadowOffsetY: 0,
    imageSmoothingEnabled: true, lineDashOffset: 0, miterLimit: 10, filter: 'none'
  };
  var draws = ['fillRect', 'strokeRect', 'clearRect', 'fillText', 'strokeText', 'fill', 'stroke', 'drawImage', 'putImageData'];
  var noops = ['save', 'restore', 'scale', 'rotate', 'translate', 'transform', 'setTransform', 'resetTransform',
    'beginPath', 'closePath', 'moveTo', 'lineTo', 'bezierCurveTo', 'quadraticCurveTo', 'arc', 'arcTo', 'ellipse',
    'rect', 'roundRect', 'clip', 'setLineDash', 'drawFocusIfNeeded'];
  draws.forEach(function (name) { c[name] = function () { __R.draws++; }; });
  noops.forEach(function (name) { c[name] = function () {}; });
  var gradient = function () { return { addColorStop: function () {} }; };
  c.createLinearGradient = gradient; c.createRadialGradient = gradient; c.createConicGradient = gradient;
  c.createPattern = function () { return {}; };
  c.measureText = function (t) { return { width: String(t).length * 6 }; };
  c.getLineDash = function () { return []; };
  c.getTransform = function () { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; };
  c.isPointInPath = function () { return false; };
  c.isPointInStroke = function () { return false; };
  var image = function (w, h) { return { width: w | 0, height: h | 0, data: new Uint8ClampedArray(Math.min(4 * (w | 0) * (h | 0), 4096)) }; };
  c.getImageData = function (x, y, w, h) { return image(w, h); };
  c.createImageData = function (w, h) { return image(w, h); };
  return c;
}

function __makeCanvas(ctx) {
  return {
    width: 480, height: 360, style: {}, getContext: function () { return ctx; },
    getBoundingClientRect: function () { return { left: 0, top: 0, width: 480, height: 360, right: 480, bottom: 360 }; },
    addEventListener: function () {}, removeEventListener: function () {}, focus: function () {},
    toDataURL: function () { return 'data:,'; }
  };
}

function __timerFn(repeat) {
  return function (cb, ms) {
    if (typeof cb !== 'function' || __timers.length >= 64) { return 0; }
    var d = Math.max(16, Number(ms) || 0);
    var id = __nid++;
    __timers.push({ id: id, at: __vt + d, every: repeat ? d : 0, cb: cb });
    return id;
  };
}
function __clearFn(id) { __timers = __timers.filter(function (t) { return t.id !== id; }); }
function __rafFn(cb) { if (typeof cb !== 'function') { return 0; } var id = __nid++; __raf.push({ id: id, cb: cb }); return id; }
function __cafFn(id) { __raf = __raf.filter(function (r) { return r.id !== id; }); }

function __makeApi(mode) {
  var ctx = __makeCtx();
  var palette = { ink: '#0e0a0f', ink2: '#151017', ink3: '#1e1621', outline: '#150f13', bone: '#efe4cc', bone2: '#cbbda4',
    muted: '#968a99', brass: '#d6b26e', candle: '#f2b45a', done: '#93e2b6', rose: '#ff8da2', spectral: '#b9aaff' };
  return {
    canvas: __makeCanvas(ctx), width: 480, height: 360, palette: palette, reducedMotion: false,
    save: function (state) {
      var s;
      try { s = JSON.stringify(state); } catch (e) { __fail('save: the state cannot be serialised'); return false; }
      if (s === undefined) { __fail('save: the state cannot be serialised'); return false; }
      if (__bytes(s) > 16384) { __fail('save: the state is over 16384 bytes'); return false; }
      __R.saves++;
      return true;
    },
    load: function () { return mode === 0 ? null : (mode === 1 ? {} : 'x'); },
    onPause: function (fn) { if (typeof fn === 'function') { __pauseCbs.push(fn); } },
    onResume: function (fn) { if (typeof fn === 'function') { __resumeCbs.push(fn); } },
    on: function (type, handler) {
      if (__TYPES.indexOf(type) < 0) { throw new TypeError('api.on: unknown event type'); }
      if (typeof handler !== 'function') { throw new TypeError('api.on: the handler must be a function'); }
      (__on[type] = __on[type] || []).push(handler);
      __R.handlers++;
    },
    sound: { tone: function () {}, click: function () {}, chime: function () {} }
  };
}

function __reset() {
  __R = { handlers: 0, draws: 0, saves: 0, failures: [] };
  __raf = []; __timers = []; __nid = 1; __vt = 0; __on = {}; __pauseCbs = []; __resumeCbs = []; __game = null;
  __seed = 20261031; __down = false;
}

function __create(src, mode) {
  __reset();
  var factory;
  try { factory = (0, eval)(src); } catch (e) { return 'ERR:' + __msg(e); }
  try {
    var create = factory(__rafFn, __cafFn, __timerFn(false), __clearFn, __timerFn(true), __clearFn);
    if (typeof create !== 'function') { return 'ERR:the game text has no create function'; }
    __game = create(__makeApi(mode));
  } catch (e) { return 'ERR:create threw: ' + __msg(e); }
  if (typeof __game !== 'object' || __game === null) { return 'ERR:create(api) must return an object (it may be empty)'; }
  return 'ok';
}

function __tick(n) {
  for (var f = 0; f < n; f++) {
    __vt += 33.4;
    var list = __raf; __raf = [];
    for (var i = 0; i < list.length; i++) { __call(list[i].cb, __vt); }
    var due = __timers.filter(function (t) { return t.at <= __vt; });
    for (var j = 0; j < due.length; j++) {
      var t = due[j];
      if (t.every > 0) { t.at += t.every; } else { __clearFn(t.id); }
      __call(t.cb, undefined);
    }
  }
}

function __next() { __seed = (Math.imul(1664525, __seed) + 1013904223) >>> 0; return __seed; }
function __dispatch(type, ev) {
  var list = __on[type];
  if (!list) { return; }
  for (var i = 0; i < list.length; i++) { __call(list[i], ev); }
}

function __input(i) {
  var r = __next() % 10;
  if (r < 4) {
    var type = r < 2 ? 'pointermove' : (r < 3 ? 'pointerdown' : 'pointerup');
    if (type === 'pointerdown') { __down = true; } else if (type === 'pointerup') { __down = false; }
    __dispatch(type, { type: type, x: (__next() % 521) - 20, y: (__next() % 401) - 20, button: 0, buttons: __down ? 1 : 0 });
  } else if (r < 7) {
    var key = __KEYS[__next() % __KEYS.length];
    var kt = r < 6 ? 'keydown' : 'keyup';
    __dispatch(kt, { type: kt, key: key, code: key.length === 1 && /[a-d]/.test(key) ? 'Key' + key.toUpperCase() : key, repeat: false });
  } else {
    __tick(1 + (__next() % 5));
  }
  return '';
}

function __pause() { for (var i = 0; i < __pauseCbs.length; i++) { __call(__pauseCbs[i], undefined); } return ''; }
function __resume() { for (var i = 0; i < __resumeCbs.length; i++) { __call(__resumeCbs[i], undefined); } return ''; }

function __finish() {
  if (__game && typeof __game.destroy === 'function') { __guard(function () { __game.destroy(); }, 'destroy'); }
  return JSON.stringify(__R);
}
`;