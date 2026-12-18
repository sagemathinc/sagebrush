// src/r-names.ts: what an R cell binds, reads, removes and changes in place, and, failing safe, whether its text shows
// all it does.  A cell is precise only when it is provably simple: one-line statements binding names from base values
// and pure base calls.  Anything else is opaque, with a kind: "session" (library, set.seed, options), "dispatch" (a
// method R may reach unnamed: an S3 method, UseMethod, S4, a backticked or escaped name, a dotted alias), "unknown"
// (eval, source, load, <<- or assign in a function, :=, environment tricks, text that doesn't parse), or none (a
// function definition, control flow, a formula, a call not known to be pure, a statement over several lines ...).  An
// opaque cell keeps the names its text shows, for the graph's read-modify-write rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeR } from "../src/r-names";

const precise = (src: string) => {
  const a = analyzeR(src);
  assert.ok(!a.opaque, `${src}: opaque (${a.opaque ? a.why : ""})`);
  return a.names;
};
const kind = (src: string) => { const a = analyzeR(src); return a.opaque ? a.kind ?? "opaque" : "precise"; };

test("R names: a simple cell's top-level bindings are its defs, its replacement targets its changes in place", () => {
  const rows: [string, string[], string[]][] = [
    ["x <- 5", ["x"], []],
    ["x <- x + 1", ["x"], []],
    ["x <<- 3", ["x"], []],
    ["5 -> z", ["z"], []],
    ["5 ->> z", ["z"], []],
    ["y = c(a = 1, b = 2)", ["y"], []], // (= as a statement; a = 1 in a call is an argument)
    ["x <- y <- 5", ["x", "y"], []],
    ["names(x)[2] <- 'a'", ["x"], ["x"]],
    ["df$col <- 1", ["df"], ["df"]],
    ["e$f$g <- 1", ["e"], ["e"]],
    ["s@slot <- 2", ["s"], ["s"]],
    ["m[1, 2] <- 0", ["m"], ["m"]],
    ["l[[\"k\"]] <- 1", ["l"], ["l"]],
    ["attr(x, 'u') <- 2", ["x"], ["x"]],
    ["levels(df$f) <- c('a')", ["df"], ["df"]],
    ["{ p <- 1; q = 2 }", ["p", "q"], []],
    ["assign('q', 9)", ["q"], []],
    ["\"s\" <- 4", ["s"], []],
    ["p <- r\"(a\"b)\"", ["p"], []],
    ["x <- 1 # y <- 2", ["x"], []],
    ["y <- paste0('a', sum(b, 2))", ["y"], []],
  ];
  for (const [src, defs, mutates] of rows) {
    const n = precise(src);
    assert.deepEqual([[...n.defs].sort(), [...n.mutates].sort()], [defs, mutates], src);
  }
});

test("R names: rm() and remove() with literal names remove them", () => {
  assert.deepEqual([...precise("rm(a, 'b')").deleted].sort(), ["a", "b"]);
  assert.deepEqual([...precise("rm(list = c('c', 'd'))").deleted].sort(), ["c", "d"]);
  assert.deepEqual([...precise("remove(list = 'e')").deleted], ["e"]);
});

test("R names: refs are every name it mentions, string literals that are names included; a plain target only isn't read", () => {
  const n = precise("y <- get('zz') + nchar(\"mean\") + max(w)\nNULL");
  for (const r of ["get", "zz", "nchar", "mean", "max", "w"]) assert.ok(n.refs.has(r), r);
  assert.ok(!n.refs.has("y") && !n.refs.has("NULL"));
  const m = precise("x <- x + 1\nm[1] <- 0\nk <- 2; k");
  assert.ok(["x", "m", "k"].every((r) => m.refs.has(r)));
});

