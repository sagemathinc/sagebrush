// A long conversation opened at its end (host/src/chats/chat-end.ts, log.ts end(); chat.events with `end` and `brief`,
// chat.body, chat.files): over made-up logs in random orders, each answer against what the whole log says. Pages from the
// end put together are the log; an event in short, with chat.body's, is the event; and the page's own thread, made from a
// page and its lead, has what the thread of the whole log has. A page that asks as before is answered as before.
//   bun host/test/test-chat-end.mjs   (SEED=n: that one log; RUNS=n, FROM=m: so many, from that one)
// ci: checks.1 order=66 runner=bun
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { brief, leadOf, LEAD_BYTES, WORDS_BYTES } from "../src/chats/chat-end.ts";
import { Chats } from "../src/chats/chats.ts";
import { ConversationLog } from "../src/chats/log.ts";
import { ERR } from "../src/protocol.ts";
import { registerChatVerbs } from "../src/verbs/chat.ts";
import { VerbTable } from "../src/verbs.ts";
import { newThread, runningTurn } from "../../web/workspace/agent-chat/events.ts";
import { HostChats } from "../../web/workspace/hostlink/host-chats.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done, part } = check("chat-end");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await sleep(25); } return !!f(); };
const J = JSON.stringify;
/** the same for the same fields, in whatever order they came */
const same = (o) => JSON.stringify(o, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((x) => [x, v[x]])) : v));
/** the same numbers for the same seed */
const dice = (seed) => { let s = seed >>> 0; const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; return { n: (a, b) => a + Math.floor(next() * (b - a + 1)), p: (x) => next() < x, of: (l) => l[Math.floor(next() * l.length)] }; };
let made = 0;
const newLog = () => { const id = "abcdefghijklmnopqrstuvwxyz234567"[(made >> 5) & 31].repeat(15) + "abcdefghijklmnopqrstuvwxyz234567"[made++ & 31], at = Date.now(); return new ConversationLog(join(home, "logs", String(made), id), { id, title: "made up", agent: "claude", created: at, updated: at, log: 1, session: randomUUID(), started: true }); };

/** A conversation as a host logs one: turns with tools (several at once, some with much output), words in pieces, guidance,
 *  messages that wait and are given later, questions with ids and their answers, some taken back, a turn stopped or cut
 *  off; one taken back as its turn begins; a turn that couldn't begin (its program isn't there), whose message is tried
 *  again later; guidance in the middle of a message; and, with `old`, questions from before they had ids. What's open at its
 *  end: the messages that wait, and the questions. */
