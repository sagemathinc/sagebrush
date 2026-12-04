// Magma rows: sequences (cat over finite fields).
import { test, assert, WALL, CLI } from "./_shared";

test("cat into a finite field of more entries than one collection holds is refused in words, and the session continues", () => {
  const { spawnSync } = require("node:child_process");
  // (each entry becomes a field's element: refused before any is made, as a comprehension is, never the heap;
  // one under the bound is built)
  const src = [
    "F := GF(4);",
    "S := [F|]; S[2] := F.1;",
    "T := S cat [1..250000];",
    "T := [1..250000] cat [F | 1];",
    "T := [F | 1] cat [1..20000]; print #T, T[3], T[#T];",
    '"continued";',
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  const out = r.stdout.replace(/\s+/g, " ");
  assert.equal(r.signal, null, out.slice(-400) + r.stderr.slice(-400));
  assert.equal(out.match(/Not enough memory for this computation\. A collection of more than \d+ elements/g)?.length, 2, out);
  assert.ok(out.includes("20001 0 0") && out.includes("continued"), out);
});

test("cat of two sequences already over one finite field is not counted against that bound: their elements are kept", () => {
  const { spawnSync } = require("node:child_process");
  const src = "F := GF(4); S := [F | 1 : i in [1..600000]]; T := S cat S; print #T, Universe(T) eq F;\n\"continued\";\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  const out = r.stdout.replace(/\s+/g, " ");
  assert.equal(r.signal, null, out.slice(-400) + r.stderr.slice(-400));
  assert.ok(out.includes("1200000 true") && out.includes("continued"), out);
  // (in a small heap a cat of the field's own elements copies no more than before: doubled to 960000 at 96 MiB)
  const dbl = "F := GF(4); a := F.1; S := [F | a : i in [1..30000]];\n" + "S := S cat S;\n".repeat(4) + "print #S; print #(S cat S);\n\"continued\";\n";
  const d = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "--magma"], { input: dbl, encoding: "utf8", timeout: WALL(120000) });
  const dout = d.stdout.replace(/\s+/g, " ");
  assert.equal(d.signal, null, dout.slice(-400) + d.stderr.slice(-400));
  assert.ok(dout.includes("480000 960000") && dout.includes("continued"), dout);
});
