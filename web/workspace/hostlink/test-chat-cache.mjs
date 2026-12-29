// ci: web-runner order=494 runner=bun
// The hosts' chats this browser keeps (chat-cache.ts): a chat kept is given again; one host's let go alone, and not
// written back by a change under way; and a database that fails, or doesn't answer, holds up nobody who reads.
//   bun web/workspace/hostlink/test-chat-cache.mjs
import { chatCache, idbChatRows, READ_WAIT_MS } from "./chat-cache.ts";
import { filesBy, marksFrom, marksMoved, marksOf, merge, movedIn, openBy } from "./open-files.ts";

let fails = 0, checks = 0;
const ok = (cond, what, detail) => { checks++; if (!cond) { fails++; console.log("FAIL " + what + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); } else console.log("ok   " + what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chat = (id, text = "hello") => ({ thread: { id, title: "", entries: [{ kind: "user", id: "m", text }], artifacts: [{ path: text }] }, last: 3, turnSeq: 1 });
/** rows as IndexedDB keeps them; each step waits for `o.wait` */
function rows(o = {}) {
  const m = new Map(), k = (a, b) => JSON.stringify([a, b]);
  const does = async (f) => { await o.wait; if (o.fail) throw new Error("no"); return f(); };
  return {
    m, o, names: () => [...m.values()].map((r) => `${r.host}/${r.chat}`).sort().join(),
    get: (a, b) => does(() => { const r = m.get(k(a, b)); return r && { ...r }; }),
    keys: () => does(() => [...m.values()].map(({ host, chat, at }) => ({ host, chat, at }))),
    put: (r, _by, _marks, f) => does(() => { const files = f && merge(f.mine, m.get(k(r.host, r.chat))?.files ?? []); m.set(k(r.host, r.chat), files ? { ...r, files, json: f.json(files) } : r); }),
    leave: (r) => does(() => void m.set(k(r.host, r.chat), { ...r, files: m.get(k(r.host, r.chat))?.files ?? r.files })),
    change: (a, b, f, by) => does(() => { const r = m.get(k(a, b)), w = r ? f({ ...r }) : null; if (w && by() !== null) m.set(k(a, b), w); }),
    del: (a, b) => does(() => void m.delete(k(a, b))),
  };
}
/** What `p` gave, and after how long; null after `ms`. */
const timed = async (p, ms = 5 * READ_WAIT_MS) => { const t = performance.now(), v = await Promise.race([p.then((v) => ({ v })), sleep(ms).then(() => null)]); return v && { ...v, ms: performance.now() - t }; };

{ // kept, and one host's let go
  const R = rows(), C = chatCache(R);
  for (const [h, c] of [["h1", "a"], ["h1", "b"], ["h2", "a"]]) C.put(h, c, chat(c));
  await sleep(5);
  ok((await C.get("h1", "a"))?.thread.entries[0].text === "hello" && (await C.get("h2", "b")) === null, "a chat kept is given, for its host and id only");
  C.put("h1", "c", chat("c"));
  C.dropHost("h1");
  await sleep(20);
  ok(R.names() === "h2/a", "a host's chats are let go, one just being kept too; another host's stay", R.names());
}
{ // the files open beside a chat, from tabs that each write what they have: the last word on each file stands
  const f = (...n) => n.map((id) => ({ id, path: `/${id}`, title: id })), say = (t) => `${t.artifacts.map((a) => a.id)}|${t.closed ?? ""}`;
  const first = marksFrom({ artifacts: f("a", "b"), closed: ["b"] }, 5), tab = () => ({ ...filesBy({ artifacts: [] }, first), o: openBy(first, true) });
  const A = tab(), B = tab();
  ok(say(A) === "a,b|b" && JSON.stringify(marksOf(A, A.o, 50)) === A.o.kept, "read and looked at again: nothing is newer");
  A.artifacts.push(...f("c")); A.closed = ["a"];
  let kept = merge(marksOf(A, A.o, 100), first);
  ok(say(filesBy(B, merge(marksOf(B, B.o, 200), kept))) === "a,b,c|a", "one tab opens, closes and opens again; the other, which has seen none of it, writes later: it stays so");
  B.artifacts.push({ id: "z", path: "/c", title: "c" }); B.closed = ["b", "z"];
  kept = merge(marksOf(B, B.o, 300), kept);
  ok(say(filesBy(A, merge(marksOf(A, A.o, 400), kept))) === "a,b,z|a,z", "the same file opened in both, and closed in one: closed, and there once", kept);
  A.closed = ["a", "c"]; marksOf(A, A.o, 500); A.closed = ["a"];
  kept = merge(marksOf(A, A.o, 600), kept);
  ok(say(filesBy(B, merge(marksOf(B, B.o, 700), kept))) === "a,b,c|a", "opened again since: open");
  A.artifacts = A.artifacts.filter((a) => a.id !== "b");
  ok(!merge(marksOf(A, A.o, 800), kept).some((x) => x.id === "b" && x.s !== "gone"), "let go of: gone");
  ok(marksOf(A, A.o, 1).every((x) => x.at <= 803) && (A.artifacts.push(...f("d")), marksOf(A, A.o, 1).find((x) => x.id === "d").at > 800), "a clock put back: what's done last is still the newest");
  const T = { artifacts: [{ id: "t", path: "/t", turn_id: "1" }], closed: ["t"] }, o = { seen: new Map() }, m1 = marksOf(T, o, 10);
  T.closed = [];
  ok(m1[0].s === "shut" && !m1[0].a && marksOf(T, o, 20)[0].s === "open" && say(filesBy(T, m1)) === "t|t", "a turn's own file: only whether it's closed");
  // (moves as the page makes them: the file's id is its path)
  const byPath = (...n) => n.map((p) => ({ id: `/${p}`, path: `/${p}`, title: p })), move = (from, to) => (t) => {
    const a = t.artifacts.find((x) => x.path === from), was = a?.id;
    if (!a) return false;
    if (!to) { t.closed = [...(t.closed ?? []), was]; return true; }
    t.artifacts = t.artifacts.filter((x) => x === a || x.path !== to); a.id = a.path = to;
    t.closed = t.closed?.filter((x) => x !== to).map((x) => (x === was ? to : x)); return true;
  };
  const m = marksFrom({ artifacts: byPath("r", "s"), closed: ["/r"] }, 5), on = (l, from, to) => movedIn(l, move(from, to), 50) ?? l, see = (l) => say(filesBy({ artifacts: [] }, l));
  ok(see(on(m, "/r", "/m")) === "/m,/s|/m" || see(on(m, "/r", "/m")) === "/s,/m|/m", "a closed file renamed: closed still", see(on(m, "/r", "/m")));
  ok(see(on(m, "/s", null)) === "/r,/s|/r,/s", "one deleted: its tab closed", see(on(m, "/s", null)));
  ok(see(on(on(m, "/s", "/x"), "/x", "/y")) === "/r,/y|/r" && see(merge(on(on(m, "/s", "/x"), "/x", "/y"), m)) === "/r,/y|/r", "renamed twice: the last name, also beside a tab that has heard of neither", see(on(on(m, "/s", "/x"), "/x", "/y")));
  ok(see(on(on(m, "/s", "/x"), "/x", "/s")) === "/r,/s|/r", "renamed and back again: there", see(on(on(m, "/s", "/x"), "/x", "/s")));
  ok(see(on(m, "/s", "/r")) === "/r|", "renamed to the name of one closed before: one tab, open", on(m, "/s", "/r"));
  ok(movedIn(m, () => false, 50) === null && marksMoved({ artifacts: [{ id: "t", turn_id: "1" }], closed: [] }, [], () => false, 1) === null, "nothing of it moved: nothing changes");
}
{ // …at random: three tabs, few files, tabs that go and come; a page that goes leaves its files beside the copy
  const rnd = (n) => { let x = n * 7919 + 1; return (m) => (x = (x * 48271) % 2147483647) % m; };
  let bad = 0, ids = 0, log = [];
  for (let seed = 0; seed < 400 && !bad; seed++) {
    const r = rnd(seed), R = rows(), left = [], want = new Set(), paths = ["a", "b", "x", "y"];
    log = [];
    let clock = 0;
    const C = chatCache(R, () => clock), k = (t) => ({ thread: { id: "c", title: "", entries: [], artifacts: t.artifacts.map((a) => ({ ...a })), closed: [...(t.closed ?? [])] }, last: 3, turnSeq: 1 });
    const take = () => left.splice(0).reduce((s, x) => merge(s, x), []);
    const load = async () => { const x = await C.get("h", "c"), files = merge(take(), x?.files ?? []); const t = { artifacts: [], closed: [], ...(x ? filesBy(x.thread, files) : {}) }; t.closed ??= []; t.o = openBy(files, false); if (x) await C.put("h", "c", k(t), {}, files); return t; };
    const save = (t) => C.put("h", "c", k(t), {}, merge(marksOf(t, t.o, clock), take()));
    const shown = (t) => new Set(t.artifacts.filter((a) => !t.closed.includes(a.id)).map((a) => a.path));
    const tabs = [await load(), await load(), await load()];
    for (let j = 0; j < 12; j++) {
      const n = r(3), t = tabs[n], p = paths[r(4)], on = shown(t).has(p);
      clock += 1000;
      if (on) { for (const a of t.artifacts) if (a.path === p && !t.closed.includes(a.id)) t.closed.push(a.id); want.delete(p); }
      else { const a = t.artifacts.find((x) => x.path === p); if (a) t.closed = t.closed.filter((i) => i !== a.id); else t.artifacts.push({ id: `i${ids++}`, path: p, title: p }); want.add(p); }
      const how = r(3);
      log.push(`${n}${on ? "-" : "+"}${p}${["", " goes", " and another saves"][how]}`);
      if (how === 1) { const f = marksOf(t, t.o, clock); C.leave("h", "c", k(t), f); left.push(f); await sleep(0); tabs[n] = await load(); } else await save(t);
      if (how === 2) await save(tabs[r(3)]);
    }
    const got = [...shown(await load())].sort().join();
    if (got !== [...want].sort().join()) { bad++; log.push(`seed ${seed}: has ${got}, wanted ${[...want].sort()}`); }
  }
  ok(!bad, "at random, whoever writes last: each file is as the person left it", log);
}
{ // let go while each kept chat is looked through for a file's name
  const R = rows(), C = chatCache(R);
  C.put("h1", "a", chat("a", "old.txt"));
  C.put("h2", "a", chat("a", "old.txt"));
  await sleep(5);
  let let1 = () => {};
  const change = R.change;
  R.change = async (...a) => { await new Promise((f) => { let1 = f; }); return change(...a); };
  const done = C.change("old.txt", (t) => { t.artifacts[0].path = "new.txt"; return true; });
  await sleep(5);
  C.dropHost("h1");
  await sleep(5);
  R.change = change;
  let1();
  await done;
  ok(R.names() === "h2/a" && R.m.values().next().value.json.includes("new.txt"), "a chat being changed as its host's are let go isn't written back; another host's is changed", [...R.m.values()]);
}
{ // the database doesn't answer: a reader goes on without it, and the next doesn't wait at all; till it answers
  let answer = () => {};
  const R = rows(), C = chatCache(R);
  C.put("h", "a", chat("a"));
  await sleep(5);
  R.o.wait = new Promise((r) => { answer = r; });
  const g = await timed(C.get("h", "a"));
  ok(g && g.v === null && g.ms < 2 * READ_WAIT_MS, "a database that doesn't answer holds a chat for a moment only", g);
  const g2 = await timed(C.get("h", "a")), l = await timed(C.list());
  ok(g2 && g2.v === null && g2.ms < READ_WAIT_MS / 2 && l && !l.v.length && l.ms < READ_WAIT_MS / 2, "…and the next not at all, nor the list", { g2, l });
  R.o.wait = undefined;
  answer();
  await sleep(5);
  ok((await C.get("h", "a"))?.last === 3 && (await C.list()).length === 1, "once it has answered, what's kept is given again");
}
{ // a chat of which only the end is here: kept as that, and nothing to a page from before there was such a thing
  const R = rows(), C = chatCache(R), event = (seq) => ({ seq, t: 1, method: "chat.notice", params: { conversation: "p", text: "x" } });
  const part = { ...chat("p"), last: 12, from: 10, events: [event(11), event(12)], lead: [event(4)] };
  await C.put("h", "p", part);
  const k = await C.get("h", "p"), r = await R.get("h", "p");
  ok(k.last === 12 && k.from === 10 && JSON.stringify([k.events, k.lead]) === JSON.stringify([part.events, part.lead]), "the end of a chat is given back with where it begins", k);
  ok(!Number.isSafeInteger(r.last), "…and its row has no last event's number: a page from before this reads the chat from its host", r.last);
  await C.change("hello", (t) => { t.entries[0].text = "changed"; return true; });
  ok((await C.get("h", "p")).from === 10 && (await C.get("h", "p")).thread.entries[0].text === "changed", "…changed as any other");
  for (const [what, l] of [["a gap", [event(11), event(13)]], ["one missing", [event(11)]]]) { await C.put("h", "p", { ...part, events: l }); ok((await C.get("h", "p")) === null, `…its events with ${what}: it's not taken`); }
  R.leave = R.put; C.leave("h", "p", part); await sleep(5);
  ok((await C.get("h", "p"))?.from === 10, "…also as the page goes");
  await C.put("h", "p", chat("p"));
  ok((await C.get("h", "p")).from === undefined && (await C.get("h", "p")).last === 3, "all of it is here since: kept as ever");
  // (a file opened beside it in one tab, another in the other: both are given back with the part)
  const own = (id) => ({ id, path: `/${id}`, title: id }), beside = (id) => { const x = { ...part, thread: { ...part.thread, artifacts: [own(id)] } }; return [x, undefined, marksOf(x.thread, { seen: new Map() }, 100)]; };
  R.m.clear(); await C.put("h", "p", ...beside("a")); await C.put("h", "p", ...beside("b"));
  const two = await C.get("h", "p");
  ok(two?.from === 10 && two.last === 12 && two.events.length === 2 && two.lead.length === 1 && two.thread.artifacts.map((a) => a.id).sort().join() === "a,b" && two.files.length === 2, "the end of a chat, with files opened beside it in two tabs: all of it is given back", two);
  const t = { ...chat("p"), thread: { ...chat("p").thread, entries: [{ kind: "turn", turn_id: "t", parts: [], tools: { c: { call: "c", tool: "Bash", left: { out: 2 } } } }] } };
  await C.put("h", "p", t);
  const g = await C.get("h", "p");
  ok(!Number.isSafeInteger((await R.get("h", "p")).last) && g?.last === 3 && g.from === undefined && g.thread.entries[0].tools.c.left.out === 2, "all its turns, but not a tool's output: kept, and nothing to such a page either", g);
}
{ // …nor does it answer the list first; and one that fails
  const R = rows({ wait: new Promise(() => {}) }), C = chatCache(R), l = await timed(C.list());
  ok(l && !l.v.length && l.ms < 2 * READ_WAIT_MS, "the list asked first: a moment too", l);
  const F = chatCache(rows({ fail: true }));
  ok((await F.get("h", "a")) === null && !(await F.list()).length, "a database that fails: nothing is kept");
}
{ // IndexedDB that never answers an open: it's given up, and asked again by the next
  const had = globalThis.indexedDB, r = () => Object.assign(new EventTarget(), {});
  let opens = 0;
  globalThis.indexedDB = { open: () => (opens++, r()) };
  try {
    const rs = idbChatRows("x"), one = await timed(rs.keys().then(() => "read", () => "failed"));
    ok(one?.v === "failed", "an open that's never answered ends", one);
    void rs.keys().catch(() => {});
    await sleep(5);
    ok(opens === 2, "…and the next asks again", opens);
  } finally { globalThis.indexedDB = had; }
}
console.log(`${checks - fails}/${checks} checks ok`);
process.exit(fails ? 1 : 0);
