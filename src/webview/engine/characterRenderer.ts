// Draws one familiar: a small chibi figure with a cloak and a dropped hood, blinking eyes, and the
// poses the session states need. Also draws the violet ghost sheet used for arrivals.
// The figure's feet are at (0, 0) in local space and the head is about 32 units up.

import type { Character } from '../../shared/characterGen';
import { drawBodyCostume, drawCloakCostume, drawFaceCostume, drawHeadCostume } from './costumeArt';
import { drawGlow } from './dynamic';
import type { Carry, Pose } from './placement';
import type { Facing } from './geometry';
import { INK, ellipseInk, fillInk, line, polyInk, rectInk, type Ctx } from './primitives';

export interface FigureState {
  facing: Facing;
  pose: Pose;
  carry: Carry;
  /** 0 standing, 1 fully seated. */
  seated: number;
  /** True while walking. */
  walking: boolean;
  /** Seconds. Drives the walk cycle, bobbing and typing. */
  time: number;
  blink: boolean;
  /** Idle bobbing allowed. False under reduced motion. */
  bob: boolean;
}

type View = 'front' | 'back' | 'side';

function viewOf(facing: Facing): View {
  return facing === 'south' ? 'front' : facing === 'north' ? 'back' : 'side';
}

const SHIRT_FALLBACK = '#d9c9a0';

export function drawFigure(ctx: Ctx, look: Character, s: FigureState): void {
  const view = viewOf(s.facing);
  const sit = s.seated;
  const walkCycle = s.walking ? Math.sin(s.time * 9) : 0;
  const bobY = s.walking ? -Math.abs(walkCycle) * 1.3 : s.bob ? Math.sin(s.time * 2.2) * 0.35 : 0;

  ctx.save();
  if (s.facing === 'west') {
    ctx.scale(-1, 1);
  }
  ctx.translate(0, bobY + sit * 3);

  // Legs, hidden once seated.
  if (sit < 0.6) {
    const swing = walkCycle * 2.2;
    if (view === 'side') {
      rectInk(ctx, -3.2 + swing, -5, 3, 5.5, look.outfitBottom, 1, 1.3);
      rectInk(ctx, 0.4 - swing, -5, 3, 5.5, look.outfitBottom, 1, 1.3);
    } else {
      rectInk(ctx, -4.2, -5 - Math.max(0, swing) * 0.5, 3.2, 5.5, look.outfitBottom, 1, 1.3);
      rectInk(ctx, 1, -5 - Math.max(0, -swing) * 0.5, 3.2, 5.5, look.outfitBottom, 1, 1.3);
    }
  }

  // Arms that sit behind the body (the far arm in side view).
  drawArms(ctx, look, s, view, true);

  // Cloak body.
  const hem = 7.8 + Math.abs(walkCycle) * 0.6;
  ctx.beginPath();
  ctx.moveTo(-6, -16.5);
  ctx.lineTo(6, -16.5);
  ctx.lineTo(hem, -3.5);
  ctx.quadraticCurveTo(hem * 0.5, -1.8, 0, -3);
  ctx.quadraticCurveTo(-hem * 0.5, -1.8, -hem, -3.5);
  ctx.closePath();
  fillInk(ctx, look.cloak, 1.6);
  if (view === 'front') {
    // The shirt shows between the cloak's edges, with a lining stripe on each edge.
    polyInk(
      ctx,
      [
        [-2.6, -16.4],
        [2.6, -16.4],
        [3.2, -5],
        [-3.2, -5],
      ],
      look.outfitTop || SHIRT_FALLBACK,
      1.1,
    );
    line(ctx, -2.8, -16, -3.4, -4.5, look.cloakLining, 1);
    line(ctx, 2.8, -16, 3.4, -4.5, look.cloakLining, 1);
  } else if (view === 'back') {
    line(ctx, 0, -15, 0, -4.5, look.cloakLining, 0.9);
  } else {
    line(ctx, -5.5, -5, 5.5, -5, look.cloakLining, 0.9);
  }

  drawCloakCostume(ctx, look, view);

  // The dropped hood lies on the shoulders.
  ctx.beginPath();
  ctx.ellipse(0, -16.8, 7.4, 3, 0, 0, Math.PI * 2);
  fillInk(ctx, look.cloak, 1.5);
  ctx.beginPath();
  ctx.ellipse(0, -16.2, 5.2, 1.6, 0, 0, Math.PI * 2);
  ctx.fillStyle = look.cloakLining;
  const outerAlpha = ctx.globalAlpha;
  ctx.globalAlpha = outerAlpha * 0.55;
  ctx.fill();
  ctx.globalAlpha = outerAlpha;

  if (look.accessory === 'scarf') {
    ellipseInk(ctx, 0, -17.6, 5.4, 2, look.accessoryColour, 1.2);
    if (view !== 'back') {
      rectInk(ctx, view === 'side' ? -3 : 1.4, -17.5, 2.6, 7, look.accessoryColour, 0.8, 1.1);
    }
  }

  drawHead(ctx, look, s, view);
  drawBodyCostume(ctx, look, view, s.time, s.bob);
  drawArms(ctx, look, s, view, false);
  drawCarry(ctx, look, s, view);

  ctx.restore();
}

