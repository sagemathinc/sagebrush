import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beside, check, F, refused, T } from "./rill-probe";

// What the evaluator gives Rill's parts through lib/_rill/adapt.py: the call of a running function (its arguments, note,
// who made it), what runs when a frame is left, jumps, the search path as a list.  Seen by a small part (rill-probe.ts).
// More of it is in rill-frames-ways.test.ts.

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

test("sess.running has every running call of the program's functions, the oldest first", { timeout: 240000 }, () => {
  check([
    ["running(); f <- function() running(); f(); g <- function(a) f(); g(1); local(f())", "character(0)\n[1] \"f()\"\n[1] \"g(1)\" \"f()\" \n[1] \"f()\"\n"],
    // (a call in an argument evaluated late: the function that evaluates it is running)
    ["f <- function() running(); g <- function(x) { 1; x }; h <- function(y) g(y); h(f()); g(running())", "[1] \"h(f())\" \"g(y)\"   \"f()\"   \n[1] \"g(running())\"\n"],
    ["f <- function(n) if (n) f(n - 1) else running(); f(2); f <- function(n) if (n) Recall(n - 1) else calls_running(); f(3)", "[1] \"f(2)\"     \"f(n - 1)\" \"f(n - 1)\"\n[1] 4 1 0\n"],
    // (a function Rill runs; sapply() and do.call() themselves have no entry)
    ["f <- function(i) running(); g <- function() cat(sapply(1, f), sep = ' | '); g(); cat('\\n'); do.call(f, list(1)); do.call('f', list(1)); run_noted(f, 1)",
      "g() | ~FUN(X[[i]], ...)\n[1] \"~-\"\n[1] \"~-\"\n[1] \"~run_noted(f, 1)\"\n"],
    // (outside the evaluator's loop too: sess.apply, a replacement function)
    ["f <- function() running(); g <- function() call_by(f); g(); h <- function() { x <- 1; seen(x) <- f; x }; h()", "[1] \"g()\" \"~-\" \n[1] \"h()\" \"~-\" \n"],
    // (an error, a return() and a jump in the middle, and the list after it)
    ["f <- function() stop('e'); g <- function() { a <- tryCatch(f(), error = function(e) 'x'); b <- caught(f()); running() }; g(); f <- function() leap(1); g <- function() { escape(f()); running() }; g(); running()",
      "[1] \"g()\"\n[1] \"g()\"\ncharacter(0)\n"],
    ["f <- function() stop('e'); g <- function() caught_then(f(), running()); g(); k <- function() { sapply(1:2, function(i) return(i)); running() }; k()", "[1] \"g()\"\n[1] \"k()\"\n"],
    // (exit code: its function still runs)
    ["f <- function() { on.exit(print(running())); 1 }; g <- function() f(); g(); start_quiet(); f <- function() { leaving(print(running())); stop('e') }; caught(g())",
      "[1] \"g()\" \"f()\"\n[1] 1\n[1] \"g()\" \"f()\"\n[1] \"caught e\"\n"],
    ["options(expressions = 500000); f <- function(n) if (n == 0) calls_running() else f(n - 1); f(5000)", "[1] 5001    1    0\n"],
  ]);
});

test("formal_pairs has each formal with its default as written, unevaluated", { timeout: 240000 }, () => {
  check([
    ["f <- function(x, y = x + 1, ..., z = c('a', 'b'), w = NULL, v = { cat('no'); 2 }) { y <- 0; cat(defaults(), sep = ' | ') }; f(3, z = 1)",
      "x=- | y=x + 1 | ...=- | z=c(\"a\", \"b\") | w=NULL | v={\n    cat(\"no\")\n    2\n}"],
    ["(function() defaults())(); sapply(1, function(i, j = 2) defaults()[2])", "character(0)\n[1] \"j=2\"\n"],
  ]);
});

