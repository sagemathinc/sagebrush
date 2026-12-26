import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Rill's parts (lib/_rill/parts/): the form a joined part has, with a small one, test/rill-parts/form/, and a second,
// wide/, that uses what the first doesn't (methods and replacement functions that call the program's own functions, every
// kind of signature and argument), both registered in a temporary copy of lib/_rill, never in the tree; the helpers of lib/_rill/adapt.py; and that R's start, and a call
// that needs no part, import none.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const PARTS = join(ROOT, "test", "rill-parts");
const FORM = join(PARTS, "form");

/** Runs a Python program beside a copy of lib/_rill that has the parts "form" and "wide" (or the files `change` makes of them). */
function beside<T>(use: (run: (program: string) => string, dir: string) => T, change?: (dir: string) => void): T {
  const dir = mkdtempSync(join(tmpdir(), "rill-parts-"));
  const remove = () => rmSync(dir, { recursive: true, force: true });
  let later = false;
  try {
    cpSync(join(ROOT, "lib", "_rill"), join(dir, "_rill"), { recursive: true, filter: (p) => !p.endsWith("__pycache__") });
    const parts = join(dir, "_rill", "parts");
    for (const part of ["form", "wide"]) {
      cpSync(join(PARTS, part, "names.py"), join(parts, "names", `${part}.py`));
      cpSync(join(PARTS, part, `part_${part}`), join(parts, part), { recursive: true });
      appendFileSync(join(parts, "names", "__init__.py"), `\nfrom . import ${part}\n`);
    }
    change?.(dir);
    const result = use((program) => {
      writeFileSync(join(dir, "program.py"), `import _rill\nassert _rill.__file__.startswith(${JSON.stringify(dir)}), _rill.__file__\n${program}`);
      const r = spawnSync(process.execPath, [CLI, "program.py"], { cwd: dir, encoding: "utf8", timeout: 120000 });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      return r.stdout;
    }, dir);
    // (an asynchronous use keeps the folder until it has ended)
    later = result instanceof Promise;
    return later ? (result as Promise<unknown>).finally(remove) as T : result;
  } finally {
    if (!later) remove();
  }
}

/** What each R program prints: its standard output, then its errors and warnings. */
function outputs(run: (program: string) => string, programs: string[]): string[] {
  const text = run(`import json
cases = json.loads(${JSON.stringify(JSON.stringify(programs.map((src, i) => [i, src])))})
print(json.dumps([[r["stdout"], r["stderr"]] for r in _rill.run_cases(cases)]))
`);
  return (JSON.parse(text) as [string, string][]).map(([o, e]) => o + e);
}

const CASES: [string, string][] = [
  // (an evaluated function: matched as R matches, its errors R's, before anything is evaluated)
  ["clamp(c(1, 5, 9), hi = 6, lo = 2); clamp(1:3, l = 2)", "[1] 2 5 6\n[1] 2 2 3\n"],
  ["clamp()", "Error in clamp() : argument \"x\" is missing, with no default\n"],
  ["clamp(cat('no'), 2, 3, 4)", "Error in clamp(cat(\"no\"), 2, 3, 4) : unused argument (4)\n"],
  ["clamp('a')", "Error in clamp(\"a\") : 'x' must be numeric\n"],
  ["clamp(factor('a'))", "Error: Sagebrush's R doesn't support clamp() of a factor yet\n"],
  ["clamp(1, , 3); settings(a = 1, 2, b = 3); settings(1, )", "[1] 1\n[1] \"a\" \"\"  \"b\"\nError in settings(1, ) : argument is missing, with no default\n"],
  ["cell(1, , 2, ); cell(1)", "[1] 2\n[1] 0\n"],
  // (one whose arguments aren't evaluated: when it says so, as often as it says so, where the call stands)
  ["f <- function(n) written(n + 1, times = 2); f(3)", "evaluated n + 1\n[1] 4\n"],
  ["written({ cat(\"x\\n\"); 5 }, 3)", "x\nx\nx\nevaluated {\n    cat(\"x\\n\")\n    5\n}\n[1] 5\n"],
  ["written(stop('no'))", "evaluated stop(\"no\")\nError in written(stop(\"no\")) : no\n"],
  ["tryCatch(written(stop('no')), error = function(e) 'caught')", "evaluated stop(\"no\")\n[1] \"caught\"\n"],
  ["twice(function(v, by) v * by, 3, by = 2); twice(sqrt, 16)", "[1] 12\n[1] 2\n"],
  // (a replacement function, and a method of one)
  ["x <- 1:3; mark(x) <- 'a'; mark(x); mark(x)[2] <- 'z'; mark(x)", "[1] \"a\"\n[1] \"a\" \"a\" \"z\"\n"],
  ["f <- function() { y <- 5; mark(y) <- 'in'; y }; f(); `mark<-`(2, 'c')", "<in: 5>\n<c: 2>\n"],
  ["x <- 1; mark(x, 3) <- 2", "Error in `mark<-`(`*tmp*`, 3, value = 2) : unused argument (3)\n"],
  ["x <- NULL; mark(x) <- 1", "Error: Sagebrush's R doesn't support mark<- on this kind of value yet\n"],
  // (S3 methods: printing at the top level, print(), a generic of Rill's own; not visible by name)
  ["x <- 1:3; mark(x) <- 'a'; x; print(x); mark(x) <- 'b'; x; summary(x)", "<a: 1 2 3>\n<a: 1 2 3>\n<a, b: 1 2 3>\n[1] \"a marked integer of 3\"\n"],
  ["exists('print.marked')", "[1] FALSE\n"],
  // (a result that isn't printed)
  ["hidden(4); v <- hidden(4); v; (hidden(5))", "[1] 4\n[1] 5\n"],
  // (as any other function: by name, as a value, hidden by the program's own)
  ["exists('clamp'); exists('clamp', mode = 'function'); is.function(clamp); golden; exists('golden'); ls()", "[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] 1.618034\n[1] TRUE\ncharacter(0)\n"],
  ["do.call(clamp, list(1:5, 2, 3)); do.call('clamp', list(x = 1:5, hi = 3)); do.call('mark<-', list(1, 'a'))", "[1] 2 2 3 3 3\n[1] 1 2 3 3 3\n<a: 1>\n"],
  ["sapply(1:3, clamp, lo = 2); g <- clamp; g(1, 4); 2 |> clamp(3)", "[1] 2 2 3\n[1] 4\n[1] 3\n"],
  ["clamp <- function(x) 'mine'; clamp(1); rm(clamp); clamp(1, 3)", "[1] \"mine\"\n[1] 3\n"],
  ["with(list(q = 3), clamp(q, 5))", "[1] 5\n"],
  // (beside a package, whose tables stand in front of base's)
  ["suppressPackageStartupMessages(library(dplyr)); clamp(5, hi = 2); golden; x <- 1; mark(x) <- 'a'; x; nrow(filter(data.frame(a = 1:3), clamp(a, 2) > 2))", "[1] 2\n[1] 1.618034\n<a: 1>\n[1] 1\n"],
];

test("a part's functions, replacement functions, methods and values behave as Rill's own", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, CASES.map(([src]) => src));
    for (const [i, [src, want]] of CASES.entries()) assert.equal(got[i], want, src);
  });
});

// (money() and coin() give a value a class, plain() takes it away; a method of wide/ calls the program's function `hook` if
// there is one, and says what it got.  What R 4.5.3 prints for the same methods written in R: the lines "Calls:", the calls
// in the errors, the names x$name gives, return() in eval(), and that 400 calls deep is no error and an endless one is)
const WIDE: [string, string][] = [
  // recursion: as deep as a function called directly, and endless it is R's error, which tryCatch() catches
  ["x <- money(1); f <- function(n) if (n == 0) 0 else gen(x, function() f(n - 1)) + 1; f(400)", "[1] 400\n"],
  ["options(expressions = 800); x <- money(1); f <- function() gen(x, f); f()", "Error: evaluation nested too deeply: infinite recursion / options(expressions=)?\n"],
  ["x <- money(1); f <- function() gen(x, f); tryCatch(f(), error = function(e) \"caught\")", "[1] \"caught\"\n"],
  ["f <- function(n) { y <- 1; if (n > 0) gen(y, function() f(n - 1)) <- n; y }; f(400)", "[1]   1 400\n"],
  ["f <- function(n) { y <- money(1); if (n > 0) gen(y, function() f(n - 1)) <- n; y }; plain(f(400))", "[1]   1 400\n"],
  ["options(expressions = 800); f <- function() { y <- 1; gen(y, f) <- 2; y }; f()", "Error: evaluation nested too deeply: infinite recursion / options(expressions=)?\n"],
  ["options(expressions = 800); f <- function() { y <- 1; gen(y, f) <- 2; y }; tryCatch(f(), error = function(e) \"caught\")", "[1] \"caught\"\n"],
  ["x <- money(1); f <- function(n) { hook <- function() if (n > 0) f(n - 1); x + 1 }; f(400)", "[1] \"Ops\"  \"e1=1\" \"e2=1\"\n"],
  ["x <- money(1); f <- function(n) { hook <- function() if (n > 0) f(n - 1); x$foo }; f(400)", "[1] \"$\"        \"x=1\"      \"name=foo\"\n"],
  ["x <- money(1); f <- function(n) { hook <- function() if (n > 0) f(n - 1); x[[2]] }; f(400)", "[1] \"[[\"  \"x=1\" \"i=2\"\n"],
  ["x <- money(1); f <- function(n) { hook <- function() if (n > 0) f(n - 1); x[1] <- n; plain(x) }; f(400)", "[1] \"set\"       \"i=1\"       \"value=400\"\n"],
  ["options(expressions = 800); x <- money(1); f <- function() { hook <- f; x[1] <- 2 }; tryCatch(f(), error = function(e) \"caught\")", "[1] \"caught\"\n"],
  // (a part's function that asks for a value outside the evaluator's loop: less deep, and never the host's error)
  ["f <- function(n) if (n > 0) lazily(f(n - 1)) else 1; g <- function() lazily(g()); tryCatch(g(), error = function(e) \"caught\")", "[1] \"caught\"\n"],
  ["f <- function() applied(f); f()", "Error: evaluation nested too deeply: infinite recursion / options(expressions=)?\n"],
  ["x <- money(1); asks(x, function() 7); f <- function() asks(x, f); tryCatch(f(), error = function(e) \"caught\"); asks(x, function() stop(\"no\"))", "[1] 7\n[1] \"caught\"\nError in (function ()  : no\nCalls: asks -> gen.money -> <Anonymous>\n"],
  // a method and a replacement function on the line "Calls:"
  ["x <- money(1); h <- function() stop(\"no\"); k <- function(...) gen(...); k(x, h)", "Error in (function ()  : no\nCalls: k -> gen -> gen.money -> <Anonymous>\n"],
  ["x <- 1; h <- function() stop(\"no\"); gen(x, h) <- 1", "Error in (function ()  : no\nCalls: gen<- -> <Anonymous>\n"],
  ["x <- money(1); h <- function() stop(\"no\"); f <- function() gen(x, h) <- 1; f()", "Error in (function ()  : no\nCalls: f -> gen<-.money -> <Anonymous>\n"],
  ["x <- money(1); hook <- function() stop(\"no\"); f <- function() x - 1; f()", "Error in (function ()  : no\nCalls: f -> Ops.money -> <Anonymous>\n"],
  ["x <- coin(1); hook <- function() stop(\"no\"); f <- function() x + 1; f()", "Error in (function ()  : no\nCalls: f -> +.coin -> <Anonymous>\n"],
  ["x <- money(1); hook <- function() stop(\"no\"); f <- function() x$foo; f()", "Error in (function ()  : no\nCalls: f -> $ -> $.money -> <Anonymous>\n"],
  ["x <- money(1); hook <- function() stop(\"no\"); f <- function() x[1]; f()", "Error in (function ()  : no\nCalls: f -> [ -> [.money -> <Anonymous>\n"],
  ["x <- money(1); hook <- function() stop(\"no\"); f <- function() x[1] <- 2; f()", "Error in (function ()  : no\nCalls: f -> [<-.money -> <Anonymous>\n"],
  ["x <- money(1); hook <- function() stop(\"no\"); f <- function() abs(x); f()", "Error in (function ()  : no\nCalls: f -> abs.money -> <Anonymous>\n"],
  ["x <- money(1); hook <- function() stop(\"no\"); f <- function() length(x); f()", "Error in (function ()  : no\nCalls: f -> length -> length.money -> <Anonymous>\n"],
  ["x <- money(1); hook <- function() stop(\"no\"); g <- mean; g(x)", "Error in (function ()  : no\nCalls: g -> mean.money -> <Anonymous>\n"],
  // the name in x$name and x@name reaches a method as a string; [[ evaluates its subscript
  ["x <- money(1); x$foo; x$\"bar\"; x$`a b`; do.call(\"$\", list(x, \"foo\"))", "[1] \"$\"        \"x=1\"      \"name=foo\"\n[1] \"$\"        \"x=1\"      \"name=bar\"\n[1] \"$\"        \"x=1\"      \"name=a b\"\n[1] \"$\"        \"x=1\"      \"name=foo\"\n"],
  ["x <- money(1); n <- \"q\"; x[[\"foo\"]]; x[[n]]; x@foo; plain(x)@foo", "[1] \"[[\"    \"x=1\"   \"i=foo\"\n[1] \"[[\"  \"x=1\" \"i=q\"\n[1] \"@\"        \"object=1\" \"name=foo\"\n[1] \"@ own\"    \"object=1\" \"name=foo\"\n"],
  // arguments that don't match a method's: named as the caller wrote them
  ["x <- money(1); y <- 7; mean(x, 1, 2 + 3)", "Error in mean.money(x, 1, 2 + 3) : unused argument (2 + 3)\nCalls: mean\n"],
  ["x <- money(1); y <- 7; mean(x, 1, y, foo = c(1, 2))", "Error in mean.money(x, 1, y, foo = c(1, 2)) : \n  unused arguments (y, foo = c(1, 2))\nCalls: mean\n"],
  ["x <- money(1); k <- function(...) mean(x, 1, ...); k(c(1, 2), 2 + 3, 1:3, list(1, \"a\"), sum)", "Error in mean.money(x, 1, ...) : \n  unused arguments (c(1, 2), 5, 1:3, list(1, \"a\"), .Primitive(\"sum\"))\nCalls: k -> mean\n"],
  ["x <- money(1); k <- function(...) mean(x, 1, ...); k(c(TRUE, NA), c(\"a\", \"b\"), c(1L, 3L), 1:3 > 5)", "Error in mean.money(x, 1, ...) : \n  unused arguments (c(TRUE, NA), c(\"a\", \"b\"), c(1, 3), c(FALSE, FALSE, FALSE))\nCalls: k -> mean\n"],
  ["x <- money(1); x[1, 2]", "Error in `[.money`(x, 1, 2) : unused argument (2)\nCalls: [\n"],
  ["x <- money(1); x[1, ]", "Error in `[.money`(x, 1, ) : unused argument (alist())\nCalls: [\n"],
  ["x <- money(1); x$foo; x[1, 2] <- c(1, 2)", "[1] \"$\"        \"x=1\"      \"name=foo\"\nError in `[<-.money`(`*tmp*`, 1, 2, value = c(1, 2)) : \n  unused argument (2)\n"],
  ["x <- money(1); lapply(list(x), mean, 1, 2 + 3)", "Error in mean.money(X[[i]], ...) : unused argument (5)\nCalls: lapply -> FUN\n"],
  ["x <- money(1); do.call(mean, list(x, 1, c(1, 2)))", "Error in mean.money(1, 1, c(1, 2)) : unused argument (c(1, 2))\nCalls: do.call -> <Anonymous>\n"],
  ["x <- money(1); needs(x)", "Error in needs.money(x) : argument \"a\" is missing, with no default\nCalls: needs -> needs.money\n"],
  ["x <- money(1); x[[]]", "Error in `[[.money`(x) : argument \"i\" is missing, with no default\nCalls: [[ -> [[.money\n"],
  // a return() in what a function evaluates for itself ends that alone, in the global environment too
  ["returns(return(4)); returns({return(5); 3}); f <- function(x) x; returns(f(return(6)))", "went on\n[1] 4\nwent on\n[1] 5\nwent on\n[1] 6\n"],
  ["returns(sapply(1:2, function(i) i) + return(3)); return(4)", "went on\n[1] 3\nError: no function to return from, jumping to top level\n"],
  ["f <- function() { returns(return(7)); returns(return(7), globalenv()); 8 }; f()", "went on\nwent on\n[1] 8\n"],
  ["f <- function() { written(return(7)); 8 }; f(); written(return(cat(\"x\\n\")))", "evaluated return(7)\n[1] 7\nevaluated return(cat(\"x\\n\"))\nError: no function to return from, jumping to top level\n"],
  // the method of the argument the first formal matches, wherever it stands; two that differ; a replacement of Rill's own
  ["x <- money(1); mean(trim = 0, x = x); mean(trim = 0, x); mean(0, x = x)", "[1] \"mean\"   \"x=1\"    \"trim=0\"\n[1] \"mean\"   \"x=1\"    \"trim=0\"\n[1] \"mean\"   \"x=1\"    \"trim=0\"\n"],
  ["y <- coin(2); y + y; y + 1; 1 + y; money(1) - 1; money(1) + money(2); money(1) + y", "[1] \"+\"    \"e1=2\" \"e2=2\"\n[1] \"+\"    \"e1=2\" \"e2=1\"\n[1] \"+\"    \"e1=1\" \"e2=2\"\n[1] \"Ops\"  \"e1=1\" \"e2=1\"\n[1] \"Ops\"  \"e1=1\" \"e2=2\"\nError: Sagebrush's R doesn't support an operator on two values whose classes have different methods yet\n"],
  ["x <- money(1); y <- x; x[1] <- 5; plain(x); plain(do.call(\"[<-\", list(y, 2, 7))); summary(coin(1), k = 2)", "[1] \"set\"     \"i=1\"     \"value=5\"\n[1] \"set\"     \"i=2\"     \"value=7\"\n[1] \"summary\"                \"object=promise coin(1)\" \"k=promise 2\"           \n"],
  // (tables and arrays reach a part's function; a part's value stands before Rill's own)
  ["settings(table(c(1, 1, 2))); mark(table(c(1, 1, 2))); month.abb", "[1] \"\"\n[1] NA\n[1] \"one\" \"two\"\n"],
  // how arguments come: one evaluated after the other, in the order of the formals, those of ... where it stands
  ["order3({cat(\"a\\n\"); 1}, {cat(\"d\\n\"); 2}, b = {cat(\"b\\n\"); 3})", "a\nd\nb\n[1] \"order3\" \"a=1\"    \"=2\"     \"b=3\"   \n"],
  ["order3(b = {cat(\"b\\n\"); 3}, {cat(\"d\\n\"); 2}, a = {cat(\"a\\n\"); 1})", "b\nd\na\n[1] \"order3\" \"a=1\"    \"=2\"     \"b=3\"   \n"],
  ["total(1, 2, 3); total()", "[1] 6\nError in total() : 0 arguments passed to 'total' which requires 1\n"],
  ["total(1, , 3)", "Error: Sagebrush's R doesn't support an empty argument yet\n"],
  ["y <- 1; total(y) <- 9; y; total(y, 2) <- 9", "[1] 9\nError in total(y, 2) <- 9 : \n  3 arguments passed to 'total<-' which requires 2\n"],
  ["loose(1, a = 2, 1 + 1); loose(1, , 3)", "[1] \"loose\" \"=1\"    \"a=2\"   \"=2\"   \nError: Sagebrush's R doesn't support an empty argument yet\n"],
  ["exprs(a + b, f(x), 3); f <- function(...) exprs(...); f(u * v, w = 2)", "[1] \"x=a + b\" \"=f(x)\"   \"=3\"     \n[1] \"x=u * v\" \"w=2\"    \n"],
  ["f <- function(k) where(); where(); f(1); with(list(a = 1), where())", "[1] \"global\"\n[1] \"k\"\nError: Sagebrush's R doesn't support the environment of a call inside with() yet\n"],
  ["f <- function(u) lazily(u, u); lazily(1 + 1); f(1); with(list(a = 1), lazily(a)); with(list(a = 1), lazily(a, a))", "[1] \"x=2\"  \"True\"\n[1] TRUE\n[1] \"x=1\"  \"True\"\nError: Sagebrush's R doesn't support the environment of an argument inside with() yet\n"],
  ["kept(); kept(); kept(4); k; with(list(z = 1), kept(5))", "[1] 1\n[1] 2\n[1] 3\n[1] 4\nError: Sagebrush's R doesn't support setting a global variable inside with() yet\n"],
  ["holes(a + b, , 3); x <- 5; holes(, x)", "[1] \"holes\"           \"x=promise a + b\" \"=empty\"          \"=promise 3\"     \n[1] \"holes\"      \"x=empty\"    \"=promise x\"\n"],
  // the call in an error: as it was written, under the name it was called by, or the one the part gives
  ["g <- clamp; g(\"a\", , 1)", "Error in g(\"a\", , 1) : 'x' must be numeric\n"],
  ["f <- function(...) tells(...); f(1 + 1)", "Error in tells(...) : broken\nCalls: f\n"],
  ["runs(function(x) stop(\"no\"), \"call\", 3)", "Error in mine(q) : no\nCalls: runs -> mine\n"],
  ["runs(function(...) list(...), a = 1 + 1, 3); runs(function(x) x, \"note\", 3)", "$a\n[1] 2\n\n[1] 3\n"],
  // a generator is closed after an error, and what it gives is printed or not as it says
  ["options(digits = 3); gen(money(1), function() stop(\"no\"))", "closed\nError in (function ()  : no\nCalls: gen -> gen.money -> <Anonymous>\n"],
  ["quiet(1 + 1); (quiet(1 + 1)); loud(invisible(3)); loud(v <- 4); f <- function() quiet(1 + 1); f(); shows(quiet(1 + 1), 1 + 1)", "[1] 2\n[1] 3\n[1] 4\n[1] FALSE  TRUE  TRUE  TRUE\n"],
];

