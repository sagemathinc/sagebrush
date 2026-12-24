// ci: web-browser/notebook order=227 runner=bun
// The file shim's mediated mode (web/shims/fs.ts mediate(); PR 3a (b1) design r4 §3), against a fake page that keeps
// files with an identity (fid) and a revision, answering synchronously as the file channel would.  Checks:
// - only the exact scratch roots stay local: /tmp, /tmp/a, /$pyjs/x; /tmpx, /tmp2, /w/tmp and /$pyjsx reach the page;
// - every read is a request: a change between two reads of one descriptor is seen;
// - a create or a truncation (even to zero bytes) is a change the page must commit; refused, nothing changes;
// - a positional write over a stale revision is refused (ESTALE), the page's bytes unchanged; an append keeps bytes
//   written elsewhere meanwhile and adds at the current end; a descriptor whose file was replaced is refused (EBADF);
// - a refused rename moves nothing; a write before an exception persists; mounts are refused;
// - a Stop on the channel ends the program by the runner's own cancel, never an ordinary error.
//   bun web/test-term-fs.mjs
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname;
// (the browser's file shim, not node:fs: named so)
const shim = await import(join(here, "shims", "fs.ts"));
let failures = 0;
const ok = (cond, name) => {
  console.log((cond ? "ok   " : "FAIL ") + name);
  if (!cond) failures++;
};
const enc = new TextEncoder(), dec = new TextDecoder();

// ---- the fake page: files {fid, rev, bytes}, folders; every request recorded
let nextFid = 1;
const page = { files: new Map(), folders: new Set(["/", "/w"]), log: [], refuse: new Set(), cancelled: false, mtimes: new Map() };
const fileAt = (p, bytes) => page.files.set(p, { fid: "f" + nextFid++, rev: 1, bytes });
class Refused extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const parent = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
function request(h, opts = {}) {
  const { op, args } = h;
  page.log.push(op + " " + (args.path ?? args.from ?? ""));
  if (page.cancelled) throw Object.assign(new Error("stopped"), { cancelled: true });
  if (page.refuse.has(op)) throw new Refused("EACCES", `${args.path ?? args.from}: Permission denied`);
  const f = page.files.get(args.path);
  switch (op) {
    case "stat":
      if (f) return { json: { kind: "file", size: f.bytes.length, mtime: page.mtimes.get(args.path) ?? 1, fid: f.fid, rev: f.rev } };
      if (page.folders.has(args.path)) return { json: { kind: "folder", size: 0, mtime: page.mtimes.get(args.path) ?? 1, fid: "d:" + args.path, rev: 0 } };
      throw new Refused("ENOENT", `${args.path}: No such file or directory`);
    case "list":
      if (!page.folders.has(args.path)) throw new Refused(f ? "ENOTDIR" : "ENOENT", `${args.path}: ${f ? "Not a directory" : "No such file or directory"}`);
      return { json: [...page.files.keys(), ...page.folders].filter((k) => k !== args.path && parent(k) === args.path).map((k) => k.slice(args.path.length + (args.path === "/" ? 0 : 1))) };
    case "open":
      if (!f) throw new Refused("ENOENT", `${args.path}: No such file or directory`);
      return { json: { fid: f.fid, rev: f.rev, size: f.bytes.length } };
    case "openw": {
      if (!f && !args.create) throw new Refused("ENOENT", `${args.path}: No such file or directory`);
      if (!f) fileAt(args.path, new Uint8Array(0));
      const g = page.files.get(args.path);
      if (args.trunc) (g.bytes = new Uint8Array(0)), g.rev++;
      return { json: { fid: g.fid, rev: g.rev } };
    }
    case "read": {
      const g = [...page.files.values()].find((x) => x.fid === args.fid);
      if (!g) throw new Refused("EBADF", "the file was removed");
      return { bytes: g.bytes.slice(args.pos, args.pos + args.max) };
    }
    case "write": {
      const body = opts.body;
      if (args.mode === "replace") {
        if (!f) fileAt(args.path, body);
        else (f.bytes = body), f.rev++;
        const g = page.files.get(args.path);
        return { json: { fid: g.fid, rev: g.rev, size: g.bytes.length } };
      }
      const g = [...page.files.entries()].find(([, x]) => x.fid === args.fid);
      if (args.fid !== undefined && !g) throw new Refused("EBADF", "the file was replaced or removed");
      const x = g ? g[1] : f;
      if (args.mode === "append") {
        const out = new Uint8Array(x.bytes.length + body.length);
        out.set(x.bytes), out.set(body, x.bytes.length);
        x.bytes = out, x.rev++;
        return { json: { fid: x.fid, rev: x.rev, size: out.length } };
      }
      if (x.rev !== args.rev) throw new Refused("ECONFLICT", `${args.path}: changed elsewhere`);
      const out = new Uint8Array(Math.max(x.bytes.length, args.pos + body.length));
      out.set(x.bytes), out.set(body, args.pos);
      x.bytes = out, x.rev++;
      return { json: { fid: x.fid, rev: x.rev, size: out.length } };
    }
    case "rename": {
      const g = page.files.get(args.from);
      page.files.delete(args.from);
      page.files.set(args.to, g);
      return { json: true };
    }
    case "remove":
      page.files.delete(args.path);
      return { json: true };
    case "mkdir":
      page.folders.add(args.path);
      return { json: true };
    case "access":
      return { json: true };
  }
  throw new Refused("EINVAL", "unknown op " + op);
}
class Stopped extends Error {}
shim.mediate({ request }, () => {
  throw new Stopped("KeyboardInterrupt");
});
const text = (p) => dec.decode(page.files.get(p)?.bytes ?? new Uint8Array(0));
const raised = (f) => {
  try {
    f();
    return null;
  } catch (e) {
    return e;
  }
};

