// ci: web-runner order=373 runner=bun
// The Agents page's chats as kept by several tabs of one browser (web/workspace/agent-chat/thread-store.ts and
// thread-merge.ts), apart from any page: two copies of a chat merged (every message and turn of both, in order, each
// turn as far on as either has it; the chat's own fields three ways), and tabs sharing one store: a stale tab's write
// never loses what another wrote, a deletion stays, the old single key read once and removed (or, with keepLegacy, merged
// and left in place), a write that fails keeps
// everything in memory, and a tab that goes away leaves its last changes in a journal the next page merges.
//   bun web/workspace/agent-chat/test-thread-store.mjs
const { mergeThread, mergeEntries } = await import("./thread-merge.ts");
const { ChatStore, memoryBackend, LEGACY_KEY, JOURNAL_PREFIX, INDEX_KEY } = await import("./thread-store.ts");

const results = [];
const check = (ok, what, detail) => { results.push([!!ok, what]); if (!ok) console.log("FAIL", what, JSON.stringify(detail)?.slice(0, 700)); };

const user = (id, text, extra = {}) => ({ kind: "user", id, text, mode: "sent", time: 1, ...extra });
const turn = (turn_id, texts, extra = {}) => ({ kind: "turn", turn_id, state: extra.outcome ?? "running", parts: texts.map((t, i) => ({ kind: "message", id: `${turn_id}-m${i}`, revision: 0, text: t, truncated: false })), tools: {}, attention: {}, started: 1, ...extra });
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
  // (each copy has messages the other lacks: all of them, each after what it followed)
  const a = thread("x", [user("u1", "one"), user("a2", "from A"), turn("t1", ["x"])]);
  const b = thread("x", [user("u1", "one"), turn("t1", ["x", "y"]), user("b3", "from B")]);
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

const failed = results.filter(([ok]) => !ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
