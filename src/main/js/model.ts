// What the page asks the server for every two seconds, see Snapshot.java. The demo produces the same data.
// All times are milliseconds since the epoch.

export interface Snapshot {
  now: number;
  planned: Planned[];
  waiting: Waiting[];
  nodes: BuildNode[];
  targets: Target[];
  /** The newest events, oldest first. The page ignores those it already knows. */
  events: BuildEvent[];
  /** How many pages like this one are open. Never who looks at them. */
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
  /** 0 as long as it has none. */
  number: number;
}

export interface Waiting extends Build {
  since: number;
  kind: 'agent' | 'lock' | 'input' | 'other';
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
  /** Not online yet, but on its way. */
  starting: boolean;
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
