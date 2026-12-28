// Draws the snapshots. Everything is laid out for a height of 1080 and scaled to the screen.
import { awakening, charging, energy, opening, scanner } from './effects.ts';
import type { Build, BuildEvent, BuildNode, Planned, Running, Snapshot, Target, Waiting } from './model.ts';

const GREEN = '#3dff8f';
const AMBER = '#ffc247';
const RED = '#ff5566';
const CYAN = '#4fd8ff';
const TEXT = '#d2ffe4';
const MUTED = '#6fae8a';
const LINE = '#1b5a3a';
const PANEL = '#07150e';

const FONT = "ui-monospace, 'DejaVu Sans Mono', Menlo, Consolas, monospace";
const TOP = 150;
const TICKER_LINES = 4;
const TICKER_HEIGHT = 150;
const WAKE_SECONDS = 2.2;
const BOOT_LINES = ['connecting', 'loading agent', 'checking workspace', 'charging executors'];
const MOST_SPARKS = 400;
const MOST_PLANNED = 4;
const PLANNED_ROW = 32;
const CELLS_PER_LINE = 4;
const COMET_SECONDS = 0.9;

const EVENT_LOOK: Record<BuildEvent['kind'], { color: string; sign: string }> = {
  info: { color: MUTED, sign: '·' },
  waiting: { color: AMBER, sign: '‖' },
  success: { color: GREEN, sign: '✓' },
  failure: { color: RED, sign: '✕' },
  fixed: { color: CYAN, sign: '✓' },
};

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Point {
  x: number;
  y: number;
}
interface Place extends Rect {
  column: 'planned' | 'waiting' | 'running';
  /** Seconds since it appeared, negative while its comet is still on the way. */
  age: number;
}
interface Comet {
  from: Point;
  to: Point;
  color: string;
  age: number;
}
interface Spark extends Point {
  vx: number;
  vy: number;
  age: number;
  color: string;
}
interface Rack {
  node: BuildNode;
  rect: Rect;
  slots: Rect[];
  dense: boolean;
}
interface Flash {
  rect: Rect;
  color: string;
  text: string;
  age: number;
}

export class Scene {
  effects = true;
  /** Why there is no new data, empty if all is well. */
  trouble = '';
  private readonly ctx: CanvasRenderingContext2D;
  private snap!: Snapshot;
  private received = 0;
  private time = 0;
  private width = 1920;
  private charWidth = 0.6;
  private readonly places = new Map<string, Place>();
  private comets: Comet[] = [];
  private sparks: Spark[] = [];
  private flashes: Flash[] = [];
  private ticker: { event: BuildEvent; age: number }[] = [];
  private lastEvent = -1;
  private shake = 0;
  private frameSeconds = 0;
  /** Seconds since each node came online. */
  private readonly awake = new Map<string, number>();
  private glitch = 0;
  private lastShake = -10;

  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  update(snap: Snapshot): void {
    const first = !this.snap;
    this.wake(first ? snap.nodes : this.snap.nodes, snap.nodes);
    this.snap = snap;
    this.received = performance.now();
    const fresh: typeof this.ticker = [];
    for (const event of snap.events) {
      if (event.id <= this.lastEvent) continue;
      this.lastEvent = event.id;
      fresh.push({ event, age: first ? 99 : 0 });
      if (!first) this.celebrate(event);
    }
    // When a lot happens at once, results matter more than stage changes.
    const important = fresh.filter(({ event }) => event.kind !== 'info');
    const lines = fresh.length > TICKER_LINES && important.length ? important : fresh;
    this.ticker = [...this.ticker, ...lines].slice(-TICKER_LINES);
    this.layout(first);
  }

  draw(seconds: number): void {
    this.time += seconds;
    this.frameSeconds = seconds;
    this.resize();
    this.move(seconds);
    const { ctx } = this;
    ctx.fillStyle = '#030806';
    ctx.fillRect(-20, -20, this.width + 40, 1120);
    if (this.effects) this.rain();
    this.header();
    this.links();
    this.plannedRows();
    this.waitingColumn();
    this.runningColumn();
    this.targetColumn();
    this.overlays();
    this.tickerLines();
    if (this.effects && this.shake > 0) this.alarm();
    if (this.effects && this.glitch > 0) this.tear();
  }

  // --- state ---

