// library(units) in Sagebrush's R (lib/_rill/parts/units, on lib/_units; design/units.md): what the package's documents print,
// programs worked out by hand, the common cases of units under UDUNITS-2's names, the labels of a plot, and that nothing of it
// is read before library(units).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(__dirname, "..", ".."), CLI = join(__dirname, "..", "src", "cli.js"), DIR = join(ROOT, "test", "units");

function engine(...args: string[]): string {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: "utf8", timeout: 200000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

/** What each program prints, its output and then its errors and warnings, each in a session of its own. */
function outputs(programs: string[]): string[] {
  const text = engine("-c", `import json, _rill
print(json.dumps([r["stdout"] + r["stderr"] for r in _rill.run_cases(json.loads(${JSON.stringify(JSON.stringify(programs.map((src, i) => [i, src])))}))]))`);
  return JSON.parse(text) as string[];
}

/** The numbers of a text to about 6 digits, and the text around them. */
function rounded(text: string): [string, number[]] {
  const numbers: number[] = [];
  return [text.replace(/\d+\.\d+/g, (n) => (numbers.push(Number(n)), "#")), numbers];
}

function run(file: string): number {
  const text = readFileSync(join(DIR, file), "utf8").replace(/^(#.*\n)+(===\n)?/, "");
  const cases = text.split("\n===\n").filter((c) => c.trim()).map((c) => {
    const i = c.indexOf("\n---\n");
    const src = c.slice(0, i + 1);
    return { near: src.startsWith("~\n"), src: src.replace(/^~\n/, ""), want: c.slice(i + 5) + "\n" };
  });
  for (const [i, got] of outputs(cases.map((c) => c.src)).entries()) {
    const { near, src, want } = cases[i];
    if (!near) assert.equal(got, want, src);
    else {
      const [a, xs] = rounded(got), [b, ys] = rounded(want);
      assert.equal(a, b, src);
      xs.forEach((x, k) => assert.ok(Math.abs(x - ys[k]) <= 2e-6 * Math.abs(ys[k]), `${x} is not ${ys[k]}: ${src}`));
    }
  }
  return cases.length;
}

test("what the vignettes of the package print", () => {
  assert.equal(run("r-documents.txt"), 8);
});

test("programs: a pipe, a dose, an energy bill, temperatures, the manual's examples, what is refused", () => {
  assert.equal(run("r-programs.txt"), 121);
});

test("units to a power however large: the two vectors that repeat a symbol are made only on demand, within the memory there is", () => {
  const [out] = outputs(["library(units)\nx <- set_units(3, m^1e15)\nx * x\nstr(units(x))\n"]);
  assert.match(out, /^9 \[m\^2000000000000000\]\nError: cannot allocate vector of size /);
});

test("the common cases of units, under UDUNITS-2's names and its symbols", () => {
  assert.equal(engine(join(DIR, "r_cases.py")), "ok: 866 names, 980 conversions; left out: 210 cases without a name in UDUNITS-2, 1 with a root, 3 of temperatures\n");
});

test("chains of operations over temperatures and differences in K, °C, °F and °R: the exact answer or a refusal, never a temperature moved by a zero that isn't its own", () => {
  assert.equal(engine(join(DIR, "r_temperatures.py")), "ok: 3000 chains: 463 temperatures and 525 other values right, 1396 refused that have no answer, 616 refused that have one\n");
});

test("?set_units prints Sagebrush's own help while the package is attached: a text for each function, whose examples run", () => {
  assert.equal(engine(join(DIR, "r_help.py")), "ok: 22 topics, 39 lines of examples\n");
  const [own, none] = outputs(["library(units)\n?deparse_unit\n", "?deparse_unit\n"]);
  assert.match(own, /^deparse_unit \{units\}\n\ndeparse_unit\(x\)\n[^]*\n> deparse_unit\(set_units\(1, kg\/m\^2\/s\)\)\n$/);
  assert.match(none, /^Note: `\?`\(deparse_unit\): R's help pages, .* not implemented in Sagebrush/);
});

test("a plot has the units in its labels; valid_udunits() has a row for each unit; nothing is read before library(units)", () => {
  const out = engine("-c", `import sys, _rill
def loaded(): return sorted(m for m in sys.modules if m.startswith(("_units", "_rill.parts.units")))
_rill.run_cases([[0, "x <- data.frame(a = 1:3); print(x); library(stats)"]])
print(loaded())
r = _rill.run_cases([[0, 'library(units); d <- valid_udunits(quiet = TRUE); cat(nrow(d), names(d), d$def[d$name_singular == "hour"]); cat(nrow(valid_udunits_prefixes(TRUE)))']])[0]
print(r["stdout"] + r["stderr"])
print("_units" in loaded())`);
  const figures = mkdtempSync(join(tmpdir(), "rill-units-"));
  try {
    const shown = engine("--figures", figures, "--rill", "-c", "library(units); weight <- set_units(1:3, kg); plot(1/weight, set_units(4:6, m/s^2), ylab = 'g'); units_options(group = c('(', ')')); plot(weight)");
    assert.match(shown, /x \(1\/weight \[1\/kg\]\).*y \(g\)[^]*y \(weight \(kg\)\)/);
  } finally {
    rmSync(figures, { recursive: true });
  }
  assert.equal(out, `[]
269 symbol symbol_aliases name_singular name_singular_aliases name_plural name_plural_aliases def definition comment dimensionless source_xml 3600 s20
True
`);
});
