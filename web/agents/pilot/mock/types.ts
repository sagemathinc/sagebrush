// The agent-host pilot's shared types (owner: the mock pack; the shell and the chat pane import them). Every shape is
// the page's view of a real contract; CONTRACTS.md says, per shape, what is real today and what is design-only.
import type { TurnEvent } from "../../../workspace/agent-chat/events.ts";

export type { TurnEvent };

export type Harness = "claude" | "codex";

/** A host: a machine (your computer, or a VM) paired to this fleet, running agents under its own certificate. */
export interface Host {
  id: string;
  name: string;
  kind: "this-computer" | "vm";
  os: string;
  /** online: its lease renewals arrive; offline: none for a while (its agents can't run turns); revoked: by you */
  state: "online" | "offline" | "revoked";
  lastSeen: number;
  /** the grant generation it applied last (the fleet's list of its agents) */
  gen: number;
  agents: string[];
  maxAgents: number;
  /** the host certificate's fingerprint, shown when you pair it */
  fingerprint: string;
  pairedAt: number;
}

/** A pairing in progress: the code shown here, the host's request, your approval. */
export interface Pairing {
  code: string;
  kind: "this-computer" | "vm";
  /** the command to run on the host */
  command: string;
  /** waiting: for the host to run the command; asked: the host asked, approve it; approved: done; expired */
  state: "waiting" | "asked" | "approved" | "expired" | "cancelled";
  /** the host's identity, once it asked: check the fingerprint matches what the host prints */
  subject?: { name: string; os: string; fingerprint: string };
  expiresAt: number;
  host?: string;
}

/** One login (a subscription's account) a pool can run turns on. */
export interface Profile {
  pid: string;
  label: string;
  state: "bound" | "login-expired" | "retired";
  /** the share of its five-hour limit used, 0..1 */
  util5h: number;
  resetsAt: number;
}

/** A subscription pool: the logins of one harness that agents take turns on. */
export interface Pool {
  sub: string;
  harness: Harness;
  label: string;
  /** ok; login-expired: every login needs signing in again; exhausted: every login is at its limit until resetsAt */
  state: "ok" | "login-expired" | "exhausted";
  profiles: Profile[];
  /** agents that may use it */
  use: string[];
}

/** What the person signs to clone an agent (agent-clone-addendum d2 §8): exact, immutable, applied once by op_id. */
export interface CloneManifest {
  op_id: string;
  source: string;
  /** the source's last completed turn (null: none yet); a turn in progress is never part of it */
  snapshot: { turn: string | null };
  /** preallocated, in order; one grant entry each */
  clones: { id: string; name: string; mission?: string }[];
  host: string;
  /** the host's next grant generation, and every entry it adds */
  grant: { gen: number; entries: { name: string; harness: Harness; pool: string; permissions: Agent["permissions"] }[] };
  data: { instructions: true; skills: true; memory: "copy" | "empty"; history: "none" | "context" };
  not_after_ms: number;
}

export type AgentState = "provisioned" | "idle" | "running" | "stopping" | "stopped" | "paused" | "start_failed" | "archived";

export interface Agent {
  id: string;
  name: string;
  host: string;
  harness: Harness;
  pool: string;
  state: AgentState;
  /** why it isn't running, when it isn't: host_offline, login_expired, pool_exhausted, budget, stalled, stopped */
  reason?: string;
  /** the running turn */
  turn?: { id: string; startedAt: number; lastEventAt: number };
  /** the daily budget, as a share of one subscription's five-hour limit (null: none) */
  budgetPerDay: number | null;
  spendToday: number;
  /** a turn with no output for this long is stopped (stalled) */
  stallWindowMs: number;
  permissions: { mode: "ask" | "allow-listed" | "allow-all"; allowed: string[] };
  usage: { turns: number; inputTokens: number; outputTokens: number; costToday: number };
  createdAt: number;
  /** a clone: the agent it was cloned from and that agent's last completed turn then (null: none yet) */
  clonedFrom?: { agent: string; turn: string | null };
}

/** A message to an agent: from you (a human) or from another agent of this fleet. */
export interface Message {
  seq: number;
  from: { kind: "human" | "agent"; id: string; name: string };
  to: string;
  body: string;
  at: number;
  /** queued: waiting for a turn; delivered: written into a turn; acked: the host recorded it */
  state: "queued" | "delivered" | "acked";
  /** local: on the host's own bus (team mode: same host, same owner); relay: through the fleet service */
  route: "local" | "relay";
  /** why it is still queued (host_offline, paused, budget, pool_exhausted, login_expired) */
  waitReason?: string;
  inReplyTo?: number;
  /** delivered again after a host restart */
  redelivered?: boolean;
}

/** A person-signed operation: your device signs it (here a fake "confirm on your device" step). */
export interface Approval {
  id: string;
  op: "pair" | "approve" | "pause" | "resume" | "stop" | "revoke" | "widen" | "archive" | "answer";
  subject: string;
  summary: string;
  state: "awaiting-device" | "signed" | "refused";
  at: number;
}

