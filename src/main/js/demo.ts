// An invented Jenkins: makes the snapshots a real server would deliver.
import type { BuildEvent, BuildNode, Snapshot, Target, Waiting } from './model.ts';

export type Load = 'quiet' | 'normal' | 'busy';

interface Stage {
  name: string;
  seconds: number;
  uses?: string[];
  lock?: string;
  /** A question somebody has to answer before the stage starts. */
  input?: string;
}

interface Job {
  name: string;
  label: string;
  stages: Stage[];
  /** Starts by schedule, every so many seconds. */
  every?: number;
}

interface DemoBuild {
  id: string;
  job: Job;
  number: number;
  stage: number;
  since: number;
  started: number;
  /** The input has been answered at this time. */
  answered?: number;
  stageEnds: number;
  place?: { node: DemoNode; slot: number };
  viewers: number;
}

interface DemoNode {
  name: string;
  label: string;
  online: boolean;
  returns: number;
  slots: (DemoBuild | null)[];
}

const TARGETS: Target[] = [
  { id: 'git', kind: 'git', name: 'git.example.com' },
  { id: 'nexus', kind: 'maven', name: 'nexus' },
  { id: 'ecr', kind: 'registry', name: 'ecr / eu-central-1' },
  { id: 'db', kind: 'lock', name: 'test-db' },
  { id: 'nomad-test', kind: 'nomad', name: 'nomad test' },
  { id: 'nomad-prod', kind: 'nomad', name: 'nomad prod' },
  { id: 'apidog', kind: 'tests', name: 'apidog' },
  { id: 's3', kind: 'storage', name: 's3 / reports' },
];

const checkout: Stage = { name: 'Checkout', seconds: 5, uses: ['git'] };
const compile: Stage = { name: 'Build', seconds: 22, uses: ['nexus'] };
const image: Stage = { name: 'Image', seconds: 9, uses: ['ecr'] };
const database: Stage = { name: 'Integration tests', seconds: 20, uses: ['db'], lock: 'test-db' };
const deployTest: Stage = { name: 'Deploy to test', seconds: 14, uses: ['nomad-test', 'ecr'] };
const apiTests: Stage = { name: 'API tests', seconds: 16, uses: ['apidog', 'nomad-test'] };
const deployProd: Stage = {
  name: 'Deploy to prod',
  seconds: 18,
  uses: ['nomad-prod', 'ecr'],
  input: 'Deploy to prod?',
};

const service = (name: string): Job => ({
  name: `${name}/develop`,
  label: 'docker',
  stages: [checkout, compile, database, image, deployTest, apiTests, deployProd],
});
const pullRequest = (name: string): Job => ({
  name,
  label: 'linux',
  stages: [checkout, compile, { name: 'Unit tests', seconds: 18 }],
});

const JOBS: Job[] = [
  ...['shop', 'billing', 'search'].map(service),
  ...['shop/PR-31', 'shop/PR-34', 'billing/PR-7', 'search/PR-112', 'mail/PR-9', 'login/PR-58'].map(
    pullRequest,
  ),
  {
    name: 'web/develop',
    label: 'docker',
    stages: [checkout, { ...compile, name: 'npm build' }, image, deployTest],
  },
  {
    name: 'nightly/e2e',
    label: 'docker',
    every: 95,
    stages: [checkout, apiTests, { name: 'Report', seconds: 6, uses: ['s3'] }],
  },
  {
    name: 'nightly/security-scan',
    label: 'linux',
    every: 140,
    stages: [checkout, { name: 'Scan', seconds: 30, uses: ['ecr'] }],
  },
  {
    name: 'ops/backup',
    label: 'linux',
    every: 75,
    stages: [{ name: 'Backup', seconds: 20, uses: ['s3'] }],
  },
  { name: 'ops/base-image', label: 'docker', every: 210, stages: [checkout, { ...image, seconds: 25 }] },
  {
    name: 'ops/cleanup',
    label: 'linux',
    every: 120,
    stages: [{ name: 'Clean up', seconds: 10, uses: ['ecr'] }],
  },
];

