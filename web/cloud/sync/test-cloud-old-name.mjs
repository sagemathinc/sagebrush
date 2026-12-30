// ci: web-sync.8 order=247
// My files' sync (web/workspace/cloud-volume.ts): a file is renamed, and another one gets its old name, while the renamed
// one can't be read, at the device it was renamed on or at one that should fetch it. Till it can be, the old text stays
// where it is, on both sides, and what is to replace it waits, counted and named; an edit goes on as ever. When it can be
// read again, all is right with the next sync, and no copy is left.
//
//   node web/cloud/sync/test-cloud-old-name.mjs          (CORE=mock|wasm: only that one)
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { one } from "./marks-model.mjs";
import { buildEntry } from "./test-harness.mjs";
import { cloud, folder, memStore, M } from "./one-read-model.mjs";
const { VolumeSync, CloudError, mockCore, wasmCore, useCoreModule } = M, enc = new TextEncoder(), dec = new TextDecoder();
useCoreModule(readFileSync(new URL("../../../wasm/sagebrush-cloud-core.wasm", import.meta.url)));
let core, bad = 0;
const say = (what, wrong) => { if (wrong.length) bad++; console.log(`${wrong.length ? "FAIL" : "ok  "} ${what}${wrong.length ? ": " + [...new Set(wrong)].slice(0, 4).join(" | ") : ""}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
const lines = (n, w = "line") => Array.from({ length: n }, (_, i) => `${w} number ${i + 1} of the text`).join("\n") + "\n";
const cells = (...c) => JSON.stringify({ cells: c.map((x) => ({ cell_type: "code", execution_count: null, metadata: {}, outputs: [], source: [x] })), metadata: { language_info: { name: "python" } }, nbformat: 4, nbformat_minor: 5 }, null, 1);
/** Two devices, a and b; b's `fault` is asked at each look at its folder, `no` (an object's name) can't be fetched by it. */
async function devices(fault = () => {}) {
  const { config, key } = await core.newVolume(), c = cloud(), its = { no: null, full: false }; let clock = 1.7e12;
  const device = async (d) => {
    const f = folder(d === "b" ? fault : () => {}), kept = memStore();
    const store = { get: kept.get, set: (k, v) => { if (d === "b" && its.full) throw new Error("the storage is full"); kept.set(k, v); } };
    const client = d === "a" ? c : { ...c, read: async (v, x, id, r) => { if (id === its.no) throw new CloudError(500, "http", "HTTP 500"); return c.read(v, x, id, r); } };
    const open = async () => new VolumeSync(f, { vid: "a".repeat(26), client, repo: await core.openWithKey(config, key), device: "dev-" + d, store, now: () => (clock += 1000), pause: () => 0 });
    const at = { f, put: (p, t) => f.m.set(p, enc.encode(t)), move: (p, q) => { f.m.set(q, f.m.get(p)); f.m.delete(p); }, now: () => f.now(), again: async () => { at.s = await open(); }, sync: () => at.s.sync() };
    await at.again();
    return at;
  };
  return { c, its, a: await device("a"), b: await device("b") };
}

// ---- coming in: at a, c is renamed old and added to, and another text is made at c; b can't fetch one of the new objects
const ROWS = [ // (what c is there now, was, is, whether that waits)
  ["another list under the same heading", "Notes\nMonday tasks\n", "Notes\nBuy groceries\n", true],
  ["nothing of it", lines(6), lines(6, "word"), true],
  ["4 of 10 lines", lines(10), lines(4) + lines(6, "word"), true],
  ["just half of it", lines(10), lines(5) + lines(5, "word"), true],
  ["6 of 10 lines", lines(10), lines(6) + lines(4, "word"), false],
  ["one line more", lines(10), lines(11), false],
  ["two lines, and a third", "one line here\nanother there\n", "one line here\nanother there\nand more\n", true],
  ["its one line changed", "one line here", "one line there", true],
  ["empty", lines(6), "", true],
  ["another notebook, of one cell", cells("x = 1"), cells("x = 2"), true, "ipynb"],
  ["the notebook, 1 of 6 cells changed", cells(..."abcdef"), cells(..."abcdeg"), false, "ipynb"],
  ["a notebook with 1 of the 6 cells", cells(..."abcdef"), cells(..."auvwxy"), true, "ipynb"],
];
async function comes(reopen, [name, was, next, waits, ext = "txt"]) {
  const P = `c.${ext}`, Q = `old.${ext}`, moved = was + (ext === "txt" ? "done\n" : " "), want = sorted({ [P]: next, [Q]: moved }), wrong = []; let ids = [null], met = 0;
  for (let k = 0; k < ids.length; k++) for (const full of waits ? [false, true] : [false]) {
    const { c, its, a, b } = await devices();
    a.put(P, was), await a.sync(), await b.sync();
    const had = new Set(c.objects.keys());
    a.move(P, Q), a.put(Q, moved), await a.sync(); // (each in an object of its own)
    a.put(P, next), await a.sync();
    ids = [...c.objects.keys()].filter((x) => !had.has(x)), its.no = ids[k], its.full = full;
    let s; for (let i = 0; i < 3; i++) { if (reopen) await b.again(); s = await b.sync(); }
    const here = b.now();
    // (where the record can't be kept, c is as it was too, or all is here)
    if (full && !same(here, { [P]: was }) && !(Q in here)) wrong.push("the record can't be kept: " + JSON.stringify(here));
    if (!full && s.state === "idle" && !(Q in here)) {
      // (or that object has the new c too, and that can't come either)
      const too = P in s.trouble, old = waits || too;
      if (!too) met++;
      if (!same(here, { [P]: old ? was : next }) || !same(s.replaced, waits && !too ? [P] : undefined) || !s.trouble[Q]) wrong.push(JSON.stringify([here, s]));
    }
    its.no = null, its.full = false;
    await b.sync();
    if (!same(b.now(), want)) wrong.push("with the next sync: " + JSON.stringify(b.now()));
    for (let i = 0; i < 2; i++) await a.sync(), await b.sync();
    for (const x of [a, b]) if (!same(x.now(), want)) wrong.push("in the end: " + JSON.stringify(x.now()));
  }
  if (!met) wrong.push("never met");
  say(`old can't come, and c is ${name}: ${waits ? "that waits" : "an edit, it comes"}${reopen ? ", the page opened again each time" : ""}`, wrong);
}

// ---- going out, where the folder knows no identities: at b, one of the new names can't be looked at, or not read
async function goes(what, w, does, want, waits) {
  let on = false; const wrong = [], old = "the long old text, line one\nand line two\nand line three";
  const { a, b } = await devices((k, p) => { if (on && k === w && p === "x.txt") throw new Error("NotReadableError " + p); });
  b.put("c.txt", old), b.put("z.txt", "zz\nzz z"), await b.sync(), await a.sync();
  does(b, old), on = true;
  let s; for (let i = 0; i < 3; i++) s = await b.sync(), await a.sync();
  if (waits ? a.now()["c.txt"] !== old || !same(s.replaced ?? (s.deletions ? ["c.txt"] : []), ["c.txt"]) : a.now()["c.txt"] !== b.now()["c.txt"] || s.replaced) wrong.push(JSON.stringify([a.now(), s]));
  on = false, await b.sync(), await a.sync();
  for (const x of [a, b]) if (!same(x.now(), sorted(want(old)))) wrong.push("with the next sync: " + JSON.stringify(x.now()));
  say(`${w === "sha" ? "x can't be looked at" : "x can't be read"}, ${what}: ${waits ? "that waits" : "an edit, it goes"}`, wrong);
}
/** …coming in: c was renamed over x there, and has another text now; x, that was here, can't be looked at, or not read. */
async function over(w) {
  let on = false; const wrong = [], { a, b } = await devices((k, p) => { if (on && k === w && p === "x.txt") throw new Error("NotReadableError " + p); });
  a.put("c.txt", "the old text"), a.put("x.txt", "a third"), await a.sync(), await b.sync();
  a.move("c.txt", "x.txt"), a.put("c.txt", "new"), await a.sync(), on = true;
  const s = await b.sync();
  if (b.now()["c.txt"] !== "the old text" || !same(s.replaced, ["c.txt"]) || !s.trouble?.["x.txt"]) wrong.push(JSON.stringify([b.now(), s]));
  on = false, await b.sync();
  if (!same(b.now(), { "c.txt": "new", "x.txt": "the old text" })) wrong.push("with the next sync: " + JSON.stringify(b.now()));
  say(`c went over x there, and has another text now; x here can't be ${w === "sha" ? "looked at" : "read"}: that waits`, wrong);
}
const OUT = [
  ["c was renamed x, a new c made", (b) => (b.move("c.txt", "x.txt"), b.put("c.txt", "new")), (old) => ({ "c.txt": "new", "x.txt": old, "z.txt": "zz\nzz z" }), true],
  ["c was renamed x, z renamed c", (b) => (b.move("c.txt", "x.txt"), b.move("z.txt", "c.txt")), (old) => ({ "c.txt": "zz\nzz z", "x.txt": old }), true],
  ["c was renamed x", (b) => b.move("c.txt", "x.txt"), (old) => ({ "x.txt": old, "z.txt": "zz\nzz z" }), true],
  ...[["a line was added to c", (t) => t + "\nand line four", false], ["a word was changed in c", (t) => t.replace("two", "2"), false], ["c is another text altogether", () => "zzz", true]].map(([what, change, waits]) =>
    [what + ", and x is new", (b, old) => (b.put("x.txt", "a new one"), b.put("c.txt", change(old))), (old) => ({ "c.txt": change(old), "x.txt": "a new one", "z.txt": "zz\nzz z" }), waits]),
];

// ---- going out from the browser's own folder, which knows its files by more than their text
const real = { ...(await import("data:text/javascript," + encodeURIComponent(buildEntry("test-cloud-volume-entry.ts")))), shaOf: (b) => createHash("sha256").update(b).digest("hex") };
const HEADING = Array.from({ length: 9 }, (_, i) => `\\usepackage{p${i}}`).join("\n") + "\n";
const NEW = { "a new one is made": ["old.txt", "the old text, line one\nand line two", "new"], "…from the same template, with nine of its ten lines": ["old.txt", HEADING + "the old text", HEADING + "new"], "a notebook, and another one is made": ["old.ipynb", cells("x = 1"), cells("x = 2")] };
async function own(what, [Q, old, next], late, reopen) {
  const P = "c" + Q.slice(3), wrong = [];
  const r = await one(real, async ({ a, b, browser }) => {
    const texts = (w) => Object.fromEntries(w.ws.files().map((e) => [e.path.slice(1), dec.decode(e.bytes)]).sort());
    await a.make(P, old), await a.sync(), await b.sync();
    const { contents } = b.ws, { list } = b.files; let on = true;
    b.ws.contents = async (e, ...x) => { if (on && e.path === "/" + Q) throw new DOMException("could not be read", "NotReadableError"); return contents.call(b.ws, e, ...x); };
    b.files.list = async (...x) => { const e = on ? b.ws.entries.get("/" + Q) : null, sha = e?.sha256; if (e?.bytes) e.sha256 = undefined; try { return await list.apply(b.files, x); } finally { if (e?.bytes) e.sha256 = sha; } };
    await b.ws.rename("/" + P, "/" + Q);
    if (late) { const s = await b.vs.sync(); if (s.deletions !== 1) wrong.push("its deletion: " + JSON.stringify(s)); }
    await b.make(P, next);
    for (let i = 0; i < 2; i++) {
      if (reopen) b.again();
      const s = await b.vs.sync(), fresh = await browser("fresh" + i);
      await a.sync(), await fresh.sync();
      if (!same(s.replaced, [P]) || !s.trouble?.[Q]) wrong.push(JSON.stringify(s));
      for (const w of [a, fresh]) if (texts(w)[P] !== old) wrong.push(JSON.stringify(texts(w)));
    }
    on = false, await b.vs.sync(), await a.sync();
    for (const w of [a, b]) if (!same(texts(w), sorted({ [P]: next, [Q]: old }))) wrong.push("with the next sync: " + JSON.stringify(texts(w)));
    return null;
  });
  if (r) wrong.push(r);
  say(`a file renamed here can't be read, ${what}${late ? " once the deletion waits" : ""}: that waits${reopen ? ", the page opened again each time" : ""}`, wrong);
}
/** One that is only listed here isn't fetched, whatever its size. */
async function listed() {
  const wrong = [];
  const r = await one(real, async ({ a, browser }) => {
    const l = await browser("l", { listOnly: true });
    await a.make("a.txt", "abcd"), await a.make("z.txt", "hello"), await a.sync(), await l.sync();
    const e = l.ws.files().find((x) => x.path === "/a.txt");
    if (!(await l.ws.install(e.ident, e.cloud, enc.encode("abcd")))) return "a.txt isn't fetched";
    await a.ws.write("/a.txt", enc.encode("updated")), await a.ws.write("/z.txt", enc.encode("zzzz")), await a.sync();
    const s = await l.vs.sync(), now = l.ws.files().map((x) => `${x.path}${x.remote ? " listed" : " " + dec.decode(x.bytes)}`).sort();
    if (s.state !== "idle" || s.trouble || s.conflicts.length || !same(now, ["/a.txt updated", "/z.txt listed"])) wrong.push(JSON.stringify([s, now]));
    return null;
  });
  if (r) wrong.push(r);
  say("one that is only listed here, now as large as another was: it stays listed", wrong);
}

for (const which of process.env.CORE ? [process.env.CORE] : ["mock", "wasm"]) {
  core = which === "wasm" ? wasmCore : mockCore;
  console.log(`-- ${which}`);
  for (const reopen of [false, true]) for (const row of ROWS) await comes(reopen, row);
  for (const w of ["sha", "read"]) await over(w);
  for (const w of ["sha", "read"]) for (const [what, does, want, waits] of OUT) await goes(what, w, does, want, waits);
}
for (const [what, texts] of Object.entries(NEW)) for (const late of [false, true]) for (const reopen of [false, true]) await own(what, texts, late, reopen);
await listed();
console.log(bad ? `${bad} FAILED` : "all ok");
process.exit(bad ? 1 : 0);
