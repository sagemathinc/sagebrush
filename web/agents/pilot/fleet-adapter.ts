// The shell's view of the mock fleet (mock/, the contract-shaped one): the same surface the shell and the chat pane
// were written against (stub.ts), computed from the fleet's state and events, with every action sent as the fleet's
// own op (act). Errors come back as { code, message } and are shown as they are; signed ops show "confirm on your
// device" while the fleet's approval is pending. Turns are the fleet's TurnEvents, applied to a Thread per agent.
import { createMockFleet } from "./mock/index";
import type { MockFleet, Agent as FAgent, Host as FHost, Pool as FPool, Pairing } from "./mock/types";
import { apply, newThread, type Thread } from "../../workspace/agent-chat/events";
import type { Agent, AgentStatus, AuditEntry, FileWrite, Host, Message, Permissions, Pool, PoolState, Team } from "./stub";

const HARNESS = { claude: "Claude", codex: "Codex" } as const;
const MODEL = { claude: "claude-opus-5-5", codex: "gpt-5.5-codex" } as const;
const PERM_IN: Record<string, Permissions> = { ask: "ask", "allow-listed": "edits", "allow-all": "trusted" };
const PERM_OUT: Record<Permissions, "ask" | "allow-listed" | "allow-all"> = { ask: "ask", edits: "allow-listed", trusted: "allow-all" };
const REASON: Record<string, string> = { host_offline: "host offline", login_expired: "sign-in expired", pool_exhausted: "usage limit", budget: "daily budget", stalled: "stalled", stopped: "stopped" };

