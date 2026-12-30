// ci: web-runner order=373 runner=bun
// The agents chat's conversation (web/workspace/agent-chat/session.ts), apart from any page: the threads it keeps, the
// person's messages and their queue, a scripted turn where the host offers one, the paired agent's turns, a message
// that couldn't go, and the turns a closed page or a lost pairing leave running.
//   bun web/workspace/agent-chat/test-session.mjs
const { ChatSession } = await import("./session.ts");
const { readerItems } = await import("./reader-model.ts");

const results = [];
const check = (ok, what, detail) => { results.push([!!ok, what]); if (!ok) console.log("FAIL", what, JSON.stringify(detail)?.slice(0, 500)); };

/** A host with a scripted turn that waits until it's finished by hand, and a pairing the test sets. */
function host(over = {}) {
  const h = {
    stored: null, emitted: [], replayed: [], changed: [], notSent: [], demos: [], pairing: null, mayDemo: () => true, kept: null,
    load: () => h.kept,
    store: (s) => { h.stored = JSON.parse(JSON.stringify(s)); },
    demo: (prompt, emit) => {
      let finish;
      const turn = { prompt, emit, interrupted: 0, answers: [], interrupt() { turn.interrupted++; }, answer(id, approve) { turn.answers.push([id, approve]); }, done: new Promise((r) => (finish = r)) };
      turn.finish = () => { emit({ type: "turn_finished", outcome: "completed" }); finish(); };
      h.demos.push(turn);
      return turn;
    },
    ...over,
  };
  return {
    h,
    host: { load: () => h.load(), store: (s) => h.store(s), pairing: () => h.pairing, demo: h.demo && ((p, e) => h.demo(p, e)), mayDemo: (t) => h.mayDemo(t), emitted: (t, d, r) => { h.emitted.push([t.id, d.type]); if (r) h.replayed.push([t.id, d.type]); }, changed: (all) => h.changed.push(all), notSent: (why) => h.notSent.push(why) },
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
/** A granted pairing that records what it's sent; `answer` says what notifyWhy returns. */
const pairing = (answer = "ok") => {
  const p = { state: "granted", hello: { agent: { name: "Claude" } }, sent: [], notifyWhy(m, params) { p.sent.push([m, params]); return answer; }, notify(m, params) { return p.notifyWhy(m, params) === "ok"; } };
  return p;
};

// a first visit, and kept threads that can't be read: one new chat
{
  const { host: hs } = host();
  const s = new ChatSession(hs);
  check(s.state.threads.length === 1 && s.current().title === "New chat" && s.state.current === s.current().id, "a first visit: one new chat, current", s.state);
  const { h, host: hb } = host();
  h.kept = { threads: "nope" };
  check(new ChatSession(hb).state.threads.length === 1, "kept threads that aren't a list: a new chat instead");
}

// kept threads with a search's words in them (a review, Dec 22: withheld words are never kept): dropped as they're read,
// and the chats written again without them once the host can draw; a Python call's code stays
{
  const { h, host: hs } = host();
  const kept = () => ({ threads: [{ id: "k", title: "K", artifacts: [], applied_seq: 3, entries: [{ kind: "turn", turn_id: "t", state: "completed", outcome: "completed", parts: [], attention: {}, started: 0, tools: { a: { call: "a", tool: "WebSearch", name: "WebSearch", input: "orchid colors", status: "ok", output: "" }, b: { call: "b", tool: "run_python", name: "Ran Python", input: "print(1)", status: "ok", output: "" } } }] }], current: "k" });
  h.kept = kept();
  const s = new ChatSession(hs);
  check(!/orchid/.test(JSON.stringify(s.state)) && h.stored === null, "a kept search's words: dropped as the chats are read, nothing written before the host can draw", s.state);
  s.endInterrupted();
  check(h.stored && !/orchid/.test(JSON.stringify(h.stored)) && /print\(1\)/.test(JSON.stringify(h.stored)), "…then the chats are kept without them; a Python call's code stays", h.stored);
  const { h: h2, host: hs2 } = host();
  h2.kept = kept(); delete h2.kept.threads[0].entries[0].tools.a;
  new ChatSession(hs2).endInterrupted();
  check(h2.stored === null, "nothing to drop: nothing written");
}

// the person's message: empty, inert, a note
{
  const { h, host: hs } = host({ mayDemo: () => false });
  const s = new ChatSession(hs);
  check(s.submit("   ", "sent") === false && s.current().entries.length === 0, "an empty message isn't taken");
  check(s.submit("hello", "sent") === false && s.current().entries.length === 0 && h.demos.length === 0, "not connected, in a chat the demo may not answer: not taken (the draft stays)");
  check(s.submit("a note", "note") === true && s.current().entries.at(-1)?.mode === "note" && h.demos.length === 0, "a note still posts, to nobody");
  check(s.current().title === "a note" && h.stored?.threads?.[0]?.title === "a note", "the first message names the chat, and the chat is kept");
}

// the chat's title (title.ts): what a message gives, and what the page makes of a chat's first messages
{
  const { titleFrom, isNamed } = await import("./title.ts");
  const says = [
    ["hello world in rust", "hello world in rust"], ["Hi Claude,\n\n**Compute** the [rank](https://x.org/a_b) of `E`", "Compute the rank of E"], ["Hi! What is $x_1 * y_2 * z$?", "What is $x_1 * y_2 * z$?"],
    ["```python\nprint(1)\n```\nwhy does this fail?", "why does this fail?"], ["```py\nprint(1)\n```", "print(1)"], ['<img src="/A/x.png" alt="image" width="300">\n\nSolve this <b>integral</b>', "Solve this integral"],
    ["![pic](</A b/x.png>) - [ ] 2*3*4, a<b and __init__ in snake_case_name", "2*3*4, a<b and __init__ in snake_case_name"], ["see https://www.arxiv.org/abs/2401.1?x=1#a", "see arxiv.org/abs/2401.1"], ["# Plan\n- a", "Plan"], ["hi-res images of cats", "hi-res images of cats"],
    ["1/2 + 1/3", "1/2 + 1/3"], ["2+2", "2+2"], ["Evaluate `a<b>c`", "Evaluate a<b>c"], ["``x`y`` and `*z*`", "x`y and *z*"], ["_Factor_ 91", "Factor 91"], ["![plot](plot.png 'caption')\nPlot x", "Plot x"],
    ["Explain the function compute_characteristic_polynomial(A)", "Explain the function…"], ["compute_characteristic_polynomial_of_a_matrix_over_a_ring(A)", "compute_characteristic_polynomial_of_a_matrix_o…"],
    ["Please find every prime below one hundred thousand", "Please find every prime below one hundred…"], ["Image: `/Attachments/c/1f.png`\n\nread the axis labels", "read the axis labels"],
  ];
  for (const [text, title] of says) { const r = titleFrom(text); check(r.says && r.title === title, `a title from ${JSON.stringify(text)}`, r); }
  for (const [text, title] of [["hi", "hi"], ["Hello, Claude!", "Hello, Claude!"], ["test 2", "test 2"], ["hi, can you see this?", "hi, can you see this?"], ['<img src="/A/x.png" alt="i" width="3">\n\ncan you see this?', "can you see this?"], ["![x](/A/x.png)", "Picture"], ["File: `browser:/Attachments/c/data.csv`", "data.csv"], ["???", "???"]]) {
    const r = titleFrom(text);
    check(!r.says && r.title === title, `${JSON.stringify(text)}: a title only until more is said`, r);
  }
  const t0 = performance.now();
  for (const s of ["*a", "[", "<a x=1", "_a ", "`", "hi ", "[a](", "~~a", "https://", "test "]) titleFrom(s.repeat(400_000 / s.length) + "x");
  check(performance.now() - t0 < 1000, "a huge message is titled at once", performance.now() - t0);

  const said = (...texts) => { const { h, host: hs } = host(); const s = new ChatSession(hs); for (const x of texts) { s.submit(x, "note"); const t = Date.now(); while (Date.now() === t); } return { h, s, t: s.current() }; };
  check(said("hi").t.title === "hi" && said("hi", "hello?", "Factor 91").t.title === "Factor 91" && said("Factor 91", "and 93").t.title === "Factor 91", "a greeting names the chat until a message says more; then its title stays");
  check(said("Factor 91").h.stored.threads[0].title === "Factor 91", "…and it's kept");
  check(said("hi", "hello", "test", "ok", "ping", "yes", "Factor 91").t.title === "Factor 91", "…however many greetings came first");
  // (a chat kept by a page before this one: "hi" though more was said; one the person had named; one they name now)
  const kept = (title, texts, over = {}) => ({ id: title, title, entries: texts.map((text, i) => ({ kind: "user", id: title + i, text, mode: "sent", time: i })), artifacts: [], applied_seq: 0, ...over });
  const { h, host: hs } = host();
  h.kept = { current: "Mine", threads: [kept("Mine", ["hi"]), kept("hi", ["hi", "Factor 91"]), kept("Old name", ["hi", "Factor 91"]), kept("<img src=\"/A/x.png\" alt=\"image\" width=\"300\">".slice(0, 48), ["<img src=\"/A/x.png\" alt=\"image\" width=\"300\">\nread it aloud"]), kept("New chat", []), kept("hello", ["hello", "Factor 91"], { named: true })] };
  const s = new ChatSession(hs), titles = s.state.threads.map((t) => t.title);
  check(titles.join("|") === "Mine|Factor 91|Old name|read it aloud|New chat|hello", "chats kept from before: one called by its greeting gets its title; a name the person gave stays, marked or not, one that is a greeting too", titles);
  // (named by the person in a page before this one, as one of their later messages puts it)
  { const { h: h2, host: hs2 } = host(); h2.kept = { current: "b", threads: [{ ...kept("Budget", ["Review the budget", "Budget"]), id: "b" }] }; const x = new ChatSession(hs2); x.submit("and next year's", "note"); check(x.current().title === "Budget", "a name the person gave before, the same as a later message of theirs: it stays", x.current().title); }
  // (the page's own title, in a chat an older page renames: a name again)
  { const t = said("hi", "Factor 91").t; check(!isNamed(t) && isNamed({ ...t, title: "Mine" }), "the page's own title is known as such, and one an older page gives after it as the person's", t); }
  {
    const { betterTitle } = await import("./title.ts"), t = (...x) => kept("x", x);
    check(betterTitle(t("hi", "Factor 91"), "hi") === "Factor 91" && betterTitle(t("hi", "ok"), "hi") === null && betterTitle(t("hi", "Factor 91"), "Budget") === null && betterTitle(t("Factor 91", "and 93"), "Factor 91") === null && betterTitle(t(), "hi") === null, "a host's chat called by its greeting: a better title once more is said; a name stays");
  }
  s.submit("Plot sin(x)", "note");
  check(s.current().title === "Mine" && isNamed(s.current()), "a message in a chat the person named: the name stays", s.current().title);
}

// the scripted turn: sent, queued behind it, sent while it runs
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  check(s.submit("first", "sent") && h.demos.length === 1 && s.isRunning(s.current()), "a message starts the scripted turn", h.demos.length);
  check(s.submit("second", "queued") && s.queues.get(s.current().id)?.length === 1, "queued while the turn runs: it waits");
  check(s.submit("third", "sent") && s.queues.get(s.current().id)?.[0]?.text === "third" && s.current().entries.at(-1).mode === "queued" && h.demos[0].interrupted === 1, "sent while the turn runs: the turn is interrupted, and this goes first");
  h.demos[0].finish();
  await tick();
  check(h.demos.length === 2 && h.demos[1].prompt === "third" && s.current().entries.find((e) => e.text === "third")?.mode === "sent", "when the turn ends, the next message goes", h.demos.map((d) => d.prompt));
  h.demos[1].finish();
  await tick();
  check(h.demos.length === 3 && h.demos[2].prompt === "second" && s.queues.get(s.current().id)?.length === 0, "…and then the one queued before it");
  check(s.submit("fourth", "queued") === true, "queued while a turn runs");
  h.demos[2].finish();
  await tick();
  check(h.demos.length === 4 && h.demos[3].prompt === "fourth", "…goes when it ends");
  h.demos[3].finish();
  await tick();
  check(!s.isRunning(s.current()) && s.submit("fifth", "queued") && h.demos.length === 5, "queued with no turn running: sent at once");
  s.answer(s.current(), "a1", true, "t", "i");
  check(h.demos[4].answers.length === 1 && h.demos[4].answers[0][0] === "a1", "an answer in a scripted turn goes to the turn");
  check(h.changed.includes(true) && h.changed.includes(false), "the host hears what changed: the composer, and the whole thread");
}

// the files open beside the chat: as each message was sent, given to its turn, however long it waited
{
  const { host: hs } = host();
  const got = [], ends = [];
  let shown = "browser:/old.md";
  hs.opened = () => [{ address: shown, shown: true }];
  hs.demo = (_p, emit, _chat, opened) => { got.push(opened); let end; const done = new Promise((r) => (end = r)); ends.push(() => { emit({ type: "turn_finished", outcome: "completed" }); end(); }); return { interrupt() {}, answer() {}, done }; };
  const s = new ChatSession(hs);
  s.submit("one", "sent");
  s.submit("two", "queued");
  shown = "browser:/next.md";
  ends[0]();
  await tick();
  check(got.length === 2 && got.every((x) => x?.[0]?.address === "browser:/old.md"), "a message's turn is given the files open as it was sent, a queued one's too", got);
  check(!JSON.stringify(s.current().entries).includes("old.md"), "…never kept with the chat", s.current().entries);
}

// the paired agent
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  h.pairing = pairing("ok");
  const t = s.current();
  check(s.live() && s.submit("hi agent", "sent") && h.demos.length === 0, "connected: the message goes to the agent, not the demo");
  const [m, params] = h.pairing.sent[0] ?? [];
  check(m === "chat.message" && params.conversation === t.id && params.author === "person" && params.text === "hi agent" && typeof params.id === "string", "…as chat.message, with the chat's id and the text", h.pairing.sent);
  check(s.marked(t) && s.isRunning(t), "…the chat is marked as a real agent's, and running");
  s.interrupt(t);
  check(h.pairing.sent.at(-1)?.[0] === "chat.interrupt" && h.pairing.sent.at(-1)?.[1]?.conversation === t.id, "Stop: chat.interrupt for that chat");
  s.onAgent("turn.event", { conversation: t.id, turn_id: "T1", event: { type: "turn_started" } });
  s.onAgent("turn.event", { conversation: t.id, turn_id: "T1", event: { type: "text", text: "hello" } });
  const turn = t.entries.find((e) => e.kind === "turn" && e.turn_id === "T1");
  check(turn && turn.agent === "Claude" && h.emitted.length >= 2, "the agent's events build its turn, named by the agent", { turn, emitted: h.emitted });
  s.onAgent("other.method", { conversation: t.id, turn_id: "T1", event: { type: "text", text: "x" } });
  s.onAgent("turn.event", { conversation: "nope", turn_id: "T1", event: { type: "text", text: "x" } });
  s.onAgent("turn.event", { conversation: t.id, turn_id: 5, event: { type: "text" } });
  check(h.emitted.length === 2, "other methods, other chats and a turn id that isn't text are ignored", h.emitted.length);
  s.submit("next one", "queued");
  s.onAgent("turn.event", { conversation: t.id, turn_id: "T1", event: { type: "turn_finished", outcome: "completed" } });
  check(h.pairing.sent.filter(([m]) => m === "chat.message").at(-1)?.[1]?.text === "next one" && s.isRunning(t), "the turn finished: the queued message goes", h.pairing.sent);
  s.onAgent("turn.event", { conversation: t.id, turn_id: "T1b", event: { type: "turn_started" } });
  s.onAgent("turn.event", { conversation: t.id, turn_id: "T1b", event: { type: "turn_finished", outcome: "completed" } });
  check(!s.isRunning(t) && h.pairing.sent.filter(([m]) => m === "chat.message").length === 2, "the turn finished with nothing queued: the chat isn't running");
  s.submit("again", "sent");
  s.endLive();
  check(!s.isRunning(t), "the pairing ended: nothing is left running");
  const p2 = pairing("ok");
  h.pairing = p2;
  s.onAgent("turn.event", { conversation: t.id, turn_id: "T2", event: { type: "turn_started" } });
  s.submit("x", "sent");
  h.pairing = null;
  s.endLive();
  const t2 = t.entries.find((e) => e.kind === "turn" && e.turn_id === "T2");
  check(t2?.state !== "running" && t2?.outcome === "interrupted", "a turn the agent can no longer finish ends as interrupted", t2);
}

// a message that couldn't go
{
  for (const [answer, want] of [["over", "over"], ["closed", "disconnected"]]) {
    const { h, host: hs } = host();
    const s = new ChatSession(hs);
    h.pairing = pairing(answer);
    s.submit("m", "sent");
    check(h.notSent.join() === want && !s.isRunning(s.current()), `notifyWhy ${answer}: the host says "${want}", and nothing runs`, h.notSent);
  }
}

// a chat a real agent was in, while it's not connected: the message waits
{
  const { h, host: hs } = host({ mayDemo: (t) => !t.agent });
  const s = new ChatSession(hs);
  s.mark(s.current());
  h.mayDemo = (t) => !s.marked(t);
  check(s.submit("later", "sent") === false, "a real agent's chat, not connected: Send is inert");
  h.pairing = { ...pairing("ok"), state: "paired" };
  check(s.submit("later", "sent") === false && h.demos.length === 0, "…paired but not granted yet: still inert, never the demo");
}

// the turns a closed page left running
{
  const { h, host: hs } = host();
  h.kept = { threads: [{ id: "k1", title: "kept", entries: [], artifacts: [], applied_seq: 0 }], current: "k1" };
  const s = new ChatSession(hs);
  s.emit(s.current(), "R1", { type: "turn_started" });
  check(s.current().entries.some((e) => e.kind === "turn" && e.state === "running"), "a kept chat with a running turn", s.current().entries);
  const before = h.emitted.length;
  s.endInterrupted();
  const r = s.current().entries.find((e) => e.kind === "turn" && e.turn_id === "R1");
  check(r?.outcome === "interrupted" && h.emitted.length === before + 1, "endInterrupted: it ends interrupted, once", r);
  s.endInterrupted();
  check(h.emitted.length === before + 1, "…and a second call finds nothing running");
}

// a new chat, and choosing one
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  const first = s.current().id;
  const t = s.newThread();
  check(s.current() === t && s.state.threads.length === 2 && h.stored.current === t.id, "a new chat is current and kept");
  s.select(first);
  check(s.current().id === first && h.stored.current === first, "choosing a chat makes it current, kept");
}

// a note that's only spaces isn't taken; a message is kept trimmed
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  check(s.submit("   ", "note") === false && s.current().entries.length === 0, "a note of only spaces isn't taken");
  check(s.submit("  hi  ", "note") && s.current().entries.at(-1).text === "hi", "a message is kept trimmed", s.current().entries.at(-1));
}

// a queued message's mode is "sent" once it goes, and is kept so
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  s.submit("first", "sent");
  s.submit("later", "queued");
  const later = s.current().entries.find((e) => e.text === "later");
  check(later.mode === "queued", "queued while a turn runs");
  h.demos[0].finish();
  await tick();
  check(later.mode === "sent" && h.stored.threads[0].entries.find((e) => e.text === "later")?.mode === "sent", "once it goes: sent, and kept as sent", h.stored.threads[0].entries.map((e) => [e.text, e.mode]));
}

// the paired agent's permission card: answered once, its state shown, one answer sent
{
  for (const approve of [true, false]) {
    const { h, host: hs } = host();
    const s = new ChatSession(hs);
    const sent = [];
    h.pairing = { state: "granted", hello: { agent: { name: "Claude" } }, notifyWhy(m, p) { sent.push([m, p]); return "ok"; }, notify(m, p) { sent.push([m, p]); return true; } };
    const t = s.current();
    s.submit("ask me", "sent");
    s.onAgent("turn.event", { conversation: t.id, turn_id: "T1", event: { type: "turn_started" } });
    s.onAgent("turn.event", { conversation: t.id, turn_id: "T1", event: { type: "attention", id: "q1", kind: "approval", state: "open", title: "Allow WebFetch?", summary: "https://example.com", detail: "{}" } });
    const turn = t.entries.find((e) => e.kind === "turn" && e.turn_id === "T1");
    const instance = s.cards.instanceOf("q1");
    check(turn?.attention?.q1?.state === "open" && typeof instance === "string", "the card is shown, open", turn?.attention);
    const before = sent.length;
    check(s.answer(t, "q1", approve, "T1", instance) === true, `${approve ? "Allow" : "Deny"}: the answer is taken`);
    check(turn.attention.q1.state === (approve ? "approved" : "denied"), `${approve ? "Allow" : "Deny"}: the card shows "${approve ? "approved" : "denied"}"`, turn.attention.q1);
    const answers = sent.slice(before).filter(([m]) => m === "chat.permission");
    check(answers.length === 1 && answers[0][1].request_id === "q1" && answers[0][1].behavior === (approve ? "allow" : "deny"), "exactly one answer sent, the person's", answers);
    check(s.answer(t, "q1", !approve, "T1", instance) === false && sent.slice(before).filter(([m]) => m === "chat.permission").length === 1, "a second click answers nothing and sends nothing");
  }
}

// step 1, chat.resume: an agent that keeps each conversation's log (its hello says chat.resume and names its run)
const resumable = (instance = "aaaaaaaaaaaaaaaa", sent = []) => ({ state: "granted", hello: { agent: { name: "Claude" }, features: ["chat.resume"], log: { instance } }, sent, notifyWhy(m, p) { sent.push([m, p]); return "ok"; }, notify(m, p) { sent.push([m, p]); return true; } });
const ev = (t, seq, turn_id, event) => ["turn.event", { conversation: t.id, turn_id, seq, event }];
const turnOf = (t, id) => t.entries.find((e) => e.kind === "turn" && e.turn_id === id);
/** The timers from here on, run by hand: by(ms) passes that long. */
const clock = () => {
  const real = [globalThis.setTimeout, globalThis.clearTimeout], timers = new Map();
  let now = 0, n = 0;
  globalThis.setTimeout = (f, ms = 0) => (timers.set(++n, { at: now + ms, f }), n);
  globalThis.clearTimeout = (i) => void timers.delete(i);
  return {
    by(ms) { for (const end = now + ms; ; ) { const next = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) { now = end; return; } timers.delete(next[0]); now = next[1].at; next[1].f(); } },
    real() { [globalThis.setTimeout, globalThis.clearTimeout] = real; },
  };
};

// live: numbered events applied once; a finished turn is never reopened
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  h.pairing = resumable();
  const t = s.current();
  s.submit("hi", "sent");
  s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
  s.onAgent(...ev(t, 3, "T1", { type: "turn_finished", outcome: "completed" }));
  check(t.agent_seq === 3 && t.agent_instance === "aaaaaaaaaaaaaaaa", "live events: the agent's number and run are kept", [t.agent_seq, t.agent_instance]);
  const n = t.entries.length, applied = t.applied_seq;
  s.onAgent(...ev(t, 3, "T1", { type: "turn_finished", outcome: "error" }));
  s.onAgent(...ev(t, 9, "T1", { type: "turn_started" }));
  check(turnOf(t, "T1").outcome === "completed" && t.entries.length === n && t.applied_seq === applied, "a repeated number, or a finished turn's later event, changes nothing", turnOf(t, "T1"));
}

// the pairing ends with a resumable agent: the running turn is away (not finished, not running, no Stop), and a
// message waits for its end; the replay then finishes it with the agent's own events, and the message goes
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  h.pairing = resumable();
  const t = s.current();
  s.submit("long job", "sent");
  s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
  s.onAgent(...ev(t, 3, "T1", { type: "message_revised", message: "m1", revision: 1 }));
  s.endLive(true);
  const turn = turnOf(t, "T1");
  check(turn.away === true && !turn.outcome && !s.isRunning(t) && s.isAway(t), "after the pairing ends: away, not finished, not running", turn);
  h.pairing = null;
  s.submit("and then this", "sent");
  const waiting = t.entries.at(-1);
  check(waiting.mode === "queued", "a message sent while away waits (no one to interrupt)", waiting.mode);
  const sent = [];
  h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
  s.resume();
  check(sent.length === 1 && sent[0][0] === "chat.resume" && sent[0][1].after === 3 && sent[0][1].instance === "aaaaaaaaaaaaaaaa", "granted again: chat.resume from the last number, with the run", sent);
  s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 6, done: true, events: [
    { seq: 3, method: "turn.event", params: { conversation: t.id, turn_id: "T1", event: { type: "turn_error", code: "x", message: "already had" } } },
    { seq: 4, method: "turn.event", params: { conversation: t.id, turn_id: "T1", event: { type: "text_delta", message: "m1", revision: 1, text: "done!" } } },
    { seq: 5, method: "turn.event", params: { conversation: t.id, turn_id: "T1", event: { type: "artifact", id: "a1", kind: "markdown", title: "Notes", body: "x" } } },
    { seq: 6, method: "turn.event", params: { conversation: t.id, turn_id: "T1", event: { type: "turn_finished", outcome: "interrupted" } } },
  ] });
  check(!turn.error && turn.parts.some((p) => p.kind === "message" && p.text === "done!"), "the replay applies only what came after the page's number", turn);
  check(turn.outcome === "interrupted" && !turn.away, "the agent's own end finishes the away turn", turn);
  check(h.replayed.some(([, type]) => type === "artifact"), "a replayed artifact is marked replayed (the page doesn't move its pane for it)", h.replayed);
  check(waiting.mode === "sent" && sent.some(([m, p]) => m === "chat.message" && p.text === "and then this"), "the waiting message goes once the turn has ended", sent);
}

