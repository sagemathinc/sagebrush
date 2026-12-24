import test, { before } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";

// What no condition handler of R's catches in Rill (lib/_rill/conditions.py, eval.py), because it is Rill's own limit and
// R would go on: a refusal, and the error for a function or variable R has and Rill doesn't (socketSelect(): a browser has no sockets). Each program stops there,
// with what it printed before (its second column) and the message (its third) on stderr; no handler, no finally
// expression and no on.exit() runs. The handled conditions themselves are the corpus's (rill-tests/conditions/).

const run = promisify(execFile);
const CLI = __dirname + "/../src/cli.js";
const ROOT = __dirname + "/../..";
// A module's first import compiles it, up to 4.7 MB beside what a memory test measures: compiled before the tests, for a
// fresh checkout.
before(() => { spawnSync("python3", ["-I", "-m", "compileall", "-q", "lib/_rill"], { cwd: ROOT }); });
const PROGRAMS: [string, string, string][] = [
 ["cat(\"a\\n\"); tryCatch(socketSelect(1, 1, sum), error = function(e) \"fallback\")\n", "a\n", "could not find function \"socketSelect\" (R has it: not implemented in Sagebrush yet)"],
 ["tryCatch(socketSelect, error = function(e) \"fallback\")\n", "", "object 'socketSelect' not found (R has it: not implemented in Sagebrush yet)"],
 ["r <- try(socketSelect(1, 1, sum), silent = TRUE); cat(\"after\\n\")\n", "", "could not find function \"socketSelect\" (R has it"],
 ["x <- 1:3; tryCatch({ body(x) <- 2; x }, error = function(e) \"fallback\")\n", "", "could not find function \"body<-\" (R has it"],
 ["tryCatch(sapply(\"a\", \"socketSelect\", pattern = \"a\", replacement = \"b\"), error = function(e) \"fallback\")\n", "", "could not find function \"socketSelect\" (R has it"],
 ["f <- function() { on.exit(return(\"exit\")); socketSelect(1, 1, sum) }; f()\n", "", "could not find function \"socketSelect\" (R has it"],
 ["suppressPackageStartupMessages(library(dplyr)); tryCatch(mutate(data.frame(a = \"a\"), b = socketSelect(1, 1, sum)), error = function(e) \"fallback\")\n", "", "could not find function \"socketSelect\" (R has it"],
 ["tryCatch(try(stop(\"x\"), outFile = stdout()), error = function(e) \"fallback\")\n", "", "doesn't support try(outFile =)"],
 ["tryCatch({ cat(\"a\\n\"); socketSelect(1, 1, sum) }, error = function(e) \"E\", warning = function(w) \"W\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "a\n", "could not find function \"socketSelect\" (R has it"],
 ["tryCatch({ cat(\"a\\n\"); try(1, outFile = stdout()) }, error = function(e) \"E\", warning = function(w) \"W\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "a\n", "doesn't support try(outFile =)"],
 ["tryCatch(tryCatch(stop(\"a\"), error = function(e) try(1, outFile = stdout()), finally = cat(\"fin\\n\")), error = function(e) \"E\", warning = function(w) \"W\", condition = function(c) \"C\")\n", "", "doesn't support try(outFile =)"],
 ["tryCatch(tryCatch(1, finally = { cat(\"fin\\n\"); try(1, outFile = stdout()) }), error = function(e) \"E\", warning = function(w) \"W\", condition = function(c) \"C\")\n", "fin\n", "doesn't support try(outFile =)"],
 ["f <- function() { on.exit(cat(\"exit\\n\")); try(1, outFile = stdout()) }; tryCatch(f(), error = function(e) \"E\", warning = function(w) \"W\", condition = function(c) \"C\")\n", "", "doesn't support try(outFile =)"],
 ["f <- function(n) f(n + 1); tryCatch(f(1), stackOverflowError = function(e) \"S\")\n", "", "nested too deeply"],
 ["tryCatch({ cat(\"a\\n\"); simpleError(try(1, outFile = stdout())) }, error = function(e) \"E\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "a\n", "doesn't support try(outFile =)"],
 ["tryCatch(stop(\"a\", socketSelect(1, 1, sum)), error = function(e) \"E\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "", "could not find function \"socketSelect\" (R has it"],
 ["tryCatch(warning(simpleWarning(\"a\"), immediate. = TRUE), condition = function(e) \"E\", finally = cat(\"fin\\n\"))\n", "", "doesn't support warning(immediate. = TRUE)"],
 ["withCallingHandlers({ cat(\"a\\n\"); try(1, outFile = stdout()) }, error = function(e) cat(\"E\\n\"), warning = function(w) cat(\"W\\n\"), message = function(m) cat(\"M\\n\"), condition = function(c) cat(\"C\\n\"))\n", "a\n", "doesn't support try(outFile =)"],
 ["withCallingHandlers({ cat(\"a\\n\"); socketSelect(1, 1, sum) }, error = function(e) cat(\"E\\n\"), warning = function(w) cat(\"W\\n\"), message = function(m) cat(\"M\\n\"), condition = function(c) cat(\"C\\n\"))\n", "a\n", "could not find function \"socketSelect\" (R has it"],
 ["withRestarts(withCallingHandlers(socketSelect(1, 1, sum), condition = function(c) invokeRestart(\"r\")), r = function() \"R\")\n", "", "could not find function \"socketSelect\" (R has it"],
 ["f <- function() { on.exit(cat(\"exit\\n\")); try(1, outFile = stdout()) }; tryCatch(withRestarts(withCallingHandlers(f(), condition = function(c) invokeRestart(\"r\")), r = function() \"R\"), finally = cat(\"fin\\n\"))\n", "", "doesn't support try(outFile =)"],
 ["withRestarts(invokeRestart(\"r\"), r = function() try(1, outFile = stdout())); cat(\"no\\n\")\n", "", "doesn't support try(outFile =)"],
 ["f <- function() warning(\"w\"); withCallingHandlers(f(), warning = function(w) try(1, outFile = stdout()), condition = function(c) cat(\"C\\n\"))\n", "", "doesn't support try(outFile =)"],
 ["tryCatch(withCallingHandlers(as.integer(\"w\"), warning = function(w) socketSelect(1, 1, sum)), condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "", "could not find function \"socketSelect\" (R has it"],
 ["f <- function(n) f(n + 1); withCallingHandlers(f(1), error = function(e) cat(\"E\\n\"))\n", "", "calls nested too deeply"],
 ["withRestarts(withCallingHandlers(numeric(1e12), error = function(e) cat(\"E\\n\"), warning = function(w) cat(\"W\\n\"), message = function(m) cat(\"M\\n\"), condition = function(c) cat(\"C\\n\"), error = function(e) invokeRestart(\"r\")), r = function() \"R\")\n", "", "cannot allocate vector of size"],
 ["tryCatch({ cat(\"a\\n\"); eval(quote({ on.exit(cat(\"exit\\n\")); numeric(1e12) })) }, error = function(e) \"E\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "a\n", "cannot allocate vector of size"],
 ["withRestarts(withCallingHandlers(eval(parse(text = \"numeric(1e12)\")), condition = function(c) invokeRestart(\"r\")), r = function() \"R\")\n", "", "cannot allocate vector of size"],
 ["tryCatch(stop(\"a\"), error = function(e) eval(quote(numeric(1e12))), finally = cat(\"fin\\n\"))\n", "", "cannot allocate vector of size"],
 ["f <- function(n) eval(quote(f(n + 1))); tryCatch(f(1), stackOverflowError = function(e) \"S\")\n", "", "nested too deeply"],
 ["f <- function(n) tryCatch(eval(quote(f(n + 1))), warning = function(w) 1); f(1)\n", "", "nested too deeply"],
 ["tryCatch(eval(quote({ on.exit(cat(\"exit\\n\")); socketSelect(1, 1, sum) })), error = function(e) \"E\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "", "could not find function \"socketSelect\" (R has it"],
 ["tryCatch(eval(parse(text = \"try(1, outFile = stdout())\")), error = function(e) \"E\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "", "doesn't support try(outFile =)"],
 ["withRestarts(1, r = \"f\")\n", "", "doesn't support withRestarts() with a restart that isn't a function of the program's"],
 ["tryCatch(withRestarts(invokeRestart(\"r\", 1), r = function() 5), error = function(e) conditionMessage(e))\n", "", "doesn't support a restart invoked with arguments its function doesn't take"]
];

// A condition's call that R's own code made is refused wherever it would be shown or compared, never guessed.
// (An error under such a call is printed without one, "Error: <message>".)
const REFUSED: [string, string, string][] = [
 ["withCallingHandlers(with(list(a = 1), stop(\"x\")), error = function(e) cat(\"K\\n\"))\n", "K\n", "Error: x\n"],
 ["tryCatch(with(list(a = 1), stop(\"x\")), warning = function(w) 1)\n", "", "Error: x\n"],
 ["cat(tryCatch(with(list(a = 1), stop(\"x\")), error = function(e) conditionMessage(e)), \"\\n\"); with(list(a = 1), stop(\"x\"))\n", "x \n", "this error inside with()"],
 ["e <- tryCatch(stop(\"a\"), error = function(e) e); conditionMessage(e); is.null(conditionCall(e)); conditionCall(e)\n", "[1] \"a\"\n[1] FALSE\n", "doesn't support printing this value"],
 ["e <- tryCatch(stop(\"a\"), error = function(e) e); e\n", "", "a call of its own code"],
 ["e <- tryCatch(stop(\"a\"), error = function(e) e); as.character(e)\n", "", "a call of its own code"],
 ["conditionMessage.mine <- function(c) \"own\"; e <- errorCondition(\"a\", class = \"mine\", call = NULL); print(e)\n", "", "doesn't support printing a condition with a conditionMessage() method of the user's own"],
 ["conditionMessage.mine <- function(c) \"own\"; e <- errorCondition(\"a\", class = \"mine\", call = NULL); e\n", "", "doesn't support printing a condition with a conditionMessage() method of the user's own"],
 ["conditionMessage.mine <- function(c) \"own\"; e <- errorCondition(\"a\", class = \"mine\", call = NULL); list(e)\n", "[[1]]\n", "doesn't support printing a condition with a conditionMessage() method of the user's own"],
 ["conditionMessage.mine <- function(c) \"own\"; e <- errorCondition(\"a\", class = \"mine\", call = NULL); r <- try(stop(e), silent = TRUE); r\n", "", "doesn't support printing a condition with a conditionMessage() method of the user's own"],
 ["conditionCall.condition <- function(c) NULL; simpleError(\"a\")\n", "", "doesn't support printing a condition with a conditionCall() method of the user's own"],
 ["f <- function() { conditionMessage.mine <- function(c) \"own\"; print(errorCondition(\"a\", class = \"mine\")) }; f()\n", "", "doesn't support printing a condition with a conditionMessage() method of the user's own"],
 ["e <- tryCatch(stop(\"a\"), error = function(e) e); stop(e)\n", "", "a call of its own code"],
 ["e <- tryCatch(stop(\"a\"), error = function(e) e); identical(conditionCall(e), conditionCall(e))\n", "", "doesn't support identical() of this kind of value"],
 ["simpleError(stop(\"a\"))\n", "", "Error: a\n"],
 ["sapply(\"a\", stop)\n", "", "Error: a\n"],
 ["z <- quote(function(x) x); z[[4]] <- 1; r <- eval(z); r(3); r\n", "[1] 3\n", "doesn't support showing a function made from a call with a fourth part"],
 ["force(1); names(formals(force)); body(force)\n", "[1] 1\n[1] \"x\"\n", "doesn't support body() of one of R's own functions"],
 ["z <- quote(function(x) x); z[[4]] <- 1; r <- eval(z); r(3); deparse(r)\n", "[1] 3\n", "doesn't support showing a function made from a call with a fourth part"],
 ["z <- quote(function(x) x); z[[4]] <- 1; r <- eval(z); r(3); list(r)\n", "[1] 3\n[[1]]\n", "doesn't support showing a function made from a call with a fourth part"],
 ["z <- quote(function(x) x); z[[4]] <- 1; r <- eval(z); r(3); bquote(g(.(r)))\n", "[1] 3\n", "doesn't support showing a function made from a call with a fourth part"],
 ["withRestarts(computeRestarts()[[1]]$exit, r = function() 1)\n", "", "doesn't support printing this value"],
 ["withCallingHandlers(warning(\"a\"), warning = function(w) print(computeRestarts()[[1]]$handler))\n", "", "doesn't support printing this value"],
 ["f <- function() stop(\"a\"); withCallingHandlers(f(), error = function(e) stop(\"b\"))\n", "", "Error: b\n"],
 ["f <- function(x) match.arg(x, c(\"a\", \"b\")); h <- function() stop(\"deep\"); withCallingHandlers(f(\"z\"), error = function(e) h())\n", "", "an error in a handler of an error R's own code raised"]
];

function stopsThere(programs: [string, string, string][]) {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(programs.map(([p]) => p))) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout) as [string, string, number][];
  programs.forEach(([p, out, message], k) => {
    assert.equal(got[k][0], out, p);
    assert.ok(got[k][1].includes(message), p + " " + got[k][1]);
    assert.equal(got[k][2], 1, p);
  });
}

test("Rill's own limits are not conditions", { timeout: 300000 }, () => stopsThere(PROGRAMS));
test("a call R's own code makes is refused, or left out of an error's header", { timeout: 300000 }, () => stopsThere(REFUSED));

test("an interrupt is seen by no handler, restart or finally expression", { timeout: 300000 }, () => {
  for (const call of ["f(4)", "eval(quote(f(4)))", "eval(quote({ on.exit(cat(\"left\\n\")); f(4) }))"]) {
    const program = "tryCatch(withRestarts(withCallingHandlers({ cat(\"a\\n\"); " + call + " }, condition = function(c) invokeRestart(\"r\")), " +
      "r = function() cat(\"R\\n\")), condition = function(c) cat(\"C\\n\"), finally = cat(\"fin\\n\"))\n";
    const src = "import _rill\nout = []\n" +
      "def stop(sess, call, args):\n    raise KeyboardInterrupt\n" +
      "from _rill import base\nbase.BUILTINS['sqrt'] = stop\n" +
      "try:\n    _rill.run('f <- function(x) { on.exit(cat(\"exit\\\\n\")); sqrt(x) }\\n' + " + JSON.stringify(program) + ", out.append, out.append)\n" +
      "except KeyboardInterrupt:\n    out.append('interrupted')\nprint(repr(''.join(out)))\n";
    const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000 });
    assert.equal(r.stdout, "'a\\ninterrupted'\n", call + r.stderr);
  }
});

