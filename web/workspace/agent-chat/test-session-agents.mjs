// ci: web-runner order=373 runner=bun
// Two tabs of one browser, each paired with an agent of its own, over the one store of chats (web/workspace/agent-chat/
// session.ts, thread-merge.ts, thread-store.ts), in simulated time: a message queued for one agent never goes to the other,
// however long that one is lost, or closed, or about to begin; only its own log says that it hasn't gone; what no one will
// send says so and is the person's to send or remove; and tabs with nothing running write nothing.
//   bun web/workspace/agent-chat/test-session-agents.mjs [random plans] [first seed]
const { ChatSession, HELD_MS } = await import("./session.ts");
const { ChatStore, memoryBackend, LIVE_PREFIX } = await import("./thread-store.ts");

const results = [];
const check = (ok, what, detail) => { results.push([!!ok, what]); if (!ok) console.log("FAIL", what, JSON.stringify(detail)?.slice(0, 900)); };

// (the timers, run by hand)
let now = 0, timerId = 0, timers = new Map();
const immediate = globalThis.setImmediate;
globalThis.setTimeout = (f, ms = 0) => (timers.set(++timerId, { at: now + ms, f }), timerId);
globalThis.clearTimeout = (i) => void timers.delete(i);
Date.now = () => 1e12 + now;
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => immediate(r)); };
const pass = async (ms, each) => {
  const end = now + ms;
  await settle();
  for (;;) {
    let next;
    for (const [i, x] of timers) if (x.at <= end && (!next || x.at < next[1].at)) next = [i, x];
    if (!next) break;
    timers.delete(next[0]);
    now = Math.max(now, next[1].at);
    next[1].f();
    await settle();
    each?.();
  }
  now = end;
};

const browser = () => {
  const db = memoryBackend(), kv = new Map(), ears = new Set();
  const local = { getItem: (k) => kv.get(k) ?? null, setItem: (k, v) => void kv.set(k, String(v)), removeItem: (k) => void kv.delete(k), key: (i) => [...kv.keys()][i] ?? null, get length() { return kv.size; } };
  const E = { db, kv, writes: 0 };
  E.open = async (name, { saved, demo } = {}) => {
    const dead = new Promise(() => {}), tab = { name, pairing: null, demos: [] }, on = (f) => (...a) => (tab.dead ? dead : f(...a));
    const st = (tab.st = await ChatStore.open({
      backend: { kind: "memory", all: on(db.all), get: on(db.get), meta: on(db.meta), update: on((ids, f) => db.update(ids, (c) => { const r = f(c); E.writes += r.put.length; return r; })) },
      channel: { post: (m) => { for (const e of ears) if (e.tab !== tab && !e.tab.gone) e.f(structuredClone(m)); }, listen: (f) => void ears.add({ tab, f }) }, local, tab: name,
    }));
    const others = st.liveElsewhere();
    tab.s = new ChatSession({
      load: () => st.loaded, elsewhere: () => st.liveElsewhere(), pairing: () => tab.pairing, mayDemo: (t) => !!t.openModel, inPage: (t) => !!t.openModel, emitted() {}, changed() {}, notSent: (w) => (tab.notSent = w),
      localAgent: (id) => (tab.s?.state.threads.find((t) => t.id === id)?.openModel ? "Model" : null),
      demo: (prompt, emit) => { let done; const d = { prompt, emit, interrupt() {}, answer() {}, done: new Promise((r) => (done = r)), end() { emit({ type: "turn_finished", outcome: "completed" }); done(); } }; tab.demos.push(d); return d; },
      store: (x) => { if (tab.gone) return; st.setLive(x.threads.flatMap((t) => (tab.s.isRunning(t) ? [t.id, ...tab.s.turnsHere(t)] : []))); saved?.(tab, x); st.save(x); },
    });
    st.handlers({ changed: (i, r) => { if (!tab.gone) tab.s.merged(i, r); } });
    st.attach(tab.s.state);
    tab.s.endInterrupted((id) => others.has(id));
    tab.t = (text = "m1") => tab.s.state.threads.find((t) => t.entries.some((e) => e.text === text));
    tab.msg = (text) => tab.t(text)?.entries.find((e) => e.text === text);
    /** The tab closed; what it was writing isn't written. */
    tab.close = () => { tab.agent?.gone(); st.pagehide(); tab.dead = tab.gone = true; };
    return tab;
  };
  return E;
};
/** An agent that keeps a log (`instance` null: it keeps none), connected to one tab at a time. */
const agent = (name, instance) => {
  const A = { name, instance, log: [], turn: null, inbox: [], n: 0, got: [], delay: 0, mute: false };
  let seq = 0;
  const write = (method, params) => { const e = { seq: ++seq, method, params }; A.log.push(e); return e; };
  const down = (method, params) => { const p = A.pair; setTimeout(() => p && p.tab.pairing === p && !p.tab.gone && p.tab.s.onAgent(method, structuredClone(params), p), 5); };
  A.say = (event) => { const e = write("turn.event", { conversation: A.turn.C, turn_id: A.turn.id, ...(A.turn.of ? { in_reply_to: A.turn.of } : {}), event }); down("turn.event", { ...e.params, seq: e.seq }); };
  const start = (m) => { A.turn = { id: `${A.ids ?? name}-T${++A.n}`, C: m.conversation, of: m.id }; A.say({ type: "turn_started" }); const { id } = A.turn, says = () => { if (A.turn?.id !== id) return; A.say({ type: "message_revised", message: "m", revision: 1 }); A.say({ type: "text_delta", message: "m", revision: 1, text: "answer to " + m.text }); }; if (A.thinks) setTimeout(says, A.thinks); else says(); };
  A.finish = () => { A.say({ type: "turn_finished", outcome: "completed" }); A.turn = null; if (A.inbox.length) start(A.inbox.shift()); };
  const hears = (m, p) => {
    if (m === "chat.message") { A.got.push(p.text); write("chat.message", p); if (A.turn) A.inbox.push(p); else setTimeout(() => (A.turn ? A.inbox.push(p) : start(p)), A.delay); }
    if (m === "chat.interrupt" && A.turn) A.finish();
    if (m === "chat.resume" && !A.mute) {
      const same = !p.instance || p.instance === A.instance, events = A.log.filter((e) => e.params.conversation === p.conversation && (!same || e.seq > p.after));
      down("chat.replay", { conversation: p.conversation, instance: A.instance, last: events.at(-1)?.seq ?? 0, ...(same ? {} : { reset: true }), ...(A.older ? {} : { running: A.turn?.C === p.conversation ? [A.turn.id] : [] }), events, done: true });
    }
  };
  A.connect = (tab) => {
    const p = (A.pair = { tab, state: "granted", link: null, hello: { agent: { name }, features: [...(A.instance ? ["chat.resume"] : []), "chat.steer"], ...(A.instance ? { log: { instance: A.instance } } : {}) }, notify: (m, q) => p.notifyWhy(m, q) === "ok",
      notifyWhy: (m, q) => { if (p.state !== "granted") return "closed"; setTimeout(() => hears(m, structuredClone(q)), 5); return "ok"; } });
    tab.pairing = p;
    tab.agent = A;
    tab.s.resume();
  };
  A.gone = () => { if (A.pair) A.pair.state = "closed"; };
  A.drop = () => { const p = A.pair; A.gone(); p.tab.s.endLive(true); p.tab.pairing = null; };
  /** The agent starts again: another run, with no log. */
  A.again = (run) => { A.instance = run; A.log = []; seq = 0; A.turn = null; A.inbox = []; };
  return A;
};
const R1 = "1".repeat(16), R2 = "2".repeat(16), R3 = "3".repeat(16);
/** Tab A with one agent, m1 running there; tab B, on a chat of its own, with the other. */
const two = async (o = {}) => {
  now = 0; timers = new Map();
  const E = browser(), c1 = agent("Claude", R1), c2 = agent(o.same ? "Claude" : "Other agent", o.nolog ? null : R2), a = await E.open("A", o);
  if (o.same) c2.ids = "Its";
  c1.connect(a);
  a.s.submit("m1", "sent");
  await pass(600);
  const b = await E.open("B", o);
  if (o.other !== false) { b.s.newThread(); c2.connect(b); }
  await pass(1000);
  return { E, c1, c2, a, b };
};
const kept = (t) => t.entries.map((e) => e.text ?? `${e.turn_id}:${e.outcome ?? (e.away ? "away" : "running")}`);

