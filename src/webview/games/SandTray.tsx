// Sand Tray. A walnut-framed tray of sand with three stones, drawn on one canvas. Drag near a stone
// to move it, or drag anywhere else to draw a line in the sand with the chosen tool. There is no
// goal, no score and no undo: "Smooth tray" clears the lines and leaves the stones where they are.

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { GameProps } from './types';
import { useSaved } from './useSaved';
import { playSound } from '../audio/sounds';

type Tool = 'rake5' | 'rake3' | 'paddle';

interface Stone {
  x: number;
  y: number;
}

interface Stroke {
  tool: Tool;
  /** Flat x, y pairs, each 0 to 1 across the sand. */
  points: number[];
}

const TOOLS: ReadonlyArray<{ id: Tool; label: string; hint: string }> = [
  { id: 'rake5', label: '5-tine rake', hint: 'Five fine lines at once' },
  { id: 'rake3', label: 'Wide rake', hint: 'Three wide lines' },
  { id: 'paddle', label: 'Smoothing paddle', hint: 'Smooths the sand it crosses' },
];

const MAX_STROKES = 36;
const MAX_POINTS = 400;
const W = 640;
const H = 400;
const FRAME = 26;
const SAND_W = W - FRAME * 2;
const SAND_H = H - FRAME * 2;
/** Tine spacing in canvas pixels. */
const TINE_SPACING: Record<'rake5' | 'rake3', number> = { rake5: 9, rake3: 18 };
const TINES: Record<'rake5' | 'rake3', number> = { rake5: 5, rake3: 3 };
const STONE_RADIUS = [27, 21, 16] as const;
/** How close to a stone a drag must start to move it, beyond its edge. */
const GRAB_MARGIN = 12;
const MIN_STEP = 5;
const SAND = '#d8c08c';

export const SAND_TRAY_DEFAULTS: Record<string, unknown> = {
  stones: [
    { x: 0.24, y: 0.46 },
    { x: 0.58, y: 0.64 },
    { x: 0.8, y: 0.3 },
  ],
  strokes: [],
  tool: 'rake5',
};

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function readStones(raw: unknown): Stone[] {
  const fallback = SAND_TRAY_DEFAULTS.stones as Stone[];
  const list = Array.isArray(raw) ? raw : [];
  return fallback.map((stone, index) => {
    const item = list[index] as Record<string, unknown> | undefined;
    const x = num(item?.x, stone.x);
    const y = num(item?.y, stone.y);
    return { x: Math.min(0.97, Math.max(0.03, x)), y: Math.min(0.95, Math.max(0.05, y)) };
  });
}

function readStrokes(raw: unknown): Stroke[] {
  if (!Array.isArray(raw)) return [];
  const out: Stroke[] = [];
  for (const item of raw as Array<Record<string, unknown>>) {
    const tool = item?.tool;
    const points = item?.points;
    if ((tool === 'rake5' || tool === 'rake3' || tool === 'paddle') && Array.isArray(points) && points.length >= 4) {
      out.push({ tool, points: points.map((value) => num(value, 0)) });
    }
  }
  return out.slice(-MAX_STROKES);
}

function readTool(raw: unknown): Tool {
  return raw === 'rake3' || raw === 'paddle' ? raw : 'rake5';
}

/** A preset sine stroke. Each one lies a little lower than the last, so waves stack up. */
function gentleWave(count: number): Stroke {
  const base = 0.16 + (count % 5) * 0.17;
  const points: number[] = [];
  for (let step = 0; step <= 40; step += 1) {
    const x = step / 40;
    points.push(round(x), round(base + 0.045 * Math.sin(x * Math.PI * 4)));
  }
  return { tool: 'rake5', points };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

// ---- Drawing ---------------------------------------------------------------------------------

/** The sand with its grain, drawn once. */
function makeSandLayer(): HTMLCanvasElement {
  const layer = document.createElement('canvas');
  layer.width = SAND_W;
  layer.height = SAND_H;
  const ctx = layer.getContext('2d');
  if (!ctx) return layer;
  const base = ctx.createLinearGradient(0, 0, SAND_W, SAND_H);
  base.addColorStop(0, '#e1ca97');
  base.addColorStop(1, '#cfb583');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, SAND_W, SAND_H);
  let seed = 1126;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 2600; i += 1) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,244,214,0.35)' : 'rgba(110,82,48,0.22)';
    ctx.fillRect(rand() * SAND_W, rand() * SAND_H, 1.4, 1.4);
  }
  return layer;
}

