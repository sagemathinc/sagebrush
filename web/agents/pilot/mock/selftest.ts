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

// Needs you: question sets (revisions, stale answers, closed sets), approvals, and the records that follow them
{
  const g = createMockFleet({ manual: true }), [x, y] = g.agents;
  const step = async (ms: number) => { for (let i = 0; i < ms / 100; i++) { g.clock.advance(100); await Promise.resolve(); } };
  const done = async <T>(p: Promise<T>) => { let r: T | undefined, err: unknown; p.then((v) => (r = v), (e) => (err = e)); await step(2000); if (err) throw err; return r as T; };
  const got: string[] = []; g.subscribe((e) => got.push(e.type));
  const Q = (id: string, text: string, labels: string[]) => ({ id, header: id, text, kind: "single" as const, options: labels.map((label) => ({ label })), other: false });
  type Set = { id: string; revision: number; state: string };
  const s = await done(g.act("question.ask", { agent: x.id, title: "Two choices", questions: [Q("a", "Which branch?", ["main", "dev"]), Q("b", "Squash?", ["yes", "no"])], blocking: true }) as Promise<Set>);
  const rec = () => g.records.find((r) => r.ref === s.id)!;
  ok(s.revision === 1 && rec()?.kind === "question" && rec().state === "open" && rec().blocking, "an agent asks: the set is open and Needs you has its record", g.records);
  let e = await g.act("question.ask", { agent: x.id, title: "dup ids", questions: [Q("a", "?", ["1"]), Q("a", "?", ["2"])] }).catch((z) => z);
  ok(e.code === "bad_form", "two questions with one id: refused", e);
  // (revision 2 changes question a only)
  await done(g.act("question.revise", { set: s.id, questions: [Q("a", "Which branch, now that dev is gone?", ["main", "release"]), Q("b", "Squash?", ["yes", "no"])], note: "dev was deleted" }));
  ok(g.questions.find((q) => q.id === s.id)!.revision === 2 && g.questions.find((q) => q.id === s.id)!.history.length === 2, "a revision keeps the earlier one");
  e = await g.act("question.answer", { set: s.id, revision: 1, values: { a: { choice: ["dev"], text: "" }, b: { choice: ["yes"], text: "" } }, signedBy: "page" }).catch((z) => z);
  ok(e.code === "stale_revision" && g.questions.find((q) => q.id === s.id)!.state === "open", "an answer to words that changed since: stale_revision, still open", e);
  e = await g.act("question.answer", { set: s.id, revision: 2, values: { a: { choice: ["main"], text: "" } }, signedBy: "page" }).catch((z) => z);
  ok(e.code === "bad_form", "an answer that leaves a question unanswered: refused", e);
  const msgs = g.messages.length;
  const ans = await done(g.act("question.answer", { set: s.id, revision: 2, values: { a: { choice: ["main"], text: "" }, b: { choice: [], text: "only if the history is messy" } } }) as Promise<Set>);
  ok(ans.state === "answered" && rec().state === "answered" && g.approvals.some((a) => a.op === "answer" && a.state === "signed"), "answered: signed, and its record closes", { ans, rec: rec() });
  const told = g.messages.slice(msgs).find((m) => m.to === x.id && m.from.kind === "human");
  ok(!!told && /Answers to "Two choices" \(revision 2\)/.test(told.body) && /only if the history is messy/.test(told.body), "the agent is told the answers, naming the revision", told);
  e = await g.act("question.answer", { set: s.id, revision: 2, values: {}, signedBy: "page" }).catch((z) => z);
  ok(e.code === "set_closed", "an answered set takes no second answer: set_closed", e);
  // (a revision that only drops a question leaves it answered; one that changes an answered question opens it again)
  await done(g.act("question.revise", { set: s.id, questions: [Q("a", "Which branch, now that dev is gone?", ["main", "release"])], note: "squash is settled" }));
  ok(g.questions.find((q) => q.id === s.id)!.state === "answered", "a revision that only drops a question: still answered");
  await done(g.act("question.revise", { set: s.id, questions: [Q("a", "Which branch for the hotfix?", ["main", "release"])], note: "it's a hotfix" }));
  const re = g.questions.find((q) => q.id === s.id)!;
  ok(re.state === "open" && re.answer?.revision === 2 && rec().state === "open", "a revision that changes an answered question opens it again, keeping the earlier answer", re);
  // (an answer to revision 3 of words unchanged since 3 goes; withdrawing closes it)
  await done(g.act("question.withdraw", { set: s.id, note: "I found the answer in CONTRIBUTING.md" }));
  ok(rec().state === "withdrawn", "withdrawn: the record closes as withdrawn");
  e = await g.act("question.revise", { set: s.id, questions: [Q("a", "?", ["1"])] }).catch((z) => z);
  ok(e.code === "set_closed", "a withdrawn set can't be revised", e);
  // (declined: the agent is told)
  const d = await done(g.act("question.ask", { agent: y.id, title: "Tabs or spaces?", questions: [Q("t", "Tabs or spaces?", ["tabs", "spaces"])] }) as Promise<Set>);
  await done(g.act("question.decline", { set: d.id }));
  ok(g.messages.some((m) => m.to === y.id && /declined to answer "Tabs or spaces\?"/.test(m.body)) && g.records.find((r) => r.ref === d.id)!.state === "declined", "declined: the agent is told, the record closes");
  // (a one-click approval)
  const ap = await done(g.act("question.ask", { agent: x.id, title: "Approve the dev host", text: "n2-standard-32, about $1.20 an hour", approval: true }) as Promise<Set & { approval?: boolean; questions: { id: string; options: { label: string }[] }[] }>);
  ok(ap.approval && ap.questions.length === 1 && ap.questions[0].options.map((o) => o.label).join() === "Approve,Not now" && g.records.find((r) => r.ref === ap.id)!.kind === "approval", "an approval: one question, Approve or Not now, an approval record", ap);
  await done(g.act("question.answer", { set: ap.id, revision: 1, values: { decision: { choice: ["Approve"], text: "" } }, signedBy: "page" }));
  ok(g.messages.some((m) => m.to === x.id && /Approve the dev host.*\n- Approve the dev host: Approve/s.test(m.body)), "approved with one answer; the agent is told");
  // (archived: refused, the set stays open)
  const z = await done(g.act("question.ask", { agent: y.id, title: "Last one", questions: [Q("l", "Go?", ["yes"])] }) as Promise<Set>);
  await done(g.act("agent.archive", { agent: y.id, signedBy: "page" }));
  e = await g.act("question.answer", { set: z.id, revision: 1, values: { l: { choice: ["yes"], text: "" } }, signedBy: "page" }).catch((q) => q);
  ok(e.code === "archived" && g.questions.find((q) => q.id === z.id)!.state === "open", "an archived agent's set: refused (archived), still open", e);
  // (permission prompts, hosts and pools have records too, closed when answered or fixed)
  await done(g.act("agent.send", { agent: x.id, text: "Add a hello log line" }));
  await step(8000);
  const perm = g.records.find((r) => r.kind === "permission" && r.agent === x.id && r.state === "open");
  ok(!!perm && perm.blocking, "a permission prompt opens a record", g.records.slice(0, 3));
  await done(g.act("agent.answer", { agent: x.id, id: perm!.ref, decision: "once" }));
  ok(g.records.find((r) => r.id === perm!.id)!.state === "answered", "answering the prompt closes its record");
  await step(60_000);
  g.scenario("host-offline");
  const vm = g.hosts.find((h) => h.name === "build-vm")!;
  ok(g.records.some((r) => r.kind === "host" && r.host === vm.id && r.state === "open"), "a host offline opens a record");
  g.scenario("pool-exhausted");
  ok(g.records.some((r) => r.kind === "pool" && r.state === "open"), "a pool at its limit opens a record");
  g.scenario("normal"); await step(2000);
  ok(!g.records.some((r) => (r.kind === "host" || r.kind === "pool") && r.state === "open"), "fixed: their records close");
  // (host-side records: a service died, a policy blocked; dismissed, or restarted (signed))
  const sv = await done(g.act("record.open", { kind: "service", host: vm.id, title: "Service 'dev-server' exited with code 137", detail: "out of memory" }) as Promise<{ id: string }>);
  e = await g.act("record.open", { kind: "question", title: "x" }).catch((q) => q);
  ok(e.code === "bad_form", "the host can't open a question record", e);
  e = await g.act("record.resolve", { id: sv.id, action: "answer" }).catch((q) => q);
  ok(e.code === "bad_form", "a record resolves by dismiss or restart only", e);
  await done(g.act("record.resolve", { id: sv.id, action: "restart" }));
  ok(g.records.find((r) => r.id === sv.id)!.state === "resolved" && g.approvals.some((a) => a.op === "approve" && /dev-server/.test(a.subject)), "restart: signed, and the record resolves");
  e = await g.act("record.resolve", { id: s.id }).catch((q) => q);
  ok(e.code === "not_found", "resolving an unknown record: not_found", e);
  // (reads: records newest first; the paged queries)
  ok(g.records.every((r, i, all) => i === 0 || all[i - 1].created >= r.created), "records: newest first");
  const page = await g.query("records", { state: "open", limit: 50 }) as { state: string }[];
  ok(page.every((r) => r.state === "open") && page.length === g.records.filter((r) => r.state === "open").length, "query records by state", page.length);
  const au = await g.query("audit", { limit: 3 }) as { seq: number }[], au2 = await g.query("audit", { before: au[2].seq, limit: 3 }) as { seq: number }[];
  ok(au.length === 3 && au[0].seq > au[1].seq && au2[0].seq === au[2].seq - 1, "query audit pages newest first", { au, au2 });
  // (TESTS #2827 (1): records made in one instant page without a loss)
  for (const t of ["s1", "s2", "s3"]) await g.act("record.open", { kind: "policy", title: t });
  const p1 = await g.query("records", { state: "open", limit: 2 }) as { id: string; title: string }[];
  const p2 = await g.query("records", { state: "open", limit: 2, after: p1[1].id }) as { id: string; title: string }[];
  ok(p1.map((r) => r.title).join() === "s3,s2" && p2[0]?.title === "s1", "records in one instant: the next page starts after the last one shown", { p1, p2 });
  e = await g.query("records", { after: "nope" }).catch((q) => q);
  ok(e.code === "not_found", "a cursor that isn't a record: not_found", e);
  // (TESTS #2827 (3): a revision with two questions of one id is refused, like an ask)
  const dup = await done(g.act("question.ask", { agent: x.id, title: "Dup", questions: [Q("a", "A?", ["1"])] }) as Promise<Set>);
  e = await g.act("question.revise", { set: dup.id, questions: [Q("a", "A?", ["1"]), Q("a", "B?", ["2"])] }).catch((q) => q);
  ok(e.code === "bad_form" && g.questions.find((q) => q.id === dup.id)!.revision === 1, "a revision with two questions of one id: refused, nothing changes", e);
  // (SEC #2827: the answers are copied before signing, and must be among the options)
  {
    const s3 = await done(g.act("question.ask", { agent: x.id, title: "Ship it", text: "Ship the release?", approval: true }) as Promise<Set>);
    for (const bad of [["Approve", "Not now"], ["Ship anyway"], []]) {
      e = await g.act("question.answer", { set: s3.id, revision: 1, values: { decision: { choice: bad, text: bad.length ? "" : "maybe later" } }, signedBy: "page" }).catch((q) => q);
      ok(e.code === "bad_form", `an approval answered with ${JSON.stringify(bad)}: refused`, e);
    }
    const s4 = await done(g.act("question.ask", { agent: x.id, title: "Pick", questions: [Q("p", "Which?", ["a", "b"]), { id: "w", header: "w", text: "Why?", kind: "text", options: [], other: true }] }) as Promise<Set>);
    e = await g.act("question.answer", { set: s4.id, revision: 1, values: { p: { choice: ["a", "a"], text: "" }, w: { choice: [], text: "because" } }, signedBy: "page" }).catch((q) => q);
    ok(e.code === "bad_form", "a repeated choice: refused", e);
    e = await g.act("question.answer", { set: s4.id, revision: 1, values: { p: { choice: ["a"], text: "" }, w: { choice: ["a"], text: "because" } }, signedBy: "page" }).catch((q) => q);
    ok(e.code === "bad_form", "a choice for a text question: refused", e);
    const values = { decision: { choice: ["Approve"], text: "" } };
    let res: unknown; g.act("question.answer", { set: s3.id, revision: 1, values }).then((r) => (res = r), (z) => (res = z));
    values.decision.choice[0] = "Not now"; // (changed while the person signs)
    await step(2000);
    const stored = g.questions.find((q) => q.id === s3.id)!, signedAp = g.approvals.filter((a) => a.op === "answer").at(-1)!;
    ok(stored.state === "answered" && stored.answer!.values.decision.choice.join() === "Approve" && /"Approve"/.test(signedAp.summary) && signedAp.summary.includes(s3.id) && g.messages.some((m) => /- Ship it: Approve$/.test(m.body)), "the answer stored and sent is the one signed, not the caller's object changed meanwhile", { res, stored: stored.answer, signedAp });
  }
  // (TESTS #2827 (2): archived while the person signs the answer: refused at commit, still open, nothing sent)
  {
    const [u] = g.agents.filter((a) => a.state !== "archived");
    const s2 = await done(g.act("question.ask", { agent: u.id, title: "Mid-sign", questions: [Q("m", "Go?", ["yes"])] }) as Promise<Set>);
    const before = g.messages.length;
    let res: unknown; g.act("question.answer", { set: s2.id, revision: 1, values: { m: { choice: ["yes"], text: "" } } }).then((v) => (res = v), (z) => (res = z));
    await g.act("agent.archive", { agent: u.id, signedBy: "page" });
    await step(2000);
    ok((res as { code?: string })?.code === "archived" && g.questions.find((q) => q.id === s2.id)!.state === "open" && g.messages.length === before, "archived while the answer was being signed: refused, still open, nothing sent", { res, n: g.messages.length - before });
  }
  e = await g.query("nope").catch((q) => q);
  ok(e.code === "bad_op", "an unknown query: bad_op", e);
  e = await g.load("nobody").catch((q) => q);
  ok(e.code === "not_found" && (await g.load(x.id)) === undefined, "load: an unknown agent is not_found; a known one resolves", e);
  ok(got.includes("question") && got.includes("record"), "question and record events delivered");
}

