// The shell's view of the mock fleet (mock/, the contract-shaped one): the same surface the shell and the chat pane
// were written against (stub.ts), computed from the fleet's state and events, with every action sent as the fleet's
// own op (act). Errors come back as { code, message } and are shown as they are; signed ops show "confirm on your
// device" while the fleet's approval is pending. Turns are the fleet's TurnEvents, applied to a Thread per agent.
import { createMockFleet } from "./mock/index";
import type { MockFleet, Agent as FAgent, Host as FHost, Pool as FPool, NeedsYou, Pairing, QuestionSet } from "./mock/types";
import { apply, newThread, type Thread } from "../../workspace/agent-chat/events";
import { Questions, type Question } from "./questions";
import type { ArtRef, ArtVersion } from "./artifacts";
import { Usage, type UsageRow, type Login, type Provider } from "./usage";
import type { Agent, AgentStatus, AuditEntry, FileWrite, Host, Message, Permissions, Pool, PoolState, Team } from "./stub";

const HARNESS = { claude: "Claude", codex: "Codex" } as const;
const MODEL = { claude: "claude-opus-5-5", codex: "gpt-5.5-codex" } as const;
const PERM_IN: Record<string, Permissions> = { ask: "ask", "allow-listed": "edits", "allow-all": "trusted" };
const PERM_OUT: Record<Permissions, "ask" | "allow-listed" | "allow-all"> = { ask: "ask", edits: "allow-listed", trusted: "allow-all" };
const REASON: Record<string, string> = { host_offline: "host offline", login_expired: "sign-in expired", pool_exhausted: "usage limit", budget: "daily budget", stalled: "stalled", stopped: "stopped" };

export type ExtraHost = Host & { fingerprint?: string; maxAgents?: number; agentCount?: number };
/** A login's usage limits as its plan reports them (A9: many plans have no 5-hour window; empty = none reported). */
export type Limit = { window: "5h" | "day" | "week" | "month"; used: number; resetsAt: number };
export type ExtraPool = Pool & { profiles?: { label: string; state: string; plan: string; limits: Limit[] }[] };
/** A sensor: wakes its agent when something happens (CI finishes, a file appears, a time, another agent's turn ends, a
 *  command exits). Page-side until the mock models it (same field names). */
export type Sensor = { id: string; agent: string; kind: "ci" | "file" | "at" | "agent-turn" | "exit"; title: string; detail: string; state: "active" | "fired" | "expired"; created: number; lastFired?: number };
/** A note: when it was made and last changed (and by whom), and when an agent last read it (C1: what matters for
 *  keeping it), with its text (searched in the page). */
