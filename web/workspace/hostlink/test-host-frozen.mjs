// ci: web-runner order=609 runner=bun
// A connection to a host that freezes with a message in it and delivers it later (a laptop asleep, a network gone): the
// page's own connection (host-client.ts) and its model of the chats (host-chats.ts), against the assembled host
// (host/src/main.ts) with the stand-in agents, through a line that can be frozen and let go. What must hold:
//   - a message without an answer stays in the chat, in doubt; it's never said not to be sent;
//   - one the person takes back never runs, whenever it's delivered;
//   - one sent twice runs once;
//   - what comes after the page stopped waiting isn't done, also when this device or the host slept, or a clock was set;
//   - a host from before all this: the same, but for what only a newer host can promise.
//   bun web/workspace/hostlink/test-host-frozen.mjs
import { createServer, connect as dialTcp } from "node:net";
import { join } from "node:path";
import { startHost } from "../../../host/src/main.ts";
import { check, tempHome, until } from "../../../host/test/kit.mjs";
import { deviceKey } from "./device-key.ts";
import { b64u, clocks, connectHost, hello, OLD_MS } from "./host-client.ts";
import { HostChats, RESEND_MS } from "./host-chats.ts";

const { ok, done } = check("host-frozen");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = tempHome(), STUBS = new URL("../../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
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
async function page({ ms = 1500, old = false, on = {} } = {}) {
  const P = { client: null, calls: [], took: [], line: null };
  P.caller = {
    call: async (m, p, t) => {
      if (!P.client) return { closed: { code: 1006, reason: "not connected" }, unsent: true };
      P.calls.push([m, p?.id]);
      if (old && m === "chat.cancel") return { error: { code: -32601, message: "no such method" } };
      return P.client.call(m, p, m === "chat.send" ? ms : t);
    },
    get dated() { return !old && !!P.client?.dated; },
  };
  P.chats = new HostChats(P.caller, { landed: (_c, t) => P.took.push(["landed", t]), unsent: (_c, t) => P.took.push(["unsent", t]), begun: (_c, t) => P.took.push(["begun", t]), ...on });
  P.open = async () => {
    const up = await connectHost(at, { device, onNotify: (m, p) => P.chats.notify(m, p), onClose: () => { P.client = null; } });
    if (!up.client) throw new Error(`no connection: ${JSON.stringify(up)}`);
    const h = await hello(up.client, { code: codes.shift() });
    if (!h.result) throw new Error(`no hello: ${JSON.stringify(h)}`);
    P.client = up.client; P.line = lines.at(-1);
  };
  P.drop = () => { P.client?.close(4408, "it stopped answering"); P.client = null; };
  await P.open();
  await P.chats.refresh();
  return P;
}
const said = (id) => H.chats.get(id).after(0, 1e6).filter((e) => e.method === "chat.message").map((e) => e.params.text);
/** how many turns ran */
const turnsIn = (id) => H.chats.get(id).after(0, 1e6).filter((e) => e.method === "turn.event" && e.params.event.type === "turn_started").length;
const idle = (id) => until(() => H.chats.list().find((c) => c.id === id)?.running === false, 20_000);
const user = (t, words) => t.entries.filter((e) => e.kind === "user" && e.text === words);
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
    await idle(c.id); await sleep(100);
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
    ok(!said(c.id).length && !P.chats.takenAll().length, "…and it never runs", said(c.id));
    // (the same words, now meant)
    const again = await P.chats.send(c.id, "never mind");
    ok(again.state === "started" && again.id !== r.id, "…the same words sent again are a message of their own, and run", again);
    await idle(c.id);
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
    ok(b?.was === "later" && await until(() => box(P) === "begun:it runs,landed:it runs", 3000) && user(t, "it runs").length === 1, "taken back too late: the person is told it had begun, it's in the chat, and its words leave the box", box(P));
    P.drop();
  }
  // ---- the same message twice, by a frozen connection and a new one
  {
    const P = await page({ ms: 9000 }), Q = await page(), c = await P.chats.create("claude");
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
    await P.chats.catchUp(c.id);
    ok(box(P) === "unsent:yesterday's" && !user(t, "yesterday's").length && !said(c.id).length, "…the host never had it, and it's old: given back, not sent by itself", box(P));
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
    P.line.freeze();
    clocks.steady = () => real.steady() + 2 * OLD_MS + 5000; clocks.wall = () => real.wall() + 2 * OLD_MS + 5000;
    const r = await P.client.call("chat.send", { conversation: c.id, id: "m-long-c", text: "never left" }, 600);
    ok(r.timeout && r.unsent, "…no answer to that: the message never left, and that's said", r);
    // (the wall clock jumps on while a longer call waits with a shorter one)
    sent.length = 0;
    WebSocket.prototype.send = function (m) { sent.push(1); return W.call(this, m); };
    const both = [P.client.call("chat.list", {}, 300), P.client.call("chat.list", {}, 1200)];
    await sleep(50);
    clocks.wall = () => real.wall() + 2 * OLD_MS + 86_400_000;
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
    P.chats.unanswered(c.id, "again", "m-again", Date.now() - RESEND_MS - 1);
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
  }
} finally { proxy.close(); H.stop(); }
done();