function live(l, R, turns) {
  let k = 0, waiting = [], oldQ = null; const old1 = R.p(0.25), open = new Map(), id = (x) => `${x}${++k}`, add = (m, p) => l.append(m, p);
  for (let i = 0; i < turns; i++) {
    const turn = id("t"), agent = "claude", ev = (event, more = {}) => add("turn.event", { turn_id: turn, agent, event, ...more }), old = R.p(0.2);
    let mine = [];
    if (waiting.length && R.p(0.9)) { mine = waiting; waiting = []; for (const m of mine) add("chat.receipt", { id: m, state: "started", turn_id: turn }); }
    else { const m = id("p"), q = open.size && R.p(0.6) ? R.of([...open.keys()]) : null; if (!q) oldQ = null; if (q) open.delete(q); add("chat.message", { id: m, author: "person", text: `say ${m} ${'"quoted" '.repeat(R.n(0, 3))}`, turn_id: turn, ...(q ? { answers: q } : {}) }); mine = [m]; }
    ev({ type: "turn_started" }, old && !waiting.length ? {} : { messages: mine }); // (a host that didn't name them gave it all that waited)
    // (its program isn't there: nothing of it ran, and its message waits to be tried again)
    if (R.p(0.12)) {
      ev({ type: "model_prep", state: "load", text: "Installing", program: "claude" });
      if (R.p(0.3)) { add("chat.receipt", { id: mine.at(-1), state: "dropped", reason: "withdrawn" }); mine.pop(); }
      ev({ type: "model_prep", state: "failed", text: "no network", program: "claude" }); if (R.p(0.5)) ev({ type: "turn_error", code: "install", message: "no network" });
      ev({ type: "turn_finished", outcome: "error" }); waiting.push(...mine);
      if (R.p(0.3)) ev({ type: "model_prep", step: "back", model: "m" });
      if (R.p(0.5)) l.close();
      continue;
    }
    if (R.p(0.1)) { add("chat.receipt", { id: mine[0], state: "dropped", reason: "withdrawn" }); ev({ type: "turn_finished", outcome: "interrupted" }); continue; }
    if (R.p(0.3)) ev({ type: "model_prep", state: "load", text: "Starting", program: "claude" }), ev({ type: "model_prep", state: "ready", text: "Ready", program: "claude", ms: R.n(1, 99) });
    ev({ type: "turn_info", model: "m1", effort: "high" });
    const steers = [], guide = () => { const m = id("s"); add("chat.message", { id: m, author: "person", text: `guide ${m}`, steer: true }); const x = R.n(0, 9); if (x < 8) add("chat.receipt", { id: m, state: "delivered", turn_id: turn }); else if (x === 8) { add("chat.receipt", { id: m, state: "queued" }); waiting.push(m); } steers.push(m); };
    for (let s = R.n(0, R.p(0.1) ? 150 : 12), calls = []; s > 0; s--) {
      const what = R.n(0, 9);
      if (what < 3) { const c = id("c"); calls.push(c); ev({ type: "tool_call_started", call: c, tool: "terminal", name: "Bash", summary: R.of([`run ${c}`, "tool_call_finished", "turn_started", `"event":{"type":"tool_call_finished","call":"${c}"`]), input: "i".repeat(R.of([0, 10, 200, 201, 3000])) }); }
      else if (what < 6 && calls.length) { const c = calls.splice(R.n(0, calls.length - 1), 1)[0]; ev({ type: "tool_call_finished", call: c, status: "ok", duration_ms: 5, ...(R.p(0.9) ? { body: `"${c}"\n`.repeat(R.of([0, 3, 40, 900])) } : {}), ...(R.p(0.2) ? { diff: { path: "a.ts", lines: Array.from({ length: R.of([1, 200]) }, (_, n) => `+ ${n}`) } } : {}) }); }
      else if (what === 6) { const m = id("m"); ev({ type: "message_revised", message: m, revision: 1 }); for (let n = R.of([1, 2, 30]); n > 0; n--) ev({ type: "text_delta", message: m, revision: 1, text: `${m}.${n} ` }), R.p(0.08) && guide(); if (R.p(0.1)) ev({ type: "message_truncated", message: m, revision: 1 }); if (R.p(0.1)) { ev({ type: "message_revised", message: m, revision: 2 }); ev({ type: "text_delta", message: m, revision: 2, text: `again ${m}` }); } }
      else if (what === 7) guide();
      else if (what === 8) { const m = id("w"); add("chat.message", { id: m, author: "person", text: `later ${m}` }); add("chat.receipt", { id: m, state: "queued" }); if (R.p(0.2)) add("chat.receipt", { id: m, state: "dropped", reason: "withdrawn" }); else waiting.push(m); }
      else if (old1) { if (oldQ) open.delete(oldQ); oldQ = id("q"); const e = add("chat.ask", { text: `which ${oldQ}?`, turn_id: turn }); open.set(oldQ, { at: e.t, text: e.params.text }); }
      else { const q = id("q"); open.set(q, {}); add("chat.ask", { id: q, text: `which ${q}?`, turn_id: turn }); if (R.p(0.2)) { open.delete(q); add("chat.dismiss", { id: q }); } }
      if (R.p(0.1)) ev(R.of([{ type: "turn_usage", usage: { input_tokens: s, output_tokens: s } }, { type: "turn_usage" }, { type: "turn_info", model: `m${s}` }, { type: "turn_info", effort: "low" }, { type: "turn_meta", subject: `about ${s}` }, { type: "turn_meta", priority: "low" }, { type: "turn_speed", phase: "streaming", tokens: s }, { type: "turn_state", state: "running" }, { type: "attention", id: `a${s % 3}`, kind: "approval", state: R.of(["pending", "allowed"]), title: "may it?" }]));
      if (R.p(0.02)) ev({ type: "artifact", id: `f${R.n(1, 5)}`, kind: "code", title: "f", body: "text ".repeat(R.n(0, 1500)), ...(R.p(0.7) ? { path: "a/b.ts" } : {}) });
    }
    if (R.p(0.1)) add("chat.stop", { turn_id: turn });
    if (i < turns - 1 && R.p(0.95) || R.p(0.5)) ev({ type: "turn_finished", outcome: R.of(["completed", "completed", "interrupted"]) });
    // (a model's step back is written after its turn's end; and what's taken back then has receipts only)
    if (R.p(0.3)) { ev({ type: "model_prep", step: "back", model: "m" }); for (let n = R.n(0, 3); n > 0; n--) { const m = id("x"); add("chat.message", { id: m, author: "person", text: `not now ${m}` }); add("chat.receipt", { id: m, state: "dropped", reason: "withdrawn" }); } }
    if (R.p(0.4)) l.close();
  }
  return { waits: waiting, open: [...open].map(([id, q]) => ({ id, ...q })), old: old1 };
}
const eventsOf = (l) => l.after(0, 1e9);
/** the page's thread of these events */
const fold = (events) => new HostChats({ call: async () => ({}) }).fold(newThread("x", ""), structuredClone(events));