test("a step's warnings reach handlers after a normal end or an R error, and after nothing else", { timeout: 300000 }, () => {
  // (sqrt() stands for a step under errors.signalled_after that warns and then ends in the way named)
  const r = spawnSync("python3", ["-I", "-B", "-c", `
import json, sys
sys.path.insert(0, "lib")
import _memguard, _rill
from _rill import base
from _rill.errors import _lacking, signalled_after
from _rill.eval import Exit, NotSupported, RError, _LoopJump, _ReturnJump
from _rill.values import NULL
def lacking():
    err = RError("lacks it")
    err.lacking = True
    return err
ENDS = {"value": None, "R error": lambda: RError("bad"), "lacking": lacking, "refusal": lambda: NotSupported("this step"),
        "Stop": KeyboardInterrupt, "memory": MemoryError, "memory limit": lambda: _memguard.SagebrushMemoryError("limit", "A step", 2, 1, "one step", None),
        "exit": SystemExit, "recursion": RecursionError, "jump": lambda: Exit(object(), ())}
end = [None]
def step(sess, call, args):
    with signalled_after(sess):
        sess.warn("w", call)
        if end[0] is not None:
            raise end[0]()
    return args[0][1]
base.BUILTINS["sqrt"] = step
WRAPS = {"exiting": 'tryCatch(sqrt(1), warning = function(w) cat("handler;"))',
         "calling": 'withCallingHandlers(sqrt(1), warning = function(w) cat("handler;"))',
         "suppressed": 'withCallingHandlers(suppressWarnings(sqrt(1)), warning = function(w) cat("handler;"))'}
rows = {}
for name, make in ENDS.items():
    end[0] = make
    for wrap, program in WRAPS.items():
        out = []
        try:
            status = _rill.run('r <- ' + program + '; cat("after;")', out.append, lambda text: None)
        except BaseException as e:
            status = type(e).__name__
        rows[name + ", " + wrap] = ["".join(out), status]
print(json.dumps(rows))
`], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout) as Record<string, [string, number | string]>;
  assert.equal(Object.keys(rows).length, 30);
  for (const [name, [out, status]] of Object.entries(rows)) {
    const [end, wrap] = name.split(", ");
    const heard = (end === "value" || end === "R error") && wrap !== "suppressed";
    const goesOn = end === "value" || end === "R error" && wrap === "exiting";
    assert.equal(out, (heard ? "handler;" : "") + (goesOn ? "after;" : ""), name);
    assert.equal(status === 0, goesOn, name + " " + status);
    if (end === "Stop") assert.equal(status, "KeyboardInterrupt", name);
  }
});

