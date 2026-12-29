import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { beside, check, F, refused, T } from "./rill-probe";

// More of what the evaluator gives Rill's parts (rill-frames.test.ts): return(), break and next where a function runs
// outside the evaluator's main loop, a part that loses one of them, where a function was called (parent.frame()), what is
// let go when a call ends, and long programs at the border of what can be read.

const LAST = "k <- function(x) call_by(function() last_of(x, cat('last '))); ";
const lost = (what: string, where: string) => `Error: Sagebrush's R made a mistake: ${what} was lost in the call of ${where}()\n`;

test("return(), break and next leave every frame and generator on the way, also outside the evaluator's main loop", { timeout: 240000 }, () => {
  check([
    ["start_leaving(); f <- function() { g <- function(x) { leaving(cat('g')); call_by(function() { leaving(cat('inner')); x }) }; g(return(5)); 6 }; f()",
      "<passinginner>\n<passingg>\n[1] 5\n"],
    ["f <- function() { " + LAST + "k(return(3)); 6 }; f()", "last [1] 3\n"],
    [LAST + "for (i in 1:2) { cat(i, ''); k(break) }; i", "1 last [1] 1\n"],
    [LAST + "for (i in 1:2) { cat(i, ''); k(next); cat('lost') }; i", "1 last 2 last [1] 2\n"],
    ["start_leaving(); f <- function() { y <- 1; k <- function(x) { seen(y) <- function() { leaving(cat('s')); x } }; k(return(3)); 6 }; f()", "<passings>\n[1] 3\n"],
    // (two such loops, one inside the other; the exit code's own error goes on in its place)
    ["f <- function() { k <- function(x) call_by(function() { on.exit(cat('outer ')); call_by(function() { on.exit(cat('inner ')); x }) }); k(return(3)); 6 }; f()", "inner outer [1] 3\n"],
    ["f <- function() { k <- function(x) call_by(function() { on.exit(stop('exit')); x }); caught(k(return(3))) }; f()", "[1] \"caught exit\"\n"],
    // (observed, R 4.5.3, with get("f") and mget("f"): today's on.exit())
    ["top <- function() { g <- function(f) { mget('f'); cat('lost') }; g((function(p) { on.exit(cat('inner\\n')); p })(return(5))); 6 }; top()", "inner\n[1] 5\n"],
    // (observed, R 4.5.3: the function to return from is over, and what is running is still left)
    ["mk <- function() (function(x) function() x)(return(5)); h <- mk(); f <- function() { on.exit(cat('exit\\n')); h() }; f()", "exit\nError: no function to return from, jumping to top level\n"],
  ]);
});

test("return() whose function has ended is R's error where it stands, with and without on.exit()", { timeout: 240000 }, () => {
  const NONE = "no function to return from, jumping to top level", error = `Error: ${NONE}\n`;
  const made = 'make <- function() { delay <- function(v) function() v; delay(return("late")) }; g <- make(); ';
  const forms = ["g()", "g() + 1", "x <- 1; x[g()] <- 2", "while (g()) 1", "if (g()) 1", "for (i in g()) 1", "repeat g()", "switch(g(), 1)", "do.call(g, list())",
    "f <- function() g(); f()", "f <- function(a = g()) a; f()", "Reduce(function(a, b) g(), 1:3)", "sapply(1:2, function(i) g())", "lapply(1:2, function(i) g())",
    "local(g())", "mean(g())", "c(1, g())", "f <- function(v) get('v'); f(g())", "f <- function(v) mget('v'); f(g())", "delayedAssign('q', g()); q"];
  check([
    ...forms.map((use): [string, string] => [made + use, error]),
    // (the frame is left with its exit code; a tryCatch() around it, near or far, has the error: observed, R 4.5.3)
    ...forms.map((use): [string, string] => [made + `h <- function() { on.exit(cat("exit\\n")); ${use} }; h()`, "exit\n" + error]),
    ...forms.map((use): [string, string] => [made + `h <- function() { on.exit(cat("exit\\n")); ${use} }; tryCatch(h(), error = function(e) conditionMessage(e))`, `exit\n[1] "${NONE}"\n`]),
    [made + "tryCatch(g(), error = function(e) 'caught')", '[1] "caught"\n'],
    [made + "f <- function() tryCatch(g(), error = function(e) 'inner'); f(); 3", '[1] "inner"\n[1] 3\n'],
    [made + "h <- function() { on.exit(return(4)); g() }; h(); cat('on\\n')", "[1] 4\non\n" + error],
    [made + "caught(g())", `[1] "caught ${NONE}"\n`],
    ["d <- function(x) function() x; g <- function() d(return(1)); x <- g(); x()", error],
    ["delayedAssign('z', return(1), assign.env = globalenv()); z", error],
    ["f <- function() delayedAssign('z', return(1), assign.env = globalenv()); f(); z", error],
    ["check <- function(ok, otherwise) { function() if (!ok) otherwise }; f <- function(x) check(x > 0, return('bad')); g <- f(-1); g()", error],
    // (one that still runs, reached from an evaluation inside another)
    ["f <- function() { h <- function(v) get('v'); sapply(1:2, function(i) h(return(i))); 5 }; f(); f <- function() { h <- function(v) mget('v'); h(return(9)); 5 }; f()", "[1] 5\n[1] 9\n"],
  ]);
  beside((run) => {
    // (a cell of a shared session, which goes on)
    const out = run(`from _rill import mem
print(_rill.run_cell(${JSON.stringify(made + "g()")}), _rill.run_cell("k <- 2"), len(_rill.session().stacks), mem.open_bytes())
`);
    assert.equal(out.split("\n").slice(-2)[0], "1 0 0 0");
  });
});

