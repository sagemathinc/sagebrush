// ci: web-runner order=609 runner=bun
// A connection to a host that freezes with a message in it and delivers it later (a laptop asleep, a network gone): the
// page's own connection (host-client.ts) and its model of the chats (host-chats.ts), against the assembled host
// (host/src/main.ts) with the stand-in agents, through a line that can be frozen and let go. What must hold:
//   - a message without an answer stays in the chat, in doubt; it's never said not to be sent;
//   - one the person takes back never runs, whenever it's delivered;
//   - one sent twice runs once;
//   - guidance for a turn goes into that one, or back to the person: into no other turn, and it's no turn of its own;
//   - in several pages of one browser, what became of a message in one holds in all, and its words are in one box;
//   - what comes after the page stopped waiting isn't done, also when this device or the host slept, or a clock was set;
//   - all of it also when the page is loaded again at any moment, or another connection brings the message;
//   - a host from before all this: nothing is sent to it again by itself; the same, but for what only a newer host can promise.
//   bun web/workspace/hostlink/test-host-frozen.mjs
import "../../own-home.mjs";
import { createServer, connect as dialTcp } from "node:net";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../../../host/src/main.ts";
import { check, tempHome, until } from "../../../host/test/kit.mjs";
import { deviceKey } from "./device-key.ts";
import { b64u, clocks, connectHost, hello, LATE, OLD_MS } from "./host-client.ts";
import { asKept, behind, claim, fates, keepAsked, keepFailed, keepStay, readSent, sentHere, shareFate, staying, writeSent } from "./sent-record.ts";
import { cameBack } from "./came-back.ts";
import { HostChats, RESEND_MS, toldWords, UNSURE_CHARS, UNSURE_MAX } from "./host-chats.ts";

