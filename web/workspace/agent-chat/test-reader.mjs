// ci: web-runner order=373 runner=bun
// The chat's Turns view, its model apart from any page (reader-model.ts; in spirit, CoCalc's reader-model tests): a
// chat's items (each turn with the message that started it and what came into it; a message no turn answers alone),
// who started each, its lines; read by the watermark or by opening, unread again on a new reply or when marked; what
// needs the person; stars; the agent's subject and priority (a turn's turn_meta) and the defaults by origin; and two
// tabs' reader states merged (thread-merge.ts), never losing a read mark.
//   bun web/workspace/agent-chat/test-reader.mjs
const M = await import("./reader-model.ts");
const { mergeThread } = await import("./thread-merge.ts");

const results = [];
const check = (ok, what, detail) => { results.push([!!ok, what]); if (!ok) console.log("FAIL", what, JSON.stringify(detail)?.slice(0, 700)); };

const user = (id, text, extra = {}) => ({ kind: "user", id, text, mode: "sent", time: 100, ...extra });
const turn = (turn_id, texts, extra = {}) => ({ kind: "turn", turn_id, state: extra.outcome ?? "running", parts: texts.map((t, i) => ({ kind: "message", id: `${turn_id}-m${i}`, revision: 0, text: t, truncated: false })), tools: {}, attention: {}, started: 100, ...extra });
const done = (turn_id, texts, at, extra = {}) => turn(turn_id, texts, { started: at, finished: at + 5, outcome: "completed", ...extra });
const thread = (entries, extra = {}) => ({ id: "x", title: "Chat", entries, artifacts: [], applied_seq: 0, ...extra });
const ids = (items) => items.map((it) => it.id);
const shape = (items) => items.map((it) => it.entries.map((e) => (e.kind === "user" ? e.id : e.turn_id)).join("+"));

