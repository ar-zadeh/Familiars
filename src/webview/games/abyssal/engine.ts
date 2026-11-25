/*
 * Abyssal Garden, WebGL2 port for Kiro Manor.
 * Derived from Abyssal Garden (https://github.com/Noniv/abyssal-garden),
 * Copyright (c) 2026 Maksymilian Dendura, MIT License. See THIRD_PARTY_NOTICES.md.
 *
 * engine.ts: port of source/src/main.js (renderer, camera, controls) from WebGPU to WebGL2.
 *
 * Same frame as the original: animated water texture -> scene (terrain, rocks, set pieces, sponges, coral, mantas,
 * fish, kelp, water surface, bubbles, glints, drifting particles) in HDR with 4x MSAA -> half-res light shafts and
 * their depth-aware blur -> 6-level bloom -> composite (tonemap, grade, vignette, dither). What changed:
 *  - the seabed compute pass is a fragment pass into RGBA32F bands read back through a pixel-pack buffer and a
 *    fence; storage buffers became uniforms and textures; baseInstance is emulated by re-pointing the instance
 *    attributes before each draw; MSAA colour + depth are resolved with blitFramebuffer;
 *  - the whole build yields to the browser (no frozen webview) and reports progress;
 *  - frames are capped at 30 fps and 1920x1080 pixels (like the manor), the original's adaptive resolution and
 *    draw distance logic is kept inside that cap;
 *  - drag-to-look and arrow keys replace pointer lock; Escape is never used (it closes the game);
 *  - nothing is stored in the browser: quality and the diver's pose live in AbyssalState;
 *  - the daily treasures (treasures.ts) are drawn, collected and reported here;
 *  - dispose() frees every GL object and loses the context.
 */
import type { AbyssalPose, AbyssalQuality } from '../../../shared/abyssal';
import { DiveAudio } from './audio';
import { Collider, collide } from './collide';
import {
  CELLS, CELLW, NCHUNK, NX, NY, NZ, OX, OY, OZ, VS,
  abs, atan2, clamp, cos, exp, floor, hypot, max, min, qRot, sin, sqrt, type BuiltMesh,
} from './math';
import { qualityFor, type Quality } from './quality';
import { SAMPLER_UNITS, shaderSources, type ProgramName } from './shaders';
import { treasureMeshes } from './treasureMeshes';
import {
  CLICK_RADIUS, COLLECT_RADIUS, collectTreasureSites, selectTreasures, treasurePosAt,
  type Boulder, type PlacedTreasure, type SetPiece, type TreasureSite,
} from './treasures';
import {
  ARCHES, CLEARS, HOLES, MESAS, POSES0, PURPLE, buildTerrain, flyPoints, makeWorld, meshChunk, meshCoral, meshFish, meshFluke, primBuffer,
  meshLathe, meshManta, meshShip, meshTubes, packLeaves, type CellPack,
} from './world';
import { BuildCancelled, Yielder } from './yielder';

/** Same budget as the manor (worldEngine.ts): at most 30 frames a second... */
const TARGET_FPS = 30;
const FRAME_MS = 1000 / TARGET_FPS;
/** ...drawing when within this much of the next due time, so a 60 Hz display lands on every other frame... */
const FRAME_SLACK_MS = 4;
/** ...and never more than a 1080p frame's worth of pixels; the browser scales the canvas up. */
const MAX_RENDER_PIXELS = 1920 * 1080;

const TANH = 0.6, NEAR = 0.1, EXPO = 0.62, RAYS = 0.54, NB = 6;
const PIXMIN = 5e5, DETMIN = 0.4;
/** Swim speed relative to the original (7 m/s, 26 with Shift): 0.7 = 30 % slower, a calmer pace for the manor. */
const SWIM_SCALE = 0.7;
/** Radians of turn per CSS pixel of drag, and per second of arrow key. */
const LOOK = 0.0042, TURN = 1.6, TURN_P = 1.0;

export type EnginePhase = 'loading' | 'ready' | 'error';

export interface EngineCallbacks {
  onPhase(phase: EnginePhase): void;
  onProgress(stage: string, value: number): void;
  onError(message: string): void;
  onCollect(treasure: PlacedTreasure): void;
  onMute(muted: boolean): void;
}

export interface EngineOptions extends EngineCallbacks {
  quality: AbyssalQuality;
  pose?: AbyssalPose;
  soundEnabled: boolean;
  reducedMotion: boolean;
}

/** Engines by canvas, for test harnesses (a WeakMap: no globals, nothing kept alive). */
export const engineForCanvas = new WeakMap<HTMLCanvasElement, AbyssalEngine>();

/** Every GL object one build (or one set of render targets) created, so it can all be deleted. */
class Res {
  buffers: WebGLBuffer[] = [];
  textures: WebGLTexture[] = [];
  fbos: WebGLFramebuffer[] = [];
  rbs: WebGLRenderbuffer[] = [];
  vaos: WebGLVertexArrayObject[] = [];
  programs: WebGLProgram[] = [];
  samplers: WebGLSampler[] = [];
  constructor(readonly gl: WebGL2RenderingContext) {}
  buffer(): WebGLBuffer {
    const b = this.gl.createBuffer()!;
    this.buffers.push(b);
    return b;
  }
  texture(): WebGLTexture {
    const t = this.gl.createTexture()!;
    this.textures.push(t);
    return t;
  }
  fbo(): WebGLFramebuffer {
    const f = this.gl.createFramebuffer()!;
    this.fbos.push(f);
    return f;
  }
  rb(): WebGLRenderbuffer {
    const r = this.gl.createRenderbuffer()!;
    this.rbs.push(r);
    return r;
  }
  vao(): WebGLVertexArrayObject {
    const v = this.gl.createVertexArray()!;
    this.vaos.push(v);
    return v;
  }
  dispose(): void {
    const gl = this.gl;
    for (const b of this.buffers) gl.deleteBuffer(b);
    for (const t of this.textures) gl.deleteTexture(t);
    for (const f of this.fbos) gl.deleteFramebuffer(f);
    for (const r of this.rbs) gl.deleteRenderbuffer(r);
    for (const v of this.vaos) gl.deleteVertexArray(v);
    for (const p of this.programs) gl.deleteProgram(p);
    for (const s of this.samplers) gl.deleteSampler(s);
    this.samplers = [];
    this.buffers = [];
    this.textures = [];
    this.fbos = [];
    this.rbs = [];
    this.vaos = [];
    this.programs = [];
  }
}

interface CellDraw {
  buf: WebGLBuffer;
  start: Uint32Array;
  lo: Float32Array;
  hi: Float32Array;
  n: number;
}

interface MeshRange {
  i0: number;
  count: number;
}

/** Everything a built world needs per frame. */
interface World {
  Q: Quality;
  res: Res;
  P: Record<ProgramName, WebGLProgram>;
  uTm: WebGLUniformLocation | null;
  ubo: WebGLBuffer;
  tShadow: WebGLTexture;
  /** A non-comparison view of the shadow map for vertex shaders (sampler object, unit 11). */
  sShadowV: WebGLSampler;
  tWater: WebGLTexture;
  tDetail: WebGLTexture;
  tVol: WebGLTexture;
  tMap: WebGLTexture;
  fboWater: WebGLFramebuffer;
  vaoEmpty: WebGLVertexArrayObject;
  vaoTerrain: WebGLVertexArrayObject;
  vaoMesh: WebGLVertexArrayObject;
  vaoAnim: WebGLVertexArrayObject;
  vaoLeaf: WebGLVertexArrayObject;
  vaoBub: WebGLVertexArrayObject;
  vaoSnow: WebGLVertexArrayObject;
  vaoGlow: WebGLVertexArrayObject;
  meshes: MeshRange[];
  terrain: { start: Uint32Array; lo: Float32Array; hi: Float32Array };
  ibSolids: WebGLBuffer;
  solidRanges: Array<[number, number]>;
  chunks: CellDraw[];
  props: CellDraw[];
  big: CellDraw;
  bigF: CellDraw;
  small: CellDraw;
  ibFish: WebGLBuffer;
  nFish: number;
  ibManta: WebGLBuffer;
  nManta: number;
  ibBubbles: WebGLBuffer;
  nBub: number;
  ibSnow: WebGLBuffer;
  nSnow: number;
  ibGl: WebGLBuffer;
  nGl: number;
  ibTreasure: WebGLBuffer;
  collider: Collider;
  poses: number[][];
  sites: TreasureSite[];
}

/** Render targets at the current resolution. */
interface Targets {
  res: Res;
  W: number;
  H: number;
  fboScene: WebGLFramebuffer;
  fboMS: WebGLFramebuffer | null;
  fboRes: WebGLFramebuffer;
  tRes: WebGLTexture;
  tDp: WebGLTexture;
  fboRay: WebGLFramebuffer;
  tRay: WebGLTexture;
  fboRay2: WebGLFramebuffer;
  tRay2: WebGLTexture;
  bloom: Array<{ fbo: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }>;
}

const isEditable = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
};

const SUN: number[] = (() => {
  const v = [0.27, 1, -0.24], l = hypot(v[0], v[1], v[2]);
  return v.map((c) => c / l);
})();