function toPx(stone: { x: number; y: number }): { x: number; y: number } {
  return { x: FRAME + stone.x * SAND_W, y: FRAME + stone.y * SAND_H };
}

function drawFrame(ctx: CanvasRenderingContext2D): void {
  const wood = ctx.createLinearGradient(0, 0, W, 0);
  wood.addColorStop(0, '#4a2619');
  wood.addColorStop(0.5, '#6b3a2a');
  wood.addColorStop(1, '#43221a');
  ctx.fillStyle = wood;
  ctx.fillRect(0, 0, W, H);
  // Grain.
  ctx.strokeStyle = 'rgba(21,15,19,0.28)';
  ctx.lineWidth = 1;
  for (let y = 3; y < H; y += 5) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(W * 0.3, y + 2, W * 0.6, y - 2, W, y + 1);
    ctx.stroke();
  }
  // Brass inlay and ink rims.
  ctx.strokeStyle = '#c9a04a';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(8.5, 8.5, W - 17, H - 17);
  ctx.strokeStyle = '#150f13';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, H - 2);
  ctx.strokeRect(FRAME - 1, FRAME - 1, SAND_W + 2, SAND_H + 2);
}

function normalAt(points: Array<{ x: number; y: number }>, index: number): { x: number; y: number } {
  const a = points[Math.max(0, index - 1)];
  const b = points[Math.min(points.length - 1, index + 1)];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  return { x: -dy / length, y: dx / length };
}