// An empty argument with a name takes no place: its formal goes to the next value without a name.  One without a name keeps
// its place.  (what R 4.5.3 gives for functions of a program with the formals of clamp(), order3() and holes())
const EMPTY: [string, string][] = [
  ["clamp(1:5, lo = , 3); clamp(1:5, lo = , 3, 4); clamp(1:5, lo = , , 3)", "[1] 3 3 3 4 5\n[1] 3 3 3 4 4\n[1] 1 2 3 3 3\n"],
  ["clamp(1:5, l = , 3); clamp(1:5, lo = , hi = , 3); clamp(lo = , 1:5, 3)", "[1] 3 3 3 4 5\n[1] 3 3 3 4 5\n[1] 3 3 3 4 5\n"],
  // (the first, a required one; an error only where no value comes)
  ["clamp(x = , 1:3); clamp(x = , lo = , 1:3, 2)", "[1] 1 2 3\n[1] 2 2 3\n"],
  ["clamp(x = )", "Error in clamp(x = ) : argument \"x\" is missing, with no default\n"],
  ["clamp(x = , lo = 3)", "Error in clamp(x = , lo = 3) : argument \"x\" is missing, with no default\n"],
  // (the last, also after the values that fill all formals)
  ["clamp(1:5, 3, hi = ); clamp(1:5, 2, 3, lo = )", "[1] 3 3 3 4 5\n[1] 2 2 3 3 3\n"],
  // (after `...`: a formal there, which no value without a name reaches; and in a call that passes `...` on)
  ["order3(1, b = , 2); order3(a = , 1, 2)", "[1] \"order3\" \"a=1\"    \"=2\"    \n[1] \"order3\" \"a=1\"    \"=2\"    \n"],
  ["f <- function(...) clamp(..., lo = , 3); f(1:5); f <- function(...) clamp(lo = , ...); f(1:5, 3)", "[1] 3 3 3 4 5\n[1] 3 3 3 4 5\n"],
  // (through `...`)
  ["f <- function(...) clamp(...); f(1:5, lo = , 3); f(1:5, , 3); f(x = , 1:3); f(1:5, 3, hi = )", "[1] 3 3 3 4 5\n[1] 1 2 3 3 3\n[1] 1 2 3\n[1] 3 3 3 4 5\n"],
  ["f <- function(...) clamp(...); g <- function(...) f(...); g(1:5, lo = , 3); f <- function(x, ...) clamp(x, ...); f(1:5, lo = , 3)", "[1] 3 3 3 4 5\n[1] 3 3 3 4 5\n"],
  ["f <- function(...) order3(...); tryCatch(f(1, , 2), error = function(e) conditionMessage(e))", "[1] \"argument is missing, with no default\"\n"],
  // (inside do.call())
  ["do.call(clamp, list(clamp(1:5, lo = , 3), 4)); do.call(function(...) clamp(..., lo = , 3), list(1:5))", "[1] 4 4 4 4 5\n[1] 3 3 3 4 5\n"],
  // (its name counts where names are matched)
  ["clamp(1, lo = , lo = 2)", "Error in clamp(1, lo = , lo = 2) : \n  formal argument \"lo\" matched by multiple actual arguments\n"],
  ["clamp(1, lo = , l = 2)", "Error in clamp(1, lo = , l = 2) : unused argument (l = 2)\n"],
  ["clamp(cat(\"no\"), lo = , 2, 3, 4, 5)", "Error in clamp(cat(\"no\"), lo = , 2, 3, 4, 5) : unused arguments (4, 5)\n"],
  // (a function that is given its empty arguments gets no second one for the same formal)
  ["holes(x = , 1 + 1, 2); holes(1, , 3); holes(x = )", "[1] \"holes\"           \"x=promise 1 + 1\" \"=promise 2\"     \n[1] \"holes\"       \"x=promise 1\" \"=empty\"      \"=promise 3\" \n[1] \"holes\"   \"x=empty\"\n"],
  // (a formal that has a value gets no second one)
  ["clamp(1:5, lo = 2, hi = , 3)", "[1] 2 2 3 3 3\n"],
  // (one formal is empty once, however often it was written)
  ["holes(, x = , 1)", "[1] \"holes\"      \"x=empty\"    \"=promise 1\"\n"],
];

test("an empty argument with a name leaves its place to the next value without one", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, EMPTY.map(([src]) => src));
    for (const [i, [src, want]] of EMPTY.entries()) assert.equal(got[i], want, src);
  });
});

test("a part's generators as methods and replacement functions, and every kind of signature, argument and result", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, WIDE.map(([src]) => src));
    for (const [i, [src, want]] of WIDE.entries()) assert.equal(got[i], want, src);
  });
});

// A method matches the arguments anew, in the order and with the names its generic's call has them, whatever the order of the
// generic's formals: trio() and sends() ask for the method themselves, by promises and by values, pair() is dispatched by the
// evaluator, trio.both hands on to the next one.  (R 4.5.3, the same functions written in R)
const TAGS: [string, string][] = [
  ["opens(q = 2, x = money(1)); opens(2, x = money(1)); opens(q = 2, x = coin(1)); opens(q = 2, r = 1 + 2, x = coin(1))", "[1] \"opens\" \"x=1\"   \"q=2\"  \n[1] \"opens\" \"x=1\"   \"=2\"   \n[1] \"opens\"             \"x=promise coin(1)\" \"q=promise 2\"      \n[1] \"opens\"             \"x=promise coin(1)\" \"q=promise 2\"      \n[4] \"r=promise 1 + 2\"  \n"],
  ["trio(al = 2, be = 1 + 2, x = money(1)); trio(be = 2, 1 + 2, x = money(1)); trio(2, x = coin(1), 1 + 2); trio(q = 2, be = 3, x = coin(1))", "[1] \"money\"   \"beta=3\"  \"x=1\"     \"alpha=2\"\n[1] \"money\"   \"beta=2\"  \"x=1\"     \"alpha=3\"\n[1] \"coin\"                \"beta=promise 2\"      \"x=promise coin(1)\"  \n[4] \"alpha=promise 1 + 2\"\n[1] \"coin\"              \"beta=promise 3\"    \"x=promise coin(1)\"\n[4] \"q=promise 2\"      \n"],
  ["sends(al = 2, be = 1 + 2, x = money(1)); sends(q = 2, x = money(1)); sends(2, x = money(1), r = 3)", "[1] \"money\"   \"beta=3\"  \"x=1\"     \"alpha=2\"\n[1] \"money\" \"x=1\"   \"q=2\"  \n[1] \"money\"  \"beta=2\" \"x=1\"    \"r=3\"   \n"],
  ["pair(al = 2, be = 1 + 2, x = money(1)); pair(2, x = money(1)); pair(q = 2, x = coin(1), 1 + 2)", "[1] \"money\"   \"beta=3\"  \"x=1\"     \"alpha=2\"\n[1] \"money\"  \"beta=2\" \"x=1\"   \n[1] \"coin\"               \"beta=promise 1 + 2\" \"x=promise coin(1)\" \n[4] \"q=promise 2\"       \n"],
  ["f <- function(...) trio(...); f(be = 2, x = money(1)); f <- function(...) sends(be = 2, ...); f(q = 3, x = money(1)); f <- function(...) trio(..., x = coin(1)); f(2, q = 3)", "[1] \"money\"  \"beta=2\" \"x=1\"   \n[1] \"money\"  \"beta=2\" \"x=1\"    \"q=3\"   \n[1] \"coin\"              \"beta=promise 2\"    \"x=promise coin(1)\"\n[4] \"q=promise 3\"      \n"],
  ["trio(5, x = rest(1), q = 6); trio(beta = 5, q = 7, x = rest(1), alpha = 6)", "[1] \"rest\" \"=5\"   \"x=1\"  \"q=6\" \n[1] \"rest\"    \"beta=5\"  \"q=7\"     \"x=1\"     \"alpha=6\"\n"],
  ["trio(q = 2, x = both(1)); trio(2, x = both(1), al = 3)", "[1] \"money\" \"x=1\"   \"q=2\"  \n[1] \"money\"   \"beta=2\"  \"x=1\"     \"alpha=3\"\n"],
  ["do.call(trio, list(be = 2, x = money(1), 3)); do.call(pair, list(be = 2, x = money(1), 3))", "[1] \"money\"   \"beta=2\"  \"x=1\"     \"alpha=3\"\n[1] \"money\"   \"beta=2\"  \"x=1\"     \"alpha=3\"\n"],
  ["x <- money(1); trio(x, be = 2, 3) <- 9; x; x <- money(1); trio(x, 3, be = 2) <- 9; x; `trio<-`(value = 9, al = 2, x = money(1)); f <- function(...) { x <- money(1); trio(x, ...) <- 9; x }; f(al = 2, 3)", "[1] \"money\"   \"x=1\"     \"beta=2\"  \"alpha=3\" \"value=9\"\n[1] \"money\"   \"x=1\"     \"beta=2\"  \"alpha=3\" \"value=9\"\n[1] \"money\"   \"x=1\"     \"alpha=2\" \"value=9\"\n[1] \"money\"   \"x=1\"     \"beta=3\"  \"alpha=2\" \"value=9\"\n"],
  ["`+`(e2 = money(1), e1 = 2); `-`(e1 = money(1), e2 = 2); mean(tr = 2, x = money(1)); summary(a = 1 + 1, object = coin(1)); `[`(i = money(1), 2); `[<-`(i = money(1), 2, value = 3) -> v; plain(v)", "[1] \"Ops\"  \"e1=1\" \"e2=2\"\n[1] \"Ops\"  \"e1=1\" \"e2=2\"\n[1] \"mean\"   \"x=1\"    \"trim=2\"\n[1] \"summary\"                \"object=promise coin(1)\" \"a=promise 1 + 1\"       \n[1] \"[\"   \"x=1\" \"i=2\"\n[1] \"set\"     \"i=2\"     \"value=3\"\n"],
  ["x <- 1:4; f <- function(...) { x[...] <- 9L; x }; f(2); f(-1); f()", "[1] 1 9 3 4\n[1] 1 9 9 9\n[1] 9 9 9 9\n"],
];

// (opens.note() wants n by its name, lets its check see the call, and evaluates x alone or, with a, everything)
const THROUGH: [string, string][] = [
  // what each call through `...` writes out: a value, a name, an empty argument, `...` before, behind and between others
  ["f <- function(...) opens(...); f(note(1), 2)", "opens(note(1), 2)"],
  ["f <- function(...) opens(...); f(n = 2, note(1))", "opens(n = 2, note(1))"],
  ["f <- function(...) opens(...); f(note(1), , 2)", "opens(note(1), , 2)"],
  ["f <- function(...) opens(...); f(note(1), n = , 2)", "opens(note(1), n = , 2)"],
  ["f <- function(...) opens(...); f(note(1), n = 2, a = 3)", "opens(note(1), n = 2, a = 3)"],
  ["f <- function(...) opens(note(1), ...); f(2)", "opens(note(1), 2)"],
  ["f <- function(...) opens(note(1), ...); f(n = 2)", "opens(note(1), n = 2)"],
  ["f <- function(...) opens(note(1), ...); f(n = )", "opens(note(1), n = )"],
  ["f <- function(...) opens(..., 2); f(note(1))", "opens(note(1), 2)"],
  ["f <- function(...) opens(n = 2, ..., a = 3); f(note(1))", "opens(n = 2, note(1), a = 3)"],
  ["f <- function(...) opens(...); g <- function(...) f(...); g(note(1), n = 2)", "opens(note(1), n = 2)"],
  ["f <- function(...) checked(...); f(1, 2)", "checked(1, 2)"],
  ["f <- function(...) checked(...); f(1, n = 2)", "checked(1, n = 2)"],
];

test("a method's check of its arguments sees a call through `...` as if they were written out", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, THROUGH.flat()), told = (text: string) => text.replace(/^Error in .*? : /, "Error: ").replace(/\nCalls: .*/, "");
    for (const [i, [through, written]] of THROUGH.entries()) assert.equal(told(got[2 * i]), told(got[2 * i + 1]), through + " and " + written);
    assert.match(got[0], /'n' without its name\n/);
    assert.equal(got[2], '[1] "opens.note"  "x=1"         "n=promise 2"\n');
    // (the arguments themselves, as the check has them: of a method's call, and of a function's)
    assert.equal(run(`from _rill.parts.wide import joined
seen = []
def noting(name):
    was = joined.JOINED[name].order
    def order(call, plan):
        seen.append([(tag, type(v).__name__) for tag, v in call.args])
        return was(call, plan)
    joined.JOINED[name].order = order
noting("opens.note")
noting("checked")
for through, written in (("opens(...)", "opens(note(1), n = 2, a = 'b')"), ("checked(...)", "checked(u + 1, n = 2)"), ("opens(...)", "opens(note(1), a = , n = 2)")):
    for src in ("f <- function(...) %s; f%s" % (through, written[written.index("("):]), written):
        assert _rill.run("u <- 1; " + src, lambda t: None, lambda t: None) == 0
    print(seen[0] == seen[1], seen[0])
    seen.clear()
`), "True [(None, 'Lang'), ('n', 'RVector'), ('a', 'RVector')]\nTrue [(None, 'Lang'), ('n', 'RVector')]\nTrue [(None, 'Lang'), ('n', 'RVector')]\n");
  });
});

test("a method gets its arguments in the order and under the names the call has them", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, TAGS.map(([src]) => src));
    for (const [i, [src, want]] of TAGS.entries()) assert.equal(got[i], want, src);
  });
});

// A next, break or return() that leaves the program's functions through an argument runs what on.exit() left in each, once,
// from the innermost out, whether the part asks by value(), by a generator or by both.  (R 4.5.3)
const EXITS: [string, string][] = [
  ["n <- 0; g <- function(x) { on.exit(n <<- n + 1); x }; for (i in 1:3) asked(g(next)); n", "[1] 3\n"],
  ["n <- 0; g <- function(x) { on.exit(n <<- n + 1); x }; for (i in 1:3) loud(g(next)); n", "[1] 3\n"],
  ["n <- 0; g <- function(x) { on.exit(n <<- n + 1); x }; for (i in 1:3) prim(g(next)); n", "[1] 3\n"],
  ["n <- 0; g <- function(x) { on.exit(n <<- n + 1); x }; for (i in 1:3) asked(g(break)); c(i, n)", "[1] 1 1\n"],
  ["n <- 0; g <- function(x) { on.exit(n <<- n + 1); x }; f <- function() for (i in 1:3) asked(g(return(\"out\"))); f(); n", "[1] \"out\"\n[1] 1\n"],
  ["g <- function(x) { on.exit(cat(\"g\\n\")); x }; k <- function(x) { on.exit({ cat(\"k1\\n\"); cat(\"k2\\n\") }); on.exit(cat(\"k3\\n\"), add = TRUE); g(x) }; f <- function() { on.exit(cat(\"f\\n\")); for (i in 1:2) asked(k(next)); i }; f()", "g\nk1\nk2\nk3\ng\nk1\nk2\nk3\nf\n[1] 2\n"],
  ["g <- function(x) { on.exit(cat(\"g\\n\")); x }; k <- function(x) { on.exit({ cat(\"k1\\n\"); cat(\"k2\\n\") }); on.exit(cat(\"k3\\n\"), add = TRUE); g(x) }; f <- function() { on.exit(cat(\"f\\n\")); asked(k(return(7))); 8 }; f()", "g\nk1\nk2\nk3\nf\n[1] 7\n"],
  ["g <- function(x) { on.exit(cat(\"g\\n\")); x }; k <- function(x) { on.exit({ cat(\"k1\\n\"); cat(\"k2\\n\") }); on.exit(cat(\"k3\\n\"), add = TRUE); g(x) }; f <- function() { for (i in 1:2) loud(k(asked(g(break)))); i }; f()", "g\ng\nk1\nk2\nk3\n[1] 1\n"],
  ["g <- function(x) { on.exit(cat(\"g\\n\")); x }; f <- function(x) applied(function() g(x)); for (i in 1:2) f(next); i", "g\ng\n[1] 2\n"],
  ["g <- function(x) { on.exit(cat(\"g\\n\")); x }; k <- function(x) { on.exit({ cat(\"k1\\n\"); cat(\"k2\\n\") }); on.exit(cat(\"k3\\n\"), add = TRUE); g(x) }; tryCatch(asked(k(stop(\"no\"))), error = function(e) \"caught\"); tryCatch(loud(k(stop(\"no\"))), error = function(e) \"caught\")", "g\nk1\nk2\nk3\n[1] \"caught\"\ng\nk1\nk2\nk3\n[1] \"caught\"\n"],
  ["g <- function(x) { on.exit(cat(\"g\\n\")); tryCatch(asked(x), error = function(e) cat(\"inner\\n\")); 5 }; asked(g(stop(\"no\")))", "inner\ng\n[1] 5\n"],
  ["g <- function(x) { on.exit(return(\"R\")); x }; f <- function() { for (i in 1:2) { v <- asked(g(next)); print(v) }; \"end\" }; f()", "[1] \"R\"\n[1] \"R\"\n[1] \"end\"\n"],
  ["g <- function(x) { on.exit(stop(\"late\")); x }; f <- function() for (i in 1:2) asked(g(next)); tryCatch(f(), error = function(e) cat(\"caught\", conditionMessage(e), \"\\n\"))", "caught late \n"],
  ["g <- function(x) { on.exit(for (j in 1:3) { if (j == 2) break; cat(\"j\", j, \"\\n\") }); x }; for (i in 1:2) asked(g(next)); i", "j 1 \nj 1 \n[1] 2\n"],
  ["g <- function(k) { on.exit(cat(\"g\", k, \"\\n\")); if (k > 0) asked(return(g(k - 1))); \"deep\" }; g(2)", "g 0 \ng 1 \ng 2 \n[1] \"deep\"\n"],
  ["g <- function(x) { on.exit(cat(\"g\\n\")); x }; for (i in 1:2) rep(g(next), 2); f <- function() { mean(g(return(3))); 4 }; f()", "g\ng\ng\n[1] 3\n"],
  // (what one of its expressions does, an error or return(), doesn't keep the later ones from running)
  ["g <- function(x) { on.exit(stop(\"late\")); on.exit(cat(\"second\\n\"), add = TRUE); x }; tryCatch(g(1), error = function(e) cat(\"caught\", conditionMessage(e), \"\\n\"))", "second\ncaught late \n"],
  ["g <- function(x) { on.exit(return(\"R\")); on.exit(cat(\"second\\n\"), add = TRUE); x }; g(1)", "second\n[1] \"R\"\n"],
  ["g <- function(x) { on.exit(return(\"R\")); on.exit(cat(\"second\\n\"), add = TRUE); x }; for (i in 1:2) print(asked(g(next))); i", "second\n[1] \"R\"\nsecond\n[1] \"R\"\n[1] 2\n"],
  ["g <- function(x) { on.exit(stop(\"late\")); on.exit(cat(\"second\\n\"), add = TRUE); x }; f <- function() for (i in 1:2) asked(g(next)); tryCatch(f(), error = function(e) cat(\"caught\", conditionMessage(e), \"\\n\"))", "second\ncaught late \n"],
  ["g <- function(x) { on.exit(return(\"R\")); on.exit(cat(\"second\\n\"), add = TRUE); on.exit(cat(\"third\\n\"), add = TRUE); x }; f <- function() { v <- asked(g(return(\"out\"))); print(v); 8 }; f()", "second\nthird\n[1] \"R\"\n[1] 8\n"],
];