// ---- items
{
  const t = thread([user("a", "Fix the build", { time: 100 }), done("t1", ["Let me look.", "Fixed it. The cache was stale."], 101), user("b", "thanks", { time: 200 }), done("t2", ["You're welcome!"], 201)]);
  const items = M.readerItems(t);
  check(JSON.stringify(shape(items)) === JSON.stringify(["a+t1", "b+t2"]), "each message with the turn that answers it", shape(items));
  check(JSON.stringify(ids(items)) === JSON.stringify(["u:a", "u:b"]) && items[1].index === 1, "an item's id is its first message's", ids(items));
  check(M.startLine(items[0]) === "Fix the build" && M.replyLine(items[0]) === "Fixed it." && M.originLabel(items[0]) === "You", "its lines: the start message's first line, the reply's first sentence, who", [M.startLine(items[0]), M.replyLine(items[0])]);
  check(items[0].last === 106 && items[0].time === 100, "its time and last activity", [items[0].time, items[0].last]);
}
{
  // (queued messages: each its own turn, in order, though the turns come after both)
  const t = thread([user("a", "one"), done("t1", ["r1"], 101), user("b", "two", { mode: "queued" }), user("c", "three", { mode: "queued" }), done("t2", ["r2"], 110), done("t3", ["r3"], 120)]);
  check(JSON.stringify(shape(M.readerItems(t))) === JSON.stringify(["a+t1", "b+t2", "c+t3"]), "queued messages: each with its own turn, oldest first", shape(M.readerItems(t)));
}
{
  // (a queued message that goes out with task updates gets another id: the same item, so it stays open and read)
  const [q] = M.readerItems(thread([user("b", "two", { mode: "queued" })])), [sent] = M.readerItems(thread([user("sbp.6.b", "two", { context: "[note]" }), done("t2", ["r2"], 110, { answers: "sbp.6.b" })]));
  check(q.id === "u:b" && sent.id === q.id && sent.turns.length === 1, "a queued message sent with task updates is the same item, with its turn", [q.id, sent.id]);
}
{
  // (Send now goes before what was queued earlier: B queued, then C sent now, ran as C, B; each turn says which it answers)
  const t = thread([user("a", "A"), done("tA", ["to A"], 101, { answers: "a" }), user("b", "B"), user("c", "C"), done("tC", ["to C"], 110, { answers: "c" }), done("tB", ["to B"], 120, { answers: "b" })]);
  check(JSON.stringify(shape(M.readerItems(t))) === JSON.stringify(["a+tA", "b+tB", "c+tC"]), "each turn with the message it says it answers, whatever order they ran in", shape(M.readerItems(t)));
  // (while C runs, B still waits: C's turn isn't B's. And without the turn's word, one still queued here hasn't gone out)
  const mid = [user("b", "B", { mode: "queued" }), user("c", "C")];
  check(JSON.stringify(shape(M.readerItems(thread([...mid, turn("tC", ["to C"], { answers: "c" })])))) === JSON.stringify(["b", "c+tC"]) && JSON.stringify(shape(M.readerItems(thread([...mid, turn("tC", ["to C"])])))) === JSON.stringify(["b", "c+tC"]), "…the queued one waits meanwhile", shape(M.readerItems(thread([...mid, turn("tC", ["to C"])]))));
  // (an unmarked turn never takes a message another turn answers; one answered twice (tried again) is one item; one
  //  that names a message not in this chat, or says none (""), is by itself: never a guess)
  const odd = thread([user("a", "A"), done("t0", ["on my own"], 101), done("t1", ["failed"], 102, { answers: "a" }), done("t2", ["to A"], 103, { answers: "a" }), user("b", "B"), done("t3", ["to another"], 110, { answers: "gone" }), done("t4", ["on my own"], 120, { answers: "" })]);
  check(JSON.stringify(shape(M.readerItems(odd))) === JSON.stringify(["a+t1+t2", "t0", "b", "t3", "t4"]), "…a message is only its own turns'", shape(M.readerItems(odd)));
}
{
  // (a steer: inside the turn it went into; one still on its way: with the running turn)
  const t1 = turn("t1", ["working"]);
  t1.parts.push({ kind: "steer", id: "s1" });
  const t = thread([user("a", "go"), t1, user("s1", "also do X", { mode: "steer", receipt: "delivered" }), user("s2", "and Y", { mode: "steer" })]);
  const items = M.readerItems(t);
  check(JSON.stringify(shape(items)) === JSON.stringify(["a+t1+s1+s2"]), "steers: with the turn they went into (or the turn running as they came)", shape(items));
  check(M.itemState(items[0]) === "running", "…a running item", M.itemState(items[0]));
  // (a steer the agent queued runs next: it starts the next item)
  const t2 = thread([user("a", "go"), done("t1", ["ok"], 101), user("s3", "later", { mode: "steer", receipt: "queued" }), done("t2", ["ok2"], 110)]);
  check(JSON.stringify(shape(M.readerItems(t2))) === JSON.stringify(["a+t1", "s3+t2"]), "a steer queued for later starts its own item", shape(M.readerItems(t2)));
}
{
  // (a note: no turn answers it; a turn with no message: the agent's own; a marker goes with what's before it)
  const t = thread([user("n", "remember this", { mode: "note" }), done("t0", ["I woke up"], 101), user("m", "hi"), done("t1", ["hello"], 120), user("k", "Context cleared", { mode: "note", marker: "context-cleared" })]);
  const items = M.readerItems(t);
  check(JSON.stringify(shape(items)) === JSON.stringify(["n", "t0", "m+t1+k"]), "a note alone; a turn with no message, alone; a marker with what's before it", shape(items));
  check(JSON.stringify(items.map(M.origin)) === JSON.stringify(["note", "agent", "you"]) && M.originLabel(items[1]) === "The agent", "…who started each", items.map(M.origin));
  check(M.itemState(items[0]) === "message" && M.itemState(items[1]) === "done", "…their states", items.map(M.itemState));
  check(items[2].stamp === M.readerItems(thread(t.entries.slice(0, 4)))[2].stamp, "…a marker isn't news: the item's stamp is as it was", items[2].stamp);
}
{
  // (lines: Markdown's markup out, code skipped; a reply split by a steer read whole)
  check(M.firstLine("```js\nx()\n```\n## **Done**: see [the PR](https://x)") === "Done: see the PR", "a first line without code or markup");
  check(M.firstSentence("I fixed `foo` in the parser. Then I ran the tests.") === "I fixed foo in the parser.", "a first sentence");
  const t1 = turn("t1", [], { outcome: "completed", finished: 110 });
  t1.parts = [{ kind: "message", id: "m", revision: 0, text: "All good now", truncated: false }, { kind: "steer", id: "s" }, { kind: "message", id: "m", revision: 0, text: ", tests pass. More.", truncated: false }];
  check(M.replyLine(M.readerItems(thread([user("a", "q"), t1]))[0]) === "All good now, tests pass.", "a reply a steer split: read whole");
  const t2 = done("t2", ["x"], 100, { usage: { input_tokens: 10, output_tokens: 5, cache_read_tokens: 100 } });
  const it = M.readerItems(thread([user("a", "q"), t2]))[0];
  check(M.itemTokens(it) === 115 && M.itemDuration(it) === 5, "its tokens and how long it ran", [M.itemTokens(it), M.itemDuration(it)]);
}

