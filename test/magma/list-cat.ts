// Magma rows: H cat:= [* x *] on a list. The list grows in place: a copy of all it holds at every step made a loop of 200
// steps over sequences of 5000 entries take minutes.
import { test, assert, WALL, CLI } from "./_shared";

function run(args: string[], input = "") {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, ...args], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  return r.stdout;
}

// (each answer as Magma 2.18-5 gives it)
test("a list grown by cat:= shares nothing with other variables, and what is put in is a copy", () => {
  assert.equal(run(["--magma"], `H := [* 1, [2,3] *]; T := H; H cat:= [* [4], "x" *]; #H, #T;
S := [7,8]; H cat:= [* S *]; S[1] := 0; H[5]; H[5][2] := 9; S;
H cat:= H; #H; H[2][1] := 5; H[2]; H[7];
K := [* 1, 2, 3 *]; n := 0; for x in K do K cat:= [* x *]; n +:= 1; end for; n, #K;
L := [* 1 *]; X := [* L *]; L cat:= [* 3 *]; #X[1], #L; X cat:= [* L *]; L cat:= [* 6 *]; #X[2], #L;
L cat:= [* *]; #L; M := [* *]; M cat:= [* *]; #M; M cat:= L; L cat:= [* 7 *]; #M, #L;
`), `4 2
[ 7, 8 ]
[ 0, 8 ]
10
[ 5, 3 ]
[ 2, 3 ]
3 6
1 2
2 3
3
0
3 4
`);
});

test("a list grown by cat:= in a function, in a procedure's argument, in a record and in another list", () => {
  assert.equal(run(["--magma"], `f := function(L) L cat:= [* 5 *]; return L; end function; A := [* 1 *]; B := f(A); #A, #B;
p := procedure(~L) L cat:= [* [1] *]; end procedure; p(~A); C := A; p(~A); A[2][1] := 4; A[2]; A[3]; #C;
R := recformat<a>; r := rec<R | a := [* 1 *]>; r\`a cat:= [* 2 *]; q := r; r\`a cat:= [* 3 *]; #q\`a, #r\`a;
Q := [* [* 1 *] *]; Q[1] cat:= [* 2 *]; W := Q; Q[1] cat:= [* Q *]; #W[1], #Q[1], #Q[1][3];
A cat:= [1];
#A;
`), `1 2
[ 4 ]
[ 1 ]
2
2 3
2 3 1

>> A cat:= [1];
     ^
Runtime error in 'cat:=': Bad argument types

3
`);
});

test("a loop of H cat:= [* S *] copies each S once, not all of H at every step: a count, not a time", () => {
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const f = join(mkdtempSync(join(tmpdir(), "magma-list-cat-")), "copies.py");
  writeFileSync(f, [
    "import _magma as m",
    "own, copies = m._own, 0",
    "def counted(v, *args, **kw):",
    "    global copies",
    "    copies += type(v) is m.MSeq",
    "    return own(v, *args, **kw)",
    "m._own = counted",
    "H = counted(m._list([]), 'H')",
    "S = m.MSeq([1, 2, 3])",
    "for i in range(200):",
    "    H = counted(m._cat_own(H, m._list([S])), 'H', cat=True)",
    "print(len(H), copies)",
    "",
  ].join("\n"));
  assert.equal(run([f]), "200 200\n");
});

test("H cat:= L with a thousand uses of one large sequence at 128 MiB is refused in words, and H stays as it was", () => {
  const { spawnSync } = require("node:child_process");
  const input = `S := [ [i] : i in [1..1000] ]; H := [* 1 *];
H cat:= [* S : j in [1..1000] *];
#H; H cat:= [* S : j in [1..10] *]; #H;
`;
  const r = spawnSync(process.execPath, ["--max-old-space-size=128", CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  assert.match(r.stdout, /Runtime error: Not enough memory for this computation\./);
  assert.match(r.stdout, /\n1\n11\n$/);
});
