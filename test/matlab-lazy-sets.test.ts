import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// MATLAB's set functions (lib/_matlab_sets.py), random numbers (lib/_matlab_random.py) and str2num, in lazy chunks
// (web/lib-chunks.mts): MATLAB's start imports none, the first call of a built-in imports its file, and that call
// gives what the second does.
const CLI = __dirname + "/../src/cli.js";

const py = (code: string) => {
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.trim();
};
const matlab = (code: string) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab", "-c", code], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.replace(/ +/g, " ");
};

for (const [module, count] of [["_matlab_sets", 5], ["_matlab_random", 4], ["_matlab_str2num", 1]] as const) {
  test(`${module}: not in MATLAB's start, and the stubs are exactly the built-ins it registers`, () => {
    assert.equal(py([
      "import sys, _matlab as m",
      `print('${module}' in sys.modules)`,
      "sp = sys.modules.get('_matlab_sparse')",
      // (the function that takes full arguments: behind the sparse matrices' own, where they have one)
      `stub = lambda k: any(getattr(g, '_lazy_module', None) == '${module}' for g in (m._B[k].f, sp and sp._FULL.get(k)))`,
      `fam = set(m._LAZY_FAMILIES['${module}'])`,
      "live = {k for k in m._B if stub(k)}",
      `import ${module}`,
      "print(sorted(fam ^ live), [k for k in m._B if stub(k)], len(fam))",
    ].join("\n")), `False\n[] [] ${count}`);
  });
}

const CALLS = [
  "[c, i, j] = unique([3 1 3]); disp(c), disp(i'), disp(j')",
  "disp(setxor([1 2 3], [2 3 4])), disp(union([1 2], [2 5]))",
  "f = @ismember; disp(func2str(f)), [t, l] = f({'a', 'b'}, {'b'}); disp(t), disp(l)",
  "u = unique(sparse([3 0 1 3])); disp(issparse(u)), disp(full(u)), disp(ismember(3, sparse([1 3])))",
  "rng(5); a = rand(2); b = randn(1, 3); p = randperm(4); disp(size(a)), rng(5); disp(isequal(a, rand(2))), disp(sort(p))",
  "rng(5); s = rng; disp(s.Type), disp(class(rand(2, 'single'))), try, rand(2, 'like', sparse(1)); catch e, disp(e.message), end",
  "disp(str2num('[1 2 3]*2')), [x, ok] = str2num('1 +'); disp(ok), try, unique(1, 'zz'), catch e, disp(e.message), end",
];
test("the first call of a set, random number or text function is its later calls'", () => {
  for (const c of CALLS) {
    const [a, b] = matlab(`${c}\ndisp('----')\n${c}`).split("----\n");
    assert.ok(a.trim(), c);
    assert.equal(a, b, c);
  }
});

test("the function search still finds them, with their documentation", () => {
  for (const name of ["unique", "randperm"]) {
    const s = spawnSync(process.execPath, [CLI, "--search", name, "--mode", "matlab", "--json"], { encoding: "utf8", timeout: 120000 });
    assert.equal(s.status, 0, s.stderr);
    assert.ok((JSON.parse(s.stdout) as { name: string }[]).some((h) => h.name === name), name);
  }
});
