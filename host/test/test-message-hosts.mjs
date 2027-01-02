// Messages between agents on the person's hosts (messages/away.ts), its rules one by one and then at random: several hosts'
// messages, each with its own folder, and stand-ins for the connections and the conversations, so that an answer can be
// lost, a host started again, killed as it speaks to the person or out of disk, or a turn stopped, at any moment. The
// clock is the test's own.
//   bun host/test/test-message-hosts.mjs            SEED=7 STEPS=20000: another random run
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOST_MINUTE, openMessages } from "../src/messages/messages.ts";
import { ERR } from "../src/protocol.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("message-hosts");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let folders = 0;

/** The conversations of a host, as chats.ts has them: one turn at a time each, and a queue. lazy: whether a turn that begins
 *  has yet to be given its message. */
function mkChats(now, lazy = () => false) {
  const all = new Map(), give = (x) => { const m = x.fresh; x.fresh = null; if (m) { x.had.set(m.id, now()); x.log.push(m); } }, began = (x, m) => { x.busy = true; x.fresh = m; if (!lazy()) give(x); };
  const next = (x) => { give(x); x.busy = false; const m = x.queue.shift(); if (m) began(x, m); }, isFresh = (x, id) => x.fresh?.id === id;
  return {
    all, add(c, busy = false) { all.set(c, { busy, had: new Map(), fell: new Map(), fresh: null, queue: [], log: [], notices: [], about: [] }); return c; },
    /** (chats.ts notice) */
    notice(c, text, about, again) { const x = all.get(c); if (!x) return true; if (x.full) return false; if (again && x.about.includes(about)) return true; x.notices.push(text); x.about.push(about); return true; },
    get: (c) => (all.has(c) && !all.get(c).shut ? { meta: { title: c } } : null), exists: (c) => all.has(c), titleOf: () => "a title",
    send(c, m) { const x = all.get(c); if (!x || x.shut) throw new Error("no such conversation"); if (x.full) throw new Error("the disk is full"); if (x.had.has(m.id) || isFresh(x, m.id) || x.queue.some((q) => q.id === m.id)) return "duplicate"; x.fell.delete(m.id); if (x.busy) { x.queue.push(m); return "queued"; } began(x, m); return "started"; },
    became(c, id) { const x = all.get(c); if (x?.shut) return undefined; if (!x) return null; return x.queue.some((q) => q.id === id) ? "queued" : isFresh(x, id) ? "starting" : x.had.has(id) ? "had" : x.fell.get(id) ?? null; },
    groupOf: (c, id) => { const x = all.get(c); return [x?.fresh, ...(x?.queue ?? [])].find((m) => m?.id === id)?.group; },
    messageState(c, id) { const x = all.get(c); return !x ? null : x.queue.some((q) => q.id === id) ? { state: "queued" } : x.had.has(id) ? { state: "started", at: x.had.get(id) } : x.fell.has(id) ? { state: "dropped" } : null; },
    /** the person's Stop; a turn's own end; the host starts again */
    stop(c) { const x = all.get(c); for (const m of [x.fresh ?? [], x.queue].flat()) x.fell.set(m.id, "stopped"); x.fresh = null; x.queue = []; x.busy = false; },
    finish: (c) => next(all.get(c)),
    restart() { for (const x of all.values()) { for (const m of [x.fresh ?? [], x.queue].flat()) x.fell.set(m.id, "dropped"); x.fresh = null; x.queue = []; x.busy = false; } },
    remove(c) { const x = all.get(c); all.delete(c); return x.had.keys(); },
    texts: (c) => all.get(c).log.map((m) => m.text), waiting: (c) => all.get(c).queue.map((m) => m.text), notices: (c) => all.get(c).notices,
  };
}

/** Hosts that all work with one another. names: of each; an agent of host i: `${i}${k}` (its conversation), handle a-i-k. */
function world(names, o = {}) {
  const W = { t: 1_900_000_000_000, calls: [], hosts: [], cut: new Set(), apart: new Set(), slow: null, eat: null, askedMs: 0 };
  const dir = join(home, `w${++folders}`), now = () => W.t, pair = (a, b) => [a.i, b.i].sort().join();
  const joined = (a, b) => a !== b && !W.apart.has(pair(a, b)), up = (a, b) => joined(a, b) && a.up && b.up && !W.cut.has(pair(a, b));
  const by = (id) => W.hosts.find((h) => h.id === id);
  // (run: of one start of the host; one that was killed makes no more calls)
  const call = (a, run) => async (id, method, params, within) => {
    const b = by(id), wire = JSON.stringify(params), closed = { closed: { code: 4404, reason: "" } };
    if (!up(a, b) || a.run !== run) return closed;
    const its = b.run, begun = W.t;
    W.calls.push({ from: a.i, to: b.i, method, params: JSON.parse(wire), wire });
    if (W.slow) await W.slow(a, b, method); else if (o.wait) await o.wait();
    if (!up(a, b) || b.run !== its || a.run !== run) return closed;
    if (within !== undefined && W.t - begun > within) return { error: { code: ERR.LATE, message: "too late" } };
    const p = JSON.parse(wire), r = method === "peer.agents" ? b.M.sharing(a.id, p) : method === "peer.message" ? b.M.receive(a.id, W.older ? { ...p, group: undefined } : p) : { states: p.messages.map((m) => b.M.became(a.id, m)) };
    const gone = W.eat?.(a, b, method, r);
    if (!W.slow && o.wait) await o.wait();
    // (an answer gets lost with its connection)
    if (gone) { W.off(a.i, b.i); setTimeout(() => W.on(a.i, b.i), 0); }
    return gone || !up(a, b) || b.run !== its || a.run !== run ? closed : { result: JSON.parse(JSON.stringify(r)) };
  };
  const open = (h) => { h.run = {}; h.M = openMessages({ dir: h.dir, halted: () => !!h.halted, chats: h.chats, called: o.called, inMinute: o.inMinute, limit: (l) => (h.limits ??= []).push(l), now, log: (l) => h.lines.push(l), retryMs: o.retryMs ?? 3_600_000, listMs: o.listMs, alert: (c, text, about, again) => { if (W.dies?.(h, "before")) throw new Error("killed"); const r = h.chats.notice(c, text, about, again); if (W.dies?.(h, "after")) throw new Error("killed"); return r; }, others: { place: h.place, list: () => W.hosts.filter((x) => joined(h, x)).map((x) => ({ id: x.id, name: x.name, connected: up(h, x) })), call: call(h, h.run), secret: (id, use) => (joined(h, by(id)) ? createHash("sha256").update([h.id, id].sort().join() + use).digest() : null) } }); h.up = true; };
  names.forEach((n, i) => { const h = { i, name: n, place: n.toLowerCase().replace(/ /g, "-"), id: o.ids?.[i] ?? "abcdefgh"[i].repeat(26), dir: join(dir, String(i)), chats: mkChats(now, o.lazy), lines: [], up: false }; mkdirSync(h.dir, { recursive: true }); W.hosts.push(h); });
  for (const h of W.hosts) open(h);
  const both = (i, j, f) => { const [a, b] = [W.hosts[i], W.hosts[j]]; return Promise.all([f(a, b), f(b, a)]); };
  Object.assign(W, {
    agent(i, k, tags = ["t"], busy = false) { const c = `${"abcdefgh"[i]}${"abcdefgh"[k]}`.repeat(8); W.hosts[i].chats.add(c, busy); const r = W.hosts[i].M.setAgent(c, { handle: `a-${i}-${k}`, tags }); if (!r.ok) throw new Error(r.why); return c; },
    off(i, j) { W.cut.add([i, j].sort().join()); },
    on: (i, j) => { W.cut.delete([i, j].sort().join()); return both(i, j, (a, b) => up(a, b) && a.M.met(b.id)); },
    /** the person takes one out of those that work together; and lets it in again */
    part(i, j) { W.apart.add([i, j].sort().join()); for (const k of [i, j]) if (W.hosts[k].up) W.hosts[k].M.hostsChanged(); },
    join: (i, j) => { W.apart.delete([i, j].sort().join()); return both(i, j, (a, b) => up(a, b) && a.M.met(b.id)); },
    halt(i) { const h = W.hosts[i]; h.up = false; h.run = null; h.M.stop(); h.chats.restart(); },
    start(i) { const h = W.hosts[i]; if (h.up) return Promise.resolve(); h.dying = false; open(h); h.M.hostsChanged(); return Promise.all(W.hosts.filter((x) => up(h, x)).flatMap((x) => [h.M.met(x.id), x.M.met(h.id)])); },
    send: (i, c, to, text, mins) => Promise.resolve(W.hosts[i].M.send(c, to, text, mins)),
    messages: (i) => W.calls.filter((x) => x.method === "peer.message" && x.from === i),
    end: () => { for (const h of W.hosts) if (h.up) h.M.stop(); },
  });
  return W;
}
const B0 = (W) => W.messages(0).length;
/** all that a host still has on its disk of messages to others */
const held = (h) => JSON.parse(readFileSync(join(h.dir, "agents.json"), "utf8")).data.heldAway?.length ?? 0;
const two = async (names = ["Studio", "Big server"], o) => { const W = world(names, o); await W.on(0, 1); return W; };

// ================= too old before its agent got to it (that host was off)
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0, ["t"], true), [A, B] = W.hosts, to = "a-1-0@big-server";
  await W.send(0, a, to, "within ten minutes", 10); await W.send(0, a, to, "whenever");
  const left = W.calls.filter((c) => c.method === "peer.message").map((c) => c.params.left);
  ok(left[0] > 0 && left[0] <= 600_000 && left[1] === undefined, "that host is told how long it's still good for", left);
  const x = B.chats.all.get(b); W.off(0, 1); for (const m of x.queue) x.fell.set(m.id, "late"); x.queue = [];
  W.t += 26 * 3_600_000; await W.on(0, 1); await until(() => A.chats.notices(a).length === 2);
  const n = A.chats.notices(a);
  ok(n.length === 2 && /wasn't delivered: its deadline passed\. It began: "within ten/.test(n[0]) && /wasn't delivered: it waited there for more than a day before @a-1-0 got to it\. It began: "whenever"/.test(n[1]) && !B.chats.texts(b).length && W.calls.filter((c) => c.method === "peer.message").length === 2, "…and once it was dropped there as too old, its sender's chat says so, and it isn't sent again", [n, B.chats.texts(b)]);
  W.end();
}