test("R names: a cell whose text doesn't show all it does is opaque, keeping the names it shows", () => {
  const rows: [string, string[]][] = [
    ["f <- function(x) x + a", ["f"]],
    ["sq <- \\(x) x^2", ["sq"]],
    ["for (i in 1:3) s <- s + i", ["i", "s"]],
    ["if (c) u = 1 else v = 2", ["u", "v"]],
    ["while (n > 0) n <- n - 1", ["n"]],
    ["fm <- ~ a", ["fm"]],
    ["x <- rnorm(1)", ["x"]],
    ["s <- sample(10)", ["s"]],
    ["y <- sapply(v, mean)", ["y"]],
    ["obj$add(1)", ["obj"]],
    ["y <- stats::setNames(v, n)", ["y"]],
    ["d$\nv <- 1", ["d"]],
    ["price <- function(x) x +\n  tax", ["price"]],
    ["names(x = v) <- 'a'", ["v"]],
    ["foo(x) <- 5", ["x"]],
    ["z <- 2 %plus% 3", ["z"]],
    ["g <- get(nm)", ["g"]],
    ["v <- .Last.value", ["v"]],
    ["library(stats); f <- function() a", ["f"]],
    ["data(mtcars)", []],
  ];
  for (const [src, defs] of rows) {
    const a = analyzeR(src);
    assert.ok(a.opaque, src);
    assert.equal(a.kind, undefined, `${src}: ${a.opaque ? a.kind : ""}`);
    assert.deepEqual([...(a.names?.defs ?? [])].sort(), defs, src);
  }
});

test("R names: opaque kinds: session cells, methods dispatched to unnamed, and cells that may do anything", () => {
  for (const src of ["library(dplyr)", "require(x)", "set.seed(1)", "options(digits = 3)", "setwd('/tmp')", "sink('f')"]) assert.equal(kind(src), "session", src);
  for (const src of ["print.foo <- function(x, ...) cat('foo')", "area.circle <- \\(s) pi * s$r^2", "area <- function(s) UseMethod('area')",
    "setMethod('show', 'A', function(object) 1)", "`if` <- 1", "`<-`(a, 1)", "\"\\x61\" <- 1", "print.bar <- show_it", "`my f` <- function() 1",
    "`%plus%` <- function(x, y) x + y"]) assert.equal(kind(src), "dispatch", src);
  for (const src of ["source('a.R')", "load('f.RData')", "eval(parse(text = s))", "attach(df)", "f <- function() { k <<- 1 }",
    "f <- function() assign('k', 1)", "dt[, y := 2]", ".GlobalEnv$x <- 1", "assign(nm, 9)", "assign('x', 1, envir = e)",
    "x <- 'unterminated", "f(1", "environment(f) <- e", "list2env(l, envir = e)", "r <- do.call(nm, list())", "g <- match.fun('sum')",
    "\"assign\"('sum', 1)", "get('assign')('sum', 1)", "l[[1]](2)", "e <- .BaseNamespaceEnv"]) assert.equal(kind(src), "unknown", src);
  // (a method of a group generic)
  assert.equal(kind("Ops.foo <- (function(e1, e2) a)"), "dispatch");
  // (a dotted name bound to a value, not a function or another name, is an ordinary name)
  assert.equal(kind("my.data <- c(1, 2)"), "precise");
});

test("R names: a `$` or `::` name isn't the builtin of that name", () => {
  // (obj$library(1) is a method call: opaque, but not a session cell; stats::setNames is a package's function)
  assert.equal(kind("obj$library(1)"), "opaque");
  assert.equal(kind("y <- stats::setNames(v, n)"), "opaque");
});

test("R names: a cell that calls nothing (each statement binds a name to a literal) is marked literal", () => {
  const lit = (src: string) => { const a = analyzeR(src); return !a.opaque && !!a.literal; };
  for (const src of ["x <- 5", "s = 'a'", "'a' -> s", "n <- TRUE; m <- NULL\nk <- 1L", "z <- NA"]) assert.ok(lit(src), src);
  for (const src of ["x <- -1", "x <- y", "x", "x <- c(1)", "x$a <- 1", "x <- 1 + 2", "s <- 'a\\n'", "x <- T"]) assert.ok(!lit(src), src);
  // (a "(" starting a line at the top groups: (x = 1) binds x; inside a call's parentheses a newline doesn't end the call)
  assert.ok(analyzeR("b <- c(a)\n(x = a + 1)").names!.defs.has("x"));
  assert.ok(!analyzeR("y <- f(a\n(x = 1))").names!.defs.has("x"));
});
