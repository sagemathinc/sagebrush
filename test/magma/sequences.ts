// Magma rows: sequences (cat over finite fields).
import { test, assert, WALL, CLI, magmaToPython } from "./_shared";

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
    // A copy has its own slots, including the holes. Both operands can be the same sequence.
    "A := [F|1]; A[3] := F!1; B := A; C := B cat B; B[1] := F!0; print A, B, C;",
    "A cat:= A; D := A; A[1] := F!0; print D eq C, A[4];",
    "S := [F | 1 : i in [1..600000]]; T := S cat S; print #T, Universe(T) eq F;",
    '"continued";',
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  const out = r.stdout.replace(/\s+/g, " ");
  assert.equal(r.signal, null, out.slice(-400) + r.stderr.slice(-400));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(out.trim(), "Finite field of size 2^2 [ F.1, F.1 ] [ 1, undef, 1 ] [ 0, undef, 1 ] [ 1, undef, 1, 1, undef, 1 ] true 1 1200000 true continued");
  // Start below the load-heap budget's 20000-element floor. The first four
  // doublings fit comfortably. The last two must fit or refuse in words.
  // (104 MiB: at 96 the libraries alone leave so little that the fourth doubling fits in one run and not in the next)
  const dbl = [
    "F := GF(4); a := F.1; S := [F | a : i in [1..15000]];",
    "S := S cat S;\n".repeat(4),
    "print #S;",
    "print #((S cat S) cat (S cat S));",
    '"continued";',
  ].join("\n") + "\n";
  const d = spawnSync(process.execPath, ["--max-old-space-size=104", CLI, "--magma"], { input: dbl, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(d.signal, null, d.stdout + d.stderr);
  assert.equal(d.status, 0, d.stdout + d.stderr);
  const dout = d.stdout.trim().replace(/\s+/g, " ");
  if (dout !== "240000 960000 continued") {
    assert.match(dout, /^240000 >> .* Runtime error: Not enough memory for this computation\. A concatenation of (480000|960000) finite field entries needs about .* continued$/);
  }
});

