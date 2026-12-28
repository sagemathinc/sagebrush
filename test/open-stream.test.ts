import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { closeSync, constants, mkdtempSync, openSync, rmSync, symlinkSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// open() of what has no end yet (#6547): a FIFO a writer holds open, a character device, a pipe's descriptor. CPython
// returns the file at once and reads as the bytes come; open() read it whole first, so it waited for the writer to
// close (or, for /dev/urandom, for ever). CPython 3.14 is the oracle: each program runs under both, against a writer
// that holds the FIFO (or the pipe) open and sends nothing until the program has said its open() returned ("at once
// True"), then what it read. No clock is read: an open() that waited for the data would wait for ever, and the run is
// ended at 60 seconds and fails (William's rule, Dec 8: a test never depends on timing).
const CLI = __dirname + "/../src/cli.js";

// (a program's output, run with FIFO as argv[1]. "fifo": the writer opens FIFO, then writes `data` once the program
// prints "at once True", and is ended when the program ends, whatever it did (#10952: a program that failed before its
// open left the writer waiting); "stdin": the program's stdin is a pipe, `first` written at once and `data` once the
// program prints "at once True";
// "nonblock": the program opens FIFO's read end non-blocking and prints "opened"; a writer then opens FIFO and says
// "go" on the program's stdin; `data` is written when the program prints "ready", then the writer closed (a
// descriptor given to a child is made blocking: libuv's); "none": nothing)
type Via = "fifo" | "stdin" | "nonblock" | "none";
function run(cmd: string, prog: string, data: Buffer, via: Via, first = Buffer.alloc(0)): Promise<string> {
  const d = mkdtempSync(join(tmpdir(), "sb-open-stream-"));
  const fifo = join(d, "f"), src = join(d, "data");
  writeFileSync(join(d, "prog.py"), prog);
  writeFileSync(src, data);
  let writer: ChildProcess | undefined, wrote: Promise<void> = Promise.resolve();
  let wfd = -1;
  if (via === "fifo") {
    execFileSync("mkfifo", [fifo]);
    const w = (writer = spawn("sh", ["-c", `exec 3>"$1"; read go; cat "$2" >&3`, "sh", fifo, src], { stdio: ["pipe", "ignore", "ignore"] }));
    w.stdin!.on("error", () => {});
    wrote = new Promise((r) => w.on("close", () => r()));
  } else if (via === "nonblock") execFileSync("mkfifo", [fifo]);
  const p = spawn(cmd, [...(cmd === "python3" ? ["-I"] : [CLI]), join(d, "prog.py"), fifo], { stdio: ["pipe", "pipe", "pipe"] });
  p.stdin!.on("error", () => {});
  if (via === "stdin") p.stdin!.write(first);
  let out = "", err = "", told = false;
  p.stdout!.on("data", (b) => {
    out += b;
    // (the data, once the program's open() has returned: never before)
    if (!told && (via === "fifo" || via === "stdin") && out.includes("at once True\n")) {
      told = true;
      if (via === "fifo") writer!.stdin!.end("go\n");
      else p.stdin!.end(data);
    }
    if (via === "nonblock" && wfd === -1 && out.includes("opened\n")) {
      wfd = openSync(fifo, constants.O_WRONLY | constants.O_NONBLOCK);
      p.stdin!.write("go\n");
    }
    if (wfd >= 0 && out.includes("ready\n")) {
      writeSync(wfd, data);
      closeSync(wfd);
      wfd = -2;
    }
  });
  p.stderr!.on("data", (b) => (err += b));
  const killer = setTimeout(() => p.kill(), 60000);
  return new Promise<string>((resolve, reject) =>
    p.on("close", async (code) => {
      clearTimeout(killer);
      if (writer && writer.exitCode === null) writer.kill();
      if (wfd >= 0) closeSync(wfd);
      await wrote;
      rmSync(d, { recursive: true, force: true });
      code === 0 ? resolve(out) : reject(new Error(`${cmd}: exit ${code}: ${err}`));
    }),
  );
}

const both = async (prog: string, data: string | Buffer, via: Via = "fifo", first = "") => {
  const b = Buffer.from(data);
  const [want, got] = await Promise.all([run("python3", prog, b, via, Buffer.from(first)), run(process.execPath, prog, b, via, Buffer.from(first))]);
  if (via === "fifo" || via === "stdin") assert.match(want, /^at once True\n/);
  assert.equal(got, want);
};

// (opened(): said as soon as the open() has returned, flushed, so that the writer sends the data only then)
const TIMED = `import sys
p = sys.argv[1]
def opened():
    print("at once", True, flush=True)
`;

test("open(fifo, 'rb') returns at once while the writer sends nothing; then reads as CPython's", async () => {
  await both(TIMED + `f = open(p, "rb")
opened()
print(repr(f).replace(p, "P"), f.name == p, f.mode, f.readable(), f.seekable(), f.closed)
print(f.read(3))
print(f.readline())
print(f.read())
print(f.read())
f.close()
print(f.closed)
f.close()
`, "abcdef\nsecond\r\nthird");
});

test("open(fifo) in text mode: universal newlines, newline='', iteration, encoding and the modes", async () => {
  await both(TIMED + `f = open(p, encoding="utf-8")
opened()
print(f.mode, f.buffer.mode, f.encoding, f.name == p)
print([line for line in f])
f.close()
`, "a\r\nb\rc\ndé");
  await both(TIMED + `with open(p, "rt", newline="") as f:
    opened()
    print(f.mode, repr(f.read()))
print(f.closed)
`, "a\r\nb\rc\n");
});

test("gzip.open(fifo) opens at once and decompresses what comes (bz2.BZ2File opens it as gzip does)", async () => {
  const z = execFileSync("python3", ["-I", "-c", "import gzip,sys; sys.stdout.buffer.write(gzip.compress(b'hello, fifo\\n' * 3, mtime=0))"]);
  await both(TIMED + `import gzip
with gzip.open(p) as f:
    opened()
    print(f.read())
`, z);
});

test("open(0) of a pipe held open returns at once; a character device is read, not read whole", async () => {
  await both(TIMED + `f = open(0, "rb", closefd=False)
opened()
print(f, f.read())
f.close()
print(len(open("/dev/urandom", "rb").read(100)))
g = open("/dev/zero", "rb")
print(g.read(5), g.read1(3))
g.close()
print(repr(open("/dev/null").read()), open("/dev/null", "rb").read())
`, "from the pipe\n", "stdin");
});

// (#10952, the review of the fix)
test("no descriptor held past the end: a device read and dropped, or an open() that raised, holds none afterwards", async () => {
  await both(`import os, gc, bz2
n = lambda: len(os.listdir("/proc/self/fd"))
before = n()
for i in range(100):
    open(os.devnull, "rb").read(1)
    open(os.devnull).read()
for enc in ("no-such-encoding",):
    try:
        open(os.devnull, encoding=enc)
    except LookupError as e:
        print("LookupError", e)
try:
    open(os.devnull, "r", buffering=0)
except ValueError as e:
    print("ValueError", e)
try:
    bz2.BZ2File(os.devnull).read()  # (no bz2 decompression in Sagebrush yet: its constructor raises, after the open)
except (NotImplementedError, EOFError):
    pass
gc.collect()
print("held", n() - before)
`, "", "none");
});

test("a descriptor given twice with closefd=False: closing one file leaves the other reading", async () => {
  await both(TIMED + `a = open(0, "rb", closefd=False)
b = open(0, "rb", closefd=False)
opened()
a.close()
print(b.read(1), a.closed, b.closed)
b.close()
print(b.closed)
`, "", "stdin", "a");
});

test("buffering: 0 is the raw file, whose read returns what has come; a buffer size; 1 in binary mode warns; unbuffered text refused", async () => {
  await both(TIMED + `import io, warnings
f = open(0, "rb", buffering=0, closefd=False)
r = f.read(10)  # (said opened only after it: the rest is sent then, so a read that waited for it would never return)
opened()
print(f, type(f).__name__, f.closefd, r)
f.close()
print(f)
print(len(open("/dev/zero", "rb", buffering=2).peek()))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    open("/dev/zero", "rb", buffering=1).close()
print([(x.category.__name__, str(x.message)) for x in w])
try:
    open("/dev/zero", "r", buffering=0)
except ValueError as e:
    print("ValueError", e)
`, "rest", "stdin", "a");
});

test("a non-blocking descriptor with nothing yet: None from read, b'' from read1; then what has come, and the end", async () => {
  await both(`import os, sys, time
fd = os.open(sys.argv[1], os.O_RDONLY | os.O_NONBLOCK)
print("opened", flush=True)
sys.stdin.readline()
f = open(fd, "rb")
print(f.read(1), f.read1(1), f.raw.read(1))
print("ready", flush=True)
while (d := f.read(2)) is None:
    time.sleep(0.02)
while (rest := f.read()) is None:  # (the writer has not closed yet)
    time.sleep(0.02)
print(d, rest)
`, "a", "nonblock");
});

test("a refused readinto reads nothing; the interface CPython's: types, closefd, seek and tell of a pipe and of a device, after close", async () => {
  await both(TIMED + `import io
f = open(0, "rb", closefd=False)
opened()
try:
    f.raw.readinto(b"x")
except TypeError as e:
    print("TypeError", e)
print(f.raw.read(1))
print(type(f) is io.BufferedReader, repr(f), repr(f.raw), f.raw.closefd, f.seekable(), f.isatty())
for g in (f.tell, f.raw.tell, lambda: f.seek(0), lambda: f.raw.seek(0)):
    try:
        print(g())
    except OSError as e:
        print(type(e).__name__, e.errno, e)
f.close()
for g in (f.seekable, f.raw.seekable, f.raw.isatty, f.raw.tell):
    try:
        print(g())
    except ValueError as e:
        print("ValueError", e)
z = open("/dev/zero", "rb")
print(z.seekable(), z.read(3), z.seek(0), z.tell(), z.raw.tell(), z.seek(5, 1), z.isatty(), repr(z.raw))
z.close()
print(repr(z.raw))
n = open("/dev/null")
print(n.seekable(), n.line_buffering, n.read())
n.close()
`, "rest", "stdin", "ab");
});

test("a program that fails before it opens the FIFO: its run ends, the writer with it", async () => {
  const t = Date.now();
  await assert.rejects(run(process.execPath, "x = (\n", Buffer.from("data"), "fifo"), /SyntaxError/);
  assert.ok(Date.now() - t < 30000);
});

test("in the browser (its file system, web/shims/fs.ts, has seekFd) a read-only open() asks nothing more of the file system than before: no stat", () => {
  const d = mkdtempSync(join(tmpdir(), "sb-open-stream-"));
  try {
    writeFileSync(join(d, "f"), "ok");
    const js = `
const fs = require("fs");
const log = [];
for (const k of ["statSync", "fstatSync", "lstatSync", "accessSync", "openSync", "readFileSync", "existsSync"]) {
  const f = fs[k];
  fs[k] = (...a) => (log.push(k), f(...a));
}
const c = require(${JSON.stringify(__dirname + "/../src/compile.js")});
const prog = ${JSON.stringify(`import sys\nprint(open(${JSON.stringify(join(d, "f"))}, "rb").read())\nsys.stdout.flush()\n`)};
Promise.resolve(c.initParser && c.initParser()).then(() => {
  try {
    c.R.importModule("sys").path.push(c.libDir());
    c.execModule(prog, "<warm>", "__main__");
    fs.seekFd = () => 0;
    log.length = 0;
    c.execModule(prog, "<shim>", "__main__");
    console.log(JSON.stringify(log));
  } catch (e) {
    console.log(c.R.formatException(e));
  }
});
`;
    const out = execFileSync(process.execPath, ["-e", js], { encoding: "utf8" }).trim().split("\n");
    assert.deepEqual(out.slice(0, 2), ["b'ok'", "b'ok'"]);
    const log: string[] = JSON.parse(out[2]);
    assert.ok(log.includes("readFileSync") && !log.some((k) => /stat|access/.test(k)), out[2]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

// (#10952, round 2: a FIFO's descriptor is opened by open() and held to the close; a device's read from the path
// open() found. A program run with FIFO as argv[1] and its directory as argv[2]; `writers` are shell commands
// started with it, each given FIFO as $1, and `next` one started when the program prints "next", after which the
// program is told "go" on its stdin once that writer has ended (or after 5 seconds, ended then). The result: the
// program's output, then each writer's)
function steps(cmd: string, prog: string, writers: string[], next = "", setup = (_d: string) => {}): Promise<string> {
  const d = mkdtempSync(join(tmpdir(), "sb-open-stream-"));
  const fifo = join(d, "f");
  execFileSync("mkfifo", [fifo]);
  setup(d);
  writeFileSync(join(d, "prog.py"), prog);
  const outs: string[] = [];
  const all: ChildProcess[] = [];
  const writer = (sh: string): Promise<void> => {
    const w = spawn("sh", ["-c", sh, "sh", fifo], { stdio: ["ignore", "pipe", "ignore"] });
    const i = outs.push("") - 1;
    all.push(w);
    w.stdout!.on("data", (b) => (outs[i] += b));
    return new Promise((r) => w.on("close", () => r()));
  };
  const ended = writers.map(writer);
  const p = spawn(cmd, [...(cmd === "python3" ? ["-I"] : [CLI]), join(d, "prog.py"), fifo, d], { stdio: ["pipe", "pipe", "pipe"] });
  let out = "", err = "", nexted = false;
  p.stdout!.on("data", async (b) => {
    out += b;
    if (!nexted && out.includes("next\n")) {
      nexted = true;
      const w = writer(next);
      ended.push(w);
      await Promise.race([w, new Promise((r) => setTimeout(r, 5000))]);
      p.stdin!.write("go\n");
    }
  });
  p.stderr!.on("data", (b) => (err += b));
  const killer = setTimeout(() => p.kill(), 60000);
  return new Promise<string>((resolve, reject) =>
    p.on("close", async (code) => {
      clearTimeout(killer);
      // (a writer still waiting 5 seconds after the program ended is ended, and says so)
      await Promise.race([Promise.all(ended), new Promise((r) => setTimeout(r, 5000))]);
      for (const w of all) if (w.exitCode === null && w.signalCode === null) w.kill();
      await Promise.all(ended);
      rmSync(d, { recursive: true, force: true });
      code === 0 ? resolve(out + "--\n" + outs.join("--\n")) : reject(new Error(`${cmd}: exit ${code}: ${err}`));
    }),
  );
}
const bothSteps = async (prog: string, writers: string[], next = "", setup?: (d: string) => void) => {
  const [want, got] = await Promise.all([steps("python3", prog, writers, next, setup), steps(process.execPath, prog, writers, next, setup)]);
  assert.equal(got, want);
};

// (#14002: a FIFO's descriptor is held from open() to its end, not past it, so a second writer after an end finds no
// reader, as on master; its fix needs the descriptor lifetime that issue designs)
test("a FIFO opened and closed unread: its writer connects at the open and ends", async () => {
  await bothSteps(`import sys
open(sys.argv[1], "rb").close()
print("closed")
`, [`exec 3>"$1"; echo writer connected; exec 3>&-`]);
});

// (#10952, round 3: a file read to its end and dropped, not closed, holds no descriptor, closed at the end, so a second
// writer waits for the next open(), which reads what it sends and doesn't wait for a third)
test("a FIFO read to its end by a file dropped unclosed, then a second writer: the next open() reads what it sends", async () => {
  await bothSteps(`import sys
print(open(sys.argv[1], "rb").read())
print("next", flush=True)
sys.stdin.readline()
print(open(sys.argv[1], "rb").read())
`, [`printf a > "$1"; echo first done`], `printf b > "$1"; echo second done`);
});

// (#10952, round 6: fileno() of a FIFO file read to its end returns at once, its descriptor reopened without waiting
// for another writer, where CPython's was never closed)
test("fileno() of a FIFO read to its end returns at once", async () => {
  await bothSteps(`import os, sys
f = open(sys.argv[1], "rb")
print(f.read())
print(isinstance(f.fileno(), int))
f.close()
print("closed")
`, [`printf a > "$1"; echo first done`]);
});


test("a device opened through a link: a read after the link is replaced reads the device", async () => {
  await bothSteps(`import os, sys
link = os.path.join(sys.argv[2], "link")
f = open(link, "rb")
os.replace(os.path.join(sys.argv[2], "plain"), link)
print(f.read(1), open(link, "rb").read())
f.close()
`, [], "", (d) => {
    symlinkSync("/dev/zero", join(d, "link"));
    writeFileSync(join(d, "plain"), "replacement");
  });
});

test("closing a closefd=False file of a FIFO another file owns leaves that file's descriptor and data", async () => {
  await bothSteps(`import os, sys
owner = open(sys.argv[1], "rb")
b = open(owner.fileno(), "rb", closefd=False)
b.close()
print(b.closed, os.fstat(owner.fileno()).st_size, owner.read())
owner.close()
`, [`printf abc > "$1"; echo written`]);
});