export interface AuditEntry {
  seq: number;
  at: number;
  by: { kind: "person" | "host" | "service"; name: string };
  op: string;
  subject: string;
  detail: string;
  signed: boolean;
  /** for an op the page signed itself: what it signed (the chat pane's device-key receipt) */
  receipt?: { statement: string; keyId: string; sig: string };
}

export interface LogLine {
  at: number;
  level: "info" | "warn" | "error";
  text: string;
}

// ---- Needs you: what the fleet asks of the person

export type QOption = { label: string; description?: string; recommended?: boolean };
/** one question: single or multiple choice, or free text; `other`: a choice may be the person's own words */
export type Question = { id: string; header: string; text: string; kind: "single" | "multi" | "text"; options: QOption[]; other: boolean };
export type QAnswer = { choice: string[]; text: string };
export type QRevision = { revision: number; at: number; note: string; questions: Question[] };
/** Questions an agent asks the person, asked and answered together (ops question.*, mock/questions.ts). */
export interface QuestionSet {
  id: string;
  agent: string;
  title: string;
  /** the agent waits for the answer before going on */
  blocking: boolean;
  created: number;
  updated: number;
  state: "open" | "answered" | "declined" | "withdrawn";
  revision: number;
  questions: Question[];
  /** every revision, the first included */
  history: QRevision[];
  /** the latest revision's or the withdrawal's note: why it changed */
  note?: string;
  /** the answer given (kept when a revision opens the set again, for the page to offer as drafts) */
  answer?: { revision: number; at: number; values: Record<string, QAnswer> };
  /** a one-click approval: one single-choice question, "Approve" or "Not now" */
  approval?: boolean;
}

/** One thing that needs the person, of any kind: the "Needs you" list is these, open ones first. Questions and
 *  approvals point at their QuestionSet (`ref`); a permission at its attention id in the agent's turn; a service at
 *  the service; a host or a pool at itself. A record is resolved when what it points at no longer needs the person. */
export interface NeedsYou {
  id: string;
  kind: "question" | "approval" | "permission" | "service" | "policy" | "host" | "pool";
  agent?: string;
  host?: string;
  title: string;
  detail?: string;
  created: number;
  updated: number;
  state: "open" | "answered" | "declined" | "withdrawn" | "resolved";
  /** the agent (or the fleet) can't go on without it */
  blocking: boolean;
  ref?: string;
}

export type FleetEvent =
  | { type: "host"; host: Host }
  | { type: "pairing"; pairing: Pairing }
  | { type: "pool"; pool: Pool }
  | { type: "agent"; agent: Agent }
  | { type: "turn"; agent: string; event: TurnEvent }
  | { type: "message"; message: Message }
  | { type: "approval"; approval: Approval }
  | { type: "audit"; entry: AuditEntry }
  | { type: "log"; agent: string; line: LogLine }
  | { type: "question"; set: QuestionSet }
  | { type: "record"; record: NeedsYou }
  | { type: "scenario"; name: string };

export interface ActError { code: string; message: string }

export interface Clock {
  now(): number;
  speed(x?: number): number;
  pause(): void;
  resume(): void;
  /** manual clocks (tests): move time forward and run everything due */
  advance(ms: number): void;
}

export interface MockFleet {
  readonly hosts: Host[];
  readonly agents: Agent[];
  readonly pools: Pool[];
  readonly audit: AuditEntry[];
  readonly messages: Message[];
  readonly pairings: Pairing[];
  readonly approvals: Approval[];
  /** the question sets agents asked, every state */
  readonly questions: QuestionSet[];
  /** Needs you: every record, open and closed, newest first */
  readonly records: NeedsYou[];
  /** the turn events of an agent so far, in seq order (apply them to a Thread with events.ts) */
  turnEvents(agent: string): TurnEvent[];
  logs(agent: string): LogLine[];
  /** make sure an agent's turn events and logs are here (the real fleet fetches them when its pane opens; the mock
   *  has them all and resolves at once) */
  load(agent: string): Promise<void>;
  /** big or paged reads that aren't kept in the page: "audit" ({ before?: seq, limit? }: newest first) and "records"
   *  ({ state?, after?: the last id of the previous page, limit? }: newest first). Rejects { code: "bad_op" } for a name it doesn't serve. */
  query(name: string, args?: Record<string, unknown>): Promise<unknown>;
  subscribe(fn: (e: FleetEvent) => void): () => void;
  act(op: string, args?: Record<string, unknown>): Promise<unknown>;
  scenario(name: string): void;
  readonly scenarios: { name: string; label: string }[];
  readonly clock: Clock;
  /** who may message whom among agents (the page's networks): a message it refuses waits with waitReason "no_network" */
  setMessagePolicy(fn: ((from: string, to: string) => boolean) | null): void;
}
