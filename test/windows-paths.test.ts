import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { pathJoin } from "../src/compile";
import { libOnDisk } from "../src/notebook-run";
import { fromFolder, windowsFullPath } from "../src/runtime/modules";

// Windows: the runtime's virtual paths ("/$pyjs/lib/...", the embedded library and the packages' mounts) are POSIX
// paths everywhere, and only a real file's path is joined by the system's path.join, path.win32's there.  Joined by
// path.win32.join, "/$pyjs/lib" + "fractions.py" became "\$pyjs\lib\fractions.py", which no lookup finds: every
// import from the embedded library failed, a folder of the user's with a library package's name was taken for a
// namespace package instead, and --sage's startup import raised as an unhandled rejection.

// (path.join as Windows' acts on the runtime's paths, on any host: a virtual path it joins with backslashes, as
// path.win32.join does; a real one with this host's own join, as Windows' join does Windows paths (on Windows they are
// the same function).  path.posix is kept as the host has it, copied first: on a POSIX host it is path itself, whose
// join is replaced.  The library embedded as the single-file build embeds it, globalThis.__PYJS_LIB__, its files read
// from lib/; SB_DROP leaves one out)
const PRELOAD = `
const fs = require("fs"), path = require("path");
const lib = {};
const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? rel + "/" + e.name : e.name; if (e.isDirectory()) walk(path.join(d, e.name), r); else if (e.name.endsWith(".py")) lib[r] = fs.readFileSync(path.join(d, e.name), "utf8"); } };
walk(process.env.SB_LIB, "");
if (process.env.SB_DROP) delete lib[process.env.SB_DROP];
globalThis.__PYJS_LIB__ = lib;
const hostJoin = path.join;
path.posix = Object.freeze({ ...path.posix });
path.join = (...parts) => (typeof parts[0] === "string" && parts[0].startsWith("/$pyjs") ? path.win32.join(...parts) : hostJoin(...parts));
`;
const CLI = path.join(__dirname, "../src/cli.js");
const LIB = path.join(__dirname, "../../lib");
// (the rows named "Windows:" run in the finished program that SAGEBRUSH_PROGRAM names, on Windows itself: scripts/test-bun-exe.mjs)
const PROGRAM = process.platform === "win32" ? process.env.SAGEBRUSH_PROGRAM : undefined;
const started = (d: string): [string, string[]] => (PROGRAM ? [PROGRAM, []] : [process.execPath, ["-r", path.join(d, "preload.cjs"), CLI]]);

// A folder for the program: nsdemo/ a namespace package of the user's, json/ a folder with a library package's name
function folder() {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), "sb-winpaths-")));
  writeFileSync(path.join(d, "preload.cjs"), PRELOAD);
  mkdirSync(path.join(d, "nsdemo"));
  writeFileSync(path.join(d, "nsdemo", "m.py"), "X = 7\n");
  mkdirSync(path.join(d, "json"));
  writeFileSync(path.join(d, "json", "other.py"), "Y = 1\n");
  return d;
}
const run = (d: string, args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, ["-r", path.join(d, "preload.cjs"), CLI, ...args], { cwd: d, encoding: "utf8", timeout: 180_000, env: { ...process.env, SB_LIB: LIB, ...env } });

test("pathJoin: a virtual path is joined as POSIX, a real one by the system's join (Windows' here, forced)", () => {
  // (the module object compile.ts calls through: an import's namespace object can't be written to)
  const p = require("node:path");
  const saved = { join: p.join, posix: p.posix, sep: p.sep };
  try {
    // (path.posix as the host has it, copied first: on a POSIX host it is path itself, whose join is replaced)
    p.posix = Object.freeze({ ...p.posix });
    p.join = p.win32.join;
    p.sep = p.win32.sep;
    // (an embedded module, a package's __init__, an optional set's mount)
    assert.equal(pathJoin("/$pyjs/lib", "fractions.py"), "/$pyjs/lib/fractions.py");
    assert.equal(pathJoin("/$pyjs/lib", "json", "__init__.py"), "/$pyjs/lib/json/__init__.py");
    assert.equal(pathJoin("/$pyjs/optional", "S1", "pkg", "mod/sub.py"), "/$pyjs/optional/S1/pkg/mod/sub.py");
    // (a folder of the user's: a namespace package's portion, the system's path)
    assert.equal(pathJoin("C:\\Users\\u\\proj", "nsdemo"), "C:\\Users\\u\\proj\\nsdemo");
    // (a name that only starts like the virtual root is a real path)
    assert.equal(pathJoin("/$pyjsx", "a.py"), "\\$pyjsx\\a.py");
  } finally {
    p.join = saved.join;
    p.posix = saved.posix;
    p.sep = saved.sep;
  }
});

