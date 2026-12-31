import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { pathJoin } from "../src/compile";
import { libOnDisk } from "../src/notebook-run";
import { fromFolder } from "../src/runtime/modules";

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
  assert.equal(w("D:\\work", "a\\..\\b.txt"), "D:\\work/a\\..\\b.txt");
  assert.equal(w("D:\\", "b.txt"), "D:/b.txt");
  assert.equal(w("D:\\work", "\\a\\b.txt"), "D:\\a\\b.txt");
  assert.equal(w("D:\\work", "/a/b.txt"), "D:/a/b.txt");
  assert.equal(w("\\\\server\\share\\work", "\\b.txt"), "\\\\server\\share\\b.txt");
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
  const real = (p) => {
    if (typeof p !== "string") return p;
    if (/^C:[\\\\/]/.test(p)) return top + "/" + p.slice(3).replace(/\\\\/g, "/");
    if (/[\\\\/][A-Za-z]:[\\\\/]/.test(p)) throw Object.assign(new Error("ENOENT: no such file or directory, '" + p + "'"), { code: "ENOENT", errno: -2 });
    return p;
  };
  for (const k of ["openSync", "statSync", "lstatSync", "readFileSync", "writeFileSync", "existsSync", "readdirSync", "accessSync"]) { const f = fs[k]; fs[k] = (p, ...a) => f.call(fs, real(p), ...a); }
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
    const r = run(d, ["-c", code], { SB_DRIVE: d });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "['One', 'two', 'three', 'four']");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

// (a notebook's current folder is its own, whatever folder the command starts in)
test("Windows: a notebook writes, adds to and reads a file in its own folder, and one by its whole path", () => {
  const d = folder();
  try {
    writeFileSync(path.join(d, "preload.cjs"), DRIVE);
    mkdirSync(path.join(d, "nb"));
    const whole = process.platform === "win32" ? path.join(d, "whole.txt") : "C:\\whole.txt";
    const cell = (p: string) => ({
      cell_type: "code", metadata: {}, outputs: [], execution_count: null,
      source: `with open(${JSON.stringify(p)}, "w") as f:\n    f.write("one\\n")\nwith open(${JSON.stringify(p)}, "a") as f:\n    f.write("two\\n")\nprint(open(${JSON.stringify(p)}).read().split())`,
    });
    writeFileSync(path.join(d, "nb", "f.ipynb"), JSON.stringify({ cells: [cell("here.txt"), cell(whole)], metadata: {}, nbformat: 4, nbformat_minor: 5 }));
    const r = run(d, ["notebook", "run", path.join("nb", "f.ipynb"), "--json"], { SB_DRIVE: d });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.stdout.split("['one', 'two']").length - 1, 2, r.stdout);
    for (const f of [path.join(d, "nb", "here.txt"), path.join(d, "whole.txt")]) assert.equal(readFileSync(f, "utf8").replace(/\r\n/g, "\n"), "one\ntwo\n", f);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