// ---- the first agent lost, and back after a while: its queued message goes to it, once, and never to the other
for (const gap of [0, 100, 1000, 2000, 2500, 3000, 3500, 5000, 40_000]) for (const over of [true, false]) {
  const { E, c1, c2, a, b } = await two();
  a.s.submit("m2 for Claude", "queued");
  await pass(over ? 1000 : 50);
  c1.drop();
  await pass(gap);
  // (its turn went on, or ended, meanwhile)
  if (over) { c1.pair = null; c1.finish(); }
  c1.connect(a);
  await pass(4000);
  if (!over) { c1.finish(); await pass(4000); }
  check(c1.got.join() === "m1,m2 for Claude" && !c2.got.length && b.msg("m2 for Claude").mode === "sent", `lost for ${gap} ms, its turn ${over ? "over" : "going on"}: the message goes to its own agent, once`, { c1: c1.got, c2: c2.got });
  while (c1.turn) { c1.finish(); await pass(500); }
  await pass(100_000);
  const n = E.writes;
  await pass(10_000);
  check(E.writes === n && JSON.stringify(a.t()) === JSON.stringify(b.t()), `…and both tabs have one copy, written no more (${gap} ms)`, { n: E.writes - n, a: a.t(), b: b.t() });
}

// ---- one tab's connection lost, and its attempts to connect again that fail, while an agent works in the other tab: that
// one's turn goes on, and the message that waits for its end waits (both agents of one name). The other tab gone without a word, it ends
for (const nolog of [true, false]) for (const gone of [false, true]) {
  const { c1, c2, a, b } = await two({ nolog, same: true }), how = `${nolog ? "an agent without a log" : "one with a log"}${gone ? ", its tab gone since" : ""}`;
  b.s.submit("m9", "sent");
  await pass(600);
  b.s.submit("m10", "queued");
  await pass(600);
  c1.drop();
  for (let i = 0; i < 3; i++) { await pass(1000); a.s.endLive(false); }
  await pass(3000);
  const there = [a, b].map((x) => x.t("m9").entries.filter((e) => e.kind === "turn").map((e) => e.outcome ?? (e.away ? "away" : "running")).join());
  check(c2.got.join() === "m9" && b.s.isRunning(b.t("m9")) && there.join(" ") === "running running" && b.msg("m10").mode === "queued", `another tab's connection lost: the turn goes on, and what waits for its end waits (${how})`, { got: c2.got, there, e: b.msg("m10") });
  if (gone) {
    b.dead = b.gone = true;
    await pass(300_000);
    const t = a.t("m9").entries.find((e) => e.kind === "turn");
    check(nolog ? t.outcome === "interrupted" : t.outcome || t.away, `…it is no longer said to run (${how})`, t);
  } else {
    c2.finish();
    await pass(3000);
    check(c2.got.join() === "m9,m10", `…and goes once that turn has ended, once (${how})`, c2.got);
  }
}

