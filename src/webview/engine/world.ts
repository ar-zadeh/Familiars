// The canvas world: owns the canvas, the frame loop, input, the camera, the player and the familiars.
// It renders from snapshots and never changes studio state. Things the player uses are reported
// through WorldHooks, so the UI decides what opens.
//
// Frame order, each frame:
//   1. update (familiars, player, camera, particles)
//   2. static layers: garden, house shell, furniture
//   3. wisps, door lanterns
//   4. depth-sorted: chairs, familiars, the player, and each room's table with its laptops. A
//      north-side familiar is drawn before the table, so the table's edge hides its lower half.
//   5. mist, flames, particles
//   6. lighting pass: fog, light map, bloom, dust, vignette, grain (lighting.ts)
//   7. unlit labels on top: plaques, closed-wing notices, name tags and the use prompt

import { generateCharacter, fullName, type Character } from '../../shared/characterGen';
import { personaOf, tagName } from '../../shared/costumes';
import { sessionModelChip } from '../../shared/models';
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
import { BODY_R, GHOST_SECONDS, STUCK_SECONDS, separate, steer, type Body } from './crowd';
import { CANVAS_CLEAR } from './palette';
import { drawFigure, drawGhostSheet, type FigureState } from './characterRenderer';
import {
  drawChairSeatAndBack,
  drawDoorLantern,
  drawGlow,
  drawLaptop,
  WISPS,
  drawLights,
  drawMist,
  drawModelChip,
  drawNameTag,
  drawPrompt,
  drawQuill,
  drawReadyTag,
  drawClosedPlaque,
  drawRoomPlaque,
  drawSpeechTag,
  drawTrinket,
  drawWisps,
  disposeDynamic,
  wispPosition,
} from './dynamic';
import {
  PARCEL_SPOTS,
  PLAYER_START,
  SLOTS,
  WORLD_H,
  WORLD_W,
  buildNavWorld,
  rectContains,
  roomLayout,
  roomRect,
  slideMove,
  type Facing,
  type SeatSpec,
  type NavWorld,
  type Vec,
} from './geometry';
import { hitTest, nearestInRange, staticInteractables, type Interactable, type Interaction } from './interactables';
import { StaticLayers, roomSpecs } from './layers';
import { CLOSED_LECTERN, drawClosedNotice, lecternView, type LecternView } from './furnitureLayer';
import { LightPool, applyLighting, disposeLighting } from './lighting';
import { drawParcel } from './parcel';
import { lightSpots, moonShafts, type LightSpot, type MoonShaft } from './lightSpots';
import { NavGrid } from './nav';
import { Particles } from './particles';
import { HANDOFF_PATIENCE, HANDOFF_SECONDS, drawGoldenNote, newHandoff, notePosition, type Handoff } from './handoff';
import { contextFill, sessionsInRoom } from './placement';
import { ROOKERY_ID } from '../../shared/crew';
import { RookeryScene } from './rookery';
import { ROOKERY_AREA, TABLE_STAND } from './rookeryGeometry';
import type { Rect } from './geometry';
import { THEME_STYLES } from './palette';
import type { Ctx } from './primitives';

export interface WorldHooks {
  /** The player used a thing: pressed E near it, or clicked it. */
  onInteract(target: Interaction): void;
  onToast(text: string): void;
}

