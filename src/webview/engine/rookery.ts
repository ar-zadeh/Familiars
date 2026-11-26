// The Rookery scene: the crows, the props they live among, and the lights that show the status of
// the featured crew run. World owns one RookeryScene and calls it from setSnapshot (sync), the
// update loop (update), the depth-list builders (drawables), the lighting pass (gatherLights), the
// bell effect (ringBell) and the interactable list (interactables). Plain TypeScript apart from the
// draw calls.
//
// The scene renders from snapshots and never changes state. Crows touch no nav grid and sit in no
// collision list: they fly, hop and perch. Everything that moves is a persistent object, so a frame
// allocates nothing beyond the draw calls.

import { ROOKERY_ID, roleInfo } from '../../shared/crew';
import { STATUS_COLOURS, isStillWorking, roomStatus } from '../../shared/status';
import type { Role, RoomStatus, Session, Snapshot } from '../../shared/types';
import { drawCrow, drawGhostCrowSparkle, drawPaperNote, type CrowCarry, type CrowLook, type CrowPose, type CrowState } from './crow';
import { drawFlame, drawGlow } from './dynamic';
import type { Rect, Vec } from './geometry';
import type { Interactable } from './interactables';
import type { LightPool } from './lighting';
import type { Particles } from './particles';
import { drawGhostSheet } from './characterRenderer';
import { INK, contactShadow, line, type Ctx } from './primitives';
import {
  BELL_PERCH,
  GHOST_ROOST,
  LOOKOUTS,
  PERCHES,
  POLE_A,
  POLE_B,
  ROOKERY_AREA,
  ROSTER_CANDLE,
  ROSTER_PLATE,
  TABLE_CENTRE,
  TABLE_SEATS,
  TABLE_SORT_Y,
  TABLE_STAND,
} from './rookeryGeometry';
import {
  ROSTER_WICK,
  disposeRookerySprites,
  drawRookeryBell,
  drawRookerySprite,
  makeRookerySprites,
  poleGlass,
  type RookerySprites,
} from './rookeryLayer';

/** Anything the world's depth list can hold. */
export interface SceneDrawable {
  y: number;
  draw: (ctx: Ctx) => void;
}

// ---------------------------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------------------------

/** Prop sprites are made at the same scale as the world's static layers. */
const SPRITE_SCALE = 1.5;
/** Crows are drawn a little larger than their 14-unit design so they read at the key-5 close-up. */
const CROW_SCALE = 1.15;
const LOOKOUT_SCALE = 1.1;
const MAX_CROWS = 4;

const BOARD_TOP: Vec = { x: 440, y: ROSTER_PLATE.y - 3 };
const SKY: Vec = { x: 120, y: 540 };
const GLASS_A = poleGlass(POLE_A);
const GLASS_B = poleGlass(POLE_B);

/** Sort values that put a crow in front of the prop it stands on. */
const SORT_PERCH = 725;
const SORT_BOARD = 677;
const SORT_BELL = 709;
const SORT_AIR = 745;
const SORT_TREE = 724;
const SORT_BELL_POST = 708;
const SORT_POLE = 712;
const SORT_ROSTER = 676;

const FLY_SPEED = 120;
const HOP_LIMIT = 40;
const HOP_SECONDS = 0.35;
const REDUCED_FADE = 0.2;
const BELL_HOLD = 2.4;
const NOTE_SECONDS = 1.2;
const NOTE_SLOTS = 3;
const BURST_SLOTS = 8;
const LOOKOUT_AREA: Rect = lookoutArea();

const ROLE_POSE: Record<Role, CrowPose> = {
  scout: 'read',
  builder: 'peck',
  tester: 'pull',
  reviewer: 'read',
  scribe: 'write',
};

const LANTERN_COLOURS: Record<Exclude<CrowCarry, 'none' | 'note'>, string> = {
  'lantern-green': '#86e3b4',
  'lantern-rose': '#ff8da2',
  'lantern-violet': '#b9aaff',
  'lantern-ember': '#e5533d',
};

const LOOKOUT_LOOKS: readonly CrowLook[] = LOOKOUTS.map((_, i) => ({
  collar: '#2a2140',
  monocle: false,
  quill: false,
  sheen: 0.3 + 0.25 * i,
}));

