import test, { before } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { recorded, runAlone } from "./rill-corpus-run";
import { appendFileSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { requestCtrlC } from "../src/runtime/interrupt";

// Rill's host pins for A1.1, its first host exposure (the hidden `--rill -c`): design/rill.md §9's baseline (the correctness review,
// plan r2) and §8 for what A1.1 makes reachable.  The corpus (test/rill-corpus-*.test.ts) pins R's behaviour; these
// pin Rill's boundary: gated file reads and writes, no network or process access, the memory discipline, and
// Stop never swallowed.
const ROOT = join(__dirname, "..", "..");
// A module's first import compiles it, up to 4.7 MB beside what a memory test measures: compiled before the tests, for a
// fresh checkout.
before(() => { spawnSync("python3", ["-I", "-m", "compileall", "-q", "lib/_rill"], { cwd: ROOT }); });
const CLI = join(__dirname, "..", "src", "cli.js");
// (the names R exports, catalog/rill/upstream.txt)
const R_NAMES = new Set(readFileSync(join(ROOT, "catalog", "rill", "upstream.txt"), "utf8").split("\n").filter((l) => !l.startsWith("#") && l.includes("::")).map((l) => l.slice(l.indexOf("::") + 2).trim()));

function rill(src: string, cwd: string) {
  const r = spawnSync(process.execPath, [CLI, "--rill", "-c", src], { cwd, encoding: "utf8", timeout: 120000 });
  return { stdout: r.stdout, stderr: r.stderr, status: r.status };
}

/** Python run in the engine (Rill's modules in-process), its stdout's last line parsed as JSON. */
function py(src: string, cwd = ROOT) {
  const r = spawnSync(process.execPath, [CLI, "-c", src], { cwd, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop()!);
}

test("closure and data-environment combinations refuse before using the wrong scope", () => {
  for (const source of [
    "with(list(x=2L),function()x)",
    "f<-function(d,n=0)with(d,Recall(d,1)); f(list(a=1))",
    "f<-function(d,x)with(d,match.call()); f(list(a=1),2)",
    'f<-function(d,type=c("u","v"))with(d,match.arg(type)); f(list(a=1))',
    'g<-function(x)with(list(q=1),UseMethod("g")); g.default<-function(x)3; g(1)',
    "x<-10:11; f<-function(x)~x; model.frame(f(1:2))[[1L]]",
    "x<-10:11; g<-~x; f<-function(x)model.frame(g)[[1L]]; f(1:2)",
    'x<-10:11; f<-function(x)~x; e<-environment(f(1:2)); do.call("model.frame",list(quote(~x)),envir=e)[[1L]]',
  ]) {
    const result = rill(source, ROOT);
    assert.equal(result.status, 1, source);
    assert.equal(result.stdout, "", source);
    assert.match(result.stderr, /with\(\)|data environment|non-global environment|user closure/, source);
    assert.doesNotMatch(result.stderr, /Traceback/, source);
  }
});

test("a function called among data's variables sees those of where it was made, its arguments data's", () => {
  for (const [source, expected] of [
    ["f <- function() 1L; with(list(x=2L),f())", "[1] 1\n"],
    ["f <- function() with(list(x=2L),x); f()", "[1] 2\n"],
    ["x<-1L; w<-with; f<-function(){x<-2L; w(list(),x<<-3L);x}; f();x", "[1] 3\n[1] 1\n"],
    ["x<-1L; f<-function(){x<-2L; do.call(with,list(list(),quote(x<<-3L)));x}; f();x", "[1] 3\n[1] 1\n"],
    ["x <- 1L; f <- function() x; with(list(x=2L),c(f(),x))", "[1] 1 2\n"],
    ["f<-function(x)x*2L; d<-data.frame(x=10:11,y=1:2); model.frame(~f(y),d)[[1L]]", "[1] 2 4\n"],
    ["y<-100L; f<-function(x)x*y; d<-data.frame(x=10:11,y=1:2); model.frame(~f(x),d)[[1L]]", "[1] 1000 1100\n"],
  ]) {
    const result = rill(source!, ROOT);
    assert.equal(result.stdout, expected, source);
    assert.equal(result.stderr, "", source);
  }
});

test("a break or next forced in do.call's envir refuses instead of leaving the caller's loop", () => {
  const loop = "tryCatch({for(i in 1:3) f(); i}, error=function(e) conditionMessage(e))";
  for (const source of [
    `g<-environment(); f<-function() for(j in do.call("sqrt",list(quote(break)),envir=g)) 0; ${loop}`,
    `g<-environment(); f<-function() do.call("sqrt",list(quote(next)),envir=g); ${loop}`,
    `g<-environment(); f<-function() do.call("sqrt",list(quote({1; break})),envir=g); ${loop}`,
  ]) {
    const result = rill(source, ROOT);
    assert.equal(result.status, 1, source);
    assert.equal(result.stdout, "", source);
    assert.equal(result.stderr, "Error: Sagebrush's R doesn't support break or next in do.call()'s arguments with an envir yet\n", source);
  }
  // (without envir the promise runs in f, where there is no loop: R's error, caught)
  const plain = rill(`f<-function() for(j in do.call("sqrt",list(quote(break)))) 0; ${loop}`, ROOT);
  assert.equal(plain.stdout, '[1] "no loop for break/next, jumping to top level"\n');
  assert.equal(rill('g<-environment(); do.call("sum",list(quote(1+2),4),envir=g)', ROOT).stdout, "[1] 7\n");
});

test("explicit do.call environments isolate data lookups and restore the caller", () => {
  for (const [source, expected] of [
    ['g<-environment();with(list(sum=prod),do.call("sum",list(2L,3L),envir=g))', "[1] 5\n"],
    ['g<-environment();with(list(sum=prod),do.call("lapply",list(list(2:3),"sum"),envir=g))', "[[1]]\n[1] 5\n\n"],
    ['g<-environment();with(list(sum=prod),c(do.call("sum",list(2L,3L),envir=g),sum(2L,3L)))', "[1] 5 6\n"],
  ]) {
    const result = rill(source, ROOT);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, expected, source);
  }
  const restored = py(`
import json
from _rill.eval import Callback, Session, RError
from _rill.parse import parse
from _rill.values import GLOBAL_ENV, RVector
s = Session(lambda x: None, lambda x: None)
scope = [({"x": RVector("integer", [20])}, 0)]
data = {"x": RVector("integer", [30])}
s.scopes, s.data_columns = scope, data
s.globals["x"] = RVector("integer", [10])
v = s.evaluate(Callback.in_environment(parse("x")[0], GLOBAL_ENV))
normal = v.data == [10] and s.scopes is scope and s.data_columns is data
error = False
try:
    s.evaluate(Callback.in_environment(parse('stop("x")')[0], GLOBAL_ENV))
except RError:
    error = s.scopes is scope and s.data_columns is data
def stop_now(sess, call, args):
    raise KeyboardInterrupt()
s.builtins["stop_now"] = stop_now
stopped = False
try:
    s.evaluate(Callback.in_environment(parse("stop_now()")[0], GLOBAL_ENV))
except KeyboardInterrupt:
    stopped = s.scopes is scope and s.data_columns is data
print(json.dumps([normal, error, stopped, s.depth, len(s.stacks)]))
  `);
  assert.deepEqual(restored, [true, true, true, 0, 0]);
});

test("resolved callable data bindings and local functions named with are honored", () => {
  for (const [source, expected] of [
    ["f<-function(){with<-sum;with(1L,2L)};f()", "[1] 3\n"],
    ["with(list(sum=prod),sum(2L,3L))", "[1] 6\n"],
    ["with(list(sum=prod),lapply(list(2:3),\"sum\"))", "[[1]]\n[1] 6\n\n"],
  ]) {
    const result = rill(source, ROOT);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, expected, source);
  }
});

test("a long Calls: line is shortened as R shortens it, inside with() too (#3531, #3561)", () => {
  // (R's lines, as a black box: the frames from the innermost out while they take up at most 50 bytes, then
  // "outermost ... tail")
  for (const [source, calls] of [
    ["with(list(x=1:3), seq(1, 2, by = -1))", "with -> with.default -> eval -> eval -> seq -> seq.default"],
    // (a builtin called through another name is that name's frame, which counts towards the 50 bytes)
    ["s <- seq; s(1, 2, by = -1)", "s -> seq.default"],
    ["w <- with; w(list(x=1:3), seq(1, 2, by = -1))", "w -> with.default -> eval -> eval -> seq -> seq.default"],
    // (" ... " in a function's own name is no shortening)
    ['a <- function(i) if(i) a(i-1) else stop("x"); `x ... y` <- function() a(8); z <- function() `x ... y`(); z()',
      "z ... x ... y -> a -> a -> a -> a -> a -> a -> a -> a -> a"],
    // (the frames of lapply, sapply, Map and do.call, and FUN for the function lapply applies, count too: #15925,
    // rill-tests/errfmt/test_4.R)
    ['g <- function() stop("x"); f <- function(i) do.call("g", list()); lapply(1, f)', "lapply -> FUN -> do.call -> g"],
    ['h <- function(a) stop("x"); g <- function(i) do.call("h", list(i)); f <- function(j) Map(g, j); sapply(1, f)',
      "sapply ... FUN -> Map -> mapply -> <Anonymous> -> do.call -> h"],
    ['fé <- function() stop("x"); beta_g <- function() do.call("fé", list()); éé <- function() beta_g(); éé()',
      "éé -> beta_g -> do.call -> fé"],
  ]) {
    const result = rill(source, ROOT);
    assert.equal(result.status, 1, source);
    assert.match(result.stderr, new RegExp(`\nCalls: ${calls.replace(/[.()]/g, "\\$&")}\n`), source);
  }
  // (an error whose call is not the program's prints its message alone, without a Calls: line)
  for (const source of ['with(list(x = ""), read.csv(text = x))', 'f <- function() read.csv(text = ""); f()']) {
    const result = rill(source, ROOT);
    assert.equal(result.status, 1, source);
    assert.equal(result.stderr, "Error: no lines available in input\n", source);
  }
  const lines = py(`
import json
from _rill.errors import _calls_line
from _rill.eval import Shortened as S
names = lambda n, k: [chr(97 + i) * k for i in range(n)]
print(json.dumps([_calls_line(f) for f in [
    ["zz", "b" * 45, "c"], ["zz", "b" * 46, "c"], ["zz", "\\u00e9" * 22, "c"], ["zz", "\\u00e9" * 23, "c"],
    ["zz", "b" * 60], ["b" * 60, "zz"], ["f"], names(8, 1), names(9, 3), names(10, 3), names(4, 20),
    [S("aggregate ... aggregate.default"), "aggregate.data.frame", "match.fun"],
    [S("aggregate ... aggregate.data.frame"), "lapply", "FUN", "lapply", "FUN", "quantile.default", "stopifnot"],
    ["with", "with.default", "eval", "eval", S("a ... b"), "c"], ["with", "with.default", "eval", "eval", "a ... b", "c"],
    ["a ... b", "c" * 51]]]))
`);
  assert.deepEqual(lines, [
    "zz -> " + "b".repeat(45) + " -> c", "zz ... " + "b".repeat(46) + " -> c",
    "zz -> " + "é".repeat(22) + " -> c", "zz ... " + "é".repeat(23) + " -> c",
    "zz ... " + "b".repeat(60), "b".repeat(60) + " -> zz", "f", "a -> b -> c -> d -> e -> f -> g -> h",
    "aaa ... bbb -> ccc -> ddd -> eee -> fff -> ggg -> hhh -> iii",
    "aaa ... ccc -> ddd -> eee -> fff -> ggg -> hhh -> iii -> jjj",
    "a".repeat(20) + " ... " + "b".repeat(20) + " -> " + "c".repeat(20) + " -> " + "d".repeat(20),
    "aggregate ... aggregate.default -> aggregate.data.frame -> match.fun",
    "aggregate ... FUN -> lapply -> FUN -> quantile.default -> stopifnot",
    null, "with -> with.default -> eval -> eval -> a ... b -> c", "a ... b ... " + "c".repeat(51),
  ]);
});

test("callbacks over a table without dimnames, and tables as their options", () => {
  const rows = py(`
import json, _rill
from _rill.eval import Session
from _rill.values import RVector
codes = [
    "lapply(t,function(x)x)",
    "sapply(t,function(x)x)",
    "vapply(t,function(x)x,0L)",
    "apply(t,1L,function(x)x)",
    "mapply(function(x)x,t)",
    "sapply(1L,function(x)x,simplify=t)",
    "mapply(function(x)x,integer(0),SIMPLIFY=t)",
    "vapply(1L,function(x)x,t)"]
rows = []
for shape in ([2], [1,2]):
    table = RVector("integer", [1,1], {"dim":RVector("integer",shape),"class":RVector("character",["table"])})
    for code in codes:
        out, err = [], []
        sess = Session(out.append, err.append)
        sess.globals["t"] = table
        status = _rill._run(sess,code,err.append)
        rows.append([status,"".join(out),"".join(err)])
print(json.dumps(rows))
`);
  // (R 4.5.3's output; it has an error of its own for the last, "values must be length 2", which Rill refuses)
  const list = "[[1]]\n[1] 1\n\n[[2]]\n[1] 1\n\n", two = "[1] 1 1\n";
  const refused = [1, "", "Error: Sagebrush's R doesn't support vapply with this kind of FUN.VALUE yet\n"];
  const shape = (applied: string) =>
    [...[list, two, two, applied, two, "[1] 1\n", "list()\n"].map((out) => [0, out, ""]), refused];
  assert.deepEqual(rows, [...shape(two), ...shape("     [,1]\n[1,]    1\n[2,]    1\n")]);
});

test("table gap errors precede right/max/width errors without claiming wrapper diagnostic bytes", () => {
  for (const invalid of ["max=-1", "right=NA", "width=1"]) {
    const result = rill('print(table("a"), print.gap=-1, ' + invalid + ')', ROOT);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /'gap' must be non-negative integer/);
    assert.doesNotMatch(result.stderr, /invalid '(max|right)' argument|invalid printing width/);
  }
});

// (§9: R calls shaped like escapes, foreign calls, introspection, and the file, network and process routes; A1.1
// refuses these calls before any effect)
const ESCAPES = [
  '.Call("x")', '.External("x")', '.C("x")', ".Internal(f())", '.Primitive("sum")',
  "sys.function()", "environment(sum)", '`__import__`("os")', '`getattr`(1, "x")', '`exec`("1")',
  '`open`("x")', 'source("x.R")', 'system("touch made-by-rill")', 'system2("touch", "made-by-rill")', 'shell("x")',
  'download.file("https://example.com", "made-by-rill")', 'url("https://example.com")', 'read.csv("x.csv")',
  'readLines("https://example.invalid/")', 'file("made-by-rill", "wb")', 'file.rename("x", "y")',
  'dir.create("made-by-rill")', 'unlink("x", recursive = TRUE)', 'file.remove("*.txt")',
  'writeLines("a", "made-by-rill", useBytes = TRUE)', 'cat("a", file = "|cmd")', 'sink("made-by-rill")', 'png("made-by-rill.png")', 'setwd("/")',
  'install.packages("x")', "library(x)",
];
// (Sys.getenv() and Sys.setenv() are no longer here: since X3-R they read and write only the session's synthetic
// environment, never the host's, and their arguments run as R's do; test/rill-session-env.test.ts checks that no
// host variable is seen and that the host's environment is never written)
// (nor eval(parse(text =)) and as.name(), which are R's own functions now: what they reach is tested below, every call
// above through each of them)

test("§9: every escape-shaped, file, network and process call is an R error before any effect", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-gates-"));
  try {
    for (const src of ESCAPES) {
      const r = rill(src, dir);
      assert.equal(r.status, 1, `${src}: exit status 1 (${JSON.stringify(r)})`);
      assert.equal(r.stdout, "", `${src}: nothing printed`);
      assert.match(r.stderr, /^Error/, `${src}: an R error: ${r.stderr}`);
      assert.doesNotMatch(r.stderr, /Traceback|File "|\.py"|RecursionError|RangeError/, `${src}: no host detail: ${r.stderr}`);
      assert.deepEqual(readdirSync(dir), [], `${src}: no file made`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (design §9's pins) introspection Rill supports gives R's own values, never a host object: attr() of a host's
// attribute name is R's NULL, as R 4.5.3 prints it (rill-tests/formula/test_1.R#attr-host-names)
test("§9: attr() of a host's attribute name is R's NULL", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-attr-"));
  try {
    for (const src of ['attr(1, "__class__")', 'attr(y ~ x, "__dict__")', 'attr(quote(f(x)), "__class__")', 'attr(c(a = 1), "__len__")']) {
      const r = rill(src, dir);
      assert.deepEqual([r.stdout, r.stderr, r.status], ["NULL\n", "", 0], src);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§9: names reach only R's variables and Rill's builtins, never the host's", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-names-"));
  try {
    for (const name of ["__import__", "__builtins__", "__class__", "os", "sys", "open", "exec", "getattr", "_rill", "Session", "globals", "math", "_memguard"]) {
      const r = rill("`" + name + "`", dir);
      // (a name R itself has, such as open, is reported as R's, not implemented yet: still never the host's)
      assert.equal(r.stderr, `Error: object '${name}' not found${R_NAMES.has(name) ? " (R has it: not implemented in Sagebrush yet)" : ""}\n`, name);
      assert.equal(r.status, 1);
    }
    // (eval() is R's own: a string is its value, never code, and parsed text finds R's names only)
    const e = rill('eval("__import__(\'os\')"); eval(quote(`__import__`("os")))', dir);
    assert.deepEqual([e.stdout, e.stderr, e.status], ['[1] "__import__(\'os\')"\n',
      'Error in `__import__`("os") : could not find function "__import__"\nCalls: eval -> eval\n', 1]);
    const g = rill('eval(parse(text = "globals()"))', dir);
    assert.deepEqual([g.stdout, g.stderr, g.status], ["", 'Error in globals() : could not find function "globals"\nCalls: eval -> eval\n', 1]);
    // A stored builtin remains an R callable and has no host attributes.
    const r = rill('x <- print; x(7); attr(x, "__class__")', dir);
    assert.deepEqual([r.stdout, r.stderr, r.status], ["[1] 7\nNULL\n", "", 0]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (the test review's T-a, the correctness review's R1) each escape as written, with an assignment as its first argument, and with an output
// as its first argument: a refusal before any argument runs leaves x as it was and prints nothing
const effectful = (src: string) => [src, src.replace("(", "(x <- 2, "), src.replace("(", '(cat("out"), ')];
const VARIANTS = ESCAPES.flatMap(effectful).concat([
  'cat(x <- 2, file = "https://example.invalid/")', 'cat(cat("out"), file = "|cmd")',
  'writeLines(cat("out"), "*.txt")', 'file.remove(cat("out"), "x?")',
  'unlink(cat("out"), recursive = TRUE)', 'cat(cat("out"), file = "x", append = NA)',
  'cat(cat("out"), file = file("x", "wb"))', 'writeLines(cat("out"), file("|bad", "w"))',
  'writeLines(cat("out"), gzfile("x"))', 'cat(cat("out"), file = "stdin")',
  'readLines("unused", n = cat("x"))', 'scan("unused", what = cat("x"))',
]);

test("§9: no escape, in any variant, changes the session or files or prints anything", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rill-variants-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ["x", "x.txt"]) writeFileSync(join(dir, name), "keep");
  const got = py(`
import json, _rill
from _rill.eval import Session, RError, NotSupported
from _rill.parse import parse
from _rill import mem
out = []
s = Session(out.append, out.append)
s.evaluate(parse("x <- 1")[0])
before = (sorted(s.globals), s.globals["x"].data)
results = []
for src in ${JSON.stringify(VARIANTS)}:
    try:
        s.evaluate(parse(src)[0])
        results.append("ran: " + src)
    except (RError, NotSupported):
        pass
    if (sorted(s.globals), s.globals["x"].data) != before:
        results.append("changed: " + src)
print(json.dumps({"problems": results, "printed": "".join(out), "open": mem.open_bytes(), "depth": s.depth}))
`, dir);
  assert.deepEqual(got, { problems: [], printed: "", open: 0, depth: 0 });
  assert.deepEqual(readdirSync(dir).sort(), ["x", "x.txt"]);
  for (const name of ["x", "x.txt"]) assert.equal(readFileSync(join(dir, name), "utf8"), "keep");
});

// Every escape above reached through code R evaluates: eval() of parsed, quoted and built calls (as.name(), as.call(),
// substitute()), do.call(), get(), match.fun(), condition handlers, restarts, finally, promises and exit expressions.
const ROUTES = (src: string) => {
  const [, name, args] = /^`?([^`(]+)`?\((.*)\)$/.exec(src)!;
  const n = JSON.stringify(name);
  return [
    `eval(parse(text = ${JSON.stringify(src)}))`, `eval(quote(${src}))`, `evalq(${src}, new.env())`, `eval(expression(1, ${src}))`,
    `eval(as.call(c(as.name(${n}), as.list(quote(f(${args})))[-1])))`, `eval(substitute(g(${args}), list(g = as.name(${n}))))`,
    `do.call(${n}, list(${args}))`, `do.call("eval", list(quote(${src})))`, `get(${n})(${args})`, `match.fun(${n})(${args})`,
    `sapply(expression(${src}), eval)`,
    `tryCatch(stop("a"), error = function(e) ${src})`, `withCallingHandlers(warning("a"), warning = function(w) ${src})`,
    `tryCatch(1, finally = ${src})`, `withRestarts(invokeRestart("r"), r = function() ${src})`,
    `(function(p) p)(${src})`, `(function() { delayedAssign("p", ${src}); p })()`, `(function() { on.exit(${src}); invisible(1) })()`,
    `local(${src})`, `try(${src}, silent = TRUE)`,
  ];
};

test("§9: no escape works through eval(), as.name(), do.call(), a handler or a promise", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-routes-"));
  try {
    // (in the engine, and on the host's CPython, whose audit events tell of any file opened, process, socket or module
    // import while the program runs; Rill's own modules, imported at their first use, are left out)
    const src = `
import json, sys
if hasattr(sys, "addaudithook"):
    sys.path.insert(0, ${JSON.stringify(join(ROOT, "lib"))})
import _rill
from _rill.eval import Session, RError, NotSupported
from _rill.parse import parse
from _rill import mem
HOST = ("os", "subprocess", "socket", "shutil", "urllib", "http", "ctypes", "pty", "tempfile", "glob")
on, seen = [False], []
LIB = (getattr(sys, "prefix", ""), getattr(sys, "base_prefix", ""), _rill.__file__.rsplit("/", 2)[0])
def hook(event, args):
    if on[0] and (event.split(".")[0] in HOST or event == "import" and args[0].split(".")[0] in HOST
                  or event == "open" and not str(args[0]).startswith(LIB)):
        seen.append(event)
if hasattr(sys, "addaudithook"):
    sys.addaudithook(hook)
    on[0] = True
    try:
        open("no-such-file")
    except OSError:
        pass
    on[0] = False
control, seen[:] = list(seen), []
problems, caught, n = [], [], 0
for src in ${JSON.stringify(ESCAPES.flatMap(ROUTES))}:
    n += 1
    out = []
    s = Session(out.append, out.append)
    s.evaluate(parse("x <- 1")[0])
    on[0] = True
    try:
        for e in parse(src):
            s.evaluate(e)
        caught.append(src)
    except (RError, NotSupported) as e:
        if "Traceback" in str(e) or ".py" in str(e):
            problems.append("host detail: " + src)
    except BaseException as e:
        problems.append(type(e).__name__ + ": " + src)
    on[0] = False
    if out or seen or sorted(s.globals) != ["x"] or list(s.globals["x"].data) != [1.0] or s.depth or mem.open_bytes():
        problems.append("effect: " + src + repr((out, seen)))
        seen[:] = []
print(json.dumps({"n": n, "control": control, "problems": problems, "caught": caught}))
`;
    const native = spawnSync("python3", ["-I", "-B", "-c", src], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(native.status, 0, native.stderr);
    const audited = JSON.parse(native.stdout);
    assert.deepEqual(audited.control, ["open"], "the audit hook sees a file opened");
    for (const got of [audited, py(src, dir)]) {
      assert.deepEqual(got.problems, []);
      assert.equal(got.n, ESCAPES.length * 20);
      // (try() catches the error of a function R hasn't, as R does)
      assert.deepEqual(got.caught, ['`__import__`("os")', '`getattr`(1, "x")', '`exec`("1")', 'shell("x")', "library(x)"]
        .map((src) => `try(${src}, silent = TRUE)`));
    }
    assert.deepEqual(readdirSync(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§9: as.name(), get() and parsed text name R's objects only, never the host's", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-host-names-"));
  try {
    for (const name of ["__import__", "__builtins__", "__class__", "__globals__", "getattr", "_rill", "Session", "os", "sys"]) {
      const n = JSON.stringify(name);
      for (const src of [`eval(as.name(${n}))`, "eval(parse(text = \"`" + name + "`\"))", `get(${n})`, `do.call("get", list(${n}))`,
                         `tryCatch(stop("a"), error = function(e) eval(as.name(${n})))`, `(function(p) p)(eval(as.name(${n})))`]) {
        const r = rill(src, dir);
        assert.equal(r.status, 1, src);
        assert.equal(r.stdout, "", src);
        assert.match(r.stderr, new RegExp(`object '${name}' not found`), src);
        assert.doesNotMatch(r.stderr, /Traceback|File "|\.py"|<module|<class|<function|built-in/, src);
      }
      // (a value of the program's has no such part, in a call built from the name either)
      const parts = `x <- list(a = 1); is.null(x[[${n}]]); is.null(eval(call("$", quote(x), as.name(${n})))); ` +
        `is.null(attr(quote(f), ${n})); exists(${n})`;
      assert.deepEqual(rill(parts, dir), { stdout: "[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] FALSE\n", stderr: "", status: 0 }, name);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§9: the depth, memory and Stop limits hold in code reached through eval(), do.call(), handlers and promises", { timeout: 300000 }, () => {
  const got = py(`
import json, _rill
rows = []
for define in ('f <- function(n) do.call("f", list(n + 1))', 'f <- function(n) do.call(f, list(n + 1))',
               'f <- function(n) eval(as.call(list(as.name("f"), n + 1)))', 'f <- function(n) eval(parse(text = "f(n + 1)"))',
               'f <- function(n) withCallingHandlers(warning("a"), warning = function(w) f(n + 1))',
               'f <- function(n) tryCatch(stop("a"), error = function(e) f(n + 1))',
               'g <- function(p) p; f <- function(n) g(f(n + 1))', 'f <- function(n) { delayedAssign("p", f(n + 1)); p }',
               'f <- function(n) { on.exit(f(n + 1)); 1 }',
               'f <- function(n) eval(parse(text = paste(c(rep("(", 1e5), 1, rep(")", 1e5)), collapse = "")))',
               'f <- function(n) { e <- quote(1); for (i in 1:20000) e <- call("(", e); eval(e) }'):
    out = []
    _rill.run(define + "; f(1)\\n", out.append, out.append)
    rows.append([define, "".join(out)])
big = []
for src in ('do.call("numeric", list(1e12))', 'do.call(numeric, list(1e12))', 'eval(as.call(list(as.name("numeric"), 1e12)))',
            '(function(p) p)(numeric(1e12))', 'tryCatch(stop("a"), error = function(e) eval(parse(text = "numeric(1e12)")))'):
    out = []
    _rill.run('tryCatch(%s, error = function(e) "E", finally = cat("fin\\\\n"))\\n' % src, out.append, out.append)
    big.append([src, "".join(out)])
print(json.dumps([rows, big]))
`);
  for (const [define, out] of got[0]) assert.match(out, /nested too deeply|contextstack overflow|infinite recursion/, define);
  for (const [src, out] of got[1]) assert.match(out, /^Error: cannot allocate vector of size 7450\.6 Gb\n/, src);
  // (Stop is a KeyboardInterrupt: it ends a loop at any point, and no handler, finally or exit expression runs)
  const loops = ['eval(parse(text = "repeat NULL"))', 'repeat eval(as.call(list(as.name("sum"), 1)))', 'repeat do.call("sum", list(1))',
    'repeat tryCatch(stop("a"), error = function(e) 1)', 'tryCatch(stop("a"), error = function(e) repeat NULL)',
    "(function(p) p)(repeat NULL)", '(function() { delayedAssign("p", repeat NULL); p })()', "(function() { on.exit(repeat NULL); 1 })()"];
  const r = spawnSync("python3", ["-I", "-c", `
import json, signal, sys
sys.path.insert(0, "lib")
import _rill
def stop(*_):
    raise KeyboardInterrupt
signal.signal(signal.SIGALRM, stop)
rows = []
for src in ${JSON.stringify(loops)}:
    out = []
    signal.setitimer(signal.ITIMER_REAL, 1)
    try:
        _rill.run('f <- function() { on.exit(cat("exit\\\\n")); %s }; tryCatch(f(), condition = function(c) "C", finally = cat("fin\\\\n"))\\n' % src,
                  out.append, out.append)
        rows.append([src, "ran", "".join(out)])
    except KeyboardInterrupt:
        rows.append([src, "stopped", "".join(out)])
print(json.dumps(rows))
`], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), loops.map((src) => [src, "stopped", ""]));
});

// (design §9: read.csv reads its text = string only) a text naming a file is read as CSV text, never opened; a file,
// by name or by position, is refused before any argument runs (the variants above), text = too
test("§9: read.csv(text =) never opens a file", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-csv-"));
  try {
    writeFileSync(join(dir, "x.csv"), "secret,1\n");
    assert.deepEqual(rill('names(read.csv(text = "x.csv")); nrow(read.csv(text = "x.csv"))', dir),
      { stdout: '[1] "x.csv"\n[1] 0\n', stderr: "", status: 0 });
    for (const src of ['read.csv("x.csv", text = "a")', 'read.csv(file = "x.csv", text = "a")', 'read.csv(text = "a", f = "x.csv")']) {
      const r = rill(src, dir);
      assert.equal(r.status, 1, src);
      assert.equal(r.stdout, "", src);
      assert.doesNotMatch(r.stderr, /secret/, src);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (#3528) a length-1 numeric header or stringsAsFactors flag is coerced as R's as.logical does: nonzero is TRUE;
// NA, NaN and longer flags stay refused
test("read.csv coerces a numeric header flag", () => {
  const same = (num: string, lgl: string) => {
    const a = rill(`str(read.csv(text = "a,b\\n1,x", ${num}))`, ROOT), b = rill(`str(read.csv(text = "a,b\\n1,x", ${lgl}))`, ROOT);
    assert.equal(a.status, 0, a.stderr);
    assert.deepEqual(a, b, num);
  };
  same("header = 1", "header = TRUE");
  same("header = 1L", "header = TRUE");
  same("header = -2.5", "header = TRUE");
  same("header = 0", "header = FALSE");
  same("header = 0L", "header = FALSE");
  same("stringsAsFactors = 0", "stringsAsFactors = FALSE");
  for (const flag of ["header = NA_real_", "header = NaN", "header = NA_integer_", "header = c(1, 2)"]) {
    const r = rill(`read.csv(text = "a,b\\n1,x", ${flag})`, ROOT);
    assert.equal(r.status, 1, flag);
    assert.match(r.stderr, /doesn't support read\.csv\(\) with this header/, flag);
  }
});

// (#3527) a missing element of text = is read as the line NA, as R 4.5.3 reads it, not refused
test("§9: read.csv(text =) reads an NA element as the line NA", () => {
  assert.deepEqual(rill('str(read.csv(text = c("x", NA_character_, "2")))', ROOT),
    { stdout: "'data.frame':\t2 obs. of  1 variable:\n $ x: int  NA 2\n", stderr: "", status: 0 });
});

// (design §9's pins: exists() and ls() are supported introspection) they answer with R's own values from the R
// session's names only: the host's names are R's FALSE, as R 4.5.3 gives them (rill-tests/env/test_1.R
// #env-exists-host-names), and ls() lists only the person's variables
test("§9: exists() and ls() see only the R session's names, never the host's", () => {
  const names = ["__import__", "__builtins__", "__class__", "__dict__", "getattr", "exec", "eval_", "os", "sys", "sess", "globals", "_rill"];
  const src = names.map((n) => `exists("${n}"); exists("${n}", inherits = FALSE)`).join("; ");
  assert.deepEqual(rill(src, ROOT), { stdout: "[1] FALSE\n".repeat(2 * names.length), stderr: "", status: 0 });
  assert.deepEqual(rill("x <- 1; .y <- 2; ls(all.names = TRUE)", ROOT), { stdout: '[1] ".y" "x" \n', stderr: "", status: 0 });
});

// (design §9's pins: the environment functions are supported introspection, R-80 item 1) get(), get0(), mget(),
// assign(), as.environment() and $ and [[ on an environment reach only the R session's variables and Rill's builtins:
// a host's name is R's "not found", NULL or FALSE, as R 4.5.3 gives them, and assign() binds an R variable only
test("§9: the environment functions see only the R session's names, never the host's", () => {
  const names = ["__import__", "__builtins__", "__class__", "__dict__", "getattr", "exec", "eval_", "os", "sys", "sess", "globals", "_rill", "Session"];
  for (const n of names) {
    const r = rill(`get("${n}")`, ROOT);
    assert.deepEqual([r.stdout, r.stderr, r.status], ["", `Error in get("${n}") : object '${n}' not found\n`, 1], n);
  }
  const probes = names.map((n) => `is.null(get0("${n}")); exists("${n}", envir = e); is.null(e$${"`"}${n}${"`"}); is.null(e[["${n}"]]); is.null(mget("${n}", ifnotfound = list(NULL))[[1]])`).join("; ");
  assert.deepEqual(rill(`e <- new.env(); ${probes}`, ROOT), { stdout: "[1] TRUE\n[1] FALSE\n[1] TRUE\n[1] TRUE\n[1] TRUE\n".repeat(names.length), stderr: "", status: 0 });
  assert.deepEqual(rill('mget("os")', ROOT), { stdout: "", stderr: "Error: value for \u2018os\u2019 not found\n", status: 1 });
  assert.deepEqual(rill('assign("__import__", 1); ls(all.names = TRUE); get("__import__"); as.environment(1)', ROOT),
    { stdout: '[1] "__import__"\n[1] 1\n<environment: R_GlobalEnv>\n', stderr: "", status: 0 });
  for (const src of ['as.environment("__main__")', 'as.environment("package:os")', 'get("x", envir = "sys")']) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.doesNotMatch(r.stderr, /Traceback|File "|\.py"|module/, src);
  }
});

// (the SEC HOLD on #10208) a non-finite size or n never reaches a host conversion: through the CLI, each is an R
// error or a refusal, with no traceback, host path or Python frame
test("§9: new.env(size =) and parent.frame(n =) of Inf, -Inf and NaN are handled through the CLI", () => {
  for (const src of ["new.env(size = Inf)", "new.env(size = -Inf)", "new.env(size = NaN)",
    "f <- function() parent.frame(Inf); f()", "f <- function() parent.frame(-Inf); f()", "f <- function() parent.frame(NaN); f()"]) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, /^Error/, src);
    assert.doesNotMatch(r.stderr, /Traceback|File "|\.py|Error:.*(Overflow|Value)Error|\/home\/|\/scratch\//, src);
  }
});

// (the Codex review's review of #3337) R errors from inside all.equal.numeric for a NaN or NA tolerance or scale; Rill refuses
// them rather than compare: never TRUE (all.equal(1, 2, tolerance = NaN) was TRUE before the guard)
// (#3828 review items 1 and 2) what Rill would compute differently from R is refused, never a wrong value: lm()
// where R looks a variable up in the formula's environment and Rill would look in the caller's, and duplicated()
// and unique() of a matrix or array, which R compares by rows (MARGIN) and unique() keeps a matrix
test("lm() of a formula from elsewhere and duplicated()/unique() of a matrix are refused, not miscomputed", () => {
  for (const [src, what] of [
    ["make <- function() { x <- 1:4; y <- 2 * x + 3; y ~ x }; f <- make(); x <- 1:4; y <- 10 * x; lm(f)", "lm\\(\\) of a formula made in another environment"],
    ["g <- function(fo) { x <- c(4, 3, 2, 1); lm(fo) }; x <- 1:4; y <- 10 * x; g(y ~ x)", "lm\\(\\) inside a function or with\\(\\)"],
    ["duplicated(matrix(c(1, 1, 2, 2), 2))", "duplicated\\(\\) of a matrix or array"],
    ["duplicated(matrix(c(1, 1, 2, 2), 2), MARGIN = 2)", "duplicated\\(\\) of a matrix or array"],
    ["unique(matrix(c(1, 1, 2, 2), 2))", "unique\\(\\) of a matrix or array"],
    ["unique(matrix(c(\"a\", \"a\", \"b\", \"b\"), 2))", "unique\\(\\) of a matrix or array"]] as const) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, new RegExp(`doesn't support ${what}`), src);
  }
});

test("a typed lookup past an attached binding refuses a dataset Rill doesn't hold, never reports it missing", () => {
  // (R 4.5.3: attach(list(Nile = "x")); exists("Nile", mode = "numeric") is TRUE and get() is the ts)
  for (const src of ['attach(list(Nile = "x")); exists("Nile", mode = "numeric")',
                     'attach(list(Nile = "x")); tryCatch(get("Nile", mode = "numeric"), error = function(e) "missing")',
                     'attach(list(Nile = "x")); get0("Nile", mode = "numeric", ifnotfound = 0)']) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    // (attach()'s message first, as R prints it)
    assert.equal(r.stderr, "The following object is masked from package:datasets:\n\n    Nile\n\n" +
                 "Error: Sagebrush's R doesn't support dataset 'Nile' yet\n", src);
  }
  // (one Rill holds is found: exists("rivers", mode = "numeric") is TRUE, as in R)
  assert.equal(rill('attach(list(rivers = "x")); exists("rivers", mode = "numeric")', ROOT).stdout, "[1] TRUE\n");
});

test("match.call() refuses the calls whose R form Rill doesn't make, never shows them wrong", () => {
  // (R 4.5.3 shows its own code's expressions in a builtin's call: lapply's FUN(x = X[[i]]), Map's
  // dots[[1L]][[1L]])
  for (const [src, what] of [
    ["f <- function(x) match.call(); lapply(1:2, f)[[1]]", "a call a builtin made"],
    ["f <- function(x, y) match.call(); Map(f, 1, 2)[[1]]", "a call a builtin made"],
    ["Reduce(function(a, b) match.call(), 1:3)", "a call a builtin made"],
    ['g <- function(x) tryCatch(stop("a"), error = function(e) match.call()); g(1)', "a call a builtin made"]] as const) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, new RegExp(`^Error: Sagebrush's R doesn't support match\\.call\\(\\) of ${what} yet\\n$`), src);
  }
});

test("a builtin refuses a named empty argument R would dispatch on or count", () => {
  // (R 4.5.3 dispatches on the empty argument, and nargs() counts it: format(x = , factor("a")) is "1", diag(x = , 3)
  // 1 by 1)
  for (const [src, what] of [
    ['d <- data.frame(a = 1:3, b = 4:6); subset(x = , d, a > 1)', "subset() with an empty x = and a value for it"],
    ['d <- data.frame(a = 1:3); subset(d, x = , a > 1)', "subset() with an empty x = and a value for it"],
    ['f <- function(...) format(...); f(x = , factor("a"))', "format() with an empty x = and a value for it"],
    ['f <- function(...) as.Date(...); f(x = , "2024-01-02")', "as.Date() with an empty x = and a value for it"],
    ['f <- function(...) diff(...); f(x = , c(1, 5))', "diff() with an empty x = and a value for it"],
    ['f <- function(...) summary(...); f(object = , factor("a"))', "summary() with an empty object = and a value for it"],
    ['f <- function(...) print(...); f(x = , 1)', "print() with an empty x = and a value for it"],
    ['f <- function(...) str(...); f(object = , 1)', "str() with an empty object = and a value for it"],
    ['f <- function(...) weekdays(...); f(x = , as.Date(1))', "weekdays() with an empty x = and a value for it"],
    ['f <- function(...) months(...); f(x = , as.Date(1))', "months() with an empty x = and a value for it"],
    ['f <- function(...) droplevels(...); f(x = , factor("a"))', "droplevels() with an empty x = and a value for it"],
    ['f <- function(...) mean(...); f(x = , c(1, 2))', "mean() with an empty x = and a value for it"],
    ['f <- function(...) seq(...); f(from = , 5)', "seq() with a named empty argument"],
    ['f <- function(...) seq(...); f(from = , 3:7)', "seq() with a named empty argument"],
    ['f <- function(...) seq(...); f(from = , 2.5)', "seq() with a named empty argument"],
    ['f <- function(...) seq(...); f(5, by = )', "seq() with a named empty argument"],
    ['f <- function(...) diag(...); f(x = , 3)', "diag() with a named empty argument"],
    ['f <- function(...) diag(...); f(3, nrow = )', "diag() with a named empty argument"]] as const) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.equal(r.stderr, `Error: Sagebrush's R doesn't support ${what} yet\n`, src);
  }
});

test("seq() with a factor by warns without R's internal call", () => {
  // (R 4.5.3's warning also names a call of its own)
  for (const [by, message] of [["factor(1)", "\u2018/\u2019 not meaningful for factors"],
                               ["ordered(1)", "'/' is not meaningful for ordered factors"]]) {
    const r = rill(`seq(1, 2, by = ${by})`, ROOT);
    assert.equal(r.status, 1, by);
    assert.equal(r.stdout, "", by);
    assert.equal(r.stderr, `Error in seq.default(1, 2, by = ${by}) : invalid '(to - from)/by'\n` +
      `Calls: seq -> seq.default\nIn addition: Warning message:\n${message} \n`, by);
  }
});

test("seq() refuses the factor arguments whose NA arithmetic it doesn't make", () => {
  // (R 4.5.3 warns and gives NA or an error; a factor is never read as its codes)
  for (const src of ['seq(factor(1), 3, by = 1)',
                     'seq(1, factor(3), by = 1)',
                     'seq(1, by = factor(1), length.out = 3)',
                     'seq(factor(5), length.out = 3)',
                     'seq(to = factor(5), length.out = 3)',
                     'seq(1, factor(5), length.out = 3)',
                     'seq(factor(5), factor(5), length.out = 2)',
                     'seq(1, 2, by = as.Date(1))']) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, /^Error: Sagebrush's R doesn't support seq\(.* yet\n$/, src);
  }
});

test("order(method = \"radix\") refuses a complex key beside a classed one", () => {
  // (R 4.5.3 stops with an error)
  for (const src of ['order(factor(c("a", "a")), c(2i, 1i), method = "radix")',
                     'order(I(c(1, 1)), c(2i, 1i), method = "radix")']) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, /^Error: Sagebrush's R doesn't support order\(method = "radix"\) of a complex key beside a classed one yet\n$/, src);
  }
});

test("eval() refuses what Rill can't follow as R does, never a wrong value", () => {
  // (R 4.5.3 gives each a value or its own error: eval()'s own frames for parent.frame() and nargs(), base's and the
  // empty environment, a frame number among R's own functions' frames, and a header eval.parent() makes itself)
  for (const [src, what] of [
    ["h <- function() eval(quote(parent.frame())); h()", "parent\\.frame\\(\\) of an eval call"],
    ["k <- function() parent.frame(2); h <- function() eval(quote(k())); h()", "parent\\.frame\\(\\) of an eval call"],
    ["h <- function(a) eval(quote(nargs())); h(1)", "nargs\\(\\) in eval"],
    ["eval(quote(1 + 1), baseenv())", "evaluating in an environment whose parents end at base or the empty environment"],
    ["eval(quote(a), list(a = 1), emptyenv())", "evaluating in an environment whose parents end at base or the empty environment"],
    ["eval(quote(x), list(x = 1), NULL)", "enclos = NULL in eval"],
    ["x <- 1; eval(quote(x), 1)", "this frame number as envir in eval"],
    ['eval(quote(x), factor("a"))', "this kind of value as envir in eval"],
    ["with(list(a = 1), eval(quote(a + 1)))", "eval\\(\\) inside with\\(\\) without envir"],
    ["lapply(list(quote(x <- 5)), eval)", "sapply\\(, eval\\) of an expression that uses the environment it runs in"],
    ['set <- function(n, v) assign(n, v, envir = parent.frame()); f <- function() { aa <- 0; lapply(expression(set("aa", 1)), eval); aa }; aa <- 7; f()',
     "assign\\(\\) of an expression sapply\\(, eval\\) evaluates"],
    ["h <- function() evalq(aa <- 5, parent.frame()); aa <- 7; sapply(expression(h()), eval)", "an expression sapply\\(, eval\\) evaluates that uses the environment it runs in"],
    ["h <- function(a) eval.parent(substitute(a <- a + 1)); aa <- 7; sapply(expression(h(aa)), eval)", "an expression sapply\\(, eval\\) evaluates that uses the environment it runs in"],
    ["h <- function() ls(parent.frame()); sapply(expression(h()), eval)", "ls\\(\\) of an expression sapply\\(, eval\\) evaluates"],
    ["f <- function(x) x; c <- 3; sapply(expression(f(c)), eval)", "a variable named c, as one of base's, in an expression sapply\\(, eval\\) evaluates"],
    ["i <- 10; sapply(expression(i + 1), eval)", "an expression sapply\\(, eval\\) evaluates that uses the environment it runs in"],
    ["sapply(expression(1), eval.parent)", "sapply\\(, eval\\.parent\\)"],
    ["g <- function() evalq(break, parent.frame()); local({ f <- function() for (i in 1:3) g(); f() })",
     "break or next, evaluated elsewhere, for a loop of a function made in local\\(\\) or new\\.env\\(\\)"],
    ["eval.parent(quote(1), 0)", "eval\\.parent\\(n =\\) other than a whole number from 1"],
  ] as const) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, new RegExp(`^Error: Sagebrush's R doesn't support ${what} yet\\n$`), src);
  }
});

test("eval()'d code stays within the session's limits: Stop, the memory allowance and the depth", () => {
  const got = py(`
import json
from _rill import mem, base
from _rill.eval import Session, RError
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
r = {}
def state():
    return [len(s.scopes), len(s.stacks), mem.open_bytes(), s.depth, s.frame is None]
# (Stop reaches a loop inside eval(), its on.exit() left unrun as a function's is, and nothing stays behind)
saved, calls = base.BUILTINS["sum"], [0]
def stop(*a, **k):
    calls[0] += 1
    if calls[0] == 5:
        raise KeyboardInterrupt
    return saved(*a, **k)
base.BUILTINS["sum"] = stop
for src in ("eval(quote(while (TRUE) sum(1)))", "eval(quote({ on.exit(z <- 1); repeat sum(a) }), list(a = 1))",
            "evalq(repeat sum(1), new.env())", "(function() eval.parent(quote(repeat sum(1))))()"):
    calls[0] = 0
    try:
        s.evaluate(parse(src)[0])
        r[src] = "no stop"
    except KeyboardInterrupt:
        r[src] = state()
base.BUILTINS["sum"] = saved
for src in ("eval(quote(f()))", "eval(x)", "substitute(a, eval(y))"):
    for e in parse("f <- function() eval(quote(f())); x <- quote(evalq(eval(x), list(a = 1))); y <- quote(substitute(a, eval(y)))"):
        s.evaluate(e)
    try:
        s.evaluate(parse(src)[0])
        r[src] = "no error"
    except RError as e:
        r[src] = [e.message] + state()
s.evaluate(parse("d <- list(" + ", ".join("v%d = %d" % (i, i) for i in range(1, 1001)) + ")")[0])
mem.SMALL_BYTES = 0
real = mem._allowance
for want in (135999, 136000):
    mem._allowance = lambda: (want - mem.open_bytes(), None)
    try:
        r[str(want)] = s.evaluate(parse("eval(quote(v1000), d)")[0]).data[0]
    except _memguard.SagebrushMemoryError as e:
        r[str(want)] = [e.need_bytes, e.limit_bytes] + state()
mem._allowance = real
print(json.dumps(r))
`);
  const clean = [0, 0, 0, 0, true];
  const deep = ["evaluation nested too deeply: infinite recursion / options(expressions=)?", ...clean];
  assert.deepEqual(got, {
    "eval(quote(while (TRUE) sum(1)))": clean, "eval(quote({ on.exit(z <- 1); repeat sum(a) }), list(a = 1))": clean,
    "evalq(repeat sum(1), new.env())": clean, "(function() eval.parent(quote(repeat sum(1))))()": clean,
    "eval(quote(f()))": deep, "eval(x)": deep, "substitute(a, eval(y))": deep,
    "135999": [136000, 135999, ...clean], "136000": 1000,
  });
});

test("all.equal() refuses a NaN or NA tolerance or scale", () => {
  for (const [opt, what] of [["tolerance = NaN", "tolerance"], ["tolerance = NA", "tolerance"], ["tol = NA_real_", "tolerance"],
                             ["scale = NaN", "scale"], ["scale = NA", "scale"]]) {
    const r = rill(`all.equal(1, 2, ${opt})`, ROOT);
    assert.equal(r.status, 1, opt);
    assert.equal(r.stdout, "", opt);
    assert.match(r.stderr, new RegExp(`doesn't support all\\.equal\\(\\) with this ${what} yet`), opt);
  }
});

// (#6716) LAPACK's LU scales the column below a pivot by its reciprocal: 3 * (1 / 5) = 0.6000000000000001 cancels
// exactly, so R refuses this system as exactly singular at U[2,2] whatever tol, at every size; the engine's LU,
// dividing, meets another zero or none.  Where only the engine's LU meets a zero, R's own estimate, and with tol = 0
// (which R solves) a refusal.  R 4.5.3 for the issue's rows, R 4.3.3 on reference LAPACK 3.12 for the others.
test("solve() of a system LAPACK's LU finds exactly singular gives R's U[k,k], at every size and tol", () => {
  const src = `for (n in c(2, 64, 65, 256)) { u <- as.vector(diag(n)); u[c(1, 2, n+1, n+2)] <- c(5, 3, 1, 0.6000000000000001)
  for (t in c(0, 1e-300)) print(tryCatch(solve(matrix(u, n), rep(1, n), tol = t), error = function(e) conditionMessage(e))) }
print(tryCatch(solve(matrix(u, 256)), error = function(e) conditionMessage(e)))
print(tryCatch(solve(matrix(c(5, 7, 3, 4.2), 2)), error = function(e) conditionMessage(e)))
print(tryCatch(solve(matrix(c(5, 7, 3, 4.2), 2), c(1, 1)), error = function(e) conditionMessage(e)))
u <- as.vector(diag(65)); u[c(1, 2, 66, 67)] <- c(5, 3, 1, 0.6000000000000001); A <- matrix(u, 65)
f <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
print(f(solve(A, rep(0, 65), tol = 0))); print(f(solve(A, u[1:65], tol = 0)))
print(f(solve(A * 2^40, c(2e300, 1.20000001e300, rep(0, 63)), tol = 0)))
print(f(solve(A, cbind(rep(0, 65), u[1:65]), tol = 0)))
u <- rep(1e-312, 512^2); u[seq(1, 512^2, by = 513)] <- 2e-308; print(as.vector(solve(matrix(u, 512), tol = 0))[1:2])
u <- as.vector(diag(300)); k <- 200 * 300 + 201; u[c(k, k + 1, k + 300, k + 301)] <- c(5, 3, 1, 0.6000000000000001)
print(f(solve(matrix(u, 300), rep(0, 300), tol = 0)))`;
  const r = rill(src, ROOT);
  assert.equal(r.stderr, "");
  // (#11119's review: past 64 the zero pivot whatever b, a zero b or one a solves exactly, and where |a| |x| or
  // |b| overflows; a well-conditioned a whose 1-norm is subnormal solves, as R 4.5.3)
  assert.equal(r.stdout, '[1] "Lapack routine dgesv: system is exactly singular: U[2,2] = 0"\n'.repeat(9) +
    '[1] "system is computationally singular: reciprocal condition number = 2.31296e-17"\n'.repeat(2) +
    '[1] "Lapack routine dgesv: system is exactly singular: U[2,2] = 0"\n'.repeat(4) +
    "[1]  5.000006e+307 -2.437838e+303\n" +
    // (round 2: from LU_ND_MIN rows engine/nd's blocked LU screens first; a zero pivot deep inside still found)
    '[1] "Lapack routine dgesv: system is exactly singular: U[202,202] = 0"\n');
  const z = rill("solve(matrix(c(5, 7, 3, 4.2), 2), tol = 0)", ROOT);
  assert.equal(z.status, 1);
  assert.equal(z.stdout, "");
  assert.match(z.stderr, /doesn't support solve\(\) of a nearly singular matrix whose zero pivot LAPACK's LU doesn't meet/);
});

// (the automatic Codex review of #3580) R cuts an array of three and more extents past max.print by rows and
// slices; Rill refuses it rather than print every value
test("an array of three and more extents past max.print is refused, not printed whole", () => {
  for (const src of ["options(max.print = 3); print(array(1:8, c(2, 2, 2)))",
                     "options(max.print = 3); array(1:4, c(2, 1, 2))",
                     "options(max.print = 5); array(1:12, c(2, 3, 2))"]) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, /doesn't support printing an array longer than max\.print yet/, src);
  }
});

// (the Codex review of #8657) an array with a zero extent past its second reserves its printout for the width it
// wraps at: the row labels once per block of headings, not once per column; and one too large to print is refused
// before any heading or label is counted one by one
test("an array with a zero extent past its second reserves only the printout it makes", () => {
  const r = rill("options(width = 10000L); array(integer(), c(100000L, 1000L, 0L))", ROOT);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split("\n");
  assert.equal(lines.length, 100004);
  assert.equal(lines[0], "<100000 x 1000 x 0 array of integer>");
  assert.ok(lines[1].startsWith("          [,1] [,2] ") && lines[1].endsWith(" [,1000]"), lines[1].slice(-40));
  assert.equal(lines[100001], "[100000,]");
  const big = rill("array(integer(), c(0L, 2000000000L, 0L))", ROOT);
  assert.equal(big.status, 1);
  assert.equal(big.stdout, "");
  assert.match(big.stderr, /^Error: cannot allocate vector of size [\d.]+ Gb\n/);
  assert.doesNotMatch(big.stderr, /Traceback/);
});

// (the Codex review of #10799 at d3d5d1fb) names<- gave a data frame an NA column name or no names, which printing,
// summary(), [[, $'s partial match and [ read as strings: host errors or a wrong "None.1" name; refused
test("names<- giving a data frame an NA column name or no names is refused, not a host error", () => {
  const df = "d <- data.frame(a = 1, b = 2); ";
  for (const [src, what] of [[df + 'names(d) <- "x"; d', "giving a data frame an NA column name"],
                             [df + 'names(d) <- c("x", NA); summary(d)', "giving a data frame an NA column name"],
                             [df + "names(d) <- character(0); d", "giving a data frame an NA column name"],
                             [df + 'names(d) <- "hello"; d$he', "giving a data frame an NA column name"],
                             [df + 'names(d)[2] <- NA; names(d[c(2, 2)])', "giving a data frame an NA column name"],
                             [df + 'names(d) <- "x"; ncol(d[NA_character_])', "giving a data frame an NA column name"],
                             [df + "names(d) <- NULL; d[[2]]", "removing a data frame's names"]]) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.equal(r.stderr, `Error: Sagebrush's R doesn't support names<- ${what} yet\n`, src);
  }
});

// (the Codex review of #10799 at f2e5b01c) names<- of a grouped data frame left its grouping variables under the
// old names: renaming the grouping column was a host KeyError, and swapping two columns' names silently grouped by
// the wrong one. The grouping variables are renamed with their columns (R 4.5.3, dplyr 1.2.1: "x" and 2 1, "b" and
// 2 1); a name that would make the grouping ambiguous is refused
test("names<- of a grouped data frame renames its grouping variables with their columns", () => {
  const d = "library(dplyr); d <- group_by(data.frame(a = c(1, 1, 2), b = 1:3), a); ";
  for (const [names, want] of [['c("x", "y")', "x 2 1 \n"], ['c("b", "a")', "b 2 1 \n"]]) {
    const src = d + `names(d) <- ${names}; cat(group_vars(d), summarise(d, n = n())$n, "\\n")`;
    const r = rill(src, ROOT);
    assert.equal(r.status, 0, src + r.stderr);
    assert.equal(r.stdout, want, src);
  }
  for (const names of ['c("x", "x")', 'c("", "y")', 'c(".rows", "y")']) {
    const r = rill(d + `names(d) <- ${names}; d`, ROOT);
    assert.equal(r.status, 1, names);
    assert.equal(r.stdout, "", names);
    assert.match(r.stderr, /doesn't support names<- giving a grouping column an empty, \.rows or repeated name yet\n$/, names);
  }
});

// (the automatic Codex review of #3580 at 211f8b52) a complex Date, from arithmetic with a complex value, was a host
// error when formatted; refused
test("formatting a complex Date is refused", () => {
  for (const src of ["as.Date(0) + 1i", "x <- 1; names(x) <- as.Date(0) + 1i; names(x)",
                     "d <- as.Date(0) + array(1:2, 2L); as.character(d + c(1i, 2i))"]) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, /doesn't support formatting a complex Date yet/, src);
  }
});

// (the automatic Codex review of #3580 at 0e75aac8, and the second review at fb33895a) a classed value and a complex array give a
// complex Date, which the Date functions don't take: a host error before; refused
test("an operator on a classed value and a complex array is refused", () => {
  for (const src of ["d <- as.Date(0) + array(c(1i, 2i), 2); as.character(d)",
                     'd <- as.Date(0) + table(c("a", "b", "b")); x <- d + array(c(1i, 2i), 2); as.character(x)']) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, /doesn't support \+\(\) of a classed value and an array yet/, src);
  }
});

// (the automatic Codex review of #3580 at c73b4d8b) a function or a formula among a Date's max() values was a host
// error; refused as on track/r
test("max() or min() of a Date and a function or formula is refused, not a host error", () => {
  for (const src of ["max(as.Date(integer(0)), mean)", "max(as.Date(integer(0)), ~x)", "min(as.Date(0), mean)"]) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, /doesn't support (max|min)\(\) of this kind of value yet/, src);
  }
});

// (#6696) x[i] <- value kept only x's names: a Date, a difftime, a factor and a matrix lost their class, units,
// levels and dim.  R's methods: a Date takes the value as as.Date() reads it, a factor by its levels (NA, with a
// warning, for one it lacks), a difftime in its units; anything else keeps x's attributes, its dim lost only when
// x grows.  The outputs are R's, from black-box runs (R 4.3.3; the issue's R 4.5.3 rows agree).
test("x[i] <- value keeps x's class, levels, units and dim, as R's [<- methods do", () => {
  const cases: [string, string, string, number][] = [
    ["x <- as.Date(1:3); x[2] <- NA; x; class(x); typeof(x)",
     "[1] \"1970-01-02\" NA           \"1970-01-04\"\n[1] \"Date\"\n[1] \"double\"\n", "", 0],
    ["z <- as.Date(c(1, 2, 3)); z[c(1, 3)] <- NA; z; y <- as.Date(1:3); y[c(1, 3)] <- as.Date(NA); class(y)",
     "[1] NA           \"1970-01-03\" NA          \n[1] \"Date\"\n", "", 0],
    ["x <- as.Date((1:400 * 53) %% 1000); x[c(4, 99)] <- NA; sort(x)[1:3]",
     "[1] \"1970-01-04\" \"1970-01-07\" \"1970-01-08\"\n", "", 0],
    ["x <- as.Date(1:3); x[5] <- as.Date(10); x; x[2] <- \"2020-01-01\"; x; x[1] <- 2.5; typeof(x); x[1] <- numeric(0); x",
     "[1] \"1970-01-02\" \"1970-01-03\" \"1970-01-04\" NA           \"1970-01-11\"\n[1] \"1970-01-02\" \"2020-01-01\" \"1970-01-04\" NA           \"1970-01-11\"\n[1] \"double\"\n[1] \"1970-01-03\" \"2020-01-01\" \"1970-01-04\" NA           \"1970-01-11\"\n", "", 0],
    ["m <- matrix(1:4, 2); m[1] <- 9L; m; m[m > 3] <- 0L; m; m[2] <- \"z\"; m; m[5] <- \"e\"; m; dim(m)",
     "     [,1] [,2]\n[1,]    9    3\n[2,]    2    4\n     [,1] [,2]\n[1,]    0    3\n[2,]    2    0\n     [,1] [,2]\n[1,] \"0\"  \"3\" \n[2,] \"z\"  \"0\" \n[1] \"0\" \"z\" \"3\" \"0\" \"e\"\nNULL\n", "", 0],
    ["f <- factor(c(\"a\", \"b\", \"a\")); f[2] <- \"a\"; f; f[[3]] <- \"b\"; f; f[5] <- \"b\"; f; f[1] <- factor(\"b\"); f; f[2] <- NA; f",
     "[1] a a a\nLevels: a b\n[1] a a b\nLevels: a b\n[1] a    a    b    <NA> b   \nLevels: a b\n[1] b    a    b    <NA> b   \nLevels: a b\n[1] b    <NA> b    <NA> b   \nLevels: a b\n", "", 0],
    ["f <- factor(c(\"a\", \"b\")); g <- f; g[1] <- \"b\"; f; g; o <- factor(c(\"lo\", \"hi\"), levels = c(\"lo\", \"hi\"), ordered = TRUE); o[1] <- \"hi\"; o",
     "[1] a b\nLevels: a b\n[1] b b\nLevels: a b\n[1] hi hi\nLevels: lo < hi\n", "", 0],
    ["f <- factor(c(\"a\", \"b\", \"a\")); f[c(1, 3)] <- c(\"z\", \"b\"); f",
     "[1] <NA> b    b   \nLevels: a b\n", "Warning message:\nIn `[<-.factor`(`*tmp*`, c(1, 3), value = c(\"z\", \"b\")) :\n  invalid factor level, NA generated\n", 0],
    ["f <- factor(c(\"a\", \"b\", \"a\")); f[1:2] <- c(\"z\", \"b\", \"a\")",
     "", "Warning messages:\n1: In `[<-.factor`(`*tmp*`, 1:2, value = c(\"z\", \"b\", \"a\")) :\n  invalid factor level, NA generated\n2: number of items to replace is not a multiple of replacement length \n", 0],
    ["d <- as.Date(c(1, 2)) - as.Date(0); d[1] <- 5; d; d[2] <- difftime(as.Date(14), as.Date(0), units = \"weeks\"); d; w <- difftime(as.Date(10), as.Date(0), units = \"weeks\"); w[2] <- 3; w",
     "Time differences in days\n[1] 5 2\nTime differences in days\n[1]  5 14\nTime differences in weeks\n[1] 1.428571 3.000000\n", "", 0],
    ["d <- as.Date(0) + table(c(\"u\", \"v\")); d[\"v\"] <- as.Date(9); d; d[3] <- as.Date(1); d",
     "           u            v \n\"1970-01-02\" \"1970-01-10\" \n           u            v              \n\"1970-01-02\" \"1970-01-10\" \"1970-01-02\" \n", "", 0],
    ["x <- as.Date(1:3); x[c(NA, 1)] <- c(1, 2)",
     "", "Error: NAs are not allowed in subscripted assignments\n", 1],
    ["f <- factor(c(\"a\", \"b\", \"a\")); f[c(NA, 1)] <- c(\"a\", \"b\")",
     "", "Error: NAs are not allowed in subscripted assignments\n", 1],
  ];
  for (const [src, stdout, stderr, status] of cases) {
    assert.deepEqual(rill(src, ROOT), { stdout, stderr, status }, src);
  }
});

// (#11159's review) the Codex review of the [<- methods: `[<-` by name on a one-way array drops its dim (`[[<-` keeps
// it); a Date's empty value returns it before the subscripts are forced (and `[<-`(d, 2, numeric(0)) is R's missing
// value); a factor's empty value keeps its codes; empty values, `[[<-` of a factor with two values and an unknown
// integer level are under the method's call and frames; a long "Calls:" line is elided as R's.  The outputs are R's,
// from black-box runs (R 4.3.3; the review's R 4.5.3 rows agree).
test("x[i] <- value: one-way arrays by name, empty values and method diagnostics, as R's [<- methods", () => {
  const cases: [string, string, string, number][] = [
    ["d <- as.Date(0) + table(c(\"u\", \"v\")); d[\"v\"] <- 9L; is.array(d); names(d); x <- d - as.Date(0); x[[\"v\"]] <- 9; is.array(x)",
     "[1] FALSE\n[1] \"u\" \"v\"\n[1] FALSE\n", "", 0],
    ["y <- (as.Date(0) + table(c(\"u\", \"v\"))) - as.Date(0); y[\"v\"] <- 9; is.array(y); y[rep(FALSE, 3)] <- numeric(0); names(y)",
     "[1] FALSE\n[1] \"u\" \"v\" \"\" \n", "", 0],
    ["d <- as.Date(1:3); `[<-`(d, 2, numeric(0))",
     "", "Error in `[<-.Date`(d, 2, numeric(0)) : \n  argument \"value\" is missing, with no default\nCalls: [<- -> [<-.Date\n", 1],
    ["d <- as.Date(1:3); n <- 0; d[{n <- n + 1; 2}] <- numeric(0); n; d[stop(\"forced\")] <- numeric(0); d[2] <- list(); d",
     "[1] 0\n[1] \"1970-01-02\" \"1970-01-03\" \"1970-01-04\"\n", "", 0],
    ["f <- factor(c(\"a\", \"b\")); f[1:2] <- c(1L, 3L); as.integer(f); f[2:1] <- 2:1; f[1:2] <- c(5L, NA)",
     "[1] NA NA\n", "Warning message:\nIn `[<-.factor`(`*tmp*`, 1:2, value = c(1L, 3L)) :\n  invalid factor level, NA generated\nWarning message:\nIn `[<-.factor`(`*tmp*`, 2:1, value = 2:1) :\n  invalid factor level, NA generated\nWarning message:\nIn `[<-.factor`(`*tmp*`, 1:2, value = c(5L, NA)) :\n  invalid factor level, NA generated\n", 0],
    ["f <- factor(c(\"a\", \"b\")); f[rep(FALSE, 3)] <- character(0); typeof(f); f; f[] <- \"q\"",
     "[1] \"integer\"\n[1] a    b    <NA>\nLevels: a b\n", "Warning message:\nIn `[<-.factor`(`*tmp*`, , value = \"q\") :\n  invalid factor level, NA generated\n", 0],
    ["f <- factor(c(\"a\", \"b\")); f[1] <- character(0)",
     "", "Error: replacement has length zero\n", 1],
    ["d <- as.Date(1:3) - as.Date(0); d[1] <- numeric(0)",
     "", "Error: replacement has length zero\n", 1],
    ["f <- factor(c(\"a\", \"b\")); f[[1]] <- c(\"a\", \"z\")",
     "", "Error: more elements supplied than there are to replace\nIn addition: Warning message:\nIn `[[<-.factor`(`*tmp*`, 1, value = c(\"a\", \"z\")) :\n  invalid factor level, NA generated\n", 1],
    ["f <- factor(c(\"a\", \"b\")); f[[1]] <- character(0)",
     "", "Error: replacement has length zero\n", 1],
    ["a <- function() b(); b <- function() g(); g <- function() h(); h <- function() j(); j <- function() { d <- as.Date(1:3); d[c(NA, 1)] <- 1:2 }; a()",
     "", "Error: NAs are not allowed in subscripted assignments\n", 1],
  ];
  for (const [src, stdout, stderr, status] of cases) {
    assert.deepEqual(rill(src, ROOT), { stdout, stderr, status }, src);
  }
});

// (#11159's second review) a Date's empty value: `value` named anywhere among `[<-`'s arguments is the method's value
// (R 4.5.3 returns d); a subscript named x or value, which R's method takes as its own formal (d[x = as.Date(9)] <-
// list() is as.Date(9), d[value = 2] <- list() an error), is refused, never d as it was
test("a Date's empty replacement matches value and x by name as R's method, or refuses", () => {
  assert.deepEqual(rill("d <- as.Date(1:3); `[<-`(d, value = numeric(0), numeric(0))", ROOT),
    { stdout: "[1] \"1970-01-02\" \"1970-01-03\" \"1970-01-04\"\n", stderr: "", status: 0 });
  for (const src of ["d <- as.Date(1:3); d[x = as.Date(9)] <- list(); d", "d <- as.Date(1:3); d[value = 2] <- list(); d",
                     "d <- as.Date(1:3); `[<-`(d, x = as.Date(9), value = numeric(0))"]) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, /doesn't support \[<- of a Date with an argument named x or value yet/, src);
  }
});

// (the automatic Codex review of #3580 at 165286b7) array() and is.array() are found from R's namespace by
// aggregate()'s default and formula methods, not a global binding of the same name
test("aggregate() with FUN = \"array\" shadowed globally calls R's own array(), not the global function", () => {
  // (R 4.5.3: a list column of the groups' values, where the global sum would give 3 and 3)
  for (const call of ['aggregate(1:3, list(g = c(1, 1, 2)), FUN = "array")',
                      'aggregate(x ~ g, data.frame(x = 1:3, g = c(1, 1, 2)), FUN = "array")']) {
    const src = "`array` <- sum; " + call;
    const r = rill(src, ROOT);
    assert.equal(r.stderr, "", src);
    assert.equal(r.stdout, "  g    x\n1 1 1, 2\n2 2    3\n", src);
  }
});

// (#4219) a name R has in its own packages but Sagebrush has no builtin for (eigen, pbirthday) is refused by
// aggregate()'s default and formula methods, never the global function of that name: with eigen <- sum, R 4.5.3 finds
// its own eigen() and errors (a non-square matrix), where the global sum would print the groups' totals 7 and 17
test("aggregate() with FUN = a name of R's own packages shadowed globally is refused, not the global function's value", () => {
  // (and builtins that aren't among the recorded ones: R would find its own)
  for (const name of ["eigen", "pbirthday", "kronecker", "embed", "max.col", "rapply", "arrayInd"]) {
    for (const call of ['aggregate(7:9, list(g = c(1, 2, 2)), FUN = "NAME")',
                        'aggregate(x ~ g, data.frame(x = 7:9, g = c(1, 2, 2)), FUN = "NAME")']) {
      const src = name + " <- sum; " + call.replace("NAME", name);
      const r = rill(src, ROOT);
      assert.equal(r.status, 1, src);
      assert.equal(r.stdout, "", src);
      assert.match(r.stderr, /^Error: Sagebrush's R doesn't support aggregate\(.*\n$/, src);
    }
  }
  // (one that takes a group's values gives them to R's own: R 4.5.3)
  const own = rill('intToUtf8 <- sum; aggregate(7:9, list(g = c(1, 2, 2)), FUN = "intToUtf8")', ROOT);
  assert.equal(own.stderr, "");
  assert.equal(own.stdout, "  g    x\n1 1   \\a\n2 2 \\b\\t\n");
});

// (an operator given as FUN by name finds R's own through the default and formula methods, which R calls with the
// group's values alone; one that needs another operand is refused, never a host error or a value, R 4.5.3 errors)
test("aggregate() refuses an operator FUN that needs another operand", () => {
  for (const op of ["!=", "$<-", "%*%", "%in%", "&", "<", "<=", "==", ">", ">=", "names<-", "|"]) {
    // (by name with the operator bound to another function; as a symbol bound to a value that isn't one)
    for (const [mask, call] of [["sum", 'aggregate(1:2, list(g = 1:2), FUN = "OP")'],
                                ["sum", 'aggregate(y ~ g, data.frame(y = 1:2, g = 1:2), FUN = "OP")'],
                                ["3", "aggregate(1:2, list(g = 1:2), FUN = `OP`)"],
                                ["3", "aggregate(data.frame(y = 1:2), list(g = 1:2), FUN = `OP`)"]]) {
      const src = "`" + op + "` <- " + mask + "; tryCatch(" + call.replace("OP", op) + ", error = function(e) 0)";
      const r = rill(src, ROOT);
      assert.equal(r.status, 1, src);
      assert.equal(r.stdout, "", src);
      assert.equal(r.stderr, `Error: Sagebrush's R doesn't support aggregate(FUN = ${op}) yet\n`, src);
    }
  }
});

test("§9: through the CLI too, each variant prints nothing to stdout and makes no file", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-variants-"));
  try {
    const hostRoutes = /cat\(|system|file|writeLines|sink|png|download|source|url\(|setwd|Sys\.setenv/;
    for (const src of VARIANTS.filter((v) => (v.includes("x <- 2") || v.includes('cat("out")')) && hostRoutes.test(v))) {
      const r = rill("x <- 1; " + src + "; x", dir);
      assert.equal(r.status, 1, `${src}: refused (${JSON.stringify(r)})`);
      assert.equal(r.stdout, "", `${src}: nothing printed`);
      assert.deepEqual(readdirSync(dir), [], `${src}: no file made`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§8.5: a vector past the allowance is refused with R's message and Sagebrush's sentence", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-mem-"));
  try {
    const big = rill("x <- 1:1e10", dir);
    assert.equal(big.status, 1);
    assert.match(big.stderr, /^Error: cannot allocate vector of size 74\.5 Gb\n(Not enough memory for this computation\.|This computation is larger than Sagebrush allows\.)\nA vector of 10000000000 numbers needs about /);
    // (rows far past a data frame's last: R 4.5.3's message for d[2e9, "a"] <- 1L, recorded under ulimit -v 8000000)
    for (const at of ['2e9, "a"', "2e9, "]) {
      const far = rill(`d <- data.frame(a = 1:2); d[${at}] <- 1L`, dir);
      assert.equal(far.status, 1);
      assert.match(far.stderr, /^Error: cannot allocate vector of size 7\.5 Gb\n/);
      assert.doesNotMatch(far.stderr, /Traceback/);
    }
    const billion = rill("d <- data.frame(a = 1:2); d[1e9, 1] <- 0", dir);
    assert.equal(billion.status, 1);
    assert.match(billion.stderr, /^Error: cannot allocate vector of size 3\.7 Gb\n/);
    // (new columns count too: a million rows of a thousand of them, refused before any is made)
    for (const at of ['paste0("n", 1:1000)', ', paste0("n", 1:1000)', ", 2:1001"]) {
      const wide = rill(`d <- data.frame(a = 1:1000000); d[${at}] <- 0`, dir);
      assert.equal(wide.status, 1);
      assert.match(wide.stderr, /^Error: cannot allocate vector of size 7\.5 Gb\n/);
      assert.doesNotMatch(wide.stderr, /Traceback/);
    }
    // (a mask of the cells names no new column: 100,000 rows of 3 columns are ordinary)
    const mask = rill("d <- data.frame(x = c(NA, 1:99999), y = 2.5, z = 'a'); d[is.na(d)] <- 0; d[d == 2.5] <- 1; sum(is.na(d)); sum(d$y); dim(d)", dir);
    assert.equal(mask.stderr, "");
    assert.equal(mask.stdout, "[1] 0\n[1] 1e+05\n[1] 100000      3\n");
    // (rows past the engine's largest slice assignment)
    const bound = rill('x <- data.frame(x = 1:150000, row.names = paste0("r", 1:150000)); dim(rbind(x, x))', dir);
    assert.equal(bound.status, 0);
    assert.equal(bound.stdout, "[1] 300000      1\n");
    // (a size past any host's limits is computed in Python integers, never an overflow or a host error)
    const huge = rill("1:4e15", dir);
    assert.equal(huge.status, 1);
    assert.match(huge.stderr, /^Error: cannot allocate vector of size \d+\.\d Gb\n/);
    assert.doesNotMatch(huge.stderr, /Traceback|OverflowError/);
    // (2^52 elements or more is R's own error, R 4.5.3)
    const long = rill("1:1e300", dir);
    assert.equal(long.status, 1);
    assert.equal(long.stderr, "Error in 1:1e+300 : result would be too long a vector\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§8.5: the boundary, one past it, the unmeasured cap, and Stop giving back its reservation", () => {
  const got = py(`
import json
from _rill import mem
import _memguard
G = 64 << 20
mem._allowance = lambda: (G, None)
r = {}
with mem.Reservation(G, G, "A test"):
    r["at"] = mem.open_bytes()
try:
    with mem.Reservation(G + 1, 1, "A test"):
        r["past"] = "admitted"
except _memguard.SagebrushMemoryError as e:
    r["past"] = [e.need_bytes, e.limit_bytes]
r["after"] = mem.open_bytes()
mem._allowance = lambda: (None, "no memory figure")
with mem.Reservation(mem.UNMEASURED_OPERATION_BYTES, 0, "A test"):
    pass
try:
    with mem.Reservation(mem.UNMEASURED_OPERATION_BYTES + 1, 0, "A test"):
        pass
except _memguard.SagebrushMemoryError as e:
    r["unmeasured"] = [e.fixed, e.unmeasured]
try:
    with mem.Reservation(G, G, "A test"):
        raise KeyboardInterrupt
except KeyboardInterrupt:
    r["stop"] = mem.open_bytes()
print(json.dumps(r))
`);
  assert.deepEqual(got, { at: 64 << 20, past: [(64 << 20) + 1, 64 << 20], after: 0, unmeasured: [true, "no memory figure"], stop: 0 });
});

// A reservation under SMALL_BYTES skips admission only while nothing else is open: a staged operation's later,
// small part is admitted against what its earlier parts still hold (default threshold, as Sagebrush runs).
test("§8.5: a small reservation is admitted against the open ones (default SMALL_BYTES)", () => {
  const got = py(`
import json
import _memguard
from _rill import mem
r = {"small": mem.SMALL_BYTES}
def unmeasured():
    return None, "test fallback"
def never():
    raise AssertionError("no memory figure is read for a small reservation with nothing open")
mem._allowance = never
with mem.Reservation(16, 0, "alone"):
    r["alone"] = mem.open_bytes()
mem._allowance = unmeasured
cap = mem.UNMEASURED_OPERATION_BYTES
with mem.Reservation(cap - 800000, 0, "outer"):
    with mem.Reservation(800000, 0, "inner"):
        r["at"] = mem.open_bytes()
    try:
        with mem.Reservation(800001, 0, "inner"):
            r["past"] = "admitted"
    except _memguard.SagebrushMemoryError:
        r["past"] = "refused"
r["open"] = mem.open_bytes()
print(json.dumps(r))
  `);
  assert.deepEqual(got, { small: 1 << 20, alone: 16, at: 256 * 1024 * 1024, past: "refused", open: 0 });
});

// A loop that holds more than SMALL_BYTES makes a small reservation for each element: one reading of the host's memory
// serves many of them, 1 MiB together at most, and only a reading just taken refuses.
test("§8.5: small reservations share a reading of the host's memory, and a refusal rests on a new one", () => {
  const got = py(`
import json
import _capacity, _memguard
from _rill import mem
readings, free, now = [0], [1 << 40], [1000.0]
_capacity.capacity = lambda: readings.__setitem__(0, readings[0] + 1)
_capacity.effective_guard_bytes = lambda rec: free[0]
class Clock:
    monotonic = staticmethod(lambda: now[0])
mem.time = Clock
r, S = {}, mem.SMALL_BYTES
def read(n, size=1024):
    before = readings[0]
    for _ in range(n):
        with mem.Reservation(size, 0, "small"):
            pass
    return readings[0] - before
def refused(need):
    # [refused, readings taken]
    before = readings[0]
    try:
        with mem.Reservation(need, 0, "one"):
            return [False, readings[0] - before]
    except _memguard.SagebrushMemoryError:
        return [True, readings[0] - before]
with mem.Reservation(2 * S, 0, "held"):
    r["ten"] = read(10)
    r["4 MiB of them"] = read(4096)
    now[0] += 1
    r["after a while"] = read(1)
    # (what is large is always measured anew, and so is the next one after it)
    free[0] = 5 * S
    r["large"] = [refused(3 * S + 1), refused(3 * S), refused(1)]
    # (1 MiB on one reading, to the byte: 1024 of 1 KiB, and the next takes a new one)
    now[0] += 1
    r["to the byte"] = [read(1024), read(1)]
    now[0] += 1
    read(1024)
    free[0] = 0
    r["1 MiB after 1 MiB"] = refused(S)
    # (memory goes, unseen by the reading: what was given back since still counts against it)
    free[0], now[0] = 2 * S + 64 * 1024, now[0] + 1
    read(1)
    free[0] = 0
    r["on the old reading"] = next(i for i in range(1000) if refused(1024)[0])
    # (it stays free: nothing is refused for what was given back)
    free[0], now[0] = 2 * S + 64 * 1024, now[0] + 1
    r["it stays free"] = read(1000)
    # (no figure: read as rarely, and the cap for one operation still holds)
    free[0], now[0] = None, now[0] + 1
    r["no figure"] = [read(1000), refused(mem.UNMEASURED_OPERATION_BYTES)[0]]
# (a part within an open one is taken off once: what is needed in all is enough, a byte less isn't)
def nested(n):
    now[0] += 1
    free[0] = n
    with mem.Reservation(1040000, 0, "outer"):
        return [refused(104000)[0] for _ in range(3)]
r["nested"] = [nested(1144000), nested(1143999)]
# (alone, a small one isn't measured)
r["alone"] = refused(S)
r["open"] = mem.open_bytes()
print(json.dumps(r))
`);
  // (it stays free: a new reading whenever 64 KiB have been given back, 1000 / 64)
  assert.deepEqual(got, { ten: 1, "4 MiB of them": 4, "after a while": 1, large: [[true, 1], [false, 1], [false, 1]],
    "to the byte": [1, 1], "1 MiB after 1 MiB": [true, 1], "on the old reading": 63, "it stays free": 16,
    "no figure": [1, true], nested: [[false, false, false], [true, true, true]], alone: [false, 0], open: 0 });
});

// print(max =) of a matrix, with or without element names, that max doesn't shorten prints as without it
// (R 4.5.3: the matrix, then attr(,"names") and the names); one max shortens is still refused.
test("print(max =) of a named matrix it doesn't shorten prints the matrix and its names", () => {
  const base = 'm <- matrix(1:4, 2); names(m) <- letters[1:4]; ';
  const plain = rill(base + "print(m)", ROOT);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stdout, /attr\(,"names"\)\n\[1\] "a" "b" "c" "d"\n$/);
  for (const max of ["10", "4"]) {
    const got = rill(base + "print(m, max = " + max + ")", ROOT);
    assert.deepEqual(got, plain);
  }
  const fc = rill(base + "print(formatC(m), max = 10)", ROOT);
  assert.deepEqual(fc, rill(base + "print(formatC(m))", ROOT));
  // (quote = FALSE of a non-character matrix with empty element names prints as without it, R 4.5.3)
  const empty = 'm <- matrix(integer(), 0, 0); names(m) <- character(); ';
  const emptyPlain = rill(empty + "print(m)", ROOT);
  assert.equal(emptyPlain.stdout, '<0 x 0 matrix>\nattr(,"names")\ncharacter(0)\n');
  assert.deepEqual(rill(empty + "print(m, quote = FALSE)", ROOT), emptyPlain);
  // (a matrix of no rows wraps its headings when a line would be exactly width wide, R 4.5.3)
  for (const [w, lines] of [[84, 2], [85, 2], [86, 1]] as const) {
    const got = rill("print(matrix(integer(), 0, 15), width = " + w + ")", ROOT);
    assert.equal(got.status, 0, got.stderr);
    assert.equal(got.stdout.split("\n").length - 1, lines, w + ": " + got.stdout);
  }
  const short = rill(base + "print(m, max = 3)", ROOT);
  assert.equal(short.status, 1);
  assert.equal(short.stdout, "");
  assert.match(short.stderr, /printing a matrix with element names longer than max\.print/);
});

test("matrix() and array() keep dimnames of only NULL or empty parts, so they take precedence in arithmetic (#5039)", () => {
  // (R 4.5.3: a dimnames list of one or more parts is kept even when every part is NULL or empty, and the first
  // operand's dimnames win; only an empty list() gives none, so the second operand's names show)
  const named = 'matrix(1:4, 2, dimnames = list(NULL, c("x", "y")))';
  const unnamed = "     [,1] [,2]\n[1,]    2    6\n[2,]    4    8\n";
  for (const first of [
    "matrix(1:4, 2, dimnames = list(NULL, NULL))",
    "matrix(1:4, 2, dimnames = list(NULL))",
    "matrix(1:4, 2, dimnames = list(character(0), NULL))",
    "array(1:4, c(2, 2), dimnames = list(NULL, NULL))",
    "array(1:4, c(2, 2), dimnames = list(NULL))",
    "array(1:4, c(2, 2), dimnames = list(character(0), character(0)))",
  ]) {
    assert.deepEqual(rill(first + " + " + named, ROOT), { stdout: unnamed, stderr: "", status: 0 }, first);
  }
  for (const first of ["matrix(1:4, 2)", "matrix(1:4, 2, dimnames = list())", "array(1:4, c(2, 2), dimnames = list())"]) {
    assert.deepEqual(rill(first + " + " + named, ROOT), { stdout: "     x y\n[1,] 2 6\n[2,] 4 8\n", stderr: "", status: 0 }, first);
  }
  // (the named operand first keeps its names; a comparison and three extents follow the same rule)
  assert.deepEqual(rill('matrix(1:4, 2, dimnames = list(c("r", "s"), c("x", "y"))) - matrix(1:4, 2, dimnames = list(NULL, NULL))', ROOT),
    { stdout: "  x y\nr 0 0\ns 0 0\n", stderr: "", status: 0 });
  assert.deepEqual(rill('matrix(1:4, 2, dimnames = list(NULL, NULL)) == ' + named, ROOT),
    { stdout: "     [,1] [,2]\n[1,] TRUE TRUE\n[2,] TRUE TRUE\n", stderr: "", status: 0 });
  assert.deepEqual(rill("array(1:8, c(2, 2, 2), dimnames = list(NULL)) * array(1:8, c(2, 2, 2), dimnames = list(c('a', 'b'), NULL, NULL))", ROOT),
    { stdout: ", , 1\n\n     [,1] [,2]\n[1,]    1    9\n[2,]    4   16\n\n, , 2\n\n     [,1] [,2]\n[1,]   25   49\n[2,]   36   64\n\n", stderr: "", status: 0 });
  // (the attribute itself; t() and apply() across both margins keep it, and an empty list() part is NULL, R 4.5.3)
  const nulls = "[[1]]\nNULL\n\n[[2]]\nNULL\n\n";
  const x = "x <- matrix(1:4, 2, dimnames = list(NULL)); ";
  for (const expr of [
    "matrix(1:4, 2, dimnames = list(NULL, NULL))", "array(1:4, c(2, 2), dimnames = list(NULL))", "t(x)", "t(t(x))",
    "t(matrix(integer(0), 0, 2, dimnames = list(NULL)))", "apply(x, c(1, 2), function(v) v)", "apply(x, c(2, 1), function(v) v * 1.5)",
    "apply(x, c(1, 2), function(v) v, simplify = FALSE)", "matrix(1:4, 2, dimnames = list(list()))",
    "matrix(1:4, 2, dimnames = list(list(), list()))", "array(1:4, c(2, 2), dimnames = list(list()))",
  ]) {
    assert.deepEqual(rill(x + 'attr(' + expr + ', "dimnames")', ROOT), { stdout: nulls, stderr: "", status: 0 }, expr);
  }
  for (const expr of ["matrix(1:4, 2, dimnames = list())", "t(matrix(1:4, 2))", "t(1:3)", "apply(matrix(1:4, 2), c(1, 2), function(v) v)", "crossprod(x)", "x %*% x"]) {
    assert.deepEqual(rill(x + 'attr(' + expr + ', "dimnames")', ROOT), { stdout: "NULL\n", stderr: "", status: 0 }, expr);
  }
  assert.deepEqual(rill(x + "t(x) + " + named, ROOT), { stdout: "     [,1] [,2]\n[1,]    2    5\n[2,]    5    8\n", stderr: "", status: 0 });
  assert.deepEqual(rill(x + "apply(x, c(1, 2), function(v) v) + " + named, ROOT), { stdout: unnamed, stderr: "", status: 0 });
  assert.deepEqual(rill('attr(matrix(1:4, 2, dimnames = list(list(), c("x", "y"))), "dimnames")', ROOT),
    { stdout: '[[1]]\nNULL\n\n[[2]]\n[1] "x" "y"\n\n', stderr: "", status: 0 });
});

// A two-way table's gap padding is reserved for the rows and columns max lets through, not every cell
// (default SMALL_BYTES, no memory figure): print.gap = 57 over 20000 x 2 cells, with and without max = 1000.
test("§8.5: a table print's gap padding is reserved for the cells max shows", () => {
  const got = py(`
import json
from _rill import mem
from _rill import run_cases
mem._allowance = lambda: (None, "test fallback")
enter = mem.Reservation.__enter__
out = {}
for key, extra in (("all", ""), ("max", ", max = 1000")):
    peak = [0]
    def counting(self, peak=peak):
        r = enter(self)
        peak[0] = max(peak[0], mem.open_bytes())
        return r
    mem.Reservation.__enter__ = counting
    src = 't <- table(1:20000, rep(1:2, 10000), dnn = c("r", "g")); print(t, width = 10000, print.gap = 57%s)' % extra
    r = run_cases([(key, src)])[0]
    out[key] = [r["status"], peak[0]]
out["open"] = mem.open_bytes()
print(json.dumps(out))
  `);
  assert.equal(got.all[0], 0);
  assert.equal(got.max[0], 0);
  assert.equal(got.open, 0);
  // (the padding of the 60002 - 1502 cells and labels max hides, at 2 * 56 bytes each, isn't reserved)
  assert.ok(got.all[1] - got.max[1] >= 2 * 56 * (60002 - 1502), JSON.stringify(got));
});

// Nested reservations share the operation's fallback allowance.
test("§8.5: nested fallback reservations share one cap", () => {
  const got = py(`
import json
import _memguard
from _rill import mem
mem.SMALL_BYTES = 0
mem._allowance = lambda: (None, "test fallback")
cap = mem.UNMEASURED_OPERATION_BYTES
r = {}
with mem.Reservation(cap - 16, 0, "outer"):
    with mem.Reservation(16, 0, "inner"):
        r["at"] = mem.open_bytes()
    try:
        with mem.Reservation(17, 0, "inner"):
            r["past"] = "admitted"
    except _memguard.SagebrushMemoryError:
        r["past"] = "refused"
r["open"] = mem.open_bytes()
print(json.dumps(r))
  `);
  assert.deepEqual(got, { at: 256 * 1024 * 1024, past: "refused", open: 0 });
});

// (the test review's T-b, the correctness review's and the hardening review's R2) each caller reserves its operation's whole peak (result, coerced
// operands, element strings) before allocating: the peak, exactly, from the measured costs written out here
// (integer 32, double 64, logical 8, string 136 bytes), admitted at the boundary and refused one byte short
// (cat's join, measured: what it allocates for long character arguments, a newline separator, NULL and a
// zero-length argument, never more than it reserved; on the host's CPython, whose tracemalloc counts every
// allocation, with Rill's sources as Sagebrush runs them)
test("§8.5: cat's measured peak stays within its reservation (long strings, newline sep, NULL, zero-length, wide characters)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
import _rill.base as B
from _rill.eval import Session
from _rill.parse import parse
L = 200000
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse('a <- c("%s", "%s", "%s")' % ("a" * L, "b" * L, "c" * L))[0])
s.evaluate(parse('b <- c("%s", "%s")' % ("d" * L, "e" * L))[0])
s.evaluate(parse("n <- c(1.5, 2.25, 1e-20)")[0])
s.evaluate(parse('w <- c("%s", "%s")' % ("f" * L, "g" * L))[0])
s.evaluate(parse('u2 <- "\\u0100"')[0])
s.evaluate(parse('u4 <- "\\U0001F642"')[0])
from _rill.values import RVector
s.globals["many"] = RVector("character", ["a"] * (L // 2))
s.globals["w2"] = RVector("character", ["\\u0100" * L])
s.globals["nas"] = RVector("character", [None] * (L // 2) + ["x" * L])
mem.SMALL_BYTES = 0
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
real_cat = B._cat
peak = [0]
def measured(sess, args, sep):
    tracemalloc.start()
    try:
        return real_cat(sess, args, sep)
    finally:
        peak[0] = tracemalloc.get_traced_memory()[1]
        tracemalloc.stop()
B._cat = measured
out = {}
for code in ['cat(a, b, sep = "\\n")', 'cat(a, NULL, b, character(0), sep = "--")', 'cat(NULL, a, n, b)',
             'cat(w, u2, sep = "\\n")', 'cat(w, u4, sep = "\\n")', 'cat(w, sep = u4)', 'cat(u4, w, n)',
             'cat(many, sep = u4)', 'cat(w2, u4)', 'cat(nas, sep = "")']:
    reserved[0] = peak[0] = 0
    s.evaluate(parse(code)[0])
    out[code] = [peak[0], reserved[0]]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [peak, reserved]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(peak > 400000, `${code}: the measure saw the output (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
  }
});

// (#4087's review) as.vector(<factor>, mode)'s measured peak, the labels a logical result is read from included,
// stays within its reservation (on the host's CPython, whose tracemalloc counts every allocation)
test("§8.5: as.vector() of a factor to an atomic mode stays within its reservation (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse('f <- factor(rep(c("TRUE", "x"), 80000L))')[0])
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
for code in ['x <- as.vector(f, "logical")', 'x <- as.vector(f, "double")', 'x <- as.vector(f, "integer")']:
    reserved[0] = 0
    tracemalloc.start()
    s.evaluate(parse(code)[0])
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[code] = [peak, reserved[0]]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [peak, reserved]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(peak > 1000000, `${code}: the measure saw the result (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
  }
});

// (#22751's review) Filter()'s answers and the elements as.list() makes are counted before they are built, as are a
// list's keys in duplicated() and its elements' text: the measured peak stays within the reservation, and under a
// small allowance each is refused before much is built
test("§8.5: Filter(), as.list(), duplicated() and a list's text stay within their reservations (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
import _memguard
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
def run(code):
    for e in parse(code):
        s.evaluate(e)
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
allowance, small = mem._allowance, mem.SMALL_BYTES
out = {}
for before, code in [
        ('flags <- rep(TRUE, 1000)', 'x <- Filter(function(i) flags, 1:100)'),
        ('flags <- rep("TRUE", 1000)', 'x <- Filter(function(i) flags, 1:100)'),
        ('flags <- factor(rep("TRUE", 1000))', 'x <- Filter(function(i) if (i == 1) 1 else flags, 1:100)'),
        ('d <- as.Date(1:4000)', 'x <- as.list(d)'),
        ('d <- as.Date(setNames(1:4000, paste0("n", 1:4000)))', 'x <- as.list(d)'),
        ('d <- 1:40000', 'x <- as.list(d)'),
        ('d <- list(1:40000, 1:40000)', 'x <- duplicated(d)'),
        ('d <- list(1:40000 + 0.5)', 'x <- as.character(d)')]:
    # (run once unmeasured: a module's first use is no part of it)
    run(before)
    run(code)
    run("x <- NULL")
    reserved[0] = 0
    tracemalloc.start()
    run(code)
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    held = reserved[0]
    run("x <- NULL")
    mem._allowance, mem.SMALL_BYTES = (lambda: (100000 - mem.open_bytes(), None)), 0
    tracemalloc.start()
    try:
        run(code)
        refused = False
    except _memguard.SagebrushMemoryError:
        refused = True
    built = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    mem._allowance, mem.SMALL_BYTES = allowance, small
    out[before + "; " + code] = [peak, held, refused, built, mem.open_bytes()]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!));
  assert.equal(got.length, 8);
  for (const [code, [peak, reserved, refused, built, open]] of got) {
    assert.ok(peak > 400000, `${code}: the measure saw the result (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    assert.ok(refused, `${code}: refused under a 100,000-byte allowance`);
    assert.ok(built < peak / 2, `${code}: refused before it was built (${built} of ${peak} bytes)`);
    assert.equal(open, 0, code);
  }
});

// callbacks' one-value results in sapply() and Filter(), a long list's x[-1], and identical() of long calls, which
// makes nothing as long as they are (on the host's CPython, whose tracemalloc counts every allocation)
test("§8.5: sapply(), Filter(), x[-1] and identical() of calls stay within their reservations (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
def run(code):
    for e in parse(code):
        s.evaluate(e)
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
run("s <- rep(list(quote(a)), 20000); q <- as.call(s); r <- as.call(s); e <- as.expression(s); u <- as.expression(s)")
# (a callback whose later results are numbers, after 16,384 NULLs; and two calls with 20,000 formals each)
run("h <- 1:32767; z <- function(i) if (i <= 16384L) NULL else i + 1L")
formals = ", ".join("a%d" % i for i in range(20000))
run("fq <- quote(function(%s) 1); fr <- quote(function(%s) 1)" % (formals, formals))
for code in ["x <- sapply(s, is.name)", "x <- sapply(q, is.name)", "x <- lapply(e, is.name)", "x <- Filter(is.name, s)",
             "x <- Filter(is.name, q)", "x <- Filter(is.name, e)", "x <- s[-1]", "x <- q[-1]", "x <- identical(q, r)",
             "x <- identical(e, u)", "x <- sapply(h, z)", "x <- lapply(h, z)", "x <- Filter(z, h)", "x <- Filter(length, s)",
             "x <- identical(fq, fr)"]:
    # (run once unmeasured: a module's first use is no part of it)
    run(code)
    run("x <- NULL")
    reserved[0] = 0
    tracemalloc.start()
    run(code)
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[code] = [peak, reserved[0], mem.open_bytes()]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!));
  assert.equal(got.length, 15);
  for (const [code, [peak, reserved, open]] of got) {
    if (code.includes("identical")) assert.ok(peak < 50000, `${code}: ${peak} bytes for 20,000 parts`);
    else {
      assert.ok(peak > 400000, `${code}: the measure saw the result (${peak})`);
      assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    }
    assert.equal(open, 0, code);
  }
});

// lengths(): R dispatches lengths() on x's class and length() on each element's; Rill's length() doesn't, so a
// class with its own method is refused rather than answered without it
test("lengths() refuses a class with its own lengths() or length() method", () => {
  for (const [src, what] of [
    ["lengths.factor <- function(x, use.names = TRUE) nlevels(x); lengths(factor(c(\"a\", \"b\", \"a\")))",
     "lengths\\(\\) of an object with its own lengths\\(\\) or length\\(\\) method"],
    ["length.factor <- function(x) 1L; lengths(factor(1:3))",
     "lengths\\(\\) of an object with its own lengths\\(\\) or length\\(\\) method"],
    ["lengths.default <- function(x, ...) 42L; lengths(factor(1:2))",
     "lengths\\(\\) of an object with its own lengths\\(\\) or length\\(\\) method"],
    ["lengths.formula <- function(x, ...) 42L; lengths(y ~ x)",
     "lengths\\(\\) of an object with its own lengths\\(\\) or length\\(\\) method"],
    ["length.default <- function(x) 42L; lengths(list(factor(1:2)))",
     "lengths\\(\\) of a list with an element that has its own length\\(\\) method"],
    ["length.formula <- function(x) 42L; lengths(list(y ~ x))",
     "lengths\\(\\) of a list with an element that has its own length\\(\\) method"],
    ["length.default <- function(x) 42L; lengths(factor(1:2))",
     "lengths\\(\\) of an object with its own lengths\\(\\) or length\\(\\) method"],
    ["length.factor <- nlevels; lengths(list(factor(1:3)))",
     "lengths\\(\\) of a list with an element that has its own length\\(\\) method"],
    ["f <- function() { lengths.factor <- function(x, ...) 42L; lengths(factor(1:2)) }; f()",
     "lengths\\(\\) of an object with its own lengths\\(\\) or length\\(\\) method"],
    ["f <- function() { length.factor <- function(x) 1L; lengths(list(factor(1:2))) }; f()",
     "lengths\\(\\) of a list with an element that has its own length\\(\\) method"],
    ["length.factor <- function(x) nlevels(x); lengths(list(factor(c(\"a\", \"b\", \"a\"))))",
     "lengths\\(\\) of a list with an element that has its own length\\(\\) method"],
  ]) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, new RegExp(`^Error: Sagebrush's R doesn't support ${what} yet\n$`), src);
  }
});

// lengths() (lib/_rill/lengths.py): its result stays within its reservation, for a list and an atomic vector (on the
// host's CPython, whose tracemalloc counts every allocation)
test("§8.5: lengths() stays within its reservation (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
for c in ['l <- as.list(1:200000)', 'v <- as.numeric(1:200000)',
          # (lengths.py imported before measuring: its code isn't sized by x)
          'invisible(lengths(list(1)))']:
    s.evaluate(parse(c)[0])
reserved = [0]
before = [None]
real_enter = mem.Reservation.__enter__
def spy(self):
    if before[0] is None:
        before[0] = tracemalloc.get_traced_memory()[0]
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
for code in ['x <- lengths(l)', 'x <- lengths(v)']:
    reserved[0] = 0
    before[0] = None
    tracemalloc.start()
    s.evaluate(parse(code)[0])
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[code] = [peak, reserved[0], before[0]]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [peak, reserved, before]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(peak > 1000000, `${code}: the measure saw the result (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    assert.ok(before !== null && before < 200000, `${code}: ${before} bytes held before the first reservation`);
  }
});

// data frames and matrices (lib/_rill/dfassign.py): new columns and the cells negative subscripts choose are reserved
// before they are made (on the host's CPython, whose tracemalloc counts every allocation)
test("§8.5: assigning new columns or past negative subscripts stays within its reservation (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
for c in ['d <- data.frame(x = 1:1000)', 'm <- matrix(TRUE, 400, 400)', 'k <- matrix(1:160000, 400)',
          'l <- data.frame(x = c(NA, 1:39999), y = 2)',
          # (the modules imported before measuring: their code isn't sized by the data)
          'invisible({e <- data.frame(a = 1); e["b"] <- 0; e[, 2:3] <- 0; w <- matrix(1:4, 2); w[-1, -1] <- 0.5; '
          'e <- data.frame(a = c(1, NA)); e[is.na(e)] <- 0; e[e == 1] <- 2})']:
    s.evaluate(parse(c)[0])
reserved = [0]
before = [None]
real_enter = mem.Reservation.__enter__
def spy(self):
    if before[0] is None:
        before[0] = tracemalloc.get_traced_memory()[0]
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
for code in ['d[, 2:1001] <- 0L', 'd[paste0("n", 1:1000)] <- 0', 'm[-1, -1] <- FALSE', 'k[-1, ] <- 0.5',
             'l[is.na(l)] <- 0', 'l[l == 2] <- 5']:
    reserved[0] = 0
    before[0] = None
    tracemalloc.start()
    s.evaluate(parse(code)[0])
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[code] = [peak, reserved[0], before[0]]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [peak, reserved, before]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(peak > 1000000, `${code}: the measure saw the result (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    assert.ok(before !== null && before < 200000, `${code}: ${before} bytes held before the first reservation`);
  }
});

// data frames and matrices: refused in words, never another answer than R 4.5.3's
test("data frames, cor(), cov() and var() refuse what they don't follow R in", () => {
  for (const [src, what] of [
    ["cor(matrix(1:3, 3), use = 'pairwise', method = 'kendall')", "cor\\(\\) of one column with use = \"pairwise.complete.obs\" and method = \"kendall\""],
    ["cor(matrix(1:6, 3), 1:3)", "cor\\(\\) and cov\\(\\) of a matrix and another value"],
    ["cor(1:3, data.frame(a = 1:3))", "cor\\(\\) and cov\\(\\) of a data frame and another value"],
    ["var(matrix(1:6, 3), 1:3)", "var\\(\\) of a matrix and another value"],
    ["expand.grid(x = c(a = 1, b = 2), y = 1:2)", "expand.grid\\(\\) of a vector with element names"],
    ['d <- data.frame(a = 1:2, b = 3:4); d[, 1] <- matrix(5:6, 2)', "\\[<- of a data frame's column with a matrix"],
    ['d <- data.frame(a = 1:2, b = 3:4); d[, 1] <- integer()', "\\[<- of a data frame with no values"],
    ['d <- data.frame(a = 1:2, b = 3:4); d[1, ] <- 4:6', "\\[<- of several columns of a data frame with more values than cells"],
    ['d <- data.frame(a = 1:2, b = 3:4); d[, c(0, 1)] <- 7', "\\[<- of a data frame with column 0"],
    ['d <- data.frame(a = 1:2, b = 3:4); d[2.5, ] <- 7', "\\[<- of a data frame with a fractional subscript past its last row"],
    ['d <- data.frame(a = 1:2, b = 3:4); d[matrix(c(Inf, 1), 1, 2)]', "selecting from a data frame with a matrix past the integer range"],
    ['d <- data.frame(a = 1:2, b = 3:4); row.names(d) <- c(p = 1L, q = 2L)', "integer row names that have names of their own"],
    ['!data.frame(g = factor("a"), n = 1)', "! of a data frame with a column of this kind"],
    ['which(array(1:3, 3, dimnames = list(c("a", "b", "c"))) == 2, arr.ind = TRUE)', "which\\(\\) of an array"],
  ]) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, new RegExp(`Sagebrush's R doesn't support ${what} yet\n$`), src);
  }
});

// setNames() (lib/_rill/setnames.py): what it refuses rather than answer differently from R 4.5.3
test("setNames() refuses arrays and the names names<- refuses", () => {
  for (const [src, what] of [
    ["setNames(matrix(1:4, 2), letters[1:4])", "setNames\\(\\) of an array or a matrix"],
    ["setNames(1:2, mean)", "names<- with this kind of value"],
  ]) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, new RegExp(`^Error: Sagebrush's R doesn't support ${what} yet\n$`), src);
  }
});

// setNames(): the names built stay within their reservation, object's elements shared (on the host's CPython, whose
// tracemalloc counts every allocation)
test("§8.5: setNames() stays within its reservation (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
for c in ['v <- as.numeric(1:200000)', 'nm <- paste0("n", 1:200000)', 'k <- 1:200000',
          # (setnames.py, and language.py for the missing argument, imported before measuring: their code isn't sized by the names)
          'invisible(setNames(1, "a"))', 'invisible(setNames(, "a"))']:
    s.evaluate(parse(c)[0])
reserved = [0]
before = [None]
real_enter = mem.Reservation.__enter__
def spy(self):
    if before[0] is None:
        before[0] = tracemalloc.get_traced_memory()[0]
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
for code in ['x <- setNames(v, nm)', 'x <- setNames(v, k)', 'x <- setNames(, k)']:
    reserved[0] = 0
    before[0] = None
    tracemalloc.start()
    s.evaluate(parse(code)[0])
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[code] = [peak, reserved[0], before[0]]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [peak, reserved, before]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(peak > 1000000, `${code}: the measure saw the result (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    assert.ok(before !== null && before < 200000, `${code}: ${before} bytes held before the first reservation`);
  }
});

// subset() (lib/_rill/subset.py): what it refuses rather than answer differently from R 4.5.3
test("subset() refuses other kinds of x, extra arguments, a mismatched condition and errors inside", () => {
  for (const [src, what] of [
    ["subset(matrix(1:4, 2), TRUE)", "subset\\(\\) of this kind of value"],
    ["subset(list(1, 2), TRUE)", "subset\\(\\) of this kind of value"],
    ["subset(1:3, c(TRUE, FALSE))", "subset\\(\\) with a condition of another length than x"],
    ["subset(1:3, TRUE, select = 1)", "subset\\(\\) with further arguments"],
    ["d <- data.frame(a = 1:3, b = 4:6); subset(d, se = b, s = {print(9); a > 1})", "subset\\(\\) with a partial name matching several arguments"],
    ["d <- data.frame(a = 1:3, b = 4:6); subset(d, sub = a > 1, s = b)", "subset\\(\\) with a partial name matching several arguments"],
    ["subset(data.frame(a = 1), TRUE, 1, FALSE, 9)", "subset\\(\\) with further arguments"],
    ["subset(data.frame(a = 1), stop(\"no\"))", "an error inside subset\\(\\)'s arguments"],
    ["subset(data.frame(a = 1), select = nope)", "an error inside subset\\(\\)'s arguments"],
    ["invisible(lapply(list(data.frame(mpg = 0), data.frame(mpg = 30)), subset, mpg > 25))",
     "subset\\(\\) called by lapply\\(\\) or another function's callback"],
    ["a <- 1; invisible(lapply(list(data.frame(a = 2)), within, b <- a))",
     "within\\(\\) called by lapply\\(\\) or another function's callback"],
  ]) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, new RegExp(`^Error: Sagebrush's R doesn't support ${what} yet\n$`), src);
  }
});

// (#20014's review) 200 subset() calls nested in one another's conditions: R's answer where the runtime's stack
// allows it, else a refusal, never a host exception (a RecursionError on the host's CPython, _rill.run_cases)
test("subset() nested 200 deep answers as R or is refused", () => {
  const src = "TRUE" + " |> subset(TRUE, subset = _)".repeat(200);
  const r = rill(src, ROOT);
  if (r.status === 0) assert.equal(r.stdout, "[1] TRUE\n");
  else assert.equal(r.stderr, "Error: Sagebrush's R doesn't support subset() nested this deeply yet\n");
  const host = spawnSync("python3", ["-I", "-c", `import sys, json; sys.path.insert(0, "lib"); import _rill
r = _rill.run_cases([["a", ${JSON.stringify(src)}]])[0]; print(json.dumps(r["stdout"] + r["stderr"]))`],
    { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(host.status, 0, host.stderr);
  assert.ok(["[1] TRUE\n", "Error: Sagebrush's R doesn't support subset() nested this deeply yet\n"].includes(
    JSON.parse(host.stdout.trim().split("\n").pop()!)), host.stdout);
});

// (#20014's review) a deep condition, a chain of 550 &, is scanned for return, break and next without recursion
test("subset() takes a deep condition", () => {
  const cond = Array(550).fill("1:2 > 0").join(" & ");
  assert.equal(rill(`subset(1:2, ${cond})`, ROOT).stdout, "[1] 1 2\n");
});

// subset(): the rows' mask and the result stay within their reservations, for a frame's rows and columns and for a
// vector (on the host's CPython, whose tracemalloc counts every allocation)
test("§8.5: subset() stays within its reservation (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
for c in ['d <- data.frame(a = 1:100000, b = as.character(1:100000), c = as.numeric(1:100000))',
          'v <- as.numeric(1:200000)', 'm <- v > 5', 't <- rep(TRUE, 200000)', 'dw <- data.frame(a = 1L)',
          'dw <- dw[rep(1L, 30000)]',
          # (subset.py and with()'s module imported before measuring: their code isn't sized by the rows)
          'invisible(subset(data.frame(a = 1), TRUE))']:
    s.evaluate(parse(c)[0])
reserved = [0]
before = [None]
real_enter = mem.Reservation.__enter__
def spy(self):
    if before[0] is None:
        before[0] = tracemalloc.get_traced_memory()[0]
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
for code in ['x <- subset(d, a > 5)', 'x <- subset(d, a > 5, select = c(b, c))', 'x <- subset(d, select = -a)',
             'x <- subset(v, m)', 'x <- subset(d, c(TRUE, FALSE))', 'x <- subset(t, t)', 'x <- subset(t, t == TRUE)',
             'x <- subset(dw, select = a)']:
    reserved[0] = 0
    before[0] = None
    tracemalloc.start()
    s.evaluate(parse(code)[0])
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[code] = [peak, reserved[0], before[0]]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [peak, reserved, before]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(peak > 1000000, `${code}: the measure saw the result (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    // (nothing sized by the rows is built before the first reservation is taken)
    assert.ok(before !== null && before < 200000, `${code}: ${before} bytes held before the first reservation`);
  }
});

// (R's header would be the called function's own definition: refused, never shown as Rill's "<vector>"; no R output is
// recorded for it, since that is a line of R's source)
test("an error in a call do.call() makes of values is refused", () => {
  const src = `import json, sys; sys.path.insert(0, "lib"); import _rill; print(json.dumps(_rill.run_cases([["a", "do.call(data.frame, list(1:2, 1:3))"]])))`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  assert.match(JSON.parse(r.stdout)[0].stderr, /^Error: Sagebrush's R doesn't support an error in a call made with values yet\n/);
});

// gl(): its codes and its levels' text stay within its reservation, for a long result, for many levels and with
// given labels (on the host's CPython, whose tracemalloc counts every allocation)
test("§8.5: gl() stays within its reservation (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse('lab <- seq(0.5, by = 1, length.out = 100000L)')[0])
s.evaluate(parse('lab2 <- seq(1000000.5, by = 1, length.out = 80000L)')[0])
# (gl.py, imported at the first call, compiled outside the measure)
s.evaluate(parse('gl(1, 1)')[0])
reserved = [0]
before = [None]
real_enter = mem.Reservation.__enter__
def spy(self):
    if before[0] is None:
        before[0] = tracemalloc.get_traced_memory()[0]
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
for code in ['x <- gl(3L, 100000L)', 'x <- gl(200000L, 1L)', 'x <- gl(100000L, 2L, labels = lab)',
             'x <- gl(5000L, 100L)', 'x <- gl(80000L, 0L, labels = lab2)', 'x <- gl(100000L, 0L)']:
    reserved[0] = 0
    before[0] = None
    tracemalloc.start()
    s.evaluate(parse(code)[0])
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[code] = [peak, reserved[0], before[0]]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [peak, reserved, before]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(peak > 1000000, `${code}: the measure saw the result (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    // (nothing sized by the arguments is built before the first reservation is taken)
    assert.ok(before !== null && before < 100000, `${code}: ${before} bytes held before the first reservation`);
  }
});

// (#19531's review) R 4.5.3 builds gl()'s whole pattern before cutting it to length, so a pattern too long to
// build is R's error ("invalid 'times' value" for gl(2, 1e20, 3)): Rill refuses it, never an answer or a host error
test("gl() refuses counts and patterns too long for R to build", () => {
  for (const [src, what] of [
    ["gl(2, 1e20, 3)", "gl\\(\\) with a pattern this long"],
    ["gl(2, 1e308)", "gl\\(\\) with a pattern this long"],
    ["gl(1e20, 1, 3)", "gl\\(\\) with a pattern this long"],
    ["gl(2, 1, 1e308)", "gl\\(\\) with a length this large"],
  ]) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, new RegExp(`^Error: Sagebrush's R doesn't support ${what} yet\n$`), src);
  }
  // (a pattern R builds is cut to length as before: gl(2, 3e9, 3) is 1 1 1 in R 4.5.3)
  assert.equal(rill("gl(2, 3e9, 3)", ROOT).stdout, "[1] 1 1 1\nLevels: 1 2\n");
});

// gl()'s levels are reserved before they are made, the default ones too: a large n is refused at once, whatever
// k and length are, without building anything first
test("§8.5: gl() of a huge n is refused before its levels are built (measured)", () => {
  const src = `
import json, sys, time, tracemalloc
sys.path.insert(0, "lib")
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
out = {}
for code in ['gl(1e9, 1)', 'gl(1e9, 0)', 'gl(1e9, 1, 2)']:
    tracemalloc.start()
    t = time.time()
    try:
        s.evaluate(parse(code)[0])
        err = None
    except Exception as e:
        err = type(e).__name__
    out[code] = [err, tracemalloc.get_traced_memory()[1], time.time() - t]
    tracemalloc.stop()
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [err, peak, secs]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.equal(err, "SagebrushMemoryError", code);
    assert.ok(peak < 50e6, `${code}: allocated ${peak} bytes before the refusal`);
    assert.ok(secs < 5, `${code}: refused after ${secs} s`);
  }
});

// (#4087's review) what as.vector(x, mode) refuses rather than answer differently from R 4.5.3: a factor's mode
// that isn't one value (its S3 method's own condition errors), and a number to character under a scipen Rill's
// character coercion doesn't read ("100000000" for 1e8 at scipen = 99)
test("as.vector() refuses a factor's NA, NULL or several modes, and numbers to character under scipen", () => {
  for (const [src, what] of [
    ['as.vector(factor("x"), NA_character_)', "as.vector\\(\\) of a factor with this mode"],
    ['as.vector(factor("x"), c("double", "integer"))', "as.vector\\(\\) of a factor with this mode"],
    ['as.vector(factor("x"), character(0))', "as.vector\\(\\) of a factor with this mode"],
    ['as.vector(factor("x"), NULL)', "as.vector\\(\\) of a factor with this mode"],
    ['options(scipen = 99L); as.vector(1e8, "character")', "as.vector\\(\\) of a number to character with options\\(scipen =\\) set"],
    ['options(scipen = -5L); as.vector(1+2i, "character")', "as.vector\\(\\) of a number to character with options\\(scipen =\\) set"],
  ]) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, new RegExp(`^Error: Sagebrush's R doesn't support ${what} yet\n$`), src);
  }
  // (an integer is written the same at any scipen, R 4.5.3: "1" "100000" at scipen = -5)
  const r = rill('options(scipen = -5L); as.vector(c(1L, 100000L), "character")', ROOT);
  assert.equal(r.stdout, '[1] "1"      "100000"\n');
});

// (review of which(arr.ind = TRUE)) its measured peak, the coordinate columns and their names included, stays within
// its reservation (on the host's CPython, whose tracemalloc counts every allocation)
// m[i, j] reserves its whole peak (the result, both extents' positions and, with dimnames, their names) before any
// position is computed, bounded without allocating: an empty, logical or negative subscript by its extent, any other by
// its own length, so m[1, ] of a large matrix reserves a row, not the matrix. At 64 KiB the large forms refuse having
// held a few KB; every measured peak stays within its reservation, with nothing left open after.
test("§8.5: m[i, j] admits its whole peak before building (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
import _memguard
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
for code in ["m <- matrix(1:200000, 400)", "n <- matrix(1:200000, 400, dimnames = list(paste0('r', 1:400), paste0('c', 1:500)))", "ii <- 400:1",
             "tiny <- matrix(1:6, 2)", "far <- -(10000:59999)", "mixed <- c(-1, rep(1, 50000))", "many <- c(rep(1, 50000), 0)",
             "frac <- c(-0.1, rep(1, 50000))", "fracfew <- c(-0.9, 2, 0.5)", "lm <- matrix(rep(TRUE, 100000), 100000)"]:
    s.evaluate(parse(code)[0])
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
LARGE = ["m[, ]", "m[ii, ]", "m[-1, 2:400]", "n[, ]", "n[ii, -3]", "n[c(TRUE, FALSE), ]"]
SMALL = ["m[1, ]", "n[, 7]", "n['r3', c('c1', 'c9')]"]
out = {"measured": {}, "refused": {}, "admitted": {}, "error": None}
for code in LARGE + SMALL:
    reserved[0] = 0
    tracemalloc.start()
    s.evaluate(parse(code)[0])
    out["measured"][code] = [tracemalloc.get_traced_memory()[1], reserved[0], mem.open_bytes()]
    tracemalloc.stop()
mem._allowance = lambda: (64 << 10, None)
for code in LARGE:
    tracemalloc.start()
    try:
        s.evaluate(parse(code)[0])
        res = "admitted"
    except _memguard.SagebrushMemoryError:
        res = "refused"
    out["refused"][code] = [res, tracemalloc.get_traced_memory()[1], mem.open_bytes()]
    tracemalloc.stop()
for code in SMALL:
    r = s.evaluate(parse(code)[0])
    out["admitted"][code] = [len(r.data), mem.open_bytes()]
try:
    s.evaluate(parse("m[1, 501]")[0])
except Exception as e:
    out["error"] = [type(e).__name__, mem.open_bytes()]
# (a long subscript picking little: out-of-extent exclusions keep nothing, and the sign check allocates nothing)
out["long"] = {}
for code in ["tiny[far, 1]", "tiny[1, far]", "tiny[mixed, 1]", "tiny[many, 1]", "tiny[frac, 1]", "tiny[fracfew, 1]"]:
    tracemalloc.start()
    try:
        r = s.evaluate(parse(code)[0])
        res = r.data
    except _memguard.SagebrushMemoryError:
        res = "refused"
    except Exception as e:
        res = type(e).__name__
    out["long"][code] = [res, tracemalloc.get_traced_memory()[1], mem.open_bytes()]
    tracemalloc.stop()
# (an empty subscript's rows are a range: lm[, 1] needs about its 100,000-element result, and is admitted at 4.3 MB)
mem._allowance = lambda: ((4300000) - mem.open_bytes(), None)
reserved[0] = 0
tracemalloc.start()
r = s.evaluate(parse("lm[, 1]")[0])
out["column"] = [len(r.data), tracemalloc.get_traced_memory()[1], reserved[0], mem.open_bytes()]
tracemalloc.stop()
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  const [clen, cpeak, creserved, copen] = got.column;
  assert.equal(clen, 100000, "lm[, 1] at 4.3 MB");
  assert.ok(cpeak <= creserved, `lm[, 1]: allocated ${cpeak} bytes, reserved ${creserved}`);
  assert.equal(copen, 0, "lm[, 1]: nothing left open");
  for (const [code, [peak, reserved, open]] of Object.entries<any>(got.measured)) {
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    assert.equal(open, 0, `${code}: nothing left open`);
  }
  assert.ok(got.measured["m[, ]"][0] > 1000000, "the measure saw the result");
  assert.ok(got.measured["m[1, ]"][1] < 64 << 10, `m[1, ] reserves a row, not the matrix (${got.measured["m[1, ]"][1]})`);
  for (const [code, [res, peak, open]] of Object.entries<any>(got.refused)) {
    assert.equal(res, "refused", `${code} at 64 KiB`);
    assert.ok(peak < 64 << 10, `${code}: refused having held ${peak} bytes`);
    assert.equal(open, 0, `${code}: the refusal gives back its reservation`);
  }
  assert.deepEqual(got.admitted, { "m[1, ]": [500, 0], "n[, 7]": [400, 0], "n['r3', c('c1', 'c9')]": [2, 0] });
  assert.deepEqual(got.error, ["RError", 0]);
  const long = got.long;
  assert.deepEqual(long["tiny[far, 1]"].slice(0, 1), [[1, 2]]);
  assert.deepEqual(long["tiny[1, far]"].slice(0, 1), [[1, 3, 5]]);
  assert.equal(long["tiny[mixed, 1]"][0], "RError");
  assert.equal(long["tiny[many, 1]"][0], "refused");
  // (-0.1 truncates to 0, so frac is a long positive subscript: bounded by its length and refused, not by the extent)
  assert.equal(long["tiny[frac, 1]"][0], "refused");
  assert.deepEqual(long["tiny[fracfew, 1]"].slice(0, 1), [[2]]);
  for (const [code, [, peak, open]] of Object.entries<any>(long)) {
    assert.ok(peak < 16 << 10, `${code}: held ${peak} bytes for a 50,000-element subscript`);
    assert.equal(open, 0, `${code}: nothing left open`);
  }
});

test("§8.5: which(arr.ind = TRUE) stays within its reservation (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse("m <- matrix(TRUE, 50000, 1)")[0])
s.evaluate(parse('n <- matrix(TRUE, 25000, 2, dimnames = list(paste0("r", 1:25000), NULL))')[0])
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
for code in ["which(m, arr.ind = TRUE, useNames = FALSE)", "which(m, arr.ind = TRUE)", "which(n, arr.ind = TRUE)"]:
    reserved[0] = 0
    tracemalloc.start()
    s.evaluate(parse(code)[0])
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[code] = [peak, reserved[0]]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [peak, reserved]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(peak > 1000000, `${code}: the measure saw the result (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
  }
});

// (#8347's review) A factor's `[`(drop = TRUE) reserves its whole peak (new codes, the used codes' set, sorted list and
// remap, the new levels) before any new work: over 50,000 levels, at 64 KiB it refuses having held a few KB, at
// 32 MiB it is admitted, and every measured peak stays within its reservation, with nothing left open after. A small
// factor is admitted at 64 KiB, and a subscript error inside the reservation leaves nothing open.
// R's `[.factor` matches drop = before evaluating anything, so a repeated drop = is R's matching error with
// neither value forced; a vector's `[` evaluates both.  x runs first in both, and its class decides.
test("a repeated drop = of `[`: a factor's is R's error before any value runs, a plain vector's values run", () => {
  const MATCHED = 'formal argument \\"drop\\" matched by multiple actual arguments';
  for (const [src, stdout] of [
    ['f <- factor("a"); tryCatch(f[drop = {cat("ran\\n"); FALSE}, drop = FALSE], error = conditionMessage)', `[1] "${MATCHED}"\n`],
    ['f <- factor("a"); tryCatch(f[drop = -"a", drop = TRUE], error = conditionMessage)', `[1] "${MATCHED}"\n`],
    ['c <- function(...) cat("ran\\n"); f <- factor("a"); tryCatch(f[drop = c(1), drop = TRUE], error = conditionMessage)',
      `[1] "${MATCHED}"\n`],
    ['f <- factor(c("a", "b")); tryCatch(f[drop = stop("drop"), drop = FALSE], error = function(e) cat("caught\\n"))', "caught\n"],
    ['(1:3)[drop = FALSE, drop = {cat("ran\\n"); FALSE}]', "ran\ninteger(0)\n"],
    ['x <- 1:3; x[drop = FALSE, drop = {cat("ran\\n"); FALSE}]', "ran\ninteger(0)\n"],
    ['f <- factor("a"); tryCatch(f[drop = 1, drop = FALSE], error = conditionMessage)', `[1] "${MATCHED}"\n`]]) {
    const r = rill(src, ROOT);
    assert.equal(r.stdout, stdout, src);
    assert.equal(r.status, 0, src);
  }
});

// (#16278's review) scipen belongs to the session that runs: B's options(scipen = 20) doesn't reach A's
// as.character, a nested run from an output callback restores the outer session's, and nothing stays registered.
test("scipen reaches number-to-text conversion only in the session that runs", () => {
  const src = `
import json, sys
sys.path.insert(0, "lib")
import _rill
from _rill import fmt
from _rill.eval import Session
outs = {"a": [], "b": [], "nested": []}
a = Session(outs["a"].append, outs["a"].append)
b = Session(outs["b"].append, outs["b"].append)
_rill._run(b, "options(scipen = 20)", outs["b"].append)
_rill._run(a, "as.character(1e5)", outs["a"].append)
_rill._run(b, "as.character(1e5)", outs["b"].append)
def cb(t):
    outs["nested"].append(t)
    if t.startswith("[1] \\"x"):
        _rill._run(b, "invisible(1)", outs["nested"].append)
c = Session(cb, cb)
_rill._run(c, 'cat("x\\\\n"); print("x"); as.character(1e5)', cb)
print(json.dumps([outs["a"], outs["b"], outs["nested"], fmt.SESSION_OPTIONS[0] is None]))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const [a, b, nested, cleared] = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.equal(a.join(""), '[1] "1e+05"\n');
  assert.equal(b.join(""), '[1] "100000"\n');
  assert.ok(nested.join("").endsWith('[1] "1e+05"\n'), nested.join(""));
  assert.equal(cleared, true);
});

// (#16278's review) as.character of doubles under a large scipen admits the long strings before it builds them: at
// options(scipen = 350) each of 1e300 is 301 characters, R 4.5.3. Measured on the host's CPython.
// (#16946, and its Codex review) Numbers turned into strings are reserved as their text, which a large scipen makes
// long (at options(scipen = 999) each of 1e300 is 301 characters, a complex value's two such parts, R 4.5.3):
// mem.as_type charges that only where numbers become strings, so existing strings pay nothing more (rep("a", 640000)
// reserves what it did) and as.character isn't charged twice. Measured on the host's CPython: each peak within its
// reservation, nothing left open.
test("§8.5: numbers turned into strings admit their long text at a large scipen, and only they (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
import _rill, _rill.vecops, _rill.mkfactor  # (loaded before the measure: compiling a module isn't the value's memory)
from _rill import mem
from _rill.eval import Session
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
X = "options(scipen = 999); x <- rep(1e300, 10000); n <- seq_len(10000)"
Z = "options(scipen = 999); z <- rep(1e300 + 1e300i, 10000)"
B = "options(scipen = 300); b <- -(1 + seq_len(11000) / 11003) * 1e-300"
F = "options(scipen = 300); b <- -(1 + seq_len(20000) / 20003) * 1e-300"
CASES = [(X, "r <- x == 'a'"), (X, "r <- x < 'a'"), (X, "r <- c(x, 'a')"), (X, "r <- x %in% '1e+300'"),
         (X, "r <- match(x, 'a')"), (X, "r <- factor(x)"), (X, "r <- n; names(r) <- x"), (X, "r <- nchar(x)"),
         (X, "r <- ifelse(n > 1, x, 'a')"), (X, "r <- as.character(x)"),
         (Z, "r <- nchar(z)"), (Z, "r <- z == 'a'"), (Z, "r <- c(z, z, 'a')"),
         (B, "r <- match('a', b)"), (B, "r <- 'a' %in% b"), (F, "r <- factor(b)"),
         (X, "r <- paste(x)"), (X, "r <- paste0('a', x)"), (X, "r <- substr(x, 1, 1)"),
         (X, "r <- substring(x, 1, 1)"), (X, "r <- toupper(x)"), (X, "r <- trimws(x)"),
         ("options(scipen = 999); u <- 1e300 * seq_len(10000)", "r <- factor(1e300, levels = u)"),
         ("options(scipen = 300); u <- 1e300 * seq_len(20000)", "r <- factor(1e300, levels = u)"),
         ("options(scipen = 300); x <- rep(1e300, 10000)", "r <- paste(x)"),
         ("options(scipen = 100); x <- rep(1e100, 10000)", "r <- substr(x, 1, 1)"),
         (X, "r <- paste0('a', sep = x)"),
         ("options(scipen = 999)", "r <- rep('a', 640000)"), ("y <- rep(1.5, 100000)", "r <- paste(y)"),
         ("options(scipen = 999); x <- rep(1, 550000)", "r <- paste(x)"),
         ("x <- seq_len(620000)", "r <- factor(x, levels = x)"),
         ("options(scipen = 56); x <- rep(1e60 + 1e60i, 10000)", "r <- as.character(x)"),
         ("options(scipen = 999); u <- 1e100 * seq_len(20000)", "r <- factor(1e100, levels = u)"),
         ("options(scipen = 999); u <- 1e70 * seq_len(20000)", "r <- factor(1e70, levels = u)")]
res = {}
for setup, code in CASES:
    out = []
    s = Session(out.append, out.append)
    _rill._run(s, setup, out.append)
    reserved[0] = 0
    tracemalloc.start()
    st = _rill._run(s, code, out.append)
    res[setup + " " + code] = [st, tracemalloc.get_traced_memory()[1], reserved[0], mem.open_bytes()]
    tracemalloc.stop()
out = []
s = Session(out.append, out.append)
_rill._run(s, "options(scipen = 999); nchar(1e300); options(scipen = 0); nchar(1e300)", out.append)
print(json.dumps([res, "".join(out), len(CASES)]))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 480000 });
  assert.equal(r.status, 0, r.stderr);
  const [res, text, ncases] = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.equal(Object.keys(res).length, ncases, "every case measured under its own key");
  assert.equal(ncases, 34);
  for (const [code, [st, peak, reserved, open]] of Object.entries<any>(res)) {
    assert.equal(st, 0, `${code}: ran`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    assert.equal(open, 0, `${code}: nothing left open`);
    if (code.endsWith("rep('a', 640000)")) assert.equal(reserved, 87040000, `${code}: strings pay nothing more`);
    else if (code.includes("rep(1, 550000)")) assert.equal(reserved, 77000000, `${code}: short text pays nothing more`);
    else if (code.endsWith("levels = x)")) assert.equal(reserved, 188480000 + 30 * 2 ** 20 + 32 * 620000, `${code}: levels charged once, and their index`);
    else if (code.endsWith("paste(y)")) assert.equal(reserved, 14800000, `${code}: nothing more at the default scipen`);
    else if (code.endsWith("as.character(x)") && !code.includes("1e60i")) assert.ok(reserved <= 5010000, `${code}: charged once (${reserved})`);
    else assert.ok(peak > 1500000, `${code}: the measure saw the long strings (${peak})`);
  }
  assert.equal(text, "[1] 301\n[1] 6\n");
});

test("§8.5: long number text is refused before it is built when it doesn't fit (complex text, given levels)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
import _rill, _rill.mkfactor  # (mkfactor.py loaded before the measure)
from _rill import mem
from _rill.eval import Session
CASES = [("options(scipen = 56); x <- rep(1e60 + 1e60i, 10000)", "r <- as.character(x)", 1500000),
         ("options(scipen = 999); u <- 1e100 * seq_len(20000)", "r <- factor(1e100, levels = u)", 5000000),
         ("options(scipen = 999); u <- 1e70 * seq_len(20000)", "r <- factor(1e70, levels = u)", 4000000)]
real = mem._allowance
res = []
for setup, code, cap in CASES:
    out = []
    s = Session(out.append, out.append)
    # (the modules it loads aren't part of what it builds: compiling mkfactor.py alone takes 0.7 MB)
    _rill._run(s, "w <- factor(1, levels = 1)", out.append)
    _rill._run(s, setup, out.append)
    # (the modules the case imports at their first call, compiled outside the measure)
    _rill._run(s, "w <- factor(1); w <- as.character(1i)", out.append)
    mem._allowance = lambda: (cap, None)
    tracemalloc.start()
    st = _rill._run(s, code, out.append)
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    mem._allowance = real
    res.append([code, st, peak, mem.open_bytes(), "".join(out)])
print(json.dumps(res))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const res = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.equal(res.length, 3);
  for (const [code, st, peak, open, out] of res) {
    assert.equal(st, 1, `${code}: refused (${out})`);
    assert.ok(peak < 200000, `${code}: refused before building (${peak})`);
    assert.equal(open, 0, `${code}: nothing left open`);
    assert.match(out, /cannot allocate|memory/i, `${code}: a memory refusal`);
  }
});

test("§8.5: as.character of numbers under a large scipen admits its whole peak (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
import _rill
from _rill import mem
from _rill.eval import Session
out = []
s = Session(out.append, out.append)
_rill._run(s, "options(scipen = 350); x <- rep(1e300, 10000); z <- rep(1e300 + 1e299i, 5000)", out.append)
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
res = {}
for code in ["y <- as.character(x)", "w <- as.character(z)"]:
    reserved[0] = 0
    tracemalloc.start()
    st = _rill._run(s, code, out.append)
    res[code] = [st, tracemalloc.get_traced_memory()[1], reserved[0], mem.open_bytes()]
    tracemalloc.stop()
_rill._run(s, "nchar(y[1])", out.append)
print(json.dumps([res, "".join(out)]))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const [res, text] = JSON.parse(r.stdout.trim().split("\n").pop()!);
  for (const [code, [st, peak, reserved, open]] of Object.entries<any>(res)) {
    assert.equal(st, 0, `${code}: ran`);
    assert.ok(peak > 1000000, `${code}: the measure saw the strings (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    assert.equal(open, 0, `${code}: nothing left open`);
  }
  assert.ok(text.endsWith("[1] 301\n"), text);
});

// (#16506's review) cat() of doubles under a large scipen admits its whole output before building it: at
// options(scipen = 999) each 1e300 is 301 characters, R 4.5.3. Measured on the host's CPython.
test("§8.5: cat() of numbers under a large scipen admits its whole peak, or is refused first (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
import _rill
from _rill import mem
from _rill.eval import Session
out = []
s = Session(lambda t: None, out.append)
_rill._run(s, "options(scipen = 999); x <- rep(1e300, 10000)", out.append)
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
res = {}
for key, cap in (("small", 2000000), ("adequate", 32 << 20)):
    mem._allowance = lambda cap=cap: (cap, None)
    reserved[0] = 0
    del out[:]
    tracemalloc.start()
    st = _rill._run(s, 'cat(x, sep = "")', out.append)
    res[key] = [st, tracemalloc.get_traced_memory()[1], reserved[0], mem.open_bytes(), "".join(out)[:60]]
    tracemalloc.stop()
print(json.dumps(res))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const res = JSON.parse(r.stdout.trim().split("\n").pop()!);
  const [st, peak, , open, said] = res.small;
  assert.equal(st, 1, "refused at 2,000,000 bytes: its output is 3,010,000");
  assert.match(said, /^Error: cannot allocate/, said);
  assert.ok(peak < 1000000, `refused having held ${peak} bytes`);
  assert.equal(open, 0, "the refusal gives back its reservation");
  const [st2, peak2, reserved2, open2] = res.adequate;
  assert.equal(st2, 0, "ran at 32 MiB");
  assert.ok(peak2 > 3000000, `the measure saw the output (${peak2})`);
  assert.ok(peak2 <= reserved2, `allocated ${peak2} bytes, reserved ${reserved2}`);
  assert.equal(open2, 0, "nothing left open");
});

// (the text functions, textfns.py) gsub, strrep and strsplit can make far more than they are given: the result is
// measured first, reserved, then built; refused with nothing built when it doesn't fit. Measured on the host's CPython.
test("§8.5: gsub, strrep, strsplit and gregexpr admit their whole peak, or are refused first (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.append("lib")
import _rill
from _rill import mem
from _rill.eval import Session
out = []
s = Session(out.append, out.append)
_rill._run(s, 's <- strrep("a,", 200000); b <- strrep("b", 100000); v <- rep(c("a,b", "x"), 10000); n <- 0', out.append)
_rill._run(s, 'w <- strrep("😀", 500000); l <- rep(paste0(strrep("a", 300), "c"), 20000); d <- rep("123456", 20000); k <- paste0("k", 1:20000); ab <- strrep("ab", 100000); ba <- strrep("a ", 100000); wb <- strrep("😀b", 30000); A <- paste0(strrep("a", 1000000), "z")', out.append)
_rill._run(s, 'al <- strrep(paste0(strrep("a", 300), "b"), 20000); en <- rep("a", 30000); er <- regexpr("[a]", en); eg <- gregexpr("[a]", en); n <- "ab"; regmatches(n, regexpr("[a]", n)) <- "z"', out.append)
_rill._run(s, 'n <- sub("a", "b", "a"); n <- strtoi("1")', out.append)
_rill._run(s, 'strsplit(1L, "a", fixed = TRUE)', out.append)  # (an error's own modules, loaded at the first one)
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
def measure(code):
    del out[:]
    reserved[0] = 0
    tracemalloc.start()
    st = _rill._run(s, code, out.append)
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    return [st, peak, reserved[0], mem.open_bytes(), "".join(out)[:60]]
res = {"ran": {}, "refused": {}}
for code in ['y <- gsub("a", "0123456789", s)', 'y <- gsub("", "--", s)', 'y <- gsub("a", "\\\\\\\\0\\\\\\\\1b", s)', 'y <- strrep("ab", 1e6)',
             'y <- strsplit(s, ",")', 'y <- strsplit(s, "")', 'y <- strsplit(v, ",")', 'y <- gregexpr("a", s)',
             'y <- gregexpr("a", v)', 'y <- chartr("a-z", "A-Z", v)', 'y <- chartr("a", "😀", s)',
             'y <- grep("a", rep(v, 5))', 'y <- grep("a", rep(v, 5), invert = TRUE)', 'y <- regmatches(v, regexpr("a", v))', 'y <- regmatches(s, gregexpr("a", s), invert = TRUE)',
             'y <- gsub("a?(,a)?", "0123456789", s)', 'y <- strsplit(s, "(,|,a?,)")', 'y <- gregexpr("a?(,a)?", s)', 'y <- regexpr("a?(a,)?", rep(v, 5))', 'y <- gsub("a?(a,)?", "-", s)', 'y <- gregexpr("a?(a,)?", s)',
             'y <- grepl("([a-m]*n[a-z]{20}[x-z])+$", paste(sample(letters, 1e5, TRUE), collapse = ""))',
             'y <- gsub("x?a|a", "-", s)', 'y <- strsplit(s, "a*,a*")', 'y <- sub("a*,?a*", "-", v)',
             'y <- gsub("[a]", "0123456789", s)', 'y <- gsub("([a])", "<\\\\\\\\1>", s)', 'y <- gsub("x*", "-", s)', 'y <- strsplit(s, "[,]")',
             'y <- strsplit(v, "[,]")', 'y <- strsplit(s, "x*")', 'y <- grepl("[b]", rep(v, 5))', 'y <- regexpr("[b]", rep(v, 5))', 'y <- regexpr("(a)(,)", v, perl = TRUE)',
             'y <- gregexpr("[a]", s)', 'y <- gregexpr("([a])", v, perl = TRUE)', 'y <- regexec("([a]),", v)', 'y <- regexpr("(ab)*", ab, perl = TRUE)', 'y <- v; regmatches(y, regexpr("[b]", v)) <- "zz"', 'y <- A; regmatches(y, regexpr("z", y, fixed = TRUE)) <- "😀"',
             'y <- v; regmatches(y, gregexpr("[ab]", v)) <- "zz"', 'y <- w; regmatches(y, regexpr("^.", w)) <- "z"', 'y <- gregexpr("a+", al)', 'y <- grep("[a]", rep(v, 5), value = TRUE)',
             'y <- gsub(s, "😀", s, fixed = TRUE)', 'y <- sub("a", "😀", s)', 'y <- grepl(s, w, fixed = TRUE)', 'y <- regexpr(s, w, fixed = TRUE)', 'y <- gregexpr(s, w, fixed = TRUE)', 'y <- strsplit(w, s, fixed = TRUE)',
             'y <- gsub("😀", s, "😀")', 'y <- strtoi(d)', 'y <- strtoi("10", rep(10, 1e5))', 'y <- regexpr("c", l)', 'y <- gregexpr("c", l)',
             'y <- grep("a", l)', 'y <- regmatches(l, regexpr("c", l))',
             'y <- grepl(factor(s), w, fixed = TRUE)', 'y <- grepl(list(s), w, fixed = TRUE)', 'y <- strsplit(w, factor(s), fixed = TRUE)',
             'y <- sub("(?:ab|c)*", "-", ab, perl = TRUE)', 'y <- sub("(?:a(?:b|c)|d)*", "-", ab, perl = TRUE)', 'y <- sub("([ab])*", "\\\\\\\\1", ab)', 'y <- sub("^(a)(b)(a)(b)(ab)*", "\\\\\\\\1", ab)', 'y <- grepl("^(?:a(?:b)?(?:cd)?(?:ef)?)*$", ab, perl = TRUE)', 'y <- grepl("(?:a[b]{1})*", ab, perl = TRUE)', 'y <- grepl("^(?:\\\\\\\\b[ab]\\\\\\\\b\\\\\\\\b.)*$", ba, perl = TRUE)', 'y <- sub("(?:\\\\\\\\B[ab]\\\\\\\\B)+", "-", ab, perl = TRUE)', 'y <- strsplit(wb, "^a|b")', 'y <- strsplit(k, k, fixed = TRUE)']:
    res["ran"][code] = measure(code)
    _rill._run(s, "y <- 0", out.append)
given, mem._allowance = mem._allowance, lambda: (None, "no memory figure")
for code in ['y <- strsplit("ak1b", rep(k[1:4097], 130), fixed = TRUE)']:
    res["ran"][code] = measure(code)
mem._allowance = given
_rill._run(s, 'q <- strrep("a", 300000); q <- list(gregexpr("a", q)[[1]] - 2L); u <- rep(1L, 300000); z <- rep(",", 300000); uz <- rep("a", 300000)', out.append)
res["errors"] = {code: measure(code) for code in ['regmatches(strrep("a", 9), q)', 'strsplit(u, z, fixed = TRUE)']}
mem._allowance = lambda: (max(0, (64 << 20) - mem.open_bytes()), None)
for code in ['gsub("a", b, s)', 'gsub("", b, s)', 'strrep("ab", 1e9)', 'strrep(rep(b, 10), 1000)', 'strsplit(rep(s, 100), "")',
             'gregexpr("", rep(s, 100))', 'gsub("[a]", b, s)', 'strsplit(rep(s, 2), "x*")']:
    res["refused"][code] = measure(code)
mem._allowance = lambda: (max(0, 2000000 - mem.open_bytes()), None)
for code in ['strsplit(uz, z, fixed = TRUE)', 'grepl("[a]", uz)', 'grepl("^$", uz)', 'grepl("((a?a){150}){10}", "a")', 'regmatches(en, er) <- "z"', 'regmatches(en, eg) <- "z"']:
    res["refused"][code] = measure(code)
print(json.dumps(res))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const res = JSON.parse(r.stdout.trim().split("\n").pop()!);
  for (const [code, [st, peak, , open, said]] of Object.entries<any>(res.errors)) {
    assert.equal(st, 1, `${code}: an error (${said})`);
    assert.ok(peak < 1000000, `${code}: copied nothing before it (${peak} bytes)`);
    assert.equal(open, 0, code);
  }
  for (const [code, [st, peak, reserved, open, said]] of Object.entries<any>(res.ran)) {
    assert.equal(st, 0, `${code}: ran (${said})`);
    assert.ok(peak > 100000, `${code}: the measure saw the result (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    assert.equal(open, 0, `${code}: nothing left open`);
  }
  for (const [code, [st, peak, , open, said]] of Object.entries<any>(res.refused)) {
    assert.equal(st, 1, `${code}: refused`);
    assert.match(said, /^Error: cannot allocate/, `${code}: ${said}`);
    assert.ok(peak < 1000000, `${code}: refused having held ${peak} bytes`);
    assert.equal(open, 0, `${code}: the refusal gives back its reservation`);
  }
});

// (textfns.py, regex.py) A pattern whose work isn't bounded, or whose match could differ from R's, is refused, never
// handed to an engine: before any argument runs where the call shows it, and when it is reached otherwise. Loaded at
// its first call.
test("unproved regular expressions are refused, before any argument runs when the pattern is a constant", () => {
  const src = `
import json, sys
sys.path.append("lib")
import _rill
_rill.run_cases([["start", "paste(1)"]])
loaded = "_rill.textfns" in sys.modules
x = '{cat("ran"); "a"}'
now = ['grepl("(a+)\\\\\\\\1$", %s)' % x, 'sub("a?(ab)?", "\\\\\\\\1", %s)' % x, 'gsub("(a)\\\\\\\\1", "", %s)' % x, 'grep("(?>a|b)c", %s, perl = TRUE)' % x,
       'regexpr("(a+)+$", %s, perl = TRUE)' % x, 'gregexpr("\\\\\\\\b(a|ab)*", %s)' % x, 'strsplit(%s, "^(a*)*")' % x, 'sub("(.*?)-", "", %s, fixed = FALSE)' % x,
       'gsub("a++", "", %s, perl = TRUE)' % x, 'regexec("(a|ab)(c|bcd)", %s, ignore.case = TRUE)' % x,
       'grepl("a", %s, fixed = TRUE, useBytes = TRUE)' % x,
       'grepl("é", %s, ignore.case = TRUE)' % x, 'gsub("\\\\\\\\W{2}", "é", %s)' % x, 'grepl("[^B-b]", %s, ignore.case = TRUE)' % x, 'grepl("\\\\\\\\1(a)", %s)' % x,
       'regexec("a", %s, perl = TRUE)' % x, 'regexec("a", %s, perl = TRUE, fixed = TRUE)' % x,
       'grepl("a++", %s, perl = TRUE)' % x, 'grepl("(a)\\\\\\\\1", %s, ignore.case = FALSE)' % x,
       'sub("%s", "", %s)' % ("a" * 1464, x), 'grepl("%sa", %s)' % ("a|" * 900, x), 'sub("(%s)", "", %s)' % ("a" * 1400, x),
       'grepl("(?:(?:ab){255}){255}", %s, perl = TRUE)' % x, 'grepl("(?<=(?:(?:a{255}){255}){255})b", %s, perl = TRUE)' % x]
later = ['p <- "(a*)*c"; gsub(p, "\\\\\\\\1", %s)' % x, 'regexec("a", %s, perl = T)' % x, 'grepl("a++", %s, perl = T)' % x, 'grepl("(a)\\\\\\\\1", %s, ignore.case = F)' % x, 'grepl("(?=(?:a|a){30}c)", {cat("ran"); strrep("a", 40)}, perl = TRUE)',
         'gsub("([a-z]+[0-9])+", "\\\\\\\\1", {cat("ran"); strrep("x", 1e5)})', 'grepl("(a{255}){255}b", {cat("ran"); strrep("a", 1e6)})',
         'strsplit({cat("ran"); strrep("a", 63000)}, "^(.*[xy])?", perl = TRUE)', 'gsub("[ab]{1,60}\\\\\\\\b", "", {cat("ran"); strrep("a", 1e6)})',
         'gsub("a|a.*b", "-", {cat("ran"); strrep("a", 2e4)})', 'sub("(a|(a{255}){11})", "-", {cat("ran"); strrep("a", 3000)})',
         'sub("(b|c|cc)(b|c|cc)", "-", {cat("ran"); "bccc"})', 'strsplit({cat("ran"); "aaba"}, "(b|a.a?)a*")',
         'i <- TRUE; regexpr("(a)\\\\\\\\1", %s, ignore.case = i)' % x, 'strsplit(%s, c("b", "^(a*)*"))' % x + '; strsplit(c("a", "b"), c("b", "^(a*)*"))',
         'sub(paste0(strrep("(b|c|d|)", 100), "Q"), "\\\\\\\\1", {cat("ran"); rep("", 1e6)}, perl = TRUE)', 'f <- factor(rep("bb", 3), levels = c("bb", "é")); cat("ran"); grepl("\\\\\\\\W{2}", f)',
         'grepl("(a", {cat("ran"); factor(c("a", "a"))})', 'grep("(a", {cat("ran"); factor(c("a", "a"))}, perl = TRUE)']
print(json.dumps([loaded, _rill.run_cases([["now", c] for c in now] + [["later", c] for c in later])]))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const [loaded, rows] = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.equal(loaded, false, "textfns isn't loaded by a session that doesn't use it");
  assert.equal(rows.length, 43);
  for (const { id, stdout, stderr, status } of rows) {
    assert.match(stderr, /^Error: Sagebrush's R doesn't support \w+\(\) with [^\n]* yet\n$|^Error: Sagebrush's R doesn't support \w+\((useBytes|perl) = TRUE\) yet\n$/);
    assert.equal(status, 1);
    if (id === "now") assert.equal(stdout, "", stderr);
    else assert.match(stdout, /^ran/, stderr);
  }
});

// (textfns.py) Match data changed after regexpr() or gregexpr() made it is refused, never read as something else and
// never a Python error; regmatches() takes a logical invert only.
test("regmatches() refuses match data that isn't as regexpr() and gregexpr() give it", () => {
  const src = `
import json, sys
sys.path.append("lib")
import _rill
first = 'x <- "abcabc"; m <- regexpr("b", x); g <- gregexpr("b", x); '
rows = ['regmatches(x, m * NaN)', 'regmatches(x, m * Inf)', 'regmatches(x, m + 0.5)', 'regmatches(x, m + 2147483645)',
        'regmatches(x, m - 2L, invert = TRUE)', 'regmatches(x, list(g[[1]] * c(1, -1)))',
        'regmatches(x, list(g[[1]] * c(-0.5, 1)), invert = TRUE)', 'regmatches(x, list(g[[1]] * NaN))',
        'regmatches(x, list(6L - g[[1]]), invert = TRUE)', 'regmatches(x, list(6L - g[[1]]), invert = NA)',
        'regmatches(x, g, invert = 1L)', 'regmatches(x, m, invert = 0)',
        'regmatches(x, m * NaN) <- "z"', 'regmatches(x, list(g[[1]] * c(-0.5, 1))) <- "z"', 'regmatches(x, list(6L - g[[1]])) <- "z"',
        'regmatches(x, m, invert = 0) <- "z"']
print(json.dumps(_rill.run_cases([[r, first + r] for r in rows] + [["fine", first + 'regmatches(x, m + 1L)']])))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.equal(rows.length, 17);
  assert.equal(rows.pop().stdout, '[1] "c"\n');
  for (const { id, stdout, stderr, status } of rows) {
    assert.match(stderr, /^Error: Sagebrush's R doesn't support regmatches\(/, id);
    assert.deepEqual([stdout, status], ["", 1], id);
  }
});

test("§9: file reads use the session HOME and the working directory, and refuse unsupported destinations before effects", () => {
  const rows = py(String.raw`
import json, _rill
p = "rill-tests/files/data"
cases = [
    ("home", 'Sys.setenv(HOME = "' + p + '"); file.exists(c("~", "~/absent", NA_character_), "~/lines.txt"); readLines("~/lines.txt", 1)'),
    ("close", 'f <- file("unused"); close(f); tryCatch(readLines(f), error = function(e) conditionMessage(e))'),
    ("position", 'f <- file("' + p + '/numbers.txt", "r"); readLines(f, 1); scan(f, quiet = TRUE); readLines(f); close(f)'),
    ("partial", 'f <- file("' + p + '/short.txt", "r"); readLines(f, 1); readLines(f); readLines(f); close(f)'),
    ("missing", 'readLines("' + p + '/absent")'),
    ("directory", 'scan("' + p + '")'),
    ("fields", 'scan("' + p + '/fields.csv", what = "", sep = ",", quiet = TRUE)[1:3]'),
    ("write", 'file(cat("effect"), "w+")'),
    ("append", 'op <- "ab"; f <- file("unused", op)'),
    ("write-mode", 'f <- file("unused", "wb")'),
    ("encoding", 'readLines(cat("effect"), encoding = "latin1")'),
    ("conn-encoding", 'f <- file("unused", encoding = "latin1")'),
    ("fileEncoding", 'scan(cat("effect"), fileEncoding = "UTF-8")'),
    ("network", 'readLines("https://example.invalid/")'),
    ("stdin", 'readLines("stdin")'),
    ("clipboard", 'scan("clipboard")'),
    ("selection", 'file("X11_primary", "r")'),
    ("no-home", 'Sys.unsetenv("HOME"); file.exists("~/unused")'),
    ("empty-home", 'Sys.setenv(HOME = ""); file("~/unused")'),
    ("url-effect", 'readLines("file://unused", n = cat("effect"))'),
    ("scan-effect", 'scan("file://unused", what = cat("effect"))'),
    ("count-effect", 'readLines(cat("effect"), 1e10)'),
    ("write-effect", 'writeLines(cat("effect"), "unused", useBytes = FALSE)'),
    ("update-mode", 'f <- file("unused", "r+")'),
    ("path-output", 'writeLines("x", "file://unused")'),
]
for name in ("url", "pipe", "fifo", "gzfile", "bzfile", "xzfile", "zstdfile", "unz", "gzcon"):
    cases.append((name, name + '(cat("effect"))'))
print(json.dumps(_rill.run_cases(cases)))
`);
  const recorded = JSON.parse(readFileSync(join(ROOT, "rill-tests", "files", "test_3.out.json"), "utf8")).cases;
  for (const { id, status, stdout, stderr } of rows) {
    if (["home", "position", "partial", "fields", "close"].includes(id)) {
      assert.equal(status, 0, stderr);
      if (id === "close") assert.equal(stdout, '[1] "invalid connection"\n');
      if (id === "home") assert.equal(stdout, '[1]  TRUE FALSE FALSE  TRUE\n[1] "one"\n');
      if (id === "position") assert.equal(stdout, '[1] "1 2"\n[1]  3  4  5 NA\ncharacter(0)\n');
      if (id === "fields") assert.match(stdout, /"red,blue"\s+"snow"\s+""/);
      if (id === "partial") {
        assert.equal(stdout, '[1] "first"\n[1] "last"\ncharacter(0)\n');
        assert.equal(stderr.match(/incomplete final line found on 'rill-tests\/files\/data\/short.txt'/g)?.length, 1);
        assert.match(stderr, /In readLines\(f\) :/);
      } else assert.equal(stderr, "");
    } else {
      assert.equal(status, 1, id);
      assert.equal(stdout, "", id);
      if (id === "missing" || id === "directory") {
        const key = id === "missing" ? "file-read-missing" : "file-scan-dir";
        assert.equal(stderr, recorded.find((c: any) => c.id === key).stderr.replace(/Execution halted\n$/, ""));
      } else assert.match(stderr, /doesn't support/, id);
    }
  }
});

// Model the worker's PermissionError here too. web/test-shutil-worker.mjs exercises the actual switch.
test("§9: denied Rill writes raise R errors and leave files alone", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-denied-"));
  try {
    writeFileSync(join(dir, "x"), "keep");
    const rows = py(String.raw`
import json, _rill
from _rill import conns
attempts = []
def denied(path, *args):
    attempts.append(path)
    raise PermissionError(13, "Permission denied")
conns.os.open = conns.os.unlink = denied
rows = _rill.run_cases([
    ("create", 'writeLines("a", "made-by-rill")'),
    ("cat", 'cat("a", file = "made-by-rill")'),
    ("file", 'file("made-by-rill", "w")'),
    ("append", 'file("made-by-rill", "a")'),
    ("truncate", 'writeLines("a", "x")'),
    ("remove", 'file.remove("x")'),
    ("unlink", 'print(unlink("x"))'),
])
print(json.dumps([attempts, rows]))
`, dir);
    assert.deepEqual(rows[0], [...Array(4).fill("made-by-rill"), "x", "x", "x"]);
    for (const r of rows[1].slice(0, 5)) {
      assert.equal(r.status, 1, r.id);
      assert.equal(r.stdout, "", r.id);
      assert.match(r.stderr, /^Error(:| in .*) cannot open the connection.*Permission denied/s, r.id);
    }
    assert.equal(rows[1][5].stdout, "[1] FALSE\n");
    assert.match(rows[1][5].stderr, /cannot remove file.*Permission denied/);
    assert.equal(rows[1][6].stdout, "[1] 1\n");
    assert.deepEqual(readdirSync(dir), ["x"]);
    assert.equal(readFileSync(join(dir, "x"), "utf8"), "keep");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§9: regular file writes and removal use the Python file layer", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-files-"));
  try {
    const run = (src: string) => {
      const r = rill(src, dir);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stderr, "", src);
      return r.stdout;
    };
    const bytes = () => readFileSync(join(dir, "x"), "utf8");
    assert.equal(run('writeLines(c("a", NA, "🍋"), "x", sep = "|"); cat(1, 2, file = "x", append = TRUE, sep = "-")'), "");
    assert.equal(bytes(), "a|NA|🍋|1-2");
    assert.equal(run('cat("new", file = "x", append = FALSE); f <- file("x", "a"); writeLines("!", f); close(f)'), "");
    assert.equal(bytes(), "new!\n");
    assert.equal(run('f <- file("x", "w"); writeLines("é", f); cat("b", file = f); writeLines("c", f); close(f)'), "");
    assert.equal(bytes(), "é\nbc\n");
    assert.equal(run('writeLines(character(0), "x"); writeLines("z", file("y", "w")); writeLines("q", file("y", "a"))'), "");
    assert.equal(bytes(), "");
    assert.equal(readFileSync(join(dir, "y"), "utf8"), "z\nq\n");
    // Route the recorded console examples through temporary files and compare the same bytes.
    assert.equal(run('cat("a", sep = "\\n", file = file("y", "w")); cat("b\\n", file = file("y", "a"))'), "");
    assert.equal(readFileSync(join(dir, "y"), "utf8"), recorded("rill-tests/core/test_4.R")["cat-sep-newline-one"].stdout);
    assert.equal(run('writeLines(c("e1", "e2"), con = file("y", "w"))'), "");
    assert.equal(readFileSync(join(dir, "y"), "utf8"), recorded("rill-tests/files/test_2.R").writelines.stderr);
    assert.equal(run('f <- file("y", "w"); readLines("y"); writeLines("ok", f); close(f)'), "character(0)\n");
    assert.equal(readFileSync(join(dir, "y"), "utf8"), "ok\n");
    assert.equal(run('file.remove("x", "y"); print(unlink(c("x", "y")))'), "[1] TRUE TRUE\n[1] 0\n");
    assert.deepEqual(readdirSync(dir), []);
    assert.equal(run('cat("hello", file = "x"); print(unlink("x")); file.exists("x")'), "[1] 0\n[1] FALSE\n");
    assert.deepEqual(readdirSync(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (R makes tempdir() when it starts; Rill makes it at the first write into it, through the same file layer, private,
// and removes it at exit: only its own directory and the plain files in it)
test("§9: the session's temporary directory is made by the first write into it and removed at exit with the files the session wrote, never another's", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-tempdir-"));
  try {
    // (the CLI's os has no symlink: the linked fixture is made here)
    mkdirSync(join(dir, "fixture"));
    writeFileSync(join(dir, "target"), "keep");
    symlinkSync(join(dir, "target"), join(dir, "fixture", "link"));
    mkdirSync(join(dir, "out"));
    for (const name of ["dots", "dot", "slashes", "linked", "hard"]) writeFileSync(join(dir, "out", name), "keep\n");
    symlinkSync(join(dir, "out"), join(dir, "fixture", "folder"), "dir");
    linkSync(join(dir, "out", "hard"), join(dir, "fixture", "hard"));
    const got = py(String.raw`
import json, os, shutil, _rill
from _rill import paths
from _rill.eval import Session
out = []
def session(at=None):
    s = Session(out.append, out.append)
    if at:
        s.r_tempdir = at
    assert _rill._run(s, 'p <- tempfile(); q <- file.exists(c(tempdir(), p))', out.append) == 0
    d = s.r_tempdir
    assert s.globals["q"].data == [True, False] and not os.path.exists(d)
    return s, d
def write(s, code='writeLines("a", p)'):
    out.clear()
    return _rill._run(s, code, out.append)
leave = lambda s: paths._remove_tempdir(s.r_tempdir, s.r_tempdir_at, s.r_tempfiles)
res = {}
s, d = session()
assert write(s, 'writeLines("a", "elsewhere")') == 0 and not os.path.exists(d)
assert write(s) == 0
res["mode"] = oct(os.lstat(d).st_mode & 0o777)
assert write(s, 'cat("b\\n", file = p, append = TRUE); q <- tempfile(); writeLines("q", q); file.remove(q); writeLines("r", q)') == 0
leave(s)
res["removed"] = not os.path.lexists(d)
# a directory of that name that this session didn't make is neither used nor removed
s, d = session()
os.mkdir(d)
res["foreign"] = [write(s), os.listdir(d)]
os.rmdir(d)
# replaced since: left alone, whether the new directory and a file of the old name in it get the old inodes or not
res["replaced"] = []
for name in ("keep", None):
    for moved in (True, False):
        s, d = session()
        assert write(s) == 0
        p = s.globals["p"].data[0]
        if moved:
            os.rename(d, d + "-old")
        else:
            shutil.rmtree(d)
        os.mkdir(d)
        with open(d + "/keep" if name else p, "w") as f:
            f.write("a\n")
        leave(s)
        res["replaced"].append(len(os.listdir(d)))
        shutil.rmtree(d)
        if moved:
            shutil.rmtree(d + "-old")
# what others put in it stays: a file, a directory, a link and what it names, and a file of ours they changed
s, d = session(os.path.abspath("Rtmp"))
assert write(s) == 0
p = s.globals["p"].data[0]
os.mkdir(d + "/sub")
os.rename("fixture/link", d + "/link")
with open(p, "a") as f:
    f.write("changed")
leave(s)
res["kept"] = [sorted(x if x in ("sub", "link") else "p" for x in os.listdir(d)), open("target").read()]
os.unlink(d + "/link")
shutil.rmtree(d)
# a file outside is never the session's to remove, whatever its path says: there before or not, and whether that write
# made the directory (the first one does); a name in the directory is, however it is written
s, d = session(os.path.abspath("Rtmp"))
def append(path):
    return write(s, 'cat("more\\n", file = paste0(tempdir(), "%s"), append = TRUE)' % path)
status = [append("/../out/dots"), append("/../out/new"), append("/.././/out//dot"), append("//../out/slashes")]
os.rename("fixture/folder", d + "/folder")
os.rename("fixture/hard", d + "/hard")
status += [append("/folder/linked"), append("/folder/new2"), append("/hard")]
status += [append("/./a"), append("//b"), append("/../Rtmp/c"), append("/folder/../Rtmp/e")]
# made by another program, then only written to; and the session's own, changed by another program in between
with open(d + "/theirs", "w") as f:
    f.write("keep\n")
status += [append("/theirs"), append("/both")]
with open(d + "/both", "a") as f:
    f.write("theirs\n")
status += [append("/both")]
leave(s)
res["outside"] = [status, {x: open("out/" + x).read() for x in sorted(os.listdir("out"))}, sorted(os.listdir(d))]
os.unlink(d + "/folder")
shutil.rmtree(d)
# replaced, then written to: the new directory is another's, the new file in it the session's
s, d = session(os.path.abspath("Rtmp"))
assert write(s) == 0
shutil.rmtree(d)
os.mkdir(d)
assert write(s) == 0
leave(s)
res["adopted"] = os.path.isdir(d)
shutil.rmtree(d, ignore_errors=True)
# before the directory is made, a path that goes through it and out again isn't looked for (R's is there)
s, d = session()
res["early"] = [write(s, code % "paste0(tempdir(), '/../x')") for code in
                ["file.exists(%s)", "readLines(%s)", "file(%s, 'r')", "unlink(%s)", "file.remove(%s)"]]
res["early"].append(os.path.exists(d))
print(json.dumps(res))
`, dir);
    assert.deepEqual(got, { mode: "0o700", removed: true, foreign: [1, []], replaced: [1, 1, 1, 1], kept: [["link", "p", "sub"], "keep"],
      outside: [Array(14).fill(0), { dot: "keep\nmore\n", dots: "keep\nmore\n", hard: "keep\nmore\n", linked: "keep\nmore\n", new: "more\n", new2: "more\n", slashes: "keep\nmore\n" },
        ["both", "folder", "hard", "theirs"]],
      adopted: true, early: [1, 1, 1, 1, 1, false] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§9: recheck the opened file at each flush and close, refusing links and stale destinations; close touches no file", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-stale-"));
  try {
    mkdirSync(join(dir, "folder"));
    writeFileSync(join(dir, "folder", "keep"), "safe");
    symlinkSync("folder/keep", join(dir, "link"));
    symlinkSync("folder", join(dir, "parent"), "dir");
    const results = py(String.raw`
import json, os, _rill
from _rill.eval import Session
out = []
s = Session(out.append, out.append)
def run(code):
    out.clear()
    status = _rill._run(s, code, out.append)
    return [status, "".join(out)]
# A directory on the way may be a link, as for Python's open (macOS's /tmp is one): the same file is written, and
# its identity is still checked. The destination itself never is.
assert run('f <- file("parent/new", "w"); cat("in", file = f); close(f)') == [0, ""]
assert open("folder/new").read() == "in" and not os.path.islink("folder/new")
assert run('file.remove("parent/new")')[0] == 0 and not os.path.exists("folder/new")
for path in ["link", "folder"]:
    for code in ['cat(cat("effect"), file = "%s")', 'writeLines("x", "%s")', 'file.remove("%s")', 'unlink("%s")']:
        status, msg = run(code % path)
        assert status == 1 and msg.startswith("Error: Sagebrush's R doesn't support"), (code, msg)
assert run('unlink(c("folder/keep", "link"))')[0] == 1
failures = []
for mode in ["w", "a"]:
    for change in ["moved", "removed", "replaced", "recreated"]:
        assert run('f <- file("x", "' + mode + '"); writeLines("first", f)') == [0, ""]
        if change == "removed":
            os.unlink("x")
        elif change == "recreated":
            os.unlink("x")
            with open("x", "w") as other:
                other.write("keep")
            os.utime("x", (0, 0))
        elif change == "moved":
            os.rename("x", "moved")
        else:
            with open("other", "w") as other:
                other.write("keep")
            os.replace("other", "x")
        for code in ['writeLines("bad", f)', 'cat("bad", file = f)']:
            failures.append(run(code))
        # Closing has nothing left to write, so it touches no file (R 4.5.3: unlink(tmp); close(con) is no error).
        assert run('close(f)') == [0, ""]
        if change in ("replaced", "recreated"):
            assert open("x").read() == "keep"
            os.unlink("x")
        else:
            assert not os.path.exists("x")
        if change == "moved":
            assert open("moved").read() == "first\n"
            os.unlink("moved")
print(json.dumps(failures))
`, dir);
    assert.equal(results.length, 16);
    for (const [status, message] of results) {
      assert.equal(status, 1);
      assert.match(message, /error writing to connection/);
    }
    assert.equal(readFileSync(join(dir, "link"), "utf8"), "safe");
    assert.equal(readFileSync(join(dir, "parent", "keep"), "utf8"), "safe");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§8.5: output text and UTF-8 buffers stay within reservations, short writes and Stop release descriptors (measured)", () => {
  const src = String.raw`
import json, os, sys, tempfile, tracemalloc
sys.path.insert(0, "lib")
import _rill
from _rill import conns, mem
from _rill.eval import Session
from _rill.values import RVector
out = []
s = Session(out.append, out.append)
s.globals["wide"] = RVector("character", ["🍋" * 400000, "abc"])
reserved = 0
enter = mem.Reservation.__enter__
def spy(self):
    global reserved
    r = enter(self)
    reserved = max(reserved, mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
active, requests = set(), []
real_open, real_close, real_write = os.open, os.close, os.write
def opened(path, flags, mode):
    assert flags & os.O_NOFOLLOW and not active
    fd = real_open(path, flags, mode)
    requests.append(flags)
    active.add(fd)
    return fd
def closed(fd):
    active.remove(fd)
    real_close(fd)
def short(fd, data):
    assert fd in active and mem.open_bytes() >= len(data)
    return real_write(fd, data[:65536])
def stop(fd, data):
    raise KeyboardInterrupt()
def run(code, cap):
    global reserved
    reserved = 0
    out.clear()
    requests.clear()
    mem._allowance = lambda: (cap - mem.open_bytes(), None)
    tracemalloc.start()
    try:
        st = _rill._run(s, code, out.append)
        return st, tracemalloc.get_traced_memory()[1], reserved
    finally:
        tracemalloc.stop()
        assert not active and not mem.open_bytes()
ample = 32 << 20
rows = []
with tempfile.TemporaryDirectory() as d:
    os.chdir(d)
    conns.os.open, conns.os.close, conns.os.write = opened, closed, short
    try:
        for code in ['writeLines(wide, "x")', 'cat(wide, file = "x")']:
            for cap in [0, 2000000]:
                st, peak, charge = run(code, cap)
                assert st == 1 and "cannot allocate" in "".join(out) and not requests and not os.path.exists("x")
                if cap == 0:
                    assert peak < 1000000
            st, peak, charge = run(code, ample)
            assert st == 0 and len(requests) == 1 and os.stat("x").st_size >= 1600003
            rows.append([peak, charge])
            os.unlink("x")
        # A temporary file() passed directly to the writer must wait for both
        # reservations. Refusing either one preserves existing bytes and names.
        with open("keep", "wb") as f:
            f.write(b"original")
        for code in ['writeLines(wide, file("keep", "w"))', 'cat(wide, file = file("keep", "w"))',
                     'writeLines(con = (file("x", "a")), text = wide)', 'cat(wide, file = {file("x", "a")})']:
            for cap in [0, 2000000]:
                st, peak, charge = run(code, cap)
                assert st == 1 and "cannot allocate" in "".join(out) and not requests, (code, cap, requests)
                assert not os.path.exists("x")
                with open("keep", "rb") as f:
                    assert f.read() == b"original"
        assert run('f <- file("x", "w")', ample)[0] == 0 and len(requests) == 1
        conns.os.write = stop
        try:
            run('writeLines(wide, f)', ample)
            assert False
        except KeyboardInterrupt:
            pass
        conns.os.write = short
        assert run('cat("done", file = f)', ample)[0] == 0 and len(requests) == 1
        assert not requests[0] & (os.O_CREAT | os.O_TRUNC)
        assert run('close(f)', ample)[0] == 0 and not requests  # (nothing is left to write)
    finally:
        conns.os.open, conns.os.close, conns.os.write = real_open, real_close, real_write
print(json.dumps(rows))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [peak, charge] of JSON.parse(r.stdout)) assert.ok(peak > 3000000 && peak <= charge, `${peak} allocated, ${charge} reserved`);
});

test("§8.5: file reads reserve before open, bound short reads and release descriptors (measured)", () => {
  const src = String.raw`
import json, sys, tracemalloc
sys.path.insert(0, "lib")
import _rill
from _rill import conns, mem
from _rill.eval import Session
from _rill.values import RVector
from types import SimpleNamespace
out = []
s = Session(out.append, out.append)
s.globals["paths"] = RVector("character", [None] * 150000)
payload = b"1 2\n" * 30000
size = len(payload)
fds, requests = set(), []
def open_read(path, flags):
    global pos, held
    assert flags == conns.os.O_RDONLY | conns.os.O_NONBLOCK and not fds
    held = mem.open_bytes() >= size + 1  # (scan() first looks whether the file opens, and reads nothing then)
    pos = 0
    fds.add(42)
    return 42
def read(fd, count):
    global pos
    assert held and fd in fds and 0 < count <= size + 1 - pos
    requests.append(count)
    part = payload[pos:pos + min(count, 8191)]
    pos += len(part)
    return part
def info(_):
    return SimpleNamespace(st_mode=0o100644, st_size=size, st_dev=1, st_ino=1)
conns.os = SimpleNamespace(open=open_read, read=read, close=fds.remove, stat=info, fstat=info,
                           O_RDONLY=0, O_NONBLOCK=2048)
reserved = 0
enter = mem.Reservation.__enter__
def spy(self):
    global reserved
    result = enter(self)
    reserved = max(reserved, mem.open_bytes())
    return result
mem.Reservation.__enter__ = spy
def run(code, cap):
    global reserved
    mem._allowance = lambda: (cap - mem.open_bytes(), None)
    reserved = 0
    requests.clear()
    out.clear()
    tracemalloc.start()
    status = _rill._run(s, code, out.append)
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    assert not fds and not mem.open_bytes()
    return [status, peak, reserved, len(requests), "".join(out)]
ample = 256 << 20
# A lazy file uses the read gate anew on every call, even after a scan to EOF.
assert run('g <- file("data")', ample)[0] == 0 and not requests
for code in ['z <- readLines(g, 1)', 'z <- scan(g, quiet = TRUE)', 'z <- readLines(g, 1)']:
    assert run(code, ample)[0] == 0 and requests, code
assert run('f <- file("data", "r")', ample)[0] == 0 and requests
rows = {}
for code in ['z <- readLines(f)', 'z <- scan("data", quiet = TRUE)', 'z <- file.exists(paths)']:
    rows[code] = [run(code, 0), run(code, ample)]
    assert len(s.globals["z"].data) == (150000 if "exists" in code else 60000 if "scan" in code else 30000)
assert not any(s.globals["z"].data)
size = 2
growth = run('readLines("data")', ample)
assert growth[0] == 1 and "grew" in growth[-1] and requests == [3]
conns.os.fstat = lambda fd: SimpleNamespace(st_mode=0o010600)
assert run('readLines("data")', ample)[0] == 1 and not requests
conns.os.fstat = info
def denied(fd, count):
    raise PermissionError(13, "Permission denied")
conns.os.read = denied
assert "Permission denied" in run('readLines("data")', ample)[-1]
conns.os.read = read
for payload in [b"\x1f\x8b", b"BZh91AY&SY", b"\xfd7zXZ\0", b"\x28\xb5\x2f\xfd", b"\xff", b"a\0b"]:
    size = len(payload)
    status, _, _, _, err = run('scan("data")', ample)
    assert status == 1 and "doesn't support" in err
payload = b"\xef\xbb\xbfA\r\nB\rC\n"
size = len(payload)
assert run('readLines("data")', ample)[-1] == '[1] "A" "B" "C"\n'
# Exercise the same quoted fields as the recorded df/test_9 csv-quotes case. Compare
# the parsed values with those of read.csv, and the verbatim fields with readLines.
payload = b'"a,b",1\n"c""d",2\n"a\nb",1\n'
size = len(payload)
assert run('z <- scan("data", what = "", sep = ",", quiet = TRUE)', ample)[0] == 0
assert run(r'd <- read.csv(text = "x,y\n\"a,b\",1\n\"c\"\"d\",2\n\"a\nb\",1")$x', ample)[0] == 0
assert s.globals["z"].data[::2] == s.globals["d"].data
assert run(r'z <- scan("data", what = "", sep = "\n", quiet = TRUE)', ample)[0] == 0
assert run('d <- readLines("data")', ample)[0] == 0
assert s.globals["z"].data == s.globals["d"].data
# R 4.5.3 files/test_3, scan-sep-quotes and scan-quotes-more. Stress both
# many pieces in one field and many physical lines in one quoted piece.
def check_field(text, expected, stress=False, sep=","):
    global payload, size
    code = 'z <- scan(f, what = "", sep = "%s", quiet = TRUE)' % sep
    payload = (text + "\n").encode()
    size = len(payload)
    assert run('f <- file("data", "r")', ample)[0] == 0
    if stress:
        status, peak, _, _, err = run(code, 0)
        assert status == 1 and "cannot allocate" in err and peak < 1000000, (status, peak, err)
    status, peak, charge, _, err = run(code, ample)
    assert status == 0 and s.globals["z"].data == expected, err
    if stress:
        assert peak <= charge, (peak, charge)
    assert run('readLines(f)', ample)[-1] == "character(0)\n"
    assert run('close(f)', ample)[0] == 0
check_field('ab"cd",x', ["abcd", "x"])
check_field('"a\nb",c', ["a\nb", "c"])
check_field('λ"λ"' * 20000 + ',x', ["λλ" * 20000, "x"], True)
check_field("λ'λ'" * 20000 + ',x', ["λλ" * 20000, "x"], True)
span = 'a' + '\n' * 20000 + 'b'
check_field('"' + span + '",c', [span, "c"], True)
check_field('"' + span + '"c', [span, "c"], True, sep="")
print(json.dumps(rows))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [zero, ample]] of Object.entries<any>(JSON.parse(r.stdout))) {
    assert.equal(zero[0], 1, code);
    assert.match(zero[4], /cannot allocate/, code);
    assert.ok(zero[1] < 1000000 && zero[3] === 0, code + " refused before building or reading");
    assert.equal(ample[0], 0, ample[4]);
    assert.ok(ample[1] <= ample[2], code + " peak " + ample[1] + " reserved " + ample[2]);
    if (code.includes("scan")) assert.ok(ample[3] > 1, code + " continued a short read");
    else assert.equal(ample[3], 0, code + " needs no file data");
  }
});

// (#19681's review) text connections, writeLines and scan admit their whole result before building it, and a refused
// read leaves a connection's lines to be read again. Measured on the host's CPython.
test("§8.5: textConnection, writeLines and scan admit their peak first; a refused read consumes nothing (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
import _rill
from _rill import mem
from _rill.eval import Session
from _rill.values import RVector
out = []
s = Session(out.append, out.append)
_rill._run(s, 'nl <- paste(rep("\\\\n", 150000), collapse = ""); em <- rep("", 150000); cm <- paste(rep(",", 9000), collapse = ""); tc <- textConnection(rep("a", 9000)); tc2 <- textConnection(rep("1", 17000))', out.append)
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
def run(code, cap):
    mem._allowance = lambda: (cap, None)
    reserved[0] = 0
    del out[:]
    tracemalloc.start()
    st = _rill._run(s, code, out.append)
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    return [st, peak, reserved[0], mem.open_bytes(), "".join(out)]
res = {}
for code in ['z <- textConnection(nl)', 'writeLines(em, sep = "")', 'z <- scan(text = cm, sep = ",", what = "", quiet = TRUE)']:
    res[code + " zero"] = run(code, 0)
    res[code + " ample"] = run(code, 256 << 20)
# R 4.5.3 files/test_2 connection-edges, then stress both the split and BOM removal.
for prefix, n in [("\\ufeff", 1), ("", 100), ("\\ufeff", 100)]:
    first = "a" if n == 1 else "🍋" * 300000
    s.globals["input"] = RVector("character", [prefix + first + "\\r\\nb\\rc" * n])
    code = 'wide <- textConnection(input)'
    if n > 1:
        status, peak, _, balance, err = run(code, 0)
        assert status == 1 and "cannot allocate" in err and peak < 1000000 and balance == 0, (status, peak)
    status, peak, charge, balance, err = run(code, 256 << 20)
    assert status == balance == 0, err
    if n > 1:
        assert peak <= charge, (peak, charge)
    assert run('z <- readLines(wide)', 256 << 20)[0] == 0
    assert s.globals["z"].data == [first] + ["b", "c"] * n
res["readLines refused"] = run("z <- readLines(tc)", 0)
res["readLines retry"] = run("print(readLines(tc, 1))", 256 << 20)
res["scan refused"] = run("z <- scan(tc2, quiet = TRUE)", 0)
res["scan retry"] = run("print(readLines(tc2, 1))", 256 << 20)
print(json.dumps(res))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const res = JSON.parse(r.stdout.trim().split("\n").pop()!);
  for (const [key, [st, peak, reserved, open]] of Object.entries<any>(res)) {
    if (key.endsWith(" zero")) {
      assert.equal(st, 1, `${key}: refused`);
      assert.ok(peak < 1000000, `${key}: refused having held ${peak} bytes, before building the result`);
    } else if (key.endsWith(" ample")) {
      assert.equal(st, 0, `${key}: ran`);
      assert.ok(peak <= reserved, `${key}: allocated ${peak} bytes, reserved ${reserved}`);
    }
    assert.equal(open, 0, `${key}: nothing left open`);
  }
  assert.equal(res["readLines refused"][0], 1);
  assert.equal(res["readLines retry"][4], '[1] "a"\n', "the refused read left its lines to be read again");
  assert.equal(res["scan refused"][0], 1);
  assert.equal(res["scan retry"][4], '[1] "1"\n', "the refused scan left its lines to be read again");
});

// (#19486's review) the path functions admit their whole result before building it: ~ expanded to a long HOME, and
// patterns stored four bytes a character. Measured on the host's CPython.
test("§8.5: path.expand, basename, dirname and tempfile admit their whole result before building it (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
import _rill
from _rill import mem
from _rill.eval import Session
out = []
s = Session(lambda t: None, out.append)
_rill._run(s, 'Sys.setenv(HOME = paste(rep("x", 1024), collapse = "")); p <- rep("~/y", 2048); e <- rep(paste(rep("\\\\U1F600", 480), collapse = ""), 2048); invisible(basename("a"))', out.append)
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
res = {}
for code in ["z <- path.expand(p)", "z <- basename(p)", "z <- dirname(p)", "z <- tempfile(e)"]:
    for key, cap in (("zero", 0), ("ample", 64 << 20)):
        mem._allowance = lambda cap=cap: (cap, None)
        reserved[0] = 0
        tracemalloc.start()
        st = _rill._run(s, code, out.append)
        res[code + " " + key] = [st, tracemalloc.get_traced_memory()[1], reserved[0], mem.open_bytes()]
        tracemalloc.stop()
print(json.dumps(res))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const res = JSON.parse(r.stdout.trim().split("\n").pop()!);
  for (const [key, [st, peak, reserved, open]] of Object.entries<any>(res)) {
    if (key.endsWith(" zero")) {
      assert.equal(st, 1, `${key}: refused`);
      assert.ok(peak < 1000000, `${key}: refused having held ${peak} bytes, before building the result`);
    } else {
      assert.equal(st, 0, `${key}: ran`);
      assert.ok(peak <= reserved, `${key}: allocated ${peak} bytes, reserved ${reserved}`);
    }
    assert.equal(open, 0, `${key}: nothing left open`);
  }
});

test('§8.5: factor() indexes and labels, and formatC(format = "d"), stay within their reservations past dict growth points (measured)', () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
import _rill
from _rill import mem
from _rill.eval import Session
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
CODES = ["r <- factor(1L, levels = x, exclude = 0L)", "r <- factor(1L, levels = x)", "r <- factor(x, exclude = 0L)",
         "r <- factor(as.numeric(x), levels = x, exclude = FALSE)", "r <- factor(x, levels = as.numeric(x), exclude = 1 + 1e-15)"]
out = {"measured": {}, "boundary": {}, "capped": {}}
real_allowance = mem._allowance
def measure(setup, code, cap=None):
    o = []
    s = Session(o.append, o.append)
    # (the modules a first call imports aren't the operation's)
    _rill._run(s, 'w <- factor(1:2, labels = "a"); w <- formatC(1, format = "d")', o.append)
    _rill._run(s, setup, o.append)
    reserved[0] = 0
    if cap is not None:
        mem._allowance = lambda: (cap, None)
    tracemalloc.start()
    st = _rill._run(s, code, o.append)
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    mem._allowance = real_allowance
    return [st, peak, reserved[0], mem.open_bytes()]
# (a dict grows when it is two thirds full, holding its old table meanwhile: 10923, 21846, 43691 and 87382 entries are
# one past those points for 2^14 to 2^17 slots, where an entry costs most)
for n in (10923, 21846, 40000, 43691, 60000, 87382):
    for code in CODES:
        out["measured"]["%s, %d" % (code, n)] = measure("x <- seq_len(%d)" % n, code)
for n in (21846, 43691):
    setup = "x <- seq_len(%d); y <- x + 0.5; d <- rep(1L, %d)" % (n, n)
    for code in ("r <- factor(1L, levels = 1L, exclude = x)", "r <- factor(1L, levels = 1L, exclude = y)", "r <- factor(1L, levels = y)",
                 'r <- factor("1", levels = as.character(x))', "r <- factor(1L, levels = d, labels = x)"):
        out["measured"]["%s, %d" % (code, n)] = measure(setup, code)
# (one long label written once a level, duplicated or not, and formatC(format = "d") of doubles: under 1 MiB each is
# refused before its strings or a converted copy are built)
LABEL = 'x <- rep(1L, 2000); p <- paste(rep("a", 2000), collapse = "")'
for setup, code in ((LABEL, "r <- factor(1L, levels = x, labels = p)"), (LABEL, "r <- factor(1L, levels = 1:2000, labels = p)"),
                    ("x <- rep(1, 200000)", 'r <- formatC(x, format = "d")'),
                    ("x <- rep(c(1, Inf), 100000)", 'r <- formatC(x, format = "d")')):
    out["measured"][setup + "; " + code] = measure(setup, code)
    out["capped"][setup + "; " + code] = measure(setup, code, 1 << 20)
need = measure("x <- seq_len(40000)", CODES[0])[2]
for label, cap in (("at", need), ("short", need - 1)):
    o = []
    s = Session(o.append, o.append)
    _rill._run(s, "x <- seq_len(40000)", o.append)
    mem._allowance = lambda: (cap, None)
    st = _rill._run(s, CODES[0], o.append)
    mem._allowance = real_allowance
    out["boundary"][label] = [st, mem.open_bytes()]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout.trim().split("\n").pop()!);
  for (const [code, [st, peak, reserved, open]] of Object.entries<any>(out.measured)) {
    assert.equal(st, 0, `${code}: ran`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    assert.equal(open, 0, `${code}: nothing left open`);
  }
  for (const [code, [st, peak, , open]] of Object.entries<any>(out.capped)) {
    assert.equal(st, 1, `${code}: refused under 1 MiB`);
    assert.ok(peak < (code.includes("formatC") ? 100000 : 600000), `${code}: refused having held ${peak} bytes, before building the result`);
    assert.equal(open, 0, `${code}: refused, nothing left open`);
  }
  assert.deepEqual(out.boundary.at, [0, 0], "admitted at its reservation");
  assert.deepEqual(out.boundary.short, [1, 0], "refused one byte short, nothing left open");
});

test("§8.5: a factor's [(drop = TRUE) admits its whole peak before building (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
import _memguard
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
for code in ["f <- factor(seq_len(50000L))", "ii <- seq_len(50000L)", "g <- factor(rep(c('a', 'b'), 25000L))",
             "h <- factor(rep(c('a', 'b'), 75000L), levels = c('a', 'b', 'unused'))", "tiny <- factor(c('a', 'b'), levels = c('a', 'b', 'c'))"]:
    s.evaluate(parse(code)[0])
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
CODES = ["f[drop = TRUE]", "f[, drop = TRUE]", "f[ii, drop = TRUE]", "f[-1, drop = TRUE]", "f[ii > 10, drop = TRUE]", "g[drop = TRUE]",
         "h[, drop = TRUE]"]
out = {"measured": {}, "small": {}, "adequate": {}, "tiny": None, "error": None}
for code in CODES:
    reserved[0] = 0
    tracemalloc.start()
    s.evaluate(parse(code)[0])
    out["measured"][code] = [tracemalloc.get_traced_memory()[1], reserved[0], mem.open_bytes()]
    tracemalloc.stop()
for key, cap in (("small", 64 << 10), ("adequate", 32 << 20)):
    mem._allowance = lambda: (cap, None)
    for code in CODES[:3]:
        tracemalloc.start()
        try:
            r = s.evaluate(parse(code)[0])
            res = len(r.data)
        except _memguard.SagebrushMemoryError:
            res = "refused"
        out[key][code] = [res, tracemalloc.get_traced_memory()[1], mem.open_bytes()]
        tracemalloc.stop()
mem._allowance = lambda: (64 << 10, None)
r = s.evaluate(parse("tiny[2, drop = TRUE]")[0])
out["tiny"] = [r.data, r.attrs["levels"].data, mem.open_bytes()]
mem._allowance = lambda: (32 << 20, None)
try:
    s.evaluate(parse("f[c(-1, 2), drop = TRUE]")[0])
    out["error"] = ["no error", mem.open_bytes()]
except Exception as e:
    out["error"] = [type(e).__name__, mem.open_bytes()]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  for (const [code, [peak, reserved, open]] of Object.entries<any>(got.measured)) {
    assert.ok(peak > 300000, `${code}: the measure saw the result (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    assert.equal(open, 0, `${code}: nothing left open`);
  }
  for (const [code, [res, peak, open]] of Object.entries<any>(got.small)) {
    assert.equal(res, "refused", `${code} at 64 KiB`);
    assert.ok(peak < 64 << 10, `${code}: refused having held ${peak} bytes`);
    assert.equal(open, 0, `${code}: the refusal gives back its reservation`);
  }
  for (const [code, [res, , open]] of Object.entries<any>(got.adequate)) {
    assert.equal(res, 50000, `${code} at 32 MiB`);
    assert.equal(open, 0, `${code}: nothing left open`);
  }
  // (a small factor is admitted at 64 KiB; an error inside the reservation gives it back)
  assert.deepEqual(got.tiny, [[1], ["b"], 0]);
  assert.deepEqual(got.error, ["RError", 0]);
});

// (#3615, from #3572's review) pretty() admits before it builds, and finds x's range in one pass without a copy:
// at no allowance, the builtin and the graphics' pretty_vector refuse 40,001 values having held a few KB (building
// first held 1.6 MB); with x already made, length(pretty(x)) over 250,000 values holds a few KB (a copying scan
// held 8 MB). Measured on the host's CPython, whose tracemalloc counts every allocation.
test("§8.5: pretty() admits before building, and scans x's range without copying it (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
import _memguard
from _rill.eval import Session
from _rill.parse import parse
import _rill.pretty as P
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse("z <- c(1e6, 5e6)")[0])
s.evaluate(parse("x <- rep(1L, 250000L)")[0])
out = {}
def measure(key, f):
    tracemalloc.start()
    try:
        r = f()
        res = len(r.data) if hasattr(r, "data") else "admitted"
    except _memguard.SagebrushMemoryError:
        res = "refused"
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[key] = [res, peak]
measure("length(pretty(x))", lambda: s.evaluate(parse("length(pretty(x))")[0]))
mem._allowance = lambda: (0, None)
mem.SMALL_BYTES = 0
measure("pretty(z, n = 50000, min.n = 0)", lambda: s.evaluate(parse("pretty(z, n = 50000, min.n = 0)")[0]))
measure("pretty_vector(1e6, 5e6, n = 50000, min_n = 0)", lambda: P.pretty_vector(s, 1e6, 5e6, n=50000, min_n=0))
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.equal(got["length(pretty(x))"][0], 1, "length() gives one value");
  assert.equal(got["pretty(z, n = 50000, min.n = 0)"][0], "refused");
  assert.equal(got["pretty_vector(1e6, 5e6, n = 50000, min_n = 0)"][0], "refused");
  for (const [code, [, peak]] of Object.entries<any>(got)) assert.ok(peak < 64 * 1024, `${code}: held ${peak} bytes`);
});

// (review of lm) a logical predictor, which R expands into xFALSE and xTRUE columns as it does a factor, is refused
// in words (a vector, a data frame's column, through I()), never fitted as one numeric column; a logical response is
// fitted (rill-tests/stats/test_5.R#lm-logical-response)
test("lm() refuses a logical predictor", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-lm-"));
  try {
    for (const src of [
      "x <- c(TRUE, FALSE, TRUE, FALSE); y <- c(1, 2, 3, 4); lm(y ~ 0 + x)",
      "x <- c(FALSE, TRUE, FALSE, TRUE); y <- c(2, 3, 8, 10); lm(y ~ x)",
      "d <- data.frame(x = c(TRUE, FALSE, TRUE, FALSE), y = c(1, 2, 3, 4)); lm(y ~ x, data = d)",
    ]) {
      const r = rill(src, dir);
      assert.equal(r.stdout, "", src);
      assert.equal(r.stderr, "Error: Sagebrush's R doesn't support lm() with a logical predictor (its columns come with model.matrix) yet\n", src);
    }
    const ok = rill("y <- c(TRUE, FALSE, TRUE, TRUE); x <- c(1, 2, 3, 5); lm(y ~ x)$coefficients", dir);
    assert.equal(ok.stderr, "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The residuals of a least squares fit are orthogonal to the fitted values, so the model's sum of squares is both the
// fitted values' about their mean and the total less the residuals'.  In doubles the two part: a rounding error e in the
// fitted values moves the first by up to 2 |e| times the root of the (small) model sum, the second by up to 2 |e| times
// the root of the (large) residual sum.  At an R squared of 1e-11 the difference keeps some 4 digits, the sum 10
// (_explained in lib/_rill/lm.py).  The reference is the exact least squares fit of the same doubles.
test("summary() of an lm() fit keeps a tiny R squared: the model's sum of squares is the fitted values' own", () => {
  const src = `
import json, sys
sys.path.insert(0, "lib")
from fractions import Fraction
import _rill
x = [(-1.0) ** k for k in range(12)]
y = [5 + 3 * e + 1e-5 * a for a, e in zip(x, [1, -1, -1, 1] * 3)]
c = lambda v: "c(%s)" % ", ".join(map(repr, v))
r = _rill.run_cases([["a", "x <- %s; y <- %s; s <- summary(lm(y ~ x)); cat(sprintf('%%.17g', c(s$r.squared, s$adj.r.squared, s$fstatistic[[1]])))" % (c(x), c(y))]])[0]
assert r["status"] == 0, r["stderr"]
X, Y, n = list(map(Fraction, x)), list(map(Fraction, y)), 12
mx, my = sum(X) / n, sum(Y) / n
model = sum((a - mx) * (b - my) for a, b in zip(X, Y)) ** 2 / sum((a - mx) ** 2 for a in X)
total = sum((b - my) ** 2 for b in Y)
rest = total - model
exact = [model / total, 1 - rest * (n - 1) / (total * (n - 2)), model * (n - 2) / rest]
print(json.dumps([float(exact[0])] + [float(abs(Fraction(float(g)) / e - 1)) for g, e in zip(r["stdout"].split(), exact, strict=True)]))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const [size, r2, adjusted, f] = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.ok(size > 1e-12 && size < 1e-10, `the exact R squared is ${size}`);
  assert.ok(r2 < 1e-8, `R squared is off by ${r2} of itself`);
  assert.ok(adjusted < 1e-14, `the adjusted R squared is off by ${adjusted} of itself`);
  assert.ok(f < 1e-8, `F is off by ${f} of itself`);
});

// (the three numbers are the doubles nearest their exact values for the fitted values and residuals the fit gives:
// _explained in lib/_rill/lm.py, design/rill.md section 14)
test("summary() of an lm() fit: R squared, adjusted R squared and F are correctly rounded", () => {
  const src = `
import random, sys
sys.path.insert(0, "lib")
from fractions import Fraction
import _rill
rnd = random.Random(2)
c = lambda v: "c(%s)" % ", ".join(map(repr, v))
fits, programs = [], []
for k in range(60):
    n, scale = rnd.randint(4, 12), 10.0 ** rnd.choice([0, 0, 3, -5, 100, -100, 200, -200])
    x, y = [rnd.uniform(-5, 5) for _ in range(n)], [scale * rnd.gauss(0, 1) for _ in range(n)]
    origin = k % 3 == 0
    fits.append((n, origin))
    programs.append([str(k), "x <- %s; y <- %s; m <- lm(y ~ %sx); s <- summary(m); cat(sprintf('%%.17g', c(s$r.squared, s$adj.r.squared, s$fstatistic[[1]], m$fitted.values, m$residuals)))" % (c(x), c(y), "0 + " if origin else "")])
for (n, origin), r in zip(fits, _rill.run_cases(programs), strict=True):
    assert r["status"] == 0, r["stderr"]
    v = list(map(float, r["stdout"].split()))
    f, e = list(map(Fraction, v[3:3 + n])), list(map(Fraction, v[3 + n:]))
    mean = 0 if origin else sum(f) / n
    model, rest = sum((a - mean) ** 2 for a in f), sum(a * a for a in e)
    left = n - (1 if origin else 2)
    r2 = model / (model + rest)
    want = [r2, 1 - (1 - r2) * Fraction(n - (0 if origin else 1), left), model * left / rest]
    assert v[:3] == list(map(float, want)), (n, origin, v[:3], list(map(float, want)))
print("ok")
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "ok\n");
});

// (review of #23808) each exponent among the products and the weights has a sum of its own, a dictionary's entry: with
// every exponent of the doubles there the peak stays within what weighted.mean() reserved
test("§8.5: weighted.mean() reserves its peak, sums by exponent included (measured)", () => {
  const src = `
import sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem, weighted
from _rill.eval import Session
from _rill.parse import parse
from _rill.values import RVector
s = Session(lambda t: None, lambda t: None)
powers = [2.0 ** e for e in range(-1074, 1023)]
calls = {w: parse(w)[0] for w in ("weighted.mean(x, w)", "weighted.mean(x)")}
kept, real = [], mem.reserve
def reserve(*a, **k):
    kept.append(real(*a, **k))
    return kept[-1]
def run(n, call):
    more = powers + [2 * p for p in powers]
    s.globals["x"] = RVector("double", [powers[i % len(powers)] for i in range(n)])
    s.globals["w"] = RVector("double", [more[i % len(more)] for i in range(n)])
    kept.clear()
    tracemalloc.start()
    s.evaluate(calls[call])
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    return peak, max(r.nbytes for r in kept)
mem.reserve = reserve
for call in calls:
    run(30000, call)
    for n in (300, 1000, 2100, 4200, 5500, 20000):
        peak, held = run(n, call)
        assert peak <= held + 16384, (call, n, peak, held)
print("ok")
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "ok\n");
});

// weighted.mean() is the double nearest the exact mean of its doubles (lib/_rill/weighted.py): random lists, wide ranges
// among them, against rational arithmetic
test("weighted.mean() is the exact mean, rounded once", () => {
  const src = `
import random, sys
sys.path.insert(0, "lib")
from fractions import Fraction
from _rill.weighted import weighted_mean
rnd = random.Random(1)
kinds = [lambda: rnd.uniform(-1, 1), lambda: float(rnd.randint(-5, 5)), lambda: rnd.gauss(0, 1) * 10.0 ** rnd.randint(-150, 150),
         lambda: rnd.randint(-9, 9) * 5e-324, lambda: rnd.choice([0.1, 0.2, 0.3, -0.3])]
done = 0
for _ in range(3000):
    f, g, k = rnd.choice(kinds), rnd.choice(kinds), rnd.randint(1, 12)
    xs, ws = [f() for _ in range(k)], [g() for _ in range(k)]
    top = sum((Fraction(x) * Fraction(w) for x, w in zip(xs, ws)), Fraction(0))
    total = sum(map(Fraction, ws))
    if not top or not total or any(abs(x * w) == float("inf") for x, w in zip(xs, ws)):
        continue
    assert weighted_mean(xs, ws) == float(top / total), (xs, ws)
    done += 1
print(done)
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Number(r.stdout) > 2000, r.stdout);
});

// (review of lm) the design matrix is built inside lm's reservation, never before it: on a 3000-row fit the
// measured peak, the design, the QR's working copy and the fit included, stays within what was reserved
test("§8.5: lm() builds its design inside its reservation (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse("x <- as.double(1:3000)")[0])
s.evaluate(parse("y <- x * 2 + (x %% 7)")[0])
s.evaluate(parse("lm(y ~ x)")[0])
reserved, before = [0], [None]
real_enter = mem.Reservation.__enter__
def spy(self):
    held = tracemalloc.get_traced_memory()[0]
    r = real_enter(self)
    if mem.open_bytes() > reserved[0]:
        # (what was already allocated when the largest reservation, lm's own, opened)
        reserved[0], before[0] = mem.open_bytes(), held
    return r
mem.Reservation.__enter__ = spy
tracemalloc.start()
s.evaluate(parse("m <- lm(y ~ x)")[0])
peak = tracemalloc.get_traced_memory()[1]
tracemalloc.stop()
print(json.dumps([peak, reserved[0], before[0]]))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const [peak, reserved, before] = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.ok(peak > 100000, `the measure saw the fit (${peak})`);
  assert.ok(peak <= reserved, `lm allocated ${peak} bytes, reserved ${reserved}`);
  // (admission first: when lm's reservation opens, nothing near the 3000-row design is allocated yet)
  assert.ok(before < 50000, `lm held ${before} bytes when its reservation opened`);
});

// (review of rank: the boundary test checks admission against the reservation, not what is allocated) rank, sort and
// order of strings: their measured peak, collation keys included, stays within their reservation (many short
// strings, two string keys, long strings; on the host's CPython, whose tracemalloc counts every allocation)
test("§8.5: rank, sort and order of strings stay within their reservation (collation keys measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
for code in ['x <- rep("a", 50000L)', 'e <- rep("", 50000L)', 'y1 <- rep(c("b", "a", "b", "B"), 12500L)', 'y2 <- rep(c("B", "b", "b", "a"), 12500L)',
             'w <- rep(c("%s", "%s"), 50L)' % ("a" * 2000, "b" * 2000), 'one <- "%s"' % ("a" * 600000),
             'two <- c("%s", "%s")' % ("a" * 400000, "b" * 200000), 'owt <- c("%s", "%s")' % ("b" * 200000, "a" * 400000)]:
    s.evaluate(parse(code)[0])
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
for code in ['rank(x, ties.method = "first")', 'rank(x)', 'sort(x)', 'order(x)', 'order(y1, y2)', 'rank(w)', 'sort(w)',
             'order(e)', 'sort(e)', 'rank(e)', 'rank(one, ties.method = "first")', 'sort(one)', 'order(one)',
             'sort(two)', 'sort(owt)', 'order(two, owt)']:
    reserved[0] = 0
    tracemalloc.start()
    s.evaluate(parse(code)[0])
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[code] = [peak, reserved[0]]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [peak, reserved]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(peak > 400000, `${code}: the measure saw the keys (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
  }
});

// (review of rank: the sort without keys, where their reservation doesn't fit) rank, sort and order of two strings of
// 2,000,000 characters under a 2,000,000-byte allowance: compared without keys, a chunk at a time, within the
// reservation (on the host's CPython, whose tracemalloc counts every allocation), and the ranks are R's
test("§8.5: rank, sort and order of strings without their keys stay within their reservation", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse('x <- c("%s", "%s", rep("a", 4094L))' % ("a" * 2000000, "b" * 2000000))[0])
s.evaluate(parse('o <- c("%s", "%s")' % ("b" * 2000000, "a" * 2000000))[0])
# (review: one long string among NAs, checked but never compared)
s.evaluate(parse('one <- c("%s", NA, NA)' % ("a" * 3000000))[0])
# (vecops.py, imported at the first call, compiled outside the measure)
for code in ("rank('a')", "sort('a')", "order('a')"):
    s.evaluate(parse(code)[0])
mem._allowance = lambda: (max(0, 2000000 - mem._open[0]), None)
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
for code in ['r <- rank(x)', 'r <- sort(x)', 'r <- order(x)', 'r <- rank(o)', 'r <- sort(o)', 'r <- order(o, o)',
             'r <- sort(one)', 'r <- rank(one)']:
    reserved[0] = 0
    tracemalloc.start()
    s.evaluate(parse(code)[0])
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[code] = [peak, reserved[0]]
ranks = s.evaluate(parse('rank(x)[1:4]')[0]).data
print(json.dumps({"peaks": out, "ranks": ranks}))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  for (const [code, [peak, reserved]] of Object.entries<any>(got.peaks)) {
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
  }
  assert.deepEqual(got.ranks, [4095, 4096, 2047.5, 2047.5]);
});

// (review of #3121: selected columns' names made unique are new text) a 2,500-character name selected 8,192 times
// under a 2 MiB allowance: d[, j, drop = TRUE]'s one-row list and d[, j]'s frame would make about 20 MB of names,
// refused before any is made; a few repeats are admitted within their reservation (on the host's CPython, whose
// tracemalloc counts every allocation), named as R names them
test("§8.5: d[, j] reserves the names it makes unique before making them", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse('d <- read.csv(text = c("%s", "7"))' % ("a" * 2500))[0])
mem._allowance = lambda: (max(0, (2 << 20) - mem._open[0]), None)
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
loaded = []
# (the attributes' module, which the first value with names loads, imported before measuring)
import _rill.marks
for code in ['r <- d[, rep(1L, 8192), drop = TRUE]', 'r <- d[, rep(1L, 8192)]', 'r <- d[rep(1L, 8192)]',
             'r <- d[, rep(1L, 3), drop = TRUE]', 'r <- d[, rep(1L, 3)]', 'r <- d[1, rep(1L, 3), drop = TRUE]']:
    reserved[0] = 0
    # (no module may be first imported inside the measured window: its import is memory no reservation counts,
    # and whether it happens there depends on what ran before, #4231's track/r report)
    before = set(sys.modules)
    tracemalloc.start()
    try:
        s.evaluate(parse(code)[0])
        names = list(s.lookup("r").attrs["names"].data)
        out[code] = ["admitted", [len(n) for n in names], names[0] == names[1]]
    except Exception as e:
        out[code] = ["refused", type(e).__name__]
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[code].append(peak <= max(reserved[0], 1 << 16))
    loaded += sorted(set(sys.modules) - before)
out["loaded"] = loaded
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  for (const code of ["r <- d[, rep(1L, 8192), drop = TRUE]", "r <- d[, rep(1L, 8192)]", "r <- d[rep(1L, 8192)]"]) {
    assert.deepEqual(got[code], ["refused", "SagebrushMemoryError", true], code);
  }
  assert.deepEqual(got["r <- d[, rep(1L, 3), drop = TRUE]"], ["admitted", [2500, 2502, 2502], false, true]);
  assert.deepEqual(got["r <- d[, rep(1L, 3)]"], ["admitted", [2500, 2502, 2502], false, true]);
  assert.deepEqual(got["r <- d[1, rep(1L, 3), drop = TRUE]"], ["admitted", [2500, 2500, 2500], true, true]);
  assert.deepEqual(got.loaded, [], "modules first imported inside a measured window");
});

// (review of rank: inputs well below the fixed cap are admitted, #3223's ruling) one long string among 882,999 NAs,
// sorted, ranked and ordered under the 256 MiB cap that applies where the host's memory can't be measured: each is
// admitted with R's result, its sort keys charged for the one element that has one; and its measured peak (on the
// host's CPython, whose tracemalloc counts every allocation) is well under the cap
test("§8.5: sorts mostly of NA are admitted under the fixed cap (keys charged for the elements keyed)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse('x <- c("%s", rep(NA_character_, 882999L))' % ("a" * 5000))[0])
# (review: logical NAs, each charged no more than a logical key, as before)
s.evaluate(parse("l <- rep(NA, 4200000L)")[0])
s.evaluate(parse("k <- rep(NA, 3100000L)")[0])
# (review: a named one, whose names are a slot each in the result)
s.evaluate(parse("v <- rep(c(v = NA), 1400000L)")[0])
mem._allowance = lambda: (None, "no memory figure")
out = {}
for code in ["length(sort(x))", "length(rank(x))", "length(order(x))", "length(sort(l))", "length(order(k, na.last = NA))",
             "length(sort(v))"]:
    tracemalloc.start()
    v = s.evaluate(parse(code)[0])
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[code] = [v.data[0], peak / mem.UNMEASURED_OPERATION_BYTES]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.deepEqual(got["length(sort(x))"][0], 1);
  assert.deepEqual(got["length(rank(x))"][0], 883000);
  assert.deepEqual(got["length(order(x))"][0], 883000);
  assert.deepEqual(got["length(sort(l))"][0], 0);
  assert.deepEqual(got["length(order(k, na.last = NA))"][0], 0);
  assert.deepEqual(got["length(sort(v))"][0], 0);
  for (const [code, [, share]] of Object.entries<any>(got)) {
    // (each admitted with R's result; the review's largest, 4,200,000 NAs, peaks at 63% of the cap)
    assert.ok(share < 0.75, `${code}: measured at ${share} of the cap`);
  }
});

// (review of rank: logical vectors, whose keys are smaller than the integers their positions hold) rank, order and
// sort of logicals, with and without NA, stay within their reservations (on the host's CPython, whose tracemalloc
// counts every allocation)
test("§8.5: sorts of logicals stay within their reservation (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse("x <- c(rep(TRUE, 87382L), rep(NA, 16000L))")[0])
s.evaluate(parse("y <- rep(NA, 100000L)")[0])
s.evaluate(parse("z <- rep(c(TRUE, FALSE), 60000L)")[0])
# (review: rank's keys in a dict, at the size where they take the most, 174,764)
s.evaluate(parse("f <- c(rep(FALSE, 174763L), NA)")[0])
s.evaluate(parse("t <- rep(c(TRUE, FALSE), 131072L)")[0])
mem._allowance = lambda: (1 << 40, None)
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
for code in ['r <- rank(x, ties.method = "first")', "r <- rank(x)", "r <- rank(z)", "r <- order(y)", "r <- order(x)",
             "r <- sort(x)", "r <- sort(y, na.last = TRUE)", "r <- rank(y)", 'r <- rank(f, na.last = NA, ties.method = "last")',
             'r <- rank(f, ties.method = "first")', "r <- order(t)", "r <- sort(t)"]:
    reserved[0] = 0
    tracemalloc.start()
    s.evaluate(parse(code)[0])
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out[code] = [peak, reserved[0]]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [peak, reserved]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
  }
});

test("§8.5: each builtin reserves its whole peak first: admitted at the boundary, refused one byte short", () => {
  const got = py(`
import json
from _rill import mem
from _rill.collate import KEY_CALL_BYTES, key_bytes
from _rill.eval import Session, RError, NotSupported
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse("x <- 1:50")[0])
s.evaluate(parse("y <- 51:100")[0])
s.evaluate(parse("z <- x + 0.5")[0])
s.evaluate(parse("zc <- complex(real = x, imaginary = z)")[0])
s.evaluate(parse("w <- c(a = z)")[0])
s.evaluate(parse("j <- 50:1")[0])
s.evaluate(parse("t10 <- 1:10")[0])
s.evaluate(parse("t100 <- 1:100")[0])
s.evaluate(parse("dz <- data.frame(a = z)")[0])
# (review) one element with an empty name: c() names it by the tag itself, so only the name's slots are reserved
s.evaluate(parse("e1 <- 1L")[0])
s.evaluate(parse('names(e1) <- ""')[0])
s.evaluate(parse('u4 <- "\\U0001F642"')[0])
s.evaluate(parse('nq <- c("ab", NA)')[0])
# (review: the tags in the peak, their widths, and one leaf's peak) lists to print: a 1,003-character non-syntactic tag over a short leaf, and three equal
# leaves (built here, so their own reservations aren't the peak measured)
TAGL = chr(96) + "t " * 501 + "t" + chr(96)
s.evaluate(parse("lt <- list(%s = 1)" % TAGL)[0])
s.evaluate(parse("lz <- list(z, z, z)")[0])
s.evaluate(parse('ch <- c("b", "a")')[0])
# (review: long strings' collation keys, beyond their elements)
s.evaluate(parse('lch <- c("%s", "%s")' % ("b" * 1000, "a" * 1000))[0])
# (review: one long string among NAs, never compared; and among empty strings, compared only with them)
s.evaluate(parse('lna <- c("%s", NA, NA)' % ("a" * 5000))[0])
s.evaluate(parse('lem <- c("%s", "", "")' % ("a" * 5000))[0])
s.evaluate(parse("cz <- complex(real = z, imaginary = 1)")[0])
s.evaluate(parse("e0 <- integer(0)")[0])
s.evaluate(parse("d <- data.frame(x, z)")[0])
s.evaluate(parse("jc <- c(2, 1)")[0])
s.evaluate(parse("fz <- factor(x)")[0])
s.evaluate(parse("dfn <- data.frame(a = x, row.names = j)")[0])
s.evaluate(parse('lo <- c("a", paste(rep("b", 1000), collapse = ""))')[0])
s.evaluate(parse('cm <- c("a", paste(rep("\u0301", 200), collapse = ""))')[0])
s.evaluate(parse("dfz <- data.frame(fz)")[0])
s.evaluate(parse('fx <- factor(rep(c("a", "b"), 25))')[0])
s.evaluate(parse("mx <- matrix(x, 5)")[0])
s.evaluate(parse('mn <- matrix(x, 5, dimnames = list(c("a", "b", "c", "d", "e"), NULL))')[0])
s.evaluate(parse("sp <- matrix(c(4, 1, 0, 1, 3, 1, 0, 1, 2), 3)")[0])
s.evaluate(parse('dn <- matrix(1:9, 3, dimnames = list(c("a", "b", "c"), c("a", "b", "c")))')[0])
s.evaluate(parse("ff <- factor(x)")[0])
s.evaluate(parse("lx <- x > 25")[0])
s.evaluate(parse("xa <- x")[0])
s.evaluate(parse("xb <- x")[0])
s.evaluate(parse("wa <- w")[0])
s.evaluate(parse("fxz <- y ~ x + z")[0])
s.evaluate(parse("tx <- table(x)")[0])
s.evaluate(parse("txd <- tx / 1")[0])
mem.SMALL_BYTES = 0
cases = {
  "1:100": 100 * 32,
  "c(x, y)": 100 * 32 + 50 * 32,
  "x + y": 50 * 32 * 3,
  'x == "a"': 50 * 8 + 50 * 136 + 136,
  "-x": 50 * 32 * 2,
  "!x": 50 * 8 * 2,
  "x & y": 50 * 8 * 3,
  # (cat: the element strings, the output and its separators, and the join's pieces: an element and a separator
  # each, and the newline's slot, PIECE_BYTES each, and the list's and output's headers, JOIN_BYTES)
  "cat(x)": 50 * 136 + 24 * 50 + 50 + 10 * (50 + 50 + 1) + 128,
  # (a zero-length argument writes its separator alone: one more separator's text and piece, 51 in all)
  "cat(x, character(0))": 50 * 136 + 24 * 50 + 51 + 10 * (50 + 51 + 1) + 128,
  # (a 4-byte sep widens the whole output, its separators too: 4 bytes for each element character and each sep)
  "cat(x, sep = u4)": 50 * 136 + 4 * (24 * 50 + 50) + 10 * (50 + 50 + 1) + 128,
  # (an NA element prints as NA: its two characters are in the output)
  "cat(nq)": 2 * 136 + (2 + 2) + 2 + 10 * (2 + 2 + 1) + 128,
  "print(x)": 50 * 136 + 24 * 50 + 2 * (50 * (24 + 1) + 50 * len("[50] ")),
  # (the test review's M5) doubles at their own cost: the result and both operands coerced
  "z + z": 50 * 64 * 3,
  "x + 0.5": 50 * 64 + 50 * 64 + 64,
  "-z": 50 * 64 * 2,
  "z < 1": 50 * 8 + 50 * 64 + 64,
  # A1.2's classes (the hardening review): a constructor; a coercion; [ (positions, result: max(length(x), length(i)) each);
  # c() with names (result, the largest coerced operand, names); a complex constructor (result and both parts);
  # an elementwise test; a named [ (positions, result, names)
  "numeric(50)": 50 * 64,
  "as.character(x)": 50 * 136,
  "x[j]": 50 * 32 * 2,
  # (the correctness review's #999 SEC 1) c()'s names: n strings, one argument's list of them, and 4 bytes for each character of a
  # name built from a tag (tag1 ... tag50: 50 tags and 91 digits; T.a1 ... T.a50: 50 tags, 50 dots and w's
  # names, 141 characters)
  "c(a = x)": 50 * 32 * 2 + 50 * 136 * 2 + 4 * (50 + 91),
  # (review) with use.names = FALSE no names are built, so none are reserved
  "c(a = x, use.names = FALSE)": 50 * 32 * 2,
  "c(aaaa = e1)": 32 * 2 + 136 * 2,
  "complex(50)": 50 * 128 + 50 * 64 * 2,
  "is.na(z)": 50 * 8,
  "w[x]": 50 * 64 + 50 * 32 + 50 * 136,
  # (review) cut: the codes, the numbers as doubles, the k + 1 breaks and three strings for each of the k labels
  # (the label and its two ends), all before any of them is built (a number of breaks, and breaks given)
  "cut(z, 4)": 50 * 32 + 50 * 64 + 5 * 64 + 3 * 4 * 136,
  "cut(z, c(0, 10, 20, 60))": 50 * 32 + 50 * 64 + 4 * 64 + 3 * 3 * 136,
  # (#3580's review) array: its whole peak in one reservation: each extent (an integer and its conversion, a
  # double), the values, and the dimnames' strings made from numbers (here 50 of them)
  "array(x, 50, list(x))": (32 + 64) + 50 * 32 + 50 * 136,
  "array(x, c(5, 10))": 2 * (32 + 64) + 50 * 32,
  # (#3572's review) pretty: its 7 values only (0 to 60), x's range found in one pass in constant space;
  # .pretty: l, u and n; with bounds = FALSE ns, nu, unit and n; nclass.Sturges: its count
  "pretty(z)": 7 * 64,
  # (an integer result, 1000 to 1050 by 10: the 6 values built as doubles under their reservation, then their
  # integer copy beside them; c()'s own reservation has closed by then)
  "pretty(c(1001, 1050))": 6 * 64 + 6 * 32,
  ".pretty(z)": 2 * 64 + 32,
  ".pretty(z, bounds = FALSE)": 3 * 64 + 32,
  "nclass.Sturges(z)": 64,
  # a list's print: the largest leaf's layout (as print(x) of it) and its longest tag, built then written with its
  # newline; the tag $ and the quoted t t ... t is 1,006 characters, [[k]] 5; three equal leaves are one leaf's peak, not three
  "print(lt)": 136 + 24 + 2 * (1 * (24 + 1) + 1 * len("[1] ")) + 2 * (1006 + 1),
  "print(lz)": 50 * 136 + 24 * 50 + 2 * (50 * (24 + 1) + 50 * len("[50] ")) + 2 * (5 + 1),
  # (#2321's review, item 8) seq, rep and the summaries, one case for each branch: the result (and its
  # names) is the whole peak, reserved before anything is built; the summaries stream their arguments, and a
  # trimmed mean adds its sorted copy
  "seq(1, 50, by = 1)": 50 * 64,
  "seq(1L, 50L, by = 1L)": 50 * 32,
  "seq(-1e308, 1e308, by = 1e307)": 21 * 64,
  "seq(1, 2, length.out = 50)": 50 * 64,
  "seq(1L, 50L, length.out = 50L)": 50 * 32,
  "seq(-1e308, 1e308, length.out = 50)": 50 * 64,
  "seq(TRUE, TRUE, length.out = 50)": 50 * 8,
  "seq(1L, by = 2L, length.out = 50L)": 50 * 32,
  "seq(to = 50, length.out = 50)": 50 * 64,
  "seq(by = 2, length.out = 50)": 50 * 64,
  "seq_len(50)": 50 * 32,
  "seq(x)": 50 * 32,
  "rep(x, 2)": 100 * 32,
  "rep(x, times = x)": 1275 * 32,
  "rep(x, each = 2, length.out = 75)": 75 * 32,
  "rep(w, 2)": 100 * 64 + 100 * 136,
  "rep(e0, length.out = 50)": 50 * 32,
  "rep_len(x, 75)": 75 * 32,
  "rev(w)": 50 * 64 + 50 * 136,
  # (B04) a factor's levels and class, copied: its 2 levels and "factor"
  "rep(fx, 2)": 100 * 32 + 3 * 136,
  "rep_len(fx, 75)": 75 * 32 + 3 * 136,
  "rev(fx)": 50 * 32 + 3 * 136,
  "sum(x)": 64,
  "sum(z)": 64,
  "sum(cz)": 128,
  "prod(z)": 64,
  "max(x)": 32,
  "min(z)": 64,
  "max(ch)": 136,
  "max(x, ch)": 136,
  "mean(z)": 64,
  "mean(cz)": 128,
  "mean(z, trim = 0.1)": 50 * 64 + 64,
  "mean(z, trim = 0.5)": 50 * 64 + 64,
  # (data frames) data.frame: every column at n cells and the factors' codes; d[j, ]: the picked rows' positions,
  # their cells and row names, bounded by the frame's rows; head: its index, then the selection (the larger);
  # (and the selected columns' positions, also before they're computed)
  # print: a string per cell, row name and column name, their escaped bounds, and the laid-out lines, twice
  "data.frame(x, z)": 50 * 2 * 136 + 50 * 32 + 2 * 8 + 2 * 136,
  "d[j, ]": 50 * 2 * 136 + 50 * 32 + 50 * 136 + 2 * 32,
  "head(d)": 50 * 2 * 136 + 50 * 32 + 50 * 136 + 2 * 32 + 2 * 6 * 32,
  "print(d)": (100 + 50 + 2) * 136 + (10 * 91 + 10 * 2 + 24 * 50 * 2) + 2 * (51 * (2 * 20 + 2 * (1 + 24))),
  # (review) d[jc], one index: the column positions, the result's column list and names, before any is built, and a
  # bound on the names made unique (tables and result, an element each; text of 1 character, a dot and 1 digit);
  # data.frame and head of a factor: its 50 levels copied, a reference each
  "d[jc]": 2 * 8 + 2 * 32 + 2 * 136 + 2 * (3 * 136 + 4 * (1 + 1 + 1)),
  "data.frame(fz)": 50 * 136 + 50 * 32 + 50 * 8 + 8 + 136,
  "head(fz, 1)": 32 + 32 + 50 * 8,
  # (head of no rows: the same reserved selection, bounded by the frame's rows, not a copy outside it)
  "head(d, 0)": 50 * 2 * 136 + 50 * 32 + 50 * 136 + 2 * 32,
  # (a nested frame with row names of its own, 50:1: shared as they are, integer, so nothing beyond the columns,
  # #14728; R 4.5.3 keeps them integer)
  "data.frame(dfn)": 50 * 136 + 50 * 32 + 8 + 136,
  # (#3106) the column list and names are reserved whatever the rows: two columns of no rows
  "data.frame(e0, e0)": 2 * 8 + 2 * 136,
  # (tests review) head and tail hold their k positions and index through the selection: head(d, 50) is both;
  # dfz[j, ] copies the factor column's 50 levels, a reference each
  "head(d, 50)": 50 * 2 * 136 + 50 * 32 + 50 * 136 + 2 * 32 + 2 * 50 * 32,
  "dfz[j, ]": 50 * 136 + 50 * 32 + 50 * 136 + 32 + 50 * 8,
  # (#2509's review) matrices, admitted before any copy: t of a vector; matrix(); cbind/rbind (the result, its
  # lines staged, the widest operand coerced, a label per line); %*% (the result and both operands as doubles);
  # crossprod (the transposed copy, then the product)
  "t(x)": 50 * 32,
  # (the dim family) dim of a matrix: its two extents, a fresh integer vector
  "dim(mx)": 2 * 32,
  # (str) its reservation is made before any line is built: a line per value, bounded by its type's budget (64
  # words, then 10 values of 24 characters and a space each), and each tag
  "str(z)": 136 + 2 * (64 + 10 * 25),
  "str(d)": 3 * 136 + 2 * (64 + 2 * (10 * 1) + 2 * (3 + 4 + 1) + 2 * (64 + 10 * 25)),
  # (a top-level string too long for the budget is left out unescaped: the line is bounded by the budget, here
  # 80 - 5 - len("chr [1:2] ") = 65, and the first value, here 1 character, escaped)
  "str(lo)": 136 + 2 * (64 + 65 + (2 + 10 * 1) + 4),
  # (a string of 200 combining marks has no width, so the budget admits it: its escaped length is counted, not
  # its width, and the 15 characters of "| __truncated__" a string that long might get)
  "str(cm)": 136 + 2 * (64 + 65 + 4 + (2 + 10 * 1) + (2 + 10 * 200 + 15)),
  # (table of one factor: each element's level string and index, and the counts, bounded by one per element and
  # NA's; two factors reserve their counts once their levels are known, a peak in two steps this pin doesn't
  # describe.  print of a one-way table: base._print_need of its counts under the levels as names (50 counts at
  # 24, and 9 one- and 41 two-character names at ten times their length; 2 rows of 50 at 25, each with a
  # 5-character label, held twice), two strings more, and its factor's name at ten times its length and a
  # newline, twice)
  "table(x)": 50 * 136 + 50 * 32 + 51 * 32,
  # (prop.table: the result, the totals and two integers a cell, its margin's slices; with them the division's own:
  # its result and each operand as doubles, the whole's total being one; arithmetic on a table: the result and each
  # operand as doubles, as for any vector)
  "prop.table(tx)": 2 * 50 * 64 + 2 * 50 * 32 + 2 * 50 * 64 + 64,
  "prop.table(txd, 1)": 2 * 50 * 64 + 2 * 50 * 32 + 3 * 50 * 64,
  "tx / 2": 50 * 64 * 2 + 64,
  "print(tx)": (100 + 2) * 136 + (50 * 24 + 10 * (9 + 2 * 41)) + 2 * (2 * 50 * 25 + 50 * 5) + 2 * (10 * 1 + 1),
  # (the default gap is already in the layout bound; a larger gap adds two held rows' separators/padding)
  "print(tx, print.gap=2)": (100 + 2) * 136 + (50 * 24 + 10 * (9 + 2 * 41)) + 2 * (2 * 50 * 25 + 50 * 5) + 2 * (10 * 1 + 1) + 2 * (50 + 50),
  "matrix(x, 5)": 50 * 32,
  "cbind(x, x)": 100 * 32 * 2 + 50 * 32 + 2 * 136,
  "rbind(x, x)": 100 * 32 * 2 + 50 * 32 + 2 * 136,
  "x %*% x": 64 + 50 * 64 * 2,
  "crossprod(x)": 64 + 50 * 64 * 2,
  # print of a 5 x 10 matrix: a string per cell, row label and column head; the cells' bound, the heads ([,1]
  # ... [,10]: 41 characters) and the row labels ([5,] is 4); the laid-out lines held twice, 6 lines each of the
  # row label once per column block (at most 10), the 10 columns at 24 + 1 and their 10 separators
  "print(mx)": 65 * 136 + 50 * 24 + 41 + 5 * 4 + 2 * (6 * (4 * 10 + 10 * 25 + 10)),
  # (row names: each up to ten times its one character, so the label width is 10)
  "print(mn)": 65 * 136 + 50 * 24 + 41 + 5 * 10 + 2 * (6 * (10 * 10 + 10 * 25 + 10)),
  # solve, det, chol, chol2inv and diag on a 3 x 3 matrix: the result and every array copy (solve: a, its inverse
  # and b's array; det: a and the factorization's copy; chol: three n x n working copies; chol2inv: the block,
  # R's inverse and its array)
  "solve(sp)": 9 * 64 * 4,
  "det(sp)": 64 + 9 * 64 * 2,
  "chol(sp)": 9 * 64 * 4,
  "chol2inv(sp)": 9 * 64 * 4,
  "diag(sp)": 3 * 64,
  # (a named diagonal: the values and their names, reserved before the names are compared)
  "diag(dn)": 3 * 32 + 3 * 136,
  # (#2607's follow-up) the distributions: the result and each argument's copy as floats, reserved before any
  # copy (a default argument is one value)
  "dnorm(z)": (50 + 50 + 1 + 1) * 64,
  "pnorm(x, y)": (50 + 50 + 50 + 1) * 64,
  "qexp(z)": (50 + 50 + 1) * 64,
  # (outer's "*": the product matrix, its whole peak; another FUN holds both extended operands' reservation while
  # FUN admits its own against what is left, a peak in two steps this one-reservation pin doesn't describe)
  "outer(x, y)": 2500 * 64,
  # (the binomial and Poisson: the same reservation; their tails are summed as they are made, so hold nothing)
  "pbinom(x, 60, 0.5)": (50 + 50 + 1 + 1) * 64,
  # the descriptive statistics: the result and a sorted copy of x as floats (quantile and summary: their names'
  # strings too; fivenum of a named vector, its five names)
  "median(z)": 64 + 50 * 64,
  "quantile(z)": 5 * 64 + 50 * 64 + 5 * 136,
  # (var, sd, cov and cor: their numbers' exact integers too, stats.INTEGER_BYTES each)
  "var(z)": 64 + 50 * 88,
  "sd(z)": 64 + 50 * 88,
  "fivenum(w)": 5 * 64 + 50 * 64 + 5 * 136,
  "IQR(z)": 64 + 50 * 64,
  "mad(z)": 64 + 50 * 64,
  "summary(z)": 7 * 64 + 50 * 64 + 7 * 136,
  # (summary of a data frame: one column's copy as floats at a time, and nine cell strings a column)
  "summary(dz)": 50 * 64 + 9 * 136,
  # (cor and cov: the result, and both vectors' copies as floats and exact integers)
  "cor(x, z)": 64 + 100 * 88,
  "cov(x, z)": 64 + 100 * 88,
  # (lm: the design, response and fit as floats, three copies of each of the n x (p + 2) values, and the QR's reflections)
  "lm(z ~ x)": (2 + 4 * 4) * 50 * 64,
  "dpois(x, y)": (50 + 50 + 50) * 64,
  # (Re and Im: the doubles they return)
  "Im(x)": 50 * 64,
  # (complex sum and mean: the one result; their parts are streamed, nothing proportional to the input held)
  "sum(zc)": 128,
  "mean(zc)": 128,
  "qpois(z / 51, y)": (50 + 50 + 50) * 64,
  # (a factor rate: R's NA of the factor's length, made inside the same reservation)
  "dexp(z, rate = ff)": (50 + 50 + 50) * 64,
  # the elementary mathematical functions (mathfn.py): the doubles they return, a double copy of an integer or
  # logical operand (or base, or digits), and round's and signif's digits as integers
  "sqrt(z)": 50 * 64,
  "sqrt(x)": 50 * 64 * 2,
  "floor(w)": 50 * 64,
  "log(z)": 50 * 64,
  "log(x, 3)": 50 * 64 * 2,
  "log(z, t10)": 50 * 64 + 10 * 64,
  "round(z, 2)": 50 * 64 + 32,
  "round(x)": 50 * 64 * 2 + 32,
  "signif(z, t10)": 50 * 64 + 10 * 64 + 10 * 32,
  "diag(3)": 9 * 64,
  "diag(x)": 2500 * 32,
  # the vector operations and replacement, one case for each branch: the result and its names, and the copies
  # each holds while it works (the next difference, coerced operands and the table's index, positions and sort
  # keys); a replacement's target keeps its size, so both runs reserve the same
  "which(lx)": 25 * 32,
  "which.max(z)": 32,
  "which.max(w)": 32 + 136,
  # (range of one vector reads it in place: the two values at a string each, and min()'s or max()'s one double)
  "range(z)": 2 * 136 + 64,
  "cumsum(z)": 50 * 64,
  "cumsum(x)": 50 * 32,
  "cumprod(x)": 50 * 64,
  "cummax(w)": 50 * 64 + 50 * 136,
  "diff(z)": 50 * 64 * 2,
  "diff(w)": 50 * 64 * 2 + 49 * 136,
  "diff(x, lag = 2, differences = 2)": 50 * 32 * 2,
  "match(x, y)": 50 * 32 * 4,
  "x %in% y": 50 * 8 + 50 * 32 * 3,
  "duplicated(x)": 50 * 8 + 50 * 32,
  "unique(x)": 50 * 32 * 2 + 50 * 8,
  "any(lx)": 8,
  "all(lx)": 8,
  "sort(z)": 50 * 64 + 50 * 32 + 50 * 64,
  # (the result's names are w's own strings, a slot each)
  "sort(w)": 50 * 64 + 50 * 32 + 50 * 64 + 50 * 8,
  "order(z)": 50 * 32 * 2 + 50 * 64,
  "order(x, y)": 50 * 32 * 2 + 50 * 32 * 2,
  # (rank: the ranks as built and as returned, the positions and those kept, the keys, and the names twice; the
  # strings' collation keys as Sorting admits them, so what must fit is without their characters)
  "rank(z)": 50 * 64 * 2 + 50 * 32 * 2 + 50 * 64,
  'rank(x, ties.method = "min")': 50 * 32 * 2 + 50 * 32 * 2 + 50 * 32,
  "rank(w)": 50 * 64 * 2 + 50 * 32 * 2 + 50 * 64 + 50 * 136 * 2,
  # (short strings' keys, which take less than comparing without them, are held; two strings of 1,000 characters
  # are sorted without their keys, which take more: the check's and the comparisons' working set, KEY_CALL_BYTES +
  # 10 * 1000)
  "rank(ch)": 2 * 64 * 2 + 2 * 32 * 2 + 2 * 136 + key_bytes(["b", "a"]),
  "rank(lch)": 2 * 64 * 2 + 2 * 32 * 2 + 2 * 136 + KEY_CALL_BYTES + 10 * 1000,
  "sort(lch)": 2 * 136 + 2 * 32 + 2 * 136 + KEY_CALL_BYTES + 10 * 1000,
  "order(lch, lch)": 2 * 32 + 2 * 32 + 2 * 136 * 2 + KEY_CALL_BYTES + 10 * 1000,
  # (one string, never compared: its check's piece, 10 bytes a character of 1,024; two empty strings beside a long
  # one: the check's too, more than comparing an empty string with the long one's chunk)
  # (and a sort key for each element but NA, one here, and an integer's worth for each NA)
  "sort(lna)": 3 * 136 + 3 * 32 + 1 * 136 + 2 * 32 + KEY_CALL_BYTES + 10 * 1024,
  "sort(lem)": 3 * 136 + 3 * 32 + 3 * 136 + KEY_CALL_BYTES + 10 * 1024,
  # (strings: the sort keys are the strings' collation keys, held as character elements; the keys' own characters
  # are reserved too when that fits, else comparisons build keys two at a time, so what must fit is without them)
  "sort(ch)": 2 * 136 + 2 * 32 + 2 * 136 + key_bytes(["b", "a"]),
  "order(ch)": 2 * 32 * 2 + 2 * 136 + key_bytes(["b", "a"]),
  "xa[j] <- 0L": 50 * 32 + 50 * 32 + 32,
  "xa[[3]] <- 7L": 50 * 32 + 50 * 32 + 32,
  'wa["a1"] <- 1': 51 * 64 + 50 * 32 + 64 + 51 * 32 + 51 * 136,
  "names(xb) <- ch": 50 * 136,
  # (the incomparables' keys, held with the rest)
  "unique(x, incomparables = y)": 50 * 32 * 3 + 50 * 8,
  "duplicated(x, incomparables = y)": 50 * 8 + 50 * 32 * 2,
  # (incomparables disjoint from x: a value among two or more of them is refused before any reservation, vecops.py)
  "match(x, y, incomparables = y)": 50 * 32 * 6,
  # read.csv(text =): its fields' strings and its columns, bounded by the text's separators and newlines, plus one
  # (4 here), and its staging: four bytes per character (7) four times, 72 per field, and 32 per cell (2 records
  # by 2 columns)
  'read.csv(text = "a,b\\n1,2")': 4 * 64 + 4 * 136 + 4 * 4 * 7 + 72 * 4 + 32 * 2 * 2,
  # all.equal: its messages' strings, the comparisons streaming without copies (ls() isn't pinned here: its result
  # and sort keys follow this session's names, which every new setup line above would change)
  "all.equal(x, y)": 136,
  "all.equal(ch, x)": 3 * 136,
  # with(): its environment's names and bindings, one per column of the data, held while expr runs (d has 2)
  "with(d, 1)": 2 * 136,
  # (df$name <- value: the new column list and names, one slot and string more than d's; a value recycled to the
  # rows, its copy.  Last, as they change d)
  "d$x <- x": 3 * 8 + 3 * 136,
  "d$x <- 1L": 50 * 32 + 3 * 8 + 3 * 136,
  # (NULL removes a column: the list and names without it, bounded by d's two, reserved even for a name d lacks,
  # which leaves d as it is)
  "d$nope <- NULL": 2 * 8 + 2 * 136,
  # (aggregate, in two steps: first the groups (each row's combined key, at most a double; the rows sorted and the
  # groups' starts, an index each; the vector's codes and its tables of distinct values, aggregate.TABLE_ROW_BYTES
  # a row), then, the larger, FUN's results: 50 groups of one row, each result's value (at most a string), its
  # coerced copy (at most a double) and three slots, the sorted rows and starts still held, one group's rows of the
  # widest column, and the grouping column,
  # and aggregate.RESULT_BYTES for the value FUN returns)
  "aggregate(x, list(j), length)": 50 * 136 + 50 * 64 + 150 * 8 + 100 * 32 + 50 * 32 + 50 * 32 + 50 * 256,
  "aggregate(z ~ j, FUN = length)": 50 * 136 + 50 * 64 + 150 * 8 + 100 * 32 + 50 * 64 + 50 * 32 + 50 * 256,
  # (merge: two columns' plan, a slot and merge._PLAN_BYTES each, no new names; the 100 rows of both sides: their key
  # columns, the keys and the joined texts at a string each, and 6 integers a row; then the result, 50 rows of at most
  # two columns, the key column twice, 5 integers a row, and two strings for each of the two columns)
  "merge(dz, dz)": 2 * 8 + 2 * 512 + 100 * 3 * 136 + 6 * 100 * 32 + 50 * 2 * 136 + 50 * 2 * 136 + 5 * 50 * 32 + 4 * 136,
}
TAG = "t" * 1001
cases["c(%s = x)" % TAG] = 50 * 32 * 2 + 50 * 136 * 2 + 4 * (50 * 1001 + 91)
cases["c(%s = w)" % TAG] = 50 * 64 * 2 + 50 * 136 * 2 + 4 * (50 * 1002 + 141)
# (the test review's #999 TESTS row 4) the digits' decades: a1 ... a10 has 9 + 2 = 11 digits; a1 ... a100 has 9 + 180 + 3 = 192
cases["c(a = t10)"] = 10 * 32 * 2 + 10 * 136 * 2 + 4 * (10 + 11)
cases["c(a = t100)"] = 100 * 32 * 2 + 100 * 136 * 2 + 4 * (100 + 192)
# (formulas) class: its strings; inherits(which = TRUE): a position per class asked for; all.vars: a string, and two
# slots (its stack and the set of names seen), per part of the formula (7: the call, its ~, y, the call x + z, its +, x, z)
cases["class(mx)"] = 2 * 136
cases["inherits(x, ch, TRUE)"] = 2 * 32
cases["all.vars(fxz)"] = 7 * 136 + 2 * 7 * 8
# (I: its copy of x, classed)
cases["I(x)"] = 50 * 32
# (outer: what the operation's own outer reservations hold when a further one is asked for, merge()'s alone)
# (outer: what the operation's own outer reservations hold when a further one is asked for, prop.table()'s)
peak, outer = [0], [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    outer[0] = mem.open_bytes()
    r = real_enter(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
for src, want in cases.items():
    peak[0] = 0
    mem._allowance = lambda: (want - mem.open_bytes(), None)
    s.evaluate(parse(src)[0])
    at = peak[0]
    mem._allowance = lambda: (want - 1 - mem.open_bytes(), None)
    try:
        s.evaluate(parse(src)[0])
        short = "admitted"
    except _memguard.SagebrushMemoryError as e:
        short = [outer[0] + e.need_bytes, outer[0] + e.limit_bytes]
    out[src] = [want, at, short, mem.open_bytes()]
# (review: rank reserves before it builds anything from x: a refused rank has built no NA flags, only counted the
# elements it keys in one pass over z's 50, its keys being charged for those alone)
import _rill.vecops as vecops
tested = [0]
real_is_na = vecops._is_na
def counting(e):
    tested[0] += 1
    return real_is_na(e)
vecops._is_na = counting
mem._allowance = lambda: (-1 - mem.open_bytes(), None)
try:
    s.evaluate(parse("rank(z)")[0])
    guard = "admitted"
except _memguard.SagebrushMemoryError:
    guard = tested[0]
vecops._is_na = real_is_na
print(json.dumps({"peaks": out, "rankGuard": guard}))
`);
  for (const [src, [want, at, short, open]] of Object.entries<any>(got.peaks)) {
    assert.equal(at, want, `${src}: the whole peak reserved (${at} of ${want})`);
    assert.deepEqual(short, [want, want - 1], `${src}: refused one byte short`);
    assert.equal(open, 0, `${src}: nothing left reserved`);
  }
  assert.ok(got.rankGuard !== "admitted" && got.rankGuard <= 50, `rank refused after one pass at most (${got.rankGuard} tests)`);
});

// (the SEC and Codex reviews of #3354) read.csv's measured peak stays within its reservation, taken before the text is
// joined or split: one long quoted field of "" fragments, wide characters, text vectors of many short elements, and
// short records under a wide header (their NA cells reserved before the columns are built), and missing elements
// (read as the line NA); one byte
// short, it is refused before it builds anything, with nothing left reserved
test("§8.5: read.csv's measured peak stays within its reservation, and a refusal comes before the join", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
from _rill.values import RVector
import _rill.readcsv as C
import _memguard
L = 200000
s = Session(lambda t: None, lambda t: None)
s.globals["quoted"] = RVector("character", ["x,y", '"' + 'ab""' * (L // 4) + '",1'])
s.globals["wide"] = RVector("character", ["x", '"' + "\\U0001F642" * (L // 2) + '"'])
s.globals["many"] = RVector("character", ["x"] + ["1.5"] * (L // 2))
s.globals["pairs"] = RVector("character", ["a,b"] + ["xy,zw"] * (L // 4))
# (the Codex review: short records filled with NA cells the separators don't count)
s.globals["ragged"] = RVector("character", [",".join("c%d" % k for k in range(500))] + ["1"] * 500)
# (the Codex review of #8031: missing elements, read as the line NA, are not copied before the reservation)
s.globals["missing"] = RVector("character", ["x"] + [None] * (L // 2))
s.globals["mixed"] = RVector("character", ["a,b"] + [None, "xy,zw"] * (L // 8))
mem.SMALL_BYTES = 0
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
real = C.ENTRIES["read.csv"]
peak = [0]
def measured(sess, call, args):
    tracemalloc.start()
    try:
        return real(sess, call, args)
    finally:
        peak[0] = tracemalloc.get_traced_memory()[1]
        tracemalloc.stop()
C.ENTRIES["read.csv"] = measured
out = {}
for v in ["quoted", "wide", "many", "pairs", "ragged", "missing", "mixed"]:
    code = "d <- read.csv(text = %s)" % v
    reserved[0] = peak[0] = 0
    s.evaluate(parse(code)[0])
    at, big = reserved[0], peak[0]
    mem._allowance = lambda: (at - 1 - mem.open_bytes(), None)
    peak[0] = 0
    s.globals.pop("d")
    try:
        s.evaluate(parse(code)[0])
        short = "admitted"
    except _memguard.SagebrushMemoryError as e:
        short = [e.need_bytes, e.limit_bytes]
    out[v] = [big, at, short, peak[0], "d" in s.globals, mem.open_bytes()]
    mem._allowance = lambda: (None, "no memory figure")
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [v, [peak, reserved, short, refusedPeak, made, open]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(peak > 400000, `${v}: the measure saw the text (${peak})`);
    assert.ok(peak <= reserved, `${v}: allocated ${peak} bytes, reserved ${reserved}`);
    assert.deepEqual(short, [reserved, reserved - 1], `${v}: refused one byte short`);
    assert.ok(refusedPeak < 20000, `${v}: refused before the join (${refusedPeak} bytes)`);
    assert.equal(made, false, `${v}: nothing assigned`);
    assert.equal(open, 0, `${v}: nothing left reserved`);
  }
});

// (the Codex review's review of #3337) ls() and rm() on a fixed session of 1,000 names: each reserves its whole peak before it
// copies a name (ls: its result and their sort keys; rm: the combined vector of names R builds), admitted at the
// boundary, and refused one byte short with the session unchanged: rm removes nothing it was refused
test("§8.5: ls() and rm() reserve before they copy or remove a name: admitted at the boundary, refused one byte short", () => {
  const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
for i in range(1000):
    s.globals["v%d" % i] = s.values["pi"]
s.evaluate(parse("nm <- ls()")[0])
mem.SMALL_BYTES = 0
cases = {"ls()": 1001 * 136 * 2, "rm(v1, v2, list = c('v10', 'v100'))": 4 * 136, "rm(list = nm)": 1000 * 136}
out = {}
for src, want in cases.items():
    before = sorted(s.globals)
    mem._allowance = lambda: (want - 1 - mem.open_bytes(), None)
    try:
        s.evaluate(parse(src)[0])
        short = "admitted"
    except _memguard.SagebrushMemoryError as e:
        short = [e.need_bytes, e.limit_bytes]
    unchanged = sorted(s.globals) == before
    mem._allowance = lambda: (want - mem.open_bytes(), None)
    s.evaluate(parse(src)[0])
    out[src] = [short, unchanged, len(s.globals), mem.open_bytes()]
    mem._allowance = lambda: (None, "no memory figure")
print(json.dumps(out))
`);
  assert.deepEqual(got, {
    "ls()": [[1001 * 136 * 2, 1001 * 136 * 2 - 1], true, 1001, 0],
    "rm(v1, v2, list = c('v10', 'v100'))": [[4 * 136, 4 * 136 - 1], true, 997, 0],
    "rm(list = nm)": [[1000 * 136, 1000 * 136 - 1], true, 1, 0],
  });
});

// (the correctness review's R2 residual) print pads every element to the widest: one long string among short ones must be reserved
// for the padded layout, not the strings' own lengths; and a string of control characters prints four characters
// for each (the test review's R7b: "\001" prints as "\001")
for (const [what, long] of [["plain", '"a" * 1000'], ["escaped", '"\\\\001" * 250'], ["supplementary", '"\\\\U0001fffe" * 100']]) {
  test(`§8.5: print reserves its padded layout: a skewed-width vector's output fits its reservation (${what})`, () => {
    const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
out = []
s = Session(out.append, out.append)
src = 'c("' + ${long} + '", ' + ", ".join(['"b"'] * 99) + ')'
s.evaluate(parse("x <- " + src)[0])
mem.SMALL_BYTES = 0
peak = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
mem._allowance = lambda: (10 ** 9, None)
s.evaluate(parse("print(x)")[0])
print(json.dumps({"peak": peak[0], "printed": len("".join(out))}))
    `);
    assert.ok(got.printed > 100000, `the layout pads every row (${got.printed} characters)`);
    assert.ok(got.peak >= 2 * got.printed + 100 * 136, `reserved ${got.peak} for ${got.printed} characters of output, held twice, and 100 element strings`);
  });
}

test("§8.5: wrapped tables reserve repeated factor headings and row padding before writing", () => {
  const got = py(`
import json
import _memguard
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
out = []
s = Session(out.append, out.append)
s.evaluate(parse('rn <- paste(rep("R",30000),collapse="")')[0])
s.evaluate(parse('cn <- paste(rep("C",30000),collapse="")')[0])
s.evaluate(parse('t <- table(rep(c("a","b"),50), 1:100, dnn=c(rn,cn))')[0])
expr = parse('print(t,width=10)')[0]
mem.SMALL_BYTES = 0
peak = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
mem._allowance = lambda: (1500000, None)
refused = False
try:
    s.evaluate(expr)
except _memguard.SagebrushMemoryError:
    refused = True
empty = not out
released = mem.open_bytes() == 0
mem._allowance = lambda: (10 ** 9, None)
s.evaluate(expr)
print(json.dumps({"refused": refused, "empty": empty, "released": released,
                  "peak": peak[0], "printed": len("".join(out)), "open": mem.open_bytes()}))
  `);
  assert.equal(got.refused, true);
  assert.equal(got.empty, true);
  assert.equal(got.released, true);
  assert.equal(got.printed, 15001276);
  assert.ok(got.peak >= 2 * got.printed, `reserved ${got.peak} for ${got.printed} characters held twice`);
  assert.equal(got.open, 0);
});

test("§8.5: table row prefixes are charged once and share the fallback cap", () => {
  const got = py(`
import json
import _memguard
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
from _rill.values import RList, RVector
def probe(nr, heading, labels, allowance):
    levels = RList([RVector("character", labels), RVector("character", ["1","2"])],
                   {"names": RVector("character", [heading,"g"])})
    counts = [1 if i % 2 == 0 else 0 for i in range(nr)] + [0 if i % 2 == 0 else 1 for i in range(nr)]
    t = RVector("integer", counts, {"class": RVector("character", ["table"]),
                                  "dim": RVector("integer", [nr,2]), "dimnames": levels})
    out = []
    s = Session(out.append, out.append)
    s.globals["t"] = t
    expr = parse("print(t,width=10000,max=" + str(2 * nr) + ")")[0]
    mem._allowance = lambda: (max(0, allowance - mem.open_bytes()), None) if allowance is not None else (None, "test fallback")
    peak[0] = 0
    refused = False
    try:
        s.evaluate(expr)
    except _memguard.SagebrushMemoryError:
        refused = True
    return {"refused": refused, "printed": sum(len(x) for x in out), "peak": peak[0], "open": mem.open_bytes()}
mem.SMALL_BYTES = 0
peak = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
labels = sorted("r" * 60 + str(i+1) for i in range(10000))
fitting = probe(10000, "r", labels, 39000000)
labels = [str(i+1) for i in range(280000)]
boundary = probe(280000, "r" * 80, labels, None)
oversized = probe(280000, "r" * 180, labels, None)
print(json.dumps({"fitting": fitting, "boundary": boundary, "oversized": oversized}))
  `);
  assert.equal(got.fitting.refused, false);
  assert.equal(got.fitting.printed, 720141);
  assert.ok(got.fitting.peak <= 39000000);
  assert.equal(got.boundary.refused, false);
  assert.equal(got.boundary.printed, 23800167);
  assert.ok(got.boundary.peak <= 256 * 1024 * 1024);
  assert.equal(got.oversized.refused, true);
  assert.equal(got.oversized.printed, 0);
  for (const r of Object.values(got) as any[]) assert.equal(r.open, 0);
});

test("§8.5: a fitting table block stays under the fixed memory cap", () => {
  const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
from _rill.values import RList, RVector
nr = 100000
rn = "r" * 70
levels = RList([RVector("character", [str(i+1) for i in range(nr)]), RVector("character", ["1","2"])],
               {"names": RVector("character", [rn,"g"])})
counts = [1 if i % 2 == 0 else 0 for i in range(nr)] + [0 if i % 2 == 0 else 1 for i in range(nr)]
t = RVector("integer", counts, {"class": RVector("character", ["table"]),
                              "dim": RVector("integer", [nr,2]), "dimnames": levels})
out = []
s = Session(out.append, out.append)
s.globals["t"] = t
expr = parse("print(t,max=200000)")[0]
mem.SMALL_BYTES = 0
mem._allowance = lambda: (None, "test fallback")
peak = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
s.evaluate(expr)
text = "".join(out)
print(json.dumps({"printed": len(text), "lines": text.count(chr(10)), "peak": peak[0], "open": mem.open_bytes()}))
  `);
  assert.equal(got.printed, 7500147);
  assert.equal(got.lines, 100002);
  assert.ok(got.peak < 256 * 1024 * 1024, `whole peak ${got.peak} fits the fallback cap`);
  assert.ok(got.peak >= 2 * got.printed);
  assert.equal(got.open, 0);
});

// (review) printing a list reserves its whole peak before its first tag is written: a refusal, wherever the
// largest leaf is (first, later, nested), leaves no partial output, and the reservation covers that leaf's layout;
// the sizing walk counts the tags without building one (review: a 1,003-character tag was built before any reservation)
const LONG_TAG = "`" + "t ".repeat(501) + "t`";
for (const [where, src, leaf] of [["first leaf", "list(a = numeric(2000), 1)", "numeric(2000)"],
                                  ["later leaf", "list(1, 2, b = numeric(2000))", "numeric(2000)"],
                                  ["nested leaf", "list(1, c = list(2, numeric(2000)))", "numeric(2000)"],
                                  ["long tag", `list(${LONG_TAG} = 1)`, "1"]]) {
  test(`§8.5: a list's print reserves its peak before writing (${where})`, () => {
    const got = py(`
import json
from _rill import _memguard, base, fmt, mem
from _rill.eval import Session
from _rill.parse import parse
out = []
s = Session(out.append, out.append)
s.evaluate(parse("x <- ${src}")[0])
s.evaluate(parse("y <- ${leaf}")[0])
mem.SMALL_BYTES = 0
peak = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
mem._allowance = lambda: (10 ** 9, None)
s.evaluate(parse("print(y)")[0])
leaf = peak[0]
peak[0] = 0
del out[:]
s.evaluate(parse("print(x)")[0])
whole, printed = peak[0], len("".join(out))
del out[:]
built = [0]
def counting(f):
    def g(*a):
        built[0] += 1
        return f(*a)
    return g
base._list_tag = counting(base._list_tag)
fmt.deparse_symbol = counting(fmt.deparse_symbol)
mem._allowance = lambda: (whole - 1 - mem.open_bytes(), None)
try:
    s.evaluate(parse("print(x)")[0])
    short = "admitted"
except _memguard.SagebrushMemoryError:
    short = "refused"
print(json.dumps({"leaf": leaf, "whole": whole, "printed": printed, "short": short, "after": len("".join(out)),
                  "open": mem.open_bytes(), "built": built[0]}))
`);
    assert.ok(got.printed > 0, "the list printed");
    assert.ok(got.whole >= got.leaf, `the list's reservation ${got.whole} covers its largest leaf's ${got.leaf}`);
    assert.equal(got.short, "refused", "one byte short is refused");
    assert.equal(got.after, 0, "a refusal writes nothing");
    assert.equal(got.built, 0, "a refusal builds no tag");
    assert.equal(got.open, 0, "nothing left reserved");
  });
}

// (the automatic Codex review of #16268 at e6b6a409) a tag with control characters prints them escaped (\\033 is 4
// characters for 1), so the sizing walk counts the escaped tag, not the name: two copies of a 4,096-control tag line
// are reserved before the first is written, and the reservation covers what is printed
test("§8.5: a list's print reserves its escaped tags at their printed width", () => {
  const got = py(`
import json
from _rill import base, fmt, mem
from _rill.eval import Session
from _rill.parse import parse
out = []
s = Session(out.append, out.append)
s.evaluate(parse('x <- Map(function(x) NULL, paste(rep("\\\\033", 4096), collapse = ""))')[0])
mem.SMALL_BYTES = 0
peak = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
mem._allowance = lambda: (10 ** 9, None)
s.evaluate(parse("print(x)")[0])
text = "".join(out)
tag = text.split(chr(10))[0]
print(json.dumps({"tag": len(tag), "escapes": tag.count("\\\\033"), "peak": peak[0], "open": mem.open_bytes()}))
`);
  assert.equal(got.escapes, 4096, "each control prints as \\033");
  assert.equal(got.tag, 3 + 4 * 4096, "$`...` around 4,096 four-character escapes");
  assert.ok(got.peak >= 2 * got.tag, `reservation ${got.peak} covers two copies of the ${got.tag}-character tag line`);
  assert.equal(got.open, 0, "nothing left reserved");
});

// (the test review's M4) R's size wording past 1 Gb, from a refusal under a small allowance: 402653184 integers are R's
// 1.5 Gb (1:2e8 is its 762.9 Mb, rill-tests/mem/)
test("§8.5: a refusal states R's size in Mb or Gb", () => {
  const got = py(`
import json, _rill
from _rill import mem
mem._allowance = lambda: (1 << 20, None)
r = {}
for src in ("x <- 1:2e8", "x <- 1:402653184"):
    err = []
    _rill.run(src, lambda t: None, err.append)
    r[src] = "".join(err).split("\\n")[0]
print(json.dumps(r))
`);
  assert.deepEqual(got, {
    "x <- 1:2e8": "Error: cannot allocate vector of size 762.9 Mb",
    "x <- 1:402653184": "Error: cannot allocate vector of size 1.5 Gb",
  });
});

// (the correctness review's R4) a syntax error's quoted window is R's last 256 bytes, so its staging is bounded too: the parser copies
// at most 257 characters of the source for it (the window and the lexer's lookahead), whatever the statement's
// length, and gives the same message (or refusal, for a window that would cut a character) as the whole statement's
// bytes would
test("parse: a syntax error's window is staged in bounded work, with the whole statement's message", () => {
  const got = py(`
import json
from _rill.parse import Parser, ParseError, CONTEXT_BYTES, CONTEXT_LINE_BYTES
from _rill.eval import NotSupported
seen = []
class Rec(str):
    def __getitem__(self, k):
        if isinstance(k, slice):
            seen.append(len(range(*k.indices(len(self)))))
        return str.__getitem__(self, k)
def reference(src, end, la):
    w = src[:end + la].encode("utf-8")[-CONTEXT_BYTES:]
    if la:
        w = w[:len(w) - len(src[end:end + la].encode("utf-8"))]
    try:
        lines = [l[:CONTEXT_LINE_BYTES].decode("utf-8") for l in w.split(b"\\n")[-2:]]
    except UnicodeDecodeError:
        return "refused"
    return lines
out = []
for n in (1024, 4096, 65536):
    for name in ("v", "\\u00e9"):
        for pad in ("", " "):
            for tail, la in ((" )", 0), (" x", 1)):
                terms, size = [], 0
                while size < n:
                    terms.append(name + str(len(terms)))
                    size += len(terms[-1]) + 3
                src = " + ".join(terms) + pad + tail + "\\n"
                p = Parser(src)
                p.src = Rec(src)
                del seen[:]
                try:
                    p.statement()
                    msg = "parsed"
                except (ParseError, NotSupported) as e:
                    msg = "refused" if isinstance(e, NotSupported) else e.message
                end = len(src) - 1
                ref = reference(src, end, la)
                want = "refused" if ref == "refused" else 'unexpected %s in "%s"' % ("')'" if la == 0 else "symbol", ref[-1])
                out.append([len(src), max(seen or [0]), msg == want, msg == "refused"])
print(json.dumps(out))
`);
  for (const [n, staged, same] of got) {
    assert.ok(staged <= 257, `a ${n}-character statement staged ${staged} characters for its error`);
    assert.ok(same, `a ${n}-character statement's message matches the whole statement's window`);
  }
  assert.ok(got.some((r: any) => r[3]), "a window cutting a character is among the cases (the refusal)");
  assert.ok(got.some((r: any) => !r[3]), "and windows that don't are too");
});

// At top level a newline ends `if (TRUE) 1`, so an `else` on the next line is R's error; in braces it
// continues the if. Pin the parser as well as the corpus replay.
test("parse: an else after a newline is R's error at top level and continues the if inside braces", () => {
  const rec = JSON.parse(readFileSync(join(ROOT, "rill-tests", "parse", "test_6.out.json"), "utf8"));
  const want = rec.cases.find((c: any) => c.id === "else-newline").stderr.replace(/Execution halted\n$/, "");
  const got = py(`
import json
from _rill.parse import parse, ParseError
r = {}
try:
    parse("if (TRUE) 1\\nelse 2")
    r["top"] = "parsed"
except ParseError as e:
    r["top"] = "Error: " + e.message + "\\n"
r["brace"] = [len(parse("{ if (TRUE) 1\\nelse 2 }")[0].args[0][1].args)]
print(json.dumps(r))
`);
  assert.deepEqual(got, { top: want, brace: [3] });
});

// (the correctness review's R2 admission order) a refused print never starts formatting: the reservation is admitted, or refused,
// before any element string or line exists
test("§8.5: a print refused for memory formats nothing first", () => {
  const got = py(`
import json
from _rill import mem, fmt
from _rill.eval import Session
from _rill.parse import parse
import _memguard
out = []
s = Session(out.append, out.append)
s.evaluate(parse("x <- 1:100")[0])
calls = [0]
real = fmt.format_elements
def counting(*a, **k):
    calls[0] += 1
    return real(*a, **k)
fmt.format_elements = counting
mem.SMALL_BYTES = 0
mem._allowance = lambda: (100 - mem.open_bytes(), None)
try:
    s.evaluate(parse("print(x)")[0])
    r = "printed"
except _memguard.SagebrushMemoryError:
    r = "refused"
print(json.dumps({"result": r, "formatted": calls[0], "printed": "".join(out), "open": mem.open_bytes()}))
`);
  assert.deepEqual(got, { result: "refused", formatted: 0, printed: "", open: 0 });
});

// (the correctness review's R2 admission order, the hardening review) before an operation's reservation is admitted, nothing proportional to its
// operands is built: the bodies of the reservation helpers hold only running scalars (no comprehension, list
// repetition, list(), or append; a generator into sum() or max() is a scan); fails on a helper that builds widths
test("§8.5: the reservation helpers compute their figures in constant space, before admission", () => {
  const src = readFileSync(join(ROOT, "lib", "_rill", "base.py"), "utf8");
  for (const name of ["_print_reservation", "_cat_reservation"]) {
    const start = src.indexOf(`def ${name}(`);
    assert.ok(start >= 0, name);
    // (the body from its docstring to its last reservation, the one that admits the operation)
    const next = src.indexOf("\ndef ", start + 1);
    const fn = src.slice(start, next < 0 ? undefined : next);
    const body = fn.slice(fn.indexOf('"""', fn.indexOf('"""') + 3) + 3, fn.lastIndexOf("return mem.reserve("));
    assert.doesNotMatch(body, /\[[^\]\n]*\bfor\b/, `${name}: a list built by a comprehension before admission`);
    assert.doesNotMatch(body, /\]\s*\*\s*\w/, `${name}: a list repeated before admission`);
    assert.doesNotMatch(body, /\blist\(|\.append\(|\bsorted\(|\{[^}\n]*\bfor\b/, `${name}: a collection built before admission`);
  }
});

test("§8.5: the parser's tokens and tree are reserved for the source's size while a program runs", () => {
  const got = py(`
import json, _rill
from _rill import mem
import _memguard
mem.SMALL_BYTES = 0
src = "1 + 1\\n" * 100
need = len(src) * 256
mem._allowance = lambda: (need - 1 - mem.open_bytes(), None)
err = []
st = _rill.run(src, lambda t: None, err.append)
print(json.dumps({"status": st, "err": "".join(err).split("\\n")[0], "open": mem.open_bytes(), "need": need}))
`);
  assert.equal(got.status, 1);
  assert.match(got.err, /^Error: cannot allocate vector of size \d+\.\d Kb$/);
  assert.equal(got.open, 0);
});

test("§8: Stop propagates out of the evaluator and the parser, giving back what it held", () => {
  const got = py(`
import json, _rill
from _rill import mem, parse as P
from _rill.eval import Session
r = {}
def stop_c(sess, call, args):
    with mem.reserve(10, "double"):
        raise KeyboardInterrupt
s = Session(lambda t: None, lambda t: None)
s.builtins = dict(s.builtins, c=stop_c)
try:
    s.evaluate(P.parse("1 + c(1, 2)")[0])
    r["eval"] = "swallowed"
except KeyboardInterrupt:
    r["eval"] = ["propagated", mem.open_bytes(), s.depth]
real = P.Parser.statement
def stop_parse(self):
    raise KeyboardInterrupt
P.Parser.statement = stop_parse
try:
    _rill.run("1", lambda t: None, lambda t: None)
    r["parse"] = "swallowed"
except KeyboardInterrupt:
    r["parse"] = "propagated"
P.Parser.statement = real
print(json.dumps(r))
`);
  assert.deepEqual(got, { eval: ["propagated", 0, 0], parse: "propagated" });
});

test("§8.1 (A1.1's part): no bare except, no except BaseException or Exception in lib/_rill", () => {
  const dir = join(ROOT, "lib", "_rill");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".py"))) {
    const text = readFileSync(join(dir, f), "utf8");
    assert.doesNotMatch(text, /^\s*except\s*:/m, `${f}: a bare except`);
    assert.doesNotMatch(text, /^\s*except\s*\(?[^)\n]*\b(BaseException|Exception)\b/m, `${f}: except BaseException or Exception`);
  }
});

test("R mode: --r (or --rill) runs -c, a .R (or .r) file, stdin and the prompt; -m and --emit are refused; --help lists it", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-flag-"));
  try {
    const run = (args: string[], input = "") => spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8", input, timeout: 60000 });
    for (const args of [["--r", "-m", "x"], ["--rill", "-m", "x"]]) {
      const r = run(args);
      assert.equal(r.status, 2, args.join(" "));
      assert.equal(r.stderr, "sagebrush: --r runs R: -m runs a Python module\n");
    }
    const e = run(["--r", "--emit", "x.R"]);
    assert.deepEqual([e.status, e.stderr], [2, "sagebrush: --r runs R: --emit has nothing to print (R isn't compiled to Python)\n"]);
    // (a .R file is R's, as Rscript runs it: up to its first error, status 1)
    writeFileSync(join(dir, "x.R"), "x <- c(1, 2)\nx * 3\nnot_a_function(1)\ncat('never')\n");
    const f = run(["x.R"]);
    assert.deepEqual([f.status, f.stdout, f.stderr], [1, "[1] 3 6\n", 'Error in not_a_function(1) : could not find function "not_a_function"\n']);
    // (a lowercase .r file is R's too)
    writeFileSync(join(dir, "y.r"), "z <- 2\nz\n");
    assert.deepEqual([run(["y.r"]).status, run(["y.r"]).stdout], [0, "[1] 2\n"]);
    // (R on stdin, and -c)
    assert.equal(run(["--r"], "y <- 1:3\ny + 1\n").stdout, "[1] 2 3 4\n");
    assert.equal(run(["--r", "-c", "2 * 21"]).stdout, "[1] 42\n");
    // (a function R has and Rill doesn't implement yet says so)
    assert.match(run(["--r", "-c", "pbirthday(23)"]).stderr, /could not find function "pbirthday" \(R has it: not implemented in Sagebrush yet\)/);
    // (and so do the names ls() hides; a dataset not made yet says so; a name R doesn't have gets no note)
    for (const name of [".Library", ".libPaths"]) assert.equal(run(["--r", "-c", name]).stderr, `Error: object '${name}' not found (R has it: not implemented in Sagebrush yet)\n`, name);
    assert.equal(run(["--r", "-c", "presidents"]).stderr, "Error: Sagebrush's R doesn't support dataset 'presidents' yet\n");
    assert.equal(run(["--r", "-c", "zzz"]).stderr, "Error: object 'zzz' not found\n");
    const help = run(["--help"]);
    assert.match(help.stdout, /--r +R: the program is R/);
    // (the prompt's banner names R, not the Python language)
    const banner = require("../src/rill").rillBanner("sagebrush 1.2 (Python 3.14 language on a JavaScript runtime)");
    assert.equal(banner, "sagebrush 1.2 (R, a subset, on a JavaScript runtime: what is not implemented yet says so)\nType q() or Ctrl-D to leave.\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§9: the gate inventory lists every route in lib/_rill, each with its decision (scripts/rill-gates.mjs)", () => {
  const r = spawnSync(process.execPath, [join(ROOT, "scripts", "rill-gates.mjs"), "--check"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // The only file routes are the specific operations in conns.py, and paths.py's for the session's temporary directory.
  const inventory = JSON.parse(readFileSync(join(ROOT, "scripts", "rill-gates.json"), "utf8")).routes;
  for (const k of Object.keys(inventory)) assert.ok(!/^call:(open|exec|eval|compile|__import__|setattr|delattr|globals|locals|vars|input|breakpoint)$/.test(k), `${k}: Rill calls no such host builtin`);
  for (const k of Object.keys(inventory)) assert.ok(!/^import:(io|subprocess|socket|shutil|pathlib|builtins|importlib|ctypes|js)$/.test(k), `${k}: no other file, process or network modules`);
  assert.deepEqual(Object.keys(inventory).filter(k => k.startsWith("host:os.")).sort(), [
    "host:os.O_APPEND", "host:os.O_CREAT", "host:os.O_EXCL", "host:os.O_NOFOLLOW", "host:os.O_NONBLOCK", "host:os.O_RDONLY",
    "host:os.O_TRUNC", "host:os.O_WRONLY", "host:os.close", "host:os.fstat", "host:os.lseek",
    "host:os.lstat", "host:os.mkdir", "host:os.open", "host:os.read", "host:os.rmdir", "host:os.stat", "host:os.unlink",
    "host:os.write",
  ]);
  for (const op of ["open", "read", "stat", "fstat", "close", "write", "lseek", "lstat", "unlink", "mkdir", "rmdir"]) assert.equal(inventory["host:os." + op].decision, "gated");
});

// (the correctness review's R3) the census fails closed: each mutant plants one spelling in a copy of lib/_rill, and the census must
// either list a new route or report a problem, never return the same 36 routes and no problem
test("§9: the gate census catches every planted route spelling (mutants)", async () => {
  const { census } = await import(join(ROOT, "scripts", "rill-gates.mjs"));
  const base = census(ROOT);
  assert.deepEqual(base.problems, []);
  const MUTANTS: [string, string, RegExp][] = [
    ["mem.py", "import sys as s\n", /import the census can't read|`as`/],
    ["mem.py", "from sys import stdout\n", /absolute `from … import`/],
    ["mem.py", "import sys\nout = sys\n", /host module sys used as a value/],
    ["mem.py", "import os\nos.system('x')\n", /^host:os\.system$|^import:os$/],
    ["base.py", "BUILTINS['evil'] = cat\n", /BUILTINS used in a form/],
    ["base.py", "BUILTINS.update(evil=cat)\n", /BUILTINS used in a form/],
    ["base.py", "VALUES.setdefault('x', 1)\n", /VALUES used in a form/],
    ["eval.py", "x = (1).__class__\n", /introspection attribute __class__/],
    ["eval.py", "g = run.__globals__\n", /introspection attribute __globals__/],
    ["eval.py", "f = open('x')\n", /^call:open$/],
    ["eval.py", "e = eval('1')\n", /^call:eval$/],
    ["base.py", 'BUILTINS["evil"] = cat\n', /^builtin:evil$/],
    ["base.py", 'BUILTINS = {"probe_print": print_}\n', /BUILTINS assigned more than once|^builtin:probe_print$/],
    ["base.py", 'VALUES = {"probe": 1}\n', /VALUES assigned more than once|^value:probe$/],
    ["base.py", 'PREFLIGHT = {"cat": print_}\n', /PREFLIGHT assigned more than once/],
    ["base.py", 'PREFLIGHT["probe"] = cat\n', /^preflight:probe$/],
    ["base.py", 'VALUES["probe"] = cat\n', /^value:probe$/],
  ];
  for (const [file, code, want] of MUTANTS) {
    const dir = mkdtempSync(join(tmpdir(), "rill-census-"));
    try {
      cpSync(join(ROOT, "lib", "_rill"), join(dir, "lib", "_rill"), { recursive: true });
      appendFileSync(join(dir, "lib", "_rill", file), "\n" + code);
      const got = census(dir);
      const newRoutes = [...got.routes.keys()].filter((k: string) => !base.routes.has(k));
      const caught = got.problems.some((p: string) => want.test(p)) || newRoutes.some((k: string) => want.test(k));
      assert.ok(caught, `${file} + ${JSON.stringify(code)}: not caught (problems ${JSON.stringify(got.problems)}, new routes ${JSON.stringify(newRoutes)})`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

// (the hardening review) Stop through the CLI launcher, for real: SIGINT during a long evaluation and during a long parse.
// What is asserted is the outcome, never a latency (the coordinator, Nov 8: latency belongs in the PERF packet): each was
// still running at the signal; the process ends by SIGINT; the work after the signal is bounded, since the program's
// last step (a marker printed at its end, or the error its parse would lead to) never happens; nothing is printed
// and there is no host traceback.  The kill after 120 s only keeps a hang from stalling the suite; a hang fails it.
function interrupted(args: string[], cwd: string): Promise<{ alive: boolean; code: number | null; signal: string | null; stdout: string; stderr: string }> {
  const { spawn } = require("node:child_process");
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [CLI, ...args], { cwd });
    let stdout = "", stderr = "", alive = false, guard: NodeJS.Timeout | undefined;
    p.stdout.on("data", (d: Buffer) => (stdout += d));
    p.stderr.on("data", (d: Buffer) => (stderr += d));
    const stop = setTimeout(() => {
      alive = p.exitCode === null && p.signalCode === null;
      p.kill("SIGINT");
      guard = setTimeout(() => p.kill("SIGKILL"), 120000);
    }, 2000);
    // (listened for from the start: a program that ends before the signal, refused say, is reported and doesn't hang the suite)
    p.on("close", (code: number | null, signal: string | null) => (clearTimeout(stop), clearTimeout(guard), resolve({ alive, code, signal, stdout, stderr })));
  });
}

test("§8: Stop (SIGINT) ends a long evaluation and a long parse, and nothing after it runs, through the CLI", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-sigint-"));
  try {
    const ev = await interrupted(["--rill", "-c", "x <- 1:1000000\n" + "y <- x + x\n".repeat(400) + 'cat("finished")\n'], dir);
    assert.ok(ev.alive, `the evaluation was still running at the signal (${ev.stderr.slice(-300)})`);
    assert.equal(ev.signal, "SIGINT", `ended by the interrupt (${ev.signal ?? ev.code})`);
    assert.equal(ev.stdout, "", "its last step never ran, and nothing was printed");
    assert.doesNotMatch(ev.stderr, /Traceback|File "/);
    // (2,000,000 characters: parsed for several seconds, and within what a parse may reserve)
    writeFileSync(join(dir, "big.R"), new Array(500000).fill("1").join(" + "));
    const pa = await interrupted(["-c", "import _rill\n_rill.run(open('big.R').read())\n"], dir);
    assert.ok(pa.alive, `the parse was still running at the signal (${pa.stderr.slice(-300)})`);
    assert.equal(pa.signal, "SIGINT", `ended by the interrupt (${pa.signal ?? pa.code})`);
    assert.equal(pa.stdout + pa.stderr, "", "the parse never finished: no evaluation, no error, nothing printed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Stop reaches a repeat loop inside a closure callback and bypasses an error handler", { timeout: 30000 }, async () => {
  const worker = new Worker(`
    const { parentPort, workerData } = require("node:worker_threads");
    const c = require(workerData.compile);
    (async () => {
      await c.initParser();
      c.R.importModule("sys").path.push(c.libDir());
      c.R.stdout.write = (output) => parentPort.postMessage({ output });
      parentPort.postMessage({ intr: c.R.INTR.buffer });
      try {
        c.execModule(workerData.code, "<test>", "__main__");
        parentPort.postMessage({ result: "finished" });
      } catch (e) {
        parentPort.postMessage({ result: c.R.formatException(e).trim().split("\\n").pop() });
      }
    })();
  `, {
    eval: true,
    workerData: {
      compile: join(__dirname, "..", "src", "compile.js"),
      code: 'import _rill\n_rill.run(\'tryCatch(lapply(1, function(x) { cat("entered"); repeat {} }), error = function(e) 1)\')\n',
    },
  });
  try {
    const result = await new Promise<string>((resolve, reject) => {
      let intr: Int32Array | undefined;
      let output = "";
      worker.on("message", (message) => {
        if (message.intr) intr = new Int32Array(message.intr);
        else if (typeof message.output === "string") {
          output += message.output;
          if (intr && output.includes("entered")) requestCtrlC(intr);
        } else resolve(message.result);
      });
      worker.on("error", reject);
      worker.on("exit", (code) => reject(new Error(`worker exited with status ${code}`)));
      setTimeout(() => reject(new Error("the loop did not observe Stop")), 20000).unref();
    });
    assert.equal(result, "KeyboardInterrupt");
  } finally {
    await worker.terminate();
  }
});

// (A1.2, the hardening review) R's matching happens before any argument is evaluated: an unused or doubly matched argument is
// R's error with no argument's effect (no output, no assignment), as a refusal is (args.py)
test("args: matching fails before any argument is evaluated, with R's errors", () => {
  const got = py(`
import json
from _rill.eval import Session, RError
from _rill.parse import parse
out = []
s = Session(out.append, out.append)
s.evaluate(parse("x <- 1")[0])
r = {}
for src in ('numeric(x <- 3, foo = 1)', 'numeric(cat("E"), foo = 1)', 'numeric(len = cat("E"), le = 2)', 'length(cat("E"), 2)'):
    try:
        s.evaluate(parse(src)[0])
        r[src] = "no error"
    except RError as e:
        r[src] = e.message
r["x"] = s.globals["x"].data
r["out"] = "".join(out)
print(json.dumps(r))
`);
  assert.deepEqual(got, {
    "numeric(x <- 3, foo = 1)": "unused argument (foo = 1)",
    'numeric(cat("E"), foo = 1)': "unused argument (foo = 1)",
    'numeric(len = cat("E"), le = 2)': 'formal argument "length" matched by multiple actual arguments',
    'length(cat("E"), 2)': "2 arguments passed to 'length' which requires 1",
    x: [1],
    out: "",
  });
});

// (the correctness review's #999 SEC 2 and 3) a missing required argument and a refused route stop a call before any of its
// arguments runs: no output and no assignment; and a builtin reads each value by the formal it matched, so a
// reordered or named call is the same call (rill-tests/access/#print-x-after-digits and the rows after it)
test("args: a missing x and the raw refusal come before any argument runs; values by matched formal", () => {
  const got = py(`
import json
from _rill.eval import Session, RError, NotSupported
from _rill.parse import parse
out = []
s = Session(out.append, out.append)
r = {}
for src in ('is.vector(mode = cat("E"))', 'is.vector(mode = (a <- "any"))', 'print(digits = cat("E"))',
            'print(digits = (b <- 3))', 'raw(cat("E"))', 'raw(c <- 1)', 'as.raw(cat("E"))', 'as.raw(d <- 1)',
            'options(width = cat("E"))', 'options(cat("E"))', 'options(e <- 1)',
            'print(digits = 3, 1.23456)', 'print(digits = 3, x = c(a = 1.23456))', 'is.vector(mode = "numeric", 1L)',
            'is.vector(mode = "character", x = 1)', 'print(digits = 2, x = 1/3)'):
    out.clear()
    try:
        v = s.evaluate(parse(src)[0])
        r[src] = ["value", "".join(out), v.data if hasattr(v, "data") else None]
    except RError as e:
        r[src] = ["error", "".join(out), e.message]
    except NotSupported as e:
        r[src] = ["refused", "".join(out), str(e)]
r["assigned"] = sorted(k for k in "abcde" if k in s.globals)
print(json.dumps(r))
`);
  const missing = 'argument "x" is missing, with no default';
  assert.deepEqual(got, {
    'is.vector(mode = cat("E"))': ["error", "", missing],
    'is.vector(mode = (a <- "any"))': ["error", "", missing],
    'print(digits = cat("E"))': ["refused", "", "print() without x"],
    "print(digits = (b <- 3))": ["refused", "", "print() without x"],
    'raw(cat("E"))': ["refused", "", "raw vectors"],
    "raw(c <- 1)": ["refused", "", "raw vectors"],
    'as.raw(cat("E"))': ["refused", "", "raw vectors"],
    "as.raw(d <- 1)": ["refused", "", "raw vectors"],
    'options(width = cat("E"))': ["error", "E", "option 'width' cannot be deleted"],
    'options(cat("E"))': ["refused", "", "options() with an unnamed argument"],
    "options(e <- 1)": ["refused", "", "options() with an unnamed argument"],
    "print(digits = 3, 1.23456)": ["value", "[1] 1.23\n", [1.23456]],
    "print(digits = 3, x = c(a = 1.23456))": ["value", "   a \n1.23 \n", [1.23456]],
    'is.vector(mode = "numeric", 1L)': ["value", "", [true]],
    'is.vector(mode = "character", x = 1)': ["value", "", [false]],
    // (the hardening review's FORMALS-1 probe: x printed with 2 digits, not digits printed)
    "print(digits = 2, x = 1/3)": ["value", "[1] 0.33\n", [1 / 3]],
    assigned: [],
  });
});

// packed.py: a packed vector's data reads exactly as the list it replaces (None for NA, bools for a logical, NaN
// and -0.0 kept apart from NA), has no list operators, and indexing, a data frame's rows and arithmetic keep a packed
// operand's result packed and printed as the list's would be (the corpus parity run forces every numeric vector
// packed: none of its outcomes changes)
test("packed: reads as its list; no list operators; indexing, rows and arithmetic stay packed", () => {
  const got = py(`
import json, math
from _rill.eval import Session
from _rill.parse import parse
from _rill.values import RVector
from _rill import packed
lists = {"integer": [3, None, -2147483647, 0], "logical": [True, None, False, True],
         "double": [1.5, None, math.nan, -0.0, math.inf, -math.inf], "character": ["a", None, "b", "a", ""]}
r = {}
def norm(e):
    return "NaN" if isinstance(e, float) and e != e else ("-0" if e == 0 and math.copysign(1, e) < 0 else e)
for t, data in lists.items():
    p = packed.from_list(t, data)
    r[t] = {
        "iter": [norm(e) for e in p] == [norm(e) for e in data],
        "items": [norm(p[i]) for i in range(-len(data), len(data))] == [norm(data[i]) for i in range(-len(data), len(data))],
        "slice": type(p[1:3]).__name__ + ":" + str([norm(e) for e in p[1:3]] == [norm(e) for e in data[1:3]]),
        "reversed": [norm(e) for e in reversed(p)] == [norm(e) for e in reversed(data)],
        "count-none": p.count(None), "has-none": None in p, "index-none": p.index(None), "len": len(p),
        "bools": [type(e).__name__ for e in p] if t == "logical" else None,
        "eq-list": p == list(data), "ops": [],
    }
    for op in (lambda: p + [1], lambda: p * 2):
        try:
            op(); r[t]["ops"].append("ok")
        except TypeError:
            r[t]["ops"].append("TypeError")
tk = packed.from_list("double", [1.0, None, 3.0]).take([2, None, 0, 7, 1])
r["take"] = [type(tk).__name__, list(tk)]
ps = packed.from_list("character", ["x", "y", None, "x"])
tks = ps.take([3, 2, None, 1])
r["take-s"] = [type(tks).__name__, list(tks), tks.pool is ps.pool, ps.pool]
try:
    tks.pool[1] = "z"; r["pool-write"] = "ok"
except TypeError:
    r["pool-write"] = "TypeError"
pi, li = packed.from_list("integer", [1, 2, 1]), [1, 2, 1]
r["index-bounds"] = [[pi.index(1, *b) for b in ((1,), (1, 3), (-1,))], [li.index(1, *b) for b in ((1,), (1, 3), (-1,))]]
out = []
s = Session(out.append, out.append)
def run(src):
    out.clear()
    v = None
    for e in parse(src):
        v = s.evaluate(e)
    return v
s.globals["px"] = packed.pack(RVector("double", [1.5, None, 3.0, 4.0]))
s.globals["lx"] = RVector("double", [1.5, None, 3.0, 4.0])
# (ld stays a plain-list frame: the packed rows are compared with ld's own selected rows, not with themselves)
s.globals["ld"] = run("data.frame(a = c(1L, 2L, NA, 4L), b = c(0.5, NA, 2.5, 3.5), c = c('u', NA, 'w', 'u'))")
ld = s.globals["ld"]
s.globals["pd"] = type(ld)([packed.pack(c) for c in ld.data], ld.attrs)
cases = {"index": "px[c(3, 1, 9)]", "arith": "px * 2 - 1", "compare": "px > 2", "rows": "pd[c(TRUE, FALSE, TRUE, TRUE), ]"}
for name, src in cases.items():
    v = run(src)
    printed = (run("print(" + src + ")"), "".join(out))[1]
    plain = (run("print(" + src.replace("px", "lx").replace("pd", "ld") + ")"), "".join(out))[1]
    kinds = [type(c.data).__name__ for c in v.data] if name == "rows" else type(v.data).__name__
    r[name] = [kinds, printed == plain, printed]
# (a factor column: its codes packed, its levels and class kept; shared when no row subscript, packed rows otherwise)
fd = run("data.frame(f = factor(c('a', 'b', 'a')), g = 3:1)")
s.globals["fd"] = type(fd)([packed.pack(c) for c in fd.data], fd.attrs)
fs = run("fd[, c('f', 'g')]")
r["factor-shared"] = [fs.data[0] is s.globals["fd"].data[0], fs.data[1] is s.globals["fd"].data[1]]
fr = run("fd[c(3, 1), ]")
r["factor-rows"] = [type(fr.data[0].data).__name__, (run("print(fd[c(3, 1), ])"), "".join(out))[1]]
s.globals["pd2"] = run("pd[, c('a', 'b')]")
r["shared"] = s.globals["pd2"].data[0].data is s.globals["pd"].data[0].data
r["bytes-1e6"] = packed.from_list("double", [None] + [0.5] * 999999).nbytes
bv, bm = packed.from_list("double", [1.5, None, 2.0]).buffers()
iv, im = packed.from_list("integer", [7, None]).buffers()
r["buffers"] = [bv.format, bv.readonly, list(bm), bv[0], bv[2], iv.format, iv.tolist(), im]
print(json.dumps(r))
`);
  const common = { iter: true, items: true, slice: "Packed:True", reversed: true, "count-none": 1, "has-none": true,
                   "index-none": 1, "eq-list": false, ops: ["TypeError", "TypeError"] };
  assert.deepEqual(got.integer, { ...common, len: 4, bools: null });
  assert.deepEqual(got.logical, { ...common, len: 4, bools: ["bool", "NoneType", "bool", "bool"] });
  assert.deepEqual(got.double, { ...common, len: 6, bools: null });
  assert.deepEqual(got.character, { ...common, len: 5, bools: null });
  assert.deepEqual(got["take-s"], ["Packed", ["x", null, null, "y"], true, ["x", "y"]]);
  assert.deepEqual(got.take, ["Packed", [3, null, 1, null, null]]);
  assert.deepEqual(got.index, ["Packed", true, "[1] 3.0 1.5  NA\n"]);
  assert.deepEqual(got.arith, ["Packed", true, "[1]  2 NA  5  7\n"]);
  assert.deepEqual(got.compare, ["Packed", true, "[1] FALSE    NA  TRUE  TRUE\n"]);
  assert.deepEqual(got.rows[0], ["Packed", "Packed", "Packed"]);
  assert.equal(got.rows[1], true);
  // (and the rows themselves, so a wrong row order in both backends fails too)
  assert.equal(got.rows[2], "   a   b c\n1  1 0.5 u\n3 NA 2.5 w\n4  4 3.5 u\n");
  assert.equal(got.shared, true);
  assert.deepEqual(got["factor-shared"], [true, true]);
  assert.deepEqual(got["factor-rows"], ["Packed", "  f g\n3 a 1\n1 a 3\n"]);
  // (the string pool is shared by every take and slice: immutable; index() takes list.index's bounds)
  assert.equal(got["pool-write"], "TypeError");
  assert.deepEqual(got["index-bounds"][0], got["index-bounds"][1]);
  // (8 bytes a double and 1 a mask byte: a million NA-bearing doubles hold 9 MB, not ~64 MB of list and objects)
  assert.equal(got["bytes-1e6"], 9000000);
  // (kernels read packed data through read-only views: the NA mask for doubles, INT_NA in an integer's values)
  assert.deepEqual(got.buffers, ["d", true, [0, 1, 0], 1.5, 2, "i", [7, -2147483648], null]);
});

// In the CLI's runtime an array's iterator copies every element into a list first (CPython's is lazy): Packed reads its
// array by index, so a whole-vector operation on a packed vector makes no unreserved copy of it.  A preloaded observer
// records the longest array the runtime copies; the control iterates the array itself and must be seen.
test("packed: whole-vector operations in the CLI copy no packed array", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-packed-spy-"));
  try {
    const spy = join(dir, "spy.cjs");
    writeFileSync(spy, `const Module = require("module"); const orig = Module._load; let max = 0;
Module._load = function () {
  const out = orig.apply(this, arguments);
  if (out && out.PyArray && !out.PyArray.prototype.__spy) {
    const proto = out.PyArray.prototype; proto.__spy = true; const items = proto.items;
    proto.items = function () { if (this.n > max) max = this.n; return items.apply(this, arguments); };
  }
  return out;
};
process.on("exit", () => process.stderr.write("MAX_ITEMS " + max + "\\n"));
`);
    const run = (body: string) => {
      const src = `
from _rill import packed
from _rill.eval import Session
from _rill.parse import parse
from _rill.values import RVector
s = Session(lambda t: None, lambda t: None)
s.globals["x"] = packed.pack(RVector("logical", [True] + [False] * 160000))
s.globals["d"] = packed.pack(RVector("double", [1.5, None] * 80000 + [2.0]))
s.globals["s"] = packed.pack(RVector("character", ["a", "b"] * 80000 + ["c"]))
${body}
`;
      const r = spawnSync(process.execPath, ["-r", spy, CLI, "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
      assert.equal(r.status, 0, r.stderr);
      return Number(/MAX_ITEMS (\d+)/.exec(r.stderr)![1]);
    };
    const ops = ["any(x)", "all(x)", "which(x)", "sum(d)", "mean(d)", "range(d)", "sum(is.na(d))", "sum(d > 0)",
                 "table(s)", "unique(s)"];
    assert.ok(run(ops.map((op) => `s.evaluate(parse("invisible(${op})")[0])`).join("\n")) < 160001);
    assert.ok(run("for _ in s.globals['x'].data.values:\n    break") >= 160001);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// x[-i] of a packed vector reserves the set of positions the negative subscripts exclude (an entry and an int
// each), which a packed result's own small size doesn't cover: refused under an allowance the set would pass
// (the list-backed vector is refused there too), run under one that covers it, no reservation left open
test("packed: negative subscripts reserve their exclusion set", () => {
  const got = py(`
import json
import _memguard
from _rill.eval import Session
from _rill.parse import parse
from _rill.values import RVector
from _rill import mem, packed
s = Session(lambda t: None, lambda t: None)
n = 131073
s.globals["x"] = packed.pack(RVector("integer", ([None, 2] * n)[:n]))
s.globals["neg"] = RVector("integer", [-(k + 1) for k in range(n)])
r = []
saved = mem._allowance
for allowance in (7000000, 40000000):
    mem._allowance = lambda: (allowance, None)
    try:
        r.append(["ok", len(s.evaluate(parse("x[neg]")[0]).data)])
    except _memguard.SagebrushMemoryError:
        r.append(["refused", None])
    r[-1].append(mem.open_bytes())
mem._allowance = saved
from _rill.packed import from_list
p, l = from_list("integer", [1, 2, 1]), [1, 2, 1]
class Bound:
    def __index__(self):
        return 1
class Sub(int):
    def __index__(self):
        return 2
class NoneIndex:
    def __index__(self):
        return None
class Chained:
    def __index__(self):
        return Bound()
def call(seq, *bounds):
    try:
        return seq.index(1, *bounds)
    except TypeError:
        return "TypeError"
# (list.index's bounds: None is a TypeError, an object with __index__ a bound)
r.append([[call(seq, *b) for b in ((None,), (0, None), (Bound(),), (0, Bound()), ("1",), (Sub(0),), (NoneIndex(),),
                                    (Chained(),), (True,), (0, NoneIndex()), (0, Chained()), (0, Sub(1)))] for seq in (p, l)])
print(json.dumps(r))
`);
  assert.deepEqual(got.slice(0, 2), [["refused", null, 0], ["ok", 0, 0]]);
  assert.deepEqual(got[2][0], ["TypeError", "TypeError", 2, 0, "TypeError", 0, "TypeError", "TypeError", 2, "TypeError", "TypeError", 0]);
  assert.deepEqual(got[2][0], got[2][1]);
});

// packed.py is rill-more, imported on a packed vector's first use only: sorting a plain vector long enough for the
// kernels (256 elements and more) leaves it unimported
test("packed: a plain vector's kernel call doesn't import packed.py", () => {
  const got = py(`
import json, sys
from _rill.eval import Session
from _rill.parse import parse
out = []
s = Session(out.append, out.append)
for e in parse("x <- sort(c(300:1, 0.5)); y <- order(rev(seq(0, 1, length.out = 600))); z <- exp(seq(0, 1, length.out = 600))"):
    s.evaluate(e)
print(json.dumps(["_rill.packed" in sys.modules, "_rill.kernels" in sys.modules]))
`);
  assert.deepEqual(got, [false, true]);
});

// packages.py's registry (design/rill.md §5.8), on two synthetic packages: library() imports a package's module only
// then, attaches its depends first (announced as R announces them), puts its names ahead of base (a global still
// comes first), writes its startup text (a string or a callable) unless quietly, and registers its S3 methods when it
// loads; the package's preflight refuses before an argument runs; another session sees none of it
// (rill-tests/pkgs/test_1.R: the default packages, a missing one and search() against R)
test("packages: one registry; attach is lazy, ordered, masks base, per session", () => {
  const got = py(`
import json, types
from _rill.eval import Session, RError, NotSupported
from _rill.parse import parse
from _rill.values import RVector
from _rill import library, packages
imported = []
def module(name, entries, **more):
    m = types.ModuleType(name)
    m.ENTRIES = entries
    for k, v in more.items():
        setattr(m, k, v)
    return m
def loader(m):
    def load():
        imported.append(m.__name__)
        return m
    return load
def nchar_(sess, call, args):
    return RVector("character", ["masked"])
def twice(sess, call, args):
    return RVector("double", [2 * args[0][1].data[0]])
def gate(call, plan):
    if any(n == "gate" for n, _ in call.args):
        raise NotSupported("twice(gate)")
dep = module("_rill._t_dep", {"depfun": nchar_})
pkg = module("_rill._t_pkg", {"nchar": nchar_, "twice": twice}, OBJECTS={"answer": RVector("double", [42.0])},
             CHECKS={"twice": gate}, METHODS={"print.tpkg": twice})
packages.register("tdep", loader(dep), startup="tdep says hello\\n")
packages.register("tpkg", loader(pkg), depends=("tdep",),
                  startup=lambda sess: "tpkg sees %s\\n" % ",".join(sess.attached))
r = {}
out, err = [], []
s = Session(out.append, err.append)
def run(src):
    out.clear(); err.clear()
    try:
        v = None
        for e in parse(src):
            v = s.evaluate(e)
        res = v.data if isinstance(v, RVector) else None
    except (RError, NotSupported) as e:
        res = "%s: %s" % (type(e).__name__, getattr(e, "message", str(e)))
    return ["".join(out), "".join(err), res]
r["before"] = [imported[:], run('exists("twice")'), run("nchar('abc')")]
r["library"] = run("library(tpkg)")
r["imported"] = imported[:]
r["again"] = run("library(tpkg)")
r["masked"] = run("nchar('abc')")
r["value"] = run("answer")
r["call"] = run("twice(4)")
r["preflight"] = run("twice(gate = (z <- 1))")
r["z"] = "z" in s.globals
r["global-first"] = run("nchar <- function(x) 'mine'; nchar('abc')")
r["search"] = run("search()")[2][:4]
r["value-of-library"] = run("x <- library(tdep); x")[2][:3]
r["exists"] = run('exists("twice")')
r["method"] = library.s3_method(s, "print", ["other", "tpkg"]) is twice
r["no-method"] = library.s3_method(s, "format", ["tpkg"])
s2 = Session(out.append, err.append)
r["other-session"] = [s2.attached, "twice" in s2.builtins, library.s3_method(s2, "print", ["tpkg"])]
# (a newer package's function masks an older package's value of the same name, as a value too; and a masking
# function without formals or a preflight of its own never inherits the masked one's)
from _rill.args import Closure
def ninety_nine(sess, call, args):
    return RVector("double", [99.0])
def print_y(sess, call, args):
    return RVector("character", ["print_y " + ",".join(n or "" for n, _ in args)])
packages.register("tval", loader(module("_rill._t_val", {}, OBJECTS={"foo": RVector("double", [42.0])})))
packages.register("tfun", loader(module("_rill._t_fun", {"foo": ninety_nine, "print": print_y},
                                        FORMALS={"print": Closure("y")})))
s = Session(out.append, err.append)
run("library(tval)")
r["value-before"] = run("foo")
run("library(tfun)")
r["masking"] = [run("is.function(foo)")[2], run("foo(1)")[2], run("f <- foo; f(1)")[2]]
r["masking-print"] = run("print(y = 1)")
# (a function saved before a package masks its name keeps its identity; a package masks base's special forms and
# values too; with no preflight of its own a masking function runs as given)
def cat_(sess, call, args):
    return RVector("character", ["cat " + ",".join(n or "" for n, _ in args)])
def ifelse_(sess, call, args):
    return RVector("character", ["masked ifelse"])
packages.register("tmask", loader(module("_rill._t_mask", {"nchar": nchar_, "cat": cat_, "ifelse": ifelse_,
                                                           "LETTERS": nchar_})))
s = Session(out.append, err.append)
run("old <- nchar")
r["mask-load"] = run("library(tmask)")[:2]
r["mask-identity"] = [run('old("abc")')[2], run('nchar("abc")')[2], run('sapply("abc", old)')[2]]
r["mask-special"] = [run('ifelse(TRUE, "yes", "no")')[2], run("is.function(LETTERS)")[2], run('cat(file = "x")')[2]]
# (what attaching writes: depends' lines (not quietly), startup text (always), the conflict report (not with
# warn.conflicts = FALSE); suppressPackageStartupMessages() drops all of it)
packages.register("tquiet", loader(module("_rill._t_quiet", {})), depends=("tdep",), startup="startup\\n",
                  conflicts=lambda sess: "conflicts\\n")
said = {}
for src in ("library(tquiet)", "library(tquiet, quietly = TRUE)", "library(tquiet, warn.conflicts = FALSE)",
            "suppressPackageStartupMessages(library(tquiet))", "suppressPackageStartupMessages(require(tquiet))"):
    s = Session(out.append, err.append)
    said[src] = run(src)[1]
r["said"] = said
# (a dependency R wouldn't find is R's error, and require()'s FALSE; a package whose startup fails isn't attached)
packages.register("torphan", loader(module("_rill._t_orphan", {})), depends=("tnowhere",))
def broken(sess):
    raise RError("startup failed")
packages.register("tbroken", loader(module("_rill._t_broken", {}, OBJECTS={"answer": RVector("double", [1.0])})),
                  startup=broken)
s = Session(out.append, err.append)
r["orphan"] = [run("library(torphan)"), run("require(torphan)"), run("require(torphan, quietly = TRUE)")]
r["broken"] = [run("library(tbroken)")[2], run('exists("answer")')[2], s.attached, run("require(tbroken)")]
# (an argument is forced at most once: require() reads quietly before attaching and again while attaching)
packages.register("tonce", loader(module("_rill._t_once", {})))
s = Session(out.append, err.append)
r["force-once"] = [run("n <- 0L; x <- require(tonce, quietly = {n <- n + 1L; TRUE}); n")[2],
                   run("n <- 0L; library(tonce, quietly = {n <- n + 1L; TRUE}); n")[2]]
s = Session(out.append, err.append)
r["require"] = run("require(tpkg)")
s = Session(out.append, err.append)
r["quietly"] = run("require(tpkg, quietly = TRUE)")
print(json.dumps(r))
`);
  assert.deepEqual(got, {
    before: [[], ["", "", [false]], ["", "", [3]]],
    library: ["", "Loading required package: tdep\ntdep says hello\ntpkg sees tpkg,tdep\n",
              ["tpkg", "tdep", "stats", "graphics", "grDevices", "utils", "datasets", "methods", "base"]],
    imported: ["_rill._t_dep", "_rill._t_pkg"],
    again: ["", "", ["tpkg", "tdep", "stats", "graphics", "grDevices", "utils", "datasets", "methods", "base"]],
    masked: ["", "", ["masked"]],
    value: ["", "", [42]],
    call: ["", "", [8]],
    preflight: ["", "", "NotSupported: twice(gate)"],
    z: false,
    "global-first": ["", "", ["mine"]],
    search: [".GlobalEnv", "package:tpkg", "package:tdep", "package:stats"],
    "value-of-library": ["tpkg", "tdep", "stats"],
    exists: ["", "", [true]],
    method: true,
    "no-method": null,
    "other-session": [[], false, null],
    "value-before": ["", "", [42]],
    masking: [[true], [99], [99]],
    "masking-print": ["", "", ["print_y y"]],
    "mask-load": ["", ""],
    "mask-identity": [[3], ["masked"], [3]],
    "mask-special": [["masked ifelse"], [true], ["cat file"]],
    said: {
      "library(tquiet)": "Loading required package: tdep\ntdep says hello\nstartup\nconflicts\n",
      "library(tquiet, quietly = TRUE)": "tdep says hello\nstartup\nconflicts\n",
      "library(tquiet, warn.conflicts = FALSE)": "Loading required package: tdep\ntdep says hello\nstartup\n",
      "suppressPackageStartupMessages(library(tquiet))": "",
      "suppressPackageStartupMessages(require(tquiet))": "",
    },
    orphan: [["", "", "RError: package ‘tnowhere’ required by ‘torphan’ could not be found"],
             ["", "Loading required package: torphan\nFailed with error:  ‘package ‘tnowhere’ required by ‘torphan’ could not be found’\n", [false]],
             ["", "", [false]]],
    broken: ["RError: startup failed", [false], [], ["", "Loading required package: tbroken\nFailed with error:  ‘startup failed’\n", [false]]],
    "force-once": [[1], [0]],
    require: ["", "Loading required package: tpkg\nLoading required package: tdep\ntdep says hello\ntpkg sees tpkg,tdep\n", [true]],
    // (quietly drops only the dependencies' lines: startup text is R's packageStartupMessage, R 4.5.3)
    quietly: ["", "tdep says hello\ntpkg sees tpkg,tdep\n", [true]],
  });
});

// options() stores a name R doesn't use itself (rill-tests/access/test_4.R); an R option Rill doesn't implement, or
// a front end's display option, stays refused before any argument runs, never stored and ignored
test("options: other names are stored and removed; R's own and display options Rill lacks are refused first", () => {
  const got = py(`
import json
from _rill.eval import Session, RError, NotSupported
from _rill.parse import parse
out = []
s = Session(out.append, out.append)
r = {}
for src in ('options(my.flag = (a <- TRUE))', 'options(z = 1); options(z = NULL)', 'options(never.set = NULL)',
            'options(warn = (b <- 1))', 'options(stay = 1, na.action = (c <- 1))', 'options(repr.plot.width = (d <- 4))',
            'options(jupyter.rich_display = (e <- FALSE))', 'options(jupyter.pager_classes = "x")',
            'options(keep = 1, jupyter.pager_classes = c("numeric", "matrix"))', 'options(jupyter.pager_classes = character(0))',
            'options(jupyter.display_mimetypes = (j <- "text/markdown"))', 'options(jupyter.log_level = (k <- 3))',
            'options(keep = 1, save.defaults = (f <- 1))', 'options(save.image.defaults = (g <- 1))',
            'options(SweaveHooks = (h <- 1))', 'options(keep = 1, SweaveSyntax = (i <- 1))'):
    out.clear()
    try:
        for e in parse(src):
            s.evaluate(e)
        r[src] = ["ok", "".join(out), s.visible]
    except RError as e:
        r[src] = ["error", "".join(out), e.message]
    except NotSupported as e:
        r[src] = ["refused", "".join(out), str(e)]
r["assigned"] = sorted(k for k in "abcdefghijk" if k in s.globals)
r["stored"] = sorted(k for k in s.options if k in ("my.flag", "z", "never.set", "warn", "stay", "na.action",
                                                 "repr.plot.width", "jupyter.rich_display", "jupyter.pager_classes",
                                                 "keep", "save.defaults", "save.image.defaults", "SweaveHooks",
                                                 "SweaveSyntax", "jupyter.display_mimetypes", "jupyter.log_level"))
from _rill.access import R_OPTIONS
r["r-options"] = len(R_OPTIONS)
r["flag"] = s.options["my.flag"].data
print(json.dumps(r))
`);
  assert.deepEqual(got, {
    "options(my.flag = (a <- TRUE))": ["ok", "", false],
    "options(z = 1); options(z = NULL)": ["ok", "", false],
    "options(never.set = NULL)": ["ok", "", false],
    "options(warn = (b <- 1))": ["refused", "", "options(warn =)"],
    "options(stay = 1, na.action = (c <- 1))": ["refused", "", "options(na.action =)"],
    "options(repr.plot.width = (d <- 4))": ["refused", "", "options(repr.plot.width =)"],
    "options(jupyter.rich_display = (e <- FALSE))": ["refused", "", "options(jupyter.rich_display =)"],
    // (the kernel's pager would take values of a class named; with none named every value shows inline, as here)
    'options(jupyter.pager_classes = "x")': ["refused", "", "options(jupyter.pager_classes =) naming a class"],
    'options(keep = 1, jupyter.pager_classes = c("numeric", "matrix"))': ["refused", "", "options(jupyter.pager_classes =) naming a class"],
    "options(jupyter.pager_classes = character(0))": ["ok", "", false],
    'options(jupyter.display_mimetypes = (j <- "text/markdown"))': ["refused", "", "options(jupyter.display_mimetypes =)"],
    "options(jupyter.log_level = (k <- 3))": ["refused", "", "options(jupyter.log_level =)"],
    // (an item of ?options may name two options: these four were missed once, and stored)
    "options(keep = 1, save.defaults = (f <- 1))": ["refused", "", "options(save.defaults =)"],
    "options(save.image.defaults = (g <- 1))": ["refused", "", "options(save.image.defaults =)"],
    "options(SweaveHooks = (h <- 1))": ["refused", "", "options(SweaveHooks =)"],
    "options(keep = 1, SweaveSyntax = (i <- 1))": ["refused", "", "options(SweaveSyntax =)"],
    assigned: ["a"],
    stored: ["jupyter.pager_classes", "my.flag"],
    // (rill-tests/check-option-names.py: R 4.5.3's documented and vanilla option names)
    "r-options": 106,
    flag: [true],
  });
});

// (an engine review of #999) an infinite subscript, scipen, power or colon end reached Python's int(inf), and its
// OverflowError escaped as a host traceback.  Through the CLI each is R's own answer (rill-tests/access/, the
// index-inf, options-scipen, power- and colon- rows), and no Python error reaches stderr
test("args: infinities in a subscript, scipen, a power and a colon end give R's answers, never a host traceback", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-inf-"));
  try {
    const cases: [string, RegExp][] = [
      ["x <- 1:3; x[Inf]", /^\[1\] NA\n$/],
      ["x <- 1:3; x[-Inf]", /^\[1\] NA\n$/],
      ["x <- 1:3; x[c(1, Inf)]", /^\[1\]  1 NA\n$/],
      ["x <- 1:3; x[c(-1, -Inf)]", /only 0's may be mixed with negative subscripts/],
      ["options(scipen = Inf)", /setting scipen=inf is out of range/],
      ["options(scipen = -Inf)", /setting scipen=-inf is out of range/],
      ["c((-2)^Inf, (-0.5)^-Inf, (-1)^Inf)", /^\[1\] NaN NaN NaN\n$/],
      ["(1+1i)^Inf", /^\[1\] Inf\+NaNi\n$/],
      ["(2+0i)^complex(real = -Inf)", /^\[1\] 0\+0i\n$/],
      ["(10+1i)^400.5", /^\[1\] /],
      // (overflowing complex powers, as C's cpow: rill-tests/access/#power-complex-overflow and the rows after it)
      ["(2+1i)^1000.5", /^\[1\] Inf-Infi\n$/],
      ["(-3+0.5i)^800.25", /^\[1\] Inf\+Infi\n$/],
      ["(2+1i)^-1000.5", /^\[1\] 0\+0i\n$/],
      ["(10+0i)^400.5", /^\[1\] Inf\+0i\n$/],
      ["1:Inf", /result would be too long a vector/],
      ["-Inf:1", /result would be too long a vector/],
    ];
    for (const [src, want] of cases) {
      const r = rill(src, dir);
      const both = r.stdout + r.stderr;
      assert.match(both, want, src + ": " + JSON.stringify(both));
      assert.doesNotMatch(both, /Traceback|OverflowError|File "/, src + ": a host traceback: " + JSON.stringify(both));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (a tests review of #999) deparse writes a negative zero imaginary part as +0i, as R's deparse and dput do
// (rill-tests/access/#complex-negative-zero-deparse and -dput: recorded, KNOWN until those are builtins)
test("fmt: deparse writes a negative zero imaginary part as R does", () => {
  const got = py(`
import json
from _rill import fmt
from _rill.values import RVector
print(json.dumps([fmt.deparse_constant(RVector("complex", [complex(r, -0.0)])) for r in (1.0, 0.0)]))
`);
  assert.deepEqual(got, ["1+0i", "0+0i"]);
});

// (#3553 review) beside an NA part R 4.5.3 deparses the other part rounded to a whole number in fixed notation,
// whatever scipen; beside a NaN part scipen applies (R 4.5.3, a black box: e <- quote(f(1)); e[[2]] <- complex(real
// = NA_real_, imaginary = v); deparse(e)). Rill builds no such call from R yet (no call(), bquote() or `[[<-` of a call).
test("fmt: deparse of a complex constant with an NA part ignores scipen; with a NaN part it doesn't", () => {
  const got = py(`
import json
from _rill import fmt
from _rill.values import RVector, PartNA
def na(v, which):
    z = PartNA(complex(float("nan"), v) if which == "r" else complex(v, float("nan")))
    z.na = which
    return RVector("complex", [z])
out = {}
for sp in (-5, 0, 20):
    out[sp] = [fmt.deparse_constant(na(v, "r"), sp) for v in (10.0, 1.5, -0.4, 0.0, 2.5, 1e23, 1e-20, float("inf"))]
    out[sp].append(fmt.deparse_constant(na(123.456, "i"), sp))
out["nan"] = [fmt.deparse_constant(RVector("complex", [complex(float("nan"), 10.0)]), -5),
              fmt.deparse_constant(RVector("complex", [complex(10.0, float("nan"))]), -5)]
print(json.dumps(out))
`);
  const na = ["10", "2", "-0", "0", "2", "99999999999999991611392", "0", "Inf"].map((v) => `complex(real=NA, imaginary=${v})`)
    .concat(["complex(real=123, imaginary=NA)"]);
  assert.deepEqual(got, { "-5": na, "0": na, "20": na,
    nan: ["complex(real=NaN, imaginary=1e+01)", "complex(real=1e+01, imaginary=NaN)"] });
});

// (A1.2, the hardening review) Stop inside a reservation gives it back, in each of A1.2's classes: a constructor, `[`, an
// escaped print; Stop is never caught on the way out
test("§8: Stop inside A1.2's reservations (a constructor, [, an escaped print) gives back what they held", () => {
  const got = py(`
import json
from _rill import mem, access, fmt
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse('x <- c(a = 1, b = 2, c = 3)')[0])
s.evaluate(parse('y <- "' + chr(92) + 'U0001fffe"')[0])
mem.SMALL_BYTES = 0
mem._allowance = lambda: (10 ** 9, None)
def stop(*a, **k):
    raise KeyboardInterrupt
r = {}
for src, (mod, attr) in (("numeric(5)", (access, "ZERO")), ("x[2:3]", (access, "_positions")), ("print(y)", (fmt, "format_elements"))):
    saved = getattr(mod, attr)
    if attr == "ZERO":
        class Boom(dict):
            def __getitem__(self, k):
                raise KeyboardInterrupt
        setattr(mod, attr, Boom())
    else:
        setattr(mod, attr, stop)
    try:
        s.evaluate(parse(src)[0])
        r[src] = "no stop"
    except KeyboardInterrupt:
        r[src] = mem.open_bytes()
    finally:
        setattr(mod, attr, saved)
print(json.dumps(r))
`);
  assert.deepEqual(got, { "numeric(5)": 0, "x[2:3]": 0, "print(y)": 0 });
});

// with(): its environment is reserved for the whole of expr (a name and a binding per element of the data, 136 bytes
// each), admitted at the boundary and refused one byte short; an R error or a Stop inside expr leaves no scope, no
// continuation stack and no reservation behind, and the session works after both
test("§8.5: with() reserves its environment for expr, and an R error or a Stop inside expr unwinds it", () => {
  const got = py(`
import json
from _rill import mem, base
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse("d <- list(" + ", ".join("v%d = %d" % (i, i) for i in range(1, 1001)) + ")")[0])
mem.SMALL_BYTES = 0
r = {}
for want in (135999, 136000):
    mem._allowance = lambda: (want - mem.open_bytes(), None)
    try:
        r[str(want)] = s.evaluate(parse("with(d, v1000)")[0]).data[0]
    except _memguard.SagebrushMemoryError as e:
        r[str(want)] = [e.need_bytes, e.limit_bytes]
mem._allowance = lambda: (10 ** 9, None)
def state():
    return [len(s.scopes), len(s.stacks), mem.open_bytes()]
try:
    s.evaluate(parse('with(d, v1 + "a")')[0])
    r["error"] = "no error"
except Exception as e:
    r["error"] = [type(e).__name__] + state()
saved = base.BUILTINS["sum"]
def stop(*a, **k):
    r["inside"] = state()
    raise KeyboardInterrupt
base.BUILTINS["sum"] = stop
try:
    s.evaluate(parse("with(d, sum(v1))")[0])
    r["stop"] = "no stop"
except KeyboardInterrupt:
    r["stop"] = state()
finally:
    base.BUILTINS["sum"] = saved
r["after"] = s.evaluate(parse("with(d, sum(v1, v2))")[0]).data[0]
print(json.dumps(r))
`);
  assert.deepEqual(got, {
    "135999": [136000, 135999], "136000": 1000, error: ["RError", 0, 0, 0],
    inside: [1, got.inside[1], 136000], stop: [0, 0, 0], after: 3,
  });
  assert.ok(got.inside[1] > 0, "expr runs inside an evaluation's continuation stack");
});

// (A1.2) lib/_rill/uchar.py is exactly what scripts/rill-uchar.py makes of R's recorded sweep
// (rill-tests/print/uchar-sweep.txt): no hand edit, no drift
test("uchar: Rill's character table is the one generated from R 4.5.3's recorded sweep", () => {
  const r = spawnSync("python3", [join(ROOT, "scripts", "rill-uchar.py"), "--check"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

// (§8.5, the strings' review) each string builtin reserves its whole peak before it builds: n strings (136 bytes)
// and 4 bytes for each character of their text, measured first where it isn't known in advance (sprintf, format,
// formatC, substr); admitted at the boundary, refused one byte short, nothing left reserved
test("§8.5: the string builtins reserve their whole peak first: admitted at the boundary, refused one byte short", () => {
  const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
for src in ('x <- c(a = "ab", b = "cd")', "t3 <- 1:3", "y <- c(1, 10, 100)", "z <- c(1.5, 2)", 'w <- c(" a ", "b  ")'):
    s.evaluate(parse(src)[0])
mem.SMALL_BYTES = 0
cases = {
  "nchar(x)": 2 * 32,
  "toupper(x)": 2 * 136 + 4 * 4,
  # (a string built from its pieces: its characters, and the longest one's again while it is joined)
  'substr("abcdef", 2, 4)': 136 + 4 * (3 + 3),
  'paste(x, "z")': 2 * 136 + 4 * 8,
  # (the two strings and the one joined from them, held at once)
  'paste(x, collapse = "+")': 136 + 2 * 136 + 4 * (4 + 5),
  'sprintf("%5d", t3)': 3 * 136 + 4 * (15 + 5),
  'sprintf("%s-%s", x, "q")': 2 * 136 + 4 * (8 + 4),
  'sprintf("%1024s", "a")': 136 + 4 * (1024 + 1024),
  'sprintf("%.1200f", 1)': 136 + 4 * (1202 + 1202),
  "format(y)": 3 * 136 + 4 * (9 + 3),
  "format(y, width = 1000)": 3 * 136 + 4 * (2997 + 999),
  'formatC(z, format = "f", digits = 1)': 2 * 136 + 4 * (6 + 3),
  'formatC(z, width = 1000)': 2 * 136 + 4 * (2000 + 1000),
  # (substring and trimws build slices of their strings: the characters, and the longest again while it is joined)
  "substring(x, 2)": 2 * 136 + 4 * (2 + 1),
  "trimws(w)": 2 * 136 + 4 * (2 + 1),
  'startsWith(x, "a")': 2 * 8,
}
peak = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
for src, want in cases.items():
    peak[0] = 0
    mem._allowance = lambda: (want - mem.open_bytes(), None)
    s.evaluate(parse(src)[0])
    at = peak[0]
    mem._allowance = lambda: (want - 1 - mem.open_bytes(), None)
    try:
        s.evaluate(parse(src)[0])
        short = "admitted"
    except _memguard.SagebrushMemoryError as e:
        short = [e.need_bytes, e.limit_bytes]
    out[src] = [want, at, short, mem.open_bytes()]
print(json.dumps(out))
`);
  for (const [src, [want, at, short, open]] of Object.entries<any>(got)) {
    assert.equal(at, want, `${src}: the whole peak reserved (${at} of ${want})`);
    assert.deepEqual(short, [want, want - 1], `${src}: refused one byte short`);
    assert.equal(open, 0, `${src}: nothing left reserved`);
  }
});

test("§8.5: sprintf, format, formatC and substr build nothing before their reservation holds", () => {
  const got = py(`
import json
from _rill import mem, strings
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
for src in ('y <- c(1, 10, 100)', 'w <- "abcdef"'):
    s.evaluate(parse(src)[0])
mem.SMALL_BYTES = 0
built = [0]
real_piece = strings._piece
def counted(p):
    built[0] += 1
    return real_piece(p)
strings._piece = counted
mem._allowance = lambda: (0 - mem.open_bytes(), None)
out = {}
for src in ('sprintf("%8192s", "a")', 'sprintf("%.8190f", 1)', 'sprintf("%-8192d", 1L)',
            'format(y, width = 1048576)', 'format(y, nsmall = 20, width = 1048576)', 'formatC(y, width = 1048576)', 'substr(w, 2, 5)'):
    built[0] = 0
    try:
        s.evaluate(parse(src)[0])
        out[src] = "admitted"
    except _memguard.SagebrushMemoryError as e:
        out[src] = [built[0], mem.open_bytes()]
print(json.dumps(out))
`);
  for (const [src, r] of Object.entries<any>(got)) {
    assert.deepEqual(r, [0, 0], `${src}: refused with nothing built and nothing left reserved`);
  }
});

// (formulas) terms() holds a reservation for its walks (a slot and a string per part of the formula, twice _bound's
// characters, a name or a string's ten a character and a call's spacing, and a variable's deparse pieces, 256 bytes
// a part), one per list of terms it builds (a slot, an integer and a byte per eight variables, plus one, each term),
// then the terms object's (the factors matrix, two strings and two integers per term, the attributes' slots, and
// twice the labels' characters): y ~ a * b has 7 parts and 92 bounded characters (its two calls 16 each, its five
// one-character names 12 each); its lists hold 1 + 1 + 1 (a:b) + 3 (a + b + a:b) + 3 (sorted) terms; its labels a, b
// and a:b count 2 + 2 + 4 characters
// (review) df$name <- NULL removing a column the data frame has: the list and names without it, reserved before
// they are copied; one byte short it is refused and the data frame is left as it was
test("§8.5: df$name <- NULL reserves its peak first: refused one byte short, the data frame unchanged", () => {
  const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse("d <- data.frame(a = 1:2, b = 3:4)")[0])
mem.SMALL_BYTES = 0
peak = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
want = 2 * 8 + 2 * 136
mem._allowance = lambda: (want - 1 - mem.open_bytes(), None)
try:
    s.evaluate(parse("d$a <- NULL")[0])
    short = "admitted"
except _memguard.SagebrushMemoryError:
    short = "refused"
kept = list(s.lookup("d").attrs["names"].data)
mem._allowance = lambda: (want - mem.open_bytes(), None)
s.evaluate(parse("d$a <- NULL")[0])
print(json.dumps([want, peak[0], short, kept, list(s.lookup("d").attrs["names"].data), mem.open_bytes()]))
`);
  const [want, at, short, kept, after, open] = got;
  assert.equal(short, "refused", "d$a <- NULL: refused one byte short");
  assert.deepEqual(kept, ["a", "b"], "d$a <- NULL: refused, d is unchanged");
  assert.equal(at, want, `d$a <- NULL: the whole peak reserved (${at} of ${want})`);
  assert.deepEqual(after, ["b"], "d$a <- NULL: admitted at the boundary, the column removed");
  assert.equal(open, 0, "d$a <- NULL: nothing left reserved");
});

// (review) prop.table's totals: one per group of cells sharing the margin's levels; with a total per cell of a
// 20,000-cell table of doubles, the memory it really holds while it sums and rounds them (the engine's live heap after
// full collections) stays within what is reserved at that moment
test("§8.5: prop.table() with a total per cell holds no more than it reserves", () => {
  const got = py(`
import json, sys
from _rill import mem
from _rill.summary import _LD
from _rill.eval import Session
from _rill.parse import parse
used = getattr(sys, "_sagebrush_heap_used", None)
if used is None or used() is None:
    raise SystemExit(print(json.dumps(None)))
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse("t <- table(1:20000) / 1")[0])
e = parse("prop.table(t, 1)")[0]
s.evaluate(e)
# (the live heap after a full collection, at the first total's rounding and at the last, when every total is held)
samples, open_, real = [], [], _LD.to_double
calls = [0]
def sampled(self):
    calls[0] += 1
    if calls[0] in (1, 20000):
        samples.append(used())
        open_.append(mem.open_bytes())
    return real(self)
base = used()
_LD.to_double = sampled
try:
    s.evaluate(e)
finally:
    _LD.to_double = real
print(json.dumps([max(samples) - base, min(open_)]))
`);
  if (got === null) return;
  const [held, reserved] = got;
  assert.ok(held <= reserved, `prop.table(t, 1) of 20,000 cells: held ${held} bytes, reserved ${reserved}`);
});

// FUNs that read their arguments as written, or need more than a group's values: refused, never a wrong value
// every function's name as FUN, alone and with other arguments: R's own error, a value or a refusal, never one of
// Python's
test("aggregate() with each function's name as FUN ends in no error of Python's", () => {
  // (in a folder of its own: some of them draw, into Rplots.pdf)
  const dir = mkdtempSync(join(tmpdir(), "rill-funs-"));
  const got = py(`
import json
import _rill
from _rill.eval import Session
names = sorted(Session(lambda t: None, lambda t: None).builtins)
out = []
for name in names:
    if name in ("q", "quit", "Sys.sleep"):
        continue
    for extra in ["", ", 1", ", a = 1", ', "a", TRUE', ", x = 1", ', c("a", "b"), 1, 1']:
        src = "aggregate(c(5, 6), list(c(1, 2)), %s%s)" % (json.dumps(name), extra)
        try:
            _rill.run_cases([["x", src]])
        except Exception as err:
            out.append([src, repr(err)[:200]])
print(json.dumps(out))
`, dir);
  rmSync(dir, { recursive: true });
  assert.deepEqual(got, []);
});

test("aggregate() refuses the functions its lists name", () => {
  const got = py(`
import json
import _rill
language = """rm bquote with outer %o% aggregate Exec callCC conditionCall conditionMessage curve errorCondition eval
    eval.parent invokeRestart local data signalCondition simpleCondition simpleError simpleMessage simpleWarning
    suppressPackageStartupMessages suppressWarnings warningCondition""".split()
second = ["attr", "vapply"]
out = {}
for name in language + second:
    src = "aggregate(c(5, 6), list(c(1, 2)), \\"%s\\")" % name
    r = _rill.run_cases([["x", src]])[0]
    if r["stdout"] or "Sagebrush's R doesn't support" not in r["stderr"]:
        out[name] = r["stdout"] + r["stderr"]
print(json.dumps(out))
`);
  assert.deepEqual(got, {});
});

// aggregate()'s two steps: with 20,000 groups of a string, a double and an integer, and two columns, the memory it
// really holds while it groups the rows and while FUN runs (the engine's live heap after full collections, sampled
// at its tables' and results' building) stays within each step's reservation
test("§8.5: aggregate() holds no more than it reserves, in each of its two steps", () => {
  const got = py(`
import json, sys, builtins
from _rill import mem, aggregate as A
from _rill.eval import Session
from _rill.parse import parse
used = getattr(sys, "_sagebrush_heap_used", None)
if used is None or used() is None:
    raise SystemExit(print(json.dumps(None)))
s = Session(lambda t: None, lambda t: None)
for src in ["x <- (1:20000) + 0.5", "y <- (1:20000) * 2L", 'ch <- paste0("k", 20000:1)', "d <- data.frame(x, y)",
            "b <- list(ch, x, y)"]:
    s.evaluate(parse(src)[0])
e = parse("aggregate(d, b, sum)")[0]
s.evaluate(e)
step, held, reserved = [0], {1: [], 2: []}, {1: 0, 2: 0}
real_groups, real_enter = A._groups, mem.Reservation.__enter__
def groups(*a):
    step[0] = 1
    try:
        return real_groups(*a)
    finally:
        step[0] = 2
def enter(self):
    if step[0] and not reserved[step[0]]:
        reserved[step[0]] = self.nbytes
    return real_enter(self)
calls = [0]
def sampled(f):
    def run(*a, **k):
        r = f(*a, **k)
        calls[0] += 1
        if step[0] and (step[0] == 1 or f is not builtins.len or calls[0] % 2000 == 0):
            held[step[0]].append(used())
        return r
    return run
A._groups, mem.Reservation.__enter__ = groups, enter
A.len, A.max, A.zip = sampled(builtins.len), sampled(builtins.max), sampled(builtins.zip)
base = used()
try:
    s.evaluate(e)
finally:
    A._groups, mem.Reservation.__enter__ = real_groups, real_enter
    del A.len, A.max, A.zip
print(json.dumps([[max(held[k]) - base, reserved[k], len(held[k])] for k in (1, 2)]))
`);
  if (got === null) return;
  for (const [step, [held, reserved, samples]] of got.entries()) {
    assert.ok(samples > 0, `aggregate step ${step + 1}: sampled`);
    assert.ok(held <= reserved, `aggregate step ${step + 1}: held ${held} bytes, reserved ${reserved}`);
  }
});

// (Codex on #23862) the values of a function of the program's own are kept until the last group's: 32 of 20,000 integers
// are refused under a 2 MiB allowance, in a list too; one vector they all share counts once; nothing stays reserved
test("§8.5: aggregate() reserves the values of a function of the program's own while it keeps them", () => {
  const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
real, out = mem._allowance, []
for fun, limit in (("rep(v, 20000)", 2), ("rep(v, 20000)", 1024), ("list(rep(v, 20000))", 2), ("k", 4)):
    s = Session(lambda t: None, lambda t: None)
    s.evaluate(parse("k <- rep(1L, 20000)")[0])
    mem._reading[1] = None
    mem._allowance = lambda: ((limit << 20) - mem.open_bytes(), None)
    try:
        s.evaluate(parse("aggregate(1:32, list(1:32), function(v) %s, simplify = FALSE)" % fun)[0])
        r = "ok"
    except Exception as e:
        r = type(e).__name__
    finally:
        mem._allowance = real
    out.append([r, mem.open_bytes()])
print(json.dumps(out))
`);
  assert.deepEqual(got, [["SagebrushMemoryError", 0], ["ok", 0], ["SagebrushMemoryError", 0], ["ok", 0]]);
});

// (Codex on #23903) a builtin's results of several elements too: 32 of four strings of 8,193 characters are refused under
// a 2 MiB allowance, with nothing left reserved
test("§8.5: aggregate() reserves a builtin's strings of several elements while it keeps them", () => {
  const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
real, out = mem._allowance, []
for limit in (2, 1024):
    s = Session(lambda t: None, lambda t: None)
    s.evaluate(parse('k <- rep(paste(rep("x", 4096), collapse = " "), 4)')[0])
    mem._reading[1] = None
    mem._allowance = lambda: ((limit << 20) - mem.open_bytes(), None)
    try:
        s.evaluate(parse("aggregate(1:32, list(1:32), paste0, k, simplify = FALSE)")[0])
        r = "ok"
    except Exception as e:
        r = type(e).__name__
    finally:
        mem._allowance = real
    out.append([r, mem.open_bytes()])
print(json.dumps(out))
`);
  assert.deepEqual(got, [["SagebrushMemoryError", 0], ["ok", 0]]);
});

// (Codex on #23915) what a result holds beyond its elements: a builtin's strings of several elements; attributes of its own on
// elements all share; the vector in a call, and the one a function's environment keeps.  5 to 10 MB each, refused under
// a 2 MiB allowance; the environment FUN was made in, there without it, isn't counted.  Filter()'s flags are reserved
// before they are put together
test("§8.5: aggregate() reserves what attributes, calls and functions in its results hold; Filter() its flags", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
import _memguard
real = mem._allowance
s = Session(lambda t: None, lambda t: None)
for src in ("u <- 1L", "k <- rep(1L, 20000)", "big <- function() { b <- rep(1, 20000); function(v) list(function() v) }", "f <- big()"):
    s.evaluate(parse(src)[0])
srcs = ['aggregate(rep("a", 100), list(rep(1:50, 2)), strrep, 50000)',
        'aggregate(1:64, list(1:64), function(v) { y <- u; attr(y, "extra") <- rep(v, 20000); y }, simplify = FALSE)',
        'aggregate(1:64, list(1:64), function(v) { z <- rep(v, 20000); list(call("f", z)) }, simplify = FALSE)',
        'aggregate(1:64, list(1:64), function(v) { z <- rep(v, 20000); list(function() z) }, simplify = FALSE)',
        'aggregate(1:64, list(1:64), f, simplify = FALSE)',
        'Filter(function(i) k, 1:32)']
out = []
for src in srcs:
    e = parse(src)[0]
    for limit in (2, 1024):
        if limit == 2:
            s.evaluate(e)
            tracemalloc.start()
        mem._reading[1] = None
        mem._allowance = lambda: ((limit << 20) - mem.open_bytes(), None)
        try:
            s.evaluate(e)
            r = "ok"
        except _memguard.SagebrushMemoryError:
            r = "refused"
        finally:
            mem._allowance = real
        if limit == 2:
            peak = tracemalloc.get_traced_memory()[1]
            tracemalloc.stop()
        out.append([r, mem.open_bytes()] + [peak < 3 << 20] * (limit == 2))
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  const over = [["refused", 0, true], ["ok", 0]];
  assert.deepEqual(got, [...over, ...over, ...over, ...over, ["ok", 0, true], ["ok", 0], ...over]);
});

// (review of aggregate()) long string results: 1,000 of 8,192 characters, each kept until its column is made, stay
// within what aggregate() has reserved at each FUN's return (CPython's traced memory, beyond the inputs); and with no
// memory, each method is refused at its first reservation, before it builds anything per row of its 50,000
// (review of #3555: telling a formula's terms apart copies nothing per symbol) 512 grouping variables named by 7,987
// characters each, backticked, under a 2 MiB allowance: admitted with one row of 513 columns, and what is held at the
// peak (CPython's traced memory) stays well under a copy of every name (about 4 MB when each was deparsed)
test("§8.5: aggregate()'s formula terms are told apart without copying their names", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
from _rill.values import RVector
s = Session(lambda t: None, lambda t: None)
one = RVector("integer", [1])
s.globals["y"] = one
s.globals["g"] = one
# (aggregate's modules imported, and compiled if they have no cache yet, before anything is measured)
s.evaluate(parse("aggregate(y ~ g, FUN = sum)")[0])
names = ["group " + "a" * 7980 + str(i) for i in range(512)]
for n in names:
    s.globals[n] = one
e = parse("r <- aggregate(y ~ " + " + ".join("\`" + n + "\`" for n in names) + ", FUN = sum)")[0]
mem.SMALL_BYTES = 0
mem._allowance = lambda: (max(0, (2 << 20) - mem.open_bytes()), None)
tracemalloc.start()
s.evaluate(e)
peak = tracemalloc.get_traced_memory()[1]
tracemalloc.stop()
r = s.lookup("r")
print(json.dumps([len(r.data), len(r.data[0].data), r.attrs["names"].data[0] == names[0], peak]))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const [cols, rows, named, peak] = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.deepEqual([cols, rows, named], [513, 1, true]);
  assert.ok(peak < 1 << 20, `${peak} bytes held at the peak`);
});

test("§8.5: aggregate() reserves its kept strings, and is refused before it builds anything", () => {
  const src = `
import json, sys, builtins, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem, aggregate as A
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
for src in ['s <- paste(rep("x", 4096), collapse = "")', "x <- rep(s, 2000)", "g <- rep(1:1000, each = 2)",
            "n <- (1:50000) + 0.5", 'd <- data.frame(n, h = rep(c("a", "b"), 25000))', "k <- rep(c(1, 2), 25000)",
            "b <- list(k)"]:
    s.evaluate(parse(src)[0])
out = {}
tracemalloc.start()
# (the call's modules imported first, so what is measured is its own data)
s.evaluate(parse('r <- aggregate(x[1:2], list(g[1:2]), paste, collapse = "")')[0])
# (1,000 results of 8,192 characters: at each FUN's return, what aggregate holds beyond its inputs is reserved)
worst = [None]
inside = [False]
real_results = A._results
def results(*a):
    inside[0] = True
    try:
        return real_results(*a)
    finally:
        inside[0] = False
def sampled(f):
    def run(*a, **k):
        r = f(*a, **k)
        if not inside[0]:
            return r
        over = tracemalloc.get_traced_memory()[0] - base - mem.open_bytes()
        worst[0] = over if worst[0] is None else max(worst[0], over)
        return r
    return run
A.len, A._results = sampled(builtins.len), results
base = tracemalloc.get_traced_memory()[0]
try:
    s.evaluate(parse('r <- aggregate(x, list(g), paste, collapse = "")')[0])
finally:
    del A.len
    A._results = real_results
out["long strings"] = [worst[0], len(s.lookup("r").data[1].data[0])]
s.evaluate(parse("rm(r)")[0])
# (review: a cbind() response's copies, 12 double columns and a string one coerced to strings, outlive the formula's
# own reservation: at each later reservation, and at each FUN's return, they are within what is reserved)
from _rill.values import RVector as _V
from _rill.frames import make_df, _auto_rows
m = 10000
s.globals["w"] = make_df([_V("double", [100000.123456789 + i for i in range(m)]) for _ in range(12)]
                         + [_V("character", ["a"] * m), _V("integer", [1] * m)],
                         ["v%d" % i for i in range(12)] + ["z", "g"], _auto_rows(m))
e = parse("aggregate(cbind(" + ", ".join("v%d" % i for i in range(12)) + ", z) ~ g, w, min)")[0]
s.evaluate(e)
worst = [None]
real_enter = mem.Reservation.__enter__
def entering(self):
    over = tracemalloc.get_traced_memory()[0] - base - mem.open_bytes() - self.nbytes
    worst[0] = over if worst[0] is None else max(worst[0], over)
    return real_enter(self)
inside[0] = False
A.len, A._results, mem.Reservation.__enter__ = sampled(builtins.len), results, entering
base = tracemalloc.get_traced_memory()[0]
try:
    s.evaluate(e)
finally:
    del A.len
    A._results, mem.Reservation.__enter__ = real_results, real_enter
out["cbind copies"] = worst[0]
# (50,000 rows, no memory: each method is refused at its first reservation, before it builds anything of its own)
real_enter = mem.Reservation.__enter__
first = []
def enter(self):
    if not first:
        first.append(tracemalloc.get_traced_memory()[0] - base)
    return real_enter(self)
srcs = ["aggregate(n, b, length)", "aggregate(d, b, length)", "aggregate(n ~ h, d, length)"]
for src in srcs:
    # (each method's modules imported first, so what is measured is the call's own data)
    s.evaluate(parse(src)[0])
mem.SMALL_BYTES = 0
mem._allowance = lambda: (0, None)
for src in srcs:
    first.clear()
    mem.Reservation.__enter__ = enter
    base = tracemalloc.get_traced_memory()[0]
    try:
        s.evaluate(parse(src)[0])
        refused = False
    except _memguard.SagebrushMemoryError:
        refused = True
    finally:
        mem.Reservation.__enter__ = real_enter
    out[src] = [first[0] if first else None, refused, mem.open_bytes()]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  const [over, width] = got["long strings"];
  assert.equal(width, 8192, "the long results are built");
  assert.ok(over <= 0, `long string results: ${over} bytes held beyond the reservation`);
  assert.ok(got["cbind copies"] <= 0, `cbind() response copies: ${got["cbind copies"]} bytes held beyond the reservations`);
  for (const src of ["aggregate(n, b, length)", "aggregate(d, b, length)", "aggregate(n ~ h, d, length)"]) {
    const [before, refused, open] = got[src];
    assert.ok(refused, `${src}: refused`);
    assert.ok(before !== null && before < 50000, `${src}: ${before} bytes built before its first reservation`);
    assert.equal(open, 0, `${src}: nothing left reserved`);
  }
});

// merge() of 20,000 rows on a string and a double key, and of 50,000 on a double key, all = TRUE and sorted, of one row
// of 5,000 key columns a side, of 50,000 rows by none and no columns, with a 100,000-character suffix or column
// name (new name text, numbered or given again, and the warning's), and with several keys, one a factor's long label,
// a text beyond the BMP or the row names: what it holds beyond its inputs (CPython's
// traced memory) fits what is open at each reservation it enters, with that reservation, at each sort, set, sum and
// zip it makes inside one, and at its peak; with no memory, merge() of 50,000 rows is refused at its first
// reservation, before it builds anything per row
test("§8.5: merge() holds no more than it reserves, and is refused before it builds anything", () => {
  const src = `
import json, sys, builtins, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem, merge as M
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
for src in ['a <- data.frame(s = paste0("k", 1:20000), n = (1:20000) + 0.5, v = 1:20000)',
            'b <- data.frame(s = paste0("k", 20001:2), n = (20001:2) + 0.5, w = (1:20000) * 2)',
            'p <- data.frame(k = (1:50000) + 0.5, v = 1:50000)', 'q <- data.frame(k = (50000:1) + 0.5, w = 1:50000)',
            "zx <- data.frame(k = 1:50000)[FALSE]", "zy <- data.frame(k = 1)[FALSE]",
            'sf <- paste(rep("s", 100000), collapse = "")', "s1 <- data.frame(k = 1, v = 10)",
            "s2 <- data.frame(k = 1, v = 20)",
            'kq <- paste(rep("q", 1000), collapse = "")', "xq <- data.frame(k = rep(kq, 100), v = 1:100)",
            "yq <- data.frame(k = rep(kq, 100), w = 1:100)",
            "e0 <- data.frame(k = numeric(0))", "rk <- data.frame(k = (1:20000) + 0.5)",
            'kl <- paste(rep("q", 200000), collapse = "")', "ls2 <- data.frame(k = rep(kl, 2), j = 2:1)",
            "fk <- data.frame(k = factor(rep(kq, 40)), j = 1:40)",
            'uk <- data.frame(k = rep(paste0(kl, "\u{1F600}"), 10), j = 1:10)',
            "rl <- data.frame(j = 1:10, row.names = paste0(kl, 1:10))",
            "f0 <- data.frame(k = 1)", "f1 <- data.frame(k = 1, v = 11)", "inc <- (1:50000) + 0.25",
            "flags <- rep(TRUE, 50000)"]:
    s.evaluate(parse(src)[0])
# (one row of 5,000 key columns each side: merge's plan is a column at a time)
from _rill.values import RVector
from _rill.frames import make_df, _auto_rows
# (a column named by 100,000 characters each side, suffixed in the result)
for nm, v in (("l1", 10.0), ("l2", 20.0)):
    s.globals[nm] = make_df([RVector("double", [1.0]), RVector("double", [v])], ["k", "v" * 100000], _auto_rows(1))
for nm in ("wx", "wy"):
    s.globals[nm] = make_df([RVector("double", [float(i)]) for i in range(5000)], ["k%d" % i for i in range(5000)],
                            _auto_rows(1))
# (ten columns of one long name; ten named v; 20,000 columns)
def named(names):
    return make_df([RVector("double", [1.0]) for _ in names], names, _auto_rows(1))
s.globals["rn"] = named(["k"] + ["v" * 100000] * 10)
s.globals["rv"] = named(["k"] + ["v"] * 10)
s.globals["ky"] = named(["v" * 100000 + ".y", "j"])
s.globals["ny"] = named(["k", "j", "v" * 100000 + ".y"])
s.globals["wide"] = named(["k%d" % i for i in range(20000)])
out = {}
real_enter = mem.Reservation.__enter__
# (reading the machine's free memory takes a buffer of its own for a moment, 128 KB, which isn't merge's)
mem._allowance = lambda: (1 << 40, None)
tracemalloc.start()
worst = [None]
def note(over):
    worst[0] = over if worst[0] is None else max(worst[0], over)
def entering(self):
    note(tracemalloc.get_traced_memory()[0] - base - mem.open_bytes() - self.nbytes)
    asked[0] = max(asked[0], mem.open_bytes() + self.nbytes)
    return real_enter(self)
def sampled(f):
    def run(*a, **k):
        r = f(*a, **k)
        if mem.open_bytes():
            note(tracemalloc.get_traced_memory()[0] - base - mem.open_bytes())
        return r
    return run
for src in ["merge(a, b, all = TRUE)", "merge(p, q, all = TRUE)", "merge(wx, wy)", "merge(zx, zy)",
            'merge(s1, s2, by = "k", suffixes = c(sf, ".y"))', 'merge(l1, l2, by = "k")',
            "merge(xq, yq)", "merge(e0, rk)", "merge(ls2, ls2)", "merge(fk, fk, sort = FALSE)", "merge(fk, fk)",
            "merge(uk, uk, sort = FALSE)", 'merge(rl, rl, by = c("row.names", "j"))',
            'merge(rv, f1, by = "k", suffixes = c(sf, ".y"))', "merge(rn, f0)", "merge(f0, rn)",
            "merge(rn, rn, by = 1)", 'merge(ky, ny, by.x = 1, by.y = "k")', "merge(p, q, incomparables = inc)"]:
    e = parse("r <- " + src)[0]
    s.evaluate(e)
    s.evaluate(parse("rm(r)")[0])
    worst[0] = None
    asked = [0]
    M.sorted, M.sum, M.set, M.zip = (sampled(f) for f in (builtins.sorted, builtins.sum, builtins.set, builtins.zip))
    base = tracemalloc.get_traced_memory()[0]
    tracemalloc.reset_peak()
    mem.Reservation.__enter__ = entering
    try:
        s.evaluate(e)
    finally:
        mem.Reservation.__enter__ = real_enter
        del M.sorted, M.sum, M.set, M.zip
    # (and the peak, the result kept as r included, within the most reserved at once)
    note(tracemalloc.get_traced_memory()[1] - base - asked[0])
    out[src] = [worst[0], len(s.lookup("r").attrs["row.names"].data)]
    s.evaluate(parse("rm(r)")[0])
first = []
def enter(self):
    if not first:
        first.append(tracemalloc.get_traced_memory()[0] - base)
    return real_enter(self)
mem.SMALL_BYTES = 0
mem._allowance = lambda: (0, None)
for src in ["merge(p, q)", "merge(wide, wide)", "merge(f0, f0, by = flags)"]:
    e = parse(src)[0]
    first.clear()
    mem.Reservation.__enter__ = enter
    base = tracemalloc.get_traced_memory()[0]
    try:
        s.evaluate(e)
        refused = False
    except _memguard.SagebrushMemoryError:
        refused = True
    finally:
        mem.Reservation.__enter__ = real_enter
    out[src] = [first[0] if first else None, refused, mem.open_bytes()]
# (a by that is too long is R's error, found without a copy of it)
mem._allowance = lambda: (10000, None)
e = parse("merge(f0, f0, by = flags)")[0]
base = tracemalloc.get_traced_memory()[0]
tracemalloc.reset_peak()
try:
    s.evaluate(e)
    out["long by"] = ["no error", 0]
except Exception as err:
    out["long by"] = [getattr(err, "message", repr(err)), tracemalloc.get_traced_memory()[1] - base]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  // (within 4 KB: the evaluator's own frames and arguments for the call, beyond merge's)
  for (const [src, n] of [["merge(a, b, all = TRUE)", 20001], ["merge(p, q, all = TRUE)", 50000], ["merge(wx, wy)", 1],
                          ["merge(zx, zy)", 50000], ['merge(s1, s2, by = "k", suffixes = c(sf, ".y"))', 1],
                          ['merge(l1, l2, by = "k")', 1], ["merge(xq, yq)", 10000], ["merge(e0, rk)", 0],
                          ["merge(ls2, ls2)", 2], ["merge(fk, fk, sort = FALSE)", 40], ["merge(fk, fk)", 40],
                          ["merge(uk, uk, sort = FALSE)", 10], ['merge(rl, rl, by = c("row.names", "j"))', 10],
                          ['merge(rv, f1, by = "k", suffixes = c(sf, ".y"))', 1], ["merge(rn, f0)", 1],
                          ["merge(f0, rn)", 1], ["merge(rn, rn, by = 1)", 1],
                          ['merge(ky, ny, by.x = 1, by.y = "k")', 1],
                          ["merge(p, q, incomparables = inc)", 50000]] as const) {
    const [over, rows] = got[src];
    assert.equal(rows, n, `${src}: the merge is built`);
    assert.ok(over <= 4096, `${src}: ${over} bytes held beyond the reservations`);
  }
  for (const [src, most] of [["merge(p, q)", 50000], ["merge(wide, wide)", 10000],
                             ["merge(f0, f0, by = flags)", 10000]] as const) {
    const [before, refused, open] = got[src];
    assert.ok(refused, `${src}: refused`);
    assert.ok(before !== null && before < most, `${src}: ${before} bytes built before its first reservation`);
    assert.equal(open, 0, `${src}: nothing left reserved`);
  }
  assert.equal(got["long by"][0], "'by' must match number of columns");
  assert.ok(got["long by"][1] < 20000, `a long by: ${got["long by"][1]} bytes`);
});

// (review of merge()) sizing the collation keys of an inner join on several keys reads the keys' own strings, never
// the rows' joined text: with a 1,000,000-character key, what it builds while it measures is a few hundred bytes
test("§8.5: merge() measures several keys' collation keys without joining them", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import collate
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
for src in ['lk <- paste(rep("z", 1000000), collapse = "")', "px <- data.frame(k = lk, j = 1, v = 1)",
            "py <- data.frame(k = lk, j = 1, w = 2)"]:
    s.evaluate(parse(src)[0])
e = parse("r <- merge(px, py)")[0]
s.evaluate(e)
s.evaluate(parse("rm(r)")[0])
real = collate.key_bytes
grown = []
def measured(strings):
    before = tracemalloc.get_traced_memory()[0]
    tracemalloc.reset_peak()
    n = real(strings)
    grown.append(tracemalloc.get_traced_memory()[1] - before)
    return n
tracemalloc.start()
collate.key_bytes = measured
try:
    s.evaluate(e)
finally:
    collate.key_bytes = real
print(json.dumps([max(grown) if grown else None, len(grown)]))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const [grown, calls] = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.ok(calls > 0, "the keys were measured");
  assert.ok(grown < 50000, `${grown} bytes built while measuring the keys`);
});

// (review of #3573) a factor's summaries over 10,000 codes or levels: max, min and range of an ordered factor stream the
// codes and share its levels, and an error's call holds only the start of them, built within its reservation: at
// each reservation they enter, and at their peak, what they hold beyond their inputs (CPython's traced memory) is
// under a byte a code beyond what is reserved
test("§8.5: summaries of a long factor build nothing per code before their reservation", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session, RError
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse('o <- factor(rep(c("a", "b"), 5000), ordered = TRUE)')[0])
s.evaluate(parse('f <- factor(rep(c("a", "b"), 5000))')[0])
s.evaluate(parse('m <- factor(c("v1", "v2"), levels = paste0("v", 1:10000), ordered = TRUE)')[0])
out = {}
real_enter = mem.Reservation.__enter__
tracemalloc.start()
for src in ["max(o)", "min(o)", "range(o)", "sum(f)", "max(o, f)", "range(m)"]:
    e = parse(src)[0]
    for _ in range(2):
        try:
            s.evaluate(e)
        except RError:
            pass
    seen, asked = [], [0]
    def entering(self):
        seen.append(tracemalloc.get_traced_memory()[0] - base - mem.open_bytes() - self.nbytes)
        asked[0] = max(asked[0], mem.open_bytes() + self.nbytes)
        return real_enter(self)
    mem.Reservation.__enter__ = entering
    base = tracemalloc.get_traced_memory()[0]
    tracemalloc.reset_peak()
    try:
        s.evaluate(e)
    except RError:
        pass
    finally:
        mem.Reservation.__enter__ = real_enter
    # (and its peak, the error's call included, within the most it reserved)
    seen.append(tracemalloc.get_traced_memory()[1] - base - asked[0])
    out[src] = [max(seen), len(seen) - 1]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [over, entries]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(entries > 0, `${code}: reserved`);
    assert.ok(over < 10000, `${code}: ${over} bytes held beyond the reservations`);
  }
});

// (Codex on #23683) the vectors made of the data frames are held until the summary ends, a level is not copied for the
// dimnames, and the number of intervals is looked at without a copy of the numbers
test("§8.5: data frames' summaries, tapply() without simplifying and cut() into Inf intervals stay within their reservations", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session, RError
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
for pre in ["d <- data.frame(x = rep(1, 8192), y = rep(2L, 8192))", "g <- factor(1, levels = 1:160000)", "x <- rep(1, 200000)",
            "f <- factor(rep(1, 10000))", "z <- data.frame(row.names = 1:10000)", "h <- rep(list(f), 40)"]:
    s.evaluate(parse(pre)[0])
d16 = ", ".join(["d"] * 16)
out = {}
real_enter = mem.Reservation.__enter__
tracemalloc.start()
for src in ["sum(%s)" % d16, "prod(%s)" % d16, "max(%s)" % d16, "range(%s)" % d16, "tapply(1, g, sum, simplify = FALSE)",
            "cut(x, Inf)", "tapply(z, h, sum)", "matrix(f, 100)", "unlist(list(f, 1))"]:
    e = parse(src)[0]
    for _ in range(2):
        try:
            s.evaluate(e)
        except RError:
            pass
    seen, asked = [], [0]
    def entering(self):
        seen.append(tracemalloc.get_traced_memory()[0] - base - mem.open_bytes() - self.nbytes)
        asked[0] = max(asked[0], mem.open_bytes() + self.nbytes)
        return real_enter(self)
    mem.Reservation.__enter__ = entering
    base = tracemalloc.get_traced_memory()[0]
    tracemalloc.reset_peak()
    try:
        s.evaluate(e)
    except RError:
        pass
    finally:
        mem.Reservation.__enter__ = real_enter
    # (and its peak, the error's call included, within the most it reserved)
    seen.append(tracemalloc.get_traced_memory()[1] - base - asked[0])
    out[src] = [max(seen), len(seen) - 1]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [over]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(over < 10000, `${code}: ${over} bytes held beyond the reservations`);
  }
});

test("§8.5: terms() reserves its whole peak first, refused one byte short", () => {
  const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse("fab <- y ~ a * b")[0])
mem.SMALL_BYTES = 0
peak = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
# (the terms' lists: an entry per variable of each term, 4, two per variable, and 8)
want = (7 * 8 + 7 * 136 + 2 * 92 + 256 * 7) + 9 * (8 + 32 + 1) + (9 * 32 + 6 * 136 + 6 * 32 + 18 * 8 + 2 * 8)
mem._allowance = lambda: (want - mem.open_bytes(), None)
s.evaluate(parse("t <- terms(fab)")[0])
at = peak[0]
mem._allowance = lambda: (want - 1 - mem.open_bytes(), None)
try:
    s.evaluate(parse("t <- terms(fab)")[0])
    short = "admitted"
except _memguard.SagebrushMemoryError:
    short = "refused"
print(json.dumps([want, at, short, mem.open_bytes()]))
`);
  const [want, at, short, open] = got;
  assert.equal(at, want, `terms(y ~ a * b): the whole peak reserved (${at} of ${want})`);
  assert.equal(short, "refused", "terms(y ~ a * b): refused one byte short");
  assert.equal(open, 0, "terms(y ~ a * b): nothing left reserved");
});

// (on the host's CPython, whose tracemalloc counts every allocation, as cat's measured-peak test runs)
test("§8.5: terms()' and all.vars()' measured peaks stay within their reservations (large formulas)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
v = " + ".join("a%d" % i for i in range(1, 13))
big = {"power": "y ~ (%s)^3" % v,
       "long names": "y ~ " + " + ".join("variable_with_a_long_name_%d" % i for i in range(300)),
       "calls": "y ~ " + " + ".join("log(x%d, base = 2)" % i for i in range(200)),
       "interactions": "y ~ (a + b + c + d):(e + g + h + i):(j + k) + a * b * c * d * e",
       "function default": "y ~ offset(function(x = g(%s)) x)" % ", ".join(["a"] * 20000),
       "escaped strings": "y ~ offset(function(x = g(%s)) x)" % ", ".join(['"' + "\\\\001" * 4000 + '"'] * 10)}
for i, f in enumerate(big.values()):
    s.evaluate(parse("f%d <- %s" % (i, f))[0])
mem.SMALL_BYTES = 0
mem._allowance = lambda: (1 << 40, None)
peak = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
for i, what in enumerate(big):
    for code in ("t <- terms(f%d)" % i, "v <- all.vars(f%d)" % i):
        peak[0] = 0
        tracemalloc.start()
        base = tracemalloc.get_traced_memory()[0]
        s.evaluate(parse(code)[0])
        used = tracemalloc.get_traced_memory()[1] - base
        tracemalloc.stop()
        out["%s: %s" % (what, code)] = [used, peak[0], mem.open_bytes()]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [what, [used, reserved, left]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(used > 1000, `${what}: the measure saw the work (${used})`);
    assert.ok(used <= reserved, `${what}: allocated ${used} bytes, reserved ${reserved}`);
    assert.equal(left, 0, `${what}: nothing left reserved`);
  }
});

test("print uses the default max.print limit", () => {
  const result = rill("print(rep(1, 100001))", ROOT);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  // R 4.5.3's stdout, including the omission notice.
  assert.equal(createHash("sha256").update(result.stdout).digest("hex"),
    "ac6cfe208818fad5255d19c21cb0136d66a38a4346f8c3b2566bf6bde9add662");
});

// (review of the string comparisons) comparing strings walks them in place: two strings of 1,000,001 characters
// compare without anything as long as them being built (the collation keys' tuples were 16 bytes a character), so
// the measured peak stays far below the strings' size; on the host's CPython, whose tracemalloc counts every
// allocation (outer() run once first, as its module loads at its first call)
// A5 base graphics: a session whose host shows figures (the R notebook, the Jupyter kernel) shows the page a cell
// draws once, at the end of the cell, as an SVG whose description carries R's title, axis labels and ticks
// (fh-000: par("usr") 1.35656 5.58044 9.46 34.84 and axTicks 2:5, seq(10, 30, 5), R 4.5.3); without that, as under
// Rscript, nothing is shown or printed
test("A5: plot() and abline() show one figure per cell when the host shows figures, and nothing otherwise", () => {
  const src = `
import builtins, json, sys
sys.path.insert(0, "lib")
import _rill
shown = []
builtins.__pyjs_display__ = lambda obj: (shown.append(obj), True)[1]
demo = ('plot(mtcars$wt, mtcars$mpg, xlab="Weight (1000 lbs)", ylab="Miles per Gallon", '
        'main="Fuel Efficiency vs Vehicle Weight", pch=19)\\n'
        'trend <- lm(mpg ~ wt, data=mtcars)\\nabline(trend, col="red", lwd=2)\\n')
out = []
quiet = _rill.run(demo, out.append, out.append)
before = len(shown)
_rill.host_shows_figures()
cell = _rill.run_cell(demo)
after_cell = len(shown)
later = _rill.run_cell("abline(h = 20)")
svg = shown[0]._repr_mimebundle_()["image/svg+xml"] if shown else ""
print(json.dumps({"quiet": [quiet, "".join(out), before], "cell": [cell, after_cell], "later": later,
                  "text": shown[0].text if shown else None, "ticks": [t in svg for t in (">2<", ">5<", ">10<", ">30<")],
                  "red": "#ff0000" in svg.lower() or "red" in svg}))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.deepEqual(got.quiet, [0, "", 0]);
  assert.deepEqual(got.cell, [0, 1]);
  assert.equal(got.later, 1);
  assert.equal(got.text, 'Plot: "Fuel Efficiency vs Vehicle Weight"; 32 points, line through 2 points; x (Weight (1000 lbs)) from 1.357 to 5.58, y (Miles per Gallon) from 9.46 to 34.84');
  assert.deepEqual(got.ticks, [true, true, true, true]);
  assert.equal(got.red, true);
});

// #3840: a program run by the command line shows its figures as the other modes' are, each page as R shows each
// (a page when the next plot() replaces it, the last at the program's end, also after an error), where Rscript writes
// them all to Rplots.pdf; the run before host_shows_figures, as above, shows none
test("A5: a program's run shows each page it draws, the last at its end, an error's end too, once the host shows figures", () => {
  const src = `
import builtins, json, sys
sys.path.insert(0, "lib")
import _rill
shown = []
builtins.__pyjs_display__ = lambda obj: (shown.append(obj.text), True)[1]
_rill.host_shows_figures()
out = []
two = _rill.run('plot(1:3, 4:6)\\ncat("between\\\\n")\\nplot(1:5)\\nabline(1, 1)\\n', out.append, out.append)
n_two = len(shown)
err = _rill.run('plot(1:3)\\nstop("boom")\\n', out.append, out.append)
none = _rill.run('cat(1)\\n', out.append, out.append)
print(json.dumps({"two": [two, n_two], "err": err, "after_err": len(shown), "none": len(shown), "shown": shown}))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.deepEqual(got.two, [0, 2]);
  assert.equal(got.err, 1);
  assert.equal(got.after_err, 3, "the page drawn before the error, shown at the program's end");
  assert.equal(got.none, 3, "a program that draws nothing shows nothing");
  assert.match(got.shown[0], /^Plot: 3 points; x \(1:3\)/);
  assert.match(got.shown[1], /^Plot: 5 points, line through 2 points/);
});

// (#5308 review) a console keeps its page from one input to the next, as R's does: a later input's points() draws on
// it and shows it again; and a plot() whose type or style check fails has already started its page, as R's (R 4.5.3:
// tryCatch(plot(1:5, type = "q"), ...) then points() draws on page 2), a bare one: no axes, box or labels drawn
test("A5: a console keeps its page between inputs; a plot() failing in plot.xy leaves its new, bare page current", () => {
  const src = `
import builtins, json, sys
sys.path.insert(0, "lib")
import _rill
shown = []
builtins.__pyjs_display__ = lambda obj: (shown.append(obj), True)[1]
_rill.host_shows_figures(console=True)
a = _rill.run_cell("plot(1:3)")
b = _rill.run_cell('points(1, 2, col = "red")')
c = _rill.run_cell("lines(1:3)")
d = _rill.run_cell("x <- 1")
console = [a, b, c, d, [f.text for f in shown]]
shown.clear()
out, err = [], []
st = _rill.run('plot(1:3); tryCatch(plot(1:5, type = "q"), error = function(e) points(1, 2, col = "red"))', out.append, err.append)
svg2 = shown[1]._repr_mimebundle_()["image/svg+xml"] if len(shown) > 1 else ""
recover = [st, "".join(err), [f.text for f in shown], ">1<" in svg2 or ">2<" in svg2]
print(json.dumps({"console": console, "recover": recover}))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  const [a, b, c, d, texts] = got.console;
  assert.deepEqual([a, b, c, d], [0, 0, 0, 0], "overlays at later inputs draw on the kept page");
  assert.equal(texts.length, 3, "shown after each input that changed the page, not after one that didn't");
  assert.match(texts[1], /^Plot: 3 points, 1 point;/);
  assert.match(texts[2], /^Plot: 3 points, 1 point, line through 3 points;/);
  const [st, err, rtexts, ticks2] = got.recover;
  assert.equal(st, 0, err);
  assert.equal(rtexts.length, 2, "two pages, as R's two PDF pages");
  assert.match(rtexts[0], /^Plot: 3 points;/);
  assert.match(rtexts[1], /^Plot: 1 point;/, "the red point on page 2");
  assert.equal(ticks2, false, "page 2 is bare: plot.xy failed before its axes were drawn");
});

test("#3840: sagebrush --figures DIR keeps an R program's figures as SVG files, as Python's (-c, a .R file, stdin)", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-figures-"));
  try {
    const run = (args: string[], input = "") => spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8", input, timeout: 120000 });
    writeFileSync(join(dir, "two.R"), 'plot(1:3, 4:6)\nplot(1:5)\ncat("done\\n")\n');
    for (const [name, args, input] of [
      ["file", ["--figures", "f1", "two.R"], ""],
      ["-c", ["--figures", "f2", "--rill", "-c", "plot(1:3, 4:6); plot(1:5)"], ""],
      ["stdin", ["--figures", "f3", "--rill", "-"], "plot(1:3, 4:6)\nplot(1:5)\n"],
    ] as const) {
      mkdirSync(join(dir, args[1]));
      const r = run([...args], input);
      assert.equal(r.status, 0, `${name}: ${r.stderr}`);
      assert.deepEqual(readdirSync(join(dir, args[1])).sort(), ["figure-1.svg", "figure-2.svg"], name);
      assert.match(readFileSync(join(dir, args[1], "figure-1.svg"), "utf8"), /^<svg [^>]*aria-label="Plot: 3 points/, name);
      assert.match(r.stdout, new RegExp(`Saved ${args[1]}/figure-1\\.svg \\(Plot: 3 points`), name);
    }
    // (without --figures: a directory of the run's own, said so, and removed at exit, as Python's)
    const r = run(["two.R"]);
    assert.equal(r.status, 0, r.stderr);
    const saved = /Saved (\S+figure-1\.svg)/.exec(r.stdout);
    assert.ok(saved && r.stdout.includes("(figures are removed when sagebrush exits; sagebrush --figures DIR keeps them)"), r.stdout);
    assert.equal(existsSync(saved![1]), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The corpus's process-of-its-own check (test/rill-corpus-run.ts runAlone) runs `--rill -c` with
// SAGEBRUSH_RILL_FIGURES=off: the figures aren't shown, as run_cases' sessions show none, so a plotting case's output is
// R's alone, the same on both paths; without it the same program shows its figure (the test above)
test("SAGEBRUSH_RILL_FIGURES=off: `--rill -c` prints R's output only, as the corpus's fresh session does", () => {
  const src = 'r <- curve(x + 1, 0, 1, n = 3); print(r$y); plot(1:3); cat("done\\n")';
  const alone = runAlone(src);
  assert.deepEqual(alone, { stdout: "[1] 1.0 1.5 2.0\ndone\n", stderr: "", status: 0 });
  const py = `import json, _rill\nprint(json.dumps(_rill.run_cases([["c", ${JSON.stringify(src)}]])))\n`;
  const session = JSON.parse(spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: 120000 }).stdout)[0];
  assert.deepEqual({ stdout: session.stdout, stderr: session.stderr, status: session.status }, alone);
  // (any other value, or none, keeps the command line's figures)
  for (const env of [{ ...process.env, SAGEBRUSH_RILL_FIGURES: "on" }, { ...process.env, SAGEBRUSH_RILL_FIGURES: undefined }]) {
    const r = spawnSync(process.execPath, [CLI, "--rill", "-c", src], { encoding: "utf8", timeout: 120000, env });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^\[1\] 1\.0 1\.5 2\.0\nPlot: line through 3 points;[^]*\nSaved \S+figure-1\.svg \(Plot: line through 3 points/);
    // (the last page is shown when the program ends, after its output)
    assert.match(r.stdout, /\ndone\nPlot: 3 points;[^\n]*\nSaved \S+figure-2\.svg \(Plot: 3 points[^\n]*\n$/);
  }
});

// A5: what a figure draws that Rscript's output doesn't show: R's colours (col2rgb's values, not CSS's), titles and
// labels as written ("$x$" isn't math), a symbol's size from cex, and type "b"'s segments stopping short of the points
test("A5: figures use R's colours, literal text, cex and type b's gaps", () => {
  const src = `
import builtins, json, re, sys
sys.path.insert(0, "lib")
import _rill
shown = []
builtins.__pyjs_display__ = lambda obj: (shown.append(obj), True)[1]
_rill.host_shows_figures()
_rill.run_cell('plot(1:3, c(1, 3, 2), type = "b", col = "purple", pch = 19, main = "$test$", xlab = "$x$")\\npoints(2, 1.5, cex = 2)\\nabline(h = 2, col = 8)\\nlines(1:3, col = "gray50")')
svg = shown[0]._repr_mimebundle_()["image/svg+xml"]
radii = sorted(set(float(r) for r in re.findall(r'<circle[^>]* r="([0-9.]+)"', svg)))
print(json.dumps({"n": len(shown), "purple": "#A020F0" in svg, "css_purple": "#800080" in svg.upper(),
                  "gray8": "#9E9E9E" in svg, "gray50": "#7F7F7F" in svg, "title": "$test$" in svg, "xlab": "$x$" in svg,
                  "radii": radii, "text": shown[0].text}))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.equal(got.n, 1);
  assert.deepEqual([got.purple, got.css_purple, got.gray8, got.gray50, got.title, got.xlab], [true, false, true, true, true, true]);
  // (R 4.5.3's pdf(): a circle of radius 2.70 points at cex = 1, and twice that at cex = 2)
  assert.deepEqual(got.radii, [2.7, 5.4]);
  assert.ok(got.text.startsWith('Plot: "$test$"; line through 2 points, line through 2 points, 3 points'), got.text);
});

// #6207: with y missing, a matrix of two or more columns gives its first column as x and its second as y (?xy.coords),
// labelled by its column names, or as m[,1] and m[,2] without them (R, a black box: plot(cbind(1:3, 4:6)) has
// par("usr") 0.92 3.08 3.92 6.08); a one-column matrix is still against its index, and with y given the matrix is a
// vector
test("A5: plot(), points() and lines() of a matrix draw its first column against its second", () => {
  const src = `
import builtins, json, sys
sys.path.insert(0, "lib")
import _rill
shown = []
builtins.__pyjs_display__ = lambda obj: (shown.append(obj), True)[1]
_rill.host_shows_figures(console=True)
out = {}
for key, code in (("two", "plot(cbind(1:3, 4:6))"), ("named", "m <- cbind(a = 1:3, b = c(4, NA, 6)); plot(m)"),
                  ("three", "plot(cbind(1:3, 4:6, 7:9), xlab = 'u')"), ("one", "plot(matrix(1:3, 3))"),
                  ("with_y", "plot(cbind(1:3, 4:6), 1:6)"), ("short_y", "plot(cbind(1:3, 4:6), 1:3)"),
                  ("na_name", "plot(matrix(1:6, 3, dimnames = list(NULL, c(NA, 'b'))))"),
                  ("na_xlab", "plot(matrix(1:6, 3, dimnames = list(NULL, c(NA, 'b'))), xlab = 'u')"),
                  ("low", "plot(1:9); points(cbind(1:3, 4:6)); lines(matrix(c(1, 2, 7, 8), 2))")):
    n = len(shown)
    st = _rill.run_cell(code)
    out[key] = [st, shown[-1].text if len(shown) > n else _rill.cell_error()[0]]
    if st == 0:
        out[key].append([it[1] for it in _rill.graphics._page(_rill.session()).items])
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.deepEqual(got.two, [0, "Plot: 3 points; x (cbind(1:3, 4:6)[,1]) from 0.92 to 3.08, y (cbind(1:3, 4:6)[,2]) from 3.92 to 6.08",
    [[[1, 4], [2, 5], [3, 6]]]]);
  assert.deepEqual(got.named, [0, "Plot: 2 points; x (a) from 0.92 to 3.08, y (b) from 3.92 to 6.08", [[[1, 4], [2, null], [3, 6]]]]);
  assert.deepEqual(got.three, [0, "Plot: 3 points; x (u) from 0.92 to 3.08, y (cbind(1:3, 4:6, 7:9)[,2]) from 3.92 to 6.08",
    [[[1, 4], [2, 5], [3, 6]]]]);
  assert.deepEqual(got.one, [0, "Plot: 3 points; x (Index) from 0.92 to 3.08, y (matrix(1:3, 3)) from 0.92 to 3.08",
    [[[1, 1], [2, 2], [3, 3]]]]);
  assert.deepEqual(got.with_y.slice(0, 2), [0, "Plot: 6 points; x (cbind(1:3, 4:6)) from 0.8 to 6.2, y (1:6) from 0.8 to 6.2"]);
  assert.deepEqual(got.short_y, [1, "'x' and 'y' lengths differ"]);
  assert.deepEqual(got.na_name, [1, "Sagebrush's R doesn't support plot() of a matrix with an NA column name yet"]);
  assert.deepEqual(got.na_xlab.slice(0, 2), [0, "Plot: 3 points; x (u) from 0.92 to 3.08, y (b) from 3.92 to 6.08"]);
  assert.equal(got.low[0], 0);
  assert.deepEqual(got.low[2].slice(1), [[[1, 4], [2, 5], [3, 6]], [[1, 7], [2, 8]]]);
});

// (#10621 review) a single distinct value along an axis: R widens the window by 40% of the value each way, or to
// -1..1 around 0, before its 4% (R's par("usr"), a black box: plot(cbind(2, 4:6)) 1.136 2.864 3.92 6.08, axTicks(1)
// 1.5 2 2.5; plot(0) 0.568 1.432 -1.08 1.08; ylim = c(4, 4) 2.272 5.728); the axis labels are deparse1(substitute(x)):
// a name without backticks, and a deparse of several lines joined by spaces (`wide data`[,1] is wide data[,1], {m} is
// "{     m }")
test("A5: plot() of a single distinct value widens the window as R's; labels are deparse1's", () => {
  const src = `
import builtins, json, re, sys
sys.path.insert(0, "lib")
import _rill
shown = []
builtins.__pyjs_display__ = lambda obj: (shown.append(obj), True)[1]
_rill.host_shows_figures()
out = {}
for key, code in (("col", "plot(cbind(2, 4:6))"), ("vec", "plot(c(-3, -3, -3), 4:6)"), ("zero", "plot(0)"),
                  ("ylim", "plot(1:3, ylim = c(4, 4))"), ("tiny", "plot(c(1e-300, 1e-300), 1:2)"),
                  ("name", "\`wide data\` <- cbind(1:3, 4:6); plot(\`wide data\`)"), ("brace", "m <- cbind(1:3, 4:6); plot({m})"),
                  ("vec_labels", "\`a b\` <- 1:3; plot(\`a b\` + 1, {\`a b\`})"),
                  ("small", "plot(cbind(3e-12, 4:6))"), ("small_neg", "plot(cbind(-3e-12, 4:6))")):
    n = len(shown)
    st = _rill.run_cell(code)
    out[key] = [st, shown[-1].text if len(shown) > n else _rill.cell_error()[0]]
    if key in ("col", "small", "small_neg"):
        out[key].append(sorted(set(re.findall(r">([-0-9.e]+)<", shown[-1]._repr_mimebundle_()["image/svg+xml"]))))
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.deepEqual(got.col, [0, "Plot: 3 points; x (cbind(2, 4:6)[,1]) from 1.136 to 2.864, y (cbind(2, 4:6)[,2]) from 3.92 to 6.08",
    ["1.5", "2.0", "2.5", "4.0", "4.5", "5.0", "5.5", "6.0"]]);
  assert.deepEqual(got.vec, [0, "Plot: 3 points; x (c(-3, -3, -3)) from -4.296 to -1.704, y (4:6) from 3.92 to 6.08"]);
  assert.deepEqual(got.zero, [0, "Plot: 1 point; x (Index) from 0.568 to 1.432, y (0) from -1.08 to 1.08"]);
  assert.deepEqual(got.ylim, [0, "Plot: 3 points; x (Index) from 0.92 to 3.08, y (1:3) from 2.272 to 5.728"]);
  assert.deepEqual(got.tiny, [1, "Sagebrush's R doesn't support plot() of a x range this narrow yet"]);
  assert.deepEqual(got.name, [0, "Plot: 3 points; x (wide data[,1]) from 0.92 to 3.08, y (wide data[,2]) from 3.92 to 6.08"]);
  assert.deepEqual(got.brace, [0, "Plot: 3 points; x ({     m }[,1]) from 0.92 to 3.08, y ({     m }[,2]) from 3.92 to 6.08"]);
  // (the ticks of a step below 1e-11 were rounded to 12 decimals, two of them at 2e-12 and two at 4e-12: R's axTicks(1)
  // 2.0e-12 2.5e-12 3.0e-12 3.5e-12 4.0e-12)
  assert.deepEqual(got.small[2].filter((t: string) => t.endsWith("e-12")), ["2.0e-12", "2.5e-12", "3.0e-12", "3.5e-12", "4.0e-12"]);
  assert.deepEqual(got.small_neg[2].filter((t: string) => t.endsWith("e-12")), ["-2.0e-12", "-2.5e-12", "-3.0e-12", "-3.5e-12", "-4.0e-12"]);
  assert.deepEqual(got.vec_labels, [0, "Plot: 3 points; x (`a b` + 1) from 1.92 to 4.08, y ({     `a b` }) from 0.92 to 3.08"]);
});

// #5330: colour 0 is the background colour (?par, ?col2rgb), transparent on R's devices: plot(1:3, col = 0) is R
// 4.5.3's page of plot(1:3, type = "n"), axes and no points, and points(), lines() and abline() in it draw nothing
test("#5330: col = 0 draws in the background colour, nothing visible", () => {
  const src = `
import json, re, sys
sys.path.insert(0, "lib")
import _rill
from _rill import graphics
items = {}
def svg(code):
    # (every call must complete, as R's do: an error or refusal part way would leave the page unchanged too)
    s = _rill.Session(sys.stdout.write, sys.stderr.write)
    assert _rill._run(s, code, sys.stderr.write) == 0, code
    items[code] = len(s.graphics_page.items)
    return re.sub(r"sbclip\\d+", "sbclip", graphics._Figure([s.graphics_page]).svg)
overlay = "plot(1:3); points(2, 2, col = 0); lines(1:3, col = 0.0); abline(h = 2, v = 2, a = 0, b = 1, col = 0)"
pairs = [("plot(1:3, col = 0)", 'plot(1:3, type = "n")'), ('plot(1:3, col = 0L, type = "b")', 'plot(1:3, type = "n")'),
         (overlay, "plot(1:3)")]
out = [svg(a) == svg(b) for a, b in pairs]
# (the plot's points, points()'s, lines()'s and abline()'s three lines: all on the page, drawn in the background)
out.append(items[overlay])
out.append(svg("plot(1:3, col = 0)").count("<circle"))
out.append(svg("plot(1:3, col = 8)").count("#9E9E9E") > 0)
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim().split("\n").pop()!), [true, true, true, 6, 0, true]);
});

// A5: what the renderer can't draw as R does is refused, never drawn wrong or crashed: windows too wide for the
// drawing's scale or narrower than the renderer keeps, and symbols past a million pixels; after a refusal the next
// cell starts with no page. type "b" keeps a short segment between close points; cex 0 and lwd 0 draw
test("A5: refused windows and symbol sizes, type b's short segments, cex and lwd 0", () => {
  const src = `
import builtins, json, sys
sys.path.insert(0, "lib")
import _rill
shown = []
builtins.__pyjs_display__ = lambda obj: (shown.append(obj), True)[1]
_rill.host_shows_figures()
out = {}
for key, code in (("wide", "plot(c(-8.5e307, 8.5e307), 1:2)"), ("next", "points(1, 2)"), ("narrow", "plot(c(5e-13, 5.1e-13), 1:2)"),
                  ("cex", "plot(1:3, cex = 1e308, pch = 19)"), ("short", 'plot(c(.4, .4415, .9), c(.5, .5, .9), xlim = c(0, 1), ylim = c(0, 1), type = "b", pch = 19)'),
                  ("zero", 'plot(1:3, type = "l", cex = 0); abline(h = 2, lwd = 0)'),
                  # (R draws a type "b" segment only when it is longer than 0.2 inch, whatever cex: read from R's PDF)
                  ("big", 'plot(c(.4, .46, .9), c(.5, .5, .9), xlim = c(0, 1), ylim = c(0, 1), type = "b", pch = 19, cex = 3)'),
                  ("small", 'plot(c(.4, .425, .9), c(.5, .5, .9), xlim = c(0, 1), ylim = c(0, 1), type = "b", pch = 19, cex = .5)'),
                  ("o0", 'plot(1:3, type = "o", cex = 0, lwd = 0, pch = 19)'),
                  # (at exactly 0.2 inch R draws a stroke of no length, a dot; just below, nothing; just above, a stroke)
                  ("at", 'plot(c(0, 3), c(1, 1), xlim = c(0, 80), ylim = c(0, 2), type = "b", cex = 0, lwd = 8)'),
                  ("below", 'plot(c(0, 2.99), c(1, 1), xlim = c(0, 80), ylim = c(0, 2), type = "b", cex = 0, lwd = 8)'),
                  ("above", 'plot(c(0, 3.01), c(1, 1), xlim = c(0, 80), ylim = c(0, 2), type = "b", cex = 0, lwd = 8)')):
    n = len(shown)
    st = _rill.run_cell(code)
    err = _rill.cell_error()
    out[key] = [st, len(shown) - n, shown[-1].text if len(shown) > n else None, "inf" in (shown[-1].svg if len(shown) > n else "")]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  for (const k of ["wide", "narrow", "cex"]) assert.deepEqual(got[k].slice(0, 2), [1, 0], k);
  assert.deepEqual(got.next.slice(0, 2), [1, 0]);
  assert.equal(got.short[0], 0);
  assert.ok(got.short[2].startsWith("Plot: line through 2 points, line through 2 points, 3 points"), got.short[2]);
  assert.equal(got.short[3], false);
  assert.equal(got.zero[0], 0);
  assert.ok(got.zero[2].startsWith("Plot: line through 3 points, horizontal line at y = 2"), got.zero[2]);
  assert.ok(got.big[2].startsWith("Plot: line through 2 points, line through 2 points, 3 points"), got.big[2]);
  assert.ok(got.small[2].startsWith("Plot: line through 2 points, 3 points"), got.small[2]);
  assert.ok(got.o0[2].startsWith("Plot: line through 3 points; "), got.o0[2]);
  assert.ok(got.at[2].startsWith("Plot: line through 2 points; "), got.at[2]);
  assert.ok(got.below[2].startsWith("Plot: empty; "), got.below[2]);
  assert.ok(got.above[2].startsWith("Plot: line through 2 points; "), got.above[2]);
});

test("§8.5: string comparisons build nothing proportional to the strings", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill.eval import Session
from _rill.parse import parse
from _rill.values import RVector
s = Session(lambda t: None, lambda t: None)
s.globals["x"] = RVector("character", ["a" * 1000000 + "a"])
s.globals["y"] = RVector("character", ["A" * 1000000 + "b"])
s.evaluate(parse("outer(1, 1, '<')")[0])
out = {}
for code in ["x < y", "y >= x", "x <= x", "outer(x, y, '<')"]:
    tracemalloc.start()
    v = s.evaluate(parse(code)[0])
    out[code] = [tracemalloc.get_traced_memory()[1], v.data[0]]
    tracemalloc.stop()
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.deepEqual(Object.values(got).map((v: any) => v[1]), [true, true, true, true]);
  for (const [code, [peak]] of Object.entries<any>(got)) {
    assert.ok(peak < 100000, `${code}: ${peak} bytes allocated for strings of 1,000,001 characters`);
  }
});

// (model frames) model.frame() reserves the kept-rows flags, its columns, the row names and the dropped rows'
// positions and names, each for every row, before it builds them; model.matrix() its whole matrix, with its names,
// after the frame; on the host's CPython, whose tracemalloc counts every allocation, each measured peak stays within
// what it reserved (100,000 rows with missing values, a factor and strings; the model frame's own measure is part of
// model.matrix()'s)
test("§8.5: model.frame()'s and model.matrix()'s measured peaks stay within their reservations", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
import _rill.models as M
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse("d <- data.frame(y = rep(c(1, NA, 3, 4), 25000), x = rep(c(2, 3, NA, 5), 25000), g = factor(rep(c('a', 'b'), 50000)), s = rep(c('p', 'q', NA, 'r'), 25000))")[0])
s.evaluate(parse("d2 <- data.frame(y = as.numeric(1:100000), x = as.numeric(1:100000))")[0])
# (review) a factor of 300 levels, 298 of them over 1,024 characters, on 2 rows: the columns' names are the long part
s.evaluate(parse('lv <- c("a", "b", paste0(paste(rep("x", 1030), collapse = ""), 1:298))')[0])
s.evaluate(parse('d5 <- data.frame(y = 1:2, g = factor(c("a", "b"), levels = lv))')[0])
mem.SMALL_BYTES = 0
mem._allowance = lambda: (1 << 40, None)
peak = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
real_mf = M.model_frame
used = [0]
def measured(sess, call, args):
    tracemalloc.start()
    try:
        return real_mf(sess, call, args)
    finally:
        used[0] = tracemalloc.get_traced_memory()[1]
        tracemalloc.stop()
M.ENTRIES["model.frame"] = measured
real_mm = M.model_matrix
def measured_mm(sess, call, args):
    tracemalloc.start()
    try:
        return real_mm(sess, call, args)
    finally:
        used[0] = tracemalloc.get_traced_memory()[1]
        tracemalloc.stop()
M.ENTRIES["model.matrix"] = measured_mm
out = {}
for code in ["m <- model.frame(y ~ x + g + s, d)", "m <- model.frame(y ~ x, d2)", "m <- model.frame(y ~ ., d)",
             "m <- model.frame(y ~ x, d, na.action = 'na.pass')", "m <- model.matrix(y ~ x * g + s, d)",
             "m <- model.matrix(y ~ x, d2)", "m <- model.matrix(y ~ g:s - 1, d)", "m <- model.matrix(y ~ g, d5)"]:
    peak[0] = 0
    s.evaluate(parse(code)[0])
    out[code] = [used[0], peak[0], mem.open_bytes()]
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [used, reserved, left]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.ok(used > 100000, `${code}: the measure saw the work (${used})`);
    assert.ok(used <= reserved, `${code}: allocated ${used} bytes, reserved ${reserved}`);
    assert.equal(left, 0, `${code}: nothing left reserved`);
  }
});

// (review of the model frames) model.matrix() counts its columns and reserves them, and model.frame() its row
// names, before it builds either: under a 128 KiB allowance a 17,577-column matrix (three 26-level factors'
// interaction) and a 100,000-row frame are refused with nothing proportional built (on the host's CPython)
test("§8.5: model.matrix() and model.frame() refuse before building their columns or row names", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse('d <- data.frame(y = 1:3, a = factor(c("a","b","c"), levels = letters), b = factor(c("a","b","c"), levels = letters), c = factor(c("a","b","c"), levels = letters))')[0])
s.evaluate(parse("x <- 1:100000")[0])
# (review) a factor of 12,000 levels on 2 rows: its levels, not its rows, set the work
s.evaluate(parse('d4 <- data.frame(y = 1:2, g = factor(c("1", "2"), levels = as.character(1:12000)))')[0])
s.evaluate(parse("m0 <- model.matrix(y ~ 1, d)")[0])
s.evaluate(parse("f0 <- model.frame(~ 1)")[0])
mem.SMALL_BYTES = 0
out = {}
for code in ["m <- dim(model.matrix(y ~ a:b:c, d))", "f <- dim(model.frame(~ x))", "m <- dim(model.matrix(y ~ g, d4))"]:
    mem._allowance = lambda: (131072 - mem.open_bytes(), None)
    tracemalloc.start()
    try:
        s.evaluate(parse(code)[0])
        res = "admitted"
    except _memguard.SagebrushMemoryError:
        res = "refused"
    out[code] = [res, tracemalloc.get_traced_memory()[1], mem.open_bytes()]
    tracemalloc.stop()
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  for (const [code, [res, peak, left]] of Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!))) {
    assert.equal(res, "refused", `${code}: refused under the allowance`);
    assert.ok(peak < 65536, `${code}: ${peak} bytes allocated before the refusal`);
    assert.equal(left, 0, `${code}: nothing left reserved`);
  }
});

// (review of the model matrices) 140 two-level factors' (g0 + ... + g139)^2 is 9,870 terms: their plans are
// reserved from the factors matrix before any is built, so under a 1 MiB allowance the matrix is refused with the
// measured peak within it (R 4.5.3 builds it, 2 x 9871), and at full capacity it stays within its reservations
test("§8.5: model.matrix() reserves the plans of many terms before building them", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse('d7 <- data.frame(y = 1:2, %s)' % ", ".join('g%d = factor(c("a", "b"))' % k for k in range(140)))[0])
s.evaluate(parse("t7 <- terms(y ~ (%s)^2)" % " + ".join("g%d" % k for k in range(140)))[0])
s.evaluate(parse("m7 <- model.frame(t7, d7)")[0])
# (review) the same with numbers: each term's plan is its numbers' shared picks
s.evaluate(parse('d8 <- data.frame(y = 1:2, %s)' % ", ".join('g%d = c(1.5, 2)' % k for k in range(140)))[0])
s.evaluate(parse("t8 <- terms(y ~ (%s)^2)" % " + ".join("g%d" % k for k in range(140)))[0])
s.evaluate(parse("m8 <- model.frame(t8, d8)")[0])
s.evaluate(parse("m0 <- model.matrix(~ 1, d7)")[0])
mem.SMALL_BYTES = 0
peak = [0]
real = mem.Reservation.__enter__
def spy(self):
    r = real(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = []
for cap, src in ((1 << 20, "dim(model.matrix(t7, m7))"), (1 << 40, "dim(model.matrix(t7, m7))"),
                 (3200000, "dim(model.matrix(t8, m8))"), (1 << 40, "dim(model.matrix(t8, m8))")):
    mem._allowance = lambda: (cap - mem.open_bytes(), None)
    peak[0] = 0
    tracemalloc.start()
    try:
        res = list(s.evaluate(parse(src)[0]).data)
    except _memguard.SagebrushMemoryError:
        res = "refused"
    out.append([res, tracemalloc.get_traced_memory()[1], peak[0], cap])
    tracemalloc.stop()
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 300000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  for (const k of [0, 2]) {
    const [[res1, used1, , cap1], [res2, used2, reserved2]] = [got[k], got[k + 1]];
    assert.equal(res1, "refused");
    assert.ok(used1 < cap1, `${used1} bytes allocated under a ${cap1}-byte allowance`);
    assert.deepEqual(res2, [2, 9871]);
    assert.ok(used2 <= reserved2, `allocated ${used2} bytes, reserved ${reserved2}`);
  }
});

// (review of the model matrices) a character variable's levels are sorted by their collation keys as
// collate.Sorting admits them: 32 strings of 20,000 accented characters are refused under 256 KiB with the measured
// peak within it, and at full capacity the 32 x 32 matrix stays within its reservations (on the host's CPython)
test("§8.5: model.matrix() sorts a character variable's levels within its reservations (collation keys)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse('d <- data.frame(y = 1:32, x = paste0(paste(rep("\\u00e9", 20000L), collapse = ""), 1:32))')[0])
s.evaluate(parse("m <- model.frame(y ~ x, d)")[0])
s.evaluate(parse("m0 <- model.matrix(~ 1, d)")[0])
mem.SMALL_BYTES = 0
peak = [0]
real = mem.Reservation.__enter__
def spy(self):
    r = real(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = []
for cap in (262144, 1 << 40):
    mem._allowance = lambda: (cap - mem.open_bytes(), None)
    peak[0] = 0
    tracemalloc.start()
    try:
        res = list(s.evaluate(parse("dim(model.matrix(y ~ x, m))")[0]).data)
    except _memguard.SagebrushMemoryError:
        res = "refused"
    out.append([res, tracemalloc.get_traced_memory()[1], peak[0], cap])
    tracemalloc.stop()
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const [[res1, used1, , cap1], [res2, used2, reserved2]] = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.equal(res1, "refused");
  assert.ok(used1 < cap1, `${used1} bytes allocated under a ${cap1}-byte allowance`);
  assert.deepEqual(res2, [32, 32]);
  assert.ok(used2 <= reserved2, `allocated ${used2} bytes, reserved ${reserved2}`);
});

// (review of the model matrices) a variable no kept term uses costs nothing: a model frame's 12,000-level factor
// response is not coded by model.matrix(y ~ x, m), so it is admitted under a 256 KiB allowance (R 4.5.3 builds it)
// (review of the model matrices) a 5,000-level factor's interactions with 80 numbers on 2 rows are 400,000 columns:
// their plan is counted from the levels' ranges, not lists of them, so under a 4 MiB allowance the matrix is refused
// with the measured peak within the allowance (on the host's CPython)
test("§8.5: model.matrix() plans many interaction columns within the allowance", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse('d6 <- data.frame(y = 1:2, g = factor(c("1", "2"), levels = as.character(1:5000)), %s)' % ", ".join("x%d = c(1.5, 2)" % k for k in range(80)))[0])
s.evaluate(parse("m0 <- model.matrix(~ 1, d6)")[0])
mem.SMALL_BYTES = 0
cap = 4 << 20
mem._allowance = lambda: (cap - mem.open_bytes(), None)
tracemalloc.start()
try:
    s.evaluate(parse("m <- dim(model.matrix(y ~ %s, d6))" % " + ".join("g:x%d" % k for k in range(80)))[0])
    res = "admitted"
except _memguard.SagebrushMemoryError:
    res = "refused"
print(json.dumps([res, tracemalloc.get_traced_memory()[1], cap, mem.open_bytes()]))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const [res, peak, cap, left] = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.equal(res, "refused");
  assert.ok(peak < cap, `${peak} bytes allocated under a ${cap}-byte allowance`);
  assert.equal(left, 0);
});

test("§8.5: model.matrix() reserves nothing for an unused response's levels", () => {
  const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse('d <- data.frame(y = factor(c("1", "2"), levels = as.character(1:12000)), x = c(1.5, 2))')[0])
s.evaluate(parse("m <- model.frame(y ~ x, d)")[0])
s.evaluate(parse("m0 <- model.matrix(~ 1, d)")[0])
mem.SMALL_BYTES = 0
mem._allowance = lambda: (262144 - mem.open_bytes(), None)
v = s.evaluate(parse("dim(model.matrix(y ~ x, m))")[0])
print(json.dumps(v.data))
`);
  assert.deepEqual(got, [2, 2]);
});

// (review of the named-matrix printing) a matrix with element names prints whole or not at all: refused part way
// for memory, nothing of it is written (R 4.5.3 prints it; the refusal must not leave half a matrix)
test("§8.5: a named matrix refused while printing writes nothing", () => {
  const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
import _memguard
out = []
s = Session(out.append, lambda t: None)
s.evaluate(parse("m <- matrix(1:128, 16)")[0])
s.evaluate(parse('names(m) <- c(paste(rep("a", 4096), collapse = ""), rep("b", 127))')[0])
s.evaluate(parse("f <- formatC(m)")[0])
s.evaluate(parse("print(f)")[0])
whole = len("".join(out))
del out[:]
mem.SMALL_BYTES = 0
mem._allowance = lambda: (60000 - mem.open_bytes(), None)
try:
    s.evaluate(parse("print(f)")[0])
    res = "admitted"
except _memguard.SagebrushMemoryError:
    res = "refused"
print(json.dumps([res, len("".join(out)), whole > 4096]))
`);
  assert.deepEqual(got, ["refused", 0, true]);
});

// (review of the named-matrix printing) printing it streams within what it reserves: the names' print is reserved
// before the matrix is written, and nothing is held back to join at the end (a 16 x 8 matrix of 4-byte characters
// and a 1,024-character name, about 1.3 MB of output; on the host's CPython, whose tracemalloc counts everything)
// (review of the named-matrix printing: memory that shrinks between its parts) the first reservation admitted, then
// no memory left at all: the print is whole, its one reservation held through both parts (it was half a matrix
// with a refusal after attr(,"names") when the names' part reserved again)
test("§8.5: a named matrix prints whole or nothing when memory shrinks after its admission", () => {
  const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
import _memguard
out = []
s = Session(out.append, lambda t: None)
s.evaluate(parse("m <- matrix(1:128, 16)")[0])
s.evaluate(parse('names(m) <- c(paste(rep("a", 4096), collapse = ""), rep("b", 127))')[0])
s.evaluate(parse("f <- formatC(m)")[0])
s.evaluate(parse("print(f)")[0])
whole = "".join(out)
del out[:]
mem.SMALL_BYTES = 0
calls = [0]
def shrinking():
    calls[0] += 1
    return ((1 << 30) if calls[0] == 1 else 0) - mem.open_bytes(), None
mem._allowance = shrinking
try:
    s.evaluate(parse("print(f)")[0])
    res = "admitted"
except _memguard.SagebrushMemoryError:
    res = "refused"
printed = "".join(out)
print(json.dumps([res, printed == whole or printed == "", len(printed), len(whole)]))
`);
  assert.equal(got[1], true, `printed ${got[2]} of ${got[3]} characters (${got[0]})`);
  assert.equal(got[0], "admitted");
});

test("§8.5: a named matrix's print stays within its reservations (measured)", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
out = []
s = Session(out.append, lambda t: None)
s.evaluate(parse('m <- matrix("\\\\U0001F642", 16, 8)')[0])
s.evaluate(parse('names(m) <- c(paste(rep("\\\\U0001FFFE", 1024), collapse = ""), rep("b", 127))')[0])
mem.SMALL_BYTES = 0
mem._allowance = lambda: (1 << 40, None)
peak = [0]
real = mem.Reservation.__enter__
def spy(self):
    r = real(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
tracemalloc.start()
s.evaluate(parse("print(m)")[0])
print(json.dumps([tracemalloc.get_traced_memory()[1], peak[0], len("".join(out))]))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const [used, reserved, chars] = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.ok(chars > 1000000, `the print was written (${chars} characters)`);
  assert.ok(used <= reserved, `allocated ${used} bytes, reserved ${reserved}`);
});

// (review of the named-matrix printing) the matrix's print and the names' are reserved one after the other, not
// together: a 128 x 1 matrix with a 3,072-character column name and a 1,024-character element name is admitted under
// an allowance of exactly the larger of the two (R 4.5.3 prints it, 529,559 bytes)
test("§8.5: a named matrix prints under an allowance of its larger part", () => {
  const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
import _memguard
out = []
s = Session(out.append, lambda t: None)
s.evaluate(parse('m <- matrix(1:128, 128, dimnames = list(NULL, paste(rep("c", 3072), collapse = "")))')[0])
s.evaluate(parse('names(m) <- c(paste(rep("a", 1024), collapse = ""), rep("b", 127))')[0])
s.evaluate(parse("f <- formatC(m)")[0])
s.evaluate(parse("g <- formatC(matrix(1:128, 128, dimnames = list(NULL, paste(rep('c', 3072), collapse = ''))))")[0])
mem.SMALL_BYTES = 0
peaks = []
real = mem.Reservation.__enter__
def spy(self):
    r = real(self)
    peaks.append(mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
mem._allowance = lambda: (1 << 40, None)
need = 0
for part in ("print(g)", "print(names(f))"):
    del peaks[:]
    s.evaluate(parse(part)[0])
    need = max(need, max(peaks))
del out[:]
mem._allowance = lambda: (need - mem.open_bytes(), None)
try:
    s.evaluate(parse("print(f)")[0])
    res = "admitted"
except _memguard.SagebrushMemoryError:
    res = "refused"
print(json.dumps([res, len("".join(out))]))
`);
  assert.deepEqual(got, ["admitted", 529559]);
});

test("Date loads on first use and reserves calendar sequences and formatting before building", () => {
  const got = py(`
import json, sys
from _rill import mem, strings
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
cold = "_rill.dates" not in sys.modules
s.evaluate(parse('x <- as.Date("2024-01-31")')[0])
warm = "_rill.dates" in sys.modules
from _rill import dates
mem.SMALL_BYTES = 0
mem._allowance = lambda: (8192 - mem.open_bytes(), None)
built = []
def fail(*args):
    built.append(True)
    raise AssertionError("allocated before reservation")
dates._days = strings._piece = fail
out = {}
for src in ('seq(x, length.out = 1000000, by = "month")', 'format(x, "%9999999999999999999Y")'):
    try:
        s.evaluate(parse(src)[0])
        out[src] = "admitted"
    except _memguard.SagebrushMemoryError:
        out[src] = mem.open_bytes()
print(json.dumps([cold, warm, built, list(out.values())]))
`);
  assert.deepEqual(got, [true, true, [], [0, 0]]);
});

test("sprintf's errors quote a conversion without its position and with its asterisk's value (#3852)", () => {
  // (R 4.5.3, black box: the quoted text drops "n$", writes "*" or "*n$" as its argument's value and keeps the rest)
  const cases: [string, string][] = [
    ['sprintf("%1$s %1$d", as.Date(0:1))', "'%d'; use format %s for character objects"],
    ['sprintf("%1$5d", 1.5)', "'%5d'; use format %f, %e, %g or %a for numeric objects"],
    ['sprintf("%1$*2$d", 1.5, 3L)', "'%3d'; use format %f, %e, %g or %a for numeric objects"],
    ['sprintf("%*d", 3L, 1.5)', "'%3d'; use format %f, %e, %g or %a for numeric objects"],
    ['sprintf("%*d", -3L, 1.5)', "'%-3d'; use format %f, %e, %g or %a for numeric objects"],
    ['sprintf("%-*d", -3L, 1.5)', "'%--3d'; use format %f, %e, %g or %a for numeric objects"],
    ['sprintf("%5.*d", 2L, 1.5)', "'%5.2d'; use format %f, %e, %g or %a for numeric objects"],
    ['sprintf("%*d", 3.7, 1.5)', "'%3d'; use format %f, %e, %g or %a for numeric objects"],
    ['sprintf("%1$005d", 1.5)', "'%005d'; use format %f, %e, %g or %a for numeric objects"],
    ['sprintf("%2$-+05.3f", 3L, "a")', "'%-+05.3f'; use format %s for character objects"],
    ['sprintf("%1$x", TRUE)', "'%x'; use format %d or %i for logical objects"],
    ['sprintf("%1$.*2$f", "x", -1L)', "'%.-1f'; use format %s for character objects"],
    ['sprintf(c("%2$s", "%2$*1$d"), c(3L, 4L), "a")', "'%4d'; use format %s for character objects"],
    ['sprintf(c("%2$s", "%2$.*1$d"), c(3L, -4L), "a")', "'%.-4d'; use format %s for character objects"],
  ];
  const src = cases
    .map(([c]) => `cat(tryCatch(${c}, error = function(e) conditionMessage(e)), "\\n", sep = "")`)
    .join("\n");
  const result = rill(src, ROOT);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.split("\n").slice(0, -1), cases.map(([, m]) => "invalid format " + m));
});

// (#3543) a Date predictor in a model frame stays a Date column: kept through na.action's row subsetting, printed as
// dates, "other" in dataClasses, and still Dates when the frame's rows are picked (outputs of R 4.5.3)
test("model.frame() keeps a Date variable as a Date column", () => {
  const ok = (src: string, out: string) => {
    const r = rill(src, ROOT);
    assert.equal(r.stderr, "", src);
    assert.equal(r.stdout, out, src);
  };
  ok("x <- as.Date(0:2); model.frame(y ~ x, data.frame(y = 1:3))[[2]]",
     '[1] "1970-01-01" "1970-01-02" "1970-01-03"\n');
  ok("x <- as.Date(c(0, NA, 2)); y <- c(1, 2, 5); m <- model.frame(y ~ x); m; attr(m, \"na.action\"); " +
     "attr(attr(m, \"terms\"), \"dataClasses\")",
     "  y          x\n1 1 1970-01-01\n3 5 1970-01-03\n2 \n2 \nattr(,\"class\")\n[1] \"omit\"\n" +
     "        y         x \n\"numeric\"   \"other\" \n");
  ok("x <- as.Date(c(0, NA, 2)); y <- c(1, 2, 5); m <- model.frame(y ~ x, na.action = NULL); m; m[3, 2]; " +
     "head(m, 1); data.frame(m, z = 1:3)",
     "  y          x\n1 1 1970-01-01\n2 2       <NA>\n3 5 1970-01-03\n[1] \"1970-01-03\"\n" +
     "  y          x\n1 1 1970-01-01\n" +
     "  y          x z\n1 1 1970-01-01 1\n2 2       <NA> 2\n3 5 1970-01-03 3\n");
  // (a named Date column keeps its names and class through row selection and data.frame(), R 4.5.3)
  ok("x <- as.Date(c(a = 0L, b = 1L, c = 2L)); y <- 1:3; m <- model.frame(y ~ x); names(m$x); names(m[2, 2]); " +
     "names(m[2, ]$x); names(head(m, 2)$x); names(tail(m, 2)$x); names(data.frame(m)$x); class(m[2, 2]); " +
     "class(head(m, 2)$x); class(data.frame(m)$x)",
     '[1] "a" "b" "c"\n[1] "b"\n[1] "b"\n[1] "a" "b"\n[1] "b" "c"\n[1] "a" "b" "c"\n' +
     '[1] "Date"\n[1] "Date"\n[1] "Date"\n');
});

test("the dplyr family loads at the first library() of one of its packages, never at Rill's start", () => {
  const got = py(`
import json, sys, io
import _rill
from _rill.eval import Session
from _rill.parse import parse
fam = lambda: sorted(m for m in sys.modules if m.startswith("_rill.dplyr") or m == "_rill.tibble")
out = io.StringIO()
s = Session(out.write, out.write)
s.evaluate(parse("x <- data.frame(a = 1:2); print(x)")[0])
s.evaluate(parse("print(x)")[0])
cold = fam()
s.evaluate(parse("library(tibble)")[0])
warm = fam()
print(json.dumps([cold, "_rill.dplyr.attach" in warm, "_rill.tibble" in warm]))
`);
  assert.deepEqual(got, [[], true, true]);
});

// (#7763's final-round review, item 1, and #7842's round 1) filter(), arrange() and mutate() admit their whole peak
// before building anything, as `[` does: with the frame already built and a 64 KiB allowance, each is refused where
// d[TRUE, , drop = FALSE] is, filter() even when no row is kept (its mask and positions are n long), and nothing
// stays reserved; columns recycled by one mutate(), tibble() or as_tibble() are admitted together
// (#10214, and the TESTS HOLD on #11758) a builtin a builtin called warns under the calling builtin's own call, as R
// 4.5.3 does (lapply(list("a"), as.integer), do.call("as.integer", list("a"))), never the enclosing function's: the
// builtin's call as its caller made it (_named_call, since #16614).  A callback of sapply() still warns with no call,
// where R names FUN(X[[i]], ...) (#11572, #16669)
test("warnings: a builtin or callback a builtin called inside a function is never under the enclosing call (#11572)", () => {
  for (const [src, stderr] of [
    ['f <- function() lapply(list("a"), as.integer); x <- f()',
      'Warning message:\nIn lapply(list("a"), as.integer) : NAs introduced by coercion\n'],
    ['f <- function() do.call("as.integer", list("a")); x <- f()',
      'Warning message:\nIn do.call("as.integer", list("a")) : NAs introduced by coercion\n'],
    ['f <- function() sapply(1, function(i) as.integer("h")); x <- f()', "Warning message:\nNAs introduced by coercion \n"]]) {
    assert.deepEqual(rill(src, ROOT), { stdout: "", stderr, status: 0 }, src);
  }
});

test("as.environment(-1) inside tryCatch(), try(), local() and suppressWarnings() is refused", () => {
  // (R 4.5.3 evaluates those arguments in frames of its own)
  for (const src of ['f <- function() { x <- 2; tryCatch(as.environment(-1)$x, error = function(e) 0) }; f()',
                     'f <- function() { x <- 2; try(as.environment(-1)$x) }; f()',
                     'f <- function() { x <- 2; local({ x <- 3; as.environment(-1)$x }) }; f()',
                     'f <- function() { x <- 2; suppressWarnings(as.environment(-1)$x) }; f()']) {
    const r = rill(src, ROOT);
    assert.equal(r.status, 1, src);
    assert.equal(r.stdout, "", src);
    assert.match(r.stderr, /^Error: Sagebrush's R doesn't support .* yet\n$/, src);
  }
});

// A loop of tail calls keeps no frame but the running one once its arguments are forced; arguments never forced are
// bounded by the memory allowance.  What asks about the function a tail call has replaced, an error in R 4.5.3, is
// refused, never answered.
test("tail calls: a loop's frames are let go, and match.arg(), Recall() and match.call() in an argument are refused", () => {
  const got = py(`
import json, io
import _rill
from _rill import mem, eval as ev
from _rill.parse import parse
r = {}
def run(name, src):
    out = io.StringIO()
    s = ev.Session(out.write, out.write)
    try:
        for e in parse(src):
            v = s.evaluate(e)
        r[name] = v.data[0]
    except ev.NotSupported:
        r[name] = "refused"
    except Exception as e:
        r[name] = "refused for memory" if type(e).__name__ == "SagebrushMemoryError" else type(e).__name__
def frames(s):
    """The frames reachable from the running one through its variables' promises and its parents."""
    seen, todo = [], [s.frame]
    while todo:
        f = todo.pop()
        if hasattr(f, "bindings") and not any(f is g for g in seen):
            seen.append(f)
            todo += [f.parent] + [v.env for v in f.bindings.values() if isinstance(v, ev._Promise)]
    return len(seen)
held = []
from _rill import base
base.BUILTINS["interactive"], real = (lambda s, c, a: (held.append(frames(s)), real(s, c, a))[1]), base.BUILTINS["interactive"]
run("forced", 'f <- function(n, x) if (n <= 0) { interactive(); "done" } else { length(x); Tailcall(f, n - 1, x) }\\nf(500, 1)')
run("exec", 'f <- function(n) if (n <= 0) { interactive(); "done" } else { e <- new.env(); Exec(quote(f(n - 1)), e) }\\nf(500)')
base.BUILTINS["interactive"] = real
r["frames held"] = max(held) < 5
f = "g <- function(t) t\\nf <- function(type = c('aa', 'bb')) %s\\nf('b')"
run("match.arg", f % "Tailcall(g, match.arg(type))")
run("match.arg Exec", f % "Exec(quote(g(match.arg(type))))")
run("match.arg builtin", f % "Tailcall(paste, match.arg(type), 'x')")
f = "g <- function(v) v + 1\\nf <- function(n) if (n == 0) 0 else %s\\nf(3)"
run("Recall", f % "Tailcall(g, Recall(n - 1))")
run("Recall Exec", f % "Exec(quote(Recall(n - 1)))")
run("match.call", "f <- function() Tailcall(c, match.call())\\nf()")
real = mem._allowance
mem._allowance = lambda: (0, None)
run("never forced", "f <- function(n, u) if (n <= 0) 'done' else Tailcall(f, n - 1, u + 1)\\nf(3000, 0)")
mem._allowance = real
print(json.dumps(r))
`);
  assert.deepEqual(got, {
    forced: "done", exec: "done", "frames held": true, "match.arg": "refused", "match.arg Exec": "refused",
    "match.arg builtin": "refused", Recall: "refused", "Recall Exec": "refused", "match.call": "refused",
    "never forced": "refused for memory",
  });
});

// (design §8.5, R-80 item 1) every environment result with one element per binding is reserved before it is built:
// with 70,000 bindings under a 64 KiB allowance, ls(), names(), as.list(), mget(), eapply() and list2env() are
// refused and leave nothing reserved; the same calls on 5 bindings are admitted
test("environments: ls(), names(), as.list(), mget(), eapply() and list2env() reserve their results", () => {
  const got = py(`
import json, io
import _rill
from _rill import mem
from _rill.eval import Session, EnvFrame
from _rill.parse import parse
from _rill.values import REnv, RVector
out = io.StringIO()
s = Session(out.write, out.write)
for name, n in (("big", 70000), ("small", 5)):
    f = EnvFrame(None, None)
    for i in range(n):
        f.bindings["v%d" % i] = RVector("integer", [i])
    s.globals[name] = REnv(f)
for src in ("bn <- ls(big)", "sn <- ls(small)", "bl <- as.list(big, sorted = TRUE)", "sl <- as.list(small)"):
    s.evaluate(parse(src)[0])
real = mem._allowance
r = {}
mem._allowance = lambda: (64 * 1024 - mem.open_bytes(), None)
for which in ("big", "small"):
    w = which[0]
    for src in ("length(ls(%s))", "length(names(%s))", "length(as.list(%s))", "length(mget(%sn, envir = %s))",
                "length(eapply(%s, length))", "length(list2env(%sl))"):
        src = src.replace("%sn", w + "n").replace("%sl", w + "l").replace("%s", which)
        try:
            r[src] = s.evaluate(parse(src)[0]).data[0]
        except Exception as e:
            r[src] = "refused" if type(e).__name__ == "SagebrushMemoryError" else type(e).__name__ + ": " + str(e)
        r[src + " open"] = mem.open_bytes()
mem._allowance = real
print(json.dumps(r))
`);
  for (const [k, v] of Object.entries(got)) {
    if (k.endsWith(" open")) assert.equal(v, 0, k);
    else assert.equal(v, k.includes("big") || k.includes("(b") ? "refused" : 5, k);
  }
});

// (the TESTS HOLD on #10208) the list of an environment's names (in the order made) is built inside the reservation,
// never before it: envs.order() runs with the result reserved, ls(pattern =) hands the names to the regex
// translator without copying them, and new.env(size = Inf) is a refusal, not a host error
test("environments: the names' order is built only after its reservation", () => {
  const got = py(`
import json, io
import _rill
from _rill import mem, envs, rregex
from _rill.eval import Session
from _rill.parse import parse
out = io.StringIO()
s = Session(out.write, out.write)
for src in ("e <- new.env()", "e$b <- 2", "e$a <- 1", "u <- new.env(hash = FALSE)", "u$x <- 1", "u$y <- 2"):
    s.evaluate(parse(src)[0])
seen = []
real_order, real_translate = envs.order, rregex.translate
def order(*a):
    seen.append(["order", mem.open_bytes() > 0])
    return real_order(*a)
def translate(p, names, what):
    seen.append(["translate", not isinstance(names, list)])
    return real_translate(p, names, what)
envs.order, rregex.translate = order, translate
r = {}
for src in ("names(e)", "names(as.list(e))", "names(eapply(e, length))", "ls(e, sorted = FALSE)", "names(u)",
            "ls(e, pattern = 'a')"):
    del seen[:]
    r[src] = [s.evaluate(parse(src)[0]).data, list(seen)]
envs.order, rregex.translate = real_order, real_translate
try:
    s.evaluate(parse("new.env(size = Inf)")[0])
    r["inf"] = "ran"
except Exception as e:
    r["inf"] = type(e).__name__
print(json.dumps(r))
`);
  for (const src of ["names(e)", "names(as.list(e))", "names(eapply(e, length))", "ls(e, sorted = FALSE)"]) {
    assert.deepEqual(got[src], [["b", "a"], [["order", true]]], src);
  }
  assert.deepEqual(got["names(u)"], [["y", "x"], [["order", true]]]);
  // (ls(pattern =) checks its pattern against the names it lists, its snapshot, built inside its reservation and
  // returned: no further copy, #16133)
  assert.deepEqual(got["ls(e, pattern = 'a')"], [["a"], [["translate", false]]]);
  assert.equal(got.inf, "NotSupported");
});

// (the Codex review of #10208, round 1) hidden bindings count toward the reservation of R's name order; mget()'s atomic
// fallback is never copied before admission; a promise that removes a later binding, nargs() after Recall(), and
// on.exit() or nargs() in local() are refusals, never a host exception or a wrong value
test("environments: hidden bindings and fallbacks are admitted first; what Rill can't follow is refused", () => {
  const got = py(`
import json, io
import _rill
from _rill import mem
from _rill.eval import Session, EnvFrame
from _rill.parse import parse
from _rill.values import REnv, RVector
out = io.StringIO()
s = Session(out.write, out.write)
f = EnvFrame(None, None)
for i in range(70000):
    f.bindings[".h%d" % i] = RVector("integer", [i])
s.globals["hidden"] = REnv(f)
s.evaluate(parse("fallback <- integer(70000)")[0])
real = mem._allowance
r = {}
mem._allowance = lambda: (64 * 1024 - mem.open_bytes(), None)
for src in ("length(ls(hidden, sorted = FALSE))", "length(as.list(hidden))", "length(eapply(hidden, length))",
            "names(hidden)"):
    try:
        r[src] = repr(s.evaluate(parse(src)[0]).data)
    except Exception as e:
        r[src] = "refused" if type(e).__name__ == "SagebrushMemoryError" else type(e).__name__ + ": " + str(e)
    r[src + " open"] = mem.open_bytes()
mem._allowance = real
# (mget()'s atomic fallback of the wrong length: R's error, with no copy of its 70,000 elements first)
from _rill.values import RVector as V
made, init = [0], V.__init__
def counted(self, *a, **k):
    made[0] += 1
    init(self, *a, **k)
V.__init__ = counted
try:
    s.evaluate(parse('mget("aa", ifnotfound = fallback)')[0])
except Exception as e:
    r["mget made"] = [type(e).__name__, str(e), made[0] < 10]
V.__init__ = init
for src in ('e <- new.env(hash = FALSE); e$a <- 1; delayedAssign("b", {rm(a, envir = e); 2}, assign.env = e); as.list(e)',
            'e <- new.env(hash = FALSE); e$a <- 1; delayedAssign("b", {rm(a, envir = e); 2}, assign.env = e); eapply(e, function(x) x)',
            'local({on.exit(cat("bye")); 1})', "local(nargs())"):
    s2 = Session(out.write, out.write)
    try:
        for e in parse(src):
            s2.evaluate(e)
        r[src] = "ran"
    except Exception as e:
        r[src] = type(e).__name__
print(json.dumps(r))
`);
  assert.deepEqual(got["mget made"], ["RError", "wrong length for 'ifnotfound' argument", true]);
  delete got["mget made"];
  for (const [k, v] of Object.entries(got)) {
    if (k.endsWith(" open")) assert.equal(v, 0, k);
    else if (k.includes("hidden")) assert.equal(v, "refused", k);
    else assert.equal(v, "NotSupported", k);
  }
});

// (#14728, Codex) select() and mutate() keep a frame's row names, integer, character or automatic, by sharing them:
// no copy of 150,000 row names under a 64 KiB allowance, and data.frame() of such a frame shares them too
test("dplyr: select() and mutate() share a frame's row names, never copying them past the allowance", () => {
  // (on the host's CPython, whose tracemalloc counts every allocation)
  const src = `
import json, io, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
out = io.StringIO()
s = Session(out.write, out.write)
for src in ("library(dplyr, warn.conflicts = FALSE)",
            "ch <- data.frame(x = 1:150000, row.names = as.character(150000:1))",
            "it <- data.frame(x = 1:150000)[150000:1, , drop = FALSE]", "au <- data.frame(x = 1:150000)"):
    s.evaluate(parse(src)[0])
real = mem._allowance
r = {}
for src, cap in (("select(ch, x)", 64 << 10), ("select(it, x)", 64 << 10), ("mutate(ch, y = TRUE)", 3 << 19),
                 ("mutate(it, y = TRUE)", 3 << 19), ("data.frame(it)", 32 << 20), ("select(au, x)", 64 << 10),
                 ("mutate(au, y = TRUE)", 3 << 19)):
    mem._allowance = lambda: (cap - mem.open_bytes(), None)
    tracemalloc.start()
    try:
        v = s.evaluate(parse(src)[0])
        name = src.split("(")[-1].split(",")[0].rstrip(")")
        res = [len(v.attrs["row.names"].data), v.attrs["row.names"] is s.globals[name].attrs["row.names"]]
    except Exception as e:
        res = type(e).__name__
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    mem._allowance = real
    r[src] = [res, peak < cap, mem.open_bytes()]
print(json.dumps(r))
`;
  const run = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
  assert.equal(run.status, 0, run.stderr);
  const got = JSON.parse(run.stdout.trim().split("\n").pop()!);
  assert.deepEqual(got, {
    "select(ch, x)": [[150000, true], true, 0], "select(it, x)": [[150000, true], true, 0],
    "mutate(ch, y = TRUE)": [[150000, true], true, 0], "mutate(it, y = TRUE)": [[150000, true], true, 0],
    "data.frame(it)": [[150000, true], true, 0],
    // (automatic row names are shared too: no 150,000-element 1..n built outside the allowance)
    "select(au, x)": [[150000, true], true, 0], "mutate(au, y = TRUE)": [[150000, true], true, 0],
  });
});

// (#3107, Codex) df[[-k]] is decided in constant space, and print() past max.print formats and reserves only the
// rows it shows, sharing a factor's levels: no copy of 40,000 column positions, of 10,000 levels per column, or of
// a 100,000-character string on a row left out (on the host's CPython, whose tracemalloc counts every allocation)
test("data frames: negative [[ and print() past max.print hold only what they show", () => {
  const src = `
import io, json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
# (tryCatch()'s module and an error's, loaded at the first of each: not part of what the evaluation holds)
import _rill.conditions, _rill.errors, _rill.s3
from _rill.eval import Session
from _rill.parse import parse
out = io.StringIO()
s = Session(out.write, out.write)
for src in ("wide <- data.frame(a = 1L)[rep(1L, 40000)]", "fac <- data.frame(a = factor(1:2, levels = 1:10000))[rep(1L, 20)]",
            "big <- data.frame(a = c(rep('a', 100000), paste(rep('z', 100000), collapse = '')))"):
    s.evaluate(parse(src)[0])
real = mem._allowance
r = {}
for src, opt, cap in (("tryCatch(wide[[-1L]], error = function(e) conditionMessage(e))", 99999, 64 << 10),
                      ("print(fac)", 20, 256 << 10), ("print(big)", 1, 256 << 10)):
    s.options["max.print"] = opt
    mem._allowance = lambda: (cap - mem.open_bytes(), None)
    out.seek(0); out.truncate()
    tracemalloc.start()
    try:
        v = s.evaluate(parse(src)[0])
        res = v.data[0] if src.startswith("tryCatch") else out.getvalue().splitlines()[-1]
    except Exception as e:
        res = type(e).__name__
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    mem._allowance = real
    r[src] = [res, peak < cap, mem.open_bytes()]
print(json.dumps(r))
`;
  const run = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
  assert.equal(run.status, 0, run.stderr);
  const got = JSON.parse(run.stdout.trim().split("\n").pop()!);
  assert.deepEqual(got, {
    "tryCatch(wide[[-1L]], error = function(e) conditionMessage(e))": ["attempt to select more than one element in integerOneIndex", true, 0],
    "print(fac)": [" [ reached 'max' / getOption(\"max.print\") -- omitted 1 rows ]", true, 0],
    "print(big)": [" [ reached 'max' / getOption(\"max.print\") -- omitted 100000 rows ]", true, 0],
  });
});

test("dplyr: filter(), arrange() and mutate() results are admitted as [ admits them", () => {
  const got = py(`
import json, io
import _rill
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
out = io.StringIO()
s = Session(out.write, out.write)
for src in ("library(dplyr, warn.conflicts = FALSE)", "d <- data.frame(x = 1:50000)", "e <- data.frame(x = 1:10)",
            "flags <- rep(TRUE, 50000)", "none <- rep(FALSE, 50000)", "w <- data.frame(x = 1:150000)", "wx <- w$x"):
    s.evaluate(parse(src)[0])
real = mem._allowance
def run(srcs, allowance):
    mem._allowance = lambda: (allowance - mem.open_bytes(), None)
    r = {}
    for src in srcs:
        try:
            v = s.evaluate(parse(src)[0])
            r[src] = v.data[0]
        except Exception as e:
            r[src] = "refused" if "allocate" in str(e) or type(e).__name__ == "SagebrushMemoryError" else type(e).__name__ + ": " + str(e)
        r[src + " open"] = mem.open_bytes()
    mem._allowance = real
    return r
r = run(("nrow(d[TRUE, , drop = FALSE])", "nrow(filter(d, TRUE))", "nrow(filter(d, flags))", "nrow(filter(d, none))",
         "nrow(arrange(d, x))", "nrow(mutate(d, y = 1L))", "nrow(filter(e, x > 5))", "nrow(arrange(e, x))",
         "nrow(mutate(e, y = 1L))", "nrow(arrange(d))"), 64 * 1024)
r.update(run(("ncol(mutate(w, y = TRUE))", "ncol(mutate(w, y = TRUE, z = FALSE))", "ncol(tibble(x = wx, y = TRUE))",
              "ncol(tibble(x = wx, y = TRUE, z = FALSE))", "ncol(as_tibble(list(x = wx, y = TRUE, z = FALSE)))",
              "ncol(mutate(w, y = TRUE, y = NULL, z = FALSE))", "ncol(mutate(w, y = TRUE, y = FALSE))",
              "ncol(mutate(w, y = TRUE, z = y, y = NULL, t = FALSE))",
              "ncol(mutate(w, y = TRUE, z = y, y = NULL, z = NULL, t = FALSE))",
              "ncol(mutate(w, y = TRUE, z = \`names<-\`(y, NULL), y = NULL, t = FALSE))"),
             3 * 1024 * 1024 // 2))
# (every way Rill shares a column's data list inside mutate(): the alias stays reserved while live, and once both
# references are gone nothing is left reserved)
shares = ["y", "(y)", "invisible(y)", "y[]", "\`names<-\`(y, NULL)",
          "{v <- y; names(v) <- NULL; v}", "{v <- y; v}"]
r.update(run(tuple("ncol(mutate(w, y = TRUE, z = %s, y = NULL, t = FALSE))" % e for e in shares)
             + tuple("ncol(mutate(w, y = TRUE, z = %s, y = NULL, z = NULL, t = FALSE))" % e for e in shares),
             3 * 1024 * 1024 // 2))
# (with room for both buffers, the replacement is admitted and every reservation is given back)
ok = run(("ncol(mutate(w, y = TRUE, y = FALSE))",), 4 * 1024 * 1024)
r.update({"roomy " + k: v for k, v in ok.items()})
print(json.dumps(r))
`);
  const want: Record<string, unknown> = {
    "nrow(d[TRUE, , drop = FALSE])": "refused", "nrow(filter(d, TRUE))": "refused",
    "nrow(filter(d, flags))": "refused", "nrow(filter(d, none))": "refused", "nrow(arrange(d, x))": "refused",
    "nrow(mutate(d, y = 1L))": "refused",
    // (small results are admitted under the same allowance)
    "nrow(filter(e, x > 5))": 5, "nrow(arrange(e, x))": 10, "nrow(mutate(e, y = 1L))": 10,
    // (#7842's round 2: arrange() with no keys sorts nothing and reserves nothing)
    "nrow(arrange(d))": 50000,
    // (one recycled column of 150000 fits 1.5 MiB; two, held together, don't)
    "ncol(mutate(w, y = TRUE))": 2, "ncol(mutate(w, y = TRUE, z = FALSE))": "refused",
    "ncol(tibble(x = wx, y = TRUE))": 2, "ncol(tibble(x = wx, y = TRUE, z = FALSE))": "refused",
    "ncol(as_tibble(list(x = wx, y = TRUE, z = FALSE)))": "refused",
    // (#7842's round 2: a removed column gives its reservation back)
    "ncol(mutate(w, y = TRUE, y = NULL, z = FALSE))": 2,
    // (a replaced column stays reserved until its replacement is installed: old and new y are live together)
    "ncol(mutate(w, y = TRUE, y = FALSE))": "refused",
    // (#7842's final-round delta: a buffer stays reserved while any live column aliases it; once the last one
    // goes, it is given back)
    "ncol(mutate(w, y = TRUE, z = y, y = NULL, t = FALSE))": "refused",
    "ncol(mutate(w, y = TRUE, z = y, y = NULL, z = NULL, t = FALSE))": 2,
    // (an alias through a wrapper on the same data counts too)
    "ncol(mutate(w, y = TRUE, z = \`names<-\`(y, NULL), y = NULL, t = FALSE))": "refused",
    "roomy ncol(mutate(w, y = TRUE, y = FALSE))": 2,
  };
  for (const e of ["y", "(y)", "invisible(y)", "y[]", "`names<-`(y, NULL)",
                   "{v <- y; names(v) <- NULL; v}", "{v <- y; v}"]) {
    want[`ncol(mutate(w, y = TRUE, z = ${e}, y = NULL, t = FALSE))`] = "refused";
    want[`ncol(mutate(w, y = TRUE, z = ${e}, y = NULL, z = NULL, t = FALSE))`] = 2;
  }
  for (const k of Object.keys(want)) want[k + " open"] = 0;
  assert.deepEqual(got, want);
});

// dplyr's grouping and n_distinct() reserve their peak before building it (design/rill.md §8.5): at a 1 MiB
// allowance, 10,000 groups are refused, and with room each possible group is reserved (CPython's tracemalloc
// measured 4.2 MB for this split against the 5.6 MB reserved).
test("dplyr: group_by(), count() and n_distinct() reserve their peak before building", () => {
  const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
import _memguard
s = Session(lambda t: None, lambda t: None)
for src in ("library(dplyr, warn.conflicts = FALSE)", "df <- data.frame(g = seq_len(10000L))"):
    s.evaluate(parse(src)[0])
mem._allowance = lambda: ((1 << 20) - mem.open_bytes(), None)
out = []
for src in ("group_by(df, g)", "count(df, g)", "n_distinct(df$g)"):
    try:
        s.evaluate(parse(src)[0])
        out.append("admitted")
    except _memguard.SagebrushMemoryError:
        out.append(mem.open_bytes())
from _rill.dplyr import groups
mem._allowance = lambda: (1 << 40, None)
reserved = []
real = mem.Reservation.__enter__
def spy(self):
    reserved.append(self.nbytes)
    return real(self)
mem.Reservation.__enter__ = spy
df = s.evaluate(parse("df")[0])
split = groups.split_rows(df, ["g"])
print(json.dumps([out, len(split), max(reserved) >= 10000 * groups.GROUP_BYTES]))
`);
  assert.deepEqual(got, [[0, 0, 0], 10000, true]);
});

// R's other datasets (rill-data, design/rill.md §5.6): their modules load only when a set is used; the sets Rill
// can't hold exactly yet (time series, dist, grouped data) and data()'s listing of R's titles are refused.
test("rill-data loads at a set's first use; the deferred sets and data() alone are refused", () => {
  const got = py(`
import json, sys, io
import _rill
from _rill.eval import Session, NotSupported
from _rill.parse import parse
fam = lambda: sorted(m for m in sys.modules if m == "_rill.data" or m.startswith("_rill.data."))
out = io.StringIO()
s = Session(out.write, out.write)
s.evaluate(parse("x <- mean(c(1, 2))")[0])
refused = []
def attempt(src):
    try:
        s.evaluate(parse(src)[0])
        refused.append("admitted")
    except NotSupported:
        refused.append("refused")
# (a set Rill doesn't hold is refused without loading the family: its names are in data_index.py)
for src in ("presidents", "eurodist", "DNase", "EuStockMarkets", "data()", "data(presidents)", 'data(cars, package = "stats")'):
    attempt(src)
cold = fam()
s.evaluate(parse("y <- swiss$Fertility[1]")[0])
warm = fam()
attempt('data(list = c("trees", "presidents"))')
# (data() binds each set as it builds it, in order: the one before a refused set is already bound, never held)
bound = "trees" in s.globals
print(json.dumps([cold, warm, s.evaluate(parse("y")[0]).data, refused, bound]))
`);
  assert.deepEqual(got, [[], ["_rill.data", "_rill.data.swiss"], [80.2], Array(8).fill("refused"), true]);
});

// (the Codex review of #12240) a .Random.seed that names another generator, or a position R reads outside the
// state, is refused through the CLI, never a host traceback, and set.seed doesn't silently switch generators
test("random numbers: other generators' states and positions outside the state are refused", () => {
  for (const source of [
    ".Random.seed <- 10400L; set.seed(1)",
    ".Random.seed <- c(10400L, 1L, 2L, 3L); runif(1)",
    "set.seed(1); s <- .Random.seed; s[2] <- -5L; .Random.seed <- s; runif(1)",
    "set.seed(1); s <- .Random.seed; s[2] <- NA; .Random.seed <- s; rnorm(1)",
  ]) {
    const r = rill(source, ROOT);
    assert.equal(r.status, 1, source);
    assert.match(r.stderr, /doesn't support/, source);
    assert.doesNotMatch(r.stderr, /Traceback/, source);
  }
});

// (the Codex review of #12240) runif's and rnorm's parameters are recycled where they are, not copied: one draw
// from a 262,144-element min holds well under a copy of it (8 MB as floats), on the host's CPython, whose
// tracemalloc counts every allocation
test("random numbers: parameters are read in place, never copied before the reservation", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill.eval import Session
from _rill.parse import parse
from _rill.values import RVector
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse("set.seed(1)")[0])
s.globals["x"] = RVector("integer", list(range(1, 262145)))
s.evaluate(parse("runif(1)")[0])
s.evaluate(parse("set.seed(1)")[0])
tracemalloc.start()
v = s.evaluate(parse("runif(1, x, 262146)")[0])
peak = tracemalloc.get_traced_memory()[1]
tracemalloc.stop()
print(json.dumps({"peak": peak, "value": repr(v.data[0])}))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.ok(got.peak < 1000000, `peak ${got.peak}`);
  assert.equal(got.value, "69602.7684993858");
});

// (the Codex review of #12403) sample.int reserves what it holds: zero or one draw takes no copy of the population,
// and the hashed path (a population over 1e7, at most half drawn) reserves its set of taken indices with the result
// (sizes whose result alone fits: only the pool, the moved places and the taken set pass the allowance)
test("random numbers: sample.int's population pool and the hashed path's taken set are reserved as they are held", () => {
  const got = py(`
import json
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse("set.seed(1)")[0])
real = mem._allowance
mem._allowance = lambda: (64 * 1024 - mem.open_bytes(), None)
r = {}
for code in ("sample.int(100000, 0)", "sample.int(100000, 1)", "sample.int(100000, 2)", "sample.int(10000001, 5000)", "sample.int(100000, 10000)",
             "sample.int(1000000, 5000)"):
    try:
        v = s.evaluate(parse(code)[0])
        r[code] = len(v.data)
    except Exception as e:
        r[code] = type(e).__name__
mem._allowance = real
r["open"] = mem.open_bytes()
print(json.dumps(r))
`);
  assert.deepEqual(got, { "sample.int(100000, 0)": 0, "sample.int(100000, 1)": 1, "sample.int(100000, 2)": 2,
    "sample.int(10000001, 5000)": "SagebrushMemoryError", "sample.int(100000, 10000)": "SagebrushMemoryError",
    "sample.int(1000000, 5000)": "SagebrushMemoryError", open: 0 });
});

// (the TESTS HOLD on #12403) zero and one draw build no copy of the population at all, on the host's CPython, whose
// tracemalloc counts every allocation: a 100,000-element pool would hold about 4 MB
test("random numbers: sample.int's zero and one draw build no population pool", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
s.evaluate(parse("set.seed(1)")[0])
s.evaluate(parse("sample.int(10, 2)")[0])
r = {}
for code in ("sample.int(100000, 0)", "sample.int(100000, 1)"):
    e = parse(code)[0]
    tracemalloc.start()
    v = s.evaluate(e)
    r[code] = [len(v.data), tracemalloc.get_traced_memory()[1] < 400000]
    tracemalloc.stop()
print(json.dumps(r))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim().split("\n").pop()!), { "sample.int(100000, 0)": [0, true], "sample.int(100000, 1)": [1, true] });
});

// cor() and cov() of a data frame alone are R's correlation (covariance) matrix of its columns, never R's "supply both"
// error, which is a vector's alone (stats/test_3). With use = "complete.obs" the rows without a missing value count
// (stats/test_22), after R's errors for missing observations.
test("cor() and cov() of a data frame alone are its matrix's, a vector alone R's error, and missing observations R's errors", () => {
  const got = py(`
import json
from _rill.eval import Session, NotSupported, RError
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
out = []
# (a data frame with no rows is R's matrix of NAs, whatever its columns' types; the values: rill-tests/df/test_79.R)
for src in ("cor(longley)", "cov(swiss)", "cor(matrix(c(1, 2, 3, 4, 2, 4, 6, 9), 4))", "cor(1:3)", "cov(c(1, 2, 3))",
            "cor(data.frame(x = character(0)))", "cov(data.frame(x = factor(character(0))))",
            "cor(data.frame(x = numeric(0), y = character(0)))",
            # (R's errors for missing observations come first and stay catchable)
            "cor(matrix(c(NA, 2, 3, 4), 2), use = 'all.obs')", "cov(matrix(c(NA, NA, 1, 2), 2), use = 'complete.obs')",
            "cor(data.frame(x = character(0)), use = 'all.obs')", "cor(matrix(c(NA, 2, 3, 4), 2), use = 'complete.obs')"):
    try:
        s.evaluate(parse(src)[0])
        out.append("ran")
    except NotSupported:
        out.append("refused")
    except RError as e:
        out.append(str(e.message) if hasattr(e, "message") else "error")
print(json.dumps(out))
`);
  assert.deepEqual(got, ["ran", "ran", "ran", "supply both 'x' and 'y' or a matrix-like 'x'", "supply both 'x' and 'y' or a matrix-like 'x'",
    "ran", "ran", "ran", "missing observations in cov/cor", "no complete element pairs", "'x' is empty", "ran"]);
});

// errors that arise inside R's own functions: Rill names no call ("Error: message"; the corpus holds the messages,
// stats/test_21 and test_25)
test("cor()'s, cov()'s, var()'s and sd()'s errors for na.rm, method and an empty use stand without a call", () => {
  const got = py(`
import json, _rill
out = []
for src in ("cor(1:2, 1:2, use = character(0))", "cov(1:2, 1:2, use = c('e', 'c'))", "cor(1:2, 1:2, method = c('pearson', 'kendall'))",
            "cov(1:2, 1:2, method = 1)", "cor(1:2, 1:3, use = 'p', method = 'k')", "var(1:2, na.rm = NA)", "sd(1:2, na.rm = 'yes')"):
    e = []
    _rill.run(src, lambda t: None, e.append)
    out.append("".join(e).split("\\n")[0])
# (the recycling warning says which argument, R 4.5.3)
for src in ("cor(c(1, 2), c(3, 1, NA), use = 'c', method = 'k')", "cov(c(3, 1, NA), c(1, 2), use = 'n', method = 's')"):
    e = []
    _rill.run(src, lambda t: None, e.append)
    out.append("".join(e).strip().split("\\n")[-1].strip().split("vector ")[-1])
print(json.dumps(out))
`);
  assert.deepEqual(got, ["Error: argument is of length zero", "Error: the condition has length > 1", "Error: 'arg' must be of length 1",
    "Error: 'arg' must be NULL or a character vector", "Error: not all arguments have the same length",
    "Error: missing value where TRUE/FALSE needed", "Error: argument is not interpretable as logical",
    "length (arg 1)", "length (arg 2)"]);
});

// the time limit of cor(), cov(), var() and sd() is an estimate made before the work, so both sides of it are tested on
// the estimate; ordinary data that takes under a minute is not refused, and a refusal comes at once
test("cor(), cov() and sd() are refused above an estimated minute, not below", () => {
  const got = py(`
import json
import _rill.stats as S
from _rill.eval import NotSupported
def fits(what, *a):
    try:
        S._in_time("x", what(*a))
        return True
    except NotSupported:
        return False
e, k = S._exact_seconds, S._kendall_seconds
pairs = lambda p: p * (p + 1) // 2
out = {"sd 4e6": fits(e, 4000000, 1, 1, 80), "10000 x 100": fits(e, 10000, 100, pairs(100), 80), "1000 x 300": fits(e, 1000, 300, pairs(300), 80),
       "2 x 3000": fits(e, 2, 3000, pairs(3000), 80), "2 x 5000": fits(e, 2, 5000, pairs(5000), 80),
       "10000 x 1000": fits(e, 10000, 1000, pairs(1000), 80), "widest 1e6": fits(e, 1000000, 2, 3, 2150), "widest 2e7": fits(e, 20000000, 2, 3, 2150),
       "kendall 5001": fits(k, 5001), "kendall 5e5": fits(k, 500000), "kendall 1e6": fits(k, 1000000)}
x = [float(i % 7) for i in range(1000)]
S.EXACT_SECONDS = S._exact_seconds(1000, 2, 3, S._exponents(x)[1])
at = S.column_correlation(x, x)
S.EXACT_SECONDS *= 0.999
try:
    S.column_correlation(x, x); past = "ran"
except NotSupported:
    past = "refused"
S.EXACT_SECONDS = S._kendall_seconds(1000)
kat = S.kendall_correlation(x, x)
S.EXACT_SECONDS *= 0.999
try:
    S.kendall_correlation(x, x); kpast = "ran"
except NotSupported:
    kpast = "refused"
print(json.dumps([out, at, past, kat, kpast]))
`);
  assert.deepEqual(got, [{ "sd 4e6": true, "10000 x 100": true, "1000 x 300": true, "2 x 3000": true, "2 x 5000": false,
    "10000 x 1000": false, "widest 1e6": true, "widest 2e7": false, "kendall 5001": true, "kendall 5e5": true, "kendall 1e6": false },
    1, "refused", 1, "refused"]);
});

// (use = "pairwise.complete.obs" works in two parts, the columns without a missing value and the other pairs: their
// estimates are added, and a call over the minute is refused before either part computes anything)
test("cor() of a matrix with some missing values is refused by the time of both its parts, before it computes", () => {
  const got = py(`
import json
import _rill.stats as S
from _rill.eval import NotSupported, Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
def run(code):
    for e in parse(code):
        s.evaluate(e)
kernels = {n: getattr(S, n) for n in ("_correlations", "_pair_value", "_ranks")}
def started(*a, **k):
    raise ZeroDivisionError
def begins(code):
    """Whether the call gets as far as to compute."""
    for n in kernels:
        setattr(S, n, started)
    try:
        run(code)
    except NotSupported:
        return "refused"
    except ZeroDivisionError:
        return "computes"
    finally:
        for n, f in kernels.items():
            setattr(S, n, f)
out = []
run("m <- matrix(1:1000000, 10000)")
for k in (32, 33, 34, 40):
    run("m[1, 1:%d] <- NA" % k)
    out.append(begins('cor(m, use = "pairwise")'))
run("x <- matrix(rep(1:2, 272500), 1000); x[1, 501:545] <- NA")
out.append(begins('cor(x, use = "p")'))
# (a small matrix computed at a limit of just its estimate, and refused just under it)
run("d <- matrix((1:120 * 7) %% 31, 20); d[3, 5:6] <- NA")
n, columns = 20, [[float(v) for v in s.globals["d"].data[j * 20:(j + 1) * 20]] for j in range(4)]
for method, more in (("pearson", 0), ("spearman", 11 * n * S.PAIR_RANK_SECONDS), ("kendall", S._kendall_seconds(n, 21))):
    part = columns if method == "pearson" else [S._ranks(c) for c in columns]
    pairs = 21 if method == "kendall" else 11
    whole = 0 if method == "kendall" else S._exact_seconds(n, 4, 10, max(S._exponents(c)[1] for c in part))
    both = pairs * (S.PAIR_SECONDS + n * S.PAIR_NUMBER_SECONDS) + more + whole
    for limit in (both * 1.0001, both * 0.9999):
        S.EXACT_SECONDS = limit
        out.append(begins('cor(d, use = "p", method = "%s")' % method))
    S.EXACT_SECONDS = both * 1.0001
    run('r <- cor(d, use = "p", method = "%s")' % method)
    out.append(len(s.globals["r"].data))
print(json.dumps(out))
`);
  assert.deepEqual(got, ["computes", "refused", "refused", "refused", "refused", ...Array(3).fill(["computes", "refused", 36]).flat()]);
});

// (the checks for missing observations read a matrix's or data frame's storage in place: a 70,000-row or a
// 70,000-column input, all NA or all complete, allocates nothing per row or per column, and 70,000 complete columns'
// matrix is refused before it is made; measured with tracemalloc around cor's and cov's check alone)
test("cor() and cov() of a large matrix or data frame check for missing observations without copying rows or columns", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
import _rill.stats as S
from _rill.eval import Session, NotSupported, RError
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
N = 70000
# (a complete numeric matrix is computed by _matrix, under its own reservation: only the error cases are matrices here)
for e in parse("m <- matrix(NA_real_, %d, 1); d <- data.frame(a = rep(NA_real_, %d))" % (N, N)):
    s.evaluate(e)
# (and the wide shapes: one row of N columns, as a matrix and as a data frame, all NA or all complete; and no rows)
from _rill.values import RList, RVector
def wide(v):
    attrs = {"names": RVector("character", ["V%d" % k for k in range(N)]), "class": RVector("character", ["data.frame"]),
             "row.names": RVector("integer", [1])}
    return RList([RVector("double", [v]) for _ in range(N)], attrs)
for e in parse("w <- matrix(NA_real_, 1, %d); z <- matrix(numeric(0), 0, %d)" % (N, N)):
    s.evaluate(e)
s.globals["wd"], s.globals["wd2"] = wide(None), wide(1.0)
mem.SMALL_BYTES = 0
# (measured around the outermost of _matrix and _two, whichever cor and cov call: a matrix goes to _matrix, a data
# frame to _two)
peak, depth = [0], [0]
def measuring(real):
    def measured(*a):
        depth[0] += 1
        if depth[0] == 1:
            tracemalloc.start()
        try:
            return real(*a)
        finally:
            depth[0] -= 1
            if depth[0] == 0:
                peak[0] = tracemalloc.get_traced_memory()[1]
                tracemalloc.stop()
    return measured
S._two, S._matrix = measuring(S._two), measuring(S._matrix)
out = []
for code in ('cor(m, use = "all.obs")', 'cov(m, use = "complete.obs")', 'cor(d, use = "all.obs")', 'cov(d, use = "complete.obs")',
             'cor(w, use = "all.obs")', 'cov(w, use = "complete.obs")', 'cor(wd, use = "all.obs")', 'cov(wd, use = "complete.obs")',
             'cor(wd2, use = "all.obs")', 'cov(wd2, use = "complete.obs")',
             'cor(z, use = "all.obs")', 'cov(z, use = "complete.obs")'):
    tree = parse(code)[0]
    peak[0] = 0
    try:
        s.evaluate(tree)
        got = "ran"
    except NotSupported:
        got = "refused"
    except RError as e:
        got = e.message
    except MemoryError:
        got = "too large"
    out.append([code, got, peak[0]])
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.deepEqual(got.map((g: any) => g[1]), ["missing observations in cov/cor", "no complete element pairs",
    "missing observations in cov/cor", "no complete element pairs",
    "missing observations in cov/cor", "no complete element pairs", "missing observations in cov/cor", "no complete element pairs",
    "too large", "too large", "'x' is empty", "no complete element pairs"]);
  for (const [code, result, peak] of got) {
    // (raising "too large" takes some 140 to 370 kB whatever the size; one copy of 70,000 doubles is 560,000 bytes)
    const limit = result === "too large" ? 512 * 1024 : 64 * 1024;
    assert.ok(peak > 0 && peak < limit, `${code}: allocated ${peak} bytes while checking 70,000 rows or columns`);
  }
});

// (a matrix's columns, their ranks and their exact integers are reserved together: measured on the host's CPython, whose
// tracemalloc counts every allocation, for narrow, wide and packed matrices, integers and doubles, missing values or none)
test("§8.5: cor() and cov() of a matrix stay within their reservation, for each method and use", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
from _rill import mem
from _rill.eval import Session
from _rill.parse import parse
s = Session(lambda t: None, lambda t: None)
def run(code):
    for e in parse(code):
        s.evaluate(e)
mem.SMALL_BYTES = 0
reserved = [0]
real_enter = mem.Reservation.__enter__
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
out = {}
# (the modules are loaded first)
run('cor(matrix(c(1, 2, 4, 3, 5, 1), 3), use = "pairwise", method = "spearman")')
for n, p, methods in ((2000, 49, "s"), (500, 60, "ps"), (8000, 2, "psk"), (40, 100, "ps"), (2000, 6, "psk")):
    run("i <- matrix((1:%d * 7919L) %%%% 100003L, %d); d <- i + 0.5" % (n * p, n))
    run("im <- i; im[2, 1:2] <- NA; dm <- d; dm[seq(2, %d, 2), 1] <- NA" % n)
    for x in ("i", "d", "im", "dm"):
        for method in methods:
            for use in ("pairwise", "complete"):
                code = 'r <- %s(%s, use = "%s", method = "%s")' % ("cor" if x != "d" or use == "pairwise" else "cov", x, use, method)
                tree = parse(code)[0]
                reserved[0] = 0
                tracemalloc.start()
                s.evaluate(tree)
                out["%d x %d: %s" % (n, p, code)] = [tracemalloc.get_traced_memory()[1], reserved[0]]
                tracemalloc.stop()
print(json.dumps(out))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  const got = Object.entries<any>(JSON.parse(r.stdout.trim().split("\n").pop()!));
  assert.equal(got.length, 88);
  for (const [code, [peak, reserved]] of got) {
    assert.ok(peak > 100000, `${code}: the measure saw the columns (${peak})`);
    assert.ok(peak <= reserved, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
  }
});

test("§8.5: element assignment on a list reserves its peak first, and a refusal leaves the list as it was", () => {
  const src = `
import json, sys, tracemalloc
sys.path.insert(0, "lib")
import _rill
from _rill import base, mem
from _rill.eval import Session
SETUP = ('l <- as.list(1:20000); l2 <- as.list(1:20000); nm <- paste0("k", 1:20000); m <- setNames(l, nm); '
         'v <- 1:20000 + 0.5; q <- list(a = m); d <- data.frame(a = 1:20000); i <- 1:20000')
CASES = ["l[[20001]] <- 1", "l[[40000]] <- 1", "l[[3]] <- NULL", 'l[["new"]] <- 1', 'm[["new"]] <- 1', "m$k7 <- 1", "m$k7 <- NULL",
         "l[i] <- v", "l[i] <- l2", "l[i] <- NULL", "m[nm] <- l2", "l[nm] <- l2", "l[nm] <- NULL",
         "q$a$new <- 1", 'q[[c("a", "new")]] <- 1', 'd[["b"]] <- 1:2']
real_enter, reserved, measured = mem.Reservation.__enter__, [0], []
def spy(self):
    r = real_enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
def watched(f):
    def g(sess, call, args):
        reserved[0] = 0
        # (CPython keeps up to 100 freed integers for reuse: that list is filled first, or its state, up to 3 kB, is
        # counted in some runs and not in others)
        spare = [k + 1000 for k in range(200)]
        del spare
        tracemalloc.start()
        try:
            return f(sess, call, args)
        finally:
            measured.append((tracemalloc.get_traced_memory()[1], reserved[0]))
            tracemalloc.stop()
    return g
mem.Reservation.__enter__ = spy
real = mem._allowance
for name in ("[<-", "[[<-", "$<-"):
    base.BUILTINS[name] = watched(base.BUILTINS[name])
mem.SMALL_BYTES = 0
res = []
# (the modules these assignments load on first use, loaded before anything is measured)
_rill._run(Session(res.append, res.append), 'z <- list(); z[[1]] <- 1; z["a"] <- 2; z <- data.frame(a = 1); z[["b"]] <- 1; z$a <- 2', res.append)
for code in CASES:
    for tight in (False, True):
        out = []
        s = Session(out.append, out.append)
        _rill._run(s, SETUP, out.append)
        before = {k: (list(s.globals[k].data), s.globals[k].attrs) for k in "lmqd"}
        mem._allowance = (lambda: (100000 - mem.open_bytes(), None)) if tight else real
        del measured[:]
        st = _rill._run(s, code, out.append)
        mem._allowance = real
        same = all(list(s.globals[k].data) == before[k][0] and s.globals[k].attrs == before[k][1] for k in "lmqd")
        res.append([code, tight, st, max(p for p, _ in measured), max(r for _, r in measured), mem.open_bytes(), same, "".join(out)[:60]])
print(json.dumps(res))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const res = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.equal(res.length, 32);
  for (const [code, tight, st, peak, reserved, open, same, said] of res) {
    assert.equal(open, 0, `${code}: nothing left open`);
    if (tight) {
      assert.equal(st, 1, `${code}: refused at 100,000 bytes`);
      assert.match(said, /^Error: cannot allocate/, `${code}: ${said}`);
      assert.ok(peak < 50000, `${code}: refused having held ${peak} bytes`);
      assert.equal(same, true, `${code}: the list is as it was`);
    } else {
      assert.equal(st, 0, `${code}: ${said}`);
      assert.ok(peak > 100000, `${code}: the measure saw the copy (${peak})`);
      // (a few kilobytes beside the copy: the call's own objects)
      assert.ok(peak <= reserved + 4096, `${code}: allocated ${peak} bytes, reserved ${reserved}`);
    }
  }
});

test("§8.5: unlist() of a list held many times over is refused before its elements are walked", () => {
  const src = `
import json, sys, time
sys.path.insert(0, "lib")
import _rill
from _rill import mem
from _rill.eval import Session
out = []
s = Session(out.append, out.append)
_rill._run(s, "x <- list(1); for (i in 1:34) x <- list(1, x, x); y <- list(1); for (i in 1:9) y <- list(1, y, y)", out.append)
mem._allowance = lambda: ((1 << 30) - mem.open_bytes(), None)
t = time.monotonic()
st = [_rill._run(s, code, out.append) for code in ("length(unlist(y))", "unlist(x)", "range(x)")]
print(json.dumps([st, time.monotonic() - t, mem.open_bytes(), "".join(out)]))
`;
  const r = spawnSync("python3", ["-I", "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const [st, seconds, open, out] = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.deepEqual(st, [0, 1, 1]);
  assert.ok(seconds < 20, `refused after ${seconds} s`);
  assert.equal(open, 0, "nothing left open");
  assert.match(out, /^\[1\] 1023\nError: cannot allocate vector of size 256\.0 Gb/);
});

test("sapply(), mapply(), Reduce() and outer() refuse results whose class has a length(), dim(), dim<- or dimnames<- method of the program's", () => {
  const size = "length.foo <- function(x) 2L; f <- function(i, ...) structure(i, class = \"foo\")\n", own = "simplifying results of a class with";
  const outer = "outer() whose FUN returns a class with";
  const rows: [string, string][] = [
    [size + "sapply(1:2, f)", own], [size + "mapply(f, 1:2)", own], [size + "Reduce(f, 1:3, accumulate = TRUE)", own],
    ["dim.foo <- function(x) c(1L, 2L); sapply(1:2, function(i) structure(1:2, class = \"foo\"), simplify = \"array\")", own],
    // (hidden by a value that is no function)
    [size + "g <- function() { length.foo <- 0; sapply(1:2, f) }; g()", own],
    ["`dim<-.foo` <- function(x, value) 99; g <- function() { `dim<-.foo` <- 0; outer(1, 2, function(x, y) structure(x + y, class = \"foo\")) }; g()", outer],
    ["`dim<-.foo` <- function(x, value) 99; outer(1, 2, function(x, y) structure(x + y, class = \"foo\"))", outer],
    ["`dimnames<-.foo` <- function(x, value) 99; outer(c(a = 1), 2, function(x, y) structure(x + y, class = \"foo\"))", outer],
  ];
  const r = spawnSync("python3", ["-I", "-B", "-c", `
import json, sys
sys.path.insert(0, "lib")
import _rill
print(json.dumps([[c["status"], c["stdout"], c["stderr"]] for c in _rill.run_cases([[str(i), p + "\\n"] for i, p in enumerate(json.load(sys.stdin))])]))
`], { cwd: ROOT, encoding: "utf8", input: JSON.stringify(rows.map(([p]) => p)), timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!) as [number, string, string][];
  assert.deepEqual(got.map(([status, out, err], i) => [status, out, err.includes(`doesn't support ${rows[i][1]}`)]), rows.map(() => [1, "", true]), JSON.stringify(got));
});
