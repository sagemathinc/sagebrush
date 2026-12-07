// ci: web-runner order=161 runner=bun
// A notebook's Python onto a cocalc.ai project's files (web/project/project-port.ts), without a page: the file channel's
// handler (web/shell/file-channel.ts fileHandler) served by the project's port, over an in-memory file-sync service.
// Lazy, recursive reads; the bounds; local-first writes pushed once by compare-and-swap; the notebook's folder only.
//   bun web/project/test-project-port.mjs
import { FakeFileSync } from "./file-sync.ts";
import { projectPort, PROJECT_BOUNDS } from "./project-port.ts";
import { fileHandler } from "../shell/file-channel.ts";

let failures = 0;
const ok = (c, msg) => {
  console.log((c ? "ok   " : "FAIL ") + msg);
  if (!c) failures++;
};
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

// A session: the service, the port (Python's "/" is the project's home; the notebook in /course/hw1), the handler
function session(opts = {}) {
  const fs = new FakeFileSync();
  const wrote = [], failed = [];
  const port = projectPort(fs, { writable: "/course/hw1", pushMs: 60_000, wrote: (p) => wrote.push(p), failed: (p, why) => failed.push([p, why]), ...opts });
  const h = fileHandler(port);
  // one request, as the worker sends it: the answer's json, bytes, or {error}
  const req = async (op, args, body) => {
    const r = await h.handler(body === undefined ? { op, args } : { op, args, length: body.length });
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
  return { fs, port, req, readAll, writeAll, wrote, failed };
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
  const t = session({ pushMs: 20 });
  t.fs.addFolder("/course/hw1");
  await t.writeAll("/course/hw1/late.txt", "later");
  await new Promise((r) => setTimeout(r, 80));
  ok(dec(t.fs.get("/course/hw1/late.txt") ?? new Uint8Array()) === "later", "a write is pushed after its idle time, without a settle");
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

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