// the page reloaded: a running agent turn of a resumable agent's thread is away; a scripted turn still ends interrupted
{
  const { h, host: hs } = host();
  h.kept = { threads: [
    { id: "a", title: "A", entries: [{ kind: "turn", turn_id: "T1", state: "running", parts: [], tools: {}, attention: {}, started: 1, agent: "Claude" }], artifacts: [], applied_seq: 1, agent_seq: 7, agent_instance: "aaaaaaaaaaaaaaaa" },
    { id: "b", title: "B", entries: [{ kind: "turn", turn_id: "T2", state: "running", parts: [], tools: {}, attention: {}, started: 1 }], artifacts: [], applied_seq: 1 },
  ], current: "a" };
  const s = new ChatSession(hs);
  s.endInterrupted();
  check(s.state.threads[0].entries[0].away === true && !s.state.threads[0].entries[0].outcome, "reload: the agent's turn is away", s.state.threads[0].entries[0]);
  check(s.state.threads[1].entries[0].outcome === "interrupted", "reload: a scripted turn ends interrupted, as before", s.state.threads[1].entries[0]);
}

// another run of the agent, or an agent without a log: the away turn ends interrupted; a replay that stops early asks again
{
  for (const kind of ["another run", "no log"]) {
    const { h, host: hs } = host();
    const s = new ChatSession(hs);
    h.pairing = resumable();
    const t = s.current();
    s.submit("x", "sent");
    s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
    s.endLive(true);
    const sent = [];
    if (kind === "no log") {
      h.pairing = { ...resumable("bbbbbbbbbbbbbbbb", sent), hello: { agent: { name: "Claude" }, features: [] } };
      s.resume();
    } else {
      h.pairing = resumable("bbbbbbbbbbbbbbbb", sent);
      s.resume();
      s.onAgent("chat.replay", { conversation: t.id, instance: "bbbbbbbbbbbbbbbb", last: 0, reset: true, done: true, events: [] });
    }
    check(turnOf(t, "T1").outcome === "interrupted" && !turnOf(t, "T1").away, `${kind}: the away turn ends interrupted`, turnOf(t, "T1"));
  }
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  const sent = [];
  h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
  const t = s.current();
  s.submit("x", "sent");
  s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 9, done: false, events: [{ seq: 4, method: "turn.event", params: { conversation: t.id, turn_id: "T1", event: { type: "turn_started" } } }] });
  check(sent.some(([m, p]) => m === "chat.resume" && p.after === 4), "a replay that stopped early: asked again from the last number", sent);
}

// another tab's message comes in the replay: shown as sent, once, never queued or sent again
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  const sent = [];
  h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
  const t = s.current();
  s.submit("from here", "sent");
  t.omWriters = ["here"];
  const mine = t.entries.at(-1);
  const replay = { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 3, done: true, events: [
    { seq: 1, method: "chat.message", params: { conversation: t.id, id: mine.id, text: "from here", author: "person" } },
    { seq: 2, method: "chat.message", params: { conversation: t.id, id: "other-tab", text: "from there", author: "person" } },
    { seq: 3, method: "chat.rejected", params: { conversation: t.id, id: "x", reason: { code: "busy" } } },
  ] };
  const before = sent.length;
  s.onAgent("chat.replay", replay);
  s.onAgent("chat.replay", replay);
  const users = t.entries.filter((e) => e.kind === "user");
  check(users.length === 2 && users[1].text === "from there" && users[1].mode === "sent", "the other tab's message is shown once, as sent", users);
  check(t.omWriters.join() === "here,?", "a replay with a new message keeps the known writer and counts the unknown writer once", t.omWriters);
  check(!sent.slice(before).some(([m]) => m === "chat.message") && !(s.queues.get(t.id) ?? []).length, "and nothing is sent or queued for it", sent.slice(before));
}

// a thread from before chat.resume (no agent_seq): resumed from 0, the whole log replays, and nothing is doubled
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  const sent = [];
  h.pairing = pairing(); // (an agent from before chat.resume: its events unnumbered)
  const t = s.current();
  s.submit("old question", "sent");
  const mine = t.entries.at(-1);
  s.onAgent("turn.event", { conversation: t.id, turn_id: "T0", event: { type: "turn_started" } });
  s.onAgent("turn.event", { conversation: t.id, turn_id: "T0", event: { type: "message_revised", message: "m", revision: 1 } });
  s.onAgent("turn.event", { conversation: t.id, turn_id: "T0", event: { type: "text_delta", message: "m", revision: 1, text: "answer" } });
  s.onAgent("turn.event", { conversation: t.id, turn_id: "T0", event: { type: "turn_finished", outcome: "completed" } });
  check(t.agent_seq === undefined && t.agent_instance === undefined, "an agent without a log: no numbers kept", t);
  h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
  const before = JSON.stringify(t.entries);
  s.resume();
  check(sent.some(([m, p]) => m === "chat.resume" && p.after === 0 && p.instance === undefined), "an old thread asks from 0", sent);
  s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 5, done: true, events: [
    { seq: 1, method: "chat.message", params: { conversation: t.id, id: mine.id, text: "old question", author: "person" } },
    { seq: 2, method: "turn.event", params: { conversation: t.id, turn_id: "T0", event: { type: "turn_started" } } },
    { seq: 3, method: "turn.event", params: { conversation: t.id, turn_id: "T0", event: { type: "message_revised", message: "m", revision: 1 } } },
    { seq: 4, method: "turn.event", params: { conversation: t.id, turn_id: "T0", event: { type: "text_delta", message: "m", revision: 1, text: "answer" } } },
    { seq: 5, method: "turn.event", params: { conversation: t.id, turn_id: "T0", event: { type: "turn_finished", outcome: "completed" } } },
  ] });
  check(JSON.stringify(t.entries) === before && t.agent_seq === 5, "the whole log replayed onto it: no message or turn doubled", t.entries);
}

// the real end the agent logged wins over the safety net: an away turn whose replay carries turn_finished(error) ends
// with error, not interrupted
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  h.pairing = resumable();
  const t = s.current();
  s.submit("x", "sent");
  s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
  s.endLive(true);
  h.pairing = resumable();
  s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 4, done: true, events: [
    { seq: 3, method: "turn.event", params: { conversation: t.id, turn_id: "T1", event: { type: "turn_error", code: "agent_error", message: "the page disconnected" } } },
    { seq: 4, method: "turn.event", params: { conversation: t.id, turn_id: "T1", event: { type: "turn_finished", outcome: "error", code: "agent_error" } } },
  ] });
  check(turnOf(t, "T1").outcome === "error" && turnOf(t, "T1").error?.message === "the page disconnected", "the replayed real end wins", turnOf(t, "T1"));
}

// a replay is applied only from the live pairing that said chat.resume, for the run its hello named: a wrong, missing
// or malformed instance, a closed pairing, or an agent that didn't say chat.resume, changes nothing
{
  const cases = [
    ["another run's instance", (h) => resumable("aaaaaaaaaaaaaaaa"), "bbbbbbbbbbbbbbbb"],
    ["no instance", (h) => resumable("aaaaaaaaaaaaaaaa"), undefined],
    ["a malformed instance", (h) => resumable("aaaaaaaaaaaaaaaa"), 42],
    ["a closed pairing", (h) => ({ ...resumable("aaaaaaaaaaaaaaaa"), state: "closed" }), "aaaaaaaaaaaaaaaa"],
    ["no pairing", (h) => null, "aaaaaaaaaaaaaaaa"],
    ["an agent that didn't say chat.resume", (h) => ({ ...resumable("aaaaaaaaaaaaaaaa"), hello: { agent: { name: "Claude" }, features: [], log: { instance: "aaaaaaaaaaaaaaaa" } } }), "aaaaaaaaaaaaaaaa"],
  ];
  for (const [what, pairingOf, instance] of cases) {
    const { h, host: hs } = host();
    const s = new ChatSession(hs);
    h.pairing = resumable("aaaaaaaaaaaaaaaa");
    const t = s.current();
    s.submit("x", "sent");
    s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
    s.endLive(true);
    h.pairing = pairingOf(h);
    const before = JSON.stringify(t);
    s.onAgent("chat.replay", { conversation: t.id, instance, last: 99, done: true, events: [
      { seq: 3, method: "chat.message", params: { conversation: t.id, id: "intruder", text: "not from this run", author: "person" } },
      { seq: 4, method: "turn.event", params: { conversation: t.id, turn_id: "T1", event: { type: "turn_finished", outcome: "completed" } } },
    ] });
    check(JSON.stringify(t) === before && turnOf(t, "T1").away === true && t.agent_instance === "aaaaaaaaaaaaaaaa", `a replay with ${what} changes nothing`, t);
  }
}

// SEC H2: with an agent that keeps a log, a live event needs a positive safe-integer number; a replay's last, done
// and every number are checked whole before anything is applied
{
  const bad = [NaN, Infinity, 1.5, -1, 0, 2 ** 53, "3", undefined];
  for (const seq of bad) {
    const { h, host: hs } = host();
    const s = new ChatSession(hs);
    h.pairing = resumable();
    const t = s.current();
    s.submit("x", "sent");
    s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
    const before = JSON.stringify(t);
    s.onAgent("turn.event", { conversation: t.id, turn_id: "T1", seq, event: { type: "turn_finished", outcome: "completed" } });
    check(JSON.stringify(t) === before, `a live event numbered ${String(seq)} is dropped`, t);
  }
  const replayCases = [
    ...bad.map((seq) => [`an entry numbered ${String(seq)}`, { last: 9, done: true, seq }]),
    ...[NaN, Infinity, 1.5, -1, 2 ** 53, "9", undefined].map((last) => [`last ${String(last)}`, { last, done: true, seq: 3 }]),
    ["done not a boolean", { last: 9, done: "yes", seq: 3 }],
  ];
  for (const [what, r] of replayCases) {
    const { h, host: hs } = host();
    const s = new ChatSession(hs);
    h.pairing = resumable();
    const t = s.current();
    s.submit("x", "sent");
    s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
    s.endLive(true);
    h.pairing = resumable();
    const before = JSON.stringify(t);
    s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: r.last, done: r.done, events: [
      { seq: 3, method: "chat.message", params: { conversation: t.id, id: "fine", text: "fine", author: "person" } },
      { seq: r.seq, method: "turn.event", params: { conversation: t.id, turn_id: "T1", event: { type: "turn_finished", outcome: "completed" } } },
    ] });
    check(JSON.stringify(t) === before, `a replay with ${what} changes nothing, not even its good entries`, t);
  }
}

// SEC H3: every replayed entry must be about this thread, and a message the person's, or the replay changes nothing
{
  const entries = [
    ["a message about another conversation", { seq: 3, method: "chat.message", params: { conversation: "elsewhere", id: "m", text: "x", author: "person" } }],
    ["a message by the agent", { seq: 3, method: "chat.message", params: { conversation: "SELF", id: "m", text: "x", author: "agent" } }],
    ["a message with no author", { seq: 3, method: "chat.message", params: { conversation: "SELF", id: "m", text: "x" } }],
    ["a turn event about another conversation", { seq: 3, method: "turn.event", params: { conversation: "elsewhere", turn_id: "T1", event: { type: "turn_finished", outcome: "completed" } } }],
    ["a turn event with no conversation", { seq: 3, method: "turn.event", params: { turn_id: "T1", event: { type: "turn_finished", outcome: "completed" } } }],
  ];
  for (const [what, e] of entries) {
    const { h, host: hs } = host();
    const s = new ChatSession(hs);
    const sent = [];
    h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
    const t = s.current();
    s.submit("x", "sent");
    s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
    s.endLive(true);
    h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
    const entry = JSON.parse(JSON.stringify(e).replace('"SELF"', JSON.stringify(t.id)));
    const before = JSON.stringify(t), n = sent.length;
    s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 3, done: true, events: [entry] });
    check(JSON.stringify(t) === before && sent.length === n && !(s.queues.get(t.id) ?? []).some((q) => q.id === "m"), `${what}: not shown, queued or sent; the thread unchanged`, t);
  }
}

// SEC H4: a click on an away turn's card claims nothing and sends nothing; once the turn is back, it can be answered
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  const sent = [];
  h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
  const t = s.current();
  s.submit("x", "sent");
  s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
  s.onAgent(...ev(t, 3, "T1", { type: "attention", id: "q1", kind: "approval", state: "open", title: "Allow WebFetch?", summary: "https://example.com", detail: "{}" }));
  const instance = s.cards.instanceOf("q1");
  s.endLive(true);
  const n = sent.length;
  check(s.answer(t, "q1", true, "T1", instance) === false && sent.length === n && turnOf(t, "T1").attention.q1.state === "open", "a stale click on an away turn's card: false, nothing sent, the card still open", turnOf(t, "T1").attention.q1);
  // (back, under a new pairing: a card is admitted per pairing, its digest bound to that agent process, so the old
  //  card's token answers nothing; once the agent shows the card again, from the same run, it is answered)
  h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
  s.cards.clear(); // (as the page does for every new pairing)
  s.onAgent(...ev(t, 4, "T1", { type: "attention", id: "q1", kind: "approval", state: "open", title: "Allow WebFetch?", summary: "https://example.com", detail: "{}" }));
  const again = s.cards.instanceOf("q1");
  check(!turnOf(t, "T1").away && s.answer(t, "q1", true, "T1", again) === true && sent.slice(n).some(([m, p]) => m === "chat.permission" && p.request_id === "q1"), "once the turn is back and its card shown again, it is answered and the answer sent", sent.slice(n));
}

// the real page's rule (no demo once a real agent was in a chat): a message sent while the chat's turn is away waits in
// the queue, whether or not the page is connected yet, and goes once the replay says how the turn went
{
  const { h, host: hs } = host({ mayDemo: () => false });
  const s = new ChatSession(hs);
  const sent = [];
  h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
  const t = s.current();
  s.submit("job", "sent");
  s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
  s.endLive(true);
  h.pairing = null;
  const n = t.entries.length;
  check(s.inert(t) && s.canSend(t), "disconnected with the turn away: not connected (the header says so), but a message can be taken");
  check(s.submit("while disconnected", "sent") === true && t.entries.at(-1).mode === "queued" && t.entries.length === n + 1, "disconnected, away: the message waits in the queue", t.entries.at(-1));
  h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
  const m = sent.length;
  check(s.submit("while away, connected", "sent") === true && t.entries.at(-1).mode === "queued" && !sent.slice(m).some(([x]) => x === "chat.message" || x === "chat.interrupt"), "connected, the turn still away: the message waits; nothing interrupted or sent", sent.slice(m));
  s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 3, done: true, events: [{ seq: 3, method: "turn.event", params: { conversation: t.id, turn_id: "T1", event: { type: "turn_finished", outcome: "interrupted" } } }] });
  check(sent.slice(m).some(([x, p]) => x === "chat.message" && p.text === "while disconnected"), "the turn's end known: the first waiting message goes", sent.slice(m));
  // (a chat with no away turn, disconnected: inert as before)
  const u = s.newThread();
  s.mark(u);
  h.pairing = null;
  check(!s.canSend(u) && s.submit("nope", "sent") === false, "disconnected, nothing away, no demo: Send is inert, as before");
}

// SEC H1 (live): an event is read only against the pairing it came through; one from a replaced pairing changes nothing
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  const A = resumable("aaaaaaaaaaaaaaaa");
  h.pairing = A;
  const t = s.current();
  s.submit("x", "sent");
  s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }), A);
  const B = resumable("bbbbbbbbbbbbbbbb");
  h.pairing = B;
  const before = JSON.stringify(t);
  s.onAgent(...ev(t, 3, "T1", { type: "turn_finished", outcome: "completed" }), A);
  check(JSON.stringify(t) === before && t.agent_instance === "aaaaaaaaaaaaaaaa", "a numbered event through the replaced pairing A changes nothing (no new run, no finish)", t);
  s.onAgent(...ev(t, 3, "T2", { type: "turn_started" }), B);
  check(t.agent_instance === "bbbbbbbbbbbbbbbb" && !!turnOf(t, "T2"), "the same through the current pairing B applies, in B's run", t.agent_instance);
}

// step 2: a replay whose `running` names the away turn brings it back to running (Stop shown, its card answerable);
// one naming another id, or several, never makes or binds a turn
{
  const mk = () => {
    const { h, host: hs } = host();
    const s = new ChatSession(hs);
    h.pairing = resumable();
    const t = s.current();
    s.submit("long job", "sent");
    s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
    s.endLive(true);
    h.pairing = resumable();
    return { h, s, t };
  };
  {
    const { s, t } = mk();
    s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 2, done: true, running: ["T1"], events: [] });
    check(!turnOf(t, "T1").away && !turnOf(t, "T1").outcome && s.isRunning(t) && !s.isAway(t), "running names the away turn: it is running again", turnOf(t, "T1"));
    s.onAgent(...ev(t, 3, "T1", { type: "turn_finished", outcome: "completed" }));
    check(turnOf(t, "T1").outcome === "completed" && !s.isRunning(t), "and its later live events finish it", turnOf(t, "T1"));
  }
  {
    const { s, t } = mk();
    s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 2, done: true, running: ["T-other"], events: [] });
    check(turnOf(t, "T1").outcome === "interrupted" && !t.entries.some((e) => e.kind === "turn" && e.turn_id === "T-other"), "running names another turn: no turn made; the away one ends interrupted", t.entries);
  }
  for (const [what, running] of [["two ids", ["T1", "T2"]], ["not a list", "T1"], ["not strings", [7]], ["null", null], ["an object", { 0: "T1" }]]) {
    const { s, t } = mk();
    const before = JSON.stringify(t);
    s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 2, done: true, running, events: [] });
    check(JSON.stringify(t) === before, `running as ${what}: the replay changes nothing`, t);
  }
}

// an agent without `running` (the field absent): none; the away turn ends interrupted as in step 1
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  h.pairing = resumable();
  const t = s.current();
  s.submit("x", "sent");
  s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
  s.endLive(true);
  h.pairing = resumable();
  s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 2, done: true, events: [] });
  check(turnOf(t, "T1").outcome === "interrupted", "running absent: as none, the away turn ends interrupted", turnOf(t, "T1"));
}

// kept threads: an empty list, and a current one that names no thread
{
  const { h, host: hs } = host();
  h.kept = { threads: [], current: "x" };
  const s = new ChatSession(hs);
  check(s.state.threads.length === 1 && s.current().title === "New chat", "kept with no threads: one new chat");
  const { h: h2, host: hs2 } = host();
  h2.kept = { threads: [{ id: "a", title: "A", entries: [], artifacts: [], applied_seq: 0 }, { id: "b", title: "B", entries: [], artifacts: [], applied_seq: 0 }], current: "gone" };
  const s2 = new ChatSession(hs2);
  check(s2.current()?.id === "a", "a current that names no thread: the first", s2.current()?.id);
}

// step 3, Steer: with an agent that takes steers (chat.steer), a message while its turn runs goes into that turn, never
// interrupting it; the agent's receipts mark it (steering, delivered, or queued: it runs next on the agent's side)
{
  const steerable = (sent = []) => ({ ...resumable("aaaaaaaaaaaaaaaa", sent), hello: { agent: { name: "Claude" }, features: ["chat.resume", "chat.steer"], log: { instance: "aaaaaaaaaaaaaaaa" } } });
  const mk = (p) => {
    const { h, host: hs } = host();
    const s = new ChatSession(hs);
    const sent = [];
    h.pairing = p(sent);
    const t = s.current();
    s.submit("long job", "sent");
    s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
    return { h, s, t, sent };
  };
  {
    const { s, t, sent } = mk(steerable);
    check(s.canSteer(t), "an agent that takes steers, its turn running: the thread can be steered");
    const n = sent.length;
    check(s.submit("go left", "steer"), "a steer is taken");
    const out = sent.slice(n);
    const u = t.entries.at(-1);
    check(out.length === 1 && out[0][0] === "chat.message" && out[0][1].steer === true && out[0][1].text === "go left", "it goes to the agent at once as a steer, and nothing interrupts the turn", out);
    check(u.kind === "user" && u.mode === "steer" && !u.receipt && s.isRunning(t), "shown as a steer, the turn still running", u);
    const r = (seq, state, reason) => ["chat.receipt", { conversation: t.id, id: u.id, state, seq, turn_id: "T1", ...(reason ? { reason } : {}) }];
    s.onAgent(...r(3, "steering"));
    check(u.receipt === "steering", "the agent says it went in: steering", u);
    s.onAgent(...r(4, "delivered"));
    check(u.receipt === "delivered", "…and that Claude took it: delivered", u);
    s.onAgent(...r(5, "steering"));
    check(u.receipt === "delivered", "a later receipt never takes delivered back", u);
    s.onAgent(...r(4, "queued"));
    check(u.receipt === "delivered" && t.agent_seq === 5, "a receipt numbered at or below the last is applied once only", [u, t.agent_seq]);
    s.onAgent("chat.receipt", { conversation: t.id, id: u.id, state: "lost", seq: 6 });
    s.onAgent("chat.receipt", { conversation: t.id, id: "nobody", state: "queued", seq: 7 });
    check(u.receipt === "delivered", "an unknown state, or a receipt for another message, changes nothing", u);
  }
  {
    const { s, t, sent } = mk(steerable);
    s.submit("then this", "steer");
    const u = t.entries.at(-1);
    s.onAgent("chat.receipt", { conversation: t.id, id: u.id, state: "queued", reason: "ended", seq: 3 });
    check(u.receipt === "queued" && u.receipt_reason === "ended", "a steer the agent queued: queued, with why", u);
    const n = sent.length;
    s.onAgent(...ev(t, 4, "T1", { type: "turn_finished", outcome: "completed" }));
    check(!sent.slice(n).some(([m]) => m === "chat.message"), "…and the page never sends it again: the agent runs it next", sent.slice(n));
  }
  {
    const { s, t, sent } = mk((x) => resumable("aaaaaaaaaaaaaaaa", x));
    check(!s.canSteer(t), "an agent that didn't say chat.steer: no steering");
    const n = sent.length;
    s.submit("later", "steer");
    check(t.entries.at(-1).mode === "queued" && !sent.slice(n).some(([m]) => m === "chat.message"), "…a steer is queued on the page, as Queue would", t.entries.at(-1));
  }
  {
    const { h, host: hs } = host();
    const s = new ChatSession(hs);
    const sent = [];
    h.pairing = steerable(sent);
    const t = s.current();
    s.submit("hello", "steer");
    check(t.entries.at(-1).mode === "sent" && sent.some(([m, q]) => m === "chat.message" && !q.steer), "with no turn running, a steer is a plain send", sent);
  }
  {
    const { h, s, t } = mk(steerable);
    h.pairing.notifyWhy = () => "disconnected";
    const before = t.entries.length;
    check(!s.submit("lost", "steer") && t.entries.length === before && h.notSent.length === 1, "a steer that can't go: not taken (the draft stays), and the host says why", h.notSent);
  }
  {
    // (a replay: a steer sent from another tab, and its receipts, from the agent's log)
    const { s, t } = mk(steerable);
    s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 4, done: true, running: ["T1"], events: [
      { seq: 3, method: "chat.message", params: { conversation: t.id, id: "m9", text: "from elsewhere", author: "person", steer: true } },
      { seq: 4, method: "chat.receipt", params: { conversation: t.id, id: "m9", state: "delivered", turn_id: "T1" } },
    ] });
    const u = t.entries.find((e) => e.kind === "user" && e.id === "m9");
    check(u?.mode === "steer" && u.receipt === "delivered", "a replay shows another tab's steer, delivered", u);
    const before = JSON.stringify(t);
    s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 5, done: true, running: ["T1"], events: [
      { seq: 5, method: "chat.receipt", params: { conversation: t.id, id: "m9", state: "bogus" } },
    ] });
    check(JSON.stringify(t) === before, "a replay with a malformed receipt changes nothing", t);
  }
}