export type ExtraHost = Host & { fingerprint?: string; maxAgents?: number; agentCount?: number };
export type ExtraPool = Pool & { profiles?: { label: string; state: string; util5h: number; resetsAt: number }[] };
export type ExtraAgent = Agent & { budgetPerDay?: number | null; spendToday?: number; reason?: string };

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
    for (const a of this.fleet.agents) this.replay(a.id);
    this.fleet.subscribe((e) => {
      if (e.type === "turn") {
        const t = this.thread(e.agent);
        apply(t, e.event, this.fleet.clock.now());
        // (a live turn says whose it is: the view labels it with its host)
        const turn = t.entries.find((x) => x.kind === "turn" && x.turn_id === e.event.turn_id);
        if (turn && turn.kind === "turn" && !turn.agent) turn.agent = this.fleet.agents.find((x) => x.id === e.agent)?.name;
        // (a file an agent edits, for the team card)
        if (e.event.type === "tool_call_started" && /edit|write/.test(e.event.tool)) {
          const by = this.fleet.agents.find((x) => x.id === e.agent);
          if (by) this.files.unshift({ t: this.fleet.clock.now(), team: this.teamOf(by.id) ?? "", path: e.event.summary ?? e.event.name ?? "?", by: by.name, lines: 0 });
        }
      }
      if (e.type === "scenario" && e.name === "team") this.at(50, () => this.noteTeam());
      if (e.type === "pairing") this.pairings = this.fleet.pairings;
      this.changed();
    });
  }
  private at(ms: number, fn: () => void) { setTimeout(fn, ms); }
  private changed() { for (const f of this.listeners) f(); }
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
    return this.fleet.hosts.map((h: FHost) => ({
      id: h.id, name: h.name, kind: h.kind === "vm" ? "vm" : "computer", os: h.os, status: h.state === "online" ? "online" : "offline",
      cpus: 0, memGiB: 0, load: 0, lastSeen: h.lastSeen, paired: h.pairedAt, fingerprint: h.fingerprint, maxAgents: h.maxAgents, agentCount: h.agents.length,
    }));
  }
  get pools(): ExtraPool[] {
    return this.fleet.pools.map((p: FPool) => ({
      id: p.sub, provider: HARNESS[p.harness], plan: p.label, seats: p.profiles.filter((x) => x.state !== "retired").length, state: p.state as PoolState,
      resetAt: Math.min(...p.profiles.map((x) => x.resetsAt)), spentUsd: 0, capUsd: 0,
      profiles: p.profiles.map((x) => ({ label: x.label, state: x.state, util5h: x.util5h, resetsAt: x.resetsAt })),
    }));
  }
  get agents(): ExtraAgent[] { return this.fleet.agents.map((a) => this.agentView(a)); }
  private agentView(a: FAgent): ExtraAgent {
    const thread = this.thread(a.id);
    const last = thread.entries[thread.entries.length - 1];
    const asking = !!last && last.kind === "turn" && !last.outcome && Object.values(last.attention).some((x) => x.state === "open");
    const status: AgentStatus = a.state === "archived" ? "archived" : a.state === "stopped" ? "stopped" : a.state === "paused" ? "paused" : a.state === "provisioned" ? "starting"
      : a.state === "start_failed" || (a.reason && a.state !== "running") ? "blocked" : asking ? "needs-approval" : a.state === "running" || a.state === "stopping" ? "working" : "idle";
    const lastLog = this.fleet.logs(a.id).at(-1);
    return {
      id: a.id, name: a.name, provider: HARNESS[a.harness], model: MODEL[a.harness], hostId: a.host, poolId: a.pool, status, blocked: a.reason ? REASON[a.reason] ?? a.reason : undefined,
      task: "", permissions: PERM_IN[a.permissions.mode] ?? "ask", thread, costUsd: a.usage.costToday, tokensIn: a.usage.inputTokens, tokensOut: a.usage.outputTokens,
      turns: a.usage.turns, turnLimit: 0, created: a.createdAt, log: this.fleet.logs(a.id).map((l) => ({ t: l.at, line: `${l.level === "info" ? "" : l.level + ": "}${l.text}` })),
      activity: status === "working" ? lastLog?.text ?? "working" : status === "needs-approval" ? "waiting for you" : status === "blocked" ? `blocked: ${REASON[a.reason ?? ""] ?? a.reason}` : status,
      team: this.teamOf(a.id), budgetPerDay: a.budgetPerDay, spendToday: a.spendToday, reason: a.reason,
    };
  }
  get messages(): (Message & { state?: string; waitReason?: string })[] {
    const name = (id: string) => this.fleet.agents.find((a) => a.id === id)?.name ?? id;
    return this.fleet.messages.slice().reverse().map((m) => ({ id: String(m.seq), t: m.at, from: m.from.kind === "human" ? "you" : m.from.name, to: name(m.to), text: m.body, via: m.route, state: m.state, waitReason: m.waitReason }));
  }
  get audit(): AuditEntry[] { return this.fleet.audit.slice().reverse().map((x) => ({ t: x.at, actor: x.by.name, action: x.op + (x.signed ? " (signed)" : ""), target: x.subject, detail: x.receipt ? `${x.detail} · key ${x.receipt.keyId}` : x.detail })); }
  /** signed ops waiting for "confirm on your device" */
  get signing() { return this.fleet.approvals.filter((x) => x.state === "awaiting-device"); }
  get scenarios() { return [...this.fleet.scenarios, { name: "job-dies", label: "A background service dies (Needs you)" }, { name: "policy-block", label: "A policy blocks an agent's read" }]; }
  /** Team records the person should see (design: the host's records feed "Needs you"): a supervised job that died, a
   *  policy that blocked an agent. Page-side here until the mock models them. */
  records: { id: string; kind: "job-died" | "policy-block"; t: number; agentId?: string; title: string; detail: string; state: "open" | "done" }[] = [];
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
  resolve(id: string, action: "restart" | "dismiss") {
    const r = this.records.find((x) => x.id === id); if (!r) return;
    r.state = "done";
    if (action === "restart") void this.act("ops.record-signed", { op: "restart job", subject: r.title.replace(/^.*'(.+)'.*$/, "$1"), statement: `Restart ${r.title}`, keyId: "page", sig: "" }).catch(() => {});
    this.changed();
  }
  agent(id: string) { const a = this.fleet.agents.find((x) => x.id === id); return a ? this.agentView(a) : undefined; }
  host(id: string) { return this.hosts.find((h) => h.id === id); }
  pool(id: string) { return this.pools.find((p) => p.id === id); }
  seatsUsed(poolId: string) { return this.fleet.agents.filter((a) => a.pool === poolId && !["stopped", "archived"].includes(a.state)).length; }
  private teamOf(id: string) { return this.teams.find((t) => t.members.includes(id))?.id; }
  private noteTeam() {
    // (the fleet's team scenario: the agents it started on one host; the shell shows them as a team)
    const named = this.fleet.agents.filter((a) => /coordinator|implementer|tester/.test(a.name) && a.state !== "archived");
    if (!named.length || this.teams.length) return;
    const coord = named.find((a) => /coordinator/.test(a.name)) ?? named[0];
    this.teams.push({ id: "team-1", name: "team", hostId: coord.host, dir: "~/work/project", coordinator: coord.id, members: named.map((a) => a.id), started: this.now });
    this.changed();
  }

  // ---- acting (each an op of the fleet; errors are shown by the shell)
  scenario(name: string) {
    if (name === "job-dies") return this.jobDies();
    if (name === "policy-block") return this.policyBlock();
    if (name === "normal") for (const r of this.records) r.state = "done";
    this.fleet.scenario(name);
  }
  private jobDies() {
    const host = this.fleet.hosts.find((h) => h.kind === "vm") ?? this.fleet.hosts[0];
    const owner = this.fleet.agents.find((a) => a.host === host.id && !["stopped", "archived"].includes(a.state));
    this.records.unshift({ id: `r${this.records.length + 1}`, kind: "job-died", t: this.now, agentId: owner?.id,
      title: `Background job 'dev-server' (npm run dev) exited with code 137 on ${host.name}`,
      detail: `Out of memory after 2 h 14 min (the team's jobs: 3 running, 11.2 of 12 GiB). Started by ${owner?.name ?? "an agent"}; its last lines: "webpack: compiled 1,204 modules", "FATAL ERROR: Reached heap limit".` , state: "open" });
    this.changed();
  }
  private policyBlock() {
    const a = this.fleet.agents.find((x) => /tester|implementer/.test(x.name) && !["stopped", "archived"].includes(x.state)) ?? this.fleet.agents.find((x) => !["stopped", "archived"].includes(x.state));
    if (!a) return this.fail({ message: "Start an agent first." });
    const t = this.thread(a.id), turn = `policy-${this.records.length + 1}`, now = this.now;
    let seq = t.applied_seq;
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
    const tt = t.entries.find((e) => e.kind === "turn" && e.turn_id === turn); if (tt && tt.kind === "turn") tt.agent = a.name;
    this.records.unshift({ id: `r${this.records.length + 1}`, kind: "policy-block", t: now, agentId: a.id, title: `${a.name} was blocked from reading vendor/sage-src/matrix/matrix2.pyx`,
      detail: "Rule: clean room (Sage, R and Magma source are black boxes). This rule can't be waived from here; the agent switched to the oracle.", state: "open" });
    this.changed();
  }
  async newPairCode(kind: "computer" | "vm") { const p = (await this.act("pair.start", { kind: kind === "vm" ? "vm" : "this-computer" })) as Pairing; return { code: p.code, command: p.command }; }
  async ranPairCommand(code: string, name: string) { return (await this.act("pair.host-ran", { code, name })) as Pairing; }
  async approvePair(code: string) { return this.act("pair.approve", { code }); }
  cancelPair(code: string) { void this.act("pair.cancel", { code }).catch(() => {}); }
  async startAgent(o: { name: string; provider: "Claude" | "Codex"; hostId: string; poolId: string; task: string; permissions: Permissions; turnLimit: number }): Promise<string | ExtraAgent> {
    try {
      const a = (await this.fleet.act("agent.start", { host: o.hostId, harness: o.provider.toLowerCase(), name: o.name || undefined, pool: o.poolId, budgetPerDay: o.turnLimit > 0 ? o.turnLimit / 100 : null })) as FAgent;
      if (o.permissions !== "ask") void this.act("agent.set-permissions", { agent: a.id, mode: PERM_OUT[o.permissions] }).catch(() => {});
      if (o.task) setTimeout(() => void this.fleet.act("agent.send", { agent: a.id, text: o.task, mode: "queue" }).catch(this.fail), 600);
      return this.agentView(a);
    } catch (e) { return (e as { message?: string }).message ?? String(e); }
  }
  send(id: string, text: string, mode: "steer" | "queue" = "queue") { void this.act("agent.send", { agent: id, text, mode }).catch(() => {}); }
  answer(agentId: string, attention: string, approve: boolean | "always") { void this.act("agent.answer", { agent: agentId, id: attention, decision: approve === "always" ? "always" : approve ? "once" : "deny", signedBy: "page" }).catch(() => {}); }
  stop(id: string) { void this.act("agent.stop", { agent: id, signedBy: "page" }).catch(() => {}); }
  restart(id: string) { void this.act("agent.restart", { agent: id }).catch(() => {}); }
  archive(id: string) { void this.act("agent.archive", { agent: id, signedBy: "page" }).catch(() => {}); }
  pause(id: string) { void this.act("agent.pause", { agent: id, signedBy: "page" }).catch(() => {}); }
  resume(id: string) { void this.act("agent.resume", { agent: id, signedBy: "page" }).catch(() => {}); }
  setPermissions(id: string, p: Permissions) { void this.act("agent.set-permissions", { agent: id, mode: PERM_OUT[p], signedBy: "page" }).catch(() => {}); }
  /** the daily budget, in percent of one subscription's five-hour limit (0: none) */
  setTurnLimit(id: string, pct: number) { void this.act("agent.set-budget", { agent: id, perDay: pct > 0 ? pct / 100 : null }).catch(() => {}); }
  postMessage(from: string, to: string, text: string) {
    const id = (n: string) => this.fleet.agents.find((a) => a.name === n)?.id ?? n;
    if (from === "you") { const t = this.fleet.agents.find((a) => a.name === to); if (t) this.send(t.id, text); return; }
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
