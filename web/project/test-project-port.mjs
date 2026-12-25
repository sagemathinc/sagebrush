// ci: web-runner order=161 runner=bun
// A notebook's Python onto a cocalc.ai project's files (web/project/project-port.ts), without a page: the file channel's
// handler (web/shell/file-channel.ts fileHandler) served by the project's port, over an in-memory file-sync service.
// Lazy, recursive reads; the bounds; local-first writes pushed once by compare-and-swap; the notebook's folder only.
//   bun web/project/test-project-port.mjs
import { FakeFileSync } from "./file-sync.ts";
import { createHash } from "node:crypto";
import { projectPort, PROJECT_BOUNDS } from "./project-port.ts";
import { fileHandler, HELD_FILES, HELD_BYTES } from "../shell/file-channel.ts";
import { attachProjectFiles } from "./notebook-files.ts";
import { relayChannel, writeAnswer, relayRoom, RELAY_JSON, RELAY_LIST, RELAY_LIST_ENTRIES, RELAY_HEADER, RELAY_STATUS } from "../file-relay.ts";

let failures = 0;
const ok = (c, msg) => {
  console.log((c ? "ok   " : "FAIL ") + msg);
  if (!c) failures++;
};
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
// Whatever is queued now (promise callbacks, the fakes' answers) run to rest: no time passes
const drain = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};
// A clock of the test's own: the port's timers (pushMs, a pause's retry, waitMs) and the fakes' delays run when the test
// moves it, never by real time, so no check here depends on the machine's speed or load.  `advance(ms)`: every timer
// due by then, in order; `run(pr)`: to each next timer until `pr` settles (an error if nothing is left to run)
function fakeClock() {
  let t = 1_000_000, id = 0;
  const q = new Map();
  const next = () => {
    let b = null;
    for (const [h, e] of q) if (!b || e.at < b[1].at || (e.at === b[1].at && h < b[0])) b = [h, e];
    return b;
  };
  const fire = async (b) => {
    q.delete(b[0]);
    t = b[1].at;
    b[1].f();
    await drain();
  };
  const c = {
    now: () => t,
    timers: { set: (f, ms) => { const h = ++id; q.set(h, { at: t + Math.max(0, Number(ms) || 0), f }); return h; }, clear: (h) => void q.delete(h) },
    sleep: (ms) => new Promise((r) => c.timers.set(r, ms)),
    pending: () => q.size,
    async advance(ms) {
      const end = t + ms;
      await drain();
      for (let b = next(); b && b[1].at <= end; b = next()) await fire(b);
      t = end;
      await drain();
    },
    async run(pr) {
      let done = false, out, err, bad = false;
      pr.then((v) => ((done = true), (out = v)), (e) => ((done = true), (bad = true), (err = e)));
      await drain();
      while (!done) {
        const b = next();
        if (!b) return "stuck: nothing scheduled";
        await fire(b);
      }
      if (bad) throw err;
      return out;
    },
  };
  return c;
}
const clocked = (c, o = {}) => ({ now: c.now, timers: c.timers, ...o });
// The service in memory, with the same SHA-256 computed at once: no hashing left running off the event loop while a
// test drains what is queued or moves its clock (crypto.subtle's digest isn't bounded by any number of drains)
const fakeFs = () => {
  const fs = new FakeFileSync();
  fs.hash = async (b) => createHash("sha256").update(b).digest("hex");
  return fs;
};

// A session: the service, the port (Python's "/" is the project's home; the notebook in /course/hw1), the handler
function session(opts = {}) {
  const fs = fakeFs();
  const wrote = [], failed = [];
  const port = projectPort(fs, { writable: "/course/hw1", pushMs: 60_000, wrote: (p) => wrote.push(p), failed: (p, why) => failed.push([p, why]), ...opts });
  const h = fileHandler(port);
  // one request, as the worker sends it: the answer's json, bytes, or {error} (a read's bytes taken by the worker, as
  // the relay says once Python has them)
  const req = async (op, args, body) => {
    const r = await h.handler(body === undefined ? { op, args } : { op, args, length: body.length });
    r.taken?.();
    if ("admit" in r) return unwrap(await r.admit(body));
    return unwrap(r);
  };
  const unwrap = (r) => ("error" in r ? { error: r.error.code, message: r.error.message } : "bytes" in r ? r.bytes : r.json);
  // open(path).read() in pieces of `n`
  const readAll = async (path, n = 7) => {
    const o = await req("open", { path });
    if (o.error) return o;
    const parts = [];
    for (let pos = 0; ; ) {
      const b = await req("read", { path, fid: o.fid, pos, max: n });
      if (b.error) return b;
      if (!b.length) break;
      parts.push(...b);
      pos += b.length;
    }
    return dec(new Uint8Array(parts));
  };
  // open(path, "w").write(text) in pieces of `n`
  const writeAll = async (path, text, n = 5) => {
    const o = await req("openw", { path, create: true, trunc: true, excl: false });
    if (o.error) return o;
    let rev = o.rev, pos = 0;
    const b = enc(text);
    for (; pos < b.length; pos += n) {
      const r = await req("write", { path, fid: o.fid, mode: "at", rev, pos }, b.subarray(pos, pos + n));
      if (r.error) return r;
      rev = r.rev;
    }
    return { rev };
  };
  return { fs, port, h, req, readAll, writeAll, wrote, failed, held: () => h.held() };
}

// ---- the T10 helper-code example: a module and a data file in subfolders, read lazily
{
  const s = session();
  s.fs.put("/course/hw1/main.ipynb", "{}");
  s.fs.put("/course/hw1/_code/__init__.py", "");
  s.fs.put("/course/hw1/_code/helpers.py", "def f(n): return 2**2**n + 1\n");
  s.fs.put("/course/hw1/data/fermat.txt", "3 5 17 257 65537\n");
  s.fs.put("/course/big.bin", new Uint8Array(1000));
  const st = await s.req("stat", { path: "/course/hw1/_code" });
  ok(st.kind === "folder", "a subfolder is seen (the import search's stat)");
  const names = await s.req("list", { path: "/course/hw1" });
  ok(JSON.stringify(names) === JSON.stringify(["_code", "data", "main.ipynb"]), `the notebook's folder lists its subfolders (${JSON.stringify(names)})`);
  ok((s.fs.calls.read ?? 0) === 0, "listing and stat fetch no bytes");
  ok((await s.readAll("/course/hw1/_code/helpers.py")) === "def f(n): return 2**2**n + 1\n", "a module in a subfolder is read (the import)");
  ok((await s.readAll("/course/hw1/data/fermat.txt")) === "3 5 17 257 65537\n", "a data file in a subfolder is read, in pieces");
  ok(s.fs.calls.read === 2, `each file's bytes fetched once, however many pieces Python reads (${s.fs.calls.read} reads)`);
  ok((await s.req("stat", { path: "/course/hw1/nope.txt" })).error === "ENOENT", "a missing file: ENOENT");
  ok((await s.req("open", { path: "/course/hw1/data" })).error === "EISDIR", "a folder opened as a file: EISDIR");
  ok((await s.readAll("/course/big.bin")).length === 1000, "a file outside the notebook's folder is read (the project is Python's /)");
}

// ---- files open at once, read in turn (#5377): each fetched once, charged once against the session's bound
{
  const s = session({ bounds: { fileBytes: 100, sessionBytes: 8, entries: 100 }, listMs: 0 });
  s.fs.put("/course/hw1/a.txt", "AAAA");
  s.fs.put("/course/hw1/b.txt", "BBBB");
  const A = await s.req("open", { path: "/course/hw1/a.txt" });
  const B = await s.req("open", { path: "/course/hw1/b.txt" });
  const read = (path, fid, pos) => s.req("read", { path, fid, pos, max: 1 }).then((b) => (b.error ? b.error : dec(b)));
  const got = [await read("/course/hw1/a.txt", A.fid, 0), await read("/course/hw1/b.txt", B.fid, 0), await read("/course/hw1/a.txt", A.fid, 1), await read("/course/hw1/b.txt", B.fid, 1)];
  ok(got.join(",") === "A,B,A,B", `A, B, A, B interleaved: each its own bytes, within the session's bound of the two files (${got.join(",")})`);
  ok(s.fs.calls.read === 2, `two files open at once, read in turn: each fetched once (${s.fs.calls.read} reads)`);
}
// (a change elsewhere is still seen: a slot is checked against its file's revision at every read; the others kept)
{
  const s = session({ listMs: 0 });
  s.fs.put("/course/hw1/a.txt", "AAAA");
  s.fs.put("/course/hw1/b.txt", "BBBB");
  const A = await s.req("open", { path: "/course/hw1/a.txt" });
  const B = await s.req("open", { path: "/course/hw1/b.txt" });
  const read = (path, fid, pos) => s.req("read", { path, fid, pos, max: 1 }).then((b) => (b.error ? b.error : dec(b)));
  await read("/course/hw1/a.txt", A.fid, 0);
  await read("/course/hw1/b.txt", B.fid, 0);
  s.fs.put("/course/hw1/a.txt", "aaaa");
  const r = await read("/course/hw1/a.txt", (await s.req("open", { path: "/course/hw1/a.txt" })).fid, 2);
  ok(r === "a" && s.fs.calls.read === 3, `a file changed elsewhere is fetched again, not served from its old slot (${r}, ${s.fs.calls.read} reads)`);
  ok((await read("/course/hw1/b.txt", B.fid, 2)) === "B" && s.fs.calls.read === 3, `b's slot is kept meanwhile (${s.fs.calls.read} reads)`);
}
// (with the listing cached (its default 2 s): going back to a file's slot checks it on a fresh listing, so a change or
// removal elsewhere is seen as a fetch would see it, and an unchanged file is still not fetched again)
{
  const files = async () => {
    const s = session();
    s.fs.put("/course/hw1/a.txt", "AAAA");
    s.fs.put("/course/hw1/b.txt", "BBBB");
    const A = await s.req("open", { path: "/course/hw1/a.txt" });
    const B = await s.req("open", { path: "/course/hw1/b.txt" });
    const read = (path, fid, pos) => s.req("read", { path, fid, pos, max: 1 }).then((b) => (b.error ? b.error : dec(b)));
    const a = (pos) => read("/course/hw1/a.txt", A.fid, pos), b = (pos) => read("/course/hw1/b.txt", B.fid, pos);
    return { s, a, b, got: [await a(0), await b(0)] };
  };
  let { s, a, b, got } = await files();
  got.push(await a(1), await b(1));
  ok(got.join(",") === "A,B,A,B" && s.fs.calls.read === 2, `listing cached: A, B, A, B each fetched once (${got.join(",")}, ${s.fs.calls.read} reads)`);
  ({ s, a, got } = await files());
  s.fs.put("/course/hw1/a.txt", "aaaa");
  got.push(await a(1));
  ok(got.join(",") === "A,B,a", `listing cached: a file rewritten elsewhere, then read after another: its new bytes, not its slot's (${got.join(",")})`);
  ({ s, a, got } = await files());
  await s.fs.trash("course/hw1/a.txt");
  got.push(await a(1));
  ok(got.join(",") === "A,B,EBADF", `listing cached: a file removed elsewhere, then read after another: refused, not its slot's bytes (${got.join(",")})`);
}
// (a refused or failed read keeps a slot that still holds: the next read of it fetches nothing, within a quota of one file)
{
  const s = session({ bounds: { fileBytes: 100, sessionBytes: 4, entries: 100 }, listMs: 0 });
  s.fs.put("/course/hw1/a.txt", "OLD!");
  const old = await s.req("open", { path: "/course/hw1/a.txt" });
  await s.fs.trash("course/hw1/a.txt");
  ok((await s.req("stat", { path: "/course/hw1/a.txt" })).error === "ENOENT", "the file removed elsewhere");
  s.fs.put("/course/hw1/a.txt", "NEW!");
  const now = await s.req("open", { path: "/course/hw1/a.txt" });
  const read = (fid, pos) => s.req("read", { path: "/course/hw1/a.txt", fid, pos, max: 1 }).then((b) => (b.error ? b.error : dec(b)));
  const got = [await read(now.fid, 0), await read(old.fid, 0), await read(now.fid, 1)];
  ok(got.join(",") === "N,EBADF,E" && s.fs.calls.read === 1, `the old descriptor refused (EBADF) keeps the new file's slot (${got.join(",")}, ${s.fs.calls.read} reads)`);
  const t = session({ bounds: { fileBytes: 100, sessionBytes: 4, entries: 100 }, listMs: 0 });
  t.fs.put("/course/hw1/a.txt", "ABCD");
  const A = await t.req("open", { path: "/course/hw1/a.txt" });
  const list = t.fs.list;
  const r = [await t.req("read", { path: "/course/hw1/a.txt", fid: A.fid, pos: 0, max: 1 })];
  t.fs.list = async () => ((t.fs.list = list), Promise.reject(Object.assign(new Error("busy"), { code: "RATE_LIMITED" })));
  r.push(await t.req("read", { path: "/course/hw1/a.txt", fid: A.fid, pos: 1, max: 1 }));
  r.push(await t.req("read", { path: "/course/hw1/a.txt", fid: A.fid, pos: 1, max: 1 }));
  const shown = r.map((x) => (x.error ? x.error : dec(x))).join(",");
  ok(shown === `A,${r[1].error},B` && !!r[1].error && t.fs.calls.read === 1, `a read whose stat failed keeps the slot: the retry fetches nothing (${shown}, ${t.fs.calls.read} reads)`);
}
// (room made before a fetch: the slots held and the file fetched are never more than HELD_BYTES together)
{
  const s = session();
  const big = 40 * 2 ** 20;
  s.fs.put("/course/hw1/x.bin", new Uint8Array(big));
  s.fs.put("/course/hw1/y.bin", new Uint8Array(big));
  const atFetch = [];
  const read = s.fs.read.bind(s.fs);
  s.fs.read = (p) => (atFetch.push(s.held()), read(p));
  for (const name of ["x.bin", "y.bin"]) {
    const o = await s.req("open", { path: `/course/hw1/${name}` });
    await s.req("read", { path: `/course/hw1/${name}`, fid: o.fid, pos: 0, max: 1 });
  }
  ok(JSON.stringify(atFetch) === "[0,0]" && s.held() === big, `two ${big / 2 ** 20} MiB files: the first's slot dropped before the second is fetched (held at each fetch: ${atFetch}; ${s.held()} B after)`);
  ok(HELD_BYTES === 64 * 2 ** 20, "the slots' bound: 64 MiB, one file at the read bounds");
}
// (Codex round 2: files in two folders, their listings cached (the default 2 s))
{
  const two = async (opts = {}) => {
    const s = session(opts);
    s.fs.put("/course/hw1/da/a.txt", "AAAA");
    s.fs.put("/course/hw1/db/b.txt", "BBBB");
    const A = await s.req("open", { path: "/course/hw1/da/a.txt" });
    const B = await s.req("open", { path: "/course/hw1/db/b.txt" });
    const read = (path, fid, pos) => s.req("read", { path, fid, pos, max: 1 }).then((b) => (b.error ? b.error : dec(b)));
    const a = (pos) => read("/course/hw1/da/a.txt", A.fid, pos), b = (pos) => read("/course/hw1/db/b.txt", B.fid, pos);
    return { s, a, b, got: [await a(0), await b(0)] };
  };
  // a write that drops the file read last: the other file's slot is still checked on a fresh listing
  let { s, a, b, got } = await two();
  s.fs.put("/course/hw1/da/a.txt", "aaaa");
  const w = await s.req("write", { path: "/course/hw1/db/b.txt", mode: "replace" }, enc("bbbb"));
  got.push(await a(1));
  ok(!w.error && got.join(",") === "A,B,a", `a file rewritten elsewhere, then another written through the channel: its new bytes, not its slot's (${got.join(",")})`);
  // a listing refused (RATE_LIMITED) while the file fetch is there: answered as from the cached listing, as before
  ({ s, a, b, got } = await two());
  const list = s.fs.list.bind(s.fs);
  s.fs.list = async (p, ...r) => (/da$/.test(p) ? Promise.reject(Object.assign(new Error("busy"), { code: "RATE_LIMITED" })) : list(p, ...r));
  got.push(await a(1), await b(1));
  ok(got.join(",") === "A,B,A,B", `a fresh listing refused: the read answered from the cached one (${got.join(",")})`);
}
// (a file grown elsewhere since it was listed: room made for its size now, not its listed size)
{
  const s = session();
  const big = 40 * 2 ** 20;
  s.fs.put("/course/hw1/dx/x.bin", new Uint8Array(big));
  s.fs.put("/course/hw1/dy/y.bin", "y");
  const X = await s.req("open", { path: "/course/hw1/dx/x.bin" });
  const Y = await s.req("open", { path: "/course/hw1/dy/y.bin" });
  await s.req("read", { path: "/course/hw1/dx/x.bin", fid: X.fid, pos: 0, max: 1 });
  s.fs.put("/course/hw1/dy/y.bin", new Uint8Array(big));
  const atFetch = [];
  const read = s.fs.read.bind(s.fs);
  s.fs.read = (p) => (atFetch.push(s.held()), read(p));
  const r = await s.req("read", { path: "/course/hw1/dy/y.bin", fid: Y.fid, pos: 0, max: 1 });
  ok(!r.error && JSON.stringify(atFetch) === "[0]", `a file grown since it was listed: the other slots dropped for its size now before its fetch (held at the fetch: ${atFetch})`);
}
// (the slots' bound: past HELD_FILES files the oldest is dropped, and fetched again when read)
{
  const s = session();
  const n = HELD_FILES + 1;
  const fid = [];
  for (let i = 0; i < n; i++) s.fs.put(`/course/hw1/f${i}.txt`, `file ${i}`);
  for (let i = 0; i < n; i++) fid.push((await s.req("open", { path: `/course/hw1/f${i}.txt` })).fid);
  for (let i = 0; i < n; i++) await s.req("read", { path: `/course/hw1/f${i}.txt`, fid: fid[i], pos: 0, max: 1 });
  ok(s.fs.calls.read === n, `${n} files read once each (${s.fs.calls.read} reads)`);
  const last = await s.req("read", { path: `/course/hw1/f${n - 1}.txt`, fid: fid[n - 1], pos: 5, max: 9 });
  ok(dec(last) === `${n - 1}` && s.fs.calls.read === n, `the newest ${HELD_FILES} are held: no fetch (${s.fs.calls.read} reads)`);
  const first = await s.req("read", { path: "/course/hw1/f0.txt", fid: fid[0], pos: 5, max: 9 });
  ok(dec(first) === "0" && s.fs.calls.read === n + 1, `the oldest was dropped: fetched again, its bytes right (${s.fs.calls.read} reads)`);
}

