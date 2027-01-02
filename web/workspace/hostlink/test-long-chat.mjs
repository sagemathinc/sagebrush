// A long chat of which only the end is here (host-chats.ts: toEnd, earlier, whole; chat-cache.ts), over made-up logs in
// random orders: its log goes on, the line is lost and comes back, the person goes up in it, opens a tool's output, loads
// the page again from what the browser kept, or afresh. After each step what's here is as in the thread of the whole log,
// and in the end, all of it read, it is that thread. On a host from before a chat's end could be asked for, too.
//   bun web/workspace/hostlink/test-long-chat.mjs   (SEED=n: that one alone; RUNS=n: so many)
// ci: web-runner order=611 runner=bun
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { ConversationLog } from "../../../host/src/chats/log.ts";
import { registerChatVerbs } from "../../../host/src/verbs/chat.ts";
import { VerbTable } from "../../../host/src/verbs.ts";
import { check, tempHome } from "../../../host/test/kit.mjs";
import { dice, live } from "../../../host/test/made-log.mjs";
import { newThread, runningTurn } from "../agent-chat/events.ts";
import { chatCache } from "./chat-cache.ts";
import { HostChats } from "./host-chats.ts";

const { ok, done } = check("long-chat"), home = tempHome(), J = JSON.stringify, ctx = { peer: { kind: "browser" } };
const sleep = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let made = 0;
const newLog = () => { const id = "abcdefghijklmnop".slice(0, 14) + "abcdefghijklmnopqrstuvwxyz234567"[(made >> 5) & 31] + "abcdefghijklmnopqrstuvwxyz234567"[made++ & 31], at = Date.now(); return new ConversationLog(join(home, String(made), id), { id, title: "made up", agent: "claude", created: at, updated: at, log: 1, session: "s", started: true }); };
/** the thread of all of these */
const fold = (events) => new HostChats({ call: async () => ({}) }).fold(newThread("x", ""), structuredClone(events));
/** what the host says beside its log: the messages that wait, the open questions */
// (a turn that ends in an error here is one that couldn't begin: what it was for waits to be tried again)
const waitsIn = (all) => {
  const w = new Set(), its = new Map();
  for (const { method, params: p } of all) {
    if (method === "chat.message" && p.turn_id) its.set(p.turn_id, [p.id]);
    else if (method === "chat.receipt" && p.state === "started") { its.set(p.turn_id, [...(its.get(p.turn_id) ?? []), p.id]); w.delete(p.id); }
    else if (method === "chat.receipt" && p.state === "queued") w.add(p.id);
    else if (method === "chat.receipt") { w.delete(p.id); for (const [t, l] of its) its.set(t, l.filter((x) => x !== p.id)); }
    else if (p.event?.type === "turn_finished" && p.event.outcome === "error") for (const m of its.get(p.turn_id) ?? []) w.add(m);
  }
  return [...w];
};
const asksIn = (all) => {
  const q = new Map();
  for (const { t, method, params: p } of all) {
    if (method === "chat.ask") q.set(p.id ?? "old", p.id ? { id: p.id } : { id: "q0", at: t, text: p.text });
    if (method === "chat.dismiss") q.delete(p.id);
    if (method === "chat.message" && p.answers && !q.delete(p.answers)) q.delete("old");
  }
  return [...q.values()];
};
/** the same for the same fields, in whatever order they came */
const same = (o) => JSON.stringify(o, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((x) => [x, v[x]])) : v));
/** rows as the browser's database keeps them */
const rows = () => { const m = new Map(), k = (a, b) => `${a} ${b}`; return { m, get: async (h, c) => structuredClone(m.get(k(h, c))), keys: async () => [...m.values()], put: async (r, by) => { if (by() !== null) m.set(k(r.host, r.chat), structuredClone(r)); }, leave: async (r) => void m.set(k(r.host, r.chat), structuredClone(r)), del: async (h, c) => void m.delete(k(h, c)), dropBy() {} }; };
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

