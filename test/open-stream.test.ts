import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// open() of what has no end yet (#6547): a FIFO a writer holds open, a character device, a pipe's descriptor. CPython
// returns the file at once and reads as the bytes come; open() read it whole first, so it waited for the writer to
// close (or, for /dev/urandom, for ever). CPython 3.14 is the oracle: each program runs under both, against a writer
// that holds the FIFO (or the pipe) open and sends nothing for a second and a half; each program says whether its
// open() returned within one second, then what it read.
const CLI = __dirname + "/../src/cli.js";
const HOLD = 1.5;

// (a program's output, run with FIFO as argv[1]; the writer opens FIFO, waits HOLD seconds, then writes `data`
// (and, for "stdin", the program's stdin is the pipe instead))
function run(cmd: string, prog: string, data: Buffer, via: "fifo" | "stdin"): Promise<string> {
  const d = mkdtempSync(join(tmpdir(), "sb-open-stream-"));
  const fifo = join(d, "f"), src = join(d, "data");
  writeFileSync(join(d, "prog.py"), prog);
  writeFileSync(src, data);
  const done: Promise<void>[] = [];
  if (via === "fifo") {
    execFileSync("mkfifo", [fifo]);
    const w = spawn("sh", ["-c", `exec 3>"$1"; sleep ${HOLD}; cat "$2" >&3`, "sh", fifo, src], { stdio: "ignore" });
    done.push(new Promise((r) => w.on("exit", () => r())));
  }
  const p = spawn(cmd, [...(cmd === "python3" ? ["-I"] : [CLI]), join(d, "prog.py"), fifo], { stdio: ["pipe", "pipe", "pipe"] });
  if (via === "stdin") setTimeout(() => p.stdin.end(data), HOLD * 1000);
  let out = "", err = "";
  p.stdout.on("data", (b) => (out += b));
  p.stderr.on("data", (b) => (err += b));
  const killer = setTimeout(() => p.kill(), 60000);
  return new Promise<string>((resolve, reject) =>
    p.on("exit", async (code) => {
      clearTimeout(killer);
      await Promise.all(done);
      rmSync(d, { recursive: true, force: true });
      code === 0 ? resolve(out) : reject(new Error(`${cmd}: exit ${code}: ${err}`));
    }),
  );
}

const both = async (prog: string, data: string | Buffer, via: "fifo" | "stdin" = "fifo") => {
  const b = Buffer.from(data);
  const [want, got] = await Promise.all([run("python3", prog, b, via), run(process.execPath, prog, b, via)]);
  assert.match(want, /^at once True\n/);
  assert.equal(got, want);
};

const TIMED = `import sys, time
p = sys.argv[1]
t = time.monotonic()
`;

test("open(fifo, 'rb') returns at once while the writer sends nothing; then reads as CPython's", async () => {
  await both(TIMED + `f = open(p, "rb")
print("at once", time.monotonic() - t < 1.0)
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
print("at once", time.monotonic() - t < 1.0)
print(f.mode, f.buffer.mode, f.encoding, f.name == p)
print([line for line in f])
f.close()
`, "a\r\nb\rc\ndé");
  await both(TIMED + `with open(p, "rt", newline="") as f:
    print("at once", time.monotonic() - t < 1.0)
    print(f.mode, repr(f.read()))
print(f.closed)
`, "a\r\nb\rc\n");
});

test("gzip.open(fifo) opens at once and decompresses what comes (bz2.BZ2File opens it as gzip does)", async () => {
  const z = execFileSync("python3", ["-I", "-c", "import gzip,sys; sys.stdout.buffer.write(gzip.compress(b'hello, fifo\\n' * 3, mtime=0))"]);
  await both(TIMED + `import gzip
with gzip.open(p) as f:
    print("at once", time.monotonic() - t < 1.0)
    print(f.read())
`, z);
});

test("open(0) of a pipe held open returns at once; a character device is read, not read whole", async () => {
  await both(TIMED + `f = open(0, "rb", closefd=False)
print("at once", time.monotonic() - t < 1.0)
print(f, f.read())
f.close()
print(len(open("/dev/urandom", "rb").read(100)))
g = open("/dev/zero", "rb")
print(g.read(5), g.read1(3))
g.close()
print(repr(open("/dev/null").read()), open("/dev/null", "rb").read())
`, "from the pipe\n", "stdin");
});
