// ci: web-runner order=373 runner=bun
// The Agents page's chats as kept by several tabs of one browser (web/workspace/agent-chat/thread-store.ts and
// thread-merge.ts), apart from any page: two copies of a chat merged (every message and turn of both, in order, each
// turn as far on as either has it; the chat's own fields three ways), and tabs sharing one store: a stale tab's write
// never loses what another wrote, a deletion stays, the old single key read once and removed (or, with keepLegacy, merged
// and left in place), a write that fails keeps
// everything in memory, and a tab that goes away leaves its last changes in a journal the next page merges. The Turns
// view's read marks (a chat's `reader`) are merged by their own rules: none made in either tab is lost.
//   bun web/workspace/agent-chat/test-thread-store.mjs
const { mergeThread, mergeEntries, putRuns, runsOf } = await import("./thread-merge.ts");
const { ChatStore, broadcastChannel, memoryBackend, LEGACY_KEY, JOURNAL_PREFIX, INDEX_KEY, LIVE_PREFIX, MAX_WAIT_MS } = await import("./thread-store.ts");
const { mergeSeq } = await import("./thread-merge.ts");

const results = [];
const check = (ok, what, detail) => { results.push([!!ok, what]); if (!ok) console.log("FAIL", what, JSON.stringify(detail)?.slice(0, 700)); };

// (each made a little after the one before it, as a person and an agent do)
let at = 1;
const user = (id, text, extra = {}) => ({ kind: "user", id, text, mode: "sent", time: at++, ...extra });
const turn = (turn_id, texts, extra = {}) => ({ kind: "turn", turn_id, state: extra.outcome ?? "running", parts: texts.map((t, i) => ({ kind: "message", id: `${turn_id}-m${i}`, revision: 0, text: t, truncated: false })), tools: {}, attention: {}, started: at++, ...extra });
const thread = (id, entries, extra = {}) => ({ id, title: "Chat", entries, artifacts: [], applied_seq: 0, ...extra });
const clone = (x) => JSON.parse(JSON.stringify(x));
const shape = (t) => t.entries.map((e) => (e.kind === "user" ? "u:" + e.text : "t:" + e.turn_id + "(" + e.parts.length + (e.outcome ? "," + e.outcome : "") + ")"));
const texts = (t) => t.entries.filter((e) => e.kind === "user").map((e) => e.text);

// ---- merging two copies of one chat
{
  // (a stale copy (it never saw the second exchange) merged with the full one, either way round: nothing lost, in order)
  const full = thread("x", [user("u1", "one"), turn("t1", ["a1"], { outcome: "completed" }), user("u2", "two"), turn("t2", ["a2"], { outcome: "completed" })], { agent_seq: 9, agent_instance: "I" });
  const stale = thread("x", [user("u1", "one"), turn("t1", ["a1"])], { agent_seq: 3, agent_instance: "I" });
  const m1 = mergeThread(undefined, stale, full), m2 = mergeThread(undefined, full, stale);
  check(JSON.stringify(shape(m1)) === JSON.stringify(["u:one", "t:t1(1,completed)", "u:two", "t:t2(1,completed)"]), "a stale copy merged with the full one: every entry, in order, each turn its further copy", shape(m1));
  check(JSON.stringify(shape(m2)) === JSON.stringify(shape(m1)), "…the same either way round", shape(m2));
  check(m1.agent_seq === 9 && m2.agent_seq === 9 && m1.agent_instance === "I", "…the agent's log cursor the further one", [m1.agent_seq, m2.agent_seq]);
  {
    // (an open model's working folder: its name, the clear it was named at, the folders before it and the files opened
    //  again are one copy's, never some of each. Changed in both at one clear: the same one, whichever tab asks)
    const line = (id) => user(id, "Context cleared", { mode: "note", marker: "context-cleared" }), es = [user("u1", "one"), line("c1"), line("c2")];
    const F = (omFolder, omFolderAt, omOld, omBack) => ({ ...(omFolder ? { omFolder } : {}), ...(omFolderAt === undefined ? {} : { omFolderAt }), ...(omOld ? { omOld } : {}), ...(omBack ? { omBack } : {}) });
    const f0 = F("/A/one", "", []), f1 = F("/A/two", "c1", ["/A/one"]), f2 = F("/A/three", "c2", ["/A/one", "/A/two"]), f1b = F("/A/two", "c1", ["/A/one"], { at: "c1", paths: ["/A/one/x"] }), other = F("/A/four", "c1", ["/A/one", "/A/0"]);
    const folderOf = (t) => F(t.omFolder, t.omFolderAt, t.omOld, t.omBack), T = (f) => thread("x", es, f), fm = (b, m, t) => folderOf(mergeThread(b && T(b), T(m), T(t)));
    // (the folder that lost is one of the old ones: after the clear the model isn't told of it, whichever copy named it)
    const want = [["only mine changed", f0, f1, f0, f1], ["only theirs changed", f0, f0, f1b, f1b], ["both: the later clear's, mine", f0, f2, f1, f2], ["both: the later clear's, theirs", f0, f1, f2, f2], ["both at one clear, mine", f0, other, f1, F("/A/two", "c1", ["/A/0", "/A/four", "/A/one"])], ["both at one clear, theirs", f0, f1, other, F("/A/two", "c1", ["/A/0", "/A/four", "/A/one"])], ["…each with an old one the other lacks", f0, other, F("/A/two", "c1", ["/A/one", "/A/5"]), F("/A/two", "c1", ["/A/0", "/A/5", "/A/four", "/A/one"])], ["no base: the later clear's", null, f2, f1, f2], ["no base, one clear, mine", null, other, f1, F("/A/two", "c1", ["/A/0", "/A/four", "/A/one"])], ["no base, one clear, theirs", null, f1, other, F("/A/two", "c1", ["/A/0", "/A/four", "/A/one"])], ["no base, theirs has none", null, f1, {}, f1], ["mine took it away, theirs as it was", f1, {}, f1, F(undefined, undefined, ["/A/one", "/A/two"])]];
    const off = want.filter(([, b, m, t, w]) => JSON.stringify(fm(b, m, t)) !== JSON.stringify(w)).map(([n, b, m, t]) => [n, fm(b, m, t)]);
    check(off.length === 0, "an open model's working folder and what goes with it: from one copy, the other's folder among the old ones", off);
    // (but the files opened again since the last clear: both copies', whichever's folder it is, each once)
    const b = (at, ...paths) => ({ at, paths }), g = F("/A/three", "c2", ["/A/one", "/A/two"], b("c2", "/A/one/x")), h = F("/A/two", "c1", ["/A/one"], b("c2", "/A/two/y", "/A/one/x")), k = F("/A/two", "c1", ["/A/one"]);
    const backs = [[k, g, h, ["/A/two/y", "/A/one/x"]], [k, h, g, ["/A/two/y", "/A/one/x"]], [k, f2, h, h.omBack.paths], [k, h, f2, h.omBack.paths], [null, f2, h, h.omBack.paths], [k, F("/A/three", "c2", ["/A/one"], b("c1", "/A/one/z")), h, h.omBack.paths]];
    const bad = backs.map(([o, m, t, w]) => [fm(o, m, t), w]).filter(([r, w]) => r.omFolder !== "/A/three" && r.omFolderAt !== "c1" || JSON.stringify(r.omBack) !== JSON.stringify(b("c2", ...w)));
    check(bad.length === 0, "…the files opened again since the last clear: both copies'", bad);
  }
  // (each copy has messages the other lacks: all of them, each after what it followed)
  const u1 = user("u1", "one"), a2 = user("a2", "from A"), started = at++;
  const a = thread("x", [u1, a2, turn("t1", ["x"], { started })]);
  const b = thread("x", [u1, turn("t1", ["x", "y"], { started }), user("b3", "from B")]);
  const m = mergeThread(undefined, a, b);
  check(JSON.stringify(shape(m)) === JSON.stringify(["u:one", "u:from A", "t:t1(2)", "u:from B"]), "each copy's own messages kept, each where it was", shape(m));
  check(m.entries.filter((e) => e.kind === "turn").length === 1, "…a turn both have, once");
  // (a turn: finished beats running; else more parts; a steer drawn inside only the smaller copy stays inside)
  const run = turn("t1", ["a", "b", "c"]), done = turn("t1", ["a"], { outcome: "interrupted" });
  check(mergeEntries([run], [done])[0].outcome === "interrupted" && mergeEntries([done], [run])[0].outcome === "interrupted", "a finished turn beats a running copy of it");
  const withSteer = turn("t1", ["a"]); withSteer.parts.push({ kind: "steer", id: "s1" });
  const longer = turn("t1", ["a", "b", "c"]);
  const ms = mergeEntries([longer], [withSteer])[0];
  check(ms.parts.length === 4 && ms.parts.some((p) => p.kind === "steer" && p.id === "s1") && ms.parts[1].kind === "steer", "the further turn, with the steer the other copy drew inside it, where it went in", ms.parts.map((p) => p.kind + ":" + (p.id ?? "")));
  // (the person's message: its further copy (a final receipt, sent after queued))
  const q = mergeEntries([user("s", "go", { mode: "queued" })], [user("s", "go", { mode: "sent" })])[0];
  const r = mergeEntries([user("s", "st", { mode: "steer", receipt: "delivered" })], [user("s", "st", { mode: "steer", receipt: "steering" })])[0];
  check(q.mode === "sent" && r.receipt === "delivered", "a message's further copy: sent over queued, delivered over steering", [q.mode, r.receipt]);
  // (a queued message that went out with task updates in front of it has a new id then (preface.ts): still one message,
  //  the copy sent, under the id the agent knows, whichever copy is merged into which, also where both say sent)
  const out = user("sbp.6.s", "go", { context: "[note]" });
  for (const mode of ["queued", "sent"]) for (const [a, b] of [[user("s", "go", { mode }), out], [out, user("s", "go", { mode })]]) {
    const one = mergeEntries([a], [b]);
    check(one.length === 1 && one[0].id === "sbp.6.s" && one[0].mode === "sent" && one[0].context === "[note]", `a message sent with task updates, and a copy of it still ${mode} under its first id: one message, as it went out`, one);
  }
  // (the chat's own fields, three ways: renamed in one copy since the base, kept; pinned in the other, kept)
  const base = thread("x", [user("u1", "one")], { title: "Old" });
  const mine = { ...clone(base), title: "Renamed here" }, theirs = { ...clone(base), pinned: true, entries: [user("u1", "one"), user("u2", "two")] };
  const f = mergeThread(base, mine, theirs);
  check(f.title === "Renamed here" && f.pinned === true && texts(f).join() === "one,two", "the chat's fields three ways: each side's own change kept", { title: f.title, pinned: f.pinned });
  const f2 = mergeThread(base, clone(base), { ...clone(base), title: "Renamed there" });
  check(f2.title === "Renamed there", "…a field only the other side changed: theirs", f2.title);
  // (its tabs: one closed here since the base stays closed; one opened there is kept)
  const art = (id) => ({ id, kind: "code", title: id, body: "", turn_id: "" });
  const b3 = thread("x", [], { artifacts: [art("k"), art("gone")] });
  const f3 = mergeThread(b3, { ...clone(b3), artifacts: [art("k")] }, { ...clone(b3), artifacts: [art("k"), art("gone"), art("new")] });
  check(f3.artifacts.map((a) => a.id).join() === "k,new", "a tab closed here stays closed, one opened there is kept", f3.artifacts.map((a) => a.id));
  check(mergeThread(undefined, thread("x", [], { persons: 1 }), thread("x", [], { agent: true })).persons === 1 && mergeThread(undefined, thread("x", []), thread("x", [], { agent: true })).agent === true, "complete if either copy is; a real agent's if either says so");
}

// ---- what the session keeps with a chat: its place in the agent's log, what it lacks of it, its queue, messages not sent
{
  const run = (n, extra = {}) => ({ agent: true, agent_instance: "I", agent_since: 5, agent_seq: n, ...extra });
  const running = (texts, extra) => turn("t1", texts, extra);
  // (a turn still running: by the agent's own numbers)
  const long = thread("x", [user("u1", "one"), running(["a", "b", "c"], { seq: 4 })], run(4)), short = thread("x", [user("u1", "one"), running(["a"], { seq: 7 })], run(7));
  const count = (t) => t.entries.find((e) => e.kind === "turn").parts.length;
  check(count(mergeThread(undefined, long, short)) === 1 && count(mergeThread(undefined, short, long)) === 1, "a turn still running: the copy further on in the agent's log, not the longer", [count(mergeThread(undefined, long, short)), count(mergeThread(undefined, short, long))]);
  const lost = (v) => thread("x", [user("u1", "one"), running(["a"], { outcome: "interrupted", left: true, seq: 3, v })], run(3)), on = thread("x", [user("u1", "one"), running(["a", "b", "c"], { seq: 4, v: 2 })], run(4));
  const m = mergeThread(undefined, on, lost(1)).entries[1], n = mergeThread(undefined, on, lost(3)).entries[1];
  check(!m.outcome && m.parts.length === 3, "a turn said to run since a tab found it left does", m);
  check(n.outcome === "interrupted" && n.left && n.parts.length === 3, "…one found left since is, with the text of the copy that has more", n);
  const ended = mergeThread(undefined, lost(9), thread("x", [user("u1", "one"), running(["a", "b"], { outcome: "completed", seq: 5 })], run(5))).entries[1];
  check(ended.outcome === "completed" && !ended.left && ended.parts.length === 2, "…and the agent's own end is its end, whatever a tab found", ended);
  // (what is lacking of the log)
  const gap = { after: 2, turns: [{ id: "t1", last: 6 }] };
  const holed = thread("x", [user("u1", "one"), running(["a", "z"])], run(6, { agent_gap: gap })), full = thread("x", [user("u1", "one"), running(["a", "b", "c", "z"])], run(6));
  check(mergeThread(undefined, holed, full).agent_gap === undefined && count(mergeThread(undefined, holed, full)) === 4, "a gap is closed by a copy without it, with that copy's turn", mergeThread(undefined, holed, full));
  const behind = mergeThread(undefined, holed, thread("x", [user("u1", "one"), running(["a"])], run(3)));
  check(behind.agent_gap?.after === 3 && behind.agent_seq === 6 && behind.agent_gap.turns[0]?.last === 6 && count(behind) === 2, "…and is as short as either copy has it", behind.agent_gap);
  // (two runs of the agent: the one begun later, whichever side; the one this tab is connected to)
  const old = thread("x", [user("u1", "one")], run(9)), later = thread("x", [user("u1", "one")], run(2, { agent_instance: "J", agent_since: 8 }));
  check([mergeThread(undefined, old, later), mergeThread(undefined, later, old)].every((t) => t.agent_instance === "J" && t.agent_seq === 2 && t.agent_since === 8), "of two runs of the agent, the later, with its own place in its log");
  check([mergeThread(undefined, old, later), mergeThread(undefined, later, old)].every((t) => t.agent_runs?.I.agent_seq === 9), "…and the earlier one's place in its own, for a tab connected to that");
  // (the queue: a message waits only while neither copy has sent it or left it to the person)
  const q = (id, extra) => user(id, id, { mode: "queued", ...extra });
  const base = thread("x", [q("a"), q("b"), q("c")], { queue: ["a", "b", "c"] });
  const sent = mergeThread(base, clone(base), thread("x", [user("a", "a"), q("b", { unsent: true }), q("c"), q("d")], { queue: ["c", "d"] }));
  check(sent.queue?.join() === "c,d" && sent.entries[0].mode === "sent" && sent.entries[1].unsent, "a message sent, or marked not sent, in one copy waits in neither; the rest wait, once", sent);
  const again = mergeThread(thread("x", [q("a", { unsent: true })]), thread("x", [q("a", { v: 1 })], { queue: ["a"] }), thread("x", [q("a", { unsent: true })]));
  check(!again.entries[0].unsent && again.queue?.join() === "a", "one the person sent again since the base waits", again);
  // (tried again in one copy: in both)
  check(mergeThread(undefined, thread("x", [turn("t1", ["a"], { outcome: "error", retried: true })]), thread("x", [turn("t1", ["a"], { outcome: "error" })])).entries[0].retried === true, "a turn tried again in one copy is so in the merge");
}