// ================= the same words over and over between two computers (loop.ts): each slows its own agents'
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0), [A, B] = W.hosts, there = "a-1-0@big-server", back = "a-0-0@studio", said = [];
  for (let i = 0; i < 20; i++) { W.t += 4000; said.push(await W.send(0, a, there, `anything new? ${i}`), await W.send(1, b, back, `nothing. ${i}`)); A.chats.finish(a); B.chats.finish(b); }
  ok(said.every((x) => /^Delivered/.test(x)), "the same words between two computers: 20 rounds go", said.find((x) => !/^Delivered/.test(x)));
  W.t += 4000; const x = await W.send(0, a, there, "anything new? 21"), y = await W.send(1, b, back, "nothing. 21");
  ok(/^Held: you and @a-1-0@big-server have sent each other the same words 20 times within an hour, so these wait and go by themselves in about 10 minutes\./.test(x) && /^Held: you and @a-0-0@studio/.test(y) && held(A) === 1 && held(B) === 1, "…then each computer has its own agent's wait", [x, y]);
  const n = await W.send(0, a, there, "yes: the disk is full"); B.chats.finish(b); ok(/^Delivered/.test(n) && B.chats.texts(b).at(-1) === "yes: the disk is full", "…and what's new goes at once, past them", n);
  await W.on(0, 1); await sleep(30); ok(!B.chats.texts(b).includes("anything new? 21"), "a new connection doesn't send them early");
  W.halt(0); await W.start(0); await sleep(30); ok(held(A) === 1 && !B.chats.texts(b).includes("anything new? 21"), "nor does a restart");
  W.t += 11 * 60_000; await W.on(0, 1); await until(() => held(A) === 0 && held(B) === 0); B.chats.finish(b); A.chats.finish(a);
  ok(B.chats.texts(b).filter((m) => m === "anything new? 21").length === 1 && held(A) === 0, "…and then they go by themselves, once", [B.chats.texts(b).slice(-3), held(A)]);
  W.end();
}

