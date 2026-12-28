import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { slowSkip } from "./slow-tests";

// The finite-field budgets as limits (plan-ff-limits r3, section 8): each
// key moves its boundary exactly, in both front ends where both have the
// operation: an operation charged c cops (the cost model's, in a fresh
// session) is admitted at the limit c and refused at c - 1, in words.
//   ff.work        lowered (MinimalPolynomial in GF(2^20), 343620) and
//                  raised (relative MinimalPolynomial GF(2^20)/GF(4),
//                  14745056; MinimalPolynomial in GF(2^79), 79373117)
//   ff.embed_max   GF(2^6) and GF(2^9)'s common field GF(2^18) at 2^12 (the
//                  old literal 20, now EMBED_BITS), and GF(3^8) with GF(3^2)
//                  at 6561 and 6560 (the exact comparison)
//   ff.conway_work the cold search for GF(3^8), 1530226
//   ff.root_bits   exponents of 64 and 65 bits at 64
// And at the ceiling, ff.work = 10^8: a polynomial too large for the heap is
// still refused first; the largest call admitted, GF(2^79)'s, runs in a 96 MiB
// heap (its time: scripts/bench-ff-limits.mjs, the plan's CI benchmark).
const CLI = __dirname + "/../src/cli.js";
const dir = mkdtempSync(join(tmpdir(), "sb-fflimits-"));
let n = 0;
function run(mode: "sage" | "magma", src: string, limits: Record<string, number> | null, node: string[] = []) {
  const script = join(dir, `s${++n}.${mode === "sage" ? "sage" : "mag"}`);
  writeFileSync(script, src);
  const args = [...node, CLI];
  if (limits !== null) {
    const f = join(dir, `l${n}.json`);
    writeFileSync(f, JSON.stringify(limits));
    args.push("--limits", f);
  }
  const env = { ...process.env };
  delete env.SAGEBRUSH_LIMITS;
  const t = Date.now();
  const r = spawnSync(process.execPath, [...args, script], { encoding: "utf8", env, maxBuffer: 16 << 20 });
  // (whitespace as one space: Magma wraps its errors at 80 columns)
  return { out: (r.stdout + r.stderr).replace(/\s+/g, " "), status: r.status, ms: Date.now() - t };
}
// admitted at `at` (and by default if `byDefault`: since plan-c0 every limit
// is unlimited by default, so every operation here is), refused at at - 1
// with `refused` in the output
function boundary(mode: "sage" | "magma", key: string, at: number, src: string, admitted: string, refused: string, byDefault: boolean) {
  const yes = run(mode, src, { [key]: at });
  assert.ok(yes.out.includes(admitted) && !yes.out.includes(refused), `${mode} ${key} = ${at}: ${yes.out}`);
  const no = run(mode, src, { [key]: at - 1 });
  assert.ok(no.out.includes(refused) && !no.out.includes(admitted), `${mode} ${key} = ${at - 1}: ${no.out}`);
  const d = run(mode, src, null);
  assert.ok(byDefault ? d.out.includes(admitted) : d.out.includes(refused), `${mode} by default: ${d.out}`);
}

test("ff.work, lowered: MinimalPolynomial in GF(2^20) is admitted at its 343620 cops and refused one short (Sage and Magma)", () => {
  boundary("sage", "ff.work", 343620, 'K = GF(2^20, "z")\nprint("ADMITTED", (K.gen()^3 + K.gen()).minpoly().degree())\n', "ADMITTED 20", "is not supported yet (work)", true);
  boundary("magma", "ff.work", 343620, 'L := GF(2^20); x := L.1^3 + L.1; print "ADMITTED", Degree(MinimalPolynomial(x));\n', "ADMITTED 20", "is not supported yet (work)", true);
});

test("ff.work: Mod(1, 2^19).nth_root(2^17, all=True) is charged for its 262144 roots, 1048848 multiplications, before they are listed (Sage)", () => {
  boundary("sage", "ff.work", 1048848, 'print("ADMITTED", len(Mod(1, 2^19).nth_root(2^17, all=True)))\n', "ADMITTED 262144", "is not supported yet (work)", true);
});

test("ff.work, raised: a relative MinimalPolynomial of 14745056 cops is admitted at that limit, refused one short, and admitted by default (unlimited, plan-c0) (Magma)", () => {
  boundary("magma", "ff.work", 14745056, 'L := GF(2^20); k := GF(4); x := L.1^3 + L.1; print "ADMITTED", Degree(MinimalPolynomial(x, k));\n', "ADMITTED 10", "within a bounded amount of work", true);
});