const LOADS: Record<Load, { nodes: number; executors: number; secondsPerCommit: number }> = {
  quiet: { nodes: 3, executors: 2, secondsPerCommit: 400 },
  normal: { nodes: 4, executors: 3, secondsPerCommit: 5.5 },
  busy: { nodes: 20, executors: 4, secondsPerCommit: 0.8 },
};

const FAILURE_PER_STAGE = 0.05;
const EVENTS_KEPT = 30;
const LONGEST_QUEUE = 40;

export class Demo {
  private now: number;
  private readonly random: () => number;
  private readonly nodes: DemoNode[];
  private readonly secondsPerCommit: number;
  private queue: DemoBuild[] = [];
  private readonly planned = new Map<Job, number>();
  private readonly numbers = new Map<Job, number>();
  private readonly broken = new Set<Job>();
  private readonly locks = new Map<string, DemoBuild>();
  private events: BuildEvent[] = [];
  private nextId = 1;
  private nextEvent = 1;

  constructor(load: Load, now: number, seed = 7) {
    const warmUp = 150;
    this.now = now - warmUp * 1000;
    this.random = randomFrom(seed);
    const size = LOADS[load];
    this.secondsPerCommit = size.secondsPerCommit;
    this.nodes = Array.from({ length: size.nodes }, (_, i) => ({
      name: `agent-${i + 1}`,
      label: i % 2 ? 'linux' : 'docker',
      online: true,
      returns: 0,
      slots: new Array(size.executors).fill(null),
    }));
    for (const job of JOBS) {
      this.numbers.set(job, 10 + Math.floor(this.random() * 900));
      const slowdown = load === 'quiet' ? 2.5 : 1;
      if (job.every) this.planned.set(job, this.now + this.random() * job.every * slowdown * 1000);
    }
    this.advanceTo(now);
  }

  advanceTo(time: number): void {
    // After a long pause (tab in the background) skip ahead instead of catching up on every second.
    if (time - this.now > 600_000) this.now = time - 600_000;
    while (this.now + 250 <= time) {
      this.now += 250;
      this.step(0.25);
    }
  }

  snapshot(): Snapshot {
    return {
      now: this.now,
      planned: [...this.planned].map(([job, at]) => ({ job: job.name, at })).sort((a, b) => a.at - b.at),
      waiting: this.queue.map((b) => this.waiting(b)).sort((a, b) => a.since - b.since),
      nodes: this.nodes.map((n) => this.node(n)),
      targets: TARGETS,
      events: this.events.slice(),
      viewers: 3 + Math.round(2 * Math.sin(this.now / 40_000)),
    };
  }

  private step(seconds: number): void {
    for (const [job, at] of this.planned) {
      if (at > this.now) continue;
      this.planned.set(job, this.now + job.every! * 1000);
      this.enqueue(job, 'schedule');
    }
    if (this.queue.length < LONGEST_QUEUE && this.random() < seconds / this.secondsPerCommit) {
      const onCommit = JOBS.filter((job) => !job.every);
      this.enqueue(onCommit[Math.floor(this.random() * onCommit.length)], 'commit');
    }
    for (const node of this.nodes) {
      for (const build of node.slots) if (build && build.stageEnds <= this.now) this.endStage(build);
      this.maybeOffline(node, seconds);
    }
    for (const build of this.queue.slice()) this.tryStart(build);
  }

  private enqueue(job: Job, cause: string): void {
    const number = this.numbers.get(job)! + 1;
    this.numbers.set(job, number);
    const viewers = this.random() < 0.2 ? 1 + Math.floor(this.random() * 3) : 0;
    const build: DemoBuild = {
      id: `b${this.nextId++}`,
      job,
      number,
      viewers,
      stage: 0,
      since: this.now,
      started: 0,
      stageEnds: 0,
    };
    this.queue.push(build);
    this.log('info', `${title(build)} queued by ${cause}`, build);
  }

  private tryStart(build: DemoBuild): void {
    const stage = build.job.stages[build.stage];
    if (build.answered && build.answered > this.now) return;
    if (stage.lock && this.locks.has(stage.lock)) return;
    const node = this.nodes.find((n) => n.online && n.label === build.job.label && n.slots.includes(null));
    if (!node) return;
    if (stage.lock) this.locks.set(stage.lock, build);
    const slot = node.slots.indexOf(null);
    node.slots[slot] = build;
    build.place = { node, slot };
    build.started ||= this.now;
    this.queue = this.queue.filter((b) => b !== build);
    this.beginStage(build);
  }

