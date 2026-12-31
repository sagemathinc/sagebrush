// ci: inline (the release workflow, on each platform's program)
// The program that Bun makes (scripts/build-cli.mjs --bun), as a person starts it: what differs between Bun's engine and
// Node's or Deno's and the other suites, run with those, can't see. It starts itself again in place
// (scripts/bun-entry.cjs): the process, its arguments, environment, descriptors, terminal and signals must come through.
//   node scripts/test-bun-exe.mjs [program]      (default build/cli/pyjs-bun; --native: the native engine must be in it)
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2), native = args.includes("--native");
const exe = resolve(args.find((a) => !a.startsWith("--")) ?? fileURLToPath(new URL("../build/cli/pyjs-bun", import.meta.url)));
if (!existsSync(exe) && args.every((a) => a.startsWith("--"))) {
  console.log("not run: no program is made here (node scripts/build-cli.mjs --bun --addon=FILE makes one)");
  process.exit(0);
}
const windows = process.platform === "win32";
const dir = mkdtempSync(join(tmpdir(), "sb-exe-")), home = join(dir, "home");
mkdirSync(home);
// (a home of its own: nothing kept from an earlier run)
const base = { ...process.env, HOME: home, USERPROFILE: home, LOCALAPPDATA: join(home, "local"), XDG_CACHE_HOME: join(home, "cache") };
for (const k of Object.keys(base)) if (/^(SAGEBRUSH_|BUN_)/.test(k)) delete base[k];
const run = (a, o = {}) => {
  const r = spawnSync(exe, a, { encoding: "utf8", timeout: 60000, maxBuffer: 64e6, cwd: dir, ...o, env: { ...base, ...o.env } });
  return { out: (r.stdout ?? "").replaceAll("\r\n", "\n"), err: (r.stderr ?? "").replaceAll("\r\n", "\n"), code: r.status, signal: r.signal };
};
let failed = 0, n = 0;
const row = (name, ok, got) => {
  n++;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `: ${JSON.stringify(got)?.slice(0, 900)}`}`);
};
const file = (name, text) => (writeFileSync(join(dir, name), text), join(dir, name));
let r;

// ---- Python's own rules about calls
file("tb.py", "def a():\n    return 1 / 0\ndef b():\n    return a()\ndef c():\n    return b()\nc()\n");
r = run(["tb.py"]);
row("a traceback names every call, also one that is a function's last act", r.code === 1 && ["in <module>", "in c", "in b", "in a"].every((s, i, l) => r.err.indexOf(s) > (i ? r.err.indexOf(l[i - 1]) : -1)) && /ZeroDivisionError: division by zero\n$/.test(r.err), r);
r = run(["-c", "def f(n): return f(n + 1)\ntry: f(0)\nexcept RecursionError: print('caught')\nprint('goes on')"]);
row("a function that calls itself without end raises RecursionError, and the program goes on", r.out === "caught\ngoes on\n" && r.code === 0, r);
// (this computer's, or its container's; and the least the person set)
r = run(["-c", "import sys\nprint(sys._sagebrush_heap_limit)"]);
const memory = process.constrainedMemory?.() > 0 ? Math.min(totalmem(), process.constrainedMemory()) : totalmem();
row("a program may take the computer's memory", Math.abs(+r.out / memory - 1) < 0.1, [r, memory]);
r = run(["-c", "import sys\nprint(sys._sagebrush_heap_limit)"], { env: { NODE_OPTIONS: "--max-old-space-size=512" } });
row("...or what the person set", +r.out === 512 * 2 ** 20, r);

// ---- started again in place
const odd = ["", "a b", "ü∞𝔽", "--help", "*", "\"q\"", "x\ny"];
r = run(["-c", "import sys; print(ascii(sys.argv[1:]))", ...odd]);
row("arguments: empty, with spaces, accents, quotes and a line break", !windows ? r.out === `['', 'a b', '\\xfc\\u221e\\U0001d53d', '--help', '*', '"q"', 'x\\ny']\n` : r.code === 0, r);
r = run(["-c", "import os; print(os.environ.get('MINE'), [k for k in os.environ if k.startswith('BUN')])"], { env: { MINE: "ü=1 2" } });
row("the environment, and nothing of the program's own in it", r.out === "ü=1 2 []\n", r);
r = run(["-"], { input: "print(6 * 7)\n" });
row("a program on standard input", r.out === "42\n" && r.code === 0, r);
r = run(["-c", "import sys; d = sys.stdin.read(); print(len(d), d[-3:])"], { input: "x".repeat(3_000_000) + "end" });
row("3 MB of standard input arrive whole", r.out === "3000003 end\n", { ...r, out: r.out.slice(0, 100) });
r = run(["-c", "import sys; sys.exit(3)"]);
row("the exit status", r.code === 3, r);
file(".env", "FROM_DOTENV=1\n");
file("bunfig.toml", 'preload = ["./planted.js"]\n');
file("planted.js", "console.log('PLANTED')\n");
r = run(["-c", "import os; print(os.environ.get('FROM_DOTENV'))"]);
row("it reads no .env and no bunfig.toml where it starts", r.out === "None\n", r);

const live = (a, o = {}) => {
  const p = spawn(exe, a, { cwd: dir, stdio: ["pipe", "pipe", "pipe"], ...o, env: { ...base, ...o.env } });
  const got = { p, out: "", err: "" };
  p.stdout?.on("data", (d) => (got.out += d));
  p.stderr?.on("data", (d) => (got.err += d));
  got.end = new Promise((ok) => p.on("close", (code, signal) => ok({ code, signal, out: got.out, err: got.err })));
  got.has = async (s, ms = 30000) => {
    for (const t = Date.now(); Date.now() - t < ms; await new Promise((ok) => setTimeout(ok, 20))) if (got.out.includes(s)) return true;
    return false;
  };
  setTimeout(() => p.kill("SIGKILL"), 60000).unref();
  return got;
};
if (!windows) {
  let l = live(["-c", "import os; print(os.getpid(), flush=True)"]);
  await l.end;
  row("the process keeps its number", l.out.trim() === String(l.p.pid), [l.out, l.p.pid]);
  l = live(["-c", "print('go', flush=True)\ntry:\n    while True: pass\nexcept KeyboardInterrupt: print('stopped')"]);
  await l.has("go\n");
  l.p.kill("SIGINT");
  let e = await l.end;
  row("Ctrl-C in a loop is a KeyboardInterrupt", e.out === "go\nstopped\n" && e.code === 0, e);
  l = live(["-c", "def g():\n    while True: pass\ndef f(): return g()\nprint('go', flush=True)\nf()"]);
  await l.has("go\n");
  l.p.kill("SIGINT");
  e = await l.end;
  row("one that isn't caught: the whole traceback, and an end by SIGINT", e.signal === "SIGINT" && /in f\n[\s\S]*in g\n[\s\S]*KeyboardInterrupt\n$/.test(e.err), e);
  l = live(["--sage", "-c", "print('go', flush=True)\nfactor(2^997 - 1)"]);
  await l.has("go\n");
  await new Promise((ok) => setTimeout(ok, 1000));
  const t = Date.now();
  l.p.kill("SIGINT");
  e = await l.end;
  row("Ctrl-C in the engine's own work ends it within 5 s", Date.now() - t < 5000 && /KeyboardInterrupt/.test(e.err), { ...e, ms: Date.now() - t });
  l = live(["-c", "import time; print('go', flush=True); time.sleep(50)"]);
  await l.has("go\n");
  l.p.kill("SIGTERM");
  e = await l.end;
  row("SIGTERM ends it", e.signal === "SIGTERM" || e.code === 143, e);
  // (a file given as descriptor 3, as a host gives its socket)
  const fd = openSync(file("fd3.txt", "from descriptor 3"), "r");
  l = live(["-c", "import os; print(os.read(3, 100).decode(), os.read(5, 100).decode())"], { stdio: ["ignore", "pipe", "pipe", fd, "ignore", openSync(file("fd5.txt", "and 5"), "r")] });
  e = await l.end;
  row("descriptors past the first three come through", e.out === "from descriptor 3 and 5\n", e);
  // (a terminal, made by Python's pty)
  const pty = file("term.py", `import os, pty, select, signal, sys, time