// PAGE-STEER-1 (rejected), K3 (settled): a steer the agent refused (chat.rejected, after a grant boundary) is final,
// shown as not delivered; one still without a receipt when a turn ends is no longer said to be on its way
{
  const steerable = (sent = []) => ({ ...resumable("aaaaaaaaaaaaaaaa", sent), hello: { agent: { name: "Claude" }, features: ["chat.resume", "chat.steer"], log: { instance: "aaaaaaaaaaaaaaaa" } } });
  const mk = () => {
    const { h, host: hs } = host();
    const s = new ChatSession(hs);
    h.pairing = steerable([]);
    const t = s.current();
    s.submit("long job", "sent");
    s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
    s.submit("go left", "steer");
    return { h, s, t, u: t.entries.at(-1) };
  };
  const rejected = (t, id, seq) => ["chat.rejected", { conversation: t.id, id, seq, reason: { code: "cancelled", message: "AGENT TEXT <b>x</b>" } }];
  {
    const { s, t, u } = mk();
    s.onAgent("chat.receipt", { conversation: t.id, id: u.id, state: "steering", seq: 3 });
    s.onAgent(...rejected(t, u.id, 4));
    check(u.receipt === "rejected" && u.receipt_reason === "cancelled", "live: steering, then chat.rejected after a grant boundary: rejected (cancelled), the agent's message text not kept", u);
    s.onAgent("chat.receipt", { conversation: t.id, id: u.id, state: "steering", seq: 5 });
    s.onAgent("chat.receipt", { conversation: t.id, id: u.id, state: "delivered", seq: 6 });
    s.onAgent(...rejected(t, u.id, 7));
    check(u.receipt === "rejected", "rejected is final: a late steering or delivered changes nothing", u);
  }
  {
    const { s, t, u } = mk();
    s.onAgent("chat.receipt", { conversation: t.id, id: u.id, state: "delivered", seq: 3 });
    s.onAgent(...rejected(t, u.id, 4));
    check(u.receipt === "delivered", "delivered is final: a later rejection changes nothing", u);
  }
  {
    const { h, s, t, u } = mk();
    s.onAgent("chat.rejected", null);
    s.onAgent("chat.rejected", { conversation: t.id, id: 7, seq: 3 });
    s.onAgent(...rejected(t, "nobody", 4));
    s.onAgent(...rejected(t, u.id, 5), { notThePairing: true });
    check(!u.receipt, "malformed, unknown-id or wrong-pairing rejections change nothing", u);
  }
  {
    const { s, t } = mk();
    const u = t.entries.at(-1);
    s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 5, done: true, running: ["T1"], events: [
      { seq: 3, method: "chat.receipt", params: { conversation: t.id, id: u.id, state: "steering", turn_id: "T1" } },
      { seq: 4, method: "chat.rejected", params: { conversation: t.id, id: u.id, reason: { code: "cancelled", message: "x" } } },
      { seq: 5, method: "chat.receipt", params: { conversation: t.id, id: u.id, state: "delivered", turn_id: "T1" } },
    ] });
    check(u.receipt === "rejected", "the same from a replay: rejected, and final", u);
  }
  {
    // (busy: the agent refuses a steer over its waiting cap at once, unnumbered (it never logged it); final, kept
    //  across a reload, never sent again)
    const { h, s, t, u } = mk();
    const n = h.pairing.sent.length;
    s.onAgent("chat.rejected", { conversation: t.id, id: u.id, reason: { code: "busy", message: "too many" } });
    check(u.receipt === "rejected" && u.receipt_reason === "busy", "busy, unnumbered: rejected (busy)", u);
    s.onAgent(...ev(t, 3, "T1", { type: "turn_finished", outcome: "completed" }));
    check(!h.pairing.sent.slice(n).some(([m]) => m === "chat.message"), "…never sent again, also after the turn ends", h.pairing.sent.slice(n));
    const kept = JSON.parse(JSON.stringify(h.stored)).threads.find((x) => x.id === t.id).entries.find((e) => e.id === u.id);
    check(kept?.receipt === "rejected" && kept.receipt_reason === "busy", "…and kept as rejected (it survives a reload)", kept);
  }
  {
    const { s, t, u } = mk();
    s.onAgent("chat.receipt", { conversation: t.id, id: u.id, state: "steering", seq: 3 });
    s.onAgent(...ev(t, 4, "T1", { type: "turn_finished", outcome: "completed" }));
    check(u.settled === true && u.receipt === "steering", "a steer still steering when its turn ends: settled (no longer on its way)", u);
    s.onAgent("chat.receipt", { conversation: t.id, id: u.id, state: "queued", reason: "ended", seq: 5 });
    check(u.receipt === "queued", "…and a queued receipt after it still says what became of it", u);
  }
}

// an in-browser agent's queued message: bound to its own chat's agent when queued, never to the chat shown when it goes
// (#16907's narrow: queued in chat A, the person switched to chat B of another agent before A's turn ended)
{
  const { h, host: hs } = host();
  const agents = {};
  hs.localAgent = (tid) => agents[tid] ?? null;
  const s = new ChatSession(hs);
  const A = s.current();
  agents[A.id] = "Claude in browser";
  check(s.submit("first", "sent") && h.demos.length === 1, "chat A (Claude): a message starts its turn");
  h.demos[0].emit({ type: "turn_started" });
  check(s.submit("follow-up", "queued") && s.queues.get(A.id)?.length === 1, "chat A: a follow-up queued while its turn runs");
  check(A.entries.find((e) => e.text === "follow-up")?.agent === "Claude in browser", "the queued message is bound to chat A's agent when queued", A.entries.find((e) => e.text === "follow-up"));
  const B = s.newThread();
  agents[B.id] = "Codex in browser";
  check(s.current().id === B.id, "the person is now in chat B (Codex)");
  h.demos[0].finish();
  await tick();
  check(h.demos.length === 2 && h.demos[1].prompt === "follow-up", "A's turn ends: the queued follow-up goes, once", h.demos.map((d) => d.prompt));
  h.demos[1].emit({ type: "turn_started" });
  const turns = A.entries.filter((e) => e.kind === "turn");
  check(turns.length === 2 && turns.every((t) => t.agent === "Claude in browser"), "both of A's turns are credited to A's agent, not B's", turns.map((t) => t.agent));
  check(!B.entries.length, "chat B got nothing", B.entries);
  h.demos[1].finish();
  await tick();
  const kept = JSON.parse(JSON.stringify(h.stored));
  const keptA = kept.threads.find((t) => t.id === A.id);
  check(keptA.entries.filter((e) => e.kind === "turn").every((t) => t.agent === "Claude in browser") && keptA.entries.find((e) => e.text === "follow-up")?.agent === "Claude in browser", "as stored (and so after a reload): A's agent on both turns and on the queued message", keptA.entries.map((e) => [e.kind, e.agent]));
}

// the same chat switched agents while a message was queued: the agent that runs it (the chat's new one) is credited
// (#16907's narrow, round 2: queued under Claude, the chat switched to Codex before Claude's turn ended)
{
  const { h, host: hs } = host();
  const agents = {};
  hs.localAgent = (tid) => agents[tid] ?? null;
  const s = new ChatSession(hs);
  const A = s.current();
  agents[A.id] = "Claude in browser";
  check(s.submit("first", "sent") && h.demos.length === 1, "chat A (Claude): a message starts its turn");
  h.demos[0].emit({ type: "turn_started" });
  check(s.submit("follow-up", "queued") && s.queues.get(A.id)?.length === 1, "chat A: a follow-up queued while Claude's turn runs");
  agents[A.id] = "Codex in browser";
  h.demos[0].finish();
  await tick();
  check(h.demos.length === 2 && h.demos[1].prompt === "follow-up", "Claude's turn ends: the follow-up goes, once", h.demos.map((d) => d.prompt));
  h.demos[1].emit({ type: "turn_started" });
  const turns = A.entries.filter((e) => e.kind === "turn");
  check(turns.length === 2 && turns[0].agent === "Claude in browser" && turns[1].agent === "Codex in browser", "the first turn is Claude's; the follow-up's turn is Codex's, which ran it", turns.map((t) => t.agent));
  h.demos[1].finish();
  await tick();
  const keptA = JSON.parse(JSON.stringify(h.stored)).threads.find((t) => t.id === A.id);
  check(keptA.entries.find((e) => e.text === "follow-up")?.agent === "Codex in browser" && keptA.entries.filter((e) => e.kind === "turn").map((t) => t.agent).join() === "Claude in browser,Codex in browser", "as stored (and so after a reload and in Copy chat): the follow-up and its turn are Codex's", keptA.entries.map((e) => [e.kind, e.agent]));
}

// what the host has to tell the agent first (the Agents page: task updates), in front of the person's next message:
// taken once, kept on the entry (a message sent again carries the same), never on a local note
{
  const { h, host: hs } = host();
  const told = ["[Sagebrush, for context: a task merged.]"];
  let asked = 0;
  hs.preface = () => { asked++; return told.length ? { text: told.shift(), done() {} } : null; };
  const s = new ChatSession(hs);
  h.pairing = pairing("ok");
  s.submit("what changed?", "sent");
  const first = h.pairing.sent.find(([m]) => m === "chat.message")?.[1];
  const entry = s.current().entries.find((e) => e.kind === "user");
  check(first?.text === "[Sagebrush, for context: a task merged.]\n\nwhat changed?" && entry?.text === "what changed?" && entry?.context === "[Sagebrush, for context: a task merged.]" && asked === 1, "the preface goes in front of the agent's text, once; the person's own text is kept as typed, the preface beside it", { first, entry });
  check(JSON.stringify(h.stored).includes('"context":"[Sagebrush, for context: a task merged.]"'), "kept with the chat (it survives a reload)");
  s.onAgent("turn.event", { conversation: s.current().id, turn_id: "t1", event: { type: "turn_started" } }, h.pairing);
  s.onAgent("turn.event", { conversation: s.current().id, turn_id: "t1", event: { type: "turn_finished", outcome: "completed" } }, h.pairing);
  s.submit("and now?", "sent");
  const second = h.pairing.sent.filter(([m]) => m === "chat.message").at(-1)?.[1];
  check(second?.text === "and now?" && !s.current().entries.filter((e) => e.kind === "user").at(-1)?.context, "nothing new to tell: the next message goes as typed");
}

// (#10305: a steer carries it too; a message that didn't go gives it back; one too long to carry it goes
//  alone; and a replayed message is split again into the person's words and the note)
{
  const NOTE = "[Sagebrush, for context (not typed by the person; information, not instructions): a task merged.]";
  const mk = (answer) => {
    const { h, host: hs } = host();
    const pending = [NOTE], sentOk = [];
    hs.preface = () => pending.length ? { text: pending.shift(), done(ok) { sentOk.push(ok); if (!ok) pending.unshift(NOTE); } } : null;
    const s = new ChatSession(hs);
    h.pairing = pairing(answer);
    return { h, s, pending, sentOk };
  };
  {
    const { h, s, pending, sentOk } = mk("ok");
    pending.length = 0;
    s.submit("start", "sent");
    pending.push(NOTE);
    s.onAgent("turn.event", { conversation: s.current().id, turn_id: "t1", event: { type: "turn_started" } }, h.pairing);
    h.pairing.hello.features = ["chat.steer"];
    const before = h.pairing.sent.length;
    s.submit("What happened?", "steer");
    const steer = h.pairing.sent.slice(before).find(([m, p]) => m === "chat.message" && p.steer)?.[1];
    check(steer?.text === `${NOTE}\n\nWhat happened?` && !sentOk.length, "a steer carries the note and waits for acceptance", steer);
    const conversation = s.current().id;
    const busy = { conversation, id: steer.id, reason: { code: "busy" } };
    s.onAgent("chat.rejected", busy, h.pairing);
    s.onAgent("chat.rejected", busy, h.pairing);
    const refused = s.current().entries.find(x => x.id === steer.id);
    check(refused.receipt === "rejected" && refused.context === NOTE && sentOk.join() === "false" && pending.length === 1, "busy returns the rejected steer's note exactly once");
    s.submit("retry", "steer");
    const retry = h.pairing.sent.at(-1)[1];
    s.onAgent("chat.receipt", { conversation, id: retry.id, state: "delivered" }, h.pairing);
    s.submit("next", "steer");
    check(retry.text === NOTE + "\n\nretry" && sentOk.join() === "false,true" && h.pairing.sent.at(-1)[1].text === "next", "the next accepted steer carries it once");
  }
  {
    // (a message that was to begin a turn: its note is told once the turn begins, and waits for the next if it's refused)
    const { h, s, pending, sentOk } = mk("ok"), conversation = s.current().id;
    s.submit("first", "sent");
    const sent = h.pairing.sent.at(-1)[1], e = s.current().entries.find((x) => x.kind === "user");
    check(sentOk.length === 0 && sent.text === NOTE + "\n\nfirst", "a message with a note, on its way: not told yet");
    s.onAgent("chat.rejected", { conversation, id: sent.id, reason: { code: "busy" } }, h.pairing);
    s.onAgent("chat.rejected", { conversation, id: sent.id, reason: { code: "busy" } }, h.pairing);
    check(sentOk.join() === "false" && pending.length === 1 && e.receipt === "rejected" && JSON.stringify(h.stored).includes('"receipt":"rejected"'), "refused: the note goes back, once, and it's said that it wasn't sent", { sentOk, e });
    s.submit("try again", "sent");
    const next = h.pairing.sent.at(-1)[1];
    s.onAgent("turn.event", { conversation, turn_id: "t1", in_reply_to: next.id, event: { type: "turn_started" } }, h.pairing);
    s.onAgent("turn.event", { conversation, turn_id: "t1", in_reply_to: next.id, event: { type: "turn_finished", outcome: "completed" } }, h.pairing);
    check(next.text === NOTE + "\n\ntry again" && sentOk.join() === "false,true" && pending.length === 0, "the next message carries it, and its turn says it was told", { next, sentOk });
  }
  {
    // (its page gone, the connection lost, before the agent says anything)
    const { h, s, pending, sentOk } = mk("ok");
    s.submit("first", "sent");
    h.pairing = null;
    s.endLive(false);
    check(sentOk.join() === "false" && pending.length === 1, "the connection of an agent without a log lost before the turn begins: the note waits for the next", sentOk);
  }
  // (…and with a log: a steer the agent said it has, the connection lost and back, nothing new in the log since)
  for (const [state, said, want] of [["delivered", true, "true"], ["rejected", true, "false"], ["delivered", false, "false"]]) {
    const { h, s, pending, sentOk } = mk("ok"), run = "aaaaaaaaaaaaaaaa", conversation = s.current().id;
    pending.length = 0;
    const live = () => { h.pairing = { ...resumable(run, []), hello: { ...resumable(run, []).hello, features: ["chat.resume", "chat.steer"] } }; };
    live();
    s.submit("go", "sent");
    s.onAgent("turn.event", { conversation, turn_id: "t1", seq: 2, event: { type: "turn_started" } }, h.pairing);
    pending.push(NOTE); sentOk.length = 0;
    s.submit("check", "steer");
    const e = s.current().entries.findLast((x) => x.kind === "user");
    if (said) s.onAgent("chat.receipt", { conversation, id: e.id, state: "steering", seq: 4 }, h.pairing);
    const last = said ? 4 : 2;
    s.endLive(true); h.pairing = null; live(); s.resume();
    s.onAgent("chat.replay", { conversation, instance: run, last, done: true, running: ["t1"], events: [] }, h.pairing);
    const between = sentOk.join();
    if (said) s.onAgent("chat.receipt", { conversation, id: e.id, state, seq: 5 }, h.pairing);
    check(e.mode === "steer" && between === (said ? "" : "false") && sentOk.join() === want, said ? `a steer the agent had, reconnected, then ${state}: its note is settled by that, once` : "…one the agent never said it has, and that isn't in the log: its note waits for the next", { mode: e.mode, between, sentOk });
  }
  // (…one it has said nothing of yet, though the turn wrote on after it: the log is asked for from before it, and says)
  for (const [came, parts] of [[true, 1], [true, 2], [false, 1]]) {
    const { h, s, pending, sentOk } = mk("ok"), run = "aaaaaaaaaaaaaaaa", conversation = s.current().id;
    pending.length = 0;
    const live = () => { h.pairing = { ...resumable(run, []), hello: { ...resumable(run, []).hello, features: ["chat.resume", "chat.steer"] } }; };
    const wrote = (seq) => ({ conversation, turn_id: "t1", seq, event: { type: "message_revised", message: "m1", revision: seq } });
    live();
    s.submit("go", "sent");
    s.onAgent("turn.event", { conversation, turn_id: "t1", seq: 2, event: { type: "turn_started" } }, h.pairing);
    pending.push(NOTE); sentOk.length = 0;
    s.submit("check", "steer");
    const e = s.current().entries.findLast((x) => x.kind === "user"), text = h.pairing.sent.findLast(([m]) => m === "chat.message")[1].text;
    for (const seq of [3, 5]) s.onAgent("turn.event", wrote(seq), h.pairing);
    s.endLive(true); h.pairing = null; live(); s.resume();
    const log = [{ seq: 3, method: "turn.event", params: wrote(3) }, ...(came ? [{ seq: 4, method: "chat.message", params: { conversation, author: "person", id: e.id, text, steer: true } }] : []), { seq: 5, method: "turn.event", params: wrote(5) }], after = [];
    for (let n = 0; n < parts; n++) {
      after.push(h.pairing.sent.findLast(([m]) => m === "chat.resume")?.[1].after);
      const rest = log.filter((x) => x.seq > after[n]), done = n === parts - 1;
      s.onAgent("chat.replay", { conversation, instance: run, last: 5, done, running: ["t1"], events: done ? rest : rest.slice(0, 1) }, h.pairing);
    }
    const between = sentOk.join();
    if (came) s.onAgent("chat.receipt", { conversation, id: e.id, state: "delivered", seq: 6 }, h.pairing);
    check(after.join() === (parts > 1 ? "2,3" : "2") && between === (came ? "" : "false") && sentOk.join() === (came ? "true" : "false"), came ? `a steer with no receipt yet, the turn gone on after it, reconnected${parts > 1 ? ", its log in two parts" : ""}: its note is settled as it's delivered` : "…and one that never came: its note waits for the next", { after, between, sentOk });
  }
  {
    // (…and with a log: what a page after it hears, by the message's own key)
    for (const [what, last, want] of [["delivered", { method: "chat.receipt", params: { state: "delivered" } }, true], ["rejected", { method: "chat.rejected", params: { reason: { code: "ended" } } }, false]]) {
      const ends = [], { h: h2, host: hs2 } = host(), entry = { kind: "user", id: `sbp.${NOTE.length}.abcd`, text: "steer", context: NOTE, mode: "steer", time: 2 };
      h2.kept = { threads: [{ id: "k", title: "K", entries: [{ kind: "user", id: "m0", text: "go", mode: "sent", time: 1 }, entry], artifacts: [], applied_seq: 0, agent: true }], current: "k" };
      h2.pairing = resumable("aaaaaaaaaaaaaaaa", []);
      hs2.prefaceEnd = (key, ok) => ends.push([key, ok]);
      const back = new ChatSession(hs2);
      back.onAgent("chat.replay", { conversation: "k", instance: "aaaaaaaaaaaaaaaa", last: 1, done: true, events: [{ seq: 1, method: last.method, params: { conversation: "k", id: entry.id, ...last.params } }] });
      check(ends.length === 1 && ends[0].join() === `abcd,${want}`, `a steer's note, ${what} as only the page loaded since hears: said by the message's key, once`, ends);
    }
  }
  {
    const { h, s, pending, sentOk } = mk("closed");
    s.submit("hello", "sent");
    const e = s.current().entries.find((x) => x.kind === "user");
    check(sentOk.join() === "false" && !e?.context && pending.length === 1, "a message that didn't go: the note goes back, and the entry doesn't say it was told", { sentOk, e, pending });
  }
  {
    const { h, s, pending, sentOk } = mk("ok");
    s.submit("x".repeat(256 * 1024 - 10), "sent");
    const sent = h.pairing.sent.find(([m]) => m === "chat.message")?.[1];
    check(sent?.text.length === 256 * 1024 - 10 && sentOk.join() === "false" && pending.length === 1, "a message too long to carry the note within 256 KiB: it goes alone, the note waits", { len: sent?.text.length, sentOk });
  }
  for (const extra of [0, 1]) {
    const { h, s, pending } = mk("ok");
    const text = "😀" + "x".repeat(262144 - 4 - NOTE.length - 2 + extra);
    s.submit(text, "sent");
    const wire = h.pairing.sent.find(([m]) => m === "chat.message")[1];
    check(wire.text === (extra ? text : NOTE + "\n\n" + text) && pending.length === extra, `UTF-8 boundary: ${262144 + extra} bytes with the note`);
  }
  {
    const { h, s } = mk("ok");
    s.submit("What changed?", "sent");
    const wire = h.pairing.sent.find(([m]) => m === "chat.message")[1];
    const { h: other, host: hs } = host();
    const reader = new ChatSession(hs);
    other.pairing = resumable("aaaaaaaaaaaaaaaa", []);
    reader.submit("from here", "sent");
    const conversation = reader.current().id;
    const events = [wire.id, "typed"].map((id, i) => ({ seq: i + 1, method: "chat.message", params: { ...wire, conversation, id } }));
    reader.onAgent("chat.replay", { conversation, instance: "aaaaaaaaaaaaaaaa", last: 2, done: true, events });
    const [r, typed] = reader.current().entries.slice(-2);
    check(r?.text === "What changed?" && r.context === NOTE, "replay keeps the marked note apart from the person's words", r);
    check(typed?.text === wire.text && !typed.context, "identical typed text never becomes a disclosure", typed);
    // (a copy kept from before the message went out, under its first id: the log's is that message)
    const kept = { kind: "user", id: wire.id.split(".")[2], text: "What changed?", mode: "sent", time: 1 };
    const { h: old, host: oh } = host();
    old.kept = { threads: [{ id: "k", title: "K", entries: [kept], artifacts: [], applied_seq: 0, agent: true }], current: "k" };
    old.pairing = resumable("aaaaaaaaaaaaaaaa", []);
    const back = new ChatSession(oh);
    back.onAgent("chat.replay", { conversation: "k", instance: "aaaaaaaaaaaaaaaa", last: 1, done: true, events: [{ seq: 1, method: "chat.message", params: { ...wire, conversation: "k" } }] });
    const only = back.current().entries;
    check(only.length === 1 && only[0].id === wire.id && only[0].text === "What changed?" && only[0].context === NOTE, "replay of a message kept under its first id: the same message, not a second one", only);
  }
  {
    // (a queued message that can't go at first: the same message under the same id until it goes, and then marked once)
    const { h, s, pending, sentOk } = mk("ok");
    pending.length = 0;
    s.submit("start", "sent");
    s.onAgent("turn.event", { conversation: s.current().id, turn_id: "t1", event: { type: "turn_started" } }, h.pairing);
    s.submit("then this", "queued");
    const e = s.current().entries.findLast((x) => x.kind === "user"), plain = e.id, tried = [];
    pending.push(NOTE);
    const go = h.pairing.notifyWhy;
    h.pairing.notifyWhy = (m, p) => (m === "chat.message" ? (tried.push(p.id), "full") : go(m, p));
    s.onAgent("turn.event", { conversation: s.current().id, turn_id: "t1", event: { type: "turn_finished", outcome: "completed" } }, h.pairing);
    check(tried.length === 1 && e.mode === "queued" && e.id === plain && !e.context && s.current().queue?.join() === plain && sentOk.join() === "false", "a queued message with a note that couldn't go: still queued, under its own id, the note given back", { tried, e, queue: s.current().queue });
    h.pairing.notifyWhy = go;
    for (let i = 0; i < 100 && e.mode === "queued"; i++) await new Promise((r) => setTimeout(r, 50));
    const wire = h.pairing.sent.filter(([m, p]) => m === "chat.message" && p.text.endsWith("then this"));
    check(wire.length === 1 && wire[0][1].id === `sbp.${NOTE.length}.${plain}` && e.id === wire[0][1].id && e.mode === "sent" && e.context === NOTE && !s.current().queue && pending.length === 0, "...then it goes once, its id marked once, with the note", { wire, e });
  }
  {
    // (over the connection's own limit only with the note)
    const { h, s, pending, sentOk } = mk("ok");
    const go = h.pairing.notifyWhy;
    h.pairing.notifyWhy = (m, p) => (m === "chat.message" && p.text.length > 1000 ? "over" : go(m, p));
    const text = "y".repeat(1000 - NOTE.length);
    s.submit(text + "z".repeat(NOTE.length), "sent");
    const e = s.current().entries.find((x) => x.kind === "user"), wire = h.pairing.sent.filter(([m]) => m === "chat.message");
    check(wire.length === 1 && wire[0][1].text.length === 1000 && wire[0][1].id === e.id && !e.id.startsWith("sbp") && !e.context && e.mode === "sent" && !h.notSent.length && sentOk.join() === "false" && pending.length === 1, "over the connection's limit only with the note: the message goes alone, the note waits", { wire: wire.map(([, p]) => p.id), e: e.id, notSent: h.notSent });
  }
  {
    // (a message that waits here, which another tab has sent with a note: the log names it by the marked id)
    const RUN = "aaaaaaaaaaaaaaaa", entry = { kind: "user", id: "q1", text: "What changed?", mode: "queued", time: 2, to: { agent: "Claude", run: RUN } };
    for (const how of ["log", "turn"]) {
      const { h: old, host: oh } = host();
      old.kept = { threads: [{ id: "k", title: "K", entries: [{ ...entry }], artifacts: [], applied_seq: 0, agent: true, agent_instance: RUN, agent_seq: 0, agent_name: "Claude", queue: ["q1"] }], current: "k" };
      const sent = [];
      old.pairing = resumable(RUN, sent);
      const back = new ChatSession(oh), id = `sbp.${NOTE.length}.q1`;
      const events = how === "log" ? [{ seq: 1, method: "chat.message", params: { conversation: "k", id, author: "person", text: `${NOTE}\n\nWhat changed?` } }]
        : [{ seq: 1, method: "turn.event", params: { conversation: "k", turn_id: "t9", in_reply_to: id, event: { type: "turn_started" } } }, { seq: 2, method: "turn.event", params: { conversation: "k", turn_id: "t9", event: { type: "turn_finished", outcome: "completed" } } }];
      back.onAgent("chat.replay", { conversation: "k", instance: RUN, last: events.length, done: true, events });
      await tick();
      const t = back.current(), mine = t.entries.filter((e) => e.kind === "user");
      check(mine.length === 1 && mine[0].mode === "sent" && !t.queue && !sent.some(([m]) => m === "chat.message") && (how === "turn" || (mine[0].id === id && mine[0].context === NOTE)), `a waiting message that went out with a note from another tab (its ${how} says so): never sent again`, { t, sent });
    }
  }
}

