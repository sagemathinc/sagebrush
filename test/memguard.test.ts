// The memory guards' one message and error type (item D, D1; plan
// plan-d-memory-message r3): lib's _memguard.memory_guard, its TypeScript
// twin, the D1 sites (dense finite-field matrices, general matrices, dense
// polynomial conversion, Magma's collection bound) at their limits, and the reports of Magma and MATLAB.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { libDir } from "../src/compile";
import { R } from "../src/runtime/index";
import { importModule, memoryGuard } from "../src/runtime/modules";
import { getattr, callObj, callKw, isinstance } from "../src/runtime/object";

void R;
const cli = join(__dirname, "..", "src", "cli.js");
const dir = mkdtempSync(join(tmpdir(), "sb-memguard-"));
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

function run(mode: string, code: string, ext: string) {
  const f = join(dir, "t" + Math.random().toString(36).slice(2) + ext);
  writeFileSync(f, code);
  return spawnSync(process.execPath, [cli, mode, f], { encoding: "utf8", timeout: WALL(120000) });
}

test("the TypeScript twin raises lib's class with lib's text and exact sizes, a bigint past 2^53 too", () => {
  const path = importModule("sys").path;
  if (!path.includes(libDir())) path.push(libDir());
  const G = importModule("_memguard");
  const cases: [string, number | bigint, number | bigint, string][] = [
    ["A 20000 x 20000 matrix over GF(7)", 3_200_000_001, 1_000_000_000, "one matrix"],
    ["This list of 10^20 elements", 10n ** 21n, 2n ** 33n, "one list"],
    ["A string", 5, 0, "one string"],
  ];
  for (const [what, need, limit, allowance] of cases) {
    let caught: any = null;
    try {
      memoryGuard(what, need, limit, allowance);
    } catch (e) {
      caught = e;
    }
    assert.ok(caught && isinstance(caught, getattr(G, "SagebrushMemoryError")));
    assert.ok(isinstance(caught, importModule("builtins").MemoryError));
    const norm = (x: any) => (typeof x === "bigint" ? x : BigInt(x));
    assert.equal(norm(getattr(caught, "need_bytes")), norm(need));
    assert.equal(norm(getattr(caught, "limit_bytes")), norm(limit));
    assert.equal(getattr(caught, "what"), what);
    for (const k of ["record", "partial", "checkpoint"]) assert.equal(getattr(caught, k), null);
    const want = callObj(getattr(G, "message"), [what, need, limit, allowance]);
    assert.equal(R.str(caught), want);
    assert.equal(getattr(caught, "fixed"), false);
  }
  // (a fixed limit: the same flag, the same text as lib's)
  let fixed: any = null;
  try {
    memoryGuard("A 100000 x 100000 matrix", 8n * 10n ** 10n, 2 ** 25, "one matrix", true);
  } catch (e) {
    fixed = e;
  }
  assert.ok(fixed && isinstance(fixed, getattr(G, "SagebrushMemoryError")) && getattr(fixed, "fixed") === true);
  assert.equal(R.str(fixed), callKw(getattr(G, "message"), ["A 100000 x 100000 matrix", 8n * 10n ** 10n, 2 ** 25, "one matrix"], ["fixed"], [true]));
  assert.match(R.str(fixed), /^This computation is larger than Sagebrush allows\.\n/);
});

