// ci: web-runner order=374 runner=bun
// A chat's turns counted from its host's log (turn-lines.ts), beside the page's own thread and Turns view made from the
// same log (../hostlink/host-chats.ts, reader-model.ts): the same items, stamps, times, high ones and unread ones, over
// many made-up logs with messages that wait, steers, retries, wakes, ones taken back, dropped or answered late, turns cut
// off, prompts open and answered, priorities; whatever is read, opened or marked; also put away midway and gone on from.
// And what's read, as ranges of the log's numbers: made from the marks a browser kept, the same ones are unread; whatever
// is read at some point of a log, only what came after it is unread later; two devices' ranges, in any order, are one.
//   bun web/workspace/agent-chat/test-turn-lines.mjs        SEED=<n>: that log alone
import { foldEvents } from "../hostlink/host-chats.ts";
import * as M from "./reader-model.ts";
import { addRanges, countTurns, fromMarks, inRanges, lineUnread, TurnLines, wasUnread } from "./turn-lines.ts";
// (as the Turns view counts: not read, and with something to read)
const isUnread = (it, st) => M.isMarkedUnread(it, st) || (!M.isRead(it, st) && (M.needsYou(it) || !["running", "away", "waiting"].includes(M.itemState(it))));
const countItems = (items, st) => { const un = items.filter((it) => isUnread(it, st)); return { turns: items.length, unread: un.length, high: un.filter((it) => M.itemPriority(it) === "high").length }; };

const results = [], js = JSON.stringify;
const check = (ok, what, detail) => { results.push(!!ok); if (!ok) console.log("FAIL", what, js(detail)?.slice(0, 1500)); };
const rng = (s) => () => ((s = (s * 48271) % 2147483647) / 2147483647);

// (what the page here has no line for: left out of the logs. The lines know it already.)
const page = (events) => foldEvents("c", "A chat", "claude", structuredClone(events), true).entries, msg = (seq, more) => ({ seq, t: 1e12 + seq, method: "chat.message", params: { id: "a", text: "words", ...more } });
const KNOWS = { maybe: page([msg(1, { author: "person" }), { seq: 2, t: 1e12 + 2, method: "chat.receipt", params: { id: "a", state: "queued" } }, { seq: 3, t: 1e12 + 3, method: "chat.receipt", params: { id: "a", state: "possibly_delivered" } }])[0].mode === "sent", agents: page([msg(1, { author: "agent", from: "tides" })]).length === 1 };

function log(seed, n) {
  const r = rng(seed + 1), pick = (l) => l[Math.floor(r() * l.length)], out = [], ids = [], turns = [];
  let t = 1_700_000_000_000, run = null, k = 0;
  const add = (method, params) => out.push({ seq: out.length + 1 + (out.length > 20 ? 3 : 0), t: (t += Math.floor(r() * 30_000)), method, params });
  const ev = (turn_id, event, more = {}) => add("turn.event", { turn_id, agent: "claude", event, ...more });
  while (out.length < n) {
    const x = r(), id = `m${++k}`;
    if (x < 0.22) { const names = r() < 0.4 ? { turn_id: `t${k}` } : {}; add("chat.message", { id: r() < 0.08 && ids.length ? pick(ids) : (ids.push(id), id), author: "person", text: "words", ...(r() < 0.3 ? { steer: true } : {}), ...names }); }
    else if (x < 0.27) { ids.push(id); add("chat.message", { id, author: pick(KNOWS.agents ? ["host", "agent"] : ["host"]), from: "tides", text: "Woken.", ...(r() < 0.3 ? { fresh: true } : {}) }); }
    else if (x < 0.5 && ids.length) { const state = pick(["queued", "started", "delivered", "dropped", ...(KNOWS.maybe ? ["possibly_delivered"] : []), "queued"]); add("chat.receipt", { id: pick(ids.slice(-4)), state, ...(state === "dropped" && r() < 0.4 ? { reason: "withdrawn" } : {}), ...(state === "queued" && r() < 0.2 ? { reason: "update" } : {}), ...(state === "started" ? { turn_id: r() < 0.7 && run ? run : `t${k}` } : {}) }); }
    else if (x < 0.65) { run = r() < 0.1 && turns.length ? pick(turns) : `t${k - (r() < 0.5 ? 1 : 0)}`; turns.push(run); ev(run, { type: "turn_started" }, r() < 0.6 ? { messages: ids.slice(-2).filter(() => r() < 0.7) } : {}); }
    else if (x < 0.8 && turns.length) { const of = r() < 0.9 ? turns.at(-1) : pick(turns); ev(of, { type: "turn_finished", outcome: pick(["completed", "completed", "interrupted", "error"]), ...(r() < 0.2 ? { ended: { by: "host", why: "x" } } : {}) }); }
    else if (x < 0.86 && turns.length) ev(turns.at(-1), { type: "attention", id: pick(["a1", "a2", "__proto__"]), kind: "tool", state: pick(["open", "open", "approved", "denied", "odd"]), title: "May it?" });
    else if (x < 0.92 && turns.length) ev(pick(turns.slice(-2)), { type: "turn_meta", ...(r() < 0.7 ? { priority: pick(["high", "normal", "low", "odd"]) } : {}), ...(r() < 0.5 ? { subject: pick(["", "About it"]) } : {}) });
    else if (x < 0.95 && turns.length) { ev(turns.at(-1), { type: "message_revised", message: id, revision: 1 }); ev(turns.at(-1), { type: "text_delta", message: id, revision: 1, text: "Yes." }); }
    else if (x < 0.96 && turns.length) add("chat.stop", { turn_id: turns.at(-1) });
    else if (x < 0.97) add("chat.cleared", {}); else if (x < 0.98) add("chat.back", { turn_id: turns.at(-1) ?? "t0" }); else add("chat.notice", { text: r() < 0.5 ? "Stopped." : " " });
  }
  return out;
}

