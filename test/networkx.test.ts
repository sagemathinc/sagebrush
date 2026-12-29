import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// networkx 3.6.1, the curated package packages/pypi-networkx (its wheel less the test suite and the graph atlas data,
// with overlay.patch's two Sagebrush changes), and importlib.metadata.entry_points() over the curated packages' wheels.
// test/networkx_cases.py; its .out is CPython 3.14.10's with networkx 3.6.1 and NumPy 2.5.1.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/networkx_cases.py");
const OUT = join(ROOT, "test/networkx_cases.out");

test("networkx 3.6.1 on Sagebrush, as on CPython 3.14.10", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// (the recording's provenance, where python3 is 3.14.10 with networkx 3.6.1: CI's has no networkx, so it skips)
test("networkx_cases.out is what CPython 3.14.10 with networkx 3.6.1 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys, networkx; print('%d.%d.%d' % sys.version_info[:3], networkx.__version__)"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("python3 has no networkx");
  }
  if (v !== "3.14.10 3.6.1") return t.skip(`python3 is ${v}, not the recording's 3.14.10 with networkx 3.6.1`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// (entry points: what the curated wheels declare, as CPython's EntryPoint and EntryPoints; tabulate's console script)
test("importlib.metadata.entry_points() reads the curated packages' wheels", () => {
  const src = String.raw`
from importlib.metadata import entry_points, EntryPoint, EntryPoints
eps = entry_points(group="console_scripts")
print(type(eps).__name__, eps)
e = eps["tabulate"]
print(e.name, e.value, e.group, e.module, e.attr, e.extras, e.dist, e.load().__name__)
print(sorted(entry_points().groups), entry_points(group="nope"), entry_points(name="nx_loopback").names)
print(EntryPoint("n", "a.b:c [x, y]", "g").extras, EntryPoint("n", "v", "g") == EntryPoint("n", "v", "g"))
try:
    eps["nope"]
except KeyError as e:
    print("KeyError", e)
`;
  const got = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(got, [
    "EntryPoints EntryPoints((EntryPoint(name='pint-convert', value='pint.pint_convert:main', group='console_scripts'), EntryPoint(name='tabulate', value='tabulate:_main', group='console_scripts')))",
    "tabulate tabulate:_main console_scripts tabulate _main [] None _main",
    "['console_scripts', 'networkx.backends'] EntryPoints(()) {'nx_loopback'}",
    "['x', 'y'] True",
    "KeyError 'nope'",
  ]);
});
