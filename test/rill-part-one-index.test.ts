import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// m[1:3], m[m > 2], a[1, 2, 3], a[, , 1] and table(x)[1]: the part one-index (lib/_rill/parts/one_index/, written from
// public documentation; rill-tests/basis/one-index/ has the basis of each step).  Its author's tests on Rill's values;
// what programs print, as R 4.5.3 did; that reads Rill's own `[` answers don't load the part; that assignments and what
// was refused before stay as they were; what a missing argument is; and the measured memory.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const DIR = join(ROOT, "test", "rill-parts", "one-index");

function engine(args: string[], cwd = ROOT): string {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", timeout: 200000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

/** What each program prints, its output and then its errors and warnings. */
function outputs(programs: string[]): string[] {
  const text = engine(["-c", `import json, _rill
print(json.dumps([r["stdout"] + r["stderr"] for r in _rill.run_cases(json.loads(${JSON.stringify(JSON.stringify(programs.map((src, i) => [i, src])))}))]))`]);
  return JSON.parse(text) as string[];
}

function same(cases: [string, string][]): void {
  const got = outputs(cases.map(([src]) => src));
  for (const [i, [src, want]] of cases.entries()) assert.equal(got[i], want, src);
}

test("the author's tests, on Rill's own values", { timeout: 240000 }, async () => {
  const file = join(DIR, "test_one_index.py");
  // (the odd calls in eight parts side by side; test_one_index.py alone runs everything)
  const runs = [["checks"], ["million"], ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => ["odd", `${k}`, "8"])];
  let odd = 0;
  const waiting = [...runs];
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let run = waiting.shift(); run; run = waiting.shift()) {
      const p = spawn(process.execPath, [CLI, file, ...run]);
      let out = "";
      p.stdout.on("data", (d: Buffer) => (out += d));
      p.stderr.on("data", (d: Buffer) => (out += d));
      const status = await new Promise((resolve) => p.on("close", resolve));
      assert.equal(status, 0, out);
      const m = /checks 344 failed 0 ; odd calls without an exception (\d+)\n$/.exec(out);
      assert.ok(m, out);
      if (run[0] === "odd") odd += Number(m[1]) - 1;
    }
  }));
  assert.equal(odd, 163611);
  assert.equal(engine([join(DIR, "array_part_contract.py")]), "array_part(): tried 14 different 0\n");
});

test("programs print what R 4.5.3 printed: every form, empty and named subscripts, drop =, the order of evaluation", { timeout: 120000 }, () => {
  same(JSON.parse(readFileSync(join(DIR, "programs.json"), "utf8")) as [string, string][]);
});

test("the reads Rill's own `[` answers don't load the part, and the others do", { timeout: 60000 }, () => {
  const loaded = engine(["-c", `import sys, _rill
def part(): return any(m.startswith("_rill.parts.one_index") for m in sys.modules)
_rill.run('x <- c(a = 1, b = 2, c = 3); x[2]; x[-1]; x["a"]; x[x > 1]; x[]; m <- matrix(1:6, 2); m[1, 2]; m[]; mtcars[1, 2]; mtcars[1:2, "mpg"]; factor("a")[1]; list(1)[1]; as.Date(1)[1]; m[1:3] <- 0; x[2:3][1] <- 9')
print(part())
_rill.run('matrix(1:6, 2)[1:3]')
print(part())`]);
  assert.match(loaded, /\nFalse\n\[1\] 1 2 3\nTrue\n$/);
});