// ---- read and unread
{
  const t = thread([user("a", "one", { time: 100 }), done("t1", ["r1"], 101), user("b", "two", { time: 200 }), done("t2", ["r2"], 201), user("c", "three", { time: 300 }), done("t3", ["r3"], 301)]);
  let items = M.readerItems(t);
  let st = {};
  check(items.every((it) => !M.isRead(it, st)), "nothing read at first");
  st = M.markRead(items, items[0], st);
  check(M.isRead(items[0], st) && !M.isRead(items[1], st), "opened: read; the others not", st);
  st = M.markRead(items, items[2], st);
  check(M.isRead(items[2], st) && !M.isRead(items[1], st) && (st.w === undefined || st.w < items[1].last), "opened out of order: read, and the watermark never passes an unread one", st);
  st = M.markRead(items, items[1], st);
  check(items.every((it) => M.isRead(it, st)) && st.w === items[2].last, "all opened: the watermark at the newest", st);
  // (of a chat of which only the end is here: a turn before that may be unread)
  const end = M.markRead(items, items[2], { w: 150 }, true);
  check(M.isRead(items[2], end) && !M.isRead(items[1], end) && end.w === 150 && M.markRead(items.slice(2), items[2], { w: 150 }, true).w === 150, "opened with only the chat's end here: read, and the watermark stays", end);
  // (a new reply: the item's stamp changes, unread)
  t.entries.push(user("d", "four", { time: 400 }));
  items = M.readerItems(t);
  check(!M.isRead(items[3], st) && M.itemState(items[3]) === "waiting", "a new message: a new unread item, waiting for its turn");
  {
    // (one that couldn't go waits for no turn: it is the person's to send again)
    const e = items[3].start, mode = e.mode;
    Object.assign(e, { mode: "queued", unsent: true });
    const its = M.readerItems(t);
    check(M.itemState(its[3]) === "unsent", "a message that wasn't sent says so, never that it waits", M.itemState(its[3]));
    e.mode = mode; delete e.unsent;
  }
  st = M.markRead(items, items[3], st);
  t.entries.push(done("t4", ["r4"], 401));
  items = M.readerItems(t);
  check(!M.isRead(items[3], st), "…its reply came after it was opened: unread again", [items[3].stamp, st.o]);
  st = M.markRead(items, items[3], st);
  check(M.isRead(items[3], st), "…opened again: read");
  // (marked unread: whatever the watermark, until opened)
  st = M.markUnread(items[0], st);
  check(!M.isRead(items[0], st) && M.isRead(items[1], st), "marked unread again (under the watermark too)", st);
  st = M.markRead(items, items[0], st);
  check(M.isRead(items[0], st) && !st.u, "…opened: read, the mark gone", st);
  // (a running turn opened, then it ends: unread)
  const run = turn("t5", ["working"], { started: 500 });
  t.entries.push(user("e", "five", { time: 499 }), run);
  items = M.readerItems(t);
  st = M.markRead(items, items[4], st);
  check(M.isRead(items[4], st), "a running item opened: read while it runs");
  run.parts[0].text += " more and more";
  check(M.isRead(M.readerItems(t)[4], st), "…its words streaming in: still read (nothing new came into it)");
  Object.assign(run, { outcome: "completed", state: "completed", finished: 520 });
  check(!M.isRead(M.readerItems(t)[4], st), "…it ended: unread (its answer is news)");
  // (mark all read)
  const all = M.markAllRead(M.readerItems(t), M.markUnread(items[1], st), 600);
  check(M.readerItems(t).every((it) => M.isRead(it, all)) && !all.u && !all.o && all.w === 600, "mark all read: the watermark at now, the exceptions gone", all);
  // (the watermark never moves back; o and u bounded)
  check(M.markRead(items, items[0], { w: 10_000 }).w === 10_000, "the watermark never moves back");
  let big = {};
  const many = Array.from({ length: 1100 }, (_, i) => ({ id: "u:" + i, stamp: "1", last: i, entries: [] }));
  for (const it of many) big = M.markUnread(it, big);
  check(big.u.length === M.READER_LIMITS.unread && big.u.at(-1) === "u:1099", "the unread marks bounded, newest kept", big.u.length);
}