// (slow: 120 s on a green master run, 42597347825 node-tests (7); four GF(2^79) sessions.  ff.work's boundary
// itself runs on every pull request, lowered and raised, above; this one's time is scripts/bench-ff-limits.mjs's)
test("ff.work at its ceiling: MinimalPolynomial in GF(2^79) (79373117 cops) is admitted in a 96 MiB heap; refused one short; admitted by default (unlimited, plan-c0) (Sage)", { skip: slowSkip }, () => {
  const src = 'R.<x> = GF(2)[]\nK = GF(2^79, "a", modulus=x^79 + x^9 + 1)\nprint("ADMITTED", (K.gen()^3 + K.gen()).minpoly().degree())\n';
  const yes = run("sage", src, { "ff.work": 1e8 }, ["--max-old-space-size=96"]);
  assert.ok(yes.out.includes("ADMITTED 79"), yes.out);
  // (its time, under 15 s on CI's runner, is scripts/bench-ff-limits.mjs's,
  // run alone in the checks job: here it shares the runner with other tests)
  boundary("sage", "ff.work", 79373117, src, "ADMITTED 79", "is not supported yet (work)", true);
});

test("ff.work at its ceiling: a polynomial too large for the heap is still refused first", () => {
  // (in a 96 MiB heap: in the usual one there is room for it, and it is made)
  for (const limits of [null, { "ff.work": 1e8 }]) {
    const r = run("magma", "P<x> := PolynomialRing(GF(5)); f := x^2000000;\n", limits, ["--max-old-space-size=96"]);
    assert.ok(/Not enough memory for this computation\. A polynomial of degree more than \d+ needs about/.test(r.out), r.out);
  }
});

// (the whole of this, with the GF(2^18) pair below, took 207 s on a green master run, 42597347825 node-tests (7):
// the pair's two cold GF(2^18) sessions are the costliest part, so they are a slow test; the size bound's bit
// pre-check (EMBED_BITS) runs on every pull request in the splitting-field test below)
test("ff.embed_max: a lowered size bound refuses a common field past it before the exact comparison, GF(2^18) at 2^12 (Magma)", { skip: slowSkip }, () => {
  // (GF(2^18) made first, at top level: its cold Conway search is then not
  // the embedding's work, so the size bound is the one exercised)
  const em = "L18 := GF(2^18); K := GF(2^6); L := GF(2^9); x := K.1 + L.1; print Parent(x);\n";
  const yes = run("magma", em, null);
  assert.ok(yes.out.includes("Finite field of size 2^18"), yes.out);
  const no = run("magma", em, { "ff.embed_max": 4096 });
  assert.ok(no.out.includes("only in fields of at most 2^12 elements"), no.out);
});

test("ff.embed_max: a lowered size bound refuses common fields past it at the exact comparison (Magma and Sage)", () => {
  boundary("magma", "ff.embed_max", 6561, 'K := GF(3^8); k := GF(3^2); x := K.1 + k.1; print "ADMITTED", Parent(x);\n', "ADMITTED Finite field of size 3^8", "at most 6560 elements", true);
  boundary("sage", "ff.embed_max", 6561, 'K = GF(3^8); k = GF(3^2)\nprint("ADMITTED", K(k.gen()).minpoly())\n', "ADMITTED x^2 + 2*x + 2", "at most 6560 elements", true);
});

test("ff.embed_max bounds Evaluate at another field's element: the common field GF(2^12) admitted at 4096, refused at 4095, the zero polynomial too (Magma)", () => {
  // (a polynomial over GF(16) at an element of GF(8): evaluated in GF(2^12), the zero polynomial as any other)
  const refusal = "evaluation of elements of GF(2^4) and GF(2^3) is not supported yet";
  for (const f of ["P!0", "P!1", "x + a"]) {
    const src = `F<a> := GF(16); L<c> := GF(8); P<x> := PolynomialRing(F); z := Evaluate(${f}, c); print "ADMITTED", Parent(z);\n`;
    boundary("magma", "ff.embed_max", 4096, src, "ADMITTED Finite field of size 2^12", refusal, true);
  }
});

test("ff.conway_work: the cold Conway search for GF(3^8) is admitted at its 1530226 cops and refused one short (Sage and Magma)", () => {
  boundary("sage", "ff.conway_work", 1530226, "print(GF(3^8))\n", "Finite Field in z8 of size 3^8", "beyond the bounded search here", true);
  boundary("magma", "ff.conway_work", 1530226, "F := GF(3^8); print F;\n", "Finite field of size 3^8", "is not supported yet", true);
});