test("on.exit() runs when a jump leaves through an argument of a part", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, EXITS.map(([src]) => src));
    for (const [i, [src, want]] of EXITS.entries()) assert.equal(got[i], want, src);
  });
});

// An empty argument stays one on its way through `...` and to a method, where it keeps its place; one that `...` of the
// function takes is an error only when it is evaluated.  (R 4.5.3; cell() counts the empty ones, holes() names them)
const EMPTIES: [string, string][] = [
  ["f <- function(...) cell(...); f(2, , 3); f(2, 3, ); g <- function(...) f(...); g(2, , 3, ); f <- function(x, ...) cell(x, ..., 5); f(2, , 3)", "[1] 1\n[1] 1\n[1] 2\n[1] 1\n"],
  ["f <- function(...) holes(...); f(2, , 3); f(, 2); g <- function(...) f(..., 4); g(1, , 3)", "[1] \"holes\"       \"x=promise 2\" \"=empty\"      \"=promise 3\" \n[1] \"holes\"      \"x=empty\"    \"=promise 2\"\n[1] \"holes\"       \"x=promise 1\" \"=empty\"      \"=promise 3\"  \"=promise 4\" \n"],
  ["trio(money(1), , 3); trio(money(1), 5, , 6); pair(money(1), , 3); trio(coin(1), , 3); f <- function(...) trio(...); g <- function(...) f(...); g(coin(1), , 3)", "[1] \"money\"   \"beta=1\"  \"alpha=3\"\n[1] \"money\"  \"beta=1\" \"x=5\"    \"=6\"    \n[1] \"money\"   \"beta=1\"  \"alpha=3\"\n[1] \"coin\"                 \"beta=promise coin(1)\" \"alpha=promise 3\"     \n[1] \"coin\"                 \"beta=promise coin(1)\" \"alpha=promise 3\"     \n"],
  ["sends(money(1), alpha = , 3); trio(both(1), , 3); `trio<-`(money(1), , 3, value = 9); x <- money(1); trio(x, , 3) <- 9; x", "[1] \"money\"  \"beta=1\" \"x=3\"   \n[1] \"money\"   \"beta=1\"  \"alpha=3\"\n[1] \"money\"   \"x=1\"     \"alpha=3\" \"value=9\"\n[1] \"money\"   \"x=1\"     \"alpha=3\" \"value=9\"\n"],
  ["f <- function(...) missing(..2); f(1, , 3); f <- function(...) clamp(..., hi = 3); f(1:5, ); g <- function(a, b) c(missing(a), missing(b)); f <- function(...) g(...); f(, 2)", "[1] TRUE\n[1] 1 2 3 3 3\n[1]  TRUE FALSE\n"],
  ["settings(1, )", "Error in settings(1, ) : argument is missing, with no default\n"],
  ["settings(cat(\"one\\n\"), , cat(\"two\\n\"))", "one\nError in settings(cat(\"one\\n\"), , cat(\"two\\n\")) : \n  argument is missing, with no default\n"],
  ["f <- function(...) settings(...); f(1, , 2)", "Error in settings(<object>, <object>, <object>) : \n  argument is missing, with no default\nCalls: f -> settings\n"],
  ["f <- function(...) settings(..., ); f(1)", "Error in settings(<object>, ) : argument is missing, with no default\nCalls: f -> settings\n"],
  ["tryCatch(settings(a = , 1), error = function(e) conditionMessage(e))", "[1] \"argument is missing, with no default\"\n"],
  ["f <- function(...) { d <- data.frame(a = 1:3, b = 4:6); d[...] }; f(2, ); f(, 2)", "  a b\n2 2 5\n[1] 4 5 6\n"],
];

test("an empty argument keeps its mark through `...` and to a method", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, EMPTIES.map(([src]) => src));
    for (const [i, [src, want]] of EMPTIES.entries()) assert.equal(got[i], want, src);
  });
});

// The usual generic, (x, ...), whose methods have formals of their own: money (x), coin (x, beta, alpha, ...), both (x, i, j),
// rest (x, need, ...).  lets() asks for the method itself, by promises; gives() is dispatched by the evaluator.  (R 4.5.3, the
// same functions written in R)
// What the method doesn't take is named as it arrived, one by one, also what came through one `...` or two
const ARRIVED: [string, string][] = [
  ["f <- function(...) lets(...); f(money(1), 3)", "Error in lets.money(...) : unused argument (3)\nCalls: f -> lets\n"],
  ["f <- function(...) lets(...); tryCatch(f(money(1), 3), error = function(e) cat(conditionMessage(e), \"\\n\"))", "unused argument (3) \n"],
  ["f <- function(...) lets(...); f(coin(1), b = 2, be = 3)", "Error in lets.coin(...) : \n  formal argument \"beta\" matched by multiple actual arguments\nCalls: f -> lets\n"],
  ["f <- function(...) lets(..., 5); f(money(1), 3)", "Error in lets.money(..., 5) : unused arguments (3, 5)\nCalls: f -> lets\n"],
  ["f <- function(x, ...) lets(x, ...); f(money(1), 3, 4)", "Error in lets.money(x, ...) : unused arguments (3, 4)\nCalls: f -> lets\n"],
  ["f <- function(a, ...) lets(..., a, ...); f(5, money(1), 3)", "Error in lets.money(..., a, ...) : unused arguments (3, a, 1, 3)\nCalls: f -> lets\n"],
  ["f <- function(a, ...) lets(a, ..., z = 6, ...); f(money(1), q = 3)", "Error in lets.money(a, ..., z = 6, ...) : \n  unused arguments (q = 3, z = 6, q = 3)\nCalls: f -> lets\n"],
  ["g <- function(...) lets(...); f <- function(...) g(..., k = 2); f(zz = NA, x = both(1), 4, j = 5, 6, 7)", "Error in lets.both(...) : unused arguments (zz = NA, 6, 7, k = 2)\nCalls: f -> g -> lets\n"],
  ["f <- function(...) lets(...); f(both(1), i = , 2, 3, 4)", "Error in lets.both(...) : unused argument (4)\nCalls: f -> lets\n"],
  ["f <- function(...) gives(...); f(money(1), 3); f(money(1), 3, 4)", "Error in gives.money(...) : unused argument (3)\nCalls: f -> gives\n"],
  ["f <- function(a, ...) gives(a, ..., z = 6, ...); f(money(1), q = 1 + 2)", "Error in gives.money(a, ..., z = 6, ...) : \n  unused arguments (q = 3, z = 6, q = 3)\nCalls: f -> gives\n"],
  ["sends(money(1), 2, 3, 4, zz = 5); lets(coin(1), 2, 3, 4, zz = 1 + 4)", "[1] \"money\"   \"beta=1\"  \"x=2\"     \"alpha=3\" \"=4\"      \"zz=5\"   \n[1] \"coin\"    \"x=1\"     \"beta=2\"  \"alpha=3\" \"=4\"      \"zz=5\"   \n"],
];
// An empty argument for the generic's `...` is still empty where the method has a formal for it, and an error only when its
// value is asked for: by a `...` that is evaluated, or a formal the method needs
const HOLLOW: [string, string][] = [
  ["lets(coin(1), , 3); gives(coin(1), , 3); lets(coin(1), ); gives(coin(1), ); lets(coin(1), beta = , 3); gives(coin(1), beta = , 3)", "[1] \"coin\"    \"x=1\"     \"alpha=3\"\n[1] \"coin\"    \"x=1\"     \"alpha=3\"\n[1] \"coin\" \"x=1\" \n[1] \"coin\" \"x=1\" \n[1] \"coin\"   \"x=1\"    \"beta=3\"\n[1] \"coin\"   \"x=1\"    \"beta=3\"\n"],
  ["f <- function(...) lets(...); f(coin(1), , 3); f <- function(...) gives(...); f(coin(1), , 3)", "[1] \"coin\"    \"x=1\"     \"alpha=3\"\n[1] \"coin\"    \"x=1\"     \"alpha=3\"\n"],
  ["lets(both(1), , TRUE); gives(both(1), , TRUE); lets(both(1), 2, ); gives(both(1), 2, ); lets(both(1), i = , 2); gives(both(1), j = 3, )", "[1] \"both\"              \"x=promise both(1)\" \"j=promise TRUE\"   \n[1] \"both\"              \"x=promise both(1)\" \"j=promise TRUE\"   \n[1] \"both\"              \"x=promise both(1)\" \"i=promise 2\"      \n[1] \"both\"              \"x=promise both(1)\" \"i=promise 2\"      \n[1] \"both\"              \"x=promise both(1)\" \"i=promise 2\"      \n[1] \"both\"              \"x=promise both(1)\" \"j=promise 3\"      \n"],
  ["lets(alpha = 2, , x = coin(1)); gives(alpha = 2, , x = coin(1)); f <- function(x, ...) gives(x, , ...); f(coin(1), 3)", "[1] \"coin\"    \"x=1\"     \"alpha=2\"\n[1] \"coin\"    \"x=1\"     \"alpha=2\"\n[1] \"coin\"    \"x=1\"     \"alpha=3\"\n"],
  ["lets(coin(1), 2, 3, , 5)", "Error in lets(coin(1), 2, 3, , 5) : argument is missing, with no default\nCalls: lets -> lets.coin -> lets\n"],
  ["gives(coin(1), 2, 3, , 5)", "Error in gives(coin(1), 2, 3, , 5) : argument is missing, with no default\nCalls: gives -> gives.coin -> gives\n"],
  ["opens(both(1), 2, , 3)", "Error in opens(both(1), 2, , 3) : argument is missing, with no default\nCalls: opens -> opens.both -> opens\n"],
  ["gives(1, cat(\"a\\n\"), , cat(\"b\\n\"))", "a\nError in gives(1, cat(\"a\\n\"), , cat(\"b\\n\")) : \n  argument is missing, with no default\n"],
  ["lets(1, cat(\"a\\n\"), , cat(\"b\\n\"))", "a\nError in lets(1, cat(\"a\\n\"), , cat(\"b\\n\")) : \n  argument is missing, with no default\nCalls: lets -> lets\n"],
  ["tryCatch(gives(1, , 3), error = function(e) cat(conditionMessage(e), \"\\n\"))", "argument is missing, with no default \n"],
  ["gives(rest(1), , 3)", "Error in gives.rest(rest(1), , 3) : \n  argument \"need\" is missing, with no default\nCalls: gives -> gives.rest\n"],
  ["lets(rest(1), )", "Error in lets.rest(rest(1), ) : \n  argument \"need\" is missing, with no default\nCalls: lets -> lets.rest\n"],
  ["needs(money(1), )", "Error in needs.money(money(1), ) : \n  argument \"a\" is missing, with no default\nCalls: needs -> needs.money\n"],
];
// (a method that hands on what it changed: what is still its own, by its value, goes back to its place under the caller's
// name, another value to the free place of its name, and what is new stays behind what it stood behind; not R's NextMethod())
const MOVED: [string, string][] = [
  ["trio(moved(1), q = 1, q = 2, r = 3)", "[1] \"rest\"   \"=1\"     \"q=1\"    \"q=2\"    \"zeta=9\" \"r=10\"  \n"],
  ["trio(moved(1), al = 4, q = 1, q = 2)", "[1] \"rest\"   \"=1\"     \"al=4\"   \"q=1\"    \"zeta=9\" \"q=10\"  \n"],
  ["trio(q = 1, moved(1), q = 2, q = 3)", "[1] \"rest\"   \"q=1\"    \"=1\"     \"q=2\"    \"zeta=9\" \"q=10\"  \n"],
  ["trio(q = 1, q = 2, 5, x = moved(1), 6)", "[1] \"rest\"   \"q=1\"    \"zeta=9\" \"q=10\"   \"=5\"     \"x=1\"    \"=6\"    \n"],
  ["trio(5, x = moved(1), 6, 7, 8)", "[1] \"rest\"   \"=5\"     \"x=1\"    \"=6\"     \"=7\"     \"zeta=9\" \"=10\"   \n"],
];

// An empty argument with the generic's first name has left its place to the next value, which the method is found by.  (Not so
// in R 4.5.3, which prints "own" for such functions written in R: rill-tests/basis/common/DIFFERENCES.md)
const EMPTY_FIRST: [string, string][] = [
  ["gives(x=, coin(1), 3); gives(coin(1), 3); lets(x=, coin(1), 3)", "[1] \"coin\"   \"x=1\"    \"beta=3\"\n".repeat(3)],
  ["gives(coin(1), x = , 3); f <- function(...) gives(...); f(x = , coin(1), 3); f <- function(...) gives(x = , ...); f(coin(1), 3)", "[1] \"coin\"   \"x=1\"    \"beta=3\"\n".repeat(3)],
  ["gives(x = , beta = , coin(1), 3); lets(x = , beta = , coin(1), 3)", "[1] \"coin\"   \"x=1\"    \"beta=3\"\n".repeat(2)],
  ["gives(x = , alpha = 2, coin(1), , 3)", "[1] \"coin\"    \"x=1\"     \"alpha=2\" \"=3\"     \n"],
  ["gives(x = , 1, 3); gives(beta = coin(1), x = )", "[1] \"gives own\" \"x=1\"       \"=3\"       \n[1] \"gives own\" \"beta=1\"   \n"],
];
// The same where the generic has an order of its own, x before `...` (gives1) or after it (gives2)
const TURNS: [string, string][] = [
  ["gives1(coin(1), , 3); gives2(coin(1), , 3); gives1(coin(1), ); gives2(coin(1), beta = , 3)", "[1] \"coin\"    \"x=1\"     \"alpha=3\"\n[1] \"coin\"    \"x=1\"     \"alpha=3\"\n[1] \"coin\" \"x=1\" \n[1] \"coin\"   \"x=1\"    \"beta=3\"\n"],
  ["gives1(x = , coin(1), 3); gives2(x = , beta = , coin(1), 3)", "[1] \"coin\"   \"x=1\"    \"beta=3\"\n".repeat(2)],
  ["gives1(alpha = 2, , x = coin(1)); gives2(alpha = 2, , x = coin(1))", "[1] \"coin\"    \"x=1\"     \"alpha=2\"\n".repeat(2)],
  ["gives2(coin(1), 3, , 5); gives1(coin(1), 3, , 5); gives(coin(1), 3, , 5)", "[1] \"coin\"   \"x=1\"    \"beta=3\" \"=5\"    \n".repeat(3)],
  // (it has waited for x, which has no class: nobody takes it)
  ["e <- function(e) cat(conditionMessage(e), \"\\n\"); tryCatch(gives(alpha = 2, , x = 1), error = e); tryCatch(gives1(alpha = 2, , x = 1), error = e); tryCatch(gives2(alpha = 2, , x = 1), error = e)", "argument is missing, with no default \n".repeat(3)],
  // (the order is asked for a call without its empty arguments: with k it would be the call's own, and b has no value)
  ["s <- function(v) { cat(v, \"\"); 1 }; given(s(\"x\"), s(\"n\"), k = ); opens(cash(1), s(\"a\"), b = )", "n x [1] \"given\" \"x=1\"   \"n=1\"  \na [1] \"opens.cash\" \"x=1\"        \"a=1\"       \n"],
  // (what a check says of the call names all of it)
  ["checked(x = , 1, 2)", "Error in checked(x = , 1, 2) : 'n' without its name\n"],
  ["gives1(1, cat(\"a\\n\"), , cat(\"b\\n\"))", "a\nError in gives1(1, cat(\"a\\n\"), , cat(\"b\\n\")) : \n  argument is missing, with no default\n"],
  ["gives1(coin(1), 2, 3, , 5)", "Error in gives1(coin(1), 2, 3, , 5) : \n  argument is missing, with no default\nCalls: gives1 -> gives1.coin -> gives1\n"],
  ["f <- function(...) gives1(...); f(1, , 3)", "Error in gives1(...) : argument is missing, with no default\nCalls: f -> gives1\n"],
  ["f <- function(...) gives2(...); f(1, , 3)", "Error in gives2(...) : argument is missing, with no default\nCalls: f -> gives2\n"],
  ["for (i in 1:3) gives1(coin(1), , if (i < 3) next else i)", ""],
  ["f <- function() { gives2(coin(1), , return(7)); 8 }; f()", "[1] 7\n"],
];
// The name after `$` and `@` is taken as it is written, `...` too, wherever the call stands
const DOLLAR: [string, string][] = [
  ["v <- data.frame(a = 1); v$... <- 42; v; v$...", "  a ...\n1 1  42\n[1] 42\n"],
  ["v <- data.frame(a = 1); f <- function(...) { v$... <- 42; v$... }; f(); f(1); f(1, 2)", "[1] 42\n[1] 42\n[1] 42\n"],
  ["v <- list(a = 1, ... = 7); v$...; v$`...`; v$\"...\"; f <- function(...) v$...; f(); f(\"a\")", "[1] 7\n".repeat(5)],
  ["v <- list(a = 1); v$...", "NULL\n"],
  ["e <- new.env(); e$... <- 5; ls(e, all.names = TRUE); e$...; f <- function(...) { e$... <- 6; e$... }; f(1)", "[1] \"...\"\n[1] 5\n[1] 6\n"],
  ["l <- list(list(... = 1), list(... = 2)); sapply(l, function(x) x$...); sapply(l, function(x, ...) x$..., 5)", "[1] 1 2\n[1] 1 2\n"],
  ["v <- c(a = 1); f <- function(...) v$...; tryCatch(f(1), error = function(e) cat(conditionMessage(e), \"\\n\"))", "$ operator is invalid for atomic vectors \n"],
  // (methods of a part, for reading and assigning)
  ["v <- money(1); v$...; f <- function(...) v$...; f(2); v@...", "[1] \"$\"        \"x=1\"      \"name=...\"\n[1] \"$\"        \"x=1\"      \"name=...\"\n[1] \"@\"        \"object=1\" \"name=...\"\n"],
  ["v <- money(1); v$... <- 3; v$...; f <- function(...) { v <- money(1); v$... <- 3; v$abc }; f(2)", "[1] \"$\"                      \"x=set name=... value=3\" \"name=...\"              \n[1] \"$\"                      \"x=set name=... value=3\" \"name=abc\"              \n"],
  // (what stands before it, and every other subscript, is still `...`)
  ["f <- function(...) ...$a; f(list(a = 3)); f <- function(...) `$`(..., a); f(list(a = 3))", "[1] 3\n[1] 3\n"],
  ["f <- function(...) { v <- 1:3; v[...] <- 9L; v[...] }; f(2); f <- function(...) list(a = 4)[[...]]; f(\"a\")", "[1] 9\n[1] 4\n"],
];