// ---------------------------------------------------------------- scratch vs the page
{
  page.log.length = 0;
  shim.writeFileSync("/tmp/a", "x");
  shim.mkdirSync("/tmp/sub", { recursive: true });
  shim.writeFileSync("/tmp/sub/b", "y");
  shim.mkdirSync("/$pyjs", { recursive: true });
  shim.writeFileSync("/$pyjs/x", "z");
  ok(page.log.length === 0 && shim.readFileSync("/tmp/a", "utf8") === "x", "the exact scratch roots and their descendants stay local: nothing reaches the page");
  for (const p of ["/tmpx", "/tmp2", "/w/tmp", "/$pyjsx"]) {
    page.log.length = 0;
    shim.writeFileSync(p, "q");
    ok(page.log.join() === "write " + p && text(p) === "q", `${p} reaches the page`);
  }
}

// ---------------------------------------------------------------- reads
{
  fileAt("/w/r.txt", enc.encode("abcdef"));
  const fd = shim.openSync("/w/r.txt", 0);
  const b = new Uint8Array(3);
  shim.readSync(fd, b);
  ok(dec.decode(b) === "abc", "a read: the page's bytes");
  page.files.get("/w/r.txt").bytes = enc.encode("abcXYZ");
  page.log.length = 0;
  shim.readSync(fd, b);
  ok(dec.decode(b) === "XYZ" && page.log.join() === "read /w/r.txt", "a change between two reads of one descriptor is seen: the second read is its own request");
  ok(shim.readFileSync("/w/r.txt", "utf8") === "abcXYZ", "readFileSync reads the file as it is now");
  shim.closeSync(fd);
}

// ---------------------------------------------------------------- creates and truncations are changes
{
  fileAt("/w/t.txt", enc.encode("keep"));
  page.refuse.add("openw");
  const e = raised(() => shim.openSync("/w/t.txt", 1 | 512)); // O_WRONLY | O_TRUNC
  ok(e?.name === "PermissionDenied" && e.code === "EACCES" && text("/w/t.txt") === "keep", "a truncation to zero bytes refused: PermissionError, and the page's bytes unchanged");
  const e2 = raised(() => shim.onceOpen("/w/new.txt", false));
  ok(e2?.code === "EACCES" && !page.files.has("/w/new.txt"), "a create refused: nothing created");
  page.refuse.delete("openw");
}