// ---- the bounds: refused with words, never truncated
{
  const s = session({ bounds: { fileBytes: 100, sessionBytes: 150, entries: 3 }, listMs: 0 });
  s.fs.put("/course/hw1/a.txt", "x".repeat(80));
  s.fs.put("/course/hw1/b.txt", "y".repeat(80));
  s.fs.put("/course/hw1/huge.txt", "z".repeat(101));
  const huge = await s.readAll("/course/hw1/huge.txt");
  ok(huge.error === "EFBIG" && /more than 100 bytes/.test(huge.message), `a file over the per-file bound: EFBIG (${huge.message})`);
  ok((await s.readAll("/course/hw1/a.txt")).length === 80, "a file within the bounds is read");
  const b = await s.readAll("/course/hw1/b.txt");
  ok(b.error === "EFBIG" && /this session/.test(b.message), `past the session's read bound: EFBIG, in words (${b.message})`);
  s.fs.put("/course/hw1/c.txt", "c");
  const l = await s.req("list", { path: "/course/hw1" });
  ok(l.error === "E2BIG", `a folder of more entries than the bound: E2BIG, not a partial listing (${JSON.stringify(l).slice(0, 80)})`);
  // (files Python made and not yet pushed count too (PR #10444 review): the bound is on what Python is shown)
  const t = session({ bounds: { entries: 3 }, listMs: 0 });
  t.fs.put("/course/hw1/a.txt", "a");
  t.fs.put("/course/hw1/b.txt", "b");
  await t.writeAll("/course/hw1/c.txt", "c");
  const l3 = await t.req("list", { path: "/course/hw1" });
  ok(Array.isArray(l3) && l3.length === 3, `two entries and one pending write: 3 names, at the bound (${JSON.stringify(l3)})`);
  await t.writeAll("/course/hw1/d.txt", "d");
  const l4 = await t.req("list", { path: "/course/hw1" });
  ok(l4.error === "E2BIG" && /more than 3 entries/.test(l4.message), `…a second pending write past the bound: E2BIG, not 4 names (${JSON.stringify(l4).slice(0, 80)})`);
  ok(PROJECT_BOUNDS.fileBytes === 64 * 2 ** 20 && PROJECT_BOUNDS.sessionBytes === 256 * 2 ** 20 && PROJECT_BOUNDS.entries === 10000, "the plan's bounds: 64 MB a file, 256 MB a session, 10,000 entries");
}

// ---- writes: local first, pushed once, by exclusive create or compare-and-swap
{
  const s = session();
  s.fs.addFolder("/course/hw1");
  const w = await s.writeAll("/course/hw1/out.csv", "a,b\n1,2\n3,4\n");
  ok(!w.error, "a new file written in pieces");
  ok((await s.readAll("/course/hw1/out.csv")) === "a,b\n1,2\n3,4\n", "Python reads back what it wrote before any push");
  ok(JSON.stringify(await s.req("list", { path: "/course/hw1" })) === JSON.stringify(["out.csv"]), "the new file is listed before its push");
  ok(!s.fs.get("/course/hw1/out.csv") && !s.fs.calls.create && !s.fs.calls.writeIfUnchanged, "nothing reached the project yet: nothing waits on the server");
  await s.port.settle();
  ok(dec(s.fs.get("/course/hw1/out.csv")) === "a,b\n1,2\n3,4\n", "at settle (a cell's end) the file reaches the project");
  ok(s.fs.calls.create === 1 && !s.fs.calls.writeIfUnchanged, `one exclusive create for a file written in ${Math.ceil(13 / 5)} pieces`);
  ok(JSON.stringify(s.wrote) === JSON.stringify(["/course/hw1/out.csv"]), "the write is reported for the status line");
  // over again: one compare-and-swap on the pushed SHA-256
  await s.writeAll("/course/hw1/out.csv", "x\n");
  await s.port.settle();
  ok(dec(s.fs.get("/course/hw1/out.csv")) === "x\n" && s.fs.calls.writeIfUnchanged === 1, "a rewrite: one compare-and-swap");
  // the push starts on its own after the idle time
  const ck = fakeClock();
  const t = session(clocked(ck, { pushMs: 20 }));
  t.fs.addFolder("/course/hw1");
  await t.writeAll("/course/hw1/late.txt", "later");
  await ck.advance(19);
  ok(t.fs.get("/course/hw1/late.txt") === undefined, "(a write isn't pushed before its idle time)");
  await ck.advance(1);
  ok(dec(t.fs.get("/course/hw1/late.txt") ?? new Uint8Array()) === "later", "a write is pushed after its idle time, without a settle");
  // (the idle time a page has, its own not given: a second. A file opened, and written only a moment later, isn't in the
  // project empty meanwhile)
  const ck1 = fakeClock(), d = session(clocked(ck1, { pushMs: undefined })), slow = "/course/hw1/slow.csv", there = () => (d.fs.get(slow) ? dec(d.fs.get(slow)) : null);
  d.fs.addFolder("/course/hw1");
  const o = await d.req("openw", { path: slow, create: true, trunc: true, excl: false });
  await ck1.advance(304);
  const opened = there();
  const w1 = await d.req("write", { path: slow, fid: o.fid, mode: "at", rev: o.rev, pos: 0 }, enc("1,2\n"));
  await ck1.advance(999);
  const early = there();
  await ck1.advance(1);
  ok(!o.error && !w1.error && opened === null && early === null && there() === "1,2\n" && d.fs.calls.create === 1 && !d.fs.calls.writeIfUnchanged,
    `by default a second after the last write: a file written 304 ms after it was opened gets there whole, by one create (${JSON.stringify([opened, early, there(), d.fs.calls])})`);
}

// ---- a change elsewhere is never overwritten
{
  const s = session();
  s.fs.put("/course/hw1/notes.txt", "v1");
  ok((await s.readAll("/course/hw1/notes.txt")) === "v1", "read v1");
  const o = await s.req("openw", { path: "/course/hw1/notes.txt", create: true, trunc: true, excl: false });
  await s.req("write", { path: "/course/hw1/notes.txt", fid: o.fid, mode: "at", rev: o.rev, pos: 0 }, enc("python's"));
  s.fs.put("/course/hw1/notes.txt", "someone else's");
  await s.port.settle();
  ok(dec(s.fs.get("/course/hw1/notes.txt")) === "someone else's", "the other change stays: the compare-and-swap lost");
  ok(s.failed.length === 1 && s.failed[0][0] === "/course/hw1/notes.txt" && /changed in the project/.test(s.failed[0][1]), `the lost push is reported in words (${s.failed[0]?.[1]})`);
  ok((await s.readAll("/course/hw1/notes.txt")) === "someone else's", "Python's next read sees the project's file");
  // exclusive create against a file made meanwhile
  const c = session();
  c.fs.addFolder("/course/hw1");
  await c.writeAll("/course/hw1/new.txt", "mine");
  c.fs.put("/course/hw1/new.txt", "theirs");
  await c.port.settle();
  ok(dec(c.fs.get("/course/hw1/new.txt")) === "theirs" && c.failed.length === 1, "a create that lost to a file made meanwhile: theirs stays, reported");
}

