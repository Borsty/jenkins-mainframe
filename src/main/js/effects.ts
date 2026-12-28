// The effects that need more than a line or two. All of them only draw, they keep no state.

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

const GREEN = '#3dff8f';
const PALE = '#d6ffe6';

/**
 * Energy in a progress bar: light runs through it and lines dance in it, more and more until the build is done.
 * `seed` lets each bar move in its own way.
 */
export function energy(
  ctx: CanvasRenderingContext2D,
  { x, y, w, h }: Area,
  progress: number,
  time: number,
  seed: number,
): void {
  const filled = w * progress;
  if (filled < 2) return;
  const shift = seed % 100;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, filled, h);
  ctx.clip();

  const breath = 0.75 + 0.25 * Math.sin(time * (1.5 + 3.5 * progress) + shift);
  ctx.fillStyle = GREEN;
  ctx.globalAlpha *= (0.14 + 0.2 * progress) * breath;
  ctx.fillRect(x, y, filled, h);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, filled, h);
  ctx.clip();
  const alpha = ctx.globalAlpha;
  const band = Math.min(160, w * 0.45);
  for (let i = 0; i < 2; i++) {
    const at = x - band + ((time * (70 + 260 * progress) + shift * 37 + (i * (w + band)) / 2) % (w + band));
    const light = ctx.createLinearGradient(at, 0, at + band, 0);
    light.addColorStop(0, 'rgba(61, 255, 143, 0)');
    light.addColorStop(0.8, `rgba(150, 255, 200, ${0.12 + 0.38 * progress})`);
    light.addColorStop(1, 'rgba(61, 255, 143, 0)');
    ctx.fillStyle = light;
    ctx.fillRect(at, y, band, h);
  }

  const lines = (w > 200 ? 1 : 0) + 1 + Math.round(2.4 * progress);
  const step = Math.max(5, w / 70);
  ctx.lineJoin = 'round';
  for (let line = 0; line < lines; line++) {
    const speed = (1.5 + 6 * progress) * (line % 2 ? -1 : 1);
    ctx.beginPath();
    for (let dx = 0; dx <= filled + step; dx += step) {
      const wild = 0.35 + (0.65 * dx) / filled; // strongest where the work is done
      const wave =
        Math.sin(dx * 0.045 + time * speed + line * 2.1 + shift) *
        Math.sin(dx * 0.017 - time * speed * 0.6 + line + shift);
      ctx.lineTo(x + dx, y + h / 2 + wave * wild * h * (0.16 + 0.42 * progress));
    }
    ctx.strokeStyle = line % 2 ? PALE : GREEN;
    ctx.globalAlpha = alpha * (0.22 + 0.4 * progress);
    ctx.lineWidth = 1 + progress;
    ctx.stroke();
  }
  ctx.restore();

  // The bright front edge
  ctx.save();
  ctx.fillStyle = PALE;
  const reach = 2 + 9 * progress;
  for (let i = 3; i > 0; i--) {
    ctx.globalAlpha = alpha * (0.12 + 0.2 * progress) * breath;
    ctx.fillRect(x + filled - (reach * i) / 3, y, (reach * i) / 3, h);
  }
  ctx.globalAlpha = alpha * (0.6 + 0.4 * breath);
  ctx.fillRect(x + filled - 2, y, 2, h);
  ctx.restore();
}

/** For builds of unknown length: a light goes to and fro. */
export function scanner(
  ctx: CanvasRenderingContext2D,
  { x, y, w, h }: Area,
  time: number,
  seed: number,
): void {
  const band = w * 0.25;
  const at = x + (w - band) * (0.5 + 0.5 * Math.sin(time * 1.6 + seed));
  const light = ctx.createLinearGradient(at, 0, at + band, 0);
  light.addColorStop(0, 'rgba(61, 255, 143, 0)');
  light.addColorStop(0.5, 'rgba(61, 255, 143, 0.28)');
  light.addColorStop(1, 'rgba(61, 255, 143, 0)');
  ctx.fillStyle = light;
  ctx.fillRect(at, y, band, h);
}