async function run(seed) {
  const R = dice(seed), old = R.p(0.2), script = newLog(), l = newLog(), id = l.meta?.id ?? l.id, wrong = [], steps = [];
  live(script, R, R.n(4, 40));
  const all = [], next = script.after(0, 1e9);
  /** what this host gives at once, so that a short log is a long one */
  const most = R.of([3, 10, 40, 150]), big = R.of([300, 5000, 4 << 20]);
  const chats = { get: (c) => (c === id ? l : undefined), list: () => [{ id, title: "made up", agent: "claude", running: !!runningTurn(fold(all), "claude"), last: l.last, updated: 1 }], waitingIds: () => waitsIn(all), openQuestions: () => asksIn(all), knows: (_c, m) => all.some((e) => e.params.id === m), unread: () => false };
  const verbs = new VerbTable(); registerChatVerbs(verbs, chats);
  let up = true, P;
  const call = async (m, p) => {
    await sleep(); if (!up) return { closed: { code: 1006, reason: "gone" }, unsent: true };
    if (m === "chat.list") return { result: { chats: chats.list(), ...(old ? {} : { can: ["end"] }) } };
    const q = m === "chat.events" && p.end ? { ...p, max: Math.min(p.max, most) } : p;
    if (old && m !== "chat.events") return { error: { code: -32601, message: "unknown" } };
    // (an older one knows nothing of an end, and its pages are short where the events are big)
    const r = await verbs.call(m, old ? { conversation: p.conversation, after: p.after, max: p.max, bytes: big } : q, ctx); await sleep(R.p(0.3) ? 1 : 0); return up ? structuredClone(r) : { timeout: true };
  };
  const add = (method, params, heard) => { const { conversation: _, ...more } = params, e = l.append(method, more); all.push(e); if (heard && up) P.notify("chat.event", { event: structuredClone(e) }); };
  const goOn = (n, heard) => { for (const e of next.splice(0, n)) add(e.method, e.params, heard); };
  const cache = chatCache(rows());
  const page = async (kept) => { P = new HostChats({ call }); if (kept && R.p(0.5)) P.seed(id, kept);
    // (the browser's copy came after the chat was shown, empty)
    else if (kept) { P.seed(id, { thread: newThread(id, ""), last: 0, turnSeq: 0 }); P.adopt(id, kept); }
    // (as a page just loaded does: the chat is asked for before the list has come)
    // (…or one goes up in what was kept before anything was asked)
    if (kept && R.p(0.3)) await Promise.all([P.earlier(id), P.refresh()]);
    if (R.p(0.5)) await Promise.all([P.open(id), P.refresh()]); else { await P.refresh(); await P.open(id); }
    if (!kept && !old && l.last > 1100 && !P.isPart(id)) wrong.push(["read whole, to be opened"]); };
  const still = async () => { for (let i = 0; i < 5000; i++) { await P.catchUp(id); if (P.lastOf(id) === l.last && !(old && P.isPart(id))) break; await sleep(1); } for (let i = 0; i < 100 && !listed(); i++) await sleep(1); await sleep(3); };
  const here = () => {
    const say = (...x) => { if (wrong.length < 3) wrong.push([steps.length, steps.at(-1), ...x]); };
    if (P.lastOf(id) !== l.last) return say("not its last", P.lastOf(id), l.last);
    const from = P.part(id)?.from ?? 0, t = structuredClone(P.thread(id)), w = fold(all), at = new Map(w.entries.map((e, i) => [e.id ?? e.turn_id, [e, i]])), mine = new Set(t.entries.map((e) => e.id ?? e.turn_id));
    if (from && P.part(id).events.some((e, i) => e.seq !== from + 1 + i)) say("its events have a gap");
    const began = new Map(all.filter((e) => e.params.event?.type === "turn_started").map((e) => [e.params.turn_id, e.seq]));
    for (const e of all.slice(from)) { const k = e.method === "turn.event" ? e.params.turn_id : e.method === "chat.message" ? e.params.id : null; if (k && at.has(k) && !mine.has(k)) say("isn't here", k, e.seq); }
    for (const m of waitsIn(all)) if (!mine.has(m)) say("waits, and isn't here", m);
    let was = -1;
    // (a file shown above what's here and changed in it: its mark is in the turn above in the whole, here in the one that changed it)
    const early = new Set(all.slice(0, from).filter((e) => e.params.event?.type === "artifact").map((e) => e.params.event.id));
    for (const x of [t, w]) for (const e of x.entries) if (e.parts) e.parts = e.parts.filter((p) => p.kind !== "artifact" || !early.has(p.id));
    for (const e of t.entries) {
      const k = e.id ?? e.turn_id, [x, i] = at.get(k) ?? [];
      if (!x) { say("isn't in the log", k); continue; }
      if (i < was) say("order", k);
      was = i;
      if (e.kind === "user" && x.in_turn && !e.in_turn && x.in_turn !== x.ran && !mine.has(x.in_turn)) delete x.in_turn; // (it names an earlier turn that couldn't begin, which is above)
      // (a question from before they had ids: the whole chat knows its number alone)
      if (e.kind === "user" && e.answers === "an earlier question" && /^q\d+$/.test(x.answers ?? "") && !all.some((v) => v.method === "chat.ask" && v.params.id === x.answers)) e.answers = x.answers;
      if (e.kind === "user") { if (same(e) !== same(x)) say("message", J(e), J(x)); continue; }
      for (const [c, tool] of Object.entries(e.tools)) if (tool.left) {
        const y = x.tools[c], { in: a, out: b, diff } = tool.left;
        if (a && all[a - 1]?.params.event?.input?.length <= 200 || (b && all[b - 1]?.params.event?.call !== c)) say("left out", c, tool.left);
        if (a) tool.input = y.input; if (b) tool.output = y.output; if (diff || b) tool.diff = y.diff;
        delete tool.left; if (tool.diff === undefined) delete tool.diff;
      }
      if (!!e.above !== !!(from && !(began.get(k) > from))) say("says it began before", k, e.above);
      delete e.above;
      if (e.outcome !== x.outcome) say("over", k, e.outcome, x.outcome);
      if (began.get(k) > from) { const a = same(e), b = same(x); if (a !== b) { let i = 0; while (a[i] === b[i]) i++; say("turn", k, a.slice(Math.max(0, i - 80), i + 120), b.slice(Math.max(0, i - 80), i + 120)); } }
      else {
        const said = (z) => z.parts.filter((p) => p.kind === "message").map((p) => p.text), a = said(e), b = said(x).slice(-a.length || Infinity);
        if (a.some((s, i) => s !== b[i] && !(s.startsWith("… ") && b[i].endsWith(s.slice(2))))) say("words", k, a, b);
        if (!x.outcome) for (const [c, y] of Object.entries(x.tools)) if (y.status === "running" && e.tools[c]?.status !== "running") say("a tool that runs", k, c);
      }
    }
    for (const q of asksIn(all)) if (J(t.asked?.[q.id]) !== J(w.asked?.[q.id])) say("asked", q.id);
    const files = (z) => J(z.artifacts.map((a) => [a.id, a.left ? all[a.left - 1].params.event.body : a.body, a.path]).sort());
    if (files(t) !== files(w)) say("files", files(t).slice(0, 200), files(w).slice(0, 200));
    return from;
  };
  const listed = () => new Set(P.thread(id).artifacts.map((a) => a.id)).size === new Set(all.filter((e) => e.params.event?.type === "artifact").map((e) => e.params.event.id)).size;
  goOn(R.n(1, next.length), false);
  steps.push(`opened, ${all.length} events, ${most} at a time${old ? ", an older host" : ""}`);
  await page(); await still(); let parts = here() ? 1 : 0;
  for (let n = R.n(4, 14); n > 0 && !wrong.length; n--) {
    const x = R.n(0, 9);
    if (x < 3) { const k = R.n(1, 60); steps.push(`${k} more`); goOn(k, true); }
    else if (x === 3) { const k = R.n(1, 200); steps.push(`${k} while away`); up = false; goOn(k, false); up = true; }
    else if (x === 4) { steps.push("up, as it goes on"); const a = P.earlier(id, undefined, R.of([1, 3000, 60_000])); goOn(R.n(0, 5), true); await a; }
    else if (x === 5) { steps.push("up, twice, the line lost"); const a = P.earlier(id), b = P.earlier(id); if (R.p(0.5)) up = false; await a; await b; up = true; }
    else if (x === 6) { steps.push("its output"); for (const e of P.thread(id).entries) for (const t of Object.values(e.tools ?? {})) if (t.left && R.p(0.3)) for (const s of [t.left.in, t.left.out ?? t.left.diff]) if (s) { const no = await P.fill(id, s); if (no) wrong.push(["fill", s, no]); } }
    else if (x === 7) { const k = P.kept(id); steps.push("loaded again"); if (R.p(0.5)) await cache.put("h", id, k); else cache.leave("h", id, k); await sleep(); goOn(R.of([0, 3, 100]), false); const g = await cache.get("h", id); if (J(g?.events) !== J(k.events) || g?.last !== k.last || g?.from !== k.from) wrong.push(["kept", g?.last, k.last]); await page(g); }
    else if (x === 8 && R.p(0.2)) { steps.push("very much while away"); up = false; for (let i = 0; i < 5200; i++) add("chat.notice", { text: "" }, false); goOn(R.n(0, 30), false); up = true; }
    else if (x === 8) { steps.push("loaded afresh"); await page(); }
    else if (R.p(0.4)) { steps.push("all of it, as it goes on"); const a = P.whole(id), b = R.p(0.5) ? sleep(R.n(0, 3)).then(() => P.earlier(id, undefined, 3000)) : null; goOn(R.n(0, 5), true); const no = await a; await b; if (no) wrong.push(["whole", no]); }
    await still(); if (here()) parts++;
  }
  steps.push("all of it"); goOn(next.length, true);
  const no = await P.whole(id); if (no) wrong.push(["whole", no]);
  await still();
  if (R.p(0.5)) { steps.push("with all its tools gave"); const no = await P.complete(id); if (no) wrong.push(["complete", no]); if (P.thread(id).entries.some((e) => Object.values(e.tools ?? {}).some((t) => t.left))) wrong.push(["left out still"]); }
  for (const e of P.thread(id).entries) for (const t of Object.values(e.tools ?? {})) if (t.left) for (const s of [t.left.in, t.left.out ?? t.left.diff]) if (s) await P.fill(id, s);
  for (const a of P.thread(id).artifacts) if (a.left) await P.fill(id, a.left);
  if (P.thread(id).artifacts.some((a) => a.left)) wrong.push(["a file's text"]);
  here();
  const a = same(P.thread(id).entries), b = same(fold(all).entries);
  if (P.isPart(id) || a !== b) { let i = 0; while (a[i] === b[i]) i++; wrong.push(["all of it differs", P.isPart(id), a.slice(Math.max(0, i - 150), i + 150), b.slice(Math.max(0, i - 150), i + 150)]); }
  return { seed, wrong, steps, parts };
}
const bad = []; let parts = 0;
const seeds = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: Number(process.env.RUNS ?? 60) }, (_, i) => i + 1 + Number(process.env.FROM ?? 0));
await Promise.all(Array.from({ length: 8 }, async () => { for (let s; (s = seeds.shift()) !== undefined; ) { const r = await run(s).catch((e) => ({ seed: s, wrong: [String(e?.stack ?? e).slice(0, 600)], steps: [], parts: 0 })); parts += r.parts; if (r.wrong.length) bad.push(r); } }));
if (process.env.SHOW) for (const b of bad) console.log(b.seed, J(b.wrong[0]).slice(0, 700), J(b.steps.slice(-4)));
ok(!bad.length, "however it goes, what's here of a chat is as in all of it, and in the end it's all of it", { of: bad.length, first: bad.sort((a, b) => a.seed - b.seed)[0] });
ok(process.env.SEED || parts > 100, `(looked at ${parts} times with only a part of it here)`);
// ---- a log that has no events for some numbers: all the others are here, and it goes on
for (const old of [false, true]) for (const gone of [0, 1, 2]) for (const most of [2, 5, 400]) {
  const was = newLog(), id = was.meta.id, say = (l, t) => l.append("chat.message", { id: t, author: "person", agent: "claude", text: t });
  for (let k = 0; k < 3; k++) { for (let i = 0; i < 4; i++) say(was, `m${k * 4 + i + 1}`); was.close(); }
  for (const t of ["m13", "m14"]) say(was, t);
  was.meta.session = randomUUID(); was.saveMeta(); rmSync(was.chunks[gone].file);
  const l = new ConversationLog(was.dir), left = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].filter((n) => Math.ceil(n / 4) !== gone + 1).map((n) => `m${n}`), verbs = new VerbTable();
  const list = () => [{ id, title: "made up", agent: "claude", running: false, last: l.last, updated: 1 }];
  registerChatVerbs(verbs, { get: (c) => (c === id ? l : undefined), list, waitingIds: () => [], openQuestions: () => [], knows: () => false, unreadLog: () => false });
  const call = async (m, p) => (m === "chat.list" ? { result: { chats: list(), ...(old ? {} : { can: ["end"] }) } } : old && m !== "chat.events" ? { error: { code: -32601, message: "unknown" } }
    : structuredClone(await verbs.call(m, old ? { conversation: p.conversation, after: p.after, max: Math.min(p.max, most) } : { ...p, max: Math.min(p.max, most) }, ctx)));
  const P = new HostChats({ call }), here = () => P.thread(id).entries.map((e) => e.id), row = `none in part ${gone + 1} of 3, ${most} at a time${old ? ", an older host" : ""}`;
  await P.refresh(); await P.open(id);
  const end = here().at(-1);
  P.notify("chat.event", { event: structuredClone(say(l, "m15")) }); await P.catchUp(id);
  const no = await P.whole(id), all = here().join();
  ok(end === "m14" && no === null && all === [...left, "m15"].join() && !P.isPart(id), row, { end, no, all });
}
done();