test("a function the user gave is named in an error by the name its Run has; without one all is as before", { timeout: 240000 }, () => {
  check([
    ["run_named(function(x) stop('boom'), 1)", "Error in f : boom\nCalls: run_named -> f\n"],
    ["run_named_plain(function(x) stop('boom'), 1)", "Error in f : boom\nCalls: run_named_plain -> f\n"],
    ["run_plain(function(x) stop('boom'), 1)", "Error in (function (x)  : boom\nCalls: run_plain -> <Anonymous>\n"],
    // (inside a function of the program; an error under a call of its own keeps that; one in a function f calls)
    ["g <- function() run_named(function(x) stop('boom'), 1); g()", "Error in f : boom\nCalls: g -> run_named -> f\n"],
    ["run_named(function(x) log('a'), 1)", "Error in log(\"a\") : non-numeric argument to mathematical function\nCalls: run_named -> f\n"],
    ["h <- function(y) stop('in h'); run_named(function(x) h(x), 1)", "Error in h(x) : in h\nCalls: run_named -> f -> h\n"],
    ["h <- function(y) y; run_named(function(x) h(stop('late')), 1)", "Error in f : late\nCalls: run_named -> f -> h\n"],
    // (arguments that don't match; one that is missing; a name of the user's own)
    ["run_named(function() 1, 5)", "Error in f : unused argument (5)\nCalls: run_named\n"],
    ["run_named(function(x, y) x + y, 1)", "Error in f : argument \"y\" is missing, with no default\nCalls: run_named -> f\n"],
    // (an error under the call its frame shows, and one in what a part's function asked for at once)
    ["run_named(function(x) stop_here('b'), 1); 1", "Error in f : b\nCalls: run_named -> f\n"],
    ["g <- function(x) stop_here('b'); g(1)", "Error in g(1) : b\n"],
    ["run_named(escape_apply, stop)", "Error in f : \nCalls: run_named -> f\n"],
    ["mine <- function(x) stop('boom'); run_named(mine, 1)", "Error in f : boom\nCalls: run_named -> f\n"],
    // (one name inside another; a function of Rill or of a part that was given)
    ["run_named(function(x) run_named(function(y) stop('in'), x), 1)", "Error in f : in\nCalls: run_named -> f -> run_named -> f\n"],
    ["run_named(log, 'a')", "Error in f : non-numeric argument to mathematical function\nCalls: run_named\n"],
    ["run_named(sapply, 1, function(i) stop('s'))", "Error in FUN(X[[i]], ...) : s\nCalls: run_named -> f -> lapply -> FUN\n"],
    ["with(data.frame(u = 1), run_named(log, 'a'))", "Error in f : non-numeric argument to mathematical function\nCalls: with -> with.default -> eval -> eval -> run_named\n"],
    ["with(data.frame(u = 1), run_named_simple(log, 'a'))", "Error in f : non-numeric argument to mathematical function\nCalls: with -> with.default -> eval -> eval\n"],
    ["with(data.frame(u = 1), log('a'))", "Error in log(\"a\") : non-numeric argument to mathematical function\nCalls: with -> with.default -> eval -> eval\n"],
    ["run_named(solve_for, function(x) 'a', 1)", "Error in f : f gave no number\nCalls: run_named\n"],
    // (the part's own error keeps its call, and so does a warning; the call the frame has is the one given)
    ["solve_for(function(x) 'a', 1)", "Error in solve_for(function(x) \"a\", 1) : f gave no number\n"],
    ["run_named(function(x) as.integer('a'), 1)", "[1] NA\nWarning message:\nIn run_named(function(x) as.integer(\"a\"), 1) : NAs introduced by coercion\n"],
    ["run_named(function(x) call_shown(), 1); caught(run_named(function(x) stop('boom'), 1)); tryCatch(run_named(function(x) stop('b'), 1), error = function(e) conditionMessage(e))",
      "[1] \"run_named(function(x) call_shown(), 1)\"\n[1] \"caught boom\"\n[1] \"b\"\n"],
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
    // (where the part's function is no generator)
    ["f <- function() { on.exit(cat('today\\n')); leap(4); 5 }; escape_now(f()); escape_now(6); escape(escape_now({ leap(1); 2 })); g <- function() { v <- escape_now(leap(8)); v + 1 }; g()", "today\n[1] 4\n[1] 6\n[1] 1\n[1] 9\n"],
    ["f <- function() { on.exit(cat('today\\n')); tryCatch(leap(4), error = function(e) 0); 5 }; escape(f())", "today\n[1] 4\n"],
    // (an error in the exit code is the frame's outcome, and ends that code)
    ["start_leaving(); f <- function() { leaving(stop('in exit')); leaving(cat('lost')); 1 }; tryCatch(f(), error = function(e) conditionMessage(e))", "<ending[1] \"in exit\"\n"],
    ["start_leaving(); f <- function() { leaving(return(5)); leaving(cat(' next')); 1 }; f()", "<ending jumped>\n[1] 5\n"],
    // (a jump to a call that is over)
    [LEAVE + "escape_caught(1); f(leap_late(2))", "[1] 1\n" + refused("a jump to a call that has ended")],
    // (return(), break and next pass a part's generator, which may do its last work)
    ["f <- function() { last_of(return('r'), cat('last\\n')); 2 }; f()", "last\n[1] \"r\"\n"],
    ["for (i in 1:3) last_of({ if (i == 2) next; cat(i, '') }, cat('last\\n')); for (i in 1:3) last_of(break, cat('l\\n')); i", "1 last\nlast\n3 last\nl\n[1] 1\n"],
    ["for (i in 1:2) { cat(i, ''); delayedAssign(break, 1) }", "1 " + refused("break in this argument")],
  ]);
});

