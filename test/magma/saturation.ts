// KernelMatrix and Saturation, compared with Magma 2.18-5 on matrices of our own.
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function magma(lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(30000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  return r.stdout.trimEnd().split("\n");
}
const shown = (rows: number[][], n: number) => `Saturation(Matrix(Integers(),${rows.length},${n},[${rows.flat().join(",")}]));`;

test("Saturation keeps the rows, divided by their contents, where they are a basis already", () => {
  // (input, Magma's answer)
  const cases: [number[][], string[]][] = [
    [[[2, 4]], ["[1 2]"]],
    [[[2, 4], [0, 6]], ["[1 2]", "[0 1]"]],
    [[[0, 1, 7], [1, 0, 5]], ["[0 1 7]", "[1 0 5]"]],
    [[[0, 2, 14], [1, 0, 5]], ["[0 1 7]", "[1 0 5]"]],
    [[[-2, 2, 14]], ["[-1  1  7]"]],
    [[[2, 1], [1, 1]], ["[2 1]", "[1 1]"]],
    [[[2, 4, 6], [0, 3, 3]], ["[1 2 3]", "[0 1 1]"]],
    [[[2, 4], [4, 8]], ["[1 2]"]],
    [[[0, 0], [0, 0]], ["Matrix with 0 rows and 2 columns"]],
  ];
  const out = magma([...cases.map(([rows]) => shown(rows, rows[0].length)),
    "Saturation(Matrix(Integers(),0,2,[]));", "Saturation(Matrix(Rationals(),1,2,[1/2,4]));", "Saturation(Vector([2,4]));",
    "S := Saturation(Matrix(Rationals(),2,2,[2,4,0,6])); S; Parent(S);"]);
  assert.deepEqual(out, [...cases.flatMap(([, answer]) => answer),
    "Matrix with 0 rows and 2 columns", "[1 8]", "[1 2]", "[1 2]", "[0 1]", "Full Matrix Algebra of degree 2 over Integer Ring"]);
});

test("Saturation has the lattice of Magma's answer where the basis is another one", () => {
  // (input, Magma's answer): the two have the same Hermite form.
  const cases: [number[][], number[][]][] = [
    [[[-1, -2, -2], [-1, -1, -1], [-1, 0, 0]], [[-1, -2, -2], [-1, -1, -1]]],
    [[[-6, 2, 3, -2], [-5, -2, 2, 2], [-1, 3, -2, -1], [-4, 0, 0, 3]], [[-6, 2, 3, -2], [-5, -2, 2, 2], [-1, 3, -2, -1], [0, 3, -1, -2]]],
    [[[1, -4, -4, 3], [0, 3, 1, -3], [-4, 3, -5, -1], [4, -6, 0, -5]], [[1, -4, -4, 3], [0, 3, 1, -3], [-2, 0, -3, 1], [0, -1, 0, 1]]],
    [[[-6, -5], [4, 3]], [[-6, -5], [5, 4]]],
    [[[-3, -3], [3, 7]], [[-1, -1], [1, 2]]],
    [[[-54, 54, 30], [-36, -72, 6], [72, 6, 42]], [[-9, 9, 5], [-5, -1, 2], [-2, 1, 1]]],
    [[[3, 2], [6, -6], [-5, 5]], [[3, 2], [2, 1]]],
    [[[-1, 2, -1], [1, -1, -2], [2, -1, -2], [2, -2, 1]], [[-1, 2, -1], [1, -1, -2], [1, -1, -1]]],
    [[[-6, -4, 5, -2, -4], [3, 4, 4, 2, -2]], [[-6, -4, 5, -2, -4], [5, 4, -2, 2, 2]]],
    [[[-1, 1, -2, -2], [-2, -2, -1, -1], [-1, -2, 1, 1]], [[-1, 1, -2, -2], [-2, -2, -1, -1], [0, -1, 1, 1]]],
    [[[1, 1, 0], [2, 1, 0], [1, 1, -2], [0, 1, 0]], [[1, 1, 0], [2, 1, 0], [1, 1, -1]]],
    [[[-2, -1, 1], [-2, 1, -2], [-1, -2, 1]], [[-2, -1, 1], [-2, 1, -2], [1, 0, 0]]],
    [[[0, -2], [-2, 2], [2, -6]], [[0, -1], [-1, 1]]],
    [[[3, 3], [7, -12], [-9, -8], [-1, 18]], [[1, 1], [0, -1]]],
    [[[7, -7, 0, -12], [-2, 9, -12, 7], [-3, 4, 0, 4]], [[7, -7, 0, -12], [-2, 9, -12, 7], [-5, 3, 4, 7]]],
    [[[-2, 0], [-1, 0], [2, -2], [2, 1]], [[-1, 0], [1, -1]]],
    [[[-6, 4, 4], [-5, 6, -4]], [[-3, 2, 2], [-1, 2, -3]]],
    [[[-12, 0, 12], [12, 0, 12]], [[-1, 0, 1], [1, 0, 0]]],
    [[[0, 1, -9, -4, -3], [5, 2, 1, -11, -6], [4, -8, 0, 9, 8], [-7, -6, -2, 10, 4]], [[0, 1, -9, -4, -3], [5, 2, 1, -11, -6], [4, -8, 0, 9, 8], [-1, -1, 1, 2, 1]]],
    [[[1, -1, -1, -1, -1], [-2, 1, 0, 2, 1], [-1, 1, -2, 0, 2], [4, -3, -2, -4, -3]], [[1, -1, -1, -1, -1], [-2, 1, 0, 2, 1], [-1, 1, -2, 0, 2]]],
    [[[-2, 2, 0], [-2, -2, 0], [1, -1, 0]], [[-1, 1, 0], [0, -1, 0]]],
    [[[-1, 0, -1, 0], [1, 0, -2, 0]], [[-1, 0, -1, 0], [1, 0, 0, 0]]],
    [[[6, -3, -3, 6, 0], [0, -1, 2, 1, -1], [-3, 6, 3, 0, 6], [6, 6, 0, 0, 0]], [[2, -1, -1, 2, 0], [0, -1, 2, 1, -1], [-1, 2, 1, 0, 2], [0, 0, 0, -1, -1]]],
  ];
  const M = (rows: number[][]) => `Matrix(Integers(),${rows.length},${rows[0].length},[${rows.flat().join(",")}])`;
  const out = magma(cases.map(([a, s]) => `S := Saturation(${M(a)}); Nrows(S) eq ${s.length} and HermiteForm(S) eq HermiteForm(${M(s)});`));
  assert.deepEqual(out, cases.map(() => "true"));
});

test("Saturation of what has no rational row space is Magma's error", () => {
  const out = magma(["Saturation(Matrix(GF(5),1,2,[2,4]));", "Saturation(Matrix(GF(5),1,2,[2,4])[1]);", "Saturation(3);", "Saturation([1,2]);",
    "try S := Saturation(Matrix(GF(5),1,2,[2,4])); \"none\"; catch e \"caught\"; end try;"]);
  assert.deepEqual(out.filter((l) => /^(Runtime|Argument)/.test(l)), [
    "Runtime error in 'Saturation': The entries must be integers or rational numbers", "Runtime error in 'Saturation': The entries must be integers or rational numbers",
    "Runtime error in 'Saturation': Bad argument types", "Argument types given: RngIntElt",
    "Runtime error in 'Saturation': Bad argument types", "Argument types given: SeqEnum[RngIntElt]",
  ]);
  assert.ok(out.includes("caught") && !out.includes("none"), out.join("\n"));
});

test("KernelMatrix is NullspaceMatrix by another name", () => {
  const out = magma([
    "KernelMatrix(Matrix(Integers(),2,2,[1,3,2,6]));", "KernelMatrix(Matrix(Rationals(),2,3,[1,2,3,2,4,6]));",
    "KernelMatrix(Matrix(Integers(),2,2,[1,2,0,6]));", "KernelMatrix(Vector([1,2]));", "NullspaceMatrix(Vector([0,0]));",
    "KernelMatrix(Matrix(GF(5),1,2,[1,2])[1]);",
    "A := Matrix(GF(5),3,2,[1,2,2,4,0,1]); N := KernelMatrix(A); Nrows(N), IsZero(N*A), N eq NullspaceMatrix(A);",
    "A := Matrix(Integers(),3,1,[1,1,2]); HermiteForm(KernelMatrix(A)) eq HermiteForm(Matrix(Integers(),2,3,[2,0,-1,-1,1,0]));",
    "KernelMatrix(3);",
  ]);
  assert.deepEqual(out, [
    "[ 2 -1]", "[ 2 -1]", "Matrix with 0 rows and 2 columns", "Matrix with 0 rows and 1 column", "[1]",
    "Matrix with 0 rows and 1 column", "1 true true", "true", "",
    ">> KernelMatrix(3);", "               ^", "Runtime error in 'KernelMatrix': Bad argument types", "Argument types given: RngIntElt",
  ]);
});