test("Windows' join: an embedded module, a library package (not a user's folder of its name), a namespace portion", () => {
  const d = folder();
  try {
    let r = run(d, ["-c", "import fractions; print(fractions.Fraction(1, 3))"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "1/3");
    // (json/ here has no __init__.py: the library's json package comes first, as a namespace portion only counts
    // when no module or package of the name is found anywhere on sys.path)
    r = run(d, ["-c", "import json; print(json.__file__, json.dumps([1]))"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "/$pyjs/lib/json/__init__.py [1]");
    r = run(d, ["-c", "import nsdemo.m; print(nsdemo.m.X, nsdemo.__file__, len(nsdemo.__path__))"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "7 None 1");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("--sage under Windows' join: the startup import works; when it raises, a traceback and exit status 1", () => {
  const d = folder();
  try {
    let r = run(d, ["--sage", "-c", "print(2 + 3)"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "5");
    // (sage_all left out of the library: the startup's ModuleNotFoundError is reported as a program's exception is,
    // never an unhandled rejection, and the program doesn't run)
    r = run(d, ["--sage", "-c", "print('ran')"], { SB_DROP: "sage_all.py" });
    assert.equal(r.status, 1);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, /^Traceback \(most recent call last\):\n/);
    assert.match(r.stderr, /ModuleNotFoundError: No module named 'sage_all'\n$/);
    assert.doesNotMatch(r.stderr, /Unhandled|\[object Object\]|Node\.js v/);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

// `notebook run --confine` from a build that reads the library from disk: its folder is one of the run's roots.  It
// was told from the embedded library's virtual folder by a leading "/", which a Windows folder ("C:\...") hasn't.
test("libOnDisk: a library folder of any form is on disk; the embedded library's virtual folder is not", () => {
  const same = (p: string) => p;
  assert.equal(libOnDisk("C:\\Users\\u\\sagebrush\\lib", same), "C:\\Users\\u\\sagebrush\\lib");
  assert.equal(libOnDisk("/home/u/sagebrush/lib", same), "/home/u/sagebrush/lib");
  assert.equal(libOnDisk("/$pyjs/lib", same), null);
  // (this build's own: lib/ on disk, its real path)
  assert.equal(libOnDisk(), realpathSync(LIB));
});

// (--confine's path checks are POSIX paths' so far: on Windows it refuses up front, and this row waits for that,
// https://github.com/sagemathinc/sagebrush/issues/1667)
const UNSUPPORTED = /--confine is not supported on Windows yet: https:\/\/github\.com\/sagemathinc\/sagebrush\/issues\/1667/;
function confinedRun(preload?: string) {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), "sb-winpaths-nb-")));
  try {
    const cell = { cell_type: "code", metadata: {}, outputs: [], execution_count: null, source: "import fractions\nprint(fractions.Fraction(1, 3))" };
    writeFileSync(path.join(d, "f.ipynb"), JSON.stringify({ cells: [cell], metadata: {}, nbformat: 4, nbformat_minor: 5 }));
    if (preload !== undefined) writeFileSync(path.join(d, "platform.cjs"), preload);
    const pre = preload !== undefined ? ["-r", path.join(d, "platform.cjs")] : [];
    return spawnSync(process.execPath, [...pre, CLI, "notebook", "run", "f.ipynb", "--json", "--confine", d], { cwd: d, encoding: "utf8", timeout: 180_000 });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}
test("notebook run --confine from a source build: the notebook imports from the library on disk (on Windows: refused up front)", () => {
  const r = confinedRun();
  if (process.platform === "win32") {
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, UNSUPPORTED);
    return;
  }
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(JSON.stringify(JSON.parse(r.stdout)), /1\/3/);
});
test("notebook run --confine where the platform is win32: refused before anything is read or run, status 2", () => {
  const r = confinedRun('Object.defineProperty(process, "platform", { value: "win32" });\n');
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, UNSUPPORTED);
  assert.equal(r.stdout, "");
});

test("a path seen from a folder: on Windows a drive's or a share's is whole, elsewhere one that begins with /", () => {
  const w = (base: string, p: string) => fromFolder(base, p, true), other = (base: string, p: string) => fromFolder(base, p, false);
  for (const p of ["C:\\a\\b.txt", "c:/a/b.txt", "D:\\", "\\\\server\\share\\b.txt", "//server/share/b.txt", "\\\\.\\NUL", "\\\\?\\C:\\a", "C:b.txt"]) assert.equal(w("D:\\work", p), p);
  assert.equal(w("D:\\work", "b.txt"), "D:\\work/b.txt");
  assert.equal(w("D:\\work", "d:b.txt"), "D:\\work/b.txt");
  assert.equal(w("D:\\work", "D:"), "D:\\work");
  assert.equal(w("\\\\?\\D:\\work", "D:a/b.txt"), "\\\\?\\D:\\work\\a\\b.txt");
  assert.equal(w("D:\\work", "a\\..\\b.txt"), "D:\\work/a\\..\\b.txt");
  assert.equal(w("D:\\", "b.txt"), "D:/b.txt");
  assert.equal(w("D:\\work", "\\a\\b.txt"), "D:\\a\\b.txt");
  assert.equal(w("D:\\work", "/a/b.txt"), "D:/a/b.txt");
  assert.equal(w("\\\\server\\share\\work", "\\b.txt"), "\\\\server\\share\\b.txt");
  assert.equal(w("\\\\?\\UNC\\server\\share\\work", "\\b.txt"), "\\\\?\\UNC\\server\\share\\b.txt");
  assert.equal(w("\\\\?\\C:\\work", "\\b.txt"), "\\\\?\\C:\\b.txt");
  assert.equal(w("\\\\?\\UNC\\server\\share\\work", "..\\..\\b.txt"), "\\\\?\\UNC\\server\\share\\b.txt");
  assert.equal(w("\\\\?\\UNC\\server\\share", "a/b.txt"), "\\\\?\\UNC\\server\\share\\a\\b.txt");
  assert.equal(w("\\\\?\\C:\\work", "/a/b.txt"), "\\\\?\\C:\\a\\b.txt");
  assert.equal(w("\\\\?\\C:\\", "..\\b.txt"), "\\\\?\\C:\\b.txt");
  assert.equal(w("\\\\?\\C:\\work", "a/../b.txt"), "\\\\?\\C:\\work\\b.txt");
  assert.equal(other("/work", "/a/b.txt"), "/a/b.txt");
  assert.equal(other("/", "b.txt"), "/b.txt");
  assert.equal(other("/work", "link/../b.txt/"), "/work/link/../b.txt/");
  // (letters of a name there)
  assert.equal(other("/work", "C:\\a"), "/work/C:\\a");
  assert.equal(other("/work", "\\a"), "/work/\\a");
});

// (Windows' file system as a program meets it, on any host: "C:\..." is the folder SB_DRIVE, and a path with a drive in its
// middle is no path. On Windows itself the system's own)
const DRIVE = `
if (process.platform !== "win32") {
  const fs = require("fs"), top = process.env.SB_DRIVE;
  // (the errors have Windows' numbers, libuv's own; the others node gives here are Linux's)
  const UV = { EPERM: -4048, ENOENT: -4058, EACCES: -4092, EEXIST: -4075, ENOTDIR: -4052, EISDIR: -4068, EINVAL: -4071, ENOTEMPTY: -4051, EBADF: -4083, EIO: -4070, EBUSY: -4082, ENOTSUP: -4049 };
  const numbered = (f) => (...a) => { try { return f(...a); } catch (e) { if (e && UV[e.code]) e.errno = UV[e.code]; throw e; } };
  const real = (p) => {
    if (typeof p !== "string") return p;
    if (/^C:[\\\\/]/.test(p)) return top + "/" + p.slice(3).replace(/\\\\/g, "/");
    if (/[\\\\/][A-Za-z]:[\\\\/]/.test(p)) throw Object.assign(new Error("ENOENT: no such file or directory, '" + p + "'"), { code: "ENOENT", errno: -2 });
    // (a name seen from the program's current folder, where the row has one)
    return process.env.SB_CWD && !p.startsWith("/") ? p.replace(/\\\\/g, "/") : p;
  };
  const raw = { ...fs };
  // (made while the old one is there, so that it can't get its number)
  const another = (p) => { raw.writeFileSync(top + "/another", "another's"); raw.renameSync(top + "/another", real(p)); };
  let pair = null, removed = false;
  // (what a disk or another program may do: a name with sb-eio in it can't be read, one with sb-late is made after lstat looked, one
  // with sb-shut may not be looked at)
  const asked = (k, p) => {
    const no = (code) => { throw Object.assign(new Error(code), { code, errno: UV[code] }); };
    if (typeof p !== "string") return;
    if (p.includes("sb-eio") && k !== "openSync") no("EIO");
    if (k === "lstatSync" && p.includes("sb-late")) no("ENOENT");
    if (k === "lstatSync" && p.includes("sb-shut")) no("EPERM");
    // (os.rename's new name, pair[1], says what goes on beside it. Removing a name of a read-only file takes the mark from it, as
    // it may on Windows)
    if (k === "readdirSync") pair = null;
    if (pair === null) return;
    const [a, b] = pair, on = (what) => b.includes(what);
    if (k === "unlinkSync" && p === a) {
      if (!(raw.lstatSync(real(a)).mode & 0o200)) raw.chmodSync(real(a), 0o644);
      if (on("target-gone")) raw.unlinkSync(real(b));
      if (on("source-late")) another(a);
      if (on("target-gone") || on("both-held") || on("old-held") || on("source-late")) no("EBUSY");
      removed = true;
    }
    if (k === "unlinkSync" && p === b && on("both-held")) no("EIO");
    if (k === "lstatSync" && p === b && removed && on("target-new")) { removed = false; another(b); }
    if (k === "chmodSync" && p === b && on("chmod-no")) no("EPERM");
    if (k === "lstatSync" && p === a && on("look-")) { pair = null; if (b.includes("look-EIO")) no("EIO"); raw.unlinkSync(real(a)); }
  };
  const back = (p) => (p === top ? "C:\\\\" : p.startsWith(top + "/") ? "C:\\\\" + p.slice(top.length + 1).replace(/[/]/g, "\\\\") : p);
  for (const k of ["openSync", "statSync", "lstatSync", "readFileSync", "writeFileSync", "existsSync", "readdirSync", "accessSync", "mkdirSync", "rmdirSync", "unlinkSync", "chmodSync", "utimesSync", "appendFileSync", "statfsSync"]) { const f = fs[k]; fs[k] = numbered((p, ...a) => (asked(k, p), f.call(fs, real(p), ...a))); }
  for (const k of ["closeSync", "fstatSync"]) { const f = fs[k]; fs[k] = numbered((...a) => f.call(fs, ...a)); }
  // (a descriptor of a name with fstat-EIO in it can't be looked at; C:\\\\closed has a letter for each time it is closed)
  const { openSync, fstatSync, closeSync } = fs, bad = new Set();
  // (Windows' own opens a folder that is there also to change or append to it: only a flag that would empty or newly make it refuses)
  const { O_TRUNC, O_EXCL } = fs.constants;
  const folderToo = (p, flags) => (typeof p === "string" && (flags === "r+" || (typeof flags === "number" && !(flags & (O_TRUNC | O_EXCL)))) && raw.statSync(real(p), { throwIfNoEntry: false })?.isDirectory() ? "r" : flags);
  fs.openSync = (p, flags, ...a) => { const fd = openSync(p, folderToo(p, flags), ...a); if (String(p).includes("fstat-EIO")) bad.add(fd); return fd; };
  fs.fstatSync = (fd, ...a) => { if (bad.has(fd)) throw Object.assign(new Error("EIO"), { code: "EIO", errno: UV.EIO }); return fstatSync(fd, ...a); };
  fs.closeSync = (fd) => { closeSync(fd); if (bad.delete(fd)) raw.appendFileSync(top + "/closed", "c"); };
  const { renameSync, realpathSync, linkSync, readlinkSync } = fs;
  fs.linkSync = numbered((a, b) => {
    for (const code of ["ENOTSUP", "EIO"]) if (b.includes("link-" + code)) throw Object.assign(new Error(code), { code, errno: UV[code] });
    linkSync.call(fs, real(a), real(b));
    [pair, removed] = [[a, b], false];
    if (b.includes("source-new")) another(a);
  });
  fs.readlinkSync = numbered((p) => back(readlinkSync.call(fs, real(p))));
  fs.renameSync = numbered((a, b) => renameSync.call(fs, real(a), real(b)));
  fs.realpathSync = Object.assign(numbered((p, ...a) => back(realpathSync(real(p), ...a))), { native: numbered((p, ...a) => back(realpathSync.native((asked("native", p), real(p)), ...a))) });
  if (process.env.SB_CWD) {
    const { chdir } = process;
    chdir(real(process.env.SB_CWD));
    let here = process.env.SB_CWD;
    process.cwd = () => here;
    process.chdir = numbered((p) => { chdir(real(p)); here = require("path").win32.resolve(here, p); });
    for (const k of ["HOME", "TMPDIR", "TEMP", "TMP"]) delete process.env[k];
    Object.assign(process.env, { TEMP: "C:\\\\base\\\\Temp", USERPROFILE: "C:\\\\Users\\\\ada", Path: "C:\\\\base\\\\tools;C:\\\\base\\\\more", PATHEXT: ".COM;.EXE" });
    delete process.env.PATH;
  }
  Object.defineProperty(process, "platform", { value: "win32" });
}
`;
test("Windows: a file is written, changed, added to and read by its whole path", () => {
  const d = folder();
  try {
    writeFileSync(path.join(d, "preload.cjs"), DRIVE);
    const at = process.platform === "win32" ? path.join(d, "said.txt") : "C:\\said.txt";
    const code = `p = ${JSON.stringify(at)}
with open(p, "w") as f:
    f.write("one\\n")
with open(p, "a") as f:
    f.write("two\\n")
with open(p, "r+b") as f:
    f.write(b"O")
open(p, "a").write("three\\n")
f = open(p, "a")
f.write("four\\n")
print(open(p).read().split())`;
    const [exe, first] = started(d);
    const r = spawnSync(exe, [...first, "-c", code], { cwd: d, encoding: "utf8", timeout: 180_000, env: { ...process.env, SB_LIB: LIB, SB_DRIVE: d } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "['One', 'two', 'three', 'four']");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

// os, os.path, pathlib, tempfile and shutil in a program on Windows, as Python 3.14's there.  Each row runs on Windows
// itself and on the stand-in; `base` is a new folder with Temp/, tools/ and work/ in it, "C:\\base" on the stand-in.
function onWindows(code: string, python?: string): string[] {
  const d = folder();
  try {
    writeFileSync(path.join(d, "preload.cjs"), DRIVE);
    for (const k of ["work", "Temp", "tools", "more"]) mkdirSync(path.join(d, "base", k), { recursive: true });
    // (a folder with a link in it to another: a junction on Windows, which needs no right of its own)
    for (const k of ["linked", "held"]) mkdirSync(path.join(d, "base", k));
    writeFileSync(path.join(d, "base", "held", "in.txt"), "in");
    symlinkSync(path.join(d, "base", "held"), path.join(d, "base", "linked", "l"), "junction");
    const real = process.platform === "win32", base = real ? path.join(d, "base") : "C:\\base";
    writeFileSync(path.join(d, "row.py"), code);
    const env: Record<string, string> = real
      ? { TEMP: `${base}\\Temp`, TMP: `${base}\\Temp`, USERPROFILE: "C:\\Users\\ada", PATH: `${base}\\tools;${base}\\more`, PATHEXT: ".COM;.EXE" }
      : { SB_DRIVE: d, SB_CWD: "C:\\base\\work" };
    // (one variable, whatever the case of its name)
    const outer = Object.fromEntries(Object.entries(process.env).filter(([k]) => !["TMPDIR", "HOME", ...Object.keys(env)].includes(k.toUpperCase())));
    const main = real ? path.join(d, "row.py") : "C:\\row.py";
    const [exe, first] = python ? [python, []] : started(d);
    const r = spawnSync(exe, [...first, main, base], { cwd: real ? path.join(d, "base", "work") : d, encoding: "utf8", timeout: 180_000, env: { ...outer, ...env } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    // (a temporary file still open when the program ends goes with it)
    assert.deepEqual(readdirSync(path.join(d, "base", "Temp")), []);
    return r.stdout.trim().split(/\r?\n/);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}

test("Windows: os and os.path answer as Python's there", () => {
  assert.deepEqual(onWindows(String.raw`import os, sys, os.path
print(os.name, [os.sep, os.altsep, os.pathsep, os.linesep, os.devnull, os.curdir, os.extsep])
print(os.path.__name__, sys.modules["os.path"] is os.path)
print(os.path.basename("C:\\a\\b.txt"), os.path.dirname("C:/a\\b.txt"), os.path.splitdrive(r"\\server\share\x"))
print(os.path.join("C:\\a", "b", "D:c"), os.path.join("C:\\a", "\\b"), os.path.isabs("\\a"), os.path.isabs("C:\\a"))
print(os.path.normpath("C:/a/./b/../c"), os.path.normcase("C:/A\u00c9"), os.path.relpath("C:\\a\\b", "C:\\a\\c"))
print(os.path.abspath("C:\\x"), os.path.abspath("C:/x/../y/"), os.path.abspath("nul"), os.path.abspath("C:\\x\\y. ."))
print(os.path.abspath("f") == sys.argv[1] + "\\work\\f", os.path.abspath(b"C:\\x\\..\\y"))
print(os.path.expanduser("~"), os.path.expanduser("~\\f"))
print(hasattr(os, "O_NOFOLLOW"), hasattr(os, "O_CLOEXEC"), os.O_CREAT, os.O_EXCL, os.O_BINARY)
import nt
print(nt.stat is os.stat, nt.O_BINARY)
try:
    import posix
except ModuleNotFoundError as e:
    print(e)`), [
    String.raw`nt ['\\', '/', ';', '\r\n', 'nul', '.', '.']`,
    "ntpath True",
    String.raw`b.txt C:/a ('\\\\server\\share', '\\x')`,
    String.raw`D:c C:\b False True`,
    String.raw`C:\a\c c:\a${"\u00e9"} ..\b`,
    String.raw`C:\x C:\y \\.\nul C:\x\y`,
    String.raw`True b'C:\\y'`,
    String.raw`C:\Users\ada C:\Users\ada\f`,
    "False False 256 1024 32768",
    "True 32768",
    "No module named 'posix'",
  ]);
});

test("Windows: os.environ takes a name in any case", () => {
  assert.deepEqual(onWindows(String.raw`import os
print(os.environ["path"] == os.environ["PATH"] == os.getenv("Path"), "PATH" in list(os.environ), "Path" in list(os.environ), "pAtH" in os.environ)
os.environ["Sb_Row"] = "1"
print(os.environ["SB_ROW"], os.getenv("sb_row"), os.environ.pop("sb_ROW"), os.getenv("SB_ROW", "none"))
try:
    os.environ["Sb_None"]
except KeyError as e:
    print(repr(e))
print(os.path.expandvars("%UserProfile%\\x"))`), ["True True False True", "1 1 1 none", "KeyError('Sb_None')", String.raw`C:\Users\ada\x`]);
});

test("Windows: files and folders through os, with Windows' errors", () => {
  assert.deepEqual(onWindows(String.raw`import os, sys, errno
base = sys.argv[1]
def said(f, *a):
    try:
        print("no error", f(*a))
    except OSError as e:
        print(type(e).__name__, e.errno, e.winerror, str(e).replace(base.replace("\\", "\\\\"), "BASE"))
os.makedirs("a\\b\\c")
os.makedirs(base + "\\work\\a\\b\\d")
print(sorted(os.listdir("a\\b")), os.path.isdir("a/b/c"), os.path.exists("a\\x"))
open("one", "w").write("1")
open("two", "w").write("2")
said(os.stat, base + "\\none")
said(os.listdir, base + "\\none")
said(os.stat, base + "\\none\\f")
said(os.mkdir, base + "\\work\\a")
said(os.rmdir, base + "\\work\\a")
said(os.rename, base + "\\work\\one", base + "\\work\\two")
said(open, base + "\\none")
said(os.open, base + "\\none", os.O_RDONLY)
said(open, base + "\\work")
said(open, base + "\\work\\a", "rb")
said(open, "a", "w")
said(open, "a", "r+")
said(os.open, "a", os.O_RDONLY)
try:
    with open("a", "w") as f:
        f.write("x")
except OSError as e:
    print(repr(e))
print(open("one").read(), open("two").read())
os.replace("one", "two")
print(open("two").read(), os.path.exists("one"))
os.rename("two", "three")
s = os.stat("three")
print(os.path.samefile("three", base + "/work/three"), s.st_size, s.st_mtime_ns // 10**9 == s[8], hasattr(s, "st_blocks"), s.st_birthtime > 0)
print(os.path.realpath("three") == os.path.realpath(base) + "\\work\\three")
fd = os.open("new", os.O_RDWR | os.O_CREAT | os.O_EXCL | os.O_BINARY)
os.write(fd, b"x\n")
os.close(fd)
print(open("new", "rb").read())
said(os.open, base + "\\work\\new", os.O_RDWR | os.O_CREAT | os.O_EXCL)
fd = os.open("new", os.O_WRONLY | os.O_APPEND)
os.write(fd, b"y")
os.close(fd)
print(open("new", "rb").read())
with open("opened", "x", opener=lambda p, fl: os.open(p, fl)) as f:
    f.write("z")
print(open("opened").read(), sorted(e.name for e in os.scandir(".")))
import pickle
e = OSError(2, "gone", "f", 3, "g")
print(e.winerror, e, pickle.loads(pickle.dumps(e)).winerror, OSError(2, "gone").winerror)
e = OSError(2, "no", "f", 5)
print(type(e).__name__, e.errno, e.args, e)
e = OSError(0, "no", None, 183)
print(type(e).__name__, e.errno, e.winerror, e.filename, e.args, e)
print([OSError(0, "", None, n).errno for n in (3, 17, 32, 87, 112, 267, 1, 99999)], OSError(2, "no", "f", None).winerror)`), [
    "['c', 'd'] True False",
    String.raw`FileNotFoundError 2 2 [WinError 2] The system cannot find the file specified: 'BASE\\none'`,
    String.raw`FileNotFoundError 2 3 [WinError 3] The system cannot find the path specified: 'BASE\\none'`,
    String.raw`FileNotFoundError 2 3 [WinError 3] The system cannot find the path specified: 'BASE\\none\\f'`,
    String.raw`FileExistsError 17 183 [WinError 183] Cannot create a file when that file already exists: 'BASE\\work\\a'`,
    String.raw`OSError 39 145 [WinError 145] The directory is not empty: 'BASE\\work\\a'`,
    String.raw`FileExistsError 17 183 [WinError 183] Cannot create a file when that file already exists: 'BASE\\work\\one' -> 'BASE\\work\\two'`,
    String.raw`FileNotFoundError 2 None [Errno 2] No such file or directory: 'BASE\\none'`,
    String.raw`FileNotFoundError 2 None [Errno 2] No such file or directory: 'BASE\\none'`,
    String.raw`PermissionError 13 None [Errno 13] Permission denied: 'BASE\\work'`,
    String.raw`PermissionError 13 None [Errno 13] Permission denied: 'BASE\\work\\a'`,
    "PermissionError 13 None [Errno 13] Permission denied: 'a'",
    "PermissionError 13 None [Errno 13] Permission denied: 'a'",
    "PermissionError 13 None [Errno 13] Permission denied: 'a'",
    "PermissionError(13, 'Permission denied')",
    "1 2",
    "1 False",
    "True 1 True False True",
    "True",
    String.raw`b'x\n'`,
    String.raw`FileExistsError 17 None [Errno 17] File exists: 'BASE\\work\\new'`,
    String.raw`b'x\ny'`,
    "z ['a', 'new', 'opened', 'three']",
    "3 [WinError 3] gone: 'f' -> 'g' 3 None",
    "PermissionError 13 (13, 'no') [WinError 5] no: 'f'",
    "FileExistsError 17 183 None (17, 'no', None, 183) [WinError 183] no",
    "[2, 18, 13, 22, 28, 20, 22, 22] None",
  ]);
});

test("Windows: pathlib, tempfile and shutil", () => {
  assert.deepEqual(onWindows(String.raw`import os, sys, pathlib, tempfile, shutil
from pathlib import Path
base = sys.argv[1]
p = Path("C:/a/b.txt")
print(type(p).__name__, p, p.parts, p.name, p.drive, p == Path("c:\\A\\B.TXT"), p.as_posix())
print(Path.home(), Path.cwd() == Path(base + "\\work"), isinstance(p, pathlib.PureWindowsPath))
d = Path(base + "/work/deep/er")
d.mkdir(parents=True)
(d / "f.txt").write_bytes(b"hi")
print([str(q.relative_to(base + "\\work")) for q in Path(base, "work").rglob("*.txt")], d.resolve() == Path(os.path.realpath(base), "work", "deep", "er"))
try:
    pathlib.PosixPath("a")
except pathlib.UnsupportedOperation as e:
    print(type(e).__name__)
print(tempfile.gettempdir() == base + "\\Temp")
with tempfile.TemporaryDirectory() as t:
    print(os.path.dirname(t) == base + "\\Temp", os.path.isdir(t))
    Path(t, "x").write_text("x")
print(os.path.exists(t))
with tempfile.NamedTemporaryFile() as f:
    f.write(b"abc")
    f.flush()
    print(os.path.dirname(f.name) == base + "\\Temp", os.path.getsize(f.name))
print(os.path.exists(f.name))
with tempfile.TemporaryFile("w+") as f:
    f.write("abc")
    f.seek(0)
    print(f.read())
fd, name = tempfile.mkstemp(".q")
os.close(fd)
print(name.endswith(".q"), os.path.exists(name))
os.unlink(name)
kept = tempfile.NamedTemporaryFile()
shutil.copytree(base + "\\work\\deep", base + "\\work\\copy")
print(open("copy\\er\\f.txt").read())
shutil.move("copy\\er\\f.txt", "moved.txt")
shutil.rmtree("copy")
print(sorted(os.listdir(".")), shutil.disk_usage(base + "\\work").total > 0)
Path(base, "tools", "sbtool.EXE").write_bytes(b"")
os.chmod(base + "\\tools\\sbtool.EXE", 0o755)
print((shutil.which("sbtool") or "").lower() == (base + "\\tools\\sbtool.EXE").lower(), shutil.which("sbnone"))
shutil.copytree(base + "\\linked", base + "\\work\\of links")
print(open("of links\\l\\in.txt").read(), os.path.islink("of links\\l"), os.path.islink(base + "\\linked\\l"))`), [
    String.raw`WindowsPath C:\a\b.txt ('C:\\', 'a', 'b.txt') b.txt C: True C:/a/b.txt`,
    String.raw`C:\Users\ada True True`,
    String.raw`['deep\\er\\f.txt'] True`,
    "UnsupportedOperation",
    "True",
    "True True",
    "False",
    "True 3",
    "False",
    "abc",
    "True True",
    "hi",
    "['deep', 'moved.txt'] True",
    "True None",
    "in False True",
  ]);
});

test("Windows: a temporary file is removed with its descriptor, never another file that has its name since", () => {
  assert.deepEqual(onWindows(String.raw`import os
flags = os.O_RDWR | os.O_CREAT | os.O_EXCL | os.O_TEMPORARY
def there():
    return sorted(n for n in os.listdir(".") if n in "ABCD")
fd = os.open("A", flags)
os.write(fd, b"old")
print(there())
os.close(fd)
print(there())
# (renamed, and a new file made under the first name: the new one stays, the old one goes under its new name)
fd = os.open("A", flags)
os.rename("A", "B")
open("A", "w").write("new")
os.close(fd)
print(there(), open("A").read())
# (the same with a removal in its place, and with os.replace)
fd = os.open("C", flags)
os.unlink("C")
open("C", "w").write("new C")
os.close(fd)
fd = os.open("D", flags)
os.replace("D", "A")
os.close(fd)
print(there(), open("C").read())`), ["['A']", "[]", "['A'] new", "['C'] new C"]);
});

test("Windows: os.rename keeps the file, its read-only mark and a folder's contents", () => {
  assert.deepEqual(onWindows(String.raw`import os, stat
open("one", "w").write("1")
os.chmod("one", stat.S_IREAD)
os.rename("one", "two")
print(sorted(n for n in os.listdir(".")), open("two").read(), bool(os.stat("two").st_mode & stat.S_IWRITE), os.stat("two").st_nlink)
os.chmod("two", stat.S_IWRITE | stat.S_IREAD)
os.rename("two", "TWO")
print(os.listdir("."))
os.mkdir("d")
open("d\\f", "w").write("f")
os.rename("d", "e")
os.mkdir("g")
for new in ("g", "TWO"):
    try:
        os.rename("e", new)
    except OSError as e:
        print(type(e).__name__, e.winerror)
print(open("e\\f").read(), open("TWO").read())`), ["['two'] 1 False 1", "['TWO']", "FileExistsError 183", "FileExistsError 183", "f 1"]);
});

test("Windows: a disk's fault, and a file another program makes during os.rename (the stand-in alone)", { skip: process.platform === "win32" }, () => {
  assert.deepEqual(onWindows(String.raw`import os, nt
def said(f, *a):
    try:
        print("no error", f(*a))
    except OSError as e:
        print(type(e).__name__, e.errno, e.winerror, e)
said(os.stat, "sb-eio")
said(os.listdir, "sb-eio")
said(nt._getfinalpathname, "C:\\base\\work\\sb-eio")
said(nt._findfirstfile, "C:\\base\\sb-eio\\x")
# (the descriptor closed once, and its number free again)
free = os.open("free", os.O_RDWR | os.O_CREAT)
os.close(free)
for more in (0, os.O_TEMPORARY):
    said(os.open, "fstat-EIO", os.O_RDWR | os.O_CREAT | more)
    print(open("C:\\closed").read(), os.path.exists("fstat-EIO"))
fd = os.open("free", os.O_RDWR)
print(fd == free)
os.close(fd)
open("one", "w").write("1")
for name in ("sb-late", "sb-shut"):
    open(name, "w").write("another's")
    said(os.rename, "one", name)
    print(open("one").read(), open(name).read())`), [
    "OSError 5 None [Errno 5] Input/output error: 'sb-eio'",
    "OSError 5 None [Errno 5] Input/output error: 'sb-eio'",
    String.raw`OSError 5 None [Errno 5] Input/output error: 'C:\\base\\work\\sb-eio'`,
    String.raw`OSError 5 None [Errno 5] Input/output error: 'C:\\base\\sb-eio\\x'`,
    "OSError 5 None [Errno 5] Input/output error: 'fstat-EIO'",
    "c True",
    "OSError 5 None [Errno 5] Input/output error: 'fstat-EIO'",
    "cc True",
    "True",
    "FileExistsError 17 183 [WinError 183] Cannot create a file when that file already exists: 'one' -> 'sb-late'",
    "1 another's",
    "PermissionError 13 5 [WinError 5] Access is denied: 'one' -> 'sb-shut'",
    "1 another's",
  ]);
});

test("a whole path as Windows writes it, from a folder on a drive, a share, or one that begins \\\\\\\\?\\\\", () => {
  const rows: [string, string, string][] = [
    [String.raw`C:\work`, "x", String.raw`C:\work\x`],
    [String.raw`C:\work`, "C:x", String.raw`C:\work\x`],
    [String.raw`C:\work`, "c:", String.raw`C:\work`],
    [String.raw`C:\work`, "/x/./y//z/..", String.raw`C:\x\y`],
    [String.raw`C:\work`, String.raw`..\..\..\x`, String.raw`C:\x`],
    [String.raw`C:\work`, "a./b...", String.raw`C:\work\a\b`],
    [String.raw`C:\work`, "a/", "C:\\work\\a\\"],
    [String.raw`C:\work`, "NUL", String.raw`\\.\NUL`],
    [String.raw`C:\work`, "nul.txt", String.raw`C:\work\nul.txt`],
    [String.raw`C:\work`, "/$pyjs/lib/../x.py", "/$pyjs/x.py"],
    [String.raw`\\server\share\work`, String.raw`..\..\x`, String.raw`\\server\share\x`],
    [String.raw`\\?\UNC\server\share\work`, String.raw`..\..\x`, String.raw`\\?\UNC\server\share\x`],
    [String.raw`\\?\UNC\server\share\work`, "/x", String.raw`\\?\UNC\server\share\x`],
    [String.raw`\\?\C:\work`, "/x", String.raw`\\?\C:\x`],
    [String.raw`\\?\C:\work`, String.raw`..\..\x`, String.raw`\\?\C:\x`],
    [String.raw`\\?\C:\work`, "c:x", String.raw`\\?\C:\work\x`],
    [String.raw`\\?\C:\work`, String.raw`C:\y`, String.raw`C:\y`],
    [String.raw`\\?\C:\work`, "nul", String.raw`\\.\nul`],
    [String.raw`\\?\C:\work`, String.raw`\\server\share\y`, String.raw`\\server\share\y`],
  ];
  for (const [base, p, whole] of rows) assert.equal(windowsFullPath(base, p), whole, `${p} from ${base}`);
});

const MOVE = String.raw`import os, stat
def names():
    out = []
    for n in sorted(os.listdir(".")):
        out.append((n, open(n).read(), "rw" if os.stat(n).st_mode & stat.S_IWRITE else "r"))
    # (both names of one file are looked at before either is changed)
    for n, _, _ in out:
        os.chmod(n, 0o644)
        os.remove(n)
    return out
def move(new, mode=0o444, there=None):
    open("one", "w").write("mine")
    os.chmod("one", mode)
    if there is not None:
        open(new, "w").write(there)
    try:
        os.rename("one", new)
        said = "moved"
    except OSError as e:
        said = "%s %s %s" % (type(e).__name__, e.errno, e.winerror)
    print(new, said, names())
`;
test("Windows: os.rename loses no file, whatever another program does beside it (the stand-in alone)", { skip: process.platform === "win32" }, () => {
  assert.deepEqual(onWindows(MOVE + String.raw`move("other")
for new in ("source-new", "source-late", "target-gone", "both-held", "old-held", "target-new", "chmod-no", "link-ENOTSUP", "link-EIO", "look-EIO", "look-gone"):
    move(new)
move("old-held", 0o644)`), [
    "other moved [('other', 'mine', 'r')]",
    "source-new moved [('one', \"another's\", 'rw'), ('source-new', 'mine', 'r')]",
    "source-late PermissionError 13 32 [('one', \"another's\", 'rw'), ('source-late', 'mine', 'r')]",
    "target-gone PermissionError 13 32 [('one', 'mine', 'r')]",
    "both-held PermissionError 13 32 [('both-held', 'mine', 'r'), ('one', 'mine', 'r')]",
    "old-held PermissionError 13 32 [('one', 'mine', 'r')]",
    "target-new moved [('target-new', \"another's\", 'rw')]",
    "chmod-no moved [('chmod-no', 'mine', 'rw')]",
    "link-ENOTSUP moved [('link-ENOTSUP', 'mine', 'r')]",
    "link-EIO OSError 5 None [('one', 'mine', 'r')]",
    "look-EIO OSError 5 None [('look-EIO', 'mine', 'r'), ('one', 'mine', 'r')]",
    "look-gone moved [('look-gone', 'mine', 'r')]",
    "old-held PermissionError 13 32 [('one', 'mine', 'rw')]",
  ]);
});

// (asked of the folder itself: a Mac's disk usually takes ONE for one, and has no two such files to keep apart)
const oneCase = (): string | false => {
  const d = folder();
  try {
    writeFileSync(path.join(d, "one"), "");
    return existsSync(path.join(d, "ONE")) && "this folder doesn't tell ONE from one: no two files to keep apart";
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
test("Windows: os.rename of one to ONE where these are two files (the stand-in alone)", { skip: process.platform === "win32" || oneCase() }, () => {
  assert.deepEqual(onWindows(MOVE + String.raw`move("ONE", there="another's")`), [
    "ONE FileExistsError 17 183 [('ONE', \"another's\", 'rw'), ('one', 'mine', 'r')]",
  ]);
});

// (each way of opening a folder: what Python itself says there, asked too on Windows, where one is installed)
const FOLDER = String.raw`import os
def said(f, *a, **k):
    try:
        print("no error", f(*a, **k))
    except OSError as e:
        print(type(e).__name__, e.errno, e.winerror, e)
# (the number the next descriptor gets: the same afterwards, if each of these is closed again)
def number():
    fd = os.open("b", os.O_RDWR | os.O_CREAT)
    os.close(fd)
    return fd
first = number()
os.mkdir("a")
for mode in ("r", "rb", "r+", "rb+", "w", "wb", "w+", "a", "ab", "a+", "ab+", "x", "x+"):
    said(open, "a", mode)
for mode in ("rb", "rb+", "wb", "ab"):
    said(open, "a", mode, buffering=0)
for flags in (os.O_RDONLY, os.O_WRONLY, os.O_RDWR, os.O_RDWR | os.O_APPEND, os.O_RDWR | os.O_CREAT, os.O_RDWR | os.O_CREAT | os.O_EXCL):
    said(os.open, "a", flags)
said(open, "a", "r+", opener=lambda p, fl: os.open(p, fl))
for mode in ("w", "a", "wb", "ab"):
    try:
        open("a", mode).write(b"x" if "b" in mode else "x")
        print("no error")
    except OSError as e:
        print(type(e).__name__, e.errno, e.winerror, e)
os.rmdir("a")
print(number() == first, os.listdir("."))`;
test("Windows: a folder is opened by no mode of open() or os.open, and none leaves it open", () => {
  const no = "PermissionError 13 None [Errno 13] Permission denied: 'a'", there = "FileExistsError 17 None [Errno 17] File exists: 'a'";
  const want = [...Array(11).fill(no), there, there, ...Array(4).fill(no), ...Array(5).fill(no), there, no, ...Array(4).fill(no), "True ['b']"];
  assert.deepEqual(onWindows(FOLDER), want);
  if (process.platform !== "win32") return;
  const py = spawnSync("python", ["-c", "import sys; print(sys.implementation.name, sys.executable)"], { encoding: "utf8" });
  const exe = /^cpython (.+?)\r?\n/.exec(py.stdout ?? "")?.[1];
  if (exe) assert.deepEqual(onWindows(FOLDER, exe), want, "CPython's own answers");
  else assert.ok(!process.env.CI, "no CPython here to compare with");
});
