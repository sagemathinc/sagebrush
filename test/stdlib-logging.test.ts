import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// logging, CPython 3.14's own Lib/logging/__init__.py, lazily embedded, and atexit, which it registers its shutdown
// with: test/logging_cases.py prints what CPython prints for it, line for line (the reference is CI's "3.14").
const CLI = join(__dirname, "..", "src", "cli.js");
const CASES = join(__dirname, "..", "..", "test", "logging_cases.py");

test("logging_cases.py: the module's functions, loggers, handlers, formatter styles, filters, adapters, exc_info, basicConfig, disable and atexit, as CPython 3.14 prints them", () => {
  const want = execFileSync("python3", [CASES], { encoding: "utf8" }).split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 20, "the cases ran under CPython");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `logging_cases.py line ${i + 1}`);
});

test("atexit: the functions run at a program's end, after a SystemExit too, last first; one that raises is reported and the rest run", () => {
  const code = [
    "import atexit, sys",
    "atexit.register(print, 'first registered')",
    "def bad():",
    "    raise ValueError('in a callback')",
    "atexit.register(bad)",
    "atexit.register(print, 'last registered', end='!\\n')",
    "print('body')",
    "sys.exit(3)",
  ].join("\n");
  let status = 0, out = "", err = "";
  try {
    out = execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (e: any) {
    status = e.status;
    out = e.stdout;
    err = e.stderr;
  }
  assert.equal(status, 3);
  assert.equal(out, "body\nlast registered!\nfirst registered\n");
  assert.match(err, /^Exception ignored in atexit callback <function bad at 0x[0-9a-f]+>:\nTraceback \(most recent call last\):\n  File "<string>", line 4, in bad\n/);
  assert.match(err, /ValueError: in a callback\n$/);
});

test("atexit: a callback that raises SystemExit is reported as CPython reports it, the rest still run, and the program's exit status stays", () => {
  const code = [
    "import atexit, sys",
    "atexit.register(print, 'remaining')",
    "def bad():",
    "    raise SystemExit(9)",
    "atexit.register(bad)",
    "print('body')",
    "sys.exit(3)",
  ].join("\n");
  let status = 0, out = "", err = "";
  try {
    out = execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (e: any) {
    status = e.status;
    out = e.stdout;
    err = e.stderr;
  }
  assert.equal(status, 3);
  assert.equal(out, "body\nremaining\n");
  assert.match(err, /^Exception ignored in atexit callback <function bad at 0x[0-9a-f]+>:\nTraceback \(most recent call last\):\n  File "<string>", line 4, in bad\n/);
  assert.match(err, /SystemExit: 9\n$/);
});

test("time's functions are builtins, as CPython's C functions: none binds as a class attribute", () => {
  const out = execFileSync(process.execPath, [CLI, "-c", "import time\nclass C:\n    conv = time.gmtime\nprint(C().conv(0).tm_year, type(time.localtime).__name__, time.localtime)"], { encoding: "utf8" });
  assert.equal(out, "1970 builtin_function_or_method <built-in function localtime>\n");
});

// ---- regressions from the review of #1182, each compared with CPython 3.14 (python3 -I) on the same script, run from
// a folder of its own; object addresses (0x...) are the only text normalized

type Ran = { out: string; status: number | null };
const ADDR = /0x[0-9a-f]+/g;
function runBoth(code: string, opts: { name?: string; timeout?: number } = {}): { py: Ran; sb: Ran; file: string } {
  const dir = mkdtempSync(join(tmpdir(), "sb-logging-"));
  try {
    const file = join(dir, opts.name ?? "case.py");
    writeFileSync(file, code);
    const go = (cmd: string, args: string[]): Ran => {
      const r = spawnSync(cmd, args, { cwd: dir, encoding: "utf8", timeout: opts.timeout ?? 60_000 });
      return { out: (r.stdout ?? "") + (r.stderr ?? ""), status: r.status };
    };
    return { py: go("python3", ["-I", file]), sb: go(process.execPath, [CLI, file]), file };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
function sameAsCPython(code: string, opts: { name?: string; timeout?: number } = {}): Ran {
  const { py, sb } = runBoth(code, opts);
  assert.equal(sb.out.replace(ADDR, "0x"), py.out.replace(ADDR, "0x"));
  assert.equal(sb.status, py.status);
  return sb;
}

test("time's and atexit's functions keep CPython's signatures (inspect.signature reads their text signatures; a C function without one is a ValueError)", () => {
  const out = sameAsCPython([
    "import inspect, time, atexit",
    "for m, names in ((time, ['asctime', 'ctime', 'gmtime', 'localtime', 'mktime', 'monotonic', 'monotonic_ns', 'perf_counter',",
    "                         'perf_counter_ns', 'process_time', 'process_time_ns', 'sleep', 'strftime', 'strptime', 'time',",
    "                         'time_ns', 'tzset']),",
    "                 (atexit, ['register', 'unregister', '_run_exitfuncs', '_clear', '_ncallbacks'])):",
    "    for n in names:",
    "        try:",
    "            print(m.__name__, n, inspect.signature(getattr(m, n)))",
    "        except ValueError as e:",
    "            print(m.__name__, n, 'ValueError')",
  ].join("\n"));
  assert.match(out.out, /^time sleep \(object, \/\)$/m);
  assert.match(out.out, /^atexit register \(func, \/, \*args, \*\*kwargs\)$/m);
});

test("atexit: a callback that registers another while they run doesn't run it, and the program ends (CPython calls a copy of the list, then clears it)", () => {
  sameAsCPython(["import atexit", "n = [0]", "def f():", "    n[0] += 1", "    print('run', n[0])", "    atexit.register(f)", "atexit.register(f)"].join("\n"), { timeout: 20_000 });
});

test("logging: stack_info=True prints the caller's stack (traceback.print_stack's f, limit and file)", () => {
  sameAsCPython([
    "import logging, sys, traceback",
    "logging.basicConfig(level=logging.INFO, stream=sys.stdout, format='%(message)s')",
    "def g():",
    "    logging.info('stack', stack_info=True)",
    "    logging.getLogger('x').warning('w %s', 1, stack_info=True, stacklevel=2)",
    "g()",
    "def f3():",
    "    traceback.print_stack(file=sys.stdout, limit=2)",
    "    print(traceback.format_stack(limit=-1))",
    "    traceback.print_stack(sys._getframe(), limit=1, file=sys.stdout)",
    "f3()",
    "def r2(n):",
    "    if n == 0:",
    "        traceback.print_stack(file=sys.stdout)",
    "        return",
    "    r2(n - 1)",
    "r2(6)",
    "for bad in ('traceback.print_stack(5)', 'traceback.print_stack(file=sys.stdout, x=1)', 'traceback.format_stack(None, 1, 2)'):",
    "    try:",
    "        eval(bad)",
    "    except Exception as e:",
    "        print(type(e).__name__, e)",
    "print('done')",
  ].join("\n"));
});

test("logging: an error in a handler is reported (--- Logging error ---, the call stack from the logging call) and logging goes on", () => {
  // (the frames of the traceback itself are compared elsewhere; here the report's own lines: each exception's last
  // line, the call stack, the message and arguments, and that the program goes on)
  const code = [
    "import logging, sys, io",
    "sys.stderr = sys.stdout",
    "h = logging.StreamHandler(sys.stdout)",
    "h.setFormatter(logging.Formatter('%(missing)s'))",
    "lg = logging.getLogger('a'); lg.propagate = False; lg.addHandler(h)",
    "lg.warning('x')",
    "print('after 1')",
    "s = io.StringIO(); s.close()",
    "lg2 = logging.getLogger('b'); lg2.propagate = False; lg2.addHandler(logging.StreamHandler(s))",
    "def inner():",
    "    lg2.warning('y %s', 5)",
    "inner()",
    "print('after 2')",
    "fh = logging.FileHandler('/nonexistent_dir_zz_sb/f.log', delay=True)",
    "lg3 = logging.getLogger('c'); lg3.propagate = False; lg3.addHandler(fh)",
    "lg3.warning('z')",
    "print('after 3')",
  ].join("\n");
  const { py, sb } = runBoth(code);
  const report = (out: string) => {
    const lines = out.split("\n");
    const keep: string[] = [];
    let inStack = false;
    lines.forEach((l, i) => {
      if (l === "Call stack:") {
        keep.push(lines[i - 1]);
        inStack = true;
      }
      if (/^(--- Logging error ---|after \d)$/.test(l) || inStack) keep.push(l);
      if (l.startsWith("Arguments:")) inStack = false;
    });
    return keep;
  };
  assert.equal(sb.status, 0);
  assert.equal(py.status, 0);
  assert.deepEqual(report(sb.out), report(py.out));
  assert.equal(report(sb.out).filter((l) => l === "Call stack:").length, 3);
});

test("atexit.register: func is positional only (a keyword named func is the callback's), and its errors are CPython's", () => {
  sameAsCPython([
    "import atexit",
    "def f(**kw): print(kw)",
    "atexit.register(f, func='payload')",
    "for call in ('atexit.register(func=print)', 'atexit.register()', 'atexit.register(3)', 'atexit.unregister()',",
    "             'atexit.unregister(1, 2)', 'atexit.unregister(func=print)', 'atexit._ncallbacks(1)', 'atexit._clear(x=1)'):",
    "    try:",
    "        eval(call)",
    "        print(call, 'no error')",
    "    except TypeError as e:",
    "        print(call, 'TypeError', e)",
    "print(atexit.register(print, 'decorated') is print)",
  ].join("\n"));
});

test("atexit.unregister compares as CPython's: func == registered from func's side, every match removed", () => {
  sameAsCPython([
    "import atexit",
    "class E:",
    "    def __init__(s, n): s.n = n",
    "    def __call__(s): print('called', s.n)",
    "    def __eq__(s, o): return True",
    "    def __ne__(s, o): return True",
    "    __hash__ = object.__hash__",
    "atexit.register(E(1)); atexit.register(E(2))",
    "atexit.unregister(E(3))",
    "class A:",
    "    def __init__(s, n): s.n = n",
    "    def __call__(s): print('A called', s.n)",
    "    def __eq__(s, o):",
    "        print('A.eq from', s.n, 'with', getattr(o, 'n', o))",
    "        return s.n == 10",
    "    __hash__ = object.__hash__",
    "atexit.register(A(1)); atexit.register(A(2))",
    "atexit.unregister(A(10))",
    "atexit.register(A(3))",
    "atexit.unregister(print)",
    "print('n', atexit._ncallbacks())",
  ].join("\n"));
});

test("atexit: a callback's error is reported as CPython's sys.unraisablehook writes it (no header when its repr raises; a builtin's without a traceback; the exception alone, not its chain), and the rest still run", () => {
  sameAsCPython([
    "import atexit, sys",
    "sys.stderr = sys.stdout",
    "atexit.register(print, 'print callback')",
    "class B:",
    "    def __call__(s): raise ValueError('v')",
    "    def __repr__(s): raise RuntimeError('r')",
    "atexit.register(B())",
    "atexit.register(int, 'bad')",
    "def g():",
    "    try:",
    "        raise ValueError('inner')",
    "    except ValueError:",
    "        raise RuntimeError('outer')",
    "atexit.register(g)",
    "def rec(n):",
    "    if n == 0:",
    "        raise KeyError('deep')",
    "    rec(n - 1)",
    "atexit.register(rec, 10)",
    "class MyErr(Exception):",
    "    def __str__(self): raise TypeError",
    "def m(): raise MyErr()",
    "atexit.register(m)",
    "def se(): raise SystemExit(4)",
    "atexit.register(se)",
    "def g2(): raise ValueError()",
    "atexit.register(g2)",
    // (called from Python: a builtin's error has the caller's frame; sys.tracebacklimit 0, no traceback)
    "atexit.register(int, 'early')",
    "atexit._run_exitfuncs()",
    "sys.tracebacklimit = 0",
    "atexit.register(int, 'bad2'); atexit.register(g2)",
    "atexit._run_exitfuncs()",
    "del sys.tracebacklimit",
    "atexit.register(int, 'bad')",
    "atexit.register(g)",
    "atexit.register(rec, 10)",
    "atexit.register(m)",
    "atexit.register(B())",
    "sys.exit(3)",
  ].join("\n"));
});

test("atexit: _ncallbacks counts every registered callback while they run; one unregistered while they run still runs; sys.stderr None silences a report and the rest run", () => {
  sameAsCPython([
    "import atexit, sys",
    "atexit.register(print, 'remaining')",
    "def bad(): raise ValueError('x')",
    "atexit.register(bad)",
    "def se(): print('se')",
    "atexit.register(se)",
    "atexit.register(lambda: print('cb', atexit._ncallbacks(), atexit.unregister(se), atexit._ncallbacks()))",
    "atexit.register(lambda: print(atexit._ncallbacks()))",
    "atexit.register(lambda: setattr(sys, 'stderr', None))",
  ].join("\n"));
});

test("atexit is builtin, as CPython's: a script named atexit.py doesn't hide it from logging (a file and stdin)", () => {
  const code = ["import logging, atexit, sys", "logging.warning('hello')", "print('ok', atexit.__name__, type(atexit.register).__name__)"].join("\n");
  const { py, sb } = runBoth(code, { name: "atexit.py" });
  assert.equal(py.status, 0);
  assert.equal(sb.status, py.status);
  assert.equal(sb.out, py.out);
  // (the same program from stdin, run in that folder)
  const dir = mkdtempSync(join(tmpdir(), "sb-logging-"));
  try {
    writeFileSync(join(dir, "atexit.py"), code);
    const r = spawnSync(process.execPath, [CLI, "-"], { cwd: dir, input: code, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout + r.stderr, py.out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("logging's named handlers: a logger's are found as CPython finds them; one no logger holds is refused (CPython holds them weakly)", () => {
  sameAsCPython([
    "import logging, sys",
    "lg = logging.getLogger('q')",
    "h = logging.StreamHandler(sys.stdout); h.set_name('named'); lg.addHandler(h)",
    "print(sorted(logging.getHandlerNames()), logging.getHandlerByName('named') is h, logging.getHandlerByName('zz'))",
    "lg.removeHandler(h); h.close()",
    "print(sorted(logging.getHandlerNames()))",
  ].join("\n"));
  const sb = spawnSync(process.execPath, [CLI, "-c", "import logging, gc\nh = logging.NullHandler(); h.name = 'nh'\ndel h; gc.collect()\nprint(sorted(logging.getHandlerNames()))"], { encoding: "utf8" });
  assert.equal(sb.status, 1);
  assert.match(sb.stderr, /NotImplementedError: logging\.getHandlerNames\(\): the handler named 'nh' is held by no logger/);
});

// ---- regressions from the final review of #1182, compared with CPython 3.14 (python3 -I) as above

test("traceback.format_stack(None, 0) is [] and print_stack(None, 0) prints nothing, under Node and under Bun (no frame is read)", () => {
  const code = [
    "import sys, traceback",
    "print(traceback.format_stack(None, 0), traceback.format_stack(limit=0))",
    "traceback.print_stack(None, 0)",
    "traceback.print_stack(None, 0, sys.stdout)",
    "print('done')",
  ].join("\n");
  const ran = sameAsCPython(code);
  assert.equal(ran.out, "[] []\ndone\n");
  const bun = spawnSync("bun", ["--version"], { encoding: "utf8" });
  if (bun.status !== 0) return;
  const r = spawnSync("bun", [CLI, "-c", code], { encoding: "utf8", timeout: 60_000 });
  assert.equal(r.stdout + r.stderr, ran.out);
  assert.equal(r.status, 0);
});

test("traceback.format_stack of a frame saved earlier gives its current line, as CPython reads f_lineno when it formats", () => {
  sameAsCPython([
    "import sys, traceback",
    "def f():",
    "    frame = sys._getframe()",
    "    print(traceback.format_stack(frame, limit=1))",
    "    x = 1",
    "    print(traceback.format_stack(frame))",
    "f()",
    "frame = sys._getframe()",
    "print(traceback.format_stack(frame, limit=1))",
  ].join("\n"));
});

test("atexit: a callback's exception is str()'d once in its report, as CPython's (a __str__ that counts sees one call)", () => {
  const ran = sameAsCPython([
    "import atexit",
    "n = [0]",
    "class E(Exception):",
    "    def __str__(self):",
    "        n[0] += 1",
    "        return 'diagnostic %d' % n[0]",
    "def later():",
    "    n[0] += 1",
    "    print('next diagnostic:', n[0])",
    "atexit.register(later)",
    "def bad(): raise E()",
    "atexit.register(bad)",
  ].join("\n"));
  assert.match(ran.out, /^E: diagnostic 1$/m);
  assert.match(ran.out, /^next diagnostic: 2$/m);
});

// ---- regressions from the re-review of #1182, compared with CPython 3.14 (python3 -I) as above; the atexit ones
// under Bun too (sys._getframe is refused there: its frames can't be verified)

test("traceback.format_stack of a live frame given (sys._getframe(1), a caller's f_back) reads its current line, as CPython", () => {
  sameAsCPython([
    "import sys, traceback",
    "def g():",
    "    return h()",
    "def h():",
    "    return traceback.format_stack(sys._getframe(1), limit=2)",
    "print(''.join(g()), end='')",
    "def outer():",
    "    return inner()",
    "def inner():",
    "    fr = sys._getframe().f_back",
    "    x = 1",
    "    traceback.print_stack(fr, file=sys.stdout)",
    "    return x",
    "outer()",
  ].join("\n"));
});

// (Sagebrush's frames are snapshots with no current line: a frame given that isn't proved still running, by identity
// with a call on the stack, is refused, never shown at a line that may be wrong)
test("traceback.format_stack and print_stack of a frame that has returned, or of another call, are a NotImplementedError", () => {
  const code = [
    "import sys, traceback",
    "def f():",
    "    return sys._getframe()",
    "def moved():",
    "    fr = sys._getframe()",
    "    y = 2",
    "    return fr",
    "def record(saved=None):",
    "    if saved is None:",
    "        return sys._getframe()",
    "    return traceback.format_stack(saved, limit=1)",
    "def rec(n):",
    "    if n == 0:",
    "        return sys._getframe()",
    "    s = rec(n - 1)",
    "    return traceback.format_stack(s, limit=1)",
    "def loop():",
    "    out = []",
    "    for i in range(2):",
    "        out.append(record() if i == 0 else record(out[0]))",
    "    return out",
    "saved = record()",
    "for what, call in (('returned', lambda: traceback.format_stack(f(), limit=1)),",
    "                   ('advanced', lambda: traceback.print_stack(moved(), file=sys.stdout)),",
    "                   ('second call', lambda: record(saved)),",
    "                   ('recursion', lambda: rec(2)),",
    "                   ('loop', loop),",
    "                   ('module', lambda: traceback.format_stack(saved))):",
    "    try:",
    "        print(what, call())",
    "    except NotImplementedError as e:",
    "        print(what, 'NotImplementedError', e)",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trimEnd().split("\n");
  assert.equal(lines.length, 6, r.stdout);
  const fns = ["f", "moved", "record", "rec", "record", "record"];
  lines.forEach((l, k) => {
    assert.match(l, /^[a-z ]+ NotImplementedError traceback\.(format|print)_stack\(f\): a frame that is no longer running is not supported in Sagebrush \(its current line is not tracked; /);
    assert.ok(l.includes(`this frame of ${fns[k]} isn't proved`), l);
  });
  assert.match(lines[1], /print_stack/);
});

function sameUnderBun(code: string, want: Ran): void {
  if (spawnSync("bun", ["--version"], { encoding: "utf8" }).status !== 0) return;
  const dir = mkdtempSync(join(tmpdir(), "sb-logging-"));
  try {
    const file = join(dir, "case.py");
    writeFileSync(file, code);
    const r = spawnSync("bun", [CLI, file], { cwd: dir, encoding: "utf8", timeout: 60_000 });
    // (each run's folder is its own: the file's path is the only other text normalized)
    const norm = (t: string) => t.replace(ADDR, "0x").replace(/"[^"]*sb-logging-[^/"]+\//g, '"');
    assert.equal(norm((r.stdout ?? "") + (r.stderr ?? "")), norm(want.out));
    assert.equal(r.status, want.status);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const [what, lines, want, calls] of [
  [
    "a __module__ whose __eq__ raises is <unknown>, and the traceback and message are still printed",
    ["class M:", "    def __eq__(self, o): raise RuntimeError('eq')", "    __hash__ = object.__hash__", "class E(Exception): pass", "E.__module__ = M()", "def bad(): raise E('message')"],
    /^Traceback \(most recent call last\):\n.*\n.*\n<unknown>E: message$/m,
    0,
  ],
  [
    "a renamed module's exception is str()'d once",
    ["class E(Exception):", "    def __str__(self):", "        n[0] += 1", "        return 'diagnostic %d' % n[0]", "E.__module__ = 'renamed'", "def bad(): raise E()"],
    /^renamed\.E: diagnostic 1$/m,
    1,
  ],
  [
    "a SyntaxError is its str(), called once",
    ["class Diagnostic:", "    def __str__(self):", "        n[0] += 1", "        return 'diagnostic %d' % n[0]", "def bad(): raise SyntaxError(Diagnostic())"],
    /^SyntaxError: diagnostic 1$/m,
    1,
  ],
  [
    "a __module__ of None is <unknown>, the exception str()'d once",
    ["class E(Exception):", "    __module__ = None", "    def __str__(self):", "        n[0] += 1", "        return 'diagnostic %d' % n[0]", "def bad(): raise E()"],
    /^<unknown>E: diagnostic 1$/m,
    1,
  ],
  [
    "an empty message, a multiline one and a SyntaxError with a location are written as CPython's",
    ["def bad():", "    raise SyntaxError('bad', ('f.py', 3, 2, 'x = (', 3, 4))", "def worse(): raise ValueError('multi\\nline')", "def empty(): raise KeyError()", "atexit.register(empty)", "atexit.register(bad)", "atexit.register(worse)"],
    /^SyntaxError: bad \(f\.py, line 3\)$/m,
    0,
  ],
  [
    "a str subclass returned by __str__ is written whole, the exception str()'d once",
    ["class Message(str): pass", "class Diagnostic(Exception):", "    def __str__(self):", "        n[0] += 1", "        return Message('diagnostic %d' % n[0])", "def bad(): raise Diagnostic()"],
    /^Diagnostic: diagnostic 1$/m,
    1,
  ],
  [
    "a str subclass's own __str__, __add__, __len__ and __format__ are not called",
    [
      "class Odd(str):",
      "    def __str__(self): n[0] += 100; return 'odd-str'",
      "    def __add__(self, o): n[0] += 1000; return 'odd-add'",
      "    def __len__(self): n[0] += 10000; return 0",
      "    def __format__(self, s): n[0] += 100000; return 'odd-fmt'",
      "class Diagnostic(Exception):",
      "    def __str__(self):",
      "        n[0] += 1",
      "        return Odd('odd %d' % n[0])",
      "def bad(): raise Diagnostic()",
    ],
    /^Diagnostic: odd 1$/m,
    1,
  ],
  [
    "a __str__ returning a non-str is <exception str() failed>, an empty one is empty",
    ["class N(Exception):", "    def __str__(self):", "        n[0] += 1", "        return 42", "class E(Exception):", "    def __str__(self):", "        n[0] += 1", "        return ''", "def bad(): raise N()", "def empty(): raise E()", "atexit.register(empty)", "atexit.register(bad)"],
    /^N: <exception str\(\) failed>\n(.*\n)*E: \n/m,
    2,
  ],
  [
    "a __module__ and __qualname__ that are str subclasses are written whole",
    ["class Message(str): pass", "class E(Exception):", "    def __str__(self):", "        n[0] += 1", "        return Message('m')", "E.__module__ = Message('renamed')", "E.__qualname__ = Message('Q')", "def bad(): raise E()"],
    /^renamed\.Q: m$/m,
    1,
  ],
] as [string, string[], RegExp, number][]) {
  test(`atexit: ${what}, as CPython's write_unraisable_exc_file, under Node and Bun`, () => {
    const code = ["import atexit", "n = [0]", "def later(): print('later ran:', n[0])", "atexit.register(later)", ...lines, ...(lines.some((l) => l.startsWith("atexit.register")) ? [] : ["atexit.register(bad)"])].join("\n");
    const ran = sameAsCPython(code);
    assert.match(ran.out, want);
    assert.match(ran.out, new RegExp(`^later ran: ${calls}$`, "m"));
    sameUnderBun(code, ran);
  });
}

// ---- the stream's write takes a str subclass, as CPython's TextIOWrapper.write; atexit's report passes what CPython's
// passes (str(exc) as it is; __module__ and __qualname__ str()'d), so a program's own sys.stderr sees the same objects
test("atexit: a custom sys.stderr is given the same str-subclass object str(exc) returned, under Node and Bun", () => {
  const code = [
    "import atexit, sys",
    "class Message(str): pass",
    "M = []",
    "class E(Exception):",
    "    def __str__(self):",
    "        m = Message('hello'); M.append(m); return m",
    "class W:",
    "    def write(self, s):",
    "        if isinstance(s, Message): sys.__stdout__.write('%s %s\\n' % (type(s).__name__, s is M[0]))",
    "    def flush(self): pass",
    "def bad(): raise E()",
    "def setup(): sys.stderr = W()",
    "atexit.register(bad)",
    "atexit.register(setup)",
  ].join("\n");
  const ran = sameAsCPython(code);
  assert.equal(ran.out, "Message True\n");
  sameUnderBun(code, ran);
});

test("atexit: a str-subclass __module__ and __qualname__ are str()'d once each, their own __str__ called, under Node and Bun", () => {
  const code = [
    "import atexit, sys",
    "n = [0]",
    "class Disp(str):",
    "    def __str__(self):",
    "        n[0] += 1",
    "        return 'display_' + str.__str__(self)",
    "class E(Exception): pass",
    "E.__module__ = Disp('module')",
    "E.__qualname__ = Disp('name')",
    "class W:",
    "    def write(self, s):",
    "        t = str(s)",
    "        if 'display_' in t: sys.__stdout__.write(t + '\\n')",
    "    def flush(self): pass",
    "def report(): print('calls', n[0])",
    "def bad(): raise E('m')",
    "def setup(): sys.stderr = W()",
    "atexit.register(report)",
    "atexit.register(bad)",
    "atexit.register(setup)",
  ].join("\n");
  const ran = sameAsCPython(code);
  assert.equal(ran.out, "display_module\ndisplay_name\ncalls 2\n");
  sameUnderBun(code, ran);
});

test("sys.stdout/sys.stderr.write take a str subclass (its value, none of its methods called), as CPython, under Node and Bun", () => {
  const code = [
    "import sys",
    "n = [0]",
    "class C(str):",
    "    def __str__(self):",
    "        n[0] += 1",
    "        return '<%d>' % n[0]",
    "    def __len__(self): return 99",
    "class P(str): pass",
    "print(C('abc'), P('def'))",
    "print(sys.stdout.write(C('wr\\n')), sys.stdout.write(P('pl\\n')), n[0])",
    "print(sys.stderr.write(C('err\\n')))",
    "for bad in (b'x', 3):",
    "    try: sys.stdout.write(bad)",
    "    except TypeError as e: print(e)",
    "try: print('a', sep=3)",
    "except TypeError as e: print(e)",
  ].join("\n");
  const ran = sameAsCPython(code);
  assert.match(ran.out, /^<1> def$/m);
  assert.match(ran.out, /^wr\npl\n3 3 1$/m);
  assert.match(ran.out, /^err$/m);
  sameUnderBun(code, ran);
});

test("sys.stdout/sys.stderr.write return the code points written, as len(): a character outside the BMP is one, as CPython", () => {
  const code = [
    "import sys",
    "class P(str): pass",
    "n = sys.stdout.write('\\U0001F600\\n')",
    "m = sys.stderr.write('a\\U0001F600b\\n')",
    "k = sys.stdout.write(P('\\U0001F600\\U00010348\\u00e9\\n'))",
    "e = sys.stdout.write('')",
    "print(n, m, k, e, len('\\U0001F600\\n'))",
  ].join("\n");
  const ran = sameAsCPython(code);
  assert.match(ran.out, /^2 4 4 0 2$/m);
  sameUnderBun(code, ran);
});

// (the count keeps nothing: after two 4-million-character astral writes, each flushed, and a full GC, the heap holds
// neither payload. Measured, not inferred from an out-of-memory abort at a heap limit, which depends on the host's V8
// and timing: a count through strpos's cache, or a regular expression run on the payload (whose subject the RegExp
// legacy statics keep alive until the next match anywhere), would leave the last payload, 16 MiB, on the heap)
test("sys.stdout.write's count keeps no payload alive: two large astral writes leave nothing on the heap after a GC", () => {
  const compileUrl = pathToFileURL(join(__dirname, "..", "src", "compile.js")).href;
  const warm = "import sys\nsys.stdout.write('warm \\U0001f600')\nsys.stdout.flush()\n";
  const writes = [
    "import sys",
    "for c in ('\\U0001f600', '\\U0001f642'):",
    "    n = sys.stdout.write(c * (4 * 1024 * 1024))",
    "    sys.stdout.flush()",
    "    assert n == 4 * 1024 * 1024, n",
  ].join("\n") + "\n";
  const driver = [
    `const { execModule } = await import(${JSON.stringify(compileUrl)});`,
    "const run = (src) => execModule(src, '/tmp/w.py', '__main__');",
    `run(${JSON.stringify(warm)});`,
    "const settle = () => { for (let i = 0; i < 4; i++) globalThis.gc(); return process.memoryUsage().heapUsed; };",
    "const h0 = settle();",
    `run(${JSON.stringify(writes)});`,
    "const h1 = settle();",
    "process.stderr.write(JSON.stringify({ heldMiB: (h1 - h0) / 2 ** 20 }));",
  ].join("\n");
  const r = spawnSync(process.execPath, ["--expose-gc", "--input-type=module", "-e", driver], { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"], timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr);
  const { heldMiB } = JSON.parse(r.stderr);
  // (one payload is 16 MiB; a quarter of it is far above the run's own noise, about 0.3 MiB)
  assert.ok(heldMiB < 4, `the heap still holds ${heldMiB.toFixed(1)} MiB after the writes and a GC: a payload kept alive`);
});

// ---- a failure inside the report itself (a str subclass's __str__ for __module__ or __qualname__ raising, a custom
// stream's write raising) ends it there and is reported as CPython reports its sys.unraisablehook's failure
for (const [what, lines, want] of [
  [
    "a __module__ whose __str__ raises",
    ["E.__module__ = Bad('x')"],
    /    raise E\('msg'\)\nException ignored in sys\.unraisablehook: <built-in function unraisablehook>\nTraceback \(most recent call last\):\n  File "[^"]+", line 3, in __str__\n    def __str__\(self\): raise RuntimeError\('format failed'\)\nRuntimeError: format failed\n$/,
  ],
  [
    "a __qualname__ whose __str__ raises",
    ["E.__qualname__ = Bad('x')"],
    /    raise E\('msg'\)\nException ignored in sys\.unraisablehook: <built-in function unraisablehook>\nTraceback \(most recent call last\):\n  File "[^"]+", line 3, in __str__\n    def __str__\(self\): raise RuntimeError\('format failed'\)\nRuntimeError: format failed\n$/,
  ],
  [
    "a __qualname__ whose __str__ raises, written to a custom sys.stderr",
    [
      "E.__qualname__ = Bad('x')",
      "class W:",
      "    def write(self, s): sys.__stdout__.write(s)",
      "    def flush(self): pass",
      "def setup(): sys.stderr = W()",
    ],
    /^Exception ignored in atexit callback <function bad at 0x[0-9a-f]+>:\n(.*\n){3}Exception ignored in sys\.unraisablehook: <built-in function unraisablehook>\nTraceback \(most recent call last\):\n(.*\n){2}RuntimeError: format failed\nlater ran\n$/,
  ],
  [
    "a custom sys.stderr whose write raises (the fallback's write raising too: nothing more)",
    [
      "class W:",
      "    def write(self, s): sys.__stdout__.write('W:%r\\n' % (s,)); raise OSError('no write')",
      "    def flush(self): pass",
      "def setup(): sys.stderr = W()",
    ],
    /^W:'Exception ignored in atexit callback <function bad at 0x[0-9a-f]+>'\nW:'Exception ignored in sys\.unraisablehook'\nlater ran\n$/m,
  ],
  [
    "an exception whose __str__ raises (no hook failure)",
    ["def s(self): raise RuntimeError('nope')", "E.__str__ = s"],
    /^E: <exception str\(\) failed>\n$/m,
  ],
] as [string, string[], RegExp][]) {
  test(`atexit: ${what}, as CPython 3.14, under Node and Bun`, () => {
    const code = [
      "import atexit, sys",
      "class Bad(str):",
      "    def __str__(self): raise RuntimeError('format failed')",
      "class E(Exception): pass",
      "def later(): print('later ran')",
      "def bad():",
      "    raise E('msg')",
      ...lines,
      "atexit.register(later)",
      "atexit.register(bad)",
      ...(lines.some((l) => l.startsWith("def setup")) ? ["atexit.register(setup)"] : []),
    ].join("\n");
    const ran = sameAsCPython(code);
    assert.match(ran.out, want);
    assert.match(ran.out, /^later ran$/m);
    sameUnderBun(code, ran);
  });
}

// ---- #3918: a frame whose last action is `return <call>` stays in the traceback under Bun too (JavaScriptCore ran
// the compiled `return f();` as a proper tail call, which took the returning frame off the stack)
test("atexit: a traceback keeps each frame that returns a call (a def's, a dunder's, a conditional's), as CPython 3.14, under Node and Bun", () => {
  const code = [
    "import atexit, sys",
    "class W:",
    "    def write(self, text):",
    "        return self._deliver(text)",
    "    def _deliver(self, text):",
    "        sys.__stdout__.write('W:%r\\n' % (text,))",
    "        raise OSError('no write')",
    "    def flush(self): pass",
    "class V:",
    "    def __add__(self, o):",
    "        return self._add(o)",
    "    def _add(self, o):",
    "        raise TypeError('add')",
    "def helper():",
    "    raise ValueError('boom')",
    "def caller():",
    "    return helper()",
    "def bad():",
    "    return caller()",
    "def plus():",
    "    return V() + 1",
    "def either(x=0):",
    "    return x if x else caller()",
    "def later():",
    "    print('later ran')",
    "def setup():",
    "    sys.stderr = W()",
    "atexit.register(later)",
    "atexit.register(bad)",
    "atexit.register(setup)",
    "atexit.register(either)",
    "atexit.register(plus)",
    "atexit.register(bad)",
  ].join("\n");
  const ran = sameAsCPython(code);
  assert.match(ran.out, /, in either\n    return x if x else caller\(\)\n.*, in caller\n    return helper\(\)\n.*, in helper\n/);
  assert.match(ran.out, /, in plus\n    return V\(\) \+ 1\n.*, in __add__\n    return self\._add\(o\)\n.*, in _add\n/);
  assert.match(ran.out, /^W:'Exception ignored in sys\.unraisablehook'\nlater ran$/m);
  sameUnderBun(code, ran);
});

test("a traceback keeps a lambda's, an eval's, a generator's and a coroutine's frame that return a call, under Bun as under Node", () => {
  const code = [
    "import traceback",
    "def helper():",
    "    raise ValueError('boom')",
    "def caller():",
    "    return helper()",
    "def gen():",
    "    yield 0",
    "    return caller()",
    "async def coro():",
    "    return caller()",
    "def resumed():",
    "    g = gen()",
    "    next(g)",
    "    next(g)",
    "for f in (lambda: caller(), lambda: eval('caller()'), resumed, lambda: coro().send(None)):",
    "    try:",
    "        f()",
    "    except ValueError:",
    "        traceback.print_exc()",
  ].join("\n");
  const { sb } = runBoth(code);
  assert.equal(sb.status, 0, sb.out);
  assert.equal(sb.out.match(/, in caller\n/g)?.length, 4, sb.out);
  assert.equal(sb.out.match(/File "<string>", line 1, in <module>\n/g)?.length, 1, sb.out);
  assert.match(sb.out, /, in gen\n    return caller\(\)\n.*, in caller\n/);
  assert.match(sb.out, /, in coro\n    return caller\(\)\n.*, in caller\n/);
  sameUnderBun(code, sb);
});