test("inside with() and a formula's data, return() whose function has ended is the same error, naming no call", { timeout: 240000 }, () => {
  const NONE = "no function to return from, jumping to top level";
  const made = "mk <- function() delayedAssign('z', return('late'), assign.env = globalenv()); mk(); ";
  const uses = ["with(data.frame(u = 1:2), z)", "x <- data.frame(u = 1:2); x$w <- with(x, u * z)", "with(mtcars, if (z) 1)", "with(mtcars, mean(mpg) + z)",
    "with(mtcars, with(iris, z))", "aggregate(mpg ~ cyl, z, mean)", "aggregate(mpg ~ z, mtcars, mean)", "model.frame(~ z)", "model.matrix(~ z)"];
  check([
    ...uses.map((use): [string, string] => [made + use, `Error: ${NONE}\n`]),
    ...uses.map((use): [string, string] => [made + `tryCatch({ ${use} }, error = function(e) conditionMessage(e))`, `[1] "${NONE}"\n`]),
    // (a formula's data inside a formula's data; R has a line "Calls:" too)
    ...["model.frame", "model.matrix"].flatMap((outer) => ["model.frame(~ z)", "nrow(model.frame(~ z))", "model.matrix(~ z)", "aggregate(mpg ~ z, mtcars, mean)", "with(mtcars, z)"].flatMap((inner): [string, string][] => [
      [made + `${outer}(~ ${inner})`, `Error: ${NONE}\n`],
      [made + `tryCatch(${outer}(~ ${inner}), error = function(e) "caught")`, "[1] \"caught\"\n"],
    ])),
    // (as.list() of a running function's environment)
    ["d <- function(v) function() v; mk <- function() d(return(1)); x <- mk(); g <- function(v) environment(); as.list(g(x()))", `Error: ${NONE}\n`],
  ]);
});

test("in dplyr's verbs return() whose function has ended is dplyr's error, naming the argument and the group", { timeout: 240000 }, () => {
  // (observed, R 4.5.3 with dplyr)
  const made = "library(dplyr, warn.conflicts = FALSE); mk <- function() delayedAssign('z', return('late'), assign.env = globalenv()); mk(); ";
  const first = "\u2139 In group 1: `cyl = 4`.", cause = ["Caused by error:", "! no function to return from, jumping to top level"];
  const uses: [string, string, string[]][] = [
    ["mutate(mtcars, a = z)", "mutate", ["\u2139 In argument: `a = z`."]],
    ["filter(mtcars, z)", "filter", ["\u2139 In argument: `z`."]],
    ["summarise(mtcars, a = z)", "summarise", ["\u2139 In argument: `a = z`."]],
    ["mutate(group_by(mtcars, cyl), a = z)", "mutate", ["\u2139 In argument: `a = z`.", first]],
    ["filter(group_by(mtcars, cyl), z)", "filter", ["\u2139 In argument: `z`.", first]],
    ["summarise(group_by(mtcars, cyl), a = z)", "summarise", ["\u2139 In argument: `a = z`.", first]],
  ];
  check(uses.flatMap(([use, verb, lines]): [string, string][] => [
    [made + use, [`Error in \`${verb}()\`:`, ...lines, ...cause].join("\n") + "\n"],
    [made + `tryCatch(${use}, error = function(e) conditionMessage(e))`, `[1] "${[...lines, ...cause].join("\\n")}"\n`],
  ]));
});

test("an error that exit code ends is still written, with the warnings before it, unless something may catch it", { timeout: 240000 }, () => {
  // (observed, R 4.5.3, but for the last three; with mget() R has a line "Calls:" too)
  const f = "f <- function() { on.exit(return(4)); stop('a') }; ", a = "Error in f() : a\n", nan = "Warning message:\nIn log(-1) : NaNs produced\n";
  check([
    [f + "f(); cat('on\\n')", "[1] 4\non\n" + a],
    [f + "g <- function() { f(); 5 }; g()", "[1] 5\n" + a + "Calls: g -> f\n"],
    [f + "for (i in 1:2) f()", a + a],
    ["f <- function() { on.exit(stop('b')); stop('a') }; f()", a + "Error in f() : b\n"],
    ["f <- function() { on.exit(stop('b')); stop('a') }; g <- function() { on.exit(return(7)); f() }; g()", `[1] 7\n${a}Calls: g -> f\nError in f() : b\nCalls: g -> f\n`],
    ["f <- function(v) { on.exit(v); stop('a') }; for (i in 1:3) { cat(i, ''); f(break) }; i", "1 [1] 1\nError in f(break) : a\n"],
    ["f <- function() { on.exit(return(4)); nosuch }; f()", "[1] 4\nError in f() : object 'nosuch' not found\n"],
    // (the warnings: those before the error go with it, a later one is the statement's)
    ["f <- function() { on.exit({ sqrt(-1); return(4) }); log(-1); stop('a') }; f(); 3", `[1] 4\n[1] 3\n${a}In addition: ${nan}Warning message:\nIn sqrt(-1) : NaNs produced\n`],
    ["f <- function() { on.exit({ sqrt(-1); stop('b') }); log(-1); stop('a') }; f()", `${a}In addition: ${nan}Error in f() : b\nIn addition: Warning message:\nIn sqrt(-1) : NaNs produced\n`],
    ["f <- function() { on.exit(stop('b')); log(-1); stop('a') }; g <- function() { on.exit({ sqrt(-1); return(3) }); f() }; g()",
      `[1] 3\n${a}Calls: g -> f\nIn addition: ${nan}Error in f() : b\nCalls: g -> f\nWarning message:\nIn sqrt(-1) : NaNs produced\n`],
    // (observed, R 4.5.3, which has a line "Calls:" too: the count is taken where the error arose, not in each evaluation it passes)
    ["f <- function(v) { on.exit(return(1)); mget('v') }; h <- function() { on.exit(sqrt(-1)); log(-1); stop('a') }; f(h())",
      `[1] 1\nError in h() : a\nIn addition: ${nan}Warning message:\nIn sqrt(-1) : NaNs produced\n`],
    // (numbers in a call are written as options(scipen =) was at the error, observed, R 4.5.3; and in its warnings as it is
    // when they are written: there the values and messages are observed, not the calls)
    ["f <- function(x) { on.exit({ options(scipen = 100); return(4) }); stop('a') }; f(1e10)", "[1] 4\nError in f(1e+10) : a\n"],
    ["options(scipen = -5); f <- function(x) { on.exit(return(4)); sqrt(-1000); stop('a') }; f(1000)",
      "[1] 4e+00\nError in f(1e+03) : a\nIn addition: Warning message:\nIn sqrt(-1e+03) : NaNs produced\n"],
    // (nothing where tryCatch() is around it, near or in an evaluation further out)
    [f + "tryCatch(f(), error = function(e) 'caught')", "[1] 4\n"],
    [f + "g <- function() { f(); 5 }; tryCatch(sapply(1:2, function(i) g()), error = function(e) 'caught')", "[1] 5 5\n"],
    [f + "h <- function(v) mget('v'); tryCatch(h(f())[[1]], error = function(e) 'caught'); h(f())[[1]]", "[1] 4\n[1] 4\n" + a],
    ["f <- function() { on.exit(stop('b')); stop('a') }; tryCatch(f(), error = function(e) conditionMessage(e))", '[1] "b"\n'],
    // (nor where tryCatch() inside the function has taken it)
    ["f <- function() { on.exit(return(4)); tryCatch(stop('a'), error = function(e) 'c') }; f()", "[1] 4\n"],
    // (in exit code that an error runs, the inner error is written first: R writes the outer one first)
    [f + "g <- function() { on.exit({ f(); return(6) }); stop('z') }; g()", `[1] 6\n${a}Calls: g -> f\nError in g() : z\n`],
    // (a part's function around it may catch it)
    [f + "caught(f())", "[1] 4\n"],
    [f + "call_by(function() f())", "[1] 4\n"],
  ]);
  beside((run) => {
    // (where the host shows a cell's error itself, this one is still a message: the cell hasn't failed)
    const out = run(`_rill.host_shows_errors()
s = _rill.session()
s.write_err = lambda t: print("message", repr(t))
print(_rill.run_cell(${JSON.stringify(f + "x <- f()")}), _rill.cell_error())
`);
    assert.equal(out, "message 'Error in f() : a\\n'\n0 None\n");
  });
});

