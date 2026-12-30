// Sagebrush's own algorithms by subject (lib/_sagebrush_homes.py): every name leads to a function, `sagebrush` itself has them
// too, and a wrong guess, by an import or by importlib.util.find_spec, says where to look.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(__dirname, "../src/cli.js");
const run = (code: string) => execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", timeout: 300000 });

test("every name of every subject is there, with a docstring, and in `sagebrush` itself", () => {
  assert.equal(run(`
import _sagebrush_homes as H, sagebrush
from importlib import import_module
for s in H.FUNCTIONS:
    m = import_module("sagebrush." + s)
    assert dir(m) == sorted(m.__all__) and getattr(sagebrush, s) is m, s
    for n in m.__all__:
        f = getattr(m, n)
        assert callable(f) and (f.__doc__ or n in "Style NotResolved"), n
        assert n in m.__doc__, n
        assert isinstance(f, type) or (f.__module__, f.__name__) == (m.__name__, n), n
for n, s in H.flat().items():
    assert getattr(sagebrush, n) is getattr(import_module("sagebrush." + s), n), n
for p in [p for v in H.PACKAGES.values() for p in v.split()] + [p for _, p in H.WORDS]:
    s, _, n = p.partition(".")
    assert not n or n in H.names(s), p
assert {*H.FUNCTIONS, *H.flat()} <= {*dir(sagebrush)}
from sagebrush import knapsack, optimize
print(knapsack is optimize.knapsack, knapsack([12, 15], [5, 6], 7).value)
`), "True 15\n");
});

test("importing a subject loads no kernel and no file of the packs", () => {
  assert.equal(run(`
import sys
import sagebrush.optimize, sagebrush.text, sagebrush.approx
print([m for m in sys.modules if m.startswith("_packs") or m == "_algos"])
`), "[]\n");
});

test("a wrong guess names the right place", () => {
  assert.equal(run(`
def said(code):
    try:
        exec(code)
    except (ImportError, AttributeError) as e:
        print(type(e).__name__, e)
said("import pyswarms")
said("from nltk.stem import PorterStemmer")
said("import nosuchmodule")
said("import sagebrush.tsp")
said("from sagebrush import tsp")
said("from sagebrush import nothing_like_it")
said("import sagebrush.knapsack")
said("import sagebrush; sagebrush.KMedoids")
said("from sagebrush.cluster import soundex")
said("import scipy.knapsack")
`), `ModuleNotFoundError No module named 'pyswarms'. Sagebrush has sagebrush.optimize.particle_swarm
ModuleNotFoundError No module named 'nltk'. Sagebrush has sagebrush.text.stem and sagebrush.text.sentences
ModuleNotFoundError No module named 'nosuchmodule'
ModuleNotFoundError No module named 'sagebrush.tsp'. Sagebrush has sagebrush.optimize.traveling_salesman
ImportError cannot import name 'tsp' from 'sagebrush'. Sagebrush has sagebrush.optimize.traveling_salesman
ImportError cannot import name 'nothing_like_it' from 'sagebrush'
ModuleNotFoundError No module named 'sagebrush.knapsack'. Sagebrush has sagebrush.optimize.knapsack
AttributeError module 'sagebrush' has no attribute 'KMedoids'. Sagebrush has sagebrush.cluster.k_medoids
ImportError cannot import name 'soundex' from 'sagebrush.cluster'
ModuleNotFoundError No module named 'scipy.knapsack'. Sagebrush has sagebrush.optimize.knapsack
`);
});

test("importlib.util.find_spec: what is there, without running it, and a note for a wrong guess", () => {
  const dir = mkdtempSync(join(tmpdir(), "own-"));
  try {
    writeFileSync(join(dir, "loud.py"), "print('ran')\n");
    writeFileSync(join(dir, "prog.py"), `
import sys
from importlib.util import find_spec
print([find_spec(n).submodule_search_locations is not None for n in ("networkx", "sortedcontainers", "scipy.io", "tabulate", "scipy.optimize")], "networkx" in sys.modules)
print(find_spec(""), find_spec("json."))
s = find_spec("loud")
print(s.name, s.origin.endswith("loud.py"), s.submodule_search_locations, s.has_location, "loud" in sys.modules)
print([find_spec(n) is not None for n in ("math", "numpy", "scipy.optimize", "networkx", "sagebrush.optimize", "json", "sys", "nosuch", "ortools")])
print(find_spec("scipy.special").parent, find_spec("scipy").submodule_search_locations is not None, find_spec("scipy.nothing"), find_spec("ortools"))
try:
    find_spec("math.x")
except ModuleNotFoundError as e:
    print(e)
sys.modules["gone"] = None
print(find_spec("gone"), find_spec(".optimize", "scipy").name)
`);
    const r = spawnSync(process.execPath, [CLI, join(dir, "prog.py")], { encoding: "utf8", timeout: 120000 });
    assert.equal(r.stdout, `[True, True, True, False, False] False
None None
loud True None True False
[True, True, True, True, True, True, True, False, False]
scipy True None None
__path__ attribute not found on 'math' while trying to find 'math.x'
None scipy.optimize
`);
    assert.equal(r.stderr, "Note: no module named 'ortools'. Sagebrush has sagebrush.optimize.knapsack and sagebrush.optimize.traveling_salesman.\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("importlib.util.find_spec and import agree on a package Sagebrush carries and a file of its name in the program's folder", () => {
  const dir = mkdtempSync(join(tmpdir(), "own-"));
  try {
    writeFileSync(join(dir, "networkx.py"), "MINE = 1\n");
    const code = `
from importlib.util import find_spec
s = find_spec("networkx")
import networkx
print(s.submodule_search_locations is not None, hasattr(networkx, "__path__"), hasattr(networkx, "MINE"))
`;
    for (const [file, said] of [["prog.sage", "True True False\n"], ["prog.py", "False False True\n"]]) {
      writeFileSync(join(dir, file), code);
      assert.equal(execFileSync(process.execPath, [CLI, join(dir, file)], { encoding: "utf8", timeout: 120000 }), said, file);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sagebrush.linkage takes pandas columns with something missing", () => {
  const out = mkdtempSync(join(tmpdir(), "own-pandas-"));
  try {
    const set = execFileSync(process.execPath, [join(__dirname, "../../scripts/optional-packages.mjs"), "build", "--out", out, "pandas"], { encoding: "utf8" }).trim().split("\n").pop()!;
    const code = `
import pandas as pd
from importlib.util import find_spec
from sagebrush.linkage import count_pairs, Exact
day = pd.to_datetime(pd.Series(["2020-01-02", "2020-01-02", None]))
for x in (["a", "a", None], day, [1.5, 1.5, None], [7, 7, 8], [True, True, False], [None, None, None]):
    d = pd.DataFrame({"x": x})
    print(d["x"].dtype, count_pairs(d, block=Exact("x")), count_pairs(d, d, block=Exact("x")))
print(find_spec("pandas").submodule_search_locations is not None)
`;
    assert.equal(execFileSync(process.execPath, [CLI, "--pkgset", join(out, "pkgset", set + ".json"), "-c", code], { encoding: "utf8", timeout: 300000 }), `str 1 4
datetime64[us] 1 4
float64 1 4
int64 1 5
bool 1 5
object 0 0
True
`);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