export type MemoryNote = { name: string; description: string; namespace: string; size: number; created: number; updated: number; by: string; accessed: number; accessedBy: string; reads: number; body: string };
/** Memory's limits (C5): notes and bytes per scope; the turn's index is the note titles an agent sees each turn. */
export type MemoryLimits = { totalBytes: number; perNamespaceNotes: number; perAgentNotes: number; noteBytes: number; titlesPerTurn: number };
/** Who may message whom (C7): a complete graph (everyone with everyone) or a star (members with the hub only). */
export type Network = { id: string; name: string; members: string[]; rule: "all" | "via-coordinator"; coordinator?: string; paused?: boolean; pausedHere?: string[] };
/** An agent's model settings (C9): page-side until the mock has agent.configure. sub: "auto" or a login's id. */
export type AgentConfig = { model: string; effort: "low" | "medium" | "high" | "xhigh" | "max"; fast: boolean; sub: string; pinned: boolean };
export const MODELS = { Claude: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-1"], Codex: ["gpt-5.5-codex", "gpt-6.1-sol"] } as const;
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type ExtraAgent = Agent & { reason?: string };
/** an imported chat export, read-only: viewed and searched in the page, never sent back to the agent */
export type ChatArchive = { id: string; agent: string; exported: string; imported: number; bytes: number; entries: Thread["entries"]; messages: Message[] };

const BODY = "Written by an agent for later turns. The full text is read only when an agent asks for this note; each turn sees its name and description in the memory index.";

export class FleetBackend {
  readonly fleet: MockFleet;
  private threads = new Map<string, Thread>();
  private listeners = new Set<() => void>();
  private errorFns = new Set<(m: string) => void>();
  files: FileWrite[] = [];
  teams: Team[] = [];
  /** the pairings in progress (the dialog reads them) */
  pairings: Pairing[] = [];
  constructor() {
    this.fleet = createMockFleet();
    this.fleet.setMessagePolicy((from, to) => this.canMessage(from, to));
    for (const a of this.F.agents) this.replay(a.id);
    this.fleet.subscribe((e) => {
      this.invalidate(e);
      if (e.type === "turn") {
        const t = this.thread(e.agent);
        if (e.event.type === "turn_usage") this.turnUsage(e.agent, e.event.usage, t);
        if (e.event.type === "turn_started") this.readNotes(e.agent);
        if (e.event.type === "turn_finished" && e.event.outcome === "completed") this.makeArtifact(e.agent, e.event.turn_id, t);
        if (e.event.type === "turn_finished") this.applyPolicy();
        apply(t, e.event, this.fleet.clock.now());
        // (a live turn says whose it is: the view labels it with its host)
        const turn = t.entries.find((x) => x.kind === "turn" && x.turn_id === e.event.turn_id);
        if (turn && turn.kind === "turn" && !turn.agent) turn.agent = this.F.agents.find((x) => x.id === e.agent)?.name;
        // (a file an agent edits, for the team card)
        if (e.event.type === "tool_call_started" && /edit|write/.test(e.event.tool)) {
          const by = this.F.agents.find((x) => x.id === e.agent);
          if (by) this.files.unshift({ t: this.fleet.clock.now(), team: this.teamOf(by.id) ?? "", path: e.event.summary ?? e.event.name ?? "?", by: by.name, lines: 0 });
        }
      }
      if (e.type === "scenario" && e.name === "team") this.at(50, () => this.noteTeam());
      if (e.type === "pairing") this.pairings = this.F.pairings;
      this.notify();
    });
  }
  // (the mock's getters copy its whole state on every read: read once per change, then share. Every change is an event.)
  private snap = new Map<string, unknown>();
  private once<T>(k: string, f: () => T): T { if (!this.snap.has(k)) this.snap.set(k, f()); return this.snap.get(k) as T; }
  private readonly F = (() => {
    const self = this, fl = () => this.fleet;
    return {
      get agents() { return self.once("agents", () => fl().agents); }, get hosts() { return self.once("hosts", () => fl().hosts); },
      get pools() { return self.once("pools", () => fl().pools); }, get messages() { return self.once("messages", () => fl().messages); },
      get audit() { return self.once("audit", () => fl().audit); }, get approvals() { return self.once("approvals", () => fl().approvals); },
      get pairings() { return self.once("pairings", () => fl().pairings); },
      get questions() { return self.once("questions", () => fl().questions); }, get records() { return self.once("records", () => fl().records); }, logs: (id: string) => self.once(`logs:${id}`, () => fl().logs(id)),
    };
  })();
  private at(ms: number, fn: () => void) { setTimeout(fn, ms); }
  private changed() { this.snap.clear(); this.notify(); }
  private notify() { for (const f of this.listeners) f(); }
  /** what an event can have changed (with 70 agents, a turn's events must not copy every agent again) */
  private invalidate(e: { type: string; agent?: unknown }) {
    const drop = (p: (k: string) => boolean) => { for (const k of [...this.snap.keys()]) if (p(k)) this.snap.delete(k); };
    const views = (k: string) => k === "views" || k.startsWith("view:");
    if (e.type === "turn") drop(views);
    else if (e.type === "log") drop((k) => views(k) || k === `logs:${e.agent}`);
    else if (e.type === "message") drop((k) => k === "messages" || k === "msgviews");
    else if (e.type === "audit") drop((k) => k === "audit");
    else if (e.type === "approval") drop((k) => k === "approvals");
    else if (e.type === "question") drop((k) => k === "questions" || views(k));
    else if (e.type === "record") drop((k) => k === "records");
    else this.snap.clear();
  }
  on(fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  onError(fn: (m: string) => void) { this.errorFns.add(fn); }
  private fail = (e: unknown) => { const m = (e as { message?: string })?.message ?? String(e); for (const f of this.errorFns) f(m); };
  private act(op: string, args: Record<string, unknown> = {}) { return this.fleet.act(op, args).catch((e) => { this.fail(e); throw e; }); }
  private thread(id: string) { let t = this.threads.get(id); if (!t) { t = newThread(id, id); this.threads.set(id, t); } return t; }
  private replay(id: string) { const t = newThread(id, id); for (const e of this.fleet.turnEvents(id)) apply(t, e, this.fleet.clock.now()); this.threads.set(id, t); }

  // ---- the clock
  get now() { return this.fleet.clock.now(); }
  get speed() { return this.fleet.clock.speed(); }
  set speed(x: number) { if (x === 0) this.fleet.clock.pause(); else { this.fleet.clock.resume(); this.fleet.clock.speed(x); } }

  // ---- reading, in the shell's shapes
  get hosts(): ExtraHost[] {
    return this.once("hostviews", () => this.F.hosts.map((h: FHost) => ({
      id: h.id, name: h.name, kind: h.kind === "vm" ? "vm" : "computer", os: h.os, status: h.state === "online" ? "online" : "offline",
      cpus: 0, memGiB: 0, load: 0, lastSeen: h.lastSeen, paired: h.pairedAt, fingerprint: h.fingerprint, maxAgents: h.maxAgents, agentCount: h.agents.length,
    })));
  }
  get pools(): ExtraPool[] {
    return this.F.pools.map((p: FPool) => ({
      id: p.sub, provider: HARNESS[p.harness], plan: p.label, seats: p.profiles.filter((x) => x.state !== "retired").length + this.extraLogins(p.sub).length, state: p.state as PoolState,
      resetAt: Math.min(...p.profiles.map((x) => x.resetsAt)), spentUsd: 0, capUsd: 0,
      // (both CLIs report a 5-hour and a weekly window per login; usage.ts keeps them until the mock's Profile does)
      profiles: p.profiles.map((x) => { const l = this.usage.logins.find((y) => y.sub === p.sub && y.label === x.label); return { label: x.label, state: x.state, plan: p.label,
        limits: l ? [{ window: "week" as const, used: l.week.used, resetsAt: l.week.resetsAt }, { window: "5h" as const, used: l.five.used, resetsAt: l.five.resetsAt }] : [] }; })
        .concat(this.extraLogins(p.sub).map((l) => ({ label: l.label, state: "bound", plan: p.label, limits: [{ window: "week" as const, used: l.week.used, resetsAt: l.week.resetsAt }, { window: "5h" as const, used: l.five.used, resetsAt: l.five.resetsAt }] }))),
    }));
  }
  get agents(): ExtraAgent[] { return this.once("views", () => this.F.agents.map((a) => this.agentView(a))); }
  private agentView(a: FAgent): ExtraAgent { return this.once(`view:${a.id}`, () => this.agentViewOf(a)); }
  private agentViewOf(a: FAgent): ExtraAgent {
    const thread = this.thread(a.id);
    const last = thread.entries[thread.entries.length - 1];
    const asking = !!last && last.kind === "turn" && !last.outcome && Object.values(last.attention).some((x) => x.state === "open");
    const status: AgentStatus = a.state === "archived" ? "archived" : a.state === "stopped" ? "stopped" : a.state === "paused" ? "paused" : a.state === "provisioned" ? "starting"
      : a.state === "start_failed" || (a.reason && a.state !== "running") ? "blocked" : asking ? "needs-approval" : a.state === "running" || a.state === "stopping" ? "working" : "idle";
    const lastLog = this.F.logs(a.id).at(-1);
    return {
      id: a.id, name: this.nameOf(a.id), provider: HARNESS[a.harness], model: this.config(a.id).model, hostId: a.host, poolId: a.pool, status, blocked: a.reason ? REASON[a.reason] ?? a.reason : undefined,
      task: "", permissions: PERM_IN[a.permissions.mode] ?? "ask", thread, costUsd: a.usage.costToday, tokensIn: a.usage.inputTokens, tokensOut: a.usage.outputTokens,
      turns: a.usage.turns, turnLimit: 0, created: a.createdAt, log: this.F.logs(a.id).map((l) => ({ t: l.at, line: `${l.level === "info" ? "" : l.level + ": "}${l.text}` })),
      activity: status === "working" ? lastLog?.text ?? "working" : status === "needs-approval" ? "waiting for you" : status === "blocked" ? `blocked: ${REASON[a.reason ?? ""] ?? a.reason}` : status,
      team: this.teamOf(a.id), reason: a.reason,
    };
  }
  get messages(): (Message & { state?: string; waitReason?: string })[] {
    const name = (id: string) => this.nameOf(id);
    // (history deleted for an agent (Storage) is gone from what the page shows, searches and exports: its messages too)
    const gone = (m: { at: number; to: string; from: { kind: string; id: string } }) => m.at < (this.chatStore.cut.get(m.to)?.deleted ?? 0) || (m.from.kind === "agent" && m.at < (this.chatStore.cut.get(m.from.id)?.deleted ?? 0));
    return this.once("msgviews", () => this.F.messages.filter((m) => !gone(m)).reverse().map((m) => ({ id: String(m.seq), t: m.at, from: m.from.kind === "human" ? "you" : this.nameOf(m.from.id), to: name(m.to), text: m.body, via: m.route, state: m.state, waitReason: m.waitReason })));
  }
  get audit(): AuditEntry[] { return this.F.audit.slice().reverse().map((x) => ({ t: x.at, actor: x.by.name, action: x.op + (x.signed ? " (signed)" : ""), target: x.subject, detail: x.receipt ? `${x.detail} · key ${x.receipt.keyId}` : x.detail })); }
  /** signed ops waiting for "confirm on your device" */
  get signing() { return this.F.approvals.filter((x) => x.state === "awaiting-device"); }
  get scenarios() { return [...this.fleet.scenarios.filter((x) => x.name !== "turn-limit"), { name: "sagebrush-dev", label: "Sagebrush dev: 70 agents on 6 hosts, stars and swarms, heavy traffic" }, { name: "questions", label: "An agent asks questions, then revises one and drops another" }, { name: "job-dies", label: "A background service dies (Needs you)" }, { name: "policy-block", label: "A policy blocks an agent's read" }]; }
  /** the host's own Needs-you records: a supervised service that died, a policy that blocked an agent (questions,
   *  permissions, hosts and pools show from their own state) */
  get records(): NeedsYou[] { return this.F.records.filter((r) => r.kind === "service" || r.kind === "policy"); }
  /** the team's policy (design: per-path and per-tool rules on the host; the oracle as a black-box service) */
  readonly policy = [
    { scope: "files", rule: "read and write inside the project directory", effect: "allow" },
    { scope: "files", rule: "vendor/*-src/** (Sage, R, Magma source)", effect: "deny", why: "clean room: those systems are black boxes; use the oracle service", waivable: false },
    { scope: "files", rule: "~/.ssh, ~/.config/gh, credential stores", effect: "deny", why: "credentials are used through host actions, never read", waivable: false },
    { scope: "network", rule: "package registries and github.com", effect: "allow" },
    { scope: "network", rule: "any other site", effect: "ask", why: "web access is a permission" },
    { scope: "tools", rule: "shell, git, package managers, the test runner", effect: "allow" },
    { scope: "tools", rule: "the Sage / R oracle", effect: "allow", why: "as a service: it runs code and returns results" },
  ];
  // ---- names (William, Nov 30: agents are named in URLs; a name is unique in the account, follows simple rules, can
  //  be changed, and the last 5 earlier names redirect to the agent until another agent takes them). Page-side until
  //  the mock has agent.rename.
  static readonly RESERVED = new Set(["hosts", "chat", "search", "audit", "memory", "networks", "policy", "new", "settings", "you", "all"]);
  private names = new Map<string, string>(); // agent id -> its current name, where renamed here
  private earlier: { name: string; id: string; at: number }[] = []; // earlier names that still redirect
  nameOf(id: string) { return this.names.get(id) ?? this.F.agents.find((a) => a.id === id)?.name ?? id; }
  /** why a name can't be used (null: it can): 3-40 of a-z, 0-9 and single hyphens, starting with a letter, not ending
   *  with a hyphen; not a reserved word; not another agent's current name */
  nameProblem(n: string, forId?: string): string | null {
    if (!/^[a-z][a-z0-9-]{1,38}[a-z0-9]$/.test(n) || n.includes("--")) return "Use 3 to 40 lowercase letters, digits and single hyphens, starting with a letter.";
    if (FleetBackend.RESERVED.has(n)) return `"${n}" is reserved.`;
    const other = this.F.agents.find((a) => a.id !== forId && this.nameOf(a.id) === n);
    if (other) return `Another agent is already named ${n}.`;
    return null;
  }
  rename(id: string, n: string): string | null {
    const p = this.nameProblem(n, id); if (p) return p;
    const old = this.nameOf(id); if (old === n) return null;
    // (a name taken now stops redirecting to whoever had it; each agent keeps its last 5 names)
    this.earlier = this.earlier.filter((e) => e.name !== n);
    this.earlier.unshift({ name: old, id, at: this.now });
    const mine = this.earlier.filter((e) => e.id === id);
    if (mine.length > 5) { const drop = new Set(mine.slice(5)); this.earlier = this.earlier.filter((e) => !drop.has(e)); }
    this.names.set(id, n);
    void this.act("ops.record-signed", { op: "rename agent", subject: n, statement: `Rename ${old} to ${n}`, keyId: "page", sig: "pilot-demo" }).catch(() => {});
    this.changed();
    return null;
  }
  earlierNames(id: string) { return this.earlier.filter((e) => e.id === id).map((e) => e.name); }
  /** the agent a URL names: its current name, or an earlier one (redirected) */
  resolveName(n: string): { id: string; redirected: boolean } | undefined {
    const cur = this.F.agents.find((a) => this.nameOf(a.id) === n); if (cur) return { id: cur.id, redirected: false };
    const old = this.earlier.find((e) => e.name === n); if (old) return { id: old.id, redirected: true };
    const byId = this.F.agents.find((a) => a.id === n); if (byId) return { id: byId.id, redirected: true };
    return undefined;
  }

  // ---- usage (usage.ts): tokens per turn, limits per login
  readonly usage = new Usage();
  private rowOf(id: string): Omit<UsageRow, "t" | "output" | "input" | "cacheRead" | "cacheWrite"> | undefined {
    const a = this.F.agents.find((x) => x.id === id); if (!a) return;
    return { agent: a.id, name: this.nameOf(a.id), model: this.config(a.id).model, provider: HARNESS[a.harness], host: this.F.hosts.find((h) => h.id === a.host)?.name ?? "", sub: a.pool };
  }
  private turnUsage(id: string, u: { input_tokens: number; output_tokens: number }, t: Thread) {
    const base = this.rowOf(id); if (!base) return;
    const turn = t.entries.filter((x) => x.kind === "turn").at(-1), claude = base.provider === "Claude", now = this.now;
    // (the mock reports two counts: the four kinds are spread from them the way real turns split, until it reports all four)
    this.usage.add({ ...base, t: now, turn: turn && turn.kind === "turn" ? turn.started : undefined, output: u.output_tokens * 20, input: claude ? u.input_tokens : u.input_tokens * 60,
      cacheRead: u.input_tokens * 6000, cacheWrite: claude ? u.input_tokens * 120 : 0 });
    this.usage.bump(base.sub, now, claude ? 0.004 : 0.003, claude ? 0.02 : 0.015);
  }
  /** the usage history of the demo, and each login's limits */
  private seedUsage() {
    const now = this.now, rows = this.F.agents.map((a) => this.rowOf(a.id)!), byH = (n: Provider) => this.F.pools.find((p) => HARNESS[p.harness] === n)?.sub ?? "";
    const host = this.F.hosts[1]?.name ?? this.F.hosts[0]?.name ?? "";
    const gone = (name: string, provider: Provider, model: string, from: number, to: number) => ({ agent: `gone-${name}`, name, model, provider, host, sub: byH(provider), from, to });
    this.usage.seedHistory(now, rows, [gone("release-notes", "Claude", "claude-sonnet-5-5", 30, 12), gone("perf-audit", "Claude", "claude-opus-5-5", 20, 5), gone("dep-bumper", "Codex", "gpt-5.5-codex", 9, 2)]);
    // (weekly: one login nearly full and resetting in 3 hours, so the outlook shows what a reset loses)
    const seed: Record<string, [number, number, number]> = { "Claude:login 1": [0.62, 2.1, 0.21], "Claude:login 2": [0.97, 0.125, 0.3], "Codex:login 1": [0.35, 5.2, 0.12] };
    for (const p of this.F.pools) for (const x of p.profiles) {
      const provider = HARNESS[p.harness], [used, days, gain] = seed[`${provider}:${x.label}`] ?? [0.3, 4, 0.1];
      const l: Login = { sub: p.sub, label: x.label, provider, plan: p.label, week: { used, resetsAt: now + days * 86_400_000 }, five: { used: x.util5h, resetsAt: x.resetsAt }, samples: [] };
      for (let k = 0; k <= 24; k++) l.samples.push([now - (24 - k) * 3_600_000, used - gain * (1 - k / 24)]);
      this.usage.logins.push(l);
    }
  }
  /** logins added page-side (the big scenario's), until the mock can add a login to a pool */
  private extraLogins(sub: string) { return this.usage.logins.filter((l) => l.sub === sub && l.extra); }
  /** an op the page signs itself (the scenarios set up many hosts and agents without a device prompt each) */
  opPage(op: string, args: Record<string, unknown> = {}) { return this.act(op, { ...args, signedBy: "page" }); }
  /** C12: the large scenario (big.ts) */
  touched() { this.changed(); }
  // ---- chat history storage (E5): what each agent's history takes, trimmed or deleted by age, exported and imported.
  //  Sizes are estimated from each turn's report (tool output from what it read, thinking and messages from what it
  //  wrote) until hosts report the bytes they store. Usage counts are kept whatever is trimmed.
  readonly chatStore = { cut: new Map<string, { tools: number; thinking: number; deleted: number }>(), policy: { on: false, days: 90, tools: true, thinking: true }, archives: [] as ChatArchive[] };
  static sizes(r: UsageRow) { return { messages: Math.round(r.output * 0.25 + r.input * 0.4), tools: Math.round(r.cacheRead / 60), thinking: Math.round(r.output * 2) }; }
  storageOf(agent: string) {
    const c = this.chatStore.cut.get(agent) ?? { tools: 0, thinking: 0, deleted: 0 }, p = this.chatStore.policy, auto = p.on ? this.now - p.days * 86_400_000 : 0;
    const s = { turns: 0, oldest: 0, messages: 0, tools: 0, thinking: 0 };
    for (const r of this.usage.rowsIn(this.now, 400 * 86_400_000, agent)) {
      if (r.t < c.deleted) continue;
      const z = FleetBackend.sizes(r); s.turns++; if (!s.oldest) s.oldest = r.t;
      s.messages += z.messages;
      if (r.t >= c.tools && !(p.tools && r.t < auto)) s.tools += z.tools;
      if (r.t >= c.thinking && !(p.thinking && r.t < auto)) s.thinking += z.thinking;
    }
    return { ...s, total: s.messages + s.tools + s.thinking };
  }
  /** what trimming would save: the tool output and/or thinking of turns before a time */
  trimSavings(agents: string[], before: number, what: { tools: boolean; thinking: boolean; all?: boolean }) {
    let n = 0;
    for (const a of agents) { const c = this.chatStore.cut.get(a) ?? { tools: 0, thinking: 0, deleted: 0 };
      for (const r of this.usage.rowsIn(before, 400 * 86_400_000, a)) { if (r.t < c.deleted) continue; const z = FleetBackend.sizes(r);
        if (what.all) n += z.messages + (r.t >= c.tools ? z.tools : 0) + (r.t >= c.thinking ? z.thinking : 0);
        else { if (what.tools && r.t >= c.tools) n += z.tools; if (what.thinking && r.t >= c.thinking) n += z.thinking; } } }
    return n;
  }
  /** trim (tool output, thinking) or delete everything before a time, for some agents; the live threads too */
  trimChat(agents: string[], before: number, what: { tools: boolean; thinking: boolean; all?: boolean }, record = true) {
    for (const a of agents) {
      const c = this.chatStore.cut.get(a) ?? { tools: 0, thinking: 0, deleted: 0 };
      if (what.all) c.deleted = Math.max(c.deleted, before);
      if (what.tools || what.all) c.tools = Math.max(c.tools, before);
      if (what.thinking || what.all) c.thinking = Math.max(c.thinking, before);
      this.chatStore.cut.set(a, c);
      const t = this.threads.get(a);
      if (t) {
        if (what.all) t.entries = t.entries.filter((e) => (e.kind === "turn" ? e.started : e.time) >= before);
        for (const e of t.entries) if (e.kind === "turn" && e.started < before) {
          if (what.tools) for (const x of Object.values(e.tools)) x.output = x.output ? "(output trimmed)" : "";
          if (what.thinking) e.parts = e.parts.filter((p) => p.kind !== "thinking");
        }
      }
    }
    const verb = what.all ? "delete chat history" : `trim ${[what.tools && "tool output", what.thinking && "thinking"].filter(Boolean).join(" and ")}`;
    if (record) void this.act("ops.record-signed", { op: verb, subject: `${agents.length} agents`, statement: `${verb} before ${new Date(before).toISOString()} for ${agents.map((x) => this.nameOf(x)).join(", ")}`, keyId: "page", sig: "pilot-demo" }).catch(() => {});
    this.changed();
  }
  /** an agent's history as a file: its thread, its messages, its usage (the product decrypts every stored part) */
  exportChat(agent: string) {
    const name = this.nameOf(agent);
    return { format: "sagebrush-chat-export", version: 1, agent: name, exported: new Date(this.now).toISOString(), entries: this.thread(agent).entries,
      messages: this.messages.filter((m) => m.from === name || m.to === name), usage: this.usage.rowsIn(this.now, 400 * 86_400_000, agent) };
  }
  importChat(file: { agent?: string; exported?: string; entries?: unknown[]; messages?: unknown[] }, bytes: number) {
    // (an export's shape, checked entry by entry: anything else is refused whole, never half shown)
    const str = (x: unknown) => typeof x === "string", num = (x: unknown) => typeof x === "number" && isFinite(x), obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
    const part = (p: unknown) => obj(p) && str(p.kind) && (p.kind !== "message" || str(p.text));
    const entry = (e: unknown) => obj(e) && (e.kind === "user" ? str(e.text) && num(e.time)
      : e.kind === "turn" && str(e.turn_id) && num(e.started) && Array.isArray(e.parts) && e.parts.every(part) && obj(e.tools) && Object.values(e.tools).every((t) => obj(t) && str(t.tool)));
    const msg = (m: unknown) => obj(m) && str(m.from) && str(m.to) && str(m.text) && num(m.t);
    if (!file || (file as { format?: unknown }).format !== "sagebrush-chat-export" || !Array.isArray(file.entries) || !file.entries.every(entry) || !(file.messages === undefined || (Array.isArray(file.messages) && file.messages.every(msg)))) return "That file isn't a Sagebrush chat export.";
    this.chatStore.archives.unshift({ id: `ar${Date.now().toString(36)}`, agent: String(file.agent ?? "unknown"), exported: String(file.exported ?? ""), imported: this.now, bytes,
      entries: file.entries as ChatArchive["entries"], messages: (file.messages ?? []) as ChatArchive["messages"] });
    this.changed();
    return null;
  }
  removeArchive(id: string) { this.chatStore.archives = this.chatStore.archives.filter((x) => x.id !== id); this.changed(); }
  setChatPolicy(p: Partial<FleetBackend["chatStore"]["policy"]>) { Object.assign(this.chatStore.policy, p); this.applyPolicy(); this.changed(); }
  /** automatic trimming applies to the chats themselves, not only to the sizes: run when it's set and as time passes */
  applyPolicy() {
    const P = this.chatStore.policy; if (!P.on || (!P.tools && !P.thinking)) return;
    const before = this.now - P.days * 86_400_000;
    for (const a of this.F.agents) { const c = this.chatStore.cut.get(a.id); if ((!P.tools || (c?.tools ?? 0) >= before) && (!P.thinking || (c?.thinking ?? 0) >= before)) continue; this.trimChat([a.id], before, { tools: P.tools, thinking: P.thinking }, false); }
  }
  // ---- artifacts (what agents make in turns; artifacts.ts): page-side until the mock's scripts emit them. Each id keeps
  //  its versions, one per turn that revised it.
  private artVersions = new Map<string, ArtVersion[]>();
  versionsOf(agent: string, id: string) { return this.artVersions.get(`${agent}:${id}`) ?? []; }
  /** every agent's artifacts, newest change first (the Artifacts page) */
  allArtifacts(): ArtRef[] {
    const out: ArtRef[] = [];
    for (const a of this.F.agents) for (const x of this.thread(a.id).artifacts) { const vs = this.versionsOf(a.id, x.id); out.push({ agent: a.id, agentName: this.nameOf(a.id), a: x, versions: vs, updated: vs.at(-1)?.at ?? 0 }); }
    return out.sort((x, y) => y.updated - x.updated);
  }
  artifactsOf(agent: string) { return this.allArtifacts().filter((r) => r.agent === agent); }
  /** an artifact event into the agent's thread (and a new version), without moving the fleet's event numbering */
  putArtifact(agent: string, turnId: string, art: { id: string; kind: "markdown" | "code" | "diff"; title: string; body: string; lang?: string; path?: string }) {
    const t = this.thread(agent), s0 = t.applied_seq;
    apply(t, { type: "artifact", ...art, turn_id: turnId, seq: s0 + 1 } as never, this.now);
    t.applied_seq = s0;
    // (a revision is shown in the turn that made it too, not only in the first one)
    const turn = t.entries.find((e) => e.kind === "turn" && e.turn_id === turnId);
    if (turn && turn.kind === "turn" && !turn.parts.some((p) => p.kind === "artifact" && p.id === art.id)) turn.parts.push({ kind: "artifact", id: art.id });
    const k = `${agent}:${art.id}`, vs = this.artVersions.get(k) ?? [];
    vs.push({ at: this.now, turn: turnId, title: art.title, body: art.body }); this.artVersions.set(k, vs);
    this.snap.clear();
  }
  private artTick = 0;
  private makeArtifact(agent: string, turnId: string, t: Thread) {
    const name = this.nameOf(agent), n = ++this.artTick, when = new Date(this.now).toLocaleString();
    const turns = t.entries.filter((e) => e.kind === "turn").length;
    const plan = (k: number) => `# Plan: trim whitespace in every CSV field\n\nRevised after turn ${k} (${when}).\n\n## Steps\n\n- [x] Read \`src/parse.ts\` and the failing cases\n- [${k > 1 ? "x" : " "}] Implement the trim in \`parse()\` (implementer)\n- [${k > 2 ? "x" : " "}] Tests for leading, trailing and quoted spaces (tester)\n- [ ] Update the changelog\n\n## Who does what\n\n| Step | Agent | State |\n|---|---|---|\n| parse | implementer | ${k > 1 ? "done" : "working"} |\n| tests | tester | ${k > 2 ? "done" : "waiting"} |\n| docs | coordinator | next |\n`;
    if (/coordinator|^sagebrush$/.test(name)) return turns <= 3 || turns % 8 === 0 ? this.putArtifact(agent, turnId, { id: "plan", kind: "markdown", title: "plan.md", path: "plan.md", body: plan(turns) }) : undefined;
    if (/tester|^hunt-/.test(name) && n % 2 === 0) return this.putArtifact(agent, turnId, { id: "report", kind: "markdown", title: "Test report", body: `# Test report\n\n${when}\n\n| Suite | Passed | Failed |\n|---|---:|---:|\n| parse | ${4 + (n % 3)} | 0 |\n| csv-edge | ${10 + (n % 5)} | ${n % 4 === 0 ? 1 : 0} |\n\n${n % 4 === 0 ? "**One failure:** a quoted field with a trailing tab keeps the tab. Repro:\n\n\`\`\`\nparse('\"a\\t\",b')\n\`\`\`\n" : "All green."}\n` });
    if (/implementer|^cx-|^dev-/.test(name) && n % 3 === 0) return this.putArtifact(agent, turnId, { id: "patch", kind: "diff", title: "Trim fields in parse()", path: "src/parse.ts", body: "--- a/src/parse.ts\n+++ b/src/parse.ts\n@@ -1,3 +1,5 @@\n export function parse(s: string) {\n-  return s.split(',');\n+  // trim every field; quoted fields keep their inner spaces\n+  return s.split(',').map((x) => (x.startsWith('\"') ? x : x.trim()));\n }\n" });
    if (name === "docs-writer") return this.putArtifact(agent, turnId, { id: "readme", kind: "markdown", title: "README draft", path: "README.md", body: `# Project\n\nA fast CSV parser. Draft ${turns}, ${when}.\n\n## Install\n\n\`\`\`\nnpm install csv-fast\n\`\`\`\n\n## Use\n\n\`\`\`ts\nimport { parse } from "csv-fast";\nparse("a, b ,c"); // ["a", "b", "c"]\n\`\`\`\n${turns > 1 ? "\n## Contributing\n\nSee the contributor guide on the docs site.\n" : ""}` });
    if (name === "test-fixer" && n % 2 === 1) return this.putArtifact(agent, turnId, { id: "fix", kind: "code", title: "test/parse.test.ts", path: "test/parse.test.ts", lang: "ts", body: `import { parse } from "../src/parse";\n\ntest("trims fields", () => {\n  expect(parse(" a , b ")).toEqual(["a", "b"]);\n});\n\ntest("keeps quoted spaces", () => {\n  expect(parse('" a ",b')).toEqual(['" a "', "b"]);\n});\n` });
  }
  // ---- questions the agents ask the person (F1; questions.ts)
  readonly questions = new Questions(this.F);
  /** the person's answers (signed): the fleet sends them to the agent as a message, naming the revision. Refused (the
   *  agent archived, the questions changed meanwhile), the set stays open with the drafts, and the reason is returned. */
  async answerQuestions(id: string): Promise<boolean | string> {
    const s = this.questions.sets.find((x) => x.id === id); if (!s || !this.questions.ready(s)) return false;
    try { await this.fleet.act("question.answer", { set: id, revision: s.revision, values: this.questions.values(s), signedBy: "page" }); }
    catch (e) { return (e as { message?: string }).message ?? String(e); }
    this.questions.drafts.delete(id); return true;
  }
  declineQuestions(id: string) { void this.act("question.decline", { set: id }).catch(() => {}); }
  /** a one-click approval: its one answer, signed */
  async approve(id: string, choice: string): Promise<boolean | string> {
    const s = this.questions.sets.find((x) => x.id === id); if (!s?.approval) return false;
    try { await this.fleet.act("question.answer", { set: id, revision: s.revision, values: { [s.questions[0].id]: { choice: [choice], text: "" } }, signedBy: "page" }); return true; }
    catch (e) { return (e as { message?: string }).message ?? String(e); }
  }
  /** an agent asks (the agent's own op; the page drives it for the scenarios) */
  ask(agent: string, title: string, questions: Question[], blocking = false): Promise<QuestionSet> { return this.act("question.ask", { agent, title, questions, blocking }) as Promise<QuestionSet>; }
  /** the demo: an agent asks three questions, then revises the first (saying why) and drops the third */
  private questionsDemo(agentName = "docs-writer") {
    const a = this.F.agents.find((x) => this.nameOf(x.id) === agentName) ?? this.F.agents[0]; if (!a) return;
    const Q = (id: string, header: string, text: string, kind: Question["kind"], options: Question["options"], other = true): Question => ({ id, header, text, kind, options, other });
    const q1 = Q("audience", "Who is the README for?", "I'm rewriting the README. Who should it speak to first?", "single", [{ label: "New users", description: "install, first steps", recommended: true }, { label: "Contributors", description: "build, test, conventions" }, { label: "Both, in two sections" }]);
    const q2 = Q("links", "Broken links", "12 links are broken. Shall I fix the ones I can and remove the rest?", "single", [{ label: "Fix or remove", recommended: true }, { label: "Fix only; list the rest for me" }]);
    const q3 = Q("badges", "Badges", "Which badges should the top of the README show?", "multi", [{ label: "CI status" }, { label: "License" }, { label: "npm version" }, { label: "Coverage" }], false);
    void this.ask(a.id, "README rewrite: 3 questions", [q1, q2, q3]).then((set) => this.reviseLater(set.id, q1, q2, q3)).catch(() => {});
  }
  private reviseLater(id: string, q1: Question, q2: Question, q3: Question) {
    const t0 = this.now, revise = (questions: Question[], note: string) => void this.act("question.revise", { set: id, questions, note }).catch(() => {});
    const tick = setInterval(() => {
      const s = this.questions.sets.find((x) => x.id === id); if (!s || s.state === "withdrawn") return clearInterval(tick);
      if (s.revision === 1 && this.now - t0 > 40_000) revise( [{ ...q1, text: "I'm rewriting the README. Who should it speak to first? (The docs site now has its own contributor guide, so the README can point there.)", options: [{ label: "New users", description: "install, first steps; contributors get a link to the guide", recommended: true }, { label: "Both, in two sections" }] }, q2, q3], "the docs site has a contributor guide now, so I dropped the \"Contributors\" option");
      else if (s.revision === 2 && this.now - t0 > 80_000) { revise(s.questions.filter((q) => q.id !== "badges"), "no need to ask about badges: CONTRIBUTING.md already fixes them"); clearInterval(tick); }
    }, 500);
  }
  /** what the shell shows: the clock moves the windows on */
  usageNow() { this.usage.tick(this.now); return this.usage; }
  isGone(agent: string) { return agent.startsWith("gone-"); }

  // ---- sensors, memory, networks (A13; page-side, the mock's field names)
  sensors: Sensor[] = [];
  memory = { on: true, notes: [] as MemoryNote[], namespaces: [] as { name: string; attached: string[] }[],
    // (C5: as big as we can reasonably hold: storage is what the membership pays for per GB; the turn's index is what costs context)
    limits: { totalBytes: 10 * 2 ** 30, perNamespaceNotes: 20_000, perAgentNotes: 2_000, noteBytes: 256 * 1024, titlesPerTurn: 60 } as MemoryLimits };
  networks: Network[] = [];
  private seeded = false;
  /** the demo's starting sensors, notes and networks, once the fleet's agents exist */
  seed() {
    if (this.seeded) return; this.seeded = true;
    this.seedUsage();
    const now = this.now, ag = this.F.agents;
    const by = (n: string) => ag.find((a) => a.name === n)?.id ?? ag[0]?.id ?? "";
    this.sensors = [
      { id: "s1", agent: by("docs-writer"), kind: "ci", title: "CI on PR #2470", detail: "when every check has finished", state: "active", created: now - 3.6e6 },
      { id: "s2", agent: by("docs-writer"), kind: "at", title: "Every weekday at 9:00", detail: "check the docs build", state: "active", created: now - 8.6e7, lastFired: now - 2.9e7 },
      { id: "s3", agent: by("test-fixer"), kind: "file", title: "build/report.json exists", detail: "contains \"failures\": 0", state: "fired", created: now - 7.2e6, lastFired: now - 1.8e5 },
      { id: "s4", agent: by("test-fixer"), kind: "exit", title: "`npm run e2e` exits", detail: "in ~/work/project", state: "active", created: now - 9e5 },
    ];
    const D = 86_400_000;
    // (made, changed and last read at different times: "used" is what says whether a note still earns its place)
    const N = (name: string, description: string, namespace: string, kb: number, hAgo: number, who: string, usedDaysAgo = hAgo / 24, reads = 12): MemoryNote =>
      ({ name, description, namespace, size: kb * 1024, created: now - (hAgo / 24 + 20) * D, updated: now - hAgo * 3.6e6, by: who, accessed: now - usedDaysAgo * D, accessedBy: who, reads, body: `${description}.\n\n${BODY}` });
    this.memory.notes = [
      N("project/build-and-test", "How to build and test: bun, the browser suites, the size budget", "project", 3, 5, "docs-writer", 0.2, 140),
      N("project/review-lanes", "Who reviews what, and how verdicts are posted", "project", 2, 30, "coordinator", 1, 61),
      N("project/release-checklist", "Steps to cut a release; who signs", "project", 4, 70, "docs-writer", 9, 7),
      N("project/old-ci-provider", "The CI provider we used before our own runners", "project", 2, 900, "docs-writer", 45, 3),
      N("lessons/flaky-sync-test", "web-sync.5 release-generation flake: rerun, never patch", "lessons", 1, 12, "test-fixer", 2, 33),
      N("lessons/clean-room", "Sage/R source is off limits; use the oracle", "lessons", 1, 2, "coordinator", 0.1, 210),
      N("lessons/node-22-workaround", "A workaround for a Node 22 bug, fixed since", "lessons", 1, 1400, "test-fixer", 60, 2),
      N("global/person-preferences", "Clickable links; short answers first; no jargon", "global", 1, 48, "you", 0.05, 480),
      N("agent/docs-writer/state", "What docs-writer is waiting on, and how to resume", "agent", 2, 1, "docs-writer", 0.04, 90),
      N("agent/test-fixer/state", "Open failures and the ones fixed today", "agent", 2, 3, "test-fixer", 0.1, 75),
    ];
    this.memory.namespaces = [{ name: "global", attached: ["every host"] }, { name: "project", attached: ["This computer", "build-vm"] }, { name: "lessons", attached: ["build-vm"] }, { name: "agent", attached: ["(each agent's own notes)"] }];
    this.networks = [{ id: "n1", name: "default", members: ag.map((a) => a.id), rule: "all" }];
  }
  addSensor(s: Omit<Sensor, "id" | "state" | "created">) { this.sensors.unshift({ ...s, id: `s${this.sensors.length + 1}${Math.random().toString(36).slice(2, 5)}`, state: "active", created: this.now }); this.changed(); }
  removeSensor(id: string) { this.sensors = this.sensors.filter((x) => x.id !== id); this.changed(); }
  setMemoryOn(on: boolean) { this.memory.on = on; this.changed(); }
  deleteNote(name: string) { this.deleteNotes([name]); }
  deleteNotes(names: string[]) {
    const gone = new Set(names); this.memory.notes = this.memory.notes.filter((n) => !gone.has(n.name));
    void this.act("ops.record-signed", { op: "delete notes", subject: `${names.length} notes`, statement: `Delete ${names.length} memory notes: ${names.slice(0, 20).join(", ")}${names.length > 20 ? ", ..." : ""}`, keyId: "page", sig: "pilot-demo" }).catch(() => {});
    this.changed();
  }
  deleteAllNotes() { this.deleteNotes(this.memory.notes.map((n) => n.name)); }
  /** C4: notes from an export; a name already here is skipped, replaced or kept as a copy */
  importNotes(notes: Partial<MemoryNote>[], clash: "skip" | "replace" | "copy") {
    let added = 0, replaced = 0, skipped = 0;
    for (const x of notes) {
      if (!x || typeof x.name !== "string") { skipped++; continue; }
      const now = this.now, n: MemoryNote = { name: x.name, description: String(x.description ?? ""), namespace: String(x.namespace ?? x.name.split("/")[0] ?? "global"), size: Number(x.size) || String(x.body ?? "").length, created: Number(x.created) || now, updated: Number(x.updated) || now, by: String(x.by ?? "import"), accessed: Number(x.accessed) || now, accessedBy: String(x.accessedBy ?? "import"), reads: Number(x.reads) || 0, body: String(x.body ?? "") };
      const i = this.memory.notes.findIndex((y) => y.name === n.name);
      if (i < 0) { this.memory.notes.push(n); added++; }
      else if (clash === "replace") { this.memory.notes[i] = n; replaced++; }
      else if (clash === "copy") { let k = 2; while (this.memory.notes.some((y) => y.name === `${n.name}-${k}`)) k++; this.memory.notes.push({ ...n, name: `${n.name}-${k}` }); added++; }
      else skipped++;
    }
    if (!this.memory.namespaces.some((ns) => ns.name === "imported") && this.memory.notes.some((n) => !this.memory.namespaces.some((ns) => ns.name === n.namespace))) this.memory.namespaces.push({ name: "imported", attached: ["no host yet"] });
    for (const n of this.memory.notes) if (!this.memory.namespaces.some((ns) => ns.name === n.namespace)) n.namespace = "imported";
    this.changed();
    return { added, replaced, skipped };
  }
  setMemoryLimits(l: Partial<MemoryLimits>) { Object.assign(this.memory.limits, l); this.changed(); }
  /** the notes an agent sees: global, the namespaces of its host, and its own */
  notesFor(agentId: string) {
    const a = this.F.agents.find((x) => x.id === agentId); if (!a) return [];
    const host = this.F.hosts.find((h) => h.id === a.host)?.name ?? "", name = this.nameOf(agentId);
    const ns = new Set(this.memory.namespaces.filter((x) => x.name === "global" || x.attached.includes(host) || x.attached.includes("every host")).map((x) => x.name));
    return this.memory.notes.filter((n) => n.name.startsWith(`agent/${name}/`) || (n.namespace !== "agent" && ns.has(n.namespace)));
  }
  /** C3: rather than a person guessing what to delete, an agent that can read the notes merges and prunes them */
  askToConsolidate(agentId: string, namespace: string) {
    this.send(agentId, `Please review the memory notes in "${namespace}" that you can read: merge notes on the same topic, update ones that are out of date, and delete ones that are stale or wrong. Keep decisions, conventions and lessons. Reply with what you changed.`);
  }
  /** a turn reads a note or two it can see (C1: "used" is the last read) */
  private readNotes(agentId: string) {
    const mine = this.notesFor(agentId); if (!mine.length || !this.memory.on) return;
    const name = this.nameOf(agentId);
    // (the useful ones are read often, the stale ones hardly ever: picked in proportion to their reads)
    const total = mine.reduce((x, n) => x + n.reads + 1, 0);
    for (let k = 0; k < 2; k++) { let r = Math.random() * total; const n = mine.find((x) => (r -= x.reads + 1) < 0) ?? mine[0]; n.accessed = this.now; n.accessedBy = name; n.reads++; }
  }
  // ---- networks (C7, C8)
  /** C8: pausing a network: each member stops its running turn and takes no new one; messages wait until resumed */
  setNetworkPaused(id: string, paused: boolean) {
    const n = this.networks.find((x) => x.id === id); if (!n) return;
    n.paused = paused;
    // (only members that are running or idle are paused, and resuming touches only those this pause paused: a stopped,
    //  archived or separately paused agent stays as it was)
    const live = (id: string) => { const a = this.F.agents.find((x) => x.id === id); return !!a && ["idle", "running", "provisioned"].includes(a.state); };
    if (paused) { n.pausedHere = n.members.filter(live); for (const m of n.pausedHere) this.pause(m); }
    else { for (const m of n.pausedHere ?? []) if (!this.networks.some((x) => x.paused && x.pausedHere?.includes(m))) this.resume(m); n.pausedHere = []; }
    this.changed();
  }
  // ---- model settings (C9)
  private configs = new Map<string, AgentConfig>();
  config(id: string): AgentConfig {
    let c = this.configs.get(id);
    if (!c) { const a = this.F.agents.find((x) => x.id === id); const claude = a?.harness !== "codex"; c = { model: claude ? "claude-opus-5-5" : "gpt-5.5-codex", effort: claude ? "high" : "medium", fast: false, sub: "auto", pinned: false }; this.configs.set(id, c); }
    return c;
  }
  configure(ids: string[], change: Partial<AgentConfig>) {
    for (const id of ids) Object.assign(this.config(id), change);
    const what = Object.entries(change).map(([k, v]) => `${k} ${v}`).join(", ");
    if (!("pinned" in change)) void this.act("ops.record-signed", { op: "configure agents", subject: `${ids.length} agents`, statement: `Set ${what} for ${ids.map((i) => this.nameOf(i)).join(", ")}`, keyId: "page", sig: "pilot-demo" }).catch(() => {});
    this.changed();
  }
  /** the logins an agent can be put on: its provider's, across its pools */
  loginsFor(provider: "Claude" | "Codex") { return this.usage.logins.filter((l) => l.provider === provider).map((l) => ({ id: `${l.sub}:${l.label}`, label: `${l.plan} · ${l.label}` })); }
  loginLabel(sub: string) { return sub === "auto" ? "Auto" : this.usage.logins.find((l) => `${l.sub}:${l.label}` === sub)?.label ?? sub; }
  private netSeq = 0;
  addNetwork(name: string, members: string[], rule: Network["rule"], coordinator?: string) { this.networks.push({ id: `nw${++this.netSeq}`, name, members, rule, coordinator }); this.changed(); }
  /** may one agent message another: they share a network, and in a star one of them is its hub (the mock holds the
   *  message otherwise: setMessagePolicy) */
  canMessage(from: string, to: string) {
    return this.networks.some((n) => n.members.includes(from) && n.members.includes(to) && (n.rule === "all" || n.coordinator === from || n.coordinator === to));
  }
  removeNetwork(id: string) { this.networks = this.networks.filter((n) => n.id !== id); this.changed(); }
  setNetworkMembers(id: string, members: string[]) { const n = this.networks.find((x) => x.id === id); if (n) { n.members = members; this.changed(); } }

  resolve(id: string, action: "restart" | "dismiss") {
    const r = this.records.find((x) => x.id === id); if (!r) return;
    void this.opPage("record.resolve", { id, action }).then(() => {
      if (action === "restart") return this.act("ops.record-signed", { op: "restart service", subject: r.title.replace(/^.*'(.+)'.*$/, "$1"), statement: `Restart ${r.title}`, keyId: "page", sig: "pilot-demo" });
    }).catch(() => {});
  }
  agent(id: string) { const a = this.F.agents.find((x) => x.id === id); return a ? this.agentView(a) : undefined; }
  host(id: string) { return this.hosts.find((h) => h.id === id); }
  pool(id: string) { return this.pools.find((p) => p.id === id); }
  seatsUsed(poolId: string) { return this.F.agents.filter((a) => a.pool === poolId && !["stopped", "archived"].includes(a.state)).length; }
  private teamOf(id: string) { return this.teams.find((t) => t.members.includes(id))?.id; }
  private noteTeam() {
    // (the fleet's team scenario: the agents it started on one host; the shell shows them as a team)
    const named = this.F.agents.filter((a) => /coordinator|implementer|tester/.test(a.name) && a.state !== "archived");
    if (!named.length || this.teams.length) return;
    const coord = named.find((a) => /coordinator/.test(a.name)) ?? named[0];
    this.teams.push({ id: "team-1", name: "team", hostId: coord.host, dir: "~/work/project", coordinator: coord.id, members: named.map((a) => a.id), started: this.now });
    if (!this.networks.some((n) => n.name === "team")) this.networks.push({ id: `nw${++this.netSeq}`, name: "team", members: named.map((a) => a.id), rule: "via-coordinator", coordinator: coord.id });
    this.changed();
  }

  // ---- acting (each an op of the fleet; errors are shown by the shell)
  scenario(name: string) {
    if (name === "sagebrush-dev") return void import("./big").then((m) => m.sagebrushDev(this)).catch(this.fail);
    if (name === "job-dies") return this.jobDies();
    if (name === "questions") return this.questionsDemo();
    if (name === "policy-block") return this.policyBlock();
    this.fleet.scenario(name);
  }
  private jobDies() {
    const host = this.F.hosts.find((h) => h.kind === "vm") ?? this.F.hosts[0];
    const owner = this.F.agents.find((a) => a.host === host.id && !["stopped", "archived"].includes(a.state));
    void this.act("record.open", { kind: "service", host: host.id, ...(owner ? { agent: owner.id } : {}),
      title: `Background job 'dev-server' (npm run dev) exited with code 137 on ${host.name}`,
      detail: `Out of memory after 2 h 14 min (the team's jobs: 3 running, 11.2 of 12 GiB). Started by ${owner?.name ?? "an agent"}; its last lines: "webpack: compiled 1,204 modules", "FATAL ERROR: Reached heap limit".` }).catch(() => {});
  }
  private policyBlock() {
    const a = this.F.agents.find((x) => /tester|implementer/.test(x.name) && !["stopped", "archived"].includes(x.state)) ?? this.F.agents.find((x) => !["stopped", "archived"].includes(x.state));
    if (!a) return this.fail({ message: "Start an agent first." });
    const t = this.thread(a.id), turn = `policy-${this.records.length + 1}`, now = this.now;
    let seq = t.applied_seq; const seq0 = seq;
    const ev = (d: Record<string, unknown>) => apply(t, { ...d, seq: ++seq, turn_id: turn } as never, now);
    ev({ type: "turn_started" });
    ev({ type: "message_revised", message: "m1", revision: 1 });
    ev({ type: "text_delta", message: "m1", revision: 1, text: "To match Sage's echelon form I'll look at how Sage implements it.\n\n" });
    ev({ type: "tool_call_started", call: "pb1", tool: "read", name: "read", summary: "vendor/sage-src/matrix/matrix2.pyx" });
    ev({ type: "tool_output", call: "pb1", text: "blocked by the team's policy: clean room (Sage, R and Magma source are black boxes; use the oracle service)\n" });
    ev({ type: "tool_call_finished", call: "pb1", status: "error", duration_ms: 3 });
    ev({ type: "message_revised", message: "m2", revision: 1 });
    ev({ type: "text_delta", message: "m2", revision: 1, text: "That path is blocked by the clean-room rule, so I'll ask the oracle instead: run the same matrices through Sage and compare results only." });
    ev({ type: "tool_call_started", call: "pb2", tool: "terminal", name: "sh", summary: "oracle sage -c 'M.echelon_form()' < cases.txt" });
    ev({ type: "tool_call_finished", call: "pb2", status: "ok", duration_ms: 2400 });
    ev({ type: "turn_finished", outcome: "completed" });
    t.applied_seq = seq0; // (the page's own events don't move the fleet's numbering: its next event still applies)
    const tt = t.entries.find((e) => e.kind === "turn" && e.turn_id === turn); if (tt && tt.kind === "turn") tt.agent = a.name;
    void this.act("record.open", { kind: "policy", agent: a.id, title: `${a.name} was blocked from reading vendor/sage-src/matrix/matrix2.pyx`,
      detail: "Rule: clean room (Sage, R and Magma source are black boxes). This rule can't be waived from here; the agent switched to the oracle." }).catch(() => {});
    this.changed();
  }
  async newPairCode(kind: "computer" | "vm") { const p = (await this.act("pair.start", { kind: kind === "vm" ? "vm" : "this-computer" })) as Pairing; return { code: p.code, command: p.command }; }
  async ranPairCommand(code: string, name: string) { return (await this.act("pair.host-ran", { code, name })) as Pairing; }
  async approvePair(code: string) { return this.act("pair.approve", { code }); }
  cancelPair(code: string) { void this.act("pair.cancel", { code }).catch(() => {}); }
  async startAgent(o: { name: string; provider: "Claude" | "Codex"; hostId: string; poolId: string; task: string; permissions: Permissions }): Promise<string | ExtraAgent> {
    if (o.name) { const p = this.nameProblem(o.name); if (p) return p; }
    try {
      const a = (await this.fleet.act("agent.start", { host: o.hostId, harness: o.provider.toLowerCase(), name: o.name || undefined, pool: o.poolId, budgetPerDay: null })) as FAgent;
      if (o.permissions !== "ask") void this.act("agent.set-permissions", { agent: a.id, mode: PERM_OUT[o.permissions] }).catch(() => {});
      if (o.task) setTimeout(() => void this.fleet.act("agent.send", { agent: a.id, text: o.task, mode: "queue" }).catch(this.fail), 600);
      const def = this.networks.find((n) => n.name === "default"); if (def && !def.members.includes(a.id)) def.members.push(a.id);
      return this.agentView(a);
    } catch (e) { return (e as { message?: string }).message ?? String(e); }
  }
  /** clone an agent (agent-clone-addendum d1): from its last completed turn, any time; each clone a new agent with the
   *  source's settings, networks and (by choice) a copy of its notes; one signed grant names them all. The new names,
   *  or why it was refused. */
  async cloneAgent(o: { source: string; names: string[]; mission?: string | string[]; memory: "copy" | "empty"; history: "none" | "context"; hostId?: string; config?: Partial<AgentConfig>; permissions?: Permissions }): Promise<string | string[]> {
    for (const n of o.names) { const p = this.nameProblem(n); if (p) return `${n}: ${p}`; }
    if (new Set(o.names).size !== o.names.length) return "Each clone needs its own name.";
    const src = this.F.agents.find((a) => a.id === o.source); if (!src) return "No such agent.";
    try {
      // (prepare the manifest, then apply exactly it: the device signs what prepare returned)
      const manifest = await this.fleet.act("agent.clone-prepare", { source: o.source, names: o.names, mission: o.mission, memory: o.memory, history: o.history, host: o.hostId, permissions: o.permissions ? PERM_OUT[o.permissions] : undefined });
      const made = (await this.fleet.act("agent.clone", { manifest })) as FAgent[];
      const cfg = this.config(o.source);
      for (const c of made) {
        this.configs.set(c.id, { ...cfg, ...o.config, pinned: false });
        for (const n of this.networks) if (n.members.includes(o.source) && !n.members.includes(c.id)) n.members.push(c.id);
        if (o.memory === "copy") for (const note of this.memory.notes.filter((x) => x.name.startsWith(`agent/${src.name}/`)))
          this.memory.notes.push({ ...note, name: note.name.replace(`agent/${src.name}/`, `agent/${c.name}/`), created: this.now, updated: this.now, by: c.name });
      }
      this.changed();
      return made.map((c) => c.name);
    } catch (e) { return (e as { message?: string }).message ?? String(e); }
  }
  /** a clone's source memory scope it reads (share read-only) */
  readonly sharedMemory = new Map<string, string>();
  /** where an agent was cloned from, and its clones */
  lineage(id: string) {
    const a = this.F.agents.find((x) => x.id === id), from = a?.clonedFrom;
    return { from: from ? { name: this.nameOf(from.agent), turn: from.turn } : null, clones: this.F.agents.filter((x) => x.clonedFrom?.agent === id).map((x) => this.nameOf(x.id)), shares: this.sharedMemory.has(id) ? this.nameOf(this.sharedMemory.get(id)!) : null };
  }
  send(id: string, text: string, mode: "steer" | "queue" = "queue") { void this.act("agent.send", { agent: id, text, mode }).catch(() => {}); }
  answer(agentId: string, attention: string, approve: boolean | "always") { void this.act("agent.answer", { agent: agentId, id: attention, decision: approve === "always" ? "always" : approve ? "once" : "deny", signedBy: "page" }).catch(() => {}); }
  stop(id: string) { void this.act("agent.stop", { agent: id, signedBy: "page" }).catch(() => {}); }
  restart(id: string) { void this.act("agent.restart", { agent: id }).catch(() => {}); }
  archive(id: string) { void this.act("agent.archive", { agent: id, signedBy: "page" }).catch(() => {}); }
  pause(id: string) { void this.act("agent.pause", { agent: id, signedBy: "page" }).catch(() => {}); }
  resume(id: string) { void this.act("agent.resume", { agent: id, signedBy: "page" }).catch(() => {}); }
  setPermissions(id: string, p: Permissions) { void this.act("agent.set-permissions", { agent: id, mode: PERM_OUT[p], signedBy: "page" }).catch(() => {}); }
  postMessage(from: string, to: string, text: string) {
    const id = (n: string) => this.resolveName(n)?.id ?? n;
    if (from === "you") { const t = this.resolveName(to); if (t) this.send(t.id, text); return; }
    void this.act("message.post", { from: id(from), to: id(to), body: text }).catch(() => {});
  }
  /** the fleet delivers into a running turn (agent.send mode "steer"); the pane offers "Steer now" */
  readonly supportsSteer = true;
  /** a page-signed action's receipt (the chat pane signs with its device key) */
  recordSigned(r: { op: string; subject: string; statement: string; keyId: string; sig: string }) { void this.act("ops.record-signed", r).catch(() => {}); }
  /** a signed receipt from the chat pane (its own device key), the older form */
  log(actor: string, action: string, target: string, detail?: string) {
    const m = /key (\S+), sig (\S+)/.exec(detail ?? "");
    void this.act("ops.record-signed", { op: action.replace(/^signed: /, "").slice(0, 60), subject: target, statement: `${actor}: ${action}`, keyId: m?.[1] ?? "page", sig: m?.[2] ?? "" }).catch(() => {});
  }
  setHostOnline(id: string, online: boolean) { void this.act("host.set-online", { host: id, online }).catch(() => {}); }
  setPoolState(id: string, state: PoolState) { void this.act("pool.set-state", { sub: id, state }).catch(() => {}); }
  renewLogin(id: string) { void this.act("pool.renew-login", { sub: id }).catch(() => {}); }
  startTeam() { this.fleet.scenario("team"); return null; }
}