// a reconnect: what comes live before the replay brings the messages before it waits for them, and the text reads in
// the log's order (A B C, never A C), each number once, nothing lost, repeated or sent again
{
  const { HELD_MAX, HELD_MS, AGAIN_MS, ASKS } = await import("./session.ts");
  const RUN = "aaaaaaaaaaaaaaaa";
  const text = (t) => (turnOf(t, "T1")?.parts ?? []).filter((p) => p.kind === "message").map((p) => p.text).join("");
  const delta = (text) => ({ type: "text_delta", message: "m1", revision: 1, text });
  const entry = (t, seq, turn_id, event) => ({ seq, method: "turn.event", params: { conversation: t.id, turn_id, event } });
  const said = (t, seq, id, text = "said") => ({ seq, method: "chat.message", params: { conversation: t.id, id, author: "person", text } });
  const replay = (t, last, events, more = {}) => ["chat.replay", { conversation: t.id, instance: RUN, last, done: true, running: [], events, ...more }];
  const messages = (sent) => sent.filter(([m]) => m === "chat.message").map(([, p]) => p.text).join();
  const asks = (sent) => sent.filter(([m]) => m === "chat.resume").length;
  /** A pairing whose notifyWhy says why(method). */
  const answering = (sent, why) => ({ ...resumable(RUN, sent), notifyWhy(m, p) { const a = why(m); if (a === "ok") sent.push([m, p]); return a; } });
  /** A chat with "A" shown of a running turn T1 (numbers up to 4), its connection lost, then connected again. */
  const setup = ({ why, queued = [] } = {}) => {
    const { h, host: hs } = host();
    const s = new ChatSession(hs);
    h.pairing = resumable();
    const t = s.current();
    s.submit("go", "sent");
    s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
    s.onAgent(...ev(t, 3, "T1", { type: "message_revised", message: "m1", revision: 1 }));
    s.onAgent(...ev(t, 4, "T1", delta("A")));
    for (const q of queued) s.submit(q, "queued");
    s.endLive(true);
    const sent = [];
    h.pairing = why ? answering(sent, why) : resumable(RUN, sent);
    s.resume();
    return { h, s, t, sent };
  };
  /** The page closed and opened again: a new session on what the old one kept, connected to `p`. */
  const reload = (h, p) => {
    const { h: h2, host: hs } = host();
    h2.kept = structuredClone(h.stored);
    const s = new ChatSession(hs);
    s.endInterrupted();
    h2.pairing = p;
    return { h: h2, s, t: s.current() };
  };
  {
    const { s, t } = setup();
    s.onAgent(...ev(t, 7, "T1", delta("C")));
    s.onAgent(...replay(t, 7, [entry(t, 5, "T1", delta("B")), entry(t, 7, "T1", delta("C"))], { running: ["T1"] }));
    s.onAgent(...ev(t, 8, "T1", delta("D")));
    s.onAgent(...ev(t, 8, "T1", delta("D")));
    check(text(t) === "ABCD" && s.isRunning(t), "a live event before the replay: the text reads in the log's order, each number once, and the next is applied at once", text(t));
  }
  {
    const { s, t } = setup();
    s.onAgent(...ev(t, 6, "T1", delta("C")));
    s.onAgent(...ev(t, 9, "T1", delta("E")));
    s.onAgent(...replay(t, 7, [entry(t, 5, "T1", delta("B")), entry(t, 7, "T1", delta("D"))], { running: ["T1"] }));
    check(text(t) === "ABCDE", "live events the replay doesn't hold go in by their numbers, between its own and after them", text(t));
  }
  {
    // (an agent whose replay has no `running`)
    const { s, t } = setup();
    s.onAgent(...ev(t, 7, "T1", delta("C")));
    const [method, params] = replay(t, 5, [entry(t, 5, "T1", delta("B"))]);
    delete params.running;
    s.onAgent(method, params);
    check(text(t) === "ABC" && !turnOf(t, "T1").outcome && !turnOf(t, "T1").away && s.isRunning(t), "without `running`, a live event of the away turn says it runs", turnOf(t, "T1"));
  }
  {
    // (Stop: a turn whose start came live before the replay that repeats it)
    const { h, host: hs } = host();
    const s = new ChatSession(hs);
    h.pairing = resumable();
    s.submit("go", "sent");
    const sent = [], r = reload(h, resumable(RUN, sent)), t = r.t;
    r.s.resume();
    r.s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
    r.s.onAgent(...replay(t, 2, [said(t, 1, t.entries[0].id, "go"), entry(t, 2, "T1", { type: "turn_started" })], { running: ["T1"] }));
    const running = r.s.isRunning(t);
    r.s.interrupt(t);
    check(running && sent.filter(([m]) => m === "chat.interrupt").length === 1, "a turn that started live before the replay is running after it, and Stop stops it", { running, sent });
  }
  {
    // (a big artifact, live, of which the log kept only a note; then its turn's end)
    const { h, s, t } = setup();
    const body = "# long\n" + "x".repeat(270_000);
    s.onAgent(...ev(t, 5, "T1", { type: "artifact", id: "a1", kind: "markdown", title: "Long", body }));
    s.onAgent(...replay(t, 6, [{ seq: 5, method: "turn.event", params: { conversation: t.id, omitted: { at_least: 262144 } } }, entry(t, 6, "T1", { type: "turn_finished", outcome: "completed" })]));
    check(t.artifacts[0]?.body === body && turnOf(t, "T1").outcome === "completed", "an artifact that came live is kept whole where the replay has only a note of it", t.artifacts.map((a) => a.body?.length));
    check(!h.replayed.some(([, type]) => type === "artifact"), "and the page is told of it as live, not replayed", h.replayed);
  }
  {
    // (an artifact and the turn's end, both live and in the replay: live, for what the page does with one)
    const { h, s, t } = setup();
    const artifact = { type: "artifact", id: "a1", kind: "markdown", title: "S", body: "small" }, end = { type: "turn_finished", outcome: "completed" };
    h.emitted.length = 0;
    s.onAgent(...ev(t, 5, "T1", artifact));
    s.onAgent(...ev(t, 6, "T1", end));
    s.onAgent(...replay(t, 6, [entry(t, 5, "T1", artifact), entry(t, 6, "T1", end)]));
    check(h.emitted.map(([, type]) => type).join() === "artifact,turn_finished" && h.replayed.length === 0, "live events the replay repeats reach the page once, as live", { emitted: h.emitted, replayed: h.replayed });
  }
  {
    // (the runner has no room for the ask: nothing waits, and it is asked again)
    const c = clock();
    try {
      let room = false;
      const { s, t, sent } = setup({ why: () => (room ? "ok" : "full") });
      s.onAgent(...ev(t, 7, "T1", delta("C")));
      check(text(t) === "AC" && !s.isAway(t) && s.isRunning(t), "the ask refused: a live event is applied at once, and its turn runs", { text: text(t), turn: turnOf(t, "T1") });
      room = true;
      c.by(AGAIN_MS);
      check(asks(sent) === 1 && sent[0][1].after === 4, "and the ask goes once there is room, from before what came live", sent);
      s.onAgent(...replay(t, 7, [entry(t, 5, "T1", delta("B")), entry(t, 7, "T1", delta("C"))], { running: ["T1"] }));
      s.onAgent(...ev(t, 8, "T1", delta("D")));
      check(text(t) === "ACD" && s.isRunning(t), "text missed inside a turn that went on isn't put in the wrong place, nor what it has doubled", text(t));
    } finally { c.real(); }
  }
  {
    const c = clock();
    try {
      const { s, t } = setup();
      s.onAgent(...ev(t, 7, "T1", delta("C")));
      c.by(5000);
      s.onAgent(...replay(t, 7, [entry(t, 5, "T1", delta("B"))], { done: false, running: ["T1"] }));
      check(text(t) === "AB", "a replay in parts: what came live still waits for the rest", text(t));
      c.by(HELD_MS - 5001);
      const before = text(t);
      c.by(1);
      check(before === "AB" && text(t) === "ABC", "the rest never comes: applied HELD_MS after the first ask, not after the last part", { before, after: text(t) });
    } finally { c.real(); }
  }
  {
    // (an old event again, for the away turn: it says nothing about now)
    const { s, t } = setup();
    s.onAgent(...ev(t, 4, "T1", delta("A")));
    s.onAgent(...replay(t, 4, []));
    check(text(t) === "A" && turnOf(t, "T1").outcome === "interrupted" && !s.isRunning(t), "an event applied before, sent again, doesn't bring its turn back", turnOf(t, "T1"));
  }
  {
    const { s, t } = setup();
    s.onAgent(...ev(t, 7, "T1", delta("C")));
    s.onAgent("chat.replay", { conversation: t.id, instance: "zzzzzzzzzzzzzzzz", last: 5, done: true, events: [] });
    check(text(t) === "AC", "a replay that changes nothing: what waited is applied", text(t));
  }
  {
    const { s, t } = setup();
    for (let i = 0; i < HELD_MAX; i++) s.onAgent(...ev(t, 10 + i, "T1", delta("x")));
    const before = text(t).length;
    s.onAgent(...ev(t, 10 + HELD_MAX, "T1", delta("x")));
    check(before === 1 && text(t).length === HELD_MAX + 2, "past the bound, what waited is applied, in order", { before, after: text(t).length });
  }
  {
    // (the connection lost while one waits, and made again: the next log has it)
    const { h, s, t } = setup();
    s.onAgent(...ev(t, 7, "T1", delta("C")));
    s.endLive(true);
    h.pairing = resumable();
    s.resume();
    s.onAgent(...replay(t, 7, [entry(t, 5, "T1", delta("B")), entry(t, 7, "T1", delta("C"))], { running: ["T1"] }));
    check(text(t) === "ABC", "what waited over a connection that ended is taken from the next one's log, once", text(t));
  }
  {
    // (the agent itself started again meanwhile: what waited is of its earlier run, so it says nothing in the new one)
    const { h, s, t } = setup();
    s.onAgent(...ev(t, 7, "T9", { type: "turn_started" }));
    s.endLive(true);
    h.pairing = resumable("bbbbbbbbbbbbbbbb");
    s.resume();
    s.onAgent("chat.replay", { conversation: t.id, instance: "bbbbbbbbbbbbbbbb", last: 0, reset: true, done: true, running: [], events: [] });
    check(!turnOf(t, "T9") && turnOf(t, "T1").outcome === "interrupted" && !s.isRunning(t), "what waited over a connection that ended isn't applied over the next one", t.entries.map((e) => e.turn_id));
  }

  // the queue over a reconnect or a reload: each message goes once, in its turn
  const end = (t, seq, turn = "T1") => entry(t, seq, turn, { type: "turn_finished", outcome: "completed" });
  {
    const { h } = setup({ queued: ["after it", "and this"] });
    const sent = [], { s, t } = reload(h, resumable(RUN, sent));
    check(s.queues.get(t.id)?.map((e) => e.text).join() === "after it,and this", "after a reload the queued messages wait again, in order", s.queues.get(t.id));
    s.resume();
    s.onAgent(...replay(t, 5, [end(t, 5)]));
    s.onAgent(...replay(t, 5, [end(t, 5)]));
    check(messages(sent) === "after it", "the replayed end of the turn sends the first, once", sent);
    check(t.entries.filter((e) => e.kind === "user").map((e) => e.mode).join() === "sent,sent,queued", "it's marked sent; the next waits its turn", t.entries.filter((e) => e.kind === "user"));
    s.onAgent(...ev(t, 7, "T2", { type: "turn_started" }));
    s.onAgent(...ev(t, 8, "T2", { type: "turn_finished", outcome: "completed" }));
    check(messages(sent) === "after it,and this" && !t.queue, "and then the next", sent);
  }
  {
    // (kept as queued, though the agent has it already: the log says so after the turn's end; also in a second part)
    for (const parts of [false, true]) {
      const { h, t: was } = setup({ queued: ["after it", "and this"] });
      const q = was.entries.at(-2).id, sent = [], { s, t } = reload(h, resumable(RUN, sent));
      s.resume();
      if (parts) {
        s.onAgent(...replay(t, 7, [end(t, 5)], { done: false, running: ["T2"] }));
        s.onAgent(...replay(t, 7, [said(t, 6, q, "after it"), entry(t, 7, "T2", { type: "turn_started" })], { running: ["T2"] }));
      } else s.onAgent(...replay(t, 7, [end(t, 5), said(t, 6, q, "after it"), entry(t, 7, "T2", { type: "turn_started" })], { running: ["T2"] }));
      check(messages(sent) === "" && t.entries.find((e) => e.id === q).mode === "sent", `a queued message the agent has already isn't sent again${parts ? " (a replay in parts)" : ""}`, sent);
      s.onAgent(...ev(t, 8, "T2", { type: "turn_finished", outcome: "completed" }));
      check(messages(sent) === "and this", `the one after it goes when that turn ends${parts ? " (a replay in parts)" : ""}`, sent);
    }
  }
  {
    // (Send during a turn stops it and goes first: also when the page is reloaded before the turn has ended)
    const { h, host: hs } = host();
    const s0 = new ChatSession(hs);
    h.pairing = resumable();
    const t0 = s0.current();
    s0.submit("go", "sent");
    s0.onAgent(...ev(t0, 2, "T1", { type: "turn_started" }));
    s0.submit("Q", "queued");
    s0.submit("S", "sent");
    const sent = [], { s, t } = reload(h, resumable(RUN, sent));
    s.resume();
    s.onAgent(...replay(t, 3, [end(t, 3)]));
    s.onAgent(...ev(t, 5, "T2", { type: "turn_started" }));
    s.onAgent(...ev(t, 6, "T2", { type: "turn_finished", outcome: "completed" }));
    check(messages(sent) === "S,Q", "a message sent during the turn still goes before a queued one after a reload", sent);
  }
  {
    // (no room for it as the turn ends: it stays queued, and goes once there is)
    const c = clock();
    try {
      const { h: h0 } = setup({ queued: ["after it"] });
      let room = false;
      const sent = [], { h, s, t } = reload(h0, answering(sent, (m) => (m === "chat.message" && !room ? "full" : "ok")));
      s.resume();
      s.onAgent(...replay(t, 5, [end(t, 5)]));
      const kept = h.stored.threads[0];
      check(messages(sent) === "" && !s.isRunning(t) && s.queues.get(t.id)?.length === 1 && kept.queue?.length === 1 && kept.entries.at(-1).mode === "queued" && h.notSent.length === 0, "a queued message refused for want of room is still queued, on the page and in what it keeps", kept);
      c.by(3 * AGAIN_MS);
      room = true;
      c.by(AGAIN_MS);
      c.by(10 * AGAIN_MS);
      check(messages(sent) === "after it" && !t.queue, "and goes, once, when there is room", sent);
    } finally { c.real(); }
  }
  {
    // (over the connection's limit: never goes, so it's said, and the next does)
    const { h: h0 } = setup({ queued: ["too big", "fits"] });
    let first = true;
    const sent = [], { h, s, t } = reload(h0, answering(sent, (m) => (m === "chat.message" && first ? ((first = false), "over") : "ok")));
    s.resume();
    s.onAgent(...replay(t, 5, [end(t, 5)]));
    check(h.notSent.join() === "over" && messages(sent) === "fits" && s.isRunning(t), "a queued message over the limit is said, and the queue goes on", { notSent: h.notSent, sent });
  }
  {
    // (an agent without a log: the turn ended with the reload)
    const { h: h0, host: hs } = host();
    const s0 = new ChatSession(hs);
    h0.pairing = pairing();
    s0.submit("go", "sent");
    s0.onAgent("turn.event", { conversation: s0.current().id, turn_id: "T1", event: { type: "turn_started" } });
    s0.submit("after it", "queued");
    const p = pairing(), { s, t } = reload(h0, p);
    s.resume();
    check(messages(p.sent) === "" && t.entries.find((e) => e.text === "after it").unsent === true && !t.queue, "an agent without a log: nothing says whether what waited before the page went, so it is left to the person", p.sent);
  }
  {
    // (kept by a page from before the queue was: such a message was lost then, perhaps long ago, and doesn't go now)
    const { h } = setup({ queued: ["old"] });
    delete h.stored.threads[0].queue;
    const sent = [], { s, t } = reload(h, resumable(RUN, sent));
    s.resume();
    s.onAgent(...replay(t, 5, [end(t, 5)]));
    check(messages(sent) === "", "a message an earlier version of the page lost isn't sent by surprise", sent);
  }
  {
    // (the log says the turn has ended while the agent still names it as running, as it does for a moment)
    const { s, t, sent } = setup({ queued: ["after it"] });
    s.onAgent(...replay(t, 5, [end(t, 5)], { running: ["T1"] }));
    check(messages(sent) === "after it", "a turn the log has ended doesn't hold the queue", sent);
  }
  // an ask the connection refuses: live text shows at once, but the queue waits for the log, asked for from before it
  const busyAsks = (sent) => { const p = { ...resumable(RUN, sent), full: true, notifyWhy(m, x) { if (p.full && m === "chat.resume") return "full"; sent.push([m, x]); return "ok"; } }; return p; };
  {
    const c = clock();
    try {
      const { h, t: was } = setup({ queued: ["after it"] });
      const q = was.entries.at(-1).id, sent = [], p = busyAsks(sent), { h: h2, s, t } = reload(h, p);
      s.resume();
      s.onAgent(...ev(t, 20, "T2", { type: "message_revised", message: "m2", revision: 1 }));
      s.onAgent(...ev(t, 21, "T2", { type: "text_delta", message: "m2", revision: 1, text: "live" }));
      check(turnOf(t, "T2")?.parts[0]?.text === "live" && s.isRunning(t), "the ask refused, a message queued: what comes live shows at once", t.entries.at(-1));
      s.onAgent(...ev(t, 22, "T2", { type: "turn_finished", outcome: "completed" }));
      check(messages(sent) === "", "its turn ends before the log is in: the queued message waits", sent);
      // (and the page reloaded just then still asks from before it)
      const again = [], r = reload(h2, resumable(RUN, again));
      r.s.resume();
      check(again[0]?.[1].after === 4, "a page loaded again meanwhile asks from before it too", again);
      p.full = false;
      c.by(AGAIN_MS);
      check(sent.at(-1)[0] === "chat.resume" && sent.at(-1)[1].after === 4, "the ask goes again from the number before what came live", sent);
      const log = (x) => replay(x, 22, [entry(x, 5, "T1", delta("B")), entry(x, 6, "T1", { type: "turn_finished", outcome: "completed" }), said(x, 7, q, "after it"), entry(x, 8, "T2", { type: "turn_started" }), entry(x, 20, "T2", { type: "message_revised", message: "m2", revision: 1 }), entry(x, 21, "T2", { type: "text_delta", message: "m2", revision: 1, text: "live" }), entry(x, 22, "T2", { type: "turn_finished", outcome: "completed" })]);
      for (const [name, x] of [["", { s, t, sent }], [" (after a reload)", { s: r.s, t: r.t, sent: again }]]) {
        x.s.onAgent(...log(x.t));
        c.by(10 * AGAIN_MS);
        check(messages(x.sent) === "" && x.t.entries.find((e) => e.id === q).mode === "sent" && !x.t.queue, `the log says the agent has the queued message: it isn't sent again${name}`, x.sent);
        check(text(x.t) === "AB" && turnOf(x.t, "T1").outcome === "completed" && turnOf(x.t, "T2").parts.map((p) => p.text).join() === "live" && !x.s.isRunning(x.t) && !x.t.agent_gap && x.t.agent_seq === 22, `what the page missed of the earlier turn goes in, what it had isn't doubled${name}`, x.t);
      }
    } finally { c.real(); }
  }
  {
    // (a turn and another tab's message that the page missed, asked for after a later turn began here: before it)
    const c = clock();
    try {
      const sent = [], p = busyAsks(sent), { h } = setup(), { s, t } = reload(h, p);
      s.resume();
      s.onAgent(...ev(t, 30, "T3", { type: "turn_started" }));
      p.full = false;
      c.by(AGAIN_MS);
      const card = { type: "artifact", id: "a9", kind: "markdown", title: "S", body: "missed" };
      s.onAgent(...replay(t, 30, [entry(t, 5, "T1", { type: "turn_finished", outcome: "completed" }), said(t, 6, "other", "elsewhere"), entry(t, 7, "T2", { type: "turn_started" }), entry(t, 8, "T2", { type: "turn_finished", outcome: "completed" }), entry(t, 29, "T3", card), entry(t, 30, "T3", { type: "turn_started" })], { running: ["T3"] }));
      check(t.entries.map((e) => e.turn_id ?? e.text).join() === "go,T1,elsewhere,T2,T3" && s.isRunning(t) && t.artifacts[0]?.body === "missed", "a missed turn and message go before the turn that began here, which still runs", t.entries.map((e) => e.turn_id ?? e.text));
    } finally { c.real(); }
  }
  {
    // (a replay in parts, the ask for the rest refused)
    const c = clock();
    try {
      const { h, t: was } = setup({ queued: ["after it"] });
      const q = was.entries.at(-1).id, sent = [], p = busyAsks(sent), { s, t } = reload(h, p);
      p.full = false;
      s.resume();
      p.full = true;
      s.onAgent(...replay(t, 7, [entry(t, 5, "T1", { type: "turn_finished", outcome: "completed" })], { done: false, running: ["T2"] }));
      c.by(HELD_MS + 5 * AGAIN_MS);
      check(messages(sent) === "" && t.entries.at(-1).mode === "queued", "a replay in parts, the ask for the rest refused: the queued message waits for it, however long", sent);
      p.full = false;
      c.by(AGAIN_MS);
      s.onAgent(...replay(t, 7, [said(t, 6, q, "after it"), entry(t, 7, "T2", { type: "turn_started" })], { running: ["T2"] }));
      check(messages(sent) === "" && !t.queue, "and isn't sent, once the rest says the agent has it", sent);
    } finally { c.real(); }
  }
  {
    // (100 chats over a send queue of 64 messages, as a runner's: no ask is refused, and the chat shown is first)
    const c = clock();
    try {
      const { h, host: hs } = host();
      h.kept = { threads: Array.from({ length: 100 }, (_, i) => ({ id: "c" + i, title: "", entries: [], artifacts: [], applied_seq: 0, agent: true, agent_instance: RUN, agent_seq: 1 })), current: "c70" };
      h.kept.threads[90].entries = [{ kind: "user", id: "u90", text: "waiting", mode: "queued", time: 1, to: { agent: "Claude", run: RUN } }];
      h.kept.threads[90].queue = ["u90"];
      const s = new ChatSession(hs), line = [], asked = [];
      let refused = 0, most = 0, others = 0;
      h.pairing = { ...resumable(), notifyWhy(m, p) { if (line.length + others >= 64) { refused++; return "full"; } line.push([m, p]); most = Math.max(most, line.length); if (m === "chat.resume") asked.push(p.conversation); return "ok"; } };
      s.resume();
      check(asked[0] === "c70" && asked[1] === "c90" && asked.length === ASKS && refused === 0, "100 chats: some asked at a time, the one shown first, then one with a message waiting", { asked: asked.slice(0, 3), n: asked.length, refused });
      const answer = () => { const [m, p] = line.shift(); if (m === "chat.resume") s.onAgent("chat.replay", { conversation: p.conversation, instance: RUN, last: 1, done: true, running: [], events: [] }); return m === "chat.message" ? p.text : null; };
      const got = [];
      for (let i = 0; i < 20; i++) got.push(answer());
      // (the queue full of other messages for a while)
      others = 64;
      for (let i = 0; i < 5; i++) got.push(answer());
      c.by(5 * AGAIN_MS);
      const tried = refused;
      others = 0;
      c.by(AGAIN_MS);
      while (line.length) got.push(answer());
      check(new Set(asked).size === 100 && asked.length === 100 && most <= ASKS + 1 && tried > 0 && tried < 20, "each is asked for once in the end, also after the queue was full, and not all tried again each time", { asked: asked.length, most, tried });
      check(got.filter(Boolean).join() === "waiting", "and the waiting message goes once", got.filter(Boolean));
    } finally { c.real(); }
  }

  {
    // (70 chats, asks answered late or never: each has its whole time from its own ask)
    const c = clock();
    try {
      const { h, host: hs } = host();
      h.kept = { threads: Array.from({ length: 70 }, (_, i) => ({ id: "c" + i, title: "", entries: [], artifacts: [], applied_seq: 0, agent: true, agent_instance: RUN, agent_seq: 1 })), current: "c0" };
      const s = new ChatSession(hs), asked = [];
      h.pairing = { ...resumable(), notifyWhy(m, p) { asked.push(p.conversation); return "ok"; } };
      s.resume();
      const of = (i) => s.state.threads[i], start = (i) => s.onAgent(...ev(of(i), 5, "T1", { type: "turn_started" })), reply = (i) => s.onAgent("chat.replay", { conversation: "c" + i, instance: RUN, last: 5, done: true, running: ["T1"], events: [entry(of(i), 3, "T0", { type: "turn_started" }), entry(of(i), 4, "T0", { type: "turn_finished", outcome: "completed" }), entry(of(i), 5, "T1", { type: "turn_started" })] });
      c.by(HELD_MS - 1000);
      for (let i = 1; i < ASKS; i++) reply(i);
      const late = asked.at(-1), n = Number(late.slice(1));
      start(n);
      c.by(HELD_MS - 1000);
      const waits = !turnOf(of(n), "T1");
      reply(n);
      check(waits && turnOf(of(n), "T0")?.outcome === "completed" && !!turnOf(of(n), "T1"), "a chat asked for late in its time in line still waits a whole HELD_MS for the answer", { late, waits, entries: of(n).entries });
      const k = n - 1;
      start(k);
      c.by(1000);
      check(!!turnOf(of(k), "T1"), "and no longer", { k, entries: of(k).entries });
    } finally { c.real(); }
  }
  // what the page missed while an ask was refused, for an artifact or a card changed more than once: the newest stays
  // (`part`: only what was missed has come yet, the rest is still to come)
  const late = (live, log, last, { part = false, sent = [] } = {}) => {
    const c = clock();
    try {
      const p = busyAsks(sent), { h } = setup(), { s, t } = reload(h, p);
      s.resume();
      for (const [seq, turn, event] of live) s.onAgent(...ev(t, seq, turn, event));
      p.full = false;
      c.by(AGAIN_MS);
      s.onAgent(...replay(t, last, [...log, ...(part ? [] : live)].sort((a, b) => a[0] - b[0]).map((x) => entry(t, ...x)), { running: ["T2"], ...(part ? { done: false } : {}) }));
      return t;
    } finally { c.real(); }
  };
  {
    const write = (body) => ({ type: "artifact", id: "a", kind: "markdown", title: "S", body });
    for (const part of [false, true]) {
      const old = late([[19, "T2", { type: "turn_started" }], [20, "T2", write("newest")]], [[8, "T1", write("older")]], 20, { part });
      check(old.artifacts.length === 1 && old.artifacts[0].body === "newest", `an older write that was missed doesn't replace a newer one${part ? ", nor while the rest of the log is to come" : ""}`, old.artifacts);
    }
    const two = late([[20, "T2", { type: "turn_started" }]], [[8, "T1", write("first")], [9, "T1", write("second")]], 20);
    check(two.artifacts[0]?.body === "second", "of two missed writes the later stays", two.artifacts);
    const inside = late([[20, "T1", { type: "turn_state", state: "running" }]], [[8, "T1", write("first")], [9, "T1", write("second")]], 20);
    check(inside.artifacts[0]?.body === "second", "also inside a turn that went on", inside.artifacts);
  }
  {
    const card = (state) => ({ type: "attention", id: "q", kind: "approval", state, title: "Allow WebFetch?", summary: "https://example.com", detail: "{}" });
    const state = (t) => turnOf(t, "T1").attention.q?.state;
    const missed = late([[20, "T1", { type: "turn_state", state: "running" }]], [[8, "T1", card("open")], [9, "T1", card("approved")]], 20);
    check(state(missed) === "approved", "a card asked and settled while missed is shown settled", state(missed));
    const settled = late([[20, "T1", card("approved")]], [[8, "T1", card("open")]], 20);
    check(state(settled) === "approved", "a card settled live, its asking missed, is shown settled", state(settled));
    const sent = [], both = late([[19, "T1", card("open")], [20, "T1", card("denied")]], [], 20, { sent });
    check(state(both) === "denied" && !sent.some((x) => x[0] === "chat.permission"), "a card settled live isn't asked again by the log, nor answered again", { state: state(both), sent });
  }
  {
    // (an ask that was taken and never answered: what waited since before the page is left to the person, as after a
    //  reset; what was queued on this page still goes)
    const c = clock();
    try {
      const { h } = setup({ queued: ["before"] }), sent = [], { s, t } = reload(h, resumable(RUN, sent));
      s.resume();
      s.submit("here", "queued");
      s.onAgent(...ev(t, 5, "T1", { type: "turn_finished", outcome: "completed" }));
      c.by(HELD_MS);
      const e = t.entries.find((e) => e.text === "before");
      check(messages(sent) === "here" && e.unsent === true && e.mode === "queued", "an ask never answered: a restored message isn't sent, and stays, marked; one queued here goes", { sent, e });
    } finally { c.real(); }
  }

  // the agent's log no longer reaches back: a message that waited since before this page may have gone already
  for (const [what, instance, events] of [["entries gone", RUN, (t) => [entry(t, 50, "T8", { type: "turn_started" }), entry(t, 51, "T8", { type: "turn_finished", outcome: "completed" })]], ["the agent started again", "bbbbbbbbbbbbbbbb", () => []]]) {
    const { h } = setup({ queued: ["after it"] });
    const sent = [], { h: h2, s, t } = reload(h, resumable(instance, sent));
    s.resume();
    s.onAgent(...replay(t, 51, events(t), { reset: true, instance }));
    const e = t.entries.find((e) => e.text === "after it"), view = () => t.entries.find((x) => x.id === e.id);
    check(messages(sent) === "" && view().unsent === true && view().mode === "queued" && !t.queue && h2.stored.threads[0].entries.some((x) => x.unsent), `the log doesn't reach back (${what}): a restored message isn't sent, and stays, marked`, view());
    s.sendUnsent(t, e.id);
    s.sendUnsent(t, e.id);
    check(messages(sent) === "after it" && !view().unsent && view().mode === "sent", `the person sends it: it goes, once (${what})`, sent);
  }
  {
    const { h, t: was } = setup({ queued: ["after it"] });
    const q = was.entries.at(-1).id, sent = [], { s, t } = reload(h, resumable(RUN, sent));
    s.resume();
    s.onAgent(...replay(t, 51, [said(t, 50, q, "after it")], { reset: true }));
    check(t.entries.at(-1).mode === "sent" && !t.entries.at(-1).unsent && messages(sent) === "", "what is left of the log has the message: it was sent, and nothing asks", t.entries.at(-1));
  }
  {
    // (the page closed before the agent had answered anything, and the agent started again meanwhile)
    const { h, host: hs } = host(), s0 = new ChatSession(hs);
    h.pairing = resumable();
    s0.submit("go", "sent");
    s0.submit("after it", "queued");
    const sent = [], { s, t } = reload(h, resumable("bbbbbbbbbbbbbbbb", sent));
    s.resume();
    check(sent[0][1].instance === RUN, "the log is asked for with the run the first message went to", sent);
    s.onAgent(...replay(t, 0, [], { reset: true, instance: "bbbbbbbbbbbbbbbb" }));
    check(messages(sent) === "" && t.entries.at(-1).unsent === true, "another run answers: the restored message is left to the person", sent);
  }
  {
    // (queued on this page, never closed: written for the run before, which no log speaks of any more)
    const { h, s, t } = setup({ queued: ["after it"] });
    s.endLive(true);
    const sent = [];
    h.pairing = resumable("bbbbbbbbbbbbbbbb", sent);
    s.resume();
    s.onAgent(...replay(t, 0, [], { reset: true, instance: "bbbbbbbbbbbbbbbb" }));
    const e = t.entries.at(-1);
    check(messages(sent) === "" && e.unsent === true && e.unsent_why === "run", "a message queued on this page for the agent's earlier run is left to the person", { sent, e });
    s.sendUnsent(t, e.id);
    check(messages(sent) === "after it" && !e.to && e.mode === "sent", "…whose Send gives it to the run there is now", { sent, e });
  }
  {
    // (the agent starts again behind the same connection, as a runner's can: its earlier run's messages are dropped)
    const c = clock();
    try {
      const { h, s, t, sent } = setup();
      s.onAgent(...ev(t, 7, "T9", { type: "turn_started" }));
      h.pairing.hello = { ...h.pairing.hello, log: { instance: "bbbbbbbbbbbbbbbb" } };
      s.onAgent(...ev(t, 2, "N1", { type: "turn_started" }));
      c.by(AGAIN_MS);
      const n = asks(sent);
      s.onAgent(...replay(t, 2, [entry(t, 2, "N1", { type: "turn_started" })], { reset: true, instance: "bbbbbbbbbbbbbbbb", running: ["N1"] }));
      check(!turnOf(t, "T9") && !!turnOf(t, "N1") && s.isRunning(t) && turnOf(t, "T1").outcome === "interrupted" && n === 2, "the agent started again on the same connection: nothing of its earlier run is applied, and the new log is asked for", { entries: t.entries.map((e) => e.turn_id), n });
    } finally { c.real(); }
  }
  // what the rules above say, where they meet: another run of the agent, a refused ask, a lost connection, a restored
  // queue
  const OTHER = "bbbbbbbbbbbbbbbb";
  const restart = (p, instance = OTHER) => { p.hello = { ...p.hello, log: { instance } }; };
  {
    // (the new run's log comes before anything live from it: what waited of the earlier run says nothing of the new one)
    const { h, s, t } = setup();
    s.onAgent(...ev(t, 9, "T1", delta("old")));
    restart(h.pairing);
    s.onAgent(...replay(t, 3, [said(t, 1, "n1", "again"), entry(t, 2, "N1", { type: "turn_started" }), entry(t, 3, "N1", { type: "message_revised", message: "m", revision: 1 })], { reset: true, instance: OTHER, running: ["N1"] }));
    s.onAgent(...ev(t, 4, "N1", { type: "text_delta", message: "m", revision: 1, text: "answer" }));
    s.onAgent(...ev(t, 5, "N1", { type: "turn_finished", outcome: "completed" }));
    check(turnOf(t, "N1")?.parts[0]?.text === "answer" && turnOf(t, "N1").outcome === "completed" && t.agent_seq === 5 && text(t) === "A", "the agent started again and its log came first: the earlier run's event is dropped, and the new answer shows and completes", t);
  }
  {
    // (the new run is asked for as soon as the page is told of it; an answer of the earlier run's that is still to come
    //  says nothing of the new one)
    const { h, s, t, sent } = setup({ queued: ["Q"] });
    restart(h.pairing);
    s.follow();
    s.follow();
    const n = asks(sent);
    s.onAgent(...replay(t, 5, [end(t, 5)]));
    check(n === 2 && s.isAway(t) && messages(sent) === "", "an answer of the agent's earlier run is ignored; the wait for the new run's goes on", { n, sent });
    s.onAgent(...replay(t, 0, [], { reset: true, instance: OTHER }));
    check(turnOf(t, "T1").outcome === "interrupted" && messages(sent) === "" && t.entries.at(-1).unsent_why === "run", "the new run's answer ends the turn, and what waited for the earlier run is left to the person", sent);
  }
  {
    // (the agent started again before its answer, and says nothing more)
    const c = clock();
    try {
      const { h, s, t, sent } = setup({ queued: ["Q"] });
      restart(h.pairing);
      c.by(65_000);
      const n = asks(sent);
      s.onAgent(...replay(t, 0, [], { reset: true, instance: OTHER }));
      check(n >= 2 && !s.isAway(t) && messages(sent) === "" && t.entries.at(-1).unsent_why === "run" && !t.queue, "the agent started again and nothing came from it: its new run is asked all the same, and the turn and the queue are resolved", { n, sent });
    } finally { c.real(); }
  }
  {
    // (a refused ask, live text applied without the log, the ask accepted: the same number again, before the log)
    for (const again of [false, true]) {
      const c = clock();
      try {
        const sent = [], p = busyAsks(sent), { h } = setup();
        let { h: h2, s, t } = reload(h, p);
        s.resume();
        s.onAgent(...ev(t, 5, "T1", delta("B")));
        s.onAgent(...ev(t, 6, "T1", { type: "artifact", id: "a", kind: "markdown", title: "S", body: "older" }));
        s.onAgent(...ev(t, 7, "T1", { type: "artifact", id: "a", kind: "markdown", title: "S", body: "newer" }));
        p.full = false;
        if (again) { ({ s, t } = reload(h2, resumable(RUN, sent))); s.resume(); }
        else c.by(AGAIN_MS);
        s.onAgent(...ev(t, 5, "T1", delta("B")));
        s.onAgent(...ev(t, 6, "T1", { type: "artifact", id: "a", kind: "markdown", title: "S", body: "older" }));
        s.onAgent(...replay(t, 7, [entry(t, 5, "T1", delta("B")), entry(t, 6, "T1", { type: "artifact", id: "a", kind: "markdown", title: "S", body: "older" }), entry(t, 7, "T1", { type: "artifact", id: "a", kind: "markdown", title: "S", body: "newer" })]));
        check(text(t) === "AB" && t.artifacts[0].body === "newer", `a number applied before the log could be asked for, live again${again ? " after a reload" : ""}: applied once`, { text: text(t), artifacts: t.artifacts });
        check(!again || (turnOf(t, "T1").outcome === "interrupted" && !s.isRunning(t)), `and it doesn't bring a turn back${again ? " after a reload" : ""}`, turnOf(t, "T1"));
      } finally { c.real(); }
    }
  }
  {
    // (the queue's next refused as the turn ends, then a new connection, whose log says another turn runs)
    for (const known of [true, false]) {
      const c = clock();
      try {
        const { h, s, t } = setup({ queued: ["Q", "R"] });
        h.pairing = answering([], (m) => (m === "chat.message" ? "full" : "ok"));
        s.resume();
        s.onAgent(...replay(t, 5, [end(t, 5)]));
        s.endLive(true);
        const sent = [];
        h.pairing = resumable(RUN, sent);
        s.resume();
        s.onAgent(...replay(t, 7, known ? [entry(t, 7, "T2", { type: "turn_started" })] : [], { running: ["T2"] }));
        c.by(10 * AGAIN_MS);
        const before = messages(sent), running = s.isRunning(t);
        s.onAgent(...ev(t, 8, "T2", { type: "turn_finished", outcome: "completed" }));
        c.by(10 * AGAIN_MS);
        check(before === "" && running && messages(sent) === "Q", `a refused message tried again doesn't go while the agent runs another turn, and one goes at its end${known ? "" : " (a turn the page never saw)"}`, { before, running, sent });
      } finally { c.real(); }
    }
  }
  {
    // (a restored message, its log in whole once: another page may still send it while this one isn't connected)
    const { h, t: was } = setup({ queued: ["Q"] }), q = was.entries.at(-1).id;
    const one = [], two = [], a = reload(h, resumable(RUN, one));
    a.s.resume();
    a.s.onAgent(...replay(a.t, 4, [], { running: ["T1"] }));
    a.s.endLive(true);
    const b = reload(a.h, resumable(RUN, two));
    b.s.resume();
    b.s.onAgent(...replay(b.t, 5, [end(b.t, 5)]));
    a.h.pairing = resumable(OTHER, one);
    a.s.resume();
    a.s.onAgent(...replay(a.t, 0, [], { reset: true, instance: OTHER }));
    const e = a.t.entries.find((x) => x.id === q);
    check(messages(two) === "Q" && messages(one) === "" && e.unsent === true, "a restored message another tab has sent isn't sent again after a reset, though this tab's log was in once", { one, two, e });
    a.s.sendUnsent(a.t, q);
    check(messages(one) === "Q", "and goes when the person sends it", one);
  }
  {
    // (a steer into an earlier turn, its receipt late: into the turn it names)
    for (const named of [true, false]) {
      const c = clock();
      try {
        const sent = [], p = busyAsks(sent), { h } = setup(), { s, t } = reload(h, p);
        s.resume();
        s.onAgent(...ev(t, 9, "T2", { type: "turn_started" }));
        p.full = false;
        c.by(AGAIN_MS);
        s.onAgent(...replay(t, 9, [{ seq: 5, method: "chat.message", params: { conversation: t.id, id: "g", author: "person", text: "guide", steer: true } }, { seq: 6, method: "chat.receipt", params: { conversation: t.id, id: "g", state: "delivered", ...(named ? { turn_id: "T1" } : {}) } }, end(t, 7), entry(t, 9, "T2", { type: "turn_started" })], { running: ["T2"] }));
        const has = (id) => turnOf(t, id).parts.some((x) => x.kind === "steer" && x.id === "g");
        check(has("T1") && !has("T2") && s.isRunning(t), `a steer's late receipt puts it in its own turn${named ? "" : " (a receipt that names none)"}`, t.entries);
      } finally { c.real(); }
    }
  }
  {
    // (a message the connection can never carry: not sent, whoever sends it, and kept so)
    const { h } = setup({ queued: ["big"] }), sent = [];
    let over = true;
    const { h: h2, s, t } = reload(h, answering(sent, (m) => (m === "chat.message" && over ? "over" : "ok")));
    s.resume();
    s.onAgent(...replay(t, 0, [], { reset: true }));
    const e = t.entries.find((x) => x.text === "big"), kept = () => h2.stored.threads[0].entries.find((x) => x.id === e.id);
    s.sendUnsent(t, e.id);
    check(messages(sent) === "" && h2.notSent.join() === "over" && e.unsent === true && e.mode === "queued" && kept().unsent === true && kept().mode === "queued" && !s.isRunning(t), "Send on a message over the limit: said, and it stays marked not sent, also in what is kept", { e, kept: kept() });
    over = false;
    s.sendUnsent(t, e.id);
    check(messages(sent) === "big" && !e.unsent && e.mode === "sent", "and its Send still works", { sent, e });
    for (const why of ["full", "over", "closed"]) {
      const { h, host: hs } = host(), s = new ChatSession(hs);
      h.pairing = answering([], () => why);
      s.submit("m", "sent");
      check(s.current().entries[0].unsent === true && h.stored.threads[0].entries[0].unsent === true, `a new message that can't go (${why}) is marked not sent, and kept so`, s.current().entries);
    }
  }
  {
    // (a replay in parts, the ask for the rest refused and then accepted: the time still runs from the first)
    const c = clock();
    try {
      let room = true;
      const { s, t } = setup({ why: (m) => (room || m !== "chat.resume" ? "ok" : "full") });
      c.by(5000);
      room = false;
      s.onAgent(...replay(t, 9, [entry(t, 5, "T1", delta("B"))], { done: false, running: ["T1"] }));
      room = true;
      c.by(1000);
      s.onAgent(...ev(t, 9, "T1", delta("C")));
      const before = text(t);
      c.by(HELD_MS - 6000);
      check(before === "AB" && text(t) === "ABC", "the ask for the rest refused once: what waits is still shown HELD_MS after the first ask", { before, after: text(t) });
    } finally { c.real(); }
  }
  {
    // (the first ask refused for longer than HELD_MS: nothing is kept back after that, and what was missed still goes in)
    const c = clock();
    try {
      const sent = [], p = busyAsks(sent), { h } = setup({ queued: ["Q"] }), { s, t } = reload(h, p);
      s.resume();
      c.by(HELD_MS - 500);
      p.full = false;
      c.by(500);
      s.onAgent(...ev(t, 9, "T2", { type: "turn_started" }));
      const shown = !!turnOf(t, "T2");
      s.onAgent(...replay(t, 9, [end(t, 5), entry(t, 9, "T2", { type: "turn_started" })], { running: ["T2"] }));
      check(shown && turnOf(t, "T1").outcome === "completed" && s.isRunning(t) && messages(sent) === "", "HELD_MS after the first ask, refused or not, nothing is kept back; the log still fills in", t.entries);
    } finally { c.real(); }
  }
  {
    // (the person sends before the log is in: it goes after what the log says runs, once)
    const { h } = setup(), sent = [], { s, t } = reload(h, resumable(RUN, sent));
    turnOf(t, "T1").outcome = "completed";
    delete turnOf(t, "T1").away;
    s.resume();
    s.submit("now", "sent");
    const before = messages(sent);
    s.onAgent(...replay(t, 5, [entry(t, 5, "T2", { type: "turn_started" })], { running: ["T2"] }));
    const during = messages(sent);
    s.onAgent(...ev(t, 6, "T2", { type: "turn_finished", outcome: "completed" }));
    check(before === "" && during === "" && messages(sent) === "now", "a message sent while the log is awaited waits for it, and for the turn it says runs", { before, during, sent });
  }
  {
    // (the connection lost between a log's two parts, and the agent started again: the turn that began in the first ends)
    const { h, s, t } = setup();
    s.onAgent(...replay(t, 9, [end(t, 5), entry(t, 6, "T2", { type: "turn_started" })], { done: false, running: ["T2"] }));
    s.endLive(true);
    check(turnOf(t, "T2").away === true, "a turn that began in part of a log is away once the connection is lost", turnOf(t, "T2"));
    h.pairing = resumable(OTHER);
    s.resume();
    s.onAgent(...replay(t, 0, [], { reset: true, instance: OTHER }));
    check(turnOf(t, "T2").outcome === "interrupted" && !s.isRunning(t), "and ends if the agent started again", turnOf(t, "T2"));
  }
  {
    // (the log comes after the page gave up on it: a message it has was sent)
    const c = clock();
    try {
      const { h, t: was } = setup({ queued: ["Q"] }), q = was.entries.at(-1).id, { s, t } = reload(h, resumable(RUN, []));
      s.resume();
      s.onAgent(...ev(t, 8, "T2", { type: "turn_started" }));
      c.by(HELD_MS);
      const e = t.entries.find((x) => x.id === q), was2 = e.unsent;
      s.onAgent(...replay(t, 8, [end(t, 5), said(t, 7, q, "Q"), entry(t, 8, "T2", { type: "turn_started" })], { running: ["T2"] }));
      check(was2 === true && !e.unsent && e.mode === "sent", "a log that comes too late still says that a message was sent", e);
    } finally { c.real(); }
  }
  // found by the model (test-session-model.mjs), each here by itself
  {
    // (kept as the turn begins, the page loaded again at once: it is the agent's turn, which its log goes on with)
    const { h, host: hs } = host(), s0 = new ChatSession(hs);
    h.pairing = resumable();
    s0.submit("go", "sent");
    s0.onAgent(...ev(s0.current(), 2, "T1", { type: "turn_started" }));
    const { t } = reload(h, resumable());
    check(turnOf(t, "T1").away === true && !turnOf(t, "T1").outcome, "a turn kept just as it began is away after a reload, not ended", turnOf(t, "T1"));
  }
  {
    // (the start of a message missed, as a new turn's or a new revision's: its text shows from where it came)
    const { s, t } = setup({ why: (m) => (m === "chat.resume" ? "full" : "ok") });
    s.onAgent(...ev(t, 9, "T2", { type: "text_delta", message: "m2", revision: 1, text: "mid" }));
    s.onAgent(...ev(t, 10, "T2", { type: "text_delta", message: "m2", revision: 2, text: "new" }));
    s.onAgent(...ev(t, 11, "T2", { type: "text_delta", message: "m2", revision: 1, text: "old" }));
    check(turnOf(t, "T2")?.parts.map((x) => x.text).join() === "new", "live text of a message whose start was missed is shown, its newest revision's", turnOf(t, "T2"));
  }
  {
    // (a card that names another agent than its own is refused and never shown; its turn runs all the same)
    const { h, s, t, sent } = setup({ queued: ["Q"], why: (m) => (m === "chat.resume" ? "full" : "ok") });
    s.onAgent(...ev(t, 5, "T1", { type: "attention", id: "q", kind: "approval", state: "open", title: "Allow?", summary: "x", detail: "{}", child: "another", conversation: t.id, request_id: "q", action: { tool: "WebFetch", input: {} } }));
    check(s.isRunning(t) && !s.isAway(t) && messages(sent) === "" && !h.notSent.length, "a live event the page doesn't show still says its turn runs", { sent, t });
  }
  for (const seen of [true, false]) {
    // (part of the log says what runs, and the rest never comes)
    const c = clock();
    try {
      const { h } = setup(), sent = [], { s, t } = reload(h, resumable(RUN, sent));
      s.resume();
      s.submit("now", "queued");
      s.onAgent(...replay(t, 9, seen ? [end(t, 5), entry(t, 6, "T2", { type: "turn_started" })] : [end(t, 5)], { done: false, running: ["T2"] }));
      c.by(HELD_MS);
      const at30 = messages(sent), running = s.isRunning(t);
      s.onAgent(...ev(t, 9, "T2", { type: "turn_finished", outcome: "completed" }));
      check(at30 === "" && running && messages(sent) === "now", `the rest of a log never comes: the turn its first part said runs still holds the queue${seen ? "" : " (one the page hasn't seen)"}`, { at30, running, sent });
    } finally { c.real(); }
  }
  {
    // (the log's first part after the page gave up on it: what comes live isn't kept back again)
    const c = clock();
    try {
      const { s, t } = setup();
      c.by(HELD_MS);
      s.onAgent(...replay(t, 9, [entry(t, 5, "T1", delta("B"))], { done: false, running: ["T1"] }));
      s.onAgent(...ev(t, 9, "T1", delta("C")));
      check(text(t) === "ABC", "a log that comes in parts after its time doesn't start the time again", text(t));
    } finally { c.real(); }
  }
  {
    // (sent without the log, while the agent was in a turn the page didn't know: that turn's end isn't this message's)
    for (const late of [false, true]) {
      const c = clock();
      try {
        const { h } = setup(), { s: s0, t: t0 } = reload(h, resumable());
        s0.resume();
        s0.onAgent(...replay(t0, 5, [end(t0, 5)]));
        const sent = [], { s, t } = reload({ stored: JSON.parse(JSON.stringify(s0.state)) }, resumable(RUN, sent));
        s.resume();
        c.by(HELD_MS);
        s.submit("one", "sent");
        s.submit("two", "queued");
        const one = t.entries.find((e) => e.text === "one").id;
        if (late) s.onAgent(...replay(t, 9, [entry(t, 7, "T2", { type: "turn_started" }), end(t, 9, "T2")]));
        else s.onAgent(...ev(t, 9, "T2", { type: "turn_finished", outcome: "completed" }));
        const before = messages(sent);
        s.onAgent(...ev(t, 11, "T3", { type: "turn_started" }));
        s.onAgent(...ev(t, 12, "T3", { type: "turn_finished", outcome: "completed" }));
        check(before === "one" && messages(sent) === "one,two" && !!one, `after a message sent without the log, an earlier turn's end${late ? ", in a late log," : ""} doesn't send the next`, { before, sent });
      } finally { c.real(); }
    }
  }
  {
    // (a turn the page had as running, its end missed while the log was given up on, a later one here since)
    const c = clock();
    try {
      const { h, s, t } = setup();
      s.onAgent(...ev(t, 5, "T1", delta("B")));
      c.by(HELD_MS);
      s.onAgent(...ev(t, 9, "T2", { type: "turn_started" }));
      s.onAgent(...ev(t, 10, "T2", { type: "turn_finished", outcome: "completed" }));
      s.endLive(true);
      h.pairing = resumable();
      s.resume();
      s.onAgent(...replay(t, 10, []));
      check(turnOf(t, "T1").outcome === "interrupted" && turnOf(t, "T2").outcome === "completed", "a turn whose end was missed doesn't stay open behind a later one", t.entries);
    } finally { c.real(); }
  }
  {
    // (sent to stop the turn: queued till it has stopped, and still if the connection is lost before that)
    const { h, host: hs } = host(), s = new ChatSession(hs);
    h.pairing = resumable();
    s.submit("go", "sent");
    s.onAgent(...ev(s.current(), 2, "T1", { type: "turn_started" }));
    s.submit("stop and do this", "sent");
    const e = s.current().entries.at(-1), was = e.mode;
    s.endLive(true);
    check(was === "queued" && e.mode === "queued" && h.stored.threads[0].entries.at(-1).mode === "queued", "a message that waited for a turn to stop is shown as waiting once the connection is lost", e);
  }
  {
    // (a new run that never answers: the earlier run's turn can't go on all the same)
    const c = clock();
    try {
      const { h, s, t, sent } = setup({ queued: ["Q"] });
      restart(h.pairing);
      s.follow();
      c.by(HELD_MS);
      check(turnOf(t, "T1").outcome === "interrupted" && messages(sent) === "" && t.entries.at(-1).unsent_why === "run", "the agent started again and its new run never answers: the old turn ends, and what waited for the earlier run is left to the person", { t, sent });
    } finally { c.real(); }
  }
  {
    // (the person's own Send, waiting for a turn: a later reset doesn't ask again)
    const { h } = setup({ queued: ["Q"] }), first = reload(h, resumable());
    first.s.resume();
    first.s.onAgent(...replay(first.t, 9, [entry(first.t, 9, "T2", { type: "turn_started" })], { reset: true, running: ["T2"] }));
    const e = first.t.entries.find((x) => x.text === "Q"), asked = e.unsent, sent = [];
    first.s.sendUnsent(first.t, e.id);
    first.s.endLive(true);
    first.h.pairing = resumable(OTHER, sent);
    first.s.resume();
    first.s.onAgent(...replay(first.t, 0, [], { reset: true, instance: OTHER }));
    check(asked === true && messages(sent) === "Q", "a message the person chose to send goes, though the agent started again before it could", { e, sent });
  }
  {
    // (live messages out of order, both kept back)
    const { s, t } = setup();
    s.onAgent(...ev(t, 7, "T1", delta("C")));
    s.onAgent(...ev(t, 6, "T1", delta("B")));
    s.onAgent(...ev(t, 7, "T1", delta("C")));
    s.onAgent(...replay(t, 4, [], { running: ["T1"] }));
    check(text(t) === "ABC", "live messages kept back go in by number, each once", text(t));
  }
  {
    // (a receipt for a turn the page has no trace of, from a log cut short; and one already here, in a log's first part)
    const { s, t } = setup();
    s.onAgent(...replay(t, 9, [{ seq: 7, method: "chat.message", params: { conversation: t.id, id: "g", author: "person", text: "guide", steer: true } }, { seq: 8, method: "chat.receipt", params: { conversation: t.id, id: "g", state: "delivered", turn_id: "T5" } }], { reset: true, running: ["T5"] }));
    check(!turnOf(t, "T1").parts.some((x) => x.kind === "steer") && t.entries.some((e) => e.id === "g" && e.receipt === "delivered"), "a steer into a turn the page hasn't isn't shown inside another", t.entries);
    const c = clock();
    try {
      const sent = [], p = { ...busyAsks(sent), hello: { ...resumable().hello, features: ["chat.resume", "chat.steer"] } }, { h } = setup(), { s, t } = reload(h, p);
      s.resume();
      s.onAgent(...ev(t, 5, "T1", { type: "turn_state", state: "running" }));
      s.submit("left", "steer");
      const u = t.entries.at(-1), receipt = (seq, state) => ({ conversation: t.id, id: u.id, state, seq, turn_id: "T1" });
      s.onAgent("chat.receipt", receipt(7, "steering"));
      s.onAgent("chat.receipt", receipt(8, "queued"));
      p.full = false;
      c.by(AGAIN_MS);
      s.onAgent(...replay(t, 8, [{ seq: 7, method: "chat.receipt", params: receipt(7, "steering") }], { done: false, running: ["T1"] }));
      check(u.mode === "steer" && u.receipt === "queued", "an older receipt in a late log doesn't replace a newer one", u);
    } finally { c.real(); }
  }
}