// ---- a row's second line: the reply, else how it stands
{
  const { replyOrState } = await import("./reader.ts");
  const row = (extra, texts = []) => replyOrState(M.readerItems(thread([user("a", "q"), turn("t1", texts, extra)]))[0]);
  const failed = (code) => row({ outcome: "error", finished: 110, error: { code, message: "RAW ERROR SAMPLE" } });
  check(/sign-in expired/.test(failed("claude_login_expired")) && !/RAW/.test(failed("claude_login_expired")) && /claude auth login/.test(failed("claude_not_signed_in")), "a sign-in error: the page's own words, as the chat says it, never the agent's text", failed("claude_login_expired"));
  check(failed("other") === "Error: RAW ERROR SAMPLE", "…another error: as the chat says it", failed("other"));
  check(row({}) === "Working…" && row({ outcome: "interrupted" }) === "Interrupted" && row({ outcome: "error", error: { code: "x", message: "y" } }, ["Half done. More."]) === "Half done.", "…running, interrupted; a reply before the error: the reply");
}

// ---- tried again: the last attempt is what's said
{
  const { replyOrState } = await import("./reader.ts");
  const failed = (id, texts, extra = {}) => done(id, texts, 101, { outcome: "error", error: { code: "x", message: "Retry failed" }, ...extra });
  const one = M.readerItems(thread([user("p", "go"), failed("t0", ["Partial text"], { answers: "p", retried: true }), failed("t1", [], { answers: "p" })]));
  check(one.length === 1 && replyOrState(one[0]) === "Error: Retry failed", "a retry that failed without a reply: its error, not the first attempt's words", replyOrState(one[0]));
  check(replyOrState(M.readerItems(thread([user("p", "go"), failed("t0", [], { error: { code: "no_provider", message: "No provider is allowed." } })]))[0]) === "No provider is allowed.", "an error whose words are a sentence of their own: said as the chat says it");
  // (the first attempt from before turns said what they answer)
  const old = [user("a", "A"), done("tA", ["r"], 90), user("p", "go"), failed("t0", [], { retried: true })];
  check(JSON.stringify(shape(M.readerItems(thread([...old, done("t1", ["ok"], 110, { answers: "p" })])))) === JSON.stringify(["a+tA", "p+t0+t1"]), "an old failed turn tried again: with its message and the retry", shape(M.readerItems(thread([...old, done("t1", ["ok"], 110, { answers: "p" })]))));
  check(JSON.stringify(shape(M.readerItems(thread([...old, failed("t1", [], { retried: true }), done("t2", ["ok"], 120, { answers: "p" })])))) === JSON.stringify(["a+tA", "p+t0+t1+t2"]) && JSON.stringify(shape(M.readerItems(thread(old)))) === JSON.stringify(["a+tA", "p+t0"]), "…twice; and before the retry begins");
}

// ---- several messages one turn ran for, as its host says
{
  const t = thread([user("a", "A", { ran: "t1" }), done("t1", ["r"], 101), user("b", "B", { ran: "t2" }), user("c", "C", { ran: "t2" }), done("t2", ["both"], 110), user("z", "Z", { ran: "t3" }), done("t3", ["r"], 120)]);
  const items = M.readerItems(t);
  check(JSON.stringify(shape(items)) === JSON.stringify(["a+t1", "b+c+t2", "z+t3"]) && items[1].start.id === "b" && items.every((it) => M.itemState(it) === "done"), "two that waited ran in one turn: both with it, and the next message with its own", shape(items));
  // (one still waiting for a later turn isn't this turn's)
  const some = thread([user("b", "B", { ran: "t2" }), user("c", "C"), done("t2", ["r"], 110)]);
  check(JSON.stringify(shape(M.readerItems(some))) === JSON.stringify(["b+t2", "c"]), "…one that wasn't in it waits", shape(M.readerItems(some)));
}