test("an error is raised at the yield of each part's generator it passes, innermost first, after what is between has been left", { timeout: 240000 }, () => {
  check([
    // (a value; no error; inside a function)
    ["caught(stop('a')); caught(3); caught(nowhere); f <- function() { x <- caught(stop('b')); paste(x, '!') }; f()",
      "[1] \"caught a\"\n[1] 3\n[1] \"caught object 'nowhere' not found\"\n[1] \"caught b !\"\n"],
    // (its result is visible, whatever the failed expression was)
    ["caught({ invisible(1); stop('v') }); y <- caught(stop('w')); y", "[1] \"caught v\"\n[1] \"caught w\"\n"],
    ["caught_other(stop('a'), 'not '); cat('lost')", "Error in caught_other(stop(\"a\"), \"not \") : not a\n"],
    ["caught_other(stop('a'), 1)", "Error in caught_other(stop(\"a\"), 1) : the message isn't text\n"],
    ["tryCatch(caught_other(stop('a'), 'not '), error = function(e) conditionMessage(e))", "[1] \"not a\"\n"],
    // (caught, then another yield: a value, an error of its own, the first error again)
    ["caught_then(stop('a'), { cat('then '); 5 }); caught(caught_then(stop('a'), stop('b'))); caught(caught_again(stop('a'), cat('again '))); caught_again(stop('a'), cat('last\\n'))",
      "then [1] 5\n[1] \"caught b\"\nagain [1] \"caught a\"\nlast\nError in caught_again(stop(\"a\"), cat(\"last\\n\")) : a\n"],
    // (one generator inside another: the inner one first, the outer one only what comes out of it)
    ["caught(caught(stop('a'))); caught(caught_other(caught_other(stop('a'), 'x'), 'y')); caught({ caught(stop('a')); stop('b') })",
      "[1] \"caught a\"\n[1] \"caught yxa\"\n[1] \"caught b\"\n"],
    // (in one order with tryCatch(): inside, outside, both)
    ["caught(tryCatch(stop('a'), error = function(e) 'handler')); tryCatch(caught(stop('a')), error = function(e) 'handler'); caught(tryCatch(stop('a'), error = function(e) stop('h')))",
      "[1] \"handler\"\n[1] \"caught a\"\n[1] \"caught h\"\n"],
    ["tryCatch(caught_again(tryCatch(caught_again(stop('a'), cat('1 ')), error = function(e) { cat('2 '); stop('b') }), cat('3 ')), error = function(e) conditionMessage(e))",
      "1 2 3 [1] \"b\"\n"],
    // (through functions Rill calls, and through a promise of a function in between)
    ["caught(sapply(1:3, function(i) if (i == 2) stop('two') else i)); sapply(1:2, function(i) caught(if (i == 2) stop('two') else 'one')); f <- function(x) { x; 'lost' }; caught(f(stop('p')))",
      "[1] \"caught two\"\n[1] \"one\"        \"caught two\"\n[1] \"caught p\"\n"],
    // (environments put back: the frame, a local(), with()'s variables)
    ["k <- 'global'; f <- function() { k <- 'f'; g <- function() { k <- 'g'; stop('e') }; a <- caught(g()); b <- caught(local({ k <- 'l'; stop('e') })); c(a, b, k) }; f(); k",
      "[1] \"caught e\" \"caught e\" \"f\"       \n[1] \"global\"\n"],
    ["d <- data.frame(u = 1:2); caught(with(d, nowhere)); with(d, { a <- caught(sum(nowhere)); c(a, u) }); exists('u')",
      "[1] \"caught object 'nowhere' not found\"\n[1] \"caught object 'nowhere' not found\" \"1\"                                \n[3] \"2\"                                \n[1] FALSE\n"],
    // (raised again, it names the same calls, each once)
    ["d <- data.frame(u = 1:2); with(d, mean(caught_again(sum(nowhere), 1)))",
      "Error in eval(substitute(expr), data, enclos = parent.frame()) : \n  object 'nowhere' not found\nCalls: with ... with.default -> eval -> eval -> mean -> caught_again\n"],
    // (where a generator runs outside the evaluator's loop)
    ["x <- 1; seen(x) <- function() stop('r'); x; seen(x) <- function() 8; x; seen(x) <- function() caught(stop('i')); x", "[1] \"seen r\"\n[1] 8\n[1] \"caught i\"\n"],
  ]);
});