  private beginStage(build: DemoBuild): void {
    const stage = build.job.stages[build.stage];
    build.stageEnds = this.now + stage.seconds * (0.7 + this.random() * 0.8) * 1000;
    this.log('info', `${title(build)} → ${stage.name} on ${build.place!.node.name}`, build);
  }

  private endStage(build: DemoBuild): void {
    const stage = build.job.stages[build.stage];
    if (stage.lock) this.locks.delete(stage.lock);
    if (this.random() < FAILURE_PER_STAGE) {
      this.release(build);
      this.broken.add(build.job);
      this.log('failure', `${title(build)} FAILED in ${stage.name}`, build);
      return;
    }
    const next = build.job.stages[++build.stage];
    if (!next) {
      this.release(build);
      const fixed = this.broken.delete(build.job);
      this.log(
        fixed ? 'fixed' : 'success',
        `${title(build)} ${fixed ? 'is back to green' : 'succeeded'}`,
        build,
      );
    } else if (next.input || next.lock) {
      // Gives its executor back while it waits
      this.release(build);
      build.since = this.now;
      if (next.input) {
        build.answered = this.now + (20 + this.random() * 60) * 1000;
        this.log('waiting', `${title(build)} asks: ${next.input}`, build);
      }
      this.queue.push(build);
    } else {
      this.beginStage(build);
    }
  }

  private release(build: DemoBuild): void {
    const { node, slot } = build.place!;
    node.slots[slot] = null;
    build.place = undefined;
  }

  private maybeOffline(node: DemoNode, seconds: number): void {
    if (!node.online && node.returns <= this.now) {
      node.online = true;
      this.log('info', `${node.name} is online`);
    } else if (node.online && node.slots.every((s) => !s) && this.random() < seconds / 120) {
      node.online = false;
      node.returns = this.now + 25_000;
      this.log('waiting', `${node.name} went offline`);
    }
  }

  private waiting(build: DemoBuild): Waiting {
    const base = { id: build.id, job: build.job.name, number: build.number, since: build.since };
    const stage = build.job.stages[build.stage];
    if (build.answered && build.answered > this.now)
      return { ...base, kind: 'input', reason: `approval: ${stage.input}`, blockedBy: [] };
    const holder = stage.lock && this.locks.get(stage.lock);
    if (holder)
      return {
        ...base,
        kind: 'lock',
        reason: `lock ${stage.lock}, held by ${title(holder)}`,
        blockedBy: [holder.id],
      };
    const slots = this.nodes.filter((n) => n.online && n.label === build.job.label).flatMap((n) => n.slots);
    const busy = slots.filter((s) => s !== null);
    const reason = slots.length
      ? `agent "${build.job.label}": ${busy.length} of ${slots.length} busy`
      : `agent "${build.job.label}": none online`;
    return { ...base, kind: 'agent', reason, blockedBy: busy.map((b) => b.id) };
  }

  private node({ name, label, online, returns, slots }: DemoNode): BuildNode {
    const executors = slots.map((b) => {
      if (!b) return null;
      const stage = b.job.stages[b.stage];
      const estimated = b.job.stages.reduce((sum, s) => sum + s.seconds, 0) * 1100;
      const { id, number, started, viewers } = b;
      return {
        id,
        job: b.job.name,
        number,
        stage: stage.name,
        started,
        estimated,
        uses: stage.uses ?? [],
        viewers,
      };
    });
    const starting = !online && returns - this.now < 12_000;
    return { name, label, online, starting, executors };
  }

  private log(kind: BuildEvent['kind'], text: string, build?: DemoBuild): void {
    this.events.push({ id: this.nextEvent++, at: this.now, kind, text, build: build?.id });
    if (this.events.length > EVENTS_KEPT) this.events.shift();
  }
}

function title(build: DemoBuild): string {
  return `${build.job.name} #${build.number}`;
}

/** Same numbers for the same seed (mulberry32), so that a picture can be repeated. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