const one = process.env.SEED && Number(process.env.SEED), seeds = one ? [one] : Array.from({ length: 1500 }, (_, i) => i + 1);
let items = 0, unread = 0, high = 0, waits = 0, bad = 0, later = 0, own = 0, few = 0;
for (const seed of seeds) {
  const events = log(seed, 20 + (seed % 90)), cut = Math.floor(events.length / 2), at0 = (to) => M.readerItems(foldEvents("c", "A chat", "claude", structuredClone(events.slice(0, to)), true)), its = at0();
  let L = new TurnLines(); for (const e of events.slice(0, cut)) L.add(e);
  L = new TurnLines(JSON.parse(js(L.state()))); for (const e of events.slice(cut - 3 < 0 ? 0 : cut - 3)) L.add(e);
  const lines = L.lines(), a = its.map((it) => [it.id, it.stamp, it.last, M.itemPriority(it) === "high", M.itemState(it) === "running"]), b = lines.map((l) => [l.id, l.stamp, l.last, !!l.high, !!l.running]);
  const r = rng(seed + 7), reads = [undefined, { w: events[cut].t }, ...[1, 2, 3].map(() => ({ ...(r() < 0.7 ? { w: events[Math.floor(r() * events.length)].t } : {}), o: Object.fromEntries(its.filter(() => r() < 0.4).map((it) => [it.id, r() < 0.7 ? it.stamp : "old"])), u: its.flatMap((it) => it.entries).filter(() => r() < 0.08).map(M.entryKey) }))];
  const differ = reads.findIndex((st) => { const c = countTurns(lines, (l) => wasUnread(l, st ?? {})), p = countItems(its, st), f = its.findIndex((it) => isUnread(it, st)); unread += p.unread; high += p.high; return js([c.turns, c.unread, c.high, c.first?.no ?? 0]) !== js([p.turns, p.unread, p.high, f + 1]); });
  const seqs = lines.every((l) => l.seq > 0 && (!l.message || l.messageSeq > 0));
  // the same marks as ranges
  // (turns that one event showed to be cut off have one number: read or not together)
  const alone = lines.filter((l, i) => !l.news || !lines.some((x, k) => k !== i && x.news === l.news));
  const made = reads.findIndex((st) => { const now = fromMarks(lines, st ?? {}); few = Math.max(few, now.ranges.length); return js(alone.map((l) => lineUnread(l, now))) !== js(alone.map((l) => wasUnread(l, st ?? {}))); });
  // all read at some point of the log: a turn that ends later is unread, and news is always an event of the log
  const at = Math.floor(r() * events.length), K = new TurnLines(); for (const e of events.slice(0, at)) K.add(e);
  const then = { o: Object.fromEntries(at0(at).map((it) => [it.id, it.stamp])) }, read = { ranges: [[1, Math.max(1, K.last)]] };
  const odd = its.map((it, i) => ({ it, l: lines[i], now: !!lines[i] && lineUnread(lines[i], read), was: isUnread(it, then) })).filter((x) => x.now !== x.was);
  // (the page's stamp is the item's whole make-up, so a message taken out of it changes that too: no news)
  const ends = new Map(); for (const e of events) if (e.method === "turn.event" && e.params.event.type === "turn_finished" && !ends.has(e.params.turn_id)) ends.set(e.params.turn_id, e.seq);
  const over = new Set(K.lines().filter((l) => l.news).map((l) => l.turn)), missed = odd.filter((x) => x.was && ends.get(x.l?.turn) > K.last && !over.has(x.l.turn));
  const wrong = [...missed, ...lines.filter((l) => l.news && !(l.news <= L.last && events.some((e) => e.seq === l.news && ["chat.message", "chat.receipt", "chat.cleared", "chat.back", "chat.notice", "turn.event"].includes(e.method)))), ...lines.filter((l) => !l.news !== !!l.none)];
  later += lines.filter((l) => lineUnread(l, read)).length; own += odd.length;
  items += its.length; if (its.length !== lines.length) bad++; waits += lines.filter((l) => l.none).length;
  if ((js(a) !== js(b) || differ >= 0 || made >= 0 || wrong.length || !seqs) && ++bad <= 3) console.log(`seed ${seed}`, js({ differ, made, wrong: wrong.map((x) => x.l ?? x), at, seqs, page: a.filter((x, i) => js(x) !== js(b[i])).slice(0, 3), lines: b.filter((x, i) => js(x) !== js(a[i])).slice(0, 3) }));
}
check(!bad, "the same turns, and the same unread and high ones, as the page's own", { bad, of: seeds.length });
if (!one) check(items > 10_000 && unread > 10_000 && high > 500 && waits > 300, "…with enough of each kind among them", { items, unread, high, waits });
if (!one) check(later > 5000 && few > 3, "…and enough read as ranges", { later, own, few });
console.log(js({ items, unread, later, own, few, ...KNOWS }));

