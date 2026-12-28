// Magma rows: R<x, ...> := value (AssignNames and Name, #1708). magma-tests/test_stdin_assign_names pins the forms
// Sagebrush gives as Magma does; these rows pin what stays a refusal where Sagebrush can't name the value.
import { test, assert, WALL, CLI } from "./_shared";

// (the time R<x> := value takes against a baseline, the same sequence made with no names, #[...] (an assignment
// A := ... would copy it, and abort where the named run doesn't in a small heap): 4000 holds of a shared
// sequence, typed once for AssignNames' error, add next to nothing, where typing it each time took 22-26 s
// against 3-6 s (#5453); a ratio, not a deadline, since SAGEBRUSH_TIME_SCALE stretches a deadline in CI.
// The count of scans, below, is the exact check; this one is the whole run's.
// A run over twice its baseline is timed again once, so that one stalled run is not taken for the slowdown.)
function namedAgainstBaseline(src: string) {
  const { spawnSync } = require("node:child_process");
  const run = (input: string) => {
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(30000) });
    return { r, ms: Date.now() - t0 };
  };
  const base = src.replace("A<x> := ", "#");
  assert.notEqual(base, src);
  let named = run(src), plain = run(base);
  if (named.ms > 2 * plain.ms) {
    named = run(src);
    plain = run(base);
  }
  assert.equal(plain.r.status, 0, plain.r.stderr);
  assert.match(plain.r.stdout, /after\n$/);
  assert.ok(named.ms <= 2 * plain.ms, `R<x> := value took ${named.ms} ms, its baseline with no names ${plain.ms} ms`);
  return named.r;
}

test("a value with no Magma type in Sagebrush keeps its refusal, never AssignNames' Bad argument types (a rational function)", () => {
  // (Magma 2.18-5 takes a<t> := 1/x; without a word, as it takes a polynomial; Sagebrush's rational function over Q
  // has no Magma type, so it is refused as before, not called a UserProgram)
  const { spawnSync } = require("node:child_process");
  const src = "P<x> := PolynomialRing(Rationals());\na<t> := 1/x;\nb<t> := x/(x+1);\nf<t> := func< y | y >;\nprint \"after\";\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  const errors = r.stdout.split("\n").filter((l: string) => /error/.test(l));
  assert.deepEqual(errors, [
    "Runtime error: generators of this structure (its .i) are not supported yet",
    "Runtime error: generators of this structure (its .i) are not supported yet",
    "Runtime error in 'AssignNames': Bad argument types",
  ]);
  assert.match(r.stdout, /Argument types given: UserProgram ~, SeqEnum\[MonStgElt\]\n/);
  assert.match(r.stdout, /after\n$/);
});

test("a sequence holding one shared inner sequence many times is typed once for AssignNames' error, not once per hold", () => {
  // (Codex on #5156: 4000 holds of a 600-string sequence; master reported its refusal and went on in about 3 s)
  const src = 'S := ["item" : i in [1..600]];\nprint "before";\nA<x> := [S : j in [1..4000]];\nprint "after";\n';
  const r = namedAgainstBaseline(src);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^before\n/);
  assert.match(r.stdout, /Runtime error in 'AssignNames': Bad argument types\nArgument types given: SeqEnum\[SeqEnum\[MonStgElt\]\] ~, SeqEnum\[MonStgElt\]\n/);
  assert.match(r.stdout, /after\n$/);
});

test("a shared inner sequence one level deeper, [[S] : ...], is typed once too: the AssignNames error comes as quickly as master's refusal", () => {
  // (Codex on #5156: each element a new one-element sequence holding the shared S; master went on in about 5 s)
  const src = 'S := ["item" : i in [1..600]];\nprint "before";\nA<x> := [[S] : j in [1..4000]];\nprint "after";\n';
  const r = namedAgainstBaseline(src);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Runtime error in 'AssignNames': Bad argument types\nArgument types given: SeqEnum\[SeqEnum\[SeqEnum\[MonStgElt\]\]\] ~, SeqEnum\[MonStgElt\]\n/);
  assert.match(r.stdout, /after\n$/);
});

test("a sequence of numbers or strings only is asked for finite fields' elements by its members' types, any other member by member", () => {
  // (walking the shared S of the test above, once for each [S], was half its time.  One element anywhere, or a declared
  // field, is still found, and the members are counted as before)
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const { spawnSync } = require("node:child_process");
  const f = join(mkdtempSync(join(tmpdir(), "magma-plain-rows-")), "rows.py");
  writeFileSync(f, [
    "import _magma as m",
    "F = m._sa.GF(5); g = F(2)",
    "def scan(row):",
    "    nodes, fields, counts, _ = m._ff_nest_scan([row], {})",
    "    return nodes, len(fields), sum(counts.values())",
    "print(m._ff_plain([1] * 600), m._ff_plain(['a', 1, True, m._sa.QQ(1) / 2]), m._ff_plain([1] * 599 + [g]), m._ff_plain([1, m.MSeq([g])]))",
    "for row in ([1] * 600, ['a'] * 600, [1] * 599 + [g], [g] + [1] * 599, [1] * 599 + [m.MSeq([g])]):",
    "    print(scan(m.MSeq(row)))",
    "print(scan(m.MSeq([1] * 600, m._ffwrap(F))))",
    "",
  ].join("\n"));
  const r = spawnSync(process.execPath, [CLI, f], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout, "True True False False\n(601, 0, 0)\n(601, 0, 0)\n(601, 1, 1)\n(601, 1, 1)\n(602, 1, 1)\n(601, 1, 0)\n", r.stderr);
});