// ---- tabs sharing one store
function kv() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { if (kv.full && String(v).length > kv.full) { const e = new Error("full"); e.name = "QuotaExceededError"; throw e; } m.set(k, String(v)); }, removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
}
function bus() {
  const ls = [];
  return { make: () => { const me = { f: null }; ls.push(me); return { post: (msg) => { for (const l of ls) if (l !== me && l.f) l.f(msg); }, listen: (f) => (me.f = f) }; } };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function tab(env, extra = {}) {
  const t = { changed: [], failed: [] };
  t.store = await ChatStore.open({ ...env, channel: env.bus.make(), session: kv(), tab: Math.random().toString(36).slice(2), changed: (ids, removed) => t.changed.push({ ids, removed }), failed: (e) => t.failed.push(e), ...extra });
  t.state = t.store.loaded ?? { threads: [thread("first", [])], current: "first" };
  t.store.attach(t.state);
  t.x = (id = "X") => t.state.threads.find((x) => x.id === id);
  return t;
}
const stored = async (env, id) => (await env.backend.get([id])).get(id);
const storedThread = async (env, id) => { const r = await stored(env, id); return r?.json ? JSON.parse(r.json) : r; };

{
  // Tab A sends in chat X while tab B shows chat Y with a stale copy of X: whatever the order of their writes, X keeps
  // every message of both
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env);
  A.state.threads.push(thread("X", [user("h", "hello")], { hostId: "lite" }), thread("Y", []));
  A.state.current = "X";
  await A.store.flush();
  const B = await tab(env);
  check(B.x()?.entries.length === 1, "a second tab loads what the first wrote", B.x());
  B.state.current = "Y";
  // (A goes on in X; B misses it (its channel: nothing heard yet), and its copy of X changes too: a turn event)
  A.x().entries.push(user("a1", "from A, one"), turn("t1", ["reply one"], { outcome: "completed" }), user("a2", "from A, two"));
  B.x().entries.push(turn("t1", ["reply"]));
  B.x().entries.push(user("b1", "from B"));
  await A.store.flush();
  await B.store.flush();
  let X = await storedThread(env, "X");
  check(JSON.stringify(texts(X)) === JSON.stringify(["hello", "from A, one", "from A, two", "from B"]) && X.entries.filter((e) => e.kind === "turn").length === 1, "a stale tab's write merges: every message of both tabs, in order", shape(X));
  check(X.entries.find((e) => e.kind === "turn").outcome === "completed", "…the turn as far on as either had it", shape(X));
  // (B's write brought A's messages into B's memory too)
  check(JSON.stringify(texts(B.x())) === JSON.stringify(texts(X)), "…and into the stale tab's memory", texts(B.x()));
  // (A hears B's write and merges it in; nothing is written back that's already there)
  await sleep(60); await A.store.takeRemote();
  check(JSON.stringify(texts(A.x())) === JSON.stringify(texts(X)), "the other tab hears the write and merges it in", texts(A.x()));
  check(A.changed.some((c) => c.ids.includes("X")), "…and is told to draw it", A.changed);
  const rev = (await stored(env, "X")).rev;
  await A.store.flush(); await B.store.flush();
  check((await stored(env, "X")).rev === rev, "copies that agree write nothing more", (await stored(env, "X")).rev);
  // (the other order: B writes first, then A)
  B.x().entries.push(user("b2", "B again"));
  A.x().entries.push(user("a3", "A again"));
  await B.store.flush(); await A.store.flush();
  X = await storedThread(env, "X");
  check(texts(X).slice(-2).sort().join() === "A again,B again" && texts(X).length === 6, "…either order of writes", texts(X));

  // A chat deleted in A stays deleted in B, whose stale copy never brings it back
  A.state.threads = A.state.threads.filter((t) => t.id !== "Y");
  A.store.save(A.state);
  await A.store.flush();
  check((await stored(env, "Y"))?.deleted > 0, "a delete writes a tombstone", await stored(env, "Y"));
  B.state.threads.find((t) => t.id === "Y").title = "B's stale change";
  await B.store.flush();
  check((await stored(env, "Y"))?.deleted > 0 && !B.state.threads.some((t) => t.id === "Y"), "a stale tab's write of a deleted chat: not written, and dropped there", { rec: await stored(env, "Y"), b: B.state.threads.map((t) => t.id) });
  const C = await tab(env);
  check(!C.state.threads.some((t) => t.id === "Y") && C.state.threads.some((t) => t.id === "X"), "a tab loaded after: the deleted chat isn't there", C.state.threads.map((t) => t.id));
  // (heard live: deleted in A, gone from C's memory)
  A.state.threads.push(thread("Z", [user("z", "zed")]));
  await A.store.flush();
  await sleep(60); await C.store.takeRemote();
  check(C.state.threads.some((t) => t.id === "Z"), "a chat made in another tab appears", C.state.threads.map((t) => t.id));
  A.state.threads = A.state.threads.filter((t) => t.id !== "Z");
  A.store.save(A.state); await A.store.flush();
  await sleep(60); await C.store.takeRemote();
  check(!C.state.threads.some((t) => t.id === "Z") && C.changed.some((c) => c.removed.includes("Z")), "…and deleted there, gone here", C.changed);
}

{
  // Migration: the old single key, read once, merged, written, backed up inside the store, removed
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const old = { threads: [thread("p", [user("1", "kept one"), turn("tp", ["ans"], { outcome: "completed" })], { title: "Old chat", pinned: true }), thread("q", [user("2", "kept two")])], current: "q" };
  env.local.setItem(LEGACY_KEY, JSON.stringify(old));
  const T = await tab(env);
  check(T.state.threads.map((t) => t.id).join() === "p,q" && T.state.current === "q" && T.x("p").pinned === true, "the old key's chats, order and chat shown, loaded", T.state);
  check(env.local.getItem(LEGACY_KEY) !== null, "…the old key kept until the new store is written");
  await T.store.flush();
  check(env.local.getItem(LEGACY_KEY) === null && (await storedThread(env, "p"))?.title === "Old chat" && texts(await storedThread(env, "q")).join() === "kept two", "…written, then removed", env.local.m);
  check([...env.backend.meta.map.values()].some((v) => v === JSON.stringify(old)), "…backed up once inside the store", [...env.backend.meta.map.keys()]);
  check(JSON.parse(env.local.getItem(INDEX_KEY)).threads.map((t) => t.id).join() === "p,q", "the small index: the chats in order", env.local.getItem(INDEX_KEY));
  // (a page from before, still open, writes the old key again: merged, never over what's here)
  T.x("q").entries.push(user("3", "new here"));
  await T.store.takeLegacy(JSON.stringify({ threads: [thread("q", [user("2", "kept two"), user("o", "from the old page")])], current: "q" }));
  await T.store.flush();
    const q3 = texts(await storedThread(env, "q"));
  check(q3.length === 3 && q3[0] === "kept two" && q3.includes("new here") && q3.includes("from the old page") && env.local.getItem(LEGACY_KEY) === null, "the old key written again by an old page: merged in (nothing here lost), and removed", q3);
}

{
  // A write that fails (storage full): said, memory keeps it all, written once it fits
  const backend = memoryBackend({ limit: 50_000 });
  const env = { backend, bus: bus(), local: kv() };
  const T = await tab(env);
  T.state.threads.push(thread("small", [user("s", "small one")]));
  await T.store.flush();
  T.state.threads.push(thread("big", [turn("tb", ["x".repeat(80_000)])]));
  T.x("small").entries.push(user("s2", "small two"));
  await T.store.flush();
  check(T.failed.length === 1 && T.x("big")?.entries.length === 1, "a write too big for the store: said, and memory keeps it", T.failed.map(String));
  check(texts(await storedThread(env, "small")).join() === "small one,small two", "…the chats that fit are written on their own", texts(await storedThread(env, "small")));
  // (room again: the next save writes it)
  const big = memoryBackend();
  for (const [k, v] of backend.recs) big.recs.set(k, v);
  backend.update = big.update; backend.get = big.get; backend.all = big.all; backend.recs = big.recs;
  T.store.save(T.state); await T.store.flush();
  check((await big.get(["big"])).get("big")?.json?.length > 80_000, "…written at the next save that fits");
}

{
  // A tab goes away with a write waiting: its journal, merged by the next page that loads
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env);
  A.state.threads.push(thread("J", [user("j1", "before")]));
  await A.store.flush();
  A.x("J").entries.push(user("j2", "just before leaving"));
  A.store.save(A.state);
  // (the write never finishes: the page is gone)
  env.backend.update = async () => { throw new Error("page gone"); };
  A.store.pagehide();
  await sleep(10);
  check([...env.local.m.keys()].some((k) => k.startsWith(JOURNAL_PREFIX)), "the waiting change is in the tab's journal", [...env.local.m.keys()]);
  const fresh = memoryBackend();
  for (const [k, v] of env.backend.recs) fresh.recs.set(k, v);
  const B = await tab({ ...env, backend: fresh });
  check(texts(B.x("J")).join() === "before,just before leaving", "the next page loads it from the journal", texts(B.x("J")));
  await B.store.flush();
  check(texts(JSON.parse((await fresh.get(["J"])).get("J").json)).length === 2 && ![...env.local.m.keys()].some((k) => k.startsWith(JOURNAL_PREFIX)), "…writes it, and removes the journal", [...env.local.m.keys()]);
}

{
  // An open model's transcript, large: in a tab's journal only if that tab changed it; the next page has it either way,
  // and the one another tab wrote since stays
  const session = (c) => ({ model: "m", clears: 0, turns: [], messages: [{ role: "user", content: c.repeat(400_000) }] }), of = (t) => t?.omSession?.messages[0].content[0];
  const left = async (change, meanwhile) => {
    const env = { backend: memoryBackend(), bus: bus(), local: kv() }, A = await tab(env);
    A.state.threads.push(thread("S", [user("s1", "one")], { omSession: session("a") }));
    await A.store.flush();
    if (meanwhile) { const o = await tab(env, { channel: null }); meanwhile(o.x("S")); await o.store.flush(); }
    A.x("S").entries.push(user("s2", "two")); change?.(A.x("S")); A.store.save(A.state);
    const fresh = memoryBackend(); for (const [k, v] of env.backend.recs) fresh.recs.set(k, v);
    env.backend.update = async () => { throw new Error("page gone"); };
    A.store.pagehide(); await sleep(10);
    const size = Math.max(...[...env.local.m].filter(([k]) => k.startsWith(JOURNAL_PREFIX)).map(([, v]) => v.length)), B = await tab({ ...env, backend: fresh });
    return { size, said: texts(B.x("S")).join(), has: of(B.x("S")) };
  };
  const same = await left(), new1 = await left((t) => (t.omSession = session("b"))), other = await left(null, (t) => (t.omSession = session("c"))), none = await left((t) => delete t.omSession);
  check(same.size < 5000 && same.said === "one,two" && same.has === "a", "an open model's transcript that didn't change: not in the journal, there for the next page", same);
  check(new1.has === "b" && other.has === "c" && other.size < 5000 && other.said === "one,two" && none.has === undefined, "…changed as the page left: the new one; changed by another tab: that one; let go: gone", { new1, other, none });
}

{
  // A host chat's tab offline (it heard nothing) writes its old copy late, after the other wrote many times
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env);
  A.state.threads.push(thread("H", [user("m0", "m0")], { hostId: "h" }));
  await A.store.flush();
  const B = await tab(env, { channel: null });
  for (let i = 1; i <= 20; i++) { A.x("H").entries.push(user("m" + i, "m" + i), turn("t" + i, ["r" + i], { outcome: "completed" })); await A.store.flush(); }
  B.x("H").title = "renamed offline";
  B.x("H").entries.push(user("off", "typed offline"));
  await B.store.flush();
  const H = await storedThread(env, "H");
  check(texts(H).length === 22 && texts(H).at(-1) === "typed offline" && H.title === "renamed offline" && H.entries.filter((e) => e.kind === "turn").length === 20, "an offline tab's late write: every message of both, its own rename kept", { n: texts(H).length, title: H.title });
}

{
  // A journal whose write finished after all is not merged again over what another tab wrote since; one whose write
  // didn't finish, of a chat another tab wrote since: every message of both, the other tab's rename kept
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env), B = await tab(env);
  A.state.threads.push(thread("K", [user("k1", "k one")], { title: "first" }));
  await A.store.flush();
  await sleep(60); await B.store.takeRemote();
  A.x("K").entries.push(user("k2", "k two"));
  A.store.save(A.state);
  A.store.pagehide();
  await A.store.flush();
  check([...env.backend.meta.map.entries()].some(([k, v]) => k.startsWith("tab:") && v === 1) && ![...env.local.m.keys()].some((k) => k.startsWith(JOURNAL_PREFIX)), "a journal's write that finished: marked done in the store, the journal removed", [...env.backend.meta.map.keys()]);
  // (a tab left idle writes no journal)
  B.store.pagehide();
  check(![...env.local.m.keys()].some((k) => k.startsWith(JOURNAL_PREFIX)), "a tab left with nothing waiting writes no journal", [...env.local.m.keys()]);
  // (its journal left behind, as a page gone before it could remove it)
  const j = JSON.parse(JSON.stringify({ at: Date.now(), tab: "gone-tab", seq: 1, items: [{ born: 0, rev: 1, thread: { ...A.x("K"), title: "first" } }], deleted: [] }));
  env.local.setItem(JOURNAL_PREFIX + "gone-tab", JSON.stringify(j));
  await env.backend.update([], () => ({ put: [], meta: [{ key: "tab:gone-tab", value: 1 }] }));
  await sleep(60); await B.store.takeRemote();
  B.x("K").title = "renamed in B";
  await B.store.flush();
  const C = await tab(env);
  check(C.x("K")?.title === "renamed in B", "a journal whose write finished: not merged over a rename made since", C.x("K")?.title);
  // (a journal whose write didn't finish, of a chat B wrote since)
  const j2 = { at: Date.now(), tab: "lost-tab", seq: 1, items: [{ born: 0, rev: 1, thread: { ...JSON.parse(JSON.stringify(A.x("K"))), title: "first", entries: [user("k1", "k one"), user("k2", "k two"), user("k3", "lost tab's last")] } }], deleted: [] };
  env.local.setItem(JOURNAL_PREFIX + "lost-tab", JSON.stringify(j2));
  const D = await tab(env);
  check(D.x("K")?.title === "renamed in B" && texts(D.x("K")).join() === "k one,k two,k3".replace("k3", "lost tab's last"), "a journal not written, of a chat written since: its messages merged in, the rename made since kept", { title: D.x("K")?.title, texts: texts(D.x("K")) });
}

{
  // A stale tab renames a chat another tab wrote since, and leaves before its write finishes: the next page keeps its
  // rename (its journal carries its copy's fields as it had them), and the other tab's messages and pin
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env), S = await tab(env, { channel: null });
  A.state.threads.push(thread("R", [user("r1", "one")], { title: "before" }));
  await A.store.flush();
  const S2 = await tab(env, { channel: null });
  A.x("R").entries.push(user("r2", "two")); A.x("R").pinned = true;
  await A.store.flush();
  S2.x("R").title = "renamed, then left";
  S2.store.save(S2.state);
  const real = env.backend.update;
  env.backend.update = async () => { throw new Error("page gone"); };
  S2.store.pagehide();
  await sleep(10);
  env.backend.update = real;
  const N = await tab(env);
  check(N.x("R")?.title === "renamed, then left" && N.x("R")?.pinned === true && texts(N.x("R")).join() === "one,two", "a stale tab's rename just before it left: kept, with the other tab's messages and pin", { title: N.x("R")?.title, pinned: N.x("R")?.pinned, texts: texts(N.x("R")) });
  void S;
}

{
  // Two tabs whose copies differ only in their own clocks' times (both applied the same host events): after one round
  // they stop writing, never taking turns overwriting each other
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env), B = await tab(env);
  A.state.threads.push(thread("C", [user("c1", "hi", { time: 100 }), turn("tc", ["ok"], { started: 101, finished: 105, outcome: "completed" })], { applied_seq: 4, waiting: false }));
  B.state.threads.push({ applied_seq: 7, entries: [user("c1", "hi", { time: 200 }), turn("tc", ["ok"], { started: 201, finished: 207, outcome: "completed" })], id: "C", title: "Chat", artifacts: [] });
  await A.store.flush(); await B.store.flush();
  const revs = [];
  for (let i = 0; i < 6; i++) { await sleep(40); await A.store.takeRemote(); await B.store.takeRemote(); await A.store.flush(); await B.store.flush(); revs.push((await stored(env, "C")).rev); }
  check(revs.at(-1) === revs[1] && revs.at(-1) <= 3, "copies differing only in their clocks' times: the writes stop after a round", revs);
  check(JSON.stringify(A.x("C")) === JSON.stringify(B.x("C")) && JSON.stringify(A.x("C")) === (await stored(env, "C")).json, "…both tabs' copies the stored one, exactly", [A.x("C"), B.x("C")]);
}

{
  // keepLegacy (the Agents page while its classic UI is still offered, which reads only the old key): merged in, never
  // removed, never backed up again; a chat deleted here isn't brought back by it; the classic page's later changes still
  // come in
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const old = { threads: [thread("p", [user("1", "classic one")], { title: "Classic chat" }), thread("q", [user("2", "classic two")])], current: "p" };
  const raw = JSON.stringify(old);
  env.local.setItem(LEGACY_KEY, raw);
  const T = await tab(env, { keepLegacy: true });
  check(T.state.threads.map((t) => t.id).join() === "p,q", "keepLegacy: the old key's chats loaded", T.state.threads.map((t) => t.id));
  await T.store.flush();
  check(env.local.getItem(LEGACY_KEY) === raw && texts(await storedThread(env, "p")).join() === "classic one", "…written to the store, and the old key left exactly as it was", env.local.m);
  check(![...env.backend.meta.map.keys()].some((k) => k.startsWith("legacy-")), "…and not backed up (it's still there)", [...env.backend.meta.map.keys()]);
  // (a chat deleted in the next UI: the old key, still holding it, doesn't bring it back, now or at the next load)
  T.state.threads.splice(T.state.threads.findIndex((t) => t.id === "q"), 1);
  await T.store.flush();
  const T2 = await tab(env, { keepLegacy: true });
  check(!T2.state.threads.some((t) => t.id === "q") && env.local.getItem(LEGACY_KEY) === raw, "a chat deleted here stays deleted, though the old key still has it", T2.state.threads.map((t) => t.id));
  // (the classic page, used meanwhile, adds a message and a chat: taken in at the next load, nothing here lost)
  T2.x("p").entries.push(user("n", "next one"));
  await T2.store.flush();
  const later = { threads: [thread("p", [user("1", "classic one"), user("c", "classic again")], { title: "Classic chat" }), thread("r", [user("3", "classic new chat")])], current: "r" };
  env.local.setItem(LEGACY_KEY, JSON.stringify(later));
  const T3 = await tab(env, { keepLegacy: true });
  await T3.store.flush();
  const p3 = texts(await storedThread(env, "p"));
  check(p3.includes("classic one") && p3.includes("next one") && p3.includes("classic again") && !!(await storedThread(env, "r")) && env.local.getItem(LEGACY_KEY) === JSON.stringify(later), "the classic page's later changes come in at the next load, the next UI's kept, the old key untouched", { p3, keys: [...env.local.m.keys()] });
  check(![...env.backend.meta.map.keys()].some((k) => k.startsWith("legacy-")), "…and still no backups piling up in the store");
}

