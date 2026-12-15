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
  const src = [
    "F := GF(4);",
    // Inferred field, as in Magma's test_stdin_cat_finite_fields transcript.
    "S := [GF(4).1] cat [GF(4).1]; print Universe(S), S;",
    "S := [F | 1 : i in [1..600000]]; T := S cat S; print #T, Universe(T) eq F;",
    '"continued";',
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  const out = r.stdout.replace(/\s+/g, " ");
  assert.equal(r.signal, null, out.slice(-400) + r.stderr.slice(-400));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(out.trim(), "Finite field of size 2^2 [ F.1, F.1 ] 1200000 true continued");
  // Start below the load-heap budget's 20000-element floor. The first four
  // doublings fit comfortably. The last two must fit or refuse in words.
  const dbl = [
    "F := GF(4); a := F.1; S := [F | a : i in [1..15000]];",
    "S := S cat S;\n".repeat(4),
    "print #S;",
    "print #((S cat S) cat (S cat S));",
    '"continued";',
  ].join("\n") + "\n";
  const d = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "--magma"], { input: dbl, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(d.signal, null, d.stdout + d.stderr);
  assert.equal(d.status, 0, d.stdout + d.stderr);
  const dout = d.stdout.trim().replace(/\s+/g, " ");
  if (dout !== "240000 960000 continued") {
    assert.match(dout, /^240000 >> .* Runtime error: Not enough memory for this computation\. A concatenation of (480000|960000) finite field entries needs about .* continued$/);
  }
});

test("finite field cat checks both the collection allowance and the free heap before copying slots", () => {
  const { spawnSync } = require("node:child_process");
  // 32768 slots at 48 bytes each fit exactly in 1536 KiB. Shorten the
  // live heap by one byte, then the collection allowance by one KiB.
  const need = 32768 * 48;
  const py = [
    "import sys, _capacity, _magma as m",
    "F = m.GF(4)",
    "x = F.K.gen()",
    "for U in (F, None):",
    "    S = m.MSeq([x] * 16384, U)",
    `    for m._COLLECT_MAX, free in [(1536, ${need}), (1536, ${need - 1}), (1535, ${need})]:`,
    "        sys._sagebrush_heap_used = lambda: _capacity.heap_figure() - free",
    "        try:",
    "            T = m._cat(S, S)",
    "            print(len(T), T[0] is x, T[-1] is x)",
    "        except m.MagmaError as e:",
    "            print(e.what, e.need_bytes, e.limit_bytes)",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const what = "A concatenation of 32768 finite field entries";
  assert.equal(r.stdout, `32768 True True\n${what} ${need} ${need - 1}\n${what} ${need} ${need - 1024}\n`.repeat(2));
});
