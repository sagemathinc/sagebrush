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
  op: "pair" | "approve" | "pause" | "resume" | "stop" | "revoke" | "widen" | "archive";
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
  /** the turn events of an agent so far, in seq order (apply them to a Thread with events.ts) */
  turnEvents(agent: string): TurnEvent[];
  logs(agent: string): LogLine[];
  subscribe(fn: (e: FleetEvent) => void): () => void;
  act(op: string, args?: Record<string, unknown>): Promise<unknown>;
  scenario(name: string): void;
  readonly scenarios: { name: string; label: string }[];
  readonly clock: Clock;
  /** who may message whom among agents (the page's networks): a message it refuses waits with waitReason "no_network" */
  setMessagePolicy(fn: ((from: string, to: string) => boolean) | null): void;
}