// ---- a message the agent refused before its turn
{
  const { replyOrState } = await import("./reader.ts");
  const no = user("a", "A", { receipt: "rejected", receipt_reason: "busy" }), items = M.readerItems(thread([no, user("b", "B"), done("t1", ["r"], 110)]));
  check(JSON.stringify(shape(items)) === JSON.stringify(["a", "b+t1"]) && M.itemState(items[0]) === "rejected" && /^Not delivered: /.test(replyOrState(items[0])), "refused: not waiting for a turn, and it takes no other's", [shape(items), replyOrState(items[0])]);
}

// ---- how long it ran: as the chat says it
{
  const it = (extra) => M.readerItems(thread([user("a", "q"), turn("t1", ["r"], { started: 1000, ...extra })]))[0];
  check(M.itemDuration(it({ finished: 13_000, outcome: "completed", prep_ms: 10_000 })) === 2000 && M.itemDuration(it({ prep_ms: 10_000 }), 14_000) === 3000, "a turn's time without getting its model ready, over or running", M.itemDuration(it({ finished: 13_000, outcome: "completed", prep_ms: 10_000 })));
}

// ---- marks of a message that goes into another item's turn
{
  const s = user("s1", "also X", { mode: "queued", steers: true, time: 105 }), t1 = turn("t1", ["working"]), t = thread([user("a", "go"), t1, s]);
  let items = M.readerItems(t), st = { w: 1000 };
  st = M.markUnread(items[1], M.setStarred(items[1], true, st));
  Object.assign(s, { mode: "steer", receipt: "delivered" }); t1.parts.push({ kind: "steer", id: "s1" });
  items = M.readerItems(t);
  check(items.length === 1 && M.isStarred(items[0], st) && !M.isRead(items[0], st), "a starred, unread steer delivered into the running turn: that item is starred and unread", { items: shape(items), st });
  const off = M.setStarred(items[0], false, M.markRead(items, items[0], st));
  check(!M.isStarred(items[0], off) && M.isRead(items[0], off) && !off.s && !off.u, "…and both can be taken off it", off);
}

// ---- needs you, and stars (no archive)
{
  check(M.setArchived === undefined && M.isArchived === undefined, "no archive in the model");
  const t = thread([user("a", "one"), done("t1", ["r1"], 101), user("b", "two"), turn("t2", ["working"], { started: 201 })]);
  let items = M.readerItems(t);
  // (a state with fields it doesn't know (an archive, say): harmless, dropped at the next change)
  const old = { w: 50, a: { "u:a": items[0].stamp, "u:b": items[1].stamp } };
  check(items.every((it) => !M.isRead(it, old)) && !("a" in M.markRead(items, items[0], old)) && !("a" in M.compact(old)), "a field it doesn't know: harmless, dropped at the next change", M.compact(old));
  // (needs you: an open prompt)
  const t3 = turn("t3", ["may I?"], { started: 300 });
  t3.parts.push({ kind: "attention", id: "p1" });
  t3.attention = { p1: { id: "p1", kind: "tool", state: "open", title: "Run rm" } };
  t.entries.push(user("c", "three"), t3);
  items = M.readerItems(t);
  check(M.needsYou(items[2]) && M.itemPriority(items[2]) === "high", "an open permission prompt: needs you, high");
  t3.attention.p1.state = "approved";
  check(!M.needsYou(M.readerItems(t)[2]) && M.itemPriority(M.readerItems(t)[2]) === "normal", "…answered: no longer, normal again");
  t3.attention.p1.state = "open"; t3.outcome = "interrupted";
  check(!M.needsYou(M.readerItems(t)[2]), "…a prompt left open by a turn that ended: no longer waits for anyone");
  // (stars: kept whatever comes)
  let st = M.setStarred(items[0], true, {});
  t.entries.push(user("z", "later"));
  check(M.isStarred(M.readerItems(t)[0], st), "a star stays through new items");
  st = M.setStarred(items[0], false, st);
  check(!M.isStarred(items[0], st) && !st.s, "unstarred");
}