  /** The server's clock, also between two snapshots. */
  private get now(): number {
    return this.snap.now + performance.now() - this.received;
  }

  private resize(): void {
    const { canvas, ctx } = this;
    const ratio = devicePixelRatio || 1;
    const w = Math.round(canvas.clientWidth * ratio);
    const h = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    // Narrower than 16:9: keep the width and leave the rest of the height empty.
    const scale = Math.min(h / 1080, w / 1600);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#030806';
    ctx.fillRect(0, 0, w, h);
    if (this.effects && this.shake > 0) this.quake(w, h, scale);
    ctx.transform(scale, 0, 0, scale, 0, (h - 1080 * scale) / 2);
    const width = w / scale;
    if (width !== this.width) {
      this.width = width;
      this.layout(true);
    }
    ctx.textBaseline = 'middle';
    ctx.font = `100px ${FONT}`;
    this.charWidth = ctx.measureText('M').width / 100;
  }

  /** The whole picture jumps and tilts, and calms down again. */
  private quake(w: number, h: number, scale: number): void {
    const { ctx, time } = this;
    const strength = this.shake ** 2;
    const jump = 16 * strength * scale;
    ctx.translate(w / 2, h / 2);
    ctx.rotate(Math.sin(time * 47) * 0.011 * strength);
    ctx.translate(
      -w / 2 + (Math.sin(time * 71) + Math.sin(time * 113)) * jump,
      -h / 2 + (Math.sin(time * 83) + Math.sin(time * 127)) * jump * 0.7,
    );
  }

  /** Red light from the edges, once and fading. It does not flicker. */
  private alarm(): void {
    const { ctx, width } = this;
    const light = ctx.createRadialGradient(width / 2, 540, 420, width / 2, 540, width * 0.62);
    light.addColorStop(0, 'rgba(255, 40, 60, 0)');
    light.addColorStop(1, `rgba(255, 40, 60, ${0.5 * this.shake})`);
    ctx.fillStyle = light;
    ctx.fillRect(-60, -60, width + 120, 1200);
  }

  private wake(before: BuildNode[], now: BuildNode[]): void {
    const online = new Set(before.filter((n) => n.online).map((n) => n.name));
    for (const node of now) if (node.online && !online.has(node.name)) this.awake.set(node.name, 0);
  }

  private celebrate(event: BuildEvent): void {
    const place = event.build ? this.places.get(event.build) : undefined;
    const { color, sign } = EVENT_LOOK[event.kind];
    if (event.kind !== 'success' && event.kind !== 'failure' && event.kind !== 'fixed') return;
    if (place) {
      const { x, y, w, h } = place;
      const text = `${sign} ${event.text}`;
      this.flashes.push({ rect: { x, y, w, h }, color, text, age: 0 });
      const count = event.kind === 'success' ? 10 : 46;
      for (let i = 0; this.effects && i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 60 + Math.random() * 320;
        const [vx, vy] = [Math.cos(angle) * speed, Math.sin(angle) * speed];
        this.sparks.push({ x: x + Math.random() * w, y: y + h / 2, vx, vy, age: 0, color });
      }
    }
    // Never more often than every four seconds: flicker can trigger seizures.
    if (this.time - this.lastShake < 4) return;
    if (event.kind === 'failure') this.shake = 1;
    else if (event.kind === 'fixed') this.glitch = 1;
    else return;
    this.lastShake = this.time;
  }

  private move(seconds: number): void {
    this.shake = Math.max(0, this.shake - seconds * 0.9);
    this.glitch = Math.max(0, this.glitch - seconds * 2);
    for (const place of this.places.values()) place.age += seconds;
    for (const line of this.ticker) line.age += seconds;
    for (const [name, age] of this.awake) {
      if (age > WAKE_SECONDS) this.awake.delete(name);
      else this.awake.set(name, age + seconds);
    }
    for (const list of [this.comets, this.sparks, this.flashes]) for (const item of list) item.age += seconds;
    for (const s of this.sparks) {
      s.x += s.vx * seconds;
      s.y += s.vy * seconds;
      s.vx *= 1 - 2 * seconds;
      s.vy = s.vy * (1 - 2 * seconds) + 160 * seconds;
    }
    this.comets = this.comets.filter((c) => c.age < COMET_SECONDS + 0.3);
    this.sparks = this.sparks.filter((s) => s.age < 1.2);
    this.flashes = this.flashes.filter((f) => f.age < 2.2);
    // Cards slide to their place
    const pull = 1 - Math.exp(-seconds * 7);
    for (const [id, target] of this.goals) {
      const place = this.places.get(id)!;
      place.x += (target.x - place.x) * pull;
      place.y += (target.y - place.y) * pull;
      place.w = target.w;
      place.h = target.h;
    }
  }