function savedCopies(doublings: number, rounds: number, heap: number) {
  const { spawnSync } = require("node:child_process");
  const src = [
    "F := GF(4);",
    "S := [F | F.1 : j in [1..15000]];",
    "S := S cat S;\n".repeat(doublings),
    "history := [* *];",
    `for i in [1..${rounds}] do`,
    "    S cat:= [F!i];",
    "    history[i] := S;",
    "end for;",
    "print #S, #history;",
    '"continued";',
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [`--max-old-space-size=${heap}`, CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  const out = r.stdout.trim().replace(/\s+/g, " ");
  const size = 15000 * 2 ** doublings;
  if (out === `${size + rounds} ${rounds} continued`) return;
  // A refusal skips just that statement. Even an earlier doubling may
  // refuse, and the session then tries the next one with S unchanged.
  const end = out.match(/ (\d+) (\d+) continued$/);
  assert.ok(end, out);
  const saved = Number(end[2]);
  assert.ok(saved <= rounds, out);
  const errors = out.split(">> ");
  assert.equal(errors.shift(), "", out);
  let start = size;
  if (saved < rounds) {
    assert.match(errors.pop() ?? "", /^for i in .*? \^ Runtime error: Not enough memory for this computation\. A concatenation of \d+ finite field entries needs about /, out);
  }
  assert.ok(errors.length <= doublings, out);
  start /= 2 ** errors.length;
  let previous = 15000;
  for (const error of errors) {
    const refused = error.match(/^S := S cat S; \^ Runtime error: Not enough memory for this computation\. A concatenation of (\d+) finite field entries needs about /);
    assert.ok(refused, out);
    const before = Number(refused[1]) / 2;
    assert.ok(before >= previous && before <= start && Number.isInteger(Math.log2(before / 15000)), out);
    previous = before;
  }
  assert.equal(Number(end[1]), start + saved, out);
  if (saved < rounds) assert.ok(out.includes(`A concatenation of ${start + saved + 1} finite field entries`), out);
}

test("finite field cat:= with 7 saved copies at 96 MiB completes or refuses in words", () => savedCopies(4, 7, 96));
test("finite field cat:= with 24 saved copies at 96 MiB completes or refuses in words", () => savedCopies(5, 24, 96));
test("finite field cat:= with 24 saved copies at 128 MiB completes or refuses in words", () => savedCopies(5, 24, 128));

// (all: there is room for every copy, so a refusal is wrong)
function convertedCopies(rounds: number, heap: number, first: string, step: string, all = false) {
  const { spawnSync } = require("node:child_process");
  const src = `F := GF(4); K := GF(16); a := F.1; history := [* *]; ${first}
for i in [1..${rounds}] do ${step} history[i] := S; end for;
print #history, "continued";\n`;
  const r = spawnSync(process.execPath, [`--max-old-space-size=${heap}`, CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  const out = r.stdout.trim().replace(/\s+/g, " ");
  if (all || out === `${rounds} continued`) return assert.equal(out, `${rounds} continued`);
  assert.match(out, /^>> .* Runtime error: Not enough memory for this computation\. A concatenation of \d+ finite field entries needs about .* \d+ continued$/);
}

// The elements made stay in the heap, and the saved copies take more than their slots' charge: with credit for neither,
// the process ended after 90 copies.
test("finite field cat:= whose first entries are converted, saved 110 times at 128 MiB, completes or refuses in words", () =>
  convertedCopies(110, 128, "S := [F|1];", "if i eq 1 then S cat:= [1..49000]; else S cat:= [i]; end if;"));
// S cat:= [K.1] makes all the entries again, in K. Charged for the one that S grows by, the process ended after 30 or 40.
test("finite field cat:= promoting the field, saved 100 times at 96 MiB, completes or refuses in words", () =>
  convertedCopies(100, 96, "S := [F|a : j in [1..24000]];", "S cat:= [i]; S cat:= [K.1];"));
// The entries to convert are counted before the cat is admitted: at the change of field 12 MB were asked for, not 53,
// and the process ended.
test("finite field cat:= promoting the field after 84 saved copies at 160 MiB completes or refuses in words", () =>
  convertedCopies(120, 160, "S := [F|a : j in [1..79000]];", "if i eq 85 then S cat:= [K.1]; else S cat:= [F!i]; end if;"));
// A field that is only inferred: its saved copies count too.
test("finite field cat:= of a sequence without a declared field, saved 200 times at 96 MiB, completes or refuses in words", () =>
  convertedCopies(200, 96, "S := [a]; S[24000] := a;", "S cat:= [F!i];"));

// The same with fewer entries: the elements to make are counted also where the slots alone need no reading of the heap.
test("finite field cat:= promoting the field of 21109 entries after 109 saved copies at 96 MiB completes or refuses in words", () =>
  convertedCopies(110, 96, "S := [F|a : j in [1..21000]];", "if i eq 110 then S cat:= [K.1]; else S cat:= [F!i]; end if;"));
test("finite field cat:= of 21000 entries, saved 115, 120 and 130 times at 96 MiB, completes or refuses in words", () => {
  for (const n of [115, 120, 130]) convertedCopies(n, 96, "S := [F|a : j in [1..21000]];", `if i eq ${n} then S cat:= [K.1]; else S cat:= [F!i]; end if;`);
});
test("finite field cat:= of 21000 entries saved 110 times at 160 MiB completes", () =>
  convertedCopies(110, 160, "S := [F|a : j in [1..21000]];", "if i eq 110 then S cat:= [K.1]; else S cat:= [F!i]; end if;", true));
// Cats of under 1 MB each, which take no reading of the heap of their own, add up: uncounted, each of these filled the heap
// and ended the process, whatever was free at the start.
test("finite field cat:= of 5000 entries, each result saved at 96 MiB, is refused in words", () =>
  convertedCopies(1000, 96, "S := [F|a : j in [1..5000]];", "S cat:= [F!i];"));
test("finite field cat:= of 12000 entries without a declared field, each result saved at 96 MiB, is refused in words", () =>
  convertedCopies(500, 96, "S := [a]; S[12000] := a;", "S cat:= [F!i];"));
test("finite field cat:= of 99 entries without a declared field, each result saved at 96 MiB, is refused in words", () =>
  convertedCopies(60000, 96, "T := [a]; T[98] := a;", "S := T; S cat:= [a];"));
test("finite field S := S cat [x] of 1000 entries, each result saved at 96 MiB, is refused in words", () =>
  convertedCopies(3000, 96, "S := [F|a : j in [1..1000]];", "S := S cat [F!i];"));
test("finite field S := T cat [x] of one entry, each result saved at 96 MiB, is refused in words", () =>
  convertedCopies(400000, 96, "T := [F|];", "S := T cat [F!i];"));
test("finite field S := T cat [x] promoting the field, each result saved at 96 MiB, is refused in words", () =>
  convertedCopies(400, 96, "T := [F|a : j in [1..1000]];", "S := T cat [K.1];"));
// Results that reach a list by another way than the program's own variable: a function returns them, &cat makes them, or a
// list literal takes them as they are. Given back at the assignment, or never counted, they ended the process.
function resultsKept(src: string) {
  const { spawnSync } = require("node:child_process");
  const input = `F := GF(4); T := [F|1 : j in [1..5000]]; ${src}\nprint "continued";\n`;
  const r = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  assert.match(r.stdout.trim().replace(/\s+/g, " "), /^(\w+\( i: \d+ \) )?>> .* Runtime error: Not enough memory for this computation\. A concatenation of \d+ finite field entries needs about .* continued$/);
}
test("finite field cats made and assigned in a function, 600 results kept at 96 MiB, are refused in words", () =>
  resultsKept("function f(i) S := T cat [F!i]; return S; end function;\nH := [* f(i) : i in [1..600] *];"));
test("finite field &cat, 1000 results kept by a comprehension at 96 MiB, is refused in words", () =>
  resultsKept("P := [[F|1 : j in [1..2000]], [F|1 : j in [1..2000]], [F|1 : j in [1..1000]]];\nH := [* &cat P : i in [1..1000] *];"));
test("finite field S := T; S cat:= [x] in a function, 600 results kept at 96 MiB, is refused in words", () =>
  resultsKept("function f(i) S := T; S cat:= [F!i]; return S; end function;\nH := [* f(i) : i in [1..600] *];"));
test("finite field cats of two entries, 400000 results of a function kept at 96 MiB, are refused in words", () =>
  resultsKept("function f(i) return [F|1] cat [F!i]; end function;\nH := [* f(i) : i in [1..400000] *];"));
test("finite field cats kept in list literals by a function at 96 MiB are refused in words", () =>
  resultsKept("function g(i) S := T cat [F!i]; return [* S *]; end function;\nH := [* g(i) : i in [1..600] *];"));
// A loop that keeps none of its results goes to its end, though what it dropped, uncollected, would fill the heap; also
// beside values that stay.
function keepsNothing(src: string, want: string) {
  const { spawnSync } = require("node:child_process");
  const input = `F := GF(4); K := GF(16); a := F.1; held := [* *]; ${src}\n`;
  const r = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), want);
}
test("finite field S := S cat [x]: at 96 MiB, no result kept, the loop goes to its end", () =>
  keepsNothing("S := [F|a : j in [1..3000]]; for i in [1..3000] do S := S cat [F!i]; end for; print #S;", "6000"));
test("finite field T := S cat [x]: at 96 MiB, no result kept, the loop goes to its end", () =>
  keepsNothing("S := [F|a : j in [1..9000]]; for i in [1..3000] do T := S cat [F!i]; end for; print #T;", "9001"));
test("finite field T := S cat [x] promoting the field: at 96 MiB, no result kept, the loop goes to its end", () =>
  keepsNothing("S := [F|a : j in [1..1000]]; for i in [1..300] do T := S cat [K.1]; end for; print #T;", "1001"));
test("finite field S cat:= [x]; T := S: at 96 MiB, no result kept, the loop goes to its end", () =>
  keepsNothing("S := [F|1 : j in [1..17000]]; for i in [1..500] do S cat:= [F!i]; T := S; end for; print #T;", "17500"));
test("finite field S := S cat [x]; held[1] := S beside 1.4 MB: at 96 MiB, no result kept, the loop goes to its end", () =>
  keepsNothing("H := [F|a : j in [1..9000]]; for i in [1..20] do held[i] := H; end for; S := [F|]; for i in [1..3000] do S := S cat [F!i]; held[1] := S; end for; print #S;", "3000"));
test("finite field &cat of 5000 pairs, twice: at 96 MiB, no result kept, the loop goes to its end", () =>
  keepsNothing("S := &cat [[F|a,1] : i in [1..5000]]; T := &cat [[F|a,1] : i in [1..5000]]; print #S + #T;", "20000"));
test("finite field S := T cat [x] in a function: at 96 MiB, no result kept, the loop goes to its end", () =>
  keepsNothing("T := [F|1 : j in [1..5000]]; function w(n) S := T; for i in [1..n] do S := T cat [F!i]; end for; return #S; end function; print w(1000);", "5001"));
// (what fits is never refused for the reading's own reserve: it is only for a heap that keeps growing)
const LIVE = "T := [F|i : i in [1..20000]]; U := [F|i : i in [1..20000]]; V := [F|i : i in [1..20000]]; ";
test("finite field S := T cat [x,y] of 20000 entries, 20 times beside two such sequences: at 96 MiB, no result kept, the loop goes to its end", () =>
  keepsNothing(LIVE + "n := 0; for i in [1..20] do S := T cat [U[i],V[i]]; n +:= 1; end for; print n, #S;", "20 20002"));
test("finite field cats whose lengths alone a function returns: at 96 MiB beside 60000 entries, no result kept, the loop goes to its end", () =>
  keepsNothing(LIVE + "f := function(i) return #(T cat [U[i],V[i]]); end function; n := 0; for i in [1..20] do n +:= f(i); end for; print n;", "400040"));
test("finite field S := T cat [x] of 5000 entries: at 96 MiB beside 60000 entries, no result kept, the loop goes to its end", () =>
  keepsNothing(LIVE + "W := T[1..5000]; for i in [1..1500] do S := W cat [F!i]; end for; print #S;", "5001"));
test("finite field cats of 5000 entries, 200 results kept at 96 MiB, complete", () =>
  keepsNothing("T := [F|1 : j in [1..5000]]; g := function(i) return T cat [F!i]; end function; for i in [1..200] do Append(~held, g(i)); end for; print #held;", "200"));
// (&cat grows a result of its own: the sequences it is given stay as they are)
test("&cat over a finite field leaves the sequences it joins unchanged, also after an empty first one", () => {
  const { spawnSync } = require("node:child_process");
  const input = `F := GF(4); a := F.1; S1 := [F|a]; S2 := [F|1]; S3 := [F|0,a]; E := [F|];
T := [S1, S2, S3]; x := &cat T; #x, x eq [F|a,1,0,a], S1 eq [F|a], S2 eq [F|1], T eq [S1, S2, S3];
T := [E, S1, S2, S3]; y := &cat T; #y, y eq x, #E, S1 eq [F|a], T eq [E, S1, S2, S3];
Append(~y, a); #y, #x, S1 eq [F|a], #T[2];
T := [E, E, S1, S1]; z := &cat T; #z, z eq [F|a,a], #E, S1 eq [F|a], T eq [E, E, S1, S1], Universe(z) eq F;
`;
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  assert.equal(r.stdout, "4 true true true true\n4 true 0 true true\n5 4 true 1\n2 true 0 true true true\n");
});
// A session that goes on after the refusal, the heap full: each further try is refused in words too, or goes to its end.
test("finite field cats tried again and again after a refusal at 96 MiB: the session goes on each time", () => {
  const { spawnSync } = require("node:child_process");
  const more = `for i in [1..400] do S cat:= [F!i]; held[#held + 1] := S; end for;\n`;
  const src = `F := GF(4); a := F.1; held := [* *]; S := [F|a : j in [1..12000]];\n${more.repeat(12)}print "continued";\n`;
  const r = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  assert.match(r.stdout, /Runtime error: Not enough memory for this computation\./);
  assert.match(r.stdout, /continued\n$/);
});
// A cat that replaces nothing makes the entries anew each time.
test("finite field cat into a larger field, 6 results saved at 96 MiB, completes or refuses in words", () =>
  convertedCopies(6, 96, "T := [F|a : j in [1..24000]];", "S := T cat [K.1];"));

// An element of GF(p) takes 60 bytes, not the 512 of one of GF(p^n): 38000 of them fit beside 55 saved copies.
test("integers put into a sequence over GF(2) by cat:= are counted at what they take", () => {
  const { spawnSync } = require("node:child_process");
  const src = 'F := GF(2); S := [F|1 : j in [1..30000]]; H := [* *];\nfor i in [1..55] do S cat:= [F!i]; H[i] := S; end for;\nS cat:= [1..38000];\nprint #S, #H, S[#S], "continued";\n';
  const r = spawnSync(process.execPath, ["--max-old-space-size=112", CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), "68055 55 0 continued");
});

test("finite field cat:= overwriting a saved copy 40 times at 128 MiB completes, and reads the live heap only a few times", () => {
  const { spawnSync } = require("node:child_process");
  // Sized for margin. At 96 MiB the CLI alone fills about three quarters of the heap, where a heap reading also counts
  // garbage (src/runtime/modules.ts), so this ran out at 95 MiB, and a smaller sequence gained nothing. The program
  // completes with 6 readings at every size tried from 96 to 128 MiB. A cat:= that keeps its copies runs out of memory
  // here. One charged for all its slots again, or for every saved copy, only reads the heap more often: 10 readings
  // or more. So the readings are counted. A copy let go at once shows in neither, so the last line checks that
  // assigning a cat:='s result keeps that very sequence.
  const py = [
    "import sys, _magma",
    "read = sys._sagebrush_heap_used",
    "reads = 0",
    "def counted():",
    "    global reads",
    "    reads += 1",
    "    return read()",
    "sys._sagebrush_heap_used = counted",
    magmaToPython([
      "F := GF(4); a := F.1; S := [F | a : j in [1..15000]];",
      "S := S cat S;\n".repeat(5),
      "for i in [1..40] do S cat:= [F!i]; T := S; end for;",
      "S[#S] := F!1; print #S, #T, S[#S], T[#T];",
    ].join("\n")),
    "print(reads)",
    "one = _magma.MSeq([S[1]], S.universe)",
    "t = _magma._cat(one, one)",
    'print(type(t) is _magma.MSeq, _magma._own(t, "S", cat=True) is t, _magma._own(t, "S") is t)',
  ].join("\n");
  const r = spawnSync(process.execPath, ["--max-old-space-size=128", CLI, "-c", py], { encoding: "utf8", timeout: WALL(180000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  const [result, count, kept] = r.stdout.trim().split("\n");
  assert.equal(result, "480040 480040 1 0", r.stdout);
  assert.ok(Number(count) >= 2 && Number(count) <= 7, r.stdout);
  assert.equal(kept, "True True False", r.stdout);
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

test("a growing cat:= leaves 8 MiB of the heap free, and 1/64 of a heap of more than 512 MiB", () => {
  const { spawnSync } = require("node:child_process");
  const reserve = (heap: number) => {
    const r = spawnSync(process.execPath, [`--max-old-space-size=${heap}`, CLI, "-c", "import _magma; print(_magma._cat_reserve() / 2**20)"], { encoding: "utf8", timeout: WALL(120000) });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return Number(r.stdout);
  };
  assert.deepEqual([96, 512, 2048].map(reserve), [8, 8, 32]);
});

test("a growing cat:= leaves the heap's last 8 MiB free, where V8 already ends the process", () => {
  // (these exact numbers, and those of the tests below, are for a heap of 512 MiB)
  const { spawnSync } = require("node:child_process");
  const need = 32769 * 48, reserve = 8 * 1024 * 1024;
  const py = [
    "import sys, _capacity, _magma as m",
    "F = m.GF(4)",
    "x = F.K.gen()",
    "S, one = m.MSeq([x] * 32768, F), m.MSeq([x], F)",
    `for replacing, free in [(True, ${need + reserve}), (True, ${need + reserve - 1}), (False, ${need})]:`,
    "    sys._sagebrush_heap_used = lambda: _capacity.heap_figure() - free",
    "    m._cat_credit = None",
    "    try:",
    "        print(len(m._cat(S, one, replacing=replacing)), m._cat_credit[1])",
    "    except m.MagmaError as e:",
    "        print(e.what, e.need_bytes, e.limit_bytes)",
  ].join("\n");
  const r = spawnSync(process.execPath, ["--max-old-space-size=512", CLI, "-c", py], { encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // (the credit left: one set of slots for a saved copy, and the reserve, which the next growing cat:= checks again)
  assert.equal(r.stdout, `32769 ${32769 * 8 + reserve}\nA concatenation of 32769 finite field entries ${need + reserve} ${need + reserve - 1}\n32769 0\n`);
});

test("a growing cat:= leaves those 8 MiB free after an ordinary cat's reading too, and when its entries are converted", () => {
  const { spawnSync } = require("node:child_process");
  // Whole programs, the credit left as each statement leaves it. The heap
  // has 3 MiB free: enough for an ordinary cat, not for one that grows S.
  // (512 bytes more for each entry to convert)
  const refused = (n: number, made = 0) => `A concatenation of ${n} finite field entries ${n * 48 + 8 * 1024 * 1024 + 512 * made} 3145824\n32768 0\n`;
  const cases: [string, string][] = [
    ["S cat:= [F!i];", refused(32769)],
    ["if i eq 1 then print #(S cat [F!i]); end if; S cat:= [F!i];", "32769\n" + refused(32769)],
    ["S cat:= [i];", refused(32769, 1)],
    ["S cat:= [F!i,F!i];", refused(32770)],
    ["S := S cat [F!i];", "32792 24\n"],
    // (from an empty sequence, one after an ordinary cat's reading, and from a range)
    ["if i eq 1 then T := S; S := [F|]; end if; S cat:= [1..32768];", refused(32768, 32768).replace("32768 0\n", "0 0\n")],
    ["if i eq 1 then T := S; S := [F|]; print #(T cat [F!i]); end if; S cat:= [1..32768];", "32769\n" + refused(32768, 32768).replace("32768 0\n", "0 0\n")],
    ["if i eq 1 then S := [1..32767]; end if; S cat:= [F.1];", refused(32768, 32767).replace("32768 0\n", "32767 0\n")],
  ];
  const py = [
    "import sys, _capacity, _magma",
    "sys._sagebrush_heap_used = lambda: _capacity.heap_figure() - 3145824",
    // (a statement's error comes back here, where a cell's would end the program)
    "def again(e, *at):",
    "    raise e",
    "_magma._report = again",
    ...cases.map(([body]) => [
      "g = {'__name__': '__main__'}",
      "try:",
      `    exec(${JSON.stringify(magmaToPython(`F := GF(4); S := [F | F.1 : j in [1..32768]]; history := [* *];
for i in [1..24] do ${body} history[i] := S; end for;`))}, g)`,
      "except _magma.MagmaError as e:",
      "    print(e.what, e.need_bytes, e.limit_bytes)",
      "print(len(g['S']), len(g['history']))",
    ].join("\n")),
  ].join("\n");
  const r = spawnSync(process.execPath, ["--max-old-space-size=512", CLI, "-c", py], { encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, cases.map(([, out]) => out).join(""));
});

test("growing a finite field sequence with cat:= reads the live heap only logarithmically", () => {
  const { spawnSync } = require("node:child_process");
  // Count only after import. Each real read forces two full collections.
  // A regression still counts every call, without waiting for 76000 GCs.
  const py = [
    "import sys, _magma",
    "read = sys._sagebrush_heap_used",
    "reads = 0",
    "def counted():",
    "    global reads",
    "    reads += 1",
    "    if reads <= 40:",
    "        return read()",
    "sys._sagebrush_heap_used = counted",
    magmaToPython([
      "F := GF(4); S := [F|];",
      "for i in [1..60000] do S cat:= [F!i]; end for;",
      "print #S, Universe(S) eq F, S[1], S[#S];",
    ].join("\n")),
    "print(reads)",
  ].join("\n");
  const r = spawnSync(process.execPath, ["--max-old-space-size=512", CLI, "-c", py], { encoding: "utf8", timeout: WALL(180000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  const [result, count] = r.stdout.trim().split("\n");
  assert.equal(result, "60000 true 1 0", r.stdout);
  assert.ok(Number(count) >= 2 && Number(count) <= 40, r.stdout);
});

test("a for loop takes its collection's value without copying it: a shared one in a small heap, and one past the copy limit", () => {
  const { spawnSync } = require("node:child_process");
  // Each case runs in its own session: the values one case keeps would otherwise crowd the next one's heap. The
  // three that share one value have room to spare at 96 MiB, where a copy doesn't fit. The four that hold 90000
  // pairs need about 95 MiB themselves, most of it the CLI's, and a loop that records every pair only 10 more. So
  // they get 128 MiB, and the next test counts what a loop records.
  const cases: [string[], string, number?][] = [
    // 4096 references to one 4096-element sequence: a copy would be 16.7 million slots. The loop shares it.
    [["S := [i : i in [1..4096]];", "for x in [S : j in [1..4096]] do print #x; break; end for;"], "4096\n"],
    // 1000 references to one sequence of 1000 rows: a copy would be a million containers. The loop copies only
    // what its body writes.
    [["S := [[i] : i in [1..1000]];",
      "for x in [* S : j in [1..1000] *] do print #x; break; end for;",
      "for x in [S : j in [1..1000]] do S[1][1] := 0; print x[1][1], S[1][1]; break; end for;"], "1000\n1 0\n"],
    // A pair can itself contain a writable sequence in either slot.
    [["S := [1]; for x in [* <S, 0>, <0, S> *] do S[1] := 9; print x; end for;"], "<[ 1 ], 0>\n<0, [ 1 ]>\n"],
    // 90000 distinct pairs in 300 rows: a loop that only reads them keeps no record of them.
    [["n := 0; for row in [[<i, j> : j in [1..300]] : i in [1..300]] do n +:= #row; end for; print n;"], "90000\n", 128],
    // Built by rows (assigning the whole value would hit the copy limit before the loop starts). Even after the
    // first write, the loop sees the original last row.
    [["R := []; for i in [1..300] do R[i] := [<i, j> : j in [1..300]]; end for;",
      "for row in R do R[300][1] := <0, 0>; last := row[1]; end for; print last, R[300][1];"], "<300, 1> <0, 0>\n", 128],
    // A write to an unrelated accumulator, in a loop over 90000 distinct small sequences: the writable containers
    // are listed only within a bounded budget, so the first write costs no more than that.
    [["n := [0]; for row in [[[i, j] : j in [1..300]] : i in [1..300]] do n[1] +:= #row; end for; print n[1];"], "90000\n", 128],
    [["Y := [0]; n := 0; for row in [[[i, j] : j in [1..300]] : i in [1..300]] do n +:= #row; Y[1] := n; end for; print n;"], "90000\n", 128],
  ];
  for (const [lines, expected, heap = 96] of cases) {
    const r = spawnSync(process.execPath, [`--max-old-space-size=${heap}`, CLI, "--magma"], { input: lines.join("\n"), encoding: "utf8", timeout: WALL(120000) });
    assert.equal(r.status, 0, lines.join("\n") + "\n" + (r.error?.message ?? r.stdout + r.stderr));
    assert.equal(r.stdout, expected, lines.join("\n") + "\n" + r.stdout + r.stderr);
  }
});

test("a for loop records nothing of its collection until a write, and then its containers within the budget, never each pair", () => {
  const { spawnSync } = require("node:child_process");
  // For each loop: its result, the containers recorded (at most, for a loop running), and the parts looked at to
  // find them. 90000 pairs, or 90000 small sequences, in 300 rows.
  const cases: [string, string][] = [
    // A loop that only reads.
    ["n := 0; for row in [[<i, j> : j in [1..300]] : i in [1..300]] do n +:= #row; end for; print n;", "90000\n0 0"],
    // A write to a row: the collection and its rows, none of the pairs.
    ["R := []; for i in [1..300] do R[i] := [<i, j> : j in [1..300]]; end for; for row in R do R[300][1] := <0, 0>; last := row[1]; end for; print last, R[300][1];", "<300, 1> <0, 0>\n301 300"],
    // A write elsewhere. The level of 90000 sequences doesn't fit the budget of 2^14: looked at up to there.
    ["n := [0]; for row in [[[i, j] : j in [1..300]] : i in [1..300]] do n[1] +:= #row; end for; print n[1];", "90000\n301 16384"],
  ];
  const py = [
    "import _magma as m",
    "loop, parts = m._loop_iter, m._parts_to_look_at",
    "def spied_loop(*a):",
    "    global recorded",
    "    for x in loop(*a):",
    "        yield x",
    "        recorded = max([recorded] + [len(e[1]) for e in m._ACTIVE if e[1] is not None])",
    "def spied_parts(x):",
    "    global looked",
    "    for y in parts(x):",
    "        looked += 1",
    "        yield y",
    "m._loop_iter, m._parts_to_look_at = spied_loop, spied_parts",
    ...cases.map(([src]) => ["recorded = looked = 0", magmaToPython(src), "print(recorded, looked)"].join("\n")),
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, cases.map(([, out]) => out + "\n").join(""));
});

test("successive loops over large temporary sequences fit a 96 MiB heap", () => {
  const { spawnSync } = require("node:child_process");
  // Sized for margin: the CLI alone needs about 73 MiB of old space, and with 8100 and 15000 rows one loop needed
  // 91-93 MiB, so a loaded runner ran out. At 4000 and 7500 rows every loop count runs in 86 MiB. This catches loops
  // that keep every temporary. One that keeps only the previous loop's fits here: the next test checks for that.
  const cases: [string, string][] = [
    ["n := [0]; for k in [1..4] do for row in [[[i,j] : j in [1..10]] : i in [1..4000]] do n[1] +:= #row; end for; print n[1]; end for;",
      "40000\n80000\n120000\n160000\n"],
    ["n := [0]; for k in [1..6] do for row in [[[i,j] : j in [1..5]] : i in [1..7500]] do n[1] +:= #row; end for; print n[1]; end for;",
      "37500\n75000\n112500\n150000\n187500\n225000\n"],
  ];
  for (const [input, expected] of cases) {
    const r = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(180000) });
    assert.equal(r.status, 0, input + "\n" + (r.error?.message ?? r.stdout + r.stderr));
    assert.equal(r.stdout, expected, input + "\n" + r.stdout + r.stderr);
  }
});

// After a loop, the listing cache keeps ids only. An entry that also held its collection would keep the previous loop's
// temporary alive while the next one is made. Prints how many entries there are, and whether every value in them, at any
// depth, is a plain integer (a sequence, a tuple or a record is not), with no loop still holding a collection.
const HELD = [
  "def leaves(v):",
  "    if type(v) in (list, tuple, set, frozenset):",
  "        for y in v:",
  "            yield from leaves(y)",
  "    elif type(v) is dict:",
  "        yield from leaves(list(v.items()))",
  "    else:",
  "        yield v",
  "print(len(_m._LISTED), all(type(y) is int for y in leaves(_m._LISTED)) and not _m._ACTIVE)",
];

test("successive loops over new collections hold one listing at a time, in a small heap", () => {
  const { spawnSync } = require("node:child_process");
  // The smallest row counts at these widths for which root + rows + pairs exceed the 16384-container walk
  // budget. Each walk still fills the budget and rolls back the pair level, with room for the collection itself.
  const cases: [string, string][] = [
    ["n := [0]; for k in [1..6] do for row in [[[i,j] : j in [1..5]] : i in [1..2731]] do n[1] +:= #row; end for; print n[1]; end for;",
      "13655\n27310\n40965\n54620\n68275\n81930\n[0, 0, 0, 0, 0, 0]\n1 True\n"],
    ["n := [0]; for k in [1..4] do for row in [[[i,j] : j in [1..10]] : i in [1..1490]] do n[1] +:= #row; end for; print n[1]; end for;",
      "14900\n29800\n44700\n59600\n[0, 0, 0, 0]\n1 True\n"],
  ];
  for (const [src, expected] of cases) {
    // Observe one empty cache at walk entry per batch. A second listing can fit even in this heap.
    const py = [
      "import _magma as _m",
      "walk = _m._writable_in",
      "starts = []",
      "def checked(v):",
      "    starts.append(len(_m._LISTED))",
      "    return walk(v)",
      "_m._writable_in = checked",
      magmaToPython(src, "<stdin>", { recover: "session" }),
      "print(starts)",
      ...HELD,
    ].join("\n");
    const r = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "-c", py], { encoding: "utf8", timeout: WALL(180000) });
    assert.equal(r.status, 0, src + "\n" + (r.error?.message ?? r.stdout + r.stderr));
    assert.equal(r.stdout, expected, src + "\n" + r.stdout + r.stderr);
  }
});

test("loop listings keep whole levels, and only the last collection listed is kept", () => {
  const { spawnSync } = require("node:child_process");
  // The tuple counts once towards the walk but is never writable. Its children fit together or neither does.
  const py = [
    "import _magma as m",
    "a, b = m.MSeq([1]), m.MSeq([2])",
    "pair = m.MTuple((a, b))",
    "rows = m.MList([pair, pair])",
    "m._WRITABLE_BUDGET = 3",
    "print(m._writable_in(rows) == {id(rows)})",
    "m._WRITABLE_BUDGET = 4",
    "print(m._listing(rows) == {id(rows), id(a), id(b)})",
    "first = m._listing(rows)",
    "print(m._listing(rows) is first)",
    // Check at walk entry: clearing just after the walk leaves the same final cache but raises peak usage.
    "walk = m._writable_in",
    "def checked(v):",
    "    print(not m._LISTED)",
    "    return walk(v)",
    "m._writable_in = checked",
    "x = m.MSeq([3])",
    "m._listing(x)",
    "print([e[0] for e in m._LISTED] == [id(x)])",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  assert.equal(r.stdout, "True\nTrue\nTrue\nTrue\nTrue\n", r.stdout + r.stderr);
});

test("an inner loop that writes and breaks early lists its collection once, not on every entry", () => {
  const { spawnSync } = require("node:child_process");
  // 3000 entries of an inner loop over 3000 rows, each writing an unrelated accumulator and leaving at once: the
  // rows are listed at the first write and the list reused while nothing in it is written into. A write into
  // the collection itself (M[1][1] := 0 before the last entries) drops the list, and the next entry lists again.
  const src = [
    "M := [[i] : i in [1..3000]]; c := [0];",
    "for k in [1..3000] do if k eq 2990 then M[1][1] := 0; end if; for y in M do c[1] +:= y[1]; break; end for; end for;",
    "print c[1];",
  ].join("\n");
  // Count listings as well: even a full rescan on each entry can finish inside the timeout.
  const py = [
    "import _magma as _m",
    "original = _m._writable_in",
    "listings = 0",
    "def counted(v):",
    "    global listings",
    "    if v is M:",
    "        listings += 1",
    "    return original(v)",
    "_m._writable_in = counted",
    magmaToPython(src),
    "print(listings)",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  assert.equal(r.stdout, "2989\n2\n", r.stdout + r.stderr);
});

test("a for loop releases its pins on exhaustion, break, return and a function error", () => {
  const { spawnSync } = require("node:child_process");
  // Magma 2.18-5's output, interleaved with a check of the pin table after each loop.
  const py = [
    "S := [[1], [2]]; for x in S do print x[1]; end for;",
    "for x in S do print x[1]; break; end for;",
    "function FirstRow(a) for x in a do return x[1]; end for; end function; print FirstRow(S);",
    'function FailRow(a) error "stop"; return a; end function; for x in S do FailRow(x); end for;',
  ].map((src) => magmaToPython(src, "<stdin>", { recover: "session" }) + "\nprint('pins', len(_m._ACTIVE))").join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  assert.equal(r.stdout, "1\n2\npins 0\n1\npins 0\n1\npins 0\nRuntime error: stop\npins 0\n");
});

test("a for loop over a finite field sequence inside a growing cat:= keeps the heap reading's credit", () => {
  const { spawnSync } = require("node:child_process");
  // Declare T's field explicitly. Copying an inferred-field sequence would leave the credit intact too.
  const py = [
    "import sys, _magma",
    "read = sys._sagebrush_heap_used",
    "reads = 0",
    "def counted():",
    "    global reads",
    "    reads += 1",
    "    if reads <= 40:",
    "        return read()",
    "sys._sagebrush_heap_used = counted",
    magmaToPython([
      "F := GF(4); S := [F|]; T := [F|1,2,3]; c := 0;",
      "for i in [1..60000] do for x in T do c +:= 1; end for; S cat:= [F!i]; end for;",
      "print #S, c, S[#S];",
    ].join("\n")),
    "print(reads)",
  ].join("\n");
  const r = spawnSync(process.execPath, ["--max-old-space-size=512", CLI, "-c", py], { encoding: "utf8", timeout: WALL(180000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stdout + r.stderr);
  const [result, count] = r.stdout.trim().split("\n");
  assert.equal(result, "60000 180000 0", r.stdout);
  assert.ok(Number(count) >= 2 && Number(count) <= 40, r.stdout);
});

test("finite field cat spends measured space and refreshes before refusing a copy", () => {
  const { spawnSync } = require("node:child_process");
  // Three copies fit the reading. The fourth needs a fresh one. A smaller
  // collection allowance must refuse even with credit for another copy.
  const py = [
    "import sys, _capacity, _magma as m",
    "n = 32768",
    "need = n * 48",
    "free = 3 * need",
    "sys._sagebrush_heap_used = lambda: _capacity.heap_figure() - free",
    "def attempt(size=n, old=None):",
    "    try:",
    "        m._admit_field_cat(size, old)",
    "        print('ok')",
    "    except m.MagmaError as e:",
    "        print(e.need_bytes, e.limit_bytes)",
    "attempt()",
    "free = need - 1",
    "m._COLLECT_MAX = 1535",
    "attempt()",
    "m._COLLECT_MAX = 1536",
    "attempt(); attempt(); attempt()",
    "free = need",
    "attempt()",
    // The peak is already reserved. Its unused copy slots cover 256
    // new elements (32768 * 8 / 1024). One byte short for the 257th.
    // (a growing cat keeps the reserve, 8 MiB in this heap, free besides)
    "m._COLLECT_MAX = 4096",
    "free = need + 1023 + m._cat_reserve()",
    "attempt(n, n - 1)",
    "free = need + 257 * 48 - 1 + m._cat_reserve()",
    "attempt(n + 257, n)",
  ].join("\n");
  const r = spawnSync(process.execPath, ["--max-old-space-size=512", CLI, "-c", py], { encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const last = (32768 + 257) * 48 + 8 * 1024 * 1024;
  assert.equal(r.stdout, `ok\n1572864 1571840\nok\nok\n1572864 1572863\nok\nok\n${last} ${last - 1}\n`);
});

test("finite field cat:= charges saved slots until the heap credit runs out", () => {
  const { spawnSync } = require("node:child_process");
  // The first peak includes one saved copy. Leave exactly one more
  // element's growth (half of what is free is given out), then no space
  // on the next heap reading.
  const py = [
    "import sys, _capacity, _magma as m",
    "F = m.GF(4)",
    "n = 32768",
    "S = m.MSeq([F.K.gen()] * n, F)",
    "free = n * 48 + 2 * 1024 + m._cat_reserve()",
    "sys._sagebrush_heap_used = lambda: _capacity.heap_figure() - free",
    "m._admit_field_cat(n, n - 1)",
    "free = 0",
    "history = [m._own(S)]",
    "m._admit_field_cat(n + 1, n)",
    "S.append(S[0])",
    "history.append(m._own(S))",
    "try:",
    "    m._admit_field_cat(n + 2, n + 1)",
    "except m.MagmaError as e:",
    "    print(e.what, e.need_bytes, e.limit_bytes)",
  ].join("\n");
  const r = spawnSync(process.execPath, ["--max-old-space-size=512", CLI, "-c", py], { encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, `A concatenation of 32770 finite field entries ${32770 * 48 + 8 * 1024 * 1024} 0\n`);
});
