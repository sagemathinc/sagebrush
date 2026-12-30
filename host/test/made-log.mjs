// Conversations made up at random, for tests that hold a part of a chat against all of it (host/test/test-chat-end.mjs,
// web/workspace/hostlink/test-long-chat.mjs).
/** the same numbers for the same seed */
export const dice = (seed) => { let s = seed >>> 0; const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; return { n: (a, b) => a + Math.floor(next() * (b - a + 1)), p: (x) => next() < x, of: (l) => l[Math.floor(next() * l.length)] }; };

/** A conversation as a host logs one: turns with tools (several at once, some with much output), words in pieces, guidance,
 *  messages that wait and are given later, questions with ids and their answers, some taken back, a turn stopped or cut
 *  off; one taken back as its turn begins; a turn that couldn't begin (its program isn't there), whose message is tried
 *  again later; guidance in the middle of a message; and, with `old`, questions from before they had ids. What's open at its
 *  end: the messages that wait, and the questions. */
export function live(l, R, turns) {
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
      if (R.p(0.02)) { const n = R.n(1, 5); ev({ type: "artifact", id: `f${n}`, kind: "code", title: "f", body: "text ".repeat(R.n(0, 1500)), ...(n > 2 ? { path: `a/${n}.ts` } : {}) }); }
    }
    if (R.p(0.1)) add("chat.stop", { turn_id: turn });
    if (i < turns - 1 && R.p(0.95) || R.p(0.5)) ev({ type: "turn_finished", outcome: R.of(["completed", "completed", "interrupted"]) });
    // (a model's step back is written after its turn's end; and what's taken back then has receipts only)
    if (R.p(0.3)) { ev({ type: "model_prep", step: "back", model: "m" }); for (let n = R.n(0, 3); n > 0; n--) { const m = id("x"); add("chat.message", { id: m, author: "person", text: `not now ${m}` }); add("chat.receipt", { id: m, state: "dropped", reason: "withdrawn" }); } }
    if (R.p(0.4)) l.close();
  }
  return { waits: waiting, open: [...open].map(([id, q]) => ({ id, ...q })), old: old1 };
}
