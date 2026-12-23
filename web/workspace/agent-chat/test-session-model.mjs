// ci: web-runner order=373 runner=bun
// The agents chat's session (web/workspace/agent-chat/session.ts) against a model of an agent that keeps a log and of
// its connection: random interleavings of live events, repeated ones, logs asked for and refused, answered in parts,
// late or never, lost connections, reloads, a second tab with the same kept chats, an agent that starts again (behind
// the same connection too), a log that no longer reaches back, and messages sent, queued, steered and refused. After
// every step: no text lost, doubled or in another turn, no artifact back to an older write, no message sent twice for
// one choice or while a turn runs, none kept as sent that didn't go, nothing kept back past its time; and at the end
// everything is resolved.
//   bun web/workspace/agent-chat/test-session-model.mjs [sequences] [first seed]
const { ChatSession, HELD_MS } = await import("./session.ts");
const N = Number(process.argv[2] ?? 4000), FIRST = Number(process.argv[3] ?? 1);

const mulberry32 = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// (the timers, run by hand)
let now = 0, timerId = 0, timers = new Map();
globalThis.setTimeout = (f, ms = 0) => (timers.set(++timerId, { at: now + ms, f }), timerId);
globalThis.clearTimeout = (i) => void timers.delete(i);

function sequence(seed, trace) {
  const rnd = mulberry32(seed), int = (n) => Math.floor(rnd() * n), chance = (p) => rnd() < p, pick = (xs) => xs[int(xs.length)];
  now = 0;
  timers = new Map();
  // (which faults this sequence has: with none of them, not even text inside a turn may be missing)
  const cardsShown = chance(0.7); // (over a runner, a card without its digest is refused, never shown)
  const has = { refuse: chance(0.5), mute: chance(0.25), restart: chance(0.4), trim: chance(0.3), over: chance(0.3), tabs: chance(0.4) };
  const say = (...x) => { if (trace) console.log(String(now).padStart(6), ...x); };
  const fail = (what, more) => { throw Object.assign(new Error(what), { more }); };

  let trimmed = false, blind = false, backlog = false, settling = false;
  // ---- the agent: one run, its counter (other conversations use numbers too), its log of the one conversation
  let runs = 0, C = "chat";
  const turns = new Map(); // (every turn there was: its run, the numbers of its text, its end, the first number)
  const steers = new Map(); // (a steer's id: the turn it was delivered into)
  const A = { instance: "", seq: 0, log: [], floor: 0, turn: null, inbox: [], n: 0, mute: false };
  const cutAt = new Map(); // (by run: the last number its log no longer has)
  const begin = () => { cutAt.set(runs + 1, 0); A.instance = (++runs).toString(16).padStart(16, "0"); A.seq = 0; A.log = []; A.floor = 0; A.turn = null; A.inbox = []; };
  begin();
  const write = (method, params, live = true) => {
    A.seq += 1 + (chance(0.3) ? int(3) : 0);
    const e = { seq: A.seq, method, params: { conversation: C, ...params } };
    A.log.push(e);
    if (live) toPage({ method, params: { ...e.params, seq: e.seq } });
    return e.seq;
  };
  const event = (turn_id, event) => write("turn.event", { turn_id, event });
  let made = 0;
  const startTurn = (forId) => {
    const id = "T" + ++made;
    A.turn = id;
    const t = { id, run: runs, forId, texts: [], end: undefined };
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
    } else if (r < 0.85) event(t.id, { type: "artifact", id: "a" + int(2), kind: "markdown", title: "S", body: String(++writes) });
    else {
      const id = "q" + t.id, open = t.card === undefined;
      t.card = open ? "open" : "approved";
      event(t.id, { type: "attention", id, kind: "approval", state: t.card, title: "Allow WebFetch?", summary: "https://example.com", detail: "{}" });
    }
    return n;
  };
  let writes = 0;
  const finish = (outcome = "completed") => {
    const t = turns.get(A.turn);
    A.turn = null;
    t.end = outcome;
    t.endSeq = event(t.id, { type: "turn_finished", outcome });
    if (A.inbox.length) startTurn(A.inbox.shift());
  };
  const agentHears = (m, p) => {
    if (m === "chat.interrupt") return void (A.turn && finish("interrupted"));
    if (m === "chat.message") {
      if (p.steer) {
        write("chat.message", p, false);
        if (!A.turn) return void write("chat.rejected", { id: p.id, reason: { code: "cancelled", message: "x" } });
        write("chat.receipt", { id: p.id, state: "steering", turn_id: A.turn });
        if (chance(0.8)) { steers.set(p.id, A.turn); write("chat.receipt", { id: p.id, state: "delivered", ...(has.trim || chance(0.7) ? { turn_id: A.turn } : {}) }); }
        return;
      }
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
  let conn = null;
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
    say("connect tab", tab.n);
    const c = (conn = { tab, up: [], down: [], live: [], at: now, first: undefined, lossy: false, room: !(has.refuse && !settling && chance(0.5)), busy: new Set(), known: undefined, heard: [] });
    const p = {
      state: "granted", link: cardsShown ? null : {}, hello: { agent: { name: "Claude" }, features: ["chat.resume", "chat.steer"], log: { instance: A.instance } },
      notifyWhy(m, params) {
        if (conn !== c) return "closed";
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
      },
      notify(m, params) { return p.notifyWhy(m, params) === "ok"; },
    };
    tab.pairing = p;
    if (A.mute) c.lossy = true;
    // (a tab from before the chat had an agent, while another tab used it: it doesn't know there is a log to ask for)
    if (A.log.length && !tab.s.marked(tab.s.current())) c.lossy = blind = backlog = true;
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
    if (q.event?.type === "turn_finished") c.busy.delete(turns.get(q.turn_id).forId);
    if (m.method === "chat.replay") for (const e of q.events) if (e.params.event?.type === "turn_finished") c.busy.delete(turns.get(e.params.turn_id).forId);
    if (m.method !== "chat.replay") { c.heard.push(m); if (q.event?.type === "text_delta") c.live.push({ at: now, turn: q.turn_id, mark: q.event.text, run: m.run }); }
    s.onAgent(m.method, structuredClone(q), pairing);
  };

  // ---- the page's tabs, over the same kept chats
  let stored = null, tabs = [], tabN = 0;
  const sent = new Map(), went = new Set(), choices = new Map(), elsewhere = new Set(), big = new Set(), texts = new Map(), holes = new Set();
  const openTab = () => {
    const tab = { n: ++tabN, pairing: null, newest: new Map(), settled: new Set() };
    tab.s = new ChatSession({
      load: () => (stored ? JSON.parse(stored) : { threads: [{ id: C, title: "New chat", entries: [], artifacts: [], applied_seq: 0 }], current: C }),
      store: (x) => { if (!tab.gone) stored = JSON.stringify(x); },
      pairing: () => tab.pairing, mayDemo: () => false, emitted() {}, changed() {}, notSent() {},
    });
    tab.s.endInterrupted();
    tabs.push(tab);
    say("tab", tab.n, "opened");
    return tab;
  };
  const sends = (c, p) => {
    const n = (sent.get(p.id) ?? 0) + 1;
    sent.set(p.id, n);
    went.add(p.id);
    // (one queued on a page that is still open, sent by a tab opened later: the known limit)
    if (texts.get(p.id) !== c.tab.n && tabs.some((x) => x.n === texts.get(p.id))) elsewhere.add(p.id);
    if (n > (choices.get(p.id) ?? 0) && !elsewhere.has(p.id)) fail("a message is sent twice", { id: p.id });
    if (p.steer) return;
    // (`backlog`: a message sent without the log waits at the agent, so whose turn ends isn't known)
    if ((c.busy.size && !backlog) || c.known) fail("a message is sent while a turn runs", { id: p.id, known: c.known, busy: [...c.busy] });
    c.busy.add(p.id);
  };
  const submit = (tab, mode) => {
    const t = tab.s.current(), n = t.entries.length, before = t.entries.length;
    const text = "msg" + ++A.n;
    // (its id is the page's: over the limit or not is said of the text)
    const over = has.over && chance(0.15), was = tab.pairing?.notifyWhy;
    if (tab.pairing) tab.pairing.notifyWhy = (m, p) => { if (m === "chat.message" && p.text === text) { if (over) big.add(p.id); if (!choices.has(p.id)) { choices.set(p.id, 1); texts.set(p.id, tab.n); } } return was(m, p); };
    tab.s.submit(text, mode);
    if (tab.pairing) tab.pairing.notifyWhy = was;
    const e = t.entries.slice(before).find((x) => x.text === text);
    say("person", mode, text, "->", e ? `${e.id} ${e.mode}` : "not taken");
    if (e && !choices.has(e.id)) { choices.set(e.id, 1); texts.set(e.id, tab.n); if (over) big.add(e.id); }
    if (e) person.push({ id: e.id, tab });
    return n;
  };
  const person = [];

  // ---- what must hold after every step
  const shown = (turn) => turn.parts.filter((p) => p.kind === "message").map((p) => p.text).join("").split(";").filter(Boolean).map((x) => x + ";");
  const look = (tab) => {
    const t = tab.s.current(), ids = new Set();
    for (const e of t.entries) {
      const id = e.id ?? e.turn_id;
      if (ids.has(id)) fail("an entry is shown twice", { id });
      ids.add(id);
      if (e.kind === "user") {
        // (one that stops the turn is shown as sent at once, and goes as soon as it has stopped)
        if (e.mode === "sent" && !went.has(e.id) && !(tab.pairing && t.queue?.includes(e.id))) fail("a message that never went is shown as sent", e);
        continue;
      }
      const turn = turns.get(e.turn_id), marks = turn.texts.map((x) => x.mark);
      let at = -1;
      for (const x of shown(e)) {
        const i = marks.indexOf(x);
        if (i < 0) fail("text in another turn", { turn: e.turn_id, x });
        if (i <= at) fail("text doubled or out of order", { turn: e.turn_id, text: shown(e) });
        // (missing before what is shown: only where the log couldn't be had)
        for (let k = at + 1; k < i; k++) if (!holes.has(marks[k])) { if ((conn?.tab !== tab || !conn.lossy) && turn.texts[k].seq > cutAt.get(turn.run)) fail("text is missing", { turn: e.turn_id, x: marks[k] }); holes.add(marks[k]); }
        at = i;
      }
      for (const p of e.parts) if (p.kind === "steer" && steers.get(p.id) !== e.turn_id) fail("a steer in another turn", { steer: p.id, turn: e.turn_id, into: steers.get(p.id) });
      for (const a of Object.values(e.attention)) { if (a.state !== "open") tab.settled.add(a.id); else if (tab.settled.has(a.id)) fail("a settled card is open again", a); }
    }
    // (what is behind the page's number is on the page, or was where the log couldn't be had)
    if (conn?.tab === tab && t.agent_instance === A.instance) for (const turn of turns.values()) if (turn.run === runs) {
      const e = t.entries.find((e) => e.turn_id === turn.id), got = e ? shown(e) : [];
      if (e?.outcome === "interrupted" && turn.end !== "interrupted") continue;
      const to = Math.max(t.agent_gap ? t.agent_gap.after : t.agent_seq, t.agent_gap?.turns.find((g) => g.id === turn.id)?.last ?? 0);
      for (const x of turn.texts) if (x.seq <= to && !got.includes(x.mark) && !holes.has(x.mark)) {
        if (!conn.lossy && x.seq > cutAt.get(runs)) fail("text behind the page's number is missing", { turn: turn.id, x: x.mark });
        holes.add(x.mark);
      }
    }
    for (const a of t.artifacts) { const n = Number(a.body); if (n < (tab.newest.get(a.id) ?? 0)) fail("an artifact goes back to an older write", a); tab.newest.set(a.id, n); }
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
  const step = (f) => {
    f();
    if (trace) for (const tab of tabs) {
      const t = tab.s.current(), h = tab.s.held.get(C);
      const now = [`   tab ${tab.n}: seq ${t.agent_seq} gap ${JSON.stringify(t.agent_gap)} wait ${h ? `${h.ask}${h.over ? " over" : ""} ${h.items.map((x) => x.seq)}` : "-"} running ${tab.s.isRunning(t)}`, t.entries.map((e) => (e.kind === "turn" ? `${e.turn_id}:${e.outcome ?? (e.away ? "away" : "open")}:${shown(e)}` : `${e.id}:${e.unsent ? "unsent" : e.mode}${t.queue?.includes(e.id) ? " waiting" : ""}`)).join(" ")].join(" | ");
      if (now !== tab.was) say((tab.was = now));
    }
    for (const tab of tabs) look(tab);
  };
  const pass = (ms) => {
    for (const end = now + ms; ; ) {
      let next;
      for (const [i, x] of timers) if (x.at <= end && (!next || x.at < next[1].at)) next = [i, x];
      // (looked at just after what is kept back is due, too)
      const due = conn?.first === undefined ? end : conn.first + HELD_MS + 1;
      if (now < due && due < end && (!next || next[1].at > due)) { now = due; for (const tab of tabs) look(tab); continue; }
      if (!next) { now = end; break; }
      timers.delete(next[0]);
      now = next[1].at;
      // (its time is over as the timer runs, so what is shown then may have gaps)
      if (conn?.first !== undefined && now >= conn.first + HELD_MS) conn.lossy = true;
      next[1].f();
    }
  };

  // ---- the steps
  const run = () => {
    openTab();
    connect(tabs[0]);
    // (some begin with two tabs on one restored queue, a turn still running: a start chance alone rarely makes)
    if (has.tabs && chance(0.3)) {
      const all = () => { for (let i = 0; i < 40 && conn && (conn.up.length || conn.down.length); i++) step(() => { heard(); deliver(); }); };
      step(() => submit(tabs[0], "sent"));
      all();
      step(() => submit(tabs[0], "queued"));
      step(() => { dropConn(); tabs[0].gone = true; tabs = []; connect(openTab()); });
      all();
      step(() => openTab());
      if (chance(0.7)) step(() => connect(tabs[1]));
    }
    // (each sequence has its own weights for what happens, so that rare meetings of a few of them come up often)
    const acts = {
      deliver: [27, deliver],
      heard: [13, heard],
      agent: [17, () => {
        if (A.turn) return chance(0.75) ? more() : finish();
        // (a turn begun by something else than this page, while it is away)
        if (!conn && stored?.includes('"agent":true') && chance(0.5)) startTurn("else" + made);
      }],
      // (a live message again; the more so one applied before its log)
      again: [6, (tab) => {
        const all = conn ? conn.heard : [], gap = tab.s.current().agent_gap, early = gap ? all.filter((m) => m.params.seq > gap.after) : [];
        const m = early.length && chance(0.7) ? pick(early) : all.length ? pick(all) : undefined;
        if (m) { say("again", m.params.seq); conn.tab.s.onAgent(m.method, structuredClone(m.params), conn.tab.pairing); }
      }],
      submit: [10, (tab) => submit(tab, pick(["sent", "sent", "queued", "queued", "steer"]))],
      choose: [3, (tab) => {
        const e = tab.s.current().entries.filter((e) => e.unsent);
        if (e.length) { const x = pick(e); say("person sends", x.id); choices.set(x.id, (choices.get(x.id) ?? 0) + 1); texts.set(x.id, tab.n); tab.s.sendUnsent(tab.s.current(), x.id); }
      }],
      drop: [4, dropConn],
      connect: [7, (tab) => { if (!conn) connect(tab); }],
      open: [3, () => {
        // (reloaded, or a second tab opened)
        const keep = has.tabs && chance(0.5);
        if (conn && !keep) dropConn();
        if (!keep) { for (const t of tabs) t.gone = true; tabs = []; }
        const t = openTab();
        if (chance(0.6)) connect(t);
      }],
      restart: [has.restart ? 2 : 0, () => {
        say("the agent starts again");
        // (what was on its way to it goes with it: the page can't know)
        if (conn) conn.up = conn.up.filter(([m]) => m !== "chat.message");
        begin();
        toPage({ method: "ready", params: { instance: A.instance, told: chance(0.5) } });
      }],
      trim: [has.trim ? 2 : 0, () => { const cut = A.log.splice(0, int(A.log.length + 1)); if (cut.length) { say("the log is cut"); cutAt.set(runs, (A.floor = cut.at(-1).seq)); if (conn) conn.lossy = true; trimmed = true; } }],
      room: [has.refuse ? 4 : 0, () => { if (conn) { conn.room = !conn.room; say("room", conn.room); } }],
      mute: [has.mute ? 1 : 0, () => { A.mute = !A.mute; say("mute", A.mute); if (conn && A.mute) conn.lossy = true; }],
      time: [6, () => pass(pick([100, 500, 1000, 1000, 5000, 15_000, HELD_MS]))],
    };
    const line = Object.entries(acts).map(([name, [w, f]]) => [w * (name === "deliver" ? 1 : pick([0.3, 1, 1, 3])), f]), sum = line.reduce((a, [w]) => a + w, 0);
    for (let i = 0, n = 15 + int(60); i < n; i++) step(() => {
      let r = rnd() * sum;
      const act = line.find(([w]) => (r -= w) < 0) ?? line[0];
      act[1](conn?.tab ?? pick(tabs));
    });
    // everything can go again: what waits goes, on this connection, then on a new one
    A.mute = false;
    settling = true;
    const settle = () => {
      for (let i = 0; i < 200; i++) {
        const moved = conn.up.length || conn.down.length;
        step(() => { while (conn.up.length || conn.down.length) { heard(); deliver(); for (const tab of tabs) look(tab); } });
        if (A.turn) step(() => finish());
        else if (!moved && i > 3) return;
        step(() => pass(i ? 1000 : 2 * HELD_MS + 5000));
      }
      fail("it never settles");
    };
    if (conn) { conn.room = true; settle(); }
    const tab = conn?.tab ?? pick(tabs);
    step(() => connect(tab));
    settle();
    // ---- at the end: nothing waits, runs or is unresolved, and each message is where it belongs
    const s = tab.s, t = s.current();
    if (s.held.size) fail("a log is still awaited");
    if (s.isRunning(t) || s.isAway(t)) fail("a turn is still running or away", { running: s.isRunning(t) });
    if (s.queues.get(C)?.length || t.queue) fail("the queue still waits", t.queue);
    if (t.agent_gap) fail("a gap is left", t.agent_gap);
    for (const e of t.entries) {
      if (e.kind === "user" && e.mode === "queued" && !e.unsent) fail("a message is neither sent nor marked not sent", e);
      if (e.kind === "turn" && !e.outcome) fail("a turn has no end", e.turn_id);
    }
    for (const p of person) if (p.tab === tab && !t.entries.some((e) => e.id === p.id)) fail("a message is gone", p.id);
    const order = t.entries.filter((e) => e.kind === "turn").map((e) => turns.get(e.turn_id));
    for (let i = 1; i < order.length; i++) if (order[i].run < order[i - 1].run || (order[i].run === order[i - 1].run && order[i].first < order[i - 1].first)) fail("turns are out of order", order.map((x) => x.id));
    // (of this run, all its log had: each turn with its end and its text)
    if (!has.restart && !has.trim && !has.mute && !blind) for (const turn of turns.values()) {
      const e = t.entries.find((e) => e.turn_id === turn.id);
      if (!e) { if (![...holes].length && !gaveUp()) fail("a turn is missing", turn.id); continue; }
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
  try { run(); } finally { ChatSession.prototype.release = release; }
  return { slow, trimmed, sent: sent.size, turns: turns.size };
}

if (process.env.TRACE) { try { sequence(FIRST, true); } catch (e) { console.log(e.stack, e.more); } process.exit(); }
const failures = new Map();
let messages = 0, turnsSeen = 0;
const t0 = performance.now();
for (let seed = FIRST; seed < FIRST + N; seed++) {
  try { const r = sequence(seed); messages += r.sent; turnsSeen += r.turns; }
  catch (e) { const f = failures.get(e.message) ?? { n: 0, seed, more: e.more, stack: e.more ? "" : e.stack }; f.n++; failures.set(e.message, f); }
}
for (const [what, f] of failures) console.log("FAIL", what, `(${f.n} of ${N}, first seed ${f.seed})`, (JSON.stringify(f.more) ?? "").slice(0, 300), f.stack ?? "");
console.log(failures.size ? "test-session-model: failed" : `ok: the agents chat's session against its model, ${N} interleavings (${messages} messages, ${turnsSeen} turns) in ${Math.round(performance.now() - t0)} ms`);
process.exit(failures.size ? 1 : 0);