// ---- only the notebook's folder; never a notebook or a hidden path
{
  const s = session();
  s.fs.put("/course/hw1/main.ipynb", "{}");
  s.fs.put("/course/other.txt", "x");
  const out = await s.writeAll("/course/other.txt", "y");
  ok(out.error === "EACCES" && /notebook's folder/.test(out.message), `a write outside the notebook's folder: EACCES (${out.message})`);
  ok((await s.writeAll("/course/hw1/main.ipynb", "{}")).error === "EACCES", "a notebook isn't written from Python");
  ok((await s.writeAll("/course/hw1/.secret", "x")).error === "EACCES", "a hidden path isn't written from Python");
  ok((await s.writeAll("/course/hw1/../other.txt", "y")).error === "EACCES", "'..' can't step out of the notebook's folder");
  ok(dec(s.fs.get("/course/other.txt")) === "x" && !s.fs.calls.create && !s.fs.calls.writeIfUnchanged, "nothing outside was changed");
}

// ---- remove, rename, mkdir, the session's end
{
  const s = session();
  s.fs.put("/course/hw1/a.txt", "a");
  await s.writeAll("/course/hw1/b.txt", "b");
  ok((await s.req("rename", { from: "/course/hw1/b.txt", to: "/course/hw1/c.txt" })) === true, "a rename");
  ok(dec(s.fs.get("/course/hw1/c.txt")) === "b" && !s.fs.get("/course/hw1/b.txt"), "a pending file is pushed before its rename");
  ok((await s.req("remove", { path: "/course/hw1/a.txt", folder: false, recursive: false })) === true && s.fs.trashed.includes("/course/hw1/a.txt"), "a removal is a move into Trash");
  // a folder isn't moved or removed: the notebooks and hidden files in it would go too, unchecked
  s.fs.put("/course/hw1/sub/inner.ipynb", "{}");
  s.fs.put("/course/hw1/sub/.git/config", "x");
  ok((await s.req("rename", { from: "/course/hw1/sub", to: "/course/hw1/sub2" })).error === "EACCES", "a folder's rename: EACCES (its notebooks and hidden files would move unchecked)");
  ok((await s.req("remove", { path: "/course/hw1/sub", folder: null, recursive: true })).error === "EACCES", "a folder's recursive removal: EACCES");
  ok((await s.req("remove", { path: "/course/hw1/sub", folder: true, recursive: false })).error !== undefined, "a folder's rmdir: refused");
  ok(s.fs.get("/course/hw1/sub/inner.ipynb") && s.fs.get("/course/hw1/sub/.git/config") && !s.fs.trashed.includes("/course/hw1/sub"), "…nothing in it moved or trashed");
  // (#13152) an rmdir of an empty folder that another writer replaces with a file after the folder was found empty:
  // ENOTDIR, the file kept, never trashed
  {
    const t = session();
    t.fs.addFolder("/course/hw1/empty");
    const list = t.fs.list.bind(t.fs);
    t.fs.list = async (d) => {
      const r = await list(d);
      if (/course\/hw1\/empty$/.test(d)) {
        t.fs.dirs.delete("/course/hw1/empty");
        t.fs.put("/course/hw1/empty", "a file made there since");
      }
      return r;
    };
    const r = await t.req("remove", { path: "/course/hw1/empty", folder: true, recursive: false });
    ok(r.error === "ENOTDIR" && dec(t.fs.get("/course/hw1/empty")) === "a file made there since" && !t.fs.trashed.includes("/course/hw1/empty"),
      `an rmdir whose empty folder became a file meanwhile: ENOTDIR, the file kept, not trashed (${r.error ?? JSON.stringify(r)}; trashed ${JSON.stringify(t.fs.trashed)})`);
  }
  // a notebook's suffix in any case
  ok((await s.writeAll("/course/hw1/X.IPYNB", "{}")).error === "EACCES", "X.IPYNB isn't written from Python (the suffix in any case)");
  ok((await s.writeAll("/course/hw1/ipynb.txt", "ok")).error === undefined, "…while a name merely containing ipynb is");
  ok((await s.req("mkdir", { path: "/course/hw1/new", recursive: false })).error === "EACCES", "a new folder: EACCES, PermissionError in Python (the service has no mkdir yet)");
  ok((await s.req("mkdir", { path: "/course/hw1", recursive: true })) === true, "makedirs of a folder that is there: fine");
  // with the service's mkdir (asked of the facade): parents first, one at a time; only in the notebook's folder
  const m = session();
  m.fs.withMkdir();
  m.fs.addFolder("/course/hw1");
  ok((await m.req("mkdir", { path: "/course/hw1/a/b", recursive: false })).error === "ENOENT", "mkdir without its parent: ENOENT");
  ok((await m.req("mkdir", { path: "/course/hw1/a/b", recursive: true })) === true && m.fs.calls.mkdir === 2, "makedirs: each missing folder made, parents first");
  ok(JSON.stringify(await m.req("list", { path: "/course/hw1/a" })) === JSON.stringify(["b"]), "the new folders are listed");
  ok((await m.writeAll("/course/hw1/a/b/out.txt", "deep")).rev !== undefined, "a file written into a new folder");
  await m.port.settle();
  ok(new TextDecoder().decode(m.fs.get("/course/hw1/a/b/out.txt")) === "deep", "and pushed into it");
  ok((await m.req("mkdir", { path: "/course/x", recursive: true })).error === "EACCES", "a folder outside the notebook's: EACCES");
  // the session's errors, as errnos with words
  const e = session();
  e.fs.read = async () => { throw { code: "PROJECT_NOT_RESIDENT", message: "x" }; };
  e.fs.put("/course/hw1/a.txt", "a");
  const r = await e.readAll("/course/hw1/a.txt");
  ok(r.error === "EIO" && /isn't running/.test(r.message), `a session error, thrown as a plain object: EIO with words (${r.message})`);
  e.fs.list = async () => { throw { code: "RATE_LIMITED", retryMs: 500 }; };
  ok((await e.req("list", { path: "/course" })).error === "EBUSY", "RATE_LIMITED: EBUSY");
  await s.writeAll("/course/hw1/last.txt", "last");
  await s.port.close();
  ok(dec(s.fs.get("/course/hw1/last.txt")) === "last", "the session's end pushes what is pending");
  ok((await s.req("stat", { path: "/course/hw1" })).error === "EBADF", "after the end: EBADF");
}

// Each change decided on the project as it is now, never on a cached listing or a pending write
{
  // (a file Python saw, replaced elsewhere by a folder with a notebook in it: os.remove refuses, the folder stays)
  const a = session();
  a.fs.put("/course/hw1/item", "x");
  ok((await a.req("stat", { path: "/course/hw1/item" })).kind === "file", "a file seen (listed, cached)");
  await a.fs.trash("course/hw1/item");
  a.fs.put("/course/hw1/item/main.ipynb", "{}");
  const ra = await a.req("remove", { path: "/course/hw1/item", folder: false, recursive: false });
  ok(ra.error === "EISDIR", `removing it once a folder replaced it elsewhere: refused as a folder, looked up now (EISDIR, as os.remove on a folder) (${ra.error})`);
  ok(a.fs.get("/course/hw1/item/main.ipynb") !== undefined, "…the folder and its notebook stay");
  // (a pending create whose name became a folder elsewhere: its push fails, nothing is trashed)
  const b = session({ listMs: 0 });
  b.fs.addFolder("/course/hw1");
  await b.writeAll("/course/hw1/item2", "mine");
  b.fs.put("/course/hw1/item2/.settings", "s");
  const r = await b.req("remove", { path: "/course/hw1/item2", folder: false, recursive: false });
  ok(r.error !== undefined && b.fs.get("/course/hw1/item2/.settings") !== undefined && !b.fs.trashed.includes("/course/hw1/item2"), `a pending file whose name is a folder now: not removed, the folder kept (${r.error})`);
  // (mkdir under a parent deleted elsewhere since it was listed: ENOENT, the parent not made again)
  const c = session();
  c.fs.withMkdir();
  c.fs.addFolder("/course/hw1/parent");
  ok((await c.req("stat", { path: "/course/hw1/parent" })).kind === "folder", "a folder seen (cached)");
  await c.fs.trash("course/hw1/parent");
  ok((await c.req("mkdir", { path: "/course/hw1/parent/child", recursive: false })).error === "ENOENT", "mkdir under it once deleted elsewhere: ENOENT");
  ok((await c.fs.list("course/hw1")).every((e) => e.name !== "parent"), "…and the parent isn't made again");
  c.fs.put("/course/hw1/plain.txt", "p");
  ok((await c.req("mkdir", { path: "/course/hw1/plain.txt/child", recursive: false })).error === "ENOTDIR", "mkdir under a file: ENOTDIR");
}
// A hidden folder as the project's root Python sees: nothing written under it
{
  const h = session({ root: "/.mnt" });
  h.fs.addFolder("/.mnt/course/hw1");
  const r = await h.writeAll("/course/hw1/a.txt", "a");
  ok(r.error === "EACCES", `a write under a hidden root: EACCES (${r.error})`);
}
// A handle on a file Python removed: never reaches the file made at its name since
{
  const s2 = session();
  s2.fs.put("/course/hw1/old.txt", "old");
  const o = await s2.req("open", { path: "/course/hw1/old.txt" });
  const ow = await s2.req("openw", { path: "/course/hw1/old.txt", create: false, trunc: false, excl: false });
  ok((await s2.req("remove", { path: "/course/hw1/old.txt", folder: false, recursive: false })) === true, "the file removed");
  await s2.writeAll("/course/hw1/old.txt", "new");
  const rd = await s2.req("read", { path: "/course/hw1/old.txt", fid: o.fid, pos: 0, max: 10 });
  ok(rd.error === "EBADF", `a read through the old handle: EBADF, not the new file's bytes (${rd.error ?? dec(rd)})`);
  const ap = await s2.req("write", { path: "/course/hw1/old.txt", fid: ow.fid, mode: "append" }, enc("+"));
  ok(ap.error === "EBADF", `an append through the old handle: EBADF (${ap.error})`);
  await s2.port.settle();
  ok(dec(s2.fs.get("/course/hw1/old.txt")) === "new", "…the new file is unchanged");
}
// A rename or a removal after Python's version failed to save: refused, the project's file where it was
{
  for (const op of ["rename", "remove"]) {
    const s3 = session();
    s3.fs.put("/course/hw1/f.txt", "orig");
    await s3.readAll("/course/hw1/f.txt");
    const o = await s3.req("openw", { path: "/course/hw1/f.txt", create: false, trunc: false, excl: false });
    await s3.req("write", { path: "/course/hw1/f.txt", fid: o.fid, mode: "at", rev: o.rev, pos: 0 }, enc("mine"));
    s3.fs.put("/course/hw1/f.txt", "theirs");
    const r = op === "rename" ? await s3.req("rename", { from: "/course/hw1/f.txt", to: "/course/hw1/g.txt" }) : await s3.req("remove", { path: "/course/hw1/f.txt", folder: false, recursive: false });
    ok(r.error === "ECONFLICT" && dec(s3.fs.get("/course/hw1/f.txt")) === "theirs" && s3.fs.get("/course/hw1/g.txt") === undefined && !s3.fs.trashed.includes("/course/hw1/f.txt"),
      `${op} after a failed save: ECONFLICT, the project's file kept in place (${r.error})`);
  }
}
// A change is decided on the project as it is now, not a cached listing: a file made at a name just found missing is
// removed, and a create there is refused as existing (a semantics review of #12231)
{
  const s = session();
  s.fs.put("/course/hw1/g.txt", "g");
  s.fs.put("/course/hw1/f.txt", "x");
  await s.fs.trash("course/hw1/f.txt");
  ok((await s.req("remove", { path: "/course/hw1/f.txt", folder: false, recursive: false })).error === "ENOENT", "(a removal of a file gone elsewhere: ENOENT, the folder listed now)");
  s.fs.put("/course/hw1/f.txt", "made since");
  const r = await s.req("remove", { path: "/course/hw1/f.txt", folder: false, recursive: false });
  ok(r === true && s.fs.trashed.filter((x) => x === "/course/hw1/f.txt").length === 2, `…a file made there since is removed, not an ENOENT from the cached listing (${JSON.stringify(r)})`);
  ok((await s.req("remove", { path: "/course/hw1/h.txt", folder: false, recursive: false })).error === "ENOENT", "(another missing name, the folder listed now)");
  s.fs.put("/course/hw1/h.txt", "theirs");
  const o = await s.req("openw", { path: "/course/hw1/h.txt", create: true, trunc: false, excl: true });
  ok(o.error === "EEXIST" && dec(s.fs.get("/course/hw1/h.txt")) === "theirs", `…an exclusive create of a name made there since: EEXIST at open (${o.error})`);
}
// Audit B2035: a save that failed and FINISHED before the removal or move began still stands in its way, until Python reads
// the file again or the file is gone; never a removal or move of the other writer's version, which Python never saw
{
  // (Python's write to f.txt refused for good: the project's version changed meanwhile, and the push has finished)
  const conflicted = async (extra, opts) => {
    const s = session(opts);
    s.fs.put("/course/hw1/f.txt", "orig");
    if (extra) extra(s);
    await s.readAll("/course/hw1/f.txt");
    const o = await s.req("openw", { path: "/course/hw1/f.txt", create: false, trunc: false, excl: false });
    await s.req("write", { path: "/course/hw1/f.txt", fid: o.fid, mode: "at", rev: o.rev, pos: 0 }, enc("mine"));
    s.fs.put("/course/hw1/f.txt", "theirs");
    await s.port.settle();
    return s;
  };
  const kept = (s) => dec(s.fs.get("/course/hw1/f.txt")) === "theirs" && !s.fs.trashed.includes("/course/hw1/f.txt");
  {
    const s = await conflicted();
    ok(s.failed.some(([p]) => p === "/course/hw1/f.txt"), "(the failed save is reported, and finished)");
    const r = await s.req("remove", { path: "/course/hw1/f.txt", folder: false, recursive: false });
    ok(r.error === "ECONFLICT" && kept(s) && /read it again in Python/.test(r.message ?? ""), `remove after a FINISHED failed save: ECONFLICT, theirs kept, and what to do said (${r.error}: ${r.message})`);
    ok((await s.req("remove", { path: "/course/hw1/f.txt", folder: false, recursive: false })).error === "ECONFLICT" && kept(s), "…and again: it stands, not forgotten after one refusal");
    ok((await s.req("stat", { path: "/course/hw1/f.txt" })).kind === "file" && (await s.req("remove", { path: "/course/hw1/f.txt", folder: false, recursive: false })).error === "ECONFLICT", "…a stat isn't a read: still refused");
    ok((await s.readAll("/course/hw1/f.txt")) === "theirs", "(Python reads the file again: the project's version)");
    ok((await s.req("remove", { path: "/course/hw1/f.txt", folder: false, recursive: false })) === true && s.fs.trashed.includes("/course/hw1/f.txt"), "…then the removal goes ahead, on the version Python has seen");
  }
  {
    const s = await conflicted();
    const r = await s.req("rename", { from: "/course/hw1/f.txt", to: "/course/hw1/g.txt" });
    ok(r.error === "ECONFLICT" && kept(s) && s.fs.get("/course/hw1/g.txt") === undefined, `rename FROM a file whose save failed and finished: ECONFLICT, nothing moved (${r.error})`);
  }
  {
    const s = await conflicted((s) => s.fs.put("/course/hw1/h.txt", "h"));
    const r = await s.req("rename", { from: "/course/hw1/h.txt", to: "/course/hw1/f.txt" });
    ok(r.error === "ECONFLICT" && kept(s) && dec(s.fs.get("/course/hw1/h.txt")) === "h", `rename ONTO it: ECONFLICT, theirs not replaced (${r.error})`);
  }
  {
    const s = await conflicted();
    await s.fs.trash("course/hw1/f.txt");
    const r = await s.req("remove", { path: "/course/hw1/f.txt", folder: false, recursive: false });
    ok(r.error === "ENOENT", `the file gone from the project since: nothing to lose, the removal is the plain ENOENT (${r.error})`);
    s.fs.put("/course/hw1/g.txt", "g");
    const r2 = await s.req("rename", { from: "/course/hw1/g.txt", to: "/course/hw1/f.txt" });
    ok(r2 === true && dec(s.fs.get("/course/hw1/f.txt")) === "g", `…and a move onto its name now is a plain move (the old failure is gone) (${JSON.stringify(r2)})`);
  }
  {
    // (the security review's round 1: a merge read under a write isn't Python reading the file. An r+ write of one byte after the
    // conflict, stopped during its merge read (EIO, nothing written), then rm: still ECONFLICT, theirs kept)
    let stop = false;
    const s = await conflicted(undefined, { cancelled: () => stop });
    const o = await s.req("openw", { path: "/course/hw1/f.txt", create: false, trunc: false, excl: false });
    const read = s.fs.read.bind(s.fs);
    s.fs.read = async (...args) => { const r = await read(...args); stop = true; return r; };
    const w = await s.req("write", { path: "/course/hw1/f.txt", fid: o.fid, mode: "at", rev: o.rev, pos: 0 }, enc("X"));
    s.fs.read = read;
    stop = false;
    const r = await s.req("remove", { path: "/course/hw1/f.txt", folder: false, recursive: false });
    ok(w.error === "EIO" && r.error === "ECONFLICT" && kept(s), `an r+ write stopped in its merge read after the conflict: EIO, and the merge read doesn't count as Python reading it: rm still ECONFLICT, theirs kept (${w.error}; ${r.error})`);
  }
  // (Codex round 1: only content given to Python counts as Python having read it)
  const rm = (s) => s.req("remove", { path: "/course/hw1/f.txt", folder: false, recursive: false });
  {
    const s = await conflicted();
    const o = await s.req("open", { path: "/course/hw1/f.txt" });
    const past = await s.req("read", { path: "/course/hw1/f.txt", fid: o.fid, pos: 99, max: 1 });
    const zero = await s.req("read", { path: "/course/hw1/f.txt", fid: o.fid, pos: 0, max: 0 });
    const r = await rm(s);
    ok(past.length === 0 && zero.length === 0 && r.error === "ECONFLICT" && kept(s), `a read past the end and a zero-byte read give Python nothing: rm still ECONFLICT, theirs kept (${r.error})`);
    const mv = await s.req("rename", { from: "/course/hw1/f.txt", to: "/course/hw1/g.txt" });
    ok(mv.error === "ECONFLICT" && kept(s), `…and rename too (${mv.error})`);
  }
  {
    let stop = false;
    const s = await conflicted(undefined, { cancelled: () => stop });
    const o = await s.req("open", { path: "/course/hw1/f.txt" });
    const read = s.fs.read.bind(s.fs);
    s.fs.read = async (...args) => { const r = await read(...args); stop = true; return r; };
    await s.req("read", { path: "/course/hw1/f.txt", fid: o.fid, pos: 0, max: 100 });
    s.fs.read = read;
    stop = false;
    ok((await rm(s)).error === "ECONFLICT" && kept(s), "a read stopped while it was fetched: not counted as read, rm still ECONFLICT");
  }
  {
    const s = await conflicted();
    const o = await s.req("open", { path: "/course/hw1/f.txt" });
    s.fs.read = async () => { throw { code: "IO", message: "fetch failed" }; };
    const rd = await s.req("read", { path: "/course/hw1/f.txt", fid: o.fid, pos: 0, max: 100 });
    ok(rd.error !== undefined && (await rm(s)).error === "ECONFLICT" && kept(s), `a read that fails: not counted, rm still ECONFLICT (${rd.error})`);
  }
  {
    // (the slot a stopped r+ merge read filled: Python's read from it is Python reading theirs, so rm goes ahead)
    let stop = false;
    const s = await conflicted(undefined, { cancelled: () => stop });
    const ow = await s.req("openw", { path: "/course/hw1/f.txt", create: false, trunc: false, excl: false });
    const read = s.fs.read.bind(s.fs);
    s.fs.read = async (...args) => { const r = await read(...args); stop = true; return r; };
    await s.req("write", { path: "/course/hw1/f.txt", fid: ow.fid, mode: "at", rev: ow.rev, pos: 0 }, enc("X"));
    s.fs.read = read;
    stop = false;
    const reads = s.fs.calls.read ?? 0;
    const got = await s.readAll("/course/hw1/f.txt");
    ok(got === "theirs" && (await rm(s)) === true && s.fs.trashed.includes("/course/hw1/f.txt"), `Python reads theirs (from the cache: ${(s.fs.calls.read ?? 0) - reads} fetches): rm then goes ahead`);
  }
  {
    // (gone, seen gone by a fresh listing, then made again elsewhere: the new file starts clean)
    const s = await conflicted();
    await s.fs.trash("course/hw1/f.txt");
    await s.port.invalidate?.();
    await s.req("list", { path: "/course/hw1" });
    ok((await rm(s)).error === "ENOENT", "(gone: ENOENT)");
    s.fs.put("/course/hw1/f.txt", "recreated");
    await s.port.invalidate?.();
    await s.req("list", { path: "/course/hw1" });
    const r = await rm(s);
    ok(r === true && s.fs.trashed.includes("/course/hw1/f.txt"), `recreated elsewhere after a fresh listing saw it gone: removed as any file, not ECONFLICT (${JSON.stringify(r)})`);
  }
  {
    // (the security review's round 2: a listing asked before the failure, answered after it, doesn't clear it: it may predate the file
    // that made the push fail. Python creates n.txt; a listing is taken, its answer held; another writer creates n.txt;
    // Python's push hits EEXIST; then the stale listing (no n.txt) arrives; rm must still be ECONFLICT, theirs kept)
    const s = session({ listMs: 0 });
    s.fs.addFolder("/course/hw1");
    await s.writeAll("/course/hw1/n.txt", "mine");
    let open, asked;
    const gate = new Promise((res) => (open = res));
    const taken = new Promise((res) => (asked = res));
    const list = s.fs.list.bind(s.fs);
    // (the folder's own listing: its answer taken now, before theirs exists, and held)
    s.fs.list = async (d) => { const r = await list(d); if (String(d).replace(/^\//, "") !== "course/hw1") return r; asked(r); await gate; return r; };
    const listed = s.port.list("/course/hw1");
    const snapshot = await taken;
    ok(!snapshot.some((x) => x.name === "n.txt"), "(the held listing has no n.txt)");
    s.fs.put("/course/hw1/n.txt", "theirs");
    await s.port.settle();
    open();
    await listed;
    s.fs.list = list;
    const r = await s.req("remove", { path: "/course/hw1/n.txt", folder: false, recursive: false });
    ok(s.failed.some(([p]) => p === "/course/hw1/n.txt") && r.error === "ECONFLICT" && dec(s.fs.get("/course/hw1/n.txt")) === "theirs" && !s.fs.trashed.includes("/course/hw1/n.txt"),
      `a listing asked before the failure, answered after: doesn't clear it; rm ECONFLICT, theirs kept (${r.error})`);
  }
  {
    // (an exclusive create that lost to a file made elsewhere meanwhile)
    const s = session();
    s.fs.addFolder("/course/hw1");
    const o = await s.req("openw", { path: "/course/hw1/new.txt", create: true, trunc: true, excl: true });
    await s.req("write", { path: "/course/hw1/new.txt", fid: o.fid, mode: "at", rev: o.rev, pos: 0 }, enc("mine"));
    s.fs.put("/course/hw1/new.txt", "theirs");
    await s.port.settle();
    const r = await s.req("remove", { path: "/course/hw1/new.txt", folder: false, recursive: false });
    ok(r.error === "ECONFLICT" && dec(s.fs.get("/course/hw1/new.txt")) === "theirs" && !s.fs.trashed.includes("/course/hw1/new.txt"), `remove after a FINISHED failed exclusive create: ECONFLICT, theirs kept (${r.error})`);
  }
}
// A new file under a folder that isn't there: refused at open, not lost at its push
{
  const s4 = session();
  s4.fs.addFolder("/course/hw1");
  ok((await s4.req("openw", { path: "/course/hw1/missing/a", create: true, trunc: true, excl: false })).error === "ENOENT", "a new file under a missing folder: ENOENT at open");
  s4.fs.put("/course/hw1/plain.txt", "p");
  ok((await s4.req("openw", { path: "/course/hw1/plain.txt/a", create: true, trunc: true, excl: false })).error === "ENOTDIR", "…under a file: ENOTDIR");
}
// A long name (the channel's ids are short whatever the path's length)
{
  const s5 = session();
  const long = "/course/hw1/data/" + "n".repeat(125);
  s5.fs.put(long, "readable");
  ok((await s5.readAll(long)) === "readable", "a file with a 125-character name, read");
  const o = await s5.req("open", { path: long });
  ok(o.fid.length <= 16, `…its id short, as the channel takes it (${o.fid.length} characters)`);
}
// The listings read again when asked (a cell's start)
{
  const s6 = session();
  s6.fs.put("/course/hw1/a.txt", "a");
  await s6.req("list", { path: "/course/hw1" });
  s6.fs.put("/course/hw1/new.txt", "n");
  const before = (await s6.req("list", { path: "/course/hw1" })).length;
  s6.port.invalidate();
  const after = (await s6.req("list", { path: "/course/hw1" })).length;
  ok(after === before + 1, `a file added elsewhere is listed once the listings are read again (${before} -> ${after})`);
}

// A folder put in the file's place just after the fresh look, before the removal reaches the service: the removal's
// version condition refuses it (the service checks it with the move); a file changed there, its rename likewise
{
  const r = session({ listMs: 0 });
  r.fs.put("/course/hw1/item", "x");
  const trash = r.fs.trash.bind(r.fs), rename = r.fs.rename.bind(r.fs);
  r.fs.trash = async (p, opts) => { r.fs.files.delete("/course/hw1/item"); r.fs.put("/course/hw1/item/main.ipynb", "{}"); return trash(p, opts); };
  const x = await r.req("remove", { path: "/course/hw1/item", folder: false, recursive: false });
  ok(x.error === "EACCES" && r.fs.get("/course/hw1/item/main.ipynb") !== undefined && !r.fs.trashed.includes("/course/hw1/item"),
    `a folder put in the file's place after the look: EACCES, the folder and its notebook kept (${x.error})`);
  r.fs.put("/course/hw1/f.txt", "one");
  r.fs.rename = async (a, b, opts) => { r.fs.put("/course/hw1/f.txt", "two"); return rename(a, b, opts); };
  const y = await r.req("rename", { from: "/course/hw1/f.txt", to: "/course/hw1/g.txt" });
  ok(y.error === "ECONFLICT" && dec(r.fs.get("/course/hw1/f.txt")) === "two" && r.fs.get("/course/hw1/g.txt") === undefined, `a file changed after the look: its rename ECONFLICT, nothing moved (${y.error})`);
}
// A listing asked before the listings are read again (a cell's start) isn't kept when it is answered after
{
  const l = session();
  l.fs.addFolder("/course/hw1");
  const list = l.fs.list.bind(l.fs);
  let release;
  const held = new Promise((res) => (release = res));
  // (the folder's own listing held after its snapshot, as a slow reply)
  l.fs.list = async (d) => { const out = await list(d); if (d === "course/hw1") await held; return out; };
  const first = l.req("list", { path: "/course/hw1" });
  await drain();
  l.port.invalidate();
  l.fs.put("/course/hw1/late2.txt", "l");
  release();
  await first;
  l.fs.list = list;
  const names = await l.req("list", { path: "/course/hw1" });
  ok(names.includes("late2.txt"), `a listing answered after the listings were read again isn't kept: the next sees late2.txt (${names})`);
}
// A removal while the file's own save is in flight, which then fails: refused, the project's file kept
{
  const ck = fakeClock();
  const b = session(clocked(ck, { pushMs: 5 }));
  b.fs.put("/course/hw1/item.txt", "orig");
  await b.readAll("/course/hw1/item.txt");
  const o = await b.req("openw", { path: "/course/hw1/item.txt", create: false, trunc: false, excl: false });
  const wiu = b.fs.writeIfUnchanged.bind(b.fs);
  let release;
  const held = new Promise((res) => (release = res));
  let started = false;
  b.fs.writeIfUnchanged = async (...a) => { started = true; await held; return wiu(...a); };
  await b.req("write", { path: "/course/hw1/item.txt", fid: o.fid, mode: "at", rev: o.rev, pos: 0 }, enc("mine"));
  await ck.advance(5);
  b.fs.put("/course/hw1/item.txt", "theirs");
  const rm = b.req("remove", { path: "/course/hw1/item.txt", folder: false, recursive: false });
  await drain();
  release();
  const x = await rm;
  ok(started && x.error === "ECONFLICT" && dec(b.fs.get("/course/hw1/item.txt")) === "theirs" && !b.fs.trashed.includes("/course/hw1/item.txt"),
    `a removal while the file's save was in flight and failed: ECONFLICT, theirs kept (${x.error})`);
}

// An operation given up (a Stop) while it waited on a lookup changes nothing: asked just before each change
{
  let stop = false;
  const c = session({ cancelled: () => stop });
  c.fs.put("/course/hw1/item.txt", "keep this");
  const read = c.fs.read.bind(c.fs);
  c.fs.read = async (p) => { stop = true; return read(p); };
  const r = await c.req("openw", { path: "/course/hw1/item.txt", create: true, trunc: true, excl: false });
  await c.port.settle();
  ok(r.error !== undefined && dec(c.fs.get("/course/hw1/item.txt")) === "keep this" && c.port.pendingCount() === 0, `a truncating open given up during its lookup: refused, the file keeps its content (${r.error})`);
}

// Python's "/" a folder of the project that is gone, or a file now: a new file directly in it refused at open
{
  for (const [how, setup, want] of [["deleted", (fs) => {}, "ENOENT"], ["a file", (fs) => fs.put("/mnt", "x"), "ENOTDIR"]]) {
    const m = session({ root: "/mnt", writable: "/" });
    setup(m.fs);
    const r = await m.req("openw", { path: "/new.txt", create: true, trunc: true, excl: false });
    ok(r.error === want, `the root folder ${how}: a new file in it is ${want} at open (${r.error})`);
  }
  // (#5597: the root folder's parent, outside what Python sees, holding more entries than a listing is allowed: a new
  // file in the root is still made, the root gone or a file is ENOENT or ENOTDIR, never E2BIG)
  const mounted = (setup, opts = { listMs: 0 }) => {
    const m = session({ root: "/outer/mount", writable: "/", bounds: { entries: 2 }, ...opts });
    for (const n of ["a", "b", "c"]) m.fs.put(`/outer/${n}.txt`, n);
    setup(m.fs);
    const listed = [];
    const list = m.fs.list.bind(m.fs);
    m.fs.list = async (d) => (listed.push(d), list(d));
    return { ...m, listed };
  };
  for (const fill of [false, true]) {
    const m = mounted((fs) => (fs.addFolder("/outer/mount"), fill && fs.put("/outer/mount/x.txt", "x")));
    const ls = await m.req("list", { path: "/" });
    const r = await m.req("openw", { path: "/new.txt", create: true, trunc: true, excl: false });
    const w = r.error ? r : await m.req("write", { path: "/new.txt", fid: r.fid, mode: "append" }, enc("hi"));
    await m.port.settle();
    ok(!r.error && !w.error && dec(m.fs.get("/outer/mount/new.txt") ?? new Uint8Array()) === "hi", `#5597 the root's parent past the listing bound, the root ${fill ? "not " : ""}empty (${JSON.stringify(ls)}): a new file in it is made (${r.error ?? w.error ?? "ok"})`);
  }
  for (const [how, setup, want] of [["deleted", (fs) => {}, "ENOENT"], ["a file", (fs) => fs.put("/outer/mount", "x"), "ENOTDIR"]]) {
    const m = mounted(setup);
    const r = await m.req("openw", { path: "/new.txt", create: true, trunc: true, excl: false });
    ok(r.error === want, `#5597 the root's parent past the listing bound, the root folder ${how}: ${want} at open (${r.error})`);
    // (…and the root listed by Python just before, still cached: gone or a file since is seen at the open, not at the
    // push, nothing pending)
    const c = mounted((fs) => fs.addFolder("/outer/mount"), { listMs: 60_000 });
    await c.req("list", { path: "/" });
    c.fs.dirs.delete("/outer/mount");
    setup(c.fs);
    const rc = await c.req("openw", { path: "/new.txt", create: true, trunc: true, excl: false });
    ok(rc.error === want && c.port.pendingCount() === 0, `#5597 the root listed (cached), then ${how === "deleted" ? "deleted" : "replaced by a file"}: ${want} at open, nothing pending (${rc.error ?? "opened"})`);
  }
  // (what a new file in the root costs, as before #5597: the root listed only by the open's own lookups, once even just
  // after Python listed it, since an open-for-write's pre-check looks the file up fresh (#12235); its parent once, fresh)
  for (const listMs of [60_000, 0]) {
    const m = mounted((fs) => {
      fs.addFolder("/outer/mount");
      fs.put("/outer/mount/f.txt", "x");
    }, { listMs });
    await m.req("list", { path: "/" });
    const lists = [];
    for (let i = 0; i < 3; i++) {
      const before = m.listed.length;
      const r = await m.req("openw", { path: `/new${i}.txt`, create: true, trunc: true, excl: false });
      const l = m.listed.slice(before);
      lists.push(r.error ?? `${l.filter((d) => d === "outer/mount").length}+${l.filter((d) => d === "outer").length}`);
    }
    const want = listMs ? '["1+1","1+1","1+1"]' : '["2+1","2+1","2+1"]';
    ok(JSON.stringify(lists) === want, `#5597 a new file in the root, listings cached ${listMs} ms: root+parent listed per open ${JSON.stringify(lists)} (want ${want})`);
  }
}
// A file removed and made again elsewhere, once seen gone: a handle from before reaches neither
{
  const e = session({ listMs: 0 });
  e.fs.put("/course/hw1/f.txt", "old");
  const o = await e.req("open", { path: "/course/hw1/f.txt" });
  e.fs.files.delete("/course/hw1/f.txt");
  ok((await e.req("stat", { path: "/course/hw1/f.txt" })).error === "ENOENT", "removed elsewhere: ENOENT");
  e.fs.put("/course/hw1/f.txt", "new");
  const rd = await e.req("read", { path: "/course/hw1/f.txt", fid: o.fid, pos: 0, max: 10 });
  ok(rd.error === "EBADF", `…made again: the old handle's read is EBADF, not the new file's (${rd.error ?? dec(rd)})`);
  // (a handle whose exclusive create lost to another client's: reaches not the winner's file)
  const c = session();
  c.fs.addFolder("/course/hw1");
  const w = await c.req("openw", { path: "/course/hw1/race.txt", create: true, trunc: true, excl: true });
  c.fs.put("/course/hw1/race.txt", "winner");
  await c.port.settle();
  const ap = await c.req("write", { path: "/course/hw1/race.txt", fid: w.fid, mode: "append" }, enc("+"));
  await c.port.settle();
  ok(ap.error === "EBADF" && dec(c.fs.get("/course/hw1/race.txt")) === "winner", `a lost exclusive create's handle: EBADF, the winner's file unchanged (${ap.error})`);
}

// A rename onto a file whose save is in flight and then fails: EIO, nothing moved
{
  const ck = fakeClock();
  const r = session(clocked(ck, { pushMs: 5 }));
  r.fs.addFolder("/course/hw1");
  r.fs.put("/course/hw1/a.txt", "a");
  let reject, started = false;
  r.fs.create = (p) => { started = true; return new Promise((_, rej) => (reject = rej)); };
  await r.writeAll("/course/hw1/b.txt", "draft");
  await ck.advance(5);
  const mv = r.req("rename", { from: "/course/hw1/a.txt", to: "/course/hw1/b.txt" });
  await drain();
  reject({ code: "DISK_FULL" });
  const x = await mv;
  ok(started && x.error === "EIO" && dec(r.fs.get("/course/hw1/a.txt")) === "a" && r.fs.get("/course/hw1/b.txt") === undefined,
    `a rename onto a file whose save in flight then failed: EIO, a.txt kept (${x.error})`);
}
// Another file's upload held: a removal and a rename don't wait on it
{
  const ck = fakeClock();
  const u = session(clocked(ck, { pushMs: 5 }));
  u.fs.addFolder("/course/hw1");
  u.fs.put("/course/hw1/x.txt", "x");
  u.fs.put("/course/hw1/y.txt", "y");
  let started = false;
  u.fs.create = () => { started = true; return new Promise(() => {}); };
  await u.writeAll("/course/hw1/slow.txt", "s");
  await ck.advance(5);
  // (waiting on the held upload would end only at waitMs, as EBUSY, or never: either fails the check)
  const rm = await ck.run(u.req("remove", { path: "/course/hw1/x.txt", folder: false, recursive: false }));
  const mv = await ck.run(u.req("rename", { from: "/course/hw1/y.txt", to: "/course/hw1/z.txt" }));
  ok(started && rm === true && mv === true, `another file's upload held: a removal and a rename go on (${rm}, ${mv})`);
}
// A folder deleted elsewhere and a file made again in it: a handle from before reaches neither
{
  const d = session({ listMs: 0 });
  d.fs.put("/course/hw1/d/a", "old");
  const o = await d.req("open", { path: "/course/hw1/d/a" });
  d.fs.files.delete("/course/hw1/d/a");
  d.fs.dirs.delete("/course/hw1/d");
  ok((await d.req("stat", { path: "/course/hw1/d/a" })).error === "ENOENT", "its folder deleted elsewhere: ENOENT");
  d.fs.put("/course/hw1/d/a", "new");
  const rd = await d.req("read", { path: "/course/hw1/d/a", fid: o.fid, pos: 0, max: 10 });
  ok(rd.error === "EBADF", `…made again in a new folder: the old handle's read is EBADF (${rd.error ?? dec(rd)})`);
}

// The service asking for a pause (RATE_LIMITED): the push is tried again after it, nothing lost
{
  const ck = fakeClock();
  const q = session(clocked(ck, { pushMs: 5 }));
  q.fs.addFolder("/course/hw1");
  const create = q.fs.create.bind(q.fs);
  let inFlight = 0, limited = 0;
  q.fs.create = async (p, b) => {
    if (inFlight >= 1) { limited++; throw { code: "RATE_LIMITED", retryMs: 50 }; }
    inFlight++;
    try { await ck.sleep(30); return await create(p, b); } finally { inFlight--; }
  };
  for (let i = 0; i < 5; i++) await q.writeAll(`/course/hw1/f${i}.txt`, `payload-${i}`);
  await ck.advance(20);
  const failed = await ck.run(q.port.settle());
  const saved = [0, 1, 2, 3, 4].filter((i) => q.fs.get(`/course/hw1/f${i}.txt`) && dec(q.fs.get(`/course/hw1/f${i}.txt`)) === `payload-${i}`).length;
  ok(limited > 0 && saved === 5 && !q.failed.length && q.port.pendingCount() === 0, `five uploads into a service that takes one at a time (RATE_LIMITED otherwise): all five saved (${saved} saved, ${limited} limited, ${q.failed.length} failed)`);
}

// A folder seen gone itself (not its file): a handle on a file in it reaches no file made there again
{
  const g = session({ listMs: 0 });
  g.fs.put("/course/hw1/d/a.txt", "old");
  const o = await g.req("open", { path: "/course/hw1/d/a.txt" });
  g.fs.files.delete("/course/hw1/d/a.txt");
  g.fs.dirs.delete("/course/hw1/d");
  ok((await g.req("stat", { path: "/course/hw1/d" })).error === "ENOENT", "the folder deleted elsewhere: its stat is ENOENT");
  g.fs.put("/course/hw1/d/a.txt", "new");
  const rd = await g.req("read", { path: "/course/hw1/d/a.txt", fid: o.fid, pos: 0, max: 10 });
  ok(rd.error === "EBADF", `…a file made again in it: the old handle's read is EBADF (${rd.error ?? dec(rd)})`);
}

// Slow uploads holding the service's slots: the others wait their turn (at most two at once here) and retry a pause
// for as long as it lasts, not a number of tries
{
  const ck = fakeClock();
  const q = session(clocked(ck, { pushMs: 5 }));
  q.fs.addFolder("/course/hw1");
  const create = q.fs.create.bind(q.fs);
  let inFlight = 0, most = 0;
  q.fs.create = async (p, b) => {
    if (inFlight >= 4) throw { code: "RATE_LIMITED", retryMs: 50 };
    inFlight++;
    most = Math.max(most, inFlight);
    try { await ck.sleep(300); return await create(p, b); } finally { inFlight--; }
  };
  for (let i = 0; i < 5; i++) await q.writeAll(`/course/hw1/s${i}.txt`, `payload-${i}`);
  await ck.run(q.port.settle());
  const saved = [0, 1, 2, 3, 4].filter((i) => q.fs.get(`/course/hw1/s${i}.txt`) && dec(q.fs.get(`/course/hw1/s${i}.txt`)) === `payload-${i}`).length;
  ok(saved === 5 && most <= 2 && !q.failed.length, `five slow uploads: at most two at once (${most}), all five saved (${saved})`);
  // (a pause longer than 20 retries' worth: still saved once it ends)
  const ck2 = fakeClock();
  const r = session(clocked(ck2, { pushMs: 5 }));
  r.fs.addFolder("/course/hw1");
  const until = ck2.now() + 1500, create2 = r.fs.create.bind(r.fs);
  r.fs.create = async (p, b) => { if (ck2.now() < until) throw { code: "RATE_LIMITED", retryMs: 50 }; return create2(p, b); };
  await r.writeAll("/course/hw1/late.txt", "kept");
  await ck2.run(r.port.settle());
  ok(r.fs.get("/course/hw1/late.txt") && dec(r.fs.get("/course/hw1/late.txt")) === "kept" && !r.failed.length, "a pause of 1.5 s (about 30 retries): the write is saved once it ends");
}

// A pause is as long as the service says: the push is tried again retryMs after each refusal, not sooner or later
{
  const ck = fakeClock();
  const r = session(clocked(ck, { pushMs: 5 }));
  r.fs.addFolder("/course/hw1");
  const at = [], create = r.fs.create.bind(r.fs);
  r.fs.create = async (p, b) => { at.push(ck.now()); if (at.length < 3) throw { code: "RATE_LIMITED", retryMs: 120 }; return create(p, b); };
  await r.writeAll("/course/hw1/p.txt", "x");
  await ck.run(r.port.settle());
  ok(at.length === 3 && at[1] - at[0] === 120 && at[2] - at[1] === 120 && dec(r.fs.get("/course/hw1/p.txt") ?? new Uint8Array()) === "x",
    `a pause of 120 ms asked twice: tried again 120 ms after each (${at.map((x) => x - at[0])}), then saved`);
}

// Two other files' uploads held: a file's own removal and rename don't wait on them (its push goes first)
{
  const ck = fakeClock();
  const h = session(clocked(ck, { pushMs: 5 }));
  h.fs.addFolder("/course/hw1");
  const create = h.fs.create.bind(h.fs);
  let held = 0;
  h.fs.create = (p, b) => (/\/u\d\.txt$/.test(p) ? (held++, new Promise(() => {})) : create(p, b));
  await h.writeAll("/course/hw1/u1.txt", "1");
  await h.writeAll("/course/hw1/u2.txt", "2");
  await ck.advance(5);
  await h.writeAll("/course/hw1/a.txt", "payload");
  await h.writeAll("/course/hw1/b.txt", "payload");
  await ck.advance(20);
  const rm = await ck.run(h.req("remove", { path: "/course/hw1/a.txt", folder: false, recursive: false }));
  const mv = await ck.run(h.req("rename", { from: "/course/hw1/b.txt", to: "/course/hw1/c.txt" }));
  ok(held === 2 && rm === true && mv === true && dec(h.fs.get("/course/hw1/c.txt")) === "payload", `two other uploads held: a removal and a rename of a file just written go on (${rm}, ${mv})`);
}
// A file edited again while its idle push waits for a slot: nothing is uploaded until pushMs after the latest edit, and
// then that edit only, once (not the replaced content as soon as a slot frees)
{
  const ck = fakeClock();
  const q = session(clocked(ck, { pushMs: 100 }));
  q.fs.addFolder("/course/hw1");
  const create = q.fs.create.bind(q.fs), cas = q.fs.writeIfUnchanged.bind(q.fs);
  const releases = [], log = [];
  let edited = 0;
  q.fs.create = (p, b) => {
    if (/\/u\d\.txt$/.test(p)) return new Promise((res) => releases.push(() => res(create(p, b))));
    log.push([ck.now() - edited, "create", dec(b)]);
    return create(p, b);
  };
  q.fs.writeIfUnchanged = (p, b, base) => { log.push([ck.now() - edited, "writeIfUnchanged", dec(b)]); return cas(p, b, base); };
  await q.writeAll("/course/hw1/u1.txt", "1");
  await q.writeAll("/course/hw1/u2.txt", "2");
  await ck.advance(100);
  ok(releases.length === 2, `(two uploads holding the slots: ${releases.length})`);
  await q.writeAll("/course/hw1/c.txt", "v1");
  await ck.advance(150);
  await q.writeAll("/course/hw1/c.txt", "v2");
  edited = ck.now();
  releases.shift()();
  await ck.advance(50);
  ok(releases.length === 1 && !log.length, `the idle push of a file edited again while it waited for a slot: nothing uploaded 50 ms after the edit, a slot free (${JSON.stringify(log)})`);
  await ck.advance(150);
  ok(log.length === 1 && log[0][1] === "create" && log[0][2] === "v2" && log[0][0] === 100 && dec(q.fs.get("/course/hw1/c.txt")) === "v2" && q.port.pendingCount() === 1,
    `…then one upload, of the latest edit, ${log[0]?.[0]} ms after it (${JSON.stringify(log)})`);
  releases.shift()();
  ok((await ck.run(q.port.settle())) === null && q.port.pendingCount() === 0 && log.length === 1 && !q.failed.length, "…and a settle after it: nothing pending, nothing uploaded again");
  // (the same for an edit while its push is paused (RATE_LIMITED): its retry doesn't send the edit made meanwhile)
  const ck2 = fakeClock();
  const r = session(clocked(ck2, { pushMs: 100 }));
  r.fs.addFolder("/course/hw1");
  const create2 = r.fs.create.bind(r.fs), sent = [];
  let paused = 1, edited2 = 0;
  r.fs.create = (p, b) => {
    if (paused-- > 0) return Promise.reject({ code: "RATE_LIMITED", retryMs: 60 });
    sent.push([ck2.now() - edited2, dec(b)]);
    return create2(p, b);
  };
  await r.writeAll("/course/hw1/d.txt", "v1");
  await ck2.advance(120);
  await r.writeAll("/course/hw1/d.txt", "v2");
  edited2 = ck2.now();
  await ck2.advance(300);
  ok(sent.length === 1 && sent[0][1] === "v2" && sent[0][0] === 100 && dec(r.fs.get("/course/hw1/d.txt")) === "v2" && r.port.pendingCount() === 0,
    `an edit while the file's push was paused: one upload, of the edit, ${sent[0]?.[0]} ms after it (not at the paused push's retry) (${JSON.stringify(sent)})`);
}
// A file's upload held while it is edited again and again, each edit's idle push queued behind it: the replaced edits'
// bytes aren't kept alive by those queued pushes (only the held upload's and the latest edit's)
{
  const ck = fakeClock();
  const q = session(clocked(ck, { pushMs: 20 }));
  q.fs.addFolder("/course/hw1");
  const create = q.fs.create.bind(q.fs);
  let release, held = 0;
  q.fs.create = (p, b) => (held++ ? create(p, b) : new Promise((res) => (release = () => res(create(p, b)))));
  const commit = q.port.commit.bind(q.port), refs = [];
  q.port.commit = (p, b, base) => { if (b.length >= 1 << 20) refs.push(new WeakRef(b)); return commit(p, b, base); };
  const big = (i) => String(i % 10).repeat(1 << 20);
  // (the edits made in a function of their own, so no frame of theirs is left when the bytes are counted)
  await (async () => {
    for (let i = 0; i < 8; i++) {
      await q.writeAll("/course/hw1/big.txt", big(i), 1 << 20);
      await ck.advance(40);
    }
  })();
  await drain();
  // (counted after a full collection, from a fresh task, with the stack below it overwritten first: the collector scans
  // the native stack conservatively, so a stale slot or register from the loop above can keep one replaced buffer alive
  // for a round, more often on a loaded runner (#13505). That noise is gone in a later round; bytes really kept by a
  // queued push stay live in every round (7 or 8 of 8 here), so the bound below isn't loosened)
  const scrub = (n) => { const a = new Array(64).fill(n); return n > 0 ? scrub(n - 1) + a.length : 0; };
  let live = refs.length, rounds = 0;
  while (live > 2 && rounds < 5) {
    rounds++;
    await new Promise((r) => setTimeout(r, 0));
    scrub(200);
    Bun.gc(true);
    live = refs.filter((r) => r.deref() !== undefined).length;
  }
  ok(held === 1 && refs.length >= 8 && live <= 2, `eight edits of a 1 MiB file while its first upload is held: ${live} of ${refs.length} edits' bytes still live (at most the held upload's and the latest; ${rounds} collection round(s))`);
  release();
  ok((await ck.run(q.port.settle())) === null && q.fs.get("/course/hw1/big.txt") && dec(q.fs.get("/course/hw1/big.txt")) === big(7) && q.port.pendingCount() === 0, "…released: the latest edit saved");
}
// A pause longer than the wait: the write stays pending (readable) and is saved once the pause ends; a removal meanwhile
// is refused (EBUSY), nothing lost
{
  const waits = [], counts = [];
  const ck = fakeClock();
  const t = session(clocked(ck, { pushMs: 5, waitMs: 200, waiting: (ps) => waits.push(ps), pending: (n) => counts.push(n) }));
  t.fs.addFolder("/course/hw1");
  const until = ck.now() + 700, create = t.fs.create.bind(t.fs);
  t.fs.create = async (p, b) => { if (ck.now() < until) throw { code: "RATE_LIMITED", retryMs: 50 }; return create(p, b); };
  await t.writeAll("/course/hw1/result.txt", "saved");
  const t0 = ck.now();
  await ck.run(t.port.settle());
  const waited = ck.now() - t0;
  ok(waited === 200 && t.port.pendingCount() === 1 && (await t.readAll("/course/hw1/result.txt")) === "saved", `a pause longer than the wait: settle returns (${waited} ms), the write still pending and readable`);
  ok(waits.length === 2 && waits.every((ps) => JSON.stringify(ps) === JSON.stringify(["/course/hw1/result.txt"])) && counts.at(-1) === 1, `…and said, at its first pause and when the wait ended (${JSON.stringify(waits)}), the pending count ${counts.at(-1)}`);
  const rm = await ck.run(t.req("remove", { path: "/course/hw1/result.txt", folder: false, recursive: false }));
  ok(rm.error === "EBUSY" && t.port.pendingCount() === 1, `…a removal meanwhile: EBUSY, the write kept (${rm.error})`);
  await ck.advance(900);
  ok(t.fs.get("/course/hw1/result.txt") && dec(t.fs.get("/course/hw1/result.txt")) === "saved" && !t.failed.length && t.port.pendingCount() === 0 && counts.at(-1) === 0, "…saved once the pause ends, nothing reported lost, the pending count back to 0");
}

// The session's end while an upload is held: a write asked after it began is refused (EBADF), not accepted and left to
// upload after the end; a write that was looking its file up as it began is refused too; every write accepted before is
// saved by the time it returns
{
  const c = session({ pushMs: 50 });
  c.fs.addFolder("/course/hw1");
  const create = c.fs.create.bind(c.fs);
  let release, held = 0;
  const gate = new Promise((r) => (release = r));
  c.fs.create = async (p, b) => { if (p.endsWith("/a.txt")) { held++; await gate; } return create(p, b); };
  ok((await c.writeAll("/course/hw1/a.txt", "A")).rev !== undefined, "the session's end: a write before it");
  for (let i = 0; i < 100 && !held; i++) await new Promise((res) => setTimeout(res, 5));
  // (a new file's write looking up its folder as the end begins)
  const list = c.fs.list.bind(c.fs);
  let releaseList;
  const listGate = new Promise((r) => (releaseList = r));
  c.fs.list = async (d) => { await listGate; return list(d); };
  const looking = c.writeAll("/course/hw1/c.txt", "C");
  await new Promise((res) => setTimeout(res, 10));
  const closed = c.port.close();
  await new Promise((res) => setTimeout(res, 10));
  c.fs.list = list;
  // (in turn after it: the operations are answered one at a time)
  const asked = c.writeAll("/course/hw1/b.txt", "B");
  releaseList();
  const lookedUp = await looking;
  const during = await asked;
  release();
  await closed;
  ok(held === 1 && during.error === "EBADF", `…a write asked while it waits on a held upload: EBADF (${JSON.stringify(during)})`);
  ok(lookedUp.error === "EBADF", `…a write looking its file up as it began: EBADF (${JSON.stringify(lookedUp)})`);
  ok(c.port.pendingCount() === 0 && dec(c.fs.get("/course/hw1/a.txt")) === "A" && !c.fs.get("/course/hw1/b.txt") && !c.fs.get("/course/hw1/c.txt"),
    `…once it returns nothing is pending (${c.port.pendingCount()}), the earlier write saved, the refused ones not`);
  await new Promise((res) => setTimeout(res, 150));
  ok(c.port.pendingCount() === 0 && !c.fs.get("/course/hw1/b.txt") && !c.fs.get("/course/hw1/c.txt"), "…and nothing uploads after it");
}

// (a removal waiting for its file's upload as the end begins: refused, the file not moved to the Trash after the end)
{
  const c = session({ pushMs: 60_000 });
  c.fs.addFolder("/course/hw1");
  const create = c.fs.create.bind(c.fs);
  let release, held = 0;
  const gate = new Promise((r) => (release = r));
  c.fs.create = async (p, b) => { held++; await gate; return create(p, b); };
  await c.writeAll("/course/hw1/a.txt", "A");
  const rm = c.req("remove", { path: "/course/hw1/a.txt", folder: false, recursive: false });
  for (let i = 0; i < 100 && !held; i++) await new Promise((res) => setTimeout(res, 5));
  const closed = c.port.close();
  release();
  await closed;
  const r = await rm;
  await new Promise((res) => setTimeout(res, 20));
  ok(r.error === "EBADF" && !c.fs.calls.trash && dec(c.fs.get("/course/hw1/a.txt")) === "A", `…a removal waiting on its upload as it began: EBADF, the file saved and kept (${JSON.stringify(r)}, ${c.fs.calls.trash ?? 0} trash calls)`);
}

// (a new file's open inside its commit, looking up its folder, as the end begins: refused, nothing pending after it)
{
  const c = session({ pushMs: 50 });
  c.fs.addFolder("/course/hw1");
  const create = c.fs.create.bind(c.fs);
  let release, held = 0;
  const gate = new Promise((r) => (release = r));
  c.fs.create = async (p, b) => { if (p.endsWith("/a.txt")) { held++; await gate; } return create(p, b); };
  await c.writeAll("/course/hw1/a.txt", "A");
  for (let i = 0; i < 100 && !held; i++) await new Promise((res) => setTimeout(res, 5));
  // (the handler's own lookup lists the file's folder; the commit's lists the folder's parent, fresh: that one is held)
  const list = c.fs.list.bind(c.fs);
  let releaseList, looked = 0;
  const listGate = new Promise((r) => (releaseList = r));
  c.fs.list = async (d) => { if (/^\/?course\/?$/.test(d)) { looked++; await listGate; } return list(d); };
  const opening = c.req("openw", { path: "/course/hw1/c.txt", create: true, trunc: true, excl: false });
  for (let i = 0; i < 100 && !looked; i++) await new Promise((res) => setTimeout(res, 5));
  const closed = c.port.close();
  await new Promise((res) => setTimeout(res, 10));
  releaseList();
  const o = await opening;
  release();
  await closed;
  ok(looked === 1 && o.error === "EBADF" && c.port.pendingCount() === 0 && !c.fs.get("/course/hw1/c.txt"),
    `…a new file's open whose commit was looking up its folder as it began: EBADF, nothing pending after it (${JSON.stringify(o)}, ${c.port.pendingCount()} pending)`);
}

// (a rename waiting for its file's upload as the end begins: refused, the file not moved after the end)
{
  const c = session({ pushMs: 60_000 });
  c.fs.addFolder("/course/hw1");
  const create = c.fs.create.bind(c.fs);
  let release, held = 0;
  const gate = new Promise((r) => (release = r));
  c.fs.create = async (p, b) => { held++; await gate; return create(p, b); };
  await c.writeAll("/course/hw1/a.txt", "A");
  const mv = c.req("rename", { from: "/course/hw1/a.txt", to: "/course/hw1/b.txt" });
  for (let i = 0; i < 100 && !held; i++) await new Promise((res) => setTimeout(res, 5));
  const closed = c.port.close();
  release();
  await closed;
  const r = await mv;
  await new Promise((res) => setTimeout(res, 20));
  ok(r.error === "EBADF" && !c.fs.calls.rename && dec(c.fs.get("/course/hw1/a.txt")) === "A" && !c.fs.get("/course/hw1/b.txt"),
    `…a rename waiting on its upload as it began: EBADF, the file saved and not moved (${JSON.stringify(r)}, ${c.fs.calls.rename ?? 0} rename calls)`);
}

// A Stop: a request that came before it changes nothing in the project (the worker gave it up with KeyboardInterrupt)
{
  const fs = fakeFs();
  fs.put("/course/hw1/item", "x");
  let release;
  const held = new Promise((r) => (release = r));
  const list = fs.list.bind(fs);
  fs.list = async (d) => { await held; return list(d); };
  const answers = [];
  const w = { postMessage: (m) => answers.push(m) };
  const a = attachProjectFiles(w, { files: fs, gen: 1, folder: "/course/hw1" });
  a.take({ fileReq: { op: "remove", args: { path: "/course/hw1/item", folder: false, recursive: false } }, body: null, fileId: 1 });
  a.stop();
  release();
  for (let i = 0; i < 50 && !answers.some((m) => m.fileAns === 1); i++) await drain();
  ok(answers.some((m) => m.fileAns === 1) && !fs.calls.trash && fs.get("/course/hw1/item") !== undefined, `a removal stopped while it looked the file up: no Trash call, the file kept (${fs.calls.trash ?? 0} calls)`);
  // (a request after the Stop goes on as usual)
  a.take({ fileReq: { op: "remove", args: { path: "/course/hw1/item", folder: false, recursive: false } }, body: null, fileId: 2 });
  for (let i = 0; i < 50 && !answers.some((m) => m.fileAns === 2); i++) await drain();
  ok(fs.calls.trash === 1 && fs.get("/course/hw1/item") === undefined, "…a removal asked after the Stop: done");
  await a.close();
}

// A truncating open stopped while it looked the file up: the file keeps its content
{
  const fs = fakeFs();
  fs.put("/course/hw1/item.txt", "keep this");
  let release;
  const held = new Promise((r) => (release = r));
  const read = fs.read.bind(fs);
  fs.read = async (p) => { await held; return read(p); };
  const answers = [];
  const a = attachProjectFiles({ postMessage: (m) => answers.push(m) }, { files: fs, gen: 1, folder: "/course/hw1" });
  a.take({ fileReq: { op: "openw", args: { path: "/course/hw1/item.txt", create: true, trunc: true, excl: false } }, body: null, fileId: 1 });
  await drain();
  a.stop();
  release();
  for (let i = 0; i < 50 && !answers.some((m) => m.fileAns === 1); i++) await drain();
  await a.close();
  ok(answers.some((m) => m.fileAns === 1) && dec(fs.get("/course/hw1/item.txt")) === "keep this" && !fs.calls.writeIfUnchanged,
    `a truncating open stopped while it looked the file up: the file keeps its content (${JSON.stringify(dec(fs.get("/course/hw1/item.txt")))})`);
}

// A notebook's channel passes on what is pending and what is still saving past a cell's end (the page asks before it is
// left, and says so)
{
  const fs = fakeFs();
  fs.addFolder("/course/hw1");
  fs.create = async () => { throw { code: "RATE_LIMITED", retryMs: 50 }; };
  const counts = [], waits = [];
  const a = attachProjectFiles({ postMessage: () => {} }, { files: fs, gen: 1, folder: "/course/hw1", pending: (n) => counts.push(n), waiting: (ps) => waits.push(ps) });
  a.take({ fileReq: { op: "openw", args: { path: "/course/hw1/x.txt", create: true, trunc: true, excl: false } }, body: null, fileId: 1 });
  for (let i = 0; i < 50 && !counts.length; i++) await drain();
  ok(counts.at(-1) === 1, `a write pending: the page told (${counts})`);
}

// ---- #5439: a change File > Permissions refuses names itself to `allowed` (the page's prompt for it) only where a grant
// could let it happen: not for a folder's move or removal (never from Python here), a folder that is there already (as
// CPython's: FileExistsError, or nothing for makedirs, before any permission), or a new folder the service can't make
{
  const asked = [];
  const deny = (p, what) => (what !== undefined && asked.push([p, what]), "not allowed");
  const s = session({ allowed: deny });
  s.fs.withMkdir();
  s.fs.put("/course/hw1/f.txt", "f");
  s.fs.put("/course/hw1/data/x.txt", "x");
  s.fs.addFolder("/course/hw1/empty");
  const refused = async (label, r, want, what) => {
    const n = asked.length, res = await r;
    const got = asked.slice(n).map(([, w]) => w);
    ok(res?.error === want && JSON.stringify(got) === JSON.stringify(what), `${label}: ${want}, asking ${JSON.stringify(what)} (${res?.error ?? JSON.stringify(res)}, ${JSON.stringify(got)})`);
  };
  await refused("open(f, 'w') refused", s.req("openw", { path: "/course/hw1/new.txt", create: true, trunc: true, excl: false }), "EACCES", ["open"]);
  await refused("os.remove(file) refused", s.req("remove", { path: "/course/hw1/f.txt", folder: false, recursive: false }), "EACCES", ["unlink"]);
  await refused("os.rename(file) refused", s.req("rename", { from: "/course/hw1/f.txt", to: "/course/hw1/g.txt" }), "EACCES", ["rename"]);
  await refused("os.mkdir(new) refused", s.req("mkdir", { path: "/course/hw1/new", recursive: false }), "EACCES", ["mkdir"]);
  await refused("os.rmdir(empty folder)", s.req("remove", { path: "/course/hw1/empty", folder: true, recursive: false }), "EACCES", []);
  await refused("os.rename(folder)", s.req("rename", { from: "/course/hw1/data", to: "/course/hw1/renamed" }), "EACCES", []);
  await refused("shutil.rmtree(folder)", s.req("remove", { path: "/course/hw1/data", folder: null, recursive: true }), "EACCES", []);
  await refused("os.mkdir(a folder that is there)", s.req("mkdir", { path: "/course/hw1/data", recursive: false }), "EEXIST", []);
  await refused("os.mkdir('/')", s.req("mkdir", { path: "/", recursive: false }), "EEXIST", []);
  const n = asked.length;
  ok((await s.req("mkdir", { path: "/course/hw1/data", recursive: true })) === true && asked.length === n, "os.makedirs(a folder that is there, exist_ok=True): fine, nothing asked");
  ok(s.fs.get("/course/hw1/f.txt") && s.fs.get("/course/hw1/data/x.txt") && !s.fs.calls.mkdir, "…nothing changed in the project");
  // (a service without mkdir: a new folder is refused as unsupported, nothing asked)
  const asked2 = [];
  const t = session({ allowed: (p, what) => (what !== undefined && asked2.push(what), "not allowed") });
  t.fs.addFolder("/course/hw1");
  const r = await t.req("mkdir", { path: "/course/hw1/new", recursive: false });
  ok(r.error === "EACCES" && asked2.length === 0, `os.mkdir(new) where the service can't make folders: EACCES, nothing asked (${r.error}, ${JSON.stringify(asked2)})`);
}

// ---- #5439 review round 2: the lookups that decide the prompt cost no refusal and no allowed change anything
{
  // (a refused mkdir whose parent's listing fails (OFFLINE): PermissionError, as before, not the lookup's OSError)
  const u = session({ allowed: () => "not allowed" });
  u.fs.withMkdir();
  u.fs.addFolder("/course/hw1/offline");
  u.fs.list = async () => { throw { code: "OFFLINE", message: "x" }; };
  const r = await u.req("mkdir", { path: "/course/hw1/offline/new", recursive: false });
  ok(r.error === "EACCES", `a refused mkdir, its parent's listing offline: EACCES (${r.error})`);
  // (an allowed rename, cold: one listing, as before; a second one rate-limited doesn't fail it)
  const v = session({ allowed: () => true });
  v.fs.put("/course/hw1/quota/a.txt", "a");
  const list = v.fs.list.bind(v.fs);
  let lists = 0;
  v.fs.list = async (d) => { if (++lists > 1) throw { code: "RATE_LIMITED", retryMs: 50 }; return list(d); };
  const m = await v.req("rename", { from: "/course/hw1/quota/a.txt", to: "/course/hw1/quota/b.txt" });
  ok(m === true && v.fs.get("/course/hw1/quota/b.txt") && !v.fs.get("/course/hw1/quota/a.txt") && lists === 1, `an allowed rename lists its folder once: moved (${JSON.stringify(m)}, ${lists} listings)`);
}
// A folder of 10,000 entries lists through the relay however its names escape in JSON (#5460: 10,000 names of 249 '"'
// and five digits, 5 MB as JSON, were E2BIG in 4 MiB); a listing still too large is refused in words
{
  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1/d");
  let names = [], dir = "/course/hw1/d";
  const real = fs.list.bind(fs);
  fs.list = async (d) => (d === dir.slice(1) ? names.map((name) => ({ name, isDir: false, size: 0, version: "v1" })) : real(d));
  const answers = [];
  const a = attachProjectFiles({ postMessage: (m) => answers.push(m) }, { files: fs, gen: 1, folder: "/course/hw1" });
  let id = 0;
  // the page's answer to a list, then the worker's request answered with it on its own buffer, as a plain worker's is
  const list = async (ns, folder = "/course/hw1/d") => {
    [names, dir] = [ns, folder];
    a.fresh();
    const n = ++id;
    a.take({ fileReq: { op: "list", args: { path: dir } }, body: null, fileId: n });
    for (let i = 0; i < 500 && !answers.some((m) => m.fileAns === n); i++) await new Promise((r) => setTimeout(r, 10));
    const m = answers.find((m) => m.fileAns === n);
    const ch = relayChannel((q) => writeAnswer(q.buffer, m.status, m.bytes), new Int32Array(new SharedArrayBuffer(4)));
    try {
      return ch.request({ op: "list", args: { path: dir } }).json;
    } catch (e) {
      return { code: e.code, message: e.message };
    }
  };
  ok(RELAY_LIST_ENTRIES === PROJECT_BOUNDS.entries && relayRoom("list") === RELAY_LIST && relayRoom("stat") === RELAY_JSON, `a listing's room is for ${PROJECT_BOUNDS.entries} entries (${RELAY_LIST} bytes); a stat's stays ${RELAY_JSON}`);
  const quotes = Array.from({ length: 10_000 }, (_, i) => '"'.repeat(249) + String(i).padStart(5, "0"));
  const r1 = await list(quotes);
  ok(Array.isArray(r1) && r1.length === 10_000 && r1.every((x, i) => x === quotes[i]), `10,000 names of 249 '"' and five digits (${JSON.stringify(quotes).length} bytes as JSON): all listed (${JSON.stringify(r1).slice(0, 80)})`);
  // (the worst: 255 bytes, each a control character, 6 bytes as \u00XX)
  const ctl = (len) => Array.from({ length: 10_000 }, (_, i) => "\x01".repeat(len - 5) + [...String(i).padStart(5, "0")].map((d) => String.fromCharCode(14 + +d)).join(""));
  const worst = ctl(255);
  const r2 = await list(worst);
  ok(Array.isArray(r2) && r2.length === 10_000 && r2.every((x, i) => x === worst[i]), `10,000 names of 255 control characters (${JSON.stringify(worst).length} bytes as JSON): all listed`);
  // (refused in words that reach Python whole (PR #10444 review): no path, which the relay would cut at 1,000
  // characters and Python's error carries anyway, and no ", ", where os's strerror ends (src/runtime/modules.ts oserr))
  const words = `the folder's listing is 15390001 bytes: more than the ${RELAY_LIST} a file request carries`;
  const strerror = (m) => m.replace(/^[A-Z]+: /, "").replace(/, .*$/, "");
  const long = "/course/hw1/" + Array.from({ length: 11 }, (_, i) => String(i).repeat(90)).join("/");
  for (const folder of ["/course/hw1/d", "/course/hw1/a, b", long]) {
    fs.addFolder(folder);
    const r3 = await list(ctl(256), folder);
    ok(r3?.code === "E2BIG" && r3.message === words && strerror(r3.message) === words, `names longer than 255 bytes, past the room, in a folder of ${folder.length} characters: E2BIG in words Python keeps whole (${JSON.stringify(r3).slice(0, 160)})`);
  }
  await a.close();
}

// A folder's mtime moves when its names change elsewhere (#5381): the import search keeps a folder's listing while its
// mtime stays (src/compile.ts), so a module added after an import missed it is found by the next import, as CPython's
// FileFinder does; strictly later, so two changes in one millisecond differ too; unchanged while the names are
{
  let t = 1_000_000;
  const s = session({ now: () => t, listMs: 2000 });
  s.fs.put("/course/hw1/a.py", "x=1\n");
  s.fs.put("/course/hw1/c", "a file\n");
  const mtime = async (path) => (await s.req("stat", { path })).mtime;
  const m0 = await mtime("/course/hw1");
  ok(m0 > 0, `a folder has a time (${m0})`);
  ok((await s.req("stat", { path: "/course/hw1/mymod.py" })).error === "ENOENT", "the import's miss");
  s.fs.put("/course/hw1/mymod.py", "y=2\n");
  ok((await mtime("/course/hw1")) === m0, "within the listing's time: the folder's mtime as it was");
  t += 5000;
  const m1 = await mtime("/course/hw1");
  ok(m1 > m0, `past the listing's time, a module added elsewhere: the folder's mtime moves, without a listing asked (${m0} -> ${m1})`);
  ok(JSON.stringify(await s.req("list", { path: "/course/hw1" })) === JSON.stringify(["a.py", "c", "mymod.py"]), "…and its listing has the module");
  ok((await mtime("/course/hw1")) === m1, "…and the listing moves it no further");
  t += 5000;
  ok((await mtime("/course/hw1")) === m1, "relisted with the same names: the folder's mtime stays (the import search's listing kept)");
  s.fs.put("/course/hw1/a.py", "x=2\n");
  t += 5000;
  ok((await mtime("/course/hw1")) === m1, "a file in it changed elsewhere, its names the same: the folder's mtime stays, as POSIX's");
  await s.fs.trash("course/hw1/a.py");
  t += 5000;
  const m2 = await mtime("/course/hw1");
  ok(m2 > m1, `a file removed elsewhere: the folder's mtime moves (${m1} -> ${m2})`);
  await s.fs.trash("course/hw1/c");
  s.fs.addFolder("/course/hw1/c");
  t += 5000;
  const m3 = await mtime("/course/hw1");
  ok(m3 > m2, `a file that is a folder now, by the same name: the folder's mtime moves (${m2} -> ${m3})`);
  // (in one millisecond: strictly later each time)
  const z = session({ now: () => t, listMs: 0 });
  z.fs.addFolder("/course/hw1");
  const zt = async () => (await z.req("stat", { path: "/course/hw1" })).mtime;
  const z0 = await zt();
  z.fs.put("/course/hw1/m1.py", "");
  const z1 = await zt();
  z.fs.put("/course/hw1/m2.py", "");
  const z2 = await zt();
  ok(z0 < z1 && z1 < z2, `two changes in one millisecond: the folder's mtime strictly later each time (${z0}, ${z1}, ${z2})`);
  // (Python's "/": the folder of a notebook at the project's top, its working folder and sys.path[0])
  const r = session({ now: () => t, writable: "/" });
  r.fs.put("/top.py", "");
  const r0 = (await r.req("stat", { path: "/" })).mtime;
  ok((await r.req("stat", { path: "/mymod.py" })).error === "ENOENT", "an import's miss in Python's \"/\"");
  r.fs.put("/mymod.py", "");
  t += 5000;
  const r1 = (await r.req("stat", { path: "/" })).mtime;
  ok(r0 > 0 && r1 > r0, `Python's "/": its mtime moves too when a module is added elsewhere (${r0} -> ${r1})`);
  // (a folder over the bound of entries is still one, its stat asked of the service once while its listing is kept)
  const b = session({ now: () => t, bounds: { entries: 2 } });
  for (const n of ["p", "q", "r"]) b.fs.put(`/course/hw1/big/${n}`, "");
  const lists = b.fs.calls.list ?? 0;
  const st1 = await b.req("stat", { path: "/course/hw1/big" });
  const st2 = await b.req("stat", { path: "/course/hw1/big" });
  ok(st1.kind === "folder" && st2.mtime === st1.mtime && st1.mtime > 0, `a folder of more entries than the bound: its stat answered (${JSON.stringify(st1)})`);
  ok(b.fs.calls.list - lists === 2, `…its listing and its parent's asked once each for both stats (${b.fs.calls.list - lists})`);
  ok((await b.req("list", { path: "/course/hw1/big" })).error === "E2BIG", "…and its listing still refused: E2BIG");
  // (its listing not kept: past the listing's time, its stat asks again, its entries not kept after)
  t += 5000;
  const before = b.fs.calls.list;
  const st3 = await b.req("stat", { path: "/course/hw1/big" });
  ok(st3.kind === "folder" && st3.mtime === st1.mtime && b.fs.calls.list - before === 2, `…past the listing's time, a stat lists it again, its names the same: its mtime stays (${b.fs.calls.list - before} listings)`);
  // (smaller again, below the bound, removed elsewhere: its stat sees it past the listing's time, before any listing by
  // Python (the Codex review of #10434, round 2)), and after a cell's start too
  await b.fs.trash("course/hw1/big/r");
  t += 5000;
  const st4 = await b.req("stat", { path: "/course/hw1/big" });
  ok(st4.mtime > st1.mtime, `…a name removed elsewhere, under the bound again: its stat's mtime moves before any listing (${st1.mtime} -> ${st4.mtime})`);
  ok(JSON.stringify(await b.req("list", { path: "/course/hw1/big" })) === JSON.stringify(["p", "q"]), "…under the bound again: listed");
  b.fs.put("/course/hw1/big/r", "");
  b.port.invalidate();
  await b.req("list", { path: "/course/hw1" });
  ok((await b.req("list", { path: "/course/hw1/big" })).error === "E2BIG", "…over it again: E2BIG");
  const over = (await b.req("stat", { path: "/course/hw1/big" })).mtime;
  b.port.invalidate();
  await b.fs.trash("course/hw1/big/r");
  const st5 = await b.req("stat", { path: "/course/hw1/big" });
  ok(st5.mtime > over, `…shrunk again, a cell's start: its stat's mtime moves within the listing's time (${over} -> ${st5.mtime})`);
}

// A folder that can't be listed just now (the service asks for a pause) is still a folder, its time as it was: a POSIX
// folder's stat needs no listing of it (the Codex review of #10434)
for (const [label, writable, dir, child] of [["a subfolder", "/course/hw1", "/course/hw1/sub", "course/hw1/sub"], ["Python's \"/\"", "/", "/", ""]]) {
  let t = 1_000_000;
  const s = session({ now: () => t, writable });
  s.fs.put(child ? `/${child}/m.py` : "/m.py", "");
  const m0 = (await s.req("stat", { path: dir })).mtime;
  const list = s.fs.list.bind(s.fs);
  s.fs.list = async (d) => (d === child ? Promise.reject({ code: "RATE_LIMITED", retryMs: 50 }) : list(d));
  t += 5000;
  const st = await s.req("stat", { path: dir });
  ok(st.kind === "folder" && st.mtime === m0, `${label} whose own listing is paused: still a folder, its mtime as it was (${JSON.stringify(st)})`);
  s.fs.list = list;
  s.fs.put(child ? `/${child}/late.py` : "/late.py", "");
  t += 5000;
  ok((await s.req("stat", { path: dir })).mtime > m0, `…listed again once the pause ends: its mtime moves for a module added meanwhile`);
}

// Audit B2035, Codex round 2 item 3: a read counts as Python reading the file only once the worker has its bytes.  The
// file grows between open (6 bytes) and read: the read's room is 6, the page's 18 bytes don't fit (E2BIG, EIO in
// Python), so the conflict stands and a later rm keeps the replacement.  Through notebook-files' serve and the relay's
// own buffers; the worker's {fileTaken} sent only where the relay would send it
{
  const ask = async (a, op, args, room, rid, body = null) => {
    const buffer = new SharedArrayBuffer(RELAY_HEADER + room);
    const ctl = new Int32Array(buffer, 0, 4);
    a.take({ fileReq: { op, args, ...(body ? { length: body.length } : {}) }, body, buffer, rid });
    await Atomics.waitAsync(ctl, 0, 0).value;
    const n = Atomics.load(ctl, 2), status = Atomics.load(ctl, 1), b = new Uint8Array(buffer, RELAY_HEADER, n).slice();
    if (status === RELAY_STATUS.BYTES) return { bytes: b };
    // (as the relay reads it: an answer it can't read is EIO; an E2BIG too large for a small room is written empty)
    try {
      return { status, v: JSON.parse(dec(b)) };
    } catch {
      return { status, v: { code: "EIO" } };
    }
  };
  const ROOM = 4 << 20;
  // (Python's save of f.txt refused for good: the project's version became "theirs" (6 bytes) meanwhile)
  const conflicted = async () => {
    const fs = fakeFs();
    fs.put("/course/hw1/f.txt", "orig!!");
    const failed = [];
    const a = attachProjectFiles({ postMessage: () => {} }, { files: fs, gen: 1, folder: "/course/hw1", failed: (p) => failed.push(p) });
    let rid = 0;
    const o = (await ask(a, "open", { path: "/course/hw1/f.txt" }, ROOM, ++rid)).v;
    const r0 = ++rid;
    ok((await ask(a, "read", { path: "/course/hw1/f.txt", fid: o.fid, pos: 0, max: 6 }, 6, r0)).bytes?.length === 6, "(Python reads f.txt)");
    a.take({ fileTaken: r0 });
    const w = (await ask(a, "openw", { path: "/course/hw1/f.txt", create: false, trunc: false, excl: false }, ROOM, ++rid)).v;
    await ask(a, "write", { path: "/course/hw1/f.txt", fid: w.fid, mode: "at", rev: w.rev, pos: 0 }, ROOM, ++rid, enc("mine"));
    fs.put("/course/hw1/f.txt", "theirs");
    await a.settle();
    ok(failed.includes("/course/hw1/f.txt"), "(the save failed, and finished)");
    return { fs, a, next: () => ++rid };
  };
  const rm = async (s) => (await ask(s.a, "remove", { path: "/course/hw1/f.txt", folder: false, recursive: false }, ROOM, s.next())).v;
  const REPLACEMENT = "a replacement, 18b";
  // (opened at 6 bytes, then replaced with 18 before the read)
  const grown = async (s, room) => {
    const o = (await ask(s.a, "open", { path: "/course/hw1/f.txt" }, ROOM, s.next())).v;
    s.fs.put("/course/hw1/f.txt", REPLACEMENT);
    const rid = s.next();
    return { o, rid, r: await ask(s.a, "read", { path: "/course/hw1/f.txt", fid: o.fid, pos: 0, max: 128 }, room ?? Math.min(128, o.size), rid) };
  };
  {
    const s = await conflicted();
    const { o, r } = await grown(s);
    const x = await rm(s);
    const preserved = dec(s.fs.get("/course/hw1/f.txt") ?? new Uint8Array()) === REPLACEMENT && !s.fs.trashed.includes("/course/hw1/f.txt");
    ok(o.size === 6 && r.status === RELAY_STATUS.ERROR && r.v?.code === "EIO" && x?.code === "ECONFLICT" && preserved,
      `the round-2 witness: opened at ${o.size} bytes, grown to ${REPLACEMENT.length}, the read's answer too large for its room (EIO in Python: ${r.v?.code}): not counted as read, rm ${x?.code ?? JSON.stringify(x)}, filePreserved ${preserved}`);
    await s.a.close();
  }
  {
    // (the worker sends no {fileTaken} for an answer too large for its room; one sent anyway, under that request's id,
    // finds nothing waiting: the page knows its answer wasn't written as given)
    const s = await conflicted();
    const { rid } = await grown(s);
    s.a.take({ fileTaken: rid });
    ok((await rm(s)).code === "ECONFLICT" && s.fs.get("/course/hw1/f.txt") !== undefined, "…a {fileTaken} for the refused read changes nothing: rm still ECONFLICT");
    await s.a.close();
  }
  {
    // (the bytes fit and were written, but the worker never took them (a Stop that landed with the answer): not read)
    const s = await conflicted();
    const { r } = await grown(s, 128);
    ok(r.bytes?.length === 18 && (await rm(s)).code === "ECONFLICT" && dec(s.fs.get("/course/hw1/f.txt")) === REPLACEMENT, "bytes written into the buffer but not taken by the worker: not counted as read, rm still ECONFLICT");
    await s.a.close();
  }
  {
    // (…taken: Python has the replacement, so the removal goes ahead on it)
    const s = await conflicted();
    const { r, rid } = await grown(s, 128);
    s.a.take({ fileTaken: rid });
    const x = await rm(s);
    ok(r.bytes?.length === 18 && x === true && s.fs.trashed.includes("/course/hw1/f.txt"), `bytes taken by the worker: counted as read, rm goes ahead (${JSON.stringify(x)})`);
    await s.a.close();
  }
  {
    // (taken under another request's id, or after a Stop: not counted)
    const s = await conflicted();
    const { rid } = await grown(s, 128);
    s.a.take({ fileTaken: rid + 7 });
    ok((await rm(s)).code === "ECONFLICT", "a {fileTaken} naming another request: not counted, rm still ECONFLICT");
    await s.a.close();
    const t = await conflicted();
    const g = await grown(t, 128);
    t.a.stop();
    t.a.take({ fileTaken: g.rid });
    ok((await rm(t)).code === "ECONFLICT", "a {fileTaken} after a Stop: not counted, rm still ECONFLICT");
    await t.a.close();
  }
  {
    // (the runner frame's path: the answer posted back by fileId; the frame's own size check is the same, so the
    // worker's {fileTaken} is the only word that counts)
    const fs = fakeFs();
    fs.put("/course/hw1/g.txt", "gg");
    const posted = [];
    let got;
    const a = attachProjectFiles({ postMessage: (m) => { posted.push(m); got?.(); } }, { files: fs, gen: 1, folder: "/course/hw1" });
    const via = (op, args, fileId, rid) => new Promise((r) => { got = r; a.take({ fileReq: { op, args }, body: null, fileId, rid }); });
    await via("open", { path: "/course/hw1/g.txt" }, 1, 1);
    await via("read", { path: "/course/hw1/g.txt", fid: JSON.parse(dec(posted.at(-1).bytes)).fid, pos: 0, max: 2 }, 2, 2);
    ok(posted.at(-1).status === RELAY_STATUS.BYTES && posted.at(-1).rid === undefined, "(the frame's path: bytes posted back by fileId)");
    await a.close();
  }
  {
    // (the runner frame's path, after a failed save: the bytes posted back don't clear it; the worker's {fileTaken} for
    // that read does)
    const fs = fakeFs();
    fs.put("/course/hw1/f.txt", "orig!!");
    const posted = [];
    let got, fileId = 0;
    const a = attachProjectFiles({ postMessage: (m) => { posted.push(m); got?.(); } }, { files: fs, gen: 1, folder: "/course/hw1" });
    const via = (op, args, rid, body = null) => new Promise((r) => {
      got = r;
      a.take({ fileReq: { op, args, ...(body ? { length: body.length } : {}) }, body, fileId: ++fileId, rid });
    }).then(() => posted.at(-1));
    const json = (m) => JSON.parse(dec(m.bytes));
    const o = json(await via("open", { path: "/course/hw1/f.txt" }, 1));
    await via("read", { path: "/course/hw1/f.txt", fid: o.fid, pos: 0, max: 6 }, 2);
    a.take({ fileTaken: 2 });
    const w = json(await via("openw", { path: "/course/hw1/f.txt", create: false, trunc: false, excl: false }, 3));
    await via("write", { path: "/course/hw1/f.txt", fid: w.fid, mode: "at", rev: w.rev, pos: 0 }, 4, enc("mine"));
    fs.put("/course/hw1/f.txt", "theirs");
    await a.settle();
    const o2 = json(await via("open", { path: "/course/hw1/f.txt" }, 5));
    const rd = await via("read", { path: "/course/hw1/f.txt", fid: o2.fid, pos: 0, max: 64 }, 6);
    const rm1 = await via("remove", { path: "/course/hw1/f.txt", folder: false, recursive: false }, 7);
    ok(rd.status === RELAY_STATUS.BYTES && dec(rd.bytes) === "theirs" && rm1.status === RELAY_STATUS.ERROR && json(rm1).code === "ECONFLICT" && dec(fs.get("/course/hw1/f.txt")) === "theirs",
      `the frame's path: theirs posted back but no {fileTaken} yet: rm still ECONFLICT, theirs kept (${rm1.status === RELAY_STATUS.ERROR ? json(rm1).code : "done"})`);
    const rd2 = await via("read", { path: "/course/hw1/f.txt", fid: o2.fid, pos: 0, max: 64 }, 8);
    a.take({ fileTaken: 8 });
    const rm2 = await via("remove", { path: "/course/hw1/f.txt", folder: false, recursive: false }, 9);
    ok(dec(rd2.bytes) === "theirs" && rm2.status === RELAY_STATUS.JSON && fs.trashed.includes("/course/hw1/f.txt"), "…read again and taken (the worker's {fileTaken}): rm goes ahead, on the version Python has");
    await a.close();
  }
}

// Probe 5 (the security review's round 4): a push failure recorded AFTER a read began isn't cleared by that read's `taken`.  Python
// writes "mine" (pending), the project changes to "theirs", the push waits; Python reads "mine" from the pending write;
// the push's CONFLICT lands; then the worker takes the read's bytes: rm still ECONFLICT, theirs kept
{
  const f = "/course/hw1/f.txt";
  const s = session();
  s.fs.put(f, "orig");
  await s.readAll(f);
  let release, started;
  const held = new Promise((r) => (release = r)), pushing = new Promise((r) => (started = r));
  const wiu = s.fs.writeIfUnchanged.bind(s.fs);
  s.fs.writeIfUnchanged = async (...a) => { started(); await held; return wiu(...a); };
  const o = await s.req("openw", { path: f, create: false, trunc: false, excl: false });
  await s.req("write", { path: f, fid: o.fid, mode: "at", rev: o.rev, pos: 0 }, enc("mine"));
  s.fs.put(f, "theirs");
  const settled = s.port.settle();
  await pushing;
  const r = await s.h.handler({ op: "read", args: { path: f, fid: o.fid, pos: 0, max: 64 } });
  release();
  await settled;
  ok(dec(r.bytes ?? new Uint8Array()) === "mine" && s.failed.some(([p]) => p === f), `(probe5: the read served "mine" from the pending write, then the push failed: ${JSON.stringify(dec(r.bytes ?? new Uint8Array()))})`);
  r.taken?.();
  const x = await s.req("remove", { path: f, folder: false, recursive: false });
  ok(x.error === "ECONFLICT" && dec(s.fs.get(f)) === "theirs" && !s.fs.trashed.includes(f), `probe5: a read begun before the push failed, taken after: not counted, rm ECONFLICT, theirs kept (${x.error ?? JSON.stringify(x)})`);
  ok((await s.readAll(f)) === "theirs" && (await s.req("remove", { path: f, folder: false, recursive: false })) === true, "…a read begun after the failure (theirs): counted, rm goes ahead");
}

// Codex narrow round at 387517e1: the same order through serve() and the relay's buffer.  The read's answer is
// published, then the push's CONFLICT lands, then the worker's {fileTaken}: the newer failure survives, rm ECONFLICT
{
  const f = "/course/hw1/f.txt";
  const fs = fakeFs();
  fs.put(f, "orig");
  const failed = [];
  const a = attachProjectFiles({ postMessage: () => {} }, { files: fs, gen: 1, folder: "/course/hw1", failed: (p) => failed.push(p) });
  let rid = 0;
  const ask = async (op, args, body = null) => {
    const buffer = new SharedArrayBuffer(RELAY_HEADER + (4 << 20)), ctl = new Int32Array(buffer, 0, 4), id = ++rid;
    a.take({ fileReq: { op, args, ...(body ? { length: body.length } : {}) }, body, buffer, rid: id });
    await Atomics.waitAsync(ctl, 0, 0).value;
    const b = new Uint8Array(buffer, RELAY_HEADER, Atomics.load(ctl, 2)).slice();
    return { id, v: Atomics.load(ctl, 1) === RELAY_STATUS.BYTES ? b : JSON.parse(dec(b)) };
  };
  const o = (await ask("open", { path: f })).v;
  const r0 = await ask("read", { path: f, fid: o.fid, pos: 0, max: 64 });
  a.take({ fileTaken: r0.id });
  let release, started;
  const held = new Promise((r) => (release = r)), pushing = new Promise((r) => (started = r));
  const wiu = fs.writeIfUnchanged.bind(fs);
  fs.writeIfUnchanged = async (...x) => { started(); await held; return wiu(...x); };
  const w = (await ask("openw", { path: f, create: false, trunc: false, excl: false })).v;
  await ask("write", { path: f, fid: w.fid, mode: "at", rev: w.rev, pos: 0 }, enc("mine"));
  fs.put(f, "theirs");
  const settled = a.settle();
  await pushing;
  const r = await ask("read", { path: f, fid: w.fid, pos: 0, max: 64 });
  release();
  await settled;
  a.take({ fileTaken: r.id });
  const x = (await ask("remove", { path: f, folder: false, recursive: false })).v;
  ok(dec(r.v) === "mine" && failed.includes(f) && x.code === "ECONFLICT" && dec(fs.get(f)) === "theirs" && !fs.trashed.includes(f),
    `the read's answer published, then the conflict, then its {fileTaken}: the newer failure survives, rm ECONFLICT, theirs kept (${JSON.stringify(dec(r.v))}; ${x.code ?? JSON.stringify(x)})`);
  await a.close();
}

// The relay's worker side: {fileTaken} posted after a read's bytes are returned, under the request's rid; never for an
// error (E2BIG included) or a Stop that lands with the answer
{
  const intr = new Int32Array(new SharedArrayBuffer(8));
  const run = (status, bytes, stop = false) => {
    const posted = [];
    const ch = relayChannel((m) => {
      posted.push(m);
      if (m.buffer) {
        if (stop) Atomics.or(intr, 0, 1);
        writeAnswer(m.buffer, status, bytes);
      }
    }, intr);
    let out;
    try {
      out = ch.request({ op: "read", args: { path: "/p", fid: "f", pos: 0, max: 6 } });
    } catch (e) {
      out = e;
    }
    Atomics.store(intr, 0, 0);
    return { out, posted };
  };
  const a = run(RELAY_STATUS.BYTES, enc("abc"));
  ok(a.out.bytes?.length === 3 && a.posted.length === 2 && a.posted[1].fileTaken === a.posted[0].rid && Number.isSafeInteger(a.posted[0].rid), "the relay: bytes returned, then {fileTaken} under the request's rid");
  const b = run(RELAY_STATUS.BYTES, enc("eighteen bytes 18b"));
  ok(b.out.code === "EIO" && b.posted.length === 1, `the relay: an answer larger than its room (an E2BIG that doesn't fit either: EIO): no {fileTaken} (${b.out.code}, ${b.posted.length} posts)`);
  const c = run(RELAY_STATUS.BYTES, enc("abc"), true);
  ok(c.out.cancelled === true && c.posted.length === 1, "the relay: a Stop that lands with the answer: KeyboardInterrupt, no {fileTaken}");
  const d = run(RELAY_STATUS.ERROR, enc(JSON.stringify({ code: "EIO", message: "x" })));
  ok(d.out.code === "EIO" && d.posted.length === 1, "the relay: an error: no {fileTaken}");
}

// Nothing left pending once a settle, a rename, a removal and the session's end are done: the process exits right away,
// not after the wait's timer (waitMs) runs out
{
  const { spawnSync } = await import("node:child_process");
  const url = (f) => JSON.stringify(new URL(f, import.meta.url).href);
  const script = `
    const { FakeFileSync } = await import(${url("./file-sync.ts")});
    const { projectPort } = await import(${url("./project-port.ts")});
    const { fileHandler } = await import(${url("../shell/file-channel.ts")});
    const idle = projectPort(new FakeFileSync(), { writable: "/w", waitMs: 30000 });
    await idle.settle();
    await idle.close();
    const fs = new FakeFileSync();
    fs.addFolder("/w");
    const port = projectPort(fs, { writable: "/w", pushMs: 60000, waitMs: 30000 });
    const h = fileHandler(port);
    const req = async (op, args, body) => {
      const r = await h.handler(body === undefined ? { op, args } : { op, args, length: body.length });
      const a = "admit" in r ? await r.admit(body) : r;
      if ("error" in a) throw new Error(op + ": " + a.error.code);
      return a.json;
    };
    const write = async (path, text) => {
      const o = await req("openw", { path, create: true, trunc: true, excl: false });
      await req("write", { path, fid: o.fid, mode: "at", rev: o.rev, pos: 0 }, new TextEncoder().encode(text));
    };
    await write("/w/a.txt", "a");
    await write("/w/b.txt", "b");
    await port.settle();
    await write("/w/c.txt", "c");
    await req("rename", { from: "/w/c.txt", to: "/w/d.txt" });
    await write("/w/e.txt", "e");
    await req("remove", { path: "/w/e.txt", folder: false, recursive: false });
    await write("/w/f.txt", "f");
    await port.close();
    if (["/w/a.txt", "/w/b.txt", "/w/d.txt", "/w/f.txt"].some((p) => !fs.get(p)) || fs.get("/w/c.txt") || fs.get("/w/e.txt")) throw new Error("not saved");
    console.log("closed");
  `;
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 20_000 });
  const took = Date.now() - t0;
  ok(r.status === 0 && r.stdout.includes("closed") && took < 10_000, `settle and close leave no timer behind: the process exits at once (${took} ms, status ${r.status}${r.stderr ? ", " + r.stderr.trim().slice(0, 200) : ""})`);
}

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
