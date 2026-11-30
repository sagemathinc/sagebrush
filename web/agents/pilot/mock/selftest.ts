// The mock fleet's own check: every flow on a manual clock. Run: bun web/agents/pilot/mock/selftest.ts
import { createMockFleet } from "./index.ts";
import { apply, newThread } from "../../../workspace/agent-chat/events.ts";

let fails = 0, n = 0;
const ok = (c: unknown, what: string, d?: unknown) => { n++; if (!c) { fails++; console.log("FAIL", what, d === undefined ? "" : JSON.stringify(d).slice(0, 300)); } };
const f = createMockFleet({ manual: true });
const seen: string[] = [];
f.subscribe((e) => seen.push(e.type));
const run = async (ms: number) => { for (let i = 0; i < ms / 100; i++) { f.clock.advance(100); await Promise.resolve(); } };
const settle = async <T>(p: Promise<T>, ms = 2000) => { let r: T | undefined, err: unknown; p.then((x) => (r = x), (e) => (err = e)); await run(ms); if (err) throw err; return r as T; };

ok(f.hosts.length === 2 && f.agents.length === 2 && f.pools.length === 2, "seed: 2 hosts, 2 agents, 2 pools");
ok(f.scenarios.map((s) => s.name).join() === "normal,team,host-offline,login-expired,pool-exhausted,turn-limit,stalled", "scenarios listed");

// pairing: start, the host runs the command, approve (signed)
const p = await settle(f.act("pair.start", { kind: "vm" }) as Promise<{ code: string; command: string }>);
ok(/^\d{3}-\d{3}-\d{3}$/.test(p.code) && p.command.endsWith(p.code), "pair.start gives a code and a command", p);
let e = await f.act("pair.approve", { code: p.code }).catch((x) => x);
ok(e.code === "bad_state", "approve before the host asked: refused", e);
await f.act("pair.host-ran", { code: p.code, name: "gpu-vm" });
const h = await settle(f.act("pair.approve", { code: p.code }) as Promise<{ id: string; state: string }>);
ok(h.state === "online" && f.hosts.length === 3, "approved: the host is online", h);
ok(f.approvals.some((a) => a.op === "pair" && a.state === "signed"), "the pairing was person-signed");

// start an agent and chat: a scripted turn with a permission prompt
const a = await settle(f.act("agent.start", { host: h.id, harness: "claude", name: "helper" }) as Promise<{ id: string }>, 3000);
ok(f.agents.find((x) => x.id === a.id)?.state === "idle", "started agent is idle after provisioning");
await f.act("agent.send", { agent: a.id, text: "Add a hello log line" });
await run(5000);
const open = f.turnEvents(a.id).find((x) => x.type === "attention");
ok(open && (open as { state: string }).state === "open", "the turn asks permission", f.turnEvents(a.id).map((x) => x.type));
await f.act("agent.send", { agent: a.id, text: "also update the README" });
await run(500);
ok(f.messages.at(-1)!.state === "delivered", "a message mid-turn is delivered at once (steer)");
await f.act("agent.answer", { agent: a.id, id: (open as { id: string }).id, decision: "always" });
await run(20_000);
const evs = f.turnEvents(a.id);
ok(evs.at(-1)!.type === "turn_finished" && (evs.at(-1) as { outcome: string }).outcome === "completed", "the turn completes", evs.at(-1));
const th = newThread(a.id, "helper");
ok(evs.every((x) => apply(th, x, 0)) && th.entries.length === 1, "every event applies to an events.ts Thread in order");
ok(f.agents.find((x) => x.id === a.id)!.permissions.allowed.includes("bash"), "allow always adds the tool");

// errors: host offline, login expired, pool exhausted, budget, stalled
f.scenario("host-offline");
const vm = f.hosts.find((x) => x.name === "build-vm")!, onVm = f.agents.find((x) => x.host === vm.id)!;
await f.act("agent.send", { agent: onVm.id, text: "hi" });
ok(f.messages.at(-1)!.state === "queued" && f.messages.at(-1)!.waitReason === "host_offline", "host offline: the message waits", f.messages.at(-1));
f.scenario("normal"); await run(2000);
ok(f.messages.find((m) => m.to === onVm.id && m.body === "hi")!.state !== "queued", "back online: the waiting message is delivered");
await run(30_000);
f.scenario("login-expired");
e = await f.act("agent.start", { host: h.id, harness: "claude" }).catch((x) => x);
ok(e.code === "login_expired", "login expired: refused", e);
f.scenario("normal"); f.scenario("pool-exhausted");
e = await f.act("agent.start", { host: h.id, harness: "codex" }).catch((x) => x);
ok(e.code === "pool_exhausted", "pool exhausted: refused", e);
f.scenario("normal"); await run(60_000);
f.scenario("turn-limit");
const lim = f.agents.find((x) => x.budgetPerDay !== null && x.budgetPerDay - x.spendToday < 0.01 && x.state === "idle")!;
await f.act("agent.send", { agent: lim.id, text: "work" }); await run(20_000);
ok(f.turnEvents(lim.id).some((x) => x.type === "turn_finished" && (x as { code?: string }).code === "budget"), "turn limit: the turn stops with code budget", { name: lim.name, state: f.agents.find((x) => x.id === lim.id), last: f.turnEvents(lim.id).slice(-3), msg: f.messages.filter((m) => m.to === lim.id).slice(-2) });
f.scenario("normal"); await run(60_000);
f.scenario("stalled");
const st = f.agents.find((x) => x.stallWindowMs === 60_000)!;
await f.act("agent.send", { agent: st.id, text: "build it" }); await run(90_000);
ok(f.turnEvents(st.id).some((x) => x.type === "turn_finished" && (x as { code?: string }).code === "stalled"), "stalled: the turn stops with code stalled");