test("refused in words: what belongs to other parts, a class with its own way of reading, a program's own method", { timeout: 60000 }, () => {
  const no = (what: string) => `Error: Sagebrush's R doesn't support ${what} yet\n`;
  same([
    ["table(c(1, 2), c(1, 2))[1, 2]", no("`[` for a table with two or more extents")],
    ["table(c(1, 2), c(1, 2))[1]", no("`[` for a table with two or more extents")],
    ["matrix(1:6, 2)[cbind(1:2, 2:3)]", no("a matrix of places as a subscript")],
    ["table(c(1, 1, 2))[x = 1]", no("a subscript with the name x for a table")],
    ["quote(f(a))[1]", no("`[` for a value of type language")],
    ["list(1, 2)[array(1, 1)]", no("[() of an array")],
    ["factor(c('a', 'b'))[table(1)]", no("[() of a table")],
    ["factor(c('a', 'b'))[1i]", no("a complex index")],
    // (a method of the program's own isn't called yet, and its value is never replaced by another)
    ["\"[.table\" <- function(x, i) 'mine'; table(1:2)[1]", no("a method of the program's own for `[`")],
    ["f <- function() { `[.AsIs` <- function(x, i) 'mine'; I(1:3)[1] }; f()", no("a method of the program's own for `[`")],
    ["\"[.table\" <- function(x, ...) 'mine'; summary(c(1, 2, 3))[1]", no("a method of the program's own for `[`")],
    // (a column number may have a name, and no other attribute)
    ["mtcars[1:2, I(2)]", no("selecting columns with this index")],
    ["print(summary(c('a', 'b'))[], quote = TRUE)", no("print(quote =) of this kind of value")],
    ["print(summary(c(1, 2))['no'], na.print = '-')", no("print(na.print =) of this kind of value")],
    ["s <- summary(c(1, 2, 7)); prop.table(s[1:2], 1)", no("prop.table(margin =) other than NULL or the table's dims")],
    ["summary(c(1, 2))[0]", no("printing a table with attributes other than dim and dimnames")],
    ["s <- summary(c(1, 1, 1)); mtcars[1:2, s[1]]", no("selecting columns with this index")],
    // (sample() of one number with a class: what isn't plain)
    ["sample(I(3), prob = c(1, 2, 3))", no("sample() and sample.int() with prob =")],
    ["sample(10, summary(c(2, 3)))", no("sample() and sample.int() with this kind of size")],
    ["sample.int(10, I(2:4))", no("sample() and sample.int() with this kind of size")],
    ["sample(5, as.Date(2))", no("sample() and sample.int() with this kind of size")],
    ["sample.int(as.Date(4))", no("sample.int() of this kind of n")],
    // (a name is read as its text by some functions, BASIS.md row 60, and by no others)
    ["v <- cbind(a = 'package:base', b = 'x')[1, 1]; get('pi', pos = v)", no("get() through base's environment")],
    ["names(quote(x))", no("names() of this kind of value")],
    // (a name isn't a number: an error in words since the operators were rewritten)
    ["quote(f(1))[[1]] + 1", "Error in quote(f(1))[[1]] + 1 : non-numeric argument to binary operator\n"],
    ["!quote(x)", "Error in !quote(x) : invalid argument type\n"],
    // (the head of a call written with a string is that string, where R has a name)
    ["q <- quote('f'(1)); typeof(q[[1]]); q", '[1] "character"\nf(1)\n'],
    // (the header is Rill's; R's error has none)
    ["round(factor(1), cbind(d = 2)[1, 1])", "Error in Math.factor(1L, c(d = 2)) : ‘round’ not meaningful for factors\n"],
    ["'[<-'(factor(1))", no("[<- of a classed value called by name without value =")],
    ["'$<-'(data.frame(a = 1), 2, 1)", no("$<- with this kind of name")],
    // (an operator's own method for a class gets them in R)
    ["\"&\"(factor(1))", no("`&` with 1 argument for a value with a class")],
    ["\"+\"(as.Date(1), 1, 2)", no("`+` with 3 arguments for a value with a class")],
    ["\"+\"(1, as.Date(1), 2)", no("`+` with 3 arguments for a value with a class")],
    ["round(factor(1), I(2))", no("round() of a factor with these digits")],
    ["\"$<-\"(data.frame(a = 1), character(0), 1)", no("$<- with this kind of name")],
    ["\"[[<-\"(1:3, 2)", no("[[<- with these arguments")],
    ["for (i in 1:2) do.call('sum', list(quote('break'())), envir = globalenv())", no("break or next in do.call()'s arguments with an envir")],
    ["x <- factor(c('a', 'b')); '['(x, 1) <- 'z'",
      'Warning message:\nIn `[<-.factor`(`*tmp*`, 1, value = "z") :\n  invalid factor level, NA generated\n'],
    // (dates and time differences take these subscripts since their part is rewritten)
    ["as.Date(1:3)[list(1)]", "Error in as.Date(1:3)[list(1)] : invalid subscript type 'list'\n"],
    ["as.Date(1:3)[array(1, 1)]", '[1] "1970-01-02"\n'],
    ["(as.Date(5) - as.Date(1))[table(1)]", "Time difference of 4 days\n"],
    // (their headers show an operator as Rill writes it, R's "(1)", *"a" and %*%4)
    ["\"(\"(1, 2)", "Error in `(`(1, 2) : 2 arguments passed to '(' which requires 1\n"],
    ["\"*\"(\"a\")", 'Error in `*`("a") : invalid argument to unary operator\n'],
    ["\"%*%\"(4)", "Error in `%*%`(4) : 1 argument passed to '%*%' which requires at least 2\n"],
    // (R: x@a; its error of terms() has no header; it has no method of `@` for a number)
    ["quote(x@\"a\")", 'x@"a"\n'],
    ["terms(y ~ a + \"~\"(b))", "Error in terms.formula(y ~ a + ~b) : invalid model formula\nCalls: terms -> terms.formula\n"],
    ["library(\"stats\"(1))", "Error in library(stats(1)) : 'package' must be of length 1\n"],
    ["x <- 1; x |> _@a", 'Error in x@a : \n  could not find function "@" (R has it: not implemented in Sagebrush yet)\n'],
    // (R has no line of calls here)
    ["f <- function(a) function(b) function(c) stop('no'); f(1)(2)(3)", "Error in (f(1)(2))(3) : no\nCalls: <Anonymous>\n"],
  ]);
});