test("ff.root_bits: at 64, an exponent of 64 bits is taken and one of 65 refused (Sage and Magma)", () => {
  const sage = "print(GF(7)(3).nth_root(2^63 + 3))\nprint(GF(7)(3).nth_root(2^64 + 3))\n";
  assert.equal(run("sage", sage, null).out, "5 3 ");
  const s64 = run("sage", sage, { "ff.root_bits": 64 }).out;
  assert.ok(s64.startsWith("5 ") && s64.includes("nth_root of an exponent of more than 64 bits is not supported yet"), s64);
  const magma = "r := Root(GF(7)!3, 2^63 + 3); print r;\nr := Root(GF(7)!3, 2^64 + 3); print r;\n";
  assert.equal(run("magma", magma, null).out, "5 3 ");
  const m64 = run("magma", magma, { "ff.root_bits": 64 }).out;
  assert.ok(m64.startsWith("5 ") && m64.includes("Root of an exponent of more than 64 bits is not supported yet"), m64);
});

test("ff.embed_max bounds #92's splitting fields too: at the bit pre-check (EMBED_BITS) and at the exact size, with the same refusal (Magma and Sage)", () => {
  // GF(2^9) = 512 elements: admitted at 512 (and by default), refused at
  // 511; at 256 (EMBED_BITS 8) refused by the pre-check on 9 * 1 > 8
  const m2 = 'P<x> := PolynomialRing(GF(2)); r, L := RootsInSplittingField(x^9 + x^4 + 1); print "ADMITTED", #r, #L;\n';
  const magmaRefusal = "RootsInSplittingField of this polynomial is not supported yet (splitting field or work)";
  boundary("magma", "ff.embed_max", 512, m2, "ADMITTED 9 512", magmaRefusal, true);
  assert.ok(run("magma", m2, { "ff.embed_max": 256 }).out.includes(magmaRefusal));
  // GF(3^6) = 729 elements: the pre-check passes (6 * 1 <= EMBED_BITS 9 at
  // 728), the exact comparison decides: admitted at 729, refused at 728
  boundary("magma", "ff.embed_max", 729, 'Q<y> := PolynomialRing(GF(3)); r, L := RootsInSplittingField(y^6 + y + 2); print "ADMITTED", #r, #L;\n', "ADMITTED 6 729", magmaRefusal, true);
  const s2 = 'R.<x> = GF(2)[]\nL = (x^9 + x^4 + 1).splitting_field("c")\nprint("ADMITTED", L.order())\n';
  const sageRefusal = "splitting_field of a polynomial of degree 9 over Finite Field of size 2 is not supported yet (splitting field or work)";
  boundary("sage", "ff.embed_max", 512, s2, "ADMITTED 512", sageRefusal, true);
  assert.ok(run("sage", s2, { "ff.embed_max": 256 }).out.includes(sageRefusal));
});

test("a vector's coercion between finite fields shares one ff.work budget; Resultant says an embedding bound's refusal as it is", () => {
  // (two entries of 96,096 cops each: one budget of 100,000 refuses the vector, unlimited admits it)
  const src = "F<a> := GF(4); G<b> := GF(2, 10); V := Parent(Matrix(F, 1, 2, [0, 0])[1]); print V!Matrix(G, 1, 2, [b^341, b^682])[1];\n";
  // (its entries padded to one width, as Magma prints it: "(  a a^2)")
  const yes = run("magma", src, null);
  assert.match(yes.out, /\(\s*a a\^2\)/, yes.out);
  const no = run("magma", src, { "ff.work": 100000 });
  assert.ok(no.out.includes("not supported yet") && !/\(\s*a a\^2\)/.test(no.out), no.out);
  // (an entry not in the field said at once, before a later entry's work: Magma's coercion error at the same cap)
  const bad = "F<a> := GF(4); G<b> := GF(2, 10); V := Parent(Matrix(F, 1, 2, [0, 0])[1]); print V!Matrix(G, 1, 2, [b, b^682])[1];\n";
  assert.ok(run("magma", bad, { "ff.work": 100000 }).out.includes("Cannot coerce element from source coefficent ring into the destination coefficient ring"));
  // (GF(2^10) past ff.embed_max = 256: the bound's refusal, never Magma's Bad argument types)
  const res = "G<a> := GF(4); H<b> := GF(2, 10); P<x> := PolynomialRing(H); print Resultant(x, a) eq b^341;\n";
  assert.ok(run("magma", res, null).out.includes("true"));
  const capped = run("magma", res, { "ff.embed_max": 256 });
  assert.ok(capped.out.includes("not supported yet") && !capped.out.includes("Bad argument types"), capped.out);
});