test("each D1 site raises SagebrushMemoryError past its allowance, before anything is built (limit - 1, limit, limit + 1)", () => {
  const r = run("--sage", [
    "import _memguard, _sage_matrix as SM, _sage_ffmat as FM",
    "E = _memguard.SagebrushMemoryError",
    "def guard(f):",
    "    try:",
    "        f()",
    "        return 'admitted'",
    "    except MemoryError as e:",
    "        assert type(e) is E and type(e).__bases__ == (MemoryError,)",
    "        assert (e.record, e.partial, e.checkpoint) == (None, None, None)",
    "        return '%s | %d %d %s %s' % (str(e).splitlines()[1], e.need_bytes, e.limit_bytes, e.allowance_for, e.fixed)",
    // General matrices charge row lists and entries. A zero-row matrix has
    // no lists to allocate, even when the column count is very large.
    "FM._heap_limit = lambda: 4 * 3840",
    "for m, n in [(10, 9), (10, 10), (10, 11), (61, 0), (0, 4194305)]:",
    "    print(guard(lambda: SM._shape(m, n)))",
    // finite-field matrices: the heap share, with a spy on the constructor
    "made = []",
    "init = FM.FFMatrix.__init__",
    "def spy(self, *a, **k):",
    "    made.append(1)",
    "    return init(self, *a, **k)",
    "FM.FFMatrix.__init__ = spy",
    "F = GF(7)",
    "c = FM._entry_cost(F)",
    "FM._heap_limit = lambda: FM._HEAP_SHARE * c * 1000",
    "for m, n in [(10, 99), (10, 100), (10, 101)]:",
    "    del made[:]",
    "    print(guard(lambda: matrix(F, m, n)), len(made))",
    "print(guard(lambda: FM._admit_size(F, 10, 50, 3)))",
    // dense conversion: 32 bytes a coefficient against the memory left, looked at past 2^20 of them
    "import _capacity; _capacity.room = lambda: 32 * (2^20 + 1)",
    "S = PolynomialRing(QQ, 't,w'); R = QQ['t']",
    "print(guard(lambda: R(S.gen(0)^(2^20))))",
    "print(guard(lambda: R(S.gen(0)^(2^20 + 1))))",
    "_capacity.room = lambda: 0",
    "print(guard(lambda: R(S.gen(0)^(2^20 - 1))))",
  ].join("\n") + "\n", ".sage");
  assert.equal(r.stderr, "");
  const lines = r.stdout.split("\n");
  assert.deepEqual(lines.slice(0, 7).map(line => line.split(" | ").at(-1)), [
    "admitted",
    "admitted",
    "4160 3840 one matrix False",
    "3904 3840 one matrix False",
    "admitted",
    "admitted 1",
    "admitted 1",
  ], r.stdout);
  const rest = lines.slice(7);
  // (the heap share: an allowance that grows with memory)
  assert.match(rest[0], /^A 10 x 101 matrix over Finite Field of size 7 needs about .*, but Sagebrush allows about .* for one matrix here\. \| \d+ \d+ one matrix False 0$/);
  const [need, limit] = rest[0].split(" | ")[1].split(" ").map(Number);
  assert.ok(need > limit, rest[0]);
  assert.match(rest[1], /^A 10 x 50 matrix over Finite Field of size 7 with its working space needs about /);
  assert.equal(rest[2], "admitted");
  assert.equal(rest[3], "Converting this polynomial of degree 1048577 to a dense one needs about 34 MB, but Sagebrush allows about 33 MB for one polynomial here. | 33554496 33554464 one polynomial False");
  assert.equal(rest[4], "admitted");
});

test("a polynomial longer than V8's longest list is a MemoryError with any memory, never the end of the process", () => {
  const r = run("--sage", [
    "import _capacity; _capacity.room = lambda: 2^60",
    "R.<x> = ZZ[]",
    "for f in (lambda: x^(2^27 - 1), lambda: x^220000000, lambda: (x + 1).shift(300000000), lambda: (x + 1).reverse(300000000), lambda: R({300000000: 1}), lambda: R(range(300000000))):",
    "    try: f(); print('computed')",
    "    except MemoryError as e: print(e)",
  ].join("\n") + "\n", ".sage");
  assert.equal(r.stderr, "");
  const said = (what: string, n: number) => `${what} needs a list of ${n} coefficients, more than the JavaScript engine's longest (about 2^27 = 134217728). The Python package (pip install sagebrush) has no such limit.`;
  assert.deepEqual(r.stdout.split("\n"), [
    said("A power of degree 134217727 of a polynomial", 134217728),
    said("A power of degree 220000000 of a polynomial", 220000001),
    said("Shifting a polynomial of degree 1 by 300000000", 300000002),
    said("Reversing a polynomial to degree 300000000", 300000001),
    said("Converting a dictionary of degree 300000000 to a dense polynomial", 300000001),
    said("Converting a range to a polynomial of degree 299999999", 300000000), "",
  ]);
});

test("an engine's refusal of memory over the binary wire is a MemoryError, its other errors as before", () => {
  const r = run("--sage", [
    "from _sage_ff import _sbw1_parse",
    "def record(code, text): return b'SBW1er' + int(code).to_bytes(2, 'little') + bytes(8) + len(text).to_bytes(2, 'little') + text.encode()",
    "for e in ((7, \"the call's memory reservation was refused\"), (7, 'a length past the cap'), (8, 'an invariant'), (4, 'a zero modulus')):",
    "    try: _sbw1_parse(record(*e), raising=True)",
    "    except Exception as x: print(type(x).__name__, x)",
  ].join("\n") + "\n", ".sage");
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, [
    "MemoryError Not enough memory for this computation: the engine could not have what it needs.",
    "ValueError a length past the cap", "RuntimeError an invariant", "ValueError a zero modulus", "",
  ].join("\n"));
});