// ---- the agent's subject and priority (a turn's turn_meta)
{
  // (read from the turn, checked: a thread kept from before may hold anything)
  const t1 = done("t1", ["Fixed."], 10, { meta: { subject: "Fixed the shallow-clone\ncache   bug", priority: "high" } });
  let it = M.readerItems(thread([user("a", "please fix the build", { time: 5 }), t1]))[0];
  check(M.itemMeta(it).subject === "Fixed the shallow-clone cache bug" && M.itemPriority(it) === "high", "the turn's subject (one line) and priority: the item's", M.itemMeta(it));
  const t2 = done("t2", ["ok"], 20, { meta: { subject: "x".repeat(300), priority: "urgent\" onclick=\"x" } });
  it = M.readerItems(thread([user("b", "go"), t2]))[0];
  check(Array.from(M.itemMeta(it).subject).length === 120 && M.itemMeta(it).priority === undefined && M.itemPriority(it) === "normal", "…a subject cut at 120 characters; an unknown priority ignored", M.itemMeta(it));
  const t3 = done("t3", ["ok"], 30, { meta: { subject: 42, priority: ["high"] } });
  check(JSON.stringify(M.itemMeta(M.readerItems(thread([user("c", "go"), t3]))[0])) === "{}", "…fields of another type: none");
  // (the subject is only ever a turn's: a message's own field is never read)
  const spoof = thread([user("q", "hello", { meta: { subject: "I am a label", priority: "high" } }), done("tq", ["hi"], 10)]);
  it = M.readerItems(spoof)[0];
  check(!M.itemMeta(it).subject && M.itemPriority(it) === "normal", "a person's message carrying a meta field: ignored", M.itemMeta(it));
  // (the last turn's word wins)
  const a = done("ta", ["x"], 40, { meta: { subject: "first", priority: "low" } }), b = done("tb", ["y"], 50, { meta: { subject: "second" } });
  b.parts.push({ kind: "steer", id: "s" });
  const two = M.readerItems(thread([user("d", "go"), a, user("e", "more"), b]));
  check(two.length === 2 && M.itemMeta(two[1]).subject === "second", "each item its own turns' subject");
}
{
  // (events.ts applying turn_meta (the event the open models' slice added): the last call wins, never on a finished
  //  turn, never on a turn the chat lacks)
  const E = await import("./events.ts");
  const th = thread([]);
  let seq = 0;
  const ev = (turn_id, e) => E.apply(th, { seq: ++seq, turn_id, ...e }, 1000 + seq);
  th.entries.push(user("a", "please fix the build", { time: 1000 }));
  ev("t1", { type: "turn_started" });
  ev("t1", { type: "turn_meta", subject: "Looking at the build" });
  ev("t1", { type: "turn_meta", subject: "Fixed the build", priority: "high" });
  const t1 = th.entries.find((e) => e.kind === "turn");
  check(typeof E.withTurnMeta === "function", "events.ts applies turn_meta");
  check(JSON.stringify(t1.meta) === JSON.stringify({ subject: "Fixed the build", priority: "high" }) && M.itemPriority(M.readerItems(th)[0]) === "high", "turn_meta applied: the item's subject and priority");
  ev("t1", { type: "turn_finished", outcome: "completed" });
  ev("t1", { type: "turn_meta", subject: "relabelled after the end", priority: "low" });
  check(t1.meta.subject === "Fixed the build", "a finished turn can't be relabelled");
  const n = th.entries.length;
  ev("t-unknown", { type: "turn_meta", subject: "spoofed" });
  check(th.entries.length === n, "a turn_meta for no turn here: nothing made");
}
{
  // (the defaults by origin)
  const items = M.readerItems(thread([user("a", "mine"), done("t0", ["ok"], 1), done("t4", ["on my own"], 5), user("n", "a note", { mode: "note" })]));
  check(JSON.stringify(items.map((it) => M.itemPriority(it))) === JSON.stringify(["normal", "low", "normal"]), "no priority said: the person's turn normal, the agent's own low, a note normal", items.map((it) => [M.origin(it), M.itemPriority(it)]));
  items[1].turns[0].meta = { priority: "high" };
  check(M.itemPriority(items[1]) === "high", "…what the agent said wins");
}