if (!one) {
  // where the oldest unread one stands; no words kept
  const T = 1_700_000_000_000, say = "the secret of the orchard", events = []; let seq = 0;
  const add = (method, params) => events.push({ seq: ++seq, t: T + seq * 1000, method, params }), ev = (i, event, more) => add("turn.event", { turn_id: `t${i}`, event, ...more });
  add("chat.message", { id: "p1", author: "person", text: say }); ev(1, { type: "turn_started" }, { messages: ["p1"] });
  add("chat.message", { id: "p2", author: "person", text: say }); add("chat.receipt", { id: "p2", state: "queued" });
  ev(1, { type: "text_delta", message: "x", revision: 1, text: say }); ev(1, { type: "turn_finished", outcome: "completed" });
  ev(2, { type: "turn_started" }, { messages: ["p2"] }); add("chat.receipt", { id: "p2", state: "started", turn_id: "t2" }); ev(2, { type: "turn_meta", subject: say, priority: "high" }); ev(2, { type: "turn_finished", outcome: "completed" });
  ev(3, { type: "turn_started" });
  const L = new TurnLines(); for (const e of events) L.add(e);
  const c = countTurns(L.lines(), (l) => lineUnread(l, { ranges: [[1, 6]] }));
  check(js(c) === js({ turns: 3, unread: 1, high: 1, running: true, first: { no: 2, seq: 7, turn: "t2", message: "p2", messageSeq: 3 }, firstHigh: { no: 2, seq: 7, turn: "t2", message: "p2", messageSeq: 3 } }), "the oldest unread one: its number, where it begins and where its message does; one that runs isn't unread", c);
  check(!js([L.state(), L.lines(), c]).includes("secret"), "nobody's words are in what it keeps");
}
if (!one) {
  // a chat of 2,000 turns
  const L = new TurnLines(); let seq = 0; const t0 = performance.now();
  for (let i = 0; i < 2000; i++) { const add = (method, params) => L.add({ seq: ++seq, t: seq, method, params }); add("chat.message", { id: `p${i}`, author: "person", text: "x", turn_id: `t${i}` }); for (const event of [{ type: "turn_started" }, ...Array(40).fill({ type: "text_delta", message: "m", revision: 1, text: "x" }), { type: "turn_finished", outcome: "completed" }]) add("turn.event", { turn_id: `t${i}`, event }); }
  const made = performance.now() - t0, t1 = performance.now(), c = countTurns(L.lines(), (l) => lineUnread(l, { ranges: [[1, Math.floor(seq / 2)]] })), ms = performance.now() - t1;
  check(c.turns === 2000 && Math.abs(c.unread - 1000) < 2 && made < 4000 && ms < 100, "2,000 turns: read once, then counted in a moment", { made: made.toFixed(0), ms: ms.toFixed(1), unread: c.unread });
  console.log(`2,000 turns: ${made.toFixed(0)} ms to read, ${ms.toFixed(1)} ms to count, ${js(L.lines()).length} bytes of lines`);
}
if (!one) {
  // ranges beside a plain set of numbers; and joined only where no unread item's news is
  const r = rng(11), int = (n) => 1 + Math.floor(r() * n); let differ = 0, wrongly = 0, most = 0;
  for (let i = 0; i < 3000; i++) {
    const some = () => Array.from({ length: int(6) }, () => { const a = int(40); return [a, a + int(6) - 1]; }), A = some(), B = some(), set = new Set([...A, ...B].flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, k) => a + k)));
    const u = addRanges(addRanges([], A), B), v = addRanges(addRanges([], B), A), all = Array.from({ length: 60 }, (_, k) => k + 1);
    if (js(u) !== js(v) || js(addRanges(u, A)) !== js(u) || js(all.filter((n) => inRanges(u, n))) !== js(all.filter((n) => set.has(n))) || u.some((x, k) => k && x[0] <= u[k - 1][1] + 1)) differ++;
    const lines = all.filter(() => r() < 0.3).map((news) => ({ news })), j = addRanges(A, B, lines);
    if (js(lines.map((l) => inRanges(j, l.news))) !== js(lines.map((l) => set.has(l.news))) || all.some((n) => set.has(n) && !inRanges(j, n)) || j.at(-1)[1] !== u.at(-1)[1] || (j[0][0] !== 1) !== lines.some((l) => l.news < j[0][0]) || js(addRanges(j, [], lines)) !== js(j)) wrongly++;
    most = Math.max(most, j.length - lines.filter((l) => !set.has(l.news)).length);
  }
  check(!differ, "two devices' ranges, one after the other in either order or twice: the same", differ);
  check(!wrongly && most <= 1, "joined over what isn't unread: the same ones are unread, nothing after the last is read, and there's at most one more range than unread ones", { wrongly, most });
  check(js(addRanges([[1, 3]], [[0, 4], [5, 2], [1.5, 9], [NaN, 3], [6, Infinity]])) === "[[1,3]]", "what is no range is left out");
}
if (!one) {
  // what news is: a turn's end, a prompt while it's open, a message without a turn; not the person's steer, nor the same end again
  const L = new TurnLines(); let seq = 0; const add = (method, params) => { L.add({ seq: ++seq, t: seq * 1000, method, params }); return L.lines().at(-1).news ?? 0; }, ev = (event) => add("turn.event", { turn_id: "t1", event });
  const got = { sent: add("chat.message", { id: "p1", author: "person", text: "x", turn_id: "t1" }), runs: ev({ type: "turn_started" }), asks: ev({ type: "attention", id: "a", state: "open" }), second: ev({ type: "attention", id: "b", state: "open" }), oneLeft: ev({ type: "attention", id: "b", state: "approved" }), answered: ev({ type: "attention", id: "a", state: "denied" }), ends: ev({ type: "turn_finished", outcome: "completed" }), again: ev({ type: "turn_finished", outcome: "completed" }) };
  check(js(got) === js({ sent: 0, runs: 0, asks: 3, second: 4, oneLeft: 3, answered: 0, ends: 7, again: 7 }), "what's news", got);
  add("chat.message", { id: "p2", author: "person", text: "x" }); add("chat.receipt", { id: "p2", state: "queued" }); const waits = L.lines().at(-1).news ?? 0; add("chat.receipt", { id: "p2", state: "dropped" });
  check(waits === 0 && L.lines().at(-1).news === 11, "a message that waited and was dropped: that it was", [waits, L.lines().at(-1)]);
  const cut = add("turn.event", { turn_id: "t2", event: { type: "turn_started" } }), before = L.lines().length; add("turn.event", { turn_id: "t3", event: { type: "turn_started" } });
  const l2 = L.lines().at(-2).news, back = (add("turn.event", { turn_id: "t2", event: { type: "text_delta", message: "m", revision: 1, text: "x" } }), L.lines().at(-2).news ?? 0), ends = (add("turn.event", { turn_id: "t2", event: { type: "turn_finished", outcome: "completed" } }), L.lines().at(-2).news);
  check(cut === 0 && before === 3 && l2 === 13 && back === 0 && ends === 15, "a turn cut off: what showed it; it goes on after all: not till its end", { cut, before, l2, back, ends });
}
const failed = results.filter((x) => !x).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