{
  // What a web tool was given isn't kept: a chat from an earlier page that holds it is taken in without it, wherever it
  // comes from (the old key as the page opens or later, another tab, a chat new here or not), and no copy of it stays
  // anywhere this page writes: the chats, the old key's copy beside them, the old key itself.
  const searched = (id) => { const t = turn("s-" + id, ["found"], { outcome: "completed" }); t.tools = { c: { call: "c", tool: "WebSearch", name: "WebSearch", summary: "", input: "orchid colors", status: "ok", output: "" }, p: { call: "p", tool: "run_python", summary: "", input: "print(1)", status: "ok", output: "1" } }; t.parts.push({ kind: "tool", call: "c" }, { kind: "tool", call: "p" }); return thread(id, [user("m-" + id, "look"), t]); };
  const all = async (env) => JSON.stringify([await env.backend.all(), [...env.backend.meta.map.entries()], [...Array(env.local.length ?? 0).keys()].map((i) => env.local.getItem(env.local.key(i))), env.local.m instanceof Map ? [...env.local.m.entries()] : env.local.m]);
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  env.local.setItem(LEGACY_KEY, JSON.stringify({ threads: [searched("p")], current: "p" }));
  const T = await tab(env, { keepLegacy: true });
  await T.store.flush();
  check(!/orchid/.test(JSON.stringify(T.state)) && !/orchid/.test(await all(env)) && /print\(1\)/.test(await all(env)), "a search's words in the old key: in no copy after the first write, the old key and the copy of it included", await all(env));
  // (the old key written again by a classic page still open, with a chat unknown here)
  const again = JSON.stringify({ threads: [searched("p"), searched("q")], current: "q" });
  env.local.setItem(LEGACY_KEY, again);
  await T.store.takeLegacy(again); await T.store.flush();
  check(!!T.x("q") && !/orchid/.test(JSON.stringify(T.state)) && !/orchid/.test(await all(env)), "…nor when it's written again with a new chat", await all(env));
  const T2 = await tab(env, { keepLegacy: true }); await T2.store.flush();
  check(["p", "q"].every((x) => T2.x(x)) && T2.state.threads.length === 2 && env.local.getItem(LEGACY_KEY) !== null, "…the old key still there for the classic page, its chats once each", T2.state.threads.map((t) => t.id));
  // (another tab, of an earlier page, stores a chat unknown here)
  await env.backend.update(["r"], () => ({ put: [{ id: "r", rev: 1, at: Date.now(), json: JSON.stringify(searched("r")) }], meta: [] }));
  T.store.heard({ chats: ["r"], from: "older" });
  await T.store.takeRemote(); await T.store.flush();
  check(!!T.x("r") && !/orchid/.test(JSON.stringify(T.state)) && !/orchid/.test(JSON.stringify(await env.backend.all())), "…nor from another tab's new chat, whose record is written again without it", JSON.stringify(await env.backend.all()));
}

// ---- found in a review (Dec 21): each a case that went wrong before
{
  // (a chat deleted here while a write of it (merging another tab's change) is under way: it stays deleted)
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env); A.state.threads.push(thread("X", [user("1", "one")]), thread("Y", [])); A.state.current = "Y"; await A.store.flush();
  const B = await tab(env, { channel: null });
  B.x("X").entries.push(user("b", "from B")); B.store.save(B.state); await B.store.flush();
  A.x("X").entries.push(user("a", "from A")); A.store.save(A.state);
  const real = env.backend.update; let gate; const held = new Promise((r) => (gate = r));
  env.backend.update = async (ids, fn) => { await held; return real(ids, fn); };
  const p = A.store.flush();
  await sleep(5);
  A.state.threads.splice(A.state.threads.findIndex((t) => t.id === "X"), 1); A.store.save(A.state);
  gate(); await p; env.backend.update = real; await A.store.flush();
  check(!A.state.threads.some((t) => t.id === "X") && (await stored(env, "X"))?.deleted !== undefined, "a chat deleted while its write was under way stays deleted (not taken back by the merge)", { here: A.state.threads.map((t) => t.id), stored: await stored(env, "X") });
}
{
  // (another tab's change merged in: this tab's message objects are kept, so a queued message the session marks sent is
  //  stored as sent)
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env); A.state.threads.push(thread("X", [user("1", "one")])); A.store.save(A.state); await A.store.flush();
  const B = await tab(env);
  const q = user("q", "queued msg", { mode: "queued" }); A.x("X").entries.push(q); A.store.save(A.state); await A.store.flush();
  await sleep(60); await B.store.takeRemote();
  B.x("X").title = "renamed in B"; B.store.save(B.state); await B.store.flush();
  await sleep(60); await A.store.takeRemote();
  check(A.x("X").entries.includes(q) && A.x("X").title === "renamed in B", "a merge keeps this tab's message objects (the session holds them)", A.x("X").entries.map((e) => e.id));
  q.mode = "sent"; A.store.save(A.state); await A.store.flush();
  check((await storedThread(env, "X")).entries.find((e) => e.id === "q").mode === "sent", "…so a queued message marked sent after it is stored as sent");
}
{
  // (keepLegacy: a tab the classic page had closed, reopened in the next UI, stays open at the next load)
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const art = (id) => ({ id, kind: "code", title: id, body: "", turn_id: "" });
  env.local.setItem(LEGACY_KEY, JSON.stringify({ threads: [thread("p", [user("1", "hi")], { artifacts: [art("a")], closed: ["a"] })], current: "p" }));
  const T = await tab(env, { keepLegacy: true }); await T.store.flush();
  T.x("p").closed = []; T.store.save(T.state); await T.store.flush();
  const T2 = await tab(env, { keepLegacy: true });
  check(JSON.stringify(T2.x("p").closed ?? []) === "[]", "keepLegacy: a tab reopened in the next UI isn't closed again by the old key at the next load", T2.x("p").closed);
  // (the classic page deletes q and renames p (it writes the old key): the next UI takes both at its next load)
  const env2 = { backend: memoryBackend(), bus: bus(), local: kv() };
  env2.local.setItem(LEGACY_KEY, JSON.stringify({ threads: [thread("p", [user("1", "a")], { title: "P" }), thread("q", [user("2", "b")], { title: "Q" })], current: "p" }));
  const U = await tab(env2, { keepLegacy: true }); await U.store.flush();
  env2.local.setItem(LEGACY_KEY, JSON.stringify({ threads: [thread("p", [user("1", "a")], { title: "Renamed in classic" })], current: "p" }));
  const U2 = await tab(env2, { keepLegacy: true }); await U2.store.flush();
  check(U2.state.threads.map((t) => t.id + ":" + t.title).join() === "p:Renamed in classic,q:Q" && (await stored(env2, "q"))?.deleted === undefined, "keepLegacy: a rename on the classic page since comes in; a chat missing from the old key is kept (never taken as deleted)", U2.state.threads.map((t) => t.id + ":" + t.title));
  // (a title the next UI changed, which the classic page didn't: kept)
  U2.x("p").title = "Next title"; U2.store.save(U2.state); await U2.store.flush();
  const U3 = await tab(env2, { keepLegacy: true });
  check(U3.x("p").title === "Next title", "…and a title only the next UI changed since isn't undone by the old key", U3.x("p").title);
}
{
  // (keepLegacy, two classic tabs: tab A loaded before chat X was made in tab B; the next UI merges the old key while it
  //  has X; then A saves its older copy, without X (the classic page saves last-writer-wins). X stays, in the store and
  //  in the next UI; and an artifact the stale copy lacks isn't taken away)
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const art = (id) => ({ id, kind: "code", title: id, body: "", turn_id: "" });
  const P = thread("p", [user("1", "hi")], { title: "P" });
  const staleA = JSON.stringify({ threads: [P], current: "p" });
  env.local.setItem(LEGACY_KEY, JSON.stringify({ threads: [{ ...P, artifacts: [art("k")] }, thread("X", [user("x", "made in tab B")], { title: "X" })], current: "X" }));
  const N1 = await tab(env, { keepLegacy: true }); await N1.store.flush();
  check(!!N1.x("X") && !!(await storedThread(env, "X")), "the next UI merges the old key while it has X");
  env.local.setItem(LEGACY_KEY, staleA); // (classic tab A saves its older copy, without X or the artifact)
  const N2 = await tab(env, { keepLegacy: true }); await N2.store.flush();
  const sx = await stored(env, "X");
  check(!!N2.x("X") && sx?.deleted === undefined && !!sx?.json, "after a stale classic save without X: X is still in the next UI and in the store", { here: N2.state.threads.map((t) => t.id), stored: sx });
  check(N2.x("p").artifacts.map((a) => a.id).join() === "k", "…and the stale copy doesn't take the artifact away", N2.x("p").artifacts);
  // (the same while the next UI is open: the classic tab's save heard through the storage event)
  await N2.store.takeLegacy(staleA); await N2.store.flush();
  check(!!N2.x("X") && (await stored(env, "X"))?.deleted === undefined && N2.x("p").artifacts.length === 1, "…and heard live (another tab's save): the same");
}
{
  // (a corrupt copy elsewhere (the old key, a journal) never stops the store opening)
  for (const [label, setup] of [
    ["the old key's entry is null", (env) => { env.backend.recs.set("p", { id: "p", rev: 1, at: 1, json: JSON.stringify(thread("p", [user("1", "hi")])) }); env.local.setItem(LEGACY_KEY, JSON.stringify({ threads: [thread("p", [null])], current: "p" })); }],
    ["the old key's artifacts aren't a list", (env) => { env.backend.recs.set("p", { id: "p", rev: 1, at: 1, json: JSON.stringify(thread("p", [user("1", "hi")])) }); env.local.setItem(LEGACY_KEY, JSON.stringify({ threads: [thread("p", [], { artifacts: {} })], current: "p" })); }],
    ["a journal's entry is a number", (env) => { env.backend.recs.set("p", { id: "p", rev: 1, at: 1, json: JSON.stringify(thread("p", [user("1", "hi")])) }); env.local.setItem(JOURNAL_PREFIX + "x", JSON.stringify({ at: 1, tab: "x", seq: 1, items: [{ born: 1, rev: 0, thread: thread("p", [5]) }], deleted: [] })); }],
  ]) {
    const env = { backend: memoryBackend(), bus: bus(), local: kv() };
    setup(env);
    let ok = false, got;
    try { const T = await tab(env, { keepLegacy: true }); got = T.state.threads.map((t) => t.id + ":" + t.entries.length); ok = T.state.threads.some((t) => t.id === "p" && t.entries.some((e) => e?.text === "hi")); } catch (e) { got = String(e); }
    check(ok, `a corrupt copy elsewhere (${label}): the store opens, the stored chat kept`, got);
  }
}
{
  // (the index merge is linear: a tab whose index lists 20,000 chats it doesn't have writes quickly)
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  env.local.setItem(INDEX_KEY, JSON.stringify({ threads: Array.from({ length: 20000 }, (_, i) => ({ id: "z" + i, title: "t" })) }));
  const T = await tab(env);
  const t0 = performance.now(); T.store.save(T.state); await T.store.flush(); const ms = performance.now() - t0;
  check(ms < 1500, `an index of 20,000 chats this tab lacks: written in ${ms.toFixed(0)} ms`);
  const a = Array.from({ length: 5 }, (_, i) => "a" + i), b = ["a0", "n1", "a2", "n2", "n3", "a4", "n4"];
  check(mergeSeq(a, b, (x) => x).join() === "a0,a1,n1,a2,a3,n2,n3,a4,n4" && mergeSeq(a, b, (x) => x, undefined, undefined, true).join() === "a0,n1,a1,a2,n2,n3,a3,a4,n4", "mergeSeq: new items placed as before (before the next known one; or after the last, `after`)", [mergeSeq(a, b, (x) => x), mergeSeq(a, b, (x) => x, undefined, undefined, true)]);
}
{
  // (a change waits for the next, but never more than MAX_WAIT_MS: a streaming turn doesn't hold back the message sent)
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const T = await tab(env); T.state.threads.push(thread("X", [user("m", "SECOND-MESSAGE")])); T.store.save(T.state);
  const t0 = Date.now();
  let written = false;
  while (Date.now() - t0 < MAX_WAIT_MS + 600) {
    T.x("X").entries.push(user("s" + (Date.now() - t0), "stream")); T.store.save(T.state); await sleep(100);
    if (!written && (await stored(env, "X"))?.json?.includes("SECOND-MESSAGE")) written = true;
  }
  check(written, `changes every 100 ms: the message is still written within ${MAX_WAIT_MS} ms`);
}
{
  // (storage full: leaving would lose what's waiting, so the page asks first; once a write works, it doesn't)
  const env = { backend: memoryBackend({ limit: 50 }), bus: bus(), local: kv() };
  const T = await tab(env); T.state.threads.push(thread("X", [user("m", "x".repeat(200))])); T.store.save(T.state); await T.store.flush();
  kv.full = 10;
  check(T.failed.length > 0 && T.store.leaveAtRisk() === true, "a write failed and the journal can't be kept either: leaving is at risk (the page asks)", T.failed.length);
  kv.full = 0;
  env.backend = memoryBackend();
  const T2 = await tab(env); T2.state.threads.push(thread("Y", [user("m", "ok")])); T2.store.save(T2.state); await T2.store.flush();
  check(T2.store.leaveAtRisk() === false, "…and with nothing waiting, leaving isn't");
}
{
  // (a chat deleted in another tab while this tab writes in it: this tab is told (removed), never a silent drop)
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env); A.state.threads.push(thread("X", [user("1", "one")]), thread("Y", [])); A.store.save(A.state); await A.store.flush();
  const B = await tab(env, { channel: null });
  B.state.threads.splice(B.state.threads.findIndex((t) => t.id === "X"), 1); B.store.save(B.state); await B.store.flush();
  A.x("X").entries.push(user("2", "sent after the delete")); A.store.save(A.state); await A.store.flush();
  check(!A.state.threads.some((t) => t.id === "X") && A.changed.some((c) => c.removed.includes("X")), "a chat deleted in another tab, written in here: removed here and said (changed, removed)", A.changed);
}
{
  // (another tab's running turn isn't ended as interrupted by a tab that opens meanwhile)
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env); A.store.setLive(["T1"]);
  const B = await tab(env);
  check(B.store.liveElsewhere().has("T1") && !A.store.liveElsewhere().has("T1"), "a turn another tab runs is live elsewhere (not to the tab running it)");
  A.store.setLive([]);
  check(B.store.liveElsewhere().has("T1"), "…said till its end is written, as another tab's copy still has it running");
  A.store.save(A.state); await A.store.flush();
  check(!B.store.liveElsewhere().has("T1"), "…and no longer");
  env.local.setItem(LIVE_PREFIX + "old", JSON.stringify({ at: Date.now() - 10 * 60_000, turns: ["T9"] }));
  check(!B.store.liveElsewhere().has("T9") && env.local.getItem(LIVE_PREFIX + "old") === null, "a tab that stopped saying it (gone): its turns aren't live, its word removed");
}
{
  // (a tab that is gone, by its lock: its turns are live no more at once, not after LIVE_MS; one that is open keeps its own)
  const held = new Set(), locks = { hold: (n, got) => { let on = true; queueMicrotask(() => { if (on) { held.add(n); got(); } }); return () => { on = false; held.delete(n); }; }, held: async () => new Set(held) };
  const env = { backend: memoryBackend(), bus: bus(), local: kv() }, said = () => { const out = []; for (let i = 0; i < env.local.length; i++) if (env.local.key(i).startsWith(LIVE_PREFIX)) out.push(env.local.key(i)); return out; };
  const A = await tab(env, { locks }), C = await tab(env, { locks }), B = await tab(env, { locks }); A.store.setLive(["T1"]); C.store.setLive(["T2"]); await null; await null;
  const kA = said().find((k) => env.local.getItem(k).includes("T1"));
  check(held.size === 2 && JSON.parse(env.local.getItem(kA)).lock === true, "a tab that runs a turn holds a lock, and its word says so", [...held]);
  check(!(await B.store.liveGone()) && B.store.liveElsewhere().size === 2, "…while it's open, its turn is left to it");
  held.delete(kA); // (the browser ended it: no word of its own)
  check(await B.store.liveGone() && !B.store.liveElsewhere().has("T1") && B.store.liveElsewhere().has("T2") && B.store.cutOff.has("T1") && !B.store.cutOff.has("T2"), "…gone without a word: its turn is live no more, and known as cut off; another tab's goes on");
  C.store.setLive([]); C.store.save(C.state); await C.store.flush();
  check(held.size === 0 && !(await B.store.liveGone()) && !B.store.cutOff.has("T2"), "…a turn that ended lets go of the lock, and its word goes with it");
  env.local.setItem(LIVE_PREFIX + "old", JSON.stringify({ at: Date.now(), turns: ["T3"] }));
  check(!(await B.store.liveGone()) && B.store.liveElsewhere().has("T3"), "…a page from before the locks: by its time, as ever");
  // (one the browser holds still says nothing, and has its lock)
  const old = (more) => env.local.setItem(LIVE_PREFIX + "frozen", JSON.stringify({ at: Date.now() - 95_000, turns: ["T9"], ...more }));
  held.add(LIVE_PREFIX + "frozen"); old({ lock: true });
  check(B.store.liveElsewhere().has("T9") && !(await B.store.liveGone()) && B.store.liveElsewhere().has("T9"), "…a tab that has said nothing for longer, its lock held: its turn is left to it");
  held.delete(LIVE_PREFIX + "frozen"); B.store.liveElsewhere(); await sleep(5);
  check(!B.store.liveElsewhere().has("T9") && B.store.cutOff.has("T9"), "…its lock let go: gone at the next look");
  { const D = await tab(env, { locks: { ...locks, held: async () => null } }); old({ lock: true }); D.store.liveElsewhere(); await sleep(5); check(!D.store.liveElsewhere().has("T9"), "…a browser that doesn't say what is held: by its time"); }
}
{
  // (a cleanup removes a journal only if it's still what was read: one written again since is merged next time)
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  env.local.setItem(JOURNAL_PREFIX + "j", JSON.stringify({ at: 1, tab: "j", seq: 1, items: [{ born: 1, rev: 0, thread: thread("p", [user("1", "from journal")]) }], deleted: [] }));
  const T = await tab(env);
  env.local.setItem(JOURNAL_PREFIX + "j", JSON.stringify({ at: 2, tab: "j", seq: 2, items: [{ born: 1, rev: 0, thread: thread("p", [user("2", "written again")]) }], deleted: [] }));
  await T.store.flush();
  check(env.local.getItem(JOURNAL_PREFIX + "j") !== null, "a journal written again after it was read isn't removed unread");
}