test("return() from the exit code of a function that still runs, an error raised once at a yield, a call closed by an error", { timeout: 240000 }, () => {
  check([
    // (observed, R 4.5.3)
    ["h <- function(v) mget('v'); f <- function() { on.exit(h(return(5))); 1 }; f()", "[1] 5\n"],
    ["d <- function(v) function() v; g <- function(q) get('q'); f <- function() { h <- d(return(1)); on.exit({ cat('x '); g(h()) }); 3 }; f()", "x [1] 1\n"],
    // (to a local() that an evaluation further out runs)
    ["local({ h <- function(v) get('v'); h(return(5)); 6 })", "[1] 5\n"],
    // (a return() on its way, which exit code's own return() ends, is no error to write)
    ["g <- function(p) { on.exit(return(9)); p }; f <- function() { h <- function(v) mget('v'); h(g(return(5))); 6 }; f()", "[1] 6\n"],
    ["caught_then(stop('x'), 5)", "[1] 5\n"],
  ]);
  beside((run) => {
    const out = run(`s = _rill.session()
s.write_out = s.write_err = lambda t: print("wrote", repr(t))
print(_rill.run_cell("escape_caught({ open_file('a', 'r'); 1 })"), _rill.run_cell("leap_late(3)"))
`);
    assert.equal(out, `wrote "Error: reading and writing files isn't available in R yet\\n"\nwrote "${refused("a jump to a call that has ended").trimEnd()}\\n"\n1 1\n`);
  });
});

test("a part passes return(), break and next on, with and without finally; one it loses is the part's error", { timeout: 240000 }, () => {
  const f = (name: string) => `f <- function() { ${name}(return(1)); 2 }; f()`;
  const loop = (name: string, what: string) => `for (i in 1:3) { ${name}(${what}); cat('on ') }; i`;
  check([
    [f("plain"), "[1] 1\n"], [loop("plain", "break"), "[1] 1\n"], [loop("plain", "next"), "[1] 3\n"],
    [f("closing"), "closed [1] 1\n"], [loop("closing", "break"), "closed [1] 1\n"], [loop("closing", "next"), "closed closed closed [1] 3\n"],
    [f("at_once"), "[1] 1\n"],
    [f("lose"), lost("return()", "lose")], [loop("lose", "break"), lost("break", "lose")], [loop("lose", "next"), lost("next", "lose")],
    [f("lose_closing"), "closed " + lost("return()", "lose_closing")], [loop("lose_closing", "break"), "closed " + lost("break", "lose_closing")],
    [loop("lose_closing", "next"), "closed " + lost("next", "lose_closing")],
    // (without a yield; a jump of a part; no handler makes a value of it)
    [f("lose_at_once"), lost("return()", "lose_at_once")],
    ["escape(lose(leap(3)))", lost("a jump", "lose")],
    ["f <- function() { tryCatch(caught(lose(return(1))), error = function(e) 'e'); 2 }; f()", lost("return()", "lose")],
    // (an error in its place is no silent result; a jump to the part itself has arrived there)
    ["f <- function() { other_way_out(return(1)); 2 }; f()", "Error in other_way_out(return(1)) : no way out\nCalls: f\n"],
    // (one that arrives inside what a part asked for isn't lost, also through a method that print() calls; a target of a
    // generator's first step)
    ["r <- call_by(function() { hook <<- (function(v) function() v)(return(5)); print(probed()); 6 }); r", "[1] 5\n"],
    ["escape_apply(function() { leap(3); 4 })", "[1] 3\n"],
    ["escape_caught(leap(3))", "[1] \"caught\" \"3\"     \n"],
  ]);
});

test("frame(sess) and .caller lead to the place where a function was called, one level and several", { timeout: 240000 }, () => {
  const place = "who <- 0; f <- function(n = 1) { who <- 9; called_from(n) }; ";
  const made = refused("the place of a call that Rill made");
  check([
    [place + "called_from(1); called_from(3); f(); f(0)", "[1] 0\n[1] 0\n[1] 0\n[1] 9\n"],
    [place + "g <- function(n) { who <- 1; f(n) }; h <- function(n) { who <- 2; g(n) }; for (n in 1:4) cat(h(n), ''); g(2)", "1 2 0 0 [1] 0\n"],
    // (inside an argument of one of Rill's functions)
    [place + "mean(f()); tryCatch(f(), error = function(e) 'e'); g <- function(n) { who <- 1; c(mean(f(n)), tryCatch(f(n), error = function(e) 'e')) }; g(1); g(2)",
      "[1] 0\n[1] 0\n[1] 1 1\n[1] 0 0\n"],
    // (a function that Rill calls: what it calls itself has a place, it has none)
    [place + "sapply(1:2, function(i) { who <- i; f() }); sapply(1:2, function(i) { who <- i; f(2) })", "[1] 1 2\n" + made],
    [place + "sapply(1:2, f)", made],
    [place + "do.call(f, list())", made],
    [place + "g <- function() { who <- 1; f() }; do.call(g, list())", "[1] 1\n"],
    // (a default is evaluated in the function's own frame, an argument in its caller's)
    [place + "d <- function(a = called_from(1), b = called_from(2)) { who <- 8; c(a, b) }; d(); g <- function() { who <- 1; d() }; g(); g <- function() { who <- 1; d(called_from(0), called_from(1)) }; g()",
      "[1] 0 0\n[1] 1 0\n[1] 1 0\n"],
  ]);
});