// ---------------------------------------------------------------- concurrent changes
{
  fileAt("/w/c.txt", enc.encode("12345"));
  const fd = shim.openSync("/w/c.txt", 2); // O_RDWR
  page.files.get("/w/c.txt").bytes = enc.encode("changed"), page.files.get("/w/c.txt").rev++;
  const e = raised(() => shim.writeSync(fd, enc.encode("AB")));
  ok(e?.code === "ESTALE" && text("/w/c.txt") === "changed", `a positional write over a stale revision: refused (ESTALE), the page's bytes unchanged (${e?.code})`);
  const e2 = raised(() => shim.writeSync(fd, enc.encode("AB")));
  ok(e2?.code === "ESTALE", "and again: the descriptor's revision didn't move on a refusal");
  shim.closeSync(fd);

  fileAt("/w/log.txt", enc.encode("a\n"));
  const ad = shim.openSync("/w/log.txt", 1 | 1024); // O_WRONLY | O_APPEND
  const g = page.files.get("/w/log.txt");
  g.bytes = enc.encode("a\nelsewhere\n"), g.rev++;
  shim.writeSync(ad, enc.encode("mine\n"));
  ok(text("/w/log.txt") === "a\nelsewhere\nmine\n", "an append keeps the bytes written elsewhere meanwhile and adds at the current end");
  fileAt("/w/log.txt", enc.encode("a new file"));
  const e3 = raised(() => shim.writeSync(ad, enc.encode("more\n")));
  ok(e3?.code === "EBADF" && text("/w/log.txt") === "a new file", "an append through a descriptor whose file was replaced: refused (EBADF), nothing changes");
  shim.closeSync(ad);
}

// ---------------------------------------------------------------- a descriptor's metadata is its own file's
// (fstat and lseek(SEEK_END) on a descriptor whose file was replaced at its path: refused (EBADF), as a read is; never
// the replacement's size or inode)
{
  fileAt("/w/s.txt", enc.encode("abc"));
  const fd = shim.openSync("/w/s.txt", 0);
  const st = shim.fstatSync(fd);
  ok(st.size === 3 && shim.seekFd(fd, 0, 2) === 3, "fstat and SEEK_END of an open file: its size");
  fileAt("/w/s.txt", enc.encode("twelve bytes"));
  const ef = raised(() => shim.fstatSync(fd)), es = raised(() => shim.seekFd(fd, 0, 2));
  ok(ef?.code === "EBADF" && es?.code === "EBADF", `fstat and SEEK_END after the file was replaced at its path: EBADF, not the replacement's metadata (${ef?.code}, ${es?.code})`);
  ok(shim.seekFd(fd, 1, 0) === 1, "a seek that needs no metadata still works");
  shim.closeSync(fd);
}

// (removed since: EBADF too, as a read on it is, never the ENOENT of its path)
{
  fileAt("/w/u.txt", enc.encode("abc"));
  const fd = shim.openSync("/w/u.txt", 0);
  page.files.delete("/w/u.txt");
  const ef = raised(() => shim.fstatSync(fd)), es = raised(() => shim.seekFd(fd, 0, 2)), er = raised(() => shim.readSync(fd, new Uint8Array(1)));
  ok(ef?.code === "EBADF" && es?.code === "EBADF" && er?.code === "EBADF", `fstat, SEEK_END and read after the file was removed: EBADF (${ef?.code}, ${es?.code}, ${er?.code})`);
  shim.closeSync(fd);
}

// ---------------------------------------------------------------- an empty write asks nothing and moves nothing
{
  fileAt("/w/e.txt", enc.encode("abc"));
  const before = page.files.get("/w/e.txt").rev;
  const fd = shim.openSync("/w/e.txt", 2 | 1024);
  shim.seekFd(fd, 1, 0);
  const n0 = page.log.length;
  const n = shim.writeSync(fd, new Uint8Array(0));
  ok(n === 0 && page.log.length === n0, `an empty append: 0, and no request to the page (${page.log.slice(n0).join(", ")})`);
  ok(shim.seekFd(fd, 0, 1) === 1 && dec.decode(shim.readFd(fd, 1)) === "b", "…its cursor unmoved: the next read is b");
  shim.closeSync(fd);
  const fw = shim.openSync("/w/e.txt", 1);
  shim.seekFd(fw, 1000000, 0);
  const n1 = page.log.length;
  ok(shim.writeSync(fw, new Uint8Array(0)) === 0 && page.log.length === n1 && page.files.get("/w/e.txt").bytes.length === 3 && page.files.get("/w/e.txt").rev === before, "an empty write past the end: 0, no request, size and revision unchanged");
  shim.closeSync(fw);
}