function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke): void {
  const points: Array<{ x: number; y: number }> = [];
  for (let i = 0; i + 1 < stroke.points.length; i += 2) {
    points.push(toPx({ x: stroke.points[i], y: stroke.points[i + 1] }));
  }
  if (points.length < 2) return;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (stroke.tool === 'paddle') {
    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = SAND;
    ctx.lineWidth = 38;
    ctx.globalAlpha = 0.97;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,244,214,0.35)';
    ctx.lineWidth = 30;
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }
  const tines = TINES[stroke.tool];
  const spacing = TINE_SPACING[stroke.tool];
  const normals = points.map((_, index) => normalAt(points, index));
  for (let tine = 0; tine < tines; tine += 1) {
    const offset = (tine - (tines - 1) / 2) * spacing;
    const line = points.map((p, index) => ({ x: p.x + normals[index].x * offset, y: p.y + normals[index].y * offset }));
    const trace = (shift: number): void => {
      ctx.beginPath();
      line.forEach((p, index) => {
        const x = p.x + normals[index].x * shift;
        const y = p.y + normals[index].y * shift;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
    };
    // The groove, then a bright ridge beside it where the light from the north window catches.
    trace(0);
    ctx.strokeStyle = 'rgba(96,70,40,0.65)';
    ctx.lineWidth = stroke.tool === 'rake5' ? 2.6 : 4.4;
    ctx.stroke();
    trace(-2.6);
    ctx.strokeStyle = 'rgba(255,246,222,0.55)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }
}

function drawStone(ctx: CanvasRenderingContext2D, stone: Stone, index: number): void {
  const { x, y } = toPx(stone);
  const r = STONE_RADIUS[index];
  // Raked rings around the stone, as in a garden of sand.
  ctx.strokeStyle = 'rgba(96,70,40,0.4)';
  ctx.lineWidth = 1.6;
  for (const ring of [1.55, 2.0]) {
    ctx.beginPath();
    ctx.ellipse(x, y + 3, r * ring, r * ring * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(21,15,19,0.4)';
  ctx.beginPath();
  ctx.ellipse(x + 3, y + r * 0.62, r * 1.05, r * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();
  const body = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, 2, x, y, r * 1.1);
  body.addColorStop(0, '#b3a698');
  body.addColorStop(0.6, '#7d7266');
  body.addColorStop(1, '#4d443c');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.78, -0.2 + index * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#150f13';
  ctx.stroke();
}

interface Model {
  stones: Stone[];
  strokes: Stroke[];
  live: Stroke | null;
  /** The stone being dragged, and where inside it the pointer took hold. */
  drag: { index: number; dx: number; dy: number } | null;
  dragStones: Stone[] | null;
  frame: number;
  sand: HTMLCanvasElement | null;
}

function paint(canvas: HTMLCanvasElement, model: Model): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const ratio = canvas.width / W;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, W, H);
  drawFrame(ctx);
  model.sand ??= makeSandLayer();
  ctx.drawImage(model.sand, FRAME, FRAME);
  ctx.save();
  ctx.beginPath();
  ctx.rect(FRAME, FRAME, SAND_W, SAND_H);
  ctx.clip();
  for (const stroke of model.strokes) drawStroke(ctx, stroke);
  if (model.live) drawStroke(ctx, model.live);
  const stones = model.dragStones ?? model.stones;
  stones.forEach((stone, index) => drawStone(ctx, stone, index));
  // The light from the north window falls across the tray.
  const light = ctx.createLinearGradient(0, FRAME, 0, FRAME + SAND_H);
  light.addColorStop(0, 'rgba(255,244,214,0.16)');
  light.addColorStop(1, 'rgba(21,15,19,0.2)');
  ctx.fillStyle = light;
  ctx.fillRect(FRAME, FRAME, SAND_W, SAND_H);
  ctx.restore();
}

// ---- The game --------------------------------------------------------------------------------

export function SandTray({ state, patch, frozen }: GameProps) {
  const { current, save } = useSaved(state, patch);
  const view = current();
  const stones = readStones(view.stones);
  const strokes = readStrokes(view.strokes);
  const tool = readTool(view.tool);

  const canvas = useRef<HTMLCanvasElement>(null);
  const model = useRef<Model>({ stones, strokes, live: null, drag: null, dragStones: null, frame: 0, sand: null });
  model.current.stones = stones;
  model.current.strokes = strokes;
  if (model.current.drag === null) model.current.dragStones = null;

  const draw = (): void => {
    const target = canvas.current;
    if (target) paint(target, model.current);
  };
  const drawSoon = (): void => {
    if (model.current.frame !== 0) return;
    model.current.frame = requestAnimationFrame(() => {
      model.current.frame = 0;
      draw();
    });
  };

  // Size the canvas for the screen, at most twice its logical size, and draw whenever the saved state changes.
  const stonesKey = JSON.stringify(stones);
  const strokesKey = JSON.stringify(strokes);
  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (target.width !== Math.round(W * ratio)) {
      target.width = Math.round(W * ratio);
      target.height = Math.round(H * ratio);
    }
    draw();
  }, [stonesKey, strokesKey]);

  // Free the canvas and any pending frame when the game closes.
  useEffect(() => {
    const live = model.current;
    return () => {
      cancelAnimationFrame(live.frame);
      live.sand = null;
      if (canvas.current) {
        canvas.current.width = 0;
        canvas.current.height = 0;
      }
    };
  }, []);

  const point = (event: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) / rect.width) * W, y: ((event.clientY - rect.top) / rect.height) * H };
  };

  const onDown = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (frozen || event.button !== 0) return;
    const p = point(event);
    const m = model.current;
    event.currentTarget.setPointerCapture(event.pointerId);
    // Near a stone: pick it up.
    let grab = -1;
    let best = Infinity;
    m.stones.forEach((stone, index) => {
      const at = toPx(stone);
      const d = Math.hypot(at.x - p.x, at.y - p.y);
      if (d <= STONE_RADIUS[index] + GRAB_MARGIN && d < best) {
        best = d;
        grab = index;
      }
    });
    if (grab >= 0) {
      const at = toPx(m.stones[grab]);
      m.drag = { index: grab, dx: at.x - p.x, dy: at.y - p.y };
      m.dragStones = m.stones.map((stone) => ({ ...stone }));
      return;
    }
    if (p.x < FRAME || p.x > W - FRAME || p.y < FRAME || p.y > H - FRAME) return;
    m.live = { tool, points: [round((p.x - FRAME) / SAND_W), round((p.y - FRAME) / SAND_H)] };
    drawSoon();
  };

  const onMove = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const m = model.current;
    if (!m.drag && !m.live) return;
    const p = point(event);
    if (m.drag && m.dragStones) {
      const x = Math.min(0.97, Math.max(0.03, (p.x + m.drag.dx - FRAME) / SAND_W));
      const y = Math.min(0.95, Math.max(0.05, (p.y + m.drag.dy - FRAME) / SAND_H));
      m.dragStones[m.drag.index] = { x: round(x), y: round(y) };
      drawSoon();
      return;
    }
    const live = m.live;
    if (live && live.points.length < MAX_POINTS * 2) {
      const x = Math.min(1, Math.max(0, (p.x - FRAME) / SAND_W));
      const y = Math.min(1, Math.max(0, (p.y - FRAME) / SAND_H));
      const lastX = live.points[live.points.length - 2] * SAND_W;
      const lastY = live.points[live.points.length - 1] * SAND_H;
      if (Math.hypot(x * SAND_W - lastX, y * SAND_H - lastY) >= MIN_STEP) {
        live.points.push(round(x), round(y));
        drawSoon();
      }
    }
  };

  /** Lets go: a dragged stone is saved where it stopped, and a line is saved with the others. */
  const onUp = (): void => {
    const m = model.current;
    if (m.drag && m.dragStones) {
      const placed = m.dragStones;
      m.drag = null;
      m.stones = placed;
      save({ stones: placed });
    } else if (m.live) {
      const done = m.live;
      m.live = null;
      if (done.points.length >= 4) {
        save({ strokes: [...readStrokes(current().strokes), done].slice(-MAX_STROKES) });
      } else {
        drawSoon();
      }
    }
  };

  return (
    <div className="sandtray">
      <header className="game-title-block">
        <h3 className="game-title">Sand Tray</h3>
        <p className="game-lede">Draw lines in the sand, or push a stone about. There is nothing to win, and the sand is always there when you return.</p>
      </header>
      <div className="tray-tools" role="group" aria-label="Tools">
        {TOOLS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`tool${item.id === tool ? ' tool-picked' : ''}`}
            aria-pressed={item.id === tool}
            title={item.hint}
            disabled={frozen}
            onClick={() => save({ tool: item.id })}
          >
            {item.label}
          </button>
        ))}
        <span className="tray-gap" aria-hidden="true" />
        <button
          type="button"
          className="button-outline"
          disabled={frozen}
          onClick={() => {
            // A full tray drops its oldest stroke. The wave count, not the stroke count, picks the row, so each wave lies in a new place.
            const waves = Math.max(0, Math.floor(num(current().waves, 0)));
            save({ strokes: [...readStrokes(current().strokes), gentleWave(waves)].slice(-MAX_STROKES), waves: waves + 1 });
          }}
        >
          Gentle wave
        </button>
        <button
          type="button"
          className="button-outline"
          disabled={frozen}
          onClick={() => {
            playSound('sand-hush');
            save({ strokes: [] });
          }}
        >
          Smooth tray
        </button>
      </div>
      <canvas
        ref={canvas}
        className="tray-canvas"
        aria-label="A tray of sand with three stones"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onLostPointerCapture={onUp}
      />
    </div>
  );
}
