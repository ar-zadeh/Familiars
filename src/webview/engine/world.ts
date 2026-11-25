// The canvas world: owns the canvas, the frame loop, input, the camera, the player and the familiars.
// It renders from snapshots and never changes studio state. Things the player uses are reported
// through WorldHooks, so the UI decides what opens.
//
// Frame order, each frame:
//   1. update (familiars, player, camera, particles)
//   2. static layers: garden, house shell, furniture
//   3. mist, room signs, laptops
//   4. depth-sorted: chairs, familiars, the player
//   5. flames, particles
//   6. >>> LIGHTING PASS: applyLighting(...) <<<   (lighting.ts, built in the next step)
//   7. tags and the use prompt

import { generateCharacter, fullName, type Character } from '../../shared/characterGen';
import { isStillWorking, plaqueText, roomStatus } from '../../shared/status';
import type { Room, RoomStatus, Slot, Snapshot } from '../../shared/types';
import {
  actorCarry,
  actorPose,
  createActor,
  introVisible,
  nameTagVisible,
  REVEAL_SECONDS,
  sendOut,
  stepActor,
  syncActor,
  type Actor,
} from './actors';
import { Camera, type Insets } from './camera';
import { CANVAS_CLEAR } from './palette';
import { drawFigure, drawGhostSheet, type FigureState } from './characterRenderer';
import {
  drawChairSeatAndBack,
  drawDoorLantern,
  drawGlow,
  drawLaptop,
  drawLights,
  drawMist,
  drawNameTag,
  drawPrompt,
  drawReadyTag,
  drawRoomPlaque,
  drawSpeechTag,
  drawTrinket,
  drawWisps,
  disposeDynamic,
} from './dynamic';
import {
  PLAYER_START,
  SLOTS,
  WORLD_H,
  WORLD_W,
  buildNavWorld,
  openMask,
  roomLayout,
  slideMove,
  type Facing,
  type NavWorld,
  type Vec,
} from './geometry';
import { hitTest, nearestInRange, staticInteractables, type Interactable, type Interaction } from './interactables';
import { StaticLayers, roomSpecs } from './layers';
import { applyLighting } from './lighting';
import { lightSpots, type LightSpot } from './lightSpots';
import { NavGrid } from './nav';
import { Particles } from './particles';
import { contextFill, sessionsInRoom } from './placement';
import { THEME_STYLES } from './palette';
import type { Ctx } from './primitives';

export interface WorldHooks {
  /** The player used a thing: pressed E near it, or clicked it. */
  onInteract(target: Interaction): void;
  onToast(text: string): void;
}

const FRAME_MS = 1000 / 30;
const MAX_PIXELS = 1920 * 1080;
const LAYER_SCALE = 1.5;
const PLAYER_SPEED = 118;
const CLOSED_WING_MESSAGE = 'This wing is closed \u2014 create a folder to open it.';

const FONT_LOADS = [
  '600 14px "Cormorant Garamond"',
  'italic 600 14px "Cormorant Garamond"',
  '700 14px "Cormorant Garamond"',
  '700 12px "Alegreya Sans"',
  '400 10px "JetBrains Mono"',
  '500 10px "JetBrains Mono"',
];

interface RoomInfo {
  status: RoomStatus;
  text: string;
}

interface SessionInfo {
  fill: number;
}

interface Drawable {
  y: number;
  draw: (ctx: Ctx) => void;
}

interface Player {
  pos: Vec;
  facing: Facing;
  walking: boolean;
  path: Vec[];
  /** Used when the walk ends. */
  pending: Interactable | null;
  clock: number;
}

export class World {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly camera = new Camera();
  private readonly particles = new Particles();

  private layers: StaticLayers | null = null;
  private fontsReady = false;

  private snapshot: Snapshot | null = null;
  private specs = roomSpecs([]);
  private open: boolean[] = [false, false, false, false];
  private rooms: Room[] = [];
  private nav: NavGrid | null = null;
  private navWorld: NavWorld = buildNavWorld([false, false, false, false]);
  private navMask = -1;
  private readonly navCache = new Map<number, { world: NavWorld; grid: NavGrid }>();

