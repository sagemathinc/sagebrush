import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// MATLAB's matrix factorizations (lib/_matlab_linalg.py) and its polynomial, interpolation and counting functions
// (lib/_matlab_poly.py), in their lazy chunk, matlab-numeric (web/lib-chunks.mts): MATLAB's start imports neither, the
// first call of a built-in imports its file, and that call gives what the second does.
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

for (const [module, count] of [["_matlab_linalg", 9], ["_matlab_poly", 14]] as const) {
  test(`${module}: not in MATLAB's start, and the stubs are exactly the built-ins it registers`, () => {
    assert.equal(py([
      "import sys, _matlab as m",
      `print('${module}' in sys.modules)`,
      `fam = set(m._LAZY_FAMILIES['${module}'])`,
      `live = {k for k, v in m._B.items() if getattr(v.f, '_lazy_module', None) == '${module}'}`,
      "before = {k: v.f for k, v in m._B.items()}",
      `import ${module}`,
      "real = {k for k, v in m._B.items() if before.get(k) is not v.f}",
      "print(sorted(fam ^ live), sorted(fam ^ real), len(real))",
    ].join("\n")), `False\n[] [] ${count}`);
  });
}

// (the first call imports the file: single results, outputs, sparse arguments, handles and errors as in the second)
const CALLS = [
  "[V, D] = eig(single([2 0; 0 3])); disp(class(V)), disp(diag(D)')",
  "[L, U, P] = lu(single([1 2; 3 4])); disp(class(U)), disp(class(P)), disp(P)",
  "disp(det(sparse([1 2; 3 4]))), disp(full(chol(sparse([4 0; 0 9]))))",
  "f = @svd; disp(func2str(f)), disp(f([3 0; 0 4])')",
  "[p, S] = polyfit(1:4, [1 4 9 16], 2); disp(round(p, 6)), disp(S.df)",
  "disp(interp1([1 2 3], [4 5 6], 2.5)), disp(accumarray([1; 2; 1], [10; 20; 30])')",
  "disp(cellfun(@mode, {[1 1 2], [3 4 4]})), try, conv(1), catch e, disp(e.message), end",
  "disp(exist('nchoosek')), disp(nchoosek(5, 2)), disp(factor(12))",
];
test("matlab-numeric: a built-in's first call is its later calls'", () => {
  for (const c of CALLS) {
    const [a, b] = matlab(`${c}\ndisp('----')\n${c}`).split("----\n");
    assert.ok(a.trim(), c);
    assert.equal(a, b, c);
  }
});

test("matlab-numeric: the function search still finds them, with their documentation", () => {
  for (const name of ["eig", "nchoosek", "interp1"]) {
    const s = spawnSync(process.execPath, [CLI, "--search", name, "--mode", "matlab", "--json"], { encoding: "utf8", timeout: 120000 });
    assert.equal(s.status, 0, s.stderr);
    assert.ok((JSON.parse(s.stdout) as { name: string }[]).some((h) => h.name === name), name);
  }
});