test("what a part's function gets: its arguments' order, a method's arguments, return() of its own, sess.path, a promise", { timeout: 240000 }, () => {
  check([
    ["in_order(b = 1, 3, a = 2, z = 4)", "[1] \"a=2\"    \"None=3\" \"z=4\"    \"b=1\"   \n"],
    ["summary(probed(), how = 3); summary(probed())", "[1] \"object=2\" \"how=1\"   \nError in summary.probed(probed()) : \n  argument \"how\" is missing, with no default\nCalls: summary -> summary.probed\n"],
    ["f <- function() { a <- with_return({ return(2); 3 }, TRUE); cat(a, ''); with_return({ return(4); 3 }, FALSE); 5 }; f()", "2 [1] 4\n"],
    ["keep_target(); escape(1); keep_target(); leap_late(1)", "[1] 1\n" + refused("a jump to a call that has ended")],
    ["put_on(list(x = 1), 'A'); put_on(list(x = 2), 'B'); x; path_renewed(); x; search()[2]", "[1] 2\n[1] 1\n[1] \"A\"\n"],
    ["beyond_base(); sizes(array(1:8, c(2, 2, 2)))", T + "[1] 2 2 2\n"],
    ["is_done(1 + 1); do.call('is_done', list(5)); its_env(1); with(data.frame(u = 1), its_env(u))", F + T + T + refused("the environment of an argument inside with()")],
    // (<<- to a variable on the path: refused inside with(), the first of two of one name, a package's own locked)
    ["put_on(list(x = 1), 'A'); with(data.frame(u = 1), x <<- 2)", refused("<<- to a variable on the search path here")],
    ["put_on(list(x = 1), 'A'); put_on(list(x = 2), 'B'); f <- function() x <<- 7; f(); x; take_off('B'); x", "[1] 7\n[1] 1\n"],
    ["library(dplyr, warn.conflicts = FALSE); put_on(list(mutate = 1), 'L', 3); search()[2:3]; f <- function() mutate <<- 7; f()",
      "[1] \"package:dplyr\" \"L\"            \nError in f() : cannot change value of locked binding for 'mutate'\n"],
    // (one call on the line "Calls:" that the header already names)
    ["run_named_simple(function(x) stop('b'), 1)", "Error in f : b\n"],
  ]);
});

test("exit code runs in the frame it leaves, and what it leaves alone stays: visibility, the running calls", { timeout: 240000 }, () => {
  check([
    ["start_checked(); f <- function() { leaving(cat('exit\\n')); invisible(3) }; f(); g <- function() { f(); 4 }; g()", "left f(), in f()\nexit\nleft f(), in f()\nexit\n[1] 4\n"],
    ["start_leaving(); f <- function() { leaving(cat('x')); stop_leaving(); 1 }; f()", "[1] 1\n"],
    ["g <- function() { call_by(function() 1); running() }; g(); running()", "[1] \"g()\"\ncharacter(0)\n"],
    ["f <- function() running(); a <- function() call_by(b); b <- function() call_by(f); a()", "[1] \"a()\" \"~-\"  \"~-\" \n"],
  ]);
  beside((run) => {
    // (Stop: a refusal in the exit code doesn't take its place, and the function being left still runs)
    const out = run(`
from _rill import adapt, base, mem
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
        print("stopped", "".join(out).replace("\\n", " | "))
go("start_quiet()")
stopped("f <- function() { leaving(open_file('a', 'r')); sum(1) }; g <- function() { leaving(cat('g')); f() }; g()")
stopped("f <- function() { leaving(cat(running())); sum(1) }; g <- function() f(); g()")
stopped("f <- function(x, y) { leaving(cat(given())); sum(1) }; f(3 + 4, y = 5)")
# (sess.running: 208 bytes reserved for each call)
sizes, reserve = [], adapt.reserve
def noted(*args, **more):
    held = reserve(*args, **more)
    sizes.append(held.nbytes)
    return held
adapt.reserve = noted
go("f <- function(n) if (n == 0) calls_running() else f(n - 1); f(499)")
print(sizes)
`);
    assert.equal(out, "stopped g\nstopped g() f()\nstopped =3 + 4 y=5\n[104000]\n");
  });
});

test("a part with methods only, and one with functions only, can ask for a call's arguments", { timeout: 240000 }, () => {
  check([["f <- function(x) summary(data.frame(u = 1)); f(3 + 4)", '[1] "=3 + 4"\n']], 'methods="summary.data.frame"');
  check([
    ["f <- function(x) given(); f(3 + 4)", '[1] "=3 + 4"\n'],
    ["in_order(b = 1, 3, a = 2)", '[1] "a=2"    "None=3" "b=1"   \n'],
  ], 'functions="given in_order"');
});

test("a function with an order of evaluation: what isn't evaluated is handed on as the one promise it is", { timeout: 240000 }, () => {
  const f = "f <- function(x, late) { cat(given(), handed(), ''); late; cat(given()) }; ";
  check([
    [f + "word <- function(w, v) { cat(w, ''); v }; hand_on(late = word('late', 1), f = word('f', f), x = word('x', 2))",
      'x f x=2! late=word("late", 1) TRUE late x=2! late=word("late", 1)!NULL\n'],
    ["g <- function() { hand_on(function(x, late) { late; 3 }, 1, return(2)); 4 }; g(); g <- function() { hand_on(cat('no'), return(5), cat('no')); 4 }; g()", "[1] 2\n[1] 5\n"],
    ["for (i in 1:3) hand_on(function(x, late) late, 1, break); i", "[1] 1\n"],
    ["keep_checking(1); leap_kept()", "[1] 1\n" + refused("a jump to a call that has ended")],
  ]);
});