await part("random logs", async () => {
  const seeds = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: Number(process.env.RUNS ?? 100) }, (_, i) => i + Number(process.env.FROM ?? 1));
  const bad = { end: [], pages: [], brief: [], lead: [], thread: [], files: [], reach: 0, leads: 0, cutWords: 0, running: 0, quiet: 0 };
  for (const seed of seeds) {
    const R = dice(seed), l = newLog(), { waits, open, old } = live(l, R, R.n(2, 40)), all = eventsOf(l), size = (e) => Buffer.byteLength(J(e));
    for (let n = 0; n < 12; n++) {
      // ---- the last page, against the whole log looked through
      const after = R.p(0.6) ? 0 : R.n(0, l.last), before = R.p(0.5) ? undefined : R.n(1, l.last + 2), max = R.of([1, 2, 7, 50, 500, 5000]), bytes = R.of([1, 300, 5000, 60_000, 4e6]), short = R.p(0.5);
      const want = []; let room = bytes;
      for (const e of all.filter((e) => e.seq > after && e.seq < (before ?? Infinity)).map((e) => (short ? brief(e) : e)).reverse()) { room -= size(e); if (want.length && (room < 0 || want.length >= max)) break; want.unshift(e); }
      const page = l.end(after, max, bytes, before, short ? brief : undefined);
      if (J(page) !== J(want)) bad.end.push([seed, after, before, max, bytes, page.length, want.length]);
      // ---- its lead, and the thread of both beside the whole log's
      if (!page.length || page[0].seq === 1 || page.at(-1).seq !== l.last) continue;
      const first = page[0].seq, lead = await leadOf(l, page, first, waits, open);
      bad.reach++; bad.leads += lead.events.length;
      const seqs = lead.events.map((e) => e.seq);
      if (lead.cut || seqs.some((s, i) => s >= first || s <= (seqs[i - 1] ?? 0)) || lead.events.some((e) => J(e) !== J(brief(all[e.seq - 1])) && J(e) !== J(all[e.seq - 1]))) bad.lead.push([seed, first, seqs]);
      const got = fold([...lead.events, ...page]), whole = fold(short ? all.map(brief) : all), at = new Map(whole.entries.map((e, i) => [e.id ?? e.turn_id, [e, i]]));
      const why = [], here = new Set(page.map((e) => (e.params.event?.type === "turn_started" ? e.params.turn_id : e.method === "chat.message" ? e.params.id : ""))), have = new Map(got.entries.map((e) => [e.id ?? e.turn_id, e]));
      let was = -1;
      // (a file shown above the page and changed in it: its mark is in the turn above in the whole, here in the one that changed it)
      const early = new Set(all.slice(0, first - 1).filter((e) => e.params.event?.type === "artifact").map((e) => e.params.event.id));
      for (const t of got.entries) if (t.parts) t.parts = t.parts.filter((p) => p.kind !== "artifact" || !early.has(p.id));
      for (const t of whole.entries) if (t.parts) t.parts = t.parts.filter((p) => p.kind !== "artifact" || !early.has(p.id));
      for (const e of got.entries) {
        const id = e.id ?? e.turn_id, [w, i] = at.get(id) ?? [];
        if (!w) { why.push(["not in it", id]); continue; }
        if (i < was) why.push(["order", id]);
        was = i;
        // (guidance whose turn is all above the page: this fold takes it for a message that waits; its event says `steer`)
        if (e.kind === "user" && w.mode === "steer" && e.mode === "queued" && all.some((x) => x.params.id === id && x.params.steer)) continue;
        // (sent into turns that couldn't begin, and has run since: which of those named it is said by them, and they're above)
        if (e.kind === "user" && w.ran && w.in_turn !== w.ran && !e.in_turn && w.in_turn && !have.has(w.in_turn)) delete w.in_turn;
        if (e.kind === "user" ? same(e) !== same(w) : here.has(id) && J(e) !== J(w)) why.push(["differs", id, ...((a, b) => { let i = 0; while (a[i] === b[i]) i++; return [a.slice(Math.max(0, i - 60), i + 120), b.slice(Math.max(0, i - 60), i + 120)]; })(J(e), J(w))]);
        // (the turn it begins in: when it began, all its words that are here from their beginning, its tools that run)
        if (e.kind === "turn" && !here.has(id)) {
          if (e.started !== w.started) why.push(["began", id]);
          if (e.outcome !== w.outcome) why.push(["over", id, e.outcome, w.outcome]);
          // (one written anew on the page has the time of its first writing, which is above it)
          const said = (t) => t.parts.filter((p) => p.kind === "message").map(({ time: _, ...p }) => p), wt = said(w), gt = said(e);
          if (gt.length) bad.cutWords++;
          if (J(gt) !== J(wt.slice(wt.length - gt.length))) why.push(["words", id, J(gt).slice(0, 200)]);
          for (const [c, x] of Object.entries(w.tools)) { const y = e.tools[c]; if (!w.outcome && x.status === "running") { bad.running++; if (!y) why.push(["a tool that runs", id, c]); } if (y && J({ ...y, started: 0 }) !== J({ ...x, started: 0 })) why.push(["tool", id, c, J(y).slice(0, 200), J(x).slice(0, 200)]); }
        }
      }
      // (a page without an event of a turn may be in one all the same)
      const near = all.slice(0, first - 1).findLast((e) => e.method === "turn.event");
      if (runningTurn(got, "claude")?.turn_id !== runningTurn(whole, "claude")?.turn_id) why.push(["runs", runningTurn(got, "claude")?.turn_id, runningTurn(whole, "claude")?.turn_id]);
      if (!page.some((e) => e.method === "turn.event") && near && near.params.event.type !== "turn_finished") { bad.quiet++; if (!have.has(near.params.turn_id)) why.push(["the turn it's in", near.params.turn_id]); }
      // (what the page is about is there: its turns, their messages, what waits, what was asked)
      for (const e of page) if (e.method === "turn.event" && !have.has(e.params.turn_id)) why.push(["no turn", e.params.turn_id]);
      for (const e of got.entries) if (e.kind === "turn") for (const w of whole.entries) if (w.kind === "user" && w.ran === e.turn_id && !have.has(w.id)) why.push(["no message of", e.turn_id, w.id]);
      for (const m of waits) if (!have.has(m)) why.push(["waits", m]);
      for (const { id: q, text } of open) if (text === undefined ? J(got.asked?.[q]) !== J(whole.asked?.[q]) || !got.asked?.[q] : ![...lead.events, ...page].some((e) => e.method === "chat.ask" && e.params.text === text)) why.push(["asked", q]);
      // (what's true of a turn itself, however much of what it did is above; and the guidance it was given, where it went in)
      for (const e of got.entries) if (e.kind === "turn") {
        const w = at.get(e.turn_id)?.[0]; if (!w) continue;
        const own = ({ parts, tools, seq: _s, ...t }) => J([same(t), parts.find((p) => p.kind === "prep")]);
        if (own(e) !== own(w)) why.push(["the turn itself", e.turn_id, own(e).slice(0, 400), own(w).slice(0, 400)]);
        const line = (t, of) => t.parts.filter((p) => p.kind === "steer" || (p.kind === "message" && of.has(p.id))).map((p) => (p.kind === "steer" ? `steer ${p.id}` : `${p.id}: ${p.text}`)), its = new Set(e.parts.map((p) => p.id));
        if (!waits.some((m) => at.get(m)?.[0].ran === e.turn_id) && J(line(e, its)) !== J(line(w, its))) why.push(["guidance", e.turn_id, line(e, its), line(w, its)]);
      }
      if (why.length) bad.thread.push([seed, first, after, max, bytes, why.slice(0, 3)]);
    }
    // ---- all of it, from the end
    const back = []; for (let before; ;) { const p = l.end(0, R.of([1, 40, 500]), R.of([2000, 1e5]), before); if (!p.length) break; back.unshift(...p); before = p[0].seq; }
    if (J(back) !== J(all)) bad.pages.push(seed);
    // ---- in short, and the rest
    for (const e of all) {
      const s = brief(e), v = e.params.event ?? {}, x = s.params.event ?? {};
      if (x.input_left && (x.input !== v.input.slice(0, 200) || x.input_left !== v.input.length)) bad.brief.push([seed, e.seq, "input"]);
      const full = { ...x, ...(x.input_left ? { input: v.input } : {}), ...(x.body_left ? { body: v.body } : {}), ...(x.diff_left ? { diff: v.diff } : {}) };
      delete full.input_left;
      for (const k of ["body", "diff"]) if (`${k}_left` in x) { if (k in x || x[`${k}_left`] !== (k === "diff" ? J(v.diff) : v[k]).length) bad.brief.push([seed, e.seq, k]); delete full[`${k}_left`]; }
      const sorted = (o) => J(Object.entries(o).sort());
      if (sorted(full) !== sorted(v) || size(s) > 3000 && x.type?.startsWith("tool_") || J(l.pick([e.seq])[0]) !== J(e)) bad.brief.push([seed, e.seq]);
    }
    // ---- its files, asked for in the middle too
    const last = new Map(); for (const e of all) if (e.params.event?.type === "artifact") last.set(e.params.event.id, e.seq);
    const [f1, f2] = await Promise.all([l.files(100), l.files(100)]), want = [...last.values()].sort((a, b) => a - b);
    if (J(f1.map((e) => e.seq)) !== J(want) || J(f1) !== J(f2)) bad.files.push(seed);
    l.append("turn.event", { turn_id: "later", agent: "claude", event: { type: "artifact", id: "f1", kind: "code", title: "f", body: "", path: "a/b.ts" } });
    if ((await l.files(1))[0]?.seq !== l.last) bad.files.push([seed, "a later one"]);
  }
  const none = (x) => x.length === 0;
  ok(none(bad.end), "the last page: as the whole log looked through says, for any after, before, max and bytes", bad.end.slice(0, 5));
  ok(none(bad.pages), "pages from the end put together are the log", bad.pages.slice(0, 5));
  ok(none(bad.brief), "an event in short, with what chat.body has, is the event, and says how long what's left out is", bad.brief.slice(0, 5));
  ok(none(bad.files), "its files: the latest event of each, also asked for twice at once and after a later one", bad.files.slice(0, 5));
  ok(none(bad.lead), "a lead: events of the log before the page, each once, in order", bad.lead.slice(0, 3));
  ok(none(bad.thread), "the page's thread of a page and its lead has what the whole log's has: its turns, their messages and when they began, words whole, tools that run, what waits, what was asked", bad.thread.slice(0, 4));
  ok(process.env.SEED || process.env.RUNS || (bad.reach > 200 && bad.cutWords > 20 && bad.running > 20 && bad.quiet > 5), `(looked at: ${bad.reach} pages with ${bad.leads} events of lead, ${bad.cutWords} turns begun above the page with words, ${bad.running} tools running there, ${bad.quiet} in a turn that none of its events tells)`);
});

