// ci: web-runner order=373 runner=bun
// The agents chat's session (web/workspace/agent-chat/session.ts) against a model of an agent that keeps a log and of
// its connection: random interleavings of live events, repeated ones, logs asked for and refused, answered in parts,
// late or never, lost connections, reloads, a second tab with the same kept chats, an agent that starts again (behind
// the same connection too), a log that no longer reaches back, messages sent, queued, steered and refused, and a chat
// changed to an agent that runs in the page and back, whose turns begin, end, are stopped and overlap the paired agent's.
// In some there are two agents, each with its own log and its own connection, to two of the tabs at once or to one after the
// other: no message goes to an agent, or to a run of one, that it wasn't written for unless the person says so.
// In some sequences the tabs keep their chats in the store they share (thread-store.ts, over a database in memory), each
// merging what the others wrote into its own while its turn runs, a log is awaited or a part of one is in.
// After every step: no text lost, doubled or in another turn, no artifact back to an older write, no message sent twice for
// one choice or while a turn runs, each turn the answer to the message its agent says, none kept as sent that didn't go, nothing kept back past its time; with nothing running
// on either side, the chat isn't running and its queue moves; and at the end everything is resolved.
//   bun web/workspace/agent-chat/test-session-model.mjs [sequences] [first seed]
const { ChatSession, HELD_MS } = await import("./session.ts");
const { ChatStore, memoryBackend } = await import("./thread-store.ts");
const N = Number(process.argv[2] ?? 4000), FIRST = Number(process.argv[3] ?? 1);

const mulberry32 = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// (the timers, run by hand)
let now = 0, begun = 0, timerId = 0, timers = new Map();
globalThis.setTimeout = (f, ms = 0) => (timers.set(++timerId, { at: now + ms, f }), timerId);
globalThis.clearTimeout = (i) => void timers.delete(i);
// (no two of the agent's runs begin at the same time, though no timer passes between them here)
Date.now = () => 1e12 + now + begun / 1000;
const immediate = globalThis.setImmediate;

