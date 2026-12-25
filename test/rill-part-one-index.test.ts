import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// m[1:3], m[m > 2], a[1, 2, 3], a[, , 1] and table(x)[1]: the part one-index (lib/_rill/parts/one_index/, written from
// public documentation; rill-tests/basis/one-index/ has the basis of each step).  Its author's tests on Rill's values;
// what programs print, as R 4.5.3 did; that reads Rill's own `[` answers don't load the part; that assignments and what
// was refused before stay as they were; and the measured memory.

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
    ["as.Date(1:3)[list(1)]", no("this kind of index")],
    ["as.Date(1:3)[array(1, 1)]", no("[() of an array")],
    // (a method of the program's own isn't called yet, and its value is never replaced by another)
    ["\"[.table\" <- function(x, i) 'mine'; table(1:2)[1]", no("a method of the program's own for `[`")],
    ["f <- function() { `[.AsIs` <- function(x, i) 'mine'; I(1:3)[1] }; f()", no("a method of the program's own for `[`")],
  ]);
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
    // (a value read with x[] and x never change each other)
    ["m <- matrix(1:4, 2); y <- m[]; y[1] <- 9L; z <- y[]; z[2] <- 8L; m[1:2]; y[1:2]; z[1:2]", "[1] 1 2\n[1] 9 2\n[1] 9 8\n"],
    ["x <- I(1:3); y <- x[]; y[2] <- 9L; x", "[1] 1 2 3\n"],
  ]);
});

test("§8.5: the measured peak of each form stays within what it reserves", { timeout: 120000 }, () => {
  const r = spawnSync("python3", [join(DIR, "peaks.py")], { encoding: "utf8", timeout: 110000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\n\d+ reads, none above its reservation, 0 bytes still open\n$/);
});