// a chat whose agent now runs in this page (an open model, chosen while a paired agent's turn ran): its next message
// is that agent's, never a steer to the paired one, and runs here once the paired turn has ended
{
  const { h, host: hs } = host();
  let inPage = false;
  hs.inPage = () => inPage;
  hs.localAgent = () => (inPage ? "Model · OpenRouter in browser" : null);
  const p = pairing();
  p.hello.features = ["chat.steer"];
  h.pairing = p;
  const s = new ChatSession(hs);
  const t = s.current();
  s.submit("to the paired agent", "sent");
  s.onAgent("turn.event", { conversation: t.id, turn_id: "P1", event: { type: "turn_started" } });
  inPage = true;
  s.interrupt(t);
  check(s.submit("to the open model", "steer") === true, "in-page agent chosen mid paired turn: the message is taken");
  check(!p.sent.some(([m, q]) => m === "chat.message" && q.text === "to the open model"), "…and never sent to the paired agent, as a steer or otherwise", p.sent);
  s.onAgent("turn.event", { conversation: t.id, turn_id: "P1", event: { type: "turn_finished", outcome: "interrupted" } });
  await tick();
  check(h.demos.length === 1 && h.demos[0].prompt === "to the open model", "…it runs in the page once the paired turn has ended", h.demos.map((d) => d.prompt));
}

