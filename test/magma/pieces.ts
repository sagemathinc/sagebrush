import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test, assert, CLI, WALL } from "./_shared";

// The intrinsics that stand in modules of their own (lib/_magma.py _PIECES).
test("each module of _PIECES is listed, has the functions it's listed with and their help, and is loaded at a first call only", () => {
  const code = `import re, sys, _magma
print(",".join(sorted(m for m in sys.modules if re.match(r"_magma_((mat|num|seq)_|(codes_more|curves_more|ff_names|groups_third|nf_more|padic|real_fns|strings_sets)$)", m))))
for m, names in _magma._PIECES.items():
    M = __import__(m)
    assert sorted(M.HELP) == sorted(names.split()), (m, sorted(M.HELP), names)
    for n in names.split():
        assert callable(getattr(M, n)) and n in _magma.__all__ and _magma._piece(n) is M, n
    assert set(M.PARAMS) | set(M.TAKES) <= set(names.split()), m
print(" ".join(_magma._PIECES))
`;
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  const files = readdirSync(join(__dirname, "..", "..", "..", "lib")).filter((f) => /^_magma_((mat|num|seq)_|(codes_more|curves_more|ff_names|groups_third|nf_more|padic|real_fns|strings_sets)\.py$)/.test(f)).map((f) => f.slice(0, -3));
  const [loaded, listed] = r.stdout.split("\n");
  assert.equal(loaded, "");
  assert.deepEqual(listed.split(" ").sort(), files.sort());
});

test("an intrinsic of such a module: its errors at its call, its parameters, its help", () => {
  const src = `A := Matrix(GF(5), 2, 3, [1,2,3,2,4,1]); N := NullspaceMatrix(A); N*A; NullspaceMatrix(3);
x := 1; NullspaceMatrix(A : Nothing := 2);
f := NullspaceMatrix; f(Matrix(Rationals(),2,1,[1,2]));
NullspaceMatrix;
`;
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.match(r.stdout, /^\[0 0 0\]\n/);
  assert.match(r.stdout, /NullspaceMatrix\(3\);\n +\^\nRuntime error in 'NullspaceMatrix': Bad argument types\nArgument types given: RngIntElt\n/);
  assert.match(r.stdout, /Runtime error in 'NullspaceMatrix'[^]*Nothing/);
  assert.match(r.stdout, /\n\[ 2 -1\]\n/);
  assert.match(r.stdout, /Intrinsic 'NullspaceMatrix'[^]*\(A\)[^]*basis of the solutions/);
});

test("a number of arguments that such an intrinsic doesn't take is refused the same over every ring, and no catch takes it for Magma's own error", () => {
  const src = `b := 0; try b := NullspaceMatrix(Matrix(Integers(), 2, 1, [1,2]), 1); catch e b := -1; end try; b;
b := 0; try b := NullspaceMatrix(Matrix(GF(5), 2, 1, [1,2]), 1); catch e b := -1; end try; b;
`;
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout.match(/NullspaceMatrix with these arguments is not supported yet/g)?.length, 2, r.stdout);
  assert.deepEqual(r.stdout.match(/^-?\d+$/gm), ["0", "0"]);
});

test("a string or a boolean reaches an intrinsic of such a module only where its TAKES says so", () => {
  const code = `import _magma, _magma_mat_solve as S
got = []
S.NullspaceMatrix = lambda A, B=None: got.append((A, B)) or 1
for takes in ({}, {"NullspaceMatrix": {str: {0}}}, {"NullspaceMatrix": {bool: {1}, str: {0}}}):
    S.TAKES = takes
    for args in (("a", 1), (1, True), ("a", True)):
        try:
            _magma.NullspaceMatrix(*args)
        except _magma.MagmaError as e:
            assert "Bad argument types" in str(e), e
print(got)
`;
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout, "[('a', 1), ('a', 1), (1, True), ('a', True)]\n", r.stderr);
});
