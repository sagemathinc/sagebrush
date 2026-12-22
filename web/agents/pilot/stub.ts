// The agent-hosts pilot's STUB backend, entirely in the page (ux/agents-pilot), until mock/ (the contract-shaped mock pack) lands: hosts, subscription pools, agents and their
// turns, messages between agents and an audit trail, on a clock the person can speed up or pause. Nothing here talks to
// a server; every flow the UI shows is played from here, so the UI can be judged before the real backend is built.
// Each method stands for a route the real backend will need (see ROUTES below: the gap list starts from it).
import { apply, newThread, type Draft, type Thread } from "../../workspace/agent-chat/events";

export type HostStatus = "pairing" | "online" | "offline";
export interface Host { id: string; name: string; kind: "computer" | "vm"; os: string; status: HostStatus; cpus: number; memGiB: number; load: number; lastSeen: number; paired: number }
export type PoolState = "ok" | "login-expired" | "exhausted";
export interface Pool { id: string; provider: "Claude" | "Codex"; plan: string; seats: number; state: PoolState; resetAt: number; spentUsd: number; capUsd: number }
export type AgentStatus = "starting" | "working" | "idle" | "needs-approval" | "blocked" | "paused" | "stopped" | "archived";
export type Permissions = "ask" | "edits" | "trusted";
export interface Agent {
  id: string; name: string; provider: "Claude" | "Codex"; model: string; hostId: string; poolId: string; status: AgentStatus;
  blocked?: string; task: string; permissions: Permissions; thread: Thread; costUsd: number; tokensIn: number; tokensOut: number;
  turns: number; turnLimit: number; created: number; log: { t: number; line: string }[]; activity: string; team?: string;
}
export interface Message { id: string; t: number; from: string; to: string; text: string; via: "local" | "relay" }
/** Team mode: several agents of one owner on one host, sharing a project directory, a local message bus and local
 *  scheduler; the cloud only pairs, relays across hosts and syncs the audit, and is never on a turn's hot path. */
export interface Team { id: string; name: string; hostId: string; dir: string; coordinator: string; members: string[]; started: number }
export interface FileWrite { t: number; team: string; path: string; by: string; lines: number }
export interface AuditEntry { t: number; actor: string; action: string; target: string; detail?: string }

/** The backend routes this UI calls, as the real fleet Worker / host will need them (the gap list's seed). */
export const ROUTES = [
  "POST /hosts/pair (code) -> host",
  "GET /hosts (status, load, last seen) [live]",
  "GET /pools (seats, state, spend, reset) [live]",
  "POST /agents (host, pool, provider, task, permissions, turn limit)",
  "GET /agents (status, activity, cost) [live]",
  "POST /agents/:id/message (text, mode)",
  "GET /agents/:id/events?after= (turn events) [stream]",
  "POST /agents/:id/approvals/:aid (allow|deny)",
  "POST /agents/:id/stop | /restart | /archive",
  "PATCH /agents/:id (turn limit, permissions)",
  "GET /agents/:id/log?after= [stream]",
  "GET /messages (agent to agent) [live]",
  "POST /messages (from, to, text)",
  "GET /audit?filter= ",
  "POST /pools/:id/login (renew sign-in)",
];