/** A jagged line that looks different 15 times a second. */
export function lightning(
  ctx: CanvasRenderingContext2D,
  from: { x: number; y: number },
  to: { x: number; y: number },
  size: number,
  time: number,
  seed: number,
): void {
  const steps = Math.max(3, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / 18));
  const moment = Math.floor(time * 15);
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const off = i === 0 || i === steps ? 0 : (noise(moment * 31 + i * 7 + seed) - 0.5) * 2 * size;
    const other = i === 0 || i === steps ? 0 : (noise(moment * 17 + i * 13 + seed) - 0.5) * 2 * size;
    ctx.lineTo(from.x + (to.x - from.x) * t + other, from.y + (to.y - from.y) * t + off);
  }
  ctx.stroke();
}

function noise(n: number): number {
  const value = Math.sin(n * 127.1) * 43758.5453;
  return value - Math.floor(value);
}

/** Around a node that is starting: current looks for a way, and a line scans the inside. */
export function charging(ctx: CanvasRenderingContext2D, area: Area, time: number, seed: number): void {
  const { x, y, w, h } = area;
  ctx.save();
  ctx.strokeStyle = GREEN;
  ctx.lineWidth = 2;
  ctx.setLineDash([w * 0.12, w * 0.2]);
  ctx.lineDashOffset = -time * 260;
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([]);
  const scan = y + h * ((time * 0.7 + (seed % 10) / 10) % 1);
  ctx.fillStyle = GREEN;
  ctx.globalAlpha = 0.5;
  ctx.fillRect(x, scan, w, 1.5);
  ctx.globalAlpha = 0.08;
  ctx.fillRect(x, y, w, scan - y);
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1.2;
  const side = Math.floor(time * 3 + seed) % 2 ? x : x + w;
  lightning(ctx, { x: side, y }, { x: side, y: y + h }, 7, time, seed);
  ctx.restore();
}

/** The part of a waking node that can be seen, `t` from 0 to 1: a line that opens like an old screen. */
export function opening({ x, y, w, h }: Area, t: number): Area {
  const wide = easeOut(Math.min(1, t / 0.22));
  const high = Math.max(3 / h, easeOut(Math.max(0, Math.min(1, (t - 0.18) / 0.3))));
  return { x: x + (w * (1 - wide)) / 2, y: y + (h * (1 - high)) / 2, w: w * wide, h: h * high };
}

/** Light and current over a waking node. */
export function awakening(
  ctx: CanvasRenderingContext2D,
  area: Area,
  slots: Area[],
  t: number,
  time: number,
  seed: number,
): void {
  const open = opening(area, t);
  ctx.save();
  ctx.fillStyle = PALE;
  ctx.globalAlpha = Math.max(0, 0.9 - t * 1.6);
  ctx.fillRect(open.x, open.y, open.w, open.h);
  // One executor after the other lights up
  slots.forEach((slot, i) => {
    const since = t - 0.42 - (0.4 * i) / slots.length;
    if (since < 0) return;
    ctx.fillStyle = GREEN;
    ctx.globalAlpha = Math.max(0, 0.75 - since * 3.2);
    ctx.fillRect(slot.x, slot.y, slot.w, slot.h);
  });
  ctx.strokeStyle = PALE;
  ctx.lineWidth = 1.6;
  ctx.globalAlpha = Math.max(0, 1 - t);
  const right = open.x + open.w;
  const bottom = open.y + open.h;
  lightning(ctx, { x: open.x, y: open.y }, { x: right, y: open.y }, 12 * (1 - t), time, seed);
  lightning(ctx, { x: open.x, y: bottom }, { x: right, y: bottom }, 12 * (1 - t), time, seed + 5);
  ctx.restore();
}

function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}