test("a method is found by the value that takes an empty argument's name, whatever the order", { timeout: 240000 }, () => {
  beside((run) => {
    const rows = [...EMPTY_FIRST, ...TURNS];
    const got = outputs(run, rows.map(([src]) => src));
    for (const [i, [src, want]] of rows.entries()) assert.equal(got[i], want, src);
  });
});

test("the name after $ is taken as it is written, ... among them", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, DOLLAR.map(([src]) => src));
    for (const [i, [src, want]] of DOLLAR.entries()) assert.equal(got[i], want, src);
  });
});

test("the methods of a generic (x, ...) match the arguments as they arrive, empty ones too", { timeout: 240000 }, () => {
  beside((run) => {
    const rows = [...ARRIVED, ...HOLLOW, ...MOVED];
    const got = outputs(run, rows.map(([src]) => src));
    for (const [i, [src, want]] of rows.entries()) assert.equal(got[i], want, src);
  });
});

// Where a part's function asks for a value outside the evaluator's loop: Promise.value() in lazily(), sess.apply() in
// applied(), a method it calls itself in asks().  All as R 4.5.3 prints it for the same functions written in R, but for a
// function without a name, which R calls as its caller's variable (f() for <Anonymous>); its warnings name no call.
// First a break, a next or a return() in it: to the loop, or the function, it belongs to
const JUMPS: [string, string][] = [
  // (an evaluation that no part began is one no jump crosses, also after one that a part did; two levels; rep() isn't called)
  ["with(list(z = 1), break)", "Error in eval(substitute(expr), data, enclos = parent.frame()) : \n  no loop for break/next, jumping to top level\nCalls: with -> with.default -> eval -> eval\n"],
  ["lazily(1); with(list(z = 1), break)", "[1] \"x=1\"  \"True\"\nError in eval(substitute(expr), data, enclos = parent.frame()) : \n  no loop for break/next, jumping to top level\nCalls: with -> with.default -> eval -> eval\n"],
  ["for (i in 1:3) lazily(lazily(for (j in lazily(break)) 1))", "Error in lazily(break) : no loop for break/next, jumping to top level\nCalls: lazily -> lazily -> lazily\n"],
  ["for (i in prim(rep(break))) 1", "Error: no loop for break/next, jumping to top level\n"],
  ["for (i in asked(rep(break))) 1", "Error in asked(rep(break)) : no loop for break/next, jumping to top level\n"],
  ["for (i in 1:3) lazily(break); i", "[1] 1\n"],
  ["for (i in 1:3) lazily({ if (i == 2) next; cat(i, \"\\n\") })", "1 \n3 \n"],
  ["f <- function() { for (i in 1:3) lazily(if (i == 2) break); i }; f()", "[1] 2\n"],
  ["for (i in 1:2) { for (j in 1:3) { lazily(if (j == 2) break); cat(i, j, \"\\n\") }; cat(\"end\", i, \"\\n\") }", "1 1 \nend 1 \n2 1 \nend 2 \n"],
  ["for (i in 1:2) { for (j in 1:3) { lazily(if (j == 2) next); cat(i, j, \"\\n\") } }", "1 1 \n1 3 \n2 1 \n2 3 \n"],
  ["i <- 0; while (i < 5) { i <- i + 1; lazily(if (i == 2) next); lazily(if (i == 4) break); cat(i, \"\\n\") }; i", "1 \n3 \n[1] 4\n"],
  ["i <- 0; repeat { i <- i + 1; lazily(if (i == 3) break) }; i", "[1] 3\n"],
  ["for (i in 1:3) { sapply(1:2, function(k) lazily(k)); lazily(if (i == 2) break) }; i", "[1] 2\n"],
  ["f <- function() { for (i in 1:3) lazily(return(i)); 9 }; f()", "[1] 1\n"],
  ["f <- function() { for (i in 1:3) { lazily(if (i == 1) next); lazily(return(i)) }; 9 }; f()", "[1] 2\n"],
  ["lazily(break)", "Error in lazily(break) : no loop for break/next, jumping to top level\n"],
  ["f <- function() lazily(break); f()", "Error in lazily(break) : no loop for break/next, jumping to top level\nCalls: f -> lazily\n"],
  ["for (i in 1:3) f <- (function(x) lazily(x))(break); i", "[1] 1\n"],
  ["for (i in 1:3) lazily(lazily(break)); i", "[1] 1\n"],
  ["for (i in 1:3) x <- c(1, lazily(break)); i", "[1] 1\n"],
  ["f <- function(x) { for (j in 1:2) lazily(x); \"end\" }; for (i in 1:3) { print(f(if (i == 2) next)) }", "[1] \"end\"\n[1] \"end\"\n"],
  ["f <- function() lazily(break); for (i in 1:2) f()", "Error in lazily(break) : no loop for break/next, jumping to top level\nCalls: f -> lazily\n"],
  ["for (i in lazily(break)) 1", "Error in lazily(break) : no loop for break/next, jumping to top level\n"],
  ["for (i in 1:3) for (j in lazily(break)) 1; i", "Error in lazily(break) : no loop for break/next, jumping to top level\n"],
  ["for (i in 1:3) tryCatch(lazily(break), error = function(e) \"caught\"); i", "[1] 1\n"],
  ["f <- function() { on.exit(cat(\"bye\\n\")); for (i in 1:3) lazily(break); i }; f()", "bye\n[1] 1\n"],
  ["g <- function(x) { on.exit(cat(\"bye\\n\")); lazily(x) }; for (i in 1:3) g(break); i", "bye\n[1] 1\n"],
  ["for (i in 1:3) for (j in lazily(c(break))) 1; i", "Error in lazily(c(break)) : no loop for break/next, jumping to top level\n"],
  ["for (i in 1:3) lazily(for (j in c(break)) 1); i", "Error in lazily(for (j in c(break)) 1) : \n  no loop for break/next, jumping to top level\n"],
  ["for (i in 1:3) lazily(for (j in break) 1); i", "Error in lazily(for (j in break) 1) : \n  no loop for break/next, jumping to top level\n"],
  ["for (i in 1:3) lazily(tryCatch(break, error = function(e) \"caught\")); i", "[1] 1\n"],
  ["f <- function(x) applied(function() x); for (i in 1:3) f(break); i", "[1] 1\n"],
  ["f <- function(x) applied(function() x); f(break)", "Error in f(break) : no loop for break/next, jumping to top level\nCalls: f -> applied -> <Anonymous>\n"],
  ["for (i in 1:3) applied(function() break); i", "Error in (function ()  : no loop for break/next, jumping to top level\nCalls: applied -> <Anonymous>\n"],
  ["for (i in 1:3) { r <- lazily(if (i < 3) next else i); print(r) }", "[1] \"x=3\"  \"True\"\n"],
  ["for (i in 1:3) asks(money(1), function() break)", "Error in (function ()  : no loop for break/next, jumping to top level\nCalls: asks -> gen.money -> <Anonymous>\n"],
  ["f <- function(x) asks(money(1), function() x); for (i in 1:3) f(break); i", "[1] 1\n"],
  ["for (i in 1:3) sapply(1:2, function(k) { for (j in 1:3) lazily(if (j == k) break); print(j) })", "[1] 1\n[1] 2\n[1] 1\n[1] 2\n[1] 1\n[1] 2\n"],
  ["f <- function(n) { for (i in 1:2) { if (n > 0) f(n - 1); lazily(if (i == 1) next); cat(n, i, \"\\n\") } }; f(2)", "0 2 \n0 2 \n1 2 \n0 2 \n0 2 \n1 2 \n2 2 \n"],
  ["f <- function() { while (TRUE) lazily(return(\"out\")); 9 }; f()", "[1] \"out\"\n"],
  ["f <- function() { for (i in 1:3) lazily({ if (i == 2) return(i); next }); 9 }; f()", "[1] 2\n"],
  ["tryCatch({ f <- function() lazily(break); f() }, error = function(e) \"caught\")", "[1] \"caught\"\n"],
  ["for (i in 1:3) for (j in forces(break)) 1; i", "Error in forces(break) : no loop for break/next, jumping to top level\n"],
  ["returns(lazily(return(5)))", "went on\n[1] 5\n"],
];
// the functions on the line "Calls:", and the call in an error and in a warning; a primitive's (prim()) isn't among them
const NESTED: [string, string][] = [
  // (an error or a warning in an argument handed on through the program's function, R 4.5.3 with asked <- function(v) v)
  ["h <- function(z) asked(z); h(nope)", "Error: object 'nope' not found\n"],
  ["h <- function(z) asked(z); h(1 + nope)", "Error: object 'nope' not found\n"],
  ["h <- function(z) asked(z); h(mean(nope))", "Error: object 'nope' not found\n"],
  ["h <- function(z) asked(z); h(c(1, nope))", "Error: object 'nope' not found\n"],
  ["h <- function(z) asked(z); h(nope$a)", "Error: object 'nope' not found\n"],
  ["h <- function(z) asked(z); h({ 5; nope })", "Error: object 'nope' not found\n"],
  ["h <- function(z) asked(z); for (i in 1:2) h(nope)", "Error: object 'nope' not found\n"],
  ["h <- function(z) asked(z); k <- function(...) h(...); k(nope)", "Error: object 'nope' not found\n"],
  ["h <- function(z) asked(z); h(h(nope))", "Error: object 'nope' not found\n"],
  ["h <- function(z) asked(z); u <- function(z) { a <- 1; h(z) }; u(nope)", "Error: object 'nope' not found\n"],
  ["h <- function(z) asked(z); h(stop(\"no\"))", "Error in asked(z) : no\nCalls: h -> asked\n"],
  ["h <- function(z) asked(z); h(as.integer(\"a\"))", "[1] NA\nWarning message:\nIn asked(z) : NAs introduced by coercion\n"],
  ["h <- function(z) asked(z); h(sqrt(\"a\"))", "Error in sqrt(\"a\") : non-numeric argument to mathematical function\nCalls: h -> asked\n"],
  ["h <- function(z) asked(z); tryCatch(h(nope), error = function(e) \"caught\")", "[1] \"caught\"\n"],
  ["h <- function(z) loud(z); h(nope)", "Error: object 'nope' not found\n"],
  ["h <- function(z) loud(z); k <- function(...) h(...); k(nope)", "Error: object 'nope' not found\n"],
  ["h <- function(z) loud(z); h(stop(\"no\"))", "Error in loud(z) : no\nCalls: h -> loud\n"],
  ["h <- function(z) loud(z); h(as.integer(\"a\"))", "[1] NA\nWarning message:\nIn loud(z) : NAs introduced by coercion\n"],
  // (under the program's function, called with sess.apply())
  ["h <- function(z) applied(function() z); h(nope)", "Error: object 'nope' not found\n"],
  // (a missing argument is found inside the function)
  ["h <- function(z) z; h(clamp())", "Error in clamp() : argument \"x\" is missing, with no default\nCalls: h -> clamp\n"],
  ["h <- function(z) z; g <- clamp; h(g(lo = 1)); g()", "Error in g(lo = 1) : argument \"x\" is missing, with no default\nCalls: h -> g\n"],
  // (options(scipen) in what "unused argument" shows, and in the call)
  ["options(scipen = 100); f <- function(x) x; f(1, 1e10)", "Error in f(1, 10000000000) : unused argument (10000000000)\n"],
  ["options(scipen = -5); f <- function(x) x; f(1, 1000)", "Error in f(1e+00, 1e+03) : unused argument (1e+03)\n"],
  ["options(scipen = 100); nlevels(1, 1e10)", "Error in nlevels(1, 10000000000) : unused argument (10000000000)\n"],
  ["options(scipen = 100); clamp(1, 2, 3, 1e10)", "Error in clamp(1, 2, 3, 10000000000) : unused argument (10000000000)\n"],
  ["options(scipen = 100); k <- function(...) mean(money(1), 1, ...); k(1e10)", "Error in mean.money(money(1), 1, ...) : unused argument (10000000000)\nCalls: k -> mean\n"],
  ["h <- function(z) z; h(clamp(1, 2, 3, 4))", "Error in clamp(1, 2, 3, 4) : unused argument (4)\nCalls: h\n"],
  ["f <- function() asks(money(1), function() stop(\"no\")); f()", "Error in (function ()  : no\nCalls: f -> asks -> gen.money -> <Anonymous>\n"],
  ["f <- function(g) applied(g); f(function() stop(\"no\"))", "Error in (function ()  : no\nCalls: f -> applied -> <Anonymous>\n"],
  ["f <- function() lazily(as.integer(\"a\")); f()", "[1] \"x=None\" \"True\"  \nWarning message:\nIn lazily(as.integer(\"a\")) : NAs introduced by coercion\n"],
  ["g <- function() f(); f <- function() lazily(as.integer(\"a\")); g()", "[1] \"x=None\" \"True\"  \nWarning message:\nIn lazily(as.integer(\"a\")) : NAs introduced by coercion\n"],
  ["h <- function() g(); g <- function() f(); f <- function() lazily(stop(\"no\")); h()", "Error in lazily(stop(\"no\")) : no\nCalls: h -> g -> f -> lazily\n"],
  ["h <- function(x) g(x); g <- function(x) f(x); f <- function(x) lazily(x); h(stop(\"no\"))", "Error in lazily(x) : no\nCalls: h -> g -> f -> lazily\n"],
  ["f <- function() applied(function() as.integer(\"a\")); f()", "[1] NA\nWarning message:\nNAs introduced by coercion \n"],
  ["f <- function() applied(as.integer, \"a\"); f()", "[1] NA\nWarning message:\nIn applied(as.integer, \"a\") : NAs introduced by coercion\n"],
  ["lazily(as.integer(\"a\"))", "[1] \"x=None\" \"True\"  \nWarning message:\nIn lazily(as.integer(\"a\")) : NAs introduced by coercion\n"],
  ["lazily(stop(\"no\"))", "Error in lazily(stop(\"no\")) : no\n"],
  ["tryCatch(lazily(stop(\"no\")), error = function(e) conditionMessage(e))", "[1] \"no\"\n"],
  ["f <- function() lazily(nosuch); f()", "Error in f() : object 'nosuch' not found\nCalls: f -> lazily\n"],
  ["f <- function() lazily(sqrt(\"a\")); g <- function() f(); g()", "Error in sqrt(\"a\") : non-numeric argument to mathematical function\nCalls: g -> f -> lazily\n"],
  ["f <- function() { r <- tryCatch(lazily(as.integer(\"a\")), error = function(e) 1); lazily(stop(\"later\")) }; f()", "Error in lazily(stop(\"later\")) : later\nCalls: f -> lazily\nIn addition: Warning message:\nIn lazily(as.integer(\"a\")) : NAs introduced by coercion\n"],
  ["f <- function() lazily(lazily(stop(\"no\"))); f()", "Error in lazily(stop(\"no\")) : no\nCalls: f -> lazily -> lazily\n"],
  ["f <- function() lazily(lazily(as.integer(\"a\"))); f()", "[1] \"x=x=None True\" \"True\"         \nWarning message:\nIn lazily(as.integer(\"a\")) : NAs introduced by coercion\n"],
  ["f <- function() lazily(mean(as.integer(\"a\"))); f()", "[1] \"x=None\" \"True\"  \nWarning message:\nIn mean(as.integer(\"a\")) : NAs introduced by coercion\n"],
  ["f <- function(x) lazily(x); g <- function(x) f(x); h <- function(x) g(x); h(as.integer(\"a\"))", "[1] \"x=None\" \"True\"  \nWarning message:\nIn lazily(x) : NAs introduced by coercion\n"],
  ["h <- function() g(); g <- function() f(); f <- function() asks(money(1), function() as.integer(\"a\")); h()", "[1] NA\nWarning message:\nNAs introduced by coercion \n"],
  ["h <- function() g(); g <- function() f(); f <- function() asks(money(1), function() stop(\"no\")); h()", "Error in (function ()  : no\nCalls: h -> g -> f -> asks -> gen.money -> <Anonymous>\n"],
  ["tryCatch({ h <- function() asks(money(1), function() stop(\"no\")); h() }, error = function(e) conditionMessage(e))", "[1] \"no\"\n"],
  ["h <- function() tryCatch(lazily(as.integer(\"a\")), error = function(e) 1); h()", "[1] \"x=None\" \"True\"  \nWarning message:\nIn lazily(as.integer(\"a\")) : NAs introduced by coercion\n"],
  ["asks(money(1), function() as.integer(\"a\"))", "[1] NA\nWarning message:\nNAs introduced by coercion \n"],
  ["applied(function() stop(\"no\"))", "Error in (function ()  : no\nCalls: applied -> <Anonymous>\n"],
  ["f <- function() applied(function(x) sqrt(x), -1); g <- function() f(); g()", "[1] NaN\nWarning message:\nIn sqrt(x) : NaNs produced\n"],
  ["f <- function() prim(1, stop(\"no\")); f()", "Error in f() : no\n"],
  ["f <- function() prim(stop(\"no\")); f()", "Error in f() : no\n"],
  ["f <- function() prim(as.integer(\"a\")); f()", "[1] NA\nWarning message:\nIn f() : NAs introduced by coercion\n"],
  ["opens(money(1), 1, stop(\"no\"))", "Error in opens.money(money(1), 1, stop(\"no\")) : no\nCalls: opens -> opens.money\n"],
  ["f <- function() opens(money(1), stop(\"no\")); f()", "Error in opens.money(money(1), stop(\"no\")) : no\nCalls: f -> opens -> opens.money\n"],
  ["f <- function() hands(money(1), stop(\"no\")); f()", "Error in opens.money(u, v) : no\nCalls: f -> hands -> opens -> opens.money\n"],
  ["f <- function() opens(both(1), stop(\"no\")); f()", "Error in opens.both(both(1), stop(\"no\")) : no\nCalls: f -> opens -> opens.both\n"],
  // (options(scipen) is that of the moment the error was raised, handed on by what calls a function with "..."; the
  // spelling of a call, a name that needs backticks and a range that isn't one near its end; a variable asked for by name)
  ["options(scipen = 100); ifelse(TRUE, 1, 2, 1e10)", "Error in ifelse(TRUE, 1, 2, 10000000000) : unused argument (10000000000)\n"],
  ["options(scipen = 100); tryCatch(aggregate(x ~ g, data.frame(x = 1:4, g = c(1, 1, 2, 2)), rev, 1e10), error = function(e) conditionMessage(e))", "[1] \"unused argument (10000000000)\"\n"],
  ["options(scipen = 100); outer(1:2, 1:2, 'nlevels', 1e10)", "Error in FUN(X, Y, ...) : unused arguments (Y, 10000000000)\nCalls: outer\n"],
  ["options(scipen = 100); f <- function(x) x; f(1, g(1e10, 2))", "Error in f(1, g(10000000000, 2)) : unused argument (g(10000000000, 2))\n"],
  ["f <- function(x) x; f(1, `a b` = 2)", "Error in f(1, `a b` = 2) : unused argument (`a b` = 2)\n"],
  ["f <- function(x) x; f(1, c(1, 2.5, 3, 4, 5, 6))", "Error in f(1, c(1, 2.5, 3, 4, 5, 6)) : \n  unused argument (c(1, 2.5, 3, 4, 5, 6))\n"],
  ["f <- function(x) x; f(1, `a b`)", "Error in f(1, `a b`) : unused argument (`a b`)\n"],
  ["h <- function(z) asked(z); h(mget(\"nope\"))", "Error: value for ‘nope’ not found\n"],
  ["o <- function(x) { options(scipen = 20); on.exit(options(scipen = 0)); stop('in o') }; asked(o(100000))", "Error in o(100000) : in o\nCalls: asked -> o\n"],
  ["f <- function(x) x; x <- 1:5000; x[4999] <- 7L; tryCatch(do.call(f, list(1, x)), error = function(e) substr(conditionMessage(e), 1, 40))", "[1] \"unused argument (c(1, 2, 3, 4, 5, 6, 7, \"\n"],
];
// a method that takes its arguments unevaluated gets what the caller wrote (Rill's own functions evaluate it first), as
// substitute() shows it in R; opens() is a generic that doesn't evaluate it
const WRITTEN: [string, string][] = [
  ["y <- coin(1); opens(y, q = 2 + 2, cat(\"never\"))", "[1] \"opens\"                   \"x=promise y\"            \n[3] \"q=promise 2 + 2\"         \"=promise cat(\\\"never\\\")\"\n"],
  ["f <- function(...) opens(...); f(coin(1), stop(\"never\"))", "[1] \"opens\"                    \"x=promise coin(1)\"       \n[3] \"=promise stop(\\\"never\\\")\"\n"],
  ["opens(money(1), q = {cat(\"now\\n\"); 2})", "now\n[1] \"opens\" \"x=1\"   \"q=2\"  \n"],
  ["x <- coin(1); gen(x, 1 + 1) <- 5; x", "[1] \"gen<-\"             \"x=promise `*tmp*`\" \"g=promise 1 + 1\"  \n[4] \"value=promise 5\"  \n"],
  ["f <- function(...) summary(...); y <- coin(1); f(y, 1 + 1)", "[1] \"summary\"          \"object=promise y\" \"=promise 1 + 1\"  \n"],
  ["y <- coin(1); g <- summary; g(y, a = 1 + 1)", "[1] \"summary\"          \"object=promise y\" \"a=promise 1 + 1\" \n"],
  ["y <- coin(1); lapply(list(y), summary, 2 + 2)", "[[1]]\n[1] \"summary\"               \"object=promise X[[i]]\" \"=promise 2 + 2\"       \n\n"],
  ["y <- coin(1); summary(y, q = { cat(\"early\\n\"); 1 }) -> z; z[2]", "early\n[1] \"object=promise y\"\n"],
  // (a value handed on under a call with `...` has no expression of its own)
  ["f <- function(...) asks(...); f(both(1), 5)", "Error: Sagebrush's R doesn't support the expression of this argument yet\n"],
  ["asks(both(1), 2 + 3)", "[1] \"gen\"               \"x=promise both(1)\" \"g=promise 2 + 3\"  \n"],
  ["mean({ cat(\"once\\n\"); both(1) })", "once\n[1] \"x=1\"  \"True\"\n"],
];
// what no other row asks for: partial names, with()'s variables, environments, primitives, the group Summary, two methods of
// an operator, the target of a replacement as it was written, a package beside a part, and the depth
const MORE: [string, string][] = [
  ["x <- money(1); mean(x, tr = 2)", "[1] \"mean\"   \"x=1\"    \"trim=2\"\n"],
  ["k <- 2; with(list(k = 7), forces(k))", "x False True 7\nx True True 7\n[1] 7\n"],
  ["k <- 1; with(list(k = 2), returns(k, globalenv()))", "went on\n[1] 1\n"],
  ["k <- 1; e <- new.env(); with(list(k = 2), returns(k, e))", "went on\n[1] 1\n"],
  ["returns(1, 5)", "Error: Sagebrush's R doesn't support evaluating in this kind of environment yet\n"],
  ["closes(1)", "closed\nError: Sagebrush's R doesn't support evaluating in this kind of environment yet\n"],
  ["x <- money(1); hook <- function() stop(\"no\"); f <- function() max(x); f()", "Error in (function ()  : no\nCalls: f -> max.money -> <Anonymous>\n"],
  ["x <- money(1); is.na(x)", "[1] \"is.na\" \"x=1\"  \n"],
  ["x <- both(1); x + 1; 1 + x; x * 2; 2 * x", "[1] \"+\"    \"e1=1\" \"e2=1\"\n[1] \"+\"    \"e1=1\" \"e2=1\"\n[1] \"Ops\"  \"e1=1\" \"e2=2\"\n[1] \"Ops\"  \"e1=2\" \"e2=1\"\n"],
  ["x <- money(1); x$foo <- NULL", "Error in `$<-`(`*tmp*`, foo, value = NULL) : broken\n"],
  ["x <- money(1); x$foo <- 3; plain(x)", "[1] \"set\"      \"name=foo\" \"value=3\" \n"],
  ["x <- 1; mark(x) <- \"a\"; suppressPackageStartupMessages(library(dplyr)); mark(x) <- \"b\"; x; summary(x)", "<a, b: 1>\n[1] \"a marked double of 1\"\n"],
  ["f <- function(n) if (n > 0) f(n - 1) else callers(); f(2); callers()", "[1] \"f(n - 1)\" \"f(n - 1)\" \"f(2)\"    \ncharacter(0)\n"],
  ["f <- function(n) if (n > 0) lazily(f(n - 1)) else 1; r <- f(70); f(200)", "Error: evaluation nested too deeply: infinite recursion / options(expressions=)?\n"],
  ["x <- money(1); f <- function() asks(x, f); f()", "Error: evaluation nested too deeply: infinite recursion / options(expressions=)?\n"],
  ["f <- function() applied(f); tryCatch(f(), error = function(e) \"caught\")", "[1] \"caught\"\n"],
  ["do.call(nlevels, list(1, c(1L, 2L), 3))", "Error in nlevels(1, <vector>, 3) : unused arguments (1:2, 3)\nCalls: do.call\n"],
  ["sapply(1:2, nlevels, 1, k = 2)", "Error in FUN(X[[i]], ...) : unused arguments (1, k = 2)\nCalls: sapply -> lapply\n"],
  ["options(digits = 3); gen(money(1), 5)", "closed\nError: attempt to apply non-function\n"],
  ["k <- function(...) mean(money(1), 1, ...); k(rep(\"a\", 300))", "Error in mean.money(money(1), 1, ...) : \n  unused argument (c(\"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \n\"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \n\"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\", \"a\"\n))\nCalls: k -> mean\n"],
  ["do.call(mean, list(money(1), 1, c(NA, 2), c(NA, 3L), NA_character_))", "Error in mean.money(1, 1, c(NA, 2), c(NA, 3L), NA_character_) : \n  unused arguments (c(NA, 2), c(NA, 3), NA)\nCalls: do.call -> <Anonymous>\n"],
];