test("a row shared many times in nested sequences is walked once for finite fields' elements, and counted for each use", () => {
  // (a count of walks, not a time: [A : j in [1..3000]] with A of 1500 rows walked every use, 4.5 million nodes)
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const { spawnSync } = require("node:child_process");
  const f = join(mkdtempSync(join(tmpdir(), "magma-shared-rows-")), "rows.py");
  writeFileSync(f, [
    "import _magma as m",
    "g = m._sa.GF(4, 'a').gen()",
    "walks = 0",
    "walk = m._ff_walk",
    "def counted(x):",
    "    global walks",
    "    walks += 1",
    "    return walk(x)",
    "m._ff_walk = counted",
    "for row in ([1.5], [g], [g, 1]):",
    "    A = m.MSeq([m.MSeq(list(row)) for _ in range(20)])",
    "    walks = 0",
    "    nodes, fields, counts, _ = m._ff_nest_scan([A] * 1000, {})",
    "    print(walks, nodes, sum(counts.values()))",
    "    walks = 0",
    "    nodes, fields, counts, _ = m._ff_nest_scan([m.MTuple([A, A])] * 1000, {})",
    "    print(walks, nodes, sorted(counts.values()))",
    "deep = m.MSeq([g] * 9)",
    "for _ in range(m._NEST_MAX - 1): deep = m.MSeq([deep, deep])",
    "print(len(m._ff_nest_scan([deep], {})[1]))",
    "tall = m.MSeq([g])",
    "for _ in range(m._NEST_MAX - 1): tall = m.MSeq([tall] + [1] * 9)",
    "print(m._ff_nest_scan([tall, tall], {})[0])",
    "try:",
    "    m._ff_nest_scan([tall, m.MSeq([tall])], {})",
    "except m.MagmaError as e:",
    "    print(e)",
    "",
  ].join("\n"));
  const r = spawnSync(process.execPath, [CLI, f], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout, [
    "21 41000 0", "42 83000 []", "21 41000 20000", "42 83000 [20000, 20000]", "21 61000 20000", "42 123000 [20000, 20000]",
    "1", "1984", "a value nested more than 100 deep is not supported yet", ""].join("\n"), r.stderr);
});

test("a shared row met past the collection bound is walked member by member as far as the bound, and a plain one is read once", () => {
  // (a row's kept count taken whole there gave 123392 nodes for 122881, and a depth the scan never comes to was refused)
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const { spawnSync } = require("node:child_process");
  const f = join(mkdtempSync(join(tmpdir(), "magma-shared-bound-")), "bound.py");
  writeFileSync(f, [
    "import _magma as m",
    "g = m._sa.GF(4, 'a').gen()",
    "plain = m._ff_plain",
    "reads = 0",
    "def counted(x):",
    "    global reads",
    "    reads += 1",
    "    return plain(x)",
    "m._ff_plain = counted",
    "S = m.MSeq(['item'] * 600)",
    "for xs in ([S] * 4000, [m.MSeq([S]) for _ in range(4000)]):",
    "    reads = 0",
    "    print(m._ff_nest_scan(xs, {})[0], reads)",
    "m._COLLECT_MAX = 122880",
    "for v in (g, 1):",
    "    S = m.MSeq([v] * 1023)",
    "    nodes, fields, counts, _ = m._ff_nest_scan([m.MSeq([v] * 511)] + [S] * 120, {})",
    "    print(nodes, sum(counts.values()))",
    "D = m.MSeq([1])",
    "for _ in range(97): D = m.MSeq([D])",
    "A = m.MSeq([1, 'a', 2] * 30000 + [D])",
    "print(m._ff_nest_scan([A, m.MSeq([m.MSeq([A])])], {})[0])",
    "",
  ].join("\n"));
  const r = spawnSync(process.execPath, [CLI, f], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout, "2404000 1\n2408000 1\n122881 122759\n122881 0\n122881\n", r.stderr);
});

test("AssignNames' error scans a sequence held many times once, at any depth: a count, not a time (#5453)", () => {
  // (a rescan of the shared S per hold costs a fraction of a second, lost in a run's start; S counts its scans)
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const { spawnSync } = require("node:child_process");
  const f = join(mkdtempSync(join(tmpdir(), "magma-assign-names-")), "scans.py");
  writeFileSync(f, [
    "import _magma as m",
    "class Counted(m.MSeq):",
    "    __slots__ = ()",
    "    scans = 0",
    "    def __iter__(self):",
    "        Counted.scans += 1",
    "        return m.MSeq.__iter__(self)",
    "for depth, holds, n in ((1, 4000, 600), (2, 4000, 600), (2, 3, 2)):",
    "    S = Counted(['item'] * n)",
    "    A = m.MSeq([S if depth == 1 else m.MSeq([S]) for _ in range(holds)])",
    "    Counted.scans = 0",
    "    try:",
    "        m._assign_gen_names(A, ['x'])",
    "        print('no error')",
    "    except m.MagmaError as e:",
    "        print(str(e).splitlines()[-1], Counted.scans)",
    "",
  ].join("\n"));
  const r = spawnSync(process.execPath, [CLI, f], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout, [
    "Argument types given: SeqEnum[SeqEnum[MonStgElt]] ~, SeqEnum[MonStgElt] 1",
    "Argument types given: SeqEnum[SeqEnum[SeqEnum[MonStgElt]]] ~, SeqEnum[MonStgElt] 1",
    "Argument types given: SeqEnum[SeqEnum[SeqEnum[MonStgElt]]] ~, SeqEnum[MonStgElt] 1",
    "",
  ].join("\n"), r.stderr);
});
