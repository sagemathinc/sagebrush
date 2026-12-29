// Magma rows: ranges among the sequences that are compared (each value is Magma 2.18-5's).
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


test("Max, Min and Sort order ranges as the sequences they are", () => {
  rows([
    ["S := {@ [2..3], [1..2] @}; Max(S); Min(S); Max([[2..3],[1..2]]); Min([[2..3],[1,5]]); Max({[2..3],[1..2]});", "[ 2 .. 3 ] 1 [ 1 .. 2 ] 2 [ 2 .. 3 ] 1 [ 1, 5 ] 2 [ 2 .. 3 ]"],
    ["Sort([[2..3],[1..2],[1,2,0]]); Sort(S); Sort([[[2..3]],[[1..2]]]);", "[ [ 1 .. 2 ], [ 1, 2, 0 ], [ 2 .. 3 ] ] {@ [ 1 .. 2 ], [ 2 .. 3 ] @} [ [ [ 1 .. 2 ] ], [ [ 2 .. 3 ] ] ]"],
    ["Max([[1..0],[1..2]]); Max([<1,[1..2]>,<1,[1..3]>]); Max([[2..3],[1/2,2]]); Max([[1..10^6],[1..10^7]]);", "[ 1 .. 2 ] 2 <1, [ 1 .. 3 ]> 2 [ 2, 3 ] 1 [ 1 .. 10000000 ] 2"],
  ]);
});
