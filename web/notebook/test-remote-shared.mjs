// ci: web-browser/board-unit.1 order=56 runner=bun
// remote-kernel.js in a shared kernel session (design/shared-kernel-session.md §5-6), a person's page and an agent's
// attachment on one session of FakeSharedGateway (remote-fake.js, the gateway's --pages mode):
// - both bind as observers, each told its own attachment; nobody drives; a run is not sent, and says who drives;
// - the person's Take over: this page drives, runs, and the agent's kernel sees the driver and the run on its watch;
// - the agent can't take over from the person (not-allowed), and a kernel never takes over by itself: every refusal
//   (not-driver, stale, barrier, not-allowed) is said and never retried, and no takeover is ever sent unasked;
// - the person hands over to the agent; the agent runs; the person observes that run's output read-only;
// - the person takes over during the agent's run: the run is interrupted, a barrier holds until it ends, and a run
//   meanwhile is refused (barrier), then runs once it clears;
// - a watch that ends "slow" is reopened from its last seq; the driver leaving makes nobody the driver;
// - Stop and Restart from a page that doesn't drive aren't sent.
//   bun web/notebook/test-remote-shared.mjs
import { RemoteClient } from "./remote-client.js";
import { RemoteKernel, NOTES } from "./remote-kernel.js";
import { FakeSharedGateway } from "./remote-fake.js";

