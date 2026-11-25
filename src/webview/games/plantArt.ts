// Draws one potted plant on a 2D canvas for the Spirit Greenhouse. It draws once per state change,
// not in a loop: the ghostly glow that moves is a CSS animation around the canvas. Plain canvas
// code, no React.

export type PlantKind = 'moonfern' | 'ghostivy' | 'lanternmoss';

export const PLANT_W = 168;
export const PLANT_H = 200;

const INK = '#150f13';
const POT_Y = 150;

interface Look {
  glow: string;
  leaf: string;
  leafLight: string;
  stem: string;
  bloom: string;
  bloomHeart: string;
}

const LOOKS: Record<PlantKind, Look> = {
  moonfern: { glow: '#cdd8ff', leaf: '#8fa7c9', leafLight: '#dbe6ff', stem: '#5f7aa0', bloom: '#f3ecff', bloomHeart: '#f7c977' },
  ghostivy: { glow: '#b9aaff', leaf: '#a99be0', leafLight: '#ece6ff', stem: '#6d5fa8', bloom: '#ffd3dd', bloomHeart: '#fff3d6' },
  lanternmoss: { glow: '#93e2b6', leaf: '#4f9a6e', leafLight: '#93e2b6', stem: '#2f7a55', bloom: '#f7c977', bloomHeart: '#fff3d6' },
};

/** A small repeatable random generator, so a plant looks the same every time it is drawn. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function leaf(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, size: number, look: Look): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.ellipse(size / 2, 0, size / 2, size / 4.2, 0, 0, Math.PI * 2);
  ctx.fillStyle = look.leaf;
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(1, 0);
  ctx.lineTo(size * 0.85, 0);
  ctx.strokeStyle = look.leafLight;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawPot(ctx: CanvasRenderingContext2D): void {
  const cx = PLANT_W / 2;
  // Contact shadow.
  ctx.fillStyle = 'rgba(7,6,10,0.55)';
  ctx.beginPath();
  ctx.ellipse(cx, POT_Y + 40, 46, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  // Body.
  ctx.beginPath();
  ctx.moveTo(cx - 40, POT_Y + 8);
  ctx.lineTo(cx - 30, POT_Y + 40);
  ctx.quadraticCurveTo(cx, POT_Y + 46, cx + 30, POT_Y + 40);
  ctx.lineTo(cx + 40, POT_Y + 8);
  ctx.closePath();
  const body = ctx.createLinearGradient(cx - 40, 0, cx + 40, 0);
  body.addColorStop(0, '#5b2f22');
  body.addColorStop(0.45, '#8a4a36');
  body.addColorStop(1, '#4a261c');
  ctx.fillStyle = body;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = INK;
  ctx.stroke();
  // Rim and soil.
  ctx.beginPath();
  ctx.roundRect(cx - 46, POT_Y - 4, 92, 15, 4);
  ctx.fillStyle = '#7a3f2e';
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, POT_Y - 3, 40, 5, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#24160c';
  ctx.fill();
  // A brass band.
  ctx.strokeStyle = '#c9a04a';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx - 36, POT_Y + 24);
  ctx.quadraticCurveTo(cx, POT_Y + 29, cx + 36, POT_Y + 24);
  ctx.stroke();
}

function drawBloom(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, look: Look): void {
  const halo = ctx.createRadialGradient(x, y, 1, x, y, 20 * scale);
  halo.addColorStop(0, `${look.bloom}cc`);
  halo.addColorStop(1, `${look.bloom}00`);
  ctx.fillStyle = halo;
  ctx.fillRect(x - 24 * scale, y - 24 * scale, 48 * scale, 48 * scale);
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(a) * 5 * scale, y + Math.sin(a) * 5 * scale, 4.6 * scale, 3 * scale, a, 0, Math.PI * 2);
    ctx.fillStyle = look.bloom;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(x, y, 2.6 * scale, 0, Math.PI * 2);
  ctx.fillStyle = look.bloomHeart;
  ctx.fill();
  ctx.stroke();
}

/** Curved fronds with paired leaflets: pale, silvery and thin. */
function drawFern(ctx: CanvasRenderingContext2D, stage: number, look: Look, rand: () => number): { x: number; y: number } {
  const cx = PLANT_W / 2;
  const fronds = 3 + stage * 2;
  const reach = 34 + stage * 14;
  let top = { x: cx, y: POT_Y - 6 };
  for (let i = 0; i < fronds; i += 1) {
    const t = fronds === 1 ? 0.5 : i / (fronds - 1);
    const lean = (t - 0.5) * 2;
    const len = reach * (1 - Math.abs(lean) * 0.35) * (0.85 + rand() * 0.2);
    const tipX = cx + lean * (28 + stage * 9);
    const tipY = POT_Y - 6 - len;
    const midX = cx + lean * 6;
    const midY = POT_Y - 6 - len * 0.6;
    ctx.beginPath();
    ctx.moveTo(cx, POT_Y - 6);
    ctx.quadraticCurveTo(midX, midY, tipX, tipY);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = look.stem;
    ctx.stroke();
    const pairs = 3 + stage * 2;
    for (let p = 1; p <= pairs; p += 1) {
      const u = p / (pairs + 1);
      const px = (1 - u) * (1 - u) * cx + 2 * (1 - u) * u * midX + u * u * tipX;
      const py = (1 - u) * (1 - u) * (POT_Y - 6) + 2 * (1 - u) * u * midY + u * u * tipY;
      const size = 13 - u * 6;
      const base = Math.atan2(tipY - py, tipX - px);
      leaf(ctx, px, py, base - 0.9, size, look);
      leaf(ctx, px, py, base + 0.9, size, look);
    }
    if (tipY < top.y) top = { x: tipX, y: tipY };
  }
  return top;
}