  private statics: Interactable[] = [];
  private lights: LightSpot[] = [];
  private readonly roomInfo: RoomInfo[] = SLOTS.map(() => ({ status: 'idle', text: 'QUIET' }));
  private roomLit: boolean[] = [false, false, false, false];
  private readonly roomSessionIds: string[][] = [[], [], [], []];
  private readonly sessionInfo = new Map<string, SessionInfo>();
  private readonly actors = new Map<string, Actor>();
  private readonly emitTimers = new Map<string, number>();
  private doneCursor = -1;

  private readonly playerLook: Character = {
    ...generateCharacter('the-keeper'),
    accessory: 'lantern',
    cloak: '#3a1f2e',
    cloakLining: '#f2b45a',
  };
  private readonly player: Player = {
    pos: { ...PLAYER_START },
    facing: 'south',
    walking: false,
    path: [],
    pending: null,
    clock: 0,
  };
  private readonly keys = new Set<string>();

  private time = 0;
  private mist = 0;
  private mistTarget = 0;
  private reduced = false;
  private maxFocus = 4;

  private viewW = 1;
  private viewH = 1;
  private pixelRatio = 1;
  private snapCamera = true;

  private raf = 0;
  private lastFrame = 0;
  private lastKeyHint: Interactable | null = null;
  private hover: Interactable | null = null;

