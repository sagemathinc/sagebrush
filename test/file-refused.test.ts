import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// What open(), files over descriptors, os.truncate and tempfile leave on disk when a call is refused, who closes a
// descriptor, and where a file over one stands, in the CLI and with the web build's file system (test/shim_fs.mjs).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const SHIM = ["--import", join(ROOT, "test/shim_fs.mjs")];
const CASES = join(ROOT, "test/file_refused_cases.py");
const OUT = join(ROOT, "test/file_refused_cases.out");
const run = (cmd: string, args: string[], opts: any = {}): string => String(execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 120000, ...opts }));
const inFolder = <R>(f: (d: string) => R): R => {
  const d = mkdtempSync(join(tmpdir(), "sb-refused-"));
  try { return f(d); } finally { rmSync(d, { recursive: true, force: true }); }
};
const same = (got: string[], want: string[]) => {
  for (let i = 0; i < Math.max(got.length, want.length); i++) assert.equal(got[i], want[i], `line ${i + 1}`);
};
// (what the program leaves in files it never closed)
const LEFT = { e1: "abc", e2: "ab", e3: "abc", e4: "XY" };

test("a refused open(), readinto(), truncate() or fsync(): the file, the descriptor and the error as CPython 3.14.10's", () => inFolder((d) => {
  const want = readFileSync(OUT, "utf8").split("\n");
  assert.ok(want.length > 425, "the recording has every case");
  same(run(process.execPath, [CLI, CASES, d]).split("\n"), want);
  for (const [f, text] of Object.entries(LEFT)) assert.equal(readFileSync(join(d, f), "utf8"), text, `${f}, after the program`);
}));

test("file_refused_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = run("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"]).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  inFolder((d) => {
    assert.equal(run("python3", ["-I", CASES, d]), readFileSync(OUT, "utf8"));
    for (const [f, text] of Object.entries(LEFT)) assert.equal(readFileSync(join(d, f), "utf8"), text, f);
  });
});