test("Stop at any point of a statement, its clean-up too, leaves nothing to the next cell", { timeout: 300000 }, () => {
  // (a KeyboardInterrupt raised at the lines of the evaluator and the condition system, one run for each)
  const r = spawnSync("python3", ["-I", "-B", "-c", `
import gc, json, sys
sys.path.insert(0, "lib")
import _rill
from _rill import eval as ev, mem
FILES = ("eval.py", "conditions.py", "jumps.py", "errors.py", "tries.py", "evalenv.py", "envs.py", "sysframes.py", "__init__.py", "mem.py",
         "listops.py", "seqs.py", "dates.py", "warnings.py", "moretext.py")
PROGRAMS = ['f <- function(n) if (n > 3) stop("x") else tryCatch(f(n + 1), warning = function(w) 1, finally = 1); try(f(1), silent = TRUE)',
  'g <- function(n) { delayedAssign("i", if (n > 2) stop("z") else g(n + 1)); on.exit(1); i }; try(g(1), silent = TRUE)',
  'h <- function() { on.exit(k()); stop("a") }; k <- function() withRestarts(invokeRestart("r", 1), r = function(x) x); tryCatch(h(), error = function(e) 2)',
  'suppressWarnings(as.integer("a")); withCallingHandlers(warning("w"), warning = function(w) invokeRestart("muffleWarning"))',
  'local({ eval(quote({ on.exit(1); with(list(a = 1), sum(a)) })) })',
  # (steps that give a handler their warnings when they are done, errors.signalled_after: an exiting handler, a calling
  # one and suppressWarnings() around them must not end the Stop)
  'r <- tryCatch(list("a", 1, "b") == 1:3, warning = function(w) cat("handler")); cat("after")',
  'r <- withCallingHandlers(rep(1:2, times = "2x"), warning = function(w) cat("handler"), error = function(e) cat("error")); cat("after")',
  'r <- suppressWarnings(list("a", 1) == 1:2); cat("after")',
  'r <- tryCatch(withCallingHandlers(as.difftime(1:3, units = "days") + 1:2, warning = function(w) cat("handler")), condition = function(c) cat("caught"), finally = cat("finally")); cat("after")',
  # (what the session writes with is its own again)
  'x <- capture.output(print(1), try(stop("a"), silent = TRUE)); y <- capture.output(message("b"), type = "message")',
  'z <- capture.output(capture.output(cat("a"), split = TRUE), split = TRUE)']
NEXT = 'y <- 5; exists("y", envir = globalenv()); as.integer("q"); m <- function() warning("w1"); m(); sys.nframe(); ' \\
       'length(computeRestarts()); tryCatch(stop("s"), error = function(e) "E"); p; stop("later")'
def session():
    out = []
    _rill._SESSION = s = _rill.Session(out.append, out.append)
    _rill.run_cell('delayedAssign("p", { r; 7 }); r <- 1')
    return s, out
def cell(src):
    try:
        return _rill.run_cell(src)
    except KeyboardInterrupt:
        return "stopped"
def follow(s, out):
    del out[:]
    for part in NEXT.split("; "):
        cell(part)
    return "".join(out)
s, out = session()
want = follow(s, out)
bad, points, skipped, dropped = [], 0, 0, []
# (a tracer can raise where Python never looks for a signal, at a bare "try:" line: steps it leaves there are closed by a
# later collector run, and Python drops an exception raised in that.  Such a point is passed over, for the next one)
sys.unraisablehook = lambda u: dropped.append(u.exc_type)
STEP = 7      # (each point takes 3 ms; every one was run when the first five programs were written: 16,597)
for program in PROGRAMS:
    n = 0
    while True:
        n += 1
        left, written = [n], [0]
        def line(frame, event, arg):
            if event == "line":
                left[0] -= 1
                if left[0] == 0:
                    sys.settrace(None)
                    written[0] = len(out)
                    raise KeyboardInterrupt
            return line
        def call(frame, event, arg):
            f = frame.f_code.co_filename
            return line if "/_rill/" in f and f.rsplit("/", 1)[1] in FILES else None
        s, out = session()
        # (Python drops an interrupt raised while its collector closes a generator: it runs between the points)
        gc.collect(0)
        gc.disable()
        # (the garbage collector waits meanwhile: Python drops an exception raised while the collector closes a generator
        # that was left over, so a Stop at such a line is lost, and where the collector runs differs from build to build)
        gc.disable()
        sys.settrace(call)
        got = cell(program)
        sys.settrace(None)
        gc.enable()
        if left[0] > 0:
            break
        if dropped == [KeyboardInterrupt] and got != "stopped":
            dropped.clear()
            skipped += 1
            continue
        n += STEP - 1
        points += 1
        # (the cell ends: "stopped" is run_cell()'s KeyboardInterrupt; no handler, finally or next statement writes)
        more = "".join(out[written[0]:])
        state = [len(s.stacks), s.depth, s.frame is None, s.handlers is None, s.restarts is None, len(s.scopes), mem.open_bytes()]
        after = follow(s, out)
        if after != want or got != "stopped" or more:
            bad.append([program[:30], n, got, more, state, after])
print(json.dumps([want, points, bad[:4], skipped, [t.__name__ for t in dropped]]))
`], { cwd: ROOT, encoding: "utf8", timeout: 280000 });
  assert.equal(r.status, 0, r.stderr);
  const [want, points, bad, skipped, dropped] = JSON.parse(r.stdout);
  assert.equal(want, '[1] TRUE\n[1] NA\nWarning message:\nNAs introduced by coercion \nWarning message:\nIn m() : w1\n[1] 0\n[1] 1\n[1] "E"\n[1] 7\nError: later\n');
  assert.ok(points > 1500, String(points));
  assert.deepEqual(bad, []);
  assert.ok(skipped <= 5, String(skipped));
  assert.deepEqual(dropped, []);
});