async function sequence(seed, trace) {
  const rnd = mulberry32(seed), int = (n) => Math.floor(rnd() * n), chance = (p) => rnd() < p, pick = (xs) => xs[int(xs.length)];
  now = begun = 0;
  // (the page's ids: the same for the same seed)
  Math.random = mulberry32(seed ^ 0x5bd1e995);
  timers = new Map();
  // (which faults this sequence has: with none of them, not even text inside a turn may be missing)
  const cardsShown = chance(0.7); // (a card that names another agent than its own is refused, never shown)
  const has = { refuse: chance(0.5), mute: chance(0.25), restart: chance(0.4), trim: chance(0.3), over: chance(0.3), tabs: chance(0.4), page: chance(0.5), reject: chance(0.3), store: chance(0.5), two: chance(0.5) };
  if (has.store) has.tabs = true;
  const say = (...x) => { if (trace) console.log(String(now).padStart(6), ...x); };
  // (kept, too: one inside a store's own promise is caught there)
  let failed;
  const fail = (what, more) => { throw (failed ??= Object.assign(new Error(what), { more })); };
  const drain = async () => { if (has.store) await new Promise((r) => immediate(r)); if (failed) throw failed; };

  let trimmed = false, settling = false;
  const C = "chat";
  // ---- the agents: each one run, its counter (other conversations use numbers too), its log of the one conversation. What
  // follows is of one of them, the `side` the step is about (use, on)
  let side, runs, A, cutAt, conn, blind, backlog;
  const sides = [];
  const put = () => side && Object.assign(side, { runs, conn, blind, backlog });
  const use = (x) => { put(); side = x; ({ runs, A, cutAt, conn, blind, backlog } = x); };
  const on = (x, f) => { const was = side; if (x === was) return f(); use(x); try { return f(); } finally { use(was); } };
  const everySide = (f) => sides.map((x) => on(x, f));
  const connOf = (x) => (x === side ? conn : x.conn);
  /** The agent this tab is connected to. */
  const sideOf = (tab) => sides.find((x) => connOf(x)?.tab === tab);
  const placeIn = (t, instance) => (t.agent_instance === instance ? t : t.agent_runs?.[instance]);
  const turns = new Map(); // (every turn there was: its run, the numbers of its text, its end, the first number)
  const steers = new Map(); // (a steer's id: the turn it was delivered into)
  let texted = 0;
  for (const [name, mark] of [["Claude", "0"], ["Other", "b"]].slice(0, has.two ? 2 : 1)) {
    // (cutAt: by run, the last number its log no longer has)
    sides.push({ name, mark, runs: 0, conn: null, blind: false, backlog: false, cutAt: new Map(), A: { instance: "", seq: 0, log: [], floor: 0, turn: null, inbox: [], mute: false } });
  }
  use(sides[0]);
  const begin = () => { cutAt.set(runs + 1, 0); A.instance = (++runs).toString(16).padStart(16, side.mark); A.seq = 0; A.log = []; A.floor = 0; A.turn = null; A.inbox = []; };
  everySide(begin);
  const write = (method, params, live = true) => {
    A.seq += 1 + (chance(0.3) ? int(3) : 0);
    const e = { seq: A.seq, method, params: { conversation: C, ...params } };
    A.log.push(e);
    if (live) toPage({ method, params: { ...e.params, seq: e.seq } });
    return e.seq;
  };
  // (each event says the message its turn answers; some agents' say none)
  const silent = chance(0.1);
  const event = (turn_id, event) => write("turn.event", { turn_id, ...(silent || turns.get(turn_id).forId === undefined ? {} : { in_reply_to: turns.get(turn_id).forId }), event });
  let made = 0;
  const startTurn = (forId) => {
    const id = (side.mark === "0" ? "T" : "U") + ++made;
    A.turn = id;
    const t = { id, side, run: runs, forId, texts: [], end: undefined };
    turns.set(id, t);
    t.first = event(id, { type: "turn_started" });
    event(id, { type: "message_revised", message: "m", revision: 1 });
  };
  const more = () => {
    const t = turns.get(A.turn), n = A.seq, r = rnd();
    if (r < 0.7) {
      // (its text is its own mark, so each is known on the page)
      const mark = `${t.run}.${t.texts.length}.${t.id};`;
      t.texts.push({ mark, seq: event(t.id, { type: "text_delta", message: "m", revision: 1, text: mark }) });
    } else if (r < 0.85) event(t.id, { type: "artifact", id: side.mark + "a" + int(2), kind: "markdown", title: "S", body: String(++writes) });
    else {
      const id = "q" + t.id, open = t.card === undefined;
      t.card = open ? "open" : "approved";
      event(t.id, { type: "attention", id, kind: "approval", state: t.card, title: "Allow WebFetch?", summary: "https://example.com", detail: "{}", ...(cardsShown ? {} : { child: "another", conversation: t.id, request_id: id, action: { tool: "WebFetch", input: {} } }) });
    }
    return n;
  };
  let writes = 0;
  const finish = (outcome = "completed") => {
    const t = turns.get(A.turn);
    // (what waited behind a stopped turn may be dropped, said before its end or after)
    const drop = () => { for (const id of A.inbox.splice(0)) write("chat.rejected", { id, reason: { code: "cancelled", message: "x" } }); };
    const dropped = outcome === "interrupted" && has.reject && chance(0.6) ? (chance(0.5) ? "before" : "after") : "";
    if (dropped === "before") drop();
    A.turn = null;
    t.end = outcome;
    t.endSeq = event(t.id, { type: "turn_finished", outcome });
    if (dropped === "after") drop();
    if (A.inbox.length) startTurn(A.inbox.shift());
  };
  const agentHears = (m, p) => {
    if (m === "chat.interrupt") return void (A.turn && finish("interrupted"));
    if (m === "chat.message") {
      if (p.steer) {
        write("chat.message", p, false);
        if (!A.turn) return void write("chat.rejected", { id: p.id, reason: { code: "cancelled", message: "x" } });
        write("chat.receipt", { id: p.id, state: "steering", turn_id: A.turn });
        // (it can't go in now: it runs next)
        if (has.page && chance(0.4)) { write("chat.receipt", { id: p.id, state: "queued" }); backlog = true; return void A.inbox.push(p.id); }
        if (chance(0.8)) { steers.set(p.id, A.turn); write("chat.receipt", { id: p.id, state: "delivered", ...(has.trim || chance(0.7) ? { turn_id: A.turn } : {}) }); }
        return;
      }
      // (too many waiting: refused, neither logged nor numbered)
      // (one it refused it never had, and its log doesn't say so: a tab that shares no store with the one that sent it may send it)
      if (has.reject && A.turn && chance(0.4)) { backlog = true; if (!has.store && tabs.length > 1) elsewhere.add(p.id); return toPage({ method: "chat.rejected", params: { conversation: C, id: p.id, reason: { code: "busy", message: "x" } } }); }
      write("chat.message", p, false);
      if (A.turn) { A.inbox.push(p.id); backlog = true; } else startTurn(p.id);
      return;
    }
    if (m !== "chat.resume" || A.mute) return;
    const same = p.instance === undefined || p.instance === A.instance, after = same ? p.after : 0;
    const events = A.log.filter((e) => e.seq > after), last = A.log.at(-1)?.seq ?? 0, reset = !same || after < A.floor;
    // (in parts: the page asks for the rest, or the agent goes on by itself)
    const parts = [];
    while (events.length > 1 && chance(0.4)) parts.push(events.splice(0, 1 + int(events.length - 1)));
    const answer = (evs, done) => toPage({ method: "chat.replay", params: { conversation: C, instance: A.instance, last, ...(reset ? { reset: true } : {}), running: A.turn ? [A.turn] : [], events: evs, done } });
    if (!parts.length) return answer(events, true);
    answer(parts[0], false);
    if (chance(0.2)) { for (const x of parts.slice(1)) answer(x, false); answer(events, true); }
  };

  // ---- the connection, one page at a time: what is on its way, each way, in order
  const toPage = (m) => { if (conn) conn.down.push({ ...m, running: A.turn, run: runs }); };
  const dropConn = () => {
    if (!conn) return;
    say("connection lost");
    for (const [m, p] of conn.up) if (m === "chat.message") { sent.set(p.id, sent.get(p.id) - 1); }
    const { tab } = conn;
    conn = null;
    tab.pairing.state = "closed";
    tab.s.endLive(true);
    tab.pairing = null;
  };
  const connect = (tab) => {
    dropConn();
    // (a tab is paired with one agent)
    for (const x of sides) if (connOf(x)?.tab === tab) on(x, dropConn);
    say("connect tab", tab.n, "to", side.name);
    const at = side;
    const c = (conn = { tab, up: [], down: [], live: [], at: now, first: undefined, lossy: false, room: !(has.refuse && !settling && chance(0.5)), busy: new Set(), known: undefined, heard: [] });
    const p = {
      state: "granted", hello: { agent: { name: side.name }, features: ["chat.resume", "chat.steer"], log: { instance: A.instance } },
      notifyWhy: (m, params) => on(at, () => {
        if (conn !== c) return "closed";
        // (a wait begun since for what another tab wrote has its own time)
        if (m === "chat.resume" && has.store && c.hold !== tab.s.held.get(C)) { c.hold = tab.s.held.get(C); c.first = now; }
        if (m === "chat.resume") c.first ??= now;
        if (m === "chat.message" && big.has(params.id)) return "over";
        if (!c.room && m !== "chat.interrupt") { if (m === "chat.resume") c.lossy = true; return "full"; }
        say("page sends", m, JSON.stringify(params));
        if (m === "chat.message") {
          sends(c, params);
          // (to a run that is over, which the page doesn't know yet: gone with it)
          if (p.hello.log.instance !== A.instance) { sent.set(params.id, sent.get(params.id) - 1); return "ok"; }
        }
        c.up.push([m, structuredClone(params)]);
        return "ok";
      }),
      notify(m, params) { return p.notifyWhy(m, params) === "ok"; },
    };
    tab.pairing = p;
    if (A.mute) c.lossy = true;
    // (a tab from before the chat had an agent, while another tab used it: it doesn't know there is a log to ask for)
    if (A.seq && !tab.s.marked(tab.s.current())) c.lossy = c.unknowing = blind = backlog = true;
    tab.s.resume();
  };
  const heard = () => { const m = conn?.up.shift(); if (m) agentHears(...m); };
  const deliver = () => {
    const c = conn, m = c?.down.shift();
    if (!m) return;
    const { s, pairing } = c.tab;
    say("page hears", m.method, JSON.stringify(m.params));
    c.known = m.running;
    if (m.method === "ready") {
      pairing.hello = { ...pairing.hello, log: { instance: m.params.instance } };
      c.busy.clear();
      c.live = [];
      c.heard = [];
      c.first = undefined;
      c.at = now;
      c.quiet = !m.params.told;
      if (m.params.told) s.follow();
      return;
    }
    const q = m.params;
    const over = (method, p) => { if (p.event?.type === "turn_finished") c.busy.delete(turns.get(p.turn_id).forId); if (method === "chat.rejected") c.busy.delete(p.id); };
    over(m.method, q);
    if (m.method === "chat.replay") for (const e of q.events) over(e.method, e.params);
    if (m.method !== "chat.replay") { c.heard.push(m); if (q.event?.type === "text_delta") c.live.push({ at: now, turn: q.turn_id, mark: q.event.text, run: m.run }); }
    s.onAgent(m.method, structuredClone(q), pairing);
  };

  // ---- the page's tabs, over the same kept chats
  let stored = null, tabs = [], tabN = 0;
  const sent = new Map(), went = new Set(), choices = new Map(), elsewhere = new Set(), answered = new Set(), big = new Set(), texts = new Map(), holes = new Set();
  const own = new Map(); // (the turns the page ran itself, by id: their text, end and steers)
  const cut = new Set(); // (turns of the agent's that the page ended before it knew their end: another agent answers its chat)
  /** The page's own agent: a turn that begins, goes on and ends in its own steps; its end is heard a little after. */
  const startOwn = (tab, prompt, emit) => on(sideOf(tab) ?? side, () => startOwn1(tab, prompt, emit));
  const startOwn1 = (tab, prompt, emit) => {
    // (a page that is gone runs nothing, though its timers do here)
    if (tab.gone) return { interrupt() {}, answer() {}, done: { then() {} } };
    const t = tab.s.current(), e = t.entries.find((x) => x.text === prompt);
    say("page's own turn for", e.id);
    if (!t.openModel) fail("a paired agent's chat is answered in the page", e);
    if (tab.own) fail("two turns of the page's own at once", e);
    // (but for one whose log is still coming, or never came whole: a chat answered in the page doesn't wait for that)
    // (nor for a turn only another tab, connected, knows of)
    if ((!has.store || conn?.tab === tab) && !tab.s.held.size && !tab.s.gaveUp.has(C) && t.entries.some((x) => x.kind === "turn" && !own.has(x.turn_id) && !x.outcome && !x.away && !tab.st?.liveElsewhere().has(x.turn_id) && (turns.get(x.turn_id).side === side || !has.two))) fail("a turn of the page's own begins while the agent's runs", e);
    if (!choices.has(e.id)) { choices.set(e.id, 1); texts.set(e.id, tab.n); }
    goes(tab, e.id, true);
    const o = (tab.own = { tab, texts: [], steered: new Set(), stop: false });
    o.emit = (d) => { emit(d); if (!o.id) { o.id = t.entries.findLast((x) => x.kind === "turn").turn_id; own.set(o.id, o); } };
    return { interrupt() { o.stop = true; }, answer() {}, steer(text) { if (o.end || !o.id || chance(0.2)) return false; o.steered.add(text); return true; }, done: { then(f) { o.then = f; } } };
  };
  const stepOwn = (tab, end) => {
    const o = tab?.own;
    if (!o) return;
    if (!o.id) { o.emit({ type: "turn_started" }); return o.emit({ type: "message_revised", message: "m", revision: 1 }); }
    if (!o.end && !o.stop && !end && chance(0.6)) {
      const mark = `own.${o.texts.length}.${o.id};`;
      o.texts.push(mark);
      return o.emit({ type: "text_delta", message: "m", revision: 1, text: mark });
    }
    if (!o.end) { o.end = o.stop ? "interrupted" : "completed"; say("page's own turn ends", o.id); o.emit({ type: "turn_finished", outcome: o.end }); if (!end && chance(0.3)) return; }
    tab.own = undefined;
    o.then();
  };
  /** The person changes the chat's agent: to one in the page, or back. */
  let paged = false;
  const change = (tab) => {
    paged = true;
    const { s } = tab, t = s.current();
    switched = now;
    say("the chat's agent is now", t.openModel ? "the paired one" : "in the page");
    if (s.isRunning(t)) s.interrupt(t);
    if (t.openModel) delete t.openModel; else t.openModel = true;
    s.save();
    // (what waits there is for that one now, as the person chose; some goes at once)
    for (const e of s.queues.get(C) ?? []) if (e.to?.here) aim(e, tab);
    s.agentChanged?.(t);
    if (!has.store) for (const x of tabs) for (const e of x.s.queues.get(C) ?? []) answered.add(e.id);
    for (const e of s.queues.get(C) ?? []) aim(e);
  };
  /** Which agent, and which run of it, a message is for, as the person last said: the one connected as they wrote or sent it,
   *  else the one the page says it waits for. */
  const aims = new Map();
  const aim = (e, tab, any = false) => {
    const c = tab && !tab.s.current().openModel && sideOf(tab);
    const { run, ...it } = c ? { agent: c.name, run: tab.pairing.hello.log.instance } : e.to ?? {}, to = any ? it : { ...it, run };
    aims.set(e.id, [...(aims.get(e.id) ?? []), to]);
  };
  // (the store the tabs share: its database, localStorage and channel)
  const db = memoryBackend(), kv = new Map(), ears = new Set();
  const local = { getItem: (k) => kv.get(k) ?? null, setItem: (k, v) => void kv.set(k, String(v)), removeItem: (k) => void kv.delete(k), key: (i) => [...kv.keys()][i] ?? null, get length() { return kv.size; } };
  let writes_ = 0;
  const openStore = (tab) => {
    const dead = new Promise(() => {}), on = (f) => (...a) => (tab.dead ? dead : f(...a));
    return ChatStore.open({
      backend: { kind: "memory", all: on(db.all), get: on(db.get), meta: on(db.meta), update: on((ids, f) => db.update(ids, (cur) => { const r = f(cur); writes_ += r.put.length; return r; })) },
      channel: { post: (m) => { for (const e of ears) if (e.tab !== tab && !e.tab.gone) e.f(structuredClone(m)); }, listen: (f) => void ears.add({ tab, f }) },
      local, tab: "tab" + tab.n,
    });
  };
  /** The page goes: what it hadn't written is in its journal; the write it begins may be done, or not. */
  const leave = (tab) => {
    if (tab.st) { tab.st.pagehide(); if (chance(0.5)) tab.dead = true; }
    tab.gone = true;
  };
  const openTab = async () => {
    const tab = { n: ++tabN, pairing: null, newest: new Map(), settled: new Set() };
    const st = (tab.st = has.store ? await openStore(tab) : undefined);
    const others = st?.liveElsewhere();
    tab.s = new ChatSession({
      ...(st ? { elsewhere: () => st.liveElsewhere() } : {}),
      load: () => (st ? st.loaded ?? { threads: [{ id: C, title: "New chat", entries: [], artifacts: [], applied_seq: 0 }], current: C } : stored ? JSON.parse(stored) : { threads: [{ id: C, title: "New chat", entries: [], artifacts: [], applied_seq: 0 }], current: C }),
      store: (x) => { if (tab.gone) return; if (st) { st.setLive(x.threads.flatMap((t) => (tab.s.isRunning(t) ? [t.id, ...tab.s.turnsHere(t)] : []))); st.save(x); } else stored = JSON.stringify(x); },
      pairing: () => tab.pairing, mayDemo: (t) => !!t.openModel, emitted() {}, changed() {}, notSent() {},
      demo: (prompt, emit) => startOwn(tab, prompt, emit), inPage: (t) => !!t.openModel, localAgent: () => (tab.s?.current().openModel ? "Model" : null),
    });
    if (st) {
      st.handlers({ changed: (ids, removed) => { if (!tab.gone) { say("tab", tab.n, "merges"); tab.s.merged(ids, removed); } } });
      st.attach(tab.s.state);
    }
    tab.s.endInterrupted(others ? (id) => others.has(id) : undefined);
    tabs.push(tab);
    say("tab", tab.n, "opened");
    return tab;
  };
  const lastGo = new Map();
  let switched = -1;
  const goes = (tab, id, page = false) => {
    const n = (sent.get(id) ?? 0) + 1;
    sent.set(id, n);
    went.add(id);
    // (tabs that share no store: one can't know what the other's page answered, once the person changed the chat's agent)
    if (page) answered.add(id);
    if (!has.store && answered.has(id) && tabs.length > 1) elsewhere.add(id);
    // (nor, with one, in the very moment that page sent it and the person changed the agent, before its copy is read here)
    const last = lastGo.get(id);
    if (last && last.tab !== tab && last.at === now && switched === now) elsewhere.add(id);
    lastGo.set(id, { tab, at: now });
    if (n > (choices.get(id) ?? 0) && !elsewhere.has(id)) fail("a message is sent twice", { id });
  };
  const sends = (c, p) => {
    goes(c.tab, p.id);
    const to = aims.get(p.id);
    if (to && !to.some((x) => x.agent === side.name)) fail("a message goes to another agent", { id: p.id, to, is: side.name });
    if (to && !to.some((x) => x.agent === side.name && (!x.run || x.run === c.tab.pairing.hello.log.instance))) fail("a message goes to another run of its agent", { id: p.id, to });
    if (c.tab.s.current().openModel) fail("a message for the page's own agent goes to the paired one", { id: p.id });
    if (p.steer) return;
    if (c.tab.own) fail("a message is sent while a turn of the page's own runs", { id: p.id });
    // (`backlog`: a message sent without the log waits at the agent, so whose turn ends isn't known)
    // (nor is a turn the page never heard of, its log given up)
    const unheard = c.tab.s.gaveUp.has(C) && !c.tab.s.current().entries.some((e) => e.turn_id === c.known);
    if ((c.busy.size && !backlog) || (c.known && !c.unknowing && !unheard)) fail("a message is sent while a turn runs", { id: p.id, known: c.known, busy: [...c.busy] });
    c.busy.add(p.id);
  };
  const submit = (tab, mode) => {
    const t = tab.s.current(), n = t.entries.length, before = t.entries.length;
    const text = "msg" + ++texted;
    // (its id is the page's: over the limit or not is said of the text)
    const over = has.over && chance(0.15), was = tab.pairing?.notifyWhy;
    if (tab.pairing) tab.pairing.notifyWhy = (m, p) => { if (m === "chat.message" && p.text === text) { if (over) big.add(p.id); if (!choices.has(p.id)) { choices.set(p.id, 1); texts.set(p.id, tab.n); aim({ id: p.id }, tab); } } return was(m, p); };
    tab.s.submit(text, mode);
    if (tab.pairing) tab.pairing.notifyWhy = was;
    const e = t.entries.slice(before).find((x) => x.text === text);
    say("person", mode, text, "->", e ? `${e.id} ${e.mode}` : "not taken");
    if (e && !choices.has(e.id)) { choices.set(e.id, 1); texts.set(e.id, tab.n); if (over) big.add(e.id); }
    if (e && e.mode === "queued") aim(e, tab);
    if (e) person.push({ id: e.id, tab });
    return n;
  };
  const person = [];

  // ---- what must hold after every step
  const shown = (turn) => turn.parts.filter((p) => p.kind === "message").map((p) => p.text).join("").split(";").filter(Boolean).map((x) => x + ";");
  const look = (tab) => on(sideOf(tab) ?? side, () => look1(tab));
  const look1 = (tab) => {
    const t = tab.s.current(), ids = new Set();
    for (const e of t.entries) {
      const id = e.id ?? e.turn_id;
      if (ids.has(id)) fail("an entry is shown twice", { id });
      ids.add(id);
      if (e.kind === "user") {
        if (e.mode === "sent" && !went.has(e.id)) fail("a message that never went is shown as sent", e);
        continue;
      }
      const o = own.get(e.turn_id);
      const answers = o || silent ? undefined : (turns.get(e.turn_id)?.forId ?? "");
      if (answers !== undefined && e.answers !== answers) fail("a turn answers another message than its agent says", { turn: e.turn_id, answers: e.answers, says: answers });
      // (what a turn shown here answers isn't waiting any more)
      if (answers && t.entries.some((x) => x.kind === "user" && x.id === answers && x.mode === "queued")) fail("a message its agent runs a turn for waits", { turn: e.turn_id, id: answers });
      if (o) {
        if (e.away) fail("a turn of the page's own is away", { turn: e.turn_id });
        // (another tab's: as it was kept when this one opened)
        if (shown(e).join() !== o.texts.slice(0, o.tab === tab ? undefined : shown(e).length).join()) fail("text of the page's own turn is wrong", { turn: e.turn_id, text: shown(e), is: o.texts });
        if ((e.outcome ?? "") !== (o.end ?? "") && (o.tab === tab || (e.outcome !== "interrupted" && (e.outcome || !has.store)))) fail("a turn of the page's own has another end", { turn: e.turn_id, shown: e.outcome, end: o.end });
        for (const p of e.parts) if (p.kind === "steer" && !o.steered.has(t.entries.find((x) => x.id === p.id)?.text)) fail("a steer in another turn", { steer: p.id, turn: e.turn_id });
        continue;
      }
      const turn = turns.get(e.turn_id), its = placeIn(t, turn.side.A.instance), link = connOf(turn.side);
      if (e.agent !== turn.side.name && e.agent !== undefined) fail("a turn is said to be another agent's", e);
      if (paged && e.outcome && its && !(turn.endSeq <= Math.max(its.agent_gap ? its.agent_gap.after : its.agent_seq, its.agent_gap?.turns.find((g) => g.id === e.turn_id)?.last ?? 0))) cut.add(e.turn_id);
      const marks = turn.texts.map((x) => x.mark);
      let at = -1;
      // (what the turn went on without, shown before the log could be asked, has no place in it any more)
      const on = its?.agent_gap?.turns.find((g) => g.id === e.turn_id)?.last ?? 0, had = on ? shown(e) : [];
      for (const x of turn.texts) if (x.seq <= on && !had.includes(x.mark)) holes.add(x.mark);
      for (const x of shown(e)) {
        const i = marks.indexOf(x);
        if (i < 0) fail("text in another turn", { turn: e.turn_id, x });
        if (i <= at) fail("text doubled or out of order", { turn: e.turn_id, text: shown(e) });
        // (missing before what is shown: only where the log couldn't be had)
        for (let k = at + 1; k < i; k++) if (!holes.has(marks[k])) { if ((link?.tab !== tab || !link.lossy) && turn.texts[k].seq > turn.side.cutAt.get(turn.run)) fail("text is missing", { turn: e.turn_id, x: marks[k] }); holes.add(marks[k]); }
        at = i;
      }
      for (const p of e.parts) if (p.kind === "steer" && steers.get(p.id) !== e.turn_id) fail("a steer in another turn", { steer: p.id, turn: e.turn_id, into: steers.get(p.id) });
      for (const a of Object.values(e.attention)) { if (a.state !== "open") tab.settled.add(a.id); else if (tab.settled.has(a.id)) fail("a settled card is open again", a); }
    }
    // (what is behind the page's number is on the page, or was where the log couldn't be had)
    const place = placeIn(t, A.instance);
    if (conn?.tab === tab && place) for (const turn of turns.values()) if (turn.side === side && turn.run === runs) {
      const e = t.entries.find((e) => e.turn_id === turn.id), got = e ? shown(e) : [];
      const upTo = Math.max(place.agent_gap ? place.agent_gap.after : place.agent_seq, place.agent_gap?.turns.find((g) => g.id === turn.id)?.last ?? 0);
      if (conn.lossy) for (const x of turn.texts) if (x.seq <= upTo && !got.includes(x.mark)) holes.add(x.mark);
      if ((e?.outcome === "interrupted" && turn.end !== "interrupted") || (e?.outcome && cut.has(turn.id))) continue;
      for (const x of turn.texts) if (x.seq <= upTo && !got.includes(x.mark) && !holes.has(x.mark)) {
        if (!conn.lossy && x.seq > cutAt.get(runs)) fail("text behind the page's number is missing", { turn: turn.id, x: x.mark });
        holes.add(x.mark);
      }
    }
    for (const a of t.artifacts) { const n = Number(a.body); if (n < (tab.newest.get(a.id) ?? 0)) fail("an artifact goes back to an older write", a); tab.newest.set(a.id, n); }
    idle(tab);
    if (conn?.tab !== tab) return;
    // (kept back no longer than HELD_MS from the first request, or in line)
    conn.live = conn.live.filter((x) => {
      const e = t.entries.find((e) => e.turn_id === x.turn);
      if (e && shown(e).includes(x.mark)) return false;
      if (x.run !== runs || conn.quiet || e?.outcome) return false;
      if (now > Math.max(x.at, (conn.first ?? conn.at) + HELD_MS)) fail("live text is kept back too long", { ...x, t });
      return true;
    });
    if (conn.first !== undefined && now > conn.first + HELD_MS) conn.lossy = true;
  };
  /** With nothing running on either side, and nothing on its way that would say more, the chat isn't running and its
   *  queue moves: at once in a chat whose agent runs in the page; in the paired agent's once its log is in. */
  const idle = (tab) => {
    const { s } = tab, t = s.current(), c = conn?.tab === tab ? conn : undefined;
    if (tab.own || tab.busy) return;
    if (c && (c.up.length || c.down.length || A.turn || A.inbox.length || c.quiet)) return;
    if (!t.openModel && (!c || s.held.size || !c.room || s.again.size)) return;
    // (a turn away whose log never came: only the log can say how it went, on the next connection)
    if (!t.openModel && s.isAway(t) && s.gaveUp.has(C)) return;
    if (c && s.held.size && s.held.get(C).items.length) return;
    if (s.isRunning(t)) fail("nothing runs, but the chat is running", { page: !!t.openModel });
    // (another tab is at work there, or has been and hasn't kept it yet: what it may have sent waits)
    if (has.store && (tab.st.liveElsewhere().has(C) || s.again.size)) return;
    // (what waits in another tab is that tab's to send, where the page's agent answers, or till this one hears of it)
    // (nor is what was written for the agent that isn't connected here this tab's)
    const mine = (id) => { const to = t.entries.find((e) => e.id === id)?.to; return !to?.agent || t.openModel || to.agent === side.name; };
    if (has.store ? s.queues.get(C)?.some((e) => mine(e.id)) : t.queue?.some(mine)) fail("nothing runs, but the queue doesn't move", { page: !!t.openModel, queue: t.queue });
  };
  const step = async (f) => {
    await f();
    await drain();
    if (trace) for (const tab of tabs) {
      const t = tab.s.current(), h = tab.s.held.get(C);
      const now = [`   tab ${tab.n}: seq ${t.agent_seq} gap ${JSON.stringify(t.agent_gap)} wait ${h ? `${h.ask}${h.over ? " over" : ""} ${h.items.map((x) => x.seq)}` : "-"} running ${tab.s.isRunning(t)}`, t.entries.map((e) => (e.kind === "turn" ? `${e.turn_id}:${e.outcome ?? (e.away ? "away" : "open")}:${shown(e)}` : `${e.id}:${e.unsent ? "unsent" : e.mode}${t.queue?.includes(e.id) ? " waiting" : ""}`)).join(" ")].join(" | ");
      if (now !== tab.was) say((tab.was = now));
    }
    for (const tab of tabs) look(tab);
  };
  const pass = async (ms) => {
    for (const end = now + ms; ; ) {
      let next;
      for (const [i, x] of timers) if (x.at <= end && (!next || x.at < next[1].at)) next = [i, x];
      // (looked at just after what is kept back is due, too)
      const due = Math.min(...everySide(() => (conn?.first === undefined || conn.first + HELD_MS + 1 <= now ? end : conn.first + HELD_MS + 1)));
      if (now < due && due < end && (!next || next[1].at > due)) { now = due; for (const tab of tabs) look(tab); continue; }
      if (!next) { now = end; break; }
      timers.delete(next[0]);
      now = next[1].at;
      // (its time is over as the timer runs, so what is shown then may have gaps)
      everySide(() => { if (conn?.first !== undefined && now >= conn.first + HELD_MS) conn.lossy = true; });
      next[1].f();
      await drain();
    }
  };

  // ---- the steps
  const run = async () => {
    await openTab();
    connect(tabs[0]);
    await drain();
    // (some begin with two tabs on one restored queue, a turn still running: a start chance alone rarely makes)
    if (has.tabs && chance(0.3)) {
      const all = async () => { for (let i = 0; i < 40 && conn && (conn.up.length || conn.down.length); i++) await step(() => { heard(); deliver(); }); };
      await step(() => submit(tabs[0], "sent"));
      await all();
      await step(() => submit(tabs[0], "queued"));
      await step(async () => { dropConn(); leave(tabs[0]); tabs = []; connect(await openTab()); });
      await all();
      await step(() => openTab());
      if (chance(0.7)) await step(() => connect(tabs[1]));
    }
    // (each sequence has its own weights for what happens, so that rare meetings of a few of them come up often)
    const acts = {
      deliver: [27, deliver],
      heard: [13, heard],
      agent: [17, () => {
        if (A.turn) return chance(0.75) ? more() : finish();
        // (a turn begun by something else than this page, while it is away)
        if (!conn && (has.store ? tabs.some((x) => x.s.marked(x.s.current())) : stored?.includes('"agent":true')) && chance(0.5)) startTurn("else" + made);
      }],
      // (a live message again; the more so one applied before its log)
      again: [6, (tab) => {
        const all = conn ? conn.heard : [], gap = placeIn(tab.s.current(), A.instance)?.agent_gap, early = gap ? all.filter((m) => m.params.seq > gap.after) : [];
        const m = early.length && chance(0.7) ? pick(early) : all.length ? pick(all) : undefined;
        if (m) { say("again", m.params.seq); conn.tab.s.onAgent(m.method, structuredClone(m.params), conn.tab.pairing); }
      }],
      submit: [10, (tab) => submit(tab, pick(["sent", "sent", "queued", "queued", "steer"]))],
      choose: [3, (tab) => {
        const t = tab.s.current(), e = t.entries.filter((e) => e.unsent || (e.kind === "user" && !sideOf(tab)?.name !== e.to?.agent && tab.s.waitsFor(t, e)?.free && chance(0.3)));
        if (e.length) { const x = pick(e); say("person sends", x.id); choices.set(x.id, (choices.get(x.id) ?? 0) + 1); texts.set(x.id, tab.n); aim(x, tab, true); tab.s.sendUnsent(t, x.id); if (x.mode === "queued") aim(x, tab, true); }
      }],
      drop: [4, dropConn],
      connect: [7, (tab) => { if (!conn) connect(tab); }],
      own: [has.page ? 12 : 0, (tab) => stepOwn(tab)],
      change: [has.page ? 5 : 0, change],
      write: [has.store ? 10 : 0, (tab) => tab.st.flush()],
      open: [3, async () => {
        // (reloaded, or a second tab opened)
        const keep = has.tabs && chance(0.5);
        if (!keep) everySide(dropConn);
        if (!keep) { for (const t of tabs) leave(t); tabs = []; }
        const t = await openTab();
        if (chance(0.6)) connect(t);
      }],
      restart: [has.restart ? 2 : 0, () => {
        say("the agent starts again");
        // (what was on its way to it goes with it: the page can't know)
        if (conn) conn.up = conn.up.filter(([m]) => m !== "chat.message");
        begun++;
        begin();
        toPage({ method: "ready", params: { instance: A.instance, told: chance(0.5) } });
      }],
      trim: [has.trim ? 2 : 0, () => { const cut = A.log.splice(0, int(A.log.length + 1)); if (cut.length) { say("the log is cut"); cutAt.set(runs, (A.floor = cut.at(-1).seq)); if (conn) conn.lossy = true; trimmed = true; } }],
      room: [has.refuse ? 4 : 0, () => { if (conn) { conn.room = !conn.room; say("room", conn.room); } }],
      mute: [has.mute ? 1 : 0, () => { A.mute = !A.mute; say("mute", A.mute); if (conn && A.mute) conn.lossy = true; }],
      time: [6, () => pass(pick([100, 500, 1000, 1000, 5000, 15_000, HELD_MS]))],
    };
    const line = Object.entries(acts).map(([name, [w, f]]) => [w * (name === "deliver" ? 1 : pick([0.3, 1, 1, 3])), f]), sum = line.reduce((a, [w]) => a + w, 0);
    for (let i = 0, n = 15 + int(60); i < n; i++) await step(() => {
      if (has.two) use(chance(0.5) ? sides[0] : sides[1]);
      let r = rnd() * sum;
      const act = line.find(([w]) => (r -= w) < 0) ?? line[0];
      return act[1](has.store && chance(0.4) ? pick(tabs) : conn?.tab ?? pick(tabs));
    });
    // everything can go again: what waits goes, on this connection, then on a new one
    everySide(() => { A.mute = false; });
    settling = true;
    const settle = async () => {
      for (let i = 0; i < 200; i++) {
        const moved = everySide(() => conn?.up.length || conn?.down.length).some(Boolean) || tabs.some((x) => x.own);
        for (const x of tabs) await step(() => stepOwn(x, true));
        await step(() => everySide(() => { while (conn?.up.length || conn?.down.length) { heard(); deliver(); for (const tab of tabs) look(tab); } }));
        if (sides.some((x) => x.A.turn)) await step(() => everySide(() => { if (A.turn) finish(); }));
        else if (!moved && i > 3) return;
        await step(() => pass(i ? 1000 : 2 * HELD_MS + 5000));
      }
      fail("it never settles");
    };
    if (everySide(() => (conn ? (conn.room = true) : false)).some(Boolean)) await settle();
    // (two agents: each to its own tab where two share their chats, else the one tab to one after the other, twice, as the
    //  one it isn't connected to goes on meanwhile)
    const tab = conn?.tab ?? pick(tabs), apart = has.two && has.store && tabs.length > 1;
    for (const x of has.two && !apart ? [...sides, ...sides] : apart ? sides : [side]) {
      const to = apart && x !== sides[0] ? tabs.find((y) => y !== tab) : tab;
      await step(() => { use(x); connect(to); });
      await settle();
    }
    if (has.store) {
      // (what a tab seemed to run as this one looked is looked at again in a while)
      for (let i = 0; i < 2; i++) { await step(() => pass(100_000)); await settle(); }
      // (the tabs' copies are one, as stored, and nothing is written any more)
      await step(() => pass(5000));
      const n = writes_;
      await step(() => pass(5000));
      if (writes_ !== n) fail("the tabs go on writing over each other");
      // (a log a tab asked for just now is answered)
      await settle();
      if (db.recs.has(C)) for (const x of tabs) if (JSON.stringify(x.s.current()) !== db.recs.get(C).json) fail("a tab's copy isn't the stored one", { tab: x.n, here: x.s.current(), stored: JSON.parse(db.recs.get(C).json) });
    }
    // ---- at the end: nothing waits, runs or is unresolved, and each message is where it belongs
    const s = tab.s, t = s.current();
    if (s.held.size) fail("a log is still awaited");
    if (s.isRunning(t) || s.isAway(t)) fail("a turn is still running or away", { running: s.isRunning(t) });
    if (s.queues.get(C)?.length || t.queue) fail("the queue still waits", t.queue);
    if (t.agent_gap || Object.values(t.agent_runs ?? {}).some((r) => r.agent_gap && sides.some((x) => placeIn(t, x.A.instance) === r))) fail("a gap is left", t.agent_gap);
    for (const e of t.entries) {
      if (e.kind === "user" && e.mode === "queued" && !e.unsent) fail("a message is neither sent nor marked not sent", e);
      if (e.kind === "turn" && !e.outcome) fail("a turn has no end", e.turn_id);
    }
    for (const p of person) if (p.tab === tab && !t.entries.some((e) => e.id === p.id)) fail("a message is gone", p.id);
    const order = t.entries.filter((e) => e.kind === "turn").map((e) => turns.get(e.turn_id)).filter(Boolean);
    // (the store puts what two copies each have alone in the order each has it, which says nothing of one against the other)
    if (!has.store) for (let i = 1; i < order.length; i++) if (order[i].side === order[i - 1].side && (order[i].run < order[i - 1].run || (order[i].run === order[i - 1].run && order[i].first < order[i - 1].first))) fail("turns are out of order", order.map((x) => x.id));
    // (of this run, all its log had: each turn with its end and its text)
    if (!has.restart && !has.trim && !has.mute && !everySide(() => blind).some(Boolean)) for (const turn of turns.values()) {
      const e = t.entries.find((e) => e.turn_id === turn.id);
      if (!e) { if (![...holes].length && !gaveUp()) fail("a turn is missing", turn.id); continue; }
      if (cut.has(turn.id)) continue;
      if (e.outcome !== turn.end && !gaveUp()) fail("a turn has another end", { turn: turn.id, shown: e.outcome, end: turn.end });
      const got = shown(e);
      for (const x of turn.texts) if (!got.includes(x.mark) && !holes.has(x.mark) && !(gaveUp() || has.refuse)) fail("text is lost", { turn: turn.id, x: x.mark });
    }
  };
  /** An ask went unanswered for its whole time (a slow connection): what was missed then stays missing. */
  const gaveUp = () => slow;
  let slow = false;
  const release = ChatSession.prototype.release;
  ChatSession.prototype.release = function (t) { slow = true; return release.call(this, t); };
  try { await run(); } finally { ChatSession.prototype.release = release; }
  return { slow, trimmed, sent: sent.size, turns: turns.size, own: own.size };
}

if (process.env.TRACE) { try { await sequence(FIRST, true); } catch (e) { console.log(e.stack, JSON.stringify(e.more, null, 1)); } process.exit(); }
const failures = new Map();
let messages = 0, turnsSeen = 0, ownSeen = 0;
const t0 = performance.now();
for (let seed = FIRST; seed < FIRST + N; seed++) {
  try { const r = await sequence(seed); messages += r.sent; turnsSeen += r.turns; ownSeen += r.own; }
  catch (e) { const f = failures.get(e.message) ?? { n: 0, seed, more: e.more, stack: e.more ? "" : e.stack }; f.n++; failures.set(e.message, f); }
}
for (const [what, f] of failures) console.log("FAIL", what, `(${f.n} of ${N}, first seed ${f.seed})`, (JSON.stringify(f.more) ?? "").slice(0, 300), f.stack ?? "");
console.log(failures.size ? "test-session-model: failed" : `ok: the agents chat's session against its model, ${N} interleavings (${messages} messages, ${turnsSeen} turns, ${ownSeen} of the page's own) in ${Math.round(performance.now() - t0)} ms`);
process.exit(failures.size ? 1 : 0);
