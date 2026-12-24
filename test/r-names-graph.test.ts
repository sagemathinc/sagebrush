// The R names analysis (src/r-names.ts) in the notebook graph, with the setting ON (analyzeCell's rNames; it is OFF by
// default, test/r-names-default.test.ts): page-ordered names give invalidation edges per name, opaque cells every cell
// below, failing safe.  Turning it on by default waits on the GNU R probe running clean over the review's findings.
import test from "node:test";
import assert from "node:assert/strict";
import { NotebookGraph } from "../src/notebook-graph";
import { analyzeCell } from "../src/dataflow";

// (which R cells count as opaque: those the analysis says are, and the graph's own four rules (src/notebook-graph.ts),
// each written out over every pair of cells, repeated until nothing changes)
function referenceOpaque(cells: { analysis: any }[]): boolean[] {
  const at = cells.map((c) => c.analysis), opaque: boolean[] = at.map((a) => !!a.opaque);
  const isR = at.map((a) => !!(a.opaque || a.ordered));
  const binds = (i: number, n: string) => !!at[i].ordered && (at[i].ordered.defs.has(n) || at[i].ordered.deleted.has(n));
  const bound = (n: string) => at.some((_, i) => binds(i, n));
  // (a cell that may do anything: every R cell; below a cell opaque by itself: every R cell but plain literals)
  if (at.some((a) => a.opaqueKind === "unknown")) return isR;
  at.forEach((a, i) => { if (isR[i] && !a.rLiteral && at.slice(0, i).some((b) => b.opaque)) opaque[i] = true; });
  for (let before = ""; before !== String(opaque);) {
    before = String(opaque);
    // (a cell reading a name it also binds, or one bound again below it, needs the binding above it: that cell is opaque)
    at.forEach((a, i) => {
      for (const n of a.ordered?.refs ?? []) {
        const again = a.ordered.defs.has(n) || (a.opaque && a.opaqueKind !== "session") || at.some((_, j) => j > i && binds(j, n));
        const above = at.map((_, j) => j).filter((j) => j < i && binds(j, n));
        if (again && above.length) opaque[above[above.length - 1]] = true;
      }
    });
    // (a cell changing in place a name not known to hold a plain value: one a named cell made from plain values)
    const plain = new Set<string>();
    at.forEach((a, i) => {
      if (!a.ordered) return;
      const unknown = (names: Iterable<string>) => [...names].some((n) => bound(n) && !plain.has(n));
      const inPlace = !a.opaque && !opaque[i] && unknown(a.ordered.mutates);
      if (inPlace) opaque[i] = true;
      const makesPlain = !a.opaque && !inPlace && !unknown(a.ordered.refs);
      if (!a.opaque && !inPlace) for (const n of a.ordered.deleted) plain.delete(n);
      for (const n of a.ordered.defs) if (makesPlain) plain.add(n); else plain.delete(n);
    });
  }
  return opaque;
}

// (the reference: the all-pairs rule: an opaque cell reaches every cell below it, and from each its dependents)
function referenceClosures(cells: { id: string; code: string; analysis: any }[]): Map<string, string[]> {
  const plain = new NotebookGraph(cells.map((c) => ({ ...c, analysis: { ...c.analysis, opaque: undefined, ordered: undefined } })));
  const ids = cells.map((c) => c.id);
  const children = new Map(ids.map((id) => [id, new Set(plain.children(id))]));
  const opaque = referenceOpaque(cells);
  // (every pair: an opaque cell, every cell below it; an R cell with names, every opaque cell below it and every R cell
  // below that uses a name it defines or removes)
  ids.forEach((id, i) => {
    const a = cells[i].analysis;
    for (let j = i + 1; j < ids.length; j++) {
      const b = cells[j].analysis;
      if (opaque[i]) children.get(id)!.add(ids[j]);
      else if (a.ordered && opaque[j]) children.get(id)!.add(ids[j]);
      else if (a.ordered && b.ordered) {
        const uses = new Set([...b.ordered.refs, ...b.ordered.defs, ...b.ordered.deleted]);
        if ([...a.ordered.defs, ...a.ordered.deleted].some((n: string) => uses.has(n))) children.get(id)!.add(ids[j]);
      }
    }
  });
  const out = new Map<string, string[]>();
  for (const id of ids) {
    const seen = new Set([id]), q = [id];
    while (q.length) for (const c of children.get(q.pop()!)!) if (!seen.has(c)) (seen.add(c), q.push(c));
    out.set(id, [...seen].sort());
  }
  return out;
}