const { ok, done } = check("host-frozen");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = tempHome(), STUBS = new URL("../../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_HOLD = join(home, "hold");
const H = startHost({ dir: join(home, "state"), name: "test host", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const store = (() => { let k; return { get: async () => k, put: async (p) => (k ? "exists" : ((k = p), "put")), clear: async () => { k = undefined; } }; })();
const device = await deviceKey(store);

// ---- lines to the host that freeze: what's sent into one lies in it, and comes out when it's let go, even after the
//      page closed its end
const lines = [];
const proxy = createServer({ allowHalfOpen: true }, (a) => {
  const b = dialTcp({ port: H.transport.loopbackPort, host: "127.0.0.1", allowHalfOpen: true });
  const line = { frozen: false, held: [], a, b, freeze() { this.frozen = true; }, thaw() { this.frozen = false; for (const f of this.held.splice(0)) f(); } };
  const on = (f) => (line.frozen ? line.held.push(f) : f());
  a.on("data", (d) => on(() => b.write(d))); b.on("data", (d) => on(() => a.destroyed || a.write(d)));
  a.on("end", () => on(() => b.end())); b.on("end", () => on(() => a.end()));
  a.on("error", () => {}); b.on("error", () => {});
  a.on("close", () => on(() => b.end()));
  lines.push(line);
});
await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
const at = { host: H.transport.keys.id, key: b64u(H.transport.keys.noise.raw), way: { port: proxy.address().port } };

/** A page: its chats over whichever connection it has now, as the page's link gives them (host-live.ts). `ms`: how long
 *  it waits for a message's answer; `old`: the host gives no time and knows no chat.cancel, as before this. */
let codes = [H.pairingLink().code];
async function page({ ms = 1500, old = false, on = {}, kept } = {}) {
  const P = { client: null, calls: [], took: [], boxed: [], line: null, old };
  P.caller = {
    call: async (m, p, t) => {
      if (!P.client) return { closed: { code: 1006, reason: "not connected" }, unsent: true };
      P.calls.push([m, p?.id]);
      if (P.old && m === "chat.cancel") return { error: { code: -32601, message: "no such method" } };
      return P.client.call(m, p, m === "chat.send" ? ms : t);
    },
    get dated() { return !P.old && !!P.client?.dated; },
  };
  P.chats = new HostChats(P.caller, { landed: (_c, t) => P.took.push(["landed", t]), unsent: (_c, t) => P.took.push(["unsent", t]), begun: (_c, t, _theirs, was) => P.took.push([was, t]), old: (_c, t) => P.took.push(["old", t]), back: (_c, t) => P.boxed.push(t), ...on });
  P.open = async () => {
    const up = await connectHost(at, { device, onNotify: (m, p) => P.chats.notify(m, p), onClose: () => { P.client = null; } });
    if (!up.client) throw new Error(`no connection: ${JSON.stringify(up)}`);
    const h = await hello(up.client, { code: codes.shift() });
    if (!h.result) throw new Error(`no hello: ${JSON.stringify(h)}`);
    P.client = up.client; P.line = lines.at(-1);
  };
  P.drop = () => { P.client?.close(4408, "it stopped answering"); P.client = null; };
  if (!kept) { await P.open(); await P.chats.refresh(); }
  return P;
}
/** The page loaded again, not connected yet: another, with what the first kept at that moment (page/host-agents.ts).
 *  `ms`: as page's. */
async function reloaded(P, ms) {
  const kept = structuredClone([...P.chats.unansweredAll(), ...P.chats.takenAll().map((x) => ({ ...x, taken: true }))]), Q = await page({ kept, ms });
  P.drop();
  for (const x of kept) if (x.taken) Q.chats.keepTaken(x.conversation, x.text, x.id, x.told); else Q.chats.unanswered(x.conversation, x.text, x.id, x.at, x.steer, x.passed, x.turn);
  return Object.assign(Q, { kept });
}
/** the messages the host's log says were taken back */
const withdrawals = (id) => H.chats.get(id).after(0, 1e6).filter((e) => e.method === "chat.receipt" && e.params.reason === "withdrawn").map((e) => e.params.id);
const said = (id) => H.chats.get(id).after(0, 1e6).filter((e) => e.method === "chat.message").map((e) => e.params.text);
/** how many turns ran */
const turnsIn = (id) => H.chats.get(id).after(0, 1e6).filter((e) => e.method === "turn.event" && e.params.event.type === "turn_started").length;
const idle = (id) => until(() => H.chats.list().find((c) => c.id === id)?.running === false, 20_000);
const user = (t, words) => t.entries.filter((e) => e.kind === "user" && e.text === words);
/** the host has confirmed all that was taken back in these (a round trip for each, slow on a busy machine) */
const confirmed = (...l) => until(() => l.every((P) => !P.chats.takenAll().length), 5000);
const box = (P) => P.took.map((x) => x.join(":")).join();

try {
  // ---- frozen, given up on, delivered later: not done; in sight all along; sent again by itself, run once
  {
    const P = await page(), c = await P.chats.create("claude"), t = await P.chats.open(c.id);
    P.line.freeze();
    const r = await P.chats.send(c.id, "into the ice");
    ok("unsure" in r && user(t, "into the ice").length === 1 && user(t, "into the ice")[0].doubt === true, "a message into a frozen connection: no answer, and it stays in the chat, in doubt", r);
    ok(P.chats.inDoubt(c.id, r.id) && !box(P), "…never said not to be sent, nor put back in the box");
    const old = P.line;
    P.drop();
    old.thaw(); await sleep(300);
    ok(said(c.id).length === 0, "the connection delivers it after all, too late: not done", said(c.id));
    await P.open(); await P.chats.resume();
    ok(await until(() => said(c.id).length === 1, 5000), "connected again: the host's log doesn't have it, so it goes again");
    await idle(c.id); await until(() => !P.chats.unansweredAll().length && !user(t, "into the ice")[0]?.doubt, 5000);
    ok(said(c.id).join() === "into the ice" && turnsIn(c.id) === 1 && user(t, "into the ice").length === 1 && !user(t, "into the ice")[0].doubt && !P.chats.unansweredAll().length, "…and runs once, in the chat once, no longer in doubt", said(c.id));
    P.drop();
  }
  // ---- taken back while nothing can be reached: the host hears of it first, and it never runs, delivered before or after
  for (const [says, first] of [["delivered before the host hears that it was taken back", true], ["delivered after", false]]) {
    const P = await page({ ms: 1500 }), c = await P.chats.create("claude"), t = await P.chats.open(c.id);
    P.line.freeze();
    const r = await P.chats.send(c.id, "never mind"), old = P.line;
    const b = await (P.drop(), P.chats.takeBack(c.id, r.id));
    ok(b?.was === "later" && b.text === "never mind" && !user(t, "never mind").length, `taken back (${says}): its words are given back, and it's out of the chat`, b);
    if (first) { old.thaw(); await sleep(300); }
    await P.open(); P.calls.length = 0;
    await P.chats.resume();
    ok(P.calls[0]?.[0] === "chat.cancel" && P.calls[0][1] === r.id, "…the host is told first of all", P.calls);
    old.thaw(); await sleep(400);
    ok(await confirmed(P) && !said(c.id).length, "…and it never runs", said(c.id));
    // (the same words, now meant)
    const again = await P.chats.send(c.id, "never mind");
    ok(again.state === "started" && again.id !== r.id, "…the same words sent again are a message of their own, and run", again);
    await idle(c.id);
    P.drop();
  }
  // ---- the same connection answers again: what isn't sure is looked into there
  {
    const P = await page(), c = await P.chats.create("claude"), t = await P.chats.open(c.id);
    P.line.freeze();
    const r = await P.chats.send(c.id, "on the same line");
    P.line.thaw(); await sleep(300);
    ok("unsure" in r && !said(c.id).length, "held up too long, then delivered on the connection that's still open: not done", said(c.id));
    await P.chats.recheck(); await P.chats.recheck();
    ok(await until(() => said(c.id).length === 1, 5000), "looked into: it goes again");
    await idle(c.id); await sleep(100);
    ok(said(c.id).length === 1 && turnsIn(c.id) === 1 && user(t, "on the same line").length === 1 && !user(t, "on the same line")[0].doubt, "…and runs once, in the chat once", said(c.id));
    P.calls.length = 0;
    await P.chats.recheck();
    ok(!P.calls.length, "with nothing unsure, nothing is asked", P.calls);
    // (taken back before the line answers again)
    P.line.freeze();
    const q = await P.chats.send(c.id, "not this one"), back = P.chats.takeBack(c.id, q.id);
    await sleep(6300);
    ok((await back).was === "later", "(taken back, and the host can't say)");
    P.line.thaw();
    await P.chats.recheck(); await sleep(400);
    ok(!P.chats.takenAll().length && !said(c.id).includes("not this one"), "taken back, and then the line answers: the host is told, and it never runs", said(c.id));
    // (a host that's there but never says: not asked over and over)
    P.chats.keepTaken(c.id, "x", "m-never");
    const real = P.client.call; let n = 0;
    P.client = { ...P.client, call: async (m, x, ms) => (m === "chat.cancel" ? (n++, { timeout: true }) : real(m, x, ms)) };
    for (let i = 0; i < 8; i++) await P.chats.recheck();
    ok(n === 3, "one it never gets an answer about: asked a few times, not for ever", n);
    P.drop();
  }
  // ---- delivered while its sender still waits, elsewhere cancelled: a cancel that comes by another connection first
  {
    const P = await page({ ms: 8000 }), Q = await page(), c = await P.chats.create("claude");
    await P.chats.open(c.id); await Q.chats.refresh();
    P.line.freeze();
    const p = P.chats.send(c.id, "in time, but taken back", { id: "m-in-time" });
    await sleep(100);
    ok((await Q.caller.call("chat.cancel", { conversation: c.id, id: "m-in-time" })).result?.state === "withdrawn", "(taken back over another connection while the first is frozen)");
    P.line.thaw();
    ok((await p).state === "withdrawn" && !said(c.id).length, "one delivered in time but after it was taken back: it doesn't run", said(c.id));
    P.drop(); Q.drop();
  }
  // ---- two tabs with the same message in doubt: taken back in one, the other doesn't send it by itself
  for (const live of [true, false]) {
    const P = await page(), Q = await page(), c = await P.chats.create("claude"), id = `m-tabs-${live}`;
    await P.chats.open(c.id); await Q.chats.refresh(); const t = await Q.chats.open(c.id);
    for (const X of [P, Q]) X.chats.unanswered(c.id, "in both tabs", id, Date.now());
    if (!live) Q.drop();
    const b = await P.chats.takeBack(c.id, id);
    if (!live) { await Q.open(); await Q.chats.resume(); }
    const gone = await until(() => !user(t, "in both tabs").length && !Q.chats.unansweredAll().length, 3000);
    await Q.chats.catchUp(c.id); await sleep(100);
    ok(b?.was === "back" && gone && !Q.calls.some(([m]) => m === "chat.send") && !said(c.id).length, `taken back in one tab: the other${live ? "" : ", which was away,"} lets go of it too, and doesn't send it`, Q.calls);
    P.drop(); Q.drop();
  }
  // ---- it had begun: the answer alone was lost
  {
    const P = await page(), c = await P.chats.create("claude"), t = await P.chats.open(c.id);
    const real = P.client.call;
    P.client = { ...P.client, dated: true, call: async (m, p, ms) => { const r = await real(m, p, ms); if (m === "chat.send") { P.line.freeze(); return { timeout: true }; } return r; } };
    const say = P.chats.notify.bind(P.chats); P.chats.notify = () => {};
    const r = await P.chats.send(c.id, "it runs");
    ok("unsure" in r, "(its answer is lost)", r);
    P.drop();
    const b = await P.chats.takeBack(c.id, r.id);
    P.chats.notify = say;
    await P.open(); await P.chats.resume();
    ok(b?.was === "later" && await until(() => /^landed:it runs,(begun|ran):it runs$/.test(box(P)), 3000) && user(t, "it runs").length === 1, "taken back too late: the person is told it had begun, it's in the chat, and its words leave the box", box(P));
    P.drop();
  }
  // (whether its turn runs still: Stop is named only then)
  {
    const P = await page(), c = await P.chats.create("claude"); await P.chats.open(c.id);
    const real = P.client.call;
    P.client = { ...P.client, dated: true, call: async (m, p, ms) => { const r = await real(m, p, ms); return m === "chat.send" ? { timeout: true } : r; } };
    const say = P.chats.notify.bind(P.chats);
    for (const still of [true, false]) {
      const words = still ? "it runs on" : "it ran";
      if (still) writeFileSync(process.env.STUB_HOLD, words);
      P.chats.notify = () => {}; // (the page hasn't heard of it)
      const r = await P.chats.send(c.id, words);
      if (still) await until(() => H.chats.list().find((x) => x.id === c.id)?.running, 5000); else await idle(c.id);
      const b = await P.chats.takeBack(c.id, r.id);
      P.chats.notify = say;
      ok("unsure" in r && b?.was === (still ? "begun" : "ran") && /Stop/.test(toldWords("lab", b.was)) === still, `taken back once it had begun, its turn ${still ? "still running: Stop ends it" : "over: nothing said of Stop"}`, [r, b]);
      rmSync(process.env.STUB_HOLD, { force: true }); await idle(c.id); await P.chats.resume();
    }
    P.drop();
  }
  // ---- the same message twice, by a frozen connection and a new one
  {
    const P = await page({ ms: 9000 }), Q = await page({ ms: 9000 }), c = await P.chats.create("claude");
    P.line.freeze();
    const p = P.client.call("chat.send", { conversation: c.id, id: "m-twice", text: "twice" }, 9000);
    await sleep(100);
    const q = await Q.caller.call("chat.send", { conversation: c.id, id: "m-twice", text: "twice" });
    P.line.thaw();
    ok(q.result?.state === "started" && (await p).result?.state === "duplicate" && said(c.id).join() === "twice", "sent twice with one id, the frozen one delivered second: one run", said(c.id));
    await idle(c.id);
    ok(turnsIn(c.id) === 1, "…one turn");
    P.drop(); Q.drop();
  }
  // ---- longer ago than it goes again by itself: back to the person
  {
    const P = await page(), c = await P.chats.create("claude"), t = await P.chats.open(c.id);
    P.chats.unanswered(c.id, "yesterday's", "m-old", Date.now() - RESEND_MS - 1);
    ok(user(t, "yesterday's")[0]?.doubt === true, "one from before the page was loaded again: in the chat, in doubt");
    await P.chats.catchUp(c.id); await until(() => P.boxed.length, 5000);
    ok(withdrawals(c.id).join() === "m-old", "…the host is asked for it by its id");
    ok(box(P) === "unsent:yesterday's" && !user(t, "yesterday's").length && !said(c.id).length, "…the host never had it, and it's old: given back, not sent by itself", box(P));
    P.drop();
  }
  // ---- …but not one that it had, or while it can't tell
  {
    const P = await page(), c = await P.chats.create("claude"), real = P.client;
    const cancel = (f) => { P.client = { ...real, dated: true, call: (m, p, ms) => (m === "chat.cancel" ? Promise.resolve(f()) : real.call(m, p, ms)) }; };
    H.chats.send(c.id, { id: "m-had", text: "the lights" }); await idle(c.id);
    // (another page read it, and what it keeps is taken in by this one, which has it still as without an answer)
    const R = await page(); await R.chats.open(c.id); await until(() => R.chats.kept(c.id)?.last); const k = structuredClone(R.chats.kept(c.id)); R.drop();
    for (const shown of [false, true]) {
      const Q = await page({ kept: [] });
      if (shown) { void Q.chats.open(c.id).catch(() => {}); await sleep(20); }
      Q.chats.unanswered(c.id, "the lights", "m-had", Date.now() - 8 * 86_400_000);
      if (Q.chats.thread(c.id)) Q.chats.adopt(c.id, structuredClone(k)); else Q.chats.seed(c.id, structuredClone(k));
      await Q.open(); await Q.chats.open(c.id); await Q.chats.resume(); await until(() => !Q.chats.unansweredAll().length, 5000); await sleep(200);
      ok(!Q.boxed.length && user(Q.chats.thread(c.id), "the lights").length === 1 && !user(Q.chats.thread(c.id), "the lights")[0].doubt && !withdrawals(c.id).length && !Q.chats.unansweredAll().length, `one that is in what another page kept of the chat${shown ? ", which is shown already" : ""}: it's there, once, and not in the box`, [Q.boxed, user(Q.chats.thread(c.id), "the lights"), withdrawals(c.id)]);
      Q.drop();
    }
    const t = await P.chats.open(c.id);
    cancel(() => ({ timeout: true }));
    P.chats.unanswered(c.id, "who knows", "m-who", Date.now() - RESEND_MS - 1);
    await P.chats.catchUp(c.id); await sleep(300);
    ok(!P.boxed.length && user(t, "who knows")[0]?.doubt === true && P.chats.unansweredAll().length === 1, "the host doesn't say whether it had one: it stays in the chat, in doubt", [P.boxed, P.chats.unansweredAll()]);
    cancel(() => ({ result: { state: "started" } }));
    await P.chats.catchUp(c.id); await until(() => !P.chats.unansweredAll().length, 5000);
    ok(!P.boxed.length && user(t, "who knows").length === 1 && !user(t, "who knows")[0].doubt && !P.chats.unansweredAll().length, "…it says that it had it: it's there, and not in the box", [P.boxed, user(t, "who knows")]);
    P.drop();
  }
  // ---- …but not while it's on its way again
  {
    const P = await page(), c = await P.chats.create("claude"), t = await P.chats.open(c.id);
    P.chats.unanswered(c.id, "once more", "m-more", Date.now() - RESEND_MS - 1);
    const real = P.client.call;
    let go; const wait = new Promise((r) => { go = r; });
    P.client = { ...P.client, dated: true, call: async (m, p, ms) => { if (m === "chat.send") await wait; return real(m, p, ms); } };
    const again = P.chats.sendAgain(c.id, "m-more");
    await P.chats.catchUp(c.id);
    ok(!box(P) && user(t, "once more").length === 1, "an old one the person sends again: the log read meanwhile doesn't give it back", box(P));
    go();
    ok((await again)?.state === "started" && !box(P) && said(c.id).join() === "once more", "…and it runs, once", box(P));
    await idle(c.id); P.drop();
  }
  // ---- the page loaded again at a certain moment: what it kept is what it goes on with
  // (while the host is being told that one was taken back)
  {
    const P = await page(), c = await P.chats.create("claude"); await P.chats.open(c.id);
    P.line.freeze();
    const r = await P.chats.send(c.id, "loaded again"), old = P.line;
    void P.chats.takeBack(c.id, r.id);
    await sleep(200);
    ok(box(P) === "" && P.boxed.join() === "loaded again", "taken back: its words are the person's at once, before the host has answered", P.boxed);
    const Q = await reloaded(P);
    ok(Q.kept.length === 1 && Q.kept[0].taken && Q.kept[0].id === r.id, "loaded again while the host is being told: one record, of one taken back", Q.kept);
    await Q.open(); Q.calls.length = 0;
    await Q.chats.open(c.id); await Q.chats.resume(); old.thaw(); await sleep(400);
    ok(Q.calls.find(([m]) => /^chat\.(send|cancel)$/.test(m))?.[0] === "chat.cancel" && await confirmed(Q) && !said(c.id).length && withdrawals(c.id).join() === r.id && !Q.boxed.length, "…the host is told then, and it never runs; its words aren't given back once more", { calls: Q.calls, said: said(c.id) });
    Q.drop();
  }
  // (one without an answer, and the next on its way)
  {
    const P = await page({ ms: 700 }), c = await P.chats.create("claude"); await P.chats.open(c.id);
    P.line.freeze();
    await P.chats.send(c.id, "step one");
    void P.chats.send(c.id, "step two");
    await sleep(100);
    // (it waits long: nothing here looks again after an answer that didn't come, as the page's link does)
    const Q = await reloaded(P, 15_000);
    ok(Q.kept.map((x) => x.text).join() === "step one,step two", "loaded again with one unanswered and the next on its way: kept in the order they were sent", Q.kept);
    await Q.open(); await Q.chats.open(c.id); await Q.chats.resume();
    ok(await until(() => said(c.id).length === 2, 20_000) && said(c.id).join() === "step one,step two", "…and they go in that order", said(c.id));
    await idle(c.id); Q.drop();
  }
  // (…the host held up as it takes the first, so that the second comes too late to be done)
  {
    const P = await page({ ms: 700 }), c = await P.chats.create("claude"); await P.chats.open(c.id);
    P.line.freeze();
    await P.chats.send(c.id, "step one");
    void P.chats.send(c.id, "step two");
    await sleep(100);
    const Q = await reloaded(P), send = H.chats.send, late = [];
    await Q.open();
    const { call } = Q.client;
    Q.client = { ...Q.client, dated: true, call: async (m, ...a) => { const r = await call(m, ...a); if (r.error?.code === LATE) late.push(a[0].text); return r; } };
    H.chats.send = function (...a) { H.chats.send = send; const t0 = performance.now(); while (performance.now() - t0 < 600); return send.apply(this, a); };
    await Q.chats.open(c.id);
    ok(await until(() => said(c.id).length === 2, 5000) && said(c.id).join() === "step one,step two" && late.join() === "step two" && !box(Q).includes("unsent"), "one that came too late to a busy host goes again by itself, after the one before it", [said(c.id), late, Q.took]);
    await idle(c.id); Q.drop();
  }
  // (…also the first time it's sent; not where the next one is there already: then it's the person's again)
  {
    const P = await page(), c = await P.chats.create("claude"); await P.chats.open(c.id);
    const { call } = P.client; let late = "first late";
    P.client = { ...P.client, dated: true, call: async (m, ...a) => (m === "chat.send" && a[0].text === late ? (late = "", { error: { code: LATE, message: "it came too late" } }) : call(m, ...a)) };
    const r = await P.chats.send(c.id, "first late");
    ok(!r.failed && r.unsure && await until(() => said(c.id).length === 1, 5000) && !P.boxed.length, "one that comes too late the first time it's sent stays in sight, and goes again by itself", [r, said(c.id), P.boxed]);
    late = "second late"; const two = P.chats.send(c.id, "second late"), three = P.chats.send(c.id, "the next"); await two; await three;
    ok(await until(() => P.boxed.length, 5000) && P.boxed.join() === "second late" && said(c.id).join() === "first late,the next", "…never after one sent later: its words are the person's again", [said(c.id), P.boxed]);
    await idle(c.id); P.drop();
  }
  // (…each time)
  {
    const P = await page(), c = await P.chats.create("claude"); await P.chats.open(c.id);
    const { call } = P.client; let n = 0;
    P.client = { ...P.client, dated: true, call: async (m, ...a) => (m === "chat.send" ? (n++, { error: { code: LATE, message: "it came too late" } }) : call(m, ...a)) };
    P.chats.unanswered(c.id, "always late", "m-late", Date.now());
    await P.chats.catchUp(c.id); await until(() => P.boxed.length, 5000); await sleep(200);
    ok(n === 3 && P.boxed.join() === "always late" && !said(c.id).length, "one that comes too late each time: three times, then it's the person's again", [n, P.boxed]);
    P.drop();
  }
  // (…the first of them too old to go by itself)
  {
    const P = await page(), c = await P.chats.create("claude"); await P.chats.open(c.id);
    P.chats.unanswered(c.id, "step one", "m-s1", Date.now() - RESEND_MS - 1); P.chats.unanswered(c.id, "step two", "m-s2", Date.now());
    await P.chats.catchUp(c.id); await until(() => P.boxed.length > 1, 5000);
    ok(await confirmed(P) && P.boxed.join() === "step one,step two" && !said(c.id).length, "one given back: the one after it doesn't go without it", [P.boxed, said(c.id), P.chats.takenAll()]);
    P.drop();
  }
  // (…and the page loaded again before the host has said whether it had them: given back once it has)
  {
    const P = await page(), c = await P.chats.create("claude"); await P.chats.open(c.id);
    const real = P.client;
    P.client = { ...real, dated: true, call: (m, p, ms) => (m === "chat.cancel" ? Promise.resolve({ timeout: true }) : real.call(m, p, ms)) };
    P.chats.unanswered(c.id, "step one", "m-r1", Date.now() - RESEND_MS - 1); P.chats.unanswered(c.id, "step two", "m-r2", Date.now());
    await P.chats.catchUp(c.id); await sleep(200);
    const Q = await reloaded(P);
    ok(!P.boxed.length && Q.kept.length === 2 && Q.kept.every((x) => !x.taken && x.at), "(both in doubt still, for the host hasn't said, as the page is loaded again)", [P.boxed, Q.kept]);
    await Q.open(); await Q.chats.open(c.id); await Q.chats.resume(); await Q.chats.catchUp(c.id);
    await until(() => Q.boxed.length > 1, 5000);
    ok(await confirmed(Q) && Q.boxed.join() === "step one,step two" && !said(c.id).length && withdrawals(c.id).sort().join() === "m-r1,m-r2", "loaded again: the host is asked for both, both are given back, each once, and neither goes", [Q.boxed, box(Q), said(c.id), withdrawals(c.id)]);
    Q.drop();
  }
  // (…or the second one is there already, in time by the frozen line)
  for (const again of [false, true]) {
    const P = await page({ ms: 2500 }), c = await P.chats.create("claude"); await P.chats.open(c.id);
    P.line.freeze();
    await P.chats.send(c.id, "step one");
    P.line.thaw(); await sleep(200); // (it comes too late)
    if (again) await P.chats.send(c.id, "step two"); else { P.line.freeze(); void P.chats.send(c.id, "step two"); await sleep(100); }
    const old = P.line, Q = await reloaded(P);
    old.thaw(); await until(() => said(c.id).length, 3000);
    await Q.open(); await Q.chats.open(c.id); await Q.chats.resume(); await until(() => Q.boxed.length, 5000);
    ok(await confirmed(Q) && said(c.id).join() === "step two" && Q.boxed.join() === "step one", `one unanswered, the next there already${again ? " before the page was loaded again" : ""}: the first isn't run after it, it's given back`, [said(c.id), Q.boxed]);
    await idle(c.id); Q.drop();
  }
  // (guidance for the running turn, on its way)
  for (const over of [false, true]) {
    const P = await page(), c = await P.chats.create("claude"), hold = `held ${over}`; await P.chats.open(c.id);
    writeFileSync(process.env.STUB_HOLD, hold);
    await P.chats.send(c.id, hold);
    await until(() => turnsIn(c.id) === 1 && P.chats.thread(c.id).entries.some((e) => e.kind === "turn" && e.state === "running"), 5000);
    P.line.freeze();
    void P.chats.send(c.id, "this way", { steer: true });
    await sleep(100);
    const Q = await reloaded(P);
    if (over) { rmSync(process.env.STUB_HOLD); await idle(c.id); }
    await Q.open(); const t = await Q.chats.open(c.id); await Q.chats.resume();
    await until(() => (over ? Q.boxed.length : user(t, "this way")[0]?.receipt === "delivered"), 5000);
    if (over) ok(!said(c.id).includes("this way") && Q.boxed.join() === "this way" && box(Q) === "unsent:this way" && turnsIn(c.id) === 1, "…that turn ended meanwhile: it's given back, not run as a turn of its own", [said(c.id), Q.boxed]);
    else ok(user(t, "this way")[0]?.receipt === "delivered" && turnsIn(c.id) === 1, "loaded again with guidance for the running turn on its way: it goes into that turn", user(t, "this way"));
    rmSync(process.env.STUB_HOLD, { force: true });
    await idle(c.id); await sleep(100);
    ok(turnsIn(c.id) === 1, "…one turn in all", turnsIn(c.id));
    Q.drop();
  }
  // (…and that one has ended by then, and the next runs: with the page loaded again or not; kept by a page that didn't say
  //  which turn; and to a host that isn't told which)
  for (const how of ["loaded again", "not loaded again", "kept without its turn", "found over by the host"]) {
    const P = await page(), c = await P.chats.create("claude");
    let t = await P.chats.open(c.id);
    writeFileSync(process.env.STUB_HOLD, "sales");
    await P.chats.send(c.id, "summarize sales"); await P.chats.send(c.id, "review expenses");
    await until(() => P.chats.turnIn(c.id), 5000);
    const first = P.chats.turnIn(c.id);
    P.line.freeze();
    const sent = P.chats.send(c.id, "only December", { steer: true });
    await sleep(100);
    let Q = P;
    if (how !== "not loaded again") { Q = await reloaded(P); ok(Q.kept.some((x) => x.text === "only December" && x.steer && x.turn === first), "(kept with the turn it's for)", Q.kept); }
    else { await sent; P.drop(); }
    if (how === "kept without its turn") { const x = Q.kept.find((x) => x.steer); Q.chats = new HostChats(Q.caller, Q.chats.on); Q.chats.unanswered(c.id, x.text, x.id, x.at, true); }
    const next = async () => { writeFileSync(process.env.STUB_HOLD, "expenses"); return until(() => turnsIn(c.id) === 2 && H.chats.isRunning(c.id), 10_000); };
    if (how === "found over by the host") {
      // (the page read the log while the first still ran; it ends before the host has the message)
      await Q.open();
      const real = Q.client;
      Q.client = { ...real, dated: true, call: async (m, p, ms) => { if (m === "chat.send") { ok(p.turn === first, "(the host is told which turn it's for)", p); await next(); } return real.call(m, p, ms); } };
    } else ok(await next(), "(the turn it was for ends, and the next one runs)");
    if (!Q.client) await Q.open();
    t = await Q.chats.open(c.id); await Q.chats.resume();
    ok(await until(() => Q.boxed.join() === "only December", 5000) && box(Q) === "unsent:only December", `guidance for a turn that ended, another running by then (${how}): its words are the person's again`, [Q.boxed, box(Q)]);
    await sleep(200);
    ok(!said(c.id).includes("only December") && !user(t, "only December").length && await until(() => !Q.chats.takenAll().length, 3000), "…it didn't go into that one, and isn't in the chat", said(c.id));
    rmSync(process.env.STUB_HOLD); await idle(c.id); await sleep(100);
    ok(turnsIn(c.id) === 2 && !said(c.id).includes("only December"), "…nor did it run after", [turnsIn(c.id), said(c.id)]);
    Q.drop();
  }
  // (sent as that turn ends, nothing frozen; and by hand, to a host from before it was told which turn)
  {
    const P = await page(), c = await P.chats.create("claude"), t = await P.chats.open(c.id), real = P.client;
    writeFileSync(process.env.STUB_HOLD, "sales");
    await P.chats.send(c.id, "summarize sales"); await P.chats.send(c.id, "review expenses");
    await until(() => P.chats.turnIn(c.id), 5000);
    const first = P.chats.turnIn(c.id), next = async () => { writeFileSync(process.env.STUB_HOLD, "expenses"); await until(() => turnsIn(c.id) === 2, 10_000); };
    P.client = { ...real, dated: true, call: async (m, p, ms) => { if (m === "chat.send") await next(); return real.call(m, p, ms); } };
    const r = await P.chats.send(c.id, "only December", { steer: true });
    ok(r.failed === "the turn it was for has ended" && !said(c.id).includes("only December") && !user(t, "only December").length, "guidance sent as its turn ends: refused, and why; it isn't in the chat, nor in the next turn", [r, said(c.id)]);
    P.client = real;
    await until(() => P.chats.turnIn(c.id) && P.chats.turnIn(c.id) !== first, 5000);
    const late = await P.chats.send(c.id, "only December", { steer: true, turn: first });
    ok(late.failed === "the turn it was for has ended" && !said(c.id).includes("only December"), "…said for that turn once it's known to be over: not sent", late);
    P.old = true;
    P.chats.unanswered(c.id, "only January", "m-jan", Date.now(), true, false, first);
    const again = await P.chats.sendAgain(c.id, "m-jan"); await sleep(200);
    ok(again?.refused && again.unsure === "the turn it was for has ended" && !said(c.id).includes("only January") && user(t, "only January")[0]?.doubt, "…sent again by hand, to an older host: not into the turn that runs now, and why; it stays, in doubt", [again, said(c.id)]);
    P.old = false;
    const now = await P.chats.send(c.id, "only expenses", { steer: true });
    ok(now.state === "delivered" && turnsIn(c.id) === 2, "…guidance for the one that runs goes into it", now);
    rmSync(process.env.STUB_HOLD); await idle(c.id); P.drop();
  }
  // ---- the same message in several pages of one browser, each with a copy of its own from before
  const store2 = new Map();
  globalThis.localStorage = { getItem: (k) => store2.get(k) ?? null, setItem: (k, v) => void store2.set(k, String(v)), removeItem: (k) => void store2.delete(k) };
  // (what stays in the record, however many there are and however old)
  {
    const long = 8 * 86_400_000, one = (id, more) => ({ host: "h", chat: "c", id, text: `words of ${id}`, at: Date.now() - long, ...more }), ids = () => readSent().map((x) => x.id).join();
    const sixty = Array.from({ length: 60 }, (_, i) => one(`w${i}`, { held: Date.now() - long }));
    writeSent(sixty); writeSent(readSent());
    ok(ids() === sixty.map((x) => x.id).join(), "60 that wait, 8 days old: all of them stay, read and written again", readSent().length);
    writeSent([one("alone", { alone: true }), one("boxed")]);
    ok(ids() === "alone", "8 days old: one too long for its chat's draft stays, one that is in its box as well goes", ids());
    writeSent([one("there", { alone: true, held: 1, doubt: 1, done: "there" }), one("waits", { held: 1 })]);
    ok(ids() === "waits", "…one that is settled goes, one that waits stays", ids());
    writeSent([one("taken", { held: 1, doubt: 1, taken: true }), one("doubt", { doubt: 1 })]);
    ok(ids() === "doubt", "…one taken back goes, one in doubt stays", ids());
    store2.clear();
  }
  /** `n` pages, none connected, each with a message without an answer in its chat. */
  const tabs = async (n, text, at = Date.now()) => {
    const M = await page(), c = await M.chats.create("claude"), id = `m-${n}-${Math.random().toString(36).slice(2)}`;
    M.drop();
    writeSent([{ host: "h", chat: c.id, id, text, at: Date.now(), doubt: at }]);
    const l = [];
    for (let i = 0; i < n; i++) {
      const T = await page({ kept: [], on: { shared: { fates, claim, asks: (p) => keepAsked({ host: "h", chat: p.conversation, id: p.id, text: p.text, at: p.at }), share: (p, how) => shareFate({ host: "h", chat: p.conversation, id: p.id, text: p.text, sent: p.sent }, how) } } });
      for (const x of sentHere()) T.chats.unanswered(x.chat, x.text, x.id, x.doubt);
      l.push(T);
    }
    return { l, c: c.id, id, boxes: () => l.flatMap((T) => T.boxed) };
  };
  const up = async (T, c) => { await T.open(); await T.chats.open(c); await T.chats.resume(); };
  // (the page goes as the host has been asked for one, before its words are in the box)
  {
    const { l: [A, B], c, id } = await tabs(2, "asked, and gone", Date.now() - RESEND_MS - 1);
    H.chats.withdraw(c, id); A.drop();
    await up(B, c); await until(() => B.boxed.length, 5000); await sleep(200);
    ok(B.boxed.join() === "asked, and gone" && !said(c).length && !user(B.chats.thread(c), "asked, and gone").length && fates().get(id) === "back", "the page goes as the host has been asked for one: the next one gives it back, once", [B.boxed, readSent()]);
    B.drop(); store2.clear();
  }
  for (const n of [2, 10]) {
    // (`gone`: the page it was taken back in is closed before the others connect; `told`: they heard of it as it was)
    for (const [gone, told] of [[true, false], [false, false], [false, true]]) {
      const { l, c, id, boxes } = await tabs(n, "not after all"), [A, ...others] = l;
      await A.chats.takeBack(c, id);
      ok(fates().get(id) === "taken", "taken back in one page, not connected: written at once", readSent());
      if (told) { for (const T of others) T.chats.hear(); ok(others.every((T) => !T.chats.inDoubt(c, id) && T.chats.takenAll().length === 1), "(the others hear of it)"); }
      await Promise.all((gone ? others : [...others, A]).map((T) => up(T, c))); await until(() => withdrawals(c).length && fates().get(id) === "back", 5000); await confirmed(...(gone ? others : l)); await sleep(100);
      ok(!said(c).length && withdrawals(c)[0] === id && !others.some((T) => T.calls.some(([m]) => m === "chat.send")), `taken back in one of ${n} pages${gone ? ", which is gone" : ""}, ${told ? "" : "not heard of, "}the others connected: none sends it, and the host knows`, [said(c), withdrawals(c)]);
      ok(boxes().join() === "not after all" && A.boxed.length === 1 && l.every((T) => T === A && gone ? true : !T.chats.takenAll().length && !user(T.chats.thread(c), "not after all").length) && fates().get(id) === "back", "…its words are in that page's box only, and it's in no page's chat", [boxes(), readSent()]);
      for (const T of l) T.drop();
    }
    // (the others are first)
    {
      const { l, c, id, boxes } = await tabs(n, "too late for that"), [A, ...others] = l;
      await Promise.all(others.map((T) => up(T, c))); await until(() => said(c).length, 3000); await idle(c);
      const r = await A.chats.takeBack(c, id);
      ok(r?.was === "ran" && !A.boxed.length && A.chats.unansweredAll().map((x) => x.id).join() === id && !A.chats.takenAll().length && fates().get(id) === "there", "taken back in the one that isn't connected, once another sent it: said at once that it had begun, and it stays in the chat, not in the box", [r, A.boxed, readSent()]);
      await up(A, c); await until(() => !A.chats.unansweredAll().length, 5000); await sleep(300);
      ok(said(c).join() === "too late for that" && turnsIn(c) === 1 && !boxes().length && !l.some(box) && user(A.chats.thread(c), "too late for that").length === 1 && !A.chats.unansweredAll().length && !withdrawals(c).length, `sent again by ${n - 1} of ${n} pages, then taken back in the last: it ran once, and is once in its chat`, [said(c), l.map(box), boxes()]);
      for (const T of l) T.drop();
    }
    // (nobody took it back)
    {
      const { l, c, boxes } = await tabs(n, "from everywhere");
      await Promise.all(l.map((T) => up(T, c))); await until(() => said(c).length, 3000); await idle(c); await until(() => l.every((T) => user(T.chats.thread(c), "from everywhere").length && !T.chats.unansweredAll().length), 5000); await sleep(200);
      ok(said(c).join() === "from everywhere" && turnsIn(c) === 1 && !boxes().length && l.every((T) => user(T.chats.thread(c), "from everywhere").length === 1 && !T.chats.unansweredAll().length), `${n} pages connected at once: it runs once, and is once in each`, [said(c), boxes()]);
      for (const T of l) T.drop();
    }
    // (too old to go by itself)
    {
      const { l, c, boxes } = await tabs(n, "from yesterday", Date.now() - RESEND_MS - 1);
      await Promise.all(l.map((T) => up(T, c))); await until(() => boxes().length && l.every((T) => !user(T.chats.thread(c), "from yesterday").length), 5000); await sleep(200);
      ok(!said(c).length && boxes().join() === "from yesterday" && l.map(box).filter(Boolean).join() === "unsent:from yesterday" && l.every((T) => !user(T.chats.thread(c), "from yesterday").length), `one given back, ${n} pages connected at once: in one box`, [said(c), l.map(box), boxes()]);
      for (const T of l) T.drop();
    }
    // (sent again by hand in one, taken back in another)
    for (const both of [false, true]) {
      const { l, c, id, boxes } = await tabs(n, "yes and no"), [A, B] = l;
      for (const T of l) { await T.open(); T.old = true; await T.chats.open(c); T.old = false; } // (none by itself yet)
      const [r, s] = both ? await Promise.all([A.chats.takeBack(c, id), B.chats.sendAgain(c, id)]) : [await A.chats.takeBack(c, id), await B.chats.sendAgain(c, id)];
      await idle(c); await sleep(200);
      const ran = said(c).length;
      if (both) ok(ran ? ran === 1 && ["begun", "ran"].includes(r?.was) && turnsIn(c) === 1 : r?.was === "back" && s?.state !== "started", "sent again in one page as it's taken back in another: the host decides, and the person is told that", [r, s, said(c)]);
      else ok(!ran && s === null && r?.was === "back", "taken back in one page, then sent again in another: it isn't", [r, s, said(c)]);
      ok(boxes().join() === "yes and no", "…its words in one box", boxes());
      for (const T of l) T.drop();
    }
  }
  // (the line is back in the moment between the person's click and the record's answer)
  {
    const M = await page(), c = (await M.chats.create("claude")).id, asked = []; M.drop();
    const answers = [], T = await page({ kept: [], on: { shared: { fates: () => new Map(), claim: (id, by) => { asked.push(by); return new Promise((r) => void answers.push(r)); }, share() {} } } });
    T.chats.unanswered(c, "just in time", "m-click", Date.now());
    const back = T.chats.takeBack(c, "m-click"), twice = T.chats.takeBack(c, "m-click");
    await up(T, c); await sleep(200); for (const r of answers) r(undefined);
    ok((await back)?.was === "back" && (await twice) === null && !said(c).length && T.boxed.join() === "just in time", "taken back as the line comes back: it isn't sent, and its words are in the box once", [said(c), T.boxed]);
    ok(asked.join() === "true", "…and a tab that asks for the person doesn't wait for the others", asked);
    T.drop();
  }
  // (a record that lost it, two pages having written at once; and one that keeps nothing)
  {
    const { l: [A, B], c, id } = await tabs(2, "lost and found");
    const was = store2.get([...store2.keys()][0]);
    await A.chats.takeBack(c, id);
    store2.set([...store2.keys()][0], was); A.chats.hear();
    ok(fates().get(id) === "taken", "a page's word lost from the record: written again");
    store2.clear();
    await up(B, c); await until(() => said(c).length, 3000);
    ok(said(c).join() === "lost and found", "a record that says nothing of one (cleared, or full): the page's own copy counts", said(c));
    await idle(c); A.drop(); B.drop();
  }
  // (the browser's locks: one page has a message to give back, till what became of it is written)
  {
    const locks = new Set(), was = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { locks: { request: async (name, _o, f) => { const mine = !locks.has(name); if (mine) locks.add(name); try { return await f(mine ? { name } : null); } finally { if (mine) locks.delete(name); } } } } });
    const say = (id, how) => shareFate({ host: "h", chat: "c", id, text: "ten" }, how), one = (id) => writeSent([...readSent(), { host: "h", chat: "c", id, text: "ten", at: Date.now(), doubt: Date.now() }]);
    // (the second copy, with an older page beside: `raw` is what that one writes)
    {
      const m = { host: "h", chat: "c", id: "m-twice", text: "twice" }, raw = (l) => store2.set([...store2.keys()][0], JSON.stringify(l)), all = () => JSON.parse(store2.get([...store2.keys()][0])), here = () => sentHere().map((x) => [x.id, x.chat, x.text, x.doubt].join()).join(), day = 86_400_000;
      const old = { host: "h", chat: "c", id: m.id, text: "", at: Date.now(), done: "back" };
      writeSent([{ ...m, at: 1, doubt: 1 }]); keepAsked({ ...m, at: 1 });
      const copy = all().find((x) => x.id !== m.id);
      ok(copy && typeof copy.chat !== "string" && typeof copy.doubt === "number", "the second copy: an older page finds no chat to show it in, and keeps it as one in doubt", copy);
      raw([old, copy]); ok(here() === "m-twice,c,twice,1" && !fates().has(m.id), "an older page writes that it's over: in doubt still, with its words, as old as it is", readSent());
      raw([{ ...old, at: Date.now() - 9 * day }, { ...copy, at: Date.now() - 8 * day }]); ok(here() === "m-twice,c,twice,1", "…and eight days later", readSent());
      raw([{ ...copy, at: Date.now() - 8 * day }]); ok(here() === "m-twice,c,twice,1", "…also once the other one is gone", readSent());
      shareFate(m, "back"); ok(fates().get(m.id) === "back" && all().length === 1, "settled by a page that knows: the second copy is gone", all());
      store2.clear();
      writeSent([{ ...m, at: 1, doubt: 1 }]); keepAsked({ ...m, at: 1 });
      raw([{ ...old, done: "there" }, all().find((x) => x.id !== m.id)]); shareFate(m, "there");
      const left = all().length;
      raw(all().map((x) => ({ ...x, at: Date.now() - 8 * day })).filter((x) => !x.done));
      ok(left === 1 && !sentHere().length, "an older page writes that its host has it, and a week goes by: it's not in doubt again", [left, sentHere()]);
      store2.clear();
    }
    const locksGone = async (id) => void locks.delete(`sb-sent:${id}`);
    one("m-ten");
    let got = [];
    const all = Array.from({ length: 10 }, () => claim("m-ten").then((x) => { got.push(x); return x; }));
    await sleep(250);
    ok(got.length === 1 && !!got[0].free && !got[0].how, "ten pages ask at once to give the same one back: one may, and the others wait for what becomes of it", got);
    say("m-ten", "back"); got[0].free(true); await Promise.all(all);
    ok(got.filter((x) => x.free).length === 1 && got.filter((x) => x.how === "back").length === 9, "…they go by what it wrote", got);
    one("m-two"); got = [await claim("m-two")]; const next = claim("m-two"); await sleep(150); got[0].free(false);
    const n = await next; ok(!!n.free && !n.how, "…it couldn't tell: the next one may", n); n.free(false);
    // (every tab writes the whole record, and may have read it before another wrote)
    {
      const key = "sb-host-sent-v1", lag = async (id, f) => { one(id); await sleep(2); const old = store2.get(key), x = await claim(id); say(id, "back"); x.free(true); await sleep(20); store2.set(key, f(old)); return x; };
      await lag("m-lag", (old) => old);
      const was = fates().get("m-lag"), late = await claim("m-lag"); late.free?.(false);
      ok(!was && late.how === "back" && !late.free, "a tab that had read the record before writes it after: the message isn't given back a second time", { was, late });
      const at = Date.now() + 5;
      await lag("m-anew", () => JSON.stringify([{ host: "h", chat: "c", id: "m-anew", text: "ten", at, doubt: at }]));
      await sleep(400);
      ok(!fates().has("m-anew") && sentHere().some((x) => x.id === "m-anew" && x.text === "ten"), "…and one sent again since stays in doubt, with its words", readSent());
    }
    store2.clear();
    // (one its host never had, in two pages; what the first asks its host is answered late. `heard`: the other hears of it before)
    const never = async (name, f) => {
      const { l: [A, B], c, id } = await tabs(2, "never got there", Date.now() - RESEND_MS - 1);
      await A.open(); const call = A.client.call;
      let asked = false, go; const gate = new Promise((r) => (go = r));
      A.client = { ...A.client, call: async (m, ...a) => { if (m !== "chat.cancel") return call(m, ...a); asked = true; const how = await f({ A, B, c, id, gate, real: () => call(m, ...a) }); return how; } };
      void A.chats.open(c); await until(() => asked, 3000);
      return { A, B, c, id, go, once: async (t) => { await until(() => [...A.boxed, ...B.boxed].length, 4000); await up(B, c); await until(() => !B.chats.unansweredAll().length, 3000); await sleep(400); ok([...A.boxed, ...B.boxed].join() === "never got there" && fates().get(id) === "back" && !said(c).length && !A.chats.unansweredAll().length && !B.chats.unansweredAll().length, `${name}: ${t ?? "its words are in one box, once"}`, [A.boxed, B.boxed, readSent()]); A.drop(); B.drop(); store2.clear(); } };
    };
    for (const heard of [false, true]) {
      const T = await never(`another page looks at it while its host is asked${heard ? ", and hears its answer first" : ""}`, async ({ gate, real }) => { if (heard) { const r = await real(); await gate; return r; } await gate; return real(); });
      await up(T.B, T.c); await sleep(200); T.go(); await T.once();
    }
    {
      const T = await never("an answer lost, and asked again at once", async ({ A, real }) => { if (A.lost) return real(); A.lost = true; await real(); return { timeout: true }; });
      await sleep(100); ok(!T.A.boxed.length && T.A.chats.inDoubt(T.c, T.id) && !fates().has(T.id), "the answer lost: it stays in its chat, in doubt", [T.A.boxed, readSent()]);
      await T.A.chats.catchUp(T.c); await T.once();
    }
    // (a page from before there were second copies: it writes that it's over as it hears its host say so, or that it's taken
    //  back where another page has the lock; it has the words in neither case. `when`: as the answer is on its way, once it's
    //  lost, or once the page that asked is gone, or has crashed)
    const older = (T, how) => { const l = JSON.parse(store2.get([...store2.keys()][0])), x = l.find((y) => y.id === T.id); store2.set([...store2.keys()][0], JSON.stringify([...l.filter((y) => y !== x), how === "back" ? { host: "h", chat: T.c, id: T.id, text: "", at: Date.now(), done: "back" } : { ...x, taken: true, doubt: undefined }])); };
    for (const how of ["back", "taken"]) {
      {
        const T = await never(`an older page writes "${how}" as this one waits for the answer`, async ({ id, c, real }) => { const r = await real(); older({ id, c }, how); return r; });
        T.A.chats.hear(); await T.once();
      }
      {
        const T = await never(`the answer lost, then an older page writes "${how}"`, async ({ A, real }) => { if (A.lost) return real(); A.lost = true; await real(); return { timeout: true }; });
        await sleep(100); older(T, how); T.A.chats.hear();
        ok(T.A.chats.inDoubt(T.c, T.id) && sentHere().map((x) => x.text).join() === "never got there", "…it stays in its chat, in doubt, and counts as one", readSent()); await T.A.chats.catchUp(T.c); await T.once();
      }
      {
        const T = await never(`the page that asked gone before it had an answer, then an older one writes "${how}"`, () => new Promise(() => {}));
        T.A.drop(); T.B.drop(); older(T, how); if (how === "taken") older(T, "back");
        const C = await page({ kept: [], on: { shared: { fates, claim, asks: () => {}, share: (p, f) => shareFate({ host: "h", chat: p.conversation, id: p.id, text: p.text }, f) } } });
        for (const x of sentHere()) if (!x.done) C.chats.unanswered(x.chat, x.text, x.id, x.doubt);
        await locksGone(T.id); await up(C, T.c); await until(() => C.boxed.length, 4000); await sleep(100);
        ok(C.boxed.join() === "never got there" && !said(T.c).length && fates().get(T.id) === "back" && !sentHere().some((x) => !x.done), "…a page loaded after it has it, and gives its words back, once", [C.boxed, readSent()]);
        C.drop(); store2.clear();
      }
    }
    {
      const T = await never("the answer lost, and the page goes", async ({ real }) => { await real(); return { timeout: true }; });
      await sleep(100); T.A.chats.close(T.c); await T.once();
    }
    {
      const T = await never("the answer lost, and taken back here", async ({ A, real }) => { if (A.lost) return real(); A.lost = true; await real(); return { timeout: true }; });
      await sleep(100); await T.A.chats.takeBack(T.c, T.id); await T.once();
    }
    {
      const T = await never("taken back in the other page meanwhile", async ({ gate, real }) => { await gate; return real(); });
      const taken = T.B.chats.takeBack(T.c, T.id); await sleep(200); T.go(); await taken; await T.once();
    }
    // (words in a box, as a second page knows them; sent again from it on the first, and lost; the next one gets there)
    {
      const M = await page(), c = (await M.chats.create("claude")).id; M.drop();
      writeSent([{ host: "h", chat: c, id: "m-box", text: "once more", at: Date.now() }]);
      const load = async () => { const T = await page({ kept: [], on: { shared: { fates, claim, stay: keepStay, stays: staying, asks: (p) => keepAsked({ host: "h", chat: p.conversation, id: p.id, text: p.text, at: p.at, passed: p.passed }), share: (p, how) => shareFate({ host: "h", chat: p.conversation, id: p.id, text: p.text, sent: p.sent }, how) } } }); for (const x of sentHere()) if (!x.done) T.chats.unanswered(x.chat, x.text, x.id, x.doubt); return T; };
      const A = await load(), B = await load();
      await up(A, c); await up(B, c); const call = A.client.call;
      A.client = { ...A.client, call: async (m, p, ...a) => { if (m === "chat.send" && p.id === "m-box") return { timeout: true }; const r = await call(m, p, ...a); if (m === "chat.cancel") await sleep(200); return r; } };
      const r = await A.chats.send(c, "once more"); await A.chats.send(c, "the next"); await A.chats.catchUp(c);
      await until(() => A.boxed.length, 4000); await sleep(200);
      ok(r.id === "m-box" && "unsure" in r && A.boxed.join() === "once more" && !B.boxed.length && !said(c).includes("once more"), "words sent again from a box and lost on their way, with a page beside that knows them as in a box: they're in the box again", [r, A.boxed, B.boxed, said(c), readSent()]);
      A.drop(); B.drop(); store2.clear();
    }
    // (pages that go, as page/host-agents.ts writes the record then; `box`: the chat's one box, for all of them)
    {
      let box = "", marks = 0;
      const load = async () => {
        const T = await page({ kept: [], on: { shared: { fates, claim, stay: keepStay, stays: staying, behind, failed: (p) => keepFailed({ host: "h", chat: p.conversation, id: p.id, text: p.text, sent: p.sent }), asks: (p) => keepAsked({ host: "h", chat: p.conversation, id: p.id, text: p.text, at: p.at, passed: p.passed }), share: (p, how) => shareFate({ host: "h", chat: p.conversation, id: p.id, text: p.text, sent: p.sent, gave: p.gave }, how) } } }), push = T.chats.on.back;
        let l = []; T.chats.on.back = (chat, text, mark, sent, id) => { push(chat, text); const now = cameBack(chat, box, l, { at: ++marks, text, sent, id }); if (now) { l = now.l; box = box.slice(0, now.at) + now.words + box.slice(now.at); } };
        const known = new Set(); for (const x of sentHere()) if (!x.done) { known.add(x.id); T.chats.unanswered(x.chat, x.text, x.id, x.doubt, x.steer, x.passed, x.turn); }
        T.leave = () => { T.chats.hear(); const at = Date.now(), { its, others } = asKept(T.chats.unansweredAll().map((x) => ({ host: "h", chat: x.conversation, id: x.id, text: x.text, at, ...(x.boxed ? { boxed: true } : {}), ...(x.at === undefined ? {} : { doubt: x.at }), ...(x.sent === undefined ? {} : { sent: x.sent }), ...(x.passed ? { passed: true } : {}) })), known); writeSent([...others, ...its]); T.drop(); };
        return T;
      };
      const loses = (T) => { const call = T.client.call; T.client = { ...T.client, call: async (m, p, ...a) => (m === "chat.send" ? { timeout: true } : call(m, p, ...a)) }; };
      // (words in the box, known to two pages; sent again from one, and lost; then both are closed)
      for (const order of ["the one that sent them first", "the other first"]) {
        const M = await page(), c = (await M.chats.create("claude")).id; M.drop(); box = "";
        writeSent([{ host: "h", chat: c, id: "m-again", text: "once more", at: Date.now() }]);
        const A = await load(), B = await load(); await up(A, c); await up(B, c); loses(A);
        const r = await A.chats.send(c, "once more");
        for (const x of order === "the other first" ? [B, A] : [A, B]) x.leave();
        ok("unsure" in r && sentHere().some((x) => x.id === "m-again" && x.doubt !== undefined), `sent again from a page and lost, and that page and one beside it closed (${order}): it's still known as without an answer`, [r, readSent()]);
        await locksGone("m-again"); const T = await load(); await up(T, c); await until(() => said(c).length || box, 4000); await sleep(200);
        ok(said(c).filter((x) => x === "once more").length + (box === "once more" ? 1 : 0) === 1, `…opened again: it's in the chat or in the box, once (${order})`, [said(c), box, readSent()]);
        T.drop(); store2.clear();
      }
      // (one that never went from a page, so it's in the box; sent again from another page, and lost; then both are closed)
      for (const order of ["the one that sent it last, first", "the other first"]) {
        const M = await page(), c = (await M.chats.create("claude")).id; M.drop(); box = "";
        const A = await load(); await up(A, c); const call = A.client.call;
        A.client = { ...A.client, call: async (m, p, ...a) => (m === "chat.send" ? { closed: { code: 1006, reason: "not connected" }, unsent: true } : call(m, p, ...a)) };
        const f = await A.chats.send(c, "never went"), B = await load(); await up(B, c); loses(B);
        const id = B.chats.idFor(c, "never went"), r = await B.chats.send(c, "never went", { id });
        for (const x of order === "the other first" ? [A, B] : [B, A]) x.leave();
        ok("failed" in f && id === f.id && "unsure" in r && sentHere().some((x) => x.id === id && x.doubt !== undefined), `one that never went from one page, sent again from another and lost, and both closed (${order}): it's still known as without an answer`, [f, r, readSent()]);
        await locksGone(id); const T = await load(); await up(T, c); await until(() => said(c).length || box, 4000); await sleep(200);
        ok(said(c).filter((x) => x === "never went").length + (box === "never went" ? 1 : 0) === 1, `…opened again: it's in the chat or in the box, once (${order})`, [said(c), box, readSent()]);
        T.drop(); store2.clear();
      }
      // (two pages know the first; one sends a later one; neither has an answer; the first is given back on the other page)
      for (const then of ["connected again", "loaded again"]) {
        const M = await page(), c = (await M.chats.create("claude")).id, t = Date.now(); M.drop(); box = "";
        writeSent([{ host: "h", chat: c, id: "m-one", text: "the first", at: t, doubt: t - 118_500 }]);
        const A = await load(), B = await load(); await B.open(); loses(B); await B.chats.open(c); await B.chats.resume();
        const r = await B.chats.send(c, "the later"); B.drop();
        await sleep(Math.max(0, t + 2500 - Date.now())); await locksGone("m-one"); await up(A, c); await until(() => box, 4000); await sleep(100);
        ok("unsure" in r && box === "the first" && !said(c).length, `the first too old to go by itself: given back on the one page; the later one, sent on the other, has no answer (${then})`, [r, box, said(c)]);
        let T = B; if (then === "loaded again") { B.leave(); T = await load(); }
        await locksGone(r.id); await up(T, c); await until(() => said(c).length || box !== "the first", 6000); await sleep(200);
        ok(!said(c).length && box === "the first\n\nthe later", `…that page ${then}: the later one doesn't go without the first; it's in the box, after it`, [said(c), box, readSent()]);
        for (const x of [A, B, T]) x.drop(); store2.clear();
      }
      // (two pages open before either sends; the first message from the one, the later one from the other, and no answer to
      //  either. The first is too old to go by itself, or neither is)
      for (const then of ["both connected again", "closed, the later one's page first", "closed, the later one's page first, and neither too old"]) {
        const M = await page(), c = (await M.chats.create("claude")).id, old = !then.endsWith("neither too old"); M.drop(); box = "";
        const A = await load(), B = await load(); await up(A, c); await up(B, c);
        const calls = [A.client, B.client]; loses(A); loses(B);
        const f = await A.chats.send(c, "the first"), l = await B.chats.send(c, "the later");
        A.chats.sent.get(f.id).at -= old ? 125_000 : 70_000; B.chats.sent.get(l.id).at -= 60_000;
        let T;
        if (then === "both connected again") { [A.client, B.client] = calls; await up(A, c); await until(() => box, 4000); await up(B, c); }
        else { B.leave(); A.leave(); for (const x of [f, l]) await locksGone(x.id); T = await load(); await up(T, c); }
        await until(() => (old ? box.includes("later") || said(c).length : said(c).length > 1), 5000); await sleep(200);
        if (old) ok(!said(c).length && box === "the first\n\nthe later", `sent from two pages opened before either (${then}): the later one doesn't go without the first; both are in the box, in order`, [said(c), box, readSent()]);
        else ok(said(c).join() === "the first,the later" && !box, `sent from two pages opened before either (${then}): both go, in the order they were sent`, [said(c), box, readSent()]);
        for (const x of [A, B, T]) x?.drop(); store2.clear();
      }
      // (one sent on another way in while the one before it is on its way once more, whose answer `first` says; meanwhile `then`)
      const between = async (then, first) => {
        const M = await page(), c = (await M.chats.create("claude")).id, t = Date.now(); M.drop(); box = ""; await locksGone("m-one");
        writeSent([{ of: "", host: "h", chat: c, id: "m-one", text: "the first", at: t, doubt: t - 60_000 }]);
        const B = await load(); await B.open(); const call = B.client.call; let go, asked = false, way = "one"; Object.defineProperty(B.caller, "way", { get: () => way }); const gate = new Promise((f) => (go = f));
        B.client = { ...B.client, call: async (m, p, ...a) => { if (m !== "chat.send" || p.id !== "m-one" || asked) return call(m, p, ...a); asked = true; await gate; return first(() => call(m, p, ...a)); } };
        await B.chats.open(c); void B.chats.resume(); await until(() => asked, 4000); way = "another";
        const r = B.chats.send(c, "the later", { id: "m-later" }); await sleep(50); await then?.(B, c, t); go();
        const out = await r; await sleep(300); const l = { r: out, said: said(c), box, record: readSent() };
        B.drop(); store2.clear(); return l;
      };
      const a = await between((B, c, t) => { shareFate({ host: "h", chat: c, id: "m-one", text: "the first", sent: t - 60_000, gave: true }, "back"); B.chats.hear(); }, () => ({ timeout: true }));
      ok("failed" in a.r && !a.said.length, "sent while the one before it was on its way, which another page gave back meanwhile: it doesn't go", a);
      const b = await between(null, () => ({ result: { state: "withdrawn" } }));
      ok(!b.said.length && b.box.startsWith("the first"), "…or which its host says was taken back, though no page has its words: it doesn't go, and they're in the box", b);
      const d = await between((B, c) => { shareFate({ host: "h", chat: c, id: "m-later", text: "the later" }, "taken"); }, (real) => real());
      ok(d.r.state === "withdrawn" && d.said.join() === "the first", "…itself taken back on another page while it waited: it doesn't go, though this one hasn't heard", d);
      // (one's receipt says it was taken back elsewhere, and it takes a while till this page may give its words back)
      {
        const M = await page(), c = (await M.chats.create("claude")).id, t = Date.now(); M.drop(); box = "";
        writeSent(["the first", "the later"].map((text, i) => ({ host: "h", chat: c, id: `m-of${i}`, text, at: t, doubt: t - 60_000 + i })));
        const B = await load(); await B.open(); const call = B.client.call, claims = B.chats.on.shared.claim; let lost = true;
        B.client = { ...B.client, call: async (m, p, ...a) => (m === "chat.send" && lost ? { timeout: true } : call(m, p, ...a)) };
        B.chats.on.shared.claim = async (id) => { await sleep(400); return claims(id); };
        await B.chats.open(c); await B.chats.resume(); await sleep(100); lost = false;
        H.chats.withdraw(c, "m-of0"); await sleep(100); await B.chats.catchUp(c);
        await until(() => box.includes("later") || said(c).length, 5000); await sleep(200);
        ok(!said(c).length && box === "the first\n\nthe later", "a receipt says one was taken back elsewhere: the one after it doesn't go before its words are back in the box, nor then", [said(c), box, readSent()]);
        B.drop(); store2.clear();
      }
      // (an older page leaves only the second copy of one in doubt)
      {
        const m = { host: "h", chat: "c", id: "m-later", text: "the later" };
        writeSent([{ ...m, at: Date.now(), doubt: 5 }]); keepAsked({ ...m, at: 5 }); keepStay(["m-later"], "c", 5);
        writeSent(readSent().filter((x) => x.id !== "m-later"));
        ok(sentHere().length === 1 && sentHere()[0].passed === true, "one that no longer goes by itself, and an older page left only the second copy of it: it still doesn't", readSent()); store2.clear();
      }
    }
    // (two without an answer: the first too old to go by itself, the second not; the line goes once the first is given back,
    //  before the host is asked for the second. Then the same page is connected again, or loaded again, or another page is)
    for (const then of ["the same page connected again", "the page loaded again", "another page connected", "another page connected, which heard nothing"]) {
      const M = await page(), c = (await M.chats.create("claude")).id, t = Date.now(); M.drop();
      writeSent([["m-first", "the first", 125_000], ["m-second", "and the second", 105_000]].map(([id, text, ago]) => ({ host: "h", chat: c, id, text, at: t, doubt: t - ago })));
      const load = async () => { const T = await page({ kept: [], on: { shared: { fates, claim, stay: keepStay, stays: staying, asks: (p) => keepAsked({ host: "h", chat: p.conversation, id: p.id, text: p.text, at: p.at, passed: p.passed }), share: (p, how) => shareFate({ host: "h", chat: p.conversation, id: p.id, text: p.text, sent: p.sent }, how) } } }); for (const x of sentHere()) if (!x.done && !x.taken) T.chats.unanswered(x.chat, x.text, x.id, x.doubt, x.steer, x.passed, x.turn); return T; };
      // (the box, as the page puts words back in it: one for the chat, whichever page or load they come to)
      let box = "", marks = 0;
      const boxOf = (T) => { const push = T.chats.on.back; let l = []; T.chats.on.back = (chat, text, mark, sent, id) => { push(chat, text); const now = cameBack(chat, box, l, { at: ++marks, text, sent, id }); l = now.l; box = box.slice(0, now.at) + now.words + box.slice(now.at); }; return T; };
      const A = boxOf(await load()), B = boxOf(await load());
      await A.open(); const call = A.client.call; let gone = false;
      A.client = { ...A.client, call: async (m, p, ...a) => { if (m === "chat.cancel" && p.id === "m-second") { gone = true; A.drop(); return { closed: { code: 1006, reason: "gone" } }; } return call(m, p, ...a); } };
      void A.chats.open(c); await until(() => gone, 4000); await sleep(100);
      ok(A.boxed.join() === "the first" && A.chats.inDoubt(c, "m-second") && !said(c).length, `the first given back, and the line gone before the host is asked for the second (${then}): that one is in doubt`, [A.boxed, said(c)]);
      const T = then.startsWith("another") ? B : then.includes("loaded") ? boxOf(await load()) : A;
      if (then === "another page connected") B.chats.hear();
      for (const id of ["m-first", "m-second"]) await locksGone(id);
      await up(T, c); await until(() => said(c).length || T.boxed.includes("and the second"), 5000); await sleep(200);
      ok(!said(c).length && (T === A ? T.boxed : [...A.boxed, ...T.boxed]).join() === "the first,and the second" && !sentHere().some((x) => !x.done), `…${then}: the second doesn't go without the first; it's given back too, after it`, [said(c), A.boxed, T.boxed, readSent()]);
      ok(box === "the first\n\nand the second", `…${then}: they're in the box in the order they were sent`, box);
      for (const x of [A, B, T]) x.drop(); store2.clear();
    }
    // (what the box starts with is known by the record, not by its words, which aren't in it)
    {
      const say = (id, text, sent) => shareFate({ host: "h", chat: "c", id, text, sent }, "back"), put = (have, text, sent) => { const n = cameBack("c", have, [], { at: 1, text, sent }); return have.slice(0, n.at) + n.words + have.slice(n.at); };
      writeSent(["a", "b"].map((id) => ({ host: "h", chat: "c", id, text: `words ${id}`, at: Date.now(), doubt: 1 }))); say("b", "words b", 20); say("a", "words a", 10);
      ok(!JSON.stringify([...store2.values()]).includes("words"), "one that is over: its words aren't in the record", [...store2.values()]);
      ok(put("words a\n\nwords b\n\ntyped since", "between", 15) === "words a\n\nbetween\n\nwords b\n\ntyped since" && put("words b", "later", 30) === "words b\n\nlater" && put("words b", "sooner", 5) === "sooner\n\nwords b", "…one more that comes back stands where it was sent, before what was typed since");
      ok(put("other words", "later", 30) === "later\n\nother words" && put("words bc", "later", 30) === "later\n\nwords bc" && put("", "x", 1) === "x", "…and at the start of a box that doesn't begin with one of them");
      store2.clear();
      writeSent(["a", "a2"].map((id) => ({ host: "h", chat: "c", id, text: "words a", at: Date.now(), doubt: 1 }))); say("a", "words a", 10); say("a2", "words a", 20);
      ok(put("words a", "between", 15) === "between\n\nwords a" && put("words a", "later", 30) === "words a\n\nlater", "words sent twice that are there once: one sent between the two stands before them", [put("words a", "between", 15), readSent()]);
      store2.clear();
      writeSent(["s", "l"].map((id) => ({ host: "h", chat: "c", id, text: "x", at: Date.now(), doubt: 1 }))); say("s", "Thanks", 10); say("l", "One\n\nThanks\n\nThree", 30);
      ok(put("One\n\nThanks\n\nThree", "Answer", 20) === "Answer\n\nOne\n\nThanks\n\nThree" && put("One\n\nThanks\n\nThree\n\nThanks", "last", 40) === "One\n\nThanks\n\nThree\n\nThanks\n\nlast", "a short one the person took out, whose words are a paragraph of a longer one: nothing is put into that", put("One\n\nThanks\n\nThree", "Answer", 20));
      store2.clear();
    }
    // (each that comes back is in the box, whatever words are there: a message is known by its id, never by its words)
    {
      const back = (have, ...l) => { store2.clear(); let box = have, came = []; l.forEach((text, i) => { const m = { at: i + 1, id: `m-${i}`, text, sent: i + 1 }; writeSent([...readSent(), { host: "h", chat: "c", id: m.id, text, at: Date.now(), doubt: 1 }]); shareFate({ host: "h", chat: "c", id: m.id, text, sent: m.sent }, "back"); const n = cameBack("c", box, came, m); came = n.l; box = box.slice(0, n.at) + n.words + box.slice(n.at); }); return box; };
      ok(back("", "yes", "yes") === "yes\n\nyes", "two of the same words come back: both are in the box", back("", "yes", "yes"));
      ok(back("", "hello\n\nworld", "hello") === "hello\n\nworld\n\nhello" && back("", "hello", "hello\n\nworld") === "hello\n\nhello\n\nworld", "one whose words are a part of another's: both are in the box, in their order", [back("", "hello\n\nworld", "hello"), back("", "hello", "hello\n\nworld")]);
      ok(back("yes", "yes") === "yes\n\nyes", "one whose words the person has typed in the box since: both are there", back("yes", "yes"));
      store2.clear();
      // (as a page has them: its own number for each, and when each was sent)
      const two = (one, m) => { const n = cameBack("c", one.text, [one], m); return n && one.text.slice(0, n.at) + n.words + one.text.slice(n.at); };
      ok(two({ at: 1, id: "m-a", text: "the first", sent: 10 }, { at: 1, id: "m-a", text: "the first", sent: 10 }) === null, "one that this page has put back already isn't put there again");
      ok(two({ at: 1, id: "m-b", text: "the later", sent: 20 }, { at: 2, id: "m-a", text: "the first", sent: 10 }) === "the first\n\nthe later", "…they stand as they were sent, not as the page came to know them");
      ok(two({ at: 1, id: "m-a", text: "the first", sent: 10 }, { at: 2, id: "m-b", text: "the later", sent: 20 }) === "the first\n\nthe later", "…a later one behind the first, not at the start");
    }
    // (one goes back to its box; the record has one sent before it, and one after it from a page this one hasn't heard of)
    {
      const m = (id, doubt, chat = "c") => ({ host: "h", chat, id, text: id, at: Date.now(), doubt });
      writeSent([m("m-sooner", 5), m("m-after", 20), m("m-elsewhere", 20, "c2")]); keepStay(["m-back"], "c", 10);
      ok([...staying()].join() === "m-after", "one goes back to its box: those sent after it in that chat, from any page, don't go by themselves; no others", readSent()); store2.clear();
    }
    // (in a box on two pages; sent again on one and back in its box; then the other is closed, which knows the time before)
    {
      const m = { host: "h", chat: "c", id: "m-twice", text: "sent twice", at: Date.now() };
      writeSent([{ ...m, sent: 30 }]); const { its, others } = asKept([{ ...m, sent: 10 }], new Set([m.id])); writeSent([...others, ...its]);
      ok(readSent().length === 1 && readSent()[0].sent === 30, "a page closed that knew one from before it was sent again: the record keeps when it was sent last", readSent()); store2.clear();
    }
    if (was) Object.defineProperty(globalThis, "navigator", was); else delete globalThis.navigator;
  }
  delete globalThis.localStorage;
  // ---- a second connection (another tab, another device) brings the message, waiting behind a turn, after it was taken back here
  {
    const P = await page(), Q = await page(), c = await P.chats.create("claude"); await P.chats.open(c.id);
    P.line.freeze();
    const r = await P.chats.send(c.id, "brought by another");
    P.drop();
    ok((await P.chats.takeBack(c.id, r.id))?.was === "later", "(taken back while nothing can be reached)");
    writeFileSync(process.env.STUB_HOLD, "held for the queue");
    await Q.caller.call("chat.send", { conversation: c.id, id: "m-held", text: "held for the queue" });
    const q = await Q.caller.call("chat.send", { conversation: c.id, id: r.id, text: "brought by another" });
    ok(q.result?.state === "queued", "(it waits behind a turn, by another connection)", q);
    await P.open();
    const real = P.client;
    P.client = { ...real, dated: true, call: (m, p, ms) => (m === "chat.cancel" ? Promise.resolve({ timeout: true }) : real.call(m, p, ms)) };
    await P.chats.resume(); await sleep(100);
    ok(P.chats.takenAll().map((x) => x.id).join() === r.id && !box(P), "the host's log has it, and the host hasn't answered: it's still taken back, and its words stay in the box", [P.chats.takenAll(), box(P)]);
    P.drop(); await P.open(); await P.chats.resume();
    ok(await until(() => withdrawals(c.id).join() === r.id, 3000) && await confirmed(P), "…connected again, the host is told: it's withdrawn", withdrawals(c.id));
    rmSync(process.env.STUB_HOLD); await idle(c.id); await sleep(200);
    ok(turnsIn(c.id) === 1 && !box(P) && !user(P.chats.thread(c.id), "brought by another").length, "…it never ran, its words stay in the box, and it isn't in the chat", [turnsIn(c.id), box(P)]);
    P.drop(); Q.drop();
  }
  // ---- it ran, and only its answer was lost; the host takes nothing new now, and says so when it's sent again
  {
    const P = await page(), c = await P.chats.create("claude"), t = await P.chats.open(c.id), real = P.client;
    let deaf = true;
    P.client = { ...real, dated: true, call: async (m, p, ms) => { const r = await real.call(m, p, ms); return deaf && m !== "chat.list" ? { timeout: true } : r; } };
    const say = P.chats.notify.bind(P.chats); P.chats.notify = () => {};
    const r = await P.chats.send(c.id, "ran unheard");
    await idle(c.id);
    H.chats.refuses = true; H.chats.paused = "this host is being updated"; // (to an older version: it takes nothing)
    P.client = { ...P.client, call: async (m, p, ms) => { const x = await real.call(m, p, ms); return deaf && m !== "chat.send" ? { timeout: true } : x; } };
    const again = await P.chats.sendAgain(c.id, r.id); await sleep(200);
    ok("unsure" in again && again.refused && /being updated/.test(again.unsure) && P.chats.inDoubt(c.id, r.id) && user(t, "ran unheard")[0]?.doubt && !P.boxed.length && !box(P), "sent again and refused: whether the host has it still isn't known, and it isn't said not to be sent", [again, P.boxed]);
    deaf = false; P.chats.notify = say;
    await P.chats.catchUp(c.id);
    ok(!P.chats.unansweredAll().length && user(t, "ran unheard").length === 1 && !user(t, "ran unheard")[0].doubt && !P.boxed.length && turnsIn(c.id) === 1, "…the host's log says: it's there", [P.boxed, box(P)]);
    // (one that never came: refused, and not in the log)
    P.client = real;
    P.chats.unanswered(c.id, "never came", "m-nc", Date.now());
    await P.chats.sendAgain(c.id, "m-nc");
    ok(await until(() => withdrawals(c.id).includes("m-nc") && P.boxed.length, 3000) && P.boxed.join() === "never came" && !user(t, "never came").length, "…one that isn't in the log is given back, and the host told never to run it", P.boxed);
    H.chats.paused = null;
    P.drop();
  }
  // ---- more without an answer than can be kept: the next isn't sent, and each one shown can still be taken back
  {
    const P = await page(), c = await P.chats.create("claude"), t = await P.chats.open(c.id), real = P.client;
    P.client = { ...real, call: async (m, p, ms) => (m === "chat.send" ? { timeout: true } : real.call(m, p, ms)) };
    const all = [];
    for (let i = 0; i <= UNSURE_MAX; i++) all.push(await P.chats.send(c.id, `n${i}`));
    ok(all.slice(0, -1).every((r) => "unsure" in r) && /no answer/.test(all.at(-1).failed) && t.entries.filter((e) => e.doubt).length === UNSURE_MAX, "so many without an answer: one more isn't sent, and that's said", all.at(-1));
    ok((await P.chats.takeBack(c.id, all[0].id))?.was === "back" && t.entries.filter((e) => e.doubt).every((e) => P.chats.inDoubt(c.id, e.id)), "…each one shown can be taken back, the first too");
    ok("unsure" in await P.chats.send(c.id, "room again") && "failed" in await P.chats.send(c.id, "x".repeat(UNSURE_CHARS)), "…then there's room for one, but not for one that's too long to be kept with them");
    P.drop();
  }
  // ---- this device's clocks: asleep, or set: a call may be refused and goes once more, and is never late unseen
  {
    const P = await page({ ms: 1500 }), c = await P.chats.create("claude");
    const real = { ...clocks };
    for (const [says, f] of [["its steady clock stood still for a day", () => { clocks.steady = () => real.steady() - 86_400_000; }], ["its clock set back a day", () => { clocks.wall = () => real.wall() - 86_400_000; }], ["its clock set a day ahead", () => { clocks.wall = () => real.wall() + 86_400_000; }]]) {
      f();
      const r = await P.client.call("chat.send", { conversation: c.id, id: `m-${says.length}`, text: says }, 5000);
      ok(!!r.result, `this device: ${says}: the message still goes`, r);
      P.line.freeze();
      const late = await P.client.call("chat.send", { conversation: c.id, id: `l-${says.length}`, text: `late: ${says}` }, 1200);
      await sleep(200); P.line.thaw(); await sleep(200);
      ok(late.timeout === true && !said(c.id).includes(`late: ${says}`), "…and one delivered late isn't done", late);
      Object.assign(clocks, real);
    }
    // (refused as too late, and it may no longer go by then: not sent the second time)
    let asked = 0;
    await P.client.call("ping"); await sleep(1500);
    clocks.steady = () => real.steady() - 86_400_000;
    const no = await P.client.call("chat.send", { conversation: c.id, id: "m-no-more", text: "no more" }, 2400, () => ++asked < 2);
    await sleep(200); Object.assign(clocks, real);
    ok(asked === 2 && no.unsent && !!no.closed && !said(c.id).includes("no more"), "a call that would go once more is asked about again, and isn't sent where it may no longer go", [asked, no]);
    P.drop();
  }
  // ---- a host's time from long ago isn't counted on: the host is asked first, once for all that wait
  {
    const P = await page(), c = await P.chats.create("claude"), real = { ...clocks }, sent = [], W = WebSocket.prototype.send;
    clocks.steady = () => real.steady() + OLD_MS + 1; clocks.wall = () => real.wall() + OLD_MS + 1;
    WebSocket.prototype.send = function (m) { sent.push(1); return W.call(this, m); };
    const all = await Promise.all(["a", "b"].map((x) => P.client.call("chat.send", { conversation: c.id, id: `m-long-${x}`, text: `after long, ${x}` }, 5000)));
    WebSocket.prototype.send = W;
    ok(all.every((r) => r.result) && sent.length === 3, "the host's time is over ten minutes old: asked for anew, once, and both messages go", [all, sent.length]);
    // (what may go as it's called, and no longer once the host's time is there)
    clocks.steady = () => real.steady() + 3 * OLD_MS; clocks.wall = () => real.wall() + 3 * OLD_MS;
    let may = true;
    const call = P.client.call("chat.send", { conversation: c.id, id: "m-long-n", text: "not any more" }, 5000, () => may); may = false;
    const n = await call; await sleep(200);
    ok(n.unsent && !!n.closed && !said(c.id).includes("not any more"), "one that may no longer go once the host's time is here isn't sent", n);
    P.line.freeze();
    clocks.steady = () => real.steady() + 5 * OLD_MS; clocks.wall = () => real.wall() + 5 * OLD_MS;
    const r = await P.client.call("chat.send", { conversation: c.id, id: "m-long-c", text: "never left" }, 600);
    ok(r.timeout && r.unsent, "…no answer to that: the message never left, and that's said", r);
    // (the wall clock jumps on while a longer call waits with a shorter one)
    sent.length = 0;
    WebSocket.prototype.send = function (m) { sent.push(1); return W.call(this, m); };
    const both = [P.client.call("chat.list", {}, 300), P.client.call("chat.list", {}, 1200)];
    await sleep(50);
    clocks.wall = () => real.wall() + 5 * OLD_MS + 86_400_000;
    await Promise.all(both);
    WebSocket.prototype.send = W;
    ok(sent.length <= 3, "…asked again no more often than each time runs out, though a clock jumped", sent.length);
    P.line.thaw(); await sleep(300);
    ok(!said(c.id).includes("never left"), "…nor does it later", said(c.id));
    Object.assign(clocks, real);
    P.drop();
  }
  // ---- a host from before this: it takes what comes, whenever; so nothing is said for certain, and an id still runs once
  {
    const P = await page({ old: true }), c = await P.chats.create("claude"), t = await P.chats.open(c.id);
    P.chats.unanswered(c.id, "of an older host", "m-before", Date.now() - RESEND_MS - 1);
    await P.chats.catchUp(c.id);
    ok(!box(P) && user(t, "of an older host")[0]?.doubt === true, "an older host: one that isn't in its log stays in doubt, for it may still come", box(P));
    const b = await P.chats.takeBack(c.id, "m-before");
    ok(b?.was === "old" && P.calls.some(([m]) => m === "chat.cancel"), "…taken back: the host is asked all the same, and the person told it may still run", b);
    // (a moment ago, over a connection that froze: a new one, and the same one answering again)
    P.line.freeze();
    const u = await P.chats.send(c.id, "just now"), line = P.line;
    P.drop(); await P.open(); P.calls.length = 0;
    await P.chats.resume(); await P.chats.recheck(); await P.chats.catchUp(c.id); await sleep(200);
    ok("unsure" in u && !P.calls.some(([m]) => m === "chat.send") && P.chats.inDoubt(c.id, u.id) && user(t, "just now")[0]?.doubt === true && !box(P) && !said(c.id).length, "…one from a moment ago isn't sent again by itself either: in doubt, in sight", { calls: P.calls, said: said(c.id) });
    const again = await P.chats.sendAgain(c.id, u.id);
    ok(again?.state === "started" && said(c.id).join() === "just now", "…it goes when the person says so", { again, said: said(c.id) });
    await idle(c.id); line.thaw(); await sleep(300);
    ok(turnsIn(c.id) === 1 && user(t, "just now").length === 1 && !user(t, "just now")[0].doubt, "…and runs once", said(c.id));
    // (taken back while it's away: once it's there, the person hears that it can't, once; and that it ran after all)
    P.line.freeze();
    const w = await P.chats.send(c.id, "back, too late"); P.drop();
    ok((await P.chats.takeBack(c.id, w.id))?.was === "later", "(taken back while an older host is away)");
    await P.open(); await P.chats.resume(); await P.chats.resume();
    ok(box(P) === "old:back, too late", "…it's there again: the person is told, once, that it may still run", box(P));
    const R = await reloaded(P); R.old = true; await R.open(); await R.chats.open(c.id); await R.chats.resume();
    ok(!box(R) && R.chats.takenAll().length === 2, "…and not again after the page is loaded again", box(R));
    await R.client.call("chat.send", { conversation: c.id, id: w.id, text: "back, too late" });
    ok(await until(() => box(R) === "landed:back, too late,begun:back, too late", 3000) && user(R.chats.thread(c.id), "back, too late").length === 1, "…it comes after all: the person is told it had begun, it's in the chat, and its words leave the box", box(R));
    await idle(c.id); R.chats.close(c.id);
    R.drop(); await P.open();
    P.chats.unanswered(c.id, "again", "m-again", Date.now() - RESEND_MS - 1); await P.chats.open(c.id);
    const s = await P.chats.sendAgain(c.id, "m-again");
    ok(s?.state && user(t, "again").length === 1, "…another sent again by the person: with its own id", s);
    P.drop();
  }
  // ---- whether it still answers
  {
    const P = await page();
    ok(await P.client.alive(1000) === true, "a host that answers is there");
    P.line.freeze();
    const t0 = Date.now();
    ok(await P.client.alive(500) === false && Date.now() - t0 < 1500, "a frozen connection is found out", Date.now() - t0);
    P.drop();
    // (a big call given up on counts as on its way until something sent after it, or it, is answered)
    const Q = await page(), c = await Q.chats.create("claude");
    Q.line.freeze();
    const t3 = Date.now(), big = await Q.client.call("chat.send", { conversation: c.id, id: "m-big", text: "x".repeat(20_000) }, 300);
    ok(big.timeout && Date.now() - t3 > 2000, "a big call is waited for as long as it may take on a slow line", Date.now() - t3);
    const t1 = Date.now(), slow = await Q.client.alive(200), took = Date.now() - t1;
    ok(big.timeout && !slow && took > 1000, "…a slow line is given the time for what's still on its way", took);
    Q.line.thaw();
    ok(await Q.client.alive(3000), "(it answers again)");
    Q.line.freeze();
    const t2 = Date.now();
    ok(await Q.client.alive(200) === false && Date.now() - t2 < 700, "…and no longer once it has arrived, though nobody waited for its answer", Date.now() - t2);
    Q.drop();
  }
} finally { proxy.close(); H.stop(); }
done();
