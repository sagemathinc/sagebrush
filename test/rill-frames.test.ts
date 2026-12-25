import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// What the evaluator gives Rill's parts through lib/_rill/adapt.py: the call of a running function (its arguments, note,
// who made it), what runs when a frame is left, jumps, the search path as a list.  Seen by a small part,
// test/rill-parts/frames/, registered in a temporary copy of lib/_rill, never in the tree.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const PROBE = join(ROOT, "test", "rill-parts", "frames");

/** Runs a Python program beside a copy of lib/_rill that has the part "probe". */
function beside<T>(use: (run: (program: string) => string, dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "rill-frames-"));
  try {
    cpSync(join(ROOT, "lib", "_rill"), join(dir, "_rill"), { recursive: true, filter: (p) => !p.endsWith("__pycache__") });
    const parts = join(dir, "_rill", "parts");
    cpSync(join(PROBE, "names.py"), join(parts, "names", "probe.py"));
    cpSync(join(PROBE, "part_probe"), join(parts, "probe"), { recursive: true });
    appendFileSync(join(parts, "names", "__init__.py"), "\nfrom . import probe\n");
    return use((program) => {
      writeFileSync(join(dir, "program.py"), `import _rill\nassert _rill.__file__.startswith(${JSON.stringify(dir)}), _rill.__file__\n${program}`);
      const r = spawnSync(process.execPath, [CLI, "program.py"], { cwd: dir, encoding: "utf8", timeout: 200000 });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      return r.stdout;
    }, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Each program in a session of its own: what it prints, errors and warnings after it. */
function check(cases: [string, string][]) {
  beside((run) => {
    const text = run(`import json
cases = json.loads(${JSON.stringify(JSON.stringify(cases.map(([src], i) => [i, src])))})
print(json.dumps([r["stdout"] + r["stderr"] for r in _rill.run_cases(cases)]))
`);
    const got = JSON.parse(text) as string[];
    for (const [i, [src, want]] of cases.entries()) assert.equal(got[i], want, src);
  });
}

const T = "[1] TRUE\n", F = "[1] FALSE\n";
const refused = (what: string) => `Error: Sagebrush's R doesn't support ${what} yet\n`;

test("a frame has the arguments as the caller gave them, unevaluated and the same objects as the formals'", { timeout: 240000 }, () => {
  check([
    // (by place, by name, through `...`, empty; "!": evaluated)
    ["f <- function(x, y, ...) { a <- given(); y; print(a); print(given()); same_args() }\ng <- function(...) f(3, ..., q = )\ng(y = cat('once\\n'), z = 5)",
      "once\n[1] \"=3\"                 \"y=cat(\\\"once\\\\n\\\")\" \"z=5\"               \n[4] \"q=<empty>\"         \n"
      + "[1] \"=3\"                  \"y=cat(\\\"once\\\\n\\\")!\" \"z=5\"                \n[4] \"q=<empty>\"          \n[1] TRUE TRUE\n"],
    ["f <- function(x, y) given(); f(y = 1); f(, 2); f()", "[1] \"y=1\"\n[1] \"=<empty>\" \"=2\"      \ncharacter(0)\n"],
    // (more arguments than formals, all of them in `...`)
    ["f <- function(...) given(); f(1, b = 2, 3)", "[1] \"=1\"  \"b=2\" \"=3\" \n"],
    // (evaluated through .args, the formal isn't again; the list emptied changes no binding)
    ["f <- function(x, y = 9) { n <- force_given(); c(n, x, y) }; f({ cat('x\\n'); 4 })", "x\n[1] 1 4 9\n"],
    ["f <- function(x) { x <- 0; given() }; f(1 + 1)", "[1] \"=1 + 1\"\n"],
    ["f <- function() caller_call(); g <- function(a) f(); g(1); f()", "[1] \"g(1)\"\nNULL\n"],
    // (an environment that isn't a call's)
    ["local(given())", refused("the running function of this environment")],
  ]);
});

test("a frame says whether the program wrote its call, and has the note and the call of a Run", { timeout: 240000 }, () => {
  check([
    ["f <- function() by_program(); f(); g <- function() f(); g(); (function() by_program())(); local(f()); h <- function(x) x; h(f())", T.repeat(5)],
    ["f <- function() by_program(); sapply(1, function(i) by_program()); do.call(f, list()); do.call('f', list()); run_plain(f); call_by(f)", F.repeat(5)],
    ["f <- function(n) if (n) Recall(n - 1) else by_program(); f(1); f(0)", F + T],
    ["f <- function(...) { print(call_shown()); print(note()); print(note()); given() }; h <- function(a) run_noted(f, a, 2, k = 3); h(1)",
      "[1] \"run_noted(f, a, 2, k = 3)\"\n[1] \"noted\"\n[1] \"set\"\n[1] \"=a\"  \"=2\"  \"k=3\"\n"],
    ["f <- function(...) c(is.null(call_shown()), is.null(note())); run_plain(f, 1); f(); sapply(1, function(i) call_shown())",
      "[1] TRUE TRUE\n[1] FALSE  TRUE\n[1] \"FUN(X[[i]], ...)\"\n"],
    // (the value comes back; an error and a warning name the Run's call)
    ["run_noted(sum, 1, 2); run_noted(function(x) as.integer('a'), 1); run_noted(function(x) stop('no'), 1)",
      "[1] 3\n[1] NA\nWarning message:\nIn run_noted(function(x) as.integer(\"a\"), 1) : NAs introduced by coercion\n"
      + "Error in run_noted(function(x) stop(\"no\"), 1) : no\nCalls: run_noted -> run_noted\n"],
  ]);
});

const LEAVE = "start_leaving(); f <- function(x) { leaving(cat('f1 ')); leaving(cat('f2')); x }; g <- function(x) { leaving(cat('g')); f(x) }; ";

test("what a part left in a frame runs at its end: a return, return(), an error, a jump", { timeout: 240000 }, () => {
  check([
    [LEAVE + "f(1); h <- function() { leaving(cat('h')); return(2); 3 }; h()", "<endingf1 f2>\n[1] 1\n<endingh>\n[1] 2\n"],
    [LEAVE + "tryCatch(g(stop('e')), error = function(e) 'caught'); f(stop('top'))", "<passingf1 f2>\n<passingg>\n[1] \"caught\"\n<passingf1 f2>\nError: top\n"],
    // (a jump over two frames; the value is the call's that made the target, or what it makes of the jump)
    [LEAVE + "escape(g(leap(7))); escape_caught(g(leap('v'))); escape(escape(leap(1)))", "<passingf1 f2>\n<passingg>\n[1] 7\n<passingf1 f2>\n<passingg>\n[1] \"caught\" \"v\"     \n[1] 1\n"],
    [LEAVE + "escape(call_by(function() g(leap(3)))); escape(sapply(1:3, function(i) if (i == 2) leap('out') else i))", "<passingf1 f2>\n<passingg>\n[1] 3\n[1] \"out\"\n"],
    // (today's on.exit() and tryCatch() on the way of a jump)
    ["f <- function() { on.exit(cat('today\\n')); tryCatch(leap(4), error = function(e) 0); 5 }; escape(f())", "today\n[1] 4\n"],
    // (an error in the exit code is the frame's outcome, and ends that code)
    ["start_leaving(); f <- function() { leaving(stop('in exit')); leaving(cat('lost')); 1 }; tryCatch(f(), error = function(e) conditionMessage(e))", "<ending[1] \"in exit\"\n"],
    ["start_leaving(); f <- function() { leaving(return(5)); leaving(cat(' next')); 1 }; f()", "<ending jumped next>\n[1] 1\n"],
    // (a jump to a call that is over)
    [LEAVE + "escape_caught(1); f(leap_late(2))", "[1] 1\n" + refused("a jump to a call that has ended")],
    // (return(), break and next pass a part's generator, which may do its last work)
    ["f <- function() { last_of(return('r'), cat('last\\n')); 2 }; f()", "last\n[1] \"r\"\n"],
    ["for (i in 1:3) last_of({ if (i == 2) next; cat(i, '') }, cat('last\\n')); for (i in 1:3) last_of(break, cat('l\\n')); i", "1 last\nlast\n3 last\nl\n[1] 1\n"],
    ["for (i in 1:2) { cat(i, ''); delayedAssign(break, 1) }", "1 " + refused("break in this argument")],
  ]);
});

test("on.exit() is as it was while no part leaves frames, and never runs beside a part's", { timeout: 240000 }, () => {
  const f = "f <- function() { on.exit(cat('one\\n')); on.exit(cat('two\\n'), add = TRUE); 1 }; ";
  check([
    [f + "f(); start_leaving(); f(); stop_leaving(); f()", "one\ntwo\n[1] 1\n".repeat(3)],
    ["f <- function() { leaving(cat('x')); 1 }; f()", "[1] 1\n"],
    ["f <- function() { on.exit(cat('today\\n')); leaving(cat('x')); 1 }; f(); start_leaving(); f()", "today\n[1] 1\n" + refused("two kinds of on.exit() in one function")],
  ]);
});

test("Stop goes through every frame a part leaves; a second one ends the exit code", { timeout: 240000 }, () => {
  beside((run) => {
    const out = run(`
from _rill import base
from _rill.eval import Session
from _rill.parse import parse
out = []
s = Session(out.append, out.append)
def stop(sess, call, args):
    raise KeyboardInterrupt
base.BUILTINS["sum"] = stop
def go(src):
    for e in parse(src):
        s.evaluate(e)
def stopped(src):
    del out[:]
    try:
        go(src)
    except KeyboardInterrupt:
        print("".join(out).replace("\\n", ""), s.depth, len(s.stacks), s.frame)
go("start_leaving(); f <- function() { leaving(cat('f1 ')); leaving(cat('f2')); sum(1) }; g <- function() { leaving(cat('g')); k <<- 1; f() }")
stopped("g()")
stopped("tryCatch(sapply(1:2, function(i) g()), error = function(e) 1)")
go("h <- function() { leaving(cat('h')); leaving(stop('no')); leaving(cat('lost')); g() }; o <- function() { leaving(cat('o')); h() }")
stopped("o()")
go("h <- function() { leaving(cat('h')); leaving(sum(1)); leaving(cat('lost')); f() }")
stopped("o()")
stopped("stop_leaving(); (function() { on.exit(cat('today')); sum(1) })()")
print(s.evaluate(parse("k")[0]).data)
`);
    assert.equal(out, "<passingf1 f2><passingg> 0 0 None\n<passingf1 f2><passingg> 0 0 None\n<passingf1 f2><passingg><passingh<passingo> 0 0 None\n"
      + "<passingf1 f2><passingh 0 0 None\n 0 0 None\n[1.0]\n");
  });
});

test("5,000 nested calls and 100,000 in a loop, with .args kept and exit code left: no recursion of the host", { timeout: 240000 }, () => {
  check([
    ["options(expressions = 500000); f <- function(n) if (n == 0) length(given()) else f(n - 1); f(5000)", "[1] 1\n"],
    ["options(expressions = 500000); start_quiet(); k <- 0; f <- function(n) { leaving(k <<- k + 1); if (n == 0) leap('deep') else f(n - 1) }; escape(f(5000)); k", "[1] \"deep\"\n[1] 5001\n"],
    ["f <- function(x) x; for (i in 1:100000) f(i); i", "[1] 100000\n"],
    ["f <- function() f(); f()", "Error: evaluation nested too deeply: infinite recursion / options(expressions=)?\n"],
  ]);
});

const PLACES = ["stats", "graphics", "grDevices", "utils", "datasets", "methods"].map((n) => "package:" + n).concat("Autoloads");
const lines = (...names: string[]) => names.map((n) => n + "\n").join("");
const SHOW = "cat(search(), sep = '\\n'); ";

test("the search path is search()'s, before and after library(), and each environment's parent is the next", { timeout: 240000 }, () => {
  const plain = lines(".GlobalEnv", ...PLACES, "package:base");
  const wider = lines(".GlobalEnv", "package:dplyr", ...PLACES, "package:base");
  check([
    [SHOW + "cat(path_labels(), sep = '\\n'); cat(parents(), sep = '\\n'); " + SHOW, plain + lines(...PLACES) + lines(...PLACES, "base") + plain],
    ["library(dplyr, warn.conflicts = FALSE); " + SHOW + "cat(path_labels(), sep = '\\n'); " + SHOW, wider + lines("package:dplyr", ...PLACES) + wider],
    ["invisible(path_labels()); library(dplyr, warn.conflicts = FALSE); " + SHOW + "cat(parents(), sep = '\\n')", wider + lines("package:dplyr", ...PLACES, "base")],
    ["library(dplyr, warn.conflicts = FALSE); take_off('package:dplyr'); " + SHOW + "exists('mutate'); library(dplyr, warn.conflicts = FALSE); search()[2]; exists('mutate')",
      plain + F + "[1] \"package:dplyr\"\n" + T],
  ]);
});

test("an environment a part puts on the path or takes off counts at once for variables, functions and <<-", { timeout: 240000 }, () => {
  check([
    // (in front of one another, behind the global environment)
    ["put_on(list(x = 1, y = 2), 'A'); put_on(list(x = 5), 'B'); search()[1:4]; x; y; take_off('B'); x; x <- 0; x; rm(x); x; take_off('A'); exists('x'); x",
      "[1] \".GlobalEnv\"    \"B\"             \"A\"             \"package:stats\"\n[1] 5\n[1] 2\n[1] 1\n[1] 0\n[1] 1\n" + F + "Error: object 'x' not found\n"],
    // (a variable that isn't a function hides none; one that is does, by name too)
    ["put_on(list(c = 3, sum = 'no', sd = function(x) 'mine'), 'L'); c(1, 2); c; sum(1, 2); get('sum', mode = 'function')(4, 5); get('sum'); sd(1:3); sapply(1:2, sd); sapply(1, 'sd'); take_off('L'); sd(1:3)",
      "[1] 1 2\n[1] 3\n[1] 3\n[1] 9\n[1] \"no\"\n[1] \"mine\"\n[1] \"mine\" \"mine\"\n[1] \"mine\"\n[1] 1\n"],
    ["put_on(list(`if` = function(a, b) 'mine'), 'L'); if (TRUE) 1; take_off('L'); if (TRUE) 1", "[1] \"mine\"\n[1] 1\n"],
    // (observed, R 4.5.3: <<- changes the attached copy and makes no global variable)
    ["put_on(list(x = 1), 'L'); x <<- 5; exists('x', inherits = FALSE); x; f <- function() { x <<- 7; x[2] <<- 8 }; f(); x; assign('x', 9, inherits = TRUE); x; take_off('L'); exists('x')",
      F + "[1] 5\n[1] 7 8\n[1] 9\n" + F],
    ["put_on(list(a = 1), 'L'); path_set('L', 'b', 9); b; seen_on('L', 'a'); seen_on('L', 'q')", "[1] 9\n[1] \"found\" \"2\"    \n[1] \"nothing\" \"2\"      \n"],
    // (behind some of R's own packages: found, unless R has the name too)
    ["put_on(list(zz = 1, sd = 2), 'L', 4); search()[4]; zz; zz <<- 3; zz; sd",
      "[1] \"L\"\n[1] 1\n[1] 3\n" + refused("'sd', which 'L' and R's own packages have, with some of them before it on the search path")],
    ["put_on(list(sd = 2), 'L', 4); sd <<- 3", refused("<<- to 'sd', which 'L' and R's own packages have")],
  ]);
});

test("a change of the path that is refused leaves it; R's own packages don't tell their names", { timeout: 240000 }, () => {
  const own = "[1] \"taking one of R's own packages off the search path, or moving it\"\n";
  const odd = "[1] \"a place on the search path for anything but an environment with a label\"\n";
  check([
    ["for (h in c('own out', 'clear', 'turned', 'no label', 'global', 'number')) print(path_bad(h)); put_on(list(), 'E'); path_bad('twice'); search()[2:3]",
      own.repeat(3) + odd.repeat(3) + "[1] \"an environment that stands on the search path twice\"\n[1] \"E\"             \"package:stats\"\n"],
    ["seen_on('package:stats', 'mpg'); seen_on('package:stats', 'sd')", "[1] \"nothing\"       \"names refused\"\n" + refused("a variable of package:stats's environment")],
    ["path_set('package:stats', 'b', 9)", refused("a variable of this environment")],
  ]);
});

test("files.open refuses in every mode and touches nothing, and the clock refuses", { timeout: 240000 }, () => {
  beside((run, dir) => {
    writeFileSync(join(dir, "kept.txt"), "as it was\n");
    const out = run(`import sys
for name in ("kept.txt", "new.txt"):
    for mode in "rwa":
        _rill.run("open_file('%s', '%s')" % (name, mode), sys.stdout.write, sys.stdout.write)
_rill.run("read_clock()", sys.stdout.write, sys.stdout.write)
import os
print(sorted(n for n in os.listdir(".") if n.endswith(".txt")))
`);
    assert.equal(out, "Error: reading and writing files isn't available in R yet\n".repeat(6)
      + "Error: Sagebrush's R can't measure the session's user and system time here\n['kept.txt']\n");
    assert.equal(readFileSync(join(dir, "kept.txt"), "utf8"), "as it was\n");
  });
});