// (the test above passes over a Stop that Python dropped, so it can't tell steps left to the collector from steps closed:
// here each is kept, and must be closed as soon as the cell has stopped, with no collector run)
test("Stop as a callback's step has given its next expression closes the steps at once", () => {
  const r = spawnSync("python3", ["-I", "-B", "-c", `
import gc, json, sys
sys.path.insert(0, "lib")
import _rill
from _rill import eval as ev
gc.disable()
CODE = ev.Session._resume.__code__
def at(n, program):
    """Stop at the nth line of _resume() with its callback's steps begun and not over: whether they are closed then."""
    left, held = [n], []
    def line(frame, event, arg):
        if event == "line":
            steps = frame.f_locals["callback"].steps
            if steps.gi_frame is not None and steps.gi_suspended:
                left[0] -= 1
                if left[0] == 0:
                    sys.settrace(None)
                    held.append(steps)
                    raise KeyboardInterrupt
        return line
    _rill._SESSION = _rill.Session(lambda t: None, lambda t: None)
    sys.settrace(lambda frame, event, arg: line if frame.f_code is CODE else None)
    try:
        _rill.run_cell(program)
        got = "ended"
    except KeyboardInterrupt:
        got = "stopped"
    finally:
        sys.settrace(None)
    return got, [s.gi_frame is None for s in held]
rows = []
for program in ("try(1, silent = TRUE)", "tryCatch(1, error = function(e) 2, finally = 3)", "sapply(1:2, function(i) i)"):
    n = 1
    while True:
        got, closed = at(n, program)
        if not closed:
            break
        rows.append([program, n, got, closed[0]])
        n += 1
print(json.dumps(rows))
`], { cwd: ROOT, encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout) as [string, number, string, boolean][];
  assert.equal(new Set(rows.map(([program]) => program)).size, 3);
  assert.deepEqual(rows.filter(([, , got, closed]) => got !== "stopped" || !closed), []);
});

// (a minute of work for one core: in PARTS processes at once, each with a limit of its own, as a busy machine can need five times that)
const PARTS = 4;
const RESERVING = `
import json, sys, tracemalloc
part, parts = int(sys.argv[1]), int(sys.argv[2])
sys.path.insert(0, "lib")
import _rill
from _rill import mem
rows = []
programs = (
        ('x <- quote(a); for (i in 1:8000) x <- call("{", x)', "r <- deparse(x)"),
        ("x <- 1:30000", "r <- bquote(f(..(x), ..(x), ..(x), ..(x), ..(x), ..(x), ..(x), ..(x), ..(x), ..(x)), splice = TRUE)"),
        ("x <- 1:300000", "r <- as.expression(x)"), ("x <- 1:300000", "r <- c(quote(a), x)"),
        ("x <- as.list(1:200000)", "r <- do.call(list, x)"),
        ('x <- paste(rep("a", 100000), collapse = "+")', "r <- parse(text = x)"),
        ("x <- as.list(1:20000); f <- function(...) substitute(list(%s))" % ", ".join(["..."] * 100), "r <- do.call(f, x)"),
        ("x <- as.list(1:80000); f <- function(...) match.call()", "r <- do.call(f, x)"),
        ("x <- as.list(1:200000)", "r <- as.call(x)"), ("z <- as.call(rep(list(quote(a)), 1400000))", "r <- as.list(z)"),
        ("z <- as.call(rep(list(quote(a)), 200000))", "z[[3]] <- 1"), ("z <- as.call(rep(list(quote(a)), 200000))", "r <- z[-1]"),
        ("z <- as.call(rep(list(quote(a)), 200000))", "r <- c(z, 1:120000)"),
        ("z <- quote(f(a))", "z[600000] <- 1"), ("z <- quote(f(a = 1))", "z[[600000]] <- 1"), ("z <- expression(a)", "z[900000] <- list(1)"),
        ("z <- quote(f(a)); i <- 1:400000", "r <- z[i]"), ("z <- expression(a); i <- rep(TRUE, 600000)", "r <- z[i]"),
        ("z <- quote(f(a)); i <- 1:200000", "z[i] <- i"),
        ('m <- simpleMessage(rep(paste(rep("a", 100000), collapse = ""), 120))', "print(m)"),
        ('m <- simpleMessage(rep(paste(rep("a", 100000), collapse = ""), 120))', "message(m)"),
        ('m <- simpleError(paste(rep("a", 12000000), collapse = ""))', "r <- as.character(m)"),
        ('m <- simpleError(paste(rep("a", 12000000), collapse = ""))', "r <- try(stop(m), silent = TRUE)"),
        ('x <- paste(rep("a\\n", 1500000), collapse = "")', "r <- deparse(x)"))
for setup, src in programs[part::parts]:
    row = [src]
    for allowed in (1 << 40, 40 << 20):
        out = []
        _rill._SESSION = _rill.Session(out.append, out.append)
        mem._allowance = lambda: (1 << 40, None)
        _rill.run_cell(setup)
        peak, real = [0], mem.Reservation.__enter__
        def enter(self):
            r = real(self)
            peak[0] = max(peak[0], mem.open_bytes())
            return r
        mem.Reservation.__enter__ = enter
        mem._allowance = lambda: (allowed - mem.open_bytes(), None)
        tracemalloc.start()
        _rill.run_cell(src)
        used = tracemalloc.get_traced_memory()[1]
        tracemalloc.stop()
        mem.Reservation.__enter__ = real
        row += [out[0][:29] if out and out[0].startswith("Error") else "", used <= max(peak[0], 1 << 20) if allowed == 1 << 40 else used <= allowed]
    rows.append(row)
print(json.dumps([len(programs), rows]))
`;
test("calls, conditions and their texts reserve what they build, and are refused where it is too much", { concurrency: PARTS }, async (t) => {
  let seen = 0, all = -1;
  await Promise.all(Array.from({ length: PARTS }, (_, part) => t.test(`part ${part + 1} of ${PARTS}`, async () => {
    const { stdout } = await run("python3", ["-I", "-B", "-c", RESERVING, String(part), String(PARTS)], { cwd: ROOT, encoding: "utf8", timeout: 280000 });
    const [programs, rows] = JSON.parse(stdout);
    for (const row of rows) assert.deepEqual(row.slice(1), ["", true, "Error: cannot allocate vector", true], row[0]);
    all = programs;
    seen += rows.length;
  })));
  assert.equal(seen, all);
});