// ================= more wait for another computer than the list holds (more.ts)
{
  const W = await two(), a = W.agent(0, 0), a2 = W.agent(0, 1), b = W.agent(1, 0), [A, B] = W.hosts, to = "a-1-0@big-server", files = () => readdirSync(join(A.dir, "more")).length;
  await W.send(0, a, to, "hello"); await W.send(0, a2, to, "hello too"); B.chats.finish(b); B.chats.finish(b); await A.M.met(B.id); W.off(0, 1); W.t += 61_000;
  const said = []; for (let i = 0; i < 230; i++) said.push(await W.send(0, a, to, `far ${i}`));
  ok(said.every((x) => /^Held/.test(x)) && held(A) === 200 && files() === 30 && /^Held: others that wait go first, once big-server is connected\. It goes by itself after them\.$/.test(said.at(-1)), "another computer is away: 200 of an agent's wait in the list, the others beside it, and it's told so", [held(A), files(), said.at(-1)]);
  ok(/already held/.test(await W.send(0, a, to, "far 229")) && files() === 30, "the same one again: held once");
  const other = await W.send(0, a2, to, "from the other one"); ok(/^Held/.test(other) && held(A) === 201, "another agent's has room in the list");
  W.halt(0); await W.start(0); ok(A.M.waiting()[0].n === 230 && files() === 30, "the same after a restart", A.M.waiting());
  await W.on(0, 1);
  for (let i = 0; i < 9 && (A.M.waiting().length || held(A)); i++) { for (let k = 0; k < 120; k++) B.chats.finish(b); W.t += 61_000; A.M.goOn(); await A.M.met(B.id); await sleep(20); }
  for (let k = 0; k < 120; k++) B.chats.finish(b);
  const got = B.chats.texts(b).filter((x) => /^far/.test(x));
  ok(got.join() === Array.from({ length: 230 }, (_, i) => `far ${i}`).join() && files() === 0 && !A.M.waiting().length, "it's back: all go by themselves, once each, in their order", [got.length, files(), A.M.waiting()]);
  // (taken out while many wait: all are over, also if it's let in again)
  W.off(0, 1); W.t += 61_000; for (let i = 0; i < 210; i++) await W.send(0, a, to, `gone ${i}`);
  const n0 = files(); W.part(0, 1); const n1 = files(); await sleep(20); W.join(0, 1); await W.on(0, 1); await sleep(30);
  ok(n0 === 10 && n1 === 0 && !B.chats.texts(b).some((x) => /^gone/.test(x)) && A.chats.notices(a).some((x) => /^10 messages from @a-0-0 that waited never went: that computer doesn't work with this one any more\.$/.test(x)), "that computer is taken out: those beside the list are over too, and it's said once", [n0, n1, A.chats.notices(a).at(-1)]);
  W.end();
}

// ================= everything on a host is stopped meanwhile (link/stopping.ts): that's not the person's pause of messages
for (const paused of [false, true]) {
  const W = await two(), a = W.agent(0, 0), [A, B] = W.hosts, b = W.agent(1, 0), disk = () => JSON.parse(readFileSync(join(A.dir, "agents.json"), "utf8")).data.paused;
  await W.off(0, 1); await W.on(0, 1); W.off(0, 1); const first = await W.send(0, a, "a-1-0@big-server", "one that waits"); if (!/^Held/.test(first)) throw new Error(first); if (paused) A.M.setPaused(true);
  A.halted = true; W.agent(1, 1); W.t += 600_000; await W.on(0, 1); const said = await W.send(0, a, "a-1-0@big-server", "one sent then"); await sleep(50);
  const got = () => [...B.chats.texts(b), ...B.chats.waiting(b)], still = !got().length, wrote = disk();
  A.halted = false; A.M.goOn(); if (!paused) await until(() => got().length === 2, 5000); else await sleep(200);
  if (paused) ok(still && wrote && disk() && A.M.isPaused() && !got().length, "paused by the person before everything was stopped: still paused after it", [still, wrote, disk(), got()]);
  else ok(still && !wrote && !disk() && !A.M.isPaused() && got().join() === "one that waits,one sent then" && /everything on this computer is stopped/.test(said), "stopped while one waits for another host, whose list of agents changes meanwhile: nothing goes till all goes on, then both do; the messages weren't paused", [still, wrote, disk(), said, got()]);
  W.end();
}

// ================= one for a group (the message board's): only to an agent there that is in it
{
  const W = await two(), a = W.agent(0, 0, ["landing", "qa"]), b = W.agent(1, 0, ["qa"]), c = W.agent(1, 1, ["landing", "qa"]), [A, B] = W.hosts;
  const post = (to, n) => A.M.sendOne(a, to, `post ${n}`, { id: `bp-${n}`, words: `post ${n}`, tag: "landing" });
  const no = await post("a-1-0@big-server", 1), yes = await post("a-1-1@big-server", 2);
  ok(no.is === "no" && /isn't in the group/.test(no.say) && !B.chats.texts(b).length && yes.is === "sent" && B.chats.texts(c).join() === "post 2", "one that shares only another group isn't sent it, one in the group is", [no, yes]);
  ok(W.messages(0).at(-1).params.tags.length === 1, "…and its host is told of that group alone, so that it holds to it too", W.messages(0).at(-1).params.tags);
  await W.send(0, a, "a-1-1@big-server", "a letter first");
  const was = B.chats.all.get(c).log.map((m) => [m.text, m.group]);
  ok(JSON.stringify(was.filter(([x]) => x === "post 2")) === '[["post 2","landing"]]' && B.chats.all.get(c).queue.concat(B.chats.all.get(c).log).filter((m) => m.text === "a letter first").every((m) => m.group === undefined), "…and there the message keeps the group it's for, so it isn't given to an agent that left it while the message waited; a letter has none", was);
  // (it leaves the group while the message waits here: that's known only once its host is asked again)
  W.off(0, 1); const p3 = await post("a-1-1@big-server", 3); B.M.setAgent(c, { tags: ["qa"] });
  W.t += 3_600_000; await W.on(0, 1); await until(() => !held(A));
  ok(p3.is === "sent" || p3.is === "held", "while that host is off: kept for it", p3);
  ok(B.chats.texts(c).join() === "post 2" && A.chats.notices(a).some((x) => /in group landing/.test(x)), "it left the group before that came: it isn't given it, and its author is told", [B.chats.texts(c), A.chats.notices(a)]);
  // (the group is a project: its author is told its name, never the tag that stands for it)
  { const V = await two(undefined, { called: (t) => (t === "pj-one" ? 'project "Landing page"' : t) }), d = V.agent(0, 0, ["pj-one", "qa"]), e = V.agent(1, 0, ["pj-one", "qa"]), [D, E] = V.hosts;
    const post = (n) => D.M.sendOne(d, "a-1-0@big-server", `for the project ${n}`, { id: `bp-p${n}`, words: `for the project ${n}`, tag: "pj-one" });
    const first = await post(1); V.off(0, 1); const sent = await post(2); E.M.setAgent(e, { tags: ["qa"] });
    V.t += 3_600_000; await V.on(0, 1); await until(() => !held(D));
    ok(first.is === "sent" && sent.is === "held" && E.chats.texts(e).join() === "for the project 1" && D.chats.notices(d).some((x) => /no agent @a-1-0 there is in project "Landing page" with @a-0-0 any more/.test(x)) && !D.chats.notices(d).some((x) => /pj-one/.test(x)), "…and one for a project that it left: its author is told the project's name", [first, sent, E.chats.texts(e), D.chats.notices(d)]); }
  // (that host is from before a waiting message kept its group, and was off as the post was made)
  B.M.setAgent(c, { tags: ["landing", "qa"] }); W.t += 600_000; await post("a-1-1@big-server", "four"); W.off(0, 1); const p5 = await post("a-1-1@big-server", "five"); W.older = true; W.t += 3_600_000; await W.on(0, 1); const later = () => A.chats.notices(a).filter((x) => /The message from @a-0-0 to @a-1-1@big-server is there now\. big-server has an older Sagebrush: if @a-1-1 leaves the group/.test(x)).length;
  ok(p5.is === "held" && await until(() => later() === 1, 5000), "held for a host that can't hold to the group: its author's chat says so once it's there", [p5, A.chats.notices(a)]); W.older = false;
  // (what it says of the group is how it keeps the message, not how it was asked: here one came first without its group)
  const it = (n, id) => ({ ...W.messages(0).findLast((m) => m.params.text === n && m.params.group).params, id, text: `${n} again` }), busy = B.chats.all.get(c); busy.busy = true;
  const asks = [{ ...it("post four", "am-new1"), group: undefined }, it("post four", "am-new1"), it("post four", "am-new2"), it("post four", "am-new2")].map((m) => B.M.receive(A.id, m)); B.chats.stop(c);
  ok(asks.every((r) => r.state === "queued") && JSON.stringify(asks.map((r) => !!r.group)) === "[false,false,true,true]", "one that waits there without its group, and is brought again with it: that host doesn't say that it holds to the group", asks);
  // (…and one its agent has read, brought again as the answer was lost: read is read, and nothing is said of its group)
  const said = () => A.chats.notices(a).filter((x) => /older version/.test(x)).length, before6 = said(); W.t += 600_000; W.eat = (_, y, method) => (method === "peer.message" ? !(W.eat = null) : false);
  const p6 = await post("a-1-1@big-server", "six"); await until(() => !held(A)); const twice = B.M.receive(A.id, W.messages(0).at(-1).params);
  ok(B.chats.texts(c).filter((x) => x === "post six").length === 1 && twice.state === "started" && said() === before6 && !p6.loose, "a post its agent had read as the answer to that got lost: its author isn't told of a group it may have left", [p6, twice, A.chats.notices(a)]);
  ok((await W.send(0, a, "a-1-0@big-server", "a letter")) === "Delivered to @a-1-0@big-server.", "a letter to one it shares any group with goes as before");
  W.end();
}

// ================= the same text again
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0, ["t"], true), [A, B] = W.hosts, to = "a-1-0@big-server";
  const s1 = await W.send(0, a, to, "build it"); W.t += 21_000;
  const s2 = await W.send(0, a, to, "build it");
  ok(/^Delivered to @a-1-0@big-server: it waits there/.test(s1) && /already waits in its queue; it goes once/.test(s2) && B.chats.waiting(b).length === 1 && !A.M.held().length, "its agent is busy: the message waits in its queue there, and the same one 21 s later is that one", [s1, s2, B.chats.waiting(b)]);
  B.chats.stop(b);
  const s3 = await W.send(0, a, to, "build it");
  ok(s3 === "Delivered to @a-1-0@big-server." && B.chats.texts(b).join() === "build it", "the person stops that agent, and the same is sent at once: a new one, which it gets", [s3, B.chats.texts(b)]);
  ok(A.chats.notices(a).length === 1 && /The message from @a-0-0 to @a-1-0@big-server wasn't delivered: the person stopped @a-1-0 before it got to it\. It began: "build it"/.test(A.chats.notices(a)[0]), "…and that the first never got to it is said, once", A.chats.notices(a));
  W.t += 5000; const s4 = await W.send(0, a, to, "build it"); W.t += 20_000; await W.send(0, a, to, "and test it"); const s5 = await W.send(0, a, to, "build it");
  ok(/5 s ago already/.test(s4) && /^Delivered to .*waits there/.test(s5), "within 20 s of its turn it's a retry, after that a new one", [s4, s5]);
  W.end();
}
// The recipient queued it on reconnect. The sender hasn't heard that yet when the same text is sent again.
for (const stop of [true, false]) {
  let wait, release, answer;
  const W = await two(undefined, { wait: () => wait?.() }), a = W.agent(0, 0), b = W.agent(1, 0, ["t"], true), [A, B] = W.hosts;
  const text = "check the build", send = () => W.send(0, a, "a-1-0@big-server", text);
  await W.on(0, 1); W.off(0, 1);
  const first = await send();
  W.eat = (_, __, method) => {
    if (method === "peer.message" && !release) wait = () => new Promise((r) => { release = r; wait = null; });
  };
  const reconnect = W.on(0, 1);
  await until(() => !!release);
  const queued = B.chats.waiting(b).join();
  if (stop) B.chats.stop(b);
  const retry = send().then((r) => { answer = r; });
  // A new message waits behind the first until its answer comes.
  const before = await until(() => !!answer || A.chats.notices(a).length > 0);
  release(); await Promise.all([reconnect, retry]);
  B.chats.finish(b); await W.on(0, 1);
  const notices = A.chats.notices(a), ids = W.messages(0).map((m) => m.params.id);
  const once = before && /^Held/.test(first) && queued === text && B.chats.texts(b).join() === text && !B.chats.waiting(b).length && !held(A);
  if (stop) ok(once && /^Delivered/.test(answer) && ids.length === 2 && ids[0] !== ids[1] && notices.length === 1 && A.chats.all.get(a).about[0] === ids[0] && /the person stopped/.test(notices[0]), "Stop before the queue's answer arrives: the retry is a new message, and only the first is reported stopped", [answer, ids, notices, B.chats.texts(b)]);
  else ok(once && /already waits in its queue/.test(answer) && ids.length === 1 && !notices.length, "no Stop before the queue's answer arrives: the retry finds the queued message, delivered once", [answer, ids, notices, B.chats.texts(b)]);
  W.end();
}
// ================= in their order, whatever holds one up
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0), c = W.agent(0, 1), [A, B] = W.hosts, to = "a-1-0@big-server";
  B.M.setPaused(true);
  const s = [await W.send(0, a, to, "first")];
  B.M.setPaused(false);
  s.push(await W.send(0, a, to, "second"));
  ok(/^Held: on big-server, the person paused/.test(s[0]) && /^Delivered/.test(s[1]) && [...B.chats.texts(b), ...B.chats.waiting(b)].join() === "first,second", "a pause there is over: the one that was held goes before the next", [s, B.chats.texts(b), B.chats.waiting(b)]);
  // (its host starts again with two in the queue, and the sender's doesn't know yet)
  await W.send(0, a, to, "third"); const n = B.chats.texts(b).length;
  B.chats.restart(); B.chats.all.get(b).busy = true;
  await W.send(0, a, to, "fourth");
  for (let i = 0; i < 6; i++) B.chats.finish(b);
  ok(B.chats.texts(b).slice(n).join() === "second,third,fourth" || B.chats.texts(b).join() === "first,second,third,fourth", "those that were lost from its queue go again, before the next one", B.chats.texts(b));
  // (one that has to be asked about first doesn't let the one after it past)
  W.slow = async (_a, _b, m) => { if (m === "peer.agents") await sleep(W.calls.filter((x) => x.method === m).length % 2 ? 40 : 1); };
  W.t += 11_000; const n1 = B.chats.texts(b).length;
  await Promise.all(["one", "two", "three"].map((x) => W.send(0, a, to, x)));
  for (let i = 0; i < 6; i++) B.chats.finish(b);
  ok(B.chats.texts(b).slice(n1).join() === "one,two,three", "three sent at once: in the order of the calls", B.chats.texts(b).slice(n1));
  W.slow = null;
  // (one recipient that can't be given any holds up no other)
  const d = W.agent(1, 1); B.chats.all.get(b).shut = true;
  const r1 = await W.send(0, c, to, "to one that can't be opened"), r2 = await W.send(0, c, "a-1-1@big-server", "to another");
  ok(/^Held: /.test(r1) && /^Delivered/.test(r2) && B.chats.texts(d).length === 1, "an agent there that can't be given any now: held, and the others get theirs", [r1, r2]);
  W.end();
}
// (on one host too)
{
  const W = world(["Studio"]), a = W.agent(0, 0), b = W.agent(0, 1), [A] = W.hosts;
  A.M.setPaused(true); await W.send(0, a, "a-0-1", "first"); A.chats.all.get(b).shut = true; A.M.setPaused(false);
  let n = 0; const send = A.chats.send; A.chats.send = (c, m) => { if (++n === 1) throw new Error("its disk is full"); return send(c, m); }; A.chats.all.get(b).shut = false;
  const s = await W.send(0, a, "a-0-1", "second");
  ok(/^Held: one you sent @a-0-1 before couldn't be given to it yet, and goes first/.test(s) && !A.chats.texts(b).length, "one host: the one before couldn't be given yet, so the next waits behind it", [s, A.chats.texts(b)]);
  await W.send(0, a, "a-0-1", "third"); A.chats.finish(b); A.chats.finish(b);
  ok(A.chats.texts(b).join() === "first,second,third", "…and they go in their order", A.chats.texts(b));
  A.M.setPaused(true); for (const x of ["fourth", "fifth"]) await W.send(0, a, "a-0-1", x);
  n = 0; A.M.setPaused(false); const kept = A.M.held().map((m) => m.text).join(); A.M.setPaused(false); A.chats.finish(b); A.chats.finish(b);
  ok(kept === "fourth,fifth" && A.chats.texts(b).slice(3).join() === "fourth,fifth", "…also where several are given at once and the first can't be", [kept, A.chats.texts(b)]);
  W.end();
}
// ================= how long it's good for
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0), [A, B] = W.hosts;
  W.slow = async (_a, _b, m) => { if (m === "peer.agents") W.t += 2500; };
  const s = await W.send(0, a, "a-1-0@big-server", "only now", 0.03);
  W.slow = async (_a, _b, m) => { if (m === "peer.message") W.t += 2500; };
  const s2 = await W.send(0, a, "a-1-0@big-server", "only now too", 0.03);
  ok(/^Not sent: the 0\.03 minutes/.test(s) && /^Not delivered: its deadline passed/.test(s2) && !B.chats.texts(b).length && !A.M.held().length, "its time counts from the call: over while the other host is asked who's there, or on its way", [s, s2, B.chats.texts(b)]);
  W.end();
}
// ================= a host that's taken out
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0), [A, B] = W.hosts, to = "a-1-0@big-server";
  await W.send(0, a, to, "hello"); B.chats.finish(b);
  A.M.setPaused(true);
  await W.send(0, a, to, "held as it was taken out");
  W.part(0, 1);
  const now1 = [A.M.held().length, A.chats.notices(a).length];
  await W.join(0, 1); A.M.setPaused(false); await sleep(20);
  ok(now1.join() === "0,1" && /wasn't delivered: that computer doesn't work with this one any more\. It began: "held as/.test(A.chats.notices(a)[0]) && B.chats.texts(b).join() === "hello", "what waits for it is thrown away as it's taken out, and that's said; let in again it doesn't get it", [now1, A.chats.notices(a), B.chats.texts(b)]);
  // (one whose answer hasn't come: it isn't said that it wasn't delivered)
  W.eat = (_a, _b, m) => m === "peer.message"; W.on = () => Promise.resolve(); W.t += 11_000;
  const s = await W.send(0, a, to, "did it come"); W.part(0, 1);
  ok(/^Held: /.test(s) && B.chats.texts(b).includes("did it come") && /may not have been delivered: that computer/.test(A.chats.notices(a)[1]), "…one that went, its answer lost: it's said that this isn't known", [s, A.chats.notices(a)]);
  W.end();
}
// ================= their order after a restart
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0), [A, B] = W.hosts, to = "a-1-0@big-server", file = join(A.dir, "agents.json");
  await W.send(0, a, to, "hello"); B.chats.finish(b); W.off(0, 1);
  const s1 = await W.send(0, a, to, "first");
  chmodSync(A.dir, 0o500); W.part(0, 1); await W.join(0, 1); await W.on(0, 1);
  const s2 = await W.send(0, a, to, "too early"); chmodSync(A.dir, 0o700);
  const s3 = await W.send(0, a, to, "second"), left = readFileSync(file); B.chats.finish(b);
  // (killed: on its disk is what was there as the second one had gone)
  W.halt(0); writeFileSync(file, left); await W.start(0); await W.on(0, 1); await sleep(5); B.chats.finish(b);
  ok(/^Held: /.test(s1) && /^Not sent: it couldn't be held/.test(s2) && /^Delivered/.test(s3) && B.chats.texts(b).join() === "hello,second" && !A.M.held().length, "one agent's messages to another keep their order after a restart", [s1, s2, s3, B.chats.texts(b)]);
  ok(A.chats.notices(a).length === 1 && /wasn't delivered: that computer doesn't work with this one any more\. It began: "first"/.test(A.chats.notices(a)[0]), "…and of the one that didn't go it's said once", A.chats.notices(a));
  W.end();
}
// (both hosts start again)
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0, ["t"], true), [A, B] = W.hosts, to = "a-1-0@big-server", send = (t) => W.send(0, a, to, t);
  const s = [await send("first")];
  A.M.setPaused(true); W.halt(0); W.halt(1); B.chats.all.get(b).busy = true; await W.start(1);
  let shut = false;
  W.slow = (_, __, method) => { if (method === "peer.became" && !shut) { shut = true; chmodSync(A.dir, 0o500); } };
  await W.start(0); chmodSync(A.dir, 0o700);
  s.push(await send("second"));
  const on = {}; W.slow = (_, __, method) => (method === "peer.message" || on[method] ? undefined : new Promise((r) => { on[method] = r; }));
  const retry = send("first"); await until(() => !!on["peer.became"]);
  W.t += 11_000; A.M.setPaused(false); const both = await until(() => !!on["peer.agents"]);
  on["peer.became"](); s.push(await retry); on["peer.agents"]?.();
  await until(() => B.chats.waiting(b).length === 2); for (let i = 0; i < 3; i++) B.chats.finish(b);
  ok(shut && both && /^Held: the person paused/.test(s[1]) && /already held/.test(s[2]) && B.chats.texts(b).join() === "first,second", "…also when both hosts start again", [shut, both, s, B.chats.texts(b)]);
  W.end();
}
// (one that was stopped there)
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0, ["t"], true), [A, B] = W.hosts, to = "a-1-0@big-server";
  await W.send(0, a, to, "first"); B.chats.stop(b);
  chmodSync(A.dir, 0o500); const s1 = await W.send(0, a, to, "first"); chmodSync(A.dir, 0o700);
  const s2 = await W.send(0, a, to, "first"), n = A.chats.notices(a);
  ok(/^Not sent: it couldn't be held/.test(s1) && /^Delivered/.test(s2) && B.chats.texts(b).join() === "first" && !A.M.held().length, "one that was stopped there doesn't wait any more: the answer to the same again says what became of it", [s1, s2, B.chats.texts(b)]);
  ok(n.length === 1 && /wasn't delivered: the person stopped @a-1-0/.test(n[0]), "…and that the first was stopped is said once", n);
  W.end();
}
// ================= whom an address means
{
  const W = world(["Studio", "Big server", "Big server-bbbb", "Studio"]); W.hosts[1].id = "b".repeat(26);
  const a = W.agent(0, 0), local = W.agent(0, 1), all = [1, 2, 3].map((i) => { const c = `${"abcdefgh"[i]}z`.repeat(8).replaceAll("z", "x"); W.hosts[i].chats.add(c); W.hosts[i].M.setAgent(c, { handle: "a-0-1", tags: ["t"] }); return c; }), [A] = W.hosts;
  const s = []; for (const to of ["a-0-1@big-server@studio", "a-0-1@@studio", "@@a-0-1", "a-0-1@", "a-0-1@studio@"]) s.push(await W.send(0, a, to, `x ${to}`));
  ok(s.every((x) => /^There's no (agent|computer)/.test(x)) && !A.chats.texts(local).length, "more or fewer parts than a handle and a host: nobody's, and nobody gets it", s);
  ok(await W.send(0, a, "a-0-1@studio", "here") === "Delivered to @a-0-1." && A.chats.texts(local).join() === "here", "with this host's own name: the one here");
  for (const i of [1, 2, 3]) await W.on(0, i);
  const list = (await A.M.reachableAway(a)).map((x) => x.to);
  for (const [i, to] of list.entries()) { W.t += 61_000; await W.send(0, a, to, `for number ${"abc"[i]}`); }
  ok(new Set(list).size === 3 && all.every((c, i) => W.hosts[i + 1].chats.texts(c).join() === `for number ${"abc"[i]}`), "two hosts whose names could be taken for each other, one by this host's name: what list_agents says is each one's alone", [list, all.map((c, i) => W.hosts[i + 1].chats.texts(c))]);
  const s2 = await W.send(0, a, "a-0-1@big-server-bbbb", "which one"), s3 = await W.send(0, a, `a-0-1@${W.hosts[1].id}`, "by its id");
  ok(/^Not sent: "big-server-bbbb" could be any of /.test(s2) && W.hosts[1].chats.texts(all[0]).length + W.hosts[1].chats.waiting(all[0]).length === 2 && /^Delivered/.test(s3), "…a name that could mean two is refused, with what each is called; a host's id always means it", [s2, s3]);
  W.end();
}
// ================= many tags, many agents
{
  const W = await two(["Studio", "Big server", "Third"]), [A, B, C] = W.hosts;
  for (let i = 0; i < 12; i++) { const c = `${"abcdefghijkl"[i]}y`.repeat(8); A.chats.add(c); A.M.setAgent(c, { handle: `own-${i}`, tags: Array.from({ length: 10 }, (_, k) => `other-${i}-${k}`) }); }
  const a = W.agent(0, 7, ["mine", "mine-only"]);
  const conv = (i) => `m${String(i).padStart(3, "0").replace(/\d/g, (d) => "abcdefghij"[d])}`.padEnd(16, "q"), h = (i) => `many-${String(i).padStart(3, "0")}`;
  for (let i = 0; i < 260; i++) { B.chats.add(conv(i)); B.M.setAgent(conv(i), { handle: h(i), tags: [i % 2 ? "mine" : "other-11-9", "theirs-only"] }); }
  const s = await W.send(0, a, "many-259@big-server", "to the last of them"), l = await A.M.reachableAway(a);
  ok(/^Delivered/.test(s) && B.chats.texts(conv(259)).length === 1 && l.length === 130, "more tags here than go in one call: an agent that shares the last of them is found", [s, l.length]);
  for (let i = 0; i < 260; i++) B.M.setAgent(conv(i), { tags: ["mine", "theirs-only"] });
  W.t += 11_000;
  const l2 = await A.M.reachableAway(a), s2 = await W.send(0, a, "many-255@big-server", "to one far down");
  ok(l2.length === 260 && new Set(l2.map((x) => x.to)).size === 260 && /^Delivered/.test(s2), "260 agents there that share a tag: all are listed, and any can be written to", [l2.length, s2]);
  await A.M.met(B.id); W.off(0, 1);
  ok(/^Held/.test(await W.send(0, a, "many-257@big-server", "while it's away")), "…also as that host is away");
  // (which tags there are is nobody else's to know)
  const words = /mine|other-|theirs/;
  ok(W.calls.length > 5 && !W.calls.some((c) => words.test(c.wire.replace(/"text":"[^"]*"/, ""))), "no tag goes to another host by its name", W.calls.find((c) => words.test(c.wire)));
  const m = W.messages(0).at(-1).params;
  ok(m.tags.length === 1 && JSON.stringify(A.M.sharing(B.id, { tags: m.tags }).agents) === JSON.stringify([{ handle: "a-0-7", tags: m.tags, is: A.M.sharing(B.id, { tags: m.tags }).agents[0]?.is }]) && /^[0-9a-f]{16}$/.test(m.is), "with a message goes only the tag that both have, and both make the same of it", m);
  ok(!B.M.sharing(C.id, { tags: m.tags }).agents.length && !A.M.sharing(C.id, { tags: m.tags }).agents.length, "…a third host nothing");
  W.end();
}
// ================= a tag that's taken away while one is held
{
  const W = await two(), a = W.agent(0, 0, ["t", "u"]), b = W.agent(1, 0, ["t"]), [A, B] = W.hosts, to = "a-1-0@big-server";
  await A.M.met(B.id); W.off(0, 1);
  await W.send(0, a, to, "held, then the tag went here");
  A.M.setAgent(a, { tags: ["u"] });
  await W.on(0, 1);
  const n = W.messages(0).length, said = A.chats.notices(a).length;
  A.M.setAgent(a, { tags: ["t", "u"] }); await A.M.met(B.id); W.off(0, 1);
  await W.send(0, a, to, "held, then the tag went there");
  B.M.setAgent(b, { tags: ["v"] });
  await W.on(0, 1);
  ok(n === 0 && said === 1 && !W.messages(0).length && !A.M.held().length && A.chats.notices(a).length === 2 && A.chats.notices(a).every((x) => /wasn't delivered: no agent @a-1-0 there shares a project or tag with @a-0-0 any more/.test(x)), "the shared tag is taken away, on the one or the other: what's held isn't sent there, and that's said", [n, said, W.messages(0).length, A.chats.notices(a)]);
  // (…and while the two are connected, long after it was last asked)
  B.M.setAgent(b, { tags: ["t"] }); await A.M.met(B.id); A.M.setPaused(true);
  await W.send(0, a, to, "held in a pause here"); B.M.setAgent(b, { tags: ["v"] }); W.t += 60_000; A.M.setPaused(false);
  await until(() => !A.M.held().length, 2000, 5);
  ok(!W.messages(0).length && A.chats.notices(a).length === 3, "…also in a pause, with the two connected all the time", [W.messages(0).length, A.chats.notices(a)]);
  W.end();
}
// ================= an answer that's lost
/** the answer to the next message gets lost, and the two aren't connected again by themselves */
const lose1 = (W, f) => { W.on = () => Promise.resolve(); W.eat = (_a, _b, m) => (m === "peer.message" ? ((W.eat = null), true) : false); return f(); };
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0), [A, B] = W.hosts, to = "a-1-0@big-server", on = W.on;
  const lose = (text) => lose1(W, () => W.send(0, a, to, text));
  const s = await lose("it has this one");
  B.M.setAgent(b, { tags: ["another"] }); W.on = on; await W.on(0, 1);
  ok(/^Held/.test(s) && B.chats.texts(b).join() === "it has this one" && !A.chats.notices(a).length && !A.M.held().length, "an answer got lost, and then the tag there went: it's known as delivered, and nothing else is said", [s, A.chats.notices(a), A.M.held()]);
  B.M.setAgent(b, { tags: ["t"] }); B.chats.finish(b); W.t += 11_000;
  const s2 = await lose("its conversation is removed"); B.M.keepHad(b, B.chats.all.get(b).had.keys()); B.chats.remove(b); B.M.forget(b); W.on = on; await W.on(0, 1);
  ok(/^Held/.test(s2) && !A.chats.notices(a).length && !A.M.held().length, "…or its conversation was removed after it had it", [s2, A.chats.notices(a)]);
  // (…and nothing can be written there as it's to be: it stays, as chats.ts has it, and so does what it had)
  const b3 = W.agent(1, 3), had3 = () => B.M.keepHad(b3, B.chats.all.get(b3).had.keys()); W.t += 11_000; const s3 = await lose1(W, () => W.send(0, a, "a-1-3@big-server", "removed with a full disk"));
  chmodSync(B.dir, 0o500); let no; try { had3(); } catch (e) { no = e.message; } chmodSync(B.dir, 0o700);
  had3(); B.chats.remove(b3); W.halt(1); await W.start(1); W.on = on; await W.on(0, 1);
  ok(/^it can't be removed now/.test(no) && /^Held/.test(s3) && !A.chats.notices(a).length && !A.M.held().length, "…or it was to be removed while nothing could be written there: it stays till that can be, and what it had is known after a restart too", [no, s3, A.chats.notices(a)]);
  W.t += 11_000; const c2 = W.agent(1, 2), s4 = await (W.eat = (_a, _b, m) => (m === "peer.message" ? ((W.eat = null), true) : false), W.on = () => Promise.resolve(), W.send(0, a, "a-1-2@big-server", "had in its time", 1));
  W.off(0, 1); W.t += 120_000; A.M.setPaused(false); await sleep(5);
  const then = A.chats.notices(a).length; W.on = on; await W.on(0, 1);
  ok(/^Held/.test(s4) && B.chats.texts(c2).length === 1 && !then && !A.chats.notices(a).length && !A.M.held().length, "…or its time passed before that host could be asked: nothing is said till it is", [s4, then, A.chats.notices(a)]);
  const c = W.agent(1, 1, ["t"], true), s5 = await (W.on = () => Promise.resolve(), W.eat = (_a, _b, m) => (m === "peer.message" ? ((W.eat = null), true) : false), W.send(0, a, "a-1-1@big-server", "good for a minute", 1));
  B.chats.stop(c); W.t += 120_000; W.on = on; await W.on(0, 1);
  ok(/^Held/.test(s5) && !B.chats.texts(c).length && A.chats.notices(a).length === 1 && /the person stopped/.test(A.chats.notices(a)[0]), "…or it was stopped before it had it: that's said, and it doesn't go again", [s5, A.chats.notices(a)]);
  W.end();
}
// ================= a host that never ends its list, or never gives it
{
  const W = await two(["Studio", "Big server", "Third"], { listMs: 300 }), a = W.agent(0, 0), [A, B, C] = W.hosts; W.agent(1, 0); W.agent(2, 0); await W.on(0, 2);
  const of = () => W.calls.filter((c) => c.method === "peer.agents" && c.to === 2).length, names = async () => (await A.M.reachableAway(a)).map((x) => x.to).sort().join();
  // (it ends here all the same, late, so that this row ends)
  let n = of(), k = 0; W.eat = (_, b, method, r) => { if (b === C && method === "peer.agents" && ++k < 500) { r.agents = [{ handle: `n-${String(k).padStart(5, "0")}`, tags: [] }]; r.more = true; } };
  W.t += 11_000; const l1 = await names(), n1 = of() - n; W.eat = null;
  ok(l1 === "a-1-0@big-server" && n1 === 10, "a host that never ends its list doesn't hold up the others: it's asked for as many pages as are kept of it", [l1, n1]);
  W.t += 11_000; await names(); W.t += 11_000; n = of();
  let go; const wait = new Promise((r) => { go = r; }); W.slow = (_, b, method) => (b === C && method === "peer.agents" ? wait : undefined);
  const late = "too late", soon = () => Promise.race([names(), sleep(5000).then(() => late)]), l2 = [await soon(), await soon()], n2 = of() - n;
  ok(l2.every((l) => l === "a-1-0@big-server,a-2-0@third") && n2 === 1, "…nor does one that doesn't answer: who's there is as it last said, and it's asked once, not again each time", [l2, n2]);
  W.agent(2, 1); go(); await sleep(20);
  // (asked again, it doesn't answer: this is what it said late)
  let end; const again = new Promise((r) => { end = r; }); W.slow = (_, b, method) => (b === C && method === "peer.agents" ? again : undefined);
  const l3 = await names(); end(); W.slow = null;
  ok(l3 === "a-1-0@big-server,a-2-0@third,a-2-1@third" && of() - n === 2, "…and what it says later is kept", l3);
  W.end();
}
// ================= a host goes back to an older version for a while, which knows no messages to other hosts
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0), [A, B] = W.hosts, to = "a-1-0@big-server", at = join(A.dir, "agents.json");
  await A.M.met(B.id); W.off(0, 1); for (const t of ["one", "two"]) await W.send(0, a, to, t);
  W.halt(0);
  // (that one throws away what's held for a conversation it doesn't know, and writes the rest as it was)
  const f = JSON.parse(readFileSync(at, "utf8")); f.data.held = f.data.held.filter((m) => f.data.agents[m.toConversation]); writeFileSync(at, JSON.stringify(f));
  await W.start(0); const n = A.M.held().length; await W.on(0, 1); await sleep(5); B.chats.finish(b);
  ok(n === 2 && B.chats.texts(b).join() === "one,two" && !A.M.held().length, "a host that goes back to an older version, and forward again: what was held for another host goes then, in its order", [n, B.chats.texts(b)]);
  W.end();
}
// ================= a host that's started again: what the one before still has under way writes nothing over it
{
  const W = await two(), a = W.agent(0, 0), [A] = W.hosts, old = A.M, to = "a-1-0@big-server"; W.agent(1, 0);
  W.halt(0); await W.start(0); await A.M.met(W.hosts[1].id); W.off(0, 1);
  const s = await W.send(0, a, to, "held by the new one");
  try { old.setPaused(true); } catch {}
  const f = JSON.parse(readFileSync(join(A.dir, "agents.json"), "utf8")).data;
  ok(/^Held/.test(s) && f.heldAway.length === 1 && !f.paused, "one that was stopped writes nothing over what the next one has kept", [s, f.heldAway.length, f.paused]);
  W.end();
}
// A retry asks about a message whose turn was dropped. Its answer comes after the reconnect sent it again.
{
  let wait;
  const W = await two(undefined, { wait: () => wait?.() }), a = W.agent(0, 0), b = W.agent(1, 0, ["t"], true), [A, B] = W.hosts;
  const send = () => W.send(0, a, "a-1-0@big-server", "send it once");
  await send(); B.chats.restart();
  let release;
  W.eat = (_, __, method) => {
    if (method === "peer.became" && !release) wait = () => new Promise((r) => { release = r; wait = null; });
    if (method === "peer.message") chmodSync(A.dir, 0o500);
  };
  const retry = send();
  await until(() => !!release);
  await W.on(0, 1);
  chmodSync(A.dir, 0o700);
  release(); await retry; W.part(0, 1);
  ok(B.chats.texts(b).join() === "send it once" && !held(A) && A.chats.notices(a).length === 1 && /may not have been delivered/.test(A.chats.notices(a)[0]), "a late answer from before the resend can't say it wasn't delivered on unlink", [B.chats.texts(b), A.chats.notices(a)]);
  W.end();
}
// A second send asks about the first while it's on the way. The hosts part as soon as it arrives.
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0), [A, B] = W.hosts;
  const send = () => W.send(0, a, "a-1-0@big-server", "on the way");
  let release;
  W.slow = (_, __, method) => method === "peer.message" && new Promise((r) => { release = r; });
  W.eat = (_, __, method) => { if (method === "peer.message") W.part(0, 1); };
  const first = send();
  await until(() => !!release);
  const retry = await send();
  release(); const result = await first;
  ok(/already held/.test(retry) && /isn't known whether/.test(result) && B.chats.texts(b).join() === "on the way" && !held(A), "a retry while the first is on its way can't say it wasn't delivered on unlink", [retry, result, B.chats.texts(b)]);
  W.end();
}
// A shorter file (the queue) can still be written while the delivery history can't.
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0), [A, B] = W.hosts, to = "a-1-0@big-server", rates = join(A.dir, "rates.json");
  for (const text of ["one", "two", "three"]) { await W.send(0, a, to, text); B.chats.finish(b); W.t += 1000; }
  W.eat = (_, __, method) => { if (method === "peer.message") { renameSync(rates, rates + ".old"); mkdirSync(rates); } };
  const sent = await W.send(0, a, to, "four"); B.chats.finish(b);
  W.eat = null; W.halt(0); rmdirSync(rates); renameSync(rates + ".old", rates);
  W.t += 1000; await W.start(0);
  const retry = await W.send(0, a, to, "four");
  ok(/^Delivered/.test(sent) && /already/.test(retry) && B.chats.texts(b).join() === "one,two,three,four" && !held(A) && !A.chats.notices(a).length, "only the history write failed: a retry after a restart knows it was delivered, and sends nothing", [sent, retry, B.chats.texts(b)]);
  W.end();
}
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0), [A, B] = W.hosts, rates = join(A.dir, "rates.json");
  const send = async (text) => { await W.send(0, a, "a-1-0@big-server", text); B.chats.finish(b); };
  const saved = (file) => JSON.parse(readFileSync(join(A.dir, file), "utf8")).data;
  mkdirSync(rates);
  await send("first"); W.t += 20_000; await send("second");
  const left = Object.values(saved("agents.json").sentAway ?? {}).map((x) => x.id);
  ok(left.join() === W.messages(0)[1].params.id, "while the history can't be written only unexpired receipts stay with the queue", left);
  rmdirSync(rates); await send("third");
  const ids = Object.values(saved("rates.json").sends).map((x) => x.id);
  ok(!saved("agents.json").sentAway && ids.length === 2 && left.every((id) => ids.includes(id)), "once the history is written it has both recent deliveries and the queue has no receipts", ids);
  W.end();
}
// ================= given: held, or known as sent, at any moment
{
  const W = await two(), a = W.agent(0, 0), [A] = W.hosts, to = "a-1-0@big-server", read = (f) => { try { return readFileSync(join(A.dir, f), "utf8"); } catch { return "{}"; } }; W.agent(1, 0);
  let t = W.t, sent = false; const at = []; Object.defineProperty(W, "t", { get: () => { if (sent) at.push([/"text":"once"/.test(read("agents.json")), /"state":"delivered"/.test(read("rates.json"))].join()); return t; }, set: (x) => { t = x; } });
  W.eat = (_a, _b, m) => { sent ||= m === "peer.message"; }; const s = await W.send(0, a, to, "once"); W.t += 1000; await W.send(0, a, to, "another");
  ok(/^Delivered/.test(s) && at.includes("true,false") && at.includes("false,true") && !at.includes("false,false"), "a message that was given is held here or known as sent, whenever this host is killed: a retry after that is no second one", at);
  W.end();
}
// ================= the tags change just after they were asked for
{
  const W = await two(), a = W.agent(0, 0, ["t", "u"]), b = W.agent(1, 0, ["t"]), [A, B] = W.hosts, to = "a-1-0@big-server";
  const s = [await W.send(0, a, to, "by the one")]; B.chats.finish(b); B.M.setAgent(b, { tags: ["u"] }); W.t += 1000; s.push(await W.send(0, a, to, "by the other")); B.chats.finish(b);
  ok(s.every((x) => /^Delivered/.test(x)) && B.chats.texts(b).join() === "by the one,by the other", "another tag is the shared one since a second: it's delivered by that", s);
  A.M.setPaused(true); s.push(await W.send(0, a, to, "held")); B.M.setAgent(b, { tags: ["t"] }); A.M.setPaused(false); await sleep(20); B.chats.finish(b);
  ok(/^Held/.test(s[2]) && B.chats.texts(b).at(-1) === "held" && !A.chats.notices(a).length, "…also one that was held meanwhile", [s[2], A.chats.notices(a)]);
  B.M.setAgent(b, { tags: ["x"] }); W.t += 1000; s.push(await W.send(0, a, to, "with none")); B.M.setAgent(b, { tags: ["t"] }); W.t += 1000; s.push(await W.send(0, a, to, "with one again"));
  ok(/^(Not delivered|There).* no agent [^]*shares a project or tag/.test(s[3]) && /^Delivered/.test(s[4]), "…with none it's refused, and a second after there's one again it's delivered", s.slice(3));
  W.end();
}
for (const offline of [false, true]) {
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0), [A, B] = W.hosts;
  await W.on(0, 1); W.off(0, 1);
  const r = await W.send(0, a, "a-1-0@big-server", "discard this");
  chmodSync(A.dir, 0o500); W.part(0, 1); chmodSync(A.dir, 0o700);
  await W.join(0, 1); if (!offline) {
    await W.on(0, 1);
    ok(!held(A) && A.chats.notices(a).length === 1, "the reconnect alone recorded the discard and said it before shutdown", [held(A), A.chats.notices(a)]);
  }
  W.halt(0); await W.start(0); if (offline) await W.on(0, 1);
  ok(/^Held/.test(r) && !held(A) && !B.chats.texts(b).length && A.chats.notices(a).length === 1 && /wasn't delivered: that computer doesn't work with this one any more/.test(A.chats.notices(a)[0]), `relinked after a failed write, then the sender restarted ${offline ? "offline" : "online"} before its next retry: discarded once and said once`, [r, B.chats.texts(b), A.chats.notices(a)]);
  W.end();
}
// ================= killed, or its disk full, as something is over
{
  const W = await two(), a = W.agent(0, 0), b = W.agent(1, 0), [A] = W.hosts, to = "a-1-0@big-server", said = () => A.chats.notices(a).length;
  await A.M.met(W.hosts[1].id);
  for (const when of ["before", "after"]) {
    const n = said();
    W.off(0, 1); await W.send(0, a, to, `killed ${when} it's said`, 1); W.t += 120_000;
    W.dies = (h, at) => h === A && at === when && (h.M.stop(), true);
    A.M.setPaused(false); await sleep(5); W.dies = null;
    const then = said() - n; W.halt(0); await W.start(0); await W.on(0, 1);
    ok(then === (when === "after" ? 1 : 0) && said() === n + 1 && /wasn't delivered: its deadline passed\./.test(A.chats.notices(a).at(-1)) && !A.M.held().length, `one that's over, and this host is killed just ${when} the person is told: they're told, once`, [then, A.chats.notices(a).slice(n)]);
    W.halt(0); await W.start(0); if (said() !== n + 1) ok(false, "…and not again at the next start", A.chats.notices(a).slice(n));
  }
  const n = said(), x = A.chats.all.get(a);
  W.off(0, 1); await W.send(0, a, to, "its disk is full", 1); W.t += 120_000; x.full = true; A.M.setPaused(false); await sleep(5);
  const listed = A.M.held().length, then = said() - n, s = await W.send(0, a, to, "its disk is full"); x.full = false; A.M.setPaused(false); await sleep(5);
  ok(!then && !listed && /^Held: /.test(s) && said() === n + 1, "the disk is full as they're to be told: they are, once there's room; and the same text meanwhile is a new message", [then, listed, s, A.chats.notices(a).slice(n)]);
  // (what waits for a host that's taken out while nothing can be written)
  await W.on(0, 1); W.t += 61_000; A.M.setPaused(true); await W.send(0, a, to, "taken out with a full disk"); const m = B0(W);
  chmodSync(A.dir, 0o500); W.part(0, 1); const kept = A.M.held().length; chmodSync(A.dir, 0o700); A.M.setPaused(false); await sleep(5);
  const gone = A.M.held().length; await W.join(0, 1); await sleep(5);
  ok(kept >= 1 && !gone && B0(W) === m && A.chats.notices(a).filter((t) => /that computer doesn't work with this one any more\. It began: "taken out/.test(t)).length === 1, "a host is taken out while nothing can be written here: what waits for it is over as soon as that can be, and said", [kept, gone, A.chats.notices(a).slice(n)]);
  W.t += 61_000; A.M.setPaused(true); await W.send(0, a, to, "taken out and let in again"); A.M.setPaused(true); const m2 = B0(W), n2 = said();
  chmodSync(A.dir, 0o500); W.part(0, 1); chmodSync(A.dir, 0o700); await W.join(0, 1); A.M.setPaused(false); await sleep(5); await W.on(0, 1);
  ok(B0(W) === m2 && !A.M.held().length && A.chats.notices(a).slice(n2).filter((t) => /that computer doesn't work with this one any more\. It began: "taken out and/.test(t)).length === 1, "…and let in again before it could be: over all the same, and said", [B0(W) - m2, A.M.held().length, A.chats.notices(a).slice(n2)]);
  W.end();
}
// ================= its turn has begun, and the host is killed before its agent is given it
{
  let lazy = true; const W = await two(["Studio", "Big server"], { lazy: () => lazy }), a = W.agent(0, 0), b = W.agent(1, 0), [A, B] = W.hosts, to = "a-1-0@big-server";
  await W.send(0, a, to, "to begin with"); B.chats.finish(b); const n = held(A);
  ok(n === 1 && await until(() => !held(A), 4000, 50), "a message whose turn has just begun: that its agent has it is asked soon after", [n, held(A)]);
  B.chats.all.get(b).log.length = 0;
  const s = await W.send(0, a, to, "first"), nothing = B.chats.texts(b).length;
  W.halt(1); lazy = false; await W.start(1); await W.send(0, a, to, "second"); for (let i = 0; i < 3; i++) B.chats.finish(b);
  ok(s === "Delivered to @a-1-0@big-server." && !nothing && B.chats.texts(b).join() === "first,second", "a host killed as the message's turn began: its agent gets it all the same, once, and before the next", [s, B.chats.texts(b)]);
  await A.M.met(B.id); ok(!held(A) && !A.chats.notices(a).length, "…and nothing is left waiting, or said", A.chats.notices(a));
  W.end();
}
// ================= limits
{
  const W = await two(), [A, B] = W.hosts, b = W.agent(1, 0), tags = (await (async () => { const a = W.agent(0, 0); await W.send(0, a, "a-1-0@big-server", "to see a tag"); return W.messages(0)[0].params.tags; })()), n0 = 1;
  const bring = (id, from, text) => B.M.receive(A.id, { id, from, tags, to: "a-1-0", text }), got = [];
  for (let i = 0; i < HOST_MINUTE - n0; i++) got.push(bring(`s${i}`, `again-${Math.floor(i / 10)}`, "the same"));
  W.halt(1); await W.start(1); const over = bring("n1", "who", "one more"), after = bring("n2", "who", "one more");
  ok(got.filter((r) => r.no === "repeat").length > 40 && got.at(-1).no === "repeat" && over.later === "many" && after.later === "many", "refused repeats count against that host's minute, also after this one started again", [over, after]);
  for (let i = 0; i < 20; i++) bring(`m${i}`, `more-${i}`, `more ${"abcdefghijklmnopqrst"[i]}`);
  const said = () => B.chats.notices(b).filter((x) => /Messages from the agents on studio have had to wait there for ten minutes now: more than 300 messages in a minute/.test(x)), full = (k) => { W.t += 61_000; for (let i = 0; i < HOST_MINUTE + 5; i++) bring(`k${k}-${i}`, `else-${k}-${i}`, `else ${i}`); };
  for (let k = 0; k < 9; k++) full(k);
  const early = said().length; full(9); full(10);
  ok(!early && said().length === 1, "a host's limit that holds messages up: the person is told once it has for ten minutes, not for each", [early, B.chats.notices(b)]);
  W.end();
}
// ================= more than a minute's to an agent on another host
{
  const W = await two(undefined, { inMinute: { toOne: 40, inAll: 120 } }), [A, B] = W.hosts, a = W.agent(0, 0), b = W.agent(1, 0), to = "a-1-0@big-server", L = "abcdefghijklmnopqrstuvwxyz", w = (i) => `word ${L[i % 26]}${L[Math.floor(i / 26)]}`, l = [];
  const had = () => [...B.chats.texts(b), ...B.chats.all.get(b).queue.map((m) => m.text)];
  for (let i = 0; i < 45; i++) l.push(await W.send(0, a, to, w(i)));
  ok(l.slice(0, 40).every((x) => /^Delivered/.test(x)) && l.slice(40).every((x) => /^Held: more than 40 messages to @a-1-0@big-server in a minute, so it waits its turn and goes out by itself in about 60 seconds\. Don't send it again\./.test(x)) && B0(W) === 40, "to an agent on another host too: the 41st waits here, and its sender is told how long", [l.slice(38), B0(W)]);
  W.halt(0); W.t += 60_000; await W.start(0); for (let i = 0; i < 60; i++) B.chats.finish(b);
  await until(() => had().length === 45);
  ok(had().join() === Array.from({ length: 45 }, (_, i) => w(i)).join(), "\u2026over a restart they go in their order, once each", had().slice(38));
  W.end();
}
// ================= round three agents on two computers: it waits once, where it's sent, and comes once
{
  const W = await two(), [A, B] = W.hosts, a = W.agent(0, 0), b = W.agent(1, 0), c = W.agent(1, 1), said = [];
  await W.hosts[0].M.met(B.id); await W.hosts[1].M.met(A.id);
  for (let i = 1; i <= 20; i++) for (const [h, from, to] of [[0, a, "a-1-0@big-server"], [1, b, "a-1-1"], [1, c, "a-0-0@studio"]]) { W.t += 2000; said.push(await W.send(h, from, to, `over to you from ${h}${from.slice(0, 2)}, ${i}`)); }
  const last = "over to you from 0aa, 21"; W.t += 2000; const w = await W.send(0, a, "a-1-0@big-server", last), got = () => [...B.chats.texts(b), ...B.chats.all.get(b).queue.map((m) => m.text)].filter((x) => x === last).length;
  ok(said.every((x) => /^Delivered/.test(x)) && /^Held: the same words have gone round between 3 agents/.test(w) && !got(), "round three agents on two computers: 20 rounds go, the next one waits where it's sent", [said.find((x) => !/^Delivered/.test(x)), w]);
  W.t += 601_000; await W.start(0); W.hosts[0].M.setPaused(false); await until(() => got() === 1); W.t += 1000; for (const h of W.hosts) h.M.setPaused(false); await new Promise((r) => setTimeout(r, 50));
  ok(got() === 1 && !A.M.held().length && !B.M.held().length, "\u2026ten minutes later it comes, once, and doesn't wait there again", [got(), A.M.held().length, B.M.held().length]);
  W.end();
}
// ================= the day's limit, which the person sets
{
  const W = await two(), [A, B] = W.hosts, a = W.agent(0, 0), b = W.agent(1, 0), to = "a-1-0@big-server", day = () => (B.limits ?? []).map((l) => l.key.replace(/:.*/, ""));
  await W.send(0, a, to, "to see a tag"); const tags = W.messages(0)[0].params.tags, bring = (i) => { W.t += 1100; return B.M.receive(A.id, { id: `d${i}`, from: `by-${i % 20}`, tags, to: "a-1-0", text: `number ${"abcdefghij"[i % 10]}${"abcdefghij"[Math.floor(i / 10) % 10]}${"abcdefghij"[Math.floor(i / 100)]}` }); };
  ok(B.M.hostDay() === null && B.M.setHostDay(5000).ok && B.M.setHostDay(null).ok && B.M.hostDay() === null && [0, 99, 1.5, "5000", 2e6, undefined].every((n) => !B.M.setHostDay(n).ok) && B.M.setHostDay(100).ok && B.M.hostDay() === 100, "any number from each other host, or what the person says: a number within reason, and none again");
  let r; for (let i = 0; i < 78; i++) r = bring(i);
  const none = day().length; bring(78); const near = day(); for (let i = 79; i < 99; i++) r = bring(i);
  ok(none === 0 && near.join() === "near100" && r.state && B.limits[0].tags.join() === "t" && B.limits[0].chat === b && /on studio have sent big-server 80 of the 100 messages.*on the page of big-server, under Details\.$/.test(B.limits[0].text), "at four fifths of it that's said, once", B.limits);
  const first = W.t, over = bring(99), more = bring(100);
  ok(over.later === "many" && over.day === true && more.later === "many" && day().join() === "near100,day100" && /^Messages from the agents on studio wait there now: big-server has taken 100 from it .*They aren't lost, and go on by themselves from 20\d\d-\d\d-\d\d \d\d:\d\d UTC/.test(B.limits[1].text) && B.M.taken()[0].sent === 100, "full: later ones wait at the other host, and it's said, with the time", [over, B.limits]);
  const said = await W.send(0, a, to, "one of an agent's");
  ok(/as many as they may/.test(said) && held(A) === 1 && A.limits?.length === 1 && A.limits[0].tags.join() === "t" && /^Messages from the agents on studio to big-server wait on studio now: .*on the page of big-server, under Details\.$/.test(A.limits[0].text), "…at the other host too, where they wait", [said, A.limits]);
  const at = new Date(/from (20\S+ \S+) UTC/.exec(B.limits[1].text)[1].replace(" ", "T") + "Z").getTime(); W.halt(1); await W.start(1);
  ok(B.M.hostDay() === 100 && bring(101).later === "many" && day().length === 2, "started again: the same, and not said again", day());
  ok(B.M.setHostDay(5000).ok, "the person has it take more"); await A.M.met(B.id);
  ok(held(A) === 0 && B.chats.texts(b).concat(B.chats.waiting(b)).some((t) => /one of an agent's/.test(t)) && bring(102).state, "…and what waited comes", held(A));
  B.M.setHostDay(100); W.t = at - 60_000; const still = bring(103).later; W.t = at + 120_000; ok(still === "many" && !!bring(104).state, "at that time there's room by itself", still);
  // (as the person sets none: any number, and one line at ten thousand. The count of those before is put in its file)
  B.M.setHostDay(null); W.t += 86_400_000; W.halt(1);
  { const f = join(B.dir, "rates.json"), d = JSON.parse(readFileSync(f, "utf8")); d.data.sentAt[`@${A.id}`] = Array.from({ length: 9998 }, (_, i) => W.t - 80_000_000 + i * 7000); writeFileSync(f, JSON.stringify(d)); }
  await W.start(1); const quiet = () => B.chats.notices(b).filter((x) => /^10,000 messages from the agents on studio in a day\. To hold/.test(x)).length, one = (id) => { W.t += 1100; return !!B.M.receive(A.id, { id, from: `by-${id}`, tags, to: "a-1-0", text: `the word ${id}` }).state; };
  const l1 = [one("qa"), quiet(), one("qb"), quiet(), one("qc"), one("qd"), quiet()], kept = JSON.parse(readFileSync(join(B.dir, "rates.json"), "utf8")).data.sentAt[`@${A.id}`].length;
  ok(l1.join() === "true,0,true,1,true,true,1" && day().length === 2 && kept === 10_000 && B.M.taken()[0].sent === 10_000, "no number set, ten thousand in a day: one short line for the person, nobody is stopped or woken, and no more than that is kept of the count", [l1, day(), kept]);
  // (a minute's limit: since when is said)
  const none1 = B.M.taken()[0].slow; for (let i = 0; i < 320; i++) B.M.receive(A.id, { id: `z${i}`, from: `z-${i}`, tags, to: "a-1-0", text: "hello" });
  const since = B.M.taken()[0].slow, then = W.t; W.t += 200_000;
  ok(none1 === undefined && since === then && B.M.taken()[0].slow === undefined, "more than 300 in a minute: since when they come slower is told, till they don't", [none1, since, then]);
  W.end();
}
// ================= at random: each message comes once, or it's said that it didn't; and in order
{
  let x = Number(process.env.SEED ?? 1) >>> 0 || 1; const steps = Number(process.env.STEPS ?? 800);
  const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 2 ** 32; }, pick = (l) => l[Math.floor(rnd() * l.length)];
  const N = 3, K = 2, W = world(["One", "Two", "Three"], { retryMs: 15, lazy: () => rnd() < 0.4, wait: () => (rnd() < 0.7 ? Promise.resolve() : sleep(rnd() * 3)) }), agents = [];
  for (let i = 0; i < N; i++) for (let k = 0; k < K; k++) agents.push({ i, k, c: W.agent(i, k) });
  await Promise.all([W.on(0, 1), W.on(0, 2), W.on(1, 2)]);
  const word = (n) => [...String(n)].map((d) => "abcdefghij"[d]).join(""), sent = [], last = new Map(), count = {}; let n = 0;
  W.eat = () => rnd() < 0.02;
  // (killed as the person is told something, before or after it's written)
  let kills = 0; W.dies = (h) => { if (h.dying) return true; if (rnd() > 0.05 || !h.up || W.hosts.filter((x) => x.up).length < N) return false; kills++; h.dying = true; h.M.stop(); queueMicrotask(() => { if (h.up) W.halt(h.i); later(rnd() * 20, () => W.start(h.i)); }); return true; };
  const hosts = [0, 1, 2], pair = () => pick([[0, 1], [0, 2], [1, 2]]), waits = [];
  const later = (ms, f) => waits.push(sleep(ms).then(f));
  // (how many come hangs on what else happens to them, at the moments the machine gives it: it goes on till enough did)
  const enough = steps / 20, came = () => agents.reduce((n, a) => n + W.hosts[a.i].chats.texts(a.c).length, 0); let s = 0;
  for (; s < steps || (came() <= enough && s < 5 * steps); s++) {
    const r = rnd(); W.t += rnd() * 4000;
    if (r < 0.45) {
      const a = pick(agents), b = pick(agents.filter((y) => y.i !== a.i)), key = `${a.i}${a.k}>${b.i}${b.k}`;
      if (!W.hosts[a.i].up) continue;
      const again = rnd() < 0.15 ? last.get(key) : undefined, text = again ?? `${key.replace(/\d/g, (d) => "abcdefghij"[d])} ${word(++n)}`;
      last.set(key, text);
      const m = { key, text, a, b, n: sent.length, says: undefined }; sent.push(m);
      waits.push(W.send(a.i, a.c, `a-${b.i}-${b.k}@${W.hosts[b.i].place}`, text, rnd() < 0.15 ? rnd() * 2 : undefined).then((says) => { m.says = says; }));
    } else if (r < 0.75) { const a = pick(agents); if (W.hosts[a.i].up) W.hosts[a.i].chats.finish(a.c); }
    else if (r < 0.77) { const a = pick(agents); if (W.hosts[a.i].up) W.hosts[a.i].chats.stop(a.c); }
    else if (r < 0.81) { const i = pick(hosts); if (W.hosts[i].up) W.hosts[i].M.setPaused(true); later(rnd() * 15, () => W.hosts[i].up && W.hosts[i].M.setPaused(false)); }
    else if (r < 0.85) { const [i, j] = pair(); W.off(i, j); later(rnd() * 20, () => W.on(i, j)); }
    else if (r < 0.865) { const i = pick(hosts); if (W.hosts[i].up && W.hosts.filter((h) => h.up).length === N) { W.halt(i); later(rnd() * 20, () => W.start(i)); } }
    else if (r < 0.87) { const [i, j] = pair(); W.part(i, j); later(rnd() * 20, () => W.join(i, j)); }
    else if (r < 0.88) { const a = pick(agents), M = () => W.hosts[a.i].up && W.hosts[a.i].M; if (M()) { M().setAgent(a.c, { tags: ["u"] }); later(rnd() * 10, () => M() && M().setAgent(a.c, { tags: ["t"] })); } }
    // (a disk that's full for a while: a host's, or only a conversation's)
    else if (r < 0.89) { const h = W.hosts[pick(hosts)]; chmodSync(h.dir, 0o500); later(rnd() * 10, () => chmodSync(h.dir, 0o700)); }
    else if (r < 0.9) { const a = pick(agents), x = W.hosts[a.i].chats.all.get(a.c); x.full = true; later(rnd() * 10, () => { x.full = false; }); }
    else if (r < 0.96) await sleep(rnd() * 2); else await Promise.resolve();
    if (s % 50 === 0) await sleep(1);
  }
  for (let i; (i = waits.length); ) { await Promise.race([Promise.all(waits.slice()), sleep(10_000)]); if (i === waits.length) break; }
  W.eat = W.dies = null;
  for (const h of W.hosts) { h.M.setPaused(false); for (const a of agents) if (a.i === h.i) h.M.setAgent(a.c, { tags: ["t"] }); }
  const left = () => W.hosts.reduce((s, h) => s + held(h), 0);
  if (process.env.WHY) console.log("ran", Math.round(performance.now()));
  await until(() => { W.t += 1000; for (const a of agents) W.hosts[a.i].chats.finish(a.c); return !left(); }, 20_000, 5);
  // (each text: how many were meant, how many came, of how many it was said that they didn't, or that it isn't known)
  const by = new Map(), get = (t) => by.get(t) ?? (by.set(t, { made: 0, maybe: 0, came: 0, not: 0, unsure: 0, says: [] }), by.get(t));
  for (const m of sent) { const g = get(m.text), s = m.says; g.says.push(s); if (s === undefined) g.maybe++; else if (/^(Not sent|There's no|This same message|Delivered to \S+ \d+ s ago)/.test(s)) { count.refused = (count.refused ?? 0) + 1; } else { g.made++; if (/^Not delivered/.test(s)) g.not++; if (/^It isn't known/.test(s)) g.unsure++; } }
  for (const a of agents) for (const t of W.hosts[a.i].chats.texts(a.c)) get(t).came++;
  for (const a of agents) for (const t of W.hosts[a.i].chats.notices(a.c)) { const w = /It began: (".*")$/.exec(t); if (w) get(JSON.parse(w[1]))[/may not have been/.test(t) ? "unsure" : "not"]++; }
  const wrong = [...by].filter(([, g]) => { const said = g.came + g.not; return !(said <= g.made + g.maybe && said + g.unsure >= g.made && g.came <= g.made + g.maybe); });
  const order = [], times = new Map(); for (const m of sent) times.set(m.text, (times.get(m.text) ?? 0) + 1);
  for (const b of agents) { const seen = new Map(); for (const t of W.hosts[b.i].chats.texts(b.c)) if (times.get(t) === 1) { const m = sent.find((y) => y.text === t); if ((seen.get(m.key) ?? -1) > m.n) order.push([m.key, t]); seen.set(m.key, m.n); } }
  const sum = (k) => [...by.values()].reduce((s, g) => s + g[k], 0), all = `${sum("made")} messages in ${s} steps, seed ${process.env.SEED ?? 1}: ${sum("came")} came, ${sum("not")} said not to have, ${sum("unsure")} not known, killed ${kills} times as it was said`;
  if (process.env.WHY) { const c = {}; for (const [, g] of by) for (const s of g.says) { const w = String(s).replace(/@\S+|\d+|"[^"]*"/g, "_").slice(0, 90); c[w] = (c[w] ?? 0) + 1; } for (const a of agents) for (const t of W.hosts[a.i].chats.notices(a.c)) { const w = "notice " + t.replace(/@\S+|\d+|"[^"]*"/g, "_").slice(0, 160); c[w] = (c[w] ?? 0) + 1; } console.log(c, Math.round(performance.now())); }
  ok(!left(), `at random: nothing is left waiting (${all})`, W.hosts.map((h) => h.M.held().length));
  ok(!wrong.length, "…each came once, or it was said that it didn't: never both, neither or twice", [wrong.length, wrong.slice(0, 3)]);
  ok(sum("came") > enough, "…and enough came for that to say something", [sum("came"), enough]);
  ok(!order.length, "…and those from one agent to another came in their order", order.slice(0, 5));
  W.end();
}
// ---- another host's agent by its name, for an agent here that is the first with that tag
{
  const W = await two(), [A] = W.hosts, a = W.agent(0, 0, []), b = W.agent(1, 0, ["pj"]), it = (tag = "pj") => A.M.awayNamed(W.hosts[1].id, "a-1-0", tag);
  await W.on(0, 1); let go; W.slow = (x, y, m) => (m === "peer.agents" ? new Promise((r) => { go = r; }) : undefined);
  A.M.setAgent(a, { tags: ["pj"] }); const before = it(); await until(() => go); go?.(); W.slow = null;
  ok(before === undefined && await until(() => it() === "a-1-0@big-server"), "the first here with a tag: until the other host answered it isn't said that nobody there has that name, and it's asked at once", [before, it()]);
  A.M.setAgent(a, { tags: ["pj", "other"] });
  ok(await until(() => it("other") === null) && it() === "a-1-0@big-server", "\u2026and that nobody has it, once it said so", [it("other"), it(), b]);
  W.end();
}
done();