export class AbyssalEngine {
  private readonly gl: WebGL2RenderingContext | null;
  private readonly cb: EngineCallbacks;
  private quality: AbyssalQuality;
  private paused = false;
  private reducedMotion: boolean;
  private disposed = false;
  private lost = false;
  private phase: EnginePhase = 'loading';
  private buildToken = 0;
  private world: World | null = null;
  private tg: Targets | null = null;
  private extAniso: EXT_texture_filter_anisotropic | null = null;
  private extPar: { COMPLETION_STATUS_KHR: number } | null = null;
  private extLose: WEBGL_lose_context | null = null;
  private readonly audio: DiveAudio;
  private readonly resizeObs: ResizeObserver | null;
  private needResize = true;

  // frame loop
  private raf = 0;
  private nextFrameAt = 0;
  private lastFrameMs = 0;
  private time = 0;
  // camera: position, velocity, yaw / pitch, basis
  private readonly pos = new Float64Array(3);
  private readonly vel = new Float64Array(3);
  private yaw = 0;
  private pitch = 0;
  private fx = 0; private fy = 0; private fz = 0; private rx = 1; private rz = 0; private ux = 0; private uy = 1; private uz = 0;
  private pendingPose: AbyssalPose | undefined;
  // input
  private kf = 0; private kb = 0; private kl = 0; private kr = 0; private ku = 0; private kd = 0; private ks = 0;
  private tl = 0; private tr = 0; private tu = 0; private td = 0;
  private mdx = 0; private mdy = 0; private lkx = 0; private lky = 0; private l2x = 0; private l2y = 0;
  private drag: { id: number; x: number; y: number; moved: number } | null = null;
  // resolution
  private DW = 0;
  private DH = 0;
  private pix = MAX_RENDER_PIXELS;
  private det = 1;
  private dynN = 0; private dynT = -1500; private dynBad = 0; private dynOk = 0; private dynWait = 3;
  // uniforms
  private readonly UB = new Float32Array(60);
  private readonly UBS = new Float32Array(60);
  private readonly rowOrd = new Uint8Array(CELLS);
  // treasures
  private treasureDay = '';
  private placed: PlacedTreasure[] = [];
  private found = new Set<string>();
  private visible: PlacedTreasure[] = [];
  private readonly tData = new Float32Array(12 * 16);
  private readonly tmp3 = [0, 0, 0];
  // the draw call being emitted by drawCells
  private dcMode = 0;
  private dcBuf: WebGLBuffer | null = null;
  private dcMesh: MeshRange | null = null;
  private dcVerts = 0;