// ---- found in the final review round: each a case that went wrong before (data lost, or a wrong result)
const { localBackend } = await import("./thread-store.ts");
const { apply } = await import("./events.ts");
/** Each backend a page may use: IndexedDB's stand-in (shared records in memory) and the localStorage fallback. */
const backends = () => { const ls = kv(); return [["memory", { backend: memoryBackend(), bus: bus(), local: kv() }], ["local", { backend: localBackend(ls), bus: bus(), local: ls }]]; };
for (const [kind, env] of backends()) {
  // (a message revised to a shorter text (revision 1 "OK" over revision 0 "long answer"), then a stale tab pins the
  //  chat: the revision stays, and the next delta of it applies)
  const msg = (text, revision) => ({ kind: "message", id: "m", revision, text, truncated: false });
  const A = await tab(env);
  A.state.threads.push(thread("V", [user("u", "q"), { ...turn("tv", []), parts: [msg("long answer", 0)] }], { applied_seq: 4 }));
  A.store.save(A.state); await A.store.flush();
  const S = await tab(env, { channel: null });
  apply(A.x("V"), { seq: 5, turn_id: "tv", type: "message_revised", message: "m", revision: 1 });
  apply(A.x("V"), { seq: 6, turn_id: "tv", type: "text_delta", message: "m", revision: 1, text: "OK" });
  A.store.save(A.state); await A.store.flush();
  S.x("V").pinned = true; S.store.save(S.state); await S.store.flush();
  const v1 = await storedThread(env, "V"), p1 = v1.entries[1].parts[0];
  check(v1.pinned === true && p1.revision === 1 && p1.text === "OK", `${kind}: a revised message, then a stale tab's pin: pinned, the revision kept`, { pinned: v1.pinned, p1 });
  await sleep(60); await A.store.takeRemote();
  apply(A.x("V"), { seq: 7, turn_id: "tv", type: "text_delta", message: "m", revision: 1, text: "!" });
  A.store.save(A.state); await A.store.flush();
  const p2 = (await storedThread(env, "V")).entries[1].parts[0];
  check(A.x("V").pinned === true && p2.text === "OK!", `${kind}: …and the next delta applies to it`, p2);
}
for (const [kind, env] of backends()) {
  // (the write of `first` under way, `last` added, the page left (pagehide), and only the earlier write finishes: the
  //  journal, which has `last`, is kept for the next page, not marked done by the earlier write)
  const A = await tab(env);
  A.state.threads.push(thread("J", [user("f", "first")]));
  const real = env.backend.update; let gate, calls = 0; const held = new Promise((r) => (gate = r));
  env.backend.update = async (ids, fn) => { if (calls++ === 0) { await held; return real(ids, fn); } return new Promise(() => {}); };
  A.store.save(A.state); const p = A.store.flush();
  await sleep(5);
  A.x("J").entries.push(user("l", "last")); A.store.save(A.state);
  A.store.pagehide();
  gate(); await p; await sleep(10);
  env.backend.update = real;
  const B = await tab(env);
  check(texts(B.x("J") ?? { entries: [] }).join() === "first,last", `${kind}: an earlier write finishing after the page left: the journal's later change is still loaded`, texts(B.x("J") ?? { entries: [] }));
}
for (const note of ["a message", "a part of the turn"]) {
  // (a chat with a 6 MiB tool output, written; a note added; the page leaves before its write finishes: the journal
  //  keeps what changed, not the whole chat, which wouldn't fit in localStorage)
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env);
  const big = "x".repeat(6 * 1024 * 1024);
  A.state.threads.push(thread("L", [user("u", "run it"), turn("tl", ["ran"], { tools: { c1: { call: "c1", tool: "bash", name: "bash", status: "ok", output: big } } })]));
  A.x("L").entries[1].parts.push({ kind: "tool", call: "c1" });
  A.store.save(A.state); await A.store.flush();
  if (note === "a message") A.x("L").entries.push(user("n", "note"));
  else A.x("L").entries[1].parts.push({ kind: "message", id: "n", revision: 0, text: "note", truncated: false });
  A.store.save(A.state);
  const real = env.backend.update;
  env.backend.update = () => new Promise(() => {});
  kv.full = 5 * 1024 * 1024;
  const risk = A.store.leaveAtRisk();
  A.store.pagehide();
  await sleep(10);
  kv.full = 0;
  env.backend.update = real;
  const B = await tab(env), L = B.x("L"), tl = L?.entries.find((e) => e.kind === "turn");
  const got = { risk, texts: L && texts(L), parts: tl?.parts.map((x) => x.kind + ":" + (x.text ?? x.call)), out: tl?.tools.c1?.output.length };
  check(!risk && tl?.tools.c1?.output === big && (note === "a message" ? texts(L).join() === "run it,note" : tl.parts.at(-1)?.text === "note" && tl.parts.length === 3), `a 6 MiB chat, ${note} added, the page gone before its write: both loaded after (the journal holds the change only)`, got);
}
for (const [kind, env] of backends()) {
  // (another tab makes chat D; this tab's read of it is delayed until after D is deleted there; the deletion's notice
  //  comes; then this tab pins its stale copy: the tombstone stays, D isn't brought back)
  const A = await tab(env), B = await tab(env);
  B.state.threads.push(thread("D", [user("d", "made in B")])); B.store.save(B.state); await B.store.flush();
  const real = env.backend.get; let gate; const held = new Promise((r) => (gate = r));
  env.backend.get = async (ids) => { const r = await real(ids); await held; return r; };
  await sleep(60);
  B.state.threads.splice(B.state.threads.findIndex((t) => t.id === "D"), 1); B.store.save(B.state); await B.store.flush();
  await sleep(5);
  env.backend.get = real; gate();
  await sleep(60); await A.store.takeRemote();
  const d = A.x("D");
  if (d) { d.pinned = true; A.store.save(A.state); }
  await A.store.flush();
  const rec = await stored(env, "D");
  check(rec?.deleted !== undefined && !A.x("D"), `${kind}: a delayed read of a chat deleted since, its deletion heard, a pin of the stale copy: the tombstone stays`, { rec, here: A.state.threads.map((t) => t.id) });
}
for (const live of [true, false]) {
  // (classic tab A loaded artifact `report` as print(1); a later turn (another classic tab's) updates it to print(2),
  //  which the next UI imports; then stale A renames the chat (its save has print(1)): print(2) and its turn are kept,
  //  the rename comes in)
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const art = (body, turn_id) => ({ id: "report", kind: "code", title: "report", body, turn_id });
  const P1 = thread("p", [user("1", "hi"), turn("t1", ["a"], { outcome: "completed" })], { title: "P", artifacts: [art("print(1)", "t1")] });
  const P2 = { ...clone(P1), entries: [...clone(P1.entries), user("2", "again"), turn("t2", ["b"], { outcome: "completed" })], artifacts: [art("print(2)", "t2")] };
  const rawA = JSON.stringify({ threads: [{ ...clone(P1), title: "Renamed in A" }], current: "p" });
  env.local.setItem(LEGACY_KEY, JSON.stringify({ threads: [P1], current: "p" }));
  const N1 = await tab(env, { keepLegacy: true }); await N1.store.flush();
  const raw2 = JSON.stringify({ threads: [P2], current: "p" });
  env.local.setItem(LEGACY_KEY, raw2);
  let N = N1;
  if (live) { await N1.store.takeLegacy(raw2); await N1.store.flush(); } else { N = await tab(env, { keepLegacy: true }); await N.store.flush(); }
  env.local.setItem(LEGACY_KEY, rawA);
  if (live) { await N.store.takeLegacy(rawA); await N.store.flush(); } else { N = await tab(env, { keepLegacy: true }); await N.store.flush(); }
  const s = await storedThread(env, "p"), a = N.x("p").artifacts[0];
  check(a?.body === "print(2)" && a?.turn_id === "t2" && s.artifacts[0]?.body === "print(2)" && s.artifacts[0]?.turn_id === "t2" && s.title === "Renamed in A" && texts(s).join() === "hi,again", `keepLegacy (${live ? "heard live" : "at the next load"}): a stale classic save doesn't take an artifact back to an earlier turn's content`, { here: a, stored: s.artifacts, title: s.title });
}

{
  // (the localStorage fallback: tool `calc` output 42 written; the turn completes ("Done" and 1,000 dots); the page
  //  leaves, its journal kept but its write failing (storage full); the next page opens IndexedDB: the journal's change
  //  is made whole from the record left in localStorage, so 42 stays, now and after another reload)
  const ls = kv();
  const env1 = { backend: localBackend(ls), bus: bus(), local: ls };
  const A = await tab(env1);
  A.state.threads.push(thread("T", [user("u", "calc"), turn("tc", [], { tools: { calc: { call: "calc", tool: "python", name: "python", status: "ok", output: "42" } } })]));
  A.x("T").entries[1].parts.push({ kind: "tool", call: "calc" });
  A.store.save(A.state); await A.store.flush();
  const tc = A.x("T").entries[1];
  tc.parts.push({ kind: "message", id: "m", revision: 0, text: "Done" + ".".repeat(1000), truncated: false });
  tc.outcome = "completed"; tc.state = "completed";
  A.store.save(A.state);
  const real = env1.backend.update;
  env1.backend.update = async () => { const e = new Error("quota"); e.name = "QuotaExceededError"; throw e; };
  A.store.pagehide();
  await sleep(10);
  env1.backend.update = real;
  const env2 = { backend: memoryBackend(), bus: bus(), local: ls };
  const out = (T) => { const t = T.x("T")?.entries.find((e) => e.kind === "turn"); return { output: t?.tools?.calc?.output, outcome: t?.outcome, reply: t?.parts.find((p) => p.kind === "message")?.text.slice(0, 4) }; };
  const B = await tab(env2); await B.store.flush();
  const C = await tab(env2);
  const b = out(B), c = out(C);
  check(b.output === "42" && b.outcome === "completed" && b.reply === "Done" && c.output === "42" && c.reply === "Done", "a fallback journal whose write failed, recovered with IndexedDB: the saved tool output kept with the completed reply, and after another reload", { b, c });
}
{
  // (a journal's delta whose record is gone (site data partly cleared): never a partial chat (its earlier messages
  //  missing))
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env);
  A.state.threads.push(thread("P", [user("p1", "earlier"), turn("tp", ["reply"], { outcome: "completed" })]));
  A.store.save(A.state); await A.store.flush();
  A.x("P").entries.push(user("p2", "later"));
  A.store.save(A.state);
  const real = env.backend.update;
  env.backend.update = async () => { throw new Error("page gone"); };
  A.store.pagehide();
  await sleep(10);
  env.backend.update = real;
  env.backend.recs.delete("P");
  const B = await tab(env);
  check(!B.x("P") || texts(B.x("P")).join() === "earlier,later", "a journal's delta without its record: no partial chat restored", B.x("P") && texts(B.x("P")));
}

for (const order of ["IndexedDB, then a reopen on the fallback, then IndexedDB", "the fallback, then a reopen on IndexedDB, then the fallback, then IndexedDB"]) {
  // (`first` written, `last` added, the page left before its write (its journal: `last` only, over the record); the next
  //  reopen uses the other backend, which doesn't have that record; then the first backend again: the journal is kept
  //  until its change is written to a record a reopen reads, so `last` is never lost)
  const ls = kv();
  const envI = { backend: memoryBackend(), bus: bus(), local: ls }, envF = { backend: localBackend(ls), bus: bus(), local: ls };
  const [first, other] = order.startsWith("IndexedDB") ? [envI, envF] : [envF, envI];
  const A = await tab(first);
  A.state.threads.push(thread("J", [user("f", "first")]));
  A.store.save(A.state); await A.store.flush();
  A.x("J").entries.push(user("l", "last")); A.store.save(A.state);
  const real = first.backend.update;
  first.backend.update = () => new Promise(() => {});
  A.store.pagehide();
  await sleep(10);
  first.backend.update = real;
  const O = await tab(other); O.store.save(O.state); await O.store.flush();
  const seen = [texts(O.x("J") ?? { entries: [] }).join()];
  if (first === envF) { const F = await tab(envF); F.store.save(F.state); await F.store.flush(); seen.push(texts(F.x("J") ?? { entries: [] }).join()); }
  const I = await tab(envI); I.store.save(I.state); await I.store.flush();
  const I2 = await tab(envI);
  seen.push(texts(I.x("J") ?? { entries: [] }).join(), texts(I2.x("J") ?? { entries: [] }).join());
  check(seen.at(-1) === "first,last" && seen.at(-2) === "first,last" && seen.every((x) => x === "" || x === "first,last"), `the journal written on ${order}: \`last\` never lost, on every reopen that has the chat`, seen);
}

{
  // A page whose chats were read early, as its HTML was parsed, and whose bundle came late: a chat another tab deleted,
  // and one it wrote in, between the two. The early read's channel heard both, and the store goes on with it
  const early = async (env) => {
    const ch = env.bus.make(), bc = { postMessage: (m) => ch.post(m), onmessage: null }, heard = [];
    ch.listen((m) => bc.onmessage?.({ data: m }));
    bc.onmessage = (e) => heard.push(e.data);
    const readAt = Date.now(), recs = await env.backend.all();
    await sleep(5);
    return { readAt, recs, channel: () => broadcastChannel("t", { channel: bc, heard }) };
  };
  const late = (env, e, extra = {}) => ({ ...env, session: kv(), tab: "late" + Math.random(), readAt: e.readAt, changed: () => {}, failed: () => {}, ...extra });
  const two = async () => {
    const env = { backend: memoryBackend(), bus: bus(), local: kv() }, A = await tab(env);
    A.state.threads.push(thread("X", [user("x1", "one"), user("x2", "two")]), thread("Y", [user("y1", "hi")]));
    await A.store.flush();
    return { env, A };
  };
  {
    const { env, A } = await two(), e = await early(env);
    A.state.threads = A.state.threads.filter((t) => t.id !== "X");
    A.x("Y").entries.push(user("y2", "said meanwhile"));
    await A.store.flush();
    const removed = [], s = ChatStore.openNow(late(env, e, { channel: e.channel(), changed: (_i, r) => removed.push(...r) }), e.recs);
    const st = s.loaded;
    s.attach(st);
    await sleep(80);
    const after = await stored(env, "X");
    check(!st.threads.some((t) => t.id === "X") && removed.join() === "X" && after.deleted !== undefined, "chats read early, one deleted in another tab before the store began: gone here too", { ids: st.threads.map((t) => t.id), removed });
    check(st.threads.find((t) => t.id === "Y")?.entries.map((x) => x.text).join() === "hi,said meanwhile", "…and what that tab wrote in another chat meanwhile: here", st.threads.find((t) => t.id === "Y"));
    A.x("Y").entries.push(user("y3", "later"));
    await A.store.flush();
    await sleep(80);
    check(st.threads.find((t) => t.id === "Y")?.entries.length === 3, "…and what it writes from then on");
  }
  {
    // (changed here before this tab heard of the deletion: never written back)
    const { env, A } = await two(), e = await early(env);
    A.state.threads = A.state.threads.filter((t) => t.id !== "X");
    await A.store.flush();
    await sleep(5);
    const s = ChatStore.openNow(late(env, e, { channel: null }), e.recs), st = s.loaded;
    s.attach(st);
    st.threads.find((t) => t.id === "X").pinned = true;
    s.save(st);
    await s.flush();
    check((await stored(env, "X")).deleted !== undefined && !st.threads.some((t) => t.id === "X"), "…pinned here before it was heard: still deleted, its messages never back in the store", await stored(env, "X"));
  }
  {
    // (that tab closed as its write went through: its journal says the write is done, which the early read hasn't seen)
    const { env, A } = await two(), e = await early(env);
    A.state.threads = A.state.threads.filter((t) => t.id !== "X");
    A.store.save(A.state);
    A.store.pagehide();
    await sleep(20);
    const journal = [...env.local.m.keys()].find((k) => k.startsWith(JOURNAL_PREFIX));
    if (!journal) env.local.setItem(JOURNAL_PREFIX + "gone", JSON.stringify({ at: Date.now(), tab: [...env.backend.meta.map.keys()].find((k) => k.startsWith("tab:")).slice(4), seq: 1, items: [], deleted: [{ id: "X", at: Date.now() }] }));
    const s = await ChatStore.open(late(env, e, { channel: null, initial: e.recs }));
    check(s.loaded.threads.every((t) => t.id !== "X") && s.loaded.threads.some((t) => t.id === "Y"), "…deleted by a tab that closed at once: gone here", s.loaded.threads.map((t) => t.id));
  }
}

