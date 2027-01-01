// Matrices and vectors, compared with Magma 2.18-5 on programs of our own: how they are laid out, whatever their size.
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function magma(lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(30000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  return r.stdout.trimEnd().split("\n");
}
const zeros = (n: number) => "0".repeat(n);

test("a matrix of 20 rows or more, or of 50 columns or more, prints all its entries", () => {
  const out = magma(["ScalarMatrix(20,1);", "Matrix(Rationals(),21,2,[i/2 : i in [1..42]]);", "Matrix(Integers(),1,50,[1 : i in [1..50]]);", "#Sprint(ScalarMatrix(25,1));"]);
  for (let i = 0; i < 20; i++) assert.equal(out[i], `[${Array.from({ length: 20 }, (_, j) => (i === j ? 1 : 0)).join(" ")}]`);
  assert.equal(out[20], "[ 1/2    1]");
  assert.equal(out[40], "[41/2   21]");
  assert.deepEqual(out.slice(41), [`[${Array(40).fill(1).join(" ")}`, `    ${Array(10).fill(1).join(" ")}]`, "1299"]);
});

test("the columns of a matrix are padded to one width only where a padded row fits on a line", () => {
  const out = magma([
    "Matrix(Integers(),2,2,[1,10^37,10^37,7]);", "Matrix(Integers(),2,2,[1,10^38,10^38,7]);", "Vector(Integers(),[10^50,2,10^40,3]);",
    "Matrix(Integers(),2,2,[1,10^80,3,7]);", "VectorSpace(GF(101),20)![i : i in [1..20]];", "VectorSpace(GF(101),19)![i : i in [1..19]];",
    "Matrix(GF(2),1,41,[1 : i in [1..41]]);",
  ]);
  assert.deepEqual(out, [
    `[${" ".repeat(37)}1 1${zeros(37)}]`, `[1${zeros(37)}${" ".repeat(38)}7]`,
    `[1 1${zeros(38)}]`, `[1${zeros(38)} 7]`,
    `(1${zeros(50)} 2 `, `    1${zeros(40)} 3)`,
    `[1 1${zeros(75)}\\`, `    ${zeros(5)}]`, "[3 7]",
    `(${Array.from({ length: 20 }, (_, i) => i + 1).join(" ")})`,
    `(${Array.from({ length: 19 }, (_, i) => String(i + 1).padStart(3)).join(" ")})`,
    `[${Array(40).fill(1).join(" ")}`, "    1]",
  ]);
});

test("the rest of a long row goes on deeper where the columns aren't padded, inside other values too, but not in printf's text", () => {
  const out = magma([
    "x := Matrix(Integers(),1,45,[1 : i in [1..45]]); v := Vector(Integers(),[1 : i in [1..45]]);",
    "[x];",
    "<1,v>;",
    'printf "%o\\n", x;',
    "[Matrix(Integers(),2,2,[1,10^36,2,3])];",
    "Kernel(Matrix(Integers(),3,1,[10^50,0,10^40]));",
    "<<v,2>,3>;",
    "Vector(Rationals(),[10^75,10^37,10^60]);",
  ]);
  assert.equal(out.join("\n"), `[
    [1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1
        1 1 1 1 1 1 1]
]
<1, (1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1
    1 1 1 1 1 1 1)>
[1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1
1 1 1 1 1]
[
    [                                    1 
    1000000000000000000000000000000000000]
    [                                    2                                     
    3]
]
RSpace of degree 3, dimension 2 over Integer Ring
Echelonized basis:
(           1            0 -10000000000)
(           0            1            0)
<<(1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1
    1 1 1 1 1 1), 2>, 3>
(1000000000000000000000000000000000000000000000000000000000000000000000000000 
    10000000000000000000000000000000000000 
    1000000000000000000000000000000000000000000000000000000000000)`);
});