// stop, pause, archive (signed)
f.scenario("normal"); await run(60_000);
await f.act("agent.send", { agent: a.id, text: "again" }); await run(1500);
await settle(f.act("agent.stop", { agent: a.id }), 3000);
ok(f.turnEvents(a.id).at(-1)!.type === "turn_finished" && (f.turnEvents(a.id).at(-1) as { code?: string }).code === "stopped", "stop ends the turn (stopped)");
await settle(f.act("agent.pause", { agent: a.id }));
e = await f.act("agent.send", { agent: a.id, text: "x" }).then(() => f.messages.at(-1)).catch((x) => x);
ok((e as { waitReason?: string }).waitReason === "paused", "paused: a message waits", e);
await settle(f.act("agent.resume", { agent: a.id }), 1500);
ok(f.messages.find((m) => m.to === a.id && m.body === "x")!.state !== "queued", "resumed: the waiting message is delivered");
await run(30_000);
await settle(f.act("agent.archive", { agent: a.id }));
ok(f.agents.find((x) => x.id === a.id)!.state === "archived" && f.audit.some((x) => x.op === "deprovision"), "archive: archived, deprovision in the audit");

// team mode: coordinator and two workers on one host, local messages
f.scenario("team"); await run(60_000);
const local = f.messages.filter((m) => m.route === "local");
ok(local.length >= 4, "team: the agents message each other over the local bus", f.messages.map((m) => [m.from.name, m.route]));
ok(f.agents.filter((x) => ["coordinator", "implementer", "tester"].includes(x.name)).every((x) => x.usage.turns >= 1), "team: every member ran a turn");

// an op the page signed itself: no mock "confirm on your device" step
const before = f.approvals.length;
const team1 = f.agents.find((x) => x.name === "tester")!;
await settle(f.act("agent.pause", { agent: team1.id, signedBy: "page" }), 1500);
ok(f.approvals.length === before && f.agents.find((x) => x.id === team1.id)!.state === "paused", "signedBy page: no approval step, the op applies", { before, after: f.approvals.length });

// a page-signed op recorded with its receipt
const r = await f.act("ops.record-signed", { op: "approve", subject: "helper", statement: "approve npm install", keyId: "k1", sig: "c2ln" }) as { receipt: unknown };
ok(r.receipt && f.audit.at(-1)!.receipt?.keyId === "k1", "a page-signed op is recorded with its receipt");
ok(["host", "agent", "turn", "message", "approval", "audit", "pool", "log", "pairing", "scenario"].every((t) => seen.includes(t)), "every event type was delivered", [...new Set(seen)]);

// a person's Stop interrupts the turn only: the agent is idle, not blocked, and a fresh message starts a turn
{
  const a = f.agents.find((x) => x.name === "docs-writer")!;
  await f.act("agent.resume", { agent: a.id, signedBy: "page" }).catch(() => {});
  await settle(f.act("agent.send", { agent: a.id, text: "Tidy the README", mode: "queue" }), 300);
  await settle(f.act("agent.stop", { agent: a.id, signedBy: "page" }), 3000);
  const after = f.agents.find((x) => x.id === a.id)!;
  ok(after.state === "idle" && !after.reason, "Stop interrupts the turn and leaves the agent idle, not blocked", { state: after.state, reason: after.reason });
}
// the message policy (networks): a message between agents it refuses waits, undelivered
{
  const [x, y] = f.agents.filter((a) => a.state === "idle").slice(0, 2);
  f.setMessagePolicy(() => false);
  await settle(f.act("message.post", { from: x.id, to: y.id, body: "hello" }), 500);
  const m = f.messages.at(-1)!;
  ok(m.state === "queued" && m.waitReason === "no_network" && f.agents.find((a) => a.id === y.id)!.state === "idle", "a message no network allows waits, undelivered", m);
  f.setMessagePolicy(null);
}

// a held message stays held across the deferred wake after a turn (finish), with an allowed control that does go
{
  const g = createMockFleet({ manual: true }), [x, y] = g.agents;
  const step = async (ms: number) => { for (let i = 0; i < ms / 100; i++) { g.clock.advance(100); await Promise.resolve(); } };
  const done = async <T>(p: Promise<T>) => { let r: T | undefined; p.then((v) => (r = v), () => {}); await step(2000); return r as T; };
  await done(g.act("agent.set-permissions", { agent: y.id, mode: "allow-all", signedBy: "page" }));
  let allow = false;
  g.setMessagePolicy(() => allow);
  await done(g.act("agent.send", { agent: y.id, text: "Tidy the README", mode: "queue" }));
  await done(g.act("message.post", { from: x.id, to: y.id, body: "held" }));
  await step(100_000);
  const held = g.messages.find((m) => m.body === "held")!;
  ok(held.state === "queued" && held.waitReason === "no_network", "a held message stays held after the turn ends and its wake comes", held);
  allow = true;
  await done(g.act("agent.send", { agent: y.id, text: "Another pass", mode: "queue" }));
  await done(g.act("message.post", { from: x.id, to: y.id, body: "allowed" }));
  await step(100_000);
  const went = g.messages.find((m) => m.body === "allowed")!;
  ok(went.state !== "queued", "control: an allowed message queued behind a turn is delivered by the wake", went);
}

console.log(`${n - fails}/${n} passed`);
if (fails) process.exit(1);