await part("a turn far longer than a page", async () => {
  const l = newLog(), ev = (event, more = {}) => l.append("turn.event", { turn_id: "long", agent: "claude", event, ...more });
  for (let i = 0; i < 300; i++) l.append("chat.notice", { text: `n${i}` });
  l.append("chat.message", { id: "ask", author: "person", text: "Do all of it", turn_id: "long" });
  ev({ type: "turn_started" }, { messages: ["ask"] });
  ev({ type: "tool_call_started", call: "bg", tool: "terminal", name: "Bash", summary: "a server", input: "x".repeat(5000) });
  for (let i = 0; i < 4000; i++) { ev({ type: "tool_call_started", call: `c${i}`, tool: "terminal", name: "Bash", summary: "s", input: "y".repeat(500) }); ev({ type: "tool_call_finished", call: `c${i}`, status: "ok", body: "z".repeat(500) }); }
  const page = l.end(0, 500, 4e6, undefined, brief), t0 = performance.now(), lead = await leadOf(l, page, page[0].seq, [], []), took = performance.now() - t0;
  ok(J(lead.events.map((e) => e.params.event?.type ?? e.method)) === J(["chat.message", "turn_started", "tool_call_started"]) && lead.events[2].params.event.input_left === 5000 && !lead.cut, "8,000 events into a turn: what was asked, when it began, and the tool that has run since", lead.events.map((e) => e.seq));
  ok(took < 2000, `…found in ${took.toFixed(0)} ms`);
  // (counted by how often other work gets its turn, not by a clock: a fast machine reads it all in some milliseconds)
  let ran = 0, reads = true; const other = () => { ran++; if (reads) setImmediate(other); }; setImmediate(other); const n = await leadOf(l, page, page[0].seq, ["never there"], []); reads = false;
  ok(n.events.length === 3 && ran >= 5, "one looked for that isn't in the log: all of it is read, the host's other work going on", [n.events.length, ran]);
  // (hours of a turn: what it says of itself, again and again)
  const h = newLog(), hev = (event, more = {}) => h.append("turn.event", { turn_id: "h", agent: "claude", event, ...more });
  h.append("chat.message", { id: "ask", author: "person", text: "Do all of it", turn_id: "h" }); hev({ type: "turn_started" }, { messages: ["ask"] });
  for (let i = 0; i < 4000; i++) { hev({ type: "tool_call_started", call: `c${i}`, tool: "terminal", name: "Bash", summary: "s" }); hev({ type: "tool_call_finished", call: `c${i}`, status: "ok" }); hev({ type: "turn_usage", usage: { input_tokens: i, output_tokens: i } }); hev({ type: "turn_info", model: "m", effort: "high" }); }
  for (let i = 0; i < 20; i++) hev({ type: "thinking_delta", text: "hm " });
  const hp = h.end(0, 10, 4e6), hl = await leadOf(h, hp, hp[0].seq, [], []);
  ok(J(hl.events.map((e) => e.params.event?.type ?? e.method)) === J(["chat.message", "turn_started", "turn_usage", "turn_info"]) && hl.events[2].params.event.usage.input_tokens === 3999, "16,000 events into a turn that says 8,000 times what it has used and with what: the latest of each", hl.events.length);
  // (words that go on for longer than a lead holds)
  const w = newLog(), say = (event) => w.append("turn.event", { turn_id: "t", agent: "claude", event });
  say({ type: "turn_started" }); say({ type: "message_revised", message: "m", revision: 1 });
  for (let i = 0; i < 200; i++) say({ type: "text_delta", message: "m", revision: 1, text: "w".repeat(4000) });
  const p1 = w.end(0, 100, 4e6), a = await leadOf(w, p1, p1[0].seq, [], []), p2 = w.end(0, 5, 4e6), b = await leadOf(w, p2, p2[0].seq, [], []);
  ok(a.events.length === 102 && !a.cut, "a message's words before the page, whole", [a.events.length, a.cut]);
  ok(b.events.length === 1 && b.cut && 195 * 4000 > WORDS_BYTES, "…or none of them where that's too much, and it says so", [b.events.length, b.cut]);
  const z = newLog(), sayZ = (event) => z.append("turn.event", { turn_id: "t", agent: "claude", event });
  sayZ({ type: "turn_started" }); sayZ({ type: "message_revised", message: "m", revision: 1 });
  for (let i = 0; i < 100; i++) sayZ({ type: "text_delta", message: "m", revision: 1, text: "文".repeat(2000) });
  const y = await leadOf(z, z.end(0, 1, 1), z.last, [], []);
  ok(y.cut && y.events.length === 1, "…counted in bytes, whatever they're written in", [y.events.length, Buffer.byteLength(J(y.events))]);
  const m = newLog(), ids = Array.from({ length: 60 }, (_, i) => `big${i}`);
  for (const id of ids) { m.append("chat.message", { id, author: "person", text: "文".repeat(20_000) }); m.append("chat.receipt", { id, state: "queued" }); }
  m.append("chat.notice", { text: "end" });
  const c = await leadOf(m, m.end(0, 1, 1), m.last, ids, []), bytes = Buffer.byteLength(J(c.events));
  ok(c.cut && bytes < LEAD_BYTES * 1.1 && c.events.at(-1).params.id === "big59", "many long messages that wait: the latest, as many as fit, and it says that there are more", [c.events.length, bytes]);
});

