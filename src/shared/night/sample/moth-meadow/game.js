// Moth Meadow: the reference night game. A calm sandbox with no goal, no score and no way to lose.
// It shows every part of the game API: canvas, save and load, reducedMotion, pause and resume, input, sound.
export function create(api) {
  const W = api.width;
  const H = api.height;
  const P = api.palette;
  const ctx = api.canvas.getContext('2d');
  const MAX_LANTERNS = 12;
  const MOTHS = 9;

  let lanterns = [];
  let cursor = { x: W / 2, y: H / 2 };
  let paused = false;
  let lastStamp = 0;
  let clock = 0;
  let touched = false;

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  // Restore the last night's lanterns. The saved value can be anything, so check its shape.
  const saved = api.load();
  if (saved && typeof saved === 'object' && Array.isArray(saved.lanterns)) {
    for (const l of saved.lanterns.slice(0, MAX_LANTERNS)) {
      if (l && Number.isFinite(l.x) && Number.isFinite(l.y)) {
        lanterns.push({ x: clamp(l.x, 16, W - 16), y: clamp(l.y, 44, H - 28) });
      }
    }
    touched = lanterns.length > 0;
  }

  // The moths start in the same places every time (a small seeded sequence), so the field is the same each visit.
  let seed = 7;
  function rnd() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const moths = [];
  for (let i = 0; i < MOTHS; i += 1) {
    moths.push({
      x: 40 + rnd() * (W - 80),
      y: 60 + rnd() * (H - 120),
      angle: rnd() * Math.PI * 2,
      spin: (0.5 + rnd() * 0.7) * (rnd() < 0.5 ? -1 : 1),
      radius: 22 + rnd() * 30,
      phase: rnd() * Math.PI * 2,
    });
  }

  function persist() {
    api.save({ lanterns, cursor });
  }

  function lanternAt(x, y) {
    for (let i = lanterns.length - 1; i >= 0; i -= 1) {
      const dx = lanterns[i].x - x;
      const dy = lanterns[i].y - y;
      if (dx * dx + dy * dy < 18 * 18) return i;
    }
    return -1;
  }

  function toggleAt(x, y) {
    touched = true;
    const hit = lanternAt(x, y);
    if (hit >= 0) {
      lanterns.splice(hit, 1);
      api.sound.click();
    } else {
      if (lanterns.length >= MAX_LANTERNS) lanterns.shift();
      lanterns.push({ x: clamp(x, 16, W - 16), y: clamp(y, 44, H - 28) });
      api.sound.chime();
    }
    persist();
  }

  api.onPause(() => {
    paused = true;
  });
  api.onResume(() => {
    paused = false;
    lastStamp = 0;
  });

  api.on('pointerdown', (e) => {
    if (e.x < 0 || e.y < 0 || e.x > W || e.y > H) return;
    cursor = { x: e.x, y: e.y };
    toggleAt(e.x, e.y);
  });
  api.on('pointermove', (e) => {
    if (e.x >= 0 && e.y >= 0 && e.x <= W && e.y <= H) cursor = { x: e.x, y: e.y };
  });
  api.on('keydown', (e) => {
    const step = 14;
    if (e.key === 'ArrowLeft') cursor.x = clamp(cursor.x - step, 8, W - 8);
    else if (e.key === 'ArrowRight') cursor.x = clamp(cursor.x + step, 8, W - 8);
    else if (e.key === 'ArrowUp') cursor.y = clamp(cursor.y - step, 8, H - 8);
    else if (e.key === 'ArrowDown') cursor.y = clamp(cursor.y + step, 8, H - 8);
    else if (e.key === ' ' || e.key === 'Enter') toggleAt(cursor.x, cursor.y);
    else if ((e.key === 'u' || e.key === 'Backspace') && lanterns.length > 0) {
      lanterns.pop();
      touched = true;
      api.sound.click();
      persist();
    }
  });

  function homeOf(m) {
    let best = -1;
    let bestD = 1e9;
    for (let i = 0; i < lanterns.length; i += 1) {
      const dx = lanterns[i].x - m.x;
      const dy = lanterns[i].y - m.y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  function update(dt) {
    const still = api.reducedMotion;
    if (!still) clock += dt;
    for (const m of moths) {
      if (!still) m.angle += m.spin * dt * 0.8;
      const home = homeOf(m);
      let tx;
      let ty;
      if (home >= 0) {
        const l = lanterns[home];
        const r = m.radius + (still ? 0 : Math.sin(clock * 0.7 + m.phase) * 6);
        tx = l.x + Math.cos(m.angle) * r;
        ty = l.y + Math.sin(m.angle) * r * 0.62 - 6;
      } else {
        tx = W / 2 + Math.sin(clock * 0.21 * m.spin + m.phase) * (W * 0.38);
        ty = H / 2 + Math.sin(clock * 0.17 + m.phase * 2) * (H * 0.3);
      }
      const ease = still ? 1 : Math.min(1, dt * 1.8);
      m.x += (tx - m.x) * ease;
      m.y += (ty - m.y) * ease;
    }
  }

  function drawField() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, P.ink2);
    g.addColorStop(1, P.ink);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // A pale moon and a few blades of grass, drawn once per frame (cheap).
    ctx.fillStyle = 'rgba(239,228,204,0.10)';
    ctx.beginPath();
    ctx.arc(W - 74, 62, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(147,226,182,0.16)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 34; i += 1) {
      const gx = (i * 53 + 17) % W;
      const gy = H - 20 - ((i * 29) % 70);
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + ((i % 3) - 1) * 4, gy - 10 - (i % 4) * 3);
      ctx.stroke();
    }
  }

  function drawLantern(l, flick) {
    const glow = ctx.createRadialGradient(l.x, l.y, 2, l.x, l.y, 52);
    glow.addColorStop(0, 'rgba(242,180,90,' + (0.5 * flick).toFixed(3) + ')');
    glow.addColorStop(1, 'rgba(242,180,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(l.x - 54, l.y - 54, 108, 108);
    ctx.fillStyle = P.outline;
    ctx.fillRect(l.x - 7, l.y - 9, 14, 18);
    ctx.fillStyle = P.candle;
    ctx.fillRect(l.x - 5, l.y - 7, 10, 14);
    ctx.fillStyle = P.bone;
    ctx.fillRect(l.x - 2, l.y - 4, 4, 8);
    ctx.strokeStyle = P.brass;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(l.x - 7, l.y - 9);
    ctx.lineTo(l.x, l.y - 15);
    ctx.lineTo(l.x + 7, l.y - 9);
    ctx.stroke();
  }

  function drawMoth(m) {
    const flap = api.reducedMotion ? 0.7 : 0.45 + 0.55 * Math.abs(Math.sin(clock * 11 + m.phase));
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.fillStyle = P.bone2;
    ctx.strokeStyle = P.outline;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(-4 * flap, 0, 5 * flap, 3.2, -0.3, 0, Math.PI * 2);
    ctx.ellipse(4 * flap, 0, 5 * flap, 3.2, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = P.muted;
    ctx.fillRect(-1, -3, 2, 6);
    ctx.restore();
  }

  function drawCursor() {
    ctx.strokeStyle = 'rgba(214,178,110,0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cursor.x, cursor.y, 11, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawText() {
    ctx.fillStyle = P.brass;
    ctx.font = '600 20px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText('Moth Meadow', 16, 30);
    ctx.fillStyle = P.muted;
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText(
      touched ? lanterns.length + ' of ' + MAX_LANTERNS + ' lanterns' : 'click to light a lantern  /  arrows and space  /  u takes one back',
      16,
      H - 10,
    );
  }

  function frame(stamp) {
    const dt = lastStamp === 0 ? 0.033 : Math.min(0.1, (stamp - lastStamp) / 1000);
    lastStamp = stamp;
    if (!paused) update(dt);
    drawField();
    for (const l of lanterns) {
      drawLantern(l, api.reducedMotion ? 1 : 0.85 + 0.15 * Math.sin(clock * 5 + l.x));
    }
    for (const m of moths) drawMoth(m);
    drawCursor();
    drawText();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    destroy() {
      paused = true;
    },
  };
}