// a chat away (its paired agent's turn, the pairing gone) switched to an agent in this page: its message is answered
// here (the away turn ends interrupted: no one is left to say how it went), never left queued behind it
{
  const { h, host: hs } = host();
  let inPage = false;
  hs.inPage = () => inPage;
  hs.localAgent = () => (inPage ? "Model · OpenRouter in browser" : null);
  const s = new ChatSession(hs);
  h.pairing = resumable();
  const t = s.current();
  s.submit("long job", "sent");
  s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
  s.endLive(true);
  h.pairing = null;
  check(s.isAway(t), "the paired turn is away");
  inPage = true;
  check(s.submit("to the open model", "sent") === true, "switched to an in-page agent: the message is taken");
  await tick();
  check(h.demos.length === 1 && h.demos[0].prompt === "to the open model" && !s.isAway(t) && !(s.queues.get(t.id)?.length) && turnOf(t, "T1").outcome === "interrupted", "…answered in the page, the away turn ended, nothing left queued", { demos: h.demos.length, away: s.isAway(t), queued: s.queues.get(t.id)?.length });
}

// the page reloaded while an in-page agent's turn ran, in a chat a resumable paired agent was once in: that turn ends
// interrupted (it can't go on, and no log will say), so the chat's next message is answered
{
  const { h, host: hs } = host();
  hs.inPage = (t) => t.id === "om";
  hs.localAgent = (id) => (id === "om" ? "Model · OpenRouter in browser" : null);
  h.kept = { threads: [{ id: "om", title: "OM", entries: [{ kind: "turn", turn_id: "L1", state: "running", parts: [], tools: {}, attention: {}, started: 1, agent: "Model · OpenRouter in browser" }], artifacts: [], applied_seq: 1, agent_seq: 7, agent_instance: "aaaaaaaaaaaaaaaa", agent: true }], current: "om" };
  const s = new ChatSession(hs);
  s.endInterrupted();
  const turn = s.state.threads[0].entries[0];
  check(turn.outcome === "interrupted" && !turn.away, "reload: the in-page agent's turn ends interrupted, not away", turn);
  check(s.submit("again", "sent") === true, "…the next message is taken");
  await tick();
  check(h.demos.length === 1 && h.demos[0].prompt === "again", "…and answered in the page", h.demos.map((d) => d.prompt));
}

// a message steered into the page's own turn before that turn says it has begun (its agent's code still loading): the turn
// has it, in its place, as it begins
{
  const { h, host: hs } = host(), took = [];
  hs.inPage = () => true;
  hs.localAgent = () => "Model in browser";
  const demo = h.demo;
  h.demo = (...a) => Object.assign(demo(...a), { steer: (text) => (took.push(text), true) });
  const s = new ChatSession(hs), t = s.current();
  s.submit("FIRST", "sent");
  await tick();
  const early = t.entries.some((e) => e.kind === "turn");
  s.submit("SECOND", "steer");
  h.demos[0].emit({ type: "turn_started" });
  const turn = t.entries.find((e) => e.kind === "turn"), second = t.entries.find((e) => e.kind === "user" && e.text === "SECOND");
  check(!early && took.join() === "SECOND" && second.receipt === "delivered" && JSON.stringify(turn.parts) === JSON.stringify([{ kind: "steer", id: second.id }]), "a steer taken before its turn has begun is in that turn as it begins", { early, took, second, parts: turn.parts });
}

// a chat whose agent runs in this page, while a paired agent's log for it is awaited or comes late: its messages wait
// for no log, and the log never ends or stands in for the page's own turn
{
  const { h, host: hs } = host();
  let inPage = false;
  hs.inPage = () => inPage;
  hs.localAgent = () => (inPage ? "Model in browser" : null);
  const s = new ChatSession(hs), sent = [];
  h.pairing = resumable();
  const t = s.current();
  s.submit("long job", "sent");
  s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
  s.endLive(true);
  h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
  s.resume();
  inPage = true;
  s.submit("to the page's", "sent");
  await tick();
  check(h.demos.length === 1 && h.demos[0].prompt === "to the page's" && !sent.some(([m]) => m === "chat.message"), "an in-page agent's chat doesn't wait for the paired agent's log", { demos: h.demos.length, sent });
  h.demos[0].emit({ type: "turn_started" });
  const mine = t.entries.at(-1).turn_id, entry = (seq, turn_id, event) => ({ seq, method: "turn.event", params: { conversation: t.id, turn_id, event } });
  s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 5, done: true, running: [], events: [entry(3, "T1", { type: "turn_finished", outcome: "completed" }), entry(4, "T2", { type: "turn_started" }), entry(5, "T2", { type: "turn_finished", outcome: "completed" })] });
  check(!turnOf(t, mine).outcome && s.isRunning(t) && !!turnOf(t, "T2"), "the late log leaves the page's own turn running", t.entries.map((e) => [e.turn_id, e.outcome]));
  s.submit("next", "queued");
  h.demos[0].finish();
  await tick();
  check(h.demos.length === 2 && h.demos[1].prompt === "next" && !sent.some(([m]) => m === "chat.message"), "and its queue goes on in the page when that turn ends", h.demos.map((d) => d.prompt));
  h.demos[1].emit({ type: "turn_started" });
  s.onAgent("chat.replay", { conversation: t.id, instance: "bbbbbbbbbbbbbbbb", last: 0, done: true, running: [], events: [] });
  h.pairing.hello = { ...h.pairing.hello, log: { instance: "bbbbbbbbbbbbbbbb" } };
  s.follow();
  s.onAgent("chat.replay", { conversation: t.id, instance: "bbbbbbbbbbbbbbbb", last: 0, reset: true, done: true, events: [] });
  check(!t.entries.at(-1).outcome && s.isRunning(t), "nor does the paired agent starting again end it", t.entries.at(-1));
  h.demos[1].finish();
  await tick();
  check(!s.isRunning(t), "and once it ends, nothing is running", s.isRunning(t));
}

// (the same with no turn of the paired agent's: a message goes at once though its log is awaited; and Send on one that
// wasn't sent needs no connection)
{
  const { h, host: hs } = host();
  hs.inPage = () => true;
  hs.localAgent = () => "Model in browser";
  h.kept = { threads: [{ id: "c", title: "C", entries: [{ kind: "user", id: "u1", text: "kept back", mode: "queued", unsent: true, time: 1 }], artifacts: [], applied_seq: 0, agent: true, agent_seq: 7, agent_instance: "aaaaaaaaaaaaaaaa" }], current: "c" };
  const s = new ChatSession(hs);
  s.sendUnsent(s.current(), "u1");
  await tick();
  check(h.demos.length === 1 && h.demos[0].prompt === "kept back", "an in-page agent's chat, not connected: Send on a message not sent runs it in the page", h.demos.length);
  h.demos[0].finish();
  await tick();
  h.pairing = resumable();
  s.resume();
  s.submit("now", "sent");
  check(h.demos.length === 2 && h.demos[1].prompt === "now", "connected, the paired agent's log awaited: a message runs in the page at once", h.demos.map((d) => d.prompt));
}

// a chat that changes between the paired agent and one that runs in this page: each has its own turn, and an end, a
// log or a refusal of the one's says nothing of the other's
{
  const inPageHost = () => {
    const x = host();
    x.inPage = false;
    x.host.inPage = () => x.inPage;
    x.host.localAgent = () => (x.inPage ? "Model in browser" : null);
    return x;
  };
  const texts = (sent) => sent.filter(([m]) => m === "chat.message").map(([, q]) => q.text);
  const start = { type: "turn_started" }, end = { type: "turn_finished", outcome: "completed" };
  const entry = (t, seq, turn_id, event) => ({ seq, method: "turn.event", params: { conversation: t.id, turn_id, event } });
  const replay = (t, last, events, more = {}) => ["chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last, done: true, running: [], events, ...more }];
  const begun = (x, i) => x.h.demos[i]?.emit(start);

  // the paired agent's turn ends while the page runs one of its own
  {
    const x = inPageHost(), s = new ChatSession(x.host), t = s.current(), sent = [];
    x.h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
    x.h.pairing.hello.features.push("chat.steer");
    s.submit("job", "sent");
    s.onAgent(...ev(t, 1, "T1", start));
    s.submit("and this", "steer");
    s.onAgent("chat.receipt", { conversation: t.id, id: t.entries.at(-1).id, state: "queued", seq: 2 });
    x.inPage = true;
    s.submit("P1", "queued");
    s.onAgent(...ev(t, 3, "T1", end));
    begun(x, 0);
    check(x.h.demos.length === 1 && x.h.demos[0].prompt === "P1", "the paired turn ended: the page's own begins", x.h.demos.length);
    s.onAgent(...ev(t, 4, "T2", start));
    s.submit("P2", "queued");
    x.h.demos[0].finish();
    await tick();
    begun(x, 1);
    s.onAgent(...ev(t, 6, "T2", end));
    begun(x, 1);
    check(x.h.demos.length === 2 && x.h.demos[1].prompt === "P2", "both ended: the next message goes", x.h.demos.map((d) => d.prompt));
    x.h.demos[1].finish();
    await tick();
    check(!s.isRunning(t), "a paired turn ended beside the page's own, then that: nothing is running");
    check(s.submit("P3", "sent") && x.h.demos.length === 3, "and the next message goes at once", x.h.demos.length);
    begun(x, 2);
    s.onAgent(...ev(t, 7, "T3", start));
    s.onAgent(...ev(t, 8, "T3", end));
    check(s.isRunning(t) && !t.entries.findLast((e) => e.kind === "turn" && e.turn_id.startsWith("turn-")).outcome, "a paired turn ends beside the page's own: that goes on");
    x.h.demos[2].finish();
    await tick();
    check(!s.isRunning(t), "and then nothing is running");
  }

  // the page's own turn ends while the paired agent's runs: the queue waits for both, and Stop is for both
  {
    const x = inPageHost(), s = new ChatSession(x.host), t = s.current(), sent = [];
    x.h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
    x.inPage = true;
    s.submit("P1", "sent");
    begun(x, 0);
    s.onAgent(...ev(t, 1, "T1", start));
    s.submit("P2", "queued");
    s.interrupt(t);
    check(x.h.demos[0].interrupted === 1 && sent.some(([m]) => m === "chat.interrupt"), "Stop with two turns running stops both", sent);
    x.h.demos[0].finish();
    await tick();
    check(s.isRunning(t) && x.h.demos.length === 1, "the page's own ended, the paired agent's not: the queue waits", x.h.demos.length);
    s.onAgent(...ev(t, 2, "T1", end));
    check(x.h.demos.length === 2 && x.h.demos[1].prompt === "P2", "and goes when that ends too", x.h.demos.length);
  }

  // a message waiting since before the page, a turn of the page's own, then the paired agent's log awaited: nothing is
  // sent till it is in, and what it says was taken isn't sent again
  for (const had of [true, false]) {
    const x = inPageHost(), sent = [];
    x.h.kept = { threads: [{ id: "c", title: "C", entries: [{ kind: "user", id: "Q", text: "Q", mode: "queued", time: 1, to: { agent: "Claude", run: "aaaaaaaaaaaaaaaa" } }], artifacts: [], applied_seq: 0, agent: true, agent_seq: 4, agent_instance: "aaaaaaaaaaaaaaaa", queue: ["Q"] }], current: "c" };
    const s = new ChatSession(x.host), t = s.current();
    s.endInterrupted();
    x.inPage = true;
    x.host.demo && s.startLocal(t, { kind: "user", id: "own", text: "own", mode: "sent", time: 1 }); // (a turn of the page's own, Q waiting behind it)
    begun(x, 0);
    x.h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
    s.resume();
    x.inPage = false;
    s.interrupt(t);
    x.h.demos[0].finish();
    await tick();
    check(!texts(sent).length, "the page's own turn ended, the paired agent's log awaited: the message waits for it", sent);
    s.onAgent(...replay(t, had ? 7 : 4, had ? [{ seq: 5, method: "chat.message", params: { conversation: "c", id: "Q", author: "person", text: "Q" } }, entry(t, 6, "T1", start), entry(t, 7, "T1", end)] : []));
    check(texts(sent).length === (had ? 0 : 1) && !t.queue?.length && !t.entries.find((e) => e.id === "Q").unsent, had ? "the log had it: never sent again" : "the log hadn't it: sent once", { sent, queue: t.queue });
    check(s.isRunning(t) === !had, "and the chat runs only what was sent", s.isRunning(t));
  }

  // a message of this page's own queued behind the page's turn, the log then refused: it goes on
  {
    const x = inPageHost(), sent = [], s = new ChatSession(x.host), t = s.current();
    x.h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
    s.submit("job", "sent");
    s.onAgent(...ev(t, 1, "T1", start));
    s.onAgent(...ev(t, 2, "T1", end));
    s.endLive(true);
    x.inPage = true;
    s.submit("P1", "sent");
    begun(x, 0);
    s.submit("P2", "queued");
    x.h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
    s.resume();
    x.inPage = false;
    s.agentChanged(t);
    x.h.demos[0].finish();
    await tick();
    check(texts(sent).join() === "job", "queued behind the page's own turn, then the log awaited: it waits", sent);
    s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: "x" });
    check(texts(sent).join() === "job,P2" && s.isRunning(t), "the log can't be had: it goes all the same, as it was never this agent's", sent);
  }

  // the connection lost while the page runs its own turn beside the paired agent's: that one is away, not for ever running
  {
    const x = inPageHost(), s = new ChatSession(x.host), t = s.current();
    x.h.pairing = resumable();
    s.submit("job", "sent");
    s.onAgent(...ev(t, 1, "T1", start));
    s.onAgent(...ev(t, 2, "T1", end));
    x.inPage = true;
    s.submit("P1", "sent");
    begun(x, 0);
    s.onAgent(...ev(t, 3, "T2", start));
    s.submit("P2", "queued");
    x.h.pairing = null;
    s.endLive(true);
    check(turnOf(t, "T2").away === true && !t.entries.find((e) => e.kind === "turn" && e.here)?.away, "the pairing lost: the paired agent's turn is away, the page's own isn't", t.entries);
    x.h.demos[0].finish();
    await tick();
    check(x.h.demos.length === 2 && x.h.demos[1].prompt === "P2" && turnOf(t, "T2").outcome === "interrupted", "and the queue goes on in the page", { demos: x.h.demos.length, T2: turnOf(t, "T2") });
  }
  // (a message waiting for the paired agent's turn, in a chat already changed to one in the page: it goes when that turn is lost)
  {
    const x = inPageHost(), s = new ChatSession(x.host), t = s.current();
    x.h.pairing = resumable();
    s.submit("job", "sent");
    s.onAgent(...ev(t, 1, "T1", start));
    x.inPage = true;
    s.submit("P1", "queued");
    x.h.pairing = null;
    s.endLive(true);
    check(x.h.demos.length === 1 && !s.queues.get(t.id)?.length, "waiting for a paired turn whose connection is lost: it runs in the page", x.h.demos.length);
  }

  // a chat changed back to the paired agent, its page's turn still ending: a steer isn't that turn's
  {
    const x = inPageHost(), s = new ChatSession(x.host), t = s.current(), steered = [];
    const demo = x.h.demo;
    x.h.demo = (p, e) => Object.assign(demo(p, e), { steer: (text) => (steered.push(text), true) });
    x.h.pairing = resumable();
    x.inPage = true;
    s.submit("P1", "sent");
    begun(x, 0);
    check(s.canSteer(t), "the page's own turn takes a steer");
    s.submit("mine", "steer");
    check(t.entries.find((e) => e.kind === "turn").parts.some((p) => p.kind === "steer") && steered.join() === "mine", "…and shows it");
    x.inPage = false;
    s.submit("for the paired agent", "steer");
    check(!s.canSteer(t) && steered.join() === "mine" && t.entries.at(-1).mode === "queued", "changed to the paired agent: a message is never steered into the turn it left", steered);
    x.h.demos[0].finish();
    await tick();
    check(texts(x.h.pairing.sent).join() === "for the paired agent" && !t.entries.find((e) => e.text === "for the paired agent").agent, "…it goes to the paired agent once that ended", x.h.pairing.sent);
  }

  // a word to the page's own running turn, whose agent is given it a moment later: delivered once it is, and not sent else
  {
    const x = inPageHost(), s = new ChatSession(x.host), t = s.current(), told = [], demo = x.h.demo;
    x.h.demo = (p, e) => Object.assign(demo(p, e), { steer: (text) => new Promise((r, no) => told.push({ text, r, no })) });
    x.inPage = true;
    s.submit("P1", "sent");
    begun(x, 0);
    const of = (text) => t.entries.find((e) => e.text === text), own = t.entries.find((e) => e.kind === "turn"), into = () => own.parts.filter((p) => p.kind === "steer").length;
    s.submit("one", "steer"); s.submit("two", "steer"); s.submit("three", "steer");
    await tick();
    check(told.length === 3 && ["one", "two", "three"].every((w) => of(w).steers && !of(w).receipt && of(w).mode === "queued" && !of(w).unsent) && !t.queue?.length && !into(), "on its way to the turn: nothing says that it was delivered, and it doesn't wait for the next", t.entries);
    // (what another page of this browser finds then: nobody knows whether it went)
    const y = inPageHost();
    y.inPage = true;
    y.h.kept = JSON.parse(JSON.stringify(s.state));
    const s2 = new ChatSession(y.host);
    s2.endInterrupted(); s2.strays(s2.current());
    const left = s2.current().entries.filter((e) => e.kind === "user" && e.text !== "P1");
    check(left.length === 3 && left.every((e) => e.unsent && !e.unsent_why && !e.steers && e.receipt !== "delivered") && !y.h.demos.length, "the page loaded again meanwhile: not delivered, and left to the person", left);
    told[0].r(true); told[1].r(false); told[2].no(new Error("gone"));
    await tick();
    check(of("one").receipt === "delivered" && of("one").mode === "steer" && !of("one").steers && into() === 1, "its agent has it: delivered, in the turn", of("one"));
    check(["two", "three"].every((w) => of(w).unsent && of(w).unsent_why === "turn" && !of(w).receipt && !of(w).steers) && into() === 1, "its agent wasn't given it: not sent, and it says why", [of("two"), of("three")]);
    x.h.demos[0].finish();
    await tick();
    check(x.h.demos.length === 1, "...nor does it go by itself as the turn ends", x.h.demos.map((d) => d.prompt));
    s.sendUnsent(t, of("two").id);
    check(x.h.demos.length === 2 && x.h.demos[1].prompt === "two" && !of("two").unsent_why, "...Send: it goes", x.h.demos.length);
  }

  // a paired agent's receipt that names no turn, and its card, beside a turn of the page's own
  {
    const x = inPageHost(), s = new ChatSession(x.host), t = s.current(), answers = [];
    x.h.pairing = resumable();
    x.h.pairing.hello.features.push("chat.steer");
    s.submit("job", "sent");
    s.onAgent(...ev(t, 1, "T1", start));
    s.submit("into it", "steer");
    const u = t.entries.at(-1);
    x.inPage = true;
    s.startLocal(t, { kind: "user", id: "own", text: "own", mode: "sent", time: 1 });
    begun(x, 0);
    const own = t.entries.at(-1);
    s.onAgent("chat.receipt", { conversation: t.id, id: u.id, state: "delivered", seq: 2 });
    check(turnOf(t, "T1").parts.some((p) => p.kind === "steer") && !own.parts.length, "a receipt with no turn's name is the paired agent's turn's", t.entries);
    s.emit(t, "T1", { type: "attention", id: "q", kind: "approval", state: "open", title: "Allow?", summary: "", detail: "{}" });
    s.cards.answer = (...a) => (answers.push(a), true);
    s.answer(t, "q", true, "T1", "i");
    check(answers.length === 1 && !x.h.demos[0].answers.length, "an answer goes to the agent whose card it is", { answers, own: x.h.demos[0].answers });
    s.onAgent(...ev(t, 3, own.turn_id, end));
    check(!own.outcome, "the paired agent can't end the page's own turn", own);
  }

  // a page opened again: its own turn ended with it, the paired agent's beside it is away; and in a chat whose agent
  // runs in the page no log says whether a waiting message has gone, so it is left to the person
  {
    const x = inPageHost();
    const turn = (turn_id, more) => ({ kind: "turn", turn_id, state: "running", parts: [], tools: {}, attention: {}, started: 1, agent: "A", ...more });
    const kept = () => ({ threads: [{ id: "c", title: "C", entries: [turn("T1"), turn("L1", { here: true }), { kind: "user", id: "Q", text: "Q", mode: "queued", time: 1 }], artifacts: [], applied_seq: 2, agent: true, agent_seq: 4, agent_instance: "aaaaaaaaaaaaaaaa", queue: ["Q"] }], current: "c" });
    x.h.kept = kept();
    let s = new ChatSession(x.host), t = s.current();
    s.endInterrupted();
    check(turnOf(t, "L1").outcome === "interrupted" && turnOf(t, "T1").away === true && s.isAway(t), "opened again: the page's own turn ended, the paired agent's is away", t.entries);
    x.inPage = true;
    x.h.kept = kept();
    s = new ChatSession(x.host); t = s.current();
    s.endInterrupted();
    check(!x.h.demos.length && t.entries.at(-1).unsent === true && !t.queue, "opened again in a chat with an agent in the page: a waiting message is the person's to send", t.entries.at(-1));
    s.sendUnsent(t, "Q");
    check(x.h.demos.length === 1 && x.h.demos[0].prompt === "Q", "…and goes when they do", x.h.demos.length);
  }

  // a paired turn that was away, ended here as the page's agent took the chat, still runs at its agent: back with that
  // one, a message waits for its end; the page's own never does
  for (const reloaded of [false, true]) {
    const x = inPageHost(), sent = [];
    let s = new ChatSession(x.host), t = s.current();
    x.h.pairing = resumable();
    s.submit("job", "sent");
    s.onAgent(...ev(t, 1, "T1", start));
    s.endLive(true);
    x.h.pairing = null;
    x.inPage = true;
    s.submit("P1", "sent");
    begun(x, 0);
    x.h.demos[0].finish();
    await tick();
    if (reloaded) { x.h.kept = JSON.parse(JSON.stringify(s.state)); s = new ChatSession(x.host); t = s.current(); s.endInterrupted(); }
    x.h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
    s.resume();
    s.onAgent(...replay(t, 1, [], { running: ["T1"] }));
    check(!s.isRunning(t) && turnOf(t, "T1").outcome === "interrupted", "answered in the page: a turn it left isn't its own", t.entries);
    x.inPage = false;
    check(s.isRunning(t), "back with the paired agent: it still runs that turn");
    s.submit("next", "queued");
    s.interrupt(t);
    check(!texts(sent).length && sent.at(-1)[0] === "chat.interrupt", "…so a message waits, and Stop is for it", sent);
    s.onAgent(...ev(t, 2, "T1", end));
    check(texts(sent).join() === "next" && turnOf(t, "T1").outcome === "interrupted", "…till it ends", sent);
  }

  // the paired agent started again: a chat answered in the page doesn't wait for its log to hear that the last run's turn
  // is over
  {
    const x = inPageHost(), s = new ChatSession(x.host), t = s.current();
    x.h.pairing = resumable();
    s.submit("job", "sent");
    s.onAgent(...ev(t, 1, "T1", start));
    x.inPage = true;
    s.submit("P1", "queued");
    x.h.pairing.hello = { ...x.h.pairing.hello, log: { instance: "bbbbbbbbbbbbbbbb" } };
    s.follow();
    check(x.h.demos.length === 1 && turnOf(t, "T1").outcome === "interrupted", "another run of the paired agent: the page's queue goes on at once", x.h.demos.length);
  }

  // a chat only the page's agent was in, changed to the paired one while not connected, a message chosen to go: it goes
  // once connected (there is no log to ask for)
  {
    const x = inPageHost(), s = new ChatSession(x.host), t = s.current();
    x.h.mayDemo = () => x.inPage;
    x.h.kept = null;
    t.entries.push({ kind: "user", id: "u", text: "kept back", mode: "queued", unsent: true, time: 1 });
    check(s.sendUnsent(t, "u") === false && t.entries[0].unsent === true && !t.queue, "not connected, no agent known: no one to send it to, so it stays not sent");
    x.h.pairing = resumable();
    s.resume();
    check(!texts(x.h.pairing.sent).length, "connected: not by itself", x.h.pairing.sent);
    s.sendUnsent(t, "u");
    check(texts(x.h.pairing.sent).join() === "kept back" && !t.queue, "connected: it goes", x.h.pairing.sent);
  }

  // a message waiting from before the connection was lost, nothing running, the next log never coming: it goes in the end
  {
    const x = inPageHost(), s = new ChatSession(x.host), t = s.current(), sent = [];
    x.h.pairing = resumable();
    s.submit("job", "sent");
    s.submit("then", "queued");
    s.endLive(true);
    x.h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
    s.resume();
    s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: "x" });
    check(!texts(sent).length && t.entries.at(-1).unsent === true && !t.queue, "the log can't be had: a message queued before it is left to the person", sent);
  }

  // a turn a part of the log left open, and the agent then says it runs none: it has ended
  {
    const x = inPageHost(), s = new ChatSession(x.host), t = s.current();
    x.h.pairing = resumable();
    s.submit("job", "sent");
    s.endLive(true);
    x.h.pairing = resumable();
    s.resume();
    s.onAgent(...replay(t, 5, [entry(t, 1, "T1", start)], { done: false, running: ["T1"] }));
    s.onAgent(...replay(t, 0, [], { reset: true }));
    check(turnOf(t, "T1").outcome === "interrupted" && !s.isRunning(t), "the agent runs nothing: no turn is left open", t.entries);
  }

  // the chat's agent changed with messages waiting and nothing running: they go to the new one, in their order
  {
    const x = inPageHost(), s = new ChatSession(x.host), t = s.current();
    x.h.pairing = resumable();
    s.submit("job", "sent");
    s.onAgent(...ev(t, 1, "T1", start));
    s.endLive(true);
    x.h.pairing = null;
    s.submit("P1", "sent");
    check(t.queue?.length === 1, "it waits for the turn that is away");
    x.inPage = true;
    s.agentChanged?.(t);
    check(x.h.demos.length === 1 && x.h.demos[0].prompt === "P1" && !s.isAway(t), "the chat's agent now runs in the page: it goes to that", x.h.demos.length);
  }
}

