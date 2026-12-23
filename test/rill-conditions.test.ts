import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// What no condition handler of R's catches in Rill (lib/_rill/conditions.py, eval.py), because it is Rill's own limit and
// R would go on: a refusal, and the error for a function or variable R has and Rill doesn't. Each program stops there,
// with what it printed before (its second column) and the message (its third) on stderr; no handler, no finally
// expression and no on.exit() runs. The handled conditions themselves are the corpus's (rill-tests/conditions/).

const CLI = __dirname + "/../src/cli.js";
const ROOT = __dirname + "/../..";
const PROGRAMS: [string, string, string][] = [
 ["cat(\"a\\n\"); tryCatch(tapply(1, 1, sum), error = function(e) \"fallback\")\n", "a\n", "could not find function \"tapply\" (R has it: not implemented in Sagebrush yet)"],
 ["tryCatch(tapply, error = function(e) \"fallback\")\n", "", "object 'tapply' not found (R has it: not implemented in Sagebrush yet)"],
 ["r <- try(tapply(1, 1, sum), silent = TRUE); cat(\"after\\n\")\n", "", "could not find function \"tapply\" (R has it"],
 ["x <- 1:3; tryCatch({ body(x) <- 2; x }, error = function(e) \"fallback\")\n", "", "could not find function \"body<-\" (R has it"],
 ["tryCatch(sapply(\"a\", \"tapply\", pattern = \"a\", replacement = \"b\"), error = function(e) \"fallback\")\n", "", "could not find function \"tapply\" (R has it"],
 ["f <- function() { on.exit(return(\"exit\")); tapply(1, 1, sum) }; f()\n", "", "could not find function \"tapply\" (R has it"],
 ["suppressPackageStartupMessages(library(dplyr)); tryCatch(mutate(data.frame(a = \"a\"), b = tapply(1, 1, sum)), error = function(e) \"fallback\")\n", "", "could not find function \"tapply\" (R has it"],
 ["tryCatch(try(stop(\"x\"), outFile = stdout()), error = function(e) \"fallback\")\n", "", "doesn't support try(outFile =)"],
 ["tryCatch({ cat(\"a\\n\"); tapply(1, 1, sum) }, error = function(e) \"E\", warning = function(w) \"W\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "a\n", "could not find function \"tapply\" (R has it"],
 ["tryCatch({ cat(\"a\\n\"); try(1, outFile = stdout()) }, error = function(e) \"E\", warning = function(w) \"W\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "a\n", "doesn't support try(outFile =)"],
 ["tryCatch(tryCatch(stop(\"a\"), error = function(e) try(1, outFile = stdout()), finally = cat(\"fin\\n\")), error = function(e) \"E\", warning = function(w) \"W\", condition = function(c) \"C\")\n", "", "doesn't support try(outFile =)"],
 ["tryCatch(tryCatch(1, finally = { cat(\"fin\\n\"); try(1, outFile = stdout()) }), error = function(e) \"E\", warning = function(w) \"W\", condition = function(c) \"C\")\n", "fin\n", "doesn't support try(outFile =)"],
 ["f <- function() { on.exit(cat(\"exit\\n\")); try(1, outFile = stdout()) }; tryCatch(f(), error = function(e) \"E\", warning = function(w) \"W\", condition = function(c) \"C\")\n", "", "doesn't support try(outFile =)"],
 ["tryCatch(stop(\"a\"), function(e) 1)\n", "", "doesn't support tryCatch() with an unnamed handler"],
 ["f <- function(n) f(n + 1); tryCatch(f(1), stackOverflowError = function(e) \"S\")\n", "", "nested too deeply"],
 ["tryCatch({ cat(\"a\\n\"); simpleError(try(1, outFile = stdout())) }, error = function(e) \"E\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "a\n", "doesn't support try(outFile =)"],
 ["tryCatch(stop(\"a\", tapply(1, 1, sum)), error = function(e) \"E\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "", "could not find function \"tapply\" (R has it"],
 ["tryCatch(warning(simpleWarning(\"a\"), immediate. = TRUE), condition = function(e) \"E\", finally = cat(\"fin\\n\"))\n", "", "doesn't support warning(immediate. = TRUE)"],
 ["withCallingHandlers({ cat(\"a\\n\"); try(1, outFile = stdout()) }, error = function(e) cat(\"E\\n\"), warning = function(w) cat(\"W\\n\"), message = function(m) cat(\"M\\n\"), condition = function(c) cat(\"C\\n\"))\n", "a\n", "doesn't support try(outFile =)"],
 ["withCallingHandlers({ cat(\"a\\n\"); tapply(1, 1, sum) }, error = function(e) cat(\"E\\n\"), warning = function(w) cat(\"W\\n\"), message = function(m) cat(\"M\\n\"), condition = function(c) cat(\"C\\n\"))\n", "a\n", "could not find function \"tapply\" (R has it"],
 ["withRestarts(withCallingHandlers(tapply(1, 1, sum), condition = function(c) invokeRestart(\"r\")), r = function() \"R\")\n", "", "could not find function \"tapply\" (R has it"],
 ["f <- function() { on.exit(cat(\"exit\\n\")); try(1, outFile = stdout()) }; tryCatch(withRestarts(withCallingHandlers(f(), condition = function(c) invokeRestart(\"r\")), r = function() \"R\"), finally = cat(\"fin\\n\"))\n", "", "doesn't support try(outFile =)"],
 ["withRestarts(invokeRestart(\"r\"), r = function() try(1, outFile = stdout())); cat(\"no\\n\")\n", "", "doesn't support try(outFile =)"],
 ["f <- function() warning(\"w\"); withCallingHandlers(f(), warning = function(w) try(1, outFile = stdout()), condition = function(c) cat(\"C\\n\"))\n", "", "doesn't support try(outFile =)"],
 ["tryCatch(withCallingHandlers(as.integer(\"w\"), warning = function(w) tapply(1, 1, sum)), condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "", "could not find function \"tapply\" (R has it"],
 ["f <- function(n) f(n + 1); withCallingHandlers(f(1), error = function(e) cat(\"E\\n\"))\n", "", "calls nested too deeply"],
 ["withRestarts(withCallingHandlers(numeric(1e12), error = function(e) cat(\"E\\n\"), warning = function(w) cat(\"W\\n\"), message = function(m) cat(\"M\\n\"), condition = function(c) cat(\"C\\n\"), error = function(e) invokeRestart(\"r\")), r = function() \"R\")\n", "", "cannot allocate vector of size"],
 ["tryCatch({ cat(\"a\\n\"); eval(quote({ on.exit(cat(\"exit\\n\")); numeric(1e12) })) }, error = function(e) \"E\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "a\n", "cannot allocate vector of size"],
 ["withRestarts(withCallingHandlers(eval(parse(text = \"numeric(1e12)\")), condition = function(c) invokeRestart(\"r\")), r = function() \"R\")\n", "", "cannot allocate vector of size"],
 ["tryCatch(stop(\"a\"), error = function(e) eval(quote(numeric(1e12))), finally = cat(\"fin\\n\"))\n", "", "cannot allocate vector of size"],
 ["f <- function(n) eval(quote(f(n + 1))); tryCatch(f(1), stackOverflowError = function(e) \"S\")\n", "", "nested too deeply"],
 ["f <- function(n) tryCatch(eval(quote(f(n + 1))), warning = function(w) 1); f(1)\n", "", "nested too deeply"],
 ["tryCatch(eval(quote({ on.exit(cat(\"exit\\n\")); tapply(1, 1, sum) })), error = function(e) \"E\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "", "could not find function \"tapply\" (R has it"],
 ["tryCatch(eval(parse(text = \"try(1, outFile = stdout())\")), error = function(e) \"E\", condition = function(c) \"C\", finally = cat(\"fin\\n\"))\n", "", "doesn't support try(outFile =)"],
 ["withCallingHandlers(1, function(w) 1)\n", "", "doesn't support withCallingHandlers() with an unnamed handler"],
 ["withRestarts(1, function(w) 1)\n", "", "doesn't support withRestarts() with an unnamed restart"],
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
 ["e <- tryCatch(stop(\"a\"), error = function(e) e); stop(e)\n", "", "a call of its own code"],
 ["e <- tryCatch(stop(\"a\"), error = function(e) e); identical(conditionCall(e), conditionCall(e))\n", "", "doesn't support identical() of this kind of value"],
 ["simpleError(stop(\"a\"))\n", "", "Error: a\n"],
 ["sapply(\"a\", stop)\n", "", "Error: a\n"],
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

test("Stop at any point of a statement, its clean-up too, leaves nothing to the next cell", { timeout: 300000 }, () => {
  // (a KeyboardInterrupt raised at the lines of the evaluator and the condition system, one run for each)
  const r = spawnSync("python3", ["-I", "-B", "-c", `
import json, sys
sys.path.insert(0, "lib")
import _rill
from _rill import eval as ev, mem
FILES = ("eval.py", "conditions.py", "jumps.py", "errors.py", "tries.py", "warnings.py", "evalenv.py", "envs.py", "sysframes.py", "__init__.py", "mem.py")
PROGRAMS = ['f <- function(n) if (n > 3) stop("x") else tryCatch(f(n + 1), warning = function(w) 1, finally = 1); try(f(1), silent = TRUE)',
  'g <- function(n) { delayedAssign("i", if (n > 2) stop("z") else g(n + 1)); on.exit(1); i }; try(g(1), silent = TRUE)',
  'h <- function() { on.exit(k()); stop("a") }; k <- function() withRestarts(invokeRestart("r", 1), r = function(x) x); tryCatch(h(), error = function(e) 2)',
  'suppressWarnings(as.integer("a")); withCallingHandlers(warning("w"), warning = function(w) invokeRestart("muffleWarning"))',
  'local({ eval(quote({ on.exit(1); with(list(a = 1), sum(a)) })) })']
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
bad, points = [], 0
STEP = 7      # (each point takes 3 ms; every one was run when this was written: 16,597)
for program in PROGRAMS:
    n = 0
    while True:
        n += 1
        left = [n]
        def line(frame, event, arg):
            if event == "line":
                left[0] -= 1
                if left[0] == 0:
                    sys.settrace(None)
                    raise KeyboardInterrupt
            return line
        def call(frame, event, arg):
            f = frame.f_code.co_filename
            return line if "/_rill/" in f and f.rsplit("/", 1)[1] in FILES else None
        s, out = session()
        sys.settrace(call)
        got = cell(program)
        sys.settrace(None)
        if left[0] > 0:
            break
        n += STEP - 1
        points += 1
        state = [len(s.stacks), s.depth, s.frame is None, s.handlers is None, s.restarts is None, len(s.scopes), mem.open_bytes()]
        after = follow(s, out)
        if after != want or got != "stopped":
            bad.append([program[:30], n, got, state, after])
print(json.dumps([want, points, bad[:4]]))
`], { cwd: ROOT, encoding: "utf8", timeout: 280000 });
  assert.equal(r.status, 0, r.stderr);
  const [want, points, bad] = JSON.parse(r.stdout);
  assert.equal(want, '[1] TRUE\n[1] NA\nWarning message:\nNAs introduced by coercion \nWarning message:\nIn m() : w1\n[1] 0\n[1] 1\n[1] "E"\n[1] 7\nError: later\n');
  assert.ok(points > 1500, String(points));
  assert.deepEqual(bad, []);
});

test("deparse(), bquote(splice =), as.expression(), c(), do.call() and parse() reserve what they build", () => {
  const r = spawnSync("python3", ["-I", "-B", "-c", `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
import _rill
from _rill import mem
rows = []
for setup, src in (
        ('x <- quote(a); for (i in 1:8000) x <- call("{", x)', "r <- deparse(x)"),
        ("x <- 1:30000", "r <- bquote(f(..(x), ..(x), ..(x), ..(x), ..(x), ..(x), ..(x), ..(x), ..(x), ..(x)), splice = TRUE)"),
        ("x <- 1:300000", "r <- as.expression(x)"), ("x <- 1:300000", "r <- c(quote(a), x)"),
        ("x <- as.list(1:200000)", "r <- do.call(list, x)"),
        ('x <- paste(rep("a", 100000), collapse = "+")', "r <- parse(text = x)")):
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
        row += [out[0][:29] if out else "", used <= max(peak[0], 1 << 20) if allowed == 1 << 40 else used <= allowed]
    rows.append(row)
print(json.dumps(rows))
`], { cwd: ROOT, encoding: "utf8", timeout: 280000 });
  assert.equal(r.status, 0, r.stderr);
  for (const row of JSON.parse(r.stdout)) assert.deepEqual(row.slice(1), ["", true, "Error: cannot allocate vector", true], row[0]);
});