test("what an error passes is left once, before the generator sees it; a promise can be tried again", { timeout: 240000 }, () => {
  const e = "f <- function() { on.exit(cat('exit ')); stop('e') }; ";
  check([
    [e + "caught_then(f(), { cat('then '); 1 }); caught(caught_again(f(), cat('then ')))", "exit then [1] 1\nexit then [1] \"caught e\"\n"],
    [LEAVE + "caught_then(g(stop('e')), { cat('then\\n'); 1 }); 2", "<passingf1 f2>\n<passingg>\nthen\n[1] 1\n[1] 2\n"],
    // (the exit code's own error takes the first one's place)
    ["f <- function() { on.exit(stop('exit')); stop('e') }; caught(f()); start_leaving(); g <- function() { leaving(stop('left')); stop('e') }; caught(g())",
      "[1] \"caught exit\"\n<passing[1] \"caught left\"\n"],
    ["closing(1); caught(closing(stop('e'))); closing(stop('f'))", "closed [1] 1\nerror closed [1] \"caught e\"\nerror closed Error in closing(stop(\"f\")) : f\n"],
    // (return(), break and next as before)
    ["f <- function() { closing(return(4)); 5 }; f(); for (i in 1:3) closing(if (i == 1) next else break); i; g <- function() { caught(return(6)); 7 }; g()", "closed [1] 4\nclosed closed [1] 2\n[1] 6\n"],
    ["n <- 0; f <- function(x) { a <- caught(x); b <- caught(x); c(a, b) }; f({ n <- n + 1; if (n == 1) stop('first') else 'second' })",
      "[1] \"caught first\" \"second\"      \nWarning message:\nIn caught(x) : restarting interrupted promise evaluation\n"],
    // (a refusal ends the program: no generator makes a value of it, finally runs)
    ["caught(open_file('a', 'r')); cat('lost')", "Error: reading and writing files isn't available in R yet\n"],
    ["caught(closing(open_file('a', 'r'))); cat('lost')", "closed Error: reading and writing files isn't available in R yet\n"],
    ["x <- 1; seen(x) <- function() open_file('a', 'r'); cat('lost')", "Error: reading and writing files isn't available in R yet\n"],
    // (5,000 generators on the way, each of which raises the error again)
    ["options(expressions = 500000); f <- function(n) if (n == 0) stop('deep') else caught_again(f(n - 1), k <<- k + 1); k <- 0; caught(f(5000)); k", "[1] \"caught deep\"\n[1] 5000\n"],
    ["f <- function() f(); caught(f()); caught(1)", "[1] \"caught evaluation nested too deeply: infinite recursion / options(expressions=)?\"\n[1] 1\n"],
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
stopped("caught(closing(caught_then(g(), cat('lost'))))")
go("h <- function() { leaving(cat('h')); leaving(stop('no')); leaving(cat('lost')); g() }; o <- function() { leaving(cat('o')); h() }")
stopped("o()")
go("h <- function() { leaving(cat('h')); leaving(sum(1)); leaving(cat('lost')); f() }")
stopped("o()")
# (the second Stop comes from an evaluation inside another: all exit code ends, and that of the next Stop runs again)
go("start_quiet(); f <- function() { leaving({ cat('f'); sum(2) }); sum(1) }; e <- new.env(); delayedAssign('z', f(), assign.env = e); u <- function(k) { leaving(cat('u')); k() }")
for inner in ("call_by(f)", "mget('z', envir = e)", "at_once(f())"):
    stopped("u(function() %s)" % inner)
    stopped("u(function() call_by(function() { leaving(cat('v')); sum(1) }))")
stopped("f <- function() { leaving({ cat('f'); u(function() sum(2)) }); sum(1) }; u(f)")
stopped("stop_leaving(); (function() { on.exit(cat('today')); sum(1) })()")
print(s.evaluate(parse("k")[0]).data)
`);
    assert.equal(out, "<passingf1 f2><passingg> 0 0 None\n<passingf1 f2><passingg> 0 0 None\n<passingf1 f2><passingg>closed  0 0 None\n<passingf1 f2><passingg><passingh<passingo> 0 0 None\n"
      + "<passingf1 f2><passingh 0 0 None\n" + "f 0 0 None\nvu 0 0 None\n".repeat(3) + "f 0 0 None\n 0 0 None\n[1.0]\n");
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

test("the enclosure of an environment on the path is the next entry, however it is asked for; of one taken off, base's", { timeout: 240000 }, () => {
  const all = (e: string) => `parent_label(${e}); environmentName(parent.env(${e})); `;
  const both = (name: string) => `[1] "${name}"\n`.repeat(2);
  // (observed, R 4.5.3, with attach() and detach())
  const e = "only_here <- 7; e <- put_made('A'); ";
  check([
    [e + "environmentName(e); " + all("e") + "exists('only_here', envir = e); exists('sd', envir = e); get0('only_here', envir = e); mget('only_here', envir = e, ifnotfound = 1, inherits = TRUE)[[1]]; exists('sd', envir = e, inherits = FALSE)",
      '[1] "A"\n' + both("package:stats") + F + T + "NULL\n[1] 1\n" + F],
    [e + "e$a <- 1; g <- put_made('B'); g$b <- 2; " + all("g") + all("e") + "exists('a', envir = g); get('a', envir = g); exists('b', envir = e); exists('a', envir = new.env(parent = g))",
      both("A") + both("package:stats") + T + "[1] 1\n" + F + T],
    // (an entry put behind it, a package before it and behind it, and what those have that R has too)
    [e + "put_on(list(b = 1, filter = 'mine'), 'B', 3); search()[2:3]; " + all("e") + "exists('b', envir = e); get('filter', envir = e)", '[1] "A" "B"\n' + both("B") + T + '[1] "mine"\n'],
    ["library(dplyr, warn.conflicts = FALSE); " + e + all("e") + "exists('mutate', envir = e); g <- put_made('B'); take_off('package:dplyr'); " + all("e") + "exists('mutate', envir = e)", both("package:dplyr") + T + both("package:stats") + F],
    ["e <- put_made('A'); library(dplyr, warn.conflicts = FALSE); " + all("e") + "exists('mutate', envir = e)", both("package:stats") + F],
    ["e <- put_made('A'); library(dplyr, warn.conflicts = FALSE); d <- first_on(); environmentName(d); " + all("d"), '[1] "package:dplyr"\n' + both("A")],
    // (what R's own packages have too: from before them it isn't taken from what stands in front, from behind them it can't be told)
    ["e <- put_made('A'); put_on(list(pi = 3), 'B'); pi; get('pi', envir = e)", "[1] 3\n[1] 3.141593\n"],
    ["e <- put_made('A'); put_on(list(zz = 1), 'B', 4); b <- parent.env(parent.env(e)); environmentName(b); exists('zz', envir = b); exists('nowhere_97', envir = b); exists('sd', envir = b)",
      '[1] "B"\n' + T + F + refused("exists() through the environment of package:graphics")],
    ["e <- put_made('A'); p <- parent.env(e); exists('nowhere_97', envir = p); exists('nowhere_97', envir = p, inherits = FALSE)", F + refused("exists() through base's environment")],
    // (each entry's own enclosure, to the end)
    ["e <- put_made('A'); for (i in 1:9) { e <- parent.env(e); cat(environmentName(e), '') }", [...PLACES, "base", "R_EmptyEnv"].join(" ") + " "],
    // (taken off: base's, whichever kind it is)
    [e + "d <- first_off(); environmentName(d); " + all("d") + "d$a <- 1; exists('a', envir = d); exists('only_here', envir = d)",
      '[1] "A"\n' + both("base") + T + refused("exists() through base's environment")],
    ["library(dplyr, warn.conflicts = FALSE); d <- first_off(); environmentName(d); " + all("d"), '[1] "package:dplyr"\n' + both("base")],
    // (nothing is evaluated in one: what it would find there Rill can't always tell)
    [e + "local(only_here, envir = e)", refused("evaluating in an environment whose parents end at base or the empty environment")],
  ]);
});

test("at the prompt q() and quit() are looked for on the search path, as any other call is", { timeout: 240000 }, () => {
  beside((run) => {
    const asked = (src: string) => run(`_rill.run_cell(${JSON.stringify(src)})
print(_rill.quit_status("q()"), _rill.quit_status("quit(status = 3)"))`);
    // (observed, R 4.5.3: a function there is called, a value that isn't one is passed over)
    assert.equal(asked("invisible(path_labels())"), "0 3\n");
    assert.equal(asked("put_on(list(q = function(...) 42), 'L')"), "None 3\n");
    assert.equal(asked("put_on(list(q = 5, quit = function(...) 42), 'L')"), "0 None\n");
    assert.equal(asked("put_on(list(q = function(...) 42), 'L'); take_off('L')"), "0 3\n");
    // (behind R's own packages the call itself refuses)
    assert.equal(asked("put_on(list(q = function(...) 42), 'L', 4)"), "None 3\n");
  });
});

test("a lookup from an environment before R's own packages never passes over what stands behind them", { timeout: 240000 }, () => {
  const both = (name: string, label = "B") => refused(`'${name}', which '${label}' and R's own packages have, with some of them before it on the search path`);
  const e = "e <- put_made('A'); ", text = e + "put_on(list(pi = 'hello'), 'B', 4); ", number = e + "put_on(list(pi = 42), 'B', 4); ";
  check([
    // (which of R's packages has the name Rill can't tell, so neither whether B's comes first)
    [text + "exists('pi', envir = e, mode = 'character')", both("pi")],
    [text + "get0('pi', envir = e, mode = 'character')", both("pi")],
    [number + "get('pi', envir = e)", both("pi")],
    [number + "mget('pi', envir = e, inherits = TRUE)", both("pi")],
    [number + "get0('pi', envir = e, ifnotfound = 1)", both("pi")],
    [number + "get('pi', envir = new.env(parent = e))", both("pi")],
    [e + "put_on(list(sum = function(...) 'mine'), 'B', 4); get('sum', envir = e, mode = 'function')(1, 2)", both("sum")],
    // (R's list of names is without some that start with ".")
    [e + "put_on(list(.zz9 = 1), 'B', 4); exists('.zz9', envir = e); get0('.zz9', envir = e)", both(".zz9")],
    // (behind the last of R's packages too, and the second of two)
    [e + "put_on(list(pi = 1), 'B', 9); get('pi', envir = e)", both("pi")],
    [e + "put_on(list(b = 1), 'B', 4); put_on(list(pi = 1), 'C', 6); search()[c(4, 6)]; get('b', envir = e); get('pi', envir = e)", '[1] "B" "C"\n[1] 1\n' + both("pi", "C")],
    // (what can be told: that there is one, one that stands before R's, a name R hasn't, a name nothing else has)
    [text + "exists('pi', envir = e); exists('pi', envir = e, inherits = FALSE); e$pi <- 5; get('pi', envir = e)", T + F + "[1] 5\n"],
    [e + "put_on(list(pi = 'near'), 'N', 3); put_on(list(pi = 'far'), 'B', 5); search()[2:5]; get('pi', envir = e)", '[1] "A"             "N"             "package:stats" "B"            \n[1] "near"\n'],
    [e + "put_on(list(zz = 1), 'B', 4); put_on(list(zz = 2), 'C', 6); get('zz', envir = e); exists('zz', envir = e, mode = 'character')", "[1] 1\n" + F],
    [text + "get('letters', envir = e)[1]; get('sum', envir = e)(1, 2)", '[1] "a"\n[1] 3\n'],
    [text + "take_off('B'); get('pi', envir = e); exists('pi', envir = e, mode = 'character')", "[1] 3.141593\n" + F],
  ]);
});

/** Each list of inputs as typed at the prompt of a new session (src/repl-step.ts): what is written, "left" and the status. */
const PROMPT = `import sys
def at(*inputs):
    _rill.reset()
    s = _rill.session()
    s.write_out = s.write_err = sys.stdout.write
    for src in inputs:
        if _rill.is_incomplete(src):
            print("goes on")
            continue
        status = _rill.quit_status(src)
        if status is not None:
            return print("left", status)
        _rill.run_cell(src)
`;

test("the prompt evaluates nothing to see whether q() is R's own: a delayed one is evaluated once, by the call", { timeout: 240000 }, () => {
  beside((run) => {
    const typed = (...inputs: string[]) => run(PROMPT + `at(*${JSON.stringify(inputs)})\n`);
    const later = (name: string, value: string) => `e <- put_made('A'); delayedAssign('${name}', ${value}, assign.env = e)`;
    assert.equal(typed("k <- 0; " + later("q", "{ k <<- k + 1; if (k == 1) stop('oops'); function() 42 }"), "q()", "k"), "Error: oops\n[1] 1\n");
    assert.equal(typed(later("quit", "{ cat('made '); function(...) 42 }"), "quit()", "quit(status = 3)"), "made [1] 42\n[1] 42\n");
    assert.equal(typed(later("q", "{ as.integer('a'); function() 42 }"), "q()", "q()"), "[1] 42\nWarning message:\nNAs introduced by coercion \n[1] 42\n");
    // (known to be no function once it has been evaluated)
    assert.equal(typed("k <- 0; " + later("q", "k <<- k + 1"), "q()", "k", "q(status = 4)"),
      'Error in q() : \n  could not find function "q" (R has it: not implemented in Sagebrush yet)\n[1] 1\nleft 4\n');
    assert.equal(typed(later("q", "stop('no')"), "quit(status = 2)"), "left 2\n");
    // (a variable of the name: a function is called, once made; any other value is passed over)
    assert.equal(typed("k <- 0; delayedAssign('q', { k <<- k + 1; function(...) 42 })", "q()", "q()", "k"), "[1] 42\n[1] 42\n[1] 1\n");
    assert.equal(typed("quit <- 3", "quit(status = 5)"), "left 5\n");
    // (asked for and not typed, it stays as it was)
    assert.equal(typed("k <- 0; " + later("q", "k <<- k + 1"), "q(1, 2, 3, 4)[", "k"), "goes on\n[1] 0\n");
  });
});

test("a function that delayedAssign() made in the global environment is called, and another value passed over", { timeout: 240000 }, () => {
  // (each as R 4.5.3 prints it)
  const cases: [string, string][] = [
    ["k <- 0; delayedAssign('foo', { k <- k + 1; function(...) 42 }); foo(); foo(); k", "[1] 42\n[1] 42\n[1] 1\n"],
    ["delayedAssign('sum', 3); sum(1, 2)", "[1] 3\n"],
    ["delayedAssign('sum', function(...) 9); sum(1, 2)", "[1] 9\n"],
    ["delayedAssign('sum', { cat('made '); 3 }); sum(1, 2); sum(3)", "made [1] 3\n[1] 3\n"],
    ["delayedAssign('foo', function(x) x + 1); sapply(1:2, foo); sapply(1:2, 'foo'); do.call('foo', list(1)); h <- function() foo(5); h()", "[1] 2 3\n[1] 2 3\n[1] 2\n[1] 6\n"],
    ["delayedAssign('foo', stop('late')); tryCatch(foo(), error = function(e) conditionMessage(e))", '[1] "late"\n'],
  ];
  beside((run) => {
    for (const [src, printed] of cases)
      assert.equal(run(`import sys\n_rill.run(${JSON.stringify(src)}, sys.stdout.write, sys.stdout.write)\n`), printed, src);
  });
});

test("a refusal in what the prompt looks at is told, and the next input is read", { timeout: 240000 }, () => {
  beside((run) => {
    const typed = (...inputs: string[]) => run(PROMPT + `at(*${JSON.stringify(inputs)})\n`);
    const later = (value: string) => `e <- put_made('A'); delayedAssign('q', ${value}, assign.env = e)`;
    const large = typed(later("numeric(100000000000)"), "q()", "1");
    assert.match(large, /^Error: cannot allocate vector of size 745\.1 Gb\nNot enough memory for this computation\.\n/);
    assert.ok(large.endsWith("\n[1] 1\n"), large);
    const inside = typed("f <- function() { on.exit(cat('exit ')); numeric(100000000000) }; " + later("f()"), "q(status = 3)", "2");
    assert.match(inside, /Error: cannot allocate vector of size 745\.1 Gb\n/);
    assert.ok(inside.endsWith("\n[1] 2\n"), inside);
    assert.equal(typed(later("open_file('a', 'r')"), "q()", "3"), "Error: reading and writing files isn't available in R yet\n[1] 3\n");
    // (what can't be read, in the look for q() and in the one for a line that goes on)
    const odd = refused("an unpaired surrogate escape");
    assert.equal(typed("q('\\ud800')", "4", "'\\ud800'", "5"), odd + "[1] 4\n" + odd + "[1] 5\n");
  });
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