// (in this order and in one process: the engine has run some of what the last needs, and none of its regular expressions)
const ENDLESS: [string, string][] = [
  ["options(expressions = 60); f <- function() lazily(forces(f())); f()", ""],
  ["f <- function() lazily(forces(f())); f()", ""],
  ["f <- function() lazily(forces(f())); tryCatch(f(), error = function(e) 'caught')", "[1] \"caught\"\n"],
  ["f <- function() applied(f); f()", ""],
  ["f <- function() applied(function(x) sapply(1, function(q) f()), 1); f()", ""],
  ["x <- money(1); f <- function() asks(x, f); f()", ""],
];

test("endless recursion through a part ends in R's error, one program after another", { timeout: 240000 }, () => {
  beside((run) => {
    assert.deepEqual(outputs(run, ENDLESS.map(([src]) => src)),
      ENDLESS.map(([, want]) => want || "Error: evaluation nested too deeply: infinite recursion / options(expressions=)?\n"));
  });
});

test("the most evaluations inside one another fit in the engine's stack before it has compiled anything", { timeout: 240000 }, () => {
  beside((_, dir) => {
    // (as on a busy machine, where the compiled code comes late.  At the bottom sort() needs a regular expression)
    writeFileSync(join(dir, "program.py"), `import _rill
rec = lambda body: "f <- function(n) if (n > 0) %s else length(sort(paste0('a', c(2, 1)))); r <- f(74); cat('holds\\\\n'); f(75)" % body
for body in ("lazily(f(n - 1))", "lazily(forces(f(n - 1)))", "prim(f(n - 1))", "applied(function() f(n - 1))", "sort(c(1, prim(f(n - 1))))",
             "length(sapply(1, function(i) lazily(f(n - 1))))", "Reduce(function(a, b) prim(f(n - 1)), 1:2)"):
    out = []
    _rill.reset()
    s = _rill.session()
    s.write_out, s.write_err = (lambda text: None if text.startswith(("x ", "None ")) else out.append(text)), out.append
    _rill.run_cell(rec(body))
    print("".join(out), end="")
`);
    const r = spawnSync(process.execPath, ["--no-opt", "--no-maglev", "--no-sparkplug", CLI, "program.py"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.stdout, "holds\nError: evaluation nested too deeply: infinite recursion / options(expressions=)?\n".repeat(7));
  });
});

test("a value asked for outside the evaluator's loop: its jumps, its line \"Calls:\", its warnings; what a method that takes its arguments unevaluated gets", { timeout: 240000 }, () => {
  beside((run) => {
    const rows = [...JUMPS, ...NESTED, ...WRITTEN, ...MORE];
    const got = outputs(run, rows.map(([src]) => src));
    for (const [i, [src, want]] of rows.entries()) assert.equal(got[i], want, src);
    // (75 deep at most: adapt.NESTED)
    assert.deepEqual(outputs(run, ["length(f(74))", "length(f(75))"].map((x) => `f <- function(n) if (n > 0) lazily(f(n - 1)) else 1; ${x}`)),
      ["[1] 2\n", "Error: evaluation nested too deeply: infinite recursion / options(expressions=)?\n"]);
  });
});

// a value -> how R 4.5.3 spells it in "unused argument (...)": where `...` brought it to a method, and where it is written in
// an ordinary call.  (R writes a closure of its own, mean, with its code: Rill the name.)
const SPELLED: [string, string, string][] = [
  ["c(NA, 2)", "c(NA, 2)", "c(NA, 2)"],
  ["c(NA, \"a\")", "c(NA, \"a\")", "c(NA, \"a\")"],
  ["NA", "NA", "NA"],
  ["NA_character_", "NA", "NA"],
  ["NA_integer_", "NA", "NA"],
  ["NA_real_", "NA", "NA"],
  ["5L", "5", "5"],
  ["5", "5", "5"],
  ["3:2", "3:2", "3:2"],
  ["c(3L, 2L)", "3:2", "c(3, 2)"],
  ["c(1L, 3L)", "c(1, 3)", "c(1, 3)"],
  ["c(1L, NA)", "c(1, NA)", "c(1, NA)"],
  ["c(NA, 2L)", "c(NA, 2)", "c(NA, 2)"],
  ["c(NA, NA)", "c(NA, NA)", "c(NA, NA)"],
  ["c(NA_character_, NA)", "c(NA, NA)", "c(NA, NA)"],
  ["c(NA_real_, NA)", "c(NA, NA)", "c(NA, NA)"],
  ["1:3", "1:3", "1:3"],
  ["10:1", "10:1", "10:1"],
  ["integer(0)", "integer(0)", "integer(0)"],
  ["numeric(0)", "numeric(0)", "numeric(0)"],
  ["character(0)", "character(0)", "character(0)"],
  ["logical(0)", "logical(0)", "logical(0)"],
  ["list()", "list()", "list()"],
  ["NULL", "NULL", "NULL"],
  ["list(1L, NA, \"a\")", "list(1, NA, \"a\")", "list(1, NA, \"a\")"],
  ["list(a = 1, b = 2L)", "list(1, 2)", "list(a = 1, b = 2)"],
  ["c(a = 1, b = 2)", "c(1, 2)", "c(a = 1, b = 2)"],
  ["c(a = 1L)", "1", "c(a = 1)"],
  ["c(a = NA)", "NA", "c(a = NA)"],
  ["TRUE", "TRUE", "TRUE"],
  ["c(TRUE, NA)", "c(TRUE, NA)", "c(TRUE, NA)"],
  ["\"a\\\"b\"", "\"a\\\"b\"", "\"a\\\"b\""],
  ["1e10", "1e+10", "1e+10"],
  ["100000", "1e+05", "1e+05"],
  ["123456", "123456", "123456"],
  ["0.1", "0.1", "0.1"],
  ["1/3", "0.333333333333333", "1/3"],
  ["c(0.1, 1/3)", "c(0.1, 0.333333333333333)", "c(0.1, 1/3)"],
  ["1e-20", "1e-20", "1e-20"],
  ["pi", "3.14159265358979", "pi"],
  ["1i", "0+1i", "0+1i"],
  ["c(1i, NA)", "c(0+1i, complex(real=NA, imaginary=0))", "c(0+1i, NA)"],
  ["NaN", "NaN", "NaN"],
  ["Inf", "Inf", "Inf"],
  ["c(NaN, NA, -Inf)", "c(NaN, NA, -Inf)", "c(NaN, NA, -Inf)"],
  ["-1L", "-1", "-1"],
  ["-2:2", "-2:2", "-2:2"],
  ["c(-1, -2)", "c(-1, -2)", "c(-1, -2)"],
  ["factor(\"a\")", "1", "factor(\"a\")"],
  ["factor(c(\"a\", \"b\"))", "1:2", "factor(c(\"a\", \"b\"))"],
  ["as.Date(\"2024-01-01\")", "19723", "as.Date(\"2024-01-01\")"],
  ["matrix(1:4, 2)", "1:4", "matrix(1:4, 2)"],
  ["matrix(c(1, 2.5), 1)", "c(1, 2.5)", "matrix(c(1, 2.5), 1)"],
  ["sum", ".Primitive(\"sum\")", "sum"],
  ["function(x) x + 1", "function (x) \nx + 1", "function(x) x + 1"],
  ["function(x, y = 2) { x }", "function (x, y = 2) \n{\n    x\n}", "function(x, y = 2) {\n    x\n}"],
  ["`+`", ".Primitive(\"+\")", "`+`"],
  ["`[`", ".Primitive(\"[\")", "`[`"],
  ["globalenv()", "<environment>", "globalenv()"],
  ["new.env()", "<environment>", "new.env()"],
  ["baseenv()", "<environment>", "baseenv()"],
  ["emptyenv()", "<environment>", "emptyenv()"],
  ["quote(a + b)", "a + b", "quote(a + b)"],
  ["quote(a)", "a", "quote(a)"],
  ["y ~ x", "y ~ x", "y ~ x"],
  ["1:101 + 0.5", "c(1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5, 11.5, 12.5, 13.5, 14.5, 15.5, 16.5, 17.5, 18.5, 19.5, 20.5, 21.5, 22.5, 23.5, 24.5, 25.5, 26.5, 27.5, 28.5, 29.5, 30.5, 31.5, 32.5, 33.5, 34.5, 35.5, 36.5, 37.5, 38.5, 39.5, 40.5, 41.5, 42.5, 43.5, 44.5, 45.5, 46.5, 47.5, 48.5, 49.5, 50.5, 51.5, 52.5, 53.5, 54.5, 55.5, 56.5, 57.5, 58.5, 59.5, 60.5, 61.5, 62.5, 63.5, 64.5, 65.5, 66.5, 67.5, 68.5, 69.5, 70.5, 71.5, 72.5, 73.5, 74.5, 75.5, 76.5, 77.5, 78.5, 79.5, 80.5, 81.5, 82.5, 83.5, 84.5, \n85.5, 86.5, 87.5, 88.5, 89.5, 90.5, 91.5, 92.5, 93.5, 94.5, 95.5, 96.5, 97.5, 98.5, 99.5, 100.5, 101.5)", "1:101 + 0.5"],
  ["1:101", "1:101", "1:101"],
  ["as.numeric(1:101)", "c(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101)", "as.numeric(1:101)"],
  ["rep(\"abcdefgh\", 20)", "c(\"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\", \"abcdefgh\")", "rep(\"abcdefgh\", 20)"],
  ["rep(1L, 60)", "c(1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1)", "rep(1, 60)"],
  ["list(list(1L, 2:4), c(1.5, NA))", "list(list(1, 2:4), c(1.5, NA))", "list(list(1, 2:4), c(1.5, NA))"],
  ["data.frame(a = 1:2, b = c(\"x\", \"y\"))", "list(1:2, c(\"x\", \"y\"))", "data.frame(a = 1:2, b = c(\"x\", \"y\"))"],
  ["list(NULL)", "list(NULL)", "list(NULL)"],
  ["money(2)", "2", "money(2)"],
  ["c(1L, 2L, 4L)", "c(1, 2, 4)", "c(1, 2, 4)"],
  ["-0.0", "0", "-0"],
  ["2147483648", "2147483648", "2147483648"],
  ["1:3 > 5", "c(FALSE, FALSE, FALSE)", "1:3 > 5"],
  ["c(100000, 2.5)", "c(1e+05, 2.5)", "c(1e+05, 2.5)"],
  ["c(1e-300, 1)", "c(1e-300, 1)", "c(1e-300, 1)"],
  ["table(c(1, 1, 2))", "2:1", "table(c(1, 1, 2))"],
  ["function(a = 5L, b) a + 2L", "function (a = 5, b) \na + 2", "function(a = 5, b) a + 2"],
  ["1:100000", "1:100000", "1:1e+05"],
  ["1:1000000", "1:1000000", "1:1e+06"],
  ["100000:100003", "100000:100003", "1e+05:100003"],
  ["300000:1", "300000:1", "3e+05:1"],
  ["-100000:-99998", "-100000:-99998", "-1e+05:-99998"],
  ["-3:100000", "-3:100000", "-3:1e+05"],
  ["0:-100000", "0:-100000", "0:-1e+05"],
  ["2147483646:2147483647", "2147483646:2147483647", "2147483646:2147483647"],
  ["-2147483647:-2147483646", "-2147483647:-2147483646", "-2147483647:-2147483646"],
  ["c(100000L, 100001L)", "100000:100001", "c(100000, 100001)"],
  ["c(100000L, 5L)", "c(100000, 5)", "c(100000, 5)"],
  ["100000L", "100000", "100000"],
  ["-100000L", "-100000", "-100000"],
  ["list(1:100000, 100000L)", "list(1:100000, 100000)", "list(1:1e+05, 100000)"],
  ["2147483647L", "2147483647", "2147483647"],
];

// `x` as this makes it -> R 4.5.3's message for f(1, x), as a value: its bytes, its lines, its SHA-256's first 16 digits.
// (R keeps 8190 bytes of it: 8170 letters are the most that fit)
const LONG: [string, number, number, string][] = [
  ["x <- list(function(a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12, a13, a14, a15, a16, a17, a18, a19, a20, a21, a22, a23, a24, a25, a26, a27, a28, a29, a30, a31, a32, a33, a34, a35, a36, a37, a38, a39, a40, a41, a42, a43, a44, a45, a46, a47, a48, a49, a50, a51, a52, a53, a54, a55, a56, a57, a58, a59, a60, a61, a62, a63, a64, a65, a66, a67, a68, a69, a70, a71, a72, a73, a74, a75, a76, a77, a78, a79, a80, a81, a82, a83, a84, a85, a86, a87, a88, a89, a90, a91, a92, a93, a94, a95, a96, a97, a98, a99, a100, a101, a102, a103, a104, a105, a106, a107, a108, a109, a110) { a1 + 1L }, quote({ b }))", 617, 7, "4cf1091693a7f401"],
  ["x <- list(1); for (i in 1:100) x <- list(x)", 630, 2, "8f24dd16cc0a90dc"],
  ["x <- list(1); for (i in 1:2000) x <- list(x)", 8190, 17, "8ac95d50169bcd1a"],
  ["x <- NULL; for (i in 1:3500) x <- list(value = i, rest = x)", 8190, 17, "dce9d8bc3cb6bb5e"],
  ["x <- NULL; for (i in 1:300) x <- list(rest = x, value = i)", 3268, 7, "62196a539d76e1a2"],
  ["y <- 1:200 + 0.5; x <- lapply(1:60, function(i) lapply(1:5, function(j) y))", 8190, 17, "1957331fc3bc0f67"],
  ["x <- 1:4000 + 0.5", 8190, 17, "84ca8d899a31d50c"],
  ["x <- rep(c(\"a\", NA), 1500)", 8190, 17, "282a1899c095a1af"],
  ["x <- rep(\"ééééééé\", 300)", 5429, 11, "a55ec367a0078e64"],
  ["x <- as.list(rep(\"ab\", 900))", 5472, 11, "089e705da365b99b"],
  ["x <- lapply(1:300, function(i) list(\"a\", \"b\"))", 4895, 10, "3bb70d91336aec3e"],
  ["x <- lapply(1:300, function(i) 1:2 + 0.5)", 3929, 8, "a1e86ea35f60c3e9"],
  ["x <- lapply(1:60, function(i) quote({ a; b + 1L; { d; e } }))", 3202, 421, "1457655e7577c915"],
  ["x <- lapply(1:400, function(i) function(x, y = 2L) if (x > 1L) y else x)", 8190, 195, "f689854a27ccc449"],
  ["x <- lapply(1:300, function(i) quote(aaaaaaa + g(bbbbbb, cccc) * dddd))", 8190, 17, "50ea80626f5d938a"],
  ["x <- paste(rep(\"a\", 8169), collapse = \"\")", 8189, 1, "403af2d54905838c"],
  ["x <- paste(rep(\"a\", 8170), collapse = \"\")", 8190, 1, "c7f203e1249d9355"],
  ["x <- paste(rep(\"a\", 8171), collapse = \"\")", 8190, 1, "0b117bcf6a2b986e"],
  ["x <- paste(rep(\"a\", 8172), collapse = \"\")", 8190, 1, "9cf1113ff74e63e0"],
  ["x <- paste(rep(\"é\", 4100), collapse = \"\")", 8190, 1, "e54d821713b9fc0d"],
  ["x <- paste(c(\"a\", rep(\"é\", 4100)), collapse = \"\")", 8189, 1, "e8197c1c605e660b"],
  ["x <- c(paste(rep(\"a\", 8160), collapse = \"\"), \"bbb\")", 8190, 2, "d5dbb4602060c240"],
  ["x <- c(paste(rep(\"a\", 8164), collapse = \"\"), \"bbb\")", 8190, 2, "b0755fa6ee7c883c"],
  ["x <- 100000L + 0:2000 * 2L", 8190, 17, "763e9fb2667ce86b"],
];

test("the message about an argument nothing takes ends where R's does, however deep, broad or long the value is", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, LONG.map(([x]) => `f <- function(x) x; ${x}; cat(tryCatch(do.call(f, list(1, x)), error = function(e) conditionMessage(e)))`));
    for (const [i, [x, bytes, lines, sha]] of LONG.entries()) {
      assert.deepEqual([Buffer.byteLength(got[i]), got[i].split("\n").length, createHash("sha256").update(got[i]).digest("hex").slice(0, 16)], [bytes, lines, sha], x + "\n" + got[i].slice(0, 200));
    }
    // (what isn't needed isn't looked at: 50,000 levels; 4e9 numbers, one vector many times over; 1,600 levels with 8,000
    // values beside each.  And what is built is reserved, and given back)
    const [text, open, peak, seconds] = JSON.parse(run(`import json, time
from _rill import mem, unused
from _rill.values import RList, RVector, sym, Lang
deep = RList([])
for _ in range(50000):
    deep = RList([deep])
numbers = RVector("integer", list(range(1, 200001)))
broad = RList([RList([numbers] * 200)] * 200)
beside = RList([])
for _ in range(1600):
    beside = RList([beside] + [numbers] * 8000)
calls = sym("a")
for _ in range(20000):
    calls = Lang(sym("+"), [(None, calls), (None, calls)])
peak, enter = [0], mem.Reservation.__enter__
def entered(self):
    result = enter(self)
    peak[0] = max(peak[0], mem.open_bytes())
    return result
mem.Reservation.__enter__ = entered
start = time.time()
sizes = [len(unused.unused_args([(None, v)])) for v in (deep, broad, beside, calls)] + [len(unused.unused_args([(None, broad)] * 5000))]
names = [len(unused.spelled([("x", v)] * 5000)) for v in (deep, broad, beside)]
print(json.dumps([[sizes, names], mem.open_bytes(), peak[0], time.time() - start]))
`));
    assert.deepEqual(text, [[8183, 8183, 8183, 8183, 8183], [2, 2, 2]]);
    assert.equal(open, 0);
    assert.ok(peak > 20000 * 800 && peak < 100e6, String(peak));
    assert.ok(seconds < 30, String(seconds));
  });
});