await part("the verbs", async () => {
  const verbs = new VerbTable(), ctx = { peer: { kind: "browser" } }, dir = join(home, "chats");
  const make = () => new Chats({ dir, claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "x" }, codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: [] }, onEvent() {}, onList() {} });
  let C = make(); registerChatVerbs(verbs, C);
  const ask = async (m, p) => { const r = await verbs.call(m, p, ctx); return r.result ?? r; };
  const id = C.create("claude", "long").id, l = C.get(id);
  for (let i = 0; i < 1300; i++) l.append("turn.event", { turn_id: "old", agent: "claude", event: i ? { type: "tool_call_finished", call: `c${i}`, status: "ok", body: "b".repeat(i) } : { type: "turn_started" } });
  // (asked as every page before this one asks)
  const plain = await ask("chat.events", { conversation: id, after: 700, max: 40 });
  ok(J(plain) === J({ events: eventsOf(l).slice(700, 740), last: l.last }), "asked as before: answered as before, nothing left out and nothing beside it", Object.keys(plain));
  const odd = await ask("chat.events", { conversation: id, after: 0, max: 3, end: false, brief: false, before: 10, waiting: true });
  ok(J(odd) === J({ events: eventsOf(l).slice(0, 3), last: l.last }), "…and with end and brief false");
  const end = await ask("chat.events", { conversation: id, after: 0, end: true, brief: true, max: 30 });
  ok(end.events.length === 30 && end.events.at(-1).seq === l.last && end.brief === true && end.last === l.last && end.lead?.[0]?.params.event.type === "turn_started" && end.events[0].params.event.body_left > 1000, "the end, in short, with its lead", [end.events?.length, end.lead?.length]);
  const near = await ask("chat.events", { conversation: id, after: l.last - 10, end: true, max: 30 });
  ok(near.events.length === 10 && !("lead" in near), "nothing between what the page has and the end: no lead", Object.keys(near));
  const up = await ask("chat.events", { conversation: id, after: 0, end: true, before: end.events[0].seq, max: 30 });
  ok(up.events.at(-1).seq === end.events[0].seq - 1 && up.events.length === 30 && !!up.lead, "…and those before it");
  const body = await ask("chat.body", { conversation: id, seq: end.events[0].seq });
  ok(J(body.event) === J(eventsOf(l)[end.events[0].seq - 1]), "chat.body: that event, whole");
  ok((await ask("chat.events", { conversation: id, after: 0, brief: true, max: 5000 })).events.length === l.last, "in short, more at once");
  for (const [what, m, p] of [["an event it doesn't have", "chat.body", { seq: l.last + 1 }], ["no event", "chat.body", {}], ["before: 0", "chat.events", { end: true, before: 0 }], ["5,000 of them whole", "chat.events", { max: 5000 }], ["about: not a list of ids", "chat.events", { end: true, about: ["a b"] }], ["another conversation", "chat.files", { conversation: "aaaaaaaaaaaaaaaa" }]]) {
    const r = await verbs.call(m, { conversation: id, ...p }, ctx);
    ok(r.error?.code === ERR.BAD_PARAMS, `${what}: refused`, r);
  }
  // ---- messages a page isn't sure of: asked about by their ids
  C.send(id, { id: "far", text: "quick one" }); await until(() => !C.isRunning(id)); C.withdraw(id, "back");
  for (let i = 0; i < 900; i++) l.append("chat.notice", { text: `m${i}` });
  const sure = (p) => ask("chat.events", { conversation: id, end: true, brief: true, max: 50, ...p }), has = (r, m, x) => !!r.lead?.some((e) => e.method === m && e.params.id === x);
  const s1 = await sure({ after: 0, about: ["far", "never", "back"] });
  ok(J(s1.had) === J(["far", "back"]) && has(s1, "chat.message", "far") && has(s1, "chat.receipt", "back") && !J(s1.lead).includes('"never"'), "messages a page asks about: which it has or were taken back, with what the log says of them, and by that which never came", [s1.had, s1.lead?.length]);
  const s2 = await sure({ after: l.last, about: ["far", "never"] }), s3 = await sure({ after: l.last, about: ["never"] });
  ok(J([s2.had, s2.events]) === J([["far"], []]) && has(s2, "chat.message", "far") && s2.lead.every((e) => e.params.id === "far") && J(s3) === J({ events: [], last: l.last, brief: true, had: [] }), "…also with nothing new", [s2.had, s2.lead?.length, Object.keys(s3)]);
  // ---- a conversation made elsewhere, moved here whole: its log isn't read through as it comes
  const from = join(home, "taken"), at = Date.now(), meta = { id: "taken".padEnd(16, "a"), title: "taken over", agent: "claude", created: at, updated: at, log: 1, session: randomUUID(), started: true }, t = new ConversationLog(from, meta);
  t.append("chat.message", { id: "m1", author: "person", text: "there", turn_id: "o1" }); t.append("turn.event", { turn_id: "o1", agent: "claude", event: { type: "turn_started" }, messages: ["m1"] }); t.append("turn.event", { turn_id: "o1", agent: "claude", event: { type: "turn_finished", outcome: "completed" } }); t.close();
  C.adopt(from, meta, 0);
  const took = await ask("chat.events", { conversation: meta.id, end: true, max: 1, about: ["m1", "never"] }), all3 = await ask("chat.events", { conversation: meta.id, end: true, max: 9, about: ["m1", "never"] });
  ok(J(took.had) === J(["m1"]) && has(took, "chat.message", "m1") && J(all3.had) === J(["m1"]) && !has(all3, "chat.message", "m1"), "…in a conversation made elsewhere, as it has just been taken over", [took, all3]);
  // (which it has is what its whole log says: also of those after the page, and of more than a lead holds)
  const made = (name, n, text) => {
    const from = join(home, name), id = name.padEnd(16, "a"), t = new ConversationLog(from, { ...meta, id, session: randomUUID() }), ids = Array.from({ length: n }, (_, i) => `m${i + 1}`);
    for (const m of ids) { t.append("chat.message", { id: m, author: "person", text, turn_id: `o${m}` }); t.append("turn.event", { turn_id: `o${m}`, agent: "claude", event: { type: "turn_started" }, messages: [m] }); t.append("turn.event", { turn_id: `o${m}`, agent: "claude", event: { type: "turn_finished", outcome: "completed" } }); }
    t.close(); C.adopt(from, { ...meta, id }, 0);
    return { id, ids };
  };
  const two = made("two", 2, "there"), many = made("many", 36, "x".repeat(60_000));
  const early = { conversation: two.id, end: true, before: 4, max: 3, about: [...two.ids, "never"] }, full = { conversation: many.id, end: true, max: 1, about: [...many.ids, "never"] };
  const early1 = await ask("chat.events", early), full1 = await ask("chat.events", full);
  ok(J(early1.had) === J(two.ids) && J(early1.events.map((e) => e.seq)) === "[1,2,3]", "…asked for the events before a later message: that one is known too", early1);
  ok(J(full1.had) === J(many.ids) && full1.cut === true && full1.lead.filter((e) => e.method === "chat.message").length < 36, "…with more than a lead holds: all of them are known, and the lead says it's cut", [full1.had, full1.cut]);
  // ---- a message that waits, far above the end; and still after a restart
  C.send(id, { id: "run", text: "slower one" });
  await until(() => C.isRunning(id));
  C.send(id, { id: "wait", text: "and then this" });
  for (let i = 0; i < 700; i++) l.append("chat.notice", { text: `n${i}` });
  const w = await ask("chat.events", { conversation: id, after: 0, end: true, brief: true, max: 100 });
  ok(w.lead?.some((e) => e.method === "chat.message" && e.params.id === "wait") && w.lead.some((e) => e.method === "chat.receipt" && e.params.id === "wait" && e.params.state === "queued"), "a message that waits, 700 events up: beside the end, with what became of it", w.lead?.map((e) => [e.method, e.params.id]));
  C.stopAll();
  const verbs2 = new VerbTable(), D = make(); D.paused = "not yet"; registerChatVerbs(verbs2, D);
  const again = await verbs2.call("chat.events", { conversation: id, after: 0, end: true, brief: true, max: 5 }, ctx), waits = D.waitingIds(id);
  const sure2 = await verbs2.call("chat.events", { conversation: id, after: 0, end: true, brief: true, max: 1, about: ["far", "never", "back"] }, ctx), sure3 = await verbs2.call("chat.events", { conversation: id, after: l.last, end: true, about: ["back"] }, ctx);
  const early2 = (await verbs2.call("chat.events", early, ctx)).result, full2 = (await verbs2.call("chat.events", full, ctx)).result;
  ok(J(early2) === J(early1) && J(full2) === J(full1), "one made elsewhere answers the same after a restart", [early2, full2.had]);
  ok(J(sure2.result.had) === J(["far", "back"]) && [sure2, sure3].every((r) => r.result.lead?.some((e) => e.method === "chat.receipt" && e.params.id === "back" && e.params.reason === "withdrawn")), "one taken back before it came is known after a restart too, with its receipt", [sure2.result, sure3.result].map((r) => [r.had, r.lead?.map((e) => [e.method, e.params.id])]));
  ok(waits.includes("wait") && waits.every((x) => again.result.lead.some((e) => e.method === "chat.message" && e.params.id === x)), "…and as the host has started again", [waits, again.result?.lead?.map((e) => [e.seq, e.method, e.params.id])]);
  D.stopAll();
});
done();