test("matrix allowances name the routes for getting more memory on the command line", () => {
  const r = run("--sage", [
    "import _memguard, _sage_ffmat as FM",
    "print(_memguard.where())",
    "FM._heap_limit = lambda: 4 * 151000",
    "for base, m, n in [(QQ, 10^5, 10^5), (GF(7), 10, 101)]:",
    "    try:",
    "        matrix(base, m, n)",
    "    except _memguard.SagebrushMemoryError as e:",
    "        print(e.fixed, e.need_bytes, e.limit_bytes)",
    "        print(str(e).splitlines()[0])",
    "        print(any('NODE_OPTIONS' in line for line in str(e).splitlines()))",
  ].join("\n") + "\n", ".sage");
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, [
    "cli",
    "False 320006400000 151000",
    "Not enough memory for this computation.",
    "True",
    "False 152510 151000",
    "Not enough memory for this computation.",
    "True",
    "",
  ].join("\n"));
});

test("field vector allocation refuses one byte below its allowance", () => {
  const r = run("--sage", [
    "import _sage_ffmat as FM",
    "from _memguard import SagebrushMemoryError",
    "for make, need in [(lambda: [0, 1], 302), (lambda: iter([0, 1]), 604)]:",
    "    for cap in (151, need - 1, need):",
    "        FM._heap_limit = lambda: 4 * cap",
    "        try:",
    "            print(vector(GF(7), make()), cap)",
    "        except SagebrushMemoryError as e:",
    "            print(type(e).__name__, e.need_bytes, e.limit_bytes, e.fixed)",
  ].join("\n") + "\n", ".sage");
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, "SagebrushMemoryError 302 151 False\nSagebrushMemoryError 302 301 False\n(0, 1) 302\n" +
    "SagebrushMemoryError 302 151 False\nSagebrushMemoryError 604 603 False\n(0, 1) 604\n");
});

test("Magma reports a memory guard's refusal as a runtime error in the guard's words, never as 'not supported yet', and its error keeps the six fields", () => {
  const r = spawnSync(process.execPath, [cli, "--magma"], {
    input: "T := [ <x, y> : x, y in [1..3000] ];\n\"end\";\n", encoding: "utf8", timeout: WALL(120000),
  });
  assert.equal(r.stderr, "");
  const out = r.stdout;
  assert.doesNotMatch(out, /not supported yet/);
  // (an ordinary heap: the bound is the 10^6 ceiling, a fixed limit)
  assert.match(out, /Runtime error: This computation is larger than Sagebrush allows\.\nA collection of more than 1000000 elements needs about 1\.1 GB, but Sagebrush has\s+a\s+fixed\s+limit\s+of\s+about\s+1\.0 GB for one collection\.\nThis limit is the same whatever memory there is: more memory or a larger\nmachine won't help\.\n/);
  assert.doesNotMatch(out, /To run it with more memory/);
  assert.match(out, /\nend\n$/);
  const f = run("--sage", [
    "import _magma, _memguard",
    "e = _magma._collect_refusal()",
    "print(type(e).__name__, e.what, e.need_bytes == (_magma._COLLECT_MAX + 1) * 1024, e.limit_bytes == _magma._COLLECT_MAX * 1024, e.allowance_for, e.record, e.partial, e.checkpoint, e.fixed)",
    // (D0's record beside them: the memory observed free, which decided nothing)
    "import _capacity; print(type(e.capacity) is dict and sorted(e.capacity) == sorted(_capacity.capacity()))",
    // (below the ceiling, a bound the heap sets: the routes to more memory)
    "_magma._COLLECT_MAX = 37000; e = _magma._collect_refusal()",
    "print(e.fixed, str(e).splitlines()[0], 'To run it with more memory:' in str(e))",
    "p = object(); g = _magma._memory_error(_memguard.memory_guard('X', 2, 1, 'y', partial=p, checkpoint=p))",
    "print(g.partial is p, g.checkpoint is p)",
    // (a lib guard's own error, reached from Magma code: the guard's words
    // in Magma's layout, not \"not supported yet\")
    "_magma._src[2] = 'session'",
    "_magma._report(_memguard.memory_guard('A 100000 x 100000 matrix', 8 * 10**10, 2**25, 'one matrix'), 0, 0)",
  ].join("\n") + "\n", ".sage");
  assert.equal(f.stderr, "");
  assert.match(f.stdout, /^MagmaError A collection of more than 1000000 elements True True one collection None None None True\nTrue\nFalse Not enough memory for this computation\. True\nTrue True\n\n>> \n  \^\nRuntime error: Not enough memory for this computation\.\nA 100000 x 100000 matrix needs about 80 GB, but Sagebrush allows about 33 MB for\s+one\s+matrix here\.\nTo run it with more memory:\n/);
  assert.doesNotMatch(f.stdout, /not supported yet/);
});

test("nested Magma sequence comparisons propagate the original memory guard error", () => {
  const r = run("--sage", [
    "import _magma as m",
    "refusal = m._collect_refusal()",
    "class Element:",
    "    def __eq__(self, other):",
    "        raise refusal",
    "try:",
    "    print(m._eq(m.MSeq([Element()]), m.MSeq([Element()])))",
    "except m.MagmaError as e:",
    "    print(type(e) is m.MagmaError, e is refusal)",
    "print(m._cmpeq(1, '1'))",
  ].join("\n") + "\n", ".sage");
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, "True True\nFalse\n");
});

