// What the page asks the server for every two seconds. The demo produces the same data.
// All times are milliseconds since the epoch.

export interface Snapshot {
  now: number;
  planned: Planned[];
  waiting: Waiting[];
  nodes: BuildNode[];
  targets: Target[];
  /** The newest events, oldest first. The page ignores those it already knows. */
  events: BuildEvent[];
  /** How many people have this page or a build page open. Never who. */
  viewers: number;
}

export interface Planned {
  job: string;
  at: number;
}

/** `id` stays the same from the queue to the end of the build (the queue ID in Jenkins). */
export interface Build {
  id: string;
  job: string;
  number: number;
}

export interface Waiting extends Build {
  since: number;
  kind: 'agent' | 'lock' | 'input';
  reason: string;
  /** IDs of the builds that have what this one needs. */
  blockedBy: string[];
}

export interface Running extends Build {
  stage: string;
  started: number;
  /** Expected duration in ms, 0 if unknown. */
  estimated: number;
  /** IDs of the targets the current stage uses. */
  uses: string[];
  viewers: number;
}

export interface BuildNode {
  name: string;
  label: string;
  online: boolean;
  executors: (Running | null)[];
}

export interface Target {
  id: string;
  kind: string;
  name: string;
}

export interface BuildEvent {
  id: number;
  at: number;
  kind: 'info' | 'success' | 'failure' | 'fixed' | 'waiting';
  /** The build this is about, if any. */
  build?: string;
  text: string;
}