// …and as it connects again: its agent's log says nothing of the other tab's turn, which goes on
for (const nolog of [true, false]) for (const wait of [100, 1000, 5000]) for (const failed of [0, 2]) for (const older of [false, true]) for (const gone of [false, true]) {
  const { c1, c2, a, b } = await two({ nolog, same: true }), how = `${nolog ? "an agent without a log" : "one with a log"}, after ${wait} ms, ${failed} attempts failed${older ? ", the first an older agent, which doesn't say what it runs" : ""}${gone ? ", the other tab gone since" : ""}`;
  c1.older = older;
  b.s.submit("m9", "sent");
  await pass(600);
  b.s.submit("m10", "queued");
  await pass(600);
  c1.drop();
  for (let i = 0; i < failed; i++) { await pass(wait); a.s.endLive(false); }
  await pass(wait);
  c1.connect(a);
  await pass(3000);
  const there = [a, b].map((x) => x.t("m9").entries.filter((e) => e.kind === "turn").map((e) => e.outcome ?? (e.away ? "away" : "running")).join());
  check(c2.got.join() === "m9" && c1.got.join() === "m1" && b.s.isRunning(b.t("m9")) && there.join(" ") === "running running" && b.msg("m10").mode === "queued", `another tab connected again: the turn goes on, and what waits for its end waits (${how})`, { got: c2.got, there, e: b.msg("m10") });
  if (gone) {
    b.dead = b.gone = true;
    await pass(300_000);
    const t = a.t("m9").entries.find((e) => e.kind === "turn");
    check((t.outcome || t.away) && !a.s.turnsHere(a.t("m9")).length, `…it is no longer said to run (${how})`, { t, here: a.s.turnsHere(a.t("m9")) });
    continue;
  }
  c2.finish();
  await pass(3000);
  check(c2.got.join() === "m9,m10" && c1.got.join() === "m1", `…and goes once that turn has ended, once, to its own agent (${how})`, { c1: c1.got, c2: c2.got });
}

// ---- both tabs in ONE chat, each with an agent of one name, each at work there: what one agent runs, its end, or its lost
// connection, says nothing of the other's turn
const shared = async (log1, log2) => {
  now = 0; timers = new Map();
  const E = browser(), c1 = agent("Claude", log1 ? R1 : null), c2 = agent("Claude", log2 ? R2 : null);
  c2.ids = "Its";
  const a = await E.open("A");
  c1.connect(a);
  a.s.submit("hello", "sent");
  await pass(600);
  c1.finish();
  await pass(600);
  const b = await E.open("B");
  c1.got.length = 0;
  c2.connect(b);
  await pass(1000);
  return { E, c1, c2, a, b, turn: (x, id) => { const t = x.t("hello").entries.find((e) => e.turn_id === id); return t && (t.outcome ?? (t.away ? "away" : "running")); } };
};
for (const log1 of [true, false]) for (const log2 of [true, false]) for (const lost of [0, 1200]) for (const first of ["A", "B", "gone"]) {
  const { c1, c2, a, b } = await shared(log1, log2), how = `${log1 ? "a log" : "no log"} here, ${log2 ? "one" : "none"} there${lost ? ", the connection here lost and back" : ""}, ${first === "gone" ? "the other tab gone" : `the turn in ${first} ends first`}`;
  a.s.submit("m1", "sent");
  await pass(600);
  b.s.submit("m2", "sent");
  await pass(600);
  if (lost) { c1.drop(); await pass(lost); c1.connect(a); await pass(1000); }
  if (first === "gone") { b.dead = b.gone = true; await pass(1000); c1.finish(); }
  else if (first === "A") { c1.finish(); await pass(1000); c2.finish(); } else { c2.finish(); await pass(1000); c1.finish(); }
  await pass(first === "gone" ? 300_000 : 1000);
  const t = a.t("m1"), was = { running: a.s.isRunning(t), here: a.s.turnsHere(t), open: t.entries.filter((e) => e.kind === "turn" && !e.outcome && !e.away).length };
  check(!was.running && !was.here.length && !was.open, `one chat in two tabs: with both turns over, nothing is said to run (${how})`, was);
  // (a turn of an agent with a log, its tab gone, is away, and stays so for one without a log: no log says how it went)
  if (first === "gone" && lost && log2 && !log1) continue;
  a.s.submit("m3", "queued");
  await pass(3000);
  check(c1.got.join() === "m1,m3" && c2.got.join() === "m2", `…and the next message goes at once (${how})`, { c1: c1.got, c2: c2.got });
}
for (const log1 of [true, false]) for (const log2 of [true, false]) for (const at of [100, 500, 1900, 2500]) {
  const { c1, c2, a, b, turn } = await shared(log1, log2), how = `${log1 ? "a log" : "no log"} here, ${log2 ? "one" : "none"} there, lost after ${at} ms`;
  b.s.submit("m1", "sent");
  await pass(600);
  b.s.submit("m2", "queued");
  await pass(600);
  c1.delay = 2000;
  a.s.submit("m3", "sent");
  await pass(at);
  const id = c2.turn.id, here = a.s.turnsHere(a.t("m1"));
  c1.drop();
  await pass(3000);
  check(!here.includes(id) && turn(b, id) === "running" && turn(a, id) === "running" && c2.got.join() === "m1", `one chat in two tabs: a message sent here, its turn still to begin, doesn't make the other tab's turn this one's (${how})`, { here, a: turn(a, id), b: turn(b, id), got: c2.got });
  c2.finish();
  await pass(3000);
  check(c2.got.join() === "m1,m2", `…and what waits there goes once that turn has ended (${how})`, c2.got);
}