pid, fd = pty.fork()
if pid == 0:
    os.execv(sys.argv[1], [sys.argv[1]])
out = b""
def until(s, seconds=30):
    global out
    t = time.time()
    while s not in out and time.time() - t < seconds:
        if select.select([fd], [], [], 0.1)[0]:
            try: out += os.read(fd, 65536)
            except OSError: break
    ok = s in out
    out = out[out.find(s) + len(s):] if ok else out
    return ok
print("prompt", until(b">>> "))
os.write(fd, b"6*7\\r"); print("answer", until(b"42"), until(b">>> "))
os.write(fd, b"while True: pass\\r\\r"); time.sleep(1.5); os.write(fd, b"\\x03")
print("ctrl-c", until(b"KeyboardInterrupt", 10), until(b">>> "))
os.write(fd, b"1+1\\r"); print("after", until(b"2"), until(b">>> "))
os.write(fd, b"\\x04")
t = time.time(); done = (0, 0)
while done[0] == 0 and time.time() - t < 10:
    done = os.waitpid(pid, os.WNOHANG); time.sleep(0.05)
    if select.select([fd], [], [], 0)[0]:
        try: os.read(fd, 65536)
        except OSError: pass
print("ended", done[0] == pid and os.WIFEXITED(done[1]))
if done[0] == 0: os.kill(pid, signal.SIGKILL)
`);
  const tt = spawnSync("python3", [pty, exe], { encoding: "utf8", env: { ...base, TERM: "xterm" }, cwd: dir, timeout: 90000 });
  row("in a terminal: the prompt, an answer, Ctrl-C, another answer, Ctrl-D", tt.stdout === "prompt True\nanswer True True\nctrl-c True True\nafter True True\nended True\n", [tt.stdout, tt.stderr]);
}

{
  // (on Windows the program is a child of the process that was started: test/hold-children.py holds it, and says when it has
  //  ended. The program's own time is bounded, so nothing here ends it by its number)
  const l = live(["-c", "import os, time; print(os.getpid(), flush=True)\nend = time.time() + 40\nwhile time.time() < end: pass"]);
  await l.has("\n");
  const pid = /^\d+\r?\n$/.test(l.out) ? +l.out : 0, said = [];
  let h = null;
  if (windows) {
    h = spawn("python", [fileURLToPath(new URL("../test/hold-children.py", import.meta.url)), String(l.p.pid)], { stdio: ["pipe", "pipe", "inherit"] });
    h.on("error", (e) => said.push({ error: String(e) }));
    h.stdin.on("error", () => {});
    let rest = "";
    h.stdout.on("data", (b) => { const lines = (rest + b).split("\n"); rest = lines.pop(); said.push(...lines.map((x) => JSON.parse(x))); });
    for (const t = Date.now(); !said.length && Date.now() - t < 20000; ) await new Promise((ok) => setTimeout(ok, 20));
    row("the program works in a process of its own", pid > 0 && pid !== l.p.pid && JSON.stringify(said) === JSON.stringify([{ held: [pid] }]), [pid, l.p.pid, said]);
  } else row("the program is the process that was started", pid === l.p.pid, [pid, l.p.pid]);
  const held = said.length;
  // (both are left alone for a while first: it goes on as long as the first is there)
  await new Promise((ok) => setTimeout(ok, 3000));
  row("it goes on while the process that was started is there", pid > 0 && l.p.exitCode === null && l.p.signalCode === null && said.length === held, [pid, l.p.exitCode, l.p.signalCode, said]);
  l.p.kill("SIGKILL");
  const gone = () => l.p.signalCode !== null && (!windows || said.length > held);
  for (const t = Date.now(); !gone() && Date.now() - t < 5000; ) await new Promise((ok) => setTimeout(ok, 50));
  row("ended from outside, nothing of it goes on", gone() && (!windows || JSON.stringify(said.slice(held)) === JSON.stringify([{ gone: pid }])), [pid, l.p.exitCode, l.p.signalCode, said]);
  h?.stdin.end();
}

// ---- its parts
// (Bun can't end a thread inside a match that has no end: the command ends all the same)
file("stuck.board.json", JSON.stringify({ format: "sagebrush-board", version: 1, title: "T", nodes: [{ id: "a", x: 0, y: 0, w: 300, code: "import re\nre.match('a*a*a*a*a*a*a*b', 'a' * 400)" }] }));
r = run(["board", "run", "stuck.board.json", "--timeout", "1"]);
row("a command whose program can't be stopped ends", r.code === 1, r);
r = run(["-c", "import scipy.special, numpy as np; print(scipy.special.gamma(5.0), np.linalg.cholesky(np.eye(2))[1, 1])"]);
row("a pack and numpy's module", r.out === "24.0 1.0\n", r);
// (Bun's call sites don't say where a frame's function starts: it's found in the compiled code)
file("caught.py", `import traceback, operator, warnings
class A:
    def format(self): raise KeyError("a")