  // --- layout ---

  private readonly goals = new Map<string, Rect>();
  private racks: Rack[] = [];
  private hiddenNodes = 0;
  private shownWaiting: Waiting[] = [];
  private shownPlanned: Planned[] = [];

  private get columns() {
    const w = this.width;
    const at = (from: number, to: number) => ({ x: w * from, w: w * (to - from) });
    return { waiting: at(0.022, 0.36), running: at(0.43, 0.77), targets: at(0.85, 0.978) };
  }

  private get bottom(): number {
    return 1080 - TICKER_HEIGHT - 20;
  }

  private layout(immediately: boolean): void {
    if (!this.snap) return;
    const { waiting, running } = this.columns;
    const seen = new Map<string, { rect: Rect; column: Place['column']; job: string }>();

    // The schedule comes below the queue, and makes room when much waits.
    const all = this.snap.waiting;
    const cards = (rows: number) => Math.floor((this.bottom - TOP - plannedHeight(rows)) / 82);
    const most = Math.min(MOST_PLANNED, this.snap.planned.length);
    const rows = all.length > cards(most) ? Math.min(2, most) : most;
    this.shownPlanned = this.snap.planned.slice(0, rows);
    this.shownPlanned.forEach((p, i) => {
      const y = this.bottom - (rows - i) * PLANNED_ROW;
      seen.set(`plan:${p.job}`, { rect: { ...waiting, y, h: PLANNED_ROW }, column: 'planned', job: p.job });
    });

    const fits = cards(rows);
    this.shownWaiting = all.slice(0, all.length > fits ? fits - 1 : fits);
    this.shownWaiting.forEach((b, i) =>
      seen.set(b.id, { rect: { ...waiting, y: TOP + i * 82, h: 72 }, column: 'waiting', job: b.job }),
    );

    this.layoutRacks(running);
    for (const rack of this.racks)
      rack.node.executors.forEach((b, i) => {
        if (b) seen.set(b.id, { rect: rack.slots[i], column: 'running', job: b.job });
      });

    this.goals.clear();
    for (const [id, { rect, column, job }] of seen) {
      this.goals.set(id, rect);
      const old = this.places.get(id);
      if (old && old.column === column) {
        if (immediately) Object.assign(old, rect);
        continue;
      }
      const place: Place = { ...rect, column, age: immediately ? 9 : 0 };
      if (!immediately && column !== 'planned') {
        const from = old ?? this.origin(job, waiting);
        const color = column === 'waiting' ? AMBER : GREEN;
        const back = old?.column === 'running'; // from an executor to the queue again
        const start = { x: back ? from.x : from.x + from.w, y: from.y + from.h / 2 };
        const end = { x: back ? rect.x + rect.w : rect.x, y: rect.y + rect.h / 2 };
        if (this.effects) {
          this.comets.push({ from: start, to: end, color, age: 0 });
          place.age = -COMET_SECONDS;
        }
      }
      this.places.set(id, place);
    }
    for (const id of this.places.keys()) if (!seen.has(id)) this.places.delete(id);
  }

  /** Where a new build comes from: its row in the schedule, or the edge of the queue for a commit. */
  private origin(job: string, waiting: { x: number }): Rect {
    const row = this.places.get(`plan:${job}`);
    if (row) return { ...row, w: 0 };
    return { x: waiting.x - 60, y: TOP + Math.random() * 400, w: 0, h: 0 };
  }

