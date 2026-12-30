// ci: web-runner order=494 runner=bun
// The files of another place this browser keeps (file-cache.ts), and what shows them: a file read is kept with its
// version and given again; bounded (a file, all of them, their number), the least recently opened let go first; dropped
// alone or with its folder; only the places still known kept; what another tab read, dropped or forgot is so in each; a
// database that fails or doesn't answer only means nothing is kept. Then location-doc.ts over a place that keeps files: the kept text
// at once, before the place answers; the same version, nothing read again; another, read and shown; typed over an old
// copy, asked, never written over newer; the place out of reach, the kept text stays; gone there, said.
//   bun web/workspace/test-file-cache.mjs
import { COUNT_MAX, FILE_MAX, fileCache, READ_WAIT_MS, TOTAL_MAX } from "./file-cache.ts";
import { LocationDoc } from "./location-doc.ts";

let fails = 0, checks = 0;
const ok = (cond, what, detail) => { checks++; if (!cond) { fails++; console.log("FAIL " + what + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); } else console.log("ok   " + what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = (s) => new TextEncoder().encode(s), dec = (b) => new TextDecoder().decode(b);
const kept = (t, version = "v1") => ({ bytes: typeof t === "string" ? enc(t) : t, version, sha256: version });
/** rows as IndexedDB keeps them: by [place, path], each a copy, each step `wait` late */
function rows(o = {}) {
  const m = new Map(), k = (a, b) => JSON.stringify([a, b]);
  const does = async (f) => { await sleep(o.wait ?? 0); if (o.fail) throw new Error("no"); return f(); };
  return {
    m, paths: () => [...m.values()].map((r) => r.path).sort(), o,
    has: (place, path, at, x) => void m.set(k(place, path), { place, path, at, ...x }),
    get: (a, b, at) => does(() => { const r = m.get(k(a, b)); if (r) r.at = at; return r && { ...r, bytes: r.bytes.slice() }; }),
    put: (r, at, by) => does(() => { const w = by(); if (w === null) throw new Error("signed out"); m.set(k(r.place, r.path), { ...r, at, by: w }); }),
    dropBy: (by) => { for (const [x, r] of m) if (r.by === by) m.delete(x); },
    del: (a, b) => does(() => void m.delete(k(a, b))),
    seen: () => does(() => [...m.values()].map((r) => ({ place: r.place, path: r.path, at: r.at, size: r.bytes.length }))),
    clear: async () => { m.clear(); o.cleared = true; },
  };
}

{ // kept, given again, also by the next page
  const R = rows(), C = fileCache(R);
  C.put("h1", "/a.tex", kept("one"));
  const g = await C.get("h1", "/a.tex");
  ok(g && dec(g.bytes) === "one" && g.version === "v1" && (await C.get("h2", "/a.tex")) === null && (await C.get("h1", "/b.tex")) === null, "a file kept is given with its version, for its place and path only");
  g.bytes.fill(0);
  ok(dec((await C.get("h1", "/a.tex")).bytes) === "one", "what a caller does with the bytes doesn't change what's kept");
  await sleep(5);
  ok(dec((await fileCache(R).get("h1", "/a.tex")).bytes) === "one", "the next page has it");
}
{ // read from its place while the database is slow: the newer one stands
  const R = rows({ wait: 20 });
  R.has("h", "/a", 5, kept("old", "v1"));
  const C = fileCache(R);
  C.put("h", "/a", kept("new", "v2"));
  ok((await C.get("h", "/a")).version === "v2", "a file read while the database is slow: the new one");
}
{ // dropped, alone and with its folder
  const R = rows(), C = fileCache(R);
  for (const p of ["/d/a", "/d/e/b", "/dd", "/c"]) C.put("h", p, kept(p));
  C.put("h2", "/d/a", kept("other"));
  await C.get("h", "/c");
  C.drop("h", "/d");
  ok((await C.get("h", "/d/a")) === null && (await C.get("h", "/d/e/b")) === null && !!(await C.get("h", "/dd")) && !!(await C.get("h2", "/d/a")), "a folder dropped: everything under it, nothing beside it or of another place");
  await sleep(5);
  ok(R.paths().join() === "/c,/d/a,/dd", "and its rows", R.paths());
  const R2 = rows({ wait: 20 });
  R2.has("h", "/a", 1, kept("old"));
  const C2 = fileCache(R2);
  C2.drop("h", "/a");
  ok((await C2.get("h", "/a")) === null, "dropped, then asked for at once: gone too");
  await sleep(50);
  ok(R2.m.size === 0, "and its row");
}
{ // nobody is signed in, or it isn't certain who is: none given, also not what was asked for a moment before; all still there
  const R = rows({ wait: 20 }); let hidden = false;
  R.has("h", "/a", 5, kept("words"));
  const C = fileCache(R, Date.now, () => hidden), before = C.get("h", "/a");
  await sleep(5); hidden = true;
  const got = [await before, await C.get("h", "/a"), R.m.get(JSON.stringify(["h", "/a"])).at === 5 || "opened"];
  ok(got[0] === null && got[1] === null && R.m.size === 1, "while they are out of sight none is given, also one asked for just before, and none is deleted", got.map(String));
  hidden = false;
  ok(dec((await C.get("h", "/a"))?.bytes ?? enc("")) === "words", "…and given again after");
}
{ // only the places still known
  const R = rows(), C = fileCache(R);
  C.put("h1", "/a", kept("a")); C.put("h2", "/a", kept("b"));
  await sleep(2);
  await C.keepOnly(new Set(["h2"]));
  ok((await C.get("h1", "/a")) === null && !!(await C.get("h2", "/a")) && R.m.size === 1, "a forgotten place's files are forgotten, here and in the rows");
  // (kept by another tab since this one opened)
  R.has("h1", "/later", 1, kept("later")); R.has("h2", "/later", 1, kept("later"));
  await C.keepOnly(new Set(["h2"]));
  ok(R.m.size === 2 && [...R.m.values()].every((r) => r.place === "h2"), "…also what another tab kept of it", [...R.m.keys()]);
  const o = {}, R2 = rows(o), C2 = fileCache(R2);
  C2.put("h1", "/a", kept("a"));
  await C2.keepOnly(new Set());
  ok((await C2.get("h1", "/a")) === null && o.cleared && R2.m.size === 0, "no place known any more: all of it goes");
  C2.put("h1", "/a", kept("a")); await sleep(5);
  ok(R2.m.size === 0, "and nothing is kept of one that isn't known");
  await C2.keepOnly(new Set(["h1"])); C2.put("h1", "/a", kept("a"));
  ok(!!(await C2.get("h1", "/a")), "till it's known again");
}
{ // two tabs of the browser: one database, a cache in each
  const R = rows(); let t = 0; const A = fileCache(R, () => ++t), B = fileCache(R, () => ++t);
  A.put("h", "/a", kept("first", "v1")); A.put("h", "/b", kept("b"));
  await A.get("h", "/a"); await B.get("h", "/b");
  B.put("h", "/a", kept("second", "v2")); await sleep(5);
  const a = await A.get("h", "/a"); await sleep(5);
  ok(a.version === "v2" && dec(a.bytes) === "second" && dec((await B.get("h", "/a")).bytes) === "second", "a file read anew in another tab: each tab gives the newer one, and none puts its older one back", a.version);
  B.drop("h", "/a"); await sleep(5);
  ok((await A.get("h", "/a")) === null && (await sleep(5), R.paths().join() === "/b"), "dropped in another tab: gone in each", R.paths());
  await B.keepOnly(new Set(["other"]));
  ok((await A.get("h", "/b")) === null && R.m.size === 0, "forgotten in another tab: gone in each", R.paths());
  await B.keepOnly(new Set(["h"]));
  for (let i = 0; i < COUNT_MAX; i++) (i % 2 ? A : B).put("h", "/n" + i, kept("x"));
  await A.get("h", "/n0"); await B.get("h", "/n0"); await sleep(20);
  A.put("h", "/m1", kept("x")); B.put("h", "/m2", kept("x")); await sleep(20);
  ok(R.m.size === COUNT_MAX && !!(await A.get("h", "/n0")) && !!(await A.get("h", "/m2")), "the number kept is all the tabs' together", R.m.size);
}
{ // a sign-out, in this tab or heard late from another
  const L = globalThis[Symbol.for("sagebrush.hostLinks")], R = rows({ wait: 20 }), C = fileCache(R);
  C.put("h", "/a", kept("a"));
  await sleep(10);
  L.epoch++;
  await sleep(60);
  ok(R.m.size === 0, "a sign-out while the database is asked: the file isn't written after it", R.paths());
  C.put("h", "/b", kept("b"));
  await sleep(60);
  const had = R.paths().join();
  R.has("h", "/theirs", 1, { ...kept("c"), by: "another tab's" });
  L.epoch++;
  for (const f of L.undoNow.splice(0)) f();
  ok(had === "/b" && R.paths().join() === "/theirs", "one heard only after a file was kept: what this tab wrote before goes, and no more", [had, R.paths()]);
}
{ // bounds
  const R = rows(); let t = 0; const C = fileCache(R, () => ++t);
  await C.get("h", "/none");
  C.put("h", "/big", kept(new Uint8Array(FILE_MAX + 1)));
  ok((await C.get("h", "/big")) === null, "a file past the bound isn't kept");
  C.put("h", "/s", kept("small")); C.put("h", "/s", kept(new Uint8Array(FILE_MAX + 1), "v2"));
  ok((await C.get("h", "/s")) === null, "nor its older version, once it has grown past it");
  for (let i = 0; i < COUNT_MAX; i++) C.put("h", "/n" + i, kept("x"));
  await C.get("h", "/n0");
  C.put("h", "/more", kept("x"));
  ok(!!(await C.get("h", "/n0")) && (await C.get("h", "/n1")) === null, "past the number kept, the least recently opened goes first");
  await sleep(5);
  ok(R.m.size === COUNT_MAX, "and its row", R.m.size);
  const n = Math.floor(TOTAL_MAX / FILE_MAX);
  for (let i = 0; i <= n; i++) C.put("h", "/L" + i, kept(new Uint8Array(FILE_MAX)));
  await sleep(5);
  ok([...R.m.values()].reduce((s, r) => s + r.bytes.length, 0) <= TOTAL_MAX && !!(await C.get("h", "/L" + n)), "past the size kept in all, too");
}
{ // a database that fails, or never answers
  const C = fileCache(rows({ fail: true }));
  C.put("h", "/a", kept("a"));
  ok((await C.get("h", "/a")) === null, "the database failing: nothing kept, no error");
  const t0 = performance.now(), never = () => new Promise(() => {}), D = fileCache({ get: never, put: never, del: never, seen: never, clear: never });
  ok((await D.get("h", "/a")) === null && (await D.get("h", "/b")) === null && performance.now() - t0 < READ_WAIT_MS + 500, "the database never answering: a file waits a second for it at most, once");
  // (slower than that once, with more in it than is kept: bounded all the same, and used again once it has answered)
  const R = rows({ wait: READ_WAIT_MS + 200 }), S = fileCache(R);
  for (let i = 0; i < COUNT_MAX + 5; i++) R.has("h", "/n" + i, i + 1, kept("x"));
  const late = await S.get("h", "/n9");
  R.o.wait = 0; await sleep(400);
  S.put("h", "/new", kept("new")); S.drop("h", "/n10"); await sleep(400);
  ok(late === null && !!(await S.get("h", "/n9")) && !!(await S.get("h", "/new")) && !R.paths().includes("/n10") && R.m.size <= COUNT_MAX, "a database that was slow: used once it answers, and bounded as ever", [late, R.m.size]);
}

/** a place whose files have versions, each answer `wait` late; `keep`: what this browser keeps of /f */
function place(text, version, keep, o = {}) {
  const subs = new Set(), L = {
    id: "machine:t", label: "T", kind: "machine", caps: {}, now: { text, version }, reads: 0, offline: false, wrote: [],
    writable: () => !L.offline, status: () => (L.offline ? "offline" : "online"),
    onChange(cb) { subs.add(cb); return () => subs.delete(cb); }, tell: () => { for (const f of [...subs]) f(); },
    async answer() { await sleep(o.wait ?? 15); if (L.offline) throw Object.assign(new Error("T isn't connected"), { code: "offline" }); },
    async read() { L.reads++; await L.answer(); if (!L.now) throw Object.assign(new Error("no such file"), { code: "not_found" }); return kept(L.now.text, L.now.version); },
    async versions(ps) { await L.answer(); return ps.map((path) => (L.now ? { path, version: L.now.version } : { path, missing: true })); },
    async writeIfUnchanged(_p, b, base) { await L.answer(); if (!L.now) return { missing: true }; if (base !== L.now.version) return { conflict: true, current: { version: L.now.version, sha256: L.now.version } }; L.now = { text: dec(b), version: L.now.version + "+" }; L.wrote.push(dec(b)); return { ok: true, version: L.now.version, sha256: L.now.version }; },
    recent: async () => keep ?? null,
  };
  return L;
}
const open = (L) => { const shown = [], d = new LocationDoc(L, "/f", { text: (t) => shown.push(t), state: () => {} }); return { d, shown }; };
{
  const L = place("same", "v1", kept("same", "v1")), { d, shown } = open(L);
  await sleep(5);
  ok(shown.join() === "same" && d.state().kind === "clean", "a kept file is shown before its place has answered");
  await sleep(40);
  ok(shown.length === 1 && L.reads === 0, "the same version there: not read again");
  d.edit("mine"); await d.save();
  ok(L.now.text === "mine" && d.state().kind === "clean", "and an edit of it is written on that version");
}
{
  const L = place("newer", "v2", kept("old", "v1")), { d, shown } = open(L);
  await sleep(60);
  ok(shown.join() === "old,newer" && d.state().kind === "clean" && d.baseSha() === "v2", "another version there: read, and shown in place of the kept one", shown);
}
{
  const L = place("newer", "v2", kept("old", "v1")), { d, shown } = open(L);
  await sleep(5);
  d.edit("typed"); void d.save();
  await sleep(80);
  ok(d.state().kind === "conflict" && L.now.text === "newer" && L.wrote.length === 0 && d.text() === "typed" && shown.join() === "old", "typed over an old copy: asked, theirs not written over, the typing kept", d.state());
}
{
  const L = place("x", "v1", kept("old", "v1")); L.offline = true;
  const { d, shown } = open(L);
  await sleep(40);
  ok(shown.join() === "old" && d.state().kind === "clean" && d.text() === "old", "the place out of reach: the kept text stays shown", d.state());
  L.offline = false; L.now = { text: "new", version: "v9" }; L.tell();
  await sleep(60);
  ok(shown.join() === "old,new", "and once it's back, what it has now", shown);
}
{
  const L = place("", "", kept("old", "v1")); L.now = null;
  const { d } = open(L);
  await sleep(40);
  ok(d.state().kind === "gone", "gone there: said");
}
{
  const L = place("x", "v1", null), { d, shown } = open(L);
  await sleep(40);
  ok(shown.join() === "x" && L.reads === 1 && d.state().kind === "clean", "nothing kept: read, once");
  const M = place("x", "v1", kept(new Uint8Array([0xff, 0xfe, 0]), "v1")), m = open(M);
  await sleep(40);
  ok(m.shown.join() === "x", "a kept file that isn't text: read from its place");
}
console.log(`${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