{
  // The Turns view's state, two tabs (reader-model.ts): tab A opens a turn and stars it, tab B (a stale copy of the chat,
  // its own marks) marks another unread and stars it; whatever the order of their writes, every mark of both is kept,
  // in the store and in each tab's memory. Then A marks all read and goes away before its write: the journal keeps it.
  const R = await import("./reader-model.ts");
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env);
  A.state.threads.push(thread("R", [user("a", "one", { time: 10 }), turn("t1", ["r1"], { started: 11, finished: 12, outcome: "completed" }), user("b", "two", { time: 20 }), turn("t2", ["r2"], { started: 21, finished: 22, outcome: "completed" })], { reader: { v: "turns", w: 0 } }));
  await A.store.flush();
  const B = await tab(env);
  const items = R.readerItems(A.x("R"));
  A.x("R").reader = R.setStarred(items[0], true, R.markRead(items, items[0], A.x("R").reader));
  B.x("R").reader = R.setStarred(items[1], true, R.markUnread(items[1], B.x("R").reader));
  B.x("R").entries.push(user("c", "from B", { time: 30 }));
  await B.store.flush(); await A.store.flush();
  const stored1 = (await storedThread(env, "R")).reader;
  const marks = (st) => ({ readA: R.isRead(items[0], st), unreadB: !R.isRead(items[1], st), stars: [...(st?.s ?? [])].sort().join() });
  const want = JSON.stringify({ readA: true, unreadB: true, stars: "u:a,u:b" });
  check(JSON.stringify(marks(stored1)) === want && texts(await storedThread(env, "R")).join() === "one,two,from B", "two tabs' read marks and stars: both kept in the store (B wrote first, A's stale copy after)", stored1);
  check(JSON.stringify(marks(A.x("R").reader)) === want, "…and in the tab that wrote last", A.x("R").reader);
  await sleep(60); await B.store.takeRemote();
  check(JSON.stringify(marks(B.x("R").reader)) === want && B.x("R").reader.v === "turns", "…and in the other, as it hears the write", B.x("R").reader);
  // (A marks all read; its write never finishes: the page is gone)
  A.x("R").reader = R.markAllRead(R.readerItems(A.x("R")), A.x("R").reader, 1000);
  A.store.save(A.state);
  env.backend.update = async () => { throw new Error("page gone"); };
  A.store.pagehide();
  await sleep(10);
  const fresh = memoryBackend();
  for (const [k, v] of env.backend.recs) fresh.recs.set(k, v);
  const C = await tab({ ...env, backend: fresh });
  const cr = C.x("R")?.reader;
  check(!!cr && R.readerItems(C.x("R")).every((it) => R.isRead(it, cr)) && [...(cr.s ?? [])].sort().join() === "u:a,u:b", "a tab gone before its write: the next page has its Mark all read (its journal), the stars kept", cr);
}

{
  // The same turn opened in two tabs, in one as it still ran, in the other once it had ended, an earlier one unread (so
  // the watermark can't cover it): read in both, whichever writes last
  const R = await import("./reader-model.ts");
  for (const endFirst of [true, false]) {
    const env = { backend: memoryBackend(), bus: bus(), local: kv() }, A = await tab(env), B = await tab(env);
    const run = turn("t2", ["working"], { started: 100_000 });
    A.state.threads.push(thread("O", [user("a", "one", { time: 10 }), turn("t1", ["r1"], { started: 11, finished: 12, outcome: "completed" }), user("b", "two", { time: 100_000 }), run], { reader: { v: "turns", w: 0 } }));
    await A.store.flush();
    await sleep(80);
    const open = (T) => { const x = T.x("O"), items = R.readerItems(x); x.reader = R.markRead(items, items[1], x.reader); };
    open(B);
    Object.assign(A.x("O").entries[3], { outcome: "completed", state: "completed", finished: 100_005 });
    open(A);
    for (const T of endFirst ? [A, B] : [B, A]) await T.store.flush();
    await sleep(120);
    const read = (t) => R.isRead(R.readerItems(t)[1], t.reader) && !R.isRead(R.readerItems(t)[0], t.reader);
    check(read(await storedThread(env, "O")) && read(A.x("O")) && read(B.x("O")), `a turn opened in one tab while it ran and in the other at its end (${endFirst ? "the ended" : "the running"} copy written first): read`, [(await storedThread(env, "O")).reader, A.x("O").reader, B.x("O").reader]);
  }
}

// ---- a queued message that goes out with task updates (preface.ts: its id then says so) while another tab has the chat
{
  const env = { backend: memoryBackend(), bus: bus(), local: kv() };
  const A = await tab(env);
  const q = user("q", "after this", { mode: "queued" });
  A.state.threads.push(thread("X", [user("h", "hello"), q]));
  await A.store.flush();
  const B = await tab(env);
  Object.assign(q, { id: "sbp.6.q", mode: "sent", context: "[note]" });
  B.x().entries.push(user("b", "from B"));
  await B.store.flush(); await A.store.flush();
  await sleep(60); await B.store.takeRemote(); await A.store.takeRemote();
  const all = [await storedThread(env, "X"), A.x(), B.x()].map((t) => t.entries.filter((e) => e.text === "after this"));
  check(all.every((l) => l.length === 1 && l[0].id === "sbp.6.q" && l[0].mode === "sent" && l[0].context === "[note]"), "a queued message sent with task updates while another tab has the chat: once, as sent, in the store and in both tabs", all);
  check(A.x().entries.includes(q), "…and still the message object the session holds");
}