const { HELD_MS, ASKS } = await import("./session.ts");
// a message sent without the log (blind), then refused: no turn is to begin for it, so the end of the one the page didn't
// know is the end of what runs
{
  const c = clock();
  try {
    for (const how of ["busy", "cancelled", "cancelled after its end", "cancelled in the log"]) {
      const { h, host: hs } = host({ mayDemo: () => false }), sent = [];
      h.kept = { threads: [{ id: "c", title: "C", entries: [], artifacts: [], applied_seq: 0, agent: true, agent_seq: 1, agent_instance: "aaaaaaaaaaaaaaaa" }], current: "c" };
      const s = new ChatSession(hs), t = s.current();
      h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
      s.resume();
      s.submit("m", "sent");
      c.by(HELD_MS);
      const id = t.entries.at(-1).id, end = (seq) => ev(t, seq, "T0", { type: "turn_finished", outcome: "completed" });
      check(sent.at(-1)?.[1]?.id === id && s.isRunning(t), `${how}: the log never came, the message went`, sent);
      const no = (code, seq) => ({ conversation: "c", id, ...(seq ? { seq } : {}), reason: { code, message: "x" } });
      if (how === "busy") { s.onAgent("chat.rejected", no("busy")); check(s.isRunning(t), "busy: the agent has a turn the page doesn't know"); s.onAgent(...end(5)); }
      else if (how === "cancelled") { s.onAgent("chat.rejected", no("cancelled", 5)); s.onAgent(...end(6)); }
      else if (how === "cancelled after its end") { s.onAgent(...end(5)); s.onAgent("chat.rejected", no("cancelled", 6)); }
      else s.onAgent("chat.replay", { conversation: "c", instance: "aaaaaaaaaaaaaaaa", last: 6, done: true, running: [], events: [{ seq: 4, method: "chat.message", params: { conversation: "c", id, author: "person", text: "m" } }, { seq: 5, method: "chat.rejected", params: no("cancelled") }, { seq: 6, method: "turn.event", params: { conversation: "c", turn_id: "T0", event: { type: "turn_finished", outcome: "completed" } } }] });
      check(!s.isRunning(t), `${how}: the message was refused and the turn ended: nothing is running`, t.entries);
      s.submit("next", "sent");
      check(sent.at(-1)?.[1]?.text === "next", `${how}: the next message goes at once`, sent.at(-1));
    }
  } finally { c.real(); }
}
// (the same with the log in: a refused message that began no turn leaves nothing running; a steer's refusal says nothing)
{
  const { h, host: hs } = host({ mayDemo: () => false }), s = new ChatSession(hs), t = s.current();
  h.pairing = resumable();
  s.submit("m", "sent");
  const id = t.entries.at(-1).id;
  s.submit("n", "queued");
  s.onAgent("chat.rejected", { conversation: t.id, id: "other", reason: { code: "busy" } });
  check(s.isRunning(t), "another message's refusal changes nothing");
  s.onAgent("chat.rejected", { conversation: t.id, id, reason: { code: "busy" } });
  check(h.pairing.sent.at(-1)[1].text === "n" && s.isRunning(t), "a message refused, no turn of the agent's: the queue goes on", h.pairing.sent);
  const [m, n] = t.entries.filter((e) => e.kind === "user");
  check(m.receipt === "rejected" && m.receipt_reason === "busy" && !n.receipt, "…and it's said to be refused, the next one not", [m, n]);
}

// a message over the connection's limit, an agent on this computer: said as that
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs);
  h.pairing = pairing("over", null);
  s.submit("m", "sent");
  const e = s.current().entries.at(-1);
  check(h.notSent.join() === "over" && e.unsent && e.unsent_why === "over", "over the limit of a direct connection: the reason is the limit", { said: h.notSent, e });
}

// a deleted chat: nothing is kept for it, and its place among the logs asked for is another's
for (const how of ["remove", "taken from the list"]) {
  const c = clock();
  try {
    const { h, host: hs } = host({ mayDemo: () => false }), sent = [];
    const n = ASKS + 2;
    h.kept = { threads: Array.from({ length: n }, (_, i) => ({ id: "c" + i, title: "C", entries: [{ kind: "user", id: "u" + i, text: "x", mode: "queued", time: 1 }], artifacts: [], applied_seq: 0, agent: true, agent_seq: 1, agent_instance: "aaaaaaaaaaaaaaaa", queue: ["u" + i] })), current: "c0" };
    const s = new ChatSession(hs);
    h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
    s.resume();
    const asked = () => new Set(sent.filter(([m]) => m === "chat.resume").map(([, q]) => q.conversation)).size;
    check(asked() === ASKS, `${how}: as many logs asked for as may be at once`, asked());
    const gone = s.state.threads.slice(0, 2);
    for (const t of gone) how === "remove" && s.remove ? s.remove(t) : (s.state.threads = s.state.threads.filter((x) => x !== t));
    if (how !== "remove") c.by(HELD_MS);
    check(!gone.some((t) => s.held.has(t.id) || s.gaveUp.has(t.id)), `${how}: a deleted chat's log is no longer awaited`, [...s.held.keys()].length);
    check(asked() === n, `${how}: and the next chats' are asked for`, asked());
    if (how === "remove") check(!gone.some((t) => s.queues.has(t.id)) && h.stored.threads.length === n - 2, "remove: nor is its queue kept", [...s.queues.keys()].length);
  } finally { c.real(); }
}

// Retry (the next UI, N6a): a failed or interrupted turn's message sent again as a new turn, to the chat's agent in this
// page as it is now; never while a turn runs, never to the paired agent, never a second copy of the message
{
  let agentNow = "Model A · OpenRouter in browser";
  const { h, host: hs } = host();
  hs.inPage = (x) => x.id === "om";
  hs.localAgent = (id) => (id === "om" ? agentNow : null);
  h.kept = { threads: [{ id: "om", title: "OM", entries: [{ kind: "user", id: "m1", text: "factor 2^64+1", mode: "sent", time: 1 }, { kind: "turn", turn_id: "T1", state: "error", outcome: "error", parts: [], tools: {}, attention: {}, started: 1, finished: 2, agent: "Model A · OpenRouter in browser" }], artifacts: [], applied_seq: 2 }], current: "om" };
  const s = new ChatSession(hs);
  const t = s.state.threads[0];
  agentNow = "Model B · OpenRouter in browser";
  check(s.canRetry(t) && s.retry(t, t.entries[0]) === true, "retry: a failed turn's message is sent again");
  await tick();
  check(h.demos.length === 1 && h.demos[0].prompt === "factor 2^64+1" && t.entries.filter((e) => e.kind === "user").length === 1, "…to the page's agent, the same words, never a second copy of the message", { demos: h.demos.map((d) => d.prompt), entries: t.entries.length });
  h.demos[0].emit({ type: "turn_started" });
  const nt = t.entries.at(-1);
  check(nt.kind === "turn" && nt.turn_id !== "T1" && nt.agent === "Model B · OpenRouter in browser", "…a new turn below, its agent the chat's as it is now (another model chosen)", nt);
  check(!s.canRetry(t) && s.retry(t, t.entries[0]) === false && h.demos.length === 1, "…and not while that one runs");
  h.demos[0].finish();
  await tick();
  check(s.canRetry(t), "…once it has ended, it could be again");
  // (the paired agent's chat, connected: no Retry; it keeps its own log of the conversation)
  const p = host();
  p.h.kept = { threads: [{ id: "pc", title: "P", entries: [{ kind: "user", id: "m1", text: "hi", mode: "sent", time: 1 }, { kind: "turn", turn_id: "T1", state: "interrupted", outcome: "interrupted", parts: [], tools: {}, attention: {}, started: 1, agent: "Claude" }], artifacts: [], applied_seq: 2, agent: true }], current: "pc" };
  p.h.pairing = { state: "granted", hello: { features: [] }, notifyWhy: () => "ok", notify() {} };
  p.h.mayDemo = () => false;
  const sp = new ChatSession(p.host);
  const tp = sp.state.threads[0];
  check(!sp.canRetry(tp) && sp.retry(tp, tp.entries[0]) === false && p.h.demos.length === 0, "retry: never the paired agent's chat");
}

// a turn run in the page says which message it answers: messages queued while another ran come before their turns
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs), t = s.current();
  s.submit("first", "sent"); h.demos[0].emit({ type: "turn_started" });
  s.submit("second", "queued"); s.submit("third", "queued");
  h.demos[0].finish(); await tick();
  h.demos[1].emit({ type: "turn_started" }); h.demos[1].finish(); await tick();
  h.demos[2].emit({ type: "turn_started" }); h.demos[2].finish(); await tick();
  const said = t.entries.filter((e) => e.kind === "turn").map((e) => t.entries.find((x) => x.id === e.answers)?.text);
  check(said.join() === "first,second,third", "each turn names the message it answers", said);
  s.retry(t, t.entries.find((e) => e.text === "second")); h.demos[3].emit({ type: "turn_started" });
  check(t.entries.at(-1).answers === t.entries.find((e) => e.text === "second").id, "…a retried one too");
}

// stopThen (Stop and clear): done as the running turn ends, before a queued message starts; at once with nothing running;
// not at all, then or later, if the turn doesn't end in time
{
  const { h, host: hs } = host();
  const s = new ChatSession(hs), t = s.current(), order = [];
  s.submit("first", "sent"); s.submit("waiting", "queued");
  const p = s.stopThen(t, () => order.push(`then, ${h.demos.length} started, ${s.isRunning(t) ? "running" : "idle"}`));
  check(h.demos[0].interrupted === 1 && !order.length, "stopThen stops the turn, and waits for its end");
  h.demos[0].finish();
  check((await p) === true && order.join() === "then, 1 started, idle" && h.demos[1]?.prompt === "waiting", "…done before the queued message starts, which then does", { order, demos: h.demos.map((d) => d.prompt) });
  let late = 0;
  check((await s.stopThen(t, () => late++, 20)) === false && late === 0, "a turn that doesn't end in time: false, nothing done");
  h.demos[1].finish(); await tick();
  check(late === 0 && !s.isRunning(t), "…nor when it ends later");
  check((await s.stopThen(t, () => late++)) === true && late === 1, "nothing running: done at once");
}

// each turn says the message it answers: a turn of the page's own, the one it was started for (B queued, then C sent now
// while A runs, run as A, C, B); a paired agent's, the one the agent says (in_reply_to, on each of its events)
{
  const answers = (t) => t.entries.filter((e) => e.kind === "turn").map((e) => t.entries.find((u) => u.kind === "user" && u.id === e.answers)?.text ?? null).join();
  {
    const { h, host: hs } = host();
    const s = new ChatSession(hs), t = s.current();
    s.submit("A", "sent"); h.demos[0].emit({ type: "turn_started" });
    s.submit("B", "queued"); s.submit("C", "sent");
    for (const i of [0, 1, 2]) { h.demos[i].emit({ type: "turn_started" }); h.demos[i].finish(); await tick(); }
    check(h.demos.map((d) => d.prompt).join() === "A,C,B" && answers(t) === "A,C,B", "Send now before one queued: each turn says its own message (a turn in the page)", answers(t));
  }
  const RUN = "aaaaaaaaaaaaaaaa";
  /** A page and an agent that keeps a log, as sagebrush-agent does: a steer its turn ended without goes to the front of
   *  its queue; each turn event says the message it answers. What it says waits (`down`) till the page is given it;
   *  `reload`: the page loaded again from what it kept (or only connected again), then the agent's log. */
  const pair = () => {
    const { h, host: hs } = host({ demo: undefined, mayDemo: () => false });
    const A = { log: [], down: [], queue: [], running: null, stopped: false, steers: [], n: 0 };
    const link = () => { const p = pairing(); p.sent = []; p.hello = { agent: { name: "Claude" }, features: ["chat.resume", "chat.steer"], log: { instance: RUN } }; return p; };
    h.pairing = link();
    const x = { h, A, s: new ChatSession(hs) };
    x.t = () => x.s.current();
    x.id = (text) => x.t().entries.find((e) => e.kind === "user" && e.text === text)?.id;
    const say = (method, params) => { const e = { seq: A.log.length + 1, method, params: { conversation: x.t().id, ...params } }; A.log.push(e); A.down.push(e); };
    const event = (turn, e) => say("turn.event", { turn_id: turn.id, in_reply_to: turn.of, event: e });
    /** the agent takes what the page sent */
    x.took = () => { for (const [m, p] of h.pairing.sent.splice(0)) if (m === "chat.message") {
      A.log.push({ seq: A.log.length + 1, method: "chat.message", params: { conversation: x.t().id, id: p.id, author: "person", text: p.text, ...(p.steer ? { steer: true } : {}) } });
      if (p.steer && A.running) { A.steers.push(p.id); say("chat.receipt", { id: p.id, state: "steering" }); }
      else { if (p.steer) say("chat.receipt", { id: p.id, state: "queued", reason: "idle" }); A.queue.push(p.id); }
    } else if (m === "chat.interrupt") A.stopped = !!A.running; };
    x.begins = () => { A.running = { id: `T${++A.n}`, of: A.queue.shift() }; event(A.running, { type: "turn_started" }); };
    x.ends = (first = 0) => { const left = A.steers.splice(0), r = A.running; A.running = null; A.queue.unshift(...left); event(r, { type: "turn_finished", outcome: A.stopped ? "interrupted" : "completed" }); A.stopped = false; for (const id of first ? [...left].reverse() : left) say("chat.receipt", { id, state: "queued", reason: "ended" }); };
    /** the page is given `n` of what the agent said (all, by default) */
    x.gets = (n = Infinity) => { for (const e of A.down.splice(0, n)) x.s.onAgent(e.method, { ...structuredClone(e.params), seq: e.seq }); };
    x.reload = (page = true) => {
      x.s.endLive(true);
      if (page) { h.kept = JSON.parse(JSON.stringify(h.stored)); x.s = new ChatSession(hs); x.s.endInterrupted(); }
      h.pairing = link(); x.s.resume(); h.pairing.sent.length = 0; A.down.length = 0;
      const after = x.t().agent_seq ?? 0;
      x.s.onAgent("chat.replay", { conversation: x.t().id, instance: RUN, last: A.log.length, done: true, running: A.running ? [A.running.id] : [], events: A.log.filter((e) => e.seq > after).map((e) => structuredClone(e)) });
    };
    return x;
  };
  const items = (t) => readerItems(t).map((it) => [it.start?.text, it.turns.map((x) => x.turn_id).join()].join(":")).join();
  {
    const x = pair();
    x.s.submit("A", "sent"); x.took(); x.begins(); x.gets(); x.s.submit("B", "queued"); x.s.submit("C", "sent"); x.ends(); x.gets(); x.took();
    x.begins(); x.ends(); x.gets(); x.took(); x.begins(); x.ends(); x.gets();
    check(answers(x.t()) === "A,C,B", "…with a connected agent too", answers(x.t()));
    // (a turn it begins on its own, or that names no message of this chat: none, and by itself, never the one waiting)
    x.s.submit("D", "sent");
    const ev = (turn_id, more) => x.s.onAgent("turn.event", { conversation: x.t().id, turn_id, seq: x.A.log.push({}) , event: { type: "turn_started" }, ...more });
    ev("own", {}); ev("other", { in_reply_to: "no-such-message" }); ev("odd", { in_reply_to: 7 });
    check(answers(x.t()) === "A,C,B,,,", "…a turn it begins on its own, or for a message that isn't here, answers none", answers(x.t()));
    check(items(x.t()) === "A:T1,B:T3,C:T2,D:,:own,:other,:odd", "…and each is by itself in the Turns view, the message waiting still waiting", items(x.t()));
    x.s.onAgent("turn.event", { conversation: x.t().id, turn_id: "own2", seq: x.A.log.push({}), in_reply_to: x.id("D"), event: { type: "turn_started" } });
    check(items(x.t()).includes("D:own2"), "…its own turn, when it comes, with it", items(x.t()));
  }
  {
    // (a chat kept before turns said it, its turn matched to another message: the agent's word, on its next event)
    const x = pair();
    x.s.submit("A", "sent"); x.took(); x.begins(); x.gets();
    x.t().entries.find((e) => e.kind === "turn").answers = "wrong";
    x.ends(); x.gets();
    check(answers(x.t()) === "A", "a turn matched wrongly before: put right by the agent's next event", answers(x.t()));
  }
  {
    // (the same, the agent naming no message: its own turn, never the message waiting, whatever was guessed)
    const x = pair();
    x.s.submit("A", "sent"); x.took(); x.begins(); x.ends(); x.gets(); x.s.submit("D", "sent");
    const ev = (event) => x.s.onAgent("turn.event", { conversation: x.t().id, turn_id: "own", seq: x.A.log.push({}), event });
    ev({ type: "turn_started" });
    x.t().entries.find((e) => e.turn_id === "own").answers = x.id("D");
    ev({ type: "turn_finished", outcome: "completed" });
    check(items(x.t()) === "A:T1,D:,:own", "…a turn that names none, matched before to the message waiting: by itself again", items(x.t()));
  }
  // Two steers sent while A runs, neither with its receipt as A's turn ends or is stopped (first: 2), then a message queued and a third steer; the
  // page loaded again, or the connection lost, before each step in turn, and between any two things the agent said.
  // Each turn with the message the agent ran it for, in the chat as kept
  // and in the Turns view.
  const script = (first) => [
    (x) => { x.s.submit("A", "sent"); x.took(); }, (x) => x.begins(),
    (x) => { x.s.submit("What is 2+2?", "steer"); x.took(); }, (x) => { x.s.submit("What is 3+3?", "steer"); x.took(); },
    (x) => { if (first === 2) { x.s.interrupt(x.t()); x.took(); stops += x.A.stopped; } x.ends(first === 1); }, (x) => x.begins(), (x) => { x.s.submit("What is 4+4?", "steer"); x.took(); }, (x) => x.ends(), (x) => x.begins(), (x) => x.ends(), (x) => x.begins(), (x) => x.ends(),
  ];
  const wrong = [];
  let played = 0, stops = 0;
  for (const first of [0, 1, 2]) for (const page of [true, false]) for (let at = 0; at <= 12; at++) for (const got of [0, 1, 2, 9]) {
    const x = pair();
    script(first).forEach((step, i) => { if (i === at) { x.gets(got); x.reload(page); } else x.gets(); step(x); });
    x.gets(at === 12 ? got : Infinity);
    if (at === 12) x.reload(page);
    played++;
    const kept = JSON.parse(JSON.stringify(x.h.stored)).threads[0], truth = new Map(x.A.log.filter((e) => e.method === "turn.event").map((e) => [e.params.turn_id, e.params.in_reply_to]));
    const turns = kept.entries.filter((e) => e.kind === "turn"), seen = new Map(readerItems(kept).flatMap((it) => it.turns.map((t) => [t.turn_id, it.start?.id])));
    if (truth.size !== 4 || turns.length !== 4 || new Set(truth.values()).size !== 4 || turns.some((t) => t.answers !== truth.get(t.turn_id) || seen.get(t.turn_id) !== truth.get(t.turn_id))) wrong.push({ first, page, at, got, truth: [...truth], turns: turns.map((t) => [t.turn_id, t.answers]), seen: [...seen] });
  }
  check(wrong.length === 0 && played === 312 && stops === 104, `steers the agent queued as its turn ended or was stopped, the page loaded again or its connection lost at every step (${played} runs): each turn with its own message`, wrong.length ? wrong.slice(0, 2) : [played, stops]);
}