// …also while the agent has said no more of its turn than that it began, a message waiting behind it: a tab that fails to
// connect again, or one opened just then, leaves it alone
for (const log1 of [true, false]) for (const log2 of [true, false]) for (const how of ["fails", "opened"]) {
  const { E, c1, c2, a, b, turn } = await shared(log1, log2), what = `${log1 ? "a log" : "no log"} here, ${log2 ? "one" : "none"} there, ${how === "fails" ? "an attempt to connect here fails" : "a tab opened"}`;
  c1.drop();
  await pass(500);
  c2.delay = 500;
  c2.thinks = 5000;
  b.s.submit("m1", "sent");
  await pass(100);
  b.s.submit("m2", "queued");
  await pass(1400);
  const c = how === "fails" ? a : await E.open("C");
  a.s.endLive(false);
  await pass(2000);
  const id = c2.turn.id;
  check(turn(b, id) === "running" && turn(c, id) === "running" && c2.got.join() === "m1", `one chat in two tabs: a turn that has only begun goes on (${what})`, { b: turn(b, id), c: turn(c, id), got: c2.got });
}

// …and in random plans: messages sent and queued in both, turns that begin late, go on and end, connections lost for a while
// and attempts that fail. After every step each tab says it runs its own agent's turns alone; no turn ends before its agent
// ends it, unless its own connection was lost; nothing is sent twice, or into a turn; and at the end nothing runs or waits
//   bun web/workspace/agent-chat/test-session-agents.mjs [plans] [first seed]
const PLANS = Number(process.argv[2] ?? 400), FIRST = Number(process.argv[3] ?? 1), wrong = new Map();
for (let seed = FIRST; seed < FIRST + PLANS; seed++) {
  let x = seed * 2654435761;
  const rnd = () => { x = (x + 0x6d2b79f5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)], log1 = rnd() < 0.5, log2 = rnd() < 0.5, plan = [];
  const { c1, c2, a, b } = await shared(log1, log2), sides = [{ c: c1, tab: a, n: "A" }, { c: c2, tab: b, n: "B" }];
  const bad = (what, detail) => { const w = wrong.get(what); if (w) w.n++; else wrong.set(what, { n: 1, seed, log1, log2, detail, plan: plan.join(" ") }); return true; };
  // (the turns whose agent lost its connection meanwhile: what the page says of those is its own guess)
  const cut = new Set(), turns = (tab) => tab.t("hello").entries.filter((e) => e.kind === "turn"), its = (id) => (id.startsWith("Its-") ? sides[1] : sides[0]);
  for (const s of sides) { const { finish } = s.c; s.over = new Set(); s.c.finish = () => { s.over.add(s.c.turn.id); finish(); }; }
  let stop = false;
  const look = () => {
    if (stop) return;
    for (const s of sides) {
      const here = s.tab.s.turnsHere(s.tab.t("hello")), not = here.filter((id) => its(id) !== s);
      if (not.length) stop = bad("a tab says it runs the other tab's turn", { tab: s.n, here });
      for (const e of turns(s.tab)) if (its(e.turn_id) !== undefined && (e.outcome || e.away) && !its(e.turn_id).over.has(e.turn_id) && !cut.has(e.turn_id) && e.turn_id !== "Claude-T1") stop = bad("a turn is over, or away, that its agent goes on with", { tab: s.n, turn: e.turn_id, is: e.outcome ?? "away" });
      if (new Set(s.c.got).size !== s.c.got.length) stop = bad("a message is sent twice", s.c.got);
      if (s.c.inbox.length && !s.lost) stop = bad("a message is sent into a turn", { tab: s.n, got: s.c.got });
    }
    if (c1.got.some((m) => c2.got.includes(m))) stop = bad("a message goes to both", { c1: c1.got, c2: c2.got });
  };
  let n = 0;
  for (let i = 0; i < 25 && !stop; i++) {
    const s = pick(sides), up = s.tab.pairing?.state === "granted", t = s.tab.t("hello"), r = rnd();
    if (r < 0.35) {
      const text = `${s.n}${++n}`, mode = s.tab.s.isRunning(t) || !up ? "queued" : pick(["sent", "queued"]);
      s.c.delay = pick([0, 0, 300, 2000]);
      s.c.thinks = pick([0, 0, 5000]);
      plan.push(`${mode}:${text}`);
      s.tab.s.submit(text, mode);
    } else if (r < 0.6) { if (s.c.turn) { plan.push(`end:${s.n}`); s.c.finish(); } }
    else if (r < 0.75) {
      if (up) { plan.push(`lost:${s.n}`); s.lost = true; if (s.c.turn) cut.add(s.c.turn.id); s.c.drop(); }
      else if (rnd() < 0.3) { plan.push(`fails:${s.n}`); s.tab.s.endLive(false); } else { plan.push(`back:${s.n}`); if (s.c.turn) cut.add(s.c.turn.id); s.c.connect(s.tab); }
    }
    const ms = pick([0, 3, 50, 500, 1200, 3000, 10_000]);
    plan.push(ms);
    await pass(ms, look);
    look();
    // (one begun while its connection was lost is the page's to guess at, too)
    for (const y of sides) if (y.tab.pairing?.state !== "granted" && y.c.turn) cut.add(y.c.turn.id);
  }
  if (stop) continue;
  plan.push("| both back");
  for (const s of sides) if (s.tab.pairing?.state !== "granted") { if (s.c.turn) cut.add(s.c.turn.id); s.c.connect(s.tab); }
  for (let i = 0; i < 60; i++) { await pass(3000, look); for (const s of sides) if (s.c.turn) s.c.finish(); }
  await pass(100_000, look);
  if (stop) continue;
  for (const s of sides) {
    const t = s.tab.t("hello");
    if (s.tab.s.isRunning(t)) bad("nothing runs, but the chat is said to run", { tab: s.n });
    if (turns(s.tab).some((e) => !e.outcome && !e.away)) bad("nothing runs, but a turn is open", { tab: s.n, turns: kept(t) });
  }
}
for (const [what, w] of wrong) check(false, `one chat in two tabs, ${PLANS} random plans: ${what} (${w.n}, first seed ${w.seed})`, w);
if (!wrong.size) check(true, `one chat in two tabs, ${PLANS} random plans`);

