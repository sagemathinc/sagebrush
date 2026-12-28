// Magma rows: the permutation Sort returns (each value is Magma 2.18-5's).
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


test("Sort's permutation is an element of Sym(#S)", () => {
  rows([
    ["T, p := Sort([3,1,2], func<a,b|a-b>); T; p; Parent(p) eq Sym(3); p^2; p*p^-1; Order(p); 1^p; Eltseq(p); p eq Sym(3)!(1,2,3);", "[ 1, 2, 3 ] (1, 2, 3) true (1, 3, 2) Id($) 3 2 [ 2, 3, 1 ] true"],
    ["T, p := Sort([1,2], func<a,b|a-b>); p; Degree(Parent(p)); T, p := Sort([], func<a,b|a-b>); T; p; Degree(Parent(p));", "Id($) 2 [] Id($) 1"],
    ["S := [i mod 7 : i in [1..12]]; T, p := Sort(S, func<a,b|a-b>); p; [S[i^p] : i in [1..12]] eq T; Sign(p);", "(1, 7, 10, 5, 9, 11, 12, 6, 3, 8, 4, 2) true -1"],
  ]);
});