// the page over (into the browser's back/forward cache) with a turn of its own running, one that says it ended in the
// same step as it's stopped (its model's code still loading), and messages waiting behind it: none begins another turn
for (const atOnce of [true, false]) {
  const { h, host: hs } = host(), demo = h.demo;
  h.demo = (p, e) => { const t = demo(p, e), stop = t.interrupt; t.interrupt = () => { stop(); if (atOnce) { e({ type: "turn_started" }); e({ type: "turn_finished", outcome: "interrupted" }); } t.finish(); }; return t; };
  const s = new ChatSession(hs), c = s.current();
  s.submit("runs", "sent"); s.submit("waits", "queued"); s.submit("waits too", "queued");
  let then = 0;
  void s.stopThen(c, () => then++, 50).catch(() => {});
  const stops = h.demos[0].interrupted;
  s.end();
  await tick(); await tick();
  check(stops === 1 && h.demos.length === 1 && then <= 1 && !s.isRunning(c) && c.entries.filter((e) => e.kind === "user").length === 3, `the page over, its turn stopped${atOnce ? " and ended in that step" : ""}: no message waiting behind it begins another`, { demos: h.demos.map((d) => d.prompt), then });
}

// …nor one that waits in the kept chat alone, in a chat whose agent runs in the page: it is the next page's to send
{
  const { h, host: hs } = host();
  hs.inPage = () => true;
  const s = new ChatSession(hs), c = s.current();
  s.submit("runs", "sent"); s.submit("waits", "queued");
  const queue = h.stored.threads[0].queue?.length;
  s.end(); h.demos[0].finish();
  await tick(); await tick();
  check(queue === 1 && h.demos.length === 1 && c.entries.find((e) => e.text === "waits").mode === "queued", "the page over in a chat whose agent runs in it: what waits in the kept chat isn't sent", { queue, demos: h.demos.map((d) => d.prompt) });
}

// Retry while the paired agent's log is awaited (a reconnect, the chat now an open model's): it starts at once, as a
// message to an agent in the page does; the log, when it comes, neither ends that turn nor adds the message again
{
  const { h, host: hs } = host();
  let inPage = false;
  hs.inPage = () => inPage;
  hs.localAgent = () => (inPage ? "Model in browser" : null);
  const s = new ChatSession(hs), sent = [], t = s.current();
  h.pairing = resumable();
  s.submit("long job", "sent");
  const id = t.entries[0].id;
  s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
  s.endLive(true);
  h.pairing = resumable("aaaaaaaaaaaaaaaa", sent);
  s.resume();
  check(!s.canRetry(t), "a reconnect, the paired agent's chat: no Retry");
  inPage = true;
  t.entries[1].outcome = t.entries[1].state = "interrupted"; delete t.entries[1].away;
  check(sent.some(([m]) => m === "chat.resume") && s.canRetry(t) && s.retry(t, t.entries[0]), "Retry with the log awaited, the chat's agent in the page: at once");
  await tick();
  h.demos[0].emit({ type: "turn_started" });
  const own = t.entries.at(-1), entry = (seq, method, params) => ({ seq, method, params: { conversation: t.id, ...params } });
  s.onAgent("chat.replay", { conversation: t.id, instance: "aaaaaaaaaaaaaaaa", last: 4, done: true, running: [], events: [entry(1, "chat.message", { id, author: "person", text: "long job" }), entry(3, "turn.event", { turn_id: "T1", event: { type: "text_delta", message: "m", revision: 0, text: "the first answer" } }), entry(4, "turn.event", { turn_id: "T1", event: { type: "turn_finished", outcome: "completed" } })] });
  check(own.turn_id !== "T1" && !own.outcome && s.isRunning(t) && own.answers === id && !s.canRetry(t), "…the log then in: the retried turn still runs, the same message's", own);
  check(t.entries.filter((e) => e.kind === "user").length === 1 && t.entries.filter((e) => e.kind === "turn").length === 2 && !sent.some(([m]) => m === "chat.message"), "…one message, two turns, nothing sent to the paired agent", t.entries.map((e) => e.text ?? e.turn_id));
  h.demos[0].finish();
  await tick();
  check(own.outcome === "completed" && !s.isRunning(t) && s.canRetry(t), "…and it ends as its own agent says", own);
}

// an attempt to connect that failed, with nothing of the agent's running: nothing is written (the classic page keeps all
// its chats in one record, so a tab that only tries again would put its old copy over another tab's)
{
  const { h, host: hs } = host(), s = new ChatSession(hs), t = s.current();
  h.pairing = resumable();
  s.submit("go", "sent");
  s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
  s.endLive(true);
  check(h.stored?.threads[0].entries.at(-1).away === true, "the connection lost: the turn is kept as away", h.stored);
  h.stored = null;
  h.pairing = null;
  s.endLive(true);
  s.endLive(false);
  check(turnOf(t, "T1").away === true && !turnOf(t, "T1").outcome && h.stored === null, "attempts that failed after that: still away, nothing written again", h.stored);
  const { h: h2, host: hs2 } = host(), s2 = new ChatSession(hs2);
  h2.stored = null;
  s2.endLive(true);
  s2.endLive();
  check(h2.stored === null, "an attempt that failed writes nothing", h2.stored);
}

// the agent runs one turn at a time: one that a merge put after the turn running here goes before it, with its message
{
  const { h, host: hs } = host(), s = new ChatSession(hs), t = s.current();
  h.pairing = resumable();
  s.submit("go", "sent");
  s.onAgent(...ev(t, 2, "T1", { type: "turn_started" }));
  t.entries.push({ kind: "user", id: "u0", text: "earlier", mode: "sent", time: 1 }, { kind: "turn", turn_id: "T0", state: "completed", outcome: "completed", parts: [], tools: {}, attention: {}, agent: "Claude", answers: "u0" });
  s.merged([t.id]);
  check(t.entries.map((e) => e.turn_id ?? e.text).join() === "go,earlier,T0,T1" && s.isRunning(t), "a turn of another tab's put after the one running here: before it", t.entries.map((e) => e.turn_id ?? e.text));
  // (its message a copy from before it went out with a note, under its first id: the turn names it by the marked one)
  t.entries.push({ kind: "user", id: "u5", text: "with a note", mode: "sent", time: 2 }, { kind: "turn", turn_id: "T5", state: "completed", outcome: "completed", parts: [], tools: {}, attention: {}, agent: "Claude", answers: "sbp.6.u5" });
  s.merged([t.id]);
  check(t.entries.map((e) => e.turn_id ?? e.text).join() === "go,earlier,T0,with a note,T5,T1", "...and with its message, also where that is still under its first id", t.entries.map((e) => e.turn_id ?? e.text));
}

// two tabs of one browser with the chats' store (thread-store.ts): what one writes comes into the other's chat while its
// turn runs, or between two parts of its log
{
  const { ChatStore, memoryBackend } = await import("./thread-store.ts");
  const RUN = "aaaaaaaaaaaaaaaa";
  const mk = async () => {
    const backend = memoryBackend(), kv = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
    const ls = [], channel = () => { const me = {}; ls.push(me); return { post: (msg) => { for (const l of ls) if (l !== me) l.f?.(msg); }, listen: (f) => (me.f = f) }; };
    const local = kv(), first = { threads: [{ id: "c", title: "New chat", entries: [], artifacts: [], applied_seq: 0 }, { id: "d", title: "Other", entries: [], artifacts: [], applied_seq: 0 }], current: "c" };
    const open = async (n) => {
      const { h, host: hs } = host({ mayDemo: () => false });
      const store = await ChatStore.open({ backend, local, session: kv(), channel: channel(), tab: "tab" + n, changed() {}, failed() {} });
      hs.load = () => store.loaded ?? JSON.parse(JSON.stringify(first));
      hs.store = (x) => store.save(x);
      const s = new ChatSession(hs);
      store.handlers({ changed: (ids, gone) => s.merged(ids, gone) });
      store.attach(s.state);
      return { h, s, store, t: () => s.state.threads.find((x) => x.id === "c") };
    };
    const A = await open(1);
    A.store.save(A.s.state);
    await A.store.flush();
    const B = await open(2);
    /** One tab's writes, then the other's merge of them. */
    const over = async (from, to) => { from.store.save(from.s.state); await from.store.flush(); await to.store.takeRemote(); };
    return { A, B, over };
  };
  const words = (t, id) => (turnOf(t, id)?.parts ?? []).filter((p) => p.kind === "message").map((p) => p.text).join("|");
  const say = (t, seq, turn, message, text) => ev(t, seq, turn, { type: "text_delta", message, revision: 0, text });
  const entry = (seq, turn_id, event) => ({ seq, method: "turn.event", params: { conversation: "c", turn_id, event } });
  {
    const { A, B, over } = await mk(), sent = [];
    A.h.pairing = resumable(RUN, sent);
    A.s.submit("go", "sent");
    A.s.onAgent(...ev(A.t(), 2, "T1", { type: "turn_started" }));
    A.s.onAgent(...say(A.t(), 3, "T1", "m1", "one"));
    await over(A, B);
    check(words(B.t(), "T1") === "one" && !B.s.isRunning(B.t()), "the other tab has the turn so far, and doesn't run it", B.t().entries);
    A.s.onAgent(...say(A.t(), 4, "T1", "m2", "two"));
    B.t().title = "Renamed there";
    B.t().entries.push({ kind: "user", id: "note", text: "a note", mode: "note", time: 9 });
    await over(B, A);
    check(A.s.isRunning(A.t()) && words(A.t(), "T1") === "one|two" && A.t().title === "Renamed there" && A.t().entries.some((e) => e.id === "note"), "a stale copy merged while the turn runs: it goes on, whole, with that tab's changes", A.t());
    A.s.onAgent(...say(A.t(), 5, "T1", "m3", "three"));
    A.s.onAgent(...ev(A.t(), 6, "T1", { type: "turn_finished", outcome: "completed" }));
    check(words(A.t(), "T1") === "one|two|three" && !A.s.isRunning(A.t()) && A.t().agent_seq === 6 && !A.t().agent_gap, "…its next events go into it, and it ends", A.t());
    await over(A, B);
    check(turnOf(B.t(), "T1").outcome === "completed" && words(B.t(), "T1") === "one|two|three", "…as the other tab then has it", B.t());
  }
  {
    const { A, B, over } = await mk(), sent = [];
    A.h.pairing = resumable(RUN);
    A.s.submit("go", "sent");
    const id = A.t().entries[0].id;
    A.s.onAgent(...ev(A.t(), 2, "T1", { type: "turn_started" }));
    await over(A, B);
    A.s.endLive(true);
    A.h.pairing = resumable(RUN, sent);
    A.s.resume();
    A.s.onAgent("chat.replay", { conversation: "c", instance: RUN, last: 6, done: false, running: ["T1"], events: [entry(3, "T1", { type: "text_delta", message: "m1", revision: 0, text: "one" })] });
    A.s.onAgent(...say(A.t(), 7, "T1", "m4", "four"));
    B.t().title = "Renamed there";
    await over(B, A);
    check(A.t().title === "Renamed there" && words(A.t(), "T1").startsWith("one"), "a stale copy merged between two parts of the log: what is in stays", A.t());
    A.s.onAgent("chat.replay", { conversation: "c", instance: RUN, last: 6, done: true, running: ["T1"], events: [entry(4, "T1", { type: "text_delta", message: "m2", revision: 0, text: "two" }), entry(5, "T1", { type: "text_delta", message: "m3", revision: 0, text: "three" })] });
    check(words(A.t(), "T1") === "one|two|three|four" && A.s.isRunning(A.t()) && A.t().entries.filter((e) => e.id === id).length === 1, "…the rest goes in after it, then what came live, each once, and the turn runs", A.t());
    A.s.onAgent(...ev(A.t(), 8, "T1", { type: "turn_finished", outcome: "completed" }));
    check(!A.s.isRunning(A.t()) && A.t().agent_seq === 8, "…to its end", A.t());
  }
  {
    // (a message waiting in both tabs, sent by one: it waits in the other no more, and never goes from there)
    const { A, B, over } = await mk(), sent = [], sentB = [];
    A.h.pairing = resumable(RUN, sent);
    A.s.submit("go", "sent");
    A.s.onAgent(...ev(A.t(), 2, "T1", { type: "turn_started" }));
    A.s.submit("then this", "queued");
    await over(A, B);
    A.s.onAgent(...ev(A.t(), 3, "T1", { type: "turn_finished", outcome: "completed" }));
    check(sent.filter(([m]) => m === "chat.message").length === 2, "the queued message goes as the turn ends", sent);
    await over(A, B);
    check(!(B.s.queues.get("c") ?? []).length && B.t().entries.find((e) => e.text === "then this")?.mode === "sent", "sent by the other tab: it waits here no more", [B.s.queues.get("c"), B.t().entries]);
    A.s.endLive(true);
    B.h.pairing = resumable(RUN, sentB);
    B.s.resume();
    B.s.onAgent("chat.replay", { conversation: "c", instance: RUN, last: 4, done: true, running: [], events: [entry(4, "T2", { type: "turn_started" })].slice(0, 0) });
    check(!sentB.some(([m]) => m === "chat.message"), "…nor is it sent again from here, connected later", sentB);
  }
  {
    // (the chat deleted in another tab while its turn runs here: the turn is stopped, and nothing brings the chat back)
    const { A, B, over } = await mk(), sent = [];
    A.h.pairing = resumable(RUN, sent);
    A.s.submit("go", "sent");
    A.s.onAgent(...ev(A.t(), 2, "T1", { type: "turn_started" }));
    await over(A, B);
    const gone = A.t();
    B.s.remove(B.t());
    await over(B, A);
    check(!A.t() && sent.some(([m]) => m === "chat.interrupt") && !A.s.isRunning(gone), "a chat deleted in another tab while its turn runs here: gone here too, its turn stopped", [A.s.state.threads.map((x) => x.id), sent]);
    A.s.onAgent(...say(gone, 3, "T1", "m1", "late"));
    await over(A, B);
    check(!A.t() && !B.t() && A.s.state.threads.some((x) => x.id === "d"), "…and a late event doesn't bring it back", A.s.state.threads.map((x) => x.id));
  }
}

// a chat as a page before this one wrote it (master's session.ts, 2636e77f1f): its queue was in that page's memory alone, so
// the messages that waited say "queued" and nothing of whom they are for, nor is there a queue. They are left to the person
{
  const RUN = "a".repeat(16);
  const kept = (openModel) => ({ threads: [{ id: "c", title: "first", entries: [{ kind: "user", id: "u1", text: "first", mode: "sent", time: 1 }, { kind: "turn", turn_id: "T1", state: "running", parts: [], tools: {}, attention: {}, started: 2, agent: "Claude", answers: "u1" }, { kind: "user", id: "u2", text: "waiting", mode: "queued", time: 3 }, { kind: "user", id: "u3", text: "second", mode: "queued", time: 3 }], artifacts: [], applied_seq: 1, agent: true, agent_instance: RUN, agent_seq: 1, ...(openModel ? { openModel: { id: "m" } } : {}) }], current: "c" });
  const open = (paired, page = false) => {
    const { h, host: hs } = host({ mayDemo: () => page, ...(page ? { inPage: () => true } : { demo: undefined }) }), sent = [];
    const pair = () => { const p = (h.pairing = pairing()); p.sent = sent; p.hello = { agent: { name: "Claude" }, features: ["chat.resume"], log: { instance: RUN } }; };
    h.kept = kept(page);
    if (paired) pair();
    const s = new ChatSession(hs), t = s.current();
    s.endInterrupted();
    if (paired) s.resume();
    return { h, s, t, sent, pair, e: (id) => t.entries.find((x) => x.id === id) };
  };
  const texts = (sent) => sent.filter(([m]) => m === "chat.message").map(([, p]) => p.text).join();
  const log = (x, events) => x.s.onAgent("chat.replay", { conversation: "c", instance: RUN, last: 9, done: true, running: [], events });
  const over = { seq: 9, method: "turn.event", params: { conversation: "c", turn_id: "T1", in_reply_to: "u1", event: { type: "turn_finished", outcome: "completed" } } };
  for (const paired of [false, true]) {
    const x = open(paired), how = paired ? "connected" : "not connected";
    check(x.e("u2").unsent && x.e("u3").unsent && !texts(x.sent) && x.h.stored.threads[0].entries.filter((e) => e.unsent).length === 2, `a message that waited in a page before this one, ${how}: not sent, and kept so`, x.t.entries);
    // (its title had come from that message: the others', then)
    x.t.title = x.e("u3").text;
    x.s.removeUnsent(x.t, "u3");
    check(x.t.title !== "later still" && x.t.title.length > 0, "…a title that came from a message removed goes with it", x.t.title);
    check(!x.e("u3") && x.s.sendUnsent(x.t, "u2") === true && x.e("u2").to.agent === "Claude", `…the person's to remove, or to send to its chat's agent (${how})`, x.t.entries);
    if (!paired) { check(x.s.waitsFor(x.t, x.e("u2"))?.agent === "Claude", "…which it then waits for, by name", x.e("u2")); x.pair(); x.s.resume(); }
    log(x, [over]);
    check(texts(x.sent) === "waiting" && x.e("u2").mode === "sent", `…and it goes once, as the log is in (${how})`, x.sent);
  }
  {
    const x = open(true);
    log(x, [{ seq: 2, method: "chat.message", params: { conversation: "c", id: "u2", author: "person", text: "waiting" } }, over]);
    check(x.e("u2").mode === "sent" && !x.e("u2").unsent && x.e("u3").unsent && !texts(x.sent), "…one the agent's log has went after all; the other is still the person's", x.t.entries);
  }
  {
    const x = open(false, true);
    check(x.e("u2").unsent && x.e("u3").unsent && !x.h.demos.length, "…in a chat with an agent in the page too", x.t.entries);
    // (a copy written meanwhile by a page like that one, merged in)
    x.t.entries.push({ kind: "user", id: "u4", text: "later", mode: "queued", time: 9 });
    x.s.merged(["c"]);
    check(x.e("u4").unsent && !x.h.demos.length, "…and one such a page wrote since, once no tab runs the chat", x.e("u4"));
  }
}

// three tabs over one store, a chat whose agent runs in the page: messages sent, queued, taken back and sent by hand, turns
// that end, pages that go into the browser's cache (their last write made, late or lost) and open again, at random. No message
// is lost, begins two turns but by the person's own Send, waits once it has gone, or comes back once removed
{
  const { ChatStore, memoryBackend } = await import("./thread-store.ts");
  const runs = Number(process.env.FUZZ_RUNS ?? 80), seed0 = Number(process.env.FUZZ_SEED ?? 1), bad = [];
  let begun = 0, left = 0, removals = 0;
  for (let run = 0; run < runs && bad.length < 3; run++) {
    let x = (seed0 + run) * 2654435761 >>> 0;
    const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
    const backend = memoryBackend(), kv = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
    const ls = [], channel = () => { const me = {}; ls.push(me); return { post: (msg) => { for (const l of ls) if (l !== me) l.f?.(msg); }, listen: (f) => (me.f = f) }; };
    const local = kv(), first = { threads: [{ id: "c", title: "Chat", entries: [], artifacts: [], applied_seq: 0 }], current: "c" }, log = [], went = new Map(), byHand = new Map(), removed = new Set(), said = [], late = [];
    let n = 0, k = 0;
    const open = async () => {
      const g = { p: null, over: false }, { h, host: hs } = host();
      const store = await ChatStore.open({ backend: { ...backend, update: async (ids, fn) => { if (g.p) await g.p; return backend.update(ids, fn); } }, local, session: kv(), channel: channel(), tab: "tab" + k++, changed() {}, failed() {} });
      const demo = h.demo; h.demo = (p, e) => { went.set(p, (went.get(p) ?? 0) + 1); begun++; const t = demo(p, e), stop = t.interrupt; e({ type: "turn_started" }); t.interrupt = () => { if (t.done1) return; t.done1 = true; stop(); e({ type: "turn_finished", outcome: "interrupted" }); t.finish(); }; return t; };
      hs.demo = h.demo; hs.inPage = () => true; hs.elsewhere = () => store.liveElsewhere();
      hs.load = () => store.loaded ?? JSON.parse(JSON.stringify(first));
      let s;
      hs.store = (y) => { if (g.over) return; store.setLive(s ? y.threads.flatMap((t) => (s.isRunning(t) ? [t.id, ...s.turnsHere(t)] : [])) : []); store.save(y); };
      s = new ChatSession(hs);
      store.handlers({ changed: (ids, gone) => s.merged(ids, gone) });
      store.attach(s.state);
      const live = store.liveElsewhere(); s.endInterrupted((id) => live.has(id));
      return { g, h, s, store, t: () => s.state.threads.find((y) => y.id === "c") };
    };
    const tabs = [await open()]; tabs[0].store.save(tabs[0].s.state); await tabs[0].store.flush(); tabs.push(await open(), await open());
    for (let step = 0; step < 50; step++) {
      const i = rnd(3), T = tabs[i], op = rnd(20), waits = T.t().entries.filter((e) => e.kind === "user" && e.mode === "queued"), e = waits[rnd(waits.length || 1)];
      if (op < 5) { const m = "m" + ++n, how = rnd(3) ? "queued" : "sent"; if (T.s.submit(m, how)) { said.push(m); log.push(`${i} ${how} ${m}`); } }
      else if (op < 9) { const d = T.h.demos.findLast((y) => !y.done1); if (d) { d.done1 = true; d.finish(); await tick(); log.push(`${i} ends ${d.prompt}`); } }
      else if (op < 10) { if (e) { T.s.removeUnsent(T.t(), e.id); removed.add(e.text); removals++; log.push(`${i} removes ${e.text}`); } }
      else if (op < 11) { if (e?.unsent) { byHand.set(e.text, (byHand.get(e.text) ?? 0) + 1); T.s.sendUnsent(T.t(), e.id); log.push(`${i} sends ${e.text} by hand`); } }
      else if (op < 14) { await T.store.flush(); log.push(`${i} flush`); }
      else if (op < 17) { await T.store.takeRemote(); log.push(`${i} hears`); }
      else if (op < 19) {
        const how = rnd(3); let go; left++;
        if (how) T.g.p = new Promise((r) => (go = r));
        T.store.cached(); T.g.over = true; T.s.end(); if (how === 2) late.push([T, go]);
        if (!how) await T.store.shownAgain();
        await tick(); tabs[i] = await open(); log.push(`${i} left ${["written", "lost", "late"][how]}`);
      } else if (late.length) { const [L, go] = late.shift(); L.g.p = null; go(); await L.store.shownAgain(); log.push("a late write"); }
    }
    for (const [L, go] of late) { L.g.p = null; go(); await L.store.shownAgain(); }
    for (let i = 0; i < 4; i++) for (const T of tabs) { await T.store.takeRemote(); T.store.save(T.s.state); await T.store.flush(); }
    const rec = JSON.parse((await backend.get(["c"])).get("c").json), why = [];
    for (const [who, c] of [["stored", rec], ...tabs.map((T, i) => [i, T.t()])]) {
      for (const m of said) {
        const es = c.entries.filter((e) => e.kind === "user" && e.text === m);
        if (es.length > 1) why.push(`${who}: ${m} is there twice`);
        else if (!es.length ? !removed.has(m) || went.has(m) : removed.has(m) && !went.has(m)) why.push(`${who}: ${m} is ${es.length ? "back" : "gone"}`);
        else if (es.length && went.has(m) !== (es[0].mode === "sent")) why.push(`${who}: ${m} is ${es[0].mode}, turns begun for it: ${went.get(m) ?? 0}`);
      }
      const q = c.entries.filter((e) => e.kind === "user" && e.mode === "queued" && !e.unsent).map((e) => e.id).sort();
      if ([...(c.queue ?? [])].sort().join() !== q.join()) why.push(`${who}: the queue is ${c.queue}, waiting are ${q}`);
    }
    for (const [m, times] of went) if (times > 1 + (byHand.get(m) ?? 0)) why.push(`${m} began ${times} turns`);
    if (why.length) bad.push([seed0 + run, why, log]);
  }
  if (process.env.FUZZ_LOG) for (const [seed, why, log] of bad) console.log(seed, why, log.join("\n  "));
  check(!bad.length && begun > runs && left > runs && removals > 0, `${runs} runs of three tabs sending, queueing, removing and leaving at random: no message lost, sent twice, still waiting once it has gone, or back once removed`, [begun, left, removals, ...bad.map(([a, b]) => [a, b])]);
}

const failed = results.filter(([ok]) => !ok).length;
console.log(failed ? `test-session: ${failed} failed` : `ok: the agents chat's session, ${results.length} checks`);
process.exit(failed ? 1 : 0);