test("an argument nothing takes is spelled as R spells it, for a method and for an ordinary call", { timeout: 240000 }, () => {
  beside((run) => {
    const spelled = (text: string) => /unused argument \(([^]*)\)\n(?:Calls: .*\n)?$/.exec(text)?.[1] ?? text;
    const got = outputs(run, SPELLED.flatMap(([v]) => [`k <- function(...) mean(money(1), 1, ...); k(${v})`, `f <- function(x) x; f(1, ${v})`]));
    for (const [i, [v, method, call]] of SPELLED.entries()) assert.deepEqual([spelled(got[2 * i]), spelled(got[2 * i + 1])], [method, call], v);
  });
});

// (forces() forces each argument twice and says whether it was evaluated before and after; shows() asks for visibility.
// Recorded while every Force went through the evaluator: a value at hand has to come out the same)
const FORCED: [string, string][] = [
  ["k <- 2; v <- forces(1, 'a', NULL, k, k + 1, sum)", "x False True 1\nNone False True \"a\"\nNone False True -\nNone False True 2\nNone False True 3\nNone False True -\nx True True 1\nNone True True \"a\"\nNone True True -\nNone True True 2\nNone True True 3\nNone True True -\n"],
  ["forces({ cat('once\\n'); 5 })", "once\nx False True 5\nx True True 5\n[1] 5\n"],
  ["f <- function(a, b, ...) { a; forces(a, b, ...) }; k <- 1; f(k + 1, { cat('once\\n'); 2 }, k)", "x False True 2\nonce\nNone False True 2\nNone False True 1\nx True True 2\nNone True True 2\nNone True True 1\n[1] 1\n"],
  ["k <- 1; forces(k, k <- 5, k); f <- function(a) { k <<- 9; forces(a) }; f(k)", "x False True 1\nNone False True 5\nNone False True 5\nx True True 1\nNone True True 5\nNone True True 5\n[1] 5\nx False True 9\nx True True 9\n[1] 9\n"],
  ["shows(1, invisible(1), k <- 3, k); f <- function(a) { a; shows(a) }; f(invisible(1))", "[1]  TRUE  TRUE FALSE  TRUE FALSE  TRUE  TRUE  TRUE\n[1] TRUE TRUE\n"],
  ["forces(as.integer('x'))", "x False True NA_integer_\nx True True NA_integer_\n[1] NA\nWarning message:\nIn forces(as.integer(\"x\")) : NAs introduced by coercion\n"],
  ["forces(1, nosuch)", "x False True 1\nError: object 'nosuch' not found\n"],
  ["f <- function(a) forces(a); f()", "Error in f() : argument \"a\" is missing, with no default\nCalls: f -> forces\n"],
  ["f <- function(a = a) forces(a); f()", "Error in f() : \n  promise already under evaluation: recursive default argument reference or earlier problems?\nCalls: f -> forces\n"],
  ["f <- function(...) forces(..1, ...); f(3, 4)", "x False True 3\nNone True True 3\nNone False True 4\nx True True 3\nNone True True 3\nNone True True 4\n[1] 4\n"],
  ["forces(T, pi)", "x False True TRUE\nNone False True 3.14159265358979\nx True True TRUE\nNone True True 3.14159265358979\n[1] 3.141593\n"],
  ["delayedAssign('d', { cat('late\\n'); 8 }); forces(d)", "late\nx False True 8\nx True True 8\n[1] 8\n"],
  ["with(list(k = 7), forces(k)); k <- 2; with(list(z = 7), forces(k))", "x False True 7\nx True True 7\n[1] 7\nx False True 2\nx True True 2\n[1] 2\n"],
  ["p <- 0; f <- function(a) { tryCatch(a, error = function(e) cat('caught\\n')); forces(a) }; f({ p <- p + 1; if (p < 2) stop('no'); p })", "caught\nx False True 2\nx True True 2\n[1] 2\nWarning message:\nIn forces(a) : restarting interrupted promise evaluation\n"],
  ["options(expressions = 50); f <- function(n) if (n > 0) f(n - 1) else forces(1, n); f(3); f(40)", "x False True 1\nNone False True 0\nx True True 1\nNone True True 0\n[1] 0\nError: evaluation nested too deeply: infinite recursion / options(expressions=)?\n"],
];

test("an argument forced by a part has the value, effects, warnings, errors and visibility the evaluator gives it", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, FORCED.map(([src]) => src));
    for (const [i, [src, want]] of FORCED.entries()) assert.equal(got[i], want, src);
  });
});

test("what a part has reserved is given back after an error in a forced argument, and after Stop", { timeout: 240000 }, () => {
  beside((run) => {
    assert.equal(run(`from _rill import adapt, mem
def quiet(text):
    pass
def stop(text):
    raise KeyboardInterrupt
for src, write in (("forces(1, 2)", quiet), ("forces(1, nosuch)", quiet), ("forces(1, stop('no'))", quiet), ("forces(1, 2)", stop), ("forces({ cat('a'); 1 })", stop)):
    try:
        _rill.run(src, write, quiet)
        end = "ended"
    except KeyboardInterrupt:
        end = "stopped"
    print(end, mem._open[0], len(adapt._RUNNING))
`), "ended 0 0\nended 0 0\nended 0 0\nstopped 0 0\nstopped 0 0\n");
  });
});