// ---------------------------------------------------------------- os.utime: session-local, until the page's mtime moves
// (a folder os.utime set back, then a module added to it elsewhere: its mtime is the page's again, as a POSIX folder's
// after a change, so the import search, which keeps a folder's listing while its mtime stays, sees the module (#5381))
{
  page.folders.add("/w/u");
  page.mtimes.set("/w/u", 5000);
  shim.utimesMs("/w/u", 1000, 1000);
  ok(shim.statSync("/w/u").mtimeMs === 1000 && shim.statSync("/w/u").atimeMs === 1000, "os.utime on a page folder: its times, session-local");
  page.mtimes.set("/w/u", 9000);
  ok(shim.statSync("/w/u").mtimeMs === 9000 && shim.statSync("/w/u").atimeMs === 1000, "…a name added since (the page's mtime moved): the page's mtime again, the access time kept");
  page.mtimes.set("/w/u", 5000);
  ok(shim.statSync("/w/u").mtimeMs === 5000, "…and os.utime's time is gone for good");
  fileAt("/w/u.txt", enc.encode("u"));
  shim.utimesMs("/w/u.txt", 2000, 2000);
  ok(shim.statSync("/w/u.txt").mtimeMs === 2000, "os.utime on a page file: its time");
  page.files.delete("/w/u.txt");
  fileAt("/w/u.txt", enc.encode("another"));
  ok(shim.statSync("/w/u.txt").mtimeMs === 1 && shim.statSync("/w/u.txt").atimeMs === 1, "…another file at its path since: the page's times, not the first file's");
}

// (os.utime's times go with a rename, as a POSIX rename keeps a file's times, there and back, though the page gives it
// another fid and mtime at each path (the Codex review of #10434, round 2))
{
  fileAt("/w/item.txt", enc.encode("i"));
  shim.utimesMs("/w/item.txt", 10000, 20000);
  const moveTo = (a, b) => {
    shim.renameSync(a, b);
    const f = page.files.get(b);
    f.fid = "f" + nextFid++;
    page.mtimes.set(b, 7000);
  };
  moveTo("/w/item.txt", "/w/moved.txt");
  const sm = shim.statSync("/w/moved.txt");
  ok(sm.atimeMs === 10000 && sm.mtimeMs === 20000, `os.utime's times, renamed: kept (${sm.atimeMs}, ${sm.mtimeMs})`);
  moveTo("/w/moved.txt", "/w/item.txt");
  const si = shim.statSync("/w/item.txt");
  ok(si.atimeMs === 10000 && si.mtimeMs === 20000, `…renamed back: kept (${si.atimeMs}, ${si.mtimeMs})`);
  page.mtimes.set("/w/item.txt", 8000);
  ok(shim.statSync("/w/item.txt").mtimeMs === 8000, "…changed since: the page's mtime");
  // (the name renamed over has none of its own left)
  fileAt("/w/o.txt", enc.encode("o"));
  shim.utimesMs("/w/o.txt", 3000, 3000);
  fileAt("/w/p.txt", enc.encode("p"));
  moveTo("/w/p.txt", "/w/o.txt");
  ok(shim.statSync("/w/o.txt").mtimeMs === 7000, "a file renamed over one os.utime set: its own times, not the one it replaced");
  // (changed after os.utime and renamed with no stat between, as shutil.copy2, an append, then a rename: the change
  // ended os.utime's mtime before the rename, so the new name has the page's (the Codex narrow review of #10434))
  fileAt("/w/draft.txt", enc.encode("template"));
  shim.utimesMs("/w/draft.txt", 1000, 1000);
  page.mtimes.set("/w/draft.txt", 5000);
  moveTo("/w/draft.txt", "/w/report.txt");
  const sr = shim.statSync("/w/report.txt");
  ok(sr.mtimeMs === 7000 && sr.atimeMs === 1000, `changed after os.utime, then renamed: the page's mtime (${sr.mtimeMs}), os.utime's access time (${sr.atimeMs})`);
}

