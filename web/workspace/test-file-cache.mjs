// ci: web-runner order=494 runner=bun
// The files of another place this browser keeps (file-cache.ts), and what shows them: a file read is kept with its
// version and given again; bounded (a file, all of them, their number), the least recently opened let go first; dropped
// alone or with its folder, before what's kept has been read too; only the places still known kept; a database that
// fails or never answers only means nothing is kept. Then location-doc.ts over a place that keeps files: the kept text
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
/** rows as IndexedDB keeps them: by [place, path], each a copy */
function rows(o = {}) {
  const m = new Map(), k = (a, b) => JSON.stringify([a, b]);
  return { m, all: async () => { await sleep(o.wait ?? 0); if (o.fail) throw new Error("no"); return [...m.values()].map((r) => ({ ...r })); }, put: async (r) => { if (o.fail) throw new Error("no"); m.set(k(r.place, r.path), { ...r }); }, del: async (a, b) => void m.delete(k(a, b)), paths: () => [...m.values()].map((r) => r.path).sort() };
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
{ // read from its place before what's kept was read: the newer one stands
  const R = rows({ wait: 20 });
  R.m.set("x", { place: "h", path: "/a", at: 5, ...kept("old", "v1") });
  const C = fileCache(R);
  C.put("h", "/a", kept("new", "v2"));
  ok((await C.get("h", "/a")).version === "v2", "a file read while the kept ones are being read: the new one");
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
  R2.m.set(JSON.stringify(["h", "/a"]), { place: "h", path: "/a", at: 1, ...kept("old") });
  const C2 = fileCache(R2);
  C2.drop("h", "/a");
  ok((await C2.get("h", "/a")) === null, "dropped before the kept ones were read: gone too");
  await sleep(50);
  ok(R2.m.size === 0, "and its row");
}
{ // only the places still known
  const R = rows(), C = fileCache(R);
  C.put("h1", "/a", kept("a")); C.put("h2", "/a", kept("b"));
  await sleep(2);
  await C.keepOnly(new Set(["h2"]));
  ok((await C.get("h1", "/a")) === null && !!(await C.get("h2", "/a")) && R.m.size === 1, "a forgotten place's files are forgotten, here and in the rows");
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
  ok(!!(await C.get("h", "/a")) && (await C.get("h", "/b")) === null, "the database failing: kept for this page only, no error");
  const t0 = performance.now(), D = fileCache({ all: () => new Promise(() => {}), put: () => new Promise(() => {}), del: () => new Promise(() => {}) });
  ok((await D.get("h", "/a")) === null && performance.now() - t0 < READ_WAIT_MS + 500, "the database never answering: a file waits a second for it at most, once");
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