test("Stop (SIGINT) ends a part that goes on forcing its argument, a constant, a name or a call", { timeout: 240000 }, async () => {
  await beside(async (_, dir) => {
    await Promise.all(["1", "k", "k + 1"].map((arg, i) => new Promise<void>((resolve, reject) => {
      const file = `stop${i}.py`;
      writeFileSync(join(dir, file), `import sys, _rill\nsys.stderr.write(_rill.__file__ + "\\n")\n_rill.run("k <- 1; idle(${arg}); cat('finished')")\n`);
      const p = spawn(process.execPath, [CLI, file], { cwd: dir });
      let out = "", err = "", sent = false;
      p.stdout.on("data", (d: Buffer) => (out += d));
      p.stderr.on("data", (d: Buffer) => {
        err += d;
        if (!sent && err.includes("started")) {
          sent = true;
          setTimeout(() => p.kill("SIGINT"), 300);
        }
      });
      // (only so that a hang fails instead of stalling the suite)
      const guard = setTimeout(() => p.kill("SIGKILL"), 100000);
      p.on("close", (_code, signal) => {
        clearTimeout(guard);
        try {
          assert.ok(err.startsWith(dir), err);
          assert.equal(signal, "SIGINT", `${arg}: ${err}`);
          assert.equal(out, "", arg);
          assert.doesNotMatch(err, /Traceback|File "/, arg);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    })));
  });
});

test("a part that has joined gives its helpers and the kind of its functions, and has nothing open after its errors", { timeout: 240000 }, () => {
  beside((run) => {
    assert.equal(run(`from _rill import adapt as A, mem
from _rill.values import RBuiltin
print([(A.type_of(RBuiltin(n)), A.length_of(RBuiltin(n))) for n in ("clamp", "mark<-", "written")])
print(A._Later("has_class", "form")(A.int_([1]), "factor"), A._Later("dbl", "form")([1.0]).data)
try:
    A._Later("dbl", "wide")([1.0])
except A.NotSupported as e:
    print(e)
quiet = lambda text: None
for src in ("breaks()", "tells(1)", "gen(money(1), function() stop('no'))", "mean(money(1), 1, 2)", "hook <- function() stop('no'); x <- money(1); x[1] <- 2",
            "options(expressions = 60); f <- function() { y <- 1; gen(y, f) <- 2 }; f()", "f <- function() lazily(forces(f())); f()"):
    _rill.reset()
    _rill.run_cell("suppressWarnings <- 1")
    s = _rill.session()
    s.write_out = s.write_err = quiet
    _rill.run_cell(src)
    print(_rill.cell_failed(), len(A._RUNNING), mem.open_bytes(), s.depth, len(s.stacks), s.frame)
`), "[('closure', 1), ('closure', 1), ('closure', 1)]\nFalse [1.0]\nthis call, which needs dbl of the part wide\n" + "True 0 0 0 0 None\n".repeat(7));
  });
});

// The order of evaluation (adapt.Function's order=): s() prints the word it is given when it is evaluated.  In turned() n
// comes before x, in partly() n and `...` are never evaluated for it, in later() it asks for n or k itself, in pick() and
// opens.cash() a value changes what follows, given() and opens.note() look at what is given, checked() and early() at how
// it is written, before anything is evaluated
const SAYS = "s <- function(w, v = w) { cat(w, \"\"); v }; ";
const ORDER: [string, string][] = [
  ["formal(k = s(\"k\"), s(\"d\"), n = s(\"n\"), x = s(\"x\"))", "x n d k [1] \"formal\" \"x=x\"    \"n=n\"    \"=d\"     \"k=k\"   \n"],
  ["turned(s(\"x\"), s(\"n\"), s(\"d\"), s(\"e\"), k = s(\"k\"))", "n x d e k [1] \"turned\" \"x=x\"    \"n=n\"    \"=d\"     \"=e\"     \"k=k\"   \n"],
  ["turned(k = s(\"k\"), s(\"x\"), a = s(\"a\"), s(\"n\"), b = s(\"b\"))", "n x a b k [1] \"turned\" \"x=x\"    \"n=n\"    \"a=a\"    \"b=b\"    \"k=k\"   \n"],
  ["partly(s(\"x\"), s(\"n\"), z = s(\"z\"), k = s(\"k\"))", "k x [1] \"partly\"             \"x=x\"                \"n=promise s(\\\"n\\\")\"\n[4] \"k=k\"                \"z=promise s(\\\"z\\\")\"\n"],
  ["partly(s(\"x\"), n = s(\"n\"))", "x [1] \"partly\"             \"x=x\"                \"n=promise s(\\\"n\\\")\"\n"],
  ["partly(n = s(\"n\"))", "[1] \"partly\"             \"n=promise s(\\\"n\\\")\"\n"],
  ["later(s(\"x\", TRUE), s(\"n\"), s(\"k\"))", "x n [1] \"x=TRUE\" \"v=n\"    \"True\"   \"False\" \n"],
  ["later(k = s(\"k\"), n = s(\"n\"), x = s(\"x\", FALSE))", "x k [1] \"x=FALSE\" \"v=k\"     \"False\"   \"True\"   \n"],
  ["pick(s(\"x\"), s(\"by\", TRUE), s(\"to\", 1), s(\"d\"))", "by to x [1] \"pick\"              \"x=x\"               \"by=TRUE\"          \n[4] \"to=1\"              \"=promise s(\\\"d\\\")\"\n"],
  ["pick(s(\"x\"), s(\"by\", TRUE), s(\"to\", 0), s(\"d\"))", "by to [1] \"pick\"               \"x=promise s(\\\"x\\\")\" \"by=TRUE\"           \n[4] \"to=0\"               \"=promise s(\\\"d\\\")\" \n"],
  ["pick(s(\"x\"), s(\"by\", NULL), s(\"to\", 1), s(\"d\"), s(\"e\"))", "by d e x [1] \"pick\"                    \"x=x\"                    \n[3] \"by=RNull\"                \"to=promise s(\\\"to\\\", 1)\"\n[5] \"=d\"                      \"=e\"                     \n"],
  ["pick(s(\"x\"), s(\"by\", FALSE), s(\"to\", 1), s(\"d\"))", "by x to [1] \"pick\"              \"x=x\"               \"by=FALSE\"         \n[4] \"to=1\"              \"=promise s(\\\"d\\\")\"\n"],
  ["f <- function() pick(s(\"x\"), s(\"by\"), s(\"to\", 1)); f()", "by Error in pick(s(\"x\"), s(\"by\"), s(\"to\", 1)) : 'by' is by\nCalls: f -> pick\n"],
  ["g <- pick; g(s(\"x\"), s(\"by\"))", "by Error in g(s(\"x\"), s(\"by\")) : 'by' is by\n"],
  ["tryCatch(pick(s(\"x\"), s(\"by\")), error = function(e) conditionMessage(e))", "by [1] \"'by' is by\"\n"],
  ["given(s(\"x\"), s(\"n\")); given(n = s(\"n\"), x = s(\"x\")); given(k = s(\"k\"), n = s(\"n\"), x = s(\"x\")); given(s(\"x\"))", "n x [1] \"given\" \"x=x\"   \"n=n\"  \nn x [1] \"given\" \"x=x\"   \"n=n\"  \nk n x [1] \"given\" \"x=x\"   \"n=n\"   \"k=k\"  \nx [1] \"given\" \"x=x\"  \n"],
  ["checked(s(\"x\"), s(\"n\"))", "Error in checked(s(\"x\"), s(\"n\")) : 'n' without its name\n"],
  ["checked(n = s(\"n\"), s(\"x\")); f <- function(...) checked(...); f(s(\"x\"), s(\"n\"))", "n x [1] \"checked\" \"x=x\"     \"n=n\"    \nError in checked(<object>, <object>) : 'n' without its name\nCalls: f\n"],
  ["checked(n = s(\"n\"))", "Error in checked(n = s(\"n\")) : argument \"x\" is missing, with no default\n"],
  ["early(s(\"x\"), s(\"n\"))", "Error in early(s(\"x\"), s(\"n\")) : 'n' without its name\n"],
  ["early(s(\"x\"), n = s(\"n\"))", "[1] \"early\"              \"x=promise s(\\\"x\\\")\" \"n=promise s(\\\"n\\\")\"\n"],
  ["turned(s(\"x\"), stop(\"no\"), s(\"d\"), k = s(\"k\"))", "Error in turned(s(\"x\"), stop(\"no\"), s(\"d\"), k = s(\"k\")) : no\n"],
  ["turned(s(\"x\"), s(\"n\"), stop(\"no\"), k = s(\"k\"))", "n x Error in turned(s(\"x\"), s(\"n\"), stop(\"no\"), k = s(\"k\")) : no\n"],
  ["f <- function(...) turned(...); f(s(\"x\"), s(\"n\"), k = s(\"k\"))", "n x k [1] \"turned\" \"x=x\"    \"n=n\"    \"k=k\"   \n"],
  ["f <- function(...) partly(...); f(s(\"x\"), s(\"n\"), s(\"d\"))", "d x [1] \"partly\"             \"x=x\"                \"n=promise s(\\\"n\\\")\"\n[4] \"k=d\"               \n"],
  ["opens(cash(1), s(\"a\"), s(\"b\", FALSE), s(\"d\"))", "b a [1] \"opens.cash\"        \"x=1\"               \"a=a\"              \n[4] \"b=FALSE\"           \"=promise s(\\\"d\\\")\"\n"],
  ["opens(cash(1), s(\"a\"), s(\"b\", TRUE), s(\"d\"))", "b [1] \"opens.cash\"         \"x=1\"                \"a=promise s(\\\"a\\\")\"\n[4] \"b=TRUE\"             \"=promise s(\\\"d\\\")\" \n"],
  ["opens(cash(1), b = stop(\"no\"), a = s(\"a\"))", "Error in opens.cash(cash(1), b = stop(\"no\"), a = s(\"a\")) : no\nCalls: opens -> opens.cash\n"],
  ["opens(a = s(\"a\"), x = note(1), n = s(\"n\")); opens(note(1), n = s(\"n\"))", "a n [1] \"opens.note\" \"x=1\"        \"n=n\"        \"a=a\"       \n[1] \"opens.note\"         \"x=1\"                \"n=promise s(\\\"n\\\")\"\n"],
  ["f <- function() opens(note(1), s(\"n\")); f()", "Error in opens.note(note(1), s(\"n\")) : 'n' without its name\nCalls: f -> opens -> opens.note\n"],
  ["opens(cash(1), a = s(\"a\"), b = s(\"b\", TRUE)); f <- function(...) opens(...); f(cash(1), s(\"a\"), s(\"b\", TRUE))", "b [1] \"opens.cash\"         \"x=1\"                \"a=promise s(\\\"a\\\")\"\n[4] \"b=TRUE\"            \nb [1] \"opens.cash\"         \"x=1\"                \"a=promise s(\\\"a\\\")\"\n[4] \"b=TRUE\"            \n"],
  ["asks(cash(1), 2)", "[1] \"gen.cash\" \"x=1\"      \"g=2\"     \n"],
  ["mean(left = s(\"left\"), cash(s(\"x\", 1)), tr = s(\"trim\"))", "left x trim [1] \"mean.cash\"                \"x=1\"                     \n[3] \"trim=trim\"                \"left=promise s(\\\"left\\\")\"\n"],
  ["x <- cash(1); mean(x, left = 1 + 1)", "[1] \"mean.cash\"          \"x=1\"                \"left=promise 1 + 1\"\n"],
  ["x <- cash(1); gen(x, s(\"g\")) <- s(\"v\"); x", "v g [1] \"gen<-.cash\"         \"x=1\"                \"g=promise s(\\\"g\\\")\"\n[4] \"value=v\"           \n"],
  ["`turn<-`(s(\"x\"), s(\"i\"), j = s(\"j\"), value = s(\"v\"))", "v j x [1] \"turn<-\"             \"x=x\"                \"i=promise s(\\\"i\\\")\"\n[4] \"j=j\"                \"value=v\"           \n"],
  ["x <- 1; turn(x, s(\"i\"), s(\"j\")) <- s(\"v\"); x", "v i j [1] \"turn<-\"             \"x=1\"                \"i=promise s(\\\"i\\\")\"\n[4] \"j=j\"                \"value=v\"           \n"],
  ["lazily(turned(s(\"x\"), s(\"n\"), k = s(\"k\")))", "n x k [1] \"x=turned x=x n=n k=k\" \"True\"                \n"],
  ["lazily(partly(s(\"x\"), s(\"n\")))", "x [1] \"x=partly x=x n=promise s(\\\"n\\\")\" \"True\"                           \n"],
  ["for (i in 1:3) turned(s(\"x\"), if (i == 2) break else s(\"n\"), k = s(\"k\")); i", "n x k [1] 2\n"],
  ["do.call(turned, list(1, 2, k = 3)); sapply(1:2, partly, n = 5)", "[1] \"turned\" \"x=1\"    \"n=2\"    \"k=3\"   \n     [,1]          [,2]         \n[1,] \"partly\"      \"partly\"     \n[2,] \"x=1\"         \"x=2\"        \n[3,] \"n=promise 5\" \"n=promise 5\"\n"],
  ["set.seed(1); turned(runif(1), runif(1)); set.seed(1); formal(n = runif(1), x = runif(1))", "[1] \"turned\"             \"x=0.37212389963679\" \"n=0.2655086631421\" \n[1] \"formal\"             \"x=0.2655086631421\"  \"n=0.37212389963679\"\n"],
  ["f <- function(a, b) turned(a, b); f(s(\"a\"), s(\"b\"))", "b a [1] \"turned\" \"x=a\"    \"n=b\"   \n"],
  ["turned(s(\"x\")); turned()", "x [1] \"turned\" \"x=x\"   \nError in turned() : argument \"x\" is missing, with no default\n"],
  ["turned(s(\"x\"), , s(\"d\"))", "x d [1] \"turned\" \"x=x\"    \"=d\"    \n"],
  ["formal(s(\"x\"), s(\"n\"), s(\"k\"), nn = )", "x n k Error in formal(s(\"x\"), s(\"n\"), s(\"k\"), nn = ) : \n  argument is missing, with no default\n"],
  ["x <- 1; turned(x, x <- 5)", "[1] \"turned\" \"x=5\"    \"n=5\"   \n"],
  ["partly(x = 1, n = { never <- 1 }); exists(\"never\")", "[1] \"partly\"                         \"x=1\"                           \n[3] \"n=promise {\\n    never <- 1\\n}\"\n[1] FALSE\n"],
  ["options(digits = 3); tryCatch(partly(1, stop(\"never\")), error = function(e) \"no\")", "[1] \"partly\"                    \"x=1\"                      \n[3] \"n=promise stop(\\\"never\\\")\"\n"],
  ["f <- function(n) if (n > 0) turned(f(n - 1), 1)[3] else 0; f(300)", "[1] \"n=1\"\n"],
  ["f <- function() turned(f(), 1); tryCatch(f(), error = function(e) \"caught\")", "[1] \"caught\"\n"],
  ["f <- function() { turned(s(\"x\"), return(7), s(\"d\")); 8 }; f()", "[1] 7\n"],
  ["pick <- function(...) \"mine\"; pick(1, 2)", "[1] \"mine\"\n"],
  ["turned(s(\"x\"), as.integer(\"a\"), k = s(\"k\"))", "x k [1] \"turned\" \"x=x\"    \"n=None\" \"k=k\"   \nWarning message:\nIn turned(s(\"x\"), as.integer(\"a\"), k = s(\"k\")) : NAs introduced by coercion\n"],
  ["opens(q = 2, x = money(1))", "[1] \"opens\" \"x=1\"   \"q=2\"  \n"],
  ["f <- function(...) opens(..., money(1)); f(q = 2)", "[1] \"opens\" \"x=1\"   \"q=2\"  \n"],
  ["f <- function(...) opens(k = 5, ...); f(x = coin(2))", "[1] \"opens\"             \"x=promise coin(2)\" \"k=promise 5\"      \n"],
  ["f <- function(...) opens(k = 5, ...); f(money(2))", "[1] \"opens\" \"x=2\"   \"k=5\"  \n"],
  ["f <- function(...) opens(...); f(q=1, money(2))", "[1] \"opens\" \"x=2\"   \"q=1\"  \n"],
  ["hands(a = 1, x = money(1))", "[1] \"opens\" \"x=1\"   \"a=1\"  \n"],
  ["asks(g = 5, x = cash(1))", "[1] \"gen.cash\" \"x=1\"      \"g=5\"     \n"],
];

test("a part's arguments are evaluated in the order it gives, or not at all; a value may change the order, and a check runs first", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, ORDER.map(([src]) => SAYS + src));
    for (const [i, [src, want]] of ORDER.entries()) assert.equal(got[i], want, src);
    // (what an error or Stop leaves behind: nothing)
    assert.equal(run(`from _rill import adapt, mem
quiet = lambda text: None
for src in ("pick(1, 'a')", "checked(1, 2)", "turned(1, stop('no'))", "opens(note(1), 2)", "opens(cash(1), b = stop('no'))"):
    _rill.reset()
    _rill.run_cell("suppressWarnings <- 1")
    s = _rill.session()
    s.write_out = s.write_err = quiet
    _rill.run_cell(src)
    print(_rill.cell_failed(), len(adapt._RUNNING), mem.open_bytes(), s.depth, len(s.stacks), s.frame)
`), "True 0 0 0 0 None\n".repeat(5));
  });
});

// The order of evaluation together with empty arguments, a method's names, jumps, errors and generators.  These print what R
// 4.5.3 prints for ordinary functions that evaluate their arguments in this order (None stands for its NA)
const BOTH: [string, string][] = [
  ["turned(x = , s(\"a\"), s(\"b\"))", "b a [1] \"turned\" \"x=a\"    \"n=b\"   \n"],
  ["turned(s(\"x\"), n = , s(\"d\"), k = s(\"k\"))", "d x k [1] \"turned\" \"x=x\"    \"n=d\"    \"k=k\"   \n"],
  ["turned(s(\"x\"), , s(\"d\"), k = s(\"k\"))", "x d k [1] \"turned\" \"x=x\"    \"=d\"     \"k=k\"   \n"],
  ["turned(n = , s(\"x\"), s(\"d\"))", "d x [1] \"turned\" \"x=x\"    \"n=d\"   \n"],
  ["turned(k = , s(\"x\"), s(\"n\"))", "n x [1] \"turned\" \"x=x\"    \"n=n\"   \n"],
  ["turned(s(\"x\"), s(\"n\"), k = )", "n x [1] \"turned\" \"x=x\"    \"n=n\"   \n"],
  ["turned(s(\"x\"), s(\"n\"), )", "n x Error in turned(s(\"x\"), s(\"n\"), ) : argument is missing, with no default\n"],
  ["turned(s(\"x\"), s(\"n\"), , k = s(\"k\"))", "n x Error in turned(s(\"x\"), s(\"n\"), , k = s(\"k\")) : \n  argument is missing, with no default\n"],
  ["turned(s(\"x\"), s(\"n\"), a = , k = s(\"k\"))", "n x Error in turned(s(\"x\"), s(\"n\"), a = , k = s(\"k\")) : \n  argument is missing, with no default\n"],
  ["turned(s(\"x\"), s(\"n\"), s(\"d\"), , k = s(\"k\"))", "n x d Error in turned(s(\"x\"), s(\"n\"), s(\"d\"), , k = s(\"k\")) : \n  argument is missing, with no default\n"],
  ["f <- function(...) turned(...); f(s(\"x\"), , s(\"d\"), k = s(\"k\"))", "x d k [1] \"turned\" \"x=x\"    \"=d\"     \"k=k\"   \n"],
  ["f <- function(...) turned(...); f(s(\"x\"), n = , s(\"d\"))", "d x [1] \"turned\" \"x=x\"    \"n=d\"   \n"],
  ["f <- function(...) turned(...); f(s(\"x\"), s(\"n\"), , k = s(\"k\"))", "n x Error in turned(...) : argument is missing, with no default\nCalls: f -> turned\n"],
  ["f <- function(...) turned(...); f(s(\"x\"), s(\"n\"), k = )", "n x [1] \"turned\" \"x=x\"    \"n=n\"   \n"],
  ["f <- function(...) turned(..., k = s(\"k\")); f(n = , s(\"x\"), s(\"d\"))", "d x k [1] \"turned\" \"x=x\"    \"n=d\"    \"k=k\"   \n"],
  ["steps(s(\"x\"), , s(\"d\"), k = s(\"k\"))", "x d k [1] \"steps\"     \"x=x\"       \"=d\"        \"k=k later\"\n"],
  ["steps(n = s(\"n\"), k = s(\"k\"), x = s(\"x\"), z = s(\"z\"))", "n x z k [1] \"steps\"     \"x=x\"       \"n=n\"       \"z=z\"       \"k=k later\"\n"],
  ["steps(s(\"x\"), k = , s(\"n\"), s(\"d\"))", "n x d [1] \"steps\" \"x=x\"   \"n=n\"   \"=d\"   \n"],
  ["steps(s(\"x\"), s(\"n\"), , k = s(\"k\"))", "n x Error in steps(s(\"x\"), s(\"n\"), , k = s(\"k\")) : \n  argument is missing, with no default\n"],
  ["f <- function(...) steps(...); f(s(\"x\"), n = , s(\"d\"), k = s(\"k\"))", "d x k [1] \"steps\"     \"x=x\"       \"n=d\"       \"k=k later\"\n"],
  ["steps(s(\"x\"), stop(\"no\"), k = s(\"k\"))", "Error in steps(s(\"x\"), stop(\"no\"), k = s(\"k\")) : no\n"],
  ["f <- function() steps(s(\"x\"), s(\"n\"), k = stop(\"no\")); f()", "n x Error in steps(s(\"x\"), s(\"n\"), k = stop(\"no\")) : no\nCalls: f -> steps\n"],
  ["sapply(1:2, steps, n = 5, k = 7)", "     [,1]        [,2]       \n[1,] \"steps\"     \"steps\"    \n[2,] \"x=1\"       \"x=2\"      \n[3,] \"n=5\"       \"n=5\"      \n[4,] \"k=7 later\" \"k=7 later\"\n"],
  ["trio(beta = s(\"b\"), x = cash(1), alpha = s(\"a\"))", "a b [1] \"trio.cash\" \"beta=b\"    \"x=1\"       \"alpha=a\"  \n"],
  ["trio(alpha = s(\"a\"), beta = s(\"b\"), cash(1))", "a b [1] \"trio.cash\" \"beta=b\"    \"x=1\"       \"alpha=a\"  \n"],
  ["trio(cash(1), s(\"a\"), s(\"b\"))", "b a [1] \"trio.cash\" \"beta=1\"    \"x=a\"       \"alpha=b\"  \n"],
  ["trio(al = s(\"a\"), cash(1), be = s(\"b\"), s(\"d\"))", "a b d [1] \"trio.cash\" \"beta=b\"    \"x=1\"       \"alpha=a\"   \"=d\"       \n"],
  ["trio(x = cash(1), , s(\"b\"))", "b [1] \"trio.cash\" \"x=1\"       \"alpha=b\"  \n"],
  ["trio(x = cash(1), alpha = , s(\"b\"))", "b [1] \"trio.cash\" \"beta=b\"    \"x=1\"      \n"],
  ["trio(x = cash(1), s(\"b\"), alpha = s(\"a\"))", "a b [1] \"trio.cash\" \"beta=b\"    \"x=1\"       \"alpha=a\"  \n"],
  ["f <- function(...) trio(...); f(beta = s(\"b\"), x = cash(1), alpha = s(\"a\"))", "a b [1] \"trio.cash\" \"beta=b\"    \"x=1\"       \"alpha=a\"  \n"],
  ["f <- function(...) trio(...); f(x = cash(1), beta = , s(\"b\"), s(\"a\"))", "a b [1] \"trio.cash\" \"beta=b\"    \"x=1\"       \"alpha=a\"  \n"],
  ["f <- function() trio(beta = sqrt(\"a\"), x = cash(1), alpha = s(\"a\")); f()", "a Error in sqrt(\"a\") : non-numeric argument to mathematical function\nCalls: f -> trio -> trio.cash\n"],
  ["pair(beta = 2, x = cash(1), alpha = 3)", "[1] \"pair.cash\" \"beta=2\"    \"x=1\"       \"alpha=3\"  \n"],
  ["pair(alpha = 3, beta = 2, x = cash(1), 4)", "[1] \"pair.cash\" \"beta=2\"    \"x=1\"       \"alpha=3\"   \"=4\"       \n"],
  ["pair(x = cash(1), , 3)", "[1] \"pair.cash\" \"x=1\"       \"alpha=3\"  \n"],
  ["x <- 1; turn(x, , s(\"j\")) <- s(\"v\"); x", "v j [1] \"turn<-\"  \"x=1\"     \"j=j\"     \"value=v\"\n"],
  ["x <- 1; turn(x, i = , j = s(\"j\")) <- s(\"v\"); x", "v j [1] \"turn<-\"  \"x=1\"     \"j=j\"     \"value=v\"\n"],
  ["x <- 1; turn(x, j = s(\"j\")) <- s(\"v\"); x", "v j [1] \"turn<-\"  \"x=1\"     \"j=j\"     \"value=v\"\n"],
  ["x <- 1; turn(x, j = stop(\"no\")) <- s(\"v\"); x", "v Error: no\n"],
  ["x <- cash(1); trio(x, beta = 2, alpha = 3) <- 4; x", "[1] \"trio<-.cash\" \"x=1\"         \"beta=2\"      \"alpha=3\"     \"value=4\"    \n"],
  ["x <- cash(1); trio(x, 2, 3) <- 4; x", "[1] \"trio<-.cash\" \"x=1\"         \"beta=2\"      \"alpha=3\"     \"value=4\"    \n"],
  ["x <- cash(1); trio(x, , 3) <- 4; x", "[1] \"trio<-.cash\" \"x=1\"         \"alpha=3\"     \"value=4\"    \n"],
  ["`turn<-`(s(\"x\"), , s(\"j\"), value = s(\"v\"))", "v j x [1] \"turn<-\"  \"x=x\"     \"j=j\"     \"value=v\"\n"],
  ["`turn<-`(value = s(\"v\"), s(\"x\"), j = s(\"j\"), i = )", "v j x [1] \"turn<-\"  \"x=x\"     \"j=j\"     \"value=v\"\n"],
  ["s(\"a\") %by% s(\"b\")", "b a [1] \"by\"  \"a=a\" \"b=b\"\n"],
  ["`%by%`(s(\"a\"), s(\"b\"))", "b a [1] \"by\"  \"a=a\" \"b=b\"\n"],
  ["`%by%`(b = s(\"b\"), a = s(\"a\"))", "b a [1] \"by\"  \"a=a\" \"b=b\"\n"],
  ["`%by%`(b = , s(\"a\"), s(\"b\"))", "b a [1] \"by\"  \"a=a\" \"b=b\"\n"],
  ["s(\"a\") %by% stop(\"no\")", "Error in s(\"a\") %by% stop(\"no\") : no\n"],
  ["f <- function() s(\"a\") %by% stop(\"no\"); f()", "Error in s(\"a\") %by% stop(\"no\") : no\nCalls: f -> %by%\n"],
  ["f <- function() s(\"a\") %by% sqrt(\"z\"); f()", "Error in sqrt(\"z\") : non-numeric argument to mathematical function\nCalls: f -> %by%\n"],
  ["f <- function() stop(\"no\") %by% s(\"b\"); f()", "b Error in stop(\"no\") %by% s(\"b\") : no\nCalls: f -> %by%\n"],
  ["cash(1) + 2", "[1] \"Ops.cash\" \"e1=1\"     \"e2=2\"    \n"],
  ["3 - cash(1)", "[1] \"Ops.cash\" \"e1=3\"     \"e2=1\"    \n"],
  ["for (i in 1:3) turned(s(\"x\"), if (i == 2) break else s(\"n\"), k = s(\"k\")); i", "n x k [1] 2\n"],
  ["for (i in 1:3) turned(if (i == 2) break else s(\"x\"), s(\"n\"), k = s(\"k\")); i", "n x k n [1] 2\n"],
  ["for (i in 1:3) turned(if (i == 2) next else s(\"x\"), s(\"n\"), k = s(\"k\")); i", "n x k n n x k [1] 3\n"],
  ["f <- function() { turned(return(7), s(\"n\")); 8 }; f()", "n [1] 7\n"],
  ["for (i in 1:2) steps(if (i == 1) next else s(\"x\"), s(\"n\")); i", "n n x [1] 2\n"],
  ["f <- function() { steps(return(7), s(\"n\")); 8 }; f()", "n [1] 7\n"],
  ["for (i in 1:2) steps(s(\"x\"), s(\"n\"), k = next); i", "n x n x [1] 2\n"],
  ["f <- function() { steps(s(\"x\"), k = return(7)); 8 }; f()", "x [1] 7\n"],
  ["for (i in 1:3) turned(s(\"x\"), , break); i", "x [1] 1\n"],
  ["for (i in 1:3) if (i > 1) s(\"a\") %by% break; i", "[1] 2\n"],
  ["g <- function(x) { on.exit(cat(\"g \")); x }; for (i in 1:2) turned(g(next), s(\"n\"), , k = s(\"k\")); i", "n g n g [1] 2\n"],
  ["g <- function(x) { on.exit(cat(\"g \")); x }; f <- function() { turned(g(return(\"out\")), s(\"n\")); 1 }; f()", "n g [1] \"out\"\n"],
  ["x <- cash(1); for (i in 1:3) trio(beta = s(\"b\"), x = x, alpha = if (i == 2) break else s(\"a\")); i", "a b [1] 2\n"],
  ["turned(stop(\"no\"), s(\"n\"), k = s(\"k\"))", "n Error in turned(stop(\"no\"), s(\"n\"), k = s(\"k\")) : no\n"],
  ["f <- function() turned(stop(\"no\"), s(\"n\"), k = s(\"k\")); f()", "n Error in turned(stop(\"no\"), s(\"n\"), k = s(\"k\")) : no\nCalls: f -> turned\n"],
  ["f <- function() turned(stop(\"no\"), , s(\"d\")); f()", "Error in turned(stop(\"no\"), , s(\"d\")) : no\nCalls: f -> turned\n"],
  ["f <- function(...) turned(...); f(stop(\"no\"), s(\"n\"))", "n Error in turned(...) : no\nCalls: f -> turned\n"],
  ["f <- function(...) turned(...); f(stop(\"no\"), , s(\"d\"))", "Error in turned(...) : no\nCalls: f -> turned\n"],
  ["f <- function() turned(sqrt(\"a\"), s(\"n\")); f()", "n Error in sqrt(\"a\") : non-numeric argument to mathematical function\nCalls: f -> turned\n"],
  ["f <- function() turned(nosuch, s(\"n\")); f()", "n Error in f() : object 'nosuch' not found\nCalls: f -> turned\n"],
  ["f <- function() turned(nosuch(1), s(\"n\")); f()", "n Error in nosuch(1) : could not find function \"nosuch\"\nCalls: f -> turned\n"],
  ["h <- function(x) stop(\"no\"); f <- function() turned(h(1), s(\"n\")); f()", "n Error in h(1) : no\nCalls: f -> turned -> h\n"],
  ["g <- turned; g(stop(\"no\"), s(\"n\"))", "n Error in g(stop(\"no\"), s(\"n\")) : no\n"],
  ["f <- function() { g <- turned; g(stop(\"no\"), s(\"n\")) }; f()", "n Error in g(stop(\"no\"), s(\"n\")) : no\nCalls: f -> g\n"],
  ["f <- function() turned(turned(stop(\"no\"), s(\"m\")), s(\"n\")); f()", "n m Error in turned(stop(\"no\"), s(\"m\")) : no\nCalls: f -> turned -> turned\n"],
  ["f <- function(a) turned(a, s(\"n\")); f(stop(\"no\"))", "n Error in turned(a, s(\"n\")) : no\nCalls: f -> turned\n"],
  ["do.call(turned, list(1, 2, k = 3))", "[1] \"turned\" \"x=1\"    \"n=2\"    \"k=3\"   \n"],
  ["f <- function() turned(s(\"x\"), s(\"n\"), a = , k = s(\"k\")); f()", "n x Error in turned(s(\"x\"), s(\"n\"), a = , k = s(\"k\")) : \n  argument is missing, with no default\nCalls: f -> turned\n"],
  ["tryCatch(turned(stop(\"no\"), s(\"n\")), error = function(e) conditionMessage(e))", "n [1] \"no\"\n"],
  ["f <- function() { tryCatch(turned(1, stop(\"a\")), error = function(e) cat(\"caught \")); turned(1, stop(\"b\")) }; f()", "caught Error in turned(1, stop(\"b\")) : b\nCalls: f -> turned\n"],
  ["f <- function() turned(s(\"x\"), as.integer(\"a\")); f()", "x [1] \"turned\" \"x=x\"    \"n=None\"\nWarning message:\nIn turned(s(\"x\"), as.integer(\"a\")) : NAs introduced by coercion\n"],
  ["turned(as.integer(\"a\"), s(\"n\"))", "n [1] \"turned\" \"x=None\" \"n=n\"   \nWarning message:\nIn turned(as.integer(\"a\"), s(\"n\")) : NAs introduced by coercion\n"],
  ["f <- function() turned(1, 2, zz = stop(\"no\")); f()", "Error in turned(1, 2, zz = stop(\"no\")) : no\nCalls: f -> turned\n"],
  ["set.seed(1); turned(runif(1), runif(1))", "[1] \"turned\"             \"x=0.37212389963679\" \"n=0.2655086631421\" \n"],
  ["set.seed(1); turned(runif(1), , runif(1), k = runif(1))", "[1] \"turned\"              \"x=0.2655086631421\"   \"=0.37212389963679\"  \n[4] \"k=0.572853363351896\"\n"],
];
// These don't, or R's header wasn't to be had: what is required is asked for before anything is evaluated; the index
// arguments of f(x, i) <- v are evaluated before the order is asked; `...` is named by its values; the names of a method's
// frames are Rill's
const BOTH_OWN: [string, string][] = [
  ["turned(, s(\"n\"))", "Error in turned(, s(\"n\")) : argument \"x\" is missing, with no default\n"],
  ["f <- function(...) turned(...); f(, s(\"n\"))", "Error in turned(, <object>) : argument \"x\" is missing, with no default\nCalls: f -> turned\n"],
  ["trio(beta = s(\"b\"), x = cash(1), s(\"a\"), )", "a b Error in trio(beta = s(\"b\"), x = cash(1), s(\"a\"), ) : \n  argument is missing, with no default\nCalls: trio -> trio.cash -> trio\n"],
  ["trio(beta = s(\"b\"), x = cash(1), alpha = stop(\"no\"))", "Error in trio.cash(beta = s(\"b\"), x = cash(1), alpha = stop(\"no\")) : no\nCalls: trio -> trio.cash\n"],
  ["f <- function() trio(beta = stop(\"no\"), x = cash(1), alpha = s(\"a\")); f()", "a Error in trio.cash(beta = stop(\"no\"), x = cash(1), alpha = s(\"a\")) : no\nCalls: f -> trio -> trio.cash\n"],
  ["x <- 1; turn(x, s(\"i\"), s(\"j\")) <- s(\"v\"); x", "v i j [1] \"turn<-\"             \"x=1\"                \"i=promise s(\\\"i\\\")\"\n[4] \"j=j\"                \"value=v\"           \n"],
  ["x <- 1; turn(x, s(\"i\"), ) <- s(\"v\"); x", "v i [1] \"turn<-\"             \"x=1\"                \"i=promise s(\\\"i\\\")\"\n[4] \"value=v\"           \n"],
  ["x <- 1; f <- function() { turn(x, j = stop(\"no\")) <- s(\"v\"); x }; f()", "v Error in f() : no\n"],
  ["-cash(1)", "[1] \"Ops.cash\" \"e1=1\"    \n"],
  ["sapply(1, turned, n = stop(\"no\"))", "Error in FUN(X[[i]], ...) : no\nCalls: sapply -> lapply -> FUN\n"],
  // (a function, and a method of `[`, that is given its empty arguments)
  ["marks(s(\"x\"), , s(\"d\"))", "d x [1] \"marks\"   \"x=x\"     \"n=empty\" \"=d\"     \n"],
  ["marks(, s(\"n\"), , z = )", "n [1] \"marks\"   \"x=empty\" \"n=n\"     \"=empty\"  \"z=empty\"\n"],
  ["marks(n = , s(\"x\"), s(\"n\"))", "n x [1] \"marks\" \"x=x\"   \"n=n\"  \n"],
  ["f <- function(...) marks(..., k = s(\"k\")); f(, s(\"n\"), )", "n k [1] \"marks\"   \"x=empty\" \"n=n\"     \"=empty\"  \"k=k\"    \n"],
  ["x <- cash(1); x[, s(\"j\")]", "j [1] \"[.cash\"  \"x=1\"     \"i=empty\" \"j=j\"    \n"],
  ["x <- cash(1); x[2, ]", "[1] \"[.cash\"      \"x=1\"         \"i=promise 2\" \"j=empty\"    \n"],
  ["x <- cash(1); x[, ]", "[1] \"[.cash\"  \"x=1\"     \"i=empty\" \"j=empty\"\n"],
  ["x <- cash(1); x[j = 2, 3]", "[1] \"[.cash\"      \"x=1\"         \"i=promise 3\" \"j=2\"        \n"],
  ["f <- function() pick(s(\"x\"), NULL, 2, , s(\"d\")); f()", "Error in pick(s(\"x\"), NULL, 2, , s(\"d\")) : \n  argument is missing, with no default\nCalls: f -> pick\n"],
];

test("an order of evaluation holds with empty arguments, for methods, replacements, operators and generators, and through jumps and errors", { timeout: 240000 }, () => {
  beside((run) => {
    const rows = [...BOTH, ...BOTH_OWN];
    const got = outputs(run, rows.map(([src]) => SAYS + src));
    for (const [i, [src, want]] of rows.entries()) assert.equal(got[i], want, src);
    // (an argument's frame takes no depth from a deep recursion)
    assert.deepEqual(outputs(run, ["f <- function(n) if (n > 0) { turned(1, f(n - 1)); n } else 0; f(1200)"]), ["[1] 1200\n"]);
    // (nothing is left behind)
    assert.equal(run(`from _rill import adapt, mem
quiet = lambda text: None
for src in ("turned(1, , stop('no'))", "f <- function() { turned(1, return(2)); 3 }; f(); stop('x')", "for (i in 1:2) steps(1, next, , k = 3); stop('x')", "1 %by% stop('no')"):
    _rill.reset()
    _rill.run_cell("suppressWarnings <- 1")
    s = _rill.session()
    s.write_out = s.write_err = quiet
    _rill.run_cell(src)
    print(_rill.cell_failed(), len(adapt._RUNNING), mem.open_bytes(), s.depth, len(s.stacks), s.frame)
`), "True 0 0 0 0 None\n".repeat(4));
  });
});

test("no method is looked for where there can be none: another function's, or of values without a class", { timeout: 240000 }, () => {
  beside((run) => {
    assert.equal(run(`from _rill import dispatch
from _rill.eval import Session
looked = [0]
def counted(name):
    plain = getattr(dispatch, name)
    def look(*args):
        looked[0] += 1
        return plain(*args)
    setattr(dispatch, name, look)
counted("apply_method")
counted("replacing")
quiet = lambda text: None
for src in ("x <- c(1, 2); for (i in 1:9) { x[2] <- i; y <- x[1] + length(x) }; mean(x)", "x <- table(1:3); y <- nchar('a') + 1; rev(x); names(x)[2] <- 'b'",
            "x <- money(1); y <- length(x)", "x <- money(1); x[1] <- 2", "library(dplyr); x <- 1; for (i in 1:9) x[2] <- i; x[1] + 1"):
    looked[0] = 0
    _rill.run(src, quiet, quiet)
    print(looked[0])
`), "0\n0\n1\n1\n0\n");
  });
});

// (by name and by value, in what calls it, and behind the program's own variables of its name)
const TAKEN: [string, string][] = [
  ["sapply(1:3, \"clamp\", lo = 2); lapply(1:2, clamp, hi = 1); vapply(1:3, \"clamp\", 1, hi = 2)", "[1] 2 2 3\n[[1]]\n[1] 1\n\n[[2]]\n[1] 1\n\n[1] 1 2 2\n"],
  ["Map(clamp, 1:2, 2); mapply(\"clamp\", 1:3, 2, 2:4); Reduce(\"clamp\", 3:1); Filter(function(v) clamp(v, 2) > 2, 1:4)", "[[1]]\n[1] 2\n\n[[2]]\n[1] 2\n\n[1] 2 2 3\n[1] 3\n[1] 3 4\n"],
  ["do.call(\"clamp\", list(5, hi = 3)); do.call(twice, list(sqrt, 16)); f <- function(g, ...) g(...); f(clamp, 5, hi = 2)", "[1] 3\n[1] 2\n[1] 2\n"],
  ["outer(1:2, 1:3, \"clamp\")", "     [,1] [,2] [,3]\n[1,]    1    1    1\n[2,]    2    2    2\n"],
  ["clamp <- 5; clamp(1, 3); sapply(1, \"clamp\", 3); f <- function(clamp) clamp(4); f(sqrt)", "[1] 3\n[1] 3\n[1] 2\n"],
  ["is.function(clamp); g <- list(clamp, sqrt)[[1]]; g(1, 3); (clamp)(1, 3); (function() clamp)()(1, 3)", "[1] TRUE\n[1] 3\n[1] 3\n[1] 3\n"],
];

test("whatever takes a function takes a part's, by name and by value", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, TAKEN.map(([src]) => src));
    for (const [i, [src, want]] of TAKEN.entries()) assert.equal(got[i], want, src);
  });
});