// cloning (d2): prepare a manifest, sign and apply it; any time, from the last completed turn; idempotent by op_id
{
  const g = createMockFleet({ manual: true }), [x] = g.agents;
  const step = async (ms: number) => { for (let i = 0; i < ms / 100; i++) { g.clock.advance(100); await Promise.resolve(); } };
  const done = async <T>(p: Promise<T>) => { let r: T | undefined, err: unknown; p.then((v) => (r = v), (e) => (err = e)); await step(2500); if (err) throw err; return r as T; };
  type M = { op_id: string; snapshot: { turn: string | null }; clones: { id: string; name: string }[]; grant: { gen: number; entries: unknown[] } };
  await done(g.act("agent.set-permissions", { agent: x.id, mode: "allow-all", signedBy: "page" }));
  await done(g.act("agent.send", { agent: x.id, text: "First task" }));
  await step(60_000);
  const firstTurn = (g.turnEvents(x.id).filter((e) => e.type === "turn_finished").at(-1) as { turn_id: string }).turn_id;
  await g.act("agent.send", { agent: x.id, text: "Second task" });
  await step(1500);
  ok(g.agents.find((a) => a.id === x.id)!.state === "running", "the source is mid-turn");
  const m = await g.act("agent.clone-prepare", { source: x.id, names: ["x-2", "x-3"], mission: ["Mission A", "Mission B"], memory: "copy" }) as M;
  ok(m.snapshot.turn === firstTurn && m.clones.length === 2 && m.grant.entries.length === 2 && m.clones.every((c) => /^a/.test(c.id)), "prepare: the manifest names the last COMPLETED turn, preallocated ids and every grant entry", m);
  const approvals = g.approvals.length;
  let res: unknown; g.act("agent.clone", { manifest: m }).then((r) => (res = r), (e) => (res = e));
  await step(3000);
  const clones = res as { id: string; name: string; clonedFrom?: { agent: string; turn: string | null }; permissions: { mode: string } }[];
  ok(Array.isArray(clones) && clones.map((c) => c.id).join() === m.clones.map((c) => c.id).join() && clones.every((c) => c.clonedFrom?.agent === x.id && c.clonedFrom.turn === firstTurn), "apply: exactly the preallocated ids, cloned from the last completed turn, mid-turn", res);
  ok(g.agents.find((a) => a.id === x.id)!.state === "running", "the source's running turn is neither stopped nor waited for");
  ok(g.approvals.length === approvals + 1 && /x-2, x-3/.test(g.approvals.at(-1)!.summary) && new RegExp(`generation ${m.grant.gen}`).test(g.approvals.at(-1)!.summary), "one signed grant names every clone and its generation", g.approvals.at(-1));
  ok(clones.every((c) => c.permissions.mode === "allow-all"), "each clone has the source's permissions, as the manifest listed");
  ok(g.audit.filter((a) => a.op === "agent.clone").length === 2, "an audit entry per clone, naming its source and op");
  const again = await done(g.act("agent.clone", { manifest: m }) as Promise<{ id: string }[]>);
  ok(again.map((c) => c.id).join() === clones.map((c) => c.id).join() && g.agents.length === 4, "a replay of the same op: the same result, nothing new", again);
  let e = await g.act("agent.clone", { manifest: { ...m, clones: [m.clones[0], { ...m.clones[1], name: "x-9" }] } }).catch((q) => q);
  ok(e.code === "op_conflict", "a manifest changed after prepare: refused", e);
  await step(3000);
  ok(g.messages.some((q) => q.to === clones[0].id && q.body === "Mission A") && g.messages.some((q) => q.to === clones[1].id && q.body === "Mission B"), "each clone gets its own mission");
  ok(!g.messages.some((q) => (q.to === clones[0].id || q.to === clones[1].id) && /Second task|First task/.test(q.body)), "queued and past messages are not copied");
  // (stale: the source finishes another turn between prepare and apply)
  const m2 = await g.act("agent.clone-prepare", { source: x.id, names: ["x-4"] }) as M;
  await step(60_000);
  e = await g.act("agent.clone", { manifest: m2 }).catch((q) => q);
  ok(e.code === "stale_manifest" && !g.agents.some((a) => a.name === "x-4"), "the source moved on since prepare: stale, nothing made", e);
  for (const [args, what] of [[{ names: ["x-2"] }, "a name already taken"], [{ names: ["y", "y"] }, "two clones with one name"], [{ names: Array.from({ length: 21 }, (_, i) => `z${i}`) }, "more than 20"], [{ names: ["w"], memory: "share" }, "live sharing (deferred)"], [{ names: ["w"], history: "all" }, "an unknown history choice"], [{ names: ["w", "v"], mission: ["one"] }, "missions not one per clone"]] as const) {
    e = await g.act("agent.clone-prepare", { source: x.id, ...args }).catch((q) => q);
    ok(e.code === "bad_form", `prepare refuses ${what}`, e);
  }
  e = await g.act("agent.clone", { manifest: { op_id: "nope" } }).catch((q) => q);
  ok(e.code === "not_found", "apply without a prepared plan: not_found", e);
  const fresh = g.agents[1];
  const m3 = await g.act("agent.clone-prepare", { source: fresh.id, names: ["fresh-2"], memory: "empty" }) as M;
  ok(m3.snapshot.turn === null, "a source with no completed turn: the manifest says so (turn null)", m3);
  await done(g.act("agent.archive", { agent: fresh.id, signedBy: "page" }));
  e = await g.act("agent.clone-prepare", { source: fresh.id, names: ["late"] }).catch((q) => q);
  ok(e.code === "archived", "an archived source can't be cloned", e);
}

console.log(`${n - fails}/${n} passed`);
if (fails) process.exit(1);