class B:
    def format(self):
        try: return A().format()
        except KeyError: raise ValueError("b")
class C:
    def format(self): return B().format()
class I:
    def __index__(self): return True
try: C().format()
except ValueError: print(traceback.format_exc().count("in format"))
with warnings.catch_warnings(record=True) as l:
    warnings.simplefilter("always")
    operator.index(I())
print([(w.category.__name__, w.lineno) for w in l])
`);
r = run(["caught.py"]);
row("tracebacks through functions of one name, and a warning's own line", r.out === "4\n[('DeprecationWarning', 16)]\n", r);
// (an array past JavaScriptCore's 4 GiB: a MemoryError that says so, nothing allocated)
r = run(["-c", "import numpy as np\nfor f in (lambda: np.zeros(2**29 + 1), lambda: bytes(2**32 + 1)):\n    try: f()\n    except MemoryError as e: print(str(e).split('(')[0])"]);
row("an array past the engine's largest", r.out === "an array past the JavaScript engine's largest \nbytes\n", r);
// (JavaScriptCore keeps no NaN's sign: signbit of one is refused, and nothing that only meets a NaN on its way is)
r = run(["--matlab", "-c", "disp(round([NaN 2.5 -Inf])), disp([mod(NaN,3) rem(NaN,3) round(NaN) median([1 NaN 2]) sinpi(NaN)]), disp(round([NaN 1.234],2))"]);
row("NaN in MATLAB's rounding, remainders and median", r.code === 0 && r.err === "" && !/sign/.test(r.out) && (r.out.match(/NaN/g) ?? []).length === 7, r);
r = run(["-c", "import numpy as np\nn = float('nan')\nprint(np.copysign([n, 2.0], -1).tolist(), np.quantile(np.array([0.0, 1.0, n] * 5000), [0.5, 0.9]).tolist())\ntry: np.signbit(n)\nexcept NotImplementedError: print('refused')"]);
row("…in copysign, quantiles; its sign alone is refused", r.out === "[nan, -2.0] [nan, nan]\nrefused\n", r);
file("a.tex", "\\documentclass{article}\\begin{document}Hi $x^2$\\end{document}");
r = run(["latex", "check", "a.tex"]);
row("sagebrush latex", r.code === 0, r);
r = run(["--licenses"]);
row("the licences, Bun's own parts among them", r.code === 0 && /JavaScriptCore/.test(r.out) && /\bBun\b/.test(r.out), r.out.length);
const at = join(home, "cache", "sagebrush"), kept = existsSync(at) ? readdirSync(at) : [];
row("the library is in it compiled: nothing is kept on this computer", kept.length === 0, kept);
if (native) {
  const info = (env) => run(["-c", "import sagebrush; print(sagebrush.engine_info()['backend'])"], { env });
  r = info();
  row("the native engine runs", r.out === "native\n" && r.err === "", r);
  r = info({ SAGEBRUSH_ADDON: "/nonexistent/other.node", SAGEBRUSH_ADDON_SHA256: "0".repeat(64) });
  row("another one, named in the environment, isn't taken", r.out === "native\n", r);
  mkdirSync(join(dir, "t"));
  r = info({ TMPDIR: join(dir, "t"), TEMP: join(dir, "t"), TMP: join(dir, "t") });
  row("nothing of it stays behind in the temporary folder", r.out === "native\n" && readdirSync(join(dir, "t")).length === 0, [r, readdirSync(join(dir, "t"))]);
  if (windows) {
    const kept = readdirSync(join(home, "local", "sagebrush", "native"), { recursive: true });
    row("…on Windows one file, for all the starts so far", kept.length === 2 && /^[0-9a-f]{64}.sagebrush\.node$/.test(kept.toSorted().at(-1)), kept);
  }
  r = info({ SAGEBRUSH_ENGINE: "wasm" });
  row("WebAssembly where it's asked for", r.out === "wasm\n", r);
  {
    if (windows) rmSync(join(home, "local"), { recursive: true, force: true }); // (nor is it there yet)
    const many = await Promise.all(Array.from({ length: 6 }, () => live(["-c", "import sagebrush; print(sagebrush.engine_info()['backend'])"]).end));
    row("six at once", many.every((m) => m.out === "native\n"), many);
  }
}
rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} of ${n} FAILED` : `${n}/${n} passed`);
process.exit(failed ? 1 : 0);