// ---- what a call has kept for the parts

/** held(start, length): whether a vector of this length can be reached from there. */
const HELD = `from _rill import values as _values
def held(start, length):
    stack, seen = [start], set()
    while stack:
        v = stack.pop()
        if id(v) in seen or isinstance(v, (str, int, float, type)) or v is None:
            continue
        seen.add(id(v))
        if type(v) is _values.RVector:
            if len(v.data) == length:
                return True
        elif isinstance(v, dict):
            stack.extend(v.values())
        elif isinstance(v, (list, tuple)):
            stack.extend(v)
        for kind in type(v).__mro__:
            names = kind.__dict__.get("__slots__", ())
            stack.extend(getattr(v, n, None) for n in ((names,) if isinstance(names, str) else names) if n not in ("sess", "rill") and type(v).__name__ != "_Gone")
        stack.extend(getattr(v, "__dict__", None) and [x for n, x in v.__dict__.items() if n not in ("sess", "rill")] or ())
    return False
`;

test("a call's arguments and note are let go when it ends, however it ends, and can't be asked for afterwards", { timeout: 240000 }, () => {
  const over = (what: string) => refused(`the ${what} of a call that has ended`);
  check([
    ["f <- function(x) { kept_frame('keep'); kept_frame('args') }; f(1); kept_frame('args')", "[1] 1\n" + over("arguments")],
    ["f <- function(x) { kept_frame('keep'); kept_frame('note') }; f(1); kept_frame('note')", T + over("note")],
    ["f <- function(x) kept_frame('keep'); f(1); kept_frame('set')", over("note")],
  ]);
  // (also where the call has ended in a refusal, asked in the cells after it)
  beside((run) => assert.equal(run(`out = []
_rill.session().write_out = _rill.session().write_err = out.append
for src in ("start_quiet(); f <- function(x) { kept_frame('keep'); leaving(1); on.exit(2); x }; f(1)", "kept_frame('args')", "kept_frame('note')"):
    _rill.run_cell(src)
print("".join(out), end="")
`),
    refused("two kinds of on.exit() in one function") + over("arguments") + over("note")));
  const f = (last: string) => `f <- function(x) { k <<- function() x; x <- 0; ${last} }; `;
  const ways = {
    value: f("1") + "f(3)", error: f("stop('e')") + "f(3)", caught: f("stop('e')") + "caught(f(3))", returned: f("return(2)") + "f(3)",
    jump: f("leap(2)") + "escape(f(3))", "return through it": "h <- function(y, x) { k <<- function() x; y }; g <- function() h(return(2), 3); g()",
    "break through it": "h <- function(y, x) { k <<- function() x; y }; for (i in 1) h(break, 3)", "error in on.exit()": f("on.exit(stop('q')); 1") + "f(3)",
    "exit code": "start_quiet(); " + f("leaving(1); 1") + "f(3)", "error in exit code": "start_quiet(); " + f("leaving(stop('u')); 1") + "f(3)",
    Stop: f("sum(1)") + "f(3)", "Stop and exit code": "start_quiet(); " + f("leaving(1); sum(1)") + "f(3)",
    "a generator closed": f("open_file('a', 'r')") + "closing(f(3))", "a call by Rill": f("1") + "sapply(1, f)", noted: f("1") + "run_noted(f, 3)",
    "two kinds of exit code": "start_quiet(); " + f("leaving(1); on.exit(2)") + "f(3)", "noted, called again by Recall()": f("if (x) 1") + "g <- function(x, n = 1) { k <<- function() x; if (n) Recall(3, 0) else x <- 0; 1 }; run_noted(g, 3)",
    "noted, an error": f("note(); stop('e')") + "f(3)", "noted, Stop": f("note(); sum(1)") + "f(3)",
  };
  beside((run) => {
    const out = run(`import json
from _rill import base
from _rill.values import MISSING
from _rill.eval import NotSupported, RError, Session
from _rill.parse import parse
def stop(sess, call, args):
    raise KeyboardInterrupt
base.BUILTINS["sum"] = stop
for way, src in json.loads(${JSON.stringify(JSON.stringify(Object.entries(ways)))}):
    s = Session(lambda t: None, lambda t: None)
    try:
        for e in parse(src):
            s.evaluate(e)
    except (RError, NotSupported, KeyboardInterrupt):
        pass
    frame = s.globals["k"].enclosing
    call = frame.call
    print(way, frame.args, frame.note, *([] if not hasattr(call, "note") or call.note is None and all(v is MISSING for _, v in call.args) else ["its call has them"]))
`);
    assert.equal(out, Object.keys(ways).map((w) => `${w} None None\n`).join(""));
  });
});

test("whichever way a call was made, nothing that is left of it has a value its function has overwritten", { timeout: 240000 }, () => {
  const mk = "mk <- function(x, ...) { k <<- function() x; x <- 0; 1 }; big <- function() numeric(5000); ";
  const ways = {
    "do.call, a Run": "do.call(run_noted, list(mk, big()))", "do.call": "do.call(mk, list(big()))", "do.call by name": "do.call('mk', list(x = big()))",
    "a list": "do.call('mk', list(list(1, big())))", "a function's variable": "do.call('mk', list((function(b) { b; function() 1 })(big())))",
    "`...`, a Run": "(function(...) run_named(mk, ...))(big())", "`...`": "(function(...) mk(...))(big())", "`...`, a Run in it": "(function(...) run_noted(mk, ...))(big())",
    lapply: "lapply(list(big()), mk)", "a further argument": "sapply(1, function(i, x) mk(x), x = big())", "a further argument itself": "sapply(1, function(i, x) { k <<- function() x; x <- 0; 1 }, x = big())",
    Map: "Map(mk, list(big()))", Reduce: "Reduce(function(x, y) mk(x), list(big(), 1))", "an error": "caught(do.call(run_noted, list(function(x) { k <<- function() x; x <- 0; stop('e') }, big())))",
    "return()": "do.call(run_noted, list(function(x) { k <<- function() x; x <- 0; return(1) }, big()))", "Recall()": "do.call(run_noted, list(function(x, n = 1) { k <<- function() x; x <- 0; if (n) Recall(numeric(5000), 0) else 1 }, big()))",
    "a target that was kept": "k <- mk; escape_caught({ v <- big(); v }); rm(v)",
  };
  beside((run) => {
    const out = run(HELD + `import json
from _rill.eval import Session
from _rill.parse import parse
for way, src in json.loads(${JSON.stringify(JSON.stringify(Object.entries(ways)))}):
    s = Session(lambda t: None, lambda t: None)
    for e in parse(${JSON.stringify(mk)} + src):
        s.evaluate(e)
    print(way, *["has it"] * held([s.globals["k"], getattr(s.part_view, "late", None) if hasattr(s, "part_view") else None], 5000))
`);
    assert.equal(out, Object.keys(ways).map((w) => w + "\n").join(""));
  });
});