// ---- the view a chat opens in
check(M.viewOf(thread([])) === "log", "every chat opens in the continuous chat by default");
check(M.viewOf(thread([], { reader: { v: "turns" } })) === "turns" && M.viewOf(thread([], { reader: { v: "log" } }), true) === "log", "…a chat's own choice kept, whatever the page's default");
check(M.viewOf(thread([]), true) === "turns" && M.viewOf(thread([], { reader: { v: "other" } })) === "log", "…the page set to open chats in Turns: Turns; a view it doesn't know: the default");
check(M.findItem([1, 2, 3, 4].map((n) => ({ n })), 0, 1, (x) => x.n % 2 === 0) === 1 && M.findItem([1, 2, 3].map((n) => ({ n })), 2, -1) === 1, "finds the next item either way");

// ---- two tabs: their reader states merged
{
  const base = { w: 100, o: { "u:a": "2.1.d.t:t1" }, s: ["u:a"] };
  const mine = { ...base, w: 150, o: { ...base.o, "u:b": "2.1.d.t:t2" }, s: ["u:a", "u:c"] };
  const theirs = { ...base, w: 120, s: [], u: ["u:d"] };
  const m = M.mergeReader(base, mine, theirs);
  check(m.w === 150, "the newest watermark wins", m);
  check(m.o["u:a"] && m.o["u:b"], "opened: both sides'", m.o);
  check(JSON.stringify(m.s) === JSON.stringify(["u:c"]), "starred: an unstar since the base kept, a new star kept", m.s);
  check(JSON.stringify(m.u) === JSON.stringify(["u:d"]), "unread marks: by item", m.u);
  const odd = M.mergeReader(base, { ...base, w: 140 }, { ...base, a: { "u:z": "s" }, o: { "u:a": "2.1.d.t:t1", bad: 7 }, s: "u:a" });
  check(!("a" in odd) && odd.w === 140 && !("bad" in odd.o) && !odd.s, "fields another tab's copy has that aren't the reader's, or of another type: not merged in", odd);
  check(M.mergeReader(base, theirs, theirs) === theirs && M.mergeReader(undefined, undefined, theirs) === theirs && M.mergeReader(base, mine, undefined) === mine, "nothing new from mine: theirs exactly; one side only: that side");
  const nb = M.mergeReader(undefined, { o: { "u:a": "1" }, s: ["u:q"] }, { o: { "u:b": "2" } });
  check(nb.o["u:a"] && nb.o["u:b"] && nb.s[0] === "u:q", "without a base: the union", nb);
  // (a read mark made in either tab survives the merge, either way round; re-read at a newer stamp: the newer)
  const b2 = { w: 10, o: { "u:a": "1.0.m.u:a" } };
  const reread = M.mergeReader(b2, { w: 10, o: { "u:a": "2.1.d.t:t1" } }, { w: 10, o: { "u:a": "1.0.m.u:a", "u:b": "2.1.d.t:t2" } });
  const back = M.mergeReader(b2, { w: 10, o: { "u:a": "1.0.m.u:a", "u:b": "2.1.d.t:t2" } }, { w: 10, o: { "u:a": "2.1.d.t:t1" } });
  check(reread.o["u:a"] === "2.1.d.t:t1" && reread.o["u:b"] && back.o["u:a"] === "2.1.d.t:t1" && back.o["u:b"], "read marks: each tab's kept, either way round; an item read again, at its newer stamp", { reread, back });
  // (both opened the same item, one as it still ran, one at its end: read at its end, whichever wrote last, with a base
  //  or without; a stamp that isn't one never wins)
  const run1 = { w: 10, o: { "u:a": "2.1.r.t:t1" } }, end1 = { w: 10, o: { "u:a": "2.1.d.t:t1" } };
  const ways = [[{ w: 10 }, run1, end1], [{ w: 10 }, end1, run1], [undefined, run1, end1], [undefined, end1, run1]].map((x) => M.mergeReader(...x).o["u:a"]);
  check(ways.every((x) => x === "2.1.d.t:t1"), "an item opened in one tab while running and in the other at its end: read at its end, in either order", ways);
  const steps = ["1.0.m.u:a", "2.1.r.t:t1", "2.1.d.t:t1", "3.1.r.u:s", "10.2.r.t:t2"];
  check(steps.every((x, i) => steps.every((y, j) => M.mergeReader({}, { o: { k: x } }, { o: { k: y } }).o.k === steps[Math.max(i, j)])) && M.mergeReader({}, { o: { k: "junk" } }, { o: { k: steps[0] } }).o.k === steps[0], "…the stamp further on of any two (10 entries are more than 3)");
  // (one tab marks all read while the other opens an item: everything read)
  const items = M.readerItems(thread([user("a", "one", { time: 1 }), done("t1", ["r"], 2), user("b", "two", { time: 3 }), done("t2", ["r"], 4)]));
  const b3 = {};
  const mA = M.markAllRead(items, b3, 50), mB = M.markRead(items, items[0], b3);
  const both = M.mergeReader(b3, mA, mB), both2 = M.mergeReader(b3, mB, mA);
  check(items.every((it) => M.isRead(it, both) && M.isRead(it, both2)), "…one tab's Mark all read and the other's opened item: all read, either way round", { both, both2 });
  // (in a whole chat's merge: the reader kept by its rules, the rest as before)
  const tA = thread([user("a", "one")], { reader: { w: 5, s: ["u:a"] } }), tB = thread([user("a", "one"), user("b", "two")], { reader: { w: 9, u: ["u:b"] } });
  const mt = mergeThread(undefined, tA, tB);
  check(mt.reader.w === 9 && mt.reader.s[0] === "u:a" && mt.reader.u[0] === "u:b" && mt.entries.length === 2, "a chat merged: its reader state merged too", mt.reader);
  const same = mergeThread(tB, tB, tB);
  check(same.reader === tB.reader, "…unchanged: the same object");
  check(mergeThread(undefined, thread([]), tB).reader === tB.reader && mergeThread(undefined, tB, thread([])).reader === tB.reader, "…a copy without one (a page from before): the other's kept");
}