// ---- a page gone into the back/forward cache (cached()): what it had to keep is kept, and nothing it does after is; shown
// again, it finishes its own write as any tab
{
  const setup = async (more = {}) => {
    const env = { backend: memoryBackend(), bus: bus(), local: kv() }, clock = { t: Date.now() };
    const A = await tab({ ...env, now: () => clock.t }, more);
    A.state.threads.push(thread("C", [user("c1", "one")], { title: "first" }), thread("D", [user("d1", "dee")]));
    A.state.current = "C";
    await A.store.flush();
    const B = await tab({ ...env, now: () => clock.t });
    return { env, A, B, clock };
  };
  const journals = (env) => [...env.local.m.keys()].filter((k) => k.startsWith(JOURNAL_PREFIX));
  /** The store's writes held at their start until `go()`, as in a page frozen before its write began. */
  const held = (env) => { const real = env.backend.update; let go; const p = new Promise((r) => (go = r)); env.backend.update = async (ids, fn) => { await p; return real(ids, fn); }; return () => { env.backend.update = real; go(); }; };
  {
    // (not frozen at once: its last write goes, told to the other tabs; then nothing)
    const { env, A, B, clock } = await setup();
    A.x("C").entries.push(user("c2", "waiting")); A.store.save(A.state);
    A.store.cached();
    A.x("C").entries.push(user("late", "too late")); A.store.save(A.state);
    await sleep(80);
    check(texts(await storedThread(env, "C")).join() === "one,waiting" && !!(await storedThread(env, "D")) && !journals(env).length && texts(B.x("C")).join() === "one,waiting", "cached: what waited is stored, the other tabs told, and a change made after isn't", { c: texts(await storedThread(env, "C")), b: texts(B.x("C")), j: journals(env) });
    // (then another tab's writes and a late change of its own: neither stored state nor its copy moves)
    B.x("C").entries.push(user("b1", "from B")); B.x("C").title = "B's"; B.state.threads = B.state.threads.filter((t) => t.id !== "D"); B.store.save(B.state); await B.store.flush();
    const local = JSON.stringify([...env.local.m]), rec = JSON.stringify([...env.backend.recs]), copy = JSON.stringify(A.state), drawn = A.changed.length;
    A.store.save(A.state); A.store.setLive(["t"]); A.store.pagehide(); A.store.cached(); void A.store.takeRemote(); void A.store.takeLegacy(JSON.stringify({ threads: [thread("old", [user("o", "o")])] })); await A.store.flush();
    clock.t += 60_000;
    await sleep(500);
    check(JSON.stringify([...env.local.m]) === local && JSON.stringify([...env.backend.recs]) === rec && JSON.stringify(A.state) === copy && A.changed.length === drawn, "…then nothing: no save, merge, journal, index or live mark of its own, whatever asks for one");
    check((await A.store.shownAgain()) === true && !A.store.leaveAtRisk(), "…shown again, nothing is only in it");
  }
  for (const how of ["shown again", "long after"]) {
    // (frozen before its write began, the other tab going on in the same chat; its write, woken, is merged with that)
    const { env, A, clock } = await setup();
    A.x("C").entries.push(user("c2", "waiting")); A.x("C").title = "A's"; A.x("C").pinned = true; A.store.save(A.state);
    const go = held(env);
    A.store.cached();
    await sleep(5); // (asked for, and held)
    const j = journals(env).length;
    clock.t += 1000;
    const rec = env.backend.recs.get("C"), c = JSON.parse(rec.json);
    c.title = "B's, later"; c.entries.push(user("b1", "from B"));
    env.backend.recs.set("C", { ...rec, rev: rec.rev + 1, at: clock.t, json: JSON.stringify(c) });
    clock.t += 5000;
    let kept = null;
    const again = how === "shown again" ? A.store.shownAgain().then((v) => (kept = v)) : null;
    await sleep(5);
    const early = kept;
    go(); await again; await sleep(30);
    const f = await storedThread(env, "C");
    check(j === 1 && early === null && (!again || kept === true) && texts(f).sort().join() === "from B,one,waiting" && f.title === "B's, later" && f.pinned === true && !journals(env).length, `cached and frozen before its write, ${how}: written then${again ? ", and only then said to be kept" : ""}: both tabs' messages, its pin, and the later of two names`, { j, early, kept, t: texts(f), title: f.title, pinned: f.pinned, left: journals(env) });
  }
  {
    // (its journal merged and removed by a page loaded meanwhile, which then deleted the chat and renamed another: the
    //  held write, woken in time, changes neither)
    const { env, A, clock } = await setup();
    A.x("C").title = "A's"; A.x("D").title = "D of A"; A.store.save(A.state);
    const real = env.backend.update; let go; const p = new Promise((r) => (go = r));
    env.backend.update = async (ids, fn) => { await p; return real(ids, fn); };
    A.store.cached();
    await sleep(5);
    env.backend.update = real;
    const F = await tab({ ...env, now: () => clock.t });
    await F.store.flush();
    const merged = F.x("C").title === "A's" && !journals(env).length;
    F.x("D").title = "D of F"; F.state.threads = F.state.threads.filter((t) => t.id !== "C"); F.store.save(F.state); await F.store.flush();
    go(); await sleep(30);
    check(merged && (await stored(env, "C")).deleted > 0 && (await storedThread(env, "D")).title === "D of F", "a cached page's write that begins after another page merged its journal: not made", { merged, c: await stored(env, "C"), d: (await storedThread(env, "D"))?.title });
  }
  {
    // (a write under way as it goes, holding all there is: the journal isn't left for a later page to merge again)
    const { env, A } = await setup();
    const real = env.backend.update; let go; const p = new Promise((r) => (go = r));
    env.backend.update = async (ids, fn) => { await p; return real(ids, fn); };
    A.x("C").title = "under way"; A.store.save(A.state); void A.store.flush();
    await sleep(5);
    A.store.cached();
    const j = journals(env).length;
    go(); await sleep(30);
    check(j === 1 && !journals(env).length && (await storedThread(env, "C")).title === "under way", "a write under way as the page is cached, with all it had: stored, its journal removed", { j, left: journals(env) });
  }
  {
    // (storage full: neither written nor in the journal: said when it's shown again, for as long as it is; then kept)
    const { env, A } = await setup();
    const real = env.backend.update, set = env.local.setItem;
    const full = () => { throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); };
    env.backend.update = async () => full(); env.local.setItem = full;
    A.x("C").entries.push(user("c2", "only here")); A.store.save(A.state);
    A.store.cached();
    const first = await A.store.shownAgain(), risk = A.store.leaveAtRisk();
    env.backend.update = real; env.local.setItem = set;
    const then = A.store.leaveAtRisk();
    const F = await tab(env);
    const listed = JSON.parse(env.local.getItem(INDEX_KEY)).threads.map((t) => t.id);
    check(first === false && risk === true && then === false && texts(F.x("C")).join() === "one,only here" && !!F.x("D") && listed.includes("D"), "cached with storage full: said to be in this page alone, until there's room; then in its journal", { first, risk, then, t: texts(F.x("C")) });
  }
  {
    // (another tab's change being read as it goes, or heard after: not taken into its copy, nor drawn)
    const { env, A, B } = await setup();
    const real = env.backend.get; let go; const p = new Promise((r) => (go = r));
    env.backend.get = async (ids) => { await p; return real(ids); };
    B.x("C").entries.push(user("b1", "from B")); B.store.save(B.state); await B.store.flush();
    void A.store.takeRemote(); await sleep(5);
    A.store.cached(); go(); env.backend.get = real;
    await sleep(20);
    const reading = texts(A.x("C")).join();
    B.x("C").entries.push(user("b2", "B again")); B.store.save(B.state); await B.store.flush();
    await sleep(80);
    check(reading === "one" && texts(A.x("C")).join() === "one" && !A.changed.length, "cached while it read another tab's change, and told of one after: neither taken", { reading, t: texts(A.x("C")), changed: A.changed });
  }
  {
    // (idle, or gone before it had its chats: nothing at all)
    const { env, A } = await setup();
    const local = JSON.stringify([...env.local.m]);
    A.store.cached(); await sleep(20);
    const E = await ChatStore.open({ ...env, tab: "early" });
    E.cached(); E.attach({ threads: [thread("mine", [])], current: "mine" }); E.save({ threads: [thread("mine", [user("x", "x")])], current: "mine" }); await sleep(350);
    check(JSON.stringify([...env.local.m]) === local && !env.backend.recs.has("mine"), "cached with nothing waiting, or before it had its chats: nothing written");
  }
  // ---- what two tabs changed in one chat, each left with its own waiting: each piece of it as it was changed last
  const art = (id, body, turn_id = "t1") => ({ id, kind: "code", title: id, body, turn_id });
  /** Tabs over one store whose writes are held one by one (`hold`), as in pages frozen apart. */
  const held1 = async (n) => {
    const env = { backend: memoryBackend(), bus: bus(), local: kv() }, clock = { t: 1e12 };
    const S = await tab({ ...env, now: () => clock.t });
    S.state.threads.push(thread("C", [user("c1", "one")], { title: "first", artifacts: [art("report", "print(1)"), art("other", "o1")] })); S.state.current = "C";
    S.store.save(S.state); await S.store.flush();
    const tabs = [];
    for (let i = 0; i < n; i++) {
      const gate = { p: null, q: null };
      const T = await tab({ ...env, now: () => clock.t, backend: { ...env.backend, update: async (ids, fn) => { if (gate.p) await gate.p; const q = gate.q; await env.backend.update(ids, fn); await q; } } });
      T.hold = () => { let go; gate.p = new Promise((r) => (go = r)); return () => { gate.p = null; go(); }; };
      // (written, but not heard of till then)
      T.unheard = () => { let go; gate.q = new Promise((r) => (go = r)); return () => { gate.q = null; go(); }; };
      T.set = (f) => { f(T.x("C")); T.store.save(T.state); };
      tabs.push(T);
    }
    clock.t += 1000;
    const next = async () => { const F = await tab({ ...env, now: () => clock.t }); await F.store.flush(); return storedThread(env, "C"); };
    return { env, clock, tabs, next };
  };
  const bodies = (t) => t.artifacts.map((a) => a.id + "=" + a.body).join();
  for (const later of ["closed", "changed"]) {
    // (a file's tab closed in one tab and changed in another, both waiting: the later holds. Closed, nothing kept has its name)
    const path = "loc:machine:m1:/secret.txt", { env, clock, tabs: [A, B], next } = await held1(2);
    A.set((c) => { c.artifacts.push(art(path, "s1")); }); await A.store.flush(); for (let i = 0; i < 100 && B.x("C").artifacts.length < 3; i++) await sleep(5);
    clock.t += 1000;
    const had = B.x("C").artifacts.length === 3, goA = A.hold(), goB = B.hold(), close = () => A.set((c) => { c.artifacts = c.artifacts.filter((a) => a.id !== path); c.closed = []; }), change = () => B.set((c) => { c.artifacts = c.artifacts.map((a) => (a.id === path ? art(path, "s2", "t9") : a)); });
    if (later === "closed") { change(); clock.t += 1000; close(); } else { close(); clock.t += 1000; change(); }
    goA(); await A.store.flush();
    const rec = JSON.stringify(await stored(env, "C"));
    goB(); await B.store.flush(); await A.store.flush();
    const c = await next(), all = JSON.stringify([...env.backend.recs.values()]) + [...env.local.m.values()].join();
    check(had && !rec.includes("secret.txt") && c.artifacts.some((a) => a.id === path) === (later === "changed") && all.includes("secret.txt") === (later === "changed"), `a file's tab closed in one tab and changed in another, ${later} last: ${later === "closed" ? "gone, its name too" : "kept as changed"}`, { had, rec: rec.slice(-300), c: c.artifacts });
  }
  {
    const { clock, tabs: [A, B], next } = await held1(2);
    A.hold(); B.hold();
    A.set((c) => { c.title = "A's"; c.artifacts = [art("report", "print(2)", "t2"), c.artifacts[1]]; }); A.store.cached(); await sleep(5);
    clock.t += 1000;
    B.set((c) => { c.pinned = true; c.artifacts = [c.artifacts[0], art("other", "o2", "t3")]; c.entries.push(user("b1", "from B")); }); B.store.cached(); await sleep(5);
    clock.t += 5000;
    const c = await next();
    check(c.title === "A's" && c.pinned === true && texts(c).join() === "one,from B" && bodies(c) === "report=print(2),other=o2", "two tabs left with different changes to one chat: all of them kept", { title: c.title, pinned: c.pinned, t: texts(c), a: bodies(c) });
  }
  for (const first of [0, 1]) {
    // (whichever journal is read first)
    const { clock, tabs, next } = await held1(2);
    for (const i of [first, 1 - first]) { const T = tabs[i], n = i === first ? "earlier" : "later"; T.hold(); T.set((c) => { c.title = n; c.artifacts = [art("report", n, "t" + n), c.artifacts[1]]; }); T.store.cached(); await sleep(5); clock.t += 1000; }
    const c = await next();
    check(c.title === "later" && bodies(c) === "report=later,other=o1", `two tabs left with the same name and artifact changed, the ${first ? "second" : "first"} opened left first: the later change of each`, { title: c.title, a: bodies(c) });
  }
  {
    // (each change by the time it was made, though they wait for one write: a message added after another tab's changes
    //  makes this tab's earlier ones no later)
    const { clock, tabs: [A, B], next } = await held1(2), both = (n) => (c) => { c.title = n; c.artifacts = [art("report", n, "t2"), c.artifacts[1]]; };
    A.hold(); B.hold();
    A.set(both("earlier"));
    clock.t += 100; B.set(both("later")); B.store.cached(); await sleep(5);
    clock.t += 100; A.set((c) => c.entries.push(user("a1", "from A"))); A.store.cached(); await sleep(5);
    const c = await next();
    check(c.title === "later" && bodies(c) === "report=later,other=o1" && texts(c).join() === "one,from A", "a name and an artifact changed, then again in another tab, then a message here before any was written: the later name and artifact, and the message", { title: c.title, a: bodies(c), t: texts(c) });
  }
  {
    // (…and as two open tabs, whichever writes last)
    for (const first of [0, 1]) {
      const { env, clock, tabs } = await held1(2);
      tabs[0].set((c) => { c.title = "earlier"; }); clock.t += 100; tabs[1].set((c) => { c.title = "later"; }); clock.t += 100;
      await tabs[first].store.flush(); await tabs[1 - first].store.flush(); await sleep(60); for (const T of tabs) await T.store.flush();
      const got = [(await storedThread(env, "C")).title, ...tabs.map((T) => T.x("C").title)].join();
      check(got === "later,later,later", `one chat named in two open tabs, the ${first ? "later" : "earlier"} name written first: the later name, stored and in both`, got);
    }
  }
  const undone = {
    title: [(c) => { c.title = "Intermediate"; c.pinned = true; }, (c) => { c.title = "first"; delete c.pinned; }, (c) => `${c.title},${!!c.pinned}`, "first,false"],
    artifact: [(c) => { c.artifacts = [art("report", "Intermediate", "t2"), c.artifacts[1]]; }, (c) => { c.artifacts = [art("report", "print(1)"), c.artifacts[1]]; }, bodies, "report=print(1),other=o1"],
    "closed tab": [(c) => { c.closed = ["report"]; }, (c) => { c.closed = []; }, (c) => (c.closed ?? []).join(), ""],
    star: [(c) => { c.reader = { s: ["u:c1"], u: ["u:c1"], v: "log" }; }, (c) => { c.reader = {}; }, (c) => JSON.stringify([c.reader?.s ?? [], c.reader?.u ?? [], c.reader?.v ?? null]), "[[],[],null]"],
  };
  for (const [what, [change, back, of, want]] of Object.entries(undone)) {
    for (const how of ["shown again", "frozen for good", "left"]) for (const slow of ["hold", "unheard"]) {
      // (changed, and back while that is being written (its write yet to begin, or written and not heard of); the page
      //  then left)
      const { env, clock, tabs: [A], next } = await held1(1);
      const go = A[slow](); A.set(change); void A.store.flush(); await sleep(5);
      clock.t += 100; A.set(back);
      if (how === "left") A.store.pagehide(); else A.store.cached();
      if (how === "frozen for good") A.hold(); // (the write after the one under way never comes)
      clock.t += 100; go(); if (how === "frozen for good") A.hold();
      const kept = how === "shown again" ? await A.store.shownAgain() : true;
      await sleep(30);
      const now = of(await storedThread(env, "C")), c = of(await next());
      check(kept && c === want && (how === "frozen for good" || now === want), `a ${what} changed, and back while that was being written, the page ${how} (${slow}): as it was before`, { now, c });
    }
    for (const stored of [true, false]) {
      // (changed and left in one tab; changed and back in another since, that stored in between or not)
      const { clock, tabs: [A, B], next } = await held1(2);
      A.hold(); A.set(change); A.store.cached(); await sleep(5);
      clock.t += 1000; B.set(change); if (stored) await B.store.flush();
      clock.t += 1000; B.set(back); await B.store.flush();
      const c = of(await next());
      check(c === want, `a ${what} changed as the page left, then changed and back in another tab (${stored ? "each stored" : "stored once"}): as it was before`, c);
    }
    {
      // (changed and back in one tab, then changed in another: that is the last)
      const { clock, tabs: [A, B], next } = await held1(2);
      A.hold(); A.set(change); clock.t += 100; A.set(back); A.store.cached(); await sleep(5);
      clock.t += 1000; B.set(change); await B.store.flush();
      const c = of(await next());
      check(c !== want, `a ${what} changed and back as the page left, then changed in another tab: that change`, c);
    }
  }
  {
    // (a chat made here, named again while its first write is under way: the last name)
    const { env, clock, tabs: [A], next: _n } = await held1(1);
    const go = A.hold(); A.state.threads.push(thread("N", [user("n1", "new")], { title: "N1" })); A.store.save(A.state); void A.store.flush(); await sleep(5);
    clock.t += 100; A.x("N").title = "N2"; A.store.save(A.state); A.store.cached(); A.hold(); go(); A.hold(); await sleep(30);
    await _n();
    const n = await storedThread(env, "N");
    check(n?.title === "N2", "a new chat named again while its first write was under way, then frozen: the last name", n?.title);
  }
  {
    // (a journal of a tab that changed only the name says nothing of an artifact another journal changed)
    const { clock, tabs: [A, B, C], next } = await held1(3), rewrite = (v) => (c) => { c.artifacts = [art("report", v), c.artifacts[1]]; };
    for (const T of [A, B, C]) T.hold();
    A.set(rewrite("earlier")); A.store.cached(); await sleep(5);
    clock.t += 100; C.set(rewrite("later"));
    clock.t += 100; B.set((c) => { c.title = "B's"; }); B.store.cached(); await sleep(5);
    C.store.cached(); await sleep(5);
    const c = await next();
    check(bodies(c) === "report=later,other=o1" && c.title === "B's", "three journals: an artifact changed in two, and between them a name in one that never saw it: the later artifact", { a: bodies(c), title: c.title });
  }
  // ---- the computer's clock set back: what is changed after is later all the same
  const HOUR = 3_600_000;
  const pieces = {
    title: [(c) => c.title, (c) => { c.title = "fast"; }, (c) => { c.title = "after"; }],
    pin: [(c) => !!c.pinned, (c) => { c.pinned = true; }, (c) => { delete c.pinned; }],
    artifact: [(c) => c.artifacts[0].body, (c) => { c.artifacts = [art("report", "fast"), c.artifacts[1]]; }, (c) => { c.artifacts = [art("report", "after"), c.artifacts[1]]; }],
    "closed tab": [(c) => (c.closed ?? []).join(), (c) => { c.closed = ["report"]; }, (c) => { c.closed = []; }],
    star: [(c) => (c.reader?.s ?? []).join(), (c) => { c.reader = { ...c.reader, s: ["u:c1"] }; }, (c) => { c.reader = { ...c.reader, s: [] }; }],
    "unread mark": [(c) => (c.reader?.u ?? []).join(), (c) => { c.reader = { ...c.reader, u: ["u:c1"] }; }, (c) => { c.reader = { ...c.reader, u: [] }; }],
    "Turns view": [(c) => c.reader?.v ?? "", (c) => { c.reader = { ...c.reader, v: "log" }; }, (c) => { c.reader = { ...c.reader, v: "turns" }; }],
    "open model": [(c) => c.openModel?.model ?? "", (c) => { c.openModel = { provider: "p", model: "fast" }; }, (c) => { c.openModel = { provider: "p", model: "after" }; }],
    "working folder": [(c) => c.omFolder ?? "", (c) => { Object.assign(c, { omFolder: "/fast", omFolderAt: "", omOld: [] }); }, (c) => { Object.assign(c, { omFolder: "/after", omFolderAt: "", omOld: [] }); }],
  };
  for (const [what, [of, fast, after]] of Object.entries(pieces)) {
    const want = (() => { const c = thread("C", [], { artifacts: [art("report", "x"), art("other", "o1")] }); fast(c); after(c); return of(c); })();
    for (const how of ["left", "cached"]) {
      // (one tab: changed with the clock an hour fast, and again once it is right; left before that write ends)
      const { clock, tabs: [A], next } = await held1(1);
      clock.t += HOUR; A.set(fast); await A.store.flush();
      clock.t -= HOUR; A.hold(); A.set(after); if (how === "left") A.store.pagehide(); else A.store.cached(); await sleep(5);
      const c = of(await next());
      check(c === want, `a ${what} changed with the clock fast, then again with it right, the page ${how} before that is written: the last change`, { c, want });
    }
    for (const first of ["the other", "this"]) for (const waits of [false, true]) {
      // (two tabs: changed in one, the other only adding a message and another field, whichever is written first, and
      //  the change left in a journal or written)
      if (waits && first === "this") continue; // (written by neither first)
      const { clock, tabs: [A, B], next } = await held1(2);
      clock.t += HOUR; A.set(fast); await A.store.flush(); await sleep(5);
      await B.store.takeRemote();
      clock.t -= HOUR;
      if (waits) A.hold();
      A.set(after); clock.t += 100; B.set((c) => { c.entries.push(user("b1", "from B")); c.mark = "B's"; });
      if (waits) { A.store.cached(); await B.store.flush(); }
      else for (const T of first === "this" ? [A, B, A] : [B, A, B]) { await T.store.flush(); await sleep(2); }
      if (!waits) for (const T of [A, B]) await T.store.takeRemote();
      const c = await next();
      const seen = waits ? [] : [A, B].map((T) => of(T.x("C")));
      check(of(c) === want && c.mark === "B's" && texts(c).join() === "one,from B" && seen.every((v) => v === want), `a ${what} changed in one tab after the clock was set back, a message and another field in the other, ${waits ? "the first left waiting" : first + " tab written first"}: all of them, in both tabs`, { c: of(c), mark: c.mark, seen, want });
    }
  }
  {
    // (a chat deleted after the clock was set back: deleted, whatever copies began, or were left, with it fast)
    for (const how of ["stored", "waiting"]) {
      const { env, clock, tabs: [A], next } = await held1(1);
      clock.t += HOUR;
      const B = await tab({ ...env, now: () => clock.t }), gate = {}, C = await tab({ ...env, now: () => clock.t, backend: { ...env.backend, update: async (ids, fn) => { if (gate.p) await gate.p; return env.backend.update(ids, fn); } } });
      A.set((c) => { c.title = "fast"; }); await A.store.flush(); await sleep(40);
      gate.p = new Promise(() => {}); C.x("C").entries.push(user("c9", "left waiting")); C.store.save(C.state); C.store.cached(); // (a journal of the chat)
      clock.t -= HOUR;
      if (how === "waiting") A.hold();
      A.state.threads = A.state.threads.filter((t) => t.id !== "C"); A.store.save(A.state);
      if (how === "waiting") A.store.cached(); else await A.store.flush();
      const F = await tab({ ...env, now: () => clock.t }); await F.store.flush();
      B.x("C")?.entries.push(user("b1", "from B")); B.store.save(B.state); await B.store.flush(); await sleep(40);
      const G = await tab({ ...env, now: () => clock.t });
      check((await stored(env, "C"))?.deleted !== undefined && !F.x("C") && !B.x("C") && !G.x("C"), `a chat deleted after the clock was set back (its deletion ${how}), another tab's copy and a journal from before: it stays deleted`, { rec: await stored(env, "C"), F: !!F.x("C"), B: !!B.x("C"), G: !!G.x("C") });
    }
  }
  {
    // (…its deletion heard while a read of it from before is on its way)
    const { env, clock, tabs: [A] } = await held1(1);
    clock.t += HOUR; A.set((c) => { c.title = "fast"; }); await A.store.flush();
    let go; const gate = new Promise((r) => (go = r)); let slow = false;
    const B = await tab({ ...env, now: () => clock.t, backend: { ...env.backend, get: async (ids) => { const v = await env.backend.get(ids); if (slow) { slow = false; await gate; } return v; } } });
    A.set((c) => { c.title = "again"; }); slow = true; await A.store.flush(); await sleep(40);
    clock.t -= HOUR; A.state.threads = A.state.threads.filter((t) => t.id !== "C"); A.store.save(A.state); await A.store.flush();
    B.store.save(B.state); go(); await sleep(60); await B.store.takeRemote(); await B.store.flush();
    check((await stored(env, "C"))?.deleted !== undefined && !B.x("C"), "a chat deleted after the clock was set back, a read of it from before coming late: gone there too", { rec: await stored(env, "C"), b: !!B.x("C") });
  }
  for (const [what, [of, fast, after]] of Object.entries(pieces)) for (const n of [1, 2]) for (const how of ["cached", "refused", "a record without times"]) {
    // (changed with the clock an hour fast; that heard by both, and the clock right again: changed in one tab, once or
    //  twice, its write not made, and five minutes later in the other, back to what it was with the clock fast)
    const { env, clock, tabs: [A, B], next } = await held1(2);
    clock.t += HOUR; A.set(fast); await A.store.flush();
    let tabs = [A, B];
    if (how === "a record without times") {
      const { times: _t, ...rec } = env.backend.recs.get("C"); env.backend.recs.set("C", { ...rec, rev: rec.rev + 1 });
      tabs = []; for (let i = 0; i < 2; i++) { const g = {}, T = await tab({ ...env, now: () => clock.t, backend: { ...env.backend, update: async (ids, fn) => { if (g.p) await g.p; return env.backend.update(ids, fn); } } }); T.hold = () => { let go; g.p = new Promise((r) => (go = r)); return () => { g.p = null; go(); }; }; T.set = (f) => { f(T.x("C")); T.store.save(T.state); }; tabs.push(T); }
    } else await B.store.takeRemote();
    const [X, Y] = tabs, want = of(X.x("C"));
    clock.t += 60_000 - HOUR; const go = X.hold();
    X.set(after); if (n === 2) { clock.t += 1000; X.set(fast); clock.t += 1000; X.set(after); }
    if (how !== "refused") { X.store.cached(); await sleep(5); }
    clock.t += 300_000; Y.set(after); clock.t += 10; Y.set(fast); await Y.store.flush();
    let got = [];
    if (how === "refused") { go(); await X.store.flush(); for (const T of [X, Y, X]) { await T.store.takeRemote(); await T.store.flush(); } got = [X, Y].map((T) => of(T.x("C"))); }
    got.push(of(await next()));
    check(got.every((v) => v === want), `a ${what} changed with the clock fast; with it right, changed in one tab ${n === 1 ? "once" : "three times"}, unwritten (${how}), then in another: the later change`, { got, want });
  }
  for (const order of [0, 1]) {
    // (an artifact taken out in one journal, a name in another that never saw that, the chat written since both)
    const { clock, tabs: [A, B, C], next } = await held1(3);
    A.hold(); B.hold();
    const of = [() => { A.set((c) => { c.artifacts = [c.artifacts[1]]; }); A.store.cached(); }, () => { B.set((c) => { c.title = "B's"; }); B.store.cached(); }];
    for (const f of order ? of.reverse() : of) { f(); await sleep(5); clock.t += 100; }
    C.set((c) => c.entries.push(user("c2", "from C"))); await C.store.flush();
    const c = await next();
    check(bodies(c) === "other=o1" && c.title === "B's" && texts(c).join() === "one,from C", `an artifact taken out in one journal, and a name in the one ${order ? "before" : "after"} it, the chat written since: it stays out`, { a: bodies(c), title: c.title, t: texts(c) });
  }
  {
    // (localStorage full: the clock's record, made at load, is written over)
    const { env, clock, tabs: [A, B] } = await held1(2);
    clock.t += HOUR; A.set((c) => { c.title = "fast"; }); await A.store.flush(); await B.store.takeRemote();
    env.local.full = 30; clock.t -= HOUR;
    A.hold(); A.set((c) => { c.title = "earlier"; }); clock.t += 1000; B.set((c) => { c.title = "later"; }); await B.store.flush();
    check(Number(env.local.getItem("sagebrush-agents-clock-v1")) === env.backend.recs.get("C").times.by.title && B.x("C").title === "later", "the clock's record holds the last change's time", [env.local.getItem("sagebrush-agents-clock-v1"), env.backend.recs.get("C").times]);
  }
  // ---- many of these at once. Every field's last change is what it has in the end, in every copy, whatever the clock did
  const without = (l, x) => (l ?? []).filter((y) => y !== x), flip = (l, x) => ((l ?? []).includes(x) ? without(l, x) : [...(l ?? []), x]);
  const FIELDS = {
    title: [(c) => c.title, (c, v) => { c.title = v; }],
    mark: [(c) => c.mark, (c, v) => { c.mark = v; }],
    art: [(c) => c.artifacts.find((a) => a.id === "report").body, (c, v) => { c.artifacts = c.artifacts.map((a) => (a.id === "report" ? art("report", v) : a)); }],
    pin: [(c) => String(!!c.pinned), (c) => { if (c.pinned) delete c.pinned; else c.pinned = true; }],
    other: [(c) => String(c.artifacts.some((a) => a.id === "other")), (c) => { c.artifacts = c.artifacts.some((a) => a.id === "other") ? c.artifacts.filter((a) => a.id !== "other") : [...c.artifacts, art("other", "o")]; }],
    closed: [(c) => String((c.closed ?? []).includes("report")), (c) => { c.closed = flip(c.closed, "report"); }],
    star: [(c) => String((c.reader?.s ?? []).includes("u:c0")), (c) => { c.reader = { ...c.reader, s: flip(c.reader?.s, "u:c0") }; }],
  };
  const NAMES = Object.keys(FIELDS), random = (seed) => { let x = seed * 2654435761 >>> 0; return (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; }; };
  /** A tab whose writes can be held (g.p) or refused (g.full). */
  const gated = async (env, clock) => {
    const g = { p: null, full: false }, T = await tab({ ...env, now: () => clock.t, backend: { ...env.backend, update: async (ids, fn) => { if (g.p) await g.p; if (g.full) throw new Error("full"); return env.backend.update(ids, fn); } } });
    return Object.assign(T, { g });
  };
  /** What the session keeps with a chat, changed as it does: messages that wait, are sent, taken back, left to the person or
   *  sent again; an agent's log, each event put in once by its number (its turn's words, the artifact it writes: read again
   *  by a tab that is behind); a second agent's; the working folder and the clears it is named at. `wrong`: what of it isn't
   *  so in these copies. */
  const kept1 = (rnd) => {
    const q = new Map(), log = { I: 0, J: 0 }, last = { I: 0, J: 0 }, folders = [];
    const inQueue = (c) => c.entries.filter((e) => e.kind === "user" && e.mode === "queued" && !e.unsent).map((e) => e.id);
    const line = (c) => c.entries.filter((e) => e.marker === "context-cleared").sort((a, b) => a.time - b.time).at(-1);
    return {
      act(c, n) {
        const op = rnd(9), ws = c.entries.filter((e) => e.kind === "user" && e.mode === "queued"), e = ws[rnd(ws.length || 1)];
        const put = () => { const l = inQueue(c); if (l.length) c.queue = l; else delete c.queue; };
        if (op < 2 || (op < 5 && !e)) { const id = "q" + n; c.entries.push(user(id, id, { mode: "queued" })); q.set(id, {}); put(); return id + " waits"; }
        if (op < 5) {
          const how = e.unsent ? ["again", "removed"][rnd(2)] : ["sent", "removed", "unsent"][rnd(3)];
          if (how === "sent") { e.mode = "sent"; q.get(e.id).sent = true; }
          else if (how === "removed") { c.entries = c.entries.filter((x) => x !== e); c.removed = [...(c.removed ?? []), e.id].sort(); q.get(e.id).removed = true; }
          else { if (how === "unsent") e.unsent = true; else delete e.unsent; e.v = (e.v ?? 0) + 1; }
          put(); return `${e.id} ${how}`;
        }
        if (op < 7) {
          const name = rnd(3) ? "I" : "J", runs = runsOf(c), at = runs.get(name) ?? { agent_seq: 0, agent_since: name === "I" ? 5 : 8 };
          if (at.agent_seq >= log[name]) log[name]++;
          const seq = at.agent_seq + 1; last[name] = Math.max(last[name], seq);
          runs.set(name, { ...at, agent_seq: seq }); putRuns(c, runs);
          let t = c.entries.find((x) => x.turn_id === "T" + name);
          if (!t) c.entries.push(t = turn("T" + name, [""], { started: name === "I" ? 0.5 : 0.6 }));
          t.parts[0].text = "words " + seq; t.seq = seq;
          const a = { ...art("made" + name, "body " + seq, "T" + name), seq };
          c.artifacts = c.artifacts.some((x) => x.id === a.id) ? c.artifacts.map((x) => (x.id === a.id ? a : x)) : [...c.artifacts, a];
          return `${name} ${seq}`;
        }
        if (op < 8) { const k = "k" + n; c.entries.push(user(k, "Context cleared", { mode: "note", marker: "context-cleared" })); return k; }
        const k = line(c); Object.assign(c, { omFolder: "/f" + n, omFolderAt: k?.id ?? "", omOld: [...(c.omOld ?? []), ...(c.omFolder ? [c.omFolder] : []), "/old" + n] }); folders.push([k?.time ?? -1, folders.length, "/f" + n]);
        return `folder /f${n} at ${k?.id ?? "the start"}`;
      },
      wrong(all) {
        const why = [], want = folders.sort((a, b) => b[0] - a[0] || b[1] - a[1])[0]?.[2], word = new Map();
        for (const c of all) {
          for (const [id, x] of q) {
            const es = c.entries.filter((e) => e.id === id), e = es[0];
            if (es.length > 1) why.push(`${id} is there twice`);
            else if (x.sent ? !e || e.mode !== "sent" : x.removed ? e : !e || e.mode !== "queued") why.push(`${id}, ${x.sent ? "sent" : x.removed ? "removed" : "waiting"}, is ${e ? e.mode : "not there"}`);
            const w = `${e?.mode} ${!!e?.unsent}`; if (word.has(id) && word.get(id) !== w) why.push(`${id} differs`); word.set(id, w);
          }
          if (JSON.stringify([...(c.queue ?? [])].sort()) !== JSON.stringify(inQueue(c).sort())) why.push(`the queue is ${c.queue}, waiting are ${inQueue(c)}`);
          for (const name of ["I", "J"]) if (last[name]) {
            const n = last[name], got = [runsOf(c).get(name)?.agent_seq, c.entries.find((e) => e.turn_id === "T" + name)?.parts[0].text, c.artifacts.find((a) => a.id === "made" + name)?.body];
            if (got.join() !== `${n},words ${n},body ${n}`) why.push(`${name}'s log is in to ${n}: ${got}`);
          }
          // (and every folder any tab had before or named, but that one, is an old one)
          const olds = folders.flatMap(([, , f]) => [f, f.replace("/f", "/old")]).filter((f) => f !== want).sort().join();
          if (c.omFolder !== want || [...(c.omOld ?? [])].sort().join() !== olds) why.push(`the folder is ${c.omFolder}, before it ${c.omOld}; not ${want}, before it ${olds}`);
        }
        return [...new Set(why)];
      },
    };
  };
  const chatC = () => thread("C", [user("c0", "zero")], { title: "0", mark: "0", artifacts: [art("report", "0"), art("other", "o")] });
  // ---- three tabs, a clock that jumps both ways, writes refused, pages left (their write lost, or late) and loaded again
  {
    const runs = Number(process.env.FUZZ_RUNS ?? 120), seed0 = Number(process.env.FUZZ_SEED ?? 1), bad = [];
    // (and one that few others show: a folder named at a later clear, but earlier, kept over one named since at an older clear)
    for (const seed of [...Array.from({ length: runs }, (_, i) => seed0 + i), 41111]) {
      if (bad.length >= 3) break;
      const rnd = random(seed), env = { backend: memoryBackend(), bus: bus(), local: kv() }, clock = { t: 1e12 }, log = [], open = () => gated(env, clock);
      const S = await open();
      S.state.threads.push(chatC(), thread("D", [user("d0", "zero")]));
      S.state.current = "C"; S.store.save(S.state); await S.store.flush();
      const tabs = [S, await open(), await open()], late = [], said = ["c0"], more = kept1(rnd);
      let n = 0, deleted = false;
      const lastly = Object.fromEntries(NAMES.map((f) => [f, FIELDS[f][0](S.x("C"))])), given = { title: ["0"], mark: ["0"], art: ["0"] };
      const edit = (T, f, v) => {
        const c = T.x("C"), [get, set] = FIELDS[f], was = get(c);
        if (was === v) return;
        set(c, v); lastly[f] = get(c); given[f]?.push(v); log.push(`${tabs.indexOf(T)} ${f} ${was}->${get(c)} @${clock.t - 1e12}`);
      };
      for (let step = 0; step < 60; step++) {
        const i = rnd(3), T = tabs[i], op = rnd(28);
        clock.t += rnd(50);
        if (op < 7) { const f = NAMES[rnd(NAMES.length)]; edit(T, f, rnd(4) || !given[f] ? "v" + ++n : given[f][rnd(given[f].length)]); T.store.save(T.state); }
        else if (op < 9) { const id = "m" + ++n; T.x("C").entries.push(user(id, id)); said.push(id); T.store.save(T.state); }
        else if (op < 13) { await T.store.flush(); log.push(`${i} flush${T.g.full ? " refused" : ""}`); }
        else if (op < 14) T.g.full = !T.g.full;
        else if (op < 16) { clock.t += (rnd(2) ? 1 : -1) * rnd(3 * HOUR); log.push("clock " + (clock.t - 1e12)); }
        else if (op < 17) { await T.store.takeRemote(); log.push(`${i} hears`); }
        else if (op < 18) { if (T.x("D")) { if (rnd(3)) T.x("D").entries.push(user("d" + ++n, "x")); else { T.state.threads = T.state.threads.filter((t) => t.id !== "D"); deleted = true; log.push(`${i} deletes D`); } T.store.save(T.state); } }
        else if (op >= 20) { log.push(`${i} ${more.act(T.x("C"), ++n)}`); T.store.save(T.state); }
        else {
          // (left: its write made, lost, or late; and a new page in its place)
          const how = rnd(3); let go;
          if (how) T.g.p = new Promise((r) => (go = r));
          T.store.cached(); if (how === 2) late.push([T, go]);
          if (!how) await T.store.shownAgain();
          await sleep(0); tabs[i] = await open(); log.push(`${i} left ${["written", "lost", "late"][how]}`);
        }
        if (late.length && !rnd(6)) { const [L, go] = late.shift(); L.g.p = null; go(); await L.store.shownAgain(); log.push("a late write"); }
        if (!rnd(4)) await sleep(0);
      }
      for (const [L, go] of late) { L.g.p = null; L.g.full = false; go(); await L.store.shownAgain(); }
      for (const T of tabs) { T.g.full = false; T.store.save(T.state); }
      for (let i = 0; i < 4; i++) for (const T of tabs) { await T.store.takeRemote(); await T.store.flush(); }
      const F = await open(); await F.store.flush();
      const rec = await storedThread(env, "C"), all = [rec, ...[F, ...tabs].map((T) => T.x("C"))], why = [];
      for (const f of NAMES) { const vs = all.map(FIELDS[f][0]); if (vs.some((v) => v !== lastly[f])) why.push(`${f} is ${[...new Set(vs)]}, last changed to ${lastly[f]}`); }
      if (all.some((t) => said.some((id) => !t.entries.some((e) => e.id === id)))) why.push("a message is missing");
      why.push(...more.wrong(all));
      if (deleted && ((await stored(env, "D")).deleted === undefined || [F, ...tabs].some((T) => T.x("D")))) why.push("a deleted chat is back");
      if (why.length) bad.push({ seed, why, log: log.slice(-60) });
    }
    if (process.env.FUZZ_LOG) for (const b of bad) console.log(b.seed, b.why, b.log.join("\n  "));
    check(!bad.length, `${runs + 1} runs of three tabs changing, leaving and loading, the clock jumping both ways, writes refused: each field as it was changed last, nothing said is lost, sent and removed messages wait nowhere, all copies the same`, bad.map((b) => [b.seed, b.why]));
  }
  // ---- journals merged in every order, all by one page or each by a page of its own: always the same chat, each field as it
  // was changed last. (Two to four tabs that change it and leave, their writes made or not; a clock set back once)
  {
    const runs = Number(process.env.FUZZ_ORDERS ?? 40), seed0 = Number(process.env.FUZZ_SEED ?? 1), bad = [];
    const orders = (l) => (l.length < 2 ? [l] : l.flatMap((x, i) => orders([...l.slice(0, i), ...l.slice(i + 1)]).map((o) => [x, ...o])));
    let most = 0;
    for (let run = 0; run < runs && bad.length < 3; run++) {
      const rnd = random(7919 * (seed0 + run)), env = { backend: memoryBackend(), bus: bus(), local: kv() }, clock = { t: 1e12 }, log = [];
      const S = await gated(env, clock); S.state.threads.push(chatC()); S.state.current = "C"; S.store.save(S.state); await S.store.flush();
      const tabs = []; for (let i = 2 + rnd(3); i > 0; i--) tabs.push(await gated(env, clock));
      const more = kept1(rnd), steps = 10 + rnd(30), back = rnd(steps), said = ["c0"], lastly = Object.fromEntries(NAMES.map((f) => [f, FIELDS[f][0](S.x("C"))]));
      if (!rnd(3)) { const { times: _t, ...rec } = env.backend.recs.get("C"); env.backend.recs.set("C", rec); } // (a record of a page that keeps no times)
      clock.t += HOUR;
      for (let i = 0; i < steps; i++) {
        const w = rnd(tabs.length), T = tabs[w], op = rnd(18);
        clock.t += 1 + rnd(5000); if (i === back) { clock.t -= HOUR; log.push("clock back"); }
        if (op < 7) { const f = NAMES[rnd(NAMES.length)]; FIELDS[f][1](T.x("C"), "v" + i); lastly[f] = FIELDS[f][0](T.x("C")); T.store.save(T.state); log.push(`${w} ${f}=${lastly[f]}`); }
        else if (op < 8) { T.x("C").entries.push(user("m" + i, "m" + i)); said.push("m" + i); T.store.save(T.state); }
        else if (op < 10) { await T.store.flush(); log.push(`${w} flush`); }
        else if (op < 12) { await T.store.takeRemote(); log.push(`${w} hears`); }
        else { log.push(`${w} ${more.act(T.x("C"), i)}`); T.store.save(T.state); }
      }
      for (const T of tabs) { T.g.p = new Promise(() => {}); T.store.cached(); }
      await sleep(0);
      const js = [...env.local.m].filter(([k]) => k.startsWith(JOURNAL_PREFIX)), rest = [...env.local.m].filter(([k]) => !k.startsWith(JOURNAL_PREFIX)), seen = new Set(), why = [];
      most = Math.max(most, js.length);
      for (const o of orders(js)) for (const each of [false, true]) {
        const e2 = { backend: memoryBackend(), bus: bus(), local: kv() }, load = async () => { const F = await tab({ ...e2, now: () => clock.t }); await F.store.flush(); };
        for (const [k, v] of env.backend.recs) e2.backend.recs.set(k, { ...v }); for (const [k, v] of env.backend.meta.map) e2.backend.meta.map.set(k, v);
        for (const [k, v] of rest) e2.local.m.set(k, v);
        if (each) for (const [k, v] of [...o, o[0]].filter(Boolean)) { e2.local.m.set(k, v); await load(); } // (the first once more: nothing new)
        else { for (const [k, v] of o) e2.local.m.set(k, v); await load(); }
        const c = await storedThread(e2, "C");
        seen.add(JSON.stringify([NAMES.map((f) => FIELDS[f][0](c)), c.entries.map((x) => x.id).sort(), c.artifacts.map((a) => a.id + "=" + a.body).sort(), c.queue, c.removed, c.entries.map((x) => [x.id ?? x.turn_id, x.mode, x.unsent, x.v, x.parts]).sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)), [...runsOf(c)].sort(), c.omFolder, c.omOld]));
        for (const f of NAMES) if (FIELDS[f][0](c) !== lastly[f]) why.push(`${f} is ${FIELDS[f][0](c)}, last changed to ${lastly[f]}`);
        if (said.some((id) => !c.entries.some((x) => x.id === id))) why.push("a message is missing");
        why.push(...more.wrong([c]));
      }
      if (seen.size > 1) why.push(`${seen.size} different chats`, ...(process.env.FUZZ_LOG ? seen : []));
      if (why.length) bad.push({ seed: seed0 + run, why: [...new Set(why)], log });
    }
    if (process.env.FUZZ_LOG) for (const b of bad) console.log(b.seed, b.why, b.log.join("\n  "));
    check(!bad.length && most > 1, `${runs} runs, the journals left merged in every order, at once and one by one: the same chat, each field as it was changed last`, [most, ...bad.map((b) => [b.seed, b.why])]);
  }
  {
    // (no storage at all: what's in the page is in it alone)
    const env = { backend: { ...memoryBackend(), fleeting: true }, bus: bus(), local: null };
    const A = await tab(env), E = await tab({ ...env, backend: { ...memoryBackend(), fleeting: true } });
    A.state.threads.push(thread("C", [user("c1", "one")])); A.store.save(A.state); await A.store.flush(); A.x("C").title = "New name"; A.store.save(A.state); await A.store.flush();
    A.store.cached(); E.store.cached();
    const kept = await A.store.shownAgain(), none = await E.store.shownAgain();
    check(kept === false && A.store.leaveAtRisk() && none === true, "chats kept in no storage, its writes done: said to be in this page alone; one with no chats isn't", { kept, none });
  }
  for (const [what, other] of [["a message", (c) => c.entries.push(user("b1", "from B"))], ["a pin", (c) => { c.pinned = true; }]]) {
    const { clock, tabs: [A, B], next } = await held1(2);
    A.hold(); A.set((c) => { c.artifacts = [art("report", "print(2)", "t2"), c.artifacts[1], art("new", "n")]; }); A.store.cached(); await sleep(5);
    clock.t += 60_000; B.set(other); await B.store.flush();
    const c = await next();
    check(bodies(c) === "report=print(2),other=o1,new=n" && (c.pinned === true || texts(c).length === 2), `an artifact rewritten as the page left, then ${what} in another tab: the rewritten one stays`, { a: bodies(c), t: texts(c), pinned: c.pinned });
  }
  {
    const { clock, tabs: [A, B], next } = await held1(2);
    A.hold(); A.set((c) => { c.artifacts = [art("report", "print(2)", "t2"), c.artifacts[1]]; }); A.store.cached(); await sleep(5);
    clock.t += 60_000; B.set((c) => { c.artifacts = [art("report", "print(3)", "t3"), c.artifacts[1]]; }); await B.store.flush(); clock.t += 1000;
    const c = await next();
    check(bodies(c) === "report=print(3),other=o1", "…rewritten again in the other tab since: the later content", bodies(c));
  }
  {
    // (renamed, that write under way; renamed again as it leaves; another tab, which took the first name, adds a message)
    const { clock, tabs: [A, B], next } = await held1(2);
    const go = A.hold(); A.set((c) => { c.title = "X"; }); void A.store.flush(); await sleep(5);
    clock.t += 100; A.set((c) => { c.title = "Y"; }); A.store.cached(); A.hold(); go(); A.hold(); await sleep(60);
    await B.store.takeRemote(); const took = B.x("C").title;
    clock.t += 60_000; B.set((c) => c.entries.push(user("b1", "from B"))); await B.store.flush();
    const c = await next();
    check(took === "X" && c.title === "Y" && texts(c).join() === "one,from B", "renamed twice, the second time as it left, then another tab's message: the second name", { took, title: c.title, t: texts(c) });
  }
  for (const late of [false, true]) {
    // (another tab's earlier rename written only after, with a message after that; `late`: A's own last write begins then)
    const { env, clock, tabs: [A, B], next } = await held1(2);
    const go = B.hold(); B.set((c) => { c.title = "B, earlier"; }); void B.store.flush(); await sleep(5);
    clock.t += 100; const goA = A.hold(); A.set((c) => { c.title = "A, later"; }); A.store.cached(); await sleep(5);
    clock.t += 100; go(); await sleep(20); clock.t += 1000; B.set((c) => c.entries.push(user("b1", "from B"))); await B.store.flush();
    if (late) { goA(); await sleep(20); }
    const c = late ? await storedThread(env, "C") : await next();
    check(c.title === "A, later" && texts(c).join() === "one,from B", `renamed as it left, another tab's earlier name stored after it: the later name${late ? ", by its own late write too" : ""}`, { title: c.title, t: texts(c) });
  }
  {
    // (each piece by its own change, not by when its tab left, or its write was made: A's name given first, its write
    //  stuck, and A the last to leave; B's name given meanwhile)
    const { clock, tabs: [A, B], next } = await held1(2);
    A.hold(); B.hold();
    A.set((c) => { c.title = "earlier"; }); void A.store.flush(); await sleep(5);
    clock.t += 1000; B.set((c) => { c.title = "later"; }); B.store.cached(); await sleep(5);
    clock.t += 1000; A.store.cached(); await sleep(5);
    const c = await next();
    check(c.title === "later", "two journals, the one left last with the earlier name: the later name", c.title);
  }
  {
    // (refused by a full storage, tried again as it leaves: the time is the change's own)
    const { env, clock, tabs: [A, B], next } = await held1(2);
    const real = env.backend.update; env.backend.update = async () => { throw new Error("full"); };
    A.set((c) => { c.title = "earlier"; }); await A.store.flush();
    env.backend.update = real; A.hold();
    clock.t += 1000; B.set((c) => { c.title = "later"; }); await B.store.flush();
    clock.t += 1000; A.store.save(A.state); A.store.cached(); await sleep(5);
    const c = await next();
    check(c.title === "later", "a name refused by storage, journaled after another tab's later name: the later one", c.title);
  }
  {
    // (B's name asked to be saved first, written only after A gave its own and left)
    const { clock, tabs: [A, B], next } = await held1(2);
    B.set((c) => { c.title = "earlier"; });
    clock.t += 200; A.hold(); A.set((c) => { c.title = "later"; }); A.store.cached(); await sleep(5);
    clock.t += 200; await B.store.flush();
    const c = await next();
    check(c.title === "later", "a name waiting to be written while another tab gave a later one: the later one", c.title);
  }
  {
    // (B's later name, then a message of B's in a write of its own: its name keeps its time)
    const { clock, tabs: [A, B], next } = await held1(2);
    A.hold(); A.set((c) => { c.title = "earlier"; }); A.store.cached(); await sleep(5);
    clock.t += 1000; B.set((c) => { c.title = "later"; }); await B.store.flush();
    clock.t += 1000; B.set((c) => c.entries.push(user("b1", "from B"))); await B.store.flush();
    const c = await next();
    check(c.title === "later" && texts(c).join() === "one,from B", "a later name, then a message in a write after it: the later name", { title: c.title, t: texts(c) });
  }
  {
    // (a cached page's last write, begun in time but after another tab's later name)
    const { env, clock, tabs: [A, B] } = await held1(2);
    const go = A.hold(); A.set((c) => { c.title = "earlier"; c.pinned = true; }); A.store.cached(); await sleep(5);
    clock.t += 500; B.set((c) => { c.title = "later"; }); await B.store.flush();
    go(); await sleep(30);
    const c = await storedThread(env, "C");
    check(c.title === "later" && c.pinned === true && env.backend.recs.get("C").times.by.title === clock.t, "a cached page's last write after another tab's later name: that name, and its own pin", { title: c.title, pinned: c.pinned });
  }
  {
    // (a name from a journal, written by the page that merged it: as old as it was, not as that write)
    const { clock, tabs: [A, B], next } = await held1(2);
    A.hold(); A.set((c) => { c.title = "earlier"; }); A.store.cached(); await sleep(5);
    clock.t += 1000; B.hold(); B.set((c) => { c.title = "later"; }); void B.store.flush(); await sleep(5);
    clock.t += 1000; const mid = (await next()).title;
    clock.t += 1000; B.store.cached(); await sleep(5);
    const c = await next();
    check(mid === "earlier" && c.title === "later", "a name merged from a journal and written, then a journal with a later one: the later one", { mid, title: c.title });
  }
  {
    // (an artifact of one id made in two tabs since)
    const { clock, tabs: [A, B], next } = await held1(2);
    B.set((c) => { c.artifacts = [...c.artifacts, art("new", "earlier")]; }); await B.store.flush();
    clock.t += 1000; A.hold(); A.set((c) => { c.artifacts = [...c.artifacts, art("new", "later")]; }); A.store.cached(); await sleep(5);
    const c = await next();
    check(bodies(c) === "report=print(1),other=o1,new=later", "an artifact of one name made in two tabs: the later one", bodies(c));
  }
  // (an open model's working folder: its name and the clear it was named at from one tab, with the
  //  folders before it and the files opened again in both)
  const NAMED = { omFolder: "/A/one", omFolderAt: "", omOld: [] }, line = (id) => user(id, "Context cleared", { mode: "note", marker: "context-cleared" });
  const folderOf = (t) => [t.omFolder, t.omFolderAt, (t.omOld ?? []).join(), t.omBack?.at ?? null, [...(t.omBack?.paths ?? [])].sort().join()].join(" ");
  const withFolder = async (n) => {
    const E = await held1(n + 1), S = E.tabs.pop();
    S.set((c) => { Object.assign(c, clone(NAMED)); c.entries.push(line("k1")); }); await S.store.flush();
    for (const T of E.tabs) { T.store.remote.add("C"); await T.store.takeRemote(); }
    E.clock.t += 1000;
    return E;
  };
  const back = (...paths) => ({ at: "k1", paths });
  {
    const { clock, tabs: [A, B], next } = await withFolder(2);
    A.hold(); A.set((c) => Object.assign(c, { omFolder: "/A/two", omFolderAt: "k1", omOld: ["/A/one"], omBack: back("/A/one/x") })); A.store.cached(); await sleep(5);
    clock.t += 60_000; B.set((c) => { c.pinned = true; }); await B.store.flush();
    const c = await next();
    check(c.pinned === true && folderOf(c) === "/A/two k1 /A/one k1 /A/one/x", "a working folder named as the page left, then a pin in another tab: the folder with all that goes with it, and the pin", { pinned: c.pinned, f: folderOf(c) });
  }
  for (const [what, first, later, want] of [
    ["at one clear", { omFolder: "/A/two", omFolderAt: "k1", omOld: ["/A/one"], omBack: back("/A/one/x") }, { omFolder: "/A/three", omFolderAt: "k1", omOld: ["/A/one", "/A/0"], omBack: back("/A/one/y") }, "/A/three k1 /A/0,/A/one,/A/two k1 /A/one/x,/A/one/y"],
    ["the later one at an earlier clear", { omFolder: "/A/two", omFolderAt: "k1", omOld: ["/A/one"] }, { omFolder: "/A/three", omFolderAt: "", omOld: ["/A/0"], omBack: back("/A/one/y") }, "/A/two k1 /A/0,/A/one,/A/three k1 /A/one/y"],
    ["the later only opening a file again", { omFolder: "/A/two", omFolderAt: "k1", omOld: ["/A/one"] }, { omBack: back("/A/one/y") }, "/A/two k1 /A/one k1 /A/one/y"],
    ["a new name at one clear, then only a file opened again", { omFolder: "/A/two" }, { omBack: back("/A/one/y") }, "/A/two  /A/one k1 /A/one/y"],
    ["the earlier only opening a file again", { omBack: back("/A/one/x") }, { omFolder: "/A/two", omFolderAt: "k1", omOld: ["/A/one"] }, "/A/two k1 /A/one k1 /A/one/x"],
  ]) for (const order of [[0, 1], [1, 0]]) {
    // (`order`: which tab leaves first, so whose journal is read first)
    const { clock, tabs, next } = await withFolder(2);
    for (const T of tabs) T.hold();
    tabs[0].set((c) => Object.assign(c, clone(first))); void tabs[0].store.flush(); await sleep(5);
    clock.t += 1000; tabs[1].set((c) => Object.assign(c, clone(later))); void tabs[1].store.flush(); await sleep(5);
    clock.t += 1000;
    for (const i of order) { tabs[i].store.cached(); await sleep(5); clock.t += 100; }
    const c = await next();
    check(folderOf(c) === want, `two journals with different working folders, ${what} (${order.join()}): one tab's, the folders before it and the files opened again in both`, { got: folderOf(c), want });
  }
  {
    // (the other tab's stored, not a journal: named after this one's, which is a journal)
    const { clock, tabs: [A, B], next } = await withFolder(2);
    A.hold(); A.set((c) => Object.assign(c, { omFolder: "/A/two", omFolderAt: "k1", omOld: ["/A/one"], omBack: back("/A/one/x") })); A.store.cached(); await sleep(5);
    clock.t += 1000; B.set((c) => Object.assign(c, { omFolder: "/A/three", omFolderAt: "k1", omOld: ["/A/one", "/A/0"] })); await B.store.flush();
    const c = await next();
    check(folderOf(c) === "/A/three k1 /A/0,/A/one,/A/two k1 /A/one/x", "a journal's working folder, and one named and stored since: the later, with the file opened again in the first", folderOf(c));
  }
  {
    // (a clone's summary gone as another tab cleared the context, after a change of model here: no change of model there)
    const { clock, tabs: [A, B, S], next } = await held1(3), M = (model, preamble) => ({ provider: "p", model, ...(preamble ? { preamble } : {}) });
    S.set((c) => { c.openModel = M("one", "sum"); }); await S.store.flush();
    for (const T of [A, B]) { T.store.remote.add("C"); await T.store.takeRemote(); }
    clock.t += 1000; A.hold(); A.set((c) => { c.openModel = M("two", "sum"); }); A.store.cached(); await sleep(5);
    clock.t += 1000; B.set((c) => { c.openModel = M("one"); c.entries.push(line("k9")); }); await B.store.flush();
    const c = await next();
    check(c.openModel.model === "two" && c.openModel.preamble === undefined, "a model changed as the page left, then the context cleared in another tab: that model, without the summary", c.openModel);
  }
  {
    // (the work of a save while a reply streams: an artifact that hasn't changed is gone through once, in the chat's own
    //  JSON; one changed in its own object is still seen)
    const { env, clock, tabs: [A] } = await held1(1);
    let read = 0;
    for (const a of A.x("C").artifacts) Object.defineProperty(a, "toJSON", { enumerable: false, value() { read++; return { ...this }; } });
    A.set((c) => c.entries.push(turn("live", ["a"]))); await A.store.flush();
    read = 0;
    for (let i = 0; i < 5; i++) { clock.t += 1000; A.set((c) => { c.entries.at(-1).parts[0].text += "b"; }); await A.store.flush(); }
    const n = read, before = env.backend.recs.get("C").times.by["a:report"];
    clock.t += 1000; A.set((c) => { c.artifacts[0].body = "in place"; }); await A.store.flush();
    const r = env.backend.recs.get("C");
    check(n === 10 && before < clock.t && r.times.by["a:report"] === clock.t && r.times.by["a:other"] < clock.t && /in place/.test(r.json), "five saves of a streaming reply: each unchanged artifact gone through once a save; one changed in place has its time", { n, before, by: r.times.by });
  }
  {
    // (a record of a page that keeps no times: as if all of it changed when it was written)
    const { env, clock, tabs: [A], next } = await held1(1);
    A.hold(); A.set((c) => { c.title = "A's"; c.pinned = true; }); A.store.cached(); await sleep(5);
    clock.t += 1000; const r = env.backend.recs.get("C"), c0 = JSON.parse(r.json);
    env.backend.recs.set("C", { id: "C", rev: r.rev + 1, at: clock.t, json: JSON.stringify({ ...c0, title: "an older page's" }) });
    const c = await next();
    check(c.title === "an older page's" && c.pinned === true, "a name given since by a page that keeps no times: that one, and the pin it didn't touch", { title: c.title, pinned: c.pinned });
  }
  for (const order of ["earlier", "later"]) {
    // (a chat that is only in a journal, opened in two tabs, each naming it before its first write; `order`: which writes first)
    const { env, clock, tabs: [A], next } = await held1(1);
    A.hold(); A.state.threads.push(thread("N", [user("n1", "new")], { title: "new", artifacts: [art("report", "print(1)")] })); A.store.save(A.state); A.store.cached(); await sleep(5);
    // (the earlier the greater by its text: a tie would be its)
    const said = { earlier: "z", later: "a" }, go = {}, open = async (name) => { const p = new Promise((r) => (go[name] = r)); return tab({ ...env, now: () => clock.t, backend: { ...env.backend, update: async (ids, fn) => { await p; return env.backend.update(ids, fn); } } }); };
    const tabs = { earlier: await open("earlier"), later: await open("later") };
    for (const name of ["earlier", "later"]) { clock.t += 1000; const T = tabs[name], c = T.x("N"); c.title = said[name]; c.artifacts[0].body = said[name]; T.store.save(T.state); }
    for (const name of [order, order === "later" ? "earlier" : "later"]) { go[name](); await tabs[name].store.flush(); }
    await next(); const c = await storedThread(env, "N");
    check(c.title === "a" && c.artifacts[0].body === "a" && c.artifacts.length === 1, `a chat only in a journal, named and its artifact changed in two tabs, the ${order} written first: the later of each`, { title: c.title, body: c.artifacts[0].body });
  }
  {
    // (the work of leaving: of the chats with nothing waiting, no more than telling that they have none)
    const { tabs: [A] } = await held1(1);
    let read = 0;
    for (let i = 0; i < 20; i++) A.state.threads.push(thread("big" + i, [user("m" + i, "m")]));
    A.store.save(A.state); await A.store.flush();
    for (const t of A.state.threads) if (t.id !== "C") Object.defineProperty(t, "toJSON", { enumerable: false, value() { read++; return { ...this }; } });
    A.set((c) => { c.title = "waiting"; });
    A.store.cached(); await sleep(20);
    check(read === A.state.threads.length - 1, "leaving with one chat waiting: each of the others gone through once", read);
  }
}

const failed = results.filter(([ok]) => !ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