test("a target that is kept holds nothing of its call's arguments", { timeout: 240000 }, () => {
  beside((run) => {
    const out = run(HELD + `from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
for e in parse("for (i in 1:10) do.call(keep_checking, list(numeric(5000)))"):
    s.evaluate(e)
import sys
KEPT = next(m.KEPT for m in list(sys.modules.values()) if hasattr(m, "KEPT") and hasattr(m, "SEEN"))
print(len(KEPT), [t.ended for t in KEPT] == [True] * 10, held(KEPT, 5000))
`);
    assert.equal(out, "10 True False\n");
  });
});

test("a call that has ended still has its number of arguments, and shows itself in an error or refuses", { timeout: 240000 }, () => {
  const count = "function(a, b, n = nargs()) function() n", mk = "mk <- function(x, y, z = stop('late')) function() z; ";
  const long = "w".repeat(120), gone = refused("showing the arguments of a call that has ended");
  check([
    [`run_noted(${count}, 1, 2)(); do.call(${count}, list(numeric(5000)))(); sapply(1, ${count}, b = 2)[[1]](); mk <- ${count}; do.call('mk', list(3, 4))()`, "[1] 2\n[1] 1\n[1] 2\n[1] 2\n"],
    [mk + "f <- do.call('mk', list(1, y = 'b')); f()", 'Error in mk(1, y = "b") : late\nCalls: f\n'],
    [mk + "f <- do.call('mk', list(2.5, quote(u + v))); f()", "Error in mk(2.5, u + v) : late\nCalls: f\n"],
    [mk + "f <- do.call(mk, list(numeric(5000))); f()", "Error in (function (x, y, z = stop(\"late\"))  : late\nCalls: f\n"],
    [mk + "f <- lapply(list(numeric(5000)), mk)[[1]]; f()", "Error in FUN(X[[i]], ...) : late\nCalls: f\n"],
    [mk + "f <- run_noted(mk, numeric(5000)); f()", "Error in run_noted(mk, numeric(5000)) : late\nCalls: f\n"],
    [mk + "f <- run_named(mk, numeric(5000)); f()", "Error in f : late\n"],
    [mk + "f <- do.call('run_named', list(mk, c(1, 2, 3))); f()", "Error in f : late\n"],
    [mk + "f <- do.call('mk', list(numeric(5000))); f()", gone],
    [mk + "f <- do.call('mk', list(numeric(5000))); tryCatch(f(), error = function(e) conditionMessage(e))", '[1] "late"\n'],
    // (an error on its way shows the call as it was)
    [`mk <- function(x) { x <- 0; stop('now') }; do.call('mk', list('${long}'))`, `Error in mk("${long}") : \n  now\nCalls: do.call -> mk\n`],
    [mk + `f <- do.call('mk', list('${long}')); f()`, `Error in mk("${long}") : \n  late\nCalls: f\n`],
    [mk + `f <- do.call('mk', list('${"w".repeat(5000)}')); f()`, gone],
    [mk + "f <- do.call('mk', list(y ~ x)); f()", "Error in mk(y ~ x) : late\nCalls: f\n"],
    [mk + `f <- mk('${long}'); f()`, `Error in mk("${long}") : \n  late\nCalls: f\n`],
  ]);
});