  constructor(private readonly canvas: HTMLCanvasElement, opts: EngineOptions) {
    this.cb = opts;
    this.quality = opts.quality;
    this.reducedMotion = opts.reducedMotion;
    this.pendingPose = opts.pose;
    this.audio = new DiveAudio(() => this.pos, opts.soundEnabled);
    engineForCanvas.set(canvas, this);
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false,
      preserveDrawingBuffer: false, powerPreference: 'high-performance',
    });
    this.gl = gl;
    this.resizeObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { this.needResize = true; }) : null;
    if (!gl) {
      this.fail('The Abyssal Garden needs WebGL2, which is turned off in this editor.');
      return;
    }
    if (!gl.getExtension('EXT_color_buffer_float')) {
      this.fail('The Abyssal Garden needs floating-point render targets (EXT_color_buffer_float), which this GPU does not offer.');
      return;
    }
    this.extAniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.extPar = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;
    this.extLose = gl.getExtension('WEBGL_lose_context');
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.resizeObs?.observe(canvas);
    void this.build();
  }

  // ================================================================== public API
  setQuality(q: AbyssalQuality): void {
    if (q === this.quality || this.disposed || this.lost || !this.gl) return;
    this.quality = q;
    const pose = this.getPose();
    if (pose) this.pendingPose = pose;
    void this.build();
  }

  setPaused(p: boolean): void {
    this.paused = p;
    if (p) this.releaseKeys();
    this.updateRunning();
  }

  setSoundEnabled(on: boolean): void {
    this.audio.setEnabled(on);
  }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
  }

  /** Today's treasures: the day picks the spots, `found` hides the ones already collected. */
  setTreasureDay(day: string, found: readonly string[]): void {
    const changedDay = day !== this.treasureDay;
    this.treasureDay = day;
    this.found = new Set(found);
    if (this.world && (changedDay || !this.placed.length)) this.placed = selectTreasures(day, this.world.sites);
    this.refreshTreasures();
  }

  /** The diver's pose, or null before the first world is built. */
  getPose(): AbyssalPose | null {
    if (!this.world) return null;
    const r = (v: number, k: number): number => Math.round(v * k) / k;
    return { x: r(this.pos[0], 100), y: r(this.pos[1], 100), z: r(this.pos[2], 100), yaw: r(this.yaw, 1000), pitch: r(this.pitch, 1000) };
  }

  /** Put the diver somewhere (viewpoints, harnesses). */
  setPose(p: AbyssalPose): void {
    this.pos[0] = p.x; this.pos[1] = p.y; this.pos[2] = p.z;
    this.yaw = p.yaw;
    this.pitch = clamp(p.pitch, -1.55, 1.55);
    this.vel.fill(0);
    this.lkx = this.lky = this.l2x = this.l2y = 0;
  }

  /** Today's treasures that are still out there. */
  getTreasures(): readonly PlacedTreasure[] {
    return this.visible;
  }

  getStats(): { width: number; height: number; quality: AbyssalQuality; phase: EnginePhase; running: boolean } {
    return { width: this.canvas.width, height: this.canvas.height, quality: this.quality, phase: this.phase, running: this.raf !== 0 };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.buildToken++;
    this.stopLoop();
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onPointerDown);
    c.removeEventListener('pointermove', this.onPointerMove);
    c.removeEventListener('pointerup', this.onPointerUp);
    c.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.resizeObs?.disconnect();
    this.audio.dispose();
    const gl = this.gl;
    if (gl) {
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(null);
      this.tg?.res.dispose();
      this.world?.res.dispose();
      this.extLose?.loseContext();
    }
    c.removeEventListener('webglcontextlost', this.onContextLost);
    this.tg = null;
    this.world = null;
    this.placed = [];
    this.visible = [];
    engineForCanvas.delete(c);
  }

  // ================================================================== build
  private progT = 0;
  private progress(stage: string, value: number, force = false): void {
    const now = performance.now();
    if (!force && now - this.progT < 66) return;
    this.progT = now;
    this.cb.onProgress(stage, value);
  }

  private fail(message: string): void {
    this.phase = 'error';
    this.cb.onError(message);
    this.cb.onPhase('error');
  }

  private async build(): Promise<void> {
    const gl = this.gl!;
    const token = ++this.buildToken;
    const yl = new Yielder(() => token !== this.buildToken || this.disposed || this.lost);
    const Q = qualityFor(this.quality);
    const res = new Res(gl);
    this.stopLoop();
    this.phase = 'loading';
    this.cb.onPhase('loading');
    // the original's starting resolution: Low begins near 480p, the others at the cap
    this.pix = Q.lv > 1 ? 41e4 : MAX_RENDER_PIXELS;
    this.det = 1;
    this.dynT = -1500;
    this.progress('Compiling shaders…', 0, true);
    try {
      // let the loading card paint before the first heavy slice
      await yl.frame();
      // a quality change: the old world and its render targets go now, so two never share the GPU
      this.world?.res.dispose();
      this.world = null;
      this.tg?.res.dispose();
      this.tg = null;
      const t0 = performance.now();
      const P = await this.compile(Q, res, yl);
      this.progress('Sculpting the seabed…', 0.05, true);
      const vaoEmpty = res.vao();
      let D: Float32Array | null = await this.density(P.dens, vaoEmpty, yl, (f) => this.progress('Sculpting the seabed…', 0.05 + 0.2 * f));
      this.progress('Carving canyons…', 0.25, true);
      await removeSpecks(D, yl);
      const collider = await Collider.build(D, yl);
      this.progress('Carving canyons…', 0.28, true);
      let T: Awaited<ReturnType<typeof buildTerrain>> | null = await buildTerrain(D, yl, (f) => this.progress('Carving canyons…', 0.28 + 0.06 * f));
      const poses = POSES0.map((p) => p.slice());
      this.progress('Growing kelp…', 0.34, true);
      const Wd = await makeWorld(D, T, flyPoints(), poses, Q, yl, (f) => this.progress('Growing kelp…', 0.34 + 0.4 * f));
      for (const p of poses) p[1] += Wd.gy!(p[0], p[2]);
      Wd.gy = null;
      D = null; // with gy goes the generator's working memory (the density grid alone is 84 MB)
      const terrainVB = T.vb, terrainIB = T.ib, terrainCells = { start: T.start, lo: T.lo, hi: T.hi };
      T = null;

      this.progress('Building set pieces…', 0.74, true);
      // mesh ids: 0-3 boulders, 4-6 sponges, 7-8 coral, 9 tube sponge, 10 whale fluke, 11 ship, 12 manta, 13 fish,
      // 14-20 rock chunks + pebbles, 21-22 coral LOD, 23-25 far LOD of the large rock chunks, 26-30 treasures
      const meshes: BuiltMesh[] = [meshChunk(Q, 1, 3), meshChunk(Q, 7, 3), meshChunk(Q, 13, 3), meshChunk(Q, 22, 3),
        meshLathe([[0, 0, 0.5], [0.34, 0, 0.6], [0.5, 0.2, 0.85], [0.6, 0.6, 1], [0.55, 0.95, 1], [0.47, 1.08, 1], [0.38, 1.1, 0.9], [0.3, 1.0, 0.45], [0.26, 0.6, 0.15], [0, 0.35, 0.05]], 18, 0.3, 9),
        meshLathe([[0, 0, 0.5], [0.2, 0, 0.6], [0.26, 0.5, 0.85], [0.4, 1.25, 1], [0.4, 1.42, 1], [0.33, 1.48, 0.9], [0.26, 1.38, 0.4], [0.18, 0.8, 0.12], [0, 0.5, 0.05]], 16, 0.35, 8),
        meshLathe([[0, 0, 0.5], [0.5, 0, 0.7], [0.72, 0.18, 1], [0.74, 0.38, 1], [0.62, 0.5, 0.9], [0.48, 0.42, 0.45], [0.4, 0.2, 0.15], [0, 0.14, 0.06]], 18, 0.25, 10),
        meshCoral(Q, 0), meshCoral(Q, 1), meshTubes()].map((m) => m.build());
      await yl.check();
      meshes.push(await meshFluke(yl), meshShip().build(), meshManta().build(), meshFish().build(),
        meshChunk(Q, 3).build(), meshChunk(Q, 11).build(), meshChunk(Q, 29).build(), meshChunk(Q, 5, 3).build(), meshChunk(Q, 17, 3).build(), meshChunk(Q, 41, 3).build(),
        meshChunk(Q, 9, 1).build(), meshCoral(Q, 0, 1).build(), meshCoral(Q, 1, 1).build(),
        meshChunk(Q, 5, 2, 1).build(), meshChunk(Q, 17, 2, 1).build(), meshChunk(Q, 41, 2, 1).build());
      meshes.push(...treasureMeshes());
      await yl.check();

      // treasure resting spots: from the collision field and the set-piece meshes, the same at every detail level
      const sites = collectTreasureSites({
        sd: (x, y, z) => collider.sd(x, y, z),
        poses: poses.map((p) => [p[0], p[1], p[2]]),
        boulders: boulders(Wd.solids, meshes),
        ship: piece(Wd.solids, meshes, 11),
        whale: piece(Wd.solids, meshes, 10),
        groundAt: groundOnMesh(terrainVB, terrainIB, terrainCells.start),
      });
      await yl.check();

      // ---- GPU uploads (one buffer per slice, big ones in chunks)
      gl.bindVertexArray(null);
      let nV = 0, nI = 0;
      const ranges: MeshRange[] = [];
      for (const m of meshes) { m.v0 = nV; m.i0 = nI; nV += m.nv; nI += m.ib.length; }
      const allV = new Uint8Array(nV * 16), allI = new Uint32Array(nI);
      for (const m of meshes) {
        allV.set(new Uint8Array(m.vb), m.v0! * 16);
        for (let k = 0; k < m.ib.length; k++) allI[m.i0! + k] = m.ib[k] + m.v0!; // baseVertex baked into the indices
        ranges.push({ i0: m.i0!, count: m.ib.length });
      }
      const vbMesh = await this.upload(res, gl.ARRAY_BUFFER, allV, yl);
      const ibMesh = await this.upload(res, gl.ELEMENT_ARRAY_BUFFER, allI, yl);
      const vbTerrain = await this.upload(res, gl.ARRAY_BUFFER, new Uint8Array(terrainVB), yl);
      const ibTerrain = await this.upload(res, gl.ELEMENT_ARRAY_BUFFER, terrainIB, yl);
      const terrainCount = terrainIB.length;
      const nSolid = Wd.solids.data.length / 12;
      const solidData = new Float32Array((nSolid + 1) * 12);
      solidData.set(Wd.solids.data);
      solidData.set([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0], nSolid * 12);
      const ibSolids = await this.upload(res, gl.ARRAY_BUFFER, solidData, yl);
      const cellDraw = async (c: CellPack): Promise<CellDraw> => ({ buf: await this.upload(res, gl.ARRAY_BUFFER, new Uint8Array(c.data), yl), start: c.start, lo: c.lo, hi: c.hi, n: c.n });
      const chunks: CellDraw[] = [];
      for (const c of Wd.chunks) chunks.push(await cellDraw(c));
      const props: CellDraw[] = [];
      for (const c of Wd.props) props.push(await cellDraw(c));
      this.progress('Building set pieces…', 0.8, true);
      const big = await cellDraw(packLeaves(Wd.big!));
      await yl.check();
      const bigF = await cellDraw(packLeaves(Wd.big!, 2, 1.5));
      Wd.big = null;
      await yl.check();
      const small = await cellDraw(packLeaves(Wd.small!));
      Wd.small = null;
      const ibFish = await this.upload(res, gl.ARRAY_BUFFER, Wd.fish, yl);
      const ibManta = await this.upload(res, gl.ARRAY_BUFFER, Wd.mantas, yl);
      const ibBubbles = await this.upload(res, gl.ARRAY_BUFFER, Wd.bubbles, yl);
      const ibSnow = await this.upload(res, gl.ARRAY_BUFFER, Wd.snow, yl);
      const ibGl = await this.upload(res, gl.ARRAY_BUFFER, Wd.glints, yl);
      const ibTreasure = res.buffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, ibTreasure);
      gl.bufferData(gl.ARRAY_BUFFER, this.tData.byteLength, gl.DYNAMIC_DRAW);

      // ---- textures
      const tex = (target: number, f: (t: WebGLTexture) => void): WebGLTexture => {
        const t = res.texture();
        gl.bindTexture(target, t);
        f(t);
        return t;
      };
      const params = (target: number, min: number, mag: number, wrap: number): void => {
        gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, min);
        gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, mag);
        gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap);
        gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap);
        if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wrap);
      };
      gl.activeTexture(gl.TEXTURE0 + 10); // a scratch unit for building
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      const tVol = tex(gl.TEXTURE_3D, () => {
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, NX / 2, NY / 2, NZ / 2, 0, gl.RG, gl.UNSIGNED_BYTE, Wd.volD);
        params(gl.TEXTURE_3D, gl.LINEAR, gl.LINEAR, gl.CLAMP_TO_EDGE);
      });
      const tMap = tex(gl.TEXTURE_2D, () => {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 512, 512, 0, gl.RGBA, gl.UNSIGNED_BYTE, Wd.gm);
        params(gl.TEXTURE_2D, gl.LINEAR, gl.LINEAR, gl.CLAMP_TO_EDGE);
      });
      const tShadow = tex(gl.TEXTURE_2D, () => {
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F, Q.shadow, Q.shadow);
        params(gl.TEXTURE_2D, gl.LINEAR, gl.LINEAR, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      });
      const tWater = tex(gl.TEXTURE_2D, () => {
        gl.texStorage2D(gl.TEXTURE_2D, 5, gl.RGBA16F, Q.water, Q.water);
        params(gl.TEXTURE_2D, gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR, gl.REPEAT);
      });
      const tDetail = tex(gl.TEXTURE_2D, () => {
        gl.texStorage2D(gl.TEXTURE_2D, 11, gl.RGBA8, 1024, 1024);
        params(gl.TEXTURE_2D, gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR, gl.REPEAT);
        if (this.extAniso) gl.texParameterf(gl.TEXTURE_2D, this.extAniso.TEXTURE_MAX_ANISOTROPY_EXT, Q.lv > 1 ? 1 : 8);
      });
      const sShadowV = gl.createSampler()!;
      res.samplers.push(sShadowV);
      gl.samplerParameteri(sShadowV, gl.TEXTURE_COMPARE_MODE, gl.NONE);
      gl.samplerParameteri(sShadowV, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.samplerParameteri(sShadowV, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.samplerParameteri(sShadowV, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.samplerParameteri(sShadowV, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fboWater = res.fbo();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboWater);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tWater, 0);

      // ---- vertex arrays (instance attributes are re-pointed per draw: WebGL2 has no baseInstance)
      const vaoTerrain = res.vao();
      gl.bindVertexArray(vaoTerrain);
      this.meshAttribs(vbTerrain);
      this.instAttribs(ibSolids, nSolid, [2, 3, 4], 48);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibTerrain);
      const vaoMesh = res.vao();
      gl.bindVertexArray(vaoMesh);
      this.meshAttribs(vbMesh);
      this.instAttribs(ibSolids, 0, [2, 3, 4], 48);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibMesh);
      const vaoAnim = res.vao();
      gl.bindVertexArray(vaoAnim);
      this.meshAttribs(vbMesh);
      this.instAttribs(ibFish, 0, [2, 3], 32);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibMesh);
      const vaoLeaf = res.vao();
      gl.bindVertexArray(vaoLeaf);
      this.leafAttribs(big.buf, 0);
      const vaoBub = res.vao();
      gl.bindVertexArray(vaoBub);
      this.instAttribs(ibBubbles, 0, [0, 1], 32);
      const vaoSnow = res.vao();
      gl.bindVertexArray(vaoSnow);
      this.instAttribs(ibSnow, 0, [0], 16);
      const vaoGlow = res.vao();
      gl.bindVertexArray(vaoGlow);
      this.instAttribs(ibTreasure, 0, [2, 3, 4], 48);
      gl.bindVertexArray(null);

      // ---- uniforms: sun + shadow matrix (UBS is the bake's camera: the sun itself)
      const ubo = res.buffer(), uboS = res.buffer();
      this.sunUniforms();
      gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
      gl.bufferData(gl.UNIFORM_BUFFER, this.UB, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.UNIFORM_BUFFER, uboS);
      gl.bufferData(gl.UNIFORM_BUFFER, this.UBS, gl.STATIC_DRAW);
      gl.bindBuffer(gl.UNIFORM_BUFFER, null);

      // ---- one-time bakes: detail texture, shadow map
      this.progress('Building set pieces…', 0.86, true);
      {
        const fbo = res.fbo();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tDetail, 0);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
        gl.useProgram(P.detail);
        gl.bindVertexArray(vaoEmpty);
        gl.enable(gl.SCISSOR_TEST);
        gl.viewport(0, 0, 1024, 1024);
        for (let b = 0; b < 8; b++) { // in bands, so no single draw runs long
          gl.scissor(0, b * 128, 1024, 128);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.flush();
          await yl.yield();
        }
        gl.disable(gl.SCISSOR_TEST);
        gl.bindTexture(gl.TEXTURE_2D, tDetail);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      {
        const fbo = res.fbo();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tShadow, 0);
        gl.drawBuffers([gl.NONE]);
        gl.readBuffer(gl.NONE);
        gl.viewport(0, 0, Q.shadow, Q.shadow);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LESS);
        gl.depthMask(true);
        gl.clearDepth(1);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1.5, 2);
        gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, uboS);
        gl.useProgram(P.solidSh);
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.FRONT);
        gl.bindVertexArray(vaoTerrain);
        gl.drawElementsInstanced(gl.TRIANGLES, terrainCount, gl.UNSIGNED_INT, 0, 1);
        gl.disable(gl.CULL_FACE);
        gl.bindVertexArray(vaoMesh);
        for (let i = 0; i < 12; i++) {
          const g = Wd.solids.ranges[i];
          if (g[1]) this.drawMesh(ibSolids, ranges[i], g[0], g[1], 48);
        }
        gl.flush();
        await yl.yield();
        // small rocks, sponges and corals (~35M triangles) only on High
        if (!Q.lv) {
          for (let i = 0; i < NCHUNK; i++) {
            this.drawMesh(chunks[i].buf, ranges[14 + i], 0, chunks[i].n, 48);
            gl.flush();
            await yl.yield();
          }
          for (let i = 0; i < 6; i++) if (props[i].n) this.drawMesh(props[i].buf, ranges[4 + i], 0, props[i].n, 48);
          gl.flush();
          await yl.yield();
        }
        gl.useProgram(P.leafSh);
        gl.bindVertexArray(vaoLeaf);
        this.leafAttribs(big.buf, 0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 6, big.n);
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.bindVertexArray(null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.flush();
      }
      gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);

      const world: World = {
        Q, res, P, uTm: gl.getUniformLocation(P.water, 'tm'), ubo, tShadow, sShadowV, tWater, tDetail, tVol, tMap, fboWater,
        vaoEmpty, vaoTerrain, vaoMesh, vaoAnim, vaoLeaf, vaoBub, vaoSnow, vaoGlow,
        meshes: ranges, terrain: terrainCells, ibSolids, solidRanges: Wd.solids.ranges, chunks, props, big, bigF, small,
        ibFish, nFish: Wd.fish.length / 8, ibManta, nManta: Wd.mantas.length / 8, ibBubbles, nBub: Wd.bubbles.length / 8,
        ibSnow, nSnow: Wd.snow.length / 4, ibGl, nGl: Wd.glints.length / 8, ibTreasure,
        collider, poses, sites,
      };
      await yl.yield();

      // ---- the diver: where the last dive ended, or the original's start view
      this.world = world;
      this.placeDiver();
      if (this.treasureDay) this.placed = selectTreasures(this.treasureDay, sites);
      this.refreshTreasures();
      this.progress('Letting the light in…', 0.94, true);
      // draw a couple of frames behind the loading card (pipelines compile on first use)
      this.needResize = true;
      for (let i = 0; i < 2; i++) {
        this.time += 1 / TARGET_FPS;
        this.updateCamera(0);
        this.render();
        await yl.frame();
      }
      const err = gl.getError();
      if (err !== gl.NO_ERROR && err !== gl.CONTEXT_LOST_WEBGL) console.warn(`Abyssal Garden: WebGL error 0x${err.toString(16)} after the build`);
      this.progress('Letting the light in…', 1, true);
      this.buildMs = performance.now() - t0;
      this.phase = 'ready';
      this.cb.onPhase('ready');
      this.updateRunning();
    } catch (e) {
      if (this.world && this.world.res === res) {
        this.world = null;
        this.tg?.res.dispose();
        this.tg = null;
      }
      res.dispose();
      if (e instanceof BuildCancelled || this.disposed) return;
      console.error('Abyssal Garden build failed', e);
      this.fail(this.lost ? 'The graphics device was lost. Close the game and open it again to dive.' : `The abyss could not be built: ${(e as Error).message}`);
    }
  }

  /** Milliseconds the last world build took (for the harness). */
  buildMs = 0;

  private async compile(Q: Quality, res: Res, yl: Yielder): Promise<Record<ProgramName, WebGLProgram>> {
    const gl = this.gl!;
    const src = shaderSources(Q);
    const names = Object.keys(src) as ProgramName[];
    const made: Array<{ name: ProgramName; p: WebGLProgram; vs: WebGLShader; fs: WebGLShader }> = [];
    for (const name of names) {
      // a few programs per frame: the GPU process translates each one, and all at once stalls its frames
      if (made.length && made.length % 4 === 0) await yl.frame();
      const vs = gl.createShader(gl.VERTEX_SHADER)!, fs = gl.createShader(gl.FRAGMENT_SHADER)!;
      gl.shaderSource(vs, src[name].vs);
      gl.shaderSource(fs, src[name].fs);
      gl.compileShader(vs);
      gl.compileShader(fs);
      const p = gl.createProgram()!;
      gl.attachShader(p, vs);
      gl.attachShader(p, fs);
      gl.linkProgram(p);
      res.programs.push(p);
      made.push({ name, p, vs, fs });
    }
    // with KHR_parallel_shader_compile the driver links in the background; poll between frames
    const ext = this.extPar;
    if (ext) {
      for (let i = 0; ; i++) {
        let done = 0;
        for (const m of made) if (gl.getProgramParameter(m.p, ext.COMPLETION_STATUS_KHR)) done++;
        this.progress('Compiling shaders…', 0.05 * (done / made.length));
        if (done === made.length || gl.isContextLost()) break;
        await yl.frame();
      }
    }
    const out = {} as Record<ProgramName, WebGLProgram>;
    for (const m of made) {
      if (!gl.getProgramParameter(m.p, gl.LINK_STATUS) && !gl.isContextLost()) {
        const log = [gl.getShaderInfoLog(m.vs), gl.getShaderInfoLog(m.fs), gl.getProgramInfoLog(m.p)].filter(Boolean).join('\n');
        throw new Error(`shader "${m.name}" did not compile:\n${log}`);
      }
      gl.detachShader(m.p, m.vs);
      gl.detachShader(m.p, m.fs);
      gl.deleteShader(m.vs);
      gl.deleteShader(m.fs);
      const bi = gl.getUniformBlockIndex(m.p, 'G');
      if (bi !== gl.INVALID_INDEX) gl.uniformBlockBinding(m.p, bi, 0);
      gl.useProgram(m.p);
      for (const [n, unit] of Object.entries(SAMPLER_UNITS)) {
        const loc = gl.getUniformLocation(m.p, n);
        if (loc) gl.uniform1i(loc, unit);
      }
      out[m.name] = m.p;
    }
    gl.useProgram(null);
    return out;
  }

  /** The seabed: 512x80x512 densities evaluated on the GPU in bands of 32 z-slices, read back without stalling. */
  private async density(prog: WebGLProgram, vao: WebGLVertexArrayObject, yl: Yielder, onProgress: (f: number) => void): Promise<Float32Array> {
    const gl = this.gl!;
    const BAND = 32, W = NX / 4, H = NY * BAND;
    const tmp = new Res(gl);
    try {
      const t = tmp.texture();
      gl.activeTexture(gl.TEXTURE0 + 10);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, W, H);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const fbo = tmp.fbo();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.useProgram(prog);
      gl.uniform4fv(gl.getUniformLocation(prog, 'P'), primBuffer());
      gl.uniform4i(gl.getUniformLocation(prog, 'uC'), MESAS.length, ARCHES.length, HOLES.length, CLEARS.length);
      gl.uniform4f(gl.getUniformLocation(prog, 'uO'), OX, OY, OZ, VS);
      const uN = gl.getUniformLocation(prog, 'uN');
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.SCISSOR_TEST);
      gl.bindVertexArray(vao);
      gl.viewport(0, 0, W, H);
      const D = new Float32Array(NX * NY * NZ);
      for (let z0 = 0; z0 < NZ; z0 += BAND) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.useProgram(prog);
        gl.uniform4i(uN, NX, NY, NZ, z0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const pbo = gl.createBuffer()!;
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
        gl.bufferData(gl.PIXEL_PACK_BUFFER, W * H * 16, gl.STREAM_READ);
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, 0);
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        if (sync) {
          // the fence's status only updates between tasks
          do await yl.yield();
          while (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED && !gl.isContextLost());
          gl.deleteSync(sync);
        }
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, D, z0 * NX * NY, NX * NY * BAND);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.deleteBuffer(pbo);
        onProgress((z0 + BAND) / NZ);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindVertexArray(null);
      return D;
    } finally {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      tmp.dispose();
    }
  }

  private async upload(res: Res, target: number, data: ArrayBufferView, yl: Yielder): Promise<WebGLBuffer> {
    const gl = this.gl!;
    const b = res.buffer();
    gl.bindBuffer(target, b);
    const bytes = data.byteLength, CHUNK = 8 << 20;
    if (!bytes) {
      gl.bufferData(target, 16, gl.STATIC_DRAW);
    } else if (bytes <= CHUNK) {
      gl.bufferData(target, data, gl.STATIC_DRAW);
    } else {
      gl.bufferData(target, bytes, gl.STATIC_DRAW);
      for (let off = 0; off < bytes; off += CHUNK) {
        gl.bindBuffer(target, b);
        gl.bufferSubData(target, off, new Uint8Array(data.buffer, data.byteOffset + off, min(CHUNK, bytes - off)));
        if (yl.due()) await yl.yield();
      }
    }
    if (yl.due()) await yl.yield();
    return b;
  }

  // ---------------------------------------------------------------- vertex attribute helpers
  private meshAttribs(vb: WebGLBuffer): void {
    const gl = this.gl!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.vertexAttribDivisor(0, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.BYTE, true, 16, 12);
    gl.vertexAttribDivisor(1, 0);
  }

  /** Point instance attributes (vec4 floats at consecutive offsets) at instance `first` of `buf`. */
  private instAttribs(buf: WebGLBuffer, first: number, locs: number[], stride: number): void {
    const gl = this.gl!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    for (let i = 0; i < locs.length; i++) {
      gl.enableVertexAttribArray(locs[i]);
      gl.vertexAttribPointer(locs[i], 4, gl.FLOAT, false, stride, first * stride + i * 16);
      gl.vertexAttribDivisor(locs[i], 1);
    }
  }

  private leafAttribs(buf: WebGLBuffer, first: number): void {
    const gl = this.gl!;
    const o = first * 36;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 36, o);
    gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 36, o + 16);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 36, o + 32);
    gl.vertexAttribDivisor(2, 1);
  }

  /** drawIndexed(mesh, count, firstInstance) on the mesh VAO with 3 vec4 instance attributes. */
  private drawMesh(buf: WebGLBuffer, mesh: MeshRange, first: number, n: number, stride: number): void {
    const gl = this.gl!;
    this.instAttribs(buf, first, [2, 3, 4], stride);
    gl.drawElementsInstanced(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, mesh.i0 * 4, n);
  }

  // ---------------------------------------------------------------- sun + shadow matrix
  private sunUniforms(): void {
    const UB = this.UB, UBS = this.UBS, L = SUN;
    const lr = [L[1], -L[0], 0], ll = hypot(lr[0], lr[1]);
    lr[0] /= ll;
    lr[1] /= ll;
    const lu = [L[1] * lr[2] - L[2] * lr[1], L[2] * lr[0] - L[0] * lr[2], L[0] * lr[1] - L[1] * lr[0]];
    const R = 225, d0 = -175, d1 = 125, m = new Float32Array(16);
    m[0] = lr[0] / R; m[4] = lr[1] / R; m[8] = lr[2] / R; m[12] = 0;
    m[1] = lu[0] / R; m[5] = lu[1] / R; m[9] = lu[2] / R; m[13] = 0;
    m[2] = -L[0] / (d1 - d0); m[6] = -L[1] / (d1 - d0); m[10] = -L[2] / (d1 - d0); m[14] = d1 / (d1 - d0);
    m[3] = 0; m[7] = 0; m[11] = 0; m[15] = 1;
    UBS.fill(0);
    for (let i = 0; i < 16; i++) { UBS[i] = m[i]; UBS[16 + i] = m[i]; UB[16 + i] = m[i]; }
    // the bake renders with WebGL's clip z in [-1, 1]: z' = 2z - 1 (lookups keep the [0, 1] depth)
    UBS[2] = 2 * m[2]; UBS[6] = 2 * m[6]; UBS[10] = 2 * m[10]; UBS[14] = 2 * m[14] - 1;
    for (let i = 0; i < 3; i++) UB[48 + i] = UBS[48 + i] = SUN[i];
    UBS[32] = 0; UBS[33] = -20; UBS[34] = 0; UBS[35] = 0; UBS[58] = 1;
  }

  // ---------------------------------------------------------------- render targets (rebuilt on resize)
  private resizeTargets(): void {
    const gl = this.gl!, c = this.canvas, w0 = this.world;
    if (!w0) return;
    this.needResize = false;
    const cssW = max(1, c.clientWidth), cssH = max(1, c.clientHeight);
    // device pixels (max 2), lowered so the frame never exceeds 1080p's worth of pixels
    const dpr = min(window.devicePixelRatio || 1, 2, sqrt(MAX_RENDER_PIXELS / (cssW * cssH)));
    this.DW = max(2, floor(cssW * dpr));
    this.DH = max(2, floor(cssH * dpr));
    const top = min(MAX_RENDER_PIXELS, this.DW * this.DH);
    if (this.pix > top) this.pix = top;
    const s = min(1, sqrt(this.pix / (this.DW * this.DH)));
    const W = max(2, floor(this.DW * s) & ~1), H = max(2, floor(this.DH * s) & ~1);
    if (this.tg && this.tg.W === W && this.tg.H === H) return;
    this.dynN = 0;
    this.dynT = -300; // let the new size settle before measuring again
    this.tg?.res.dispose();
    const res = new Res(gl), AA = w0.Q.aa;
    c.width = W;
    c.height = H;
    gl.activeTexture(gl.TEXTURE0 + 10);
    const tex2 = (w: number, h: number, fmt: number, filter: number): WebGLTexture => {
      const t = res.texture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    const fboOf = (color: WebGLTexture, depth?: WebGLTexture): WebGLFramebuffer => {
      const f = res.fbo();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
      if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
      return f;
    };
    const tRes = tex2(W, H, gl.RGBA16F, gl.LINEAR);
    const tDp = tex2(W, H, gl.DEPTH_COMPONENT24, gl.NEAREST);
    const fboRes = fboOf(tRes, tDp);
    let fboMS: WebGLFramebuffer | null = null;
    if (AA > 1) {
      const samples = min(AA, gl.getParameter(gl.MAX_SAMPLES) as number);
      const rc = res.rb(), rd = res.rb();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rc);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, W, H);
      gl.bindRenderbuffer(gl.RENDERBUFFER, rd);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, W, H);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      fboMS = res.fbo();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboMS);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rc);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rd);
    }
    const tRay = tex2(W / 2, H / 2, gl.RGBA16F, gl.NEAREST), tRay2 = tex2(W / 2, H / 2, gl.RGBA16F, gl.NEAREST);
    const fboRay = fboOf(tRay), fboRay2 = fboOf(tRay2);
    const bloom: Targets['bloom'] = [];
    for (let i = 0; i < NB; i++) {
      const w = max(1, W >> (i + 1)), h = max(1, H >> (i + 1));
      const t = tex2(w, h, gl.RGBA16F, gl.LINEAR);
      bloom.push({ fbo: fboOf(t), tex: t, w, h });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.tg = { res, W, H, fboScene: fboMS ?? fboRes, fboMS, fboRes, tRes, tDp, fboRay, tRay, fboRay2, tRay2, bloom };
    this.UB[52] = W; this.UB[53] = H; this.UB[54] = 1 / W; this.UB[55] = 1 / H;
  }

  // ---------------------------------------------------------------- the diver
  private lookAt(x: number, y: number, z: number, tx: number, ty: number, tz: number): void {
    const dx = tx - x, dy = ty - y, dz = tz - z;
    this.setPose({ x, y, z, yaw: atan2(dx, -dz), pitch: atan2(dy, sqrt(dx * dx + dz * dz)) });
  }

  private placeDiver(): void {
    const w = this.world!;
    const p = this.pendingPose;
    this.pendingPose = undefined;
    const ok = p && [p.x, p.y, p.z, p.yaw, p.pitch].every((v) => Number.isFinite(v)) && hypot(p.x, p.z) <= 150 && p.y >= -52 && p.y <= -1.2 && w.collider.sd(p.x, p.y, p.z) < 0.25;
    if (ok && p) this.setPose(p);
    else {
      const s = w.poses[0];
      this.lookAt(s[0], s[1], s[2], s[3], s[4], s[5]);
    }
  }

  private jumpTo(i: number): void {
    const w = this.world;
    if (!w || !w.poses[i]) return;
    const s = w.poses[i];
    this.lookAt(s[0], s[1], s[2], s[3], s[4], s[5]);
  }

  // ---------------------------------------------------------------- treasures
  private refreshTreasures(): void {
    this.visible = this.placed.filter((t) => !this.found.has(t.id));
    const w = this.world, gl = this.gl;
    if (!w || !gl) return;
    const d = this.tData;
    d.fill(0);
    this.visible.forEach((t, i) => {
      const o = i * 12;
      d[o] = t.x; d[o + 1] = t.y; d[o + 2] = t.z; d[o + 3] = 1.15;
      d[o + 4] = t.tilt[0]; d[o + 5] = t.tilt[1]; d[o + 6] = t.tilt[2]; d[o + 7] = t.tilt[3];
      d[o + 8] = t.kindIndex; d[o + 9] = t.seed; d[o + 10] = t.bob; d[o + 11] = t.bobSeed;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, w.ibTreasure);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d);
  }

  private collect(t: PlacedTreasure): void {
    if (this.found.has(t.id)) return;
    this.found.add(t.id);
    this.refreshTreasures();
    this.audio.chime();
    this.cb.onCollect(t);
  }

  private checkTreasures(): void {
    const p = this.pos, q = this.tmp3, motion = this.reducedMotion ? 0 : 1;
    for (let i = 0; i < this.visible.length; i++) {
      const t = this.visible[i];
      treasurePosAt(t, this.time, motion, q);
      const dx = q[0] - p[0], dy = q[1] + 0.1 - p[1], dz = q[2] - p[2];
      if (dx * dx + dy * dy + dz * dz < COLLECT_RADIUS * COLLECT_RADIUS) {
        this.collect(t);
        return;
      }
    }
  }

  /** A click (not a drag) on a treasure within CLICK_RADIUS collects it. */
  private clickPick(clientX: number, clientY: number): void {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = ((clientX - r.left) / r.width) * 2 - 1, ny = 1 - ((clientY - r.top) / r.height) * 2;
    const asp = r.width / r.height;
    let dx = this.fx + this.rx * nx * TANH * asp + this.ux * ny * TANH;
    let dy = this.fy + this.uy * ny * TANH;
    let dz = this.fz + this.rz * nx * TANH * asp + this.uz * ny * TANH;
    const l = hypot(dx, dy, dz);
    dx /= l; dy /= l; dz /= l;
    const q = this.tmp3, motion = this.reducedMotion ? 0 : 1;
    let best: PlacedTreasure | null = null, bestT = Infinity;
    for (const t of this.visible) {
      treasurePosAt(t, this.time, motion, q);
      const vx = q[0] - this.pos[0], vy = q[1] + 0.1 - this.pos[1], vz = q[2] - this.pos[2];
      const along = vx * dx + vy * dy + vz * dz, d2 = vx * vx + vy * vy + vz * vz;
      if (along <= 0 || d2 > CLICK_RADIUS * CLICK_RADIUS) continue;
      if (d2 - along * along < 0.5 * 0.5 && along < bestT) { best = t; bestT = along; }
    }
    if (best) this.collect(best);
  }

  // ---------------------------------------------------------------- frame loop
  private updateRunning(): void {
    const want = this.phase === 'ready' && !this.paused && !this.disposed && !this.lost && !document.hidden;
    if (want && !this.raf) {
      this.lastFrameMs = 0;
      this.nextFrameAt = 0;
      this.raf = requestAnimationFrame(this.tick);
      this.audio.setRunning(true);
    } else if (!want && this.raf) {
      this.stopLoop();
    }
  }

  private stopLoop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.releaseKeys();
    this.audio.setRunning(false);
  }

  private readonly tick = (now: number): void => {
    this.raf = requestAnimationFrame(this.tick);
    // cap at TARGET_FPS: skip display frames until the next one is due
    if (this.nextFrameAt && now < this.nextFrameAt - FRAME_SLACK_MS) return;
    // keep a steady cadence; if we fell more than a frame behind (long task), restart it
    this.nextFrameAt = this.nextFrameAt && now - this.nextFrameAt < FRAME_MS ? this.nextFrameAt + FRAME_MS : now + FRAME_MS;
    const dtr = this.lastFrameMs ? now - this.lastFrameMs : FRAME_MS;
    this.lastFrameMs = now;
    this.frame(dtr);
  };

  private frame(dtr: number): void {
    // dynamic resolution, as in the original but for 30 fps: every second scale the load by k
    if (dtr < 1e3 && (this.dynT += dtr) > 0 && (this.dynN++, this.dynT > 1000)) {
      const a = this.dynT / this.dynN;
      let k = 1;
      // slow for two periods in a row means fewer pixels, and twice as long before trying to go back up
      if (a > FRAME_MS * 1.08) {
        this.dynOk = 0;
        if (++this.dynBad > 1) { k = (FRAME_MS * 0.96) / a; this.dynBad = 0; this.dynWait = min(this.dynWait * 2, 60); }
      } else {
        // on time: there is no telling if there is room, so try a little more now and then (up to the cap)
        this.dynBad = 0;
        if (++this.dynOk > this.dynWait) { k = 1.17; this.dynOk = 0; }
      }
      k = clamp(k, 0.5, 1.7);
      const top = min(MAX_RENDER_PIXELS, this.DW * this.DH), mid = max(top / 2, PIXMIN), was = this.pix + this.det;
      // too slow: pixels down to `mid` first, then draw distance, then the remaining pixels; faster goes back the same way
      if (k < 1 ? this.pix > mid || this.det <= DETMIN : this.pix < mid || this.det >= 1) {
        const end = k < 1 ? (this.det > DETMIN ? mid : PIXMIN) : this.det < 1 ? mid : top;
        this.pix *= k;
        if (k < 1 ? this.pix < end : this.pix > end) this.pix = end;
      } else {
        this.det = clamp(this.det * sqrt(k), DETMIN, 1);
      }
      this.dynN = this.dynT = 0;
      if (was !== this.pix + this.det) this.needResize = true;
    }
    const dt = min(dtr / 1000, 0.1);
    this.time += dt * (this.reducedMotion ? 0.5 : 1);
    this.updateCamera(dt);
    this.checkTreasures();
    this.render();
  }

  private updateCamera(dt: number): void {
    const w = this.world!;
    // look: drag and arrow keys through two cascaded low-pass stages (straight through with reduced motion)
    const kq = this.reducedMotion ? 1 : 1 - exp(-dt * 30);
    this.lkx += this.mdx * LOOK + (this.tr - this.tl) * TURN * dt;
    this.lky += this.mdy * LOOK + (this.td - this.tu) * TURN_P * dt;
    this.mdx = 0;
    this.mdy = 0;
    const ax = this.lkx * kq, ay = this.lky * kq;
    this.lkx -= ax; this.lky -= ay; this.l2x += ax; this.l2y += ay;
    const dyw = this.l2x * kq, dpt = this.l2y * kq;
    this.l2x -= dyw; this.l2y -= dpt;
    const yaw = this.yaw + dyw, pitch = clamp(this.pitch - dpt, -1.55, 1.55);
    // swim
    const sp = (this.ks ? 26 : 7) * SWIM_SCALE, k = 1 - exp(-dt * 4.5), mf = this.kf - this.kb, mr = this.kr - this.kl, mu = this.ku - this.kd;
    const cp = cos(pitch), sy = sin(yaw), cw = cos(yaw), v = this.vel, p = this.pos;
    const vx = v[0] + ((sy * cp * mf + cw * mr) * sp - v[0]) * k;
    const vy = v[1] + ((sin(pitch) * mf + mu) * sp - v[1]) * k;
    const vz = v[2] + ((-cw * cp * mf + sy * mr) * sp - v[2]) * k;
    let x = p[0] + vx * dt, y = p[1] + vy * dt, z = p[2] + vz * dt;
    const rad = sqrt(x * x + z * z);
    if (rad > 150) { x *= 150 / rad; z *= 150 / rad; }
    y = clamp(y, -52, -1.2);
    this.yaw = yaw;
    this.pitch = pitch;
    v[0] = vx; v[1] = vy; v[2] = vz;
    collide(w.collider, p, v, x - p[0], y - p[1], z - p[2]);
  }

  // ---------------------------------------------------------------- render
  /** Draws the cells of a cell-sorted buffer in view and within [minD, maxD) as merged runs, nearest rows first. */
  private drawCells(start: Uint32Array, lo: Float32Array, hi: Float32Array, mar: number, mode: number, minD: number, maxD: number): void {
    const cx = this.pos[0], cy = this.pos[1], cz = this.pos[2], fx = this.fx, fy = this.fy, fz = this.fz, rx = this.rx, rz = this.rz, ux = this.ux, uy = this.uy, uz = this.uz;
    const tg = this.tg!;
    const ds = mode === 0 ? 1 : this.det * this.det;
    const tx = (TANH * tg.W) / tg.H, hw = CELLW * 0.5, ex = hw + mar, min2 = minD * minD * ds, max2 = maxD * maxD * ds;
    for (let k = 0; k < CELLS; k++) {
      const rw = this.rowOrd[k], row = rw * CELLS, pz = OZ + (rw + 0.5) * CELLW - cz, hz = max(abs(pz) - hw, 0);
      let run = -1;
      for (let x = 0; x <= CELLS; x++) {
        const c = row + x;
        let v = false;
        if (x < CELLS) {
          const l = lo[c], h = hi[c];
          if (l <= h) {
            const px = OX + (x + 0.5) * CELLW - cx, py = (l + h) * 0.5 - cy, ey = (h - l) * 0.5 + mar, hx = max(abs(px) - hw, 0), h2 = hx * hx + hz * hz;
            if (h2 < max2 && h2 >= min2) {
              const lim = px * fx + py * fy + pz * fz + ex * abs(fx) + ey * abs(fy) + ex * abs(fz);
              if (lim >= 0 && abs(px * rx + pz * rz) - ex * (abs(rx) + abs(rz)) <= lim * tx) v = abs(px * ux + py * uy + pz * uz) - ex * (abs(ux) + abs(uz)) - ey * abs(uy) <= lim * TANH;
            }
          }
        }
        if (v) {
          if (run < 0) run = c;
        } else if (run >= 0) {
          const a = start[run], n = start[c] - a;
          if (n > 0) this.emit(a, n);
          run = -1;
        }
      }
    }
  }

  private emit(a: number, n: number): void {
    const gl = this.gl!;
    if (this.dcMode === 0) gl.drawElementsInstanced(gl.TRIANGLES, n * 6, gl.UNSIGNED_INT, a * 24, 1);
    else if (this.dcMode === 1) this.drawMesh(this.dcBuf!, this.dcMesh!, a, n, 48);
    else {
      this.leafAttribs(this.dcBuf!, a);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, this.dcVerts, n);
    }
  }

  private cellsMesh(c: CellDraw, mesh: MeshRange, mar: number, minD: number, maxD: number): void {
    this.dcMode = 1;
    this.dcBuf = c.buf;
    this.dcMesh = mesh;
    this.drawCells(c.start, c.lo, c.hi, mar, 1, minD, maxD);
  }

  private cellsLeaf(c: CellDraw, verts: number, minD: number, maxD: number, mar: number): void {
    this.dcMode = 2;
    this.dcBuf = c.buf;
    this.dcVerts = verts;
    this.drawCells(c.start, c.lo, c.hi, mar, 2, minD, maxD);
  }

  private render(): void {
    const gl = this.gl!, w = this.world!;
    if (this.needResize || !this.tg) this.resizeTargets();
    const tg = this.tg!, W = tg.W, H = tg.H, m = this.UB;
    // camera basis (right vector is horizontal)
    const cx = this.pos[0], cy = this.pos[1], cz = this.pos[2], pitch = this.pitch, yaw = this.yaw;
    const cp = cos(pitch), fy = sin(pitch), rx = cos(yaw), rz = sin(yaw), fx = cp * rz, fz = -cp * rx;
    const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
    this.fx = fx; this.fy = fy; this.fz = fz; this.rx = rx; this.rz = rz; this.ux = ux; this.uy = uy; this.uz = uz;
    const asp = W / H, sx = 1 / (TANH * asp), sy = 1 / TANH, fw = -(fx * cx + fy * cy + fz * cz);
    m[0] = rx * sx; m[4] = 0; m[8] = rz * sx; m[12] = -(rx * cx + rz * cz) * sx;
    m[1] = ux * sy; m[5] = uy * sy; m[9] = uz * sy; m[13] = -(ux * cx + uy * cy + uz * cz) * sy;
    // infinite far plane with WebGL's clip z: z_ndc = 1 - 2 NEAR / view z
    m[2] = fx; m[6] = fy; m[10] = fz; m[14] = fw - 2 * NEAR;
    m[3] = fx; m[7] = fy; m[11] = fz; m[15] = fw;
    m[32] = cx; m[33] = cy; m[34] = cz; m[35] = this.time;
    m[36] = rx; m[37] = 0; m[38] = rz; m[39] = TANH * asp;
    m[40] = ux; m[41] = uy; m[42] = uz; m[43] = TANH;
    m[44] = fx; m[45] = fy; m[46] = fz; m[47] = NEAR;
    const zx = cx - PURPLE[0], zz = cz - PURPLE[1];
    let zt = (44 - sqrt(zx * zx + zz * zz)) / 18;
    zt = zt < 0 ? 0 : zt > 1 ? 1 : zt;
    m[51] = zt * zt * (3 - 2 * zt);
    let ek = (-cy - 8) / 26;
    ek = ek < 0 ? 0 : ek > 1 ? 1 : ek;
    m[56] = EXPO * (0.6 + 0.4 * ek); m[57] = RAYS; m[58] = this.det; m[59] = this.reducedMotion ? 0 : 1;
    gl.bindBuffer(gl.UNIFORM_BUFFER, w.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, m);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, w.ubo);
    {
      let cr = floor((cz - OZ) / CELLW) | 0;
      cr = cr < 0 ? 0 : cr > CELLS - 1 ? CELLS - 1 : cr;
      let n = 0;
      this.rowOrd[n++] = cr;
      for (let d = 1; d < CELLS; d++) {
        if (cr - d >= 0) this.rowOrd[n++] = cr - d;
        if (cr + d < CELLS) this.rowOrd[n++] = cr + d;
      }
    }
    const P = w.P;
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    // animated water texture + mips
    gl.bindFramebuffer(gl.FRAMEBUFFER, w.fboWater);
    gl.viewport(0, 0, w.Q.water, w.Q.water);
    gl.useProgram(P.water);
    gl.uniform4f(w.uTm, this.time, 0, 0, 0);
    gl.bindVertexArray(w.vaoEmpty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, w.tWater);
    gl.generateMipmap(gl.TEXTURE_2D);
    // scene textures
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, w.tShadow);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, w.tDetail);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_3D, w.tVol);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, w.tMap);
    gl.activeTexture(gl.TEXTURE11);
    gl.bindTexture(gl.TEXTURE_2D, w.tShadow);
    gl.bindSampler(11, w.sShadowV);

    // ---- scene
    gl.bindFramebuffer(gl.FRAMEBUFFER, tg.fboScene);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 1);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(P.solid);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.bindVertexArray(w.vaoTerrain);
    this.dcMode = 0;
    this.drawCells(w.terrain.start, w.terrain.lo, w.terrain.hi, 1.5, 0, 0, 240);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(w.vaoMesh);
    for (let i = 0; i < 12; i++) {
      const g = w.solidRanges[i];
      if (g[1]) this.drawMesh(w.ibSolids, w.meshes[i], g[0], g[1], 48);
    }
    for (let i = 0; i < NCHUNK; i++) {
      const c = w.chunks[i], big = i > 2 && i < 6;
      this.cellsMesh(c, w.meshes[14 + i], 3, 0, i > 5 ? 30 : big ? 40 : 96);
      if (big) this.cellsMesh(c, w.meshes[20 + i], 3, 40, 150);
    }
    for (let i = 0; i < 6; i++) {
      const lod = i === 3 || i === 4, c = w.props[i];
      this.cellsMesh(c, w.meshes[4 + i], 3, 0, lod ? 6 : 110);
      if (lod) this.cellsMesh(c, w.meshes[18 + i], 3, 6, 110);
    }
    // treasures (opaque)
    if (this.visible.length) {
      gl.useProgram(P.treasure);
      for (let i = 0; i < this.visible.length; i++) this.drawMesh(w.ibTreasure, w.meshes[26 + this.visible[i].kindIndex], i, 1, 48);
    }
    gl.bindVertexArray(w.vaoAnim);
    gl.useProgram(P.manta);
    this.instAttribs(w.ibManta, 0, [2, 3], 32);
    gl.drawElementsInstanced(gl.TRIANGLES, w.meshes[12].count, gl.UNSIGNED_INT, w.meshes[12].i0 * 4, w.nManta);
    gl.useProgram(P.fish);
    this.instAttribs(w.ibFish, 0, [2, 3], 32);
    gl.drawElementsInstanced(gl.TRIANGLES, w.meshes[13].count, gl.UNSIGNED_INT, w.meshes[13].i0 * 4, w.nFish);
    // kelp and plants: 9-row blades up close, 5 rows mid-range, a decimated set far away
    gl.bindVertexArray(w.vaoLeaf);
    gl.useProgram(P.leaf9);
    this.cellsLeaf(w.big, 18, 0, 24, 5);
    gl.useProgram(P.leaf5);
    this.cellsLeaf(w.big, 10, 24, 58, 5);
    gl.useProgram(P.leaf3);
    this.cellsLeaf(w.bigF, 6, 58, 150, 5);
    gl.useProgram(P.leafS);
    this.cellsLeaf(w.small, 6, 0, 70, 1.5);
    gl.bindVertexArray(w.vaoEmpty);
    gl.useProgram(P.surf);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.useProgram(P.back);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // blended: bubbles (premultiplied alpha), glints, particles and treasure glow (additive)
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(w.vaoBub);
    gl.useProgram(P.bub);
    this.instAttribs(w.ibBubbles, 0, [0, 1], 32);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, w.nBub);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(P.glint);
    this.instAttribs(w.ibGl, 0, [0, 1], 32);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, w.nGl);
    gl.bindVertexArray(w.vaoSnow);
    gl.useProgram(P.snow);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, w.nSnow);
    if (this.visible.length) {
      gl.bindVertexArray(w.vaoGlow);
      gl.useProgram(P.treasureGlow);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.visible.length);
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(w.vaoEmpty);
    // resolve the MSAA colour and depth
    if (tg.fboMS) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, tg.fboMS);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, tg.fboRes);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    }
    // light shafts
    gl.activeTexture(gl.TEXTURE8);
    gl.bindTexture(gl.TEXTURE_2D, tg.tDp);
    gl.bindFramebuffer(gl.FRAMEBUFFER, tg.fboRay);
    gl.viewport(0, 0, W / 2, H / 2);
    gl.useProgram(P.rays);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, tg.tRay);
    gl.bindFramebuffer(gl.FRAMEBUFFER, tg.fboRay2);
    gl.useProgram(P.rblur);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // bloom: down res -> b0 -> ... -> b5 ; up b5 -> b4 (additive) ... -> b0
    gl.activeTexture(gl.TEXTURE9);
    for (let i = 0; i < NB; i++) {
      const b = tg.bloom[i];
      gl.bindTexture(gl.TEXTURE_2D, i ? tg.bloom[i - 1].tex : tg.tRes);
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
      gl.viewport(0, 0, b.w, b.h);
      gl.useProgram(i === 0 ? P.down0 : P.down);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(P.up);
    for (let i = NB - 1; i > 0; i--) {
      const b = tg.bloom[i - 1];
      gl.bindTexture(gl.TEXTURE_2D, tg.bloom[i].tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
      gl.viewport(0, 0, b.w, b.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, null);
    // composite to the canvas
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, tg.tRes);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, tg.tRay2);
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, tg.bloom[0].tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(P.post);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  // ================================================================== input
  private inputActive(): boolean {
    return this.phase === 'ready' && !this.paused && !this.disposed && !this.lost;
  }

  private releaseKeys(): void {
    this.kf = this.kb = this.kl = this.kr = this.ku = this.kd = this.ks = 0;
    this.tl = this.tr = this.tu = this.td = 0;
    this.mdx = this.mdy = 0;
    this.drag = null;
  }

  private toggleMute(): void {
    this.cb.onMute(this.audio.toggleMute());
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.inputActive() || e.ctrlKey || e.metaKey || e.altKey || isEditable(e.target)) return;
    let used = true;
    switch (e.code) {
      case 'KeyW': this.kf = 1; break;
      case 'KeyS': this.kb = 1; break;
      case 'KeyA': this.kl = 1; break;
      case 'KeyD': this.kr = 1; break;
      case 'KeyE': this.ku = 1; break;
      case 'KeyQ': this.kd = 1; break;
      case 'ArrowLeft': this.tl = 1; break;
      case 'ArrowRight': this.tr = 1; break;
      case 'ArrowUp': this.tu = 1; break;
      case 'ArrowDown': this.td = 1; break;
      case 'ShiftLeft':
      case 'ShiftRight': this.ks = 1; used = false; break;
      case 'KeyM': if (!e.repeat) this.toggleMute(); break;
      case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5': case 'Digit6':
        if (!e.repeat) this.jumpTo(e.code.charCodeAt(5) - 49);
        break;
      default: used = false;
    }
    if (used) {
      e.preventDefault();
      this.audio.wake();
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    switch (e.code) {
      case 'KeyW': this.kf = 0; break;
      case 'KeyS': this.kb = 0; break;
      case 'KeyA': this.kl = 0; break;
      case 'KeyD': this.kr = 0; break;
      case 'KeyE': this.ku = 0; break;
      case 'KeyQ': this.kd = 0; break;
      case 'ArrowLeft': this.tl = 0; break;
      case 'ArrowRight': this.tr = 0; break;
      case 'ArrowUp': this.tu = 0; break;
      case 'ArrowDown': this.td = 0; break;
      case 'ShiftLeft':
      case 'ShiftRight': this.ks = 0; break;
    }
  };

  private readonly onBlur = (): void => this.releaseKeys();

  private readonly onVisibility = (): void => this.updateRunning();

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (!this.inputActive() || e.button !== 0) return;
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // capture is a nicety (drags that leave the canvas keep turning)
    }
    this.canvas.focus({ preventScroll: true });
    this.audio.wake();
    e.preventDefault();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    d.moved += abs(dx) + abs(dy);
    if (this.inputActive()) {
      this.mdx += dx;
      this.mdy += dy;
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      // already released
    }
    if (e.type === 'pointerup' && d.moved < 6 && this.inputActive()) this.clickPick(e.clientX, e.clientY);
  };

  private readonly onContextLost = (e: Event): void => {
    if (this.disposed) return;
    e.preventDefault();
    this.lost = true;
    this.buildToken++;
    this.stopLoop();
    this.world = null;
    this.tg = null;
    this.fail('The graphics device was lost. Close the game and open it again to dive.');
  };
}

