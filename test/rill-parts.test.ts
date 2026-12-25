import test from "node:test";
import assert from "node:assert/strict";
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
  ["clamp(1, , 3); settings(a = 1, 2, b = 3); settings(1, )", "[1] 1\n[1] \"a\" \"\"  \"b\"\nError: Sagebrush's R doesn't support an empty argument yet\n"],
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
  ["x <- money(1); k <- function(...) mean(x, 1, ...); k(c(1, 2), 2 + 3, 1:3, list(1, \"a\"), sum)", "Error in mean.money(x, 1, ...) : \n  unused arguments (c(1, 2), 5, 1:3, list(1, \"a\"), sum)\nCalls: k -> mean\n"],
  ["x <- money(1); k <- function(...) mean(x, 1, ...); k(c(TRUE, NA), c(\"a\", \"b\"), c(1L, 3L), 1:3 > 5)", "Error in mean.money(x, 1, ...) : \n  unused arguments (c(TRUE, NA), c(\"a\", \"b\"), c(1L, 3L), c(FALSE, FALSE, FALSE))\nCalls: k -> mean\n"],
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
  ["x <- money(1); y <- x; x[1] <- 5; plain(x); plain(do.call(\"[<-\", list(y, 2, 7))); summary(coin(1), k = 2)", "[1] \"set\"     \"i=1\"     \"value=5\"\n[1] \"set\"     \"i=2\"     \"value=7\"\n[1] \"summary\"                 \"object=promise <vector>\"\n[3] \"k=promise 2\"            \n"],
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
  ["runs(function(...) list(...), a = 1 + 1, 3); runs(function(x) x, \"note\", 3)", "$a\n[1] 2\n\nError: Sagebrush's R doesn't support this call, which needs Run(note = ) yet\n"],
  // a generator is closed after an error, and what it gives is printed or not as it says
  ["options(digits = 3); gen(money(1), function() stop(\"no\"))", "closed\nError in (function ()  : no\nCalls: gen -> gen.money -> <Anonymous>\n"],
  ["quiet(1 + 1); (quiet(1 + 1)); loud(invisible(3)); loud(v <- 4); f <- function() quiet(1 + 1); f(); shows(quiet(1 + 1), 1 + 1)", "[1] 2\n[1] 3\n[1] 4\n[1] FALSE  TRUE  TRUE  TRUE\n"],
];

test("a part's generators as methods and replacement functions, and every kind of signature, argument and result", { timeout: 240000 }, () => {
  beside((run) => {
    const got = outputs(run, WIDE.map(([src]) => src));
    for (const [i, [src, want]] of WIDE.entries()) assert.equal(got[i], want, src);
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
    assert.deepEqual(outputs(run, ["clamp(1)", "x <- 1; mark(x) <- 2", "tryCatch(clamp(1), error = function(e) 'caught')", "f <- function() clamp(1); f()"]),
      ["Error: clamp() needs a connection: this part of R isn't kept for offline use.\n",
        "Error: mark<-() needs a connection: this part of R isn't kept for offline use.\n", "[1] \"caught\"\n",
        "Error: clamp() needs a connection: this part of R isn't kept for offline use.\n"]);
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