test("MATLAB's error report keeps a memory guard's words; other MemoryErrors stay MATLAB's 'Out of memory.'", () => {
  const r = run("--sage", [
    "import _matlab, _memguard",
    "print(_matlab._message(_memguard.memory_guard('A 10 x 11 matrix', 880, 800, 'one matrix')).splitlines()[:2])",
    "print(_matlab._message(MemoryError()))",
  ].join("\n") + "\n", ".sage");
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, "['Not enough memory for this computation.', 'A 10 x 11 matrix needs about 880 bytes, but Sagebrush allows about 800 bytes for one matrix here.']\nOut of memory.\n");
});

// Pseudo-division (pseudo_quo_rem) over QQ and over a number field: the coefficients of d^e a = Q b + R grow by all
// of b's denominators at every step (their lcm, not one coefficient's), and over K by the reduction modulo K's
// integral monic model as well.  A first run measures the quotient and remainder (8-byte slots per rational
// coordinate, as _coeffs_admit counts them); with the allowance just below that, the second is refused before any
// step.
for (const [what, setup] of [
  ["over QQ, b's denominators distinct primes", ["x = polygen(QQ, 'x')", "ps = primes_first_n(30)", "b = sum(x^j / ps[j] for j in range(30))", "a = sum((j + 1) * x^j for j in range(60))", "coords = lambda c: [c]"]],
  ["by a longer divisor over QQ (d^e, e < 0)", ["a = polygen(QQ, 'x')", "b = 2*a^1026 + 1", "coords = lambda c: [c]"]],
  ["by a longer divisor over a number field (d^e, e < 0)", ["t = polygen(QQ, 't')", "K.<g> = NumberField(t^2 - (2^32 + 15))", "a = polygen(K, 'z')", "b = g*a^1026 + 1", "coords = lambda c: list(c._c)"]],
  ["over a number field of a 33-bit defining polynomial", ["t = polygen(QQ, 't')", "K.<g> = NumberField(t^2 - (2^32 + 15))", "z = polygen(K, 'z')", "b = sum((g + j) * z^j for j in range(6))", "a = sum((2 + g * (j + 1)) * z^j for j in range(30))", "coords = lambda c: list(c._c)"]],
] as [string, string[]][]) {
  test(`pseudo-division ${what} is admitted at its output's real size`, () => {
    const r = run("--sage", [
      "import _capacity",
      "from fractions import Fraction as F",
      ...setup,
      "Q, R = a.pseudo_quo_rem(b)",
      "bits = lambda t: F(t).numerator.bit_length() + F(t).denominator.bit_length()",
      "slots = sum(2 + bits(t) // 64 for c in list(Q) + list(R) for t in coords(c))",
      "_capacity.heap_figure = lambda: 4 * 8 * (slots - 1)",
      "try:",
      "    a.pseudo_quo_rem(b)",
      "    print('admitted')",
      "except MemoryError as e:",
      "    print(type(e).__name__, e.allowance_for, e.limit_bytes == 8 * (slots - 1))",
    ].join("\n") + "\n", ".sage");
    assert.equal(r.stderr, "");
    assert.equal(r.stdout, "SagebrushMemoryError one polynomial True\n");
  });
}