// (functions of a part that yield, given to the callers of Rill's own; the last isn't a function that yields)
const CALLED: [string, string][] = [
  ["outer(1:2, 3:4, \"prim\")", "     [,1] [,2]\n[1,]    3    4\n[2,]    3    4\n"],
  ["aggregate(1:2, list(1:2), loud)", "  Group.1 x\n1       1 1\n2       2 2\n"],
  ["sapply(1:3, \"loud\"); lapply(1:2, quiet); vapply(1:2, \"prim\", 1); Map(\"prim\", 1:2, 3:4)", "[1] 1 2 3\n[[1]]\n[1] 1\n\n[[2]]\n[1] 2\n\n[1] 1 2\n[[1]]\n[1] 3\n\n[[2]]\n[1] 4\n\n"],
  ["mapply(\"prim\", 1:2, 3:4); Reduce(\"prim\", 1:3); Filter(\"loud\", c(TRUE, FALSE)); do.call(\"prim\", list(1, 2)); apply(matrix(1:4, 2), 1, \"loud\")", "[1] 3 4\n[1] 3\n[1] TRUE\n[1] 2\n     [,1] [,2]\n[1,]    1    2\n[2,]    3    4\n"],
  ["outer(1:2, 1:2, \"nope1\")", "Error in get(as.character(FUN), mode = \"function\", envir = envir) : \n  object 'nope1' of mode 'function' was not found\nCalls: outer -> match.fun -> get\n"],
];

test("a part's function that asks for its arguments as it goes works wherever a function is called", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, CALLED.map(([src]) => src));
    for (const [i, [src, want]] of CALLED.entries()) assert.equal(got[i], want, src);
  });
});

// (finds() looks for a function from the environment it was given: at top level, in functions, closures and calls)
const FOUND: [string, string][] = [
  ["finds(\"sum\"); f <- function() finds(\"sum\"); f()", "[1] \"sum\"\n[1] \"sum\"\n"],
  ["f <- function(sum) finds(\"sum\"); f(1); g <- function() { h <- function() finds(\"clamp\"); h() }; g(); local(finds(\"max\"))", "[1] \"sum\"\n[1] \"clamp\"\n[1] \"max\"\n"],
  ["sapply(\"sum\", function(n) finds(n)); (function() lapply(\"sum\", finds))()", "  sum \n\"sum\" \n[[1]]\n[1] \"sum\"\n\n"],
  ["f <- function() { nosuch <- 1; finds(\"nosuch\") }; f()", "Error in match.fun(FUN) : could not find function \"nosuch\"\nCalls: f\n"],
];

test("match_function() works in the environment a part was given", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, FOUND.map(([src]) => src));
    for (const [i, [src, want]] of FOUND.entries()) assert.equal(got[i], want, src);
  });
});

test("R's start imports no part, nor does a call of another function; a part comes with the first use of a name of its", { timeout: 240000 }, () => {
  beside((run) => {
    const out = run(`import sys
def parts():
    return sorted(m for m in sys.modules if m.startswith("_rill.parts.") and not m.startswith("_rill.parts.names"))
def cell(src):
    _rill.run_cell(src)
    # (nor adapt.py, nor dispatch.py, though the part has methods: R's start would hold them)
    print(parts(), "_rill.adapt" in sys.modules, "_rill.dispatch" in sys.modules)
_rill.reset()
cell("x <- 1:3; names(x) <- c('a', 'b', 'c'); x; nchar('abc'); ls(); exists('clamp')")
cell("f <- function(v) clamp(v)")
cell("invisible(clamp(1))")
`);
    assert.equal(out.split("\n").filter((l) => l.startsWith("[]") || l.startsWith("['")).join("\n"),
      "[] False False\n[] False False\n['_rill.parts.form', '_rill.parts.form.form', '_rill.parts.form.joined'] True False");
  });
  // (the tree's own parts, by their names files, the same: only names at R's start, one line for each in a sorted list)
  const names = join(ROOT, "lib", "_rill", "parts", "names");
  const listed = [...readFileSync(join(names, "__init__.py"), "utf8").matchAll(/^from \. import (\w+)$/gm)].map((m) => m[1]);
  assert.deepEqual(listed, readdirSync(names).filter((n) => n.endsWith(".py") && n !== "__init__.py").map((n) => n.slice(0, -3)).sort());
  const r = spawnSync(process.execPath, [CLI, "-c", `import sys, _rill
_rill.run_cell("x <- c(b = 1); x")
print([m for m in sys.modules if m.startswith("_rill.parts.") and not m.startswith("_rill.parts.names")])`], { encoding: "utf8", timeout: 100000 });
  assert.equal(r.stdout, "b \n1 \n[]\n", r.stderr);
});

test("a part whose files can't be had says so in an R error, by the function's name", { timeout: 240000 }, () => {
  const refusal = "This function needs a connection: this part of R isn't kept for offline use.";
  beside((run) => {
    assert.deepEqual(outputs(run, ["clamp(1)", "x <- 1; mark(x) <- 2", "tryCatch(clamp(1), error = function(e) 'caught')", "f <- function() clamp(1); f()", "f <- function() lazily(clamp(1)); f()"]),
      ["Error: clamp() needs a connection: this part of R isn't kept for offline use.\n",
        "Error: mark<-() needs a connection: this part of R isn't kept for offline use.\n", "[1] \"caught\"\n",
        ...Array(2).fill("Error: clamp() needs a connection: this part of R isn't kept for offline use.\n")]);
  }, (dir) => writeFileSync(join(dir, "_rill", "parts", "form", "joined.py"), `raise ImportError(${JSON.stringify(refusal)})\n`));
  // (the sentence is web/lib-lazy.ts's)
  assert.ok(readFileSync(join(ROOT, "web", "lib-lazy.ts"), "utf8").includes(refusal));
});

test("two parts can't have the same name", { timeout: 240000 }, () => {
  beside((run) => {
    assert.match(run(`try:
    _rill.run_cell("1")
except ValueError as e:
    print(e)
`), /clamp is in two parts/);
  }, (dir) => {
    const names = join(dir, "_rill", "parts", "names");
    writeFileSync(join(names, "other.py"), "from .. import add\nadd(\"other\", None, \"clamp\")\n");
    appendFileSync(join(names, "__init__.py"), "from . import other\n");
  });
});

test("the helpers of adapt.py", { timeout: 240000 }, () => {
  const r = spawnSync(process.execPath, [CLI, join(ROOT, "test", "rill-parts", "test_adapt.py")], { encoding: "utf8", timeout: 200000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^\d+ of (\d+) pass, 0 fail\n$/);
});

test("the gate census reads a part's names file, and refuses one it can't read", () => {
  const read = (texts: string[]) => {
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import { partNames } from ${JSON.stringify(pathToFileURL(join(ROOT, "scripts", "rill-gates.mjs")).href)};
console.log(JSON.stringify(${JSON.stringify(texts)}.map(partNames)));`], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout) as [string, string][][];
  };
  const [form, split] = read([readFileSync(join(FORM, "names.py"), "utf8"), 'add("dist-t", load, "df dt "\n    "pf", values="e")']);
  assert.deepEqual(form.map((x) => x.join(":")), ["builtin:clamp", "builtin:written", "builtin:twice", "builtin:mark", "builtin:mark<-", "builtin:settings",
    "builtin:hidden", "builtin:cell", "builtin:forces", "builtin:shows", "builtin:idle", "method:print.marked", "method:mark<-.marked", "method:summary.marked", "value:golden"]);
  assert.deepEqual(split.map((x) => x.join(":")), ["builtin:df", "builtin:dt", "builtin:pf", "value:e"]);
  assert.deepEqual(read(['add("a", load, NAMES)', 'add("a", load, "b")\nadd("c", load, "d")', 'add("a", load, "b" + c)', "x = 1", 'add("a", load, f"b")']), [null, null, null, null, null]);
});