// ---- lost for good, or its tab closed: the message waits in the other tab, which says for whom, and is the person's
for (const how of ["lost", "closed"]) for (const wait of [0, 100, 2000, 6000]) for (const then of ["send", "remove", "back"]) {
  const { E, c1, c2, a, b } = await two();
  a.s.submit("m2 for Claude", "queued");
  await pass(wait);
  if (how === "lost") c1.drop(); else a.close();
  await pass(200_000);
  // (a tab closed at once keeps what it hadn't written in its journal: the next page has it)
  const B = b.msg("m2 for Claude") ? b : await (async () => { c2.gone(); b.close(); const x = await E.open("B2"); c2.connect(x); await pass(1000); return x; })();
  const e = B.msg("m2 for Claude"), t = B.t("m2 for Claude"), w = B.s.waitsFor(t, e);
  check(c1.got.join() === "m1" && !c2.got.length, `${how} after ${wait} ms: the other agent isn't sent the message`, c2.got);
  check(e.mode === "queued" && !e.unsent && w?.agent === "Claude" && w.free && B.s.sendsTo(t, e) === "Other agent", "…it waits, for whom it says, the person's to send or remove", { e, w });
  if (then === "send") {
    B.s.sendUnsent(t, e.id);
    await pass(1000);
    check(c2.got.join() === "m2 for Claude" && e.mode === "sent" && !e.to && turnOf(t, "Other agent")?.agent === "Other agent", "the person sends it from there: to the agent there is", { got: c2.got, e });
  } else if (then === "remove") {
    B.s.removeUnsent(t, e.id);
    await pass(1000);
    check(!B.msg("m2 for Claude") && !c2.got.length, "the person removes it: gone");
  }
  if (how === "lost") {
    c1.pair = null;
    c1.finish();
    c1.connect(a);
    await pass(100_000);
    check(c1.got.join() === (then === "back" ? "m1,m2 for Claude" : "m1") && (then === "remove" ? !a.msg("m2 for Claude") : a.msg("m2 for Claude").mode === "sent"), then === "back" ? "its agent back: it goes there" : "…and its own agent, back, isn't sent it too", { got: c1.got, t: kept(a.t()) });
  }
}
function turnOf(t, name) { return t.entries.findLast((e) => e.kind === "turn" && e.agent === name); }