/** A vine that climbs and drapes, with heart-shaped leaves. */
function drawIvy(ctx: CanvasRenderingContext2D, stage: number, look: Look, rand: () => number): { x: number; y: number } {
  const cx = PLANT_W / 2;
  const vines = 1 + stage;
  let top = { x: cx, y: POT_Y - 6 };
  for (let v = 0; v < vines; v += 1) {
    const side = v % 2 === 0 ? -1 : 1;
    const height = 36 + stage * 17 - v * 4;
    const sway = (6 + v * 5) * side;
    const steps = 6 + stage * 3;
    let px = cx + (v - vines / 2) * 4;
    let py = POT_Y - 6;
    ctx.beginPath();
    ctx.moveTo(px, py);
    const points: Array<[number, number]> = [];
    for (let s = 1; s <= steps; s += 1) {
      const u = s / steps;
      px = cx + (v - vines / 2) * 4 + Math.sin(u * 5 + v) * sway * (0.4 + u);
      py = POT_Y - 6 - u * height;
      points.push([px, py]);
      ctx.lineTo(px, py);
    }
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = look.stem;
    ctx.stroke();
    points.forEach(([x, y], index) => {
      if (index % 2 === 0) return;
      const dir = index % 4 === 1 ? -1 : 1;
      const size = 10 + rand() * 4 + stage;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(dir * (0.6 + rand() * 0.4));
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(size * 0.9, -size * 0.7, size * 1.4, size * 0.3, 0, size * 1.05);
      ctx.bezierCurveTo(-size * 1.4, size * 0.3, -size * 0.9, -size * 0.7, 0, 0);
      ctx.fillStyle = index % 3 === 0 ? look.leafLight : look.leaf;
      ctx.fill();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.restore();
    });
    const tip = points[points.length - 1];
    if (tip && tip[1] < top.y) top = { x: tip[0], y: tip[1] };
  }
  return top;
}

/** A soft mound of moss with small lanterns that glow amber. */
function drawMoss(ctx: CanvasRenderingContext2D, stage: number, look: Look, rand: () => number): { x: number; y: number } {
  const cx = PLANT_W / 2;
  const radius = 22 + stage * 9;
  const clumps = 10 + stage * 8;
  let top = { x: cx, y: POT_Y - 6 };
  for (let i = 0; i < clumps; i += 1) {
    const a = rand() * Math.PI;
    const r = rand() * radius;
    const x = cx + Math.cos(a) * r * 1.1;
    const y = POT_Y - 6 - Math.sin(a) * r * (0.55 + stage * 0.12);
    const size = 7 + rand() * 6;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fillStyle = i % 3 === 0 ? look.leafLight : look.leaf;
    ctx.globalAlpha = i % 3 === 0 ? 0.8 : 1;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = INK;
    ctx.stroke();
    if (y - size < top.y) top = { x, y: y - size };
  }
  const lanterns = stage + 1;
  for (let i = 0; i < lanterns; i += 1) {
    const x = cx + (i - (lanterns - 1) / 2) * (16 + stage * 3);
    const baseY = POT_Y - 8 - radius * 0.55 - rand() * 8;
    const stalk = 12 + stage * 4;
    ctx.beginPath();
    ctx.moveTo(x, baseY);
    ctx.lineTo(x, baseY - stalk);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = look.stem;
    ctx.stroke();
    const halo = ctx.createRadialGradient(x, baseY - stalk, 1, x, baseY - stalk, 16);
    halo.addColorStop(0, 'rgba(247,201,119,0.8)');
    halo.addColorStop(1, 'rgba(247,201,119,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(x - 16, baseY - stalk - 16, 32, 32);
    ctx.beginPath();
    ctx.ellipse(x, baseY - stalk, 3.6, 4.6, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#f7c977';
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = INK;
    ctx.stroke();
    if (baseY - stalk < top.y) top = { x, y: baseY - stalk - 5 };
  }
  return top;
}

/**
 * Draws a plant of the given stage (1-4) and hydration (0-100) in its pot. Hydration brightens the
 * ghostly glow. A bloom opens from stage 3, and is larger at stage 4.
 */
export function drawPlant(canvas: HTMLCanvasElement, kind: PlantKind, stage: number, hydration: number): void {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(PLANT_W * ratio);
  canvas.height = Math.round(PLANT_H * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, PLANT_W, PLANT_H);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const look = LOOKS[kind];
  const rand = seeded(kind.length * 7919 + kind.charCodeAt(0));
  const level = Math.max(1, Math.min(4, Math.round(stage)));
  const wet = Math.max(0, Math.min(100, hydration)) / 100;

  const glow = ctx.createRadialGradient(PLANT_W / 2, 96, 6, PLANT_W / 2, 96, 84);
  glow.addColorStop(0, `${look.glow}${Math.round((0.2 + wet * 0.35) * 255).toString(16).padStart(2, '0')}`);
  glow.addColorStop(1, `${look.glow}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, PLANT_W, PLANT_H);

  // Back foliage first, then the pot's front. A wilted look is not drawn: nothing ever decays, so
  // a dry plant is only dimmer.
  ctx.globalAlpha = 0.72 + wet * 0.28;
  const top = kind === 'moonfern' ? drawFern(ctx, level, look, rand) : kind === 'ghostivy' ? drawIvy(ctx, level, look, rand) : drawMoss(ctx, level, look, rand);
  ctx.globalAlpha = 1;
  drawPot(ctx);
  if (level >= 3) {
    drawBloom(ctx, top.x, Math.max(14, top.y - 4), level === 3 ? 0.9 : 1.3, look);
  }
}