test("R names on: each cell's descendants are exactly the all-pairs rule's, on mixed R and Python pages, with edges up the page", () => {
  const R = (code: string) => analyzeCell(code, "c", { mode: "r", rNames: true });
  // (a seeded generator: the same pages every run)
  let seed = 12345;
  // (mulberry32: the low bits of a linear congruential generator repeat after a few draws)
  const rnd = (n: number) => { let t = (seed = (seed + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % n; };
  const names = ["a", "b", "c", "d"];
  let more = 0;
  for (let trial = 0; trial < 300; trial++) {
    const n = 2 + rnd(9);
    const cells = Array.from({ length: n }, (_, i) => {
      const id = `c${i}`;
      if (rnd(2)) {
        // (R: assignments, reads, removals, replacement targets, an opaque cell now and then, and rarely one that may do anything)
        const [p, q] = [names[rnd(4)], names[rnd(4)]];
        const src = !rnd(40) ? "eval(parse(text = 's'))" : [`${p} <- ${q} + 1`, `${p}`, `rm(${p})`, `${p}[1] <- 0`, `${p} <- 1`, "library(m)"][rnd(6)];
        return { id, code: src, analysis: R(src) };
      }
      // (Python: defines one name and reads another, so some edges point up the page)
      const src = `${names[rnd(4)]} = 1\nprint(${names[rnd(4)]})`;
      return { id, code: src, analysis: analyzeCell(src) };
    });
    const g = new NotebookGraph(cells);
    const want = referenceClosures(cells);
    // (pages where the graph's own rules make a cell opaque that the analysis does not, and the others: both are drawn)
    if (referenceOpaque(cells).some((o, i) => o && !cells[i].analysis.opaque)) more++;
    for (const c of cells) assert.deepEqual([...g.closure([c.id])].sort(), want.get(c.id), `trial ${trial}, ${c.id}: ${cells.map((x) => x.code.replace("\n", "; ")).join(" | ")}`);
  }
  assert.ok(more >= 30 && more <= 270, `both kinds of page drawn: ${more} of 300 where the graph counts more cells opaque`);
});

test("R names on: the graph's own opacity rules, on pages with R and Python cells or a removal", () => {
  const reruns = (codes: string[], edited: number) => [...new NotebookGraph(codes.map((code, i) =>
    ({ id: `c${i}`, code, analysis: code.includes("print(") ? analyzeCell(code) : analyzeCell(code, "c", { mode: "r", rNames: true }) }))).closure([`c${edited}`])].sort();
  // (an R cell reading the name it binds, with no binding above it: nothing else is opaque, and Python's a is its own)
  assert.deepEqual(reruns(["a <- a + 1", "a = 1\nprint(a)"], 0), ["c0"]);
  // (a cell that may do anything makes every R cell opaque, above it too, a plain literal included)
  assert.deepEqual(reruns(["v <- 1", "w <- 2", "eval(parse(text = 's'))"], 0), ["c0", "c1", "c2"]);
  // (a change in place to a name no cell above is known to have made plain: opaque, so any change above reruns it)
  assert.deepEqual(reruns(["d <- 1", "c[1] <- 0"], 0), ["c0", "c1"]);
  // (a removal binds the name again: b's cell reads x's old value, so the cell that made x is opaque)
  assert.deepEqual(reruns(["a <- 1", "x <- 2", "b <- x + a", "rm(x)", "b"], 0), ["c0", "c1", "c2", "c3", "c4"]);
  // (a cell opaque only for the session's state changes no name it mentions: x's cell stays precise)
  assert.deepEqual(reruns(["a <- 1", "x <- 5", "set.seed(x)"], 0), ["c0", "c2"]);
  // (a removed name no longer holds a plain value: the change in place below it is opaque)
  assert.deepEqual(reruns(["x <- 1", "rm(x)", "d <- 2", "x[1] <- 0"], 2), ["c2", "c3"]);
});

test("R names on: opaque cells, no edge up the page: a Python cell between R cells keeps its own descendants, and the R cells reach every cell below", () => {
  const R = analyzeCell("library(m)", "c", { mode: "r", rNames: true });
  const codes = ["x <- 1", "a = 1", "x <- 2", "print(a)", "b = 2"];
  const cells = codes.map((code, i) => ({ id: `c${i}`, code, analysis: code.includes("<-") ? R : analyzeCell(code) }));
  const g = new NotebookGraph(cells);
  const want = referenceClosures(cells);
  for (const c of cells) assert.deepEqual([...g.closure([c.id])].sort(), want.get(c.id), c.id);
  assert.deepEqual([...g.closure(["c0"])].sort(), ["c0", "c1", "c2", "c3", "c4"]);
  assert.deepEqual([...g.closure(["c1"])].sort(), ["c1", "c3"]);
  assert.deepEqual([...g.closure(["c2"])].sort(), ["c2", "c3", "c4"]);
});

test("R names on: opaque cells: the build stays cheap on long all-R pages (times are reported, not asserted)", (t) => {
  const R = analyzeCell("library(m)", "c", { mode: "r", rNames: true });
  const time = (f: () => void) => { const t0 = performance.now(); f(); return performance.now() - t0; };
  for (const n of [300, 1000]) {
    const cells = Array.from({ length: n }, (_, i) => ({ id: `c${i}`, code: `v${i} <- ${i}`, analysis: R }));
    let g!: NotebookGraph;
    const build = time(() => { g = new NotebookGraph(cells); });
    let rerun: string[] = [];
    const run = time(() => { rerun = g.order(g.closure(["c0"])); });
    // (every cell below c0 reruns, in page order)
    assert.equal(rerun.length, n);
    assert.deepEqual(rerun.slice(0, 3), ["c0", "c1", "c2"]);
    // (each cell below one is its descendant; the edges are a chain, not every pair)
    assert.equal(g.closure(["c0"]).size, n);
    assert.equal(g.closure([`c${n - 2}`]).size, 2);
    // (invalidation edges, a chain: not dependency edges)
    assert.equal(g.children("c0").size, 0);
    assert.equal(g.invalidates("c0").size, 1);
    assert.equal(g.parents("c1").size, 0);
    t.diagnostic(`${n} R cells: build ${build.toFixed(1)} ms, rerun from the first ${run.toFixed(1)} ms`);
  }
  // (R cells with names: v <- v + 1 in each cell, a chain through every cell; and cells that each define their own
  // name and read the first's: one cell's edges reach all of them, the others none)
  for (const n of [1000, 4000]) {
    const chain = Array.from({ length: n }, (_, i) => ({ id: `c${i}`, code: "v <- v + 1", analysis: analyzeCell("v <- v + 1", "c", { mode: "r", rNames: true }) }));
    let g!: NotebookGraph;
    const build = time(() => { g = new NotebookGraph(chain); });
    let rerun: string[] = [];
    const run = time(() => { rerun = g.order(g.closure(["c0"])); });
    assert.equal(rerun.length, n);
    assert.equal(g.invalidates("c0").size, 1);
    const fan = Array.from({ length: n }, (_, i) => {
      const code = i ? `w${i} <- w0 + ${i}` : "w0 <- 1";
      return { id: `c${i}`, code, analysis: analyzeCell(code, "c", { mode: "r", rNames: true }) };
    });
    const gf = new NotebookGraph(fan);
    assert.equal(gf.closure(["c0"]).size, n);
    assert.equal(gf.closure(["c1"]).size, 1);
    t.diagnostic(`${n} R cells, v <- v + 1: build ${build.toFixed(1)} ms, rerun from the first ${run.toFixed(1)} ms`);
  }
  // (for comparison: 4,000 Python cells no cell reads)
  const py = Array.from({ length: 4000 }, (_, i) => ({ id: `p${i}`, code: `x${i} = 1`, analysis: analyzeCell(`x${i} = 1`) }));
  t.diagnostic(`4000 Python cells, no reader: build ${time(() => new NotebookGraph(py)).toFixed(1)} ms`);
});

test("R names: a call reads what the function's body reads, through an alias too, from the cell that calls it", () => {
  // (found by the soundness probe against R.  Function definitions and calls are opaque now, so each must-rerun is
  // checked; more reruns, as the fail-safe rule allows)
  const page = (codes: string[]) => {
    const cells = codes.map((code, i) => ({ id: `c${i}`, code, analysis: analyzeCell(code, "c", { mode: "r", rNames: true }) }));
    return new NotebookGraph(cells);
  };
  const g = page(["a <- 1", "f <- function(x) x + a", "a <- 2", "g <- f; g(7)", "h <- list(f)", "h[[1]](1)", "b <- 3"]);
  for (const c of ["c2", "c3", "c4", "c5"]) assert.ok(g.closure(["c2"]).has(c), c);
});

test("R names fail safe (#13088): read-modify-write, changes in place through an alias, and cells that may do anything", () => {
  const page = (codes: string[]) => new NotebookGraph(codes.map((code, i) => ({ id: `c${i}`, code, analysis: analyzeCell(code, "c", { mode: "r", rNames: true }) })));
  const reruns = (codes: string[], edited: number) => [...page(codes).closure([`c${edited}`])].sort();
  // (read-modify-write: the update's previous binding reruns first; each checked against GNU R)
  assert.deepEqual(reruns(["a <- 1", "x <- 10", "x <- x + a", "x"], 0), ["c0", "c1", "c2", "c3"]);
  assert.deepEqual(reruns(["a <- 1", "x <- 10", "b <- a + x", "x <- 20", "b"], 0), ["c0", "c1", "c2", "c3", "c4"]);
  assert.deepEqual(reruns(["n <- 3", "s <- 0", "for (i in 1:n) s <- s + i", "s"], 0), ["c0", "c1", "c2", "c3"]);
  assert.deepEqual(reruns(["rate <- 0.1", "total <- 100", "total <- total * (1 + rate)", "total"], 0), ["c0", "c1", "c2", "c3"]);
  assert.deepEqual(reruns(["v <- 1", "res <- c()", "res <- c(res, v)", "res"], 0), ["c0", "c1", "c2", "c3"]);
  // (a change in place through an alias of an environment an opaque cell made)
  assert.ok(page(["e <- new.env()", "e2 <- e", "e2$v <- 1", "e$v"]).closure(["c2"]).has("c3"));
  // (a plain value changed in place stays precise: names(x) on a vector a named cell made)
  assert.deepEqual(reruns(["x <- c(1, 2)", "names(x) <- c('p', 'q')", "y <- 5", "x"], 1), ["c1", "c3"]);
  // (a cell that may do anything: every R cell on the page is opaque, #12615's rule)
  const u = page(["a <- 1", "b <- 2", "eval(parse(text = 'a <- a + 1'))", "b"]);
  assert.deepEqual([...u.closure(["c1"])].sort(), ["c1", "c2", "c3"]);
  // (a method: every later cell is opaque)
  assert.ok(page(["print.bar <- show_it", "ob <- structure(1, class = 'bar')", "k <- 2", "ob"]).closure(["c2"]).has("c3"));
  // (precise where provably safe: an unrelated name)
  assert.deepEqual(reruns(["v <- 1", "w <- 2", "v", "w"], 1), ["c1", "c3"]);
});

test("R names, explicit pages: opaque cells and named R cells together (the TESTS review's pins)", () => {
  const page = (codes: string[]) => new NotebookGraph(codes.map((code, i) => ({ id: `c${i}`, code, analysis: analyzeCell(code, "c", { mode: "r", rNames: true }) })));
  const desc = (g: NotebookGraph, id: string) => [...g.closure([id])].sort();
  // (1) a named cell between an opaque cell and a reader below: the reader still reruns with the opaque cell
  const one = page(["library(m)", "w <- 2", "v"]);
  assert.deepEqual(desc(one, "c0"), ["c0", "c1", "c2"]);
  // (and v, below a tainted cell, may call code it installed (autoprint's print()): it reruns on any change above)
  assert.deepEqual(desc(one, "c1"), ["c1", "c2"]);
  // (2) a reader above its definer, an opaque cell between: nothing reaches up the page
  const two = page(["v", "library(m)", "v <- 1"]);
  assert.deepEqual(desc(two, "c2"), ["c2"]);
  assert.deepEqual(desc(two, "c1"), ["c1", "c2"]);
  // (the reader above reaches the opaque cell below it, and so on down: an opaque cell may read anything a cell above
  // did, a file it wrote included, which no name shows; an extra rerun, never a missed one)
  assert.deepEqual(desc(two, "c0"), ["c0", "c1", "c2"]);
  // (3) a name's chain stops at the next opaque cell, and every cell after it is still reached through it
  const three = page(["v <- 1", "library(m)", "w <- 3", "v", "u <- 0"]);
  assert.deepEqual(desc(three, "c0"), ["c0", "c1", "c2", "c3", "c4"]);
  assert.deepEqual([...three.invalidates("c0")], ["c1"]);
});

test("R names fail safe (the TESTS HOLD at 5d10a413): each stale result checked against GNU R reruns now", () => {
  const page = (codes: string[]) => new NotebookGraph(codes.map((code, i) => ({ id: `c${i}`, code, analysis: analyzeCell(code, "c", { mode: "r", rNames: true }) })));
  const reruns = (codes: string[], edited: number, cell: number) => page(codes).closure([`c${edited}`]).has(`c${cell}`);
  // (1) a function's reads survive an opaque cell between it and the cell changing what it reads
  for (const mid of ["library(stats)", "set.seed(1)", "options(digits = 3)"]) {
    assert.ok(reruns(["scale_by <- function(x) x * k", mid, "k <- 2", "scale_by(5)"], 2, 3), mid);
  }
  // (1, source) a function source() binds: its reads are unknown, so a cell calling it reruns on any change above it
  assert.ok(reruns(["source('helpers.R')", "k <- 2", "scale_by(5)"], 1, 2));
  assert.ok(reruns(["source('helpers.R')", "k <- 2", "z <- 1", "scale_by(5)"], 2, 3));
  // (2) S3 methods: an edited method reruns the cells that dispatch to it; a later change to what it reads too
  assert.ok(reruns(["area.circle <- function(s) pi * s$r^2", "c1 <- structure(list(r = 1), class = 'circle')", "area(c1)"], 0, 2));
  assert.ok(reruns(["print.foo <- function(x, ...) cat('foo', k, '\\n')", "obj <- structure(1, class = 'foo')", "k <- 2", "obj"], 2, 3));
  assert.ok(reruns(["summary.foo <- function(object, ...) k", "obj <- structure(1, class = 'foo')", "k <- 2", "summary(obj)"], 2, 3));
  // (3) a helper defined after its caller: f calls g, g reads a; changing a reruns f()
  assert.ok(reruns(["f <- function() g() * 2", "g <- function() a + 1", "a <- 1", "f()"], 2, 3));
  assert.ok(reruns(["f <- function() g() * 2", "g <- function() a + 1", "a <- 1", "f()"], 1, 3));
  // (hidden state: the RNG state, drawn from by two cells with no set.seed between them; also through a function)
  assert.ok(reruns(["x <- rnorm(1)", "y <- rnorm(1)"], 0, 1));
  assert.ok(reruns(["draw <- function() runif(1)", "x <- draw()", "y <- sample(5)"], 1, 2));
  assert.ok(reruns(["x <- rnorm(1)", "z <- 2", "y <- rnorm(1)"], 0, 2));
  // (session state set when a function is called: the calling cell reruns everything below it)
  assert.ok(reruns(["setd <- function() options(digits = 3)", "setd()", "print(pi)"], 1, 2));
  assert.ok(reruns(["setd <- function() options(digits = 3)", "x <- 1", "setd()", "print(pi)"], 1, 3));
  // (below a tainted cell, a cell that calls anything reruns on any change above it; one that only binds literals stays
  // precise)
  assert.ok(reruns(["library(stats)", "v <- 1", "w <- 2", "v"], 2, 3));
  assert.ok(!reruns(["library(stats)", "v <- 1", "w <- 2", "v <- 3"], 2, 3));
});

test("R names fail safe (the TESTS HOLD at 9e3d3182): each plan includes the cell GNU R shows changing", () => {
  const plan = (codes: string[], edited: number) =>
    new NotebookGraph(codes.map((code, i) => ({ id: `c${i}`, code, analysis: analyzeCell(code, "c", { mode: "r", rNames: true }) }))).closure([`c${edited}`]);
  const rows: [string[], number, number][] = [
    // (1-4: a user function named like a pure base function, or an operator)
    [["sum <- function(...) a", "a <- 1", "y <- sum(5)", "y"], 1, 3],
    [["mean <- function(x) x[1] + a", "a <- 1", "v <- c(10, 20)", "m <- mean(v)", "m"], 1, 4],
    [["print <- function(x) cat('val', a)", "a <- 1", "print(5)"], 1, 2],
    [["\"+\" <- function(e1, e2) base::sum(e1, e2, a)", "a <- 0", "y <- 1 + 1", "y"], 1, 3],
    // (5-7: an S3 method of a base generic, by assign(), a parenthesised value, or ->)
    [["assign('format.foo', function(x, ...) paste('foo', a))", "a <- 1", "o <- structure(1, class = 'foo')", "format(o)"], 1, 3],
    [["format.foo <- (function(x, ...) paste('foo', a))", "a <- 1", "o <- structure(1, class = 'foo')", "format(o)"], 1, 3],
    [["(function(x, ...) paste('foo', a)) -> format.foo", "a <- 1", "o <- structure(1, class = 'foo')", "format(o)"], 1, 3],
    // (8-9: = inside grouping parentheses assigns)
    [["(x = 1)", "y <- x + 1", "y"], 0, 2],
    [["y <- (x = 1)", "z <- x + 10", "z"], 0, 2],
    // (10-11: an opaque cell changing a name in place, with no assignment)
    [["library(magrittr)", "a <- 1", "x <- c(1, 2, 3)", "x %<>% rev", "x"], 1, 2],
    [["library(data.table)", "a <- 1", "df <- data.frame(v = c(1, 2, 3))", "set(df, j = 'v', value = df$v * 2)", "df$v"], 1, 2],
    // (12: -> into an aliased environment; 13: .AutoloadEnv)
    [["e <- new.env()", "g <- e", "a <- 1", "a -> e$v", "g$v"], 2, 4],
    [["e <- .AutoloadEnv", "a <- 1", "e$vv <- a", "vv"], 1, 3],
    // (the "unknown" fallback, load-bearing: an eval above the edit defines sum; the call below must rerun)
    [["eval(parse(text = 'sum <- function(...) a'))", "a <- 1", "y <- sum(5)", "y"], 1, 2],
  ];
  for (const [codes, edited, cell] of rows) assert.ok(plan(codes, edited).has(`c${cell}`), `${codes.join(" | ")}: c${edited} -> c${cell}`);
});

test("R names fail safe (the TESTS HOLD at 05a47822): below a tainted cell only cells that call nothing stay precise", () => {
  // (a tainted cell: opaque, a function value anywhere in it included.  It may have installed code, a method, an R6
  // class, a trace, a shadowing or attached binding, that a cell below reaches without naming it: through an operator,
  // indexing, a base function or autoprint.  Each row: the page, the edited cell (a <- 1 to a <- 2), and the cells
  // GNU R shows changing; each must be in the plan)
  const plan = (codes: string[], edited: number) =>
    new NotebookGraph(codes.map((code, i) => ({ id: `c${i}`, code, analysis: analyzeCell(code, "c", { mode: "r", rNames: true }) }))).closure([`c${edited}`]);
  const rows: [string, string[], number, number[]][] = [
    ["R6-print-method-noesc", ["library(R6)", "A <- R6Class(\"A\", public = list(print = function(...) print(a)))", "o <- A$new()", "a <- 1", "print(o)"], 3, [4]],
    ["trace-mean", ["trace(\"mean\", quote(print(a)), print = FALSE)", "a <- 1", "mean(5)"], 1, [2]],
    ["trace-mean-where", ["suppressMessages(trace(\"mean\", quote(print(a)), print = FALSE))", "a <- 1", "y <- mean(5)", "y"], 1, [2]],
    ["registerS3method-format", ["registerS3method(\"format\", \"foo\", function(x, ...) paste(\"foo\", a))", "a <- 1", "o <- structure(1, class = \"foo\")", "format(o)"], 1, [3]],
    [".S3method-format", [".S3method(\"format\", \"foo\", function(x, ...) paste(\"foo\", a))", "a <- 1", "o <- structure(1, class = \"foo\")", "format(o)"], 1, [3]],
    ["S3-as.character.foo-paren", ["as.character.foo <- (function(x, ...) paste(\"foo\", a))", "a <- 1", "o <- structure(1, class = \"foo\")", "as.character(o)"], 1, [3]],
    ["S3-as.character.foo-alias-paren", ["f <- function(x, ...) paste(\"foo\", a)", "as.character.foo <- (f)", "a <- 1", "o <- structure(1, class = \"foo\")", "as.character(o)"], 2, [4]],
    ["S3-is.na.foo-paren", ["is.na.foo <- (function(x) a > 1)", "a <- 1", "o <- structure(1, class = \"foo\")", "is.na(o)"], 1, [3]],
    ["for-shadow-sum", ["for (sum in list(function(...) a)) NULL", "a <- 1", "y <- sum(5)", "y"], 1, [3]],
    ["string-call-assign", ["\"assign\"(\"sum\", function(...) a)", "a <- 1", "y <- sum(5)", "y"], 1, [3]],
    ["get-assign-call", ["get(\"assign\")(\"sum\", function(...) a)", "a <- 1", "y <- sum(5)", "y"], 1, [3]],
    ["do.call-assign", ["do.call(\"assign\", list(\"sum\", function(...) a))", "a <- 1", "y <- sum(5)", "y"], 1, [3]],
    ["string-call-source", ["writeLines(\"mean <- function(x, ...) a\", \"m.R\")", "\"source\"(\"m.R\")", "a <- 1", "y <- mean(5)", "y"], 2, [4]],
    ["string-call-attach", ["\"attach\"(list(sum = function(...) a), name = \"mask2\")", "a <- 1", "y <- sum(5)", "y"], 1, [3]],
    ["eq-grouping-newline-after-paren", ["a <- 1", "b <- c(a)\n(x = a + 1)", "z <- x * 10", "z"], 0, [1, 3]],
    ["eq-grouping-newline-after-bracket", ["a <- 1", "v <- c(5, 6)\nb <- v[1]\n(x = a + 1)", "z <- x * 10", "z"], 0, [1, 3]],
    ["Ops.foo-paren", ["Ops.foo <- (function(e1, e2) a)", "a <- 1", "o <- structure(1, class = \"foo\")", "y <- o + 1", "y"], 1, [4]],
    ["BaseNamespaceEnv", ["e <- .BaseNamespaceEnv", "a <- 1", "y <- a * 3", "z <- y", "z"], 1, [4]],
  ];
  for (const [id, codes, edited, changed] of rows) for (const c of changed) assert.ok(plan(codes, edited).has(`c${c}`), `${id}: c${edited} -> c${c}`);
  // (for (v in ...) binds v)
  assert.ok(analyzeCell("for (sum in list(1)) NULL", "c", { mode: "r", rNames: true }).ordered!.defs.has("sum"));
  // (a cell binding only literals stays precise below a tainted one: the edit reruns its readers, not the rest)
  const lit = ["f <- function() a", "a <- 1", "b <- 'x'", "n <- TRUE; m = NULL", "5 -> k"];
  for (let e = 2; e < lit.length; e++) assert.deepEqual([...plan(lit, e)], [`c${e}`], lit[e]);
});
