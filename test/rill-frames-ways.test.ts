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
    assert.equal(out, "stopped g\nstopped g() f()\n[104000]\n");
  });
});

// ---- what a call has kept for the parts

test("a call's arguments and note are let go when it ends, however it ends, and can't be asked for afterwards", { timeout: 240000 }, () => {
  const over = (what: string) => refused(`the ${what} of a call that has ended`);
  check([
    ["f <- function(x) { kept_frame('keep'); kept_frame('args') }; f(1); kept_frame('args')", "[1] 1\n" + over("arguments")],
    ["f <- function(x) { kept_frame('keep'); kept_frame('note') }; f(1); kept_frame('note')", T + over("note")],
    ["f <- function(x) kept_frame('keep'); f(1); kept_frame('set')", over("note")],
  ]);
  const f = (last: string) => `f <- function(x) { k <<- function() x; x <- 0; ${last} }; `;
  const ways = {
    value: f("1") + "f(3)", error: f("stop('e')") + "f(3)", caught: f("stop('e')") + "caught(f(3))", returned: f("return(2)") + "f(3)",
    jump: f("leap(2)") + "escape(f(3))", "return through it": "h <- function(y, x) { k <<- function() x; y }; g <- function() h(return(2), 3); g()",
    "break through it": "h <- function(y, x) { k <<- function() x; y }; for (i in 1) h(break, 3)", "error in on.exit()": f("on.exit(stop('q')); 1") + "f(3)",
    "exit code": "start_quiet(); " + f("leaving(1); 1") + "f(3)", "error in exit code": "start_quiet(); " + f("leaving(stop('u')); 1") + "f(3)",
    Stop: f("sum(1)") + "f(3)", "Stop and exit code": "start_quiet(); " + f("leaving(1); sum(1)") + "f(3)",
    "a generator closed": f("open_file('a', 'r')") + "closing(f(3))", "a call by Rill": f("1") + "sapply(1, f)", noted: f("1") + "run_noted(f, 3)",
  };
  beside((run) => {
    const out = run(`import json
from _rill import base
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
    print(way, frame.args, frame.note)
`);
    assert.equal(out, Object.keys(ways).map((w) => `${w} None None\n`).join(""));
  });
});

test("a value that a function has overwritten is freed: 190 large ones where 600 MB are allowed", { timeout: 240000 }, () => {
  // (each vector takes about 2 MB, each check wants 20 MB free: kept, they are refused after about 0.45 GB)
  const programs = {
    overwritten: "mk <- function(x) { x <- length(x); function() x }; l <- lapply(1:190, function(i) mk(numeric(300000))); l[[3]]()",
    "its caller's variable": "mk <- function(x) { x <- x + 1; function() x }; g <- function(i) { big <- numeric(300000); small <- length(big) + i; mk(small) }; l <- lapply(1:190, g); l[[3]]()",
  };
  beside((run) => {
    const out = Object.values(programs).map((src) => run(`import sys\n_rill.run(${JSON.stringify(src)}, sys.stdout.write, sys.stdout.write)\n`, 600));
    assert.deepEqual(out, ["[1] 300000\n", "[1] 300004\n"]);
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
# (a little too long; then just short enough, by the memory that is free now)
n = room()
over = told(make(int(n * 1.15)))
src = make(int(n * 0.95))
while len(src) > 0.97 * room():
    src = make(int(len(src) * 0.95))
print(json.dumps([over, told(src)]))
`;

test("a long program is refused before anything runs, in words of its own, or runs as a short one does", { timeout: 240000 }, async () => {
  const want = { lines: "defined", numbers: "TRUE 54.5208 ", sum: "read", statements: "ran 100000 " };
  const got = await Promise.all(Object.keys(want).map((shape) => own(LONG.replace("sys.argv[1]", JSON.stringify(shape)), 500)));
  for (const [i, [shape, printed]] of Object.entries(want).entries()) {
    const [over, under] = JSON.parse(got[i].split("\n")[0]) as [number, string, number][];
    assert.match(over[1], /^Error: this program, \d\.\d MB of source, is too long to be read with the memory there is$/, shape);
    assert.deepEqual([over[0], over[2]], [1, 0], shape);
    assert.deepEqual(under, [0, printed, 0], shape);
  }
});