test("the check of a method sees what was written, however the call came to its generic", { timeout: 240000 }, () => {
  const show = (call: string) => `cat(${call}, sep = '\\n')`;
  const direct = ["x=call probed()", "beta=call 1 + 1"], f = "f <- function(...) kinds(...); ", g = "g <- function(...) f(...); ";
  const cases: [string, string[]][] = [
    [show("kinds(x = probed(), beta = 1 + 1)"), direct],
    [f + show("f(x = probed(), beta = 1 + 1)"), direct],
    [f + g + show("g(x = probed(), beta = 1 + 1)"), direct],
    ["f <- function(...) kinds(probed(), ...); " + show("f(beta = u, 2, z = 1 + 1)").replace("cat", "u <- 1; cat"), ["=call probed()", "beta=name u", "=value 2", "z=call 1 + 1"]],
    ["f <- function(x, b) kinds(x, beta = b); " + show("f(probed(), 1 + 1)"), ["=name x", "beta=name b"]],
    // (another name; one of R's functions in between; an empty argument)
    ["k <- kinds; f <- function(...) k(...); " + show("f(x = probed(), beta = 1 + 1)"), direct],
    [f + show("invisible(f(x = probed(), beta = 1 + 1))"), direct],
    [f + show("f(x = probed(), , beta = 1 + 1)"), direct],
    // (a function of the program called again by Recall())
    ["f <- function(n, ...) if (n) Recall(0, ...) else kinds(...); " + show("f(1, x = probed(), beta = 1 + 1)"), direct],
    // (do.call() gives values, and what is quoted as it is; lapply() writes X[[i]])
    ["u <- 5; " + show("do.call(kinds, list(x = probed(), beta = 2, z = quote(u + 1)))"), ['x=value a b', "beta=value 2", "z=call u + 1"]],
    [show("lapply(list(probed()), kinds, beta = 1 + 1)[[1]]"), ["=call X[[i]]", "beta=call 1 + 1"]],
    [f + show("lapply(list(probed()), f, beta = 1 + 1)[[1]]"), ["=call X[[i]]", "beta=call 1 + 1"]],
    [f + g + show("lapply(list(probed()), g, beta = 1 + 1)[[1]]"), ["=call X[[i]]", "beta=call 1 + 1"]],
    [f + show("do.call(f, list(x = probed(), beta = 2))"), ["x=value a b", "beta=value 2"]],
    ["h <- function(a, ...) kinds(...); " + show("do.call(h, list(1, probed(), 2))"), ["=value a b", "=value 2"]],
    // (do.call() while an lapply() runs; the code of on.exit(); a function called back from within)
    [f + show("lapply(list(1), function(i) do.call(f, list(probed(), 2)))[[1]]"), ["=value a b", "=value 2"]],
    ["f <- function(...) { on.exit(cat(kinds(...), sep = '\\n')); NULL }; invisible(lapply(list(probed()), f, beta = 1 + 1))", ["=call X[[i]]", "beta=call 1 + 1"]],
    ["f <- function(...) call_by(function() kinds(...)); " + show("lapply(list(probed()), f, beta = 1 + 1)[[1]]"), ["=call X[[i]]", "beta=call 1 + 1"]],
    // (a function that lapply() made, called once lapply() is over; a value of several numbers)
    ["f <- function(...) function() kinds(x = probed(), ...); " + show("lapply(list(2), f)[[1]]()"), ["x=call probed()", "=call X[[i]]"]],
    [show("do.call(kinds, list(probed(), 1:3))"), ["=value a b", "=value 1 2 3"]],
    // (a Run, whose own call is another: the values it gave)
    [show("run_named(kinds, probed(), 2)"), ["=value a b", "=value 2"]],
    // (a generic that evaluates its arguments itself and hands on the values)
    [show("kinds_lazy(x = probed(), beta = 1 + 1)"), direct],
    ["f <- function(...) kinds_lazy(...); " + show("f(x = probed(), beta = 1 + 1)"), direct],
    ["f <- function(...) kinds_lazy(beta = 1 + 1, ...); " + show("f(x = probed(), 3)"), ["beta=call 1 + 1", "x=call probed()", "=value 3"]],
    // (a replacement)
    ["x <- probed(); kinds(x, 1 + 1) <- 9; " + show("x"), ["=name `*tmp*`", "=call 1 + 1", "value=value 9"]],
    ["f <- function(...) { x <- probed(); kinds(x, ...) <- 9; x }; " + show("f(1 + 1)"), ["=name `*tmp*`", "=call 1 + 1", "value=value 9"]],
  ];
  check(cases.map(([src, kinds]): [string, string] => [src, kinds.join("\n") + "\n"]));
  const no = (call: string, calls: string) => `Error in ${call} : \n  'beta' isn't written out\nCalls: ${calls}\n`;
  check([
    ["literal(x = probed(), beta = 2); f <- function(...) literal(...); f(x = probed(), beta = 2)", "[1] 2\n[1] 2\n"],
    ["literal(x = probed(), beta = 1 + 1)", no("literal.probed(x = probed(), beta = 1 + 1)", "literal -> literal.probed")],
    ["f <- function(...) literal(...); f(x = probed(), beta = 1 + 1)", "Error in literal.probed(...) : 'beta' isn't written out\nCalls: f -> literal -> literal.probed\n"],
  ]);
});

test("an error in a function that a Run called, and one in a default evaluated after it, still show the call", { timeout: 240000 }, () => {
  check([
    ["run_plain(function(x) stop('b'), 3)", "Error in (function (x)  : b\nCalls: run_plain -> <Anonymous>\n"],
    ["f <- run_plain(function(x, y = stop('z')) function() y, 3); f()", "Error in (function (x, y = stop(\"z\"))  : z\nCalls: f\n"],
    ["f <- run_noted(function(x) function() x, as.integer('b')); f()", "[1] NA\nWarning message:\nIn f() : NAs introduced by coercion\n"],
  ]);
});

test("a value that a function has overwritten is freed: 190 large ones where 600 MB are allowed", { timeout: 240000 }, () => {
  // (each vector takes about 2 MB, each check wants 20 MB free: kept, they are refused after about 0.45 GB)
  const programs = {
    overwritten: "mk <- function(x) { x <- length(x); function() x }; l <- lapply(1:190, function(i) mk(numeric(300000))); l[[3]]()",
    "given by a Run in do.call()": "mk <- function(x) { x <- length(x); function() x }; l <- lapply(1:190, function(i) do.call(run_noted, list(mk, numeric(300000)))); l[[3]]()",
    "given by do.call()": "mk <- function(x) { x <- length(x); function() x }; l <- lapply(1:190, function(i) do.call('mk', list(numeric(300000)))); l[[3]]()",
    "given by a Run": "mk <- function(x) { x <- length(x); function() x }; l <- lapply(1:190, function(i) run_noted(mk, numeric(300000))); l[[3]]()",
    "its caller's variable": "mk <- function(x) { x <- x + 1; function() x }; g <- function(i) { big <- numeric(300000); small <- length(big) + i; mk(small) }; l <- lapply(1:190, g); l[[3]]()",
  };
  beside((run) => {
    const out = Object.values(programs).map((src) => run(`import sys\n_rill.run(${JSON.stringify(src)}, sys.stdout.write, sys.stdout.write)\n`, 600));
    assert.deepEqual(out, ["[1] 300000\n", "[1] 300000\n", "[1] 300000\n", "[1] 300000\n", "[1] 300004\n"]);
  });
});

/** Runs a Python program on the tree's own lib/, where no part of the test's is registered, in an engine with this much memory. */
function own(program: string, heap: number): Promise<string> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [`--max-old-space-size=${heap}`, join(__dirname, "..", "src", "cli.js"), "-c", program]);
    let out = "";
    for (const s of [p.stdout, p.stderr]) s.on("data", (d: Buffer) => (out += d));
    p.on("close", (code) => resolve(out + (code ? `status ${code}\n` : "")));
  });
}

test("while no part is there, nothing keeps a running call's arguments", { timeout: 240000 }, async () => {
  const src = "h <- function(x, k) { n <- length(x); x <- NULL; if (k == 0) n else h(numeric(300000), k - 1) }; h(numeric(300000), 190)";
  // (once parts are joined their functions may ask for them, and this program needs the memory of all 190 vectors)
  const out = await own(`import _rill, sys
from _rill import parts
parts.FUNCTIONS.clear()
parts.METHODS.clear()
_rill.run(${JSON.stringify(src)}, sys.stdout.write, sys.stdout.write)
`, 600);
  assert.equal(out, "[1] 300000\n");
  // (and so in the tree as it is: none of its parts asks)
  assert.equal(await own(`import _rill, sys\n_rill.run(${JSON.stringify(src)}, sys.stdout.write, sys.stdout.write)\n`, 600), "[1] 300000\n");
});