test("dplyr's verbs and the pipe read a call with a string for its head as the same call with a name", { timeout: 60000 }, () => {
  const d = 'library(dplyr); zz <- "x"; d <- data.frame(x = c(3, 1, 2), y = 4:6, g = c("a", "b", "a")); ';
  const pairs: [string, string][] = [
    ['select(d, "c"(g, x))', "select(d, c(g, x))"],
    ['select(d, "-"(x))', "select(d, -x)"],
    ['select(d, g, y, "-"(y))', "select(d, g, y, -y)"],
    ['select(d, "!"(x))', "select(d, !x)"],
    ['select(d, "("(x))', "select(d, (x))"],
    ['select(d, "starts_with"("g"))', 'select(d, starts_with("g"))'],
    ['arrange(d, "desc"(x))', "arrange(d, desc(x))"],
    ['arrange(d, "desc"(g), x)', "arrange(d, desc(g), x)"],
    ['mutate(d, z = "$"(.data, x))', "mutate(d, z = .data$x)"],
    ['mutate(d, z = "[["(.data, zz))', "mutate(d, z = .data[[zz]])"],
    ['mutate(d, zz = "y", w = "[["(.data, zz))', 'mutate(d, zz = "y", w = .data[[zz]])'],
    ['mutate(d, m = paste(all.vars("quote"(.data[[zz]])), collapse = " "))', 'mutate(d, m = paste(all.vars(quote(.data[[zz]])), collapse = " "))'],
    ['filter(d, ">"("$"(.data, x), 1))', "filter(d, .data$x > 1)"],
    ['mutate(d, "+"(x, 1))', "mutate(d, x + 1)"],
    ['c(1, 2) %>% "("(sum)', "c(1, 2) %>% (sum)"],
    ['c(1, 2) %>% "sum"(1)', "c(1, 2) %>% sum(1)"],
    ['c(1, 2) %>% paste(length(.), class("quote"(.)))', "c(1, 2) %>% paste(length(.), class(quote(.)))"],
  ];
  const got = outputs(pairs.flatMap(([text, name]) => [d + text, d + name]));
  for (const [i, [text]] of pairs.entries()) {
    assert.equal(got[2 * i], got[2 * i + 1], text);
    // (each has an answer, but for a call in brackets after the pipe)
    if (text.includes('"("(sum)')) assert.match(got[2 * i], /doesn't support this right-hand side of %>% yet/);
    else assert.doesNotMatch(got[2 * i], /Error/, text);
  }
  assert.match(got[0], /^ {2}g x\n1 a 3\n2 b 1\n3 a 2\n/);
});

test("a function's own missing argument is an empty subscript of `[`, and an error anywhere else", { timeout: 60000 }, () => {
  // (as in R 4.5.3, whose header names the call that has the argument; what is empty is in programs.json)
  const missing = (name: string, call: string, calls = "") =>
    `Error in ${call} : argument "${name}" is missing, with no default\n${calls}`;
  same([
    ["f <- function(x, i) x[i]; f(factor(1))", missing("i", "f(factor(1))")],
    ["f <- function(x, i) x[i]; f(table(1))", missing("i", "f(table(1))")],
    ["f <- function(x, i) x[i]; f(I(1))", missing("i", "f(I(1))")],
    ["f <- function(x, i) x[i]; f(as.Date(1))", missing("i", "f(as.Date(1))")],
    ["f <- function(d, drop) d[1, drop = drop]; f(factor(1))", missing("drop", "f(factor(1))")],
    ["f <- function(d, drop) d[1, 1, drop = drop]; f(mtcars)", missing("drop", "f(mtcars)")],
    ["f <- function(m, i) { g <- function() m[i]; g() }; f(1:3)", missing("i", "g()", "Calls: f -> g\n")],
    ["f <- function(m, i) g(m, i); g <- function(m, ...) m[...]; f(1:3)", missing("i", "f(1:3)", "Calls: f -> g\n")],
    ["f <- function(x, i) sapply(list(x), \"[\", i); f(1:3)", missing("i", "f(1:3)", "Calls: f -> sapply -> lapply\n")],
    ["f <- function(x, i) paste(x, i); f(1)", missing("i", "f(1)")],
    ["f <- function(x, i) mean(i); f(1)", missing("i", "f(1)", "Calls: f -> mean\n")],
    ["f <- function(x, i) seq(x, i); f(1)", missing("i", "f(1)")],
    // (R says "missing subscript" for `[[`, and assigns to all of x; Rill did and does stop here)
    ["f <- function(x, i) x[[i]]; f(1:3)", missing("i", "f(1:3)")],
    ["f <- function(x, i) { x[i] <- 0L; x }; f(1:3)", missing("i", "f(1:3)")],
    // (the third is a data frame's drop =)
    ["f <- function(d, i, j, k) d[i, j, k]; f(mtcars, 1, 1)", missing("k", "f(mtcars, 1, 1)")],
    // (a second drop for a table: R's message, without a header of its own there)
    ["t <- table(c(1, 1, 2)); t[1, drop = TRUE, drop = FALSE]",
      'Error in t[1, drop = TRUE, drop = FALSE] : \n  formal argument "drop" matched by multiple actual arguments\n'],
  ]);
});

test("calls that lead to a read: a name as it is written, sample() of a table, NULL, a labelled cell as an argument", { timeout: 60000 }, () => {
  // (what R 4.5.3 printed; the errors by their message)
  const stops = (src: string) => `tryCatch({ ${src} }, error = function(e) cat(conditionMessage(e), "\\n"))`;
  same([
    ['x <- data.frame(a = 1, b = 2); b <- "a"; x <- "$<-"(x, b, NULL); names(x)', '[1] "a"\n'],
    ['x <- data.frame(a = 1, b = 2); b <- "a"; `$<-`(x, b, 5)', "  a b\n1 1 5\n"],
    ['x <- data.frame(a = 1); `$<-`(x, "b", 5)', "  a b\n1 1 5\n"],
    ['v <- NA_character_; "$<-"(data.frame(a = 1), v, 2)', "  a v\n1 1 2\n"],
    // (do.call() gives the name as a value)
    ['x <- data.frame(a = 1, b = 2); do.call("$<-", list(x, "b", 7))', "  a b\n1 1 7\n"],
    ["e <- list2env(list(a = 1)); y <- '$<-'(e, e, 4); e$e; e$a", "[1] 4\n[1] 1\n"],
    ['x <- data.frame(a = 1); `$<-`(x, paste("b"), 5)', "Error: Sagebrush's R doesn't support $<- with this kind of name yet\n"],
    ["t <- table(1:2); class(sample(t, 1)); dim(sample(t)); names(sample(t, 1)) %in% c('1', '2')", '[1] "integer"\n[1] 2\n[1] TRUE\n'],
    ["t <- table('a') * 0L; sample(t)", "a \n0 \n"],
    ["x <- array(1:4, 4, list(letters[1:4])); dim(sample(x)); names(sample(x, 1)) %in% letters", "[1] 4\n[1] TRUE\n"],
    ["dim(sample(matrix(1:4, 2)))", "NULL\n"],
    [stops("v <- cbind(a = TRUE)[1, 1]; with(v, 1)"), "invalid 'envir' argument of type 'logical' \n"],
    [stops("v <- c(a = 'q'); with(v, 1)"), "invalid 'envir' argument of type 'character' \n"],
    [stops("v <- cbind(a = 1)[1, 1]; d <- data.frame(y = numeric(0)); d$y <- v"), "replacement has 1 row, data has 0 \n"],
    [stops("d <- data.frame(y = numeric(0)); d$y <- c(a = 1, b = 2)"), "replacement has 2 rows, data has 0 \n"],
    [stops('lm(y ~ "*"(x, z))'), "object 'y' not found \n"],
    [stops("x <- 1:5; z <- c(2, 1, 4, 3, 6); lm(y ~ x * z)"), "object 'y' not found \n"],
    ["NULL[table(1), 2]; NULL[array(1, 1), 2]; NULL[table(1)]", "NULL\nNULL\nNULL\n"],
    [stops("s <- summary(1:3)[1:2]; s[1, drop = TRUE, drop = FALSE]"), 'formal argument "drop" matched by multiple actual arguments \n'],
    [stops("s <- summary(1:3)[1:2]; s[1, 2]"), "incorrect number of dimensions \n"],
    ["m <- matrix(1L); m[c(1e300, 1)]; m[-1e300]", "[1] NA  1\n[1] 1\n"],
    [stops("m <- matrix(1L); m[c(2^31, -1)]"), "only 0's may be mixed with negative subscripts \n"],
    ["m <- matrix(1:4, 2); m[1e300, 1]", "[1] NA\nWarning message:\nNAs introduced by coercion to integer range \n"],
    ['1:3 |> "+"(2)', "Error in +2 : \n  function '+' not supported in RHS call of a pipe (<input>:1:8)\n"],
    ["library(dplyr, warn.conflicts = FALSE); v <- cbind(a = 3)[1, 1]; desc(v)", " a \n-3 \n"],
  ]);
});

test("a subscript of large doubles stays within what is reserved for it", { timeout: 60000 }, () => {
  // (as whole numbers they would take many times that: 1e300 has 300 digits)
  const text = engine(["-c", `from _rill.parts.one_index import one_index as part
extent = part.Extent(1, None, True, False, None, None)
print(max(v.bit_length() for v in part.whole([1e300, -1e300, 1.0, None], extent) if v is not None))
print(part.by_number(part.RVector("double", [1e300, 1.0, None]), extent), part.by_number(part.RVector("double", [-1e300]), extent))`]);
  assert.equal(text, "54\n[None, 0, None] [0]\n");
});

test("no call with too few or too many arguments, of any function of base, ends in a Python exception", { timeout: 120000 }, () => {
  // (each program by itself: run_cases() lets a Python exception through)
  const text = engine(["-c", `import _rill
from _rill import base
bad = []
for name in list(base.BUILTINS) + ["(", "&&", "||", "<-", "<<-", "=", "~", "{", "if", "for", "while", "switch", "quote", "return"]:
    for args in ("", "4", "4, 2", "4, 2, 1", "NULL", "list(1)", "quote(a)", "sum", "summary(c(1, 2, 7))[1:2]", "as.Date(1)"):
        if (name, args) == ("while", "4, 2"): continue  # (which never ends)
        call = "'%s'(%s)" % (name, args)
        try: _rill.run_cases([[0, call]])
        except Exception as e: bad.append((call, type(e).__name__))
print(len(base.BUILTINS) > 280, bad)`]);
  assert.equal(text, "True []\n");
});

test("the prompt leaves at a call of q() or quit(), the name written as a string too", { timeout: 30000 }, () => {
  assert.equal(engine(["-c", `import _rill
print([_rill.quit_status(s) for s in ("q()", "'q'()", "'quit'('no', 7)", "'q'(status = 3)", "'f'()")])`]), "[0, 0, 7, 3, None]\n");
});

test("assignments are as they were, those that read before they write too", { timeout: 60000 }, () => {
  const no = (what: string) => `Error: Sagebrush's R doesn't support ${what} yet\n`;
  same([
    ["m <- matrix(1:6, 2); m[1:3] <- 0L; m[m > 4] <- 9L; m", "     [,1] [,2] [,3]\n[1,]    0    0    9\n[2,]    0    4    9\n"],
    ["x <- c(a = 1, b = 2, c = 3); names(x)[2] <- 'q'; x[2:3][1] <- 9; x", "a q c \n1 9 3 \n"],
    ["m <- matrix(1:6, 2); m[1:3][2] <- 0L", no("`[` of a vector with attributes other than names")],
    ["m <- matrix(1:6, 2); m[1, ][2] <- 0L", no("indexing a matrix by row and column")],
    ["a <- array(1:24, c(2, 3, 4)); a[1, 2, 3] <- 0L", no("<-() of an array")],
    ["t <- table(c(1, 1, 2)); t[1][1] <- 5L", no("<-() of a table")],
    ["t <- table(c(1, 1, 2)); g <- function() { t[1][1] <<- 5L }; g()", no("<<-() of a table")],
    ["m <- matrix(1:4, 2); g <- function() { m[1:2][1] <<- 9L; m }; g()", no("`[` of a vector with attributes other than names")],
    // (R: attempt to set an attribute on NULL)
    ["x <- NULL; names(x[1, 2]) <- 'a'", "Error in names(x[1, 2]) <- \"a\" : incorrect number of dimensions\n"],
    ["x <- y ~ x; x[1, ]", "Error in x[1, ] : incorrect number of dimensions\n"],
    // (a value read with x[] and x never change each other)
    ["m <- matrix(1:4, 2); y <- m[]; y[1] <- 9L; z <- y[]; z[2] <- 8L; m[1:2]; y[1:2]; z[1:2]", "[1] 1 2\n[1] 9 2\n[1] 9 8\n"],
    ["x <- I(1:3); y <- x[]; y[2] <- 9L; x", "[1] 1 2 3\n"],
  ]);
});

test("§8.5: the lists of an extent's places are reserved, also where another extent is 0", { timeout: 60000 }, () => {
  // (the limit is set after the values are made; each read ends in R's allocation error with Rill's sentence)
  const [text, open] = JSON.parse(engine(["-c", `import json, sys, _rill
from _rill import mem
out = []
def cell(src):
    sys.stderr = type("E", (), {"write": lambda self, t: out.append(t), "flush": lambda self: None})()
    try: _rill.run_cell(src)
    finally: sys.stderr = sys.__stderr__
    return mem.open_bytes()
cell("m <- matrix(logical(2000000)); a <- array(FALSE, c(1000, 2000, 1)); x <- logical(2000000); w <- character(2000000)")
mem._allowance = lambda: (32 << 20, None)
open_ = [cell("y <- " + r) for r in ("m[, integer(0)]", "m[-1, integer(0)]", "m[TRUE, 0]", "a[, , 0]", "a[TRUE, TRUE, 0]", "m[-1]", "I(x)[w]")]
mem._allowance = lambda: (1 << 30, None)
open_.append(cell("y <- m[, integer(0)]"))
print(json.dumps(["".join(out), open_]))`]));
  const errors = text.match(/^Error: cannot allocate vector of size [\d.]+ Mb\nNot enough memory for this computation\.\n/gm);
  assert.equal(errors?.length, 7, text);
  assert.deepEqual(open, [0, 0, 0, 0, 0, 0, 0, 0]);
  // (what the first list that doesn't fit needs: each is refused before it is made, not when a later one is)
  assert.deepEqual([...text.matchAll(/ needs about (\d+ MB)/g)].map((m) => m[1]), ["165 MB", "82 MB", "82 MB", "83 MB", "83 MB", "82 MB", "82 MB"]);
});

test("§8.5: a part of several extents that fits is answered: what array_part() reserves isn't reserved twice", { timeout: 60000 }, () => {
  // (each limit, in thousands of bytes, lies a little over what the read holds; one of a tenth less refuses it)
  const text = engine(["-c", `import _rill, sys
from _rill import mem
_rill.run_cell("m <- matrix(logical(200000)); a <- array(FALSE, c(1000, 200, 1)); k <- 1:200000 + 0L")
def fits(read, limit):
    out = []
    mem._allowance = lambda: (limit * 1000 - mem.open_bytes(), None)
    sys.stderr = type("E", (), {"write": lambda self, t: out.append(t), "flush": lambda self: None})()
    try: _rill.run_cell("y <- " + read)
    finally: sys.stderr = sys.__stderr__
    return not out and mem.open_bytes() == 0
for read, limit in (("m[, integer(0)]", 17000), ("m[-1, integer(0)]", 42000), ("m[k, 1]", 45000), ("a[, , 0]", 8700), ("a[TRUE, TRUE, 0]", 8700), ("a[-1, , ]", 19900)):
    print(read, fits(read, limit), fits(read, limit * 9 // 10))`]);
  assert.equal(text, "m[, integer(0)] True False\nm[-1, integer(0)] True False\nm[k, 1] True False\na[, , 0] True False\na[TRUE, TRUE, 0] True False\na[-1, , ] True False\n");
});

test("§8.5: the measured peak of each form stays within what it reserves", { timeout: 120000 }, () => {
  const r = spawnSync("python3", [join(DIR, "peaks.py")], { encoding: "utf8", timeout: 110000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\n\d+ reads, none above its reservation, 0 bytes still open\n$/);
  // (the engine measures no memory: that a read of one value makes no copy of x is checked on the host)
  const checks = spawnSync("python3", [join(DIR, "test_one_index.py"), "checks"], { encoding: "utf8", timeout: 110000 });
  assert.match(checks.stdout, /checks 349 failed 0 ;/, checks.stdout + checks.stderr);
});