function lookoutArea(): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of LOOKOUTS) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0 - 24, y: y0 - 30, w: x1 - x0 + 48, h: y1 - y0 + 40 };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function hash01(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function smooth(k: number): number {
  return k * k * (3 - 2 * k);
}

// ---------------------------------------------------------------------------------------------
// Featured run
// ---------------------------------------------------------------------------------------------

function isNewer(a: Session, b: Session): boolean {
  const sa = a.crew?.startedAt ?? 0;
  const sb = b.crew?.startedAt ?? 0;
  return sa !== sb ? sa > sb : a.id > b.id;
}

/**
 * The one crew run the scene shows: the one waiting for approval, else the newest still working,
 * else the newest that has finished or snagged. Null when there is no crew session.
 */
export function pickFeatured(sessions: readonly Session[]): Session | null {
  let best: Session | null = null;
  let bestRank = 0;
  for (const s of sessions) {
    if (!s.crew) continue;
    const rank = s.state === 'waiting-approval' || s.state === 'waiting-answer' ? 3 : isStillWorking(s.state) ? 2 : 1;
    if (best === null || rank > bestRank || (rank === bestRank && isNewer(s, best))) {
      best = s;
      bestRank = rank;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Actors
// ---------------------------------------------------------------------------------------------

type Place = 'hidden' | 'roost' | 'perch' | 'board' | 'table' | 'bell' | 'sky';

interface Step {
  place: Place;
  /** What the crow carries once it has arrived. */
  carry: CrowCarry;
  /** Seconds it stays before the next step. */
  hold: number;
  /** Seconds it waits before it leaves for this step. */
  wait?: number;
}

interface Flight {
  active: boolean;
  kind: 'fly' | 'hop' | 'fade';
  fx: number;
  fy: number;
  tx: number;
  ty: number;
  t: number;
  dur: number;
  arc: number;
  wait: number;
}

interface CrowActor {
  index: number;
  name: string;
  role: Role;
  look: CrowLook;
  seed: number;
  /** Where it rests, or where it left from while a flight runs. */
  place: Place;
  /** Where it is going; the same as place when it rests. */
  dest: Place;
  x: number;
  y: number;
  /** Where it is drawn this frame. */
  rx: number;
  ry: number;
  /** How high above its ground line it is, for the shadow. */
  lift: number;
  flying: boolean;
  flight: Flight;
  pose: CrowPose;
  carry: CrowCarry;
  facing: 'east' | 'west';
  gPlace: Place;
  gPose: CrowPose;
  gCarry: CrowCarry;
  fade: number;
  fadeGoal: number;
  fadeRate: number;
  flightAlpha: number;
  speed: number;
  /** 0 none, 1 flying to the bell, 2 ringing it. */
  bell: 0 | 1 | 2;
  hold: number;
  queue: Step[];
  /** True while the flight in progress belongs to a Step. */
  scripted: boolean;
  stepCarry: CrowCarry;
  stepHold: number;
  drawable: SceneDrawable;
}

interface NoteFlight {
  active: boolean;
  t: number;
  trail: number;
  from: Vec;
  to: Vec;
  drawable: SceneDrawable;
}

interface Burst {
  x: number;
  y: number;
  n: number;
  colour: string;
}

function placePos(place: Place, i: number, out: Vec): void {
  switch (place) {
    case 'perch':
      out.x = PERCHES[i % PERCHES.length].x;
      out.y = PERCHES[i % PERCHES.length].y;
      return;
    case 'board':
      out.x = BOARD_TOP.x;
      out.y = BOARD_TOP.y;
      return;
    case 'table':
      out.x = TABLE_SEATS[i % TABLE_SEATS.length].x;
      out.y = TABLE_SEATS[i % TABLE_SEATS.length].y;
      return;
    case 'bell':
      out.x = BELL_PERCH.x;
      out.y = BELL_PERCH.y;
      return;
    case 'sky':
      out.x = SKY.x;
      out.y = SKY.y;
      return;
    default:
      out.x = GHOST_ROOST.x + (i - 1.5) * 9;
      out.y = GHOST_ROOST.y + (i % 2) * 4;
  }
}

function faceOf(place: Place, i: number): 'east' | 'west' {
  return place === 'table' && i >= 2 ? 'west' : 'east';
}

function newFlight(): Flight {
  return { active: false, kind: 'fly', fx: 0, fy: 0, tx: 0, ty: 0, t: 0, dur: 1, arc: 0, wait: 0 };
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

export class RookeryScene {
  private sprites: RookerySprites | null = null;
  private disposed = false;
  private reduced = false;
  private time = 0;

  private status: RoomStatus = 'idle';
  private featuredId: string | null = null;
  private prevState: Session['state'] | null = null;
  private readonly prevStatus: string[] = [];
  private departed = false;
  private crows: CrowActor[] = [];
  private leaving: CrowActor[] = [];

  private ghostMode: 'none' | 'idle' | 'lift' = 'none';
  private ghostT = 0;

  private bellT = -1;
  private ringer: CrowActor | null = null;

  private readonly notes: NoteFlight[] = [];
  private readonly bursts: Burst[] = [];
  private burstCount = 0;
  private readonly tmp: Vec = { x: 0, y: 0 };
  private readonly tmp2: Vec = { x: 0, y: 0 };
  private readonly crowState: CrowState = { facing: 'east', pose: 'idle', carry: 'none', time: 0, blink: false, still: false };
  private readonly rookerySessions: Session[] = [];
  private readonly tableItem: Interactable;
  private readonly interactableList: Interactable[] = [];

  private readonly staticProps: SceneDrawable[];
  private readonly ghostDrawable: SceneDrawable;
  private readonly lookoutDrawables: SceneDrawable[];

  constructor() {
    for (let i = 0; i < BURST_SLOTS; i += 1) {
      this.bursts.push({ x: 0, y: 0, n: 0, colour: '' });
    }
    for (let i = 0; i < NOTE_SLOTS; i += 1) {
      const note: NoteFlight = {
        active: false,
        t: 0,
        trail: 0,
        from: { x: 0, y: 0 },
        to: { x: 0, y: 0 },
        drawable: { y: SORT_AIR, draw: () => undefined },
      };
      note.drawable.draw = (ctx) => drawPaperNote(ctx, note.from, note.to, note.t / NOTE_SECONDS);
      this.notes.push(note);
    }

    this.tableItem = {
      target: { kind: 'agent', sessionId: '', name: '' },
      label: '',
      at: { x: TABLE_CENTRE.x, y: TABLE_CENTRE.y + 2 },
      stand: { x: TABLE_STAND.x, y: TABLE_STAND.y },
      anchor: { x: TABLE_CENTRE.x, y: TABLE_CENTRE.y - 34 },
      hit: { x: TABLE_CENTRE.x - 34, y: TABLE_CENTRE.y - 26, w: 68, h: 50 },
    };

    this.staticProps = [
      { y: SORT_TREE, draw: (ctx) => this.sprites && drawRookerySprite(ctx, this.sprites.tree) },
      { y: TABLE_SORT_Y, draw: (ctx) => this.sprites && drawRookerySprite(ctx, this.sprites.table) },
      { y: SORT_BELL_POST, draw: (ctx) => this.drawBellPost(ctx) },
      { y: SORT_POLE, draw: (ctx) => this.drawPole(ctx, 'a') },
      { y: SORT_POLE + 0.1, draw: (ctx) => this.drawPole(ctx, 'b') },
      { y: SORT_ROSTER, draw: (ctx) => this.drawRoster(ctx) },
    ];
    this.ghostDrawable = { y: GHOST_ROOST.y, draw: (ctx) => this.drawGhost(ctx) };
    this.lookoutDrawables = LOOKOUTS.map((p, i) => ({ y: p.y, draw: (ctx: Ctx) => this.drawLookout(ctx, i) }));
  }

  // -------------------------------------------------------------------------------------------
  // World calls
  // -------------------------------------------------------------------------------------------

  /** Reads the snapshot. The first one places the crows where they belong, with no arrival replayed. */
  sync(snapshot: Snapshot, reduced: boolean): void {
    if (this.disposed) return;
    this.reduced = reduced;

    const all = this.rookerySessions;
    all.length = 0;
    for (const s of snapshot.sessions) {
      if (s.roomId === ROOKERY_ID) all.push(s);
    }
    this.status = roomStatus(all);

    const pick = pickFeatured(all);
    if (pick !== null && pick.id === this.featuredId) {
      this.apply(pick);
      return;
    }

    if (this.crows.length > 0) this.release(pick !== null ? 0.6 : 1.2);
    this.featuredId = pick?.id ?? null;
    this.departed = false;
    this.ghostMode = 'none';
    this.setTableItem(pick);
    if (pick !== null) this.build(pick);
  }

  update(dt: number, particles: Particles): void {
    if (this.disposed) return;
    this.time += dt;

    // Ghost and its fold into crows.
    if (this.ghostMode === 'lift') {
      this.ghostT += dt;
      if (this.ghostT > 1.1) this.ghostMode = 'none';
    }

    // The bell.
    if (this.bellT >= 0) {
      this.bellT += dt;
      if (this.bellT > 4.5) this.bellT = -1;
    }

    for (let i = 0; i < this.crows.length; i += 1) this.stepActor(this.crows[i], dt);
    for (let i = this.leaving.length - 1; i >= 0; i -= 1) {
      const a = this.leaving[i];
      this.stepActor(a, dt);
      if (a.fade <= 0.01 && a.fadeGoal === 0) this.leaving.splice(i, 1);
    }

    for (let i = 0; i < this.notes.length; i += 1) {
      const n = this.notes[i];
      if (!n.active) continue;
      n.t += dt;
      n.trail -= dt;
      if (n.trail <= 0) {
        n.trail = 0.09;
        const k = Math.min(1, n.t / NOTE_SECONDS);
        const e = smooth(k);
        particles.burst(n.from.x + (n.to.x - n.from.x) * e, n.from.y + (n.to.y - n.from.y) * e - Math.sin(k * Math.PI) * 14, 1, '#e6deff');
      }
      if (n.t >= NOTE_SECONDS) {
        n.active = false;
        particles.burst(n.to.x, n.to.y, 4, '#f5ead2');
      }
    }

    for (let i = 0; i < this.burstCount; i += 1) {
      const b = this.bursts[i];
      particles.burst(b.x, b.y, b.n, b.colour);
    }
    this.burstCount = 0;
  }

  /** Pushes everything the Rookery draws. Pass the camera's view so a scene out of sight costs nothing. */
  drawables(list: SceneDrawable[], view?: Rect): void {
    if (this.disposed) return;
    if (!view || overlaps(view, ROOKERY_AREA)) {
      if (this.sprites === null) this.sprites = makeRookerySprites(SPRITE_SCALE);
      for (let i = 0; i < this.staticProps.length; i += 1) list.push(this.staticProps[i]);
      if (this.ghostMode !== 'none') list.push(this.ghostDrawable);
      for (let i = 0; i < this.crows.length; i += 1) this.pushActor(list, this.crows[i]);
      for (let i = 0; i < this.leaving.length; i += 1) this.pushActor(list, this.leaving[i]);
      for (let i = 0; i < this.notes.length; i += 1) {
        if (this.notes[i].active) list.push(this.notes[i].drawable);
      }
    }
    if (!view || overlaps(view, LOOKOUT_AREA)) {
      for (let i = 0; i < this.lookoutDrawables.length; i += 1) list.push(this.lookoutDrawables[i]);
    }
  }

  /** Lantern poles, carried lanterns and the idle candle. No allocation: the pool reuses its entries. */
  gatherLights(pool: LightPool, still: boolean): void {
    if (this.disposed) return;
    const t = this.time;
    if (this.status !== 'idle') {
      const colour = STATUS_COLOURS[this.status];
      const pulse = this.pulse();
      pool.add(GLASS_A.x, GLASS_A.y, 90, colour, 0.8 * pulse, 0.4);
      pool.add(GLASS_B.x, GLASS_B.y, 90, colour, 0.8 * pulse, 0.4);
    } else {
      const flicker = still ? 1 : 1 + 0.07 * Math.sin(t * 9) + 0.04 * Math.sin(t * 17.3);
      pool.add(ROSTER_WICK.x, ROSTER_WICK.y, 50, '#f2b45a', 0.8 * flicker, 0.3);
    }
    for (let i = 0; i < this.crows.length; i += 1) {
      const a = this.crows[i];
      if (a.carry === 'none' || a.carry === 'note' || a.fade < 0.2) continue;
      const rose = a.carry === 'lantern-rose';
      const flicker = still ? 0.85 : rose ? this.pulse() : 0.9 + 0.1 * Math.sin(t * 2.4 + a.seed * 6);
      const dir = a.facing === 'east' ? 1 : -1;
      pool.add(a.rx + dir * 12 * CROW_SCALE, a.ry - 8.5 * CROW_SCALE, 60, LANTERN_COLOURS[a.carry], 0.85 * flicker * a.fade, 0.5);
    }
  }

  /** A crow flies to the bell and rings it. A second ring while one runs restarts the swing. */
  ringBell(): void {
    if (this.disposed) return;
    const ringer = this.ringer;
    if (ringer !== null) {
      if (ringer.bell === 2) {
        ringer.hold = BELL_HOLD;
        this.bellT = 0;
      }
      return;
    }
    const a = this.pickRinger();
    if (a === null) {
      this.bellT = 0;
      return;
    }
    this.ringer = a;
    a.bell = 1;
    a.queue.length = 0;
    a.hold = 0;
    a.scripted = false;
    this.startMove(a, 'bell', 0);
  }

  /** The table, while a crew run is featured: a click or [E] opens that crew's dossier. */
  interactables(): Interactable[] {
    return this.interactableList;
  }

  /** Frees the prop sprites. The scene draws nothing afterwards. */
  dispose(): void {
    this.disposed = true;
    if (this.sprites !== null) {
      disposeRookerySprites(this.sprites);
      this.sprites = null;
    }
    this.crows.length = 0;
    this.leaving.length = 0;
    this.interactableList.length = 0;
    this.ringer = null;
    this.ghostMode = 'none';
  }

  // -------------------------------------------------------------------------------------------
  // Snapshot handling
  // -------------------------------------------------------------------------------------------

  private setTableItem(pick: Session | null): void {
    this.interactableList.length = 0;
    if (pick === null || !pick.crew) return;
    this.tableItem.target = { kind: 'agent', sessionId: pick.id, name: pick.crew.crewName };
    this.tableItem.label = `Inspect ${pick.crew.crewName}`;
    this.interactableList.push(this.tableItem);
  }

  /** Makes the crows for a run and puts each at its target at once. */
  private build(s: Session): void {
    const crew = s.crew;
    if (!crew) return;
    this.crows = [];
    this.prevStatus.length = 0;
    this.prevState = s.state;
    this.ringer = null;
    if (s.state === 'departing') {
      this.departed = true;
      return;
    }
    const n = Math.min(MAX_CROWS, crew.stages.length);
    for (let i = 0; i < n; i += 1) {
      const a = this.makeActor(i, crew.stages[i].name, crew.stages[i].role);
      this.goalOf(s, a);
      a.place = a.dest = a.gPlace;
      placePos(a.place, i, this.tmp);
      a.x = a.rx = this.tmp.x;
      a.y = a.ry = this.tmp.y;
      a.pose = a.gPose;
      a.carry = a.gCarry;
      a.facing = faceOf(a.place, i);
      a.fade = a.place === 'hidden' ? 0 : 1;
      a.fadeGoal = 1;
      this.crows.push(a);
      this.prevStatus.push(crew.stages[i].status);
    }
    this.ghostMode = s.state === 'spawning' ? 'idle' : 'none';
  }

  /** Same run, new snapshot: move the crows whose target changed. */
  private apply(s: Session): void {
    const crew = s.crew;
    if (!crew) return;
    const st = s.state;
    const stages = crew.stages;
    const n = Math.min(MAX_CROWS, stages.length);

    if (st === 'departing' && !this.departed) {
      this.departed = true;
      this.release(1.2);
      this.prevState = st;
      return;
    }
    if (this.departed) {
      this.prevState = st;
      return;
    }
    if (this.crows.length !== n) {
      this.release(0.3);
      this.build(s);
      return;
    }

    // Hand-off: a note flies from the crow that finished to the one that waits next.
    if (!this.reduced) {
      for (let i = 0; i + 1 < n; i += 1) {
        if (this.prevStatus[i] !== 'done' && stages[i].status === 'done' && stages[i + 1].status === 'waiting') {
          this.startNote(i);
        }
      }
    }

    const arriving = this.prevState === 'spawning' && st !== 'spawning';
    if (arriving) {
      this.ghostMode = 'lift';
      this.ghostT = 0;
    } else if (st === 'spawning') {
      this.ghostMode = 'idle';
    }

    for (let i = 0; i < n; i += 1) {
      const a = this.crows[i];
      this.goalOf(s, a);
      if (arriving && !this.reduced) this.scriptArrival(a);
      else this.relocate(a);
      this.prevStatus[i] = stages[i].status;
    }
    this.prevState = st;
  }

  /** What one crow should be doing, from the session state and its own stage. */
  private goalOf(s: Session, a: CrowActor): void {
    const stage = s.crew?.stages[a.index];
    const status = stage?.status ?? 'waiting';
    const first = a.index === 0;
    let place: Place = 'perch';
    let pose: CrowPose = 'idle';
    let carry: CrowCarry = 'none';
    switch (s.state) {
      case 'spawning':
        place = 'hidden';
        break;
      case 'hood-reveal':
        break;
      case 'walking-to-board':
        if (first) place = 'board';
        break;
      case 'picking-up-note':
        if (first) {
          place = 'board';
          carry = 'note';
        }
        break;
      case 'walking-to-desk':
        if (first) place = 'table';
        break;
      case 'done':
      case 'in-review':
        place = 'table';
        if (first) carry = 'lantern-green';
        break;
      case 'celebrating':
      case 'departing':
        place = 'table';
        pose = 'caw';
        break;
      case 'error-recovery':
        if (status === 'snag') {
          place = 'table';
          carry = 'lantern-ember';
        } else if (status === 'done') {
          place = 'table';
        }
        break;
      default:
        if (status === 'done' || status === 'snag') {
          place = 'table';
        } else if (status === 'working') {
          place = 'table';
          pose = ROLE_POSE[a.role];
          if (s.state === 'waiting-approval') carry = 'lantern-rose';
          else if (s.state === 'waiting-answer') carry = 'lantern-violet';
        }
    }
    a.gPlace = place;
    a.gPose = pose;
    a.gCarry = carry;
  }

  // -------------------------------------------------------------------------------------------
  // Crows
  // -------------------------------------------------------------------------------------------

  private makeActor(index: number, name: string, role: Role): CrowActor {
    const a: CrowActor = {
      index,
      name,
      role,
      look: { collar: roleInfo(role).colour, monocle: role === 'reviewer', quill: role === 'scribe', sheen: hash01(name) },
      seed: hash01(`${name}:${index}`),
      place: 'hidden',
      dest: 'hidden',
      x: 0,
      y: 0,
      rx: 0,
      ry: 0,
      lift: 0,
      flying: false,
      flight: newFlight(),
      pose: 'idle',
      carry: 'none',
      facing: 'east',
      gPlace: 'perch',
      gPose: 'idle',
      gCarry: 'none',
      fade: 1,
      fadeGoal: 1,
      fadeRate: 3,
      flightAlpha: 1,
      speed: 1,
      bell: 0,
      hold: 0,
      queue: [],
      scripted: false,
      stepCarry: 'none',
      stepHold: 0,
      drawable: { y: 0, draw: () => undefined },
    };
    a.drawable.draw = (ctx) => this.drawActor(ctx, a);
    return a;
  }

  /** The arrival: appear at the roost, hop to the perch; the first crow then fetches the note. */
  private scriptArrival(a: CrowActor): void {
    const wait = 0.5 + a.index * 0.16;
    a.queue.length = 0;
    a.queue.push({ place: 'perch', carry: 'none', hold: a.index === 0 ? 0.25 : 0, wait });
    if (a.index === 0) {
      a.queue.push({ place: 'board', carry: 'none', hold: 0.35 });
      a.queue.push({ place: 'board', carry: 'note', hold: 0.45 });
      a.queue.push({ place: 'table', carry: 'none', hold: 0 });
    }
    a.speed = 1.8;
    a.hold = 0;
    a.scripted = false;
    // A flight in progress ends first; land() then runs the queue.
    if (!a.flight.active) this.advance(a);
  }

  /** Sends a free crow toward its goal. A busy crow (script, bell, hold) gets there when it is done. */
  private relocate(a: CrowActor): void {
    if (a.bell !== 0 || a.queue.length > 0 || a.hold > 0 || a.scripted) return;
    if (a.dest === a.gPlace) {
      if (!a.flight.active) {
        a.pose = a.gPose;
        a.carry = a.gCarry;
      }
      return;
    }
    this.startMove(a, a.gPlace, 0);
  }

  private advance(a: CrowActor): void {
    const step = a.queue.shift();
    if (step === undefined) {
      a.speed = 1;
      this.relocate(a);
      return;
    }
    if (step.place === a.dest && !a.flight.active) {
      a.carry = step.carry;
      a.pose = 'idle';
      a.hold = step.hold;
      if (a.hold <= 0) this.advance(a);
      return;
    }
    a.stepCarry = step.carry;
    a.stepHold = step.hold;
    a.scripted = true;
    this.startMove(a, step.place, step.wait ?? 0);
  }

  private startMove(a: CrowActor, place: Place, wait: number): void {
    const f = a.flight;
    if (a.place === 'hidden' && !f.active) {
      placePos('roost', a.index, this.tmp);
      a.place = 'roost';
      a.x = a.rx = this.tmp.x;
      a.y = a.ry = this.tmp.y;
      a.fade = 0;
      a.fadeGoal = 1;
      a.fadeRate = 1 / 0.35;
      this.queueBurst(this.tmp.x, this.tmp.y - 6, 5, '#b9aaff');
    }
    placePos(place, a.index, this.tmp2);
    const fx = a.rx;
    const fy = a.ry;
    const dx = this.tmp2.x - fx;
    const dy = this.tmp2.y - fy;
    const dist = Math.hypot(dx, dy);
    a.dest = place;
    f.active = true;
    f.fx = fx;
    f.fy = fy;
    f.tx = this.tmp2.x;
    f.ty = this.tmp2.y;
    f.t = 0;
    f.wait = wait;
    if (this.reduced) {
      f.kind = 'fade';
      f.dur = REDUCED_FADE;
      f.arc = 0;
    } else if (dist > HOP_LIMIT) {
      f.kind = 'fly';
      f.dur = Math.max(0.5, dist / (FLY_SPEED * a.speed));
      f.arc = Math.min(26, Math.max(14, 8 + dist * 0.12));
    } else {
      f.kind = 'hop';
      f.dur = HOP_SECONDS;
      f.arc = 6;
    }
    if (Math.abs(dx) > 1.5) a.facing = dx > 0 ? 'east' : 'west';
  }

  private land(a: CrowActor): void {
    const f = a.flight;
    f.active = false;
    a.x = a.rx = f.tx;
    a.y = a.ry = f.ty;
    a.place = a.dest;
    a.lift = 0;
    a.flying = false;
    a.flightAlpha = 1;
    a.facing = faceOf(a.place, a.index);

    if (a.place === 'sky') {
      a.fade = 0;
      return;
    }
    if (a.dest === 'bell' && a.bell === 1) {
      a.bell = 2;
      a.hold = BELL_HOLD;
      a.pose = 'caw';
      this.bellT = 0;
      return;
    }
    if (a.scripted) {
      a.scripted = false;
      if (a.carry === 'note' && a.stepCarry === 'none' && a.place === 'table') {
        this.queueBurst(a.x, a.y - 8, 4, '#f5ead2');
      }
      a.carry = a.stepCarry;
      a.pose = 'idle';
      a.hold = a.stepHold;
      if (a.hold <= 0) this.advance(a);
      return;
    }
    if (a.queue.length > 0) {
      this.advance(a);
      return;
    }
    if (a.carry === 'note' && a.gCarry === 'none' && a.place === 'table') {
      this.queueBurst(a.x, a.y - 8, 4, '#f5ead2');
    }
    a.pose = a.gPose;
    a.carry = a.gCarry;
    if (a.dest !== a.gPlace) this.relocate(a);
  }

  private stepActor(a: CrowActor, dt: number): void {
    if (a.fade !== a.fadeGoal) {
      const d = a.fadeRate * dt;
      a.fade = a.fade < a.fadeGoal ? Math.min(a.fadeGoal, a.fade + d) : Math.max(a.fadeGoal, a.fade - d);
    }
    const f = a.flight;
    if (f.active) {
      if (f.wait > 0) {
        f.wait -= dt;
        a.rx = f.fx;
        a.ry = f.fy;
        a.lift = 0;
        a.flying = false;
        a.flightAlpha = 1;
      } else {
        f.t += dt;
        const p = f.t >= f.dur ? 1 : f.t / f.dur;
        if (f.kind === 'fade') {
          const at = p < 0.5 ? 0 : 1;
          a.rx = f.fx + (f.tx - f.fx) * at;
          a.ry = f.fy + (f.ty - f.fy) * at;
          a.flightAlpha = Math.abs(1 - 2 * p);
          a.lift = 0;
          a.flying = false;
        } else {
          const e = smooth(p);
          const arc = f.arc * Math.sin(Math.PI * p);
          a.rx = f.fx + (f.tx - f.fx) * e;
          a.ry = f.fy + (f.ty - f.fy) * e - arc;
          a.lift = arc;
          a.flying = f.kind === 'fly';
          a.flightAlpha = 1;
        }
        if (p >= 1) this.land(a);
      }
    } else {
      a.rx = a.x;
      a.ry = a.y;
      a.lift = 0;
      a.flying = false;
      a.flightAlpha = 1;
      if (a.hold > 0) {
        a.hold -= dt;
        if (a.hold <= 0) {
          if (a.bell === 2) {
            a.bell = 0;
            if (this.ringer === a) this.ringer = null;
          }
          this.advance(a);
        }
      }
    }

    // Where in the depth list this crow belongs.
    let sort = a.ry;
    if (a.flying || a.place === 'sky' || a.dest === 'sky') sort = SORT_AIR;
    else if (a.place === 'perch') sort = SORT_PERCH + a.index * 0.01;
    else if (a.place === 'board') sort = SORT_BOARD;
    else if (a.place === 'bell') sort = SORT_BELL;
    else if (a.place === 'table' && a.pose !== 'idle') sort += 0.5;
    a.drawable.y = sort;
  }

  /** Sends every crow off into the night. They fade as they go and are freed when gone. */
  private release(seconds: number): void {
    this.ringer = null;
    for (let i = 0; i < this.crows.length; i += 1) {
      const a = this.crows[i];
      a.bell = 0;
      a.hold = 0;
      a.queue.length = 0;
      a.scripted = false;
      a.carry = 'none';
      a.fadeGoal = 0;
      const wait = this.reduced ? 0 : i * 0.08;
      a.fadeRate = 1 / (seconds + wait);
      const f = a.flight;
      f.active = true;
      f.fx = a.rx;
      f.fy = a.ry;
      f.t = 0;
      f.wait = wait;
      if (this.reduced) {
        f.kind = 'fade';
        f.tx = a.rx;
        f.ty = a.ry;
        f.dur = REDUCED_FADE * 2;
        f.arc = 0;
        a.fadeRate = 1 / (REDUCED_FADE * 2);
      } else {
        f.kind = 'fly';
        f.tx = SKY.x + (i - 1.5) * 10;
        f.ty = SKY.y - i * 6;
        f.dur = seconds;
        f.arc = 10;
      }
      a.dest = 'sky';
      a.pose = 'idle';
      this.leaving.push(a);
    }
    this.crows = [];
  }

  /** The crow that rings: not the one at work, and not one holding a lantern if another is free. */
  private pickRinger(): CrowActor | null {
    let best: CrowActor | null = null;
    let bestScore = -1;
    for (let i = 0; i < this.crows.length; i += 1) {
      const a = this.crows[i];
      if (a.place !== 'table' && a.place !== 'perch') continue;
      if (a.flight.active) continue;
      const working = a.gPose !== 'idle' && a.gPlace === 'table' && a.gPose !== 'caw';
      const score = (working ? 0 : 2) + (a.carry === 'none' ? 1 : 0) + (a.place === 'table' ? 0.5 : 0);
      if (score > bestScore) {
        best = a;
        bestScore = score;
      }
    }
    return best;
  }

  private startNote(i: number): void {
    for (let k = 0; k < this.notes.length; k += 1) {
      const n = this.notes[k];
      if (n.active) continue;
      n.active = true;
      n.t = 0;
      n.trail = 0;
      n.from.x = TABLE_SEATS[i].x;
      n.from.y = TABLE_SEATS[i].y - 12;
      n.to.x = PERCHES[i + 1].x;
      n.to.y = PERCHES[i + 1].y - 12;
      return;
    }
  }

  private queueBurst(x: number, y: number, n: number, colour: string): void {
    if (this.reduced || this.burstCount >= BURST_SLOTS) return;
    const b = this.bursts[this.burstCount];
    b.x = x;
    b.y = y;
    b.n = n;
    b.colour = colour;
    this.burstCount += 1;
  }

  // -------------------------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------------------------

  private pulse(): number {
    if (this.status !== 'approval') return 1;
    return this.reduced ? 0.85 : 0.65 + 0.35 * Math.sin(this.time * 4);
  }

  private pushActor(list: SceneDrawable[], a: CrowActor): void {
    if (a.fade < 0.02 || (a.place === 'hidden' && !a.flight.active)) return;
    list.push(a.drawable);
  }

  private drawActor(ctx: Ctx, a: CrowActor): void {
    const alpha = a.fade * a.flightAlpha;
    if (alpha < 0.02) return;
    const outer = ctx.globalAlpha;
    ctx.globalAlpha = outer * alpha;
    const x = a.rx;
    const y = a.ry;

    // A shadow under the crow, on the ground line it is flying over; none on a branch.
    if (a.flying) {
      contactShadow(ctx, x + 1, y + a.lift + 1, 5, 1.6, 0.18);
    } else if (a.place === 'table' || a.place === 'roost') {
      contactShadow(ctx, x + 1.2, y + 0.8, 7, 2.2, 0.4);
    }
    // A faint lavender halo lifts the blue-black body off the dark lawn and the stone.
    drawGlow(ctx, x, y - 8 * CROW_SCALE, 14, '#b9aaff', 0.14);
    if (!a.flying && a.place === 'table' && a.pose !== 'idle' && a.pose !== 'caw') {
      drawGlow(ctx, x + (a.facing === 'east' ? 4 : -4), y - 2, 17, '#f2a541', 0.22);
    }

    const cs = this.crowState;
    cs.facing = a.facing;
    cs.pose = a.flying ? 'fly' : a.pose;
    cs.carry = a.carry;
    cs.time = this.time + a.seed * 7;
    cs.blink = !this.reduced && (this.time + a.seed * 5) % 3.9 < 0.13;
    cs.still = this.reduced;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(CROW_SCALE, CROW_SCALE);
    drawCrow(ctx, a.look, cs);
    ctx.restore();
    ctx.globalAlpha = outer;
  }

  private drawLookout(ctx: Ctx, i: number): void {
    const p = LOOKOUTS[i];
    const still = this.reduced;
    // A slow turn of the head: it faces one way, then the other.
    const turn = still ? i % 2 === 0 : (this.time * 0.09 + i * 0.37) % 1 < 0.5;
    const cs = this.crowState;
    cs.facing = turn ? 'east' : 'west';
    cs.pose = 'idle';
    cs.carry = 'none';
    cs.time = this.time + i * 3.1;
    cs.blink = !still && (this.time + i * 1.7) % 4.3 < 0.13;
    cs.still = still;
    contactShadow(ctx, p.x + 1, p.y + 0.8, 6.5, 2, 0.35);
    drawGlow(ctx, p.x, p.y - 9, 13, '#b9aaff', 0.12);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(LOOKOUT_SCALE, LOOKOUT_SCALE);
    drawCrow(ctx, LOOKOUT_LOOKS[i], cs);
    ctx.restore();
  }

  private drawGhost(ctx: Ctx): void {
    const bob = !this.reduced;
    ctx.save();
    ctx.translate(GHOST_ROOST.x, GHOST_ROOST.y);
    const lift = this.ghostMode === 'lift' ? Math.min(1, this.ghostT / 0.7) : 0;
    drawGhostSheet(ctx, this.time, lift, 1, bob);
    ctx.restore();
    if (this.ghostMode === 'lift' && !this.reduced) {
      drawGhostCrowSparkle(ctx, GHOST_ROOST, this.ghostT / 1.1);
    }
  }

  private drawBellPost(ctx: Ctx): void {
    if (this.sprites === null) return;
    drawRookerySprite(ctx, this.sprites.bellPost);
    let swing = 0;
    if (!this.reduced && this.bellT >= 0) {
      swing = 0.5 * Math.exp(-1.4 * this.bellT) * Math.sin(9 * this.bellT);
    }
    drawRookeryBell(ctx, swing);
  }

  private drawPole(ctx: Ctx, which: 'a' | 'b'): void {
    if (this.sprites === null) return;
    drawRookerySprite(ctx, which === 'a' ? this.sprites.poleA : this.sprites.poleB);
    if (this.status === 'idle') return;
    const g = which === 'a' ? GLASS_A : GLASS_B;
    const colour = STATUS_COLOURS[this.status];
    const pulse = this.pulse();
    drawGlow(ctx, g.x, g.y, 26, colour, 0.55 * pulse);
    const outer = ctx.globalAlpha;
    ctx.globalAlpha = outer * (0.72 + 0.26 * pulse);
    ctx.fillStyle = colour;
    ctx.fillRect(g.x - 5, g.y - 7, 10, 14);
    ctx.globalAlpha = outer;
    line(ctx, g.x - 1.7, g.y - 7, g.x - 1.7, g.y + 7, 'rgba(21,15,19,0.8)', 1);
    line(ctx, g.x + 1.7, g.y - 7, g.x + 1.7, g.y + 7, 'rgba(21,15,19,0.8)', 1);
    line(ctx, g.x - 3.8, g.y - 5, g.x - 3.8, g.y - 1, 'rgba(255,255,255,0.45)', 1);
    ctx.beginPath();
    ctx.rect(g.x - 5, g.y - 7, 10, 14);
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  private drawRoster(ctx: Ctx): void {
    if (this.sprites === null) return;
    drawRookerySprite(ctx, this.sprites.roster);
    // The candle burns only while no crew run is active.
    if (this.status === 'idle') {
      drawFlame(ctx, ROSTER_WICK.x, ROSTER_WICK.y, this.reduced ? 0 : this.time, ROSTER_CANDLE.x, 0.8);
    }
  }
}