// ---------------------------------------------------------------- build helpers
/**
 * Rock connected to the seabed: each column's unbroken run up from the bottom is, and the rock above a gap
 * (overhangs, specks) is when it touches rock that is. What never connects is a speck of noise floating in
 * the water (surface nets would make it a small box), so it becomes water.
 */
async function removeSpecks(D: Float32Array, yl: Yielder): Promise<void> {
  const S = NX * NY, R = new Uint8Array(D.length), b = new Uint8Array(NX);
  let L = new Int32Array(1 << 20), nL = 0;
  for (let i = 0; i < D.length; ) {
    if (yl.due()) await yl.yield();
    b.fill(1);
    for (let y = 0; y < NY; y++) {
      for (let x = 0; x < NX; x++, i++) {
        if (D[i] <= 0) b[x] = 0;
        else if (b[x]) R[i] = 1;
        else {
          if (nL === L.length) {
            const L2 = new Int32Array(L.length * 2);
            L2.set(L);
            L = L2;
          }
          L[nL++] = i;
        }
      }
    }
  }
  const list = L.subarray(0, nL);
  for (let k = 1; k; list.reverse()) {
    k = 0;
    for (let j = 0; j < nL; j++) {
      if ((j & 65535) === 0 && yl.due()) await yl.yield();
      const i = list[j];
      if (!R[i] && (R[i + 1] || R[i - 1] || R[i + NX] || R[i - NX] || R[i + S] || R[i - S])) R[i] = k = 1;
    }
  }
  for (let j = 0; j < nL; j++) {
    const i = list[j];
    if (!R[i]) D[i] = -D[i];
  }
}

