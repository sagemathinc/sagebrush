// ci: web-runner order=494 runner=bun
// The hosts' chats this browser keeps (chat-cache.ts): a chat kept is given again; one host's let go alone, and not
// written back by a change under way; and a database that fails, or doesn't answer, holds up nobody who reads.
//   bun web/workspace/hostlink/test-chat-cache.mjs
import { chatCache, idbChatRows, READ_WAIT_MS } from "./chat-cache.ts";
import { mergeOpen, openFiles } from "./open-files.ts";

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
    put: (r) => does(() => void m.set(k(r.host, r.chat), r)),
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
{ // the files open beside a chat, from two tabs that each write their whole copy
  const f = (...n) => n.map((id) => ({ id, path: "/" + id, title: id })), of = (artifacts, closed) => ({ artifacts, ...(closed ? { closed } : {}) });
  const say = (r) => r && `${r.artifacts.map((a) => a.id)}|${r.closed}`;
  const base = openFiles(of(f("a", "b"), ["b"]));
  ok(say(mergeOpen(of(f("a", "b"), ["b"]), of(f("a", "b", "c"), ["b"]), base)) === "a,b,c|b", "a file another tab opened is taken over");
  ok(mergeOpen(of(f("a", "b"), ["b"]), of(f("a", "b"), ["b"]), base) === null && mergeOpen(of(f("a"), []), of(f("a", "b"), ["b"]), { ...base, closed: new Set() }) === null, "nothing new there, and one let go here: written as it is");
  ok(say(mergeOpen(of(f("a", "b"), ["b"]), of(f("a", "b"), ["a", "b"]), base)) === "a,b|b,a" && say(mergeOpen(of(f("a", "b"), ["b"]), of(f("a", "b"), []), base)) === "a,b|", "closed there, or opened again there: so here");
  ok(mergeOpen(of(f("a", "b"), ["a", "b"]), of(f("a", "b"), ["b"]), base) === null && mergeOpen(of(f("a", "b"), []), of(f("a", "b"), ["b"]), base) === null, "closed here, or opened again here: so there");
  ok(mergeOpen(of(f("a", "b"), ["b"]), of([...f("a", "b"), { id: "z", path: "/a", title: "a" }], ["b"]), base) === null, "the same file by another name of the card: not twice");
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
