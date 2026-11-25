// A familiar's portrait. It uses the same drawFigure as the canvas, so the dossier shows the
// character the player sees at the table. The figure is drawn once for each session id.

import { useEffect, useRef } from 'react';
import { generateCharacter } from '../../shared/characterGen';
import { withCostume } from '../../shared/costumes';
import { drawFigure } from '../engine/characterRenderer';

const SIZE = 76;
const SCALE = 3.6;

export function Portrait({ sessionId, persona = '' }: { sessionId: string; persona?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext('2d');
    if (!node || !ctx) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    node.width = Math.round(SIZE * ratio);
    node.height = Math.round(SIZE * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);
    const glow = ctx.createRadialGradient(SIZE / 2, SIZE * 0.55, 4, SIZE / 2, SIZE * 0.55, SIZE * 0.7);
    glow.addColorStop(0, '#4a3322');
    glow.addColorStop(1, '#150f13');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.save();
    ctx.translate(SIZE / 2, SIZE - 8);
    ctx.scale(SCALE, SCALE);
    drawFigure(ctx, withCostume(generateCharacter(sessionId), persona), {
      facing: 'south',
      pose: 'idle',
      carry: 'none',
      seated: 0,
      walking: false,
      time: 0,
      blink: false,
      bob: false,
    });
    ctx.restore();
  }, [sessionId, persona]);

  return (
    <span className="portrait">
      <canvas ref={canvas} width={SIZE} height={SIZE} style={{ width: SIZE, height: SIZE }} aria-hidden="true" />
    </span>
  );
}
