// What the search index finds is what a reading of the whole conversations finds: random conversations (steers, some
// waiting again, revisions, messages sent again, retried and failed calls, streamed output, late events, credentials, odd characters, texts of the
// same millisecond), an index closed, killed and opened again at random events, and at random times the same search made
// both ways: the person's against the page's own thread (hostlink/host-chats.ts, agent-chat/search.ts), an agent's
// against xchat's scan of every text. Another run: SEED=n; a longer one: STEPS=n.
//   bun host/test/test-chat-search-same.mjs
// ci: checks.1 order=67 runner=bun
import { cpSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { ConversationLog } from "../src/chats/log.ts";
import { ChatIndex, foldCase, PER_TEXT } from "../src/chats/search-index.ts";
import { scrubCredentials, scrubPieces } from "../src/secrets.ts";
import { openXchat } from "../src/xchat/xchat.ts";
import { fieldsOf, matcher, matches, snippet } from "../../web/workspace/agent-chat/search.ts";
import { HostChats } from "../../web/workspace/hostlink/host-chats.ts";
import { check, tempHome } from "./kit.mjs";
import { chatId, filler } from "./synth-chats.mjs";

const { ok, done } = check("chat-search-same");
const seed = Number(process.env.SEED ?? 1), STEPS = Number(process.env.STEPS ?? 2500);
// (mulberry32)
let s0 = seed >>> 0;
const rnd = () => { s0 = (s0 + 0x6d2b79f5) >>> 0; let t = s0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (n) => Math.floor(rnd() * n), pick = (a) => a[int(a.length)], chance = (p) => rnd() < p;

// ---- the parts: letters' case, and the matches of one text a step at a time
{
  const cased = [];
  for (let c = 0; c < 0x20000; c++) { if (c >= 0xd800 && c < 0xe000) continue; const x = String.fromCodePoint(c); if (x.toLowerCase() !== x || x.toUpperCase() !== x) cased.push(x); }
  const all = cased.join(""), apart = [];
  for (const x of cased) for (const m of all.matchAll(new RegExp(x, "giu"))) if (foldCase(m[0]) !== foldCase(x)) apart.push(x + m[0]);
  ok(cased.length > 2500 && !apart.length, "every two letters a search takes for one without case are one in the index", { n: cased.length, apart });
  let bad = null, n = 0;
  for (let i = 0; i < 4000 && !bad; i++) {
    const text = Array.from({ length: int(60) }, () => pick(["a", "b", "ab", " ", "A", "_", "😀", "\ud83d", "\ude00", "é", "\0"])).join(""), at = int(text.length), q = chance(0.7) ? text.slice(at, at + 1 + int(4)) : pick(["ab", "aa", "a b"]);
    if (!q) continue;
    const o = { matchCase: chance(0.3), wholeWord: chance(0.3) }, want = [], got = [...matches(text, q, o, 3 + int(12))].filter(Boolean);
    matcher(q, o)(text, (a, b) => { want.push([a, b]); });
    n += want.length;
    if (JSON.stringify(want) !== JSON.stringify(got)) bad = { text, q, o, want, got };
  }
  ok(!bad && n > 3000, "a text looked through a step at a time: the same matches as at once", bad ?? n);
}

// ---- random conversations
const KEYS = [`sk-ant-${"Ab1".repeat(9)}`, `ghp_${"Zy9".repeat(12)}`, "AKIAABCDEFGHIJKLMNOP"];
const WORDS = ["otter", "Otter", "OTTERS", "walrus", "notes.md", "src/a_b.ts", "a", "I", "straße", "ΣΊΣΥΦΟΣ", "σίσυφος", "აბგ", "ᲐᲑᲒ", "Ꭰꭱ", "会议纪要", "👩‍🚀", "\ud83d", "nul\0nul", "nul nul", "100%", '"q"', "(failed)", "[key]", "…", "K", "ſ", "\n", "x y"];
const words = (n) => Array.from({ length: 1 + int(n) }, () => (chance(0.03) ? pick(KEYS) : pick(WORDS))).join(pick([" ", " ", "", "\n"]));
const text = () => (chance(0.01) ? `${filler(int(99), 4500)} ${words(3)} ${filler(int(99), int(5000))} ${words(4)}` : words(8));
/** A text in pieces, cut anywhere (in a key, in the middle of a letter too). */
const cut = (s) => { const out = []; while (s.length > 1 && out.length < 6 && chance(0.7)) { const i = 1 + int(s.length - 1); out.push(s.slice(0, i)); s = s.slice(i); } return [...out, s]; };

const home = tempHome(), logs = new Map();
let clock = 1_900_000_000_000, copies = 0;
const real = Date.now;
Date.now = () => clock;
const N = 4, chats = Array.from({ length: N }, (_, i) => {
  const id = chatId(i + 1), l = new ConversationLog(join(home, "chats", id), { id, title: `c${i}`, agent: "claude", created: 1, updated: 1, log: 1, session: randomUUID(), started: true });
  logs.set(id, l);
  return { id, l, i, turns: [], sent: [], went: new Set(), n: 0 };
});
let I = null, dir = null;
const start = (from = null) => {
  const d = join(home, `search${++copies}`);
  mkdirSync(d, { recursive: true });
  if (from) cpSync(from, d, { recursive: true });
  dir = d;
  I = new ChatIndex({ dir: d, ids: () => [...logs.keys()], get: (id) => logs.get(id) ?? null, log: (s) => said.push(s), ...(chance(0.5) ? { alone: 0 } : {}) });
};
const said = [];
for (const c of chats) c.l.onEvent = (e) => I.added(e);

/** One thing that happens in a conversation. */
function happen(c) {
  // (texts of the same millisecond in one conversation, never in two: their order among each other isn't the log's)
  if (chance(0.4)) clock += N * (1 + int(3000));
  clock += (c.i - (clock % N) + N) % N;
  const log = (method, params) => c.l.append(method, params);
  const t = c.turns.length && (chance(0.93) ? c.turns.at(-1) : pick(c.turns)), ev = (event) => log("turn.event", { turn_id: t.id, agent: "claude", event });
  const say = (author, o = {}) => log("chat.message", { author, text: text(), ...o });
  const a = rnd();
  if (!t || a < 0.02) { const id = `t${c.turns.length}`; c.turns.push({ id, m: [], k: [] }); if (chance(0.95)) log("turn.event", { turn_id: id, agent: "claude", event: { type: "turn_started" } }); else log("turn.event", { turn_id: id, agent: "claude", event: { type: "thinking_delta", text: "hm" } }); }
  else if (a < 0.05) { const id = `p${c.n++}`; c.sent.push(id); say("person", { id }); }
  else if (a < 0.09) { const id = `p${c.n++}`; c.sent.push(id); c.steer = id; say("person", { id, steer: true }); }
  else if (a < 0.14 && c.steer) { const state = pick(["delivered", "delivered", "delivered", "queued", "dropped"]); if (state === "delivered") c.went.add(c.steer); log("chat.receipt", { id: c.steer, state }); c.steer = null; }
  // (taken back: only one the agent hasn't had)
  else if (a < 0.143 && c.sent.length) { const id = pick(c.sent.slice(-6)); if (!c.went.has(id)) { log("chat.receipt", { id, state: "dropped", reason: "withdrawn" }); if (c.steer === id) c.steer = null; } }
  // (delivered, and its turn was over before the agent had it)
  else if (a < 0.146 && c.went.size) { const id = pick([...c.went].slice(-3)); log("chat.receipt", { id, state: "queued", reason: "ended" }); }
  else if (a < 0.15 && c.sent.length) { const id = pick(c.sent.slice(-6)); say("person", { id }); if (chance(0.3)) c.steer = id; }
  else if (a < 0.17) say(pick(["agent", "host"]), { ...(chance(0.7) ? { id: `x${c.n++}`, from: "bob" } : {}), ...(chance(0.4) ? { text: `[watch w0123abcd] ${words(5)}` } : {}) });
  else if (a < 0.24 || (a < 0.5 && !t.m.length)) { const m = chance(0.7) || !t.m.length ? { id: `m${c.n++}`, rev: 0 } : pick(t.m); if (!t.m.includes(m)) t.m.push(m); m.rev++; ev({ type: "message_revised", message: m.id, revision: m.rev }); }
  else if (a < 0.5) { const m = chance(0.9) ? t.m.at(-1) : pick(t.m), revision = chance(0.97) ? m.rev : m.rev - 1; for (const p of cut(text())) ev({ type: "text_delta", message: m.id, revision, text: p }); }
  else if (a < 0.51 && t.m.length) ev({ type: "message_truncated", message: t.m.at(-1).id, revision: t.m.at(-1).rev });
  else if (a < 0.63 || !t.k.length) { const call = chance(0.93) || !t.k.length ? `k${c.n++}` : pick(t.k), tool = pick(["terminal", "terminal", "read", "run_python"]); if (!t.k.includes(call)) t.k.push(call); ev({ type: "tool_call_started", call, tool, ...(chance(0.9) ? { name: pick(["Bash", "Read", "Wrote", "WebSearch"]) } : {}), ...(chance(0.85) ? { summary: words(4) } : {}), ...(tool === "run_python" ? { input: words(6) } : {}) }); }
  else if (a < 0.78) { const call = chance(0.85) ? t.k.at(-1) : pick(t.k); for (const p of cut(text())) ev({ type: "tool_output", call, text: p }); }
  else if (a < 0.9) { const call = chance(0.7) ? t.k.at(-1) : pick(t.k); ev({ type: "tool_call_finished", call, status: pick(["ok", "ok", "error"]), duration_ms: 1, ...(chance(0.4) ? { summary: words(4) } : {}), ...(chance(0.6) ? { body: text() } : {}), ...(chance(0.1) ? { diff: { path: "notes.md", before: "", after: words(5) } } : {}) }); }
  else if (a < 0.93) ev(pick([{ type: "thinking_delta", text: "otter thoughts" }, { type: "turn_state", state: "running" }, { type: "turn_usage", usage: { input_tokens: 1, output_tokens: 1 } }, { type: "turn_meta", subject: "otter" }]));
  else if (a < 0.95) { ev({ type: "turn_finished", outcome: pick(["completed", "interrupted", "error"]) }); if (chance(0.3)) c.l.close(); }
  // (a long stretch in which what's open goes quiet)
  else if (a < 0.956) { const call = `k${c.n++}`; ev({ type: "tool_call_started", call, tool: "terminal", summary: "quiet" }); for (let i = 0; i < 230; i++) ev({ type: "tool_output", call, text: pick(["x", ".", "o"]) }); }
}

/** The conversation's texts as the page has them, in its order, each with what looks like a credential replaced. */
const seen = new Map();
async function page(c) {
  const had = seen.get(c.id);
  if (had?.last === c.l.last) return had.fields;
  const H = had?.H ?? new HostChats({ call: (m, p) => Promise.resolve({ result: m === "chat.events" ? { events: c.l.after(p.after, p.max), last: c.l.last } : { chats: [] } }) });
  if (had) await H.catchUp(c.id); else await H.open(c.id);
  const fields = [...fieldsOf(H.thread(c.id))], pieces = new Map();
  for (const f of fields) if (f.kind === "turn" && f.field === "text") { const k = `${f.entry} ${f.key}`; pieces.set(k, [...(pieces.get(k) ?? []), f]); }
  const out = new Map(fields.map((f) => [f, { conversation: c.id, entry: f.entry, kind: f.kind, field: f.field, key: f.key, piece: 0, text: scrubCredentials(f.text) }]));
  for (const fs of pieces.values()) scrubPieces(fs.map((f) => f.text)).forEach((text, i) => { out.get(fs[i]).text = text; out.get(fs[i]).piece = i; });
  seen.set(c.id, { H, last: c.l.last, fields: [...out.values()] });
  return seen.get(c.id).fields;
}
const placeOf = (h) => [h.conversation, h.entry, h.kind, h.field, h.key ?? "", h.piece ?? 0, h.n].join("|");
const count = (f, q, o) => { let n = 0; matcher(q, o)(f.text, () => ++n < PER_TEXT); return n; };

const around = (f, q, o) => { let s = null; matcher(q, o)(f.text, (a, b) => { s = snippet(f.text, a, b); return false; }); return s; };
let looks = 0, found = 0, asked = 0;
const wrong = [];
const differ = (what, d) => { if (wrong.length < 5) wrong.push({ what, ...d }); };
const slow = () => performance.now();
const byIndex = openXchat({ dir: join(home, "x1"), chats: { get: (id) => logs.get(id), titleOf: (id) => logs.get(id)?.meta.title ?? "", ids: () => [...logs.keys()], list: () => chats.map((c) => c.l.meta), isRunning: () => false }, index: () => I, now: slow });
const byScan = openXchat({ dir: join(home, "x2"), chats: { get: (id) => logs.get(id), titleOf: (id) => logs.get(id)?.meta.title ?? "", ids: () => [...logs.keys()], list: () => chats.map((c) => c.l.meta), isRunning: () => false }, now: slow });

// (the clock is the conversations', so not Date's)
const until = async (f, what) => { const end = performance.now() + 20_000; while (!f()) { if (performance.now() > end) { differ(`${what}: never`, { said, problem: I.problem }); return; } await new Promise((r) => setTimeout(r, 2)); } };
async function look(step) {
  await until(() => I.ready, "ready");
  if (chance(0.5)) await until(() => I.idle, "idle");
  if (wrong.length) return;
  const fields = (await Promise.all(chats.map(page))).flat();
  for (let k = 0; k < 4; k++) {
    const from = pick(fields)?.text ?? "otter", at = int(from.length);
    let q = chance(0.3) ? pick(WORDS) : from.slice(at, at + 1 + int(chance(0.1) ? 40 : 7));
    if (chance(0.3)) q = pick([q.toUpperCase(), q.toLowerCase()]);
    if (!q.trim()) continue;
    const o = { ...(chance(0.25) ? { matchCase: true } : {}), ...(chance(0.25) ? { wholeWord: true } : {}) }, at_ = { step, q, o };
    asked++;
    // (each conversation on its own: every text, in the page's order)
    const c = pick(chats), want = (await page(c)).map((f) => ({ ...f, n: count(f, q, o) })).filter((f) => f.n), one = await I.search({ query: q, conversation: c.id, ...o });
    found += want.length;
    if (one.more || one.unread || one.reading || JSON.stringify(one.hits.map(placeOf)) !== JSON.stringify(want.map(placeOf))) differ("one conversation", { ...at_, want: want.map(placeOf).filter((x) => !one.hits.map(placeOf).includes(x)).slice(0, 3), got: one.hits.map(placeOf).filter((x) => !want.map(placeOf).includes(x)).slice(0, 3), n: [want.length, one.hits.length], more: one.more });
    // (all of them: the newest first, messages before calls, each with its text around it; fewer asked for: the first of them)
    const all = await I.search({ query: q, ...o }), few = await I.search({ query: q, max: 3, ...o }), places = new Map(fields.map((f) => [placeOf({ ...f, n: 0 }), f])), last = {};
    for (const h of all.hits) {
      const f = places.get(placeOf({ ...h, n: 0 })), tool = h.field !== "text", b = last[tool];
      const e = logs.get(h.conversation).after(h.seq - 1, 1)[0];
      if (!f || count(f, q, o) !== h.n || JSON.stringify(h.snippet) !== JSON.stringify(around(f, q, o)) || (h.kind === "user" ? e.params.id !== h.entry : e.params.turn_id !== h.entry) || e.t !== h.t) differ("a hit", { ...at_, h, f: f?.text.slice(0, 200) });
      if (b && (b.t < h.t || (b.t === h.t && b.seq < h.seq)) || (tool ? false : last.true)) differ("newest first", { ...at_, b, h });
      last[tool] = h;
    }
    if (!all.more) { const w = fields.filter((f) => count(f, q, o)).length; if (w !== all.hits.length) differ("all of them", { ...at_, want: w, got: all.hits.length }); }
    const said3 = all.hits.filter((h) => h.field === "text").slice(0, 2), first = [...said3, ...all.hits.filter((h) => h.field !== "text").slice(0, 3 - said3.length)];
    if (JSON.stringify(few.hits) !== JSON.stringify(first)) differ("the first three", { ...at_, few: few.hits.map(placeOf), first: first.map(placeOf) });
    // (an agent's)
    if (q.trim().length >= 2) for (const max of [3, 50]) { const a = await byIndex.search(c.id, q, max), b = byScan.search(c.id, q, max); if (a !== b) differ("an agent's", { ...at_, max, a: a.slice(0, 900), b: b.slice(0, 900) }); }
    const a = await byIndex.personSearch(q, 200), b = byScan.personSearch(q, 200);
    if (JSON.stringify(a) !== JSON.stringify(b)) differ("every text", { ...at_, a: a.hits.length, b: b.hits.length, x: a.hits.find((h, i) => JSON.stringify(h) !== JSON.stringify(b.hits[i])), y: b.hits.find((h, i) => JSON.stringify(h) !== JSON.stringify(a.hits[i])) });
  }
  looks++;
}

start();
let closed = 0, killed = 0;
for (let step = 0; step < STEPS && !wrong.length; step++) {
  happen(pick(chats));
  if (chance(0.02)) await new Promise((r) => setTimeout(r, int(12)));
  // (closed; or killed: what was on the disk just then, taken over by another)
  if (chance(0.004)) { if (chance(0.5)) { I.stop(); closed++; start(dir); } else { const was = I, d = dir; start(d); was.stop(); killed++; } }
  if (chance(0.02)) await look(step);
}
await look("the end");
ok(!wrong.length, `the same found as in the page and by a scan: ${looks} times in ${chats.reduce((n, c) => n + c.l.last, 0)} events, ${asked} searches, ${found} texts`, wrong);
if (wrong.length) console.log(JSON.stringify(wrong, null, 1));
ok(closed + killed > 2 && looks > 20 && found > 500, "…the index closed and killed on the way", { closed, killed, looks, found, said });
ok(!said.length, "…and never made again", said);
I.stop();
Date.now = real;
done();
