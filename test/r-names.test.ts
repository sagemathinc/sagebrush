// src/r-names.ts: what an R cell defines, reads and removes, page-ordered, or why it is opaque.  Each row: the cell,
// then its defs and removals (sorted), or the word that says why it is opaque.  An extra def or ref only reruns more;
// a missed def would leave a reader showing a result from before, so every way R binds a name at a cell's top level
// is a row, and every way the effect can't be read is an opaque row.
import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeR } from "../src/r-names";

const names = (src: string) => {
  const a = analyzeR(src);
  return a.opaque ? { opaque: a.why } : { defs: [...a.names.defs].sort(), deleted: [...a.names.deleted].sort() };
};

test("R names: every way a cell's top level binds a name is a def", () => {
  const rows: [string, string[]][] = [
    ["x <- 5", ["x"]],
    ["x <- x + 1", ["x"]],
    ["x <<- 3", ["x"]],
    ["5 -> z", ["z"]],
    ["5 ->> z", ["z"]],
    ["y = f(a = 1, b = 2)", ["y"]], // (= as a statement; a = 1 in a call is an argument)
    ["x <- y <- 5", ["x", "y"]],
    ["names(x)[2] <- 'a'", ["x"]], // (a replacement function's target)
    ["df$col <- 1", ["df"]],
    ["e$f$g <- 1", ["e"]],
    ["s@slot <- 2", ["s"]],
    ["m[1, 2] <- 0", ["m"]],
    ["l[[\"k\"]] <- 1", ["l"]],
    ["attr(x, 'u') <- 2", ["x"]],
    ["levels(df$f) <- c('a')", ["df"]],
    ["base::names(x) <- 'k'", ["x"]],
    ["for (i in 1:3) s <- s + i", ["i", "s"]],
    ["if (cond) u = 1 else v = 2", ["u", "v"]],
    ["{\n  p <- 1\n  q = 2\n}", ["p", "q"]],
    ["while (n > 0) n <- n - 1", ["n"]],
    ["assign('q', 9)", ["q"]],
    ["`my var` <- 3", ["my var"]],
    ["\"s\" <- 4", ["s"]],
    ["f(x <- 3)", ["x"]], // (an assignment in an argument: counted, as it may run)
    ["obj$add(1)", ["obj"]], // (a reference object changed in place)
    ["f <- function(a) { b <- a; b + y }", ["f"]], // (b is the function's own)
    ["g <- function(a) a + w\nh <- 2", ["g", "h"]],
    ["sq <- \\(x) x^2", ["sq"]],
    ["p <- r\"(a\"b)\"", ["p"]],
    ["x <- 1 # y <- 2", ["x"]],
  ];
  for (const [src, defs] of rows) assert.deepEqual(names(src), { defs, deleted: [] }, src);
});

test("R names: rm() and remove() with literal names remove them", () => {
  assert.deepEqual(names("rm(a, 'b')"), { defs: [], deleted: ["a", "b"] });
  assert.deepEqual(names("rm(list = c('c', 'd'))"), { defs: [], deleted: ["c", "d"] });
  assert.deepEqual(names("remove(list = 'e')"), { defs: [], deleted: ["e"] });
});

test("R names: refs are every name it mentions, string literals that are names included", () => {
  const a = analyzeR("y <- get('zz') + sapply(v, 'mean') + do.call(\"f\", list(w))\nif (TRUE) NULL");
  assert.ok(!a.opaque);
  for (const n of ["get", "zz", "sapply", "v", "mean", "do.call", "f", "list", "w"]) assert.ok(a.names.refs.has(n), n);
  for (const n of ["if", "TRUE", "NULL"]) assert.ok(!a.names.refs.has(n), n);
  // (a name only written as a plain target isn't read; one read too, or a replacement's target, is)
  assert.ok(!a.names.refs.has("y"));
  const b = analyzeR("x <- x + 1\nm[1] <- 0\nk <- 2; k");
  assert.ok(!b.opaque && ["x", "m", "k"].every((n) => b.names.refs.has(n)));
});

test("R names: a cell whose effect can't be read from its text is opaque", () => {
  const rows = [
    "library(dplyr)", "require(x)", "suppressMessages(library(x))", "source('a.R')", "attach(df)", "load('f.RData')",
    "data(mtcars)", "eval(parse(text = s))", "evalq(x <- 1)", "set.seed(1)", "options(digits = 3)", "setwd('/tmp')",
    "sink('f')", "ls()", "list2env(l, envir = e)", "sys.function()", "environment(f) <- e", "setClass('A')",
    "assign(nm, 9)", "assign('x', 1, envir = e)", "get(nm)", "exists(nm)", "rm(list = ls())", "rm(list = v)",
    "f <- function() { k <<- 1 }", "f <- function() assign('k', 1)", "g <- function() rm(x)",
    "dt[, y := 2]", ".GlobalEnv$x <- 1", "x <- 'unterminated", "f(1", "(x) <- 1",
  ];
  for (const src of rows) assert.ok("opaque" in names(src), src);
});

test("R names: a `$` or `::` name isn't the builtin of that name", () => {
  // (obj$library(1) is a method, not library(); stats::setNames is not an opaque call either)
  assert.deepEqual(names("obj$library(1)"), { defs: ["obj"], deleted: [] });
  assert.deepEqual(names("y <- stats::setNames(v, n)"), { defs: ["y"], deleted: [] });
});