/**
 * Height of the terrain mesh under (x, z) within [y - 0.9, y + 0.6]: a vertical ray against the triangles of the
 * culling cell it falls in (and a neighbour when it is near a cell edge).
 */
function groundOnMesh(vb: ArrayBuffer, ib: Uint32Array, start: Uint32Array): (x: number, y: number, z: number) => number | null {
  const f = new Float32Array(vb);
  return (x, y, z) => {
    const yTop = y + 0.6, yBot = y - 0.9;
    let best: number | null = null;
    const cx = floor((x - OX) / CELLW), cz = floor((z - OZ) / CELLW);
    for (let gz = cz - 1; gz <= cz + 1; gz++) {
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        if (gx < 0 || gz < 0 || gx >= CELLS || gz >= CELLS) continue;
        const x0 = OX + gx * CELLW, z0 = OZ + gz * CELLW;
        if (x < x0 - 1.5 || x > x0 + CELLW + 1.5 || z < z0 - 1.5 || z > z0 + CELLW + 1.5) continue;
        const c = gx + CELLS * gz;
        for (let q = start[c]; q < start[c + 1]; q++) {
          for (let t = 0; t < 2; t++) {
            const o = q * 6 + t * 3, a = ib[o] * 4, b = ib[o + 1] * 4, d = ib[o + 2] * 4;
            const ax = f[a], az = f[a + 2], bx = f[b], bz = f[b + 2], dx = f[d], dz = f[d + 2];
            if (x < min(ax, bx, dx) || x > max(ax, bx, dx) || z < min(az, bz, dz) || z > max(az, bz, dz)) continue;
            const det = (bz - dz) * (ax - dx) + (dx - bx) * (az - dz);
            if (abs(det) < 1e-9) continue;
            const l1 = ((bz - dz) * (x - dx) + (dx - bx) * (z - dz)) / det, l2 = ((dz - az) * (x - dx) + (ax - dx) * (z - dz)) / det, l3 = 1 - l1 - l2;
            if (l1 < 0 || l2 < 0 || l3 < 0) continue;
            const yy = l1 * f[a + 1] + l2 * f[b + 1] + l3 * f[d + 1];
            if (yy <= yTop && yy >= yBot && (best === null || yy > best)) best = yy;
          }
        }
      }
    }
    return best;
  };
}