// ---- nothing lost: a turn ends and the next message goes, however long the agent takes to begin; at no write is the
// message out of the queue and the chat not running
for (const other of [true, false]) for (const delay of [0, 100, 350, 1500]) {
  const bad = [];
  const { c1, c2, a, b } = await two({ other, saved: (tab, x) => { if (tab.name !== "A") return; const t = x.threads.find((t) => t.entries.some((e) => e.text === "m2")), m = t?.entries.find((e) => e.text === "m2"); if (m && m.mode === "sent" && !tab.s.isRunning(t) && !t.entries.some((e) => e.kind === "turn" && e.answers === m.id)) bad.push(kept(t)); if (m && m.mode === "queued" && !t.queue?.includes(m.id)) bad.push("in no queue"); } });
  a.s.submit("m2", "queued");
  a.s.submit("m3", "queued");
  await pass(1000);
  c1.delay = delay;
  for (let i = 0; i < 3; i++) { c1.finish(); await pass(delay + 800); }
  check(c1.got.join() === "m1,m2,m3" && !c2.got.length && !bad.length, `an answer that begins ${delay} ms late, the other tab ${other ? "with another agent" : "with none"}: each message once, to its own, no moment between`, { c1: c1.got, c2: c2.got, bad });
  await pass(100_000);
  check(kept(a.t()).join() === kept(b.t()).join() && !a.t().queue, "…and both tabs show the same", [kept(a.t()), kept(b.t())]);
}

// ---- the same agent: another tab takes a closed tab's queue over once connected to that very run, whose log says the
// message hasn't gone; not on another run, nor when the log doesn't come
for (const [what, run, mute] of [["the same run", R1, false], ["another run", R3, false], ["the same run, its log not coming", R1, true]]) {
  const { c1, a, b } = await two({ other: false });
  a.s.submit("m2", "queued");
  await pass(1000);
  a.close();
  c1.pair = null;
  c1.finish();
  if (run !== R1) c1.again(run);
  await pass(100_000);
  c1.mute = mute;
  c1.connect(b);
  await pass(2 * HELD_MS);
  const e = b.msg("m2"), goes = run === R1 && !mute;
  check(c1.got.join() === (goes ? "m1,m2" : "m1") && (goes ? e.mode === "sent" : e.unsent === true && e.unsent_why === (run === R1 ? undefined : "run") && !b.t().queue), `${what}: ${goes ? "it goes, once" : "it is left to the person"}`, { got: c1.got, e });
  if (goes) continue;
  b.s.sendUnsent(b.t(), e.id);
  await pass(1000);
  // (while a turn of the agent's is away, whose end only that log would say, it waits for that)
  check(mute ? c1.got.join() === "m1" && b.s.isAway(b.t()) && !e.unsent && b.t().queue?.length === 1 : c1.got.join() === "m1,m2" && e.mode === "sent", mute ? "…whose Send waits for the turn that is away" : "…whose Send sends it", { got: c1.got, e });
}

// ---- a record of a page that didn't say whom a message was for: sent by no tab by itself, whichever agent it has
for (const name of ["Claude", "Other agent"]) {
  now = 0; timers = new Map();
  const E = browser(), c = agent(name, name === "Claude" ? R1 : R2), T = { id: "c", title: "c", agent: true, agent_instance: R1, agent_seq: 0, applied_seq: 0, artifacts: [], queue: ["q"], entries: [{ kind: "user", id: "u", text: "m1", mode: "sent", time: 1 }, { kind: "turn", turn_id: "T", state: "completed", outcome: "completed", parts: [], tools: {}, attention: {}, started: 2, agent: "Claude", answers: "u" }, { kind: "user", id: "q", text: "old", mode: "queued", time: 3 }] };
  await E.db.update(["c"], () => ({ put: [{ id: "c", rev: 1, at: 1, json: JSON.stringify(T) }] }));
  const x = await E.open("A");
  c.connect(x);
  await pass(100_000);
  check(!c.got.length && x.msg("old").unsent === true && !x.t().queue, `an old record's queued message isn't sent by itself to ${name}`, { got: c.got, e: x.msg("old") });
}

// ---- two agents at work in one chat at once: each its own turns; one that is lost leaves the other's alone
{
  const { c1, c2, a, b } = await two();
  b.s.select(b.t().id);
  b.s.submit("n1 for the other", "sent");
  await pass(1000);
  const of = (t) => t.entries.filter((e) => e.kind === "turn").map((e) => `${e.agent}:${e.outcome ?? (e.away ? "away" : "running")}:${e.parts.map((p) => p.text).join("")}`).join("|");
  check(c1.got.join() === "m1" && c2.got.join() === "n1 for the other" && a.s.isRunning(a.t()) && b.s.isRunning(b.t()), "each agent has its own message", [c1.got, c2.got]);
  c1.drop();
  c2.say({ type: "text_delta", message: "m", revision: 1, text: ", more" });
  await pass(1000);
  check(of(b.t()) === "Claude:away:answer to m1|Other agent:running:answer to n1 for the other, more" && of(a.t()) === of(b.t()), "one lost: its turn is away, the other's goes on", [of(a.t()), of(b.t())]);
  c1.say({ type: "text_delta", message: "m", revision: 1, text: ", and more" });
  c2.finish();
  c1.connect(a);
  await pass(1000);
  c1.finish();
  await pass(100_000);
  check(of(a.t()) === "Claude:completed:answer to m1, and more|Other agent:completed:answer to n1 for the other, more" && of(a.t()) === of(b.t()), "back: each turn whole, with its own end, in both tabs", [of(a.t()), of(b.t())]);
  check(a.t().agent_runs || b.t().agent_runs, "the chat keeps its place in both logs");
}