type Listener = () => void;
const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8)}`;

export class Mock {
  /** simulated time (ms since the epoch); speed 0 pauses it */
  now = Date.parse("2026-11-30T17:00:00Z");
  speed = 1;
  hosts: Host[] = [];
  pools: Pool[] = [];
  agents: Agent[] = [];
  messages: Message[] = [];
  audit: AuditEntry[] = [];
  teams: Team[] = [];
  files: FileWrite[] = [];
  /** pending pair codes: code -> host being paired */
  private pairing = new Map<string, Host>();
  private timers: { at: number; fn: () => void }[] = [];
  private listeners = new Set<Listener>();
  private waiting = new Map<string, (approve: boolean) => void>(); // approvals by attention id
  private seq = new Map<string, number>(); // turn ids per agent

  constructor() {
    const t = this.now;
    this.hosts = [
      { id: "h-laptop", name: "This computer (MacBook Pro)", kind: "computer", os: "macOS 15", status: "online", cpus: 12, memGiB: 36, load: 0.21, lastSeen: t, paired: t - 86400e3 * 3 },
      { id: "h-vm1", name: "build-vm-1 (GCP, 16 vCPU)", kind: "vm", os: "Ubuntu 24.04", status: "online", cpus: 16, memGiB: 64, load: 0.55, lastSeen: t, paired: t - 86400e3 },
    ];
    this.pools = [
      { id: "p-claude", provider: "Claude", plan: "Max, 3 seats", seats: 3, state: "ok", resetAt: t + 3.2 * 3600e3, spentUsd: 41.2, capUsd: 200 },
      { id: "p-codex", provider: "Codex", plan: "Pro, 2 seats", seats: 2, state: "ok", resetAt: t + 5.5 * 3600e3, spentUsd: 12.75, capUsd: 100 },
    ];
    this.log("you", "signed in", "fleet");
    this.startAgent({ name: "docs-writer", provider: "Claude", hostId: "h-laptop", poolId: "p-claude", task: "Tidy the README and fix broken links", permissions: "edits", turnLimit: 40 }, true);
    this.startAgent({ name: "test-fixer", provider: "Codex", hostId: "h-vm1", poolId: "p-codex", task: "Make the failing parser tests pass", permissions: "ask", turnLimit: 25 }, true);
    // (the clock: a real 100 ms is `speed` x 100 simulated ms)
    setInterval(() => this.tick(100 * this.speed), 100);
  }

  on(fn: Listener) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit() { for (const f of this.listeners) f(); }
  private at(delay: number, fn: () => void) { this.timers.push({ at: this.now + delay, fn }); }
  private tick(dt: number) {
    if (dt <= 0) return;
    this.now += dt;
    const due = this.timers.filter((x) => x.at <= this.now);
    this.timers = this.timers.filter((x) => x.at > this.now);
    for (const x of due) x.fn();
    for (const h of this.hosts) if (h.status === "online") { h.lastSeen = this.now; const target = Math.min(0.9, 0.08 + 0.22 * this.busyOn(h.id)); h.load = Math.max(0.03, h.load + (target - h.load) * Math.min(1, dt / 4000) + (Math.random() - 0.5) * 0.01); }
    this.emit();
  }
  private busyOn(hostId: string) { return this.agents.filter((a) => a.hostId === hostId && a.status === "working").length; }
  log(actor: string, action: string, target: string, detail?: string) { this.audit.unshift({ t: this.now, actor, action, target, detail }); }
  agent(id: string) { return this.agents.find((a) => a.id === id); }
  host(id: string) { return this.hosts.find((h) => h.id === id); }
  pool(id: string) { return this.pools.find((p) => p.id === id); }
  seatsUsed(poolId: string) { return this.agents.filter((a) => a.poolId === poolId && !["stopped", "archived"].includes(a.status)).length; }

  // ---- hosts
  /** A pair code for a new host, and the command to run there. The host appears as "pairing" until the command runs. */
  newPairCode(kind: "computer" | "vm"): { code: string; command: string } {
    const code = Array.from({ length: 8 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("").replace(/(.{4})/, "$1-");
    const host: Host = { id: uid("h"), name: kind === "vm" ? "new VM" : "another computer", kind, os: kind === "vm" ? "Ubuntu 24.04" : "macOS 15", status: "pairing", cpus: kind === "vm" ? 8 : 10, memGiB: kind === "vm" ? 32 : 16, load: 0.05, lastSeen: this.now, paired: 0 };
    this.pairing.set(code, host);
    const command = kind === "vm" ? `curl -fsSL https://sagebrush.space/agent-host.sh | sh -s -- --pair ${code}` : `npx sagebrush-agent host --pair ${code}`;
    return { code, command };
  }
  /** (the demo: the person says they ran the command; the host connects a few simulated seconds later) */
  ranPairCommand(code: string, name: string) {
    const host = this.pairing.get(code);
    if (!host) return;
    this.pairing.delete(code);
    host.name = name || host.name;
    this.hosts.push(host);
    this.log("you", "started pairing", host.name, `code ${code}`);
    this.emit();
    this.at(4000, () => { host.status = "online"; host.paired = this.now; this.log(host.name, "paired", "fleet", `${host.cpus} CPUs, ${host.memGiB} GiB`); this.emit(); });
  }
  setHostOnline(id: string, online: boolean) {
    const h = this.host(id); if (!h) return;
    h.status = online ? "online" : "offline";
    this.log("simulator", online ? "host back online" : "host went offline", h.name);
    for (const a of this.agents.filter((x) => x.hostId === id && !["stopped", "archived"].includes(x.status))) {
      if (online) { if (a.status === "blocked" && a.blocked === "host offline") this.unblock(a); }
      else this.block(a, "host offline");
    }
    this.emit();
  }
  removeHost(id: string) {
    const h = this.host(id); if (!h) return;
    if (this.agents.some((a) => a.hostId === id && !["stopped", "archived"].includes(a.status))) return "Stop its agents first.";
    this.hosts = this.hosts.filter((x) => x.id !== id);
    this.log("you", "removed host", h.name);
    this.emit();
  }

  // ---- pools
  setPoolState(id: string, state: PoolState) {
    const p = this.pool(id); if (!p) return;
    p.state = state;
    this.log("simulator", state === "ok" ? "pool restored" : state === "exhausted" ? "pool usage limit reached" : "pool sign-in expired", `${p.provider} pool`);
    for (const a of this.agents.filter((x) => x.poolId === id && !["stopped", "archived"].includes(x.status))) {
      if (state === "ok") { if (a.status === "blocked" && (a.blocked === "sign-in expired" || a.blocked === "usage limit")) this.unblock(a); }
      else this.block(a, state === "exhausted" ? "usage limit" : "sign-in expired");
    }
    this.emit();
  }
  renewLogin(id: string) { const p = this.pool(id); if (!p) return; this.log("you", "signed in again", `${p.provider} pool`); this.setPoolState(id, "ok"); }

  // ---- agents
  startAgent(o: { name: string; provider: "Claude" | "Codex"; hostId: string; poolId: string; task: string; permissions: Permissions; turnLimit: number }, quiet = false): string | Agent {
    const host = this.host(o.hostId), pool = this.pool(o.poolId);
    if (!host || host.status !== "online") return "That host is offline: start the agent on another host, or bring it back.";
    if (!pool) return "Choose a subscription pool.";
    if (pool.state === "login-expired") return `The ${pool.provider} pool's sign-in has expired: sign in again first.`;
    if (pool.state === "exhausted") return `The ${pool.provider} pool has reached its usage limit until ${new Date(pool.resetAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`;
    if (this.seatsUsed(pool.id) >= pool.seats) return `All ${pool.seats} seats of the ${pool.provider} pool are in use: stop an agent, or add a seat.`;
    const a: Agent = {
      id: uid("a"), name: o.name || `${o.provider.toLowerCase()}-${this.agents.length + 1}`, provider: o.provider, model: o.provider === "Claude" ? "claude-opus-5-5" : "gpt-5.5-codex",
      hostId: host.id, poolId: pool.id, status: "starting", task: o.task, permissions: o.permissions, thread: newThread(uid("t"), o.name), costUsd: 0, tokensIn: 0, tokensOut: 0,
      turns: 0, turnLimit: o.turnLimit, created: this.now, log: [], activity: "starting",
    };
    this.agents.push(a);
    this.alog(a, `started on ${host.name} with the ${pool.provider} pool (${o.permissions === "ask" ? "asks before every change" : o.permissions === "edits" ? "may edit files; asks before commands" : "trusted: may edit and run"})`);
    if (!quiet) this.log("you", "started agent", a.name, `${host.name}, ${pool.provider}`);
    this.at(1500, () => { if (a.status !== "starting") return; a.status = "idle"; a.activity = "ready"; this.alog(a, "ready"); if (o.task) this.send(a.id, o.task, true); this.emit(); });
    this.emit();
    return a;
  }
  private alog(a: Agent, line: string) { a.log.push({ t: this.now, line }); }
  private block(a: Agent, why: string) { a.status = "blocked"; a.blocked = why; a.activity = `blocked: ${why}`; this.alog(a, `blocked: ${why}`); }
  private unblock(a: Agent) { a.status = "idle"; a.blocked = undefined; a.activity = "ready"; this.alog(a, "unblocked"); }
  stop(id: string) {
    const a = this.agent(id); if (!a) return;
    this.finishOpen(a, "interrupted");
    a.status = "stopped"; a.activity = "stopped"; this.alog(a, "stopped"); this.log("you", "stopped agent", a.name); this.emit();
  }
  restart(id: string) {
    const a = this.agent(id); if (!a) return;
    const pool = this.pool(a.poolId)!, host = this.host(a.hostId)!;
    if (host.status !== "online") return "Its host is offline.";
    if (pool.state !== "ok") return pool.state === "exhausted" ? "Its pool has reached its usage limit." : "Its pool's sign-in has expired.";
    if (this.seatsUsed(pool.id) >= pool.seats) return "No free seat in its pool.";
    a.status = "idle"; a.blocked = undefined; a.activity = "ready"; this.alog(a, "restarted"); this.log("you", "restarted agent", a.name); this.emit();
  }
  /** Pause: the running turn finishes, then nothing new starts until resume (sends refused meanwhile). */
  pause(id: string) { const a = this.agent(id); if (!a || ["stopped", "archived", "paused"].includes(a.status)) return; const busy = a.status === "working" || a.status === "needs-approval"; this.alog(a, "paused"); this.log("you", "paused agent", a.name); if (busy) (a as Agent & { pauseAfter?: true }).pauseAfter = true; else { a.status = "paused"; a.activity = "paused"; } this.emit(); }
  resume(id: string) { const a = this.agent(id) as (Agent & { pauseAfter?: true }) | undefined; if (!a) return; delete a.pauseAfter; if (a.status === "paused") { a.status = "idle"; a.activity = "ready"; } this.alog(a, "resumed"); this.log("you", "resumed agent", a.name); this.emit(); }
  archive(id: string) { const a = this.agent(id); if (!a) return; this.finishOpen(a, "interrupted"); a.status = "archived"; a.activity = "archived"; this.alog(a, "archived"); this.log("you", "archived agent", a.name); this.emit(); }
  setTurnLimit(id: string, n: number) { const a = this.agent(id); if (!a) return; this.log("you", "set turn limit", a.name, `${a.turnLimit} -> ${n}`); a.turnLimit = n; if (a.status === "blocked" && a.blocked === "turn limit" && a.turns < n) this.unblock(a); this.emit(); }
  setPermissions(id: string, p: Permissions) { const a = this.agent(id); if (!a) return; this.log("you", "changed permissions", a.name, p); a.permissions = p; this.emit(); }

  // ---- messages between agents
  postMessage(from: string, to: string, text: string) {
    const fa = this.agents.find((x) => x.name === from), ta = this.agents.find((x) => x.name === to);
    // (agents on one host talk over its local bus; across hosts, through the relay)
    const via: Message["via"] = fa && ta && fa.hostId === ta.hostId ? "local" : "relay";
    const m: Message = { id: uid("m"), t: this.now, from, to, text, via };
    this.messages.unshift(m);
    this.log(from, "messaged", to, text.slice(0, 60));
    const target = this.agents.find((a) => a.name === to);
    if (target) { this.alog(target, `message from ${from}${via === "local" ? " (local bus)" : " (relay)"}: ${text}`); if (target.status === "idle" && !target.team) this.at(800, () => this.send(target.id, `(message from ${from}) ${text}`, true)); }
    this.emit();
  }

  // ---- turns: scripted from the prompt, as events the real agent stream sends (events.ts)
  private draft(a: Agent, turn: string, d: Draft) { apply(a.thread, { ...d, seq: a.thread.applied_seq + 1, turn_id: turn } as never, this.now); }
  private finishOpen(a: Agent, outcome: "interrupted" | "error") {
    const last = a.thread.entries[a.thread.entries.length - 1];
    if (last && last.kind === "turn" && !last.outcome) this.draft(a, last.turn_id, { type: "turn_finished", outcome });
    for (const [k] of this.waiting) if (k.startsWith(a.id + ":")) this.waiting.delete(k);
  }
  send(id: string, text: string, fromTask = false): string | void {
    const a = this.agent(id); if (!a) return;
    if (a.status === "stopped" || a.status === "archived") return "This agent is stopped: restart it to send.";
    if (a.status === "blocked") return `This agent is blocked (${a.blocked}).`;
    if (a.status === "paused") return "This agent is paused: resume it to send.";
    if (a.status === "working" || a.status === "needs-approval") return "It's working: wait for this turn to end, or stop it.";
    if (a.turns >= a.turnLimit) { this.block(a, "turn limit"); this.emit(); return `It reached its turn limit (${a.turnLimit}): raise it to go on.`; }
    a.thread.entries.push({ kind: "user", id: uid("u"), text, mode: "sent", time: this.now });
    if (!fromTask) this.log("you", "sent a message", a.name, text.slice(0, 60));
    this.play(a, text);
    this.emit();
  }
  answer(agentId: string, attention: string, approve: boolean) {
    const k = `${agentId}:${attention}`, f = this.waiting.get(k);
    if (!f) return;
    this.waiting.delete(k);
    const a = this.agent(agentId)!;
    this.log("you", approve ? "allowed" : "denied", a.name, attention);
    f(approve);
  }
  private play(a: Agent, prompt: string) {
    const n = (this.seq.get(a.id) ?? 0) + 1;
    this.seq.set(a.id, n);
    const turn = `${a.id}-t${n}`;
    a.turns++; a.status = "working"; a.activity = "thinking";
    const steps: [number, () => void][] = [];
    let t = 0;
    const step = (dt: number, fn: () => void) => { t += dt; steps.push([t, fn]); };
    const say = (text: string, id = "m1") => { let shown = ""; step(60, () => this.draft(a, turn, { type: "message_revised", message: id, revision: 1 })); for (const w of text.split(/(?<= )/)) { step(120, () => { shown += w; this.draft(a, turn, { type: "text_delta", message: id, revision: 1, text: w }); }); } return shown; };
    const tool = (tool: string, name: string, summary: string, out: string, ms: number, status = "ok", diff?: { path: string; before: string; after: string }) => {
      const call = uid("c");
      step(300, () => { a.activity = `${name} ${summary}`; this.alog(a, `${name}: ${summary}`); this.draft(a, turn, { type: "tool_call_started", call, tool, name, summary }); });
      for (const line of out.split("\n")) step(Math.max(150, ms / Math.max(1, out.split("\n").length)), () => this.draft(a, turn, { type: "tool_output", call, text: line + "\n" }));
      step(200, () => this.draft(a, turn, { type: "tool_call_finished", call, status, duration_ms: ms, ...(diff ? { diff } : {}) }));
    };
    step(200, () => { this.draft(a, turn, { type: "turn_started" }); this.draft(a, turn, { type: "turn_info", model: a.model, effort: "high" }); const tt = a.thread.entries.find((e) => e.kind === "turn" && e.turn_id === turn); if (tt && tt.kind === "turn") tt.agent = a.name; });
    step(600, () => this.draft(a, turn, { type: "thinking_delta", text: `The request: "${prompt.slice(0, 80)}". I'll look at the files first, then make the change and check it.` }));
    const p = prompt.toLowerCase();
    say(`I'll start by looking at the repository.\n\n`);
    tool("terminal", "sh", "git status && ls", "On branch main\nnothing to commit, working tree clean\nREADME.md  package.json  src  test", 900);
    if (/test|fail|bug|parser/.test(p)) {
      tool("terminal", "sh", "npm test", "> test\n✗ parser handles empty input (expected [], got undefined)\n✗ parser keeps trailing comma\n12 passed, 2 failed", 2400, "error");
      say(`Two tests fail in the parser. The empty-input case returns undefined; I'll make it return an empty list.\n\n`, "m2");
      tool("edit", "edit", "src/parser.ts", "1 file changed", 600, "ok", { path: "src/parser.ts", before: "export function parse(s) {\n  if (!s) return;\n  return s.split(',');\n}", after: "export function parse(s) {\n  if (!s) return [];\n  return s.split(',').filter((x, i, all) => x !== '' || i < all.length - 1);\n}" });
    } else {
      tool("read", "read", "README.md", "# Project\n\nSee [docs](./docs/old-link.md) for details.", 500);
      tool("edit", "edit", "README.md", "1 file changed", 600, "ok", { path: "README.md", before: "# Project\n\nSee [docs](./docs/old-link.md) for details.", after: "# Project\n\nSee the [documentation](./docs/index.md) for details.\n\n## Install\n\n    npm install" });
    }
    // (a command that needs the person: asked unless the agent is trusted)
    const needs = a.permissions !== "trusted";
    const cmd = /push|deploy|commit/.test(p) ? "git push origin main" : /test|fail|bug|parser/.test(p) ? "npm test" : "git commit -am 'Tidy README'";
    const att = uid("att");
    step(400, () => {
      if (!needs) return;
      a.status = "needs-approval"; a.activity = `waiting: run ${cmd}?`;
      this.alog(a, `asks to run: ${cmd}`);
      this.draft(a, turn, { type: "attention", id: att, kind: "command", state: "open", title: `Run \`${cmd}\`?`, summary: `${a.name} wants to run a command on ${this.host(a.hostId)?.name}.`, detail: cmd });
    });
    const rest = (approve: boolean) => {
      // (the second half, after the answer: on the clock again from now)
      t = 0; steps.length = 0;
      if (needs) step(100, () => { this.draft(a, turn, { type: "attention", id: att, kind: "command", state: approve ? "approved" : "denied", title: `Run \`${cmd}\`?` }); a.status = "working"; });
      if (approve) {
        tool("terminal", "sh", cmd, cmd === "npm test" ? "> test\n14 passed" : cmd.startsWith("git push") ? "To origin\n   1a2b3c4..5d6e7f8  main -> main" : "[main 5d6e7f8] Tidy README\n 1 file changed, 4 insertions(+), 1 deletion(-)", 1500);
        say(cmd === "npm test" ? `All 14 tests pass now. The fix: an empty input gives \`[]\`, and a trailing comma no longer adds an empty item.` : `Done: the README links to the current docs and has an install section.`, "m3");
      } else say(`Understood: I didn't run \`${cmd}\`. The change is in the working tree for you to check.`, "m3");
      // (now and then a turn asks another agent something)
      const other = this.agents.find((x) => x.id !== a.id && !["stopped", "archived"].includes(x.status));
      if (other && Math.random() < 0.5) step(300, () => this.postMessage(a.name, other.name, `FYI: I changed ${/test|fail|bug|parser/.test(p) ? "src/parser.ts" : "README.md"}; please rebase before your next commit.`));
      step(300, () => {
        const inT = 1800 + Math.floor(Math.random() * 4000), outT = 300 + Math.floor(Math.random() * 900);
        this.draft(a, turn, { type: "turn_usage", usage: { input_tokens: inT, output_tokens: outT } });
        this.draft(a, turn, { type: "turn_finished", outcome: "completed" });
        a.tokensIn += inT; a.tokensOut += outT;
        const usd = (inT * (a.provider === "Claude" ? 15 : 5) + outT * (a.provider === "Claude" ? 75 : 20)) / 1e6;
        a.costUsd += usd; this.pool(a.poolId)!.spentUsd += usd;
        a.status = a.turns >= a.turnLimit ? "blocked" : "idle"; a.blocked = a.turns >= a.turnLimit ? "turn limit" : undefined; a.activity = a.blocked ? "blocked: turn limit" : "idle";
        if ((a as Agent & { pauseAfter?: true }).pauseAfter && a.status === "idle") { delete (a as Agent & { pauseAfter?: true }).pauseAfter; a.status = "paused"; a.activity = "paused"; }
        this.alog(a, `turn finished (${inT} in, ${outT} out, $${usd.toFixed(3)})`);
      });
      run();
    };
    const run = () => { const base = this.now; for (const [dt, fn] of steps) this.at(dt, () => { if (a.status === "stopped" || a.status === "archived") return; fn(); this.emit(); }); void base; };
    // (the first half: up to the question)
    const first = steps.slice();
    steps.length = 0;
    for (const [dt, fn] of first) this.at(dt, () => { if (a.status === "stopped" || a.status === "archived") return; fn(); this.emit(); });
    const ask = t;
    this.at(ask + 50, () => {
      if (a.status === "stopped" || a.status === "archived" || a.status === "blocked") return;
      if (needs) this.waiting.set(`${a.id}:${att}`, rest);
      else rest(true);
    });
  }

  // ---- team mode (the architecture question's demo): a coordinator and two workers on one host
  startTeam(hostId: string): string | Team {
    const host = this.host(hostId);
    if (!host || host.status !== "online") return "That host is offline.";
    const team: Team = { id: uid("team"), name: "release-1.4", hostId, dir: "~/work/sagebrush", coordinator: "", members: [], started: this.now };
    const mk = (name: string, provider: "Claude" | "Codex", poolId: string, task: string) => {
      const a: Agent = {
        id: uid("a"), name, provider, model: provider === "Claude" ? "claude-opus-5-5" : "gpt-5.5-codex", hostId, poolId, status: "idle", task, permissions: "trusted",
        thread: newThread(uid("t"), name), costUsd: 0, tokensIn: 0, tokensOut: 0, turns: 0, turnLimit: 50, created: this.now, log: [], activity: "ready", team: team.id,
      };
      this.agents.push(a); team.members.push(a.id);
      this.alog(a, `joined team ${team.name} in ${team.dir} (shared files, local bus)`);
      return a;
    };
    const coord = mk("coordinator", "Claude", "p-claude", "Split the 1.4 release work and check it");
    const be = mk("backend", "Codex", "p-codex", "API and tests");
    const fe = mk("frontend", "Claude", "p-claude", "Page and copy");
    team.coordinator = coord.id;
    this.teams.push(team);
    this.log("you", "started team", team.name, `${host.name}: coordinator, backend, frontend in ${team.dir}`);
    // (the script: who does what, when; every message here goes over the host's local bus)
    const write = (a: Agent, path: string, lines: number) => { this.files.unshift({ t: this.now, team: team.id, path, by: a.name, lines }); };
    const turn = (a: Agent, steps: { dt: number; text?: string; tool?: [string, string, string]; file?: [string, number]; msg?: [string, string] }[], after?: () => void) => {
      const n = (this.seq.get(a.id) ?? 0) + 1; this.seq.set(a.id, n);
      const tid = `${a.id}-t${n}`; let t = 0, msgN = 0;
      a.status = "working"; a.turns++;
      this.at(t += 200, () => { this.draft(a, tid, { type: "turn_started" }); this.draft(a, tid, { type: "turn_info", model: a.model, effort: "high" }); const tt = a.thread.entries.find((e) => e.kind === "turn" && e.turn_id === tid); if (tt && tt.kind === "turn") tt.agent = a.name; this.emit(); });
      for (const s of steps) {
        this.at(t += s.dt, () => {
          if (a.status === "stopped" || a.status === "archived") return;
          if (s.text) { const id = `m${++msgN}`; this.draft(a, tid, { type: "message_revised", message: id, revision: 1 }); this.draft(a, tid, { type: "text_delta", message: id, revision: 1, text: s.text }); }
          if (s.tool) { const c = uid("c"); a.activity = `${s.tool[1]} ${s.tool[2]}`; this.draft(a, tid, { type: "tool_call_started", call: c, tool: s.tool[0], name: s.tool[1], summary: s.tool[2] }); this.draft(a, tid, { type: "tool_call_finished", call: c, status: "ok", duration_ms: 400 + Math.floor(Math.random() * 900) }); this.alog(a, `${s.tool[1]}: ${s.tool[2]}`); }
          if (s.file) write(a, s.file[0], s.file[1]);
          if (s.msg) this.postMessage(a.name, s.msg[0], s.msg[1]);
          this.emit();
        });
      }
      this.at(t += 300, () => {
        const inT = 2000 + Math.floor(Math.random() * 3000), outT = 400 + Math.floor(Math.random() * 600);
        this.draft(a, tid, { type: "turn_usage", usage: { input_tokens: inT, output_tokens: outT } });
        this.draft(a, tid, { type: "turn_finished", outcome: "completed" });
        const usd = (inT * (a.provider === "Claude" ? 15 : 5) + outT * (a.provider === "Claude" ? 75 : 20)) / 1e6;
        a.tokensIn += inT; a.tokensOut += outT; a.costUsd += usd; this.pool(a.poolId)!.spentUsd += usd;
        if (a.status === "working") { a.status = "idle"; a.activity = "idle"; }
        this.emit(); after?.();
      });
    };
    coord.thread.entries.push({ kind: "user", id: uid("u"), text: "Ship 1.4: the new /status API with tests, and the status page that shows it.", mode: "sent", time: this.now });
    turn(coord, [
      { dt: 800, text: "I'll split this: backend builds GET /status with tests, frontend builds the page against it. I'll write the plan to the shared plan.md so both can see it.\n\n" },
      { dt: 900, tool: ["edit", "edit", "plan.md"], file: ["plan.md", 18] },
      { dt: 600, msg: ["backend", "Please add GET /status (uptime, version, queue depth) in api/status.ts with tests. Contract in plan.md."] },
      { dt: 300, msg: ["frontend", "Please build web/status/ against the contract in plan.md; backend is on the API."] },
      { dt: 400, text: "Both have their parts. I'll wait for their reports on the local bus." },
    ], () => {
      turn(be, [
        { dt: 600, text: "Reading plan.md, then writing the handler and its tests.\n\n" },
        { dt: 900, tool: ["read", "read", "plan.md"] },
        { dt: 1200, tool: ["edit", "edit", "api/status.ts"], file: ["api/status.ts", 42] },
        { dt: 1200, tool: ["edit", "edit", "api/status.test.ts"], file: ["api/status.test.ts", 65] },
        { dt: 1500, tool: ["terminal", "sh", "npm test -- status"] },
        { dt: 500, msg: ["frontend", "GET /status is in api/status.ts; it returns { uptime_s, version, queue }."] },
        { dt: 300, msg: ["coordinator", "Done: GET /status with 6 tests, all passing."] },
        { dt: 300, text: "Done: the handler and 6 tests; all pass." },
      ]);
      turn(fe, [
        { dt: 900, text: "Starting the page from the contract in plan.md; I'll switch to the real handler when backend says it's in.\n\n" },
        { dt: 1500, tool: ["edit", "edit", "web/status/page.ts"], file: ["web/status/page.ts", 88] },
        { dt: 2600, tool: ["read", "read", "api/status.ts"] },
        { dt: 900, tool: ["edit", "edit", "web/status/page.ts"], file: ["web/status/page.ts", 91] },
        { dt: 900, tool: ["terminal", "sh", "npm run build"] },
        { dt: 400, msg: ["coordinator", "Done: web/status/ reads GET /status; built, no errors."] },
        { dt: 300, text: "Done: the status page, wired to the real API." },
      ], () => this.at(1500, () => {
        turn(coord, [
          { dt: 700, tool: ["terminal", "sh", "git diff --stat && npm test"] },
          { dt: 800, tool: ["edit", "edit", "CHANGELOG.md"], file: ["CHANGELOG.md", 6] },
          { dt: 600, text: "Both parts are in and the whole suite passes. The release branch is ready for your review: 4 files, 1 new API, 1 new page." },
        ]);
      }));
    });
    this.emit();
    return team;
  }
}