/** Mesh vertex positions (xyz triples) from a built mesh. */
function meshVerts(m: BuiltMesh): Float32Array {
  const f = new Float32Array(m.vb), out = new Float32Array(m.nv * 3);
  for (let k = 0; k < m.nv; k++) {
    out[k * 3] = f[k * 4];
    out[k * 3 + 1] = f[k * 4 + 1];
    out[k * 3 + 2] = f[k * 4 + 2];
  }
  return out;
}

/** The single instance of a set piece (whale fluke 10, ship 11). */
function piece(solids: { data: Float32Array; ranges: Array<[number, number]> }, meshes: BuiltMesh[], id: number): SetPiece | null {
  const g = solids.ranges[id];
  if (!g || !g[1]) return null;
  const o = g[0] * 12, d = solids.data;
  return { pos: [d[o], d[o + 1], d[o + 2]], q: [d[o + 4], d[o + 5], d[o + 6], d[o + 7]], verts: meshVerts(meshes[id]) };
}

/** Floating boulders (meshes 0-3 with a bob), with the height of each one's top above its centre. */
function boulders(solids: { data: Float32Array; ranges: Array<[number, number]> }, meshes: BuiltMesh[]): Boulder[] {
  const out: Boulder[] = [], d = solids.data, r = [0, 0, 0];
  const verts = [0, 1, 2, 3].map((i) => meshVerts(meshes[i]));
  for (let id = 0; id < 4; id++) {
    const [first, n] = solids.ranges[id];
    const v = verts[id];
    for (let k = first; k < first + n; k++) {
      const o = k * 12, sc = d[o + 3], bob = d[o + 11];
      if (bob <= 0 || sc < 0.8) continue;
      let top = -Infinity;
      for (let i = 0; i < v.length; i += 3) {
        qRot(d.subarray(o + 4, o + 8), v[i] * sc, v[i + 1] * sc, v[i + 2] * sc, r);
        if (r[1] > top) top = r[1];
      }
      out.push({ x: d[o], y: d[o + 1], z: d[o + 2], top, bob, seed: d[o + 9] });
    }
  }
  // the biggest first: they are the clusters' centres and the easiest to spot
  out.sort((a, b) => b.top - a.top || a.x - b.x);
  return out;
}