// ---- many chats, both tabs connected, nothing running: nothing is written, for ten seconds or a minute
{
  now = 0; timers = new Map();
  const E = browser(), c1 = agent("Claude", R1), c2 = agent("Other agent", R2), a = await E.open("A");
  c1.connect(a);
  for (let i = 0; i < 20; i++) { if (i) a.s.newThread(); a.s.submit("m" + i, "sent"); await pass(50); c1.finish(); await pass(20); }
  await pass(1500);
  const b = await E.open("B");
  c2.connect(b);
  await pass(10_000);
  const n = E.writes;
  await pass(10_000);
  const ten = E.writes - n;
  await pass(60_000);
  check(ten === 0 && E.writes === n, "20 chats in two tabs with an agent each, nothing running: no write in ten seconds, nor in a minute", { ten, minute: E.writes - n });
}

// ---- an agent in the page answers in one tab, its messages queued: the other, watching, never shows a turn as interrupted
{
  now = 0; timers = new Map();
  const E = browser(), a = await E.open("A"), t = a.s.current();
  t.openModel = true;
  a.s.submit("m1", "sent");
  await pass(500);
  const b = await E.open("B"), seen = new Set();
  a.s.submit("m2", "queued");
  const watch = () => { for (const e of b.t()?.entries ?? []) if (e.kind === "turn") seen.add(e.outcome ?? "running"); };
  for (let i = 0; i < 2; i++) { const d = a.demos[i]; d.emit({ type: "message_revised", message: "m", revision: 1 }); d.emit({ type: "text_delta", message: "m", revision: 1, text: "words" }); await pass(1000, watch); d.end(); await pass(2000, watch); }
  check([...seen].sort().join() === "completed,running" && b.demos.length === 0 && a.demos.length === 2, "a tab that watches shows each turn running, then completed", [...seen]);
}

// ---- a chat kept with a gap in the agent's log, gone on with by a page that knows no gaps: no words twice
{
  now = 0; timers = new Map();
  const E = browser(), c = agent("Claude", R1);
  const T = { id: "c", title: "c", agent: true, agent_instance: R1, agent_seq: 6, agent_gap: { after: 2, turns: [{ id: "Claude-T1", last: 4 }] }, applied_seq: 9, artifacts: [], entries: [{ kind: "user", id: "u", text: "m1", mode: "sent", time: 1 }, { kind: "turn", turn_id: "Claude-T1", parts: [{ kind: "message", id: "m", revision: 0, text: "2 4 5 6 " }], tools: {}, attention: {}, state: "running", agent: "Claude", away: true, answers: "u", started: 2 }] };
  await E.db.update(["c"], () => ({ put: [{ id: "c", rev: 1, at: 1, json: JSON.stringify(T) }] }));
  c.turn = { id: "Claude-T1", C: "c" };
  c.say({ type: "turn_started" });
  for (const k of [2, 3, 4, 5, 6]) c.say({ type: "text_delta", message: "m", revision: 0, text: k + " " });
  const x = await E.open("A");
  c.connect(x);
  c.say({ type: "text_delta", message: "m", revision: 0, text: "7 " });
  await pass(2000);
  check(x.t().entries[1].parts[0].text === "2 4 5 6 7 " && !x.t().agent_gap, "a gap that another page went on from: no words twice", x.t());
}