function drawHead(ctx: Ctx, look: Character, s: FigureState, view: View): void {
  const cy = -24.5;
  const slump = s.pose === 'slump' ? 1.5 : 0;
  ctx.save();
  ctx.translate(0, slump);

  // Back hair first for long styles.
  if (view === 'back' || view === 'side') {
    drawBackHair(ctx, look, view);
  }

  // Head.
  ctx.beginPath();
  ctx.arc(view === 'side' ? 0.6 : 0, cy, 7.6, 0, Math.PI * 2);
  fillInk(ctx, look.skin, 1.6);

  if (view === 'front') {
    const eyeY = cy + 0.8;
    drawEyes(ctx, look, s, [-2.9, 2.9], eyeY);
    ctx.fillStyle = 'rgba(214,100,100,0.28)';
    ctx.beginPath();
    ctx.arc(-4.6, cy + 3, 1.3, 0, Math.PI * 2);
    ctx.arc(4.6, cy + 3, 1.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    if (s.pose === 'slump') {
      ctx.moveTo(-1.4, cy + 4.2);
      ctx.quadraticCurveTo(0, cy + 3.2, 1.4, cy + 4.2);
    } else {
      ctx.moveTo(-1.4, cy + 3.6);
      ctx.quadraticCurveTo(0, cy + 4.8, 1.4, cy + 3.6);
    }
    ctx.stroke();
  } else if (view === 'side') {
    ellipseInk(ctx, 8, cy + 1.6, 1.2, 1.1, look.skin, 1);
    drawEyes(ctx, look, s, [3.6], cy + 0.8);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(4.2, cy + 4.2);
    ctx.lineTo(5.8, cy + 4);
    ctx.stroke();
  }

  drawFrontHair(ctx, look, view);
  drawHeadAccessory(ctx, look, view, cy);
  if (s.pose !== 'hooded') {
    drawFaceCostume(ctx, look, view);
    drawHeadCostume(ctx, look, view);
  }

  if (s.pose === 'hooded') {
    drawHoodUp(ctx, look, view, cy);
  }
  ctx.restore();
}

function drawEyes(ctx: Ctx, look: Character, s: FigureState, xs: number[], y: number): void {
  for (const x of xs) {
    if (s.blink || s.pose === 'slump') {
      line(ctx, x - 1.4, y, x + 1.4, y, INK, 1);
    } else {
      ellipseInk(ctx, x, y, 1.35, 1.7, look.eyeColour, 0.8);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - 0.2, y - 1.1, 0.8, 0.8);
    }
  }
  if (look.accessory === 'glasses') {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    for (const x of xs) {
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (xs.length === 2) {
      line(ctx, xs[0] + 2.5, y, xs[1] - 2.5, y, INK, 0.9);
    }
  }
}

function drawFrontHair(ctx: Ctx, look: Character, view: View): void {
  const cy = -24.5;
  const hair = look.hairColour;
  const cx = view === 'side' ? 0.6 : 0;
  if (view === 'back') {
    ctx.beginPath();
    ctx.arc(0, cy, 8, 0, Math.PI * 2);
    fillInk(ctx, hair, 1.6);
    if (look.hairStyle === 'spiky') {
      drawSpikes(ctx, hair, 0, cy);
    }
    drawHairTopExtras(ctx, look, cx, cy);
    return;
  }
  if (look.hairStyle === 'spiky') {
    drawSpikes(ctx, hair, cx, cy);
  }
  // The cap of hair over the top of the head, with a fringe.
  ctx.beginPath();
  ctx.arc(cx, cy, 8, Math.PI, 0);
  if (view === 'front') {
    ctx.lineTo(6.4, cy - 1.2);
    ctx.lineTo(3.2, cy - 3.6);
    ctx.lineTo(0.2, cy - 1.4);
    ctx.lineTo(-3, cy - 3.8);
    ctx.lineTo(-6.4, cy - 1.2);
  } else {
    ctx.lineTo(cx + 6.2, cy - 2);
    ctx.lineTo(cx + 2, cy - 4.2);
    ctx.lineTo(cx - 3, cy - 1);
    ctx.lineTo(cx - 7.4, cy + 2);
  }
  ctx.closePath();
  fillInk(ctx, hair, 1.5);
  drawHairTopExtras(ctx, look, cx, cy);
  if (view === 'front' && (look.hairStyle === 'bob' || look.hairStyle === 'long')) {
    const bottom = look.hairStyle === 'long' ? 8 : 2.5;
    for (const side of [-1, 1]) {
      rectInk(ctx, side < 0 ? -8.4 : 5.4, cy - 1, 3, bottom + 4, hair, 1.2, 1.3);
    }
  }
}

function drawSpikes(ctx: Ctx, hair: string, cx: number, cy: number): void {
  for (const [dx, dy, lean] of [
    [-5.5, -6, -3],
    [-1.8, -8.6, -1],
    [2, -8.8, 1],
    [5.6, -6, 3.2],
  ] as const) {
    polyInk(
      ctx,
      [
        [cx + dx - 3, cy + dy + 3],
        [cx + dx + lean, cy + dy - 4],
        [cx + dx + 3, cy + dy + 3],
      ],
      hair,
      1.3,
    );
  }
}

function drawHairTopExtras(ctx: Ctx, look: Character, cx: number, cy: number): void {
  const hair = look.hairColour;
  if (look.hairStyle === 'bun') {
    ellipseInk(ctx, cx, cy - 9.2, 3.6, 3.2, hair, 1.4);
  } else if (look.hairStyle === 'curly') {
    for (const [dx, dy] of [
      [-6, -4],
      [-3, -7],
      [0.5, -7.8],
      [4, -6.6],
      [6.4, -3.4],
    ] as const) {
      ellipseInk(ctx, cx + dx, cy + dy, 2.6, 2.6, hair, 1.2);
    }
  }
}

function drawBackHair(ctx: Ctx, look: Character, view: View): void {
  const hair = look.hairColour;
  const cy = -24.5;
  if (look.hairStyle === 'long') {
    rectInk(ctx, view === 'back' ? -8 : -7.8, cy - 1, view === 'back' ? 16 : 7, 14, hair, 3, 1.4);
  } else if (look.hairStyle === 'bob') {
    rectInk(ctx, view === 'back' ? -8.2 : -7.6, cy - 1, view === 'back' ? 16.4 : 6, 8.5, hair, 3, 1.4);
  } else if (look.hairStyle === 'ponytail') {
    if (view === 'back') {
      rectInk(ctx, -1.8, cy + 1, 3.6, 12, hair, 2, 1.3);
    } else {
      ellipseInk(ctx, -8.6, cy + 3, 2.6, 5, hair, 1.3);
    }
  }
}

function drawHeadAccessory(ctx: Ctx, look: Character, view: View, cy: number): void {
  const colour = look.accessoryColour;
  const cx = view === 'side' ? 0.6 : 0;
  if (look.accessory === 'beanie') {
    ctx.beginPath();
    ctx.arc(cx, cy - 1, 8.2, Math.PI, 0);
    ctx.closePath();
    fillInk(ctx, colour, 1.5);
    rectInk(ctx, cx - 8.4, cy - 2.6, 16.8, 3.2, colour, 1.5, 1.4);
    ellipseInk(ctx, cx, cy - 9.6, 2.1, 2.1, colour, 1.2);
  } else if (look.accessory === 'headphones') {
    ctx.beginPath();
    ctx.arc(cx, cy - 0.5, 8.6, Math.PI * 1.05, Math.PI * 1.95);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    if (view === 'side') {
      ellipseInk(ctx, cx, cy + 1, 3, 3.6, colour, 1.2);
    } else {
      ellipseInk(ctx, cx - 8.2, cy + 1, 2.4, 3.4, colour, 1.2);
      ellipseInk(ctx, cx + 8.2, cy + 1, 2.4, 3.4, colour, 1.2);
    }
  }
}

function drawHoodUp(ctx: Ctx, look: Character, view: View, cy: number): void {
  const cx = view === 'side' ? 0.6 : 0;
  ctx.beginPath();
  ctx.moveTo(cx - 9, cy + 6);
  ctx.quadraticCurveTo(cx - 10, cy - 10, cx, cy - 11.6);
  ctx.quadraticCurveTo(cx + 10, cy - 10, cx + 9, cy + 6);
  ctx.lineTo(cx + 5, cy + 7);
  if (view === 'front') {
    ctx.quadraticCurveTo(cx + 6, cy - 6, cx, cy - 6.5);
    ctx.quadraticCurveTo(cx - 6, cy - 6, cx - 5, cy + 7);
  } else {
    ctx.lineTo(cx - 5, cy + 7);
  }
  ctx.closePath();
  fillInk(ctx, look.cloak, 1.6);
  if (view === 'front') {
    ctx.fillStyle = '#0e0a0f';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 0.5, 4.8, 5.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2b45a';
    ctx.fillRect(cx - 3, cy - 0.5, 1.6, 1.6);
    ctx.fillRect(cx + 1.4, cy - 0.5, 1.6, 1.6);
  }
}

function drawArms(ctx: Ctx, look: Character, s: FigureState, view: View, behind: boolean): void {
  // In side view the far arm is drawn behind the body, the near arm in front. Other views draw both in front.
  if (view !== 'side' && behind) {
    return;
  }
  const swing = s.walking ? Math.sin(s.time * 9) * 3 : 0;
  const t = s.time;
  const sleeve = look.cloak;
  const hand = look.skin;
  const arm = (x1: number, y1: number, x2: number, y2: number): void => {
    line(ctx, x1, y1, x2, y2, INK, 4);
    line(ctx, x1, y1, x2, y2, sleeve, 2.3);
    ellipseInk(ctx, x2, y2, 1.7, 1.7, hand, 1);
  };

  const sides: number[] = view === 'side' ? [behind ? -1 : 1] : [-1, 1];
  for (const side of sides) {
    const shoulderX = view === 'side' ? 0 : side * 6;
    const shoulderY = -15;
    const sitDrop = 0;
    switch (s.pose) {
      case 'type': {
        const tap = Math.sin(t * 14 + (side > 0 ? 0 : 2)) * 0.8;
        if (view === 'front') {
          arm(shoulderX, shoulderY, side * 3.4, 4 + tap + sitDrop);
        } else if (view === 'back') {
          arm(shoulderX, shoulderY, side * 7.4, -17 - tap);
        } else {
          arm(0, shoulderY, 6.5, -9 + tap);
        }
        break;
      }
      case 'think':
        if (side > 0 || view === 'side') {
          arm(shoulderX, shoulderY, view === 'side' ? 5 : 3.2, -19.4);
        } else {
          arm(shoulderX, shoulderY, -7, -8);
        }
        break;
      case 'read':
        if (view === 'front') {
          arm(shoulderX, shoulderY, side * 3.4, -10);
        } else if (view === 'back') {
          arm(shoulderX, shoulderY, side * 8, -17);
        } else {
          arm(0, shoulderY, 6, -11);
        }
        break;
      case 'run':
        if (side > 0 || view === 'side') {
          arm(shoulderX, shoulderY, view === 'side' ? 9 + Math.sin(t * 6) * 1.2 : 8, -13);
        } else {
          arm(shoulderX, shoulderY, -7, -8);
        }
        break;
      case 'pickup':
        if (side > 0 || view === 'side') {
          arm(shoulderX, shoulderY, view === 'side' ? 6 : 7.5, -25.5 + Math.sin(t * 5) * 0.8);
        } else {
          arm(shoulderX, shoulderY, -7, -8);
        }
        break;
      case 'hop':
        arm(shoulderX, shoulderY, view === 'side' ? 5 : side * 9.4, -27 + Math.sin(t * 12 + side) * 1.2);
        break;
      case 'slump':
        arm(shoulderX, shoulderY, view === 'side' ? 1 : side * 5.6, -7.6);
        break;
      default: {
        const lantern = s.carry === 'lantern-green' || s.carry === 'lantern-rose' || s.carry === 'lantern-violet';
        if (lantern && (side > 0 || view === 'side')) {
          arm(shoulderX, shoulderY, view === 'side' ? 6.5 : 9, -11.5);
        } else if (s.carry === 'note' && (side > 0 || view === 'side')) {
          arm(shoulderX, shoulderY, view === 'side' ? 6 : 8, -11);
        } else {
          const lift = side > 0 ? -swing : swing;
          arm(shoulderX, shoulderY, view === 'side' ? lift * 0.8 : side * 7.4, -8 + (view === 'side' ? 0 : lift * 0.2));
        }
      }
    }
  }
}

function drawCarry(ctx: Ctx, look: Character, s: FigureState, view: View): void {
  if (s.carry === 'none') {
    if (look.accessory === 'lantern' && s.pose === 'idle') {
      // A tiny lantern hangs from the free hand.
      const lx = view === 'side' ? -5 : view === 'front' ? -8.4 : 8.4;
      const sway = s.walking ? Math.sin(s.time * 9) * 0.8 : 0;
      line(ctx, lx, -9, lx + sway, -7.5, INK, 1);
      rectInk(ctx, lx - 2.2 + sway, -7.6, 4.4, 5.6, '#f2b45a', 1, 1.1);
    }
    return;
  }
  const hx = view === 'side' ? 6.5 : view === 'front' ? 9 : -9;
  if (s.carry === 'note') {
    rectInk(ctx, hx - 2, -15.5, 5, 6.5, '#f5ead2', 0.6, 1.1);
    line(ctx, hx - 1, -13.5, hx + 2, -13.5, 'rgba(43,29,20,0.5)', 0.7);
    line(ctx, hx - 1, -11.8, hx + 1.4, -11.8, 'rgba(43,29,20,0.5)', 0.7);
    return;
  }
  const glass = s.carry === 'lantern-green' ? '#86e3b4' : s.carry === 'lantern-violet' ? '#b9aaff' : '#ff8da2';
  const sway = s.walking ? Math.sin(s.time * 9) * 0.8 : 0;
  line(ctx, hx, -11.5, hx + sway, -9.5, INK, 1.2);
  rectInk(ctx, hx - 3 + sway, -9.5, 6, 8, glass, 1.4, 1.4);
  line(ctx, hx - 3 + sway, -9.5, hx + 3 + sway, -9.5, INK, 1.6);
  if (s.carry === 'lantern-violet') {
    // A "?" in ink inside the glass: a hook, a stem and a dot. No text, so no font.
    const cx = hx + sway;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, -7.1, 1.25, Math.PI, Math.PI * 2.5);
    ctx.stroke();
    line(ctx, cx, -5.85, cx, -5, INK, 0.9);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(cx, -3.4, 0.55, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fillRect(hx - 1.6 + sway, -7.8, 1.2, 3);
}

/**
 * The violet ghost sheet. `lift` raises it from 0 to 1 and fades it, for the hood reveal.
 * Feet at (0, 0), like a figure.
 */
export function drawGhostSheet(ctx: Ctx, time: number, lift: number, alpha: number, bob: boolean): void {
  const wobble = bob ? Math.sin(time * 2.4) : 0;
  const rise = lift * 26;
  ctx.save();
  ctx.globalAlpha = ctx.globalAlpha * alpha * (1 - lift * 0.9);
  ctx.translate(0, -4 - rise + wobble * 1.6);
  drawGlow(ctx, 0, -17, 26, '#b9aaff', 0.55);
  const gradient = ctx.createLinearGradient(0, -34, 0, 4);
  gradient.addColorStop(0, '#f6f2ff');
  gradient.addColorStop(1, '#c4b6f2');
  ctx.beginPath();
  ctx.moveTo(-10, 2);
  ctx.quadraticCurveTo(-13, -30, 0, -35);
  ctx.quadraticCurveTo(13, -30, 10, 2);
  // Wavy hem.
  const waves = 5;
  for (let i = 0; i < waves; i += 1) {
    const x1 = 10 - (20 * (i + 0.5)) / waves;
    const x2 = 10 - (20 * (i + 1)) / waves;
    ctx.quadraticCurveTo(x1, 2 + (i % 2 === 0 ? 5 : -1) + wobble * 0.8, x2, 2);
  }
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#2a2140';
  ctx.lineJoin = 'round';
  ctx.stroke();
  // Eye holes and a small mouth.
  ctx.fillStyle = '#2a2140';
  ctx.beginPath();
  ctx.ellipse(-3.6, -22, 1.8, 2.6, 0, 0, Math.PI * 2);
  ctx.ellipse(3.6, -22, 1.8, 2.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, -15.5, 1.5, 2.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
