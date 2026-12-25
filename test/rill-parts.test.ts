import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Rill's parts (lib/_rill/parts/): the form a joined part has, with a small one, test/rill-parts/form/, registered in a
// temporary copy of lib/_rill, never in the tree; the helpers of lib/_rill/adapt.py; and that R's start, and a call
// that needs no part, import none.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const FORM = join(ROOT, "test", "rill-parts", "form");

/** Runs a Python program beside a copy of lib/_rill that has the part "form" (or the files `change` makes of it). */
function beside<T>(use: (run: (program: string) => string, dir: string) => T, change?: (dir: string) => void): T {
  const dir = mkdtempSync(join(tmpdir(), "rill-parts-"));
  try {
    cpSync(join(ROOT, "lib", "_rill"), join(dir, "_rill"), { recursive: true, filter: (p) => !p.endsWith("__pycache__") });
    const parts = join(dir, "_rill", "parts");
    cpSync(join(FORM, "names.py"), join(parts, "names", "form.py"));
    cpSync(join(FORM, "part_form"), join(parts, "form"), { recursive: true });
    appendFileSync(join(parts, "names", "__init__.py"), "\nfrom . import form\n");
    change?.(dir);
    return use((program) => {
      writeFileSync(join(dir, "program.py"), `import _rill\nassert _rill.__file__.startswith(${JSON.stringify(dir)}), _rill.__file__\n${program}`);
      const r = spawnSync(process.execPath, [CLI, "program.py"], { cwd: dir, encoding: "utf8", timeout: 120000 });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      return r.stdout;
    }, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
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

test("type_of() a part's function is closure", { timeout: 240000 }, () => {
  beside((run) => {
    assert.equal(run(`from _rill import adapt as A
from _rill.values import RBuiltin
print([(A.type_of(RBuiltin(n)), A.length_of(RBuiltin(n))) for n in ("clamp", "mark<-", "written")])
`), "[('closure', 1), ('closure', 1), ('closure', 1)]\n");
  });
});

test("args(), formals() and match.fun() take a part's function as they take any other", { timeout: 240000 }, () => {
  beside((run) => {
    for (const f of ["args(%)", "formals(%)", "match.fun(\"%\")", "%"]) {
      const [ours, theirs] = outputs(run, [f.replace("%", "sd"), f.replace("%", "clamp")]);
      assert.match(ours, /^Error/, f);
      assert.equal(theirs, ours.replace(/\bsd\b/g, "clamp"), f);
    }
  });
});

test("R's start imports no part, nor does a call of another function; a part comes with the first use of a name of its", { timeout: 240000 }, () => {
  beside((run) => {
    const out = run(`import sys
def parts():
    return sorted(m for m in sys.modules if m.startswith("_rill.parts.") and not m.startswith("_rill.parts.names"))
def cell(src):
    _rill.run_cell(src)
    print(parts(), "_rill.adapt" in sys.modules)
_rill.reset()
cell("x <- 1:3; names(x) <- c('a', 'b', 'c'); x; nchar('abc'); ls(); exists('clamp')")
cell("f <- function(v) clamp(v)")
cell("invisible(clamp(1))")
`);
    assert.equal(out.split("\n").filter((l) => l.startsWith("[]") || l.startsWith("['")).join("\n"),
      "[] False\n[] False\n['_rill.parts.form', '_rill.parts.form.form', '_rill.parts.form.joined'] True");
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
    assert.deepEqual(outputs(run, ["clamp(1)", "x <- 1; mark(x) <- 2", "tryCatch(clamp(1), error = function(e) 'caught')"]),
      ["Error: clamp() needs a connection: this part of R isn't kept for offline use.\n",
        "Error: mark<-() needs a connection: this part of R isn't kept for offline use.\n", "[1] \"caught\"\n"]);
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
    "builtin:hidden", "builtin:cell", "method:print.marked", "method:mark<-.marked", "method:summary.marked", "value:golden"]);
  assert.deepEqual(split.map((x) => x.join(":")), ["builtin:df", "builtin:dt", "builtin:pf", "value:e"]);
  assert.deepEqual(read(['add("a", load, NAMES)', 'add("a", load, "b")\nadd("c", load, "d")', 'add("a", load, "b" + c)', "x = 1", 'add("a", load, f"b")']), [null, null, null, null, null]);
});