// ---- a log that was cut, its connection lost between two of its parts: the page asks for the rest later, which looks whole,
// and still doesn't take it as proof that a message hasn't gone. But a turn the agent says it runs for that message (`says`)
// is the proof that it has
for (const says of [false, true]) {
  now = 0; timers = new Map();
  const E = browser(), sent = [], first = await E.open("A");
  const T = { id: "c", title: "c", agent: true, agent_instance: R1, agent_seq: 2, agent_name: "Claude", applied_seq: 2, artifacts: [], queue: ["q"], entries: [{ kind: "user", id: "u", text: "m1", mode: "sent", time: 1 }, { kind: "turn", turn_id: "T1", parts: [], tools: {}, attention: {}, state: "completed", outcome: "completed", agent: "Claude", answers: "u", started: 2 }, { kind: "user", id: "q", text: "m2", mode: "queued", to: { agent: "Claude", run: R1 }, time: 3 }] };
  first.close();
  await E.db.update(["c"], () => ({ put: [{ id: "c", rev: 1, at: 1, json: JSON.stringify(T) }] }));
  const connect = (tab, answer) => {
    const p = { tab, state: "granted", link: null, hello: { agent: { name: "Claude" }, features: ["chat.resume"], log: { instance: R1 } }, notify: (m, q) => p.notifyWhy(m, q) === "ok",
      notifyWhy: (m, q) => { if (m === "chat.message") sent.push(q.text); const r = m === "chat.resume" && answer(q.after); if (r) setTimeout(() => p.tab.pairing === p && p.tab.s.onAgent("chat.replay", { conversation: "c", instance: R1, running: [], ...r }, p), 5); return "ok"; } };
    tab.pairing = p;
    tab.s.resume();
  };
  const word = (seq, event) => ({ seq, method: "turn.event", params: { conversation: "c", turn_id: "T2", ...(says ? { in_reply_to: "q" } : {}), event } });
  // (what is gone from the log: the message, 3, and the start of its turn, 4)
  const a = await E.open("A2");
  connect(a, (after) => (after === 2 ? { last: 6, reset: true, done: false, events: [word(5, { type: "text_delta", message: "m", revision: 1, text: "words" })] } : undefined));
  await pass(1000);
  a.s.endLive(true); a.pairing = null;
  await pass(1000);
  a.close();
  const b = await E.open("B");
  await pass(200_000);
  connect(b, (after) => ({ last: 6, done: true, events: [word(6, { type: "turn_finished", outcome: "completed" })].filter((e) => e.seq > after) }));
  await pass(5000);
  if (says) check(!sent.length && b.msg("m2").mode === "sent" && !b.msg("m2").unsent && !b.t().queue && b.t().entries.at(-1).answers === "q", "…one its agent says it runs a turn for has gone, though the log no longer has it", { sent, t: b.t() });
  else check(!sent.length && b.msg("m2").unsent, "a cut log, the rest of it asked for by another tab: what waited is left to the person", { sent, t: b.t() });
}

// ---- the person's Send in one tab, with no one connected, then the message given to the other agent in the other tab: the
// first choice says nothing of another run of that agent
{
  const { c1, c2, a, b } = await two();
  a.s.submit("m2", "queued");
  await pass(1000);
  c1.drop(); c2.drop();
  await pass(1000);
  const e = b.msg("m2");
  a.s.sendUnsent(a.t(), a.msg("m2").id);
  await pass(3000);
  // (as b's page gives it to its agent: sent from there as its connection is lost)
  Object.assign(e, { to: { agent: "Other agent", run: R2 }, v: (e.v ?? 0) + 1 });
  b.s.save();
  await pass(3000);
  b.close();
  c2.again(R3);
  c2.connect(a);
  await pass(5000);
  check(!c2.got.length && a.msg("m2").unsent, "a message the person sent to one agent, then given to another in another tab: not sent to a later run of it", { got: c2.got, e: a.msg("m2") });
}

// ---- a message that waits in another tab, at work in the chat, and is in the agent's log: it waits in no copy of the chat
{
  now = 0; timers = new Map();
  const E = browser(), c = agent("Claude", R1);
  const T = { id: "c", title: "c", agent: true, agent_instance: R1, agent_seq: 0, agent_name: "Claude", applied_seq: 0, artifacts: [], queue: ["q"], entries: [{ kind: "user", id: "q", text: "m2", mode: "queued", to: { agent: "Claude", run: R1 }, time: 3 }] };
  await E.db.update(["c"], () => ({ put: [{ id: "c", rev: 1, at: 1, json: JSON.stringify(T) }] }));
  c.log.push({ seq: 1, method: "chat.message", params: { conversation: "c", id: "q", author: "person", text: "m2" } });
  E.kv.set(LIVE_PREFIX + "other", JSON.stringify({ at: Date.now(), turns: ["c"] }));
  const a = await E.open("A");
  c.connect(a);
  await pass(5000);
  const b = await E.open("B");
  check(a.msg("m2").mode === "sent" && !a.t("m2").queue && b.msg("m2").mode === "sent" && !c.got.length, "a message queued in another tab that the agent's log has: sent, in a page opened later too", { a: a.t("m2"), b: b.t("m2") });
}

// ---- a chat whose agent started again, gone on with in the other tab, then answered in the page: nothing is left running
{
  const { c1, c2, a, b } = await two();
  a.s.state.current = a.t().id;
  await pass(1000);
  c1.again(R3);
  c1.mute = true;
  c1.pair.hello.log = { instance: R3 };
  a.s.follow();
  const t = a.t(), runs = t.agent_runs;
  // (as merged from the other tab)
  Object.assign(t, { agent_runs: { ...runs, [t.agent_instance]: { agent_seq: t.agent_seq, agent_since: t.agent_since, agent_name: "Claude" } }, agent_instance: R2, agent_name: "Other agent", agent_seq: 1, agent_since: t.agent_since + 1 });
  t.openModel = true;
  a.s.agentChanged(t);
  check(!a.s.isRunning(t), "a turn of the agent's last run is over in a chat that has changed agents twice", kept(t));
  void c2; void b;
}

const failed = results.filter(([ok]) => !ok).length;
console.log(failed ? `test-session-agents: ${failed} failed of ${results.length}` : `ok: the agents chat's session with an agent in each of two tabs, ${results.length} checks`);
process.exit(failed ? 1 : 0);
