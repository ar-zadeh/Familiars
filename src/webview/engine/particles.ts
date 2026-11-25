// A small pool of short-lived particles: code glyphs, sparkles, embers and click rings.
// The pool has a fixed size, so the frame loop never allocates for effects.

import type { Ctx } from './primitives';

export type ParticleKind = 'glyph' | 'spark' | 'ember' | 'ring';

interface Particle {
  alive: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  colour: string;
  text: string;
}

const POOL_SIZE = 160;
const GLYPHS = ['{ }', '=>', '</>', '01', '();', '[ ]', '//', '&&'];

export class Particles {
  private readonly pool: Particle[] = Array.from({ length: POOL_SIZE }, () => ({
    alive: false,
    kind: 'spark' as ParticleKind,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    age: 0,
    life: 1,
    size: 1,
    colour: '#fff',
    text: '',
  }));
  private next = 0;

  private spawn(kind: ParticleKind, x: number, y: number, vx: number, vy: number, life: number, size: number, colour: string, text = ''): void {
    // Reuse the oldest slot when the pool is full.
    for (let i = 0; i < POOL_SIZE; i += 1) {
      const p = this.pool[(this.next + i) % POOL_SIZE];
      if (!p.alive) {
        this.fill(p, kind, x, y, vx, vy, life, size, colour, text);
        this.next = (this.next + i + 1) % POOL_SIZE;
        return;
      }
    }
    this.fill(this.pool[this.next], kind, x, y, vx, vy, life, size, colour, text);
    this.next = (this.next + 1) % POOL_SIZE;
  }

  private fill(p: Particle, kind: ParticleKind, x: number, y: number, vx: number, vy: number, life: number, size: number, colour: string, text: string): void {
    p.alive = true;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.age = 0;
    p.life = life;
    p.size = size;
    p.colour = colour;
    p.text = text;
  }

  /** A code glyph that floats up from a laptop. */
  glyph(x: number, y: number, colour: string): void {
    const text = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
    this.spawn('glyph', x + (Math.random() - 0.5) * 10, y, (Math.random() - 0.5) * 4, -11 - Math.random() * 5, 1.6, 7, colour, text);
  }

  /** A burst of sparkles. */
  burst(x: number, y: number, count: number, colour: string): void {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 18 + Math.random() * 34;
      this.spawn('spark', x, y, Math.cos(angle) * speed, Math.sin(angle) * speed - 10, 0.9 + Math.random() * 0.5, 2 + Math.random() * 2, colour);
    }
  }

  ember(x: number, y: number): void {
    this.spawn('ember', x + (Math.random() - 0.5) * 8, y, (Math.random() - 0.5) * 5, -9 - Math.random() * 6, 1.3, 1.6, '#ff9a4a');
  }

  /** A slow ember that drifts up from the hearth fire. */
  hearthEmber(x: number, y: number): void {
    const hot = Math.random() < 0.5;
    this.spawn('ember', x + (Math.random() - 0.5) * 40, y, (Math.random() - 0.5) * 8, -14 - Math.random() * 14, 1.7 + Math.random() * 0.9, 1.1 + Math.random() * 1.2, hot ? '#ff9a4a' : '#ffd27a');
  }

  /** A ring that grows where the player clicked. */
  ring(x: number, y: number): void {
    this.spawn('ring', x, y, 0, 0, 0.5, 4, '#f2b45a');
  }

  update(dt: number): void {
    for (const p of this.pool) {
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'spark') {
        p.vy += 40 * dt;
      } else if (p.kind === 'ember') {
        p.x += Math.sin(p.age * 5 + p.y * 0.1) * 6 * dt;
      }
    }
  }

  draw(ctx: Ctx): void {
    for (const p of this.pool) {
      if (!p.alive) continue;
      const k = p.age / p.life;
      const fade = 1 - k;
      ctx.globalAlpha = Math.min(1, fade * 1.6);
      if (p.kind === 'glyph') {
        ctx.font = `500 ${p.size}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = p.colour;
        ctx.fillText(p.text, p.x, p.y);
      } else if (p.kind === 'spark') {
        drawStar(ctx, p.x, p.y, p.size * (0.6 + fade * 0.6), p.colour);
      } else if (p.kind === 'ember') {
        ctx.fillStyle = p.colour;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      } else {
        ctx.strokeStyle = p.colour;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, p.size + k * 14, (p.size + k * 14) * 0.55, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  clear(): void {
    for (const p of this.pool) {
      p.alive = false;
    }
  }
}

function drawStar(ctx: Ctx, x: number, y: number, r: number, colour: string): void {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x, y - r * 1.5);
  ctx.lineTo(x + r * 0.4, y - r * 0.4);
  ctx.lineTo(x + r * 1.5, y);
  ctx.lineTo(x + r * 0.4, y + r * 0.4);
  ctx.lineTo(x, y + r * 1.5);
  ctx.lineTo(x - r * 0.4, y + r * 0.4);
  ctx.lineTo(x - r * 1.5, y);
  ctx.lineTo(x - r * 0.4, y - r * 0.4);
  ctx.closePath();
  ctx.fill();
}