// ---- long programs

// (the source and its tree count once, as memory in use: what was reserved for reading them is given back)
const LONG = `import json, sys, _rill
from _rill import mem
make = {
    "lines": lambda n: "f <- function(x) {\\n" + "x <- x + 1\\n" * (n // 11) + "x }\\ncat('defined\\\\n')\\n",
    "numbers": lambda n: "x <- c(" + "54.5208," * (n // 8) + "54.5208)\\ncat(length(x) == %d, mean(x), '\\\\n')\\n" % (n // 8 + 1),
    "sum": lambda n: "f <- function() " + "1+" * (n // 2) + "1\\ncat('read\\\\n')\\n",
    "statements": lambda n: "a=1+1;\\n" * (n // 7) + "x <- numeric(100000); cat('ran', length(x), '\\\\n')\\n",
}[sys.argv[1]]
def told(src):
    out = []
    status = _rill.run(src, out.append, out.append)
    return [status, "".join(out).split("\\n")[0], mem.open_bytes()]
def room():
    return mem._allowance()[0] // mem.PARSE_BYTES_PER_CHAR
# (a little too long; then short enough, by the memory that is free now. Many short statements leave more behind than what is
# reserved for reading them, and at the very edge the vector at the end finds no room now and then: those get a fifth to spare)
n = room()
over = told(make(int(n * 1.15)))
part = 0.8 if sys.argv[1] == "statements" else 0.95
src = make(int(n * part))
while len(src) > (part + 0.02) * room():
    src = make(int(len(src) * 0.95))
print(json.dumps([over, told(src)]))
`;

test("what is kept for the part of a program still to be read is met by a large operation and given back at its end", { timeout: 240000 }, async () => {
  const out = await own(`import json, _capacity, _rill
from _rill import mem
rest = "a=1;\\n" * 5000
def ran(src, allowed, cell):
    """The status of a program where this much memory is free, and what stays reserved after it."""
    _capacity.effective_guard_bytes = lambda record: allowed
    mem._reading[1] = None
    if not cell:
        return [_rill.run(src, lambda t: None, lambda t: None), mem.open_bytes()]
    _rill.session().write_out = _rill.session().write_err = lambda t: None
    return [_rill.run_cell(src), mem.open_bytes()]
# (what the operation reserves)
sizes, enter = [], mem.Reservation.__enter__
def noted(self):
    enter(self)
    sizes.append(mem._open[0])
    return self
mem.Reservation.__enter__ = noted
first = "x <- numeric(300000);\\n"
ran(first, 1 << 40, False)
mem.Reservation.__enter__ = enter
need = max(sizes) + 256 * len(rest)
r = {}
for cell in (False, True):
    r[str(cell)] = {"room": ran(first + rest, need, cell), "none": ran(first + rest, need - 1, cell),
                    "alone": ran(first, need - 1, cell), "error": ran("stop('e')\\n" + rest, 1 << 40, cell), "syntax": ran("1\\n)" + rest, 1 << 40, cell)}
print(json.dumps(r))
`, 600);
  const want = { room: [0, 0], none: [1, 0], alone: [0, 0], error: [1, 0], syntax: [1, 0] };
  assert.deepEqual(JSON.parse(out.split("\n")[0]), { False: want, True: want });
});

test("where the memory can't be measured, a program of up to 1,048,576 characters is read", { timeout: 240000 }, async () => {
  const out = await own(`import json, _capacity, _rill
from _rill import mem
_capacity.effective_guard_bytes = lambda record: None
def told(n):
    out = []
    src = "cat('ran\\\\n')\\n"
    return [_rill.run(src + "#" * (n - len(src)), out.append, out.append), "".join(out).split("\\n")[:3], mem.open_bytes()]
print(json.dumps([told(1048576), told(1048577)]))
`, 900);
  assert.deepEqual(JSON.parse(out.split("\n")[0]), [[0, ["ran", ""], 0],
    [1, ["Error: this program, 1.0 MB of source, is too long to be read here", "Not enough memory for this computation.",
      "Reading 1.0 MB of source needs about 269 MB, but Sagebrush can't measure the memory available here (no memory figure), so it doesn't start it."], 0]]);
});

test("where the memory can't be measured, what is kept for the rest of a program counts for a large operation", { timeout: 240000 }, async () => {
  // (the fixed limit is 2^28 bytes, a number takes 64 and a character of the rest 256)
  const out = await own(`import json, _capacity, _rill
from _rill import mem
_capacity.effective_guard_bytes = lambda record: None
rest = "1;" * 50000 + "1"
def told(numbers):
    out = []
    return [_rill.run("x <- numeric(%d)\\n" % numbers + rest, out.append, out.append), "".join(out)[:45], mem.open_bytes()]
print(json.dumps([told((2 ** 28 - 256 * len(rest)) // 64 + more) for more in (0, 1)]))
`, 900);
  const [room, none] = JSON.parse(out.split("\n")[0]) as [number, string, number][];
  assert.deepEqual([room[0], room[2]], [0, 0], out);
  assert.deepEqual(none, [1, "Error: cannot allocate vector of size 28.9 Mb", 0]);
});

test("a long program is refused before anything runs, in words of its own, or runs as a short one does", { timeout: 240000 }, async () => {
  const want = { lines: "defined", numbers: "TRUE 54.5208 ", sum: "read", statements: "ran 100000 " };
  const got = await Promise.all(Object.keys(want).map((shape) => own(LONG.replaceAll("sys.argv[1]", JSON.stringify(shape)), 500)));
  for (const [i, [shape, printed]] of Object.entries(want).entries()) {
    const [over, under] = JSON.parse(got[i].split("\n")[0]) as [number, string, number][];
    assert.match(over[1], /^Error: this program, \d\.\d MB of source, is too long to be read with the memory there is$/, shape);
    assert.deepEqual([over[0], over[2]], [1, 0], shape);
    assert.deepEqual(under, [0, printed, 0], shape);
  }
});
