// The agent-host pilot's mock fleet: everything in the page, on a fake clock, shaped like the real contracts
// (CONTRACTS.md). No DOM, no network, no keys. The shell and the chat pane read it through subscribe() and act().
//   const fleet = createMockFleet();            // a live clock (real time x speed)
//   const fleet = createMockFleet({ manual: true }); fleet.clock.advance(1000);   // tests
import type { Agent, ActError, Approval, AuditEntry, CloneManifest, Clock, FleetEvent, Harness, Host, LogLine, Message, MockFleet, NeedsYou, Pairing, Pool, QuestionSet, TurnEvent } from "./types.ts";
import { scriptFor, stallingScript, type Step } from "./scripts.ts";
import { QuestionError, QuestionStore, answerText, declineText } from "./questions.ts";

export type * from "./types.ts";

const MIN = 60_000;
const SCENARIOS = [
  { name: "normal", label: "Everything working" },
  { name: "team", label: "Team mode: 3 agents on one host, a coordinator, shared files and local messages" },
  { name: "host-offline", label: "A host goes offline" },
  { name: "login-expired", label: "A subscription's login expired" },
  { name: "pool-exhausted", label: "A pool is at its usage limit" },
  { name: "turn-limit", label: "An agent reaches its daily budget" },
  { name: "stalled", label: "A turn goes silent (stall detection)" },
];

class Fail extends Error { constructor(readonly code: string, message: string) { super(message); } }
const fail = (code: string, message: string): never => { throw new Fail(code, message); };

/** A fake clock: a timer queue run in time order; live (real time x speed) unless manual. */
function makeClock(manual: boolean, start: number) {
  let t = start, speed = 1, paused = false;
  const q: { at: number; n: number; fn: () => void }[] = [];
  let n = 0;
  const run = (until: number) => {
    for (;;) {
      q.sort((a, b) => a.at - b.at || a.n - b.n);
      const next = q[0];
      if (!next || next.at > until) break;
      q.shift();
      t = Math.max(t, next.at);
      next.fn();
    }
    t = Math.max(t, until);
  };
  if (!manual) {
    let last = Date.now();
    setInterval(() => { const real = Date.now(); if (!paused) run(t + (real - last) * speed); last = real; }, 50);
  }
  const clock: Clock = {
    now: () => t,
    speed: (x?: number) => { if (x !== undefined && x > 0 && x <= 1000) speed = x; return speed; },
    pause: () => { paused = true; },
    resume: () => { paused = false; },
    advance: (ms: number) => run(t + ms),
  };
  const at = (ms: number, fn: () => void) => { q.push({ at: t + Math.max(0, ms), n: n++, fn }); };
  return { clock, at };
}

