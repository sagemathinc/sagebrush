import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// MATLAB's function functions (optimization and quadrature) in their own lazy chunk, matlab-funfun
// (web/lib-chunks.mts; design/matlab.md, one lazy group per MATLAB family): MATLAB's start doesn't import
// lib/_matlab_funfun.py, and a built-in's first call, through _matlab's stub, imports it and is the direct call:
// results, nargout, error messages, exist and which (test/matlab_lazy_funfun_cases.py, a fresh process each).
const CLI = __dirname + "/../src/cli.js";
const CASES = __dirname + "/../../test/matlab_lazy_funfun_cases.py";

const CODES: Record<string, string> = {
  "results and nargout": "[x, fv, flag] = fzero(@(x) x^2 - 2, [1 2]); fprintf('%.12f %d\\n', x, flag); [x, fv] = fminbnd(@(x) (x - 1)^2, 0, 3); fprintf('%.6f\\n', x); fprintf('%.12f\\n', integral(@(x) x.^2, 0, 1)); fprintf('%.10f\\n', quadgk(@(x) exp(-x.^2), -Inf, Inf))",
  "options": "o = optimset('TolX', 1e-8, 'Display', 'off'); disp(optimget(o, 'TolX')); x = fminsearch(@(v) sum((v - [1 2]).^2), [0 0], o); fprintf('%.4f %.4f\\n', x)",
  "a usage error's message": "try, fzero(), catch e, disp(e.message), end",
  "an argument error's message": "try, integral(@(x) x, 'a', 1), catch e, disp(e.message), end",
  "exist and which before the first call": "disp(exist('fzero')); disp(exist('quadgk')); w = which('integral'); disp(~isempty(w)); disp(lsqnonneg([1 0; 0 1], [1; -1])')",
  // (activation leaves the stubs unwrapped, so an argument-count error comes before a huge sparse argument is
  // expanded, through the stub as directly; Codex on #17202)
  "an argument count with a huge sparse argument": "s = sparse(1000000, 100000); try, optimget(s), catch e, disp(e.identifier), end",
  "a handle to a built-in": "f = @fminbnd; disp(func2str(f)); fprintf('%.6f\\n', f(@(x) (x - 2)^2, 0, 5))",
};

for (const [name, code] of Object.entries(CODES)) {
  test("matlab-funfun: " + name + " through the stub is the direct call's", () => {
    const r = spawnSync(process.execPath, [CLI, CASES, code], { encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.stdout.split("\n").filter((l) => l.startsWith("ok ")).length, 2, r.stdout);
  });
}

test("matlab-funfun: _matlab's stubs are exactly the built-ins _matlab_funfun registers", () => {
  // (a built-in the module registers without a stub would be unknown until another one's first call)
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _matlab as m",
    // (the names _lazy_family recorded for this module, not every lazy stub: a stub filed under another module would
    // otherwise pass; #17090)
    "stubs = set(m._LAZY_FAMILIES['_matlab_funfun'])",
    "before = {k: v.f for k, v in m._B.items()}",
    "import _matlab_funfun",
    "real = {k for k, v in m._B.items() if before.get(k) is not v.f}",
    "print(sorted(real - stubs), len(real & stubs), len(real))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), "[] 11 11");
});

test("matlab-funfun: the guard rejects a stub filed under another family (#17090)", () => {
  // (integral3 moved from _matlab_funfun's family to _matlab_data's: the old guard, counting every lazy stub, printed
  // "[] 11 11" and passed; its first call then said "integral3: _matlab_data does not define it.")
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _matlab as m",
    "fam = dict(m._LAZY_FAMILIES)",
    "m._lazy_family('_matlab_funfun', tuple(n for n in fam['_matlab_funfun'] if n != 'integral3'))",
    "m._lazy_family('_matlab_data', fam['_matlab_data'] + ('integral3',))",
    "stubs = set(m._LAZY_FAMILIES['_matlab_funfun'])",
    "before = {k: v.f for k, v in m._B.items()}",
    "import _matlab_funfun",
    "real = {k for k, v in m._B.items() if before.get(k) is not v.f}",
    "print(sorted(real - stubs), len(real & stubs), len(real))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), "['integral3'] 10 11");
});

test("matlab-funfun: the function search still finds each built-in, with its documentation (Codex on #17075)", () => {
  // (_matlab_docsearch imports MODULES to read the built-ins' documentation; a lazy module missing from it would
  // leave these entries with empty summaries: `sagebrush --search "fminsearch simplex" --mode matlab` found nothing)
  const names = ["fminbnd", "fminsearch", "fzero", "integral", "integral2", "integral3", "lsqnonneg", "optimget", "optimset", "quad", "quadgk"];
  const r = spawnSync(process.execPath, [CLI, "--search", "fminsearch", "simplex", "--mode", "matlab", "--json"], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const hits = JSON.parse(r.stdout);
  assert.ok(hits.some((h: { name: string; doc?: string }) => h.name === "fminsearch" && (h.doc ?? "").length > 200), r.stdout.slice(0, 400));
  const empty: string[] = [];
  for (const n of names) {
    const s = spawnSync(process.execPath, [CLI, "--search", n, "--mode", "matlab", "--json"], { encoding: "utf8", timeout: 120000 });
    const e = (JSON.parse(s.stdout) as { name: string; summary?: string; doc?: string }[]).find((h) => h.name === n);
    if (!e || !(e.summary ?? "").trim() || !(e.doc ?? "").trim()) empty.push(n);
  }
  assert.deepEqual(empty, []);
});
