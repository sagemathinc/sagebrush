// Magma rows: a number /:= a matrix (each value is Magma 2.18-5's).
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

const rows = (list: [string, string][]) => {
  const src = list.map(([stmt]) => `${stmt}\n"--";`).join("\n") + '\n"end";\n';
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr);
  const parts = r.stdout.split(/\n?^--\n/m);
  assert.equal(parts.length, list.length + 1, r.stdout);
  assert.equal(parts[list.length].trim(), "end");
  // (an error: its words, without the place shown before them)
  const said = (p: string) => p.replace(/^In file [^]*?\n\s*\^\n/gm, "").replace(/^>> .*\n\s*\^\n/gm, "").replace(/\s+/g, " ").trim();
  list.forEach(([stmt, out], i) => assert.equal(said(parts[i]), out, stmt));
};


test("a scalar /:= a matrix is the scalar times its inverse where the two rings meet", () => {
  rows([
    ["R := Integers(5); T := Matrix(2,2,[1,1,0,1]); O := Matrix(2,2,[1,1,1,1]); Z := Matrix(2,2,[2,0,0,1]); S := Matrix(Rationals(),2,2,[1,1,0,2]); G := Matrix(GF(5),2,2,[1,2,0,3]);", ""],
    ["a := R!2; a /:= Matrix(1,1,[1]); a; a := R!2; a /:= T; a; a := R!2; a /:= Z; a;", "[2] [2 3] [0 2] [1 0] [0 2]"],
    ["a := 6; a /:= T; a; a := 1/2; a /:= T; a; a := 1/2; a /:= Z; a; a := 2; a /:= S; a;", "[ 6 -6] [ 0 6] [ 1/2 -1/2] [ 0 1/2] [1/4 0] [ 0 1/2] [ 2 -1] [ 0 1]"],
    ["a := GF(5)!2; a /:= Matrix(1,1,[3]); a; a := 6; a /:= G; a; a := GF(5)!2; a /:= G; a; a := GF(25).1; a /:= T; a;", "[4] [1 1] [0 2] [2 2] [0 4] [ $.1 $.1^13] [ 0 $.1]"],
  ]);
});

test("a scalar /:= a matrix without an inverse there leaves the scalar", () => {
  rows([
    ["T := Matrix(2,2,[1,1,0,1]); O := Matrix(2,2,[1,1,1,1]); Z := Matrix(2,2,[2,0,0,1]); a := 6; a /:= Z;", "Runtime error in '/:=': Argument 1 is not invertible"],
    ["a; a := 1/2; a /:= O;", "6 Runtime error in '/:=': Argument 1 is not invertible"],
    ["a; a := GF(5)!2; a /:= O;", "1/2 Runtime error in '/:=': Argument 1 is not invertible"],
    ["a; a := Integers(6)!2; a /:= Z;", "2 Runtime error in '/:=': Argument 1 is not invertible"],
    ["a; a /T;", "2 Runtime error in '/': Arguments are not compatible Argument types given: AlgMatElt[RngIntRes], AlgMatElt[RngIntRes]"],
  ]);
});