  private layoutRacks({ x, w }: { x: number; w: number }): void {
    const { nodes } = this.snap;
    const height = this.bottom - TOP;
    const executors = nodes.reduce((sum, n) => sum + n.executors.length, 0);
    const slot = Math.min(62, (height - nodes.length * 48) / Math.max(1, executors));
    this.racks = [];
    this.hiddenNodes = 0;
    if (slot >= 44) {
      let y = TOP;
      for (const node of nodes) {
        const h = 34 + node.executors.length * slot;
        const slots = node.executors.map((_, i) => ({
          x: x + 8,
          y: y + 30 + i * slot,
          w: w - 16,
          h: slot - 6,
        }));
        this.racks.push({ node, rect: { x, y, w, h }, slots, dense: false });
        y += h + 14;
      }
      return;
    }
    // Many executors: small cells, one line or more for each node
    const linesOf = (node: BuildNode) => Math.max(1, Math.ceil(node.executors.length / CELLS_PER_LINE));
    const lines = nodes.reduce((sum, n) => sum + linesOf(n), 0);
    const line = Math.max(16, Math.min(44, height / lines));
    const most = Math.min(CELLS_PER_LINE, Math.max(...nodes.map((n) => n.executors.length)));
    const cell = (w - 80) / most;
    let y = TOP;
    for (const node of nodes) {
      const h = linesOf(node) * line;
      if (y + h > this.bottom + 1) {
        this.hiddenNodes++;
        continue;
      }
      const top = y;
      const slots = node.executors.map((_, i) => ({
        x: x + 80 + (i % CELLS_PER_LINE) * cell,
        y: top + Math.floor(i / CELLS_PER_LINE) * line,
        w: cell - 5,
        h: line - 5,
      }));
      this.racks.push({ node, rect: { x, y, w, h: line - 5 }, slots, dense: true });
      y += h;
    }
  }

  // --- drawing helpers ---