// Interpolation (lagrange_polynomial) over QQ: the count of coefficients is small, their size is not (x's spread
// apart: the denominators grow with every divided difference, or every row of Neville's).  The guard admits the
// live coefficients' real size after every step; a first run records the largest, and with the allowance just below
// it the second is refused at that step.
for (const alg of ["divided_difference", "neville"]) {
  test(`lagrange_polynomial (${alg}) admits its coefficients' real size at every step`, () => {
    const r = run("--sage", [
      "import _capacity, _sage_polyops as P",
      "peak = [0]",
      "_adm = P._coeffs_admit",
      "def adm(n, what):",
      "    peak[0] = max(peak[0], n)",
      "    _adm(n, what)",
      "P._coeffs_admit = adm",
      "R = QQ['x']",
      "pts = [(next_prime(10^6 * i), i) for i in range(25)]",
      `R.lagrange_polynomial(pts, algorithm='${alg}')`,
      "P._coeffs_admit = _adm",
      // (past the count admitted first: the steps' checks are the ones that refuse)
      `print(peak[0] > 2 * ${alg === "neville" ? "2 * 25 * 26" : "2 * 2 * 25"})`,
      "_capacity.heap_figure = lambda: 4 * 8 * (peak[0] - 1)",
      "try:",
      `    R.lagrange_polynomial(pts, algorithm='${alg}')`,
      "    print('admitted')",
      "except MemoryError as e:",
      "    print(type(e).__name__, e.allowance_for)",
    ].join("\n") + "\n", ".sage");
    assert.equal(r.stderr, "");
    assert.equal(r.stdout, "True\nSagebrushMemoryError one polynomial\n");
  });
}

// The tall integer Hermite transformation (hermite_form(transformation=True), _hnf_pairs): Sage's pairwise steps
// grow the pivot row and the row it meets at every step while a column's gcd shrinks slowly, as in a column of
// P / p_i (P the product of 16 primes of 64 bits), whose entries grow about 15-fold within the column.  The guard
// keeps a running total and refuses at the step that passes the allowance: its need just past the limit, not
// the column's end.
test("the tall integer Hermite transformation is admitted at every pairwise step, not once a column", () => {
  const r = run("--sage", [
    "import _capacity",
    "ps = [next_prime(2^63 + 1000*i) for i in range(16)]",
    "P = prod(ps)",
    "A = matrix(ZZ, [[P // p, i] for i, p in enumerate(ps)])",
    "start = sum(2 * (x.bit_length() // 8) + 32 for row in A.augment(identity_matrix(ZZ, 16)).rows() for x in row)",
    "_capacity.heap_figure = lambda: 4 * 3 * start",
    "try:",
    "    A.hermite_form(transformation=True)",
    "    print('admitted')",
    "except MemoryError as e:",
    "    print(type(e).__name__, e.allowance_for, e.need_bytes <= 2 * e.limit_bytes, e.limit_bytes == 3 * start)",
  ].join("\n") + "\n", ".sage");
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, "SagebrushMemoryError one matrix True True\n");
});

// ...and the back-substitution after the loop, which reduces the rows above each pivot into [0, pivot): their U
// part grows with every pivot, so with many columns (8 x 5, columns of P / p_i over 16-bit primes) it passes the
// running total the loop reached.  A first run records both phases' peaks (the loop's steps touch two rows, the
// back-substitution's one); with the heap figure just above the loop's peak, the second is refused there.
test("the tall integer Hermite transformation's back-substitution is admitted too", () => {
  const r = run("--sage", [
    "import _capacity, sys",
    "rows = 8; cols = 5",
    "ps = [[next_prime(2^15 + 97*(j*rows + i)) for i in range(rows)] for j in range(cols)]",
    "A = matrix(ZZ, [[prod(ps[j]) // ps[j][i] for j in range(cols)] for i in range(rows)])",
    "Adm = sys.modules['_sage_matrix']._HnfPairsAdmit",
    "peaks = {1: 0, 2: 0}",
    "_step = Adm.step",
    "def step(self, old, new):",
    "    _step(self, old, new)",
    "    peaks[len(old)] = max(peaks[len(old)], self.need)",
    "Adm.step = step",
    "H, U = A.hermite_form(transformation=True)",
    "Adm.step = _step",
    "print(U*A == H, peaks[1] > peaks[2] * 11 // 10)",
    "limit = peaks[2] * 21 // 20",
    "_capacity.heap_figure = lambda: 4 * limit",
    "try:",
    "    A.hermite_form(transformation=True)",
    "    print('admitted')",
    "except MemoryError as e:",
    "    print(type(e).__name__, e.allowance_for)",
  ].join("\n") + "\n", ".sage");
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, "True True\nSagebrushMemoryError one matrix\n");
});