const FRAME_MS = 1000 / 30;
/** Rain streaks per north window. */
const RAIN_STREAKS = 16;
const MAX_PIXELS = 1920 * 1080;
const LAYER_SCALE = 1.5;
const PLAYER_SPEED = 118;
/** How far a familiar on the north side of the table sinks toward it, so the table edge hides its lower half. */
const SEAT_DROP = 10;
/** Rooms restored when the webview loads appear at once. Only a folder assigned after this long opens its wing with a fade. */
const SETTLE_SECONDS = 2;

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
  /** The short model chip: shown only while the familiar is hovered or inspected. */
  model?: string;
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
  /** The Rookery garden scene. Its crows are not bodies: they never touch the nav grid or the crowd. */
  private readonly rookery = new RookeryScene();
  private readonly viewRect: Rect = { x: 0, y: 0, w: 1, h: 1 };

  private layers: StaticLayers | null = null;
  private fontsReady = false;

  private snapshot: Snapshot | null = null;
  private specs = roomSpecs([]);
  private lectern: LecternView = CLOSED_LECTERN;
  /** True while the user's to-do list has an unfinished task: the scroll's candle burns. */
  private todoLit = false;
  /** Ids of the games whose parcels wait in the atrium (at most three). */
  private parcels: string[] = [];
  private open: boolean[] = [false, false, false, false];
  private rooms: Room[] = [];
  private readonly navWorld: NavWorld = buildNavWorld();
  private readonly nav: NavGrid = new NavGrid(this.navWorld);

  private statics: Interactable[] = [];
  private lights: LightSpot[] = [];
  private shafts: MoonShaft[] = [];
  private readonly lightPool = new LightPool();
  private hearthTimer = 0;
  private staticDrawables: Drawable[] = [];
  private readonly drawables: Drawable[] = [];
  private readonly roomInfo: RoomInfo[] = SLOTS.map(() => ({ status: 'idle', text: 'QUIET' }));
  private readonly roomStatuses: RoomStatus[] = ['idle', 'idle', 'idle', 'idle'];
  private readonly roomSessionIds: string[][] = [[], [], [], []];
  private readonly sessionInfo = new Map<string, SessionInfo>();
  private readonly actors = new Map<string, Actor>();
  private readonly emitTimers = new Map<string, number>();
  private readonly handoffs: Handoff[] = [];
  private doneCursor = -1;
  /** True once the player has stood inside the focused room, so walking out can end the focus. */
  private playerInFocusRoom = false;
  private focusRoomSlot: Slot | null = null;
  private inRookeryFocus = false;
  /** Slots whose room has lost its folder. They are drawn as closed wings with their own plaque. */
  private missingSlots: boolean[] = [false, false, false, false];
  /** False until the first snapshot has been applied, so a reload does not replay the arrivals. */
  private sessionsSeen = false;
  private playerStuck = 0;
  private playerGhosting = 0;
  /** Agents with a steaming mug by their laptop. It stays until the agent leaves. */
  private readonly mugs = new Set<string>();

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
  private bright = false;
  private mistTarget = 0;
  /** True while the ambience is rain. Streaks run down the north windows. */
  private rain = false;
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
  private modal = false;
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

  /** Frames one room. */
  focusRoom(slot: Slot): void {
    this.jumpToRoom(slot);
  }

  /** The room token: a second click on the focused room returns to the overview. */
  toggleRoom(slot: Slot): void {
    if (this.camera.mode === 'room' && this.camera.roomSlot === slot) {
      this.camera.overview();
      return;
    }
    this.jumpToRoom(slot);
  }

  /** Frames the room of a familiar and walks the player to its table. */
  visit(sessionId: string): void {
    const session = this.snapshot?.sessions.find((s) => s.id === sessionId);
    if (session && (session.crew || session.roomId === ROOKERY_ID)) {
      this.camera.focusRookery();
      this.walkTo(TABLE_STAND, null);
      return;
    }
    const actor = this.actors.get(sessionId);
    if (!actor) {
      return;
    }
    this.camera.focusRoom(actor.slot);
    this.walkTo(actor.standAt ?? actor.pos, null);
  }

  /** Frames the Rookery. */
  focusRookery(): void {
    this.camera.focusRookery();
  }

  /** The Rookery token: a second click on the framed Rookery returns to the overview. */
  toggleRookery(): void {
    if (this.camera.mode === 'rookery') this.camera.overview();
    else this.camera.focusRookery();
  }

  /** Rings the Rookery's bell. */
  rookeryBell(): void {
    this.ringBell(ROOKERY_ID);
  }

  /** Leaves room focus, the atrium or the Rookery for the overview. Returns false when there was nothing to leave. */
  back(): boolean {
    if (this.isFocused()) {
      this.camera.overview();
      return true;
    }
    return false;
  }

  /** True while the camera frames one room, the atrium or the Rookery. */
  isFocused(): boolean {
    const mode = this.camera.mode;
    return mode === 'room' || mode === 'atrium' || mode === 'rookery';
  }

  /** While a modal panel is open, the world ignores the keyboard. */
  setModal(open: boolean): void {
    this.modal = open;
    if (open) {
      this.keys.clear();
    }
  }

  /** A golden note slides from the builder's seat to the reviewer's seat, once the reviewer has appeared. */
  handoff(fromSessionId: string, toSessionId: string): void {
    if (!this.reduced) {
      this.handoffs.push(newHandoff(fromSessionId, toSessionId));
    }
  }

  /** A steaming mug appears by an agent's laptop. The camera goes to its room, with a little amber burst. */
  deliverMug(sessionId: string): void {
    const actor = this.actors.get(sessionId);
    if (!actor) {
      return;
    }
    this.mugs.add(sessionId);
    this.camera.focusRoom(actor.slot);
    const seat = roomLayout(actor.slot).seats[actor.order];
    if (seat) {
      const at = mugPoint(seat);
      this.particles.burst(at.x, at.y - 6, 22, '#f2b45a');
    }
  }

  /** Stops drawing, for example while a full-screen game is open. */
  setPaused(paused: boolean): void {
    this.externallyPaused = paused;
    this.syncLoop();
  }

  /** Rain streaks on the north windows while the ambience is rain. */
  setRain(on: boolean): void {
    this.rain = on;
  }

  setSnapshot(snapshot: Snapshot): void {
    this.snapshot = snapshot;
    this.reduced = snapshot.prefs.reducedMotion;
    this.bright = snapshot.prefs.brighterHouse;
    this.maxFocus = snapshot.config.maxFocusSlots;
    this.lectern = lecternView(snapshot.specs, activeSpecFolders(snapshot), undefined);
    this.todoLit = snapshot.todos.some((task) => task.status !== 'done');
    this.parcels = snapshot.night.parcels.slice(0, PARCEL_SPOTS.length);
    this.applyRooms(snapshot.rooms);
    this.applySessions(snapshot);
    this.rookery.sync(snapshot, this.reduced);
  }

  /** The bell rang for a room. Only the Rookery has a bell crow to send. */
  ringBell(roomId: string): void {
    if (roomId === ROOKERY_ID) this.rookery.ringBell();
  }

  dispose(): void {
    this.disposed = true;
    this.rookery.dispose();
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.intersectionObserver?.disconnect();
    for (const undo of this.cleanups) {
      undo();
    }
    this.cleanups.length = 0;
    this.layers?.dispose();
    this.layers = null;
    this.particles.clear();
    disposeDynamic();
    disposeLighting();
    this.staticDrawables = [];
    this.drawables.length = 0;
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
    // A wing that opens after the first moments fades its dust sheets away, unless motion is reduced.
    this.layers.update(this.specs, this.lectern, this.time, !this.reduced && this.time > SETTLE_SECONDS);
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
    this.missingSlots = SLOTS.map((slot) => rooms.some((room) => room.slot === slot && room.missing));
    this.open = SLOTS.map((slot) => this.specs[slot] !== null);
    this.ensureLayers();

    this.statics = staticInteractables(rooms, PARCEL_SPOTS.slice(0, this.parcels.length));
    this.lights = lightSpots(this.open, this.lectern.doneFraction, this.todoLit);
    this.shafts = moonShafts();
    this.staticDrawables = this.buildStaticDrawables();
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
      this.roomStatuses[room.slot] = status;
      const layout = roomLayout(room.slot);
      inRoom.forEach((session, order) => {
        seen.add(session.id);
        this.roomSessionIds[room.slot].push(session.id);
        this.sessionInfo.set(session.id, { fill: contextFill(session), model: sessionModelChip(session, snapshot.models) });
        // The mug is part of the session, so it survives hiding and showing the panel.
        if (session.mug) this.mugs.add(session.id);
        const existing = this.actors.get(session.id);
        if (existing) {
          syncActor(existing, session, room.slot, layout, order, room.id, personaOf(snapshot.notes, session.id));
        } else {
          // A chat seen through Kiro's hooks, new after the first snapshot, comes in through the door.
          const arrive = this.sessionsSeen && session.runner === 'kiro-hook' && session.state !== 'spawning' && session.state !== 'hood-reveal';
          this.actors.set(session.id, createActor(session, room.slot, layout, order, room.id, personaOf(snapshot.notes, session.id), arrive));
        }
      });
    }
    for (const slot of SLOTS) {
      if (!this.open[slot]) {
        this.roomInfo[slot] = { status: 'idle', text: 'QUIET' };
        this.roomStatuses[slot] = 'idle';
      }
    }
    // Sessions that left the snapshot, or lost their room, walk out and fade.
    for (const actor of this.actors.values()) {
      if (!seen.has(actor.id)) {
        sendOut(actor, roomLayout(actor.slot));
      }
    }
    this.sessionsSeen = true;
  }

  // -------------------------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------------------------

  private onKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
      return;
    }
    // A full-screen game owns the keyboard while it is open (Abyssal Garden uses WASD, E, Q and 1-6).
    if (this.externallyPaused) {
      return;
    }
    if (this.modal) {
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
      case '5':
        this.camera.focusRookery();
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
      if (hit.target.kind === 'open-wing') {
        // A click on a closed wing opens the folder picker at once. The keeper need not walk there.
        this.hooks.onInteract(hit.target);
        return;
      }
      this.walkTo(hit.stand, hit);
      return;
    }
    const goal = this.nav.nearestWalkable(world);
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
    this.camera.focusRoom(slot);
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
    const path = this.nav.findPath(player.pos, goal);
    player.path = path ?? [];
    player.pending = path ? then : null;
  }

  /** Where the player stops to inspect a familiar: in front of it, never on it. */
  private inspectStop(actor: Actor): Vec {
    const gap = BODY_R * 2 + 3;
    const from = this.player.pos;
    const candidates: Vec[] = [];
    if (actor.standAt) candidates.push(actor.standAt);
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
      candidates.push({ x: actor.pos.x + dx * gap, y: actor.pos.y + dy * gap });
    }
    let best: Vec | null = null;
    let bestDistance = Infinity;
    for (const spot of candidates) {
      if (Math.hypot(spot.x - actor.pos.x, spot.y - actor.pos.y) < BODY_R * 2) continue;
      if (!this.nav.isOpen(spot)) continue;
      const d = Math.hypot(spot.x - from.x, spot.y - from.y);
      if (d < bestDistance) {
        bestDistance = d;
        best = spot;
      }
    }
    return best ?? actor.standAt ?? { x: actor.pos.x, y: actor.pos.y + gap };
  }

  private allInteractables(): Interactable[] {
    const list = [...this.statics, ...this.rookery.interactables()];
    for (const actor of this.actors.values()) {
      if (actor.phase === 'ghost' || actor.leaving || actor.fade < 0.4) continue;
      // A familiar who is celebrating or leaving cannot be inspected.
      if (actor.state === 'celebrating' || actor.state === 'departing') continue;
      const name = actor.look.firstName;
      const drop = this.seatDrop(actor);
      list.push({
        target: { kind: 'agent', sessionId: actor.id, name },
        label: `Inspect ${name}`,
        at: { x: actor.pos.x, y: actor.pos.y - 10 },
        stand: this.inspectStop(actor),
        anchor: { x: actor.pos.x, y: actor.pos.y - 46 + drop },
        hit: { x: actor.pos.x - 10, y: actor.pos.y - 38 + drop, w: 20, h: 42 },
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
      const bodies = this.collectBodies();
      const all = Array.from(this.actors.values());
      for (const [id, actor] of this.actors) {
        const keep = stepActor(actor, dt, nav, bodies, all);
        if (actor.revealStarted) {
          actor.revealStarted = false;
          this.particles.burst(actor.pos.x, actor.pos.y - 18, 16, '#d9ccff');
        }
        this.emitEffects(actor, dt);
        if (!keep) {
          this.actors.delete(id);
          this.emitTimers.delete(id);
          this.mugs.delete(id);
        }
      }
    }
    this.updateHandoffs(dt);
    this.rookery.update(dt, this.particles);
    this.playerGhosting = Math.max(0, this.playerGhosting - dt);
    this.updatePlayer(dt);
    separate(this.collectBodies(), this.navWorld);
    this.endFocusWhenPlayerLeaves();
    this.emitHearthEmbers(dt);
    this.particles.update(dt);
    this.mist += (this.mistTarget - this.mist) * (1 - Math.exp(-dt * 0.8));

    this.camera.update(dt, this.player.pos, this.snapCamera);
    this.snapCamera = false;
  }

  /** Everyone who takes up floor: the player and each familiar that is visible and not passing through. */
  private collectBodies(): Body[] {
    const bodies: Body[] = [];
    if (this.playerGhosting <= 0) {
      bodies.push({ id: 'player', pos: this.player.pos, fixed: false });
    }
    for (const actor of this.actors.values()) {
      if (actor.phase === 'ghost' || actor.ghosting > 0 || actor.fade < 0.3) continue;
      const walking = actor.legs[0]?.kind === 'walk';
      bodies.push({ id: actor.id, pos: actor.pos, fixed: actor.phase === 'revealed' && !walking });
    }
    return bodies;
  }

  /** Walking out of the focused room into the atrium returns the camera to the overview. */
  private endFocusWhenPlayerLeaves(): void {
    const cam = this.camera;
    if (cam.mode === 'rookery') {
      if (!this.inRookeryFocus) {
        this.inRookeryFocus = true;
        this.playerInFocusRoom = false;
      }
      this.focusRoomSlot = null;
      const inside = rectContains(ROOKERY_AREA, this.player.pos.x, this.player.pos.y);
      if (inside) {
        this.playerInFocusRoom = true;
      } else if (this.playerInFocusRoom) {
        this.playerInFocusRoom = false;
        cam.overview();
      }
      return;
    }
    if (cam.mode !== 'room' || cam.roomSlot === null) {
      this.focusRoomSlot = null;
      this.inRookeryFocus = false;
      this.playerInFocusRoom = false;
      return;
    }
    if (this.focusRoomSlot !== cam.roomSlot) {
      this.focusRoomSlot = cam.roomSlot;
      this.inRookeryFocus = false;
      this.playerInFocusRoom = false;
    }
    const inside = rectContains(roomRect(cam.roomSlot), this.player.pos.x, this.player.pos.y);
    if (inside) {
      this.playerInFocusRoom = true;
    } else if (this.playerInFocusRoom) {
      this.playerInFocusRoom = false;
      cam.overview();
    }
  }

  /** The table-top point of a familiar's seat, where the golden note starts or lands. */
  private seatPoint(sessionId: string): Vec | null {
    const actor = this.actors.get(sessionId);
    const seat = actor ? roomLayout(actor.slot).seats[actor.order] : undefined;
    return seat ? seat.laptop : null;
  }

  private updateHandoffs(dt: number): void {
    for (let i = this.handoffs.length - 1; i >= 0; i -= 1) {
      const h = this.handoffs[i];
      const from = this.seatPoint(h.from);
      const to = this.seatPoint(h.to);
      if (h.age === null) {
        // The note leaves once the reviewer's hood has lifted.
        if (from && to && this.actors.get(h.to)?.phase !== 'ghost') {
          h.age = 0;
        } else {
          h.waited += dt;
          if (h.waited > HANDOFF_PATIENCE) this.handoffs.splice(i, 1);
        }
        continue;
      }
      h.age += dt;
      if (!to || h.age >= HANDOFF_SECONDS) {
        if (to) this.particles.burst(to.x, to.y - 6, 14, '#f2c86f');
        this.handoffs.splice(i, 1);
        continue;
      }
      h.trail -= dt;
      if (from && h.trail <= 0) {
        h.trail = 0.07;
        const at = notePosition(from, to, h.age / HANDOFF_SECONDS);
        this.particles.burst(at.x, at.y, 1, '#f2c86f');
      }
    }
  }

  private drawHandoffs(ctx: Ctx): void {
    for (const h of this.handoffs) {
      if (h.age === null) continue;
      const from = this.seatPoint(h.from);
      const to = this.seatPoint(h.to);
      if (from && to) drawGoldenNote(ctx, from, to, h.age / HANDOFF_SECONDS);
    }
  }

  /** Embers float up from the hearth. Not under reduced motion. */
  private emitHearthEmbers(dt: number): void {
    if (this.reduced) return;
    this.hearthTimer += dt;
    if (this.hearthTimer < 0.18) return;
    this.hearthTimer = 0;
    this.particles.hearthEmber(700, 184);
  }

  private emitEffects(actor: Actor, dt: number): void {
    if (actor.phase !== 'revealed' || !actor.arrived) return;
    const pose = actorPose(actor);
    if (pose === 'slump' && this.reduced) return;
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
        this.playerStuck = 0;
      } else {
        const dir = { x: ddx / length, y: ddy / length };
        const heading = this.playerGhosting > 0 ? dir : steer('player', p.pos, dir, this.collectBodies());
        let moved = slideMove(this.navWorld, p.pos, heading.x * step, heading.y * step);
        if (moved.x === p.pos.x && moved.y === p.pos.y && heading !== dir) {
          moved = slideMove(this.navWorld, p.pos, dir.x * step, dir.y * step);
        }
        // No headway for a while: walk through others until free, so a route never stalls.
        if (Math.hypot(moved.x - p.pos.x, moved.y - p.pos.y) < step * 0.3) {
          this.playerStuck += dt;
          if (this.playerStuck > STUCK_SECONDS) {
            this.playerStuck = 0;
            this.playerGhosting = GHOST_SECONDS;
            // Walls too: plan again from here, or from the nearest open spot when against a wall.
            const fresh = this.nav.unstick(moved, p.path[p.path.length - 1]);
            moved = fresh.pos;
            p.path = fresh.path;
          }
        } else {
          this.playerStuck = Math.max(0, this.playerStuck - dt);
        }
        p.pos = moved;
        setFacing(p, heading.x, heading.y);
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

    // Under reduced motion every flicker and pulse stands still.
    const still = this.reduced;
    const lively = still ? 0 : t;

    // 3. Rain on the north windows, then the wisps and the door lanterns.
    this.drawRain(ctx, t, still);
    drawWisps(ctx, t, still);
    this.drawDoorLanterns(ctx, lively);

    // 4. Chairs, tables, familiars and the player, back to front.
    const drawables = this.drawables;
    drawables.length = 0;
    for (const d of this.staticDrawables) drawables.push(d);
    this.addMovingDrawables(drawables);
    const view = this.viewRect;
    const halfW = this.viewW / cam.zoom / 2;
    const halfH = this.viewH / cam.zoom / 2;
    view.x = cam.x - halfW;
    view.y = cam.y - halfH;
    view.w = halfW * 2;
    view.h = halfH * 2;
    this.rookery.drawables(drawables, view);
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) {
      d.draw(ctx);
    }
    this.drawHandoffs(ctx);
    layers.drawFades(ctx, t);

    // 5. Mist, flames and particles.
    drawMist(ctx, t, this.bright ? this.mist * 0.35 : this.mist, still);
    drawLights(ctx, this.lights, this.roomStatuses, lively);
    this.particles.draw(ctx);

    // 6. Lighting: fog, light map, bloom, dust, vignette and grain.
    this.gatherLights();
    applyLighting({
      ctx,
      time: t,
      camera: { x: cam.x, y: cam.y, zoom: cam.zoom },
      lights: this.lights,
      roomStatus: this.roomStatuses,
      shafts: this.shafts,
      dynamic: this.lightPool,
      reduced: still,
      bright: this.bright,
    });

    // 7. Labels, drawn last and unlit so they stay readable.
    this.drawRoomLabels(ctx, lively);
    const snapshot = this.snapshot;
    const quill = snapshot?.specsQuill;
    if (snapshot && quill) {
      drawQuill(ctx, lively, quillLabel(quill));
    }
    this.drawTags(ctx);
  }

  private drawDoorLanterns(ctx: Ctx, t: number): void {
    // A closed wing's lantern is unlit: its status stays idle.
    for (const slot of SLOTS) {
      drawDoorLantern(ctx, slot, this.roomInfo[slot].status, t);
    }
  }

  /**
   * Streaks of rain on each north window of each room. Each streak is a short slanted line
   * that falls and starts again at the top of its window. Clipped to the window. Off under reduced motion.
   */
  private drawRain(ctx: Ctx, t: number, still: boolean): void {
    if (!this.rain || still) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(143,166,255,0.42)';
    ctx.lineWidth = 0.9;
    ctx.lineCap = 'round';
    for (const slot of SLOTS) {
      for (const win of roomLayout(slot).windows) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(win.x, win.y, win.w, win.h);
        ctx.clip();
        ctx.beginPath();
        for (let i = 0; i < RAIN_STREAKS; i += 1) {
          const x = win.x + 2 + ((i * 7.3) % Math.max(1, win.w - 4));
          const speed = 38 + (i % 5) * 6;
          const y = win.y + ((t * speed + i * 13.7) % win.h);
          ctx.moveTo(x, y);
          ctx.lineTo(x - 1.5, y + 4);
        }
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /** Brass plaques with their status text. A closed wing has a faded plaque and its notice instead. */
  private drawRoomLabels(ctx: Ctx, t: number): void {
    for (const slot of SLOTS) {
      const spec = this.specs[slot];
      if (!spec) {
        const missing = this.missingSlots[slot];
        drawClosedPlaque(ctx, slot, missing);
        drawClosedNotice(ctx, roomLayout(slot), missing);
        continue;
      }
      const info = this.roomInfo[slot];
      drawRoomPlaque(ctx, slot, spec.name, info.status, info.text, t);
    }
  }

  /**
   * A room's table, with its laptops and trinkets. The table is already in the furniture layer, so
   * this copies its far part back over the familiars on the north side. They sit behind it.
   */
  private drawTable(ctx: Ctx, slot: Slot): void {
    const furniture = this.layers?.furniture;
    const layout = roomLayout(slot);
    if (furniture) {
      const s = furniture.width / WORLD_W;
      const t = layout.table;
      // Stop short of the table's shadow and legs, which are not part of the cover.
      const x0 = Math.floor((t.x - 2) * s);
      const y0 = Math.floor((t.y - 2) * s);
      const x1 = Math.ceil((t.x + t.w + 2) * s);
      const y1 = Math.ceil((t.y + t.h - 4) * s);
      ctx.drawImage(furniture, x0, y0, x1 - x0, y1 - y0, x0 / s, y0 / s, (x1 - x0) / s, (y1 - y0) / s);
    }
    const ids = this.roomSessionIds[slot];
    const t = this.time;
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
      if (this.mugs.has(id)) {
        drawMug(ctx, mugPoint(seat), t, this.reduced);
      }
    }
  }

  /** Chairs and tables: everything in the depth-sorted pass that depends only on the rooms. */
  private buildStaticDrawables(): Drawable[] {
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
      // After the north sitters (feet at 130) and before the south chairs' seats (at 180).
      list.push({ y: layout.table.y + 20, draw: (c) => this.drawTable(c, slot) });
    }
    return list;
  }

  private addMovingDrawables(list: Drawable[]): void {
    for (const actor of this.actors.values()) {
      list.push({ y: actor.pos.y, draw: (c) => this.drawActor(c, actor) });
    }
    list.push({ y: this.player.pos.y, draw: (c) => this.drawPlayer(c) });
    for (let i = 0; i < this.parcels.length; i += 1) {
      const spot = PARCEL_SPOTS[i];
      if (spot !== undefined) list.push({ y: spot.y, draw: (c) => drawParcel(c, spot, this.time, this.reduced) });
    }
  }

  /** How far down a seated familiar is drawn: only the north side of the table sinks behind it. */
  private seatDrop(actor: Actor): number {
    if (actor.seated <= 0) return 0;
    return roomLayout(actor.slot).seats[actor.order]?.row === 'north' ? actor.seated * SEAT_DROP : 0;
  }

  /** Fills the pool with the lights that move or change with state. */
  private gatherLights(): void {
    const pool = this.lightPool;
    pool.reset();
    const still = this.reduced;
    this.rookery.gatherLights(pool, still);
    // A parcel from the night crew glows a little at its seal.
    for (let i = 0; i < this.parcels.length; i += 1) {
      const spot = PARCEL_SPOTS[i];
      if (spot !== undefined) pool.add(spot.x, spot.y - 8, 40, '#f2b45a', still ? 0.6 : 0.55 + 0.1 * Math.sin(this.time * 1.6 + i), 0.4);
    }

    for (const actor of this.actors.values()) {
      if (actor.fade <= 0.02) continue;
      const { x } = actor.pos;
      const y = actor.pos.y + this.seatDrop(actor);
      const fade = actor.fade;
      const clock = actor.clock;

      if (actor.phase === 'ghost') {
        pool.add(x, y - 17, 75, '#b9aaff', (still ? 0.9 : 0.85 + 0.15 * Math.sin(clock * 2.4)) * fade, 0.6);
        continue;
      }
      if (actor.phase === 'revealing') {
        const lift = Math.min(1, actor.sinceReveal / REVEAL_SECONDS);
        pool.add(x, y - 17 - lift * 10, 75 + lift * 15, '#b9aaff', (1 - lift * 0.7) * fade, 0.5);
      }

      const carry = actorCarry(actor);
      if (carry === 'lantern-green' || carry === 'lantern-rose' || carry === 'lantern-violet') {
        const hand = actor.facing === 'south' ? 9 : actor.facing === 'north' ? -9 : actor.facing === 'east' ? 6.5 : -6.5;
        if (carry === 'lantern-green') {
          pool.add(x + hand, y - 6, 95, '#86e3b4', 0.95 * fade, 0.7);
        } else if (carry === 'lantern-violet') {
          // Smaller than the green and rose pools, and slower: a question can wait.
          const pulse = still ? 0.85 : 0.8 + 0.2 * Math.sin(clock * 2.4);
          pool.add(x + hand, y - 6, 78, '#b9aaff', pulse * fade, 0.7);
        } else {
          const pulse = still ? 0.85 : 0.75 + 0.25 * Math.sin(clock * 4);
          pool.add(x + hand, y - 6, 90, '#ff8da2', pulse * fade, 0.7);
        }
      }
      if (actor.phase === 'revealed' && actor.arrived && actorPose(actor) === 'slump') {
        const flare = still ? 0.8 : 0.78 + 0.12 * Math.sin(clock * 5) + 0.06 * Math.sin(clock * 13);
        pool.add(x, y - 14, 80, '#e5533d', flare * fade, 0.5);
      }
    }

    // A working laptop lights its keys.
    for (const slot of SLOTS) {
      if (!this.specs[slot]) continue;
      const ids = this.roomSessionIds[slot];
      for (const seat of roomLayout(slot).seats) {
        const actor = ids[seat.index] ? this.actors.get(ids[seat.index]) : undefined;
        if (actor && actor.phase === 'revealed' && isStillWorking(actor.state)) {
          pool.add(seat.laptop.x, seat.laptop.y - 4, 38, '#f2b45a', 0.5 * actor.fade, 0);
        }
      }
    }

    // A steaming mug glows a little.
    for (const id of this.mugs) {
      const actor = this.actors.get(id);
      const seat = actor ? roomLayout(actor.slot).seats[actor.order] : undefined;
      if (actor && seat) {
        const at = mugPoint(seat);
        pool.add(at.x, at.y - 3, 30, '#f2b45a', 0.45 * actor.fade, 0);
      }
    }

    // The keeper's own lantern, and the wisps.
    pool.add(this.player.pos.x, this.player.pos.y - 9, 70, '#f2b45a', 0.6, 0.2);
    for (const w of WISPS) {
      const p = wispPosition(w, this.time, still);
      pool.add(p.x, p.y, 52, w.colour, 0.6, 0.4);
    }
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

    // On the north side of the table the familiar sinks toward it, so the table hides its lower half.
    ctx.translate(0, this.seatDrop(actor));

    const state = this.figureState(actor);
    const carry = state.carry;
    if (carry === 'lantern-green' || carry === 'lantern-rose' || carry === 'lantern-violet') {
      const pulse =
        carry === 'lantern-rose' && !this.reduced
          ? 0.75 + 0.25 * Math.sin(actor.clock * 4)
          : carry === 'lantern-violet' && !this.reduced
            ? 0.8 + 0.2 * Math.sin(actor.clock * 2.4)
            : 0.9;
      drawGlow(ctx, 9, -9, 20, carry === 'lantern-green' ? '#86e3b4' : carry === 'lantern-violet' ? '#b9aaff' : '#ff8da2', 0.5 * pulse);
    }
    if (state.pose === 'slump') {
      drawGlow(ctx, 0, -14, 22, '#e5533d', 0.3 + (this.reduced ? 0 : 0.1 * Math.sin(actor.clock * 5)));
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
    // The use prompt goes over the nearest thing in range. It is found first, so the tags of the
    // familiar it points at can stack above it.
    const near = nearestInRange(this.allInteractables(), this.player.pos);
    this.lastKeyHint = near;
    for (const actor of this.actors.values()) {
      if (actor.phase === 'ghost' || actor.fade < 0.5) continue;
      const x = actor.pos.x;
      let y = actor.pos.y - 40 + this.seatDrop(actor);
      const gap = 18 * scale;
      // The prompt for this familiar already says its name, so the name tag hides and the
      // other tags stack above the prompt.
      const prompted = near !== null && near.target.kind === 'agent' && near.target.sessionId === actor.id;
      if (prompted && near !== null) {
        y = Math.min(y, near.anchor.y - 22 * scale);
      }
      if (actor.state === 'done' && actor.arrived && !actor.leaving) {
        drawReadyTag(ctx, x, y, scale);
        y -= gap;
      }
      if (!prompted && nameTagVisible(actor)) {
        drawNameTag(ctx, tagName(fullName(actor.look), actor.reviewer), x, y, scale);
        y -= gap;
      }
      if (introVisible(actor)) {
        const since = actor.sinceReveal;
        const alpha = Math.min(1, (since - 0.7) * 4, (3.7 - since) * 3);
        drawSpeechTag(ctx, actor.look.intro, x, y - 2, scale, Math.max(0, alpha));
      }
      // The canvas stays clean: the model shows only for the familiar under the pointer or in reach.
      const hovered = this.hover?.target.kind === 'agent' && this.hover.target.sessionId === actor.id;
      const chip = hovered || prompted ? this.sessionInfo.get(actor.id)?.model : undefined;
      if (chip !== undefined && actor.fade >= 0.9) {
        drawModelChip(ctx, chip, x, y - (introVisible(actor) ? 30 * scale : 0), scale);
      }
    }

    if (near) {
      drawPrompt(ctx, near.label, near.anchor.x, near.anchor.y, scale);
    }
  }

}

/** Where a delivered mug stands: beside the laptop, on the side away from the desk trinket. */
function mugPoint(seat: SeatSpec): Vec {
  const side = seat.trinket.x > seat.laptop.x ? -1 : 1;
  return { x: seat.laptop.x + side * 19, y: seat.laptop.y + 3 };
}

/** A cream mug on a saucer with three curls of steam. Under reduced motion the steam stands still. */
function drawMug(ctx: Ctx, at: Vec, t: number, still: boolean): void {
  const { x, y } = at;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.fillStyle = 'rgba(21,15,19,0.35)';
  ctx.beginPath();
  ctx.ellipse(x, y + 1.5, 7, 2.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#150f13';
  ctx.lineWidth = 1.4;
  ctx.fillStyle = '#c9a04a';
  ctx.beginPath();
  ctx.ellipse(x, y + 0.5, 6, 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#efe4cc';
  ctx.fillRect(x - 3.8, y - 7, 7.6, 8);
  ctx.strokeRect(x - 3.8, y - 7, 7.6, 8);
  ctx.beginPath();
  ctx.arc(x + 4.4, y - 3.2, 2.3, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  ctx.fillStyle = '#7a3f2e';
  ctx.fillRect(x - 2.8, y - 6.2, 5.6, 1.6);
  ctx.strokeStyle = 'rgba(239,228,204,0.7)';
  ctx.lineWidth = 1.1;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i += 1) {
    const phase = still ? i : t * 1.6 + i * 2.1;
    const rise = still ? 0.5 : (phase % 3) / 3;
    const sway = Math.sin(phase * 2) * 1.6;
    ctx.globalAlpha = 0.75 * (1 - rise);
    ctx.beginPath();
    ctx.moveTo(x + (i - 1) * 2.4, y - 8 - rise * 4);
    ctx.quadraticCurveTo(x + (i - 1) * 2.4 + sway, y - 11 - rise * 6, x + (i - 1) * 2.4 - sway * 0.5, y - 14 - rise * 8);
    ctx.stroke();
  }
  ctx.restore();
}

function setFacing(p: Player, dx: number, dy: number): void {
  if (Math.abs(dx) > Math.abs(dy) * 0.8) {
    p.facing = dx > 0 ? 'east' : 'west';
  } else {
    p.facing = dy > 0 ? 'south' : 'north';
  }
}

/** Spec folders where a started note's agent is still working on the note's spec task. */
function activeSpecFolders(snapshot: Snapshot): Set<string> {
  const folders = new Set<string>();
  for (const note of snapshot.notes) {
    if (note.state !== 'started' || !note.specTask || note.sessionId === undefined) {
      continue;
    }
    const sessionId = note.sessionId;
    const session = snapshot.sessions.find((s) => s.id === sessionId);
    if (session && isStillWorking(session.state)) {
      folders.add(note.specTask.spec);
    }
  }
  return folders;
}

/** The Quill_Plaque text: which spec file Kiro is writing. */
function quillLabel(quill: NonNullable<Snapshot['specsQuill']>): string {
  return `KIRO IS WRITING ${quill.file.toUpperCase()}`;
}