  private text(
    text: string,
    x: number,
    y: number,
    size: number,
    color: string,
    room = Infinity,
    right = false,
    halo = false,
  ): void {
    const { ctx } = this;
    const max = Math.floor(room / (size * this.charWidth) + 0.01);
    if (max < 2) return;
    const shown = text.length > max ? text.slice(0, max - 1) + '…' : text;
    ctx.font = `${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = right ? 'right' : 'left';
    if (halo) {
      ctx.strokeStyle = '#04120b';
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.strokeText(shown, x, y);
    }
    ctx.fillText(shown, x, y);
  }

  private widthOf(text: string, size: number): number {
    return text.length * size * this.charWidth;
  }

  private box({ x, y, w, h }: Rect, stroke: string, fill = PANEL): void {
    const { ctx } = this;
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, w, h);
  }

  private alpha(value: number, paint: () => void): void {
    const { ctx } = this;
    const before = ctx.globalAlpha;
    ctx.globalAlpha = before * Math.max(0, Math.min(1, value));
    paint();
    ctx.globalAlpha = before;
  }

  private curve(a: Point, b: Point): void {
    const bend = Math.max(40, Math.abs(b.x - a.x) / 2);
    this.ctx.beginPath();
    this.ctx.moveTo(a.x, a.y);
    this.ctx.bezierCurveTo(a.x + bend, a.y, b.x - bend, b.y, b.x, b.y);
  }

  private dot(p: Point, radius: number, color: string): void {
    const { ctx } = this;
    ctx.fillStyle = color;
    this.alpha(0.22, () => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius * 2.6, 0, 7);
      ctx.fill();
    });
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, 7);
    ctx.fill();
  }

  // --- parts of the picture ---

  private rain(): void {
    const busy = this.snap.nodes.flatMap((n) => n.executors).filter(Boolean).length;
    const strength = busy <= 2 ? 0.17 : 0.06;
    const words = this.snap.events.map((e) => e.text.split(' ')[0]);
    if (!words.length) return;
    const step = 34;
    const { ctx } = this;
    ctx.font = `17px ${FONT}`;
    ctx.fillStyle = GREEN;
    ctx.textAlign = 'left';
    for (let i = 0; i * step < this.width; i++) {
      const word = words[(i * 7) % words.length] + '   ';
      const speed = 3 + ((i * 37) % 11) * 0.7;
      const head = (this.time * speed + i * 17) % 75;
      for (let k = 0; k < 13; k++) {
        const row = Math.floor(head) - k;
        if (row < 0) continue;
        ctx.globalAlpha = strength * (1 - k / 13);
        ctx.fillText(word[row % word.length], i * step, row * 20);
      }
    }
    ctx.globalAlpha = 1;
  }

  private header(): void {
    const { ctx, snap } = this;
    const { waiting, running, targets } = this.columns;
    if (this.effects) {
      ctx.shadowColor = GREEN;
      ctx.shadowBlur = 24;
    }
    this.text('JENKINS//MAINFRAME', waiting.x, 48, 34, GREEN);
    ctx.shadowBlur = 0;
    const cursor = waiting.x + this.widthOf('JENKINS//MAINFRAME ', 34);
    if (this.time % 1.2 < 0.7) {
      ctx.fillStyle = GREEN;
      ctx.fillRect(cursor - 10, 33, 16, 30);
    }

    const executors = snap.nodes.filter((n) => n.online).flatMap((n) => n.executors);
    const busy = executors.filter(Boolean).length;
    const longest = snap.waiting[0];
    const note = longest ? `waiting, longest ${duration(this.now - longest.since)}` : 'waiting';
    const end = this.count(cursor + 60, `${snap.waiting.length}`, note, snap.waiting.length ? AMBER : MUTED);
    this.count(Math.max(running.x, end + 40), `${busy}/${executors.length}`, 'executors busy', GREEN);
    const right = targets.x + targets.w;
    this.text(clock(this.now), right, 42, 34, TEXT, Infinity, true);
    this.text(
      this.trouble || `${snap.viewers} watching`,
      right,
      74,
      15,
      this.trouble ? RED : MUTED,
      Infinity,
      true,
    );

    this.title('WAITING', waiting, 118);
    this.title('RUNNING', running, 118);
    this.title('USING', targets, 118);
  }

  private title(title: string, { x, w }: { x: number; w: number }, y: number): void {
    this.text(title, x, y, 17, MUTED);
    const from = x + this.widthOf(title, 17) + 12;
    this.ctx.fillStyle = LINE;
    this.ctx.fillRect(from, y, x + w - from, 1.5);
  }

  /** Returns where it ends. */
  private count(x: number, value: string, label: string, color: string): number {
    this.text(value, x, 46, 40, color);
    const after = x + this.widthOf(value, 40) + 14;
    this.text(label, after, 52, 16, MUTED);
    return after + this.widthOf(label, 16);
  }

  private links(): void {
    const { ctx } = this;
    const targets = this.targetRects();
    const flows: { from: Point; to: Point; key: number }[] = [];
    for (const { node, rect } of this.racks)
      for (const build of node.executors) {
        const place = build && this.places.get(build.id);
        if (!place || place.age < 0) continue;
        for (const id of build.uses) {
          const to = targets.get(id);
          if (!to) continue;
          const from = { x: Math.max(place.x + place.w, rect.x + rect.w - 8), y: place.y + place.h / 2 };
          flows.push({ from, to: { x: to.x, y: to.y + to.h / 2 }, key: numberOf(build.id + id) });
        }
      }
    const crowded = flows.length > 25;
    for (const { from, to, key } of flows) {
      this.curve(from, to);
      ctx.strokeStyle = CYAN;
      this.alpha(crowded ? 0.05 : 0.1, () => {
        ctx.lineWidth = 9;
        ctx.stroke();
      });
      this.alpha(crowded ? 0.25 : 0.5, () => {
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });
      if (!this.effects) continue;
      for (let i = 0; i < (crowded ? 1 : 3); i++) {
        const t = (this.time * 0.45 + i / 3 + (key % 100) / 100) % 1;
        this.dot(onCurve(from, to, t), 3, CYAN);
      }
    }

    // From a waiting build to the one that has its lock
    for (const build of this.shownWaiting) {
      if (build.kind !== 'lock') continue;
      const [a, b] = [this.places.get(build.id), this.places.get(build.blockedBy[0])];
      if (!a || !b || a.age < 0 || b.age < 0 || b.column !== 'running') continue;
      this.curve({ x: a.x + a.w, y: a.y + a.h / 2 }, { x: this.columns.running.x - 4, y: b.y + b.h / 2 });
      ctx.strokeStyle = AMBER;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 7]);
      ctx.lineDashOffset = this.effects ? this.time * 22 : 0;
      this.alpha(0.75, () => ctx.stroke());
      ctx.setLineDash([]);
    }
  }

  private plannedRows(): void {
    if (!this.shownPlanned.length) return;
    const { waiting } = this.columns;
    this.title('PLANNED', waiting, this.bottom - plannedHeight(this.shownPlanned.length) + 22);
    for (const plan of this.shownPlanned) {
      const place = this.places.get(`plan:${plan.job}`);
      if (!place) continue;
      const left = plan.at - this.now;
      const color = left < 10_000 ? GREEN : MUTED;
      const time = left > 0 ? `in ${duration(left)}` : 'starting';
      const y = place.y + place.h / 2;
      this.text(plan.job, place.x, y, 17, color, place.w - this.widthOf(time, 17) - 20);
      this.text(time, place.x + place.w, y, 17, color, Infinity, true);
    }
  }

  private waitingColumn(): void {
    const { waiting } = this.columns;
    if (!this.snap.waiting.length) this.text('nothing waits', waiting.x, TOP + 20, 18, MUTED);
    for (const build of this.shownWaiting) {
      const place = this.places.get(build.id);
      if (!place || place.age < 0) continue;
      const { x, y, w } = place;
      const waited = this.now - build.since;
      this.alpha(place.age * 4, () => {
        this.box(place, AMBER, '#141005');
        if (this.effects) {
          // The longer it waits, the stronger it pulses
          const strength = Math.min(1, waited / 90_000) * 0.22;
          this.ctx.fillStyle = AMBER;
          this.alpha(strength * (0.5 + 0.5 * Math.sin(this.time * 3)), () =>
            this.ctx.fillRect(x, y, w, place.h),
          );
        }
        const time = duration(waited);
        this.text(`‖ ${title(build)}`, x + 14, y + 23, 20, TEXT, w - 40 - this.widthOf(time, 20));
        this.text(time, x + w - 14, y + 23, 20, AMBER, Infinity, true);
        this.text(build.reason, x + 14, y + 51, 16, AMBER, w - 28);
      });
    }
    const hidden = this.snap.waiting.slice(this.shownWaiting.length);
    if (!hidden.length) return;
    const y = TOP + this.shownWaiting.length * 82;
    this.text(`+ ${hidden.length} more`, waiting.x, y + 18, 20, AMBER);
    this.text(byFolder(hidden), waiting.x, y + 46, 16, MUTED, waiting.w);
  }

  private runningColumn(): void {
    for (const rack of this.racks) {
      const { node, rect, slots } = rack;
      const seed = numberOf(node.name);
      const area = rack.dense ? { ...rect, x: rect.x - 4 } : rect;
      const t = (this.awake.get(node.name) ?? WAKE_SECONDS) / WAKE_SECONDS;
      if (!this.effects || t >= 1) {
        this.rack(rack);
        if (this.effects && node.starting) charging(this.ctx, area, this.time, seed);
        continue;
      }
      const open = opening(area, t);
      this.ctx.save();
      this.ctx.beginPath();
      this.ctx.rect(open.x, open.y, open.w, open.h);
      this.ctx.clip();
      this.rack(rack);
      this.ctx.restore();
      awakening(this.ctx, area, slots, t, this.time, seed);
    }
    const { running } = this.columns;
    if (this.hiddenNodes)
      this.text(`+ ${this.hiddenNodes} more nodes`, running.x, this.bottom + 8, 15, MUTED);
  }

  private rack({ node, rect, slots, dense }: Rack): void {
    if (!dense) this.box(rect, node.online ? LINE : '#3a3a3a', '#040d08');
    const state = node.online ? node.label : node.starting ? 'starting' : 'offline';
    const color = node.online ? TEXT : node.starting ? GREEN : MUTED;
    const y = dense ? rect.y + rect.h / 2 : rect.y + 16;
    this.text(node.name, rect.x + (dense ? 0 : 10), y, dense ? 14 : 16, color, dense ? 76 : 300);
    if (!dense) this.text(state, rect.x + rect.w - 10, y, 15, node.starting ? GREEN : MUTED, 200, true);
    node.executors.forEach((build, i) => {
      const place = build && this.places.get(build.id);
      if (build && place && place.age >= 0)
        this.alpha(place.age * 4, () => this.runningBuild(build, place, dense));
      else if (node.starting && !dense) this.boot(slots[i], i);
      else this.idle(slots[i], node.online, dense);
    });
  }

  /** What a computer says while it starts, typed letter by letter. */
  private boot({ x, y, w, h }: Rect, line: number): void {
    this.ctx.strokeStyle = LINE;
    this.ctx.lineWidth = 1;
    this.ctx.strokeRect(x, y, w, h);
    const text = BOOT_LINES[line % BOOT_LINES.length];
    const typed = this.effects ? Math.floor((this.time * 22 - line * 9) % (text.length + 45)) : text.length;
    this.text('> ' + text.slice(0, Math.max(0, typed)), x + 12, y + h / 2, 15, GREEN, w - 20);
  }

  private idle({ x, y, w, h }: Rect, online: boolean, dense: boolean): void {
    this.ctx.strokeStyle = LINE;
    this.ctx.lineWidth = 1;
    this.alpha(online ? 0.6 : 0.25, () => this.ctx.strokeRect(x, y, w, h));
    if (!dense) this.text(online ? 'idle' : 'offline', x + 12, y + h / 2, 15, '#4d8264');
  }

  private runningBuild(build: Running, place: Place, dense: boolean): void {
    const { ctx } = this;
    const { x, y, w, h } = place;
    const elapsed = this.now - build.started;
    const progress = build.estimated ? Math.min(1, elapsed / build.estimated) : 0;
    const blocks = this.shownWaiting.some((w) => w.kind === 'lock' && w.blockedBy[0] === build.id);
    this.box(place, blocks ? AMBER : GREEN, '#06180f');
    const seed = numberOf(build.id);
    if (!this.effects) {
      ctx.fillStyle = GREEN;
      this.alpha(0.2, () => ctx.fillRect(x, y, w * progress, h));
    } else if (progress > 0) {
      energy(ctx, place, progress, this.time, seed);
      this.emit(x + w * progress, y, h, progress);
    } else {
      scanner(ctx, place, this.time, seed);
    }
    if (dense) {
      if (h >= 14) {
        const fitting = (w - 10) / (build.job.length * this.charWidth);
        this.text(
          build.job,
          x + 6,
          y + h / 2,
          Math.min(14, h - 3, Math.max(11, fitting)),
          TEXT,
          w - 10,
          false,
          true,
        );
      }
      return;
    }
    const time = duration(elapsed);
    const taken = this.widthOf(time, 17) + 36;
    this.text(`▸ ${title(build)}`, x + 12, y + h * 0.32, 18, TEXT, w - taken, false, true);
    this.text(time, x + w - 12, y + h * 0.32, 17, GREEN, Infinity, true, true);
    this.text(build.stage, x + 12, y + h * 0.73, 15, GREEN, w - 130, false, true);
    if (build.viewers) {
      this.eye(x + w - 36, y + h * 0.73);
      this.text(`${build.viewers}`, x + w - 12, y + h * 0.73, 15, CYAN, Infinity, true);
    }
  }

  /** Sparks from the front edge, the more the closer the build is to its end. */
  private emit(x: number, y: number, h: number, progress: number): void {
    if (this.sparks.length > MOST_SPARKS || Math.random() > this.frameSeconds * 14 * progress ** 2) return;
    const color = Math.random() < 0.5 ? GREEN : TEXT;
    const vx = 30 + Math.random() * 130 * progress;
    this.sparks.push({ x, y: y + Math.random() * h, vx, vy: -40 - Math.random() * 90, age: 0.3, color });
  }

  private eye(x: number, y: number): void {
    const { ctx } = this;
    ctx.strokeStyle = CYAN;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(x, y, 9, 5, 0, 0, 7);
    ctx.stroke();
    ctx.fillStyle = CYAN;
    ctx.beginPath();
    ctx.arc(x, y, 2.5, 0, 7);
    ctx.fill();
  }

  private targetRects(): Map<string, Rect> {
    const { x, w } = this.columns.targets;
    const { targets } = this.snap;
    const step = Math.min(96, (this.bottom - TOP) / Math.max(1, targets.length));
    return new Map(targets.map((t, i) => [t.id, { x, y: TOP + i * step, w, h: Math.min(64, step - 6) }]));
  }

  private targetColumn(): void {
    const users = new Map<string, number>();
    for (const node of this.snap.nodes)
      for (const build of node.executors)
        for (const id of build?.uses ?? []) users.set(id, (users.get(id) ?? 0) + 1);
    const rects = this.targetRects();
    for (const target of this.snap.targets)
      this.target(target, rects.get(target.id)!, users.get(target.id) ?? 0);
  }

  private target(target: Target, rect: Rect, users: number): void {
    const { x, y, w, h } = rect;
    this.box(rect, users ? CYAN : LINE, users ? '#061620' : PANEL);
    this.text(target.name, x + 12, y + h * 0.33, 17, users ? TEXT : MUTED, w - 20);
    this.text(target.kind, x + 12, y + h * 0.72, 14, MUTED, w - 60);
    if (users) this.text(`×${users}`, x + w - 12, y + h * 0.72, 16, CYAN, Infinity, true);
  }

  private overlays(): void {
    const { ctx } = this;
    for (const { rect, color, text, age } of this.flashes) {
      this.alpha(Math.min(1, (2.2 - age) * 1.5), () => {
        this.box(rect, color, '#030806');
        ctx.fillStyle = color;
        this.alpha(Math.max(0.15, 0.7 - age), () => ctx.fillRect(rect.x, rect.y, rect.w, rect.h));
        const size = rect.w < 200 ? Math.min(12, rect.h - 3) : 18;
        this.text(text, rect.x + 6, rect.y + rect.h / 2 + 1, size, '#ffffff', rect.w - 10);
      });
    }
    for (const { from, to, color, age } of this.comets) {
      for (let i = 0; i < 16; i++) {
        const t = age / COMET_SECONDS - i * 0.018;
        if (t < 0 || t > 1) continue;
        this.alpha(1 - i / 16, () => this.dot(onCurve(from, to, t * t * (3 - 2 * t)), 6 - i * 0.3, color));
      }
    }
    for (const s of this.sparks) {
      ctx.fillStyle = s.color;
      this.alpha(1 - s.age / 1.2, () => ctx.fillRect(s.x, s.y, 4, 4));
    }
  }

  private tickerLines(): void {
    const { x } = this.columns.waiting;
    const top = 1080 - TICKER_HEIGHT;
    this.ctx.fillStyle = LINE;
    this.ctx.fillRect(x, top, this.width - 2 * x, 1.5);
    this.ticker.forEach(({ event, age }, i) => {
      const { color, sign } = EVENT_LOOK[event.kind];
      const line = `${clock(event.at)}  ${sign} ${event.text}`;
      const shown = this.effects ? line.slice(0, Math.ceil(age * 70)) : line;
      const newest = i === this.ticker.length - 1;
      this.alpha(newest ? 1 : 0.85, () =>
        this.text(shown, x, top + 26 + i * 30, 18, color, this.width * 0.8),
      );
    });
  }

  /** Shifts a few strips of the finished picture sideways. */
  private tear(): void {
    const { ctx, canvas } = this;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < 7; i++) {
      const h = Math.round(canvas.height * (0.01 + 0.03 * Math.random()));
      const y = Math.floor(Math.random() * (canvas.height - h));
      const shift = Math.round((Math.random() - 0.5) * canvas.width * 0.04 * this.glitch);
      ctx.drawImage(canvas, 0, y, canvas.width, h, shift, y, canvas.width, h);
    }
    ctx.restore();
  }
}

/** With its title, 0 if nothing is planned. */
function plannedHeight(rows: number): number {
  return rows ? rows * PLANNED_ROW + 44 : 0;
}

function onCurve(a: Point, b: Point, t: number): Point {
  const bend = Math.max(40, Math.abs(b.x - a.x) / 2);
  const s = 1 - t;
  const mix = (p0: number, p1: number, p2: number, p3: number) =>
    s * s * s * p0 + 3 * s * s * t * p1 + 3 * s * t * t * p2 + t * t * t * p3;
  return { x: mix(a.x, a.x + bend, b.x - bend, b.x), y: mix(a.y, a.y, b.y, b.y) };
}

/** A build in the queue has no number yet. */
function title({ job, number }: Build): string {
  return number ? `${job} #${number}` : job;
}

function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  return s < 3600
    ? `${Math.floor(s / 60)}:${two(s % 60)}`
    : `${Math.floor(s / 3600)} h ${two(Math.floor(s / 60) % 60)} m`;
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-GB');
}

function numberOf(text: string): number {
  let sum = 0;
  for (const c of text) sum = (sum * 31 + c.charCodeAt(0)) % 9973;
  return sum;
}

/** "shop 9 · billing 6", most first */
function byFolder(builds: Waiting[]): string {
  const counts = new Map<string, number>();
  for (const { job } of builds) {
    const folder = job.split('/')[0];
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([name, n]) => `${name} ${n}`)
    .join(' · ');
}