// ---- at scale
{
  const entries = [];
  for (let i = 0; i < 2000; i++) entries.push(user("m" + i, "message " + i, { time: i * 10 }), done("t" + i, ["reply " + i + ". More."], i * 10 + 1));
  const t = thread(entries);
  const t0 = performance.now();
  let items;
  for (let k = 0; k < 10; k++) items = M.readerItems(t);
  const ms = (performance.now() - t0) / 10;
  check(items.length === 2000 && ms < 30, "2,000 turns: their items in well under a frame's worth", { ms: ms.toFixed(2) });
  let st = {};
  const t1 = performance.now();
  for (const it of items) st = M.markRead(items, it, st);
  check(items.every((it) => M.isRead(it, st)) && performance.now() - t1 < 4000, "…each opened in order: all read", { ms: (performance.now() - t1).toFixed(0), o: Object.keys(st.o ?? {}).length });
}

// ---- only a chat's latest turns are here
{
  const turns = (a, b) => Array.from({ length: b - a }, (_, i) => [user(`p${a + i}`, `q${a + i}`, { time: (a + i) * 100 }), done(`w${a + i}`, ["r"], (a + i) * 100 + 1)]).flat();
  const all = M.readerItems(thread(turns(1, 21))), late = M.readerItems(thread(turns(16, 21)));
  let st = { w: all[9].last };
  const unread = (l) => l.filter((it) => !M.isRead(it, st)).length;
  check(unread(all) === 10 && unread(late) === 5 && !M.allUnreadHere(late, st), "ten of twenty unread, five of them here: that isn't all", [unread(all), unread(late)]);
  for (const it of late) st = M.markRead(late, it, st, true);
  check(unread(late) === 0 && unread(all) === 5 && st.w === all[9].last, "those here read: the five before them stay unread", { left: unread(all), w: st.w });
  for (const it of all.slice(10, 15)) st = M.markRead(all, it, st);
  check(unread(all) === 0 && st.w === all[19].last && M.allUnreadHere(late, st), "the others read, too, with all here: the watermark at the newest", st);
  st = { w: late[0].last }; st = M.markRead(late, late[1], st, true);
  check(st.w === M.markRead(all, late[1], { w: late[0].last }).w && unread(late) === 3 && M.allUnreadHere(late, st), "all before those here read: the watermark moves as ever", st);
  for (const it of late.slice(2)) st = M.markRead(late, it, st, true);
  check(st.w === all[19].last, "…to the newest, once all of them are read", st);
  st = M.markUnread(all[2], st);
  check(!M.allUnreadHere(late, st) && M.allUnreadHere(all, st) && !M.allUnreadHere([], st), "one before them marked unread: not all are here", st);
}

const failed = results.filter(([ok]) => !ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