test("the same with the web build's file system, which opens no folder", () => {
  const lines = (s: string) => s.split("\n").filter((l) => !/^a folder(,|'s)/.test(l));
  same(lines(run(process.execPath, [...SHIM, CLI, CASES])), lines(readFileSync(OUT, "utf8")));
});

// a descriptor keeps its file through a rename and a removal before open() has it, as tempfile's; new files' permissions
const KEPT = `
import os, sys, tempfile
d = sys.argv[1]
os.makedirs(d, exist_ok=True)
with tempfile.TemporaryFile(dir=d) as f: f.write(b"xyz"); f.seek(0); print(f.read(), os.listdir(d))
p = d + "/f"; open(p, "wb").write(b"abc")
f = open(p, "rb", opener=lambda n, fl: os.open(n, fl)); os.rename(p, p + "2"); print(f.read()); f.close()
def moved(n, fl):
    fd = os.open(n, fl); os.unlink(n); return fd
f = open(p + "2", "rb", opener=moved); print(f.read(), os.path.exists(p + "2")); f.close()
def mode(q): return oct(os.stat(q).st_mode & 0o777)
print(mode(tempfile.mkstemp(dir=d)[1]), mode(tempfile.mkdtemp(dir=d)))
with tempfile.NamedTemporaryFile(dir=d) as f: print(mode(f.name))
os.mkdir(d + "/m", 0o700); print(mode(d + "/m")); os.rmdir(d + "/m"); os.mkdir(d + "/m"); print(mode(d + "/m"))
open(p, "w").close(); print(mode(p)); os.unlink(p); fd = os.open(p, os.O_CREAT | os.O_WRONLY, 0o600); os.close(fd); print(mode(p)); os.unlink(p); open(p, "w").close(); print(mode(p))
f = open(p, "w"); f.write("abcdef"); del f; os.truncate(p, 3); print(open(p).read())
fd = os.open(p, os.O_RDWR); f = os.fdopen(fd, "ab"); f.write(b"Z"); f.close(); print(open(p).read())
fd = os.open(p, os.O_RDWR); other = os.fdopen(os.open(p, os.O_RDWR), "r+b"); f = os.fdopen(fd, "r+b"); other.write(b"12"); other.close(); f.write(b"Q"); f.close(); print(open(p).read())
s = os.open(p, os.O_RDWR); os.unlink(p); print(os.write(s, b"new"), os.lseek(s, 0, 0), os.read(s, 9), os.fstat(s).st_size, os.path.exists(p)); os.close(s)
with tempfile.NamedTemporaryFile(dir=d, delete=False) as f: f.write(b"new"); q = f.name
os.replace(q, p); open(q, "w").close(); print(mode(p), mode(q))
os.mkdir(d + "/k", 0o700); os.close(os.open(d + "/k/a", os.O_CREAT | os.O_WRONLY, 0o600)); os.rename(d + "/k", d + "/l"); os.mkdir(d + "/k"); open(d + "/k/a", "w").close()
print(mode(d + "/l"), mode(d + "/l/a"), mode(d + "/k"), mode(d + "/k/a"))
f = tempfile.TemporaryFile(dir=d); print(oct(os.fstat(f.fileno()).st_mode & 0o777)); f.close()
`;
const KEPT_OUT = `b'xyz' []
b'abc'
b'abc' False
0o600 0o700
0o600
0o700
0o755
0o644
0o600
0o644
abc
abcZ
Q2cZ
3 0 b'newZ' 4 False
0o600 0o644
0o700 0o600 0o755 0o644
0o600
`;
test("a descriptor's file through a rename and a removal, and new files' permissions: CPython's, in the CLI, in a page's memory and in its workspace", () => inFolder((d) => {
  const p = join(d, "kept.py");
  writeFileSync(p, KEPT);
  const sh = (args: string[], dir: string, env: any = {}) => run("sh", ["-c", 'umask 022; exec "$@"', "sh", ...args, p, dir], { env: { ...process.env, ...env } });
  assert.equal(sh([process.execPath, CLI], join(d, "a")), KEPT_OUT);
  assert.equal(sh([process.execPath, ...SHIM, CLI], "/tmp/kept"), KEPT_OUT);
  assert.equal(sh([process.execPath, ...SHIM, CLI], "/w", { SHIM_PAGE: "1" }), KEPT_OUT);
  if (run("python3", ["-V"]).trim() === "Python 3.14.10") assert.equal(sh(["python3", "-I"], join(d, "b")), KEPT_OUT);
}));

// what a change is asked for in a page: the file or folder it names, never a folder above it (a document may be allowed
// /r/p/s and not /r/p: os.makedirs("/r/p/s") makes both, as one change)
test("a page's write permission is asked for what a program names, not for the folders above it", () => inFolder((d) => {
  const p = join(d, "may.py");
  writeFileSync(p, `
import os, tempfile
def mode(q): return oct(os.stat(q).st_mode & 0o777)
def t(name, f):
    print("#", name, flush=True)
    try: r = f()
    except OSError as e: r = type(e).__name__
    print("=", r, flush=True)
S = "/r/p/s"
t("makedirs", lambda: os.makedirs(S, exist_ok=True))
t("again", lambda: os.makedirs(S, exist_ok=True))
t("there", lambda: os.makedirs(S))
t("mode", lambda: (os.makedirs(S + "/a/b", 0o700), mode(S + "/a"), mode(S + "/a/b")))
t("write", lambda: open(S + "/f", "w").write("abc"))
def append():
    with open(S + "/f", "a") as f: f.write("d")
t("append", append)
t("read", lambda: open(S + "/f").read())
t("unclosed", lambda: open(S + "/f", "a").write("e"))
t("written by then", lambda: open(S + "/f").read())
t("descriptor", lambda: os.close(os.open(S + "/f", os.O_RDONLY)))
t("truncate", lambda: os.truncate(S + "/f", 2))
t("rename", lambda: os.rename(S + "/f", S + "/g"))
t("tempfile", lambda: os.path.dirname(tempfile.mkdtemp(prefix="t", dir=S)))
t("above", lambda: open("/r/p/x", "w"))
t("makedirs above", lambda: os.makedirs("/r/q/s"))
print(sorted(os.listdir("/r")), sorted(os.listdir("/r/p")))
`);
  const out = run(process.execPath, [...SHIM, CLI, p], { env: { ...process.env, SHIM_WRITABLE: "/r/p/s" } });
  const asked: Record<string, string> = {};
  for (const part of out.split(/^# /m).slice(1)) {
    const [name, ...lines] = part.trimEnd().split("\n");
    const paths = [...new Set(lines.filter((l) => l.startsWith("may ")).map((l) => l.slice(4).replace(/\/t[^/]+$/, "/t*")))];
    asked[name] = `${paths.join(" ")} ${lines.find((l) => l.startsWith("="))}`.trim();
  }
  assert.deepEqual(asked, {
    makedirs: "/r/p/s = None", again: "= None", there: "= FileExistsError", mode: "/r/p/s/a/b = (None, '0o755', '0o700')",
    write: "/r/p/s/f = 3", append: "/r/p/s/f = None", read: "= abcd", unclosed: "/r/p/s/f = 1", "written by then": "/r/p/s/f = abcde", descriptor: "= None", truncate: "/r/p/s/f = None",
    rename: "/r/p/s/f /r/p/s/g = None", tempfile: "/r/p/s/t* = /r/p/s", above: "/r/p/x = PermissionError", "makedirs above": "/r/q/s = PermissionError",
  });
  assert.equal(out.trimEnd().split("\n").pop(), "['p'] ['s']");
}));

test("os.truncate of a FIFO is refused at once, and a standard input that is a file is closed with the file over it", { skip: process.platform === "win32" }, () => inFolder((d) => {
  const code = `
import os, sys

try: os.truncate(sys.argv[1] + "/fifo", 0)
except OSError as e: print(e.errno)
def state():
    try: os.fstat(0); return "open"
    except OSError as e: return e.errno
f = os.fdopen(0, sys.argv[2], closefd=False); print(repr(f.read())); f.close(); print(state())
if len(sys.argv) > 3:
    try: os.fdopen(0, "r", buffering=0)
    except ValueError: print(state())
else: os.fdopen(0, sys.argv[2]).close(); print(state())
`;
  const p = join(d, "p.py"), input = join(d, "in");
  writeFileSync(p, code);
  writeFileSync(input, "a\nb\n");
  const sh = (args: string[], ...mode: string[]) => run("sh", ["-c", 'i=$1; shift; exec "$@" < "$i"', "sh", input, ...args, p, d, ...mode], { timeout: 20000 });
  if (!existsSync(join(d, "fifo"))) execFileSync("mkfifo", [join(d, "fifo")]);
  for (const [mode, text] of [["r", "'a\\nb\\n'"], ["rb", "b'a\\nb\\n'"]]) assert.equal(sh([process.execPath, CLI], mode), `22\n${text}\nopen\n9\n`, mode);
  assert.equal(sh([process.execPath, CLI], "r", "refused"), "22\n'a\\nb\\n'\nopen\n9\n");
}));