export function createMockFleet(opts: { manual?: boolean; start?: number } = {}): MockFleet {
  const { clock, at } = makeClock(!!opts.manual, opts.start ?? Date.UTC(2026, 10, 30, 17, 0, 0));
  const now = () => clock.now();
  const subs = new Set<(e: FleetEvent) => void>();
  const emit = (e: FleetEvent) => { for (const f of [...subs]) { try { f(e); } catch { /* a subscriber's error is its own */ } } };
  let idN = 0;
  const id = (p: string) => `${p}${(++idN).toString(36).padStart(4, "0")}`;
  const fp = () => Array.from({ length: 4 }, () => Math.floor(Math.random() * 0xffff).toString(16).padStart(4, "0")).join(":");

  const hosts: Host[] = [], agents: Agent[] = [], pools: Pool[] = [], audit: AuditEntry[] = [], messages: Message[] = [];
  const pairings: Pairing[] = [], approvals: Approval[] = [], records: NeedsYou[] = [];
  const events = new Map<string, TurnEvent[]>(), logsBy = new Map<string, LogLine[]>();
  const live = new Map<string, { steps: Step[]; i: number; turn: string; waiting?: string; msg: string; cancelled?: boolean; stallTimer?: number }>();
  const team = new Map<string, { role: "coordinator" | "worker"; peers: string[] }>();
  let errors = { stallNext: false };

  const host = (h: string) => hosts.find((x) => x.id === h) ?? fail("not_found", `no host ${h}`);
  const agent = (a: string) => agents.find((x) => x.id === a) ?? fail("not_found", `no agent ${a}`);
  const pool = (s: string) => pools.find((x) => x.sub === s) ?? fail("not_found", `no pool ${s}`);
  const changed = { host: (h: Host) => emit({ type: "host", host: { ...h } }), agent: (a: Agent) => emit({ type: "agent", agent: structuredClone(a) }), pool: (p: Pool) => emit({ type: "pool", pool: structuredClone(p) }) };
  const log = (a: string, level: LogLine["level"], text: string) => {
    const line = { at: now(), level, text };
    (logsBy.get(a) ?? logsBy.set(a, []).get(a)!).push(line);
    emit({ type: "log", agent: a, line });
  };
  const record = (by: AuditEntry["by"], op: string, subject: string, detail: string, signed: boolean) => {
    const entry = { seq: audit.length + 1, at: now(), by, op, subject, detail, signed };
    audit.push(entry); emit({ type: "audit", entry });
  };
  const person = { kind: "person" as const, name: "you (this browser)" };

  // ---- Needs you: one record per thing the person is asked, newest first; closed when it no longer needs them
  const openRecord = (r: Omit<NeedsYou, "id" | "created" | "updated" | "state">) => {
    const t = now(), rec: NeedsYou = { id: id("r"), ...r, created: t, updated: t, state: "open" };
    records.unshift(rec); emit({ type: "record", record: { ...rec } }); return rec;
  };
  const closeRecords = (match: (r: NeedsYou) => boolean, state: NeedsYou["state"] = "resolved") => {
    for (const r of records) if (r.state === "open" && match(r)) { r.state = state; r.updated = now(); emit({ type: "record", record: { ...r } }); }
  };
  // (a question set's record follows the set: open while it is, then answered, declined or withdrawn)
  const questions = new QuestionStore(now, (set: QuestionSet) => {
    emit({ type: "question", set: structuredClone(set) });
    const r = records.find((x) => x.ref === set.id && (x.kind === "question" || x.kind === "approval"));
    if (!r) { openRecord({ kind: set.approval ? "approval" : "question", agent: set.agent, title: set.title, blocking: set.blocking, ref: set.id }); return; }
    if (r.state !== set.state || r.title !== set.title) { r.state = set.state; r.title = set.title; r.detail = set.note; r.updated = now(); emit({ type: "record", record: { ...r } }); }
  });

  /** A person-signed op: shown as "confirm on your device", signed after a moment (the real one is a device key). When
   * the page signed it itself (act's { signedBy: "page" }), nothing is shown: the page records it (ops.record-signed). */
  let byPage = false;
  const signed = (op: Approval["op"], subject: string, summary: string) => byPage ? Promise.resolve() : new Promise<void>((resolve) => {
    const a: Approval = { id: id("ap"), op, subject, summary, state: "awaiting-device", at: now() };
    approvals.push(a); emit({ type: "approval", approval: { ...a } });
    at(700, () => { a.state = "signed"; emit({ type: "approval", approval: { ...a } }); record(person, op, subject, summary, true); resolve(); });
  });

  // ---- turns: TurnEvents per agent, seq strictly increasing by one
  const ev = (a: string, e: Omit<TurnEvent, "seq">) => {
    const list = events.get(a) ?? events.set(a, []).get(a)!;
    const full = { ...e, seq: list.length + 1 } as TurnEvent;
    list.push(full); emit({ type: "turn", agent: a, event: full });
    const ag = agents.find((x) => x.id === a);
    if (ag?.turn) ag.turn.lastEventAt = now();
  };
  const profileFor = (ag: Agent) => {
    const p = pool(ag.pool);
    if (p.state === "login-expired") fail("login_expired", `${p.label}: the login expired; sign in again on the host`);
    if (p.state === "exhausted") fail("pool_exhausted", `${p.label}: every login is at its usage limit`);
    return p.profiles.filter((x) => x.state === "bound").sort((x, y) => x.util5h - y.util5h)[0] ?? fail("pool_exhausted", `${p.label}: no login available`);
  };
  const canRun = (ag: Agent) => {
    const h = host(ag.host);
    if (h.state !== "online") fail("host_offline", `${h.name} is offline: its agents can't run turns until it's back`);
    if (ag.state === "paused") fail("paused", `${ag.name} is paused`);
    if (ag.state === "archived") fail("archived", `${ag.name} is archived`);
    if (ag.budgetPerDay !== null && ag.spendToday >= ag.budgetPerDay) fail("budget", `${ag.name} reached its daily budget (until 00:00 UTC)`);
    return profileFor(ag);
  };
  const finish = (a: string, outcome: "completed" | "interrupted" | "error", code?: string) => {
    const l = live.get(a), ag = agent(a);
    if (!l) return;
    l.cancelled = true; live.delete(a);
    if (l.waiting) { const att = l.waiting; closeRecords((r) => r.kind === "permission" && r.ref === att); }
    ev(a, { turn_id: l.turn, type: "turn_usage", usage: { input_tokens: 1200 + l.i * 900, output_tokens: 300 + l.i * 250 } } as never);
    ev(a, { turn_id: l.turn, type: "turn_finished", outcome, ...(code ? { code } : {}) } as never);
    ag.usage.turns++; ag.usage.inputTokens += 1200 + l.i * 900; ag.usage.outputTokens += 300 + l.i * 250;
    ag.turn = undefined; ag.state = outcome === "completed" || ag.state === "running" ? "idle" : ag.state;
    // (a person's Stop interrupts the turn and nothing else: the agent is idle and takes the next message)
    if (code && code !== "stopped") ag.reason = code; else delete ag.reason;
    if (ag.state === "stopping") ag.state = "idle";
    log(a, outcome === "completed" ? "info" : "warn", `turn ${l.turn} ${outcome}${code ? ` (${code})` : ""}`);
    changed.agent(ag);
    // (the next queued message wakes it, after the 30 s wake spacing)
    const next = nextFor(a);
    // (only if, when it fires, no other turn has started and the message is still waiting: one turn at a time)
    if (next && ag.state === "idle") at(30_000, () => { if (live.has(a) || agent(a).state !== "idle" || next.state !== "queued") return; try { start(a, next); } catch { /* stays queued */ } });
  };
  const step = (a: string) => {
    const l = live.get(a); if (!l || l.cancelled || l.waiting) return;
    const s = l.steps[l.i];
    if (!s) return finish(a, "completed");
    at(s.after, () => {
      if (l.cancelled) return;
      const T = l.turn, ag = agent(a);
      switch (s.kind) {
        case "text": { const m = id("m"); ev(a, { turn_id: T, type: "text_delta", message: m, revision: 1, text: s.text } as never); break; }
        case "thinking": ev(a, { turn_id: T, type: "thinking_delta", text: s.text } as never); break;
        case "tool": {
          const call = id("c");
          ev(a, { turn_id: T, type: "tool_call_started", call, tool: s.tool, name: s.name, summary: s.summary } as never);
          log(a, "info", `${s.tool}: ${s.name}`);
          l.i++;
          at(Math.min(s.ms, 4000), () => {
            if (l.cancelled) return;
            if (s.output) ev(a, { turn_id: T, type: "tool_output", call, text: s.output } as never);
            ev(a, { turn_id: T, type: "tool_call_finished", call, status: "ok", summary: s.summary, duration_ms: s.ms, ...(s.diff ? { diff: s.diff } : {}) } as never);
            step(a);
          });
          return;
        }
        case "permission": {
          if (ag.permissions.mode === "allow-all" || ag.permissions.allowed.includes(s.tool)) break;
          const att = id("p");
          l.waiting = att;
          ev(a, { turn_id: T, type: "attention", id: att, kind: "permission", state: "open", title: s.title, summary: s.summary, detail: s.detail } as never);
          openRecord({ kind: "permission", agent: a, title: s.title, detail: s.summary, blocking: true, ref: att });
          log(a, "info", `waiting for your answer: ${s.title}`);
          ag.state = "running"; changed.agent(ag);
          l.i++;
          return;
        }
        case "report": {
          // (a rate-limit report: the advisor's cost measure, a share of one subscription's five-hour limit)
          const p = pool(ag.pool), prof = p.profiles.find((x) => x.state === "bound");
          if (prof) prof.util5h = Math.min(1, prof.util5h + s.util);
          ag.spendToday += s.util; ag.usage.costToday += s.util; changed.agent(ag); changed.pool(p);
          ev(a, { turn_id: T, type: "turn_state", state: `usage ${(ag.spendToday * 100).toFixed(1)}% of a 5-hour limit today` } as never);
          if (ag.budgetPerDay !== null && ag.spendToday >= ag.budgetPerDay) { l.i++; return finish(a, "interrupted", "budget"); }
          break;
        }
        case "message": { const to = agents.find((x) => x.name === s.to || x.id === s.to); if (to) post({ kind: "agent", id: ag.id, name: ag.name }, to.id, s.body); break; }
        case "silence": {
          log(a, "warn", "no output from the CLI...");
          l.stallTimer = 1;
          at(ag.stallWindowMs, () => { if (!l.cancelled) finish(a, "interrupted", "stalled"); });
          l.i++;
          return;
        }
      }
      l.i++;
      step(a);
    });
  };
  const start = (a: string, m: Message) => {
    const ag = agent(a);
    if (!deliverable(m)) { m.waitReason = "no_network"; emit({ type: "message", message: { ...m } }); return; }
    canRun(ag);
    const turn = id("t");
    const t = team.get(a);
    const steps = errors.stallNext ? (errors.stallNext = false, stallingScript()) : scriptFor(ag.harness, m.body, t ? { team: { role: t.role, peers: t.peers.map((p) => agent(p).name) } } : {});
    live.set(a, { steps, i: 0, turn, msg: m.body });
    ag.state = "running"; ag.turn = { id: turn, startedAt: now(), lastEventAt: now() }; delete ag.reason;
    m.state = "delivered"; emit({ type: "message", message: { ...m } });
    ev(a, { turn_id: turn, type: "turn_started" } as never);
    log(a, "info", `turn ${turn} started (woken by message ${m.seq})`);
    changed.agent(ag);
    at(300, () => { m.state = "acked"; emit({ type: "message", message: { ...m } }); });
    step(a);
  };
  // (who may message whom among agents: the page's networks, set with setMessagePolicy; a message outside them waits,
  //  undelivered, with waitReason "no_network". A person's messages always go.)
  let allowRoute: ((from: string, to: string) => boolean) | null = null;
  // (one rule for every delivery, now or later (a wake after a turn, a resume, a host back): a message between agents
  //  goes only while the policy allows its route)
  const deliverable = (m: Message) => m.from.kind !== "agent" || !allowRoute || allowRoute(m.from.id, m.to);
  const nextFor = (a: string) => messages.find((m) => m.to === a && m.state === "queued" && deliverable(m));
  const post = (from: Message["from"], to: string, body: string, inReplyTo?: number, mode: "steer" | "queue" = "steer") => {
    const ag = agent(to);
    if (from.kind === "agent" && allowRoute && !allowRoute(from.id, to)) {
      const held: Message = { seq: messages.length + 1, from, to, body, at: now(), state: "queued", route: "relay", waitReason: "no_network", ...(inReplyTo ? { inReplyTo } : {}) };
      messages.push(held); emit({ type: "message", message: { ...held } });
      log(to, "info", `message ${held.seq} from ${from.name} held: no network allows it`);
      return held;
    }
    // (agent to agent on one host goes over the host's local bus; anything else goes through the fleet service)
    const route = from.kind === "agent" && agents.find((x) => x.id === from.id)?.host === ag.host ? "local" : "relay";
    const m: Message = { seq: messages.length + 1, from, to, body, at: now(), state: "queued", route, ...(inReplyTo ? { inReplyTo } : {}) };
    messages.push(m); emit({ type: "message", message: { ...m } });
    if (ag.state === "running" && mode === "queue") {
      log(to, "info", `message ${m.seq} queued for after the running turn`);
    } else if (ag.state === "running") {
      // (mid-turn delivery: written into the running turn's input at once)
      at(200, () => { m.state = "delivered"; emit({ type: "message", message: { ...m } }); log(to, "info", `message ${m.seq} delivered mid-turn`); });
    } else if (ag.state === "paused" || ag.state === "provisioned" || ag.state === "start_failed") {
      m.waitReason = ag.state === "paused" ? "paused" : "not_ready"; emit({ type: "message", message: { ...m } });
      log(to, "info", `message ${m.seq} waits: ${ag.name} is ${ag.state}`);
    } else if (ag.state === "idle" || ag.state === "stopped") {
      try { start(to, m); } catch (e) { ag.reason = (e as Fail).code; m.waitReason = (e as Fail).code; emit({ type: "message", message: { ...m } }); changed.agent(ag); log(to, "warn", `message ${m.seq} waits: ${(e as Error).message}`); }
    }
    return m;
  };

  // ---- the seed: two hosts, two pools, two agents
  const seed = () => {
    const t0 = now();
    const me: Host = { id: id("h"), name: "This computer", kind: "this-computer", os: "macOS 26", state: "online", lastSeen: t0, gen: 3, agents: [], maxAgents: 2077, fingerprint: fp(), pairedAt: t0 - 3 * 86_400_000 };
    const vm: Host = { id: id("h"), name: "build-vm", kind: "vm", os: "Ubuntu 26.04 (n2-standard-8)", state: "online", lastSeen: t0, gen: 5, agents: [], maxAgents: 2077, fingerprint: fp(), pairedAt: t0 - 86_400_000 };
    hosts.push(me, vm);
    pools.push(
      { sub: id("s"), harness: "claude", label: "Claude Max", state: "ok", use: [], profiles: [
        { pid: id("p"), label: "login 1", state: "bound", util5h: 0.18, resetsAt: t0 + 3 * 60 * MIN },
        { pid: id("p"), label: "login 2", state: "bound", util5h: 0.42, resetsAt: t0 + 95 * MIN }] },
      { sub: id("s"), harness: "codex", label: "ChatGPT Pro (Codex)", state: "ok", use: [], profiles: [
        { pid: id("p"), label: "login 1", state: "bound", util5h: 0.07, resetsAt: t0 + 4 * 60 * MIN }] },
    );
    const mk = (name: string, h: Host, harness: Harness): Agent => {
      const p = pools.find((x) => x.harness === harness)!;
      const ag: Agent = { id: id("a"), name, host: h.id, harness, pool: p.sub, state: "idle", budgetPerDay: null, spendToday: 0.03, stallWindowMs: 15 * MIN,
        permissions: { mode: "ask", allowed: ["read_file", "edit_file", "write_file"] }, usage: { turns: 4, inputTokens: 48_000, outputTokens: 9_100, costToday: 0.03 }, createdAt: t0 - 86_400_000 };
      agents.push(ag); h.agents.push(ag.id); p.use.push(ag.id); return ag;
    };
    mk("docs-writer", me, "claude");
    mk("test-fixer", vm, "codex");
    record({ kind: "person", name: "you (this browser)" }, "pair", me.name, `paired; fingerprint ${me.fingerprint}`, true);
    record({ kind: "person", name: "you (this browser)" }, "pair", vm.name, `paired; fingerprint ${vm.fingerprint}`, true);
    record({ kind: "host", name: vm.name }, "grant.apply", vm.name, "applied grant generation 5 (1 agent)", false);
  };
  seed();

  // ---- act(op, args): every op the UI sends; resolves with its result or rejects with { code, message }
  const ops: Record<string, (x: Record<string, any>) => unknown> = {
    "pair.start": ({ kind = "this-computer" }) => {
      const code = Array.from({ length: 3 }, () => Math.floor(Math.random() * 1000).toString().padStart(3, "0")).join("-");
      const p: Pairing = { code, kind, command: `sagebrush-agent pair ${code}`, state: "waiting", expiresAt: now() + 10 * MIN };
      pairings.push(p); emit({ type: "pairing", pairing: { ...p } });
      at(10 * MIN, () => { if (p.state === "waiting" || p.state === "asked") { p.state = "expired"; emit({ type: "pairing", pairing: { ...p } }); } });
      return { ...p };
    },
    // (the host ran the command: it asks, showing its name and fingerprint)
    "pair.host-ran": ({ code, name }) => {
      const p = pairings.find((x) => x.code === code) ?? fail("not_found", "no such pairing code");
      if (p.state !== "waiting") fail("bad_state", `the pairing is ${p.state}`);
      p.state = "asked"; p.subject = { name: name ?? (p.kind === "vm" ? "gpu-vm" : "This computer (2)"), os: p.kind === "vm" ? "Ubuntu 26.04" : "macOS 26", fingerprint: fp() };
      emit({ type: "pairing", pairing: { ...p } });
      return { ...p };
    },
    "pair.approve": async ({ code }) => {
      const p = pairings.find((x) => x.code === code) ?? fail("not_found", "no such pairing code");
      if (p.state !== "asked") fail("bad_state", p.state === "waiting" ? "the host hasn't asked yet: run the command on it" : `the pairing is ${p.state}`);
      await signed("pair", p.subject!.name, `pair ${p.subject!.name} (fingerprint ${p.subject!.fingerprint})`);
      const h: Host = { id: id("h"), name: p.subject!.name, kind: p.kind, os: p.subject!.os, state: "online", lastSeen: now(), gen: 1, agents: [], maxAgents: 2077, fingerprint: p.subject!.fingerprint, pairedAt: now() };
      hosts.push(h); p.state = "approved"; p.host = h.id;
      emit({ type: "pairing", pairing: { ...p } }); changed.host(h);
      return { ...h };
    },
    "pair.cancel": ({ code }) => { const p = pairings.find((x) => x.code === code); if (p && p.state !== "approved") { p.state = "cancelled"; emit({ type: "pairing", pairing: { ...p } }); } return null; },
    "agent.start": async ({ host: h, harness = "claude", name, pool: s, budgetPerDay = null }) => {
      const hh = host(h);
      if (hh.state !== "online") fail("host_offline", `${hh.name} is offline`);
      const p = s ? pool(s) : pools.find((x) => x.harness === harness) ?? fail("not_found", `no ${harness} pool`);
      if (p.state !== "ok") fail(p.state === "exhausted" ? "pool_exhausted" : "login_expired", `${p.label}: ${p.state}`);
      const nm = String(name ?? `${harness}-agent-${agents.length + 1}`);
      await signed("widen", nm, `grant: add ${nm} (${harness}) on ${hh.name}, pool ${p.label}`);
      const ag: Agent = { id: id("a"), name: nm, host: hh.id, harness: p.harness, pool: p.sub, state: "provisioned", budgetPerDay, spendToday: 0, stallWindowMs: 15 * MIN,
        permissions: { mode: "ask", allowed: ["read_file"] }, usage: { turns: 0, inputTokens: 0, outputTokens: 0, costToday: 0 }, createdAt: now() };
      agents.push(ag); hh.agents.push(ag.id); hh.gen++; p.use.push(ag.id);
      changed.agent(ag); changed.host(hh);
      record({ kind: "host", name: hh.name }, "grant.apply", hh.name, `applied grant generation ${hh.gen}: provisioned ${nm}`, false);
      log(ag.id, "info", `provisioned on ${hh.name} (uid ${70000 + agents.length})`);
      at(1500, () => { ag.state = "idle"; changed.agent(ag); log(ag.id, "info", "ready"); });
      return structuredClone(ag);
    },
    // ---- cloning (agent-clone-addendum d2): prepare returns an immutable manifest (op_id, the snapshot of the source's
    //  last COMPLETED turn, preallocated clone ids, the host's next grant generation and every grant entry, the data
    //  choices); the person signs exactly that; apply checks it is unchanged and still current, is idempotent by op_id,
    //  and never touches a turn in progress. Keys, grants, queued messages and the running turn are never copied.
    "agent.clone-prepare": ({ source, names, mission, memory = "empty", history = "none", host: h, permissions: perm }) => {
      const src = agent(source);
      if (src.state === "archived") fail("archived", `${src.name} is archived`);
      const n = Array.isArray(names) ? names.length : 0;
      if (n < 1 || n > 20) fail("bad_form", "clone 1 to 20 agents at a time");
      if (names.some((x: unknown) => typeof x !== "string" || !x) || new Set(names).size !== n || names.some((x: string) => agents.some((a) => a.name === x)))
        fail("bad_form", "one new, distinct name per clone");
      // (live sharing is deferred, William's Nov 30 scope cut: v1 is copy or empty)
      if (!["copy", "empty"].includes(memory)) fail("bad_form", "memory is copy or empty");
      if (!["none", "context"].includes(history)) fail("bad_form", "history is none or context");
      // (the source's whole config by default; the person may change the permission mode for the clones)
      if (perm !== undefined && !["ask", "allow-listed", "allow-all"].includes(perm)) fail("bad_form", "an unknown permission mode");
      if (mission !== undefined && !(typeof mission === "string" || (Array.isArray(mission) && mission.length === n && mission.every((m: unknown) => typeof m === "string"))))
        fail("bad_form", "one mission, or one per clone");
      const hh = host(h ?? src.host), p = pool(src.pool);
      if (hh.state !== "online") fail("host_offline", `${hh.name} is offline`);
      if (p.state !== "ok") fail(p.state === "exhausted" ? "pool_exhausted" : "login_expired", `${p.label}: ${p.state}`);
      const m: CloneManifest = {
        op_id: id("op"), source: src.id, snapshot: { turn: lastDone(src.id) },
        clones: (names as string[]).map((nm, i) => ({ id: id("a"), name: nm, mission: Array.isArray(mission) ? mission[i] : mission })),
        host: hh.id, grant: { gen: hh.gen + 1, entries: (names as string[]).map((nm) => ({ name: nm, harness: src.harness, pool: src.pool, permissions: perm ? { mode: perm, allowed: [...src.permissions.allowed] } : structuredClone(src.permissions) })) },
        data: { instructions: true, skills: true, memory, history }, not_after_ms: now() + 10 * MIN,
      };
      clonePlans.set(m.op_id, { manifest: JSON.stringify(m), result: null });
      return structuredClone(m);
    },
    "agent.clone": async ({ manifest }) => {
      const m = manifest as CloneManifest | undefined;
      const plan = m && typeof m.op_id === "string" ? clonePlans.get(m.op_id) : undefined;
      if (!plan) fail("not_found", "no such clone plan: prepare it first");
      if (JSON.stringify(m) !== plan!.manifest) fail("op_conflict", "this clone plan was changed after it was prepared");
      if (plan!.result) return structuredClone(plan!.result);          // (a replay of the same op: the same result)
      const src = agent(m!.source), hh = host(m!.host);
      if (now() > m!.not_after_ms) fail("stale_manifest", "this clone plan expired: prepare it again");
      if (src.state === "archived") fail("archived", `${src.name} is archived`);
      if (lastDone(src.id) !== m!.snapshot.turn || hh.gen + 1 !== m!.grant.gen || m!.clones.some((c) => agents.some((a) => a.id === c.id || a.name === c.name)))
        fail("stale_manifest", "the source, the host or a name changed since this plan was prepared: prepare it again");
      await signed("widen", m!.clones.map((c) => c.name).join(", "), `grant generation ${m!.grant.gen} on ${hh.name}: add ${m!.clones.length} clone${m!.clones.length === 1 ? "" : "s"} of ${src.name} (${m!.clones.map((c) => c.name).join(", ")}); memory ${m!.data.memory}; context ${m!.data.history}`);
      if (plan!.result) return structuredClone(plan!.result);
      const p = pool(src.pool), out: Agent[] = [];
      for (const [i, c] of m!.clones.entries()) {
        const e = m!.grant.entries[i];
        const ag: Agent = { id: c.id, name: c.name, host: hh.id, harness: e.harness, pool: e.pool, state: "provisioned", budgetPerDay: null, spendToday: 0, stallWindowMs: src.stallWindowMs,
          permissions: structuredClone(e.permissions), usage: { turns: 0, inputTokens: 0, outputTokens: 0, costToday: 0 }, createdAt: now(), clonedFrom: { agent: src.id, turn: m!.snapshot.turn } };
        agents.push(ag); hh.agents.push(ag.id); p.use.push(ag.id);
        changed.agent(ag);
        record(person, "agent.clone", c.name, `clone of ${src.name} from turn ${m!.snapshot.turn ?? "(none yet)"} (op ${m!.op_id}); memory ${m!.data.memory}; context ${m!.data.history}`, true);
        log(ag.id, "info", `provisioned on ${hh.name} as a clone of ${src.name}`);
        // (a clone starts only once its grant is applied: here, the generation below, then ready)
        at(1500, () => { ag.state = "idle"; changed.agent(ag); log(ag.id, "info", "ready"); if (c.mission) post({ kind: "human", id: "you", name: "you" }, ag.id, c.mission); });
        out.push(structuredClone(ag));
      }
      hh.gen = m!.grant.gen; changed.host(hh);
      record({ kind: "host", name: hh.name }, "grant.apply", hh.name, `applied grant generation ${hh.gen}: provisioned ${m!.clones.map((c) => c.name).join(", ")}`, false);
      plan!.result = out;
      return structuredClone(out);
    },
    // mode "steer" (default): into the running turn at once; "queue": after it
    "agent.send": ({ agent: a, text, mode = "steer" }) => {
      if (typeof text !== "string" || !text.trim()) fail("bad_form", "an empty message");
      const ag = agent(a);
      if (ag.state === "archived") fail("archived", `${ag.name} is archived`);
      return { ...post({ kind: "human", id: "you", name: "you" }, ag.id, text, undefined, mode === "queue" ? "queue" : "steer") };
    },
    // (an op the page signed itself, with its own device key: recorded in the audit with its receipt)
    "ops.record-signed": ({ op, subject, statement, keyId, sig }) => {
      if (![op, subject, statement, keyId, sig].every((x) => typeof x === "string" && x.length > 0)) fail("bad_form", "op, subject, statement, keyId and sig are required");
      const entry: AuditEntry = { seq: audit.length + 1, at: now(), by: person, op, subject, detail: statement, signed: true, receipt: { statement, keyId, sig } };
      audit.push(entry); emit({ type: "audit", entry });
      return { ...entry };
    },
    "agent.answer": ({ agent: a, id: att, decision }) => {
      const l = live.get(a), ag = agent(a);
      if (!l || l.waiting !== att) fail("not_found", "no such open request");
      const tool = l!.steps[l!.i - 1]?.kind === "permission" ? (l!.steps[l!.i - 1] as { tool: string }).tool : "";
      ev(a, { turn_id: l!.turn, type: "attention", id: att, kind: "permission", state: decision === "deny" ? "denied" : "approved", title: "", summary: decision } as never);
      closeRecords((r) => r.kind === "permission" && r.ref === att, decision === "deny" ? "declined" : "answered");
      if (decision === "always" && tool && !ag.permissions.allowed.includes(tool)) { ag.permissions.allowed.push(tool); changed.agent(ag); record(person, "permissions", ag.name, `always allow ${tool}`, true); }
      l!.waiting = undefined;
      if (decision === "deny") {
        // (the CLI is told no; this script then ends its turn)
        ev(a, { turn_id: l!.turn, type: "text_delta", message: id("m"), revision: 1, text: "Understood, I won't run that. Stopping here." } as never);
        finish(a, "completed");
      } else step(a);
      return null;
    },
    "agent.stop": async ({ agent: a }) => {
      const ag = agent(a);
      if (!live.has(a)) fail("not_running", `${ag.name} has no running turn`);
      await signed("stop", ag.name, `stop ${ag.name}'s turn`);
      ag.state = "stopping"; changed.agent(ag);
      log(a, "info", "stop: interrupt sent; the CLI has 10 s, then its unit is killed");
      at(1200, () => finish(a, "interrupted", "stopped"));
      return null;
    },
    "agent.pause": async ({ agent: a }) => { const ag = agent(a); await signed("pause", ag.name, `pause ${ag.name}`); if (live.has(a)) finish(a, "interrupted", "stopped"); ag.state = "paused"; changed.agent(ag); return null; },
    "agent.resume": async ({ agent: a }) => {
      const ag = agent(a); await signed("resume", ag.name, `resume ${ag.name}`); ag.state = "idle"; delete ag.reason; changed.agent(ag);
      const m = nextFor(a);
      if (m) { delete m.waitReason; try { start(a, m); } catch { /* still waits */ } }
      return null;
    },
    "agent.restart": ({ agent: a }) => {
      const ag = agent(a);
      if (live.has(a)) finish(a, "interrupted", "stopped");
      ag.state = "provisioned"; changed.agent(ag); log(a, "info", "restarting its unit");
      at(1500, () => { ag.state = "idle"; delete ag.reason; changed.agent(ag); log(a, "info", "ready"); });
      return null;
    },
    "agent.archive": async ({ agent: a }) => {
      const ag = agent(a);
      await signed("archive", ag.name, `archive ${ag.name}: its home is kept as an archive; it never runs again`);
      if (live.has(a)) finish(a, "interrupted", "stopped");
      ag.state = "archived"; changed.agent(ag);
      const h = host(ag.host); h.gen++; changed.host(h);
      record({ kind: "host", name: h.name }, "deprovision", ag.name, "stopped, masked, home archived, accounts removed", false);
      return null;
    },
    "agent.set-budget": ({ agent: a, perDay }) => { const ag = agent(a); ag.budgetPerDay = perDay === null ? null : Number(perDay); changed.agent(ag); record(person, "budget", ag.name, perDay === null ? "no daily budget" : `daily budget ${(Number(perDay) * 100).toFixed(0)}% of a 5-hour limit`, true); return null; },
    "agent.set-permissions": async ({ agent: a, mode, allowed }) => {
      const ag = agent(a);
      const widen = mode === "allow-all" || (Array.isArray(allowed) && allowed.some((x: string) => !ag.permissions.allowed.includes(x)));
      if (widen) await signed("widen", ag.name, `permissions: ${mode}${allowed ? ` (${allowed.join(", ")})` : ""}`);
      ag.permissions = { mode: mode ?? ag.permissions.mode, allowed: Array.isArray(allowed) ? [...allowed] : ag.permissions.allowed };
      changed.agent(ag); return structuredClone(ag.permissions);
    },
    "message.post": ({ from, to, body, inReplyTo }) => { const f = agent(from); return { ...post({ kind: "agent", id: f.id, name: f.name }, agent(to).id, String(body), inReplyTo) }; },
    "host.set-online": ({ host: h, online }) => {
      const hh = host(h);
      hh.state = online ? "online" : "offline"; hh.lastSeen = now(); changed.host(hh);
      for (const a of hh.agents) {
        const ag = agent(a);
        if (!online && live.has(a)) finish(a, "error", "host_offline");
        if (!online && ag.state !== "archived") { ag.reason = "host_offline"; changed.agent(ag); }
        if (online && ag.reason === "host_offline") { delete ag.reason; changed.agent(ag); const m = nextFor(a); if (m) at(1000, () => { try { start(a, m); } catch { /* still waits */ } }); }
      }
      record({ kind: "service", name: "fleet service" }, online ? "host.online" : "host.offline", hh.name, online ? "lease renewals resumed" : "no lease renewal for 10 minutes", false);
      if (online) closeRecords((r) => r.kind === "host" && r.host === hh.id);
      else if (!records.some((r) => r.state === "open" && r.kind === "host" && r.host === hh.id)) openRecord({ kind: "host", host: hh.id, title: `${hh.name} is offline`, detail: "No lease renewal for 10 minutes: its agents can't run turns until it's back.", blocking: false, ref: hh.id });
      return null;
    },
    "host.revoke": async ({ host: h }) => {
      const hh = host(h);
      await signed("revoke", hh.name, `revoke ${hh.name}: its certificate stops working; its agents stop`);
      for (const a of hh.agents) { if (live.has(a)) finish(a, "interrupted", "stopped"); const ag = agent(a); if (ag.state !== "archived") { ag.state = "stopped"; ag.reason = "host_revoked"; changed.agent(ag); } }
      hh.state = "revoked"; changed.host(hh); closeRecords((r) => r.kind === "host" && r.host === hh.id); return null;
    },
    "pool.set-state": ({ sub, state }) => { const p = pool(sub); p.state = state; for (const x of p.profiles) if (x.state !== "retired") x.state = state === "login-expired" ? "login-expired" : "bound"; changed.pool(p); poolRecord(p); return null; },
    "pool.renew-login": ({ sub }) => { const p = pool(sub); p.state = "ok"; for (const x of p.profiles) if (x.state === "login-expired") x.state = "bound"; changed.pool(p); poolRecord(p); record({ kind: "host", name: "host" }, "login", p.label, "signed in again on the host", false); return null; },
    // ---- questions (F1): the agent asks, revises or withdraws; the person answers (signed) or declines. The answer
    //  or the refusal reaches the agent as a message from the person, naming the revision it answers.
    "question.ask": ({ agent: a, title, questions: qs, blocking = false, approval = false, text }) => {
      const ag = agent(a);
      if (ag.state === "archived") fail("archived", `${ag.name} is archived`);
      const set = approval ? questions.askApproval(ag.id, String(title ?? ""), String(text ?? title ?? "")) : questions.ask(ag.id, String(title ?? ""), qs, !!blocking);
      return structuredClone(set);
    },
    "question.revise": ({ set, questions: qs, note = "" }) => structuredClone(questions.revise(String(set), qs, String(note))),
    "question.withdraw": ({ set, note = "" }) => structuredClone(questions.withdraw(String(set), String(note))),
    "question.answer": async ({ set, revision, values }) => {
      const s = questions.find(String(set)), ag = agent(s.agent);
      if (s.state !== "open") fail("set_closed", `the set is ${s.state}`);
      if (ag.state === "archived") fail("archived", `${ag.name} is archived: it can't take answers`);
      // (what is signed is what is stored: the answers are checked and copied first, and the statement binds the set,
      //  its revision and those answers; the caller's object is never read again)
      const rev = Number(revision), v = questions.canonical(s.id, rev, values);
      await signed("answer", ag.name, `answer set ${s.id} "${s.title}" revision ${rev}: ${JSON.stringify(v)}`);
      // (the agent may have been archived while the person signed: checked again at commit)
      if (agent(s.agent).state === "archived") fail("archived", `${ag.name} is archived: it can't take answers`);
      const done = questions.answer(s.id, rev, v);
      post({ kind: "human", id: "you", name: "you" }, ag.id, answerText(done), undefined, "queue");
      return structuredClone(done);
    },
    "question.decline": ({ set }) => {
      const s = questions.find(String(set)), ag = agent(s.agent);
      const done = questions.decline(s.id);
      if (ag.state !== "archived") post({ kind: "human", id: "you", name: "you" }, ag.id, declineText(done), undefined, "queue");
      return structuredClone(done);
    },
    // ---- records the host opens itself (a supervised service died, a policy blocked an agent), and the person's
    //  answer to them: "dismiss", or "restart" (signed) for a service
    "record.open": ({ kind, agent: a, host: h, title, detail = "", ref }) => {
      if (kind !== "service" && kind !== "policy") fail("bad_form", "the host opens service and policy records; the fleet opens the rest");
      if (typeof title !== "string" || !title) fail("bad_form", "a title is required");
      return { ...openRecord({ kind, ...(a ? { agent: agent(a).id } : {}), ...(h ? { host: host(h).id } : {}), title, detail: String(detail), blocking: false, ...(ref ? { ref: String(ref) } : {}) }) };
    },
    "record.resolve": async ({ id: rid, action = "dismiss" }) => {
      const r = records.find((x) => x.id === rid) ?? fail("not_found", `no record ${rid}`);
      if (r.state !== "open") fail("bad_state", `the record is ${r.state}`);
      if (action === "restart") {
        if (r.kind !== "service") fail("bad_form", "only a service restarts");
        await signed("approve", r.title, `restart: ${r.title}`);
      } else if (action !== "dismiss" || (r.kind !== "service" && r.kind !== "policy")) fail("bad_form", "questions, permissions, hosts and pools are resolved by answering them");
      closeRecords((x) => x === r);
      return { ...r };
    },
    "clock.speed": ({ x }) => clock.speed(Number(x)),
  };

  // (a pool every login of which needs signing in again, or is at its limit, needs the person until it's fixed)
  const poolRecord = (p: Pool) => {
    if (p.state === "ok") return closeRecords((r) => r.kind === "pool" && r.ref === p.sub);
    const title = p.state === "login-expired" ? `${p.label}: sign in again on the host` : `${p.label} is at its usage limit`;
    closeRecords((r) => r.kind === "pool" && r.ref === p.sub && r.title !== title);
    if (!records.some((r) => r.state === "open" && r.kind === "pool" && r.ref === p.sub)) openRecord({ kind: "pool", title, blocking: false, ref: p.sub });
  };

  // (cloning: the plans prepared, by op_id, with their exact manifest text and, once applied, their result)
  const clonePlans = new Map<string, { manifest: string; result: Agent[] | null }>();
  const lastDone = (a: string) => { const f = [...(events.get(a) ?? [])].reverse().find((e) => e.type === "turn_finished"); return f ? (f as { turn_id: string }).turn_id : null; };

  const scenario = (name: string) => {
    const vm = hosts.find((h) => h.kind === "vm")!, claude = pools.find((p) => p.harness === "claude")!, codex = pools.find((p) => p.harness === "codex")!;
    switch (name) {
      case "normal":
        errors = { stallNext: false };
        for (const h of hosts) if (h.state === "offline") ops["host.set-online"]({ host: h.id, online: true });
        for (const p of pools) if (p.state !== "ok") ops["pool.renew-login"]({ sub: p.sub });
        for (const a of agents) if (a.reason === "budget") { a.spendToday = 0; delete a.reason; changed.agent(a); }
        closeRecords((r) => r.kind === "service" || r.kind === "policy");
        break;
      case "host-offline": ops["host.set-online"]({ host: vm.id, online: false }); break;
      case "login-expired": ops["pool.set-state"]({ sub: claude.sub, state: "login-expired" }); break;
      case "pool-exhausted": codex.state = "exhausted"; for (const x of codex.profiles) x.util5h = 1; changed.pool(codex); poolRecord(codex); break;
      // (the first rate-limit report of its next turn crosses it)
      case "turn-limit": { const a = agents.find((x) => x.state === "idle"); if (a) { a.budgetPerDay = a.spendToday + 0.002; changed.agent(a); } break; }
      case "stalled": { errors.stallNext = true; const a = agents.find((x) => x.state === "idle"); if (a) { a.stallWindowMs = 60_000; changed.agent(a); } break; }
      case "team": {
        // (three agents of one owner on one host, sharing its project directory; they talk over the host's local bus)
        const mk = (nm: string, harness: Harness): Agent => {
          const p = pools.find((x) => x.harness === harness)!;
          const ag: Agent = { id: id("a"), name: nm, host: vm.id, harness, pool: p.sub, state: "idle", budgetPerDay: null, spendToday: 0, stallWindowMs: 15 * MIN,
            permissions: { mode: "allow-listed", allowed: ["read_file", "edit_file", "write_file", "bash"] }, usage: { turns: 0, inputTokens: 0, outputTokens: 0, costToday: 0 }, createdAt: now() };
          agents.push(ag); vm.agents.push(ag.id); p.use.push(ag.id); changed.agent(ag); return ag;
        };
        if (vm.state !== "online") ops["host.set-online"]({ host: vm.id, online: true });
        const lead = mk("coordinator", "claude"), w1 = mk("implementer", "codex"), w2 = mk("tester", "claude");
        team.set(lead.id, { role: "coordinator", peers: [w1.id, w2.id] });
        team.set(w1.id, { role: "worker", peers: [lead.id] });
        team.set(w2.id, { role: "worker", peers: [lead.id] });
        vm.gen++; changed.host(vm);
        record(person, "team", vm.name, "team mode: coordinator, implementer and tester share the host's project directory", true);
        post({ kind: "human", id: "you", name: "you" }, lead.id, "Make the CSV parser trim whitespace in every field, with tests.");
        break;
      }
      default: fail("bad_form", `no scenario ${name}`);
    }
    emit({ type: "scenario", name });
  };

  return {
    get hosts() { return structuredClone(hosts); },
    get agents() { return structuredClone(agents); },
    get pools() { return structuredClone(pools); },
    get audit() { return structuredClone(audit); },
    get messages() { return structuredClone(messages); },
    get pairings() { return structuredClone(pairings); },
    get approvals() { return structuredClone(approvals); },
    get questions() { return structuredClone(questions.sets); },
    get records() { return structuredClone(records); },
    turnEvents: (a) => structuredClone(events.get(a) ?? []),
    logs: (a) => structuredClone(logsBy.get(a) ?? []),
    load: async (a) => { try { agent(a); } catch (e) { throw toErr(e); } },
    async query(name, args = {}) {
      const limit = Math.max(1, Math.min(500, Number(args.limit ?? 50)));
      if (name === "audit") {
        const before = args.before === undefined ? Infinity : Number(args.before);
        return structuredClone(audit.filter((e) => e.seq < before).reverse().slice(0, limit));
      }
      if (name === "records") {
        // (the cursor is the last record of the previous page: records made in the same instant are never skipped)
        const from = args.after === undefined ? 0 : records.findIndex((r) => r.id === args.after) + 1;
        if (from === 0 && args.after !== undefined) return Promise.reject({ code: "not_found", message: `no record ${args.after}` } satisfies ActError);
        return structuredClone(records.slice(from).filter((r) => !args.state || r.state === args.state).slice(0, limit));
      }
      return Promise.reject({ code: "bad_op", message: `no query ${name}` } satisfies ActError);
    },
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
    act(op, args = {}) {
      const f = ops[op];
      if (!f) return Promise.reject({ code: "bad_op", message: `no op ${op}` } satisfies ActError);
      // (every op calls signed() before its first await, so the flag covers exactly this call)
      byPage = args.signedBy === "page";
      try { return Promise.resolve(f(args)).catch((e) => Promise.reject(toErr(e))); } catch (e) { return Promise.reject(toErr(e)); } finally { byPage = false; }
    },
    scenario: (name) => { try { scenario(name); } catch (e) { throw toErr(e); } },
    scenarios: SCENARIOS,
    clock,
    setMessagePolicy: (fn) => { allowRoute = fn; },
  };
}

function toErr(e: unknown): ActError {
  if (e instanceof Fail || e instanceof QuestionError) return { code: e.code, message: e.message };
  return { code: "internal", message: String((e as Error)?.message ?? e) };
}