setTimeout(() => { console.log("FAIL the tests did not finish within 60 s"); process.exit(1); }, 60_000).unref?.();
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const fast = (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5)));
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
async function until(cond, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
function sink() {
  let end;
  const s = {
    outs: [], terminal: null, started: false, ended: new Promise((r) => (end = r)),
    start() { s.started = true; }, out(t, e) { s.outs.push([t, !!e]); }, display() {}, interact() {}, clear() {},
    done(ms, x) { s.terminal ??= ["done", x ?? {}]; end(); },
    stopped(m) { s.terminal ??= ["stopped", m]; end(); },
    skipped(x) { s.terminal ??= ["skipped", x?.note]; end(); },
  };
  return s;
}
async function run(kernel, code) {
  const s = sink();
  kernel.execute(code, { mode: "python" }, s);
  await Promise.race([s.ended, tick(5000)]);
  return s;
}
const text = (s) => s.outs.map(([t]) => t).join("");

async function page(fake, actor) {
  const att = fake.attach(actor);
  let token = null;
  const client = await RemoteClient.create({ base: fake.base, token: () => token, fetch: att.fetch });
  token = fake.issueToken(client.jkt);
  const kernel = new RemoteKernel({ client, notebook: "nb", clientId: actor.replace(/\W/g, ""), sleep: fast, shared: true });
  const drivers = [], watch = [], statuses = [];
  kernel.on("driver", (d) => drivers.push(d));
  kernel.on("watch", (w) => watch.push(w));
  kernel.on("status", (t) => statuses.push(t));
  return { att, kernel, drivers, watch, statuses };
}
const takeovers = (fake) => fake.calls.filter(([m, p]) => m === "POST" && /\/takeover$/.test(p)).length;

const fake = new FakeSharedGateway();
fake.kernel = async (code) => {
  if (code === "slow") await new Promise((r) => setTimeout(r, 300));
  return { events: [{ type: "stream", name: "stdout", text: `ran: ${code}\n` }], outcome: { status: "ok", ms: 1 } };
};
const P = await page(fake, "person");
const A = await page(fake, "agent:a1");

// ================= both bind as observers; nobody drives
{
  check(await P.kernel.start() && await A.kernel.start(), "the person's page and the agent's attachment bind");
  check(P.kernel.session.self?.page === P.att.page && A.kernel.session.self?.page === A.att.page && P.kernel.session.driver === null,
    "each is told its own attachment; nobody drives");
  check(!P.kernel.driving && !A.kernel.driving, "neither drives");
  const runs0 = fake.calls.filter(([m, p]) => m === "POST" && /\/runs$/.test(p)).length;
  const s = await run(P.kernel, "1+1");
  check(fake.calls.filter(([m, p]) => m === "POST" && /\/runs$/.test(p)).length === runs0, "a page that doesn't drive sends no run request at all");
  check(s.terminal?.[0] !== "done" && /nobody is driving this kernel\. Take over to run/.test(String(s.terminal?.[1] ?? "")) && fake.executions.length === 0,
    `a run with nobody driving: not sent, and said (${JSON.stringify(s.terminal)})`);
}

// ================= the person takes over and runs; the agent watches
{
  check(await P.kernel.takeDriver() && P.kernel.driving && !A.kernel.driving, "Take over: the person's page drives");
  check(await until(() => A.kernel.session.driver?.page === P.att.page), "the agent's kernel sees the new driver on its watch");
  const s = await run(P.kernel, "x = 1");
  check(s.terminal?.[0] === "done" && text(s) === "ran: x = 1\n", `the driver's run runs (${JSON.stringify(s.terminal)})`);
  check(await until(() => A.watch.some((w) => w.run?.state === "done" && w.run.actor === "person")), "the agent's watch sees the person's run start and end");
  // (the agent: not the driver: not sent, and said who drives)
  const n = fake.executions.length;
  const a = await run(A.kernel, "y = 2");
  check(/the person is driving/.test(String(a.terminal?.[1] ?? "")) && fake.executions.length === n, `the agent's run while the person drives: not sent (${a.terminal?.[1]?.trim()})`);
  // (the person's second tab: also "person", but not this attachment: it doesn't drive, and says so)
  const P2 = await page(fake, "person");
  check(await P2.kernel.start() && !P2.kernel.driving && P2.kernel.session.self.actor === "person", "the person's second tab is \"person\" too, and doesn't drive");
  const p2 = await run(P2.kernel, "from_tab_2");
  check(/your other tab is driving this kernel/.test(String(p2.terminal?.[1] ?? "")), `…its run says the person's other tab drives (${p2.terminal?.[1]?.trim()})`);
  P2.kernel.close();
  fake.detach(P2.att.page);
  // (the agent can't take over from the person)
  const before = takeovers(fake);
  check(!(await A.kernel.takeDriver()) && P.kernel.driving && takeovers(fake) === before + 1, "an agent's takeover from the person is refused (not-allowed)");
}

// ================= a page that doesn't drive asks nothing; its own attachment can't be replaced (the person drives)
{
  // (completion is the driver's: nothing sent)
  const c0 = fake.calls.filter(([m, p]) => m === "POST" && /\/complete$/.test(p)).length;
  const ans = await A.kernel.ask({ complete: "pri" }, "python", "FALLBACK");
  check(ans === "FALLBACK" && fake.calls.filter(([m, p]) => m === "POST" && /\/complete$/.test(p)).length === c0, "a page that doesn't drive sends no completion");
  // (a watch snapshot naming another page as this one: not applied, the watch stopped, never driving)
  const Q = await page(fake, "person");
  const enc2 = new TextEncoder();
  fake.raws.push({ method: "GET", re: /\/watch$/, make: () => new Response(new ReadableStream({ start(c) {
    c.enqueue(enc2.encode(`data: ${JSON.stringify({ seq: 999, self: { actor: "person", page: P.att.page }, driver: { actor: "person", page: P.att.page, epoch: fake.epoch }, run: null, barrier: null })}\n\n`));
  } }), { status: 200, headers: { "Content-Type": "text/event-stream", "DPoP-Nonce": fake.nonce } }) });
  check(await Q.kernel.start(), "another person tab binds");
  check(await until(() => Q.statuses.some((t) => /named another page as this one/.test(t))) && Q.kernel.session.self.page === Q.att.page && !Q.kernel.driving && Q.kernel.watchCtl.signal.aborted,
    "a watch snapshot naming the driver's page as this one is refused: self unchanged, not driving, the watch stopped");
  // (a takeover answer naming another page as this one: refused)
  fake.intercept("POST", /\/takeover$/, { respond: { status: 200, body: { role: "owner", self: { actor: "person", page: P.att.page }, driver: { actor: "person", page: P.att.page }, epoch: fake.epoch, barrier: null } } });
  check(!(await Q.kernel.takeDriver()) && !Q.kernel.driving && Q.kernel.session.self.page === Q.att.page && Q.statuses.some((t) => /Take over: the gateway's answer was not valid/.test(t)),
    "a takeover answer naming another page as this one is refused, and said");
  Q.kernel.close();
  fake.detach(Q.att.page);
  // (the driver's Restart whose answer is lost: said, and no fence, no takeover)
  const t0 = takeovers(fake);
  fake.intercept("POST", /\/restart$/, { lose: true });
  P.kernel.restart();
  check(await until(() => P.statuses.some((t) => /restart's answer was lost; whether the kernel restarted is unknown/.test(t))), "a lost Restart answer is said as unknown");
  await tick(50);
  check(takeovers(fake) === t0 && !P.kernel.needsFence && P.kernel.driving, "…and never starts a fence or a takeover");
}

// ================= refusals are said, never retried, never a takeover
{
  const t0 = takeovers(fake), calls0 = fake.calls.length;
  for (const [error, extra, want] of [["stale", {}, NOTES.stale], ["barrier", { run: "rq.x" }, NOTES.barrier], ["not-driver", { driver: { actor: "agent:a1", page: A.att.page, epoch: 99 } }, NOTES.notDriver("agent a1")]]) {
    fake.intercept("POST", /\/runs$/, { respond: { status: 409, body: { error, ...extra } } });
    const s = await run(P.kernel, `z_${error}`);
    check(s.terminal?.[0] === "stopped" && s.terminal[1] === want, `409 ${error}: said as such (${JSON.stringify(s.terminal?.[1])})`);
    if (error === "not-driver") {
      check(!P.kernel.driving && P.kernel.session.driver?.actor === "agent:a1", "…a not-driver answer's driver is the session's now");
      // (the truth comes back from the watch; here the test puts it back)
      P.kernel.setSession({ driver: { actor: "person", page: P.att.page, epoch: fake.epoch } });
    }
  }
  const runsSent = fake.calls.slice(calls0).filter(([m, p]) => m === "POST" && /\/runs$/.test(p)).length;
  check(takeovers(fake) === t0 && runsSent === 3, `no takeover was sent, and no refused run was sent again (${runsSent} run requests for 3 runs)`);
}

// ================= the person hands over to the agent; the person observes the agent's run
{
  check(await P.kernel.handOver("a1") && !P.kernel.driving, "Let a1 drive: the person's page no longer drives");
  check(await until(() => A.kernel.driving), "the agent drives (its watch says so)");
  const s = await run(A.kernel, "agent_cell");
  check(s.terminal?.[0] === "done" && text(s) === "ran: agent_cell\n", "the agent's run runs");
  check(await until(() => P.watch.some((w) => w.run?.actor === "agent:a1" && w.run.state === "running")), "the person's watch sees the agent's run");
  const rq = P.watch.find((w) => w.run?.actor === "agent:a1").run.request;
  const seen = [];
  for await (const ev of P.kernel.observe(rq)) { seen.push(ev); if (ev.type === "terminal") break; }
  check(seen.some((e) => e.type === "stream" && e.text === "ran: agent_cell\n"), "the person observes that run's output, read-only");
  check(!(await P.kernel.handOver("a1")), "a page that doesn't drive can't hand over");
}

// ================= the person takes over during the agent's run: interrupted, a barrier, then the person runs
{
  const s = sink();
  A.kernel.execute("slow", { mode: "python" }, s);
  await until(() => fake.binding().busy !== null);
  check(await P.kernel.takeDriver() && P.kernel.driving, "Take over during the agent's run: the person drives at once");
  await Promise.race([s.ended, tick(3000)]);
  check(s.terminal?.[0] === "done" && s.terminal[1]?.error === true || /KeyboardInterrupt|Interrupt/.test(JSON.stringify(s.terminal)), `the agent's run is interrupted (${JSON.stringify(s.terminal)})`);
  check(await until(() => P.kernel.session.barrier === null), "the barrier clears when the interrupted run ends");
  const r = await run(P.kernel, "after_takeover");
  check(r.terminal?.[0] === "done" && text(r) === "ran: after_takeover\n", "then the person's run runs");
  check(P.watch.some((w) => w.transition?.interrupted) || A.watch.some((w) => w.transition?.interrupted), "the transition is watched, naming the interrupted run");
}

// ================= a slow watch is reopened from its last seq
{
  fake.watchFaults.slowAfter = 1;
  fake.watchFaults.page = A.att.page;
  const seq0 = A.kernel.session.seq;
  const doneBefore = A.watch.filter((w) => w.run?.state === "done" && w.run.actor === "person").length;
  await run(P.kernel, "w1");
  await run(P.kernel, "w2");
  check(await until(() => A.watch.filter((w) => w.run?.state === "done" && w.run.actor === "person").length === doneBefore + 2), "after a slow end, the watch is reopened and misses nothing (both later runs seen)");
  check(A.kernel.session.seq > seq0, "…from its last seq");
}

// ================= Stop and Restart from a page that doesn't drive aren't sent; the driver leaving
{
  const calls0 = fake.calls.length;
  A.kernel.interrupt();
  A.kernel.restart();
  check(!fake.calls.slice(calls0).some(([m, p]) => m === "POST" && /\/(interrupt|restart)$/.test(p)) && A.statuses.some((t) => /Stop: the person is driving/.test(t)),
    "Stop and Restart from a page that doesn't drive: not sent, said");
  fake.detach(P.att.page);
  check(await until(() => A.kernel.session.driver === null && !A.kernel.driving), "the driver leaves: nobody drives");
}

P.kernel.close();
A.kernel.close();
check(P.kernel.watchCtl?.signal.aborted && A.kernel.watchCtl?.signal.aborted, "closing a kernel ends its watch");
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