// ---------------------------------------------------------------- chmod and utime: the page's write check first (#5440)
{
  fileAt("/w/meta.txt", enc.encode("m"));
  const st0 = shim.statSync("/w/meta.txt");
  page.refuse.add("access");
  page.log.length = 0;
  const e = raised(() => shim.utimesMs("/w/meta.txt", 42000, 42000));
  ok(e?.code === "EACCES" && e?.name === "PermissionDenied" && page.log.join() === "stat /w/meta.txt,access /w/meta.txt", "a utime on a page's path the page refuses: EACCES, asked of the page");
  const e2 = raised(() => shim.chmodSync("/w/meta.txt", 0o600));
  ok(e2?.code === "EACCES" && e2?.name === "PermissionDenied", "a chmod on a page's path the page refuses: EACCES");
  const st1 = shim.statSync("/w/meta.txt");
  ok(st1.mtimeMs === st0.mtimeMs && st1.atimeMs === st0.atimeMs && st1.mode === st0.mode, "refused, neither the times nor the mode change");
  const e3 = raised(() => shim.utimesMs("/w/missing.txt", 1, 1));
  ok(e3?.code === "ENOENT", "a missing path: ENOENT before the write check");
  page.refuse.delete("access");
  page.log.length = 0;
  shim.utimesMs("/w/meta.txt", 42000, 43000);
  shim.chmodSync("/w/meta.txt", 0o600);
  const st2 = shim.statSync("/w/meta.txt");
  ok(st2.atimeMs === 42000 && st2.mtimeMs === 43000 && (st2.mode & 0o7777) === 0o600 && page.log.filter((x) => x.startsWith("access")).length === 2, "allowed: each asked of the page, then seen by stat");
  page.refuse.add("access");
  ok(raised(() => shim.chmodSync("/tmp/a", 0o600)) === null && (shim.statSync("/tmp/a").mode & 0o7777) === 0o600, "scratch: chmod-ed locally, the page not asked");
  page.refuse.delete("access");
}

// ---------------------------------------------------------------- renames, persistence, mounts, Stop
{
  fileAt("/w/m.txt", enc.encode("m"));
  page.refuse.add("rename");
  const e = raised(() => shim.renameSync("/w/m.txt", "/w/n.txt"));
  ok(e?.code === "EACCES" && page.files.has("/w/m.txt") && !page.files.has("/w/n.txt"), "a refused rename moves nothing");
  page.refuse.delete("rename");
  page.log.length = 0;
  shim.renameSync("/w/m.txt", "/w/n.txt");
  ok(page.log.join() === "rename /w/m.txt" && page.files.has("/w/n.txt"), "a rename is one request");
  ok(raised(() => shim.renameSync("/w/n.txt", "/tmp/n"))?.code === "EXDEV", "a rename between the workspace and scratch: EXDEV");

  const e2 = raised(() => {
    shim.writeFileSync("/w/p.txt", "before");
    throw new Error("the program's own error");
  });
  ok(e2?.message === "the program's own error" && text("/w/p.txt") === "before", "a write before an exception persists");
  ok(/can't be mounted/.test(raised(() => shim.mount([["/w/x", { url: "u", sha256: "0", size: 0 }]]))?.message ?? ""), "mounts are refused");

  page.cancelled = true;
  const e3 = raised(() => shim.readFileSync("/w/p.txt"));
  ok(e3 instanceof Stopped, "a Stop on the channel ends the program by the runner's cancel, never an ordinary error");
  ok(raised(() => shim.existsSync("/w/p.txt")) instanceof Stopped, "even where a missing file would be a quiet false");
}

console.log(failures ? `${failures} FAILED` : "all ok");
process.exit(failures ? 1 : 0);