  private visible = true;
  private externallyPaused = false;
  private disposed = false;
  private readonly resizeObserver: ResizeObserver;
  private readonly intersectionObserver: IntersectionObserver | null;
  private readonly cleanups: Array<() => void> = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly hooks: WorldHooks,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Kiro Familiars: a 2D canvas is not available.');
    }
    this.ctx = ctx;
    this.canvas.tabIndex = 0;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();

    this.intersectionObserver =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            const entry = entries[entries.length - 1];
            if (entry) {
              this.visible = entry.isIntersecting && !document.hidden;
              this.syncLoop();
            }
          });
    this.intersectionObserver?.observe(canvas);

    this.listen(document, 'visibilitychange', () => {
      this.visible = !document.hidden;
      this.syncLoop();
    });
    this.listen(window, 'keydown', (e) => this.onKeyDown(e as KeyboardEvent));
    this.listen(window, 'keyup', (e) => this.onKeyUp(e as KeyboardEvent));
    this.listen(window, 'blur', () => this.keys.clear());
    this.listen(canvas, 'pointerdown', (e) => this.onPointerDown(e as PointerEvent));
    this.listen(canvas, 'pointermove', (e) => this.onPointerMove(e as PointerEvent));

    this.loadFonts();
    this.syncLoop();
  }

  // -------------------------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------------------------

  /** Space the UI covers over the canvas, so the camera frames the free area. */
  setInsets(insets: Partial<Insets>): void {
    this.camera.setInsets(insets);
  }

  /** Stops drawing, for example while a full-screen game is open. */
  setPaused(paused: boolean): void {
    this.externallyPaused = paused;
    this.syncLoop();
  }

  setSnapshot(snapshot: Snapshot): void {
    this.snapshot = snapshot;
    this.reduced = snapshot.prefs.reducedMotion;
    this.maxFocus = snapshot.config.maxFocusSlots;
    this.applyRooms(snapshot.rooms);
    this.applySessions(snapshot);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.intersectionObserver?.disconnect();
    for (const undo of this.cleanups) {
      undo();
    }
    this.cleanups.length = 0;
    this.layers?.dispose();
    this.layers = null;
    this.navCache.clear();
    this.particles.clear();
    disposeDynamic();
    this.canvas.width = 0;
    this.canvas.height = 0;
  }

  // -------------------------------------------------------------------------------------------
  // Setup
  // -------------------------------------------------------------------------------------------

  private listen(target: EventTarget, type: string, handler: (e: Event) => void): void {
    target.addEventListener(type, handler);
    this.cleanups.push(() => target.removeEventListener(type, handler));
  }

  private loadFonts(): void {
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (!fonts) {
      this.fontsReady = true;
      this.ensureLayers();
      return;
    }
    void Promise.all(FONT_LOADS.map((f) => fonts.load(f).catch(() => []))).then(() => {
      if (this.disposed) return;
      this.fontsReady = true;
      this.ensureLayers();
    });
  }

  private ensureLayers(): void {
    if (!this.fontsReady || this.disposed) {
      return;
    }
    if (!this.layers) {
      this.layers = new StaticLayers(LAYER_SCALE);
    }
    this.layers.update(this.specs);
  }

  private resize(): void {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    // At most 1920 x 1080 pixels per frame: lower the pixel ratio when the panel is large.
    const cap = Math.sqrt(MAX_PIXELS / (w * h));
    this.pixelRatio = Math.max(0.5, Math.min(window.devicePixelRatio || 1, cap));
    this.viewW = w;
    this.viewH = h;
    this.canvas.width = Math.max(1, Math.round(w * this.pixelRatio));
    this.canvas.height = Math.max(1, Math.round(h * this.pixelRatio));
    this.camera.setViewport(w, h);
  }

  private syncLoop(): void {
    const shouldRun = this.visible && !this.externallyPaused && !this.disposed;
    if (shouldRun && this.raf === 0) {
      this.lastFrame = 0;
      this.raf = requestAnimationFrame((now) => this.tick(now));
    } else if (!shouldRun && this.raf !== 0) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Snapshots
  // -------------------------------------------------------------------------------------------

  private applyRooms(rooms: Room[]): void {
    this.rooms = rooms;
    this.specs = roomSpecs(rooms);
    this.open = SLOTS.map((slot) => this.specs[slot] !== null);
    this.ensureLayers();

    const mask = openMask(this.open);
    if (mask !== this.navMask) {
      this.navMask = mask;
      let entry = this.navCache.get(mask);
      if (!entry) {
        const world = buildNavWorld(this.open);
        entry = { world, grid: new NavGrid(world) };
        this.navCache.set(mask, entry);
      }
      this.navWorld = entry.world;
      this.nav = entry.grid;
      // Plans made on the old map may cross a wall that just closed. Make everyone plan again.
      for (const actor of this.actors.values()) {
        actor.planKey = '';
      }
      this.player.path = [];
      this.player.pending = null;
    }
    this.statics = staticInteractables(rooms);
    this.lights = lightSpots(this.open);
  }

  private applySessions(snapshot: Snapshot): void {
    const { sessions, rooms } = snapshot;
    const seen = new Set<string>();
    this.sessionInfo.clear();
    SLOTS.forEach((slot) => {
      this.roomSessionIds[slot] = [];
    });

    let working = 0;
    for (const session of sessions) {
      if (isStillWorking(session.state)) {
        working += 1;
      }
    }
    this.mistTarget = working > this.maxFocus ? 1 : 0;

    for (const room of rooms) {
      const inRoom = sessionsInRoom(sessions, room.id);
      const workingHere = inRoom.filter((s) => isStillWorking(s.state)).length;
      const status = roomStatus(inRoom);
      this.roomInfo[room.slot] = { status, text: plaqueText(status, workingHere) };
      this.roomLit[room.slot] = status !== 'idle';
      const layout = roomLayout(room.slot);
      inRoom.forEach((session, order) => {
        seen.add(session.id);
        this.roomSessionIds[room.slot].push(session.id);
        this.sessionInfo.set(session.id, { fill: contextFill(session) });
        const existing = this.actors.get(session.id);
        if (existing) {
          syncActor(existing, session, room.slot, layout, order, room.id);
        } else {
          this.actors.set(session.id, createActor(session, room.slot, layout, order, room.id));
        }
      });
    }
    for (const slot of SLOTS) {
      if (!this.open[slot]) {
        this.roomInfo[slot] = { status: 'idle', text: 'QUIET' };
        this.roomLit[slot] = false;
      }
    }
    // Sessions that left the snapshot, or lost their room, walk out and fade.
    for (const actor of this.actors.values()) {
      if (!seen.has(actor.id)) {
        sendOut(actor, roomLayout(actor.slot));
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------------------------

  private onKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
      return;
    }
    // Keys pressed inside the debug drawer belong to the drawer.
    if (target && typeof target.closest === 'function' && target.closest('.debug-drawer')) {
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) {
      return;
    }
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    switch (key) {
      case 'w':
      case 'a':
      case 's':
      case 'd':
      case 'ArrowUp':
      case 'ArrowDown':
      case 'ArrowLeft':
      case 'ArrowRight':
        this.keys.add(key);
        e.preventDefault();
        break;
      case 'e':
      case ' ':
        if (key === ' ' && target && /^(BUTTON|A)$/.test(target.tagName)) {
          return;
        }
        e.preventDefault();
        if (!e.repeat) this.interactNearest();
        break;
      case '1':
      case '2':
      case '3':
      case '4':
        this.jumpToRoom((Number(key) - 1) as Slot);
        break;
      case 'h':
        this.camera.focusAtrium();
        break;
      case 'v':
        if (this.camera.mode === 'follow') this.camera.overview();
        else this.camera.follow();
        break;
      case 'g':
        this.hooks.onInteract({ kind: 'grimoire' });
        break;
      case 'Tab':
        e.preventDefault();
        this.goToNextDone(e.shiftKey ? -1 : 1);
        break;
      case 'Escape':
        this.closeTop();
        break;
      default:
        break;
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    this.keys.delete(key);
  }

  private canvasPoint(e: PointerEvent): Vec {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    this.canvas.focus({ preventScroll: true });
    const world = this.camera.screenToWorld(this.canvasPoint(e));
    const hit = hitTest(this.allInteractables(), world);
    if (hit) {
      this.walkTo(hit.stand, hit);
      return;
    }
    const goal = this.nav?.nearestWalkable(world);
    if (goal && Math.hypot(goal.x - world.x, goal.y - world.y) < 36) {
      this.walkTo(goal, null);
      this.particles.ring(goal.x, goal.y);
    }
  }

  private onPointerMove(e: PointerEvent): void {
    const world = this.camera.screenToWorld(this.canvasPoint(e));
    this.hover = hitTest(this.allInteractables(), world);
    this.canvas.style.cursor = this.hover ? 'pointer' : 'default';
  }

  private jumpToRoom(slot: Slot): void {
    if (!this.open[slot]) {
      this.hooks.onToast(CLOSED_WING_MESSAGE);
      return;
    }
    this.camera.focusRoom(slot);
  }

  private closeTop(): void {
    if (this.camera.mode === 'room' || this.camera.mode === 'atrium') {
      this.camera.overview();
    }
  }

  /** Tab: the next familiar that is done, in snapshot order. */
  private goToNextDone(step: 1 | -1): void {
    const done = (this.snapshot?.sessions ?? [])
      .filter((s) => s.state === 'done' && this.actors.has(s.id) && !this.actors.get(s.id)?.leaving)
      .map((s) => this.actors.get(s.id) as Actor);
    if (done.length === 0) {
      this.hooks.onToast('No familiar is ready for review.');
      return;
    }
    this.doneCursor = (this.doneCursor + step + done.length * 2) % done.length;
    const actor = done[Math.min(this.doneCursor, done.length - 1)];
    this.camera.focusRoom(actor.slot);
    this.walkTo(actor.standAt ?? actor.pos, null);
  }

  private interactNearest(): void {
    const item = nearestInRange(this.allInteractables(), this.player.pos);
    if (item) {
      this.hooks.onInteract(item.target);
    }
  }

  /** Walks the player to a point. When `then` is set, it is used on arrival. */
  private walkTo(goal: Vec, then: Interactable | null): void {
    const player = this.player;
    if (then && Math.hypot(then.at.x - player.pos.x, then.at.y - player.pos.y) <= 40) {
      // Already beside it.
      player.path = [];
      player.pending = null;
      this.hooks.onInteract(then.target);
      return;
    }
    const path = this.nav?.findPath(player.pos, goal) ?? null;
    player.path = path ?? [];
    player.pending = path ? then : null;
  }

  private allInteractables(): Interactable[] {
    const list = [...this.statics];
    for (const actor of this.actors.values()) {
      if (actor.phase === 'ghost' || actor.leaving || actor.fade < 0.4) continue;
      const name = actor.look.firstName;
      list.push({
        target: { kind: 'agent', sessionId: actor.id, name },
        label: `Inspect ${name}`,
        at: { x: actor.pos.x, y: actor.pos.y - 10 },
        stand: actor.standAt ?? actor.pos,
        anchor: { x: actor.pos.x, y: actor.pos.y - 46 },
        hit: { x: actor.pos.x - 10, y: actor.pos.y - 38, w: 20, h: 42 },
      });
    }
    return list;
  }

  // -------------------------------------------------------------------------------------------
  // Frame loop
  // -------------------------------------------------------------------------------------------

  private tick(now: number): void {
    if (this.disposed) return;
    this.raf = requestAnimationFrame((n) => this.tick(n));
    // Cap at 30 frames per second with a real clock check.
    if (this.lastFrame !== 0 && now - this.lastFrame < FRAME_MS - 2) {
      return;
    }
    const dt = this.lastFrame === 0 ? 1 / 30 : Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.update(dt);
    this.render();
  }

  private update(dt: number): void {
    this.time += dt;
    const nav = this.nav;

    if (nav) {
      for (const [id, actor] of this.actors) {
        const keep = stepActor(actor, dt, nav);
        if (actor.revealStarted) {
          actor.revealStarted = false;
          this.particles.burst(actor.pos.x, actor.pos.y - 18, 16, '#d9ccff');
        }
        this.emitEffects(actor, dt);
        if (!keep) {
          this.actors.delete(id);
          this.emitTimers.delete(id);
        }
      }
    }
    this.updatePlayer(dt);
    this.particles.update(dt);
    this.mist += (this.mistTarget - this.mist) * (1 - Math.exp(-dt * 0.8));

    this.camera.update(dt, this.player.pos, this.snapCamera);
    this.snapCamera = false;
  }

  private emitEffects(actor: Actor, dt: number): void {
    if (actor.phase !== 'revealed' || !actor.arrived) return;
    const pose = actorPose(actor);
    let interval = 0;
    if (pose === 'type') interval = 0.45;
    else if (pose === 'slump') interval = 0.35;
    else if (pose === 'hop') interval = 0.2;
    else if (pose === 'run') interval = 0.3;
    if (interval === 0) return;
    const timer = (this.emitTimers.get(actor.id) ?? 0) + dt;
    if (timer < interval) {
      this.emitTimers.set(actor.id, timer);
      return;
    }
    this.emitTimers.set(actor.id, 0);
    const layout = roomLayout(actor.slot);
    if (pose === 'type') {
      const seat = layout.seats[actor.order];
      if (seat) this.particles.glyph(seat.laptop.x, seat.laptop.y - 12, '#f2b45a');
    } else if (pose === 'slump') {
      this.particles.ember(actor.pos.x, actor.pos.y - 14);
    } else if (pose === 'hop') {
      this.particles.burst(actor.pos.x, actor.pos.y - 28, 2, '#93e2b6');
    } else {
      this.particles.burst(layout.apparatus.x + layout.apparatus.w / 2, layout.apparatus.y + 30, 2, '#f2b45a');
    }
  }

  private updatePlayer(dt: number): void {
    const p = this.player;
    p.clock += dt;
    let dx = 0;
    let dy = 0;
    if (this.keys.has('a') || this.keys.has('ArrowLeft')) dx -= 1;
    if (this.keys.has('d') || this.keys.has('ArrowRight')) dx += 1;
    if (this.keys.has('w') || this.keys.has('ArrowUp')) dy -= 1;
    if (this.keys.has('s') || this.keys.has('ArrowDown')) dy += 1;

    p.walking = false;
    if (dx !== 0 || dy !== 0) {
      // Keys take over from a click-to-walk route.
      p.path = [];
      p.pending = null;
      const length = Math.hypot(dx, dy);
      const step = PLAYER_SPEED * dt;
      p.pos = slideMove(this.navWorld, p.pos, (dx / length) * step, (dy / length) * step);
      p.walking = true;
      setFacing(p, dx, dy);
      return;
    }
    if (p.path.length > 0) {
      const next = p.path[0];
      const ddx = next.x - p.pos.x;
      const ddy = next.y - p.pos.y;
      const length = Math.hypot(ddx, ddy);
      const step = PLAYER_SPEED * dt;
      p.walking = true;
      if (length <= step) {
        p.pos = { x: next.x, y: next.y };
        p.path.shift();
      } else {
        p.pos = { x: p.pos.x + (ddx / length) * step, y: p.pos.y + (ddy / length) * step };
        setFacing(p, ddx, ddy);
      }
      if (p.path.length === 0) {
        p.walking = false;
        const pending = p.pending;
        p.pending = null;
        if (pending) this.hooks.onInteract(pending.target);
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------------------------

  private render(): void {
    const ctx = this.ctx;
    const dpr = this.pixelRatio;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = CANVAS_CLEAR;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const layers = this.layers;
    if (!layers || !layers.shell || !layers.furniture) {
      return;
    }

    const cam = this.camera;
    const scale = cam.zoom * dpr;
    ctx.setTransform(scale, 0, 0, scale, (this.viewW / 2 - cam.x * cam.zoom) * dpr, (this.viewH / 2 - cam.y * cam.zoom) * dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const t = this.time;

    // 2. Static layers.
    ctx.drawImage(layers.garden, 0, 0, WORLD_W, WORLD_H);
    ctx.drawImage(layers.shell, 0, 0, WORLD_W, WORLD_H);
    ctx.drawImage(layers.furniture, 0, 0, WORLD_W, WORLD_H);

    // 3. Mist, wisps, room signs and laptops.
    drawMist(ctx, t, this.mist, this.reduced);
    drawWisps(ctx, t, this.reduced);
    this.drawRooms(ctx, t);

    // 4. Chairs, familiars and the player, back to front.
    const drawables = this.collectDrawables();
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) {
      d.draw(ctx);
    }

    // 5. Flames and particles.
    drawLights(ctx, this.lights, this.roomLit, t);
    this.particles.draw(ctx);

    // 6. LIGHTING PASS. The next step replaces this call with the light map, bloom and fog.
    applyLighting({
      ctx,
      time: t,
      viewW: this.viewW,
      viewH: this.viewH,
      pixelRatio: dpr,
      camera: { x: cam.x, y: cam.y, zoom: cam.zoom },
      lights: this.lights,
      roomLit: this.roomLit,
      mist: this.mist,
    });

    // 7. Tags and the use prompt.
    this.drawTags(ctx);
  }

  private drawRooms(ctx: Ctx, t: number): void {
    for (const slot of SLOTS) {
      const spec = this.specs[slot];
      if (!spec) continue;
      const info = this.roomInfo[slot];
      drawRoomPlaque(ctx, slot, spec.name, info.status, info.text, t);
      drawDoorLantern(ctx, slot, info.status, t);

      const layout = roomLayout(slot);
      const ids = this.roomSessionIds[slot];
      for (const seat of layout.seats) {
        const id = ids[seat.index];
        const actor = id ? this.actors.get(id) : undefined;
        if (!actor) {
          drawLaptop(ctx, seat, null, t);
          continue;
        }
        const active = actor.phase === 'revealed' && isStillWorking(actor.state);
        drawLaptop(ctx, seat, { active, fill: this.sessionInfo.get(id)?.fill ?? 0 }, t);
        drawTrinket(ctx, actor.look.trinket, seat.trinket, t);
      }
    }
  }

  private collectDrawables(): Drawable[] {
    const list: Drawable[] = [];
    for (const slot of SLOTS) {
      const spec = this.specs[slot];
      if (!spec) continue;
      const layout = roomLayout(slot);
      const colour = THEME_STYLES[spec.theme].chair;
      for (const seat of layout.seats) {
        if (seat.row === 'north') {
          list.push({ y: seat.chair.y - 1, draw: (c) => drawChairSeatAndBack(c, seat, colour, 'whole') });
        } else {
          list.push({ y: seat.chair.y - 20, draw: (c) => drawChairSeatAndBack(c, seat, colour, 'seat') });
          list.push({ y: seat.chair.y + 6, draw: (c) => drawChairSeatAndBack(c, seat, colour, 'back') });
        }
      }
    }
    for (const actor of this.actors.values()) {
      list.push({ y: actor.pos.y, draw: (c) => this.drawActor(c, actor) });
    }
    const player = this.player;
    list.push({ y: player.pos.y, draw: (c) => this.drawPlayer(c) });
    return list;
  }

  private figureState(actor: Actor): FigureState {
    return {
      facing: actor.facing,
      pose: actorPose(actor),
      carry: actorCarry(actor),
      seated: actor.seated,
      walking: actor.walking,
      time: actor.clock,
      blink: (actor.clock * 0.7) % 3.7 < 0.13,
      bob: !this.reduced,
    };
  }

  private drawActor(ctx: Ctx, actor: Actor): void {
    const { x, y } = actor.pos;
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = actor.fade;

    if (actor.phase === 'ghost') {
      drawGhostSheet(ctx, actor.clock, 0, 1, !this.reduced);
      ctx.restore();
      return;
    }

    const state = this.figureState(actor);
    const carry = state.carry;
    if (carry === 'lantern-green' || carry === 'lantern-rose') {
      const pulse = carry === 'lantern-rose' ? 0.75 + 0.25 * Math.sin(actor.clock * 4) : 0.9;
      drawGlow(ctx, 9, -9, 20, carry === 'lantern-green' ? '#86e3b4' : '#ff8da2', 0.5 * pulse);
    }
    if (state.pose === 'slump') {
      drawGlow(ctx, 0, -14, 22, '#e5533d', 0.3 + 0.1 * Math.sin(actor.clock * 5));
    }
    const hop = state.pose === 'hop' ? -Math.abs(Math.sin(actor.clock * 7)) * 6 : 0;
    ctx.fillStyle = 'rgba(7,6,10,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 0.5, 8 - hop * -0.2, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.translate(0, hop);

    if (actor.phase === 'revealing') {
      const lift = Math.min(1, actor.sinceReveal / REVEAL_SECONDS);
      ctx.globalAlpha = actor.fade * Math.min(1, lift * 1.8);
      drawFigure(ctx, actor.look, state);
      ctx.globalAlpha = actor.fade;
      drawGhostSheet(ctx, actor.clock, lift, 1, !this.reduced);
    } else {
      drawFigure(ctx, actor.look, state);
    }
    ctx.restore();
  }

  private drawPlayer(ctx: Ctx): void {
    const p = this.player;
    ctx.save();
    ctx.translate(p.pos.x, p.pos.y);
    ctx.fillStyle = 'rgba(7,6,10,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 0.5, 8, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    drawGlow(ctx, -8, -8, 16, '#f2b45a', 0.28);
    drawFigure(ctx, this.playerLook, {
      facing: p.facing,
      pose: 'idle',
      carry: 'none',
      seated: 0,
      walking: p.walking,
      time: p.clock,
      blink: (p.clock * 0.7) % 3.7 < 0.13,
      bob: !this.reduced,
    });
    ctx.restore();
  }

  private drawTags(ctx: Ctx): void {
    const zoom = this.camera.zoom;
    // Small world-space tags grow when the camera is far away, so they stay readable.
    const scale = Math.min(2.2, Math.max(1, 0.95 / zoom));
    for (const actor of this.actors.values()) {
      if (actor.phase === 'ghost' || actor.fade < 0.5) continue;
      const x = actor.pos.x;
      let y = actor.pos.y - 40;
      const gap = 18 * scale;
      if (actor.state === 'done' && actor.arrived && !actor.leaving) {
        drawReadyTag(ctx, x, y, scale);
        y -= gap;
      }
      if (nameTagVisible(actor) || (this.nearAgent === actor.id)) {
        drawNameTag(ctx, fullName(actor.look), x, y, scale);
        y -= gap;
      }
      if (introVisible(actor)) {
        const since = actor.sinceReveal;
        const alpha = Math.min(1, (since - 0.7) * 4, (3.7 - since) * 3);
        drawSpeechTag(ctx, actor.look.intro, x, y - 2, scale, Math.max(0, alpha));
      }
    }

    // The use prompt over the nearest thing in range.
    const near = nearestInRange(this.allInteractables(), this.player.pos);
    this.lastKeyHint = near;
    if (near) {
      drawPrompt(ctx, near.label, near.anchor.x, near.anchor.y, scale);
    }
  }

  /** The id of the familiar the player stands beside, so its name shows. */
  private get nearAgent(): string | null {
    const near = this.lastKeyHint;
    return near && near.target.kind === 'agent' ? near.target.sessionId : null;
  }
}

function setFacing(p: Player, dx: number, dy: number): void {
  if (Math.abs(dx) > Math.abs(dy) * 0.8) {
    p.facing = dx > 0 ? 'east' : 'west';
  } else {
    p.facing = dy > 0 ? 'south' : 'north';
  }
}
