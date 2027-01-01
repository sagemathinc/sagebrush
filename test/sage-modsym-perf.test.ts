// Check the cold basis and polynomial first, then time arithmetic on fresh
// spaces with the lazy modules loaded.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const cli = (...args: string[]) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8", maxBuffer: 1 << 24 });

// A time is measured beside a fixed loop run just before and just after it, some 10 to 16 ms on an idle machine: on a busy
// one both take longer. timed(f) gives f's value, its milliseconds and the faster loop's: what slows only one of the two
// loops isn't there the whole time.
const TIMED = [
  "import time",
  "def loop():",
  "    t = time.time(); d = {}",
  "    for i in range(75000): d[i % 997] = d.get(i % 997, 0) + i*i % 7",
  "    return time.time() - t",
  "def timed(f):",
  "    before = loop(); t = time.time(); x = f(); t = time.time() - t",
  "    return x, round(1000*t, 3), round(1000*min(before, loop()), 3)",
];
type Time = { what: string; ms: number; loop: number; limit: number };
/** Whether a time is under its limit. The limit holds as it is until the loop takes 20 ms, twice an idle machine's; from
 * there it grows with the loop, to four times at most. So a slowdown to more than the limit fails on an idle machine, and
 * on a busy one that slows the work and the loop alike. */
const under = (r: Time) => r.ms < r.limit * Math.min(4, Math.max(1, r.loop / 20));
/** Each time under its limit. What is too slow is measured again, up to four times in all, and fails when it is so each time. */
function inTime(measure: () => Time[]) {
  let late: string[] = [];
  const said: string[] = [];
  for (let i = 0; i < 4 && (i === 0 || late.length); i++) {
    const slow = measure().filter(r => !under(r));
    late = slow.map(r => r.what).filter(w => i === 0 || late.includes(w));
    said.push(slow.map(r => `${r.what} took ${r.ms} ms, the loop ${r.loop} ms`).join(", "));
  }
  assert.ok(!late.length, `slower each time: ${late.join(", ")} (${said.join("; ")})`);
}
/** the limit of the first expansion of weight 2 and level 389, some 150 ms */
const EXPAND_389 = 750;

test("the time limits: a slowdown that stays is refused, idle or busy; a busy machine alone is not", () => {
  const expand = (ms: number, loop: number) => under({ what: "", limit: EXPAND_389, ms, loop });
  // (measured with 0.8 s added to the expansion: 1040.9 ms beside a loop of 16.2)
  assert.deepEqual([expand(1040.9, 16.155), expand(889, 16), expand(192, 16)], [false, false, true]);
  // (the work and the loop slowed alike, up to 20 times)
  for (const busy of [1, 1.5, 2, 3, 5, 10, 20]) assert.deepEqual([expand(142 * busy, 10 * busy), expand(942 * busy, 10 * busy)], [true, false], `${busy} times slower`);
  // The same with a real slowdown in each expansion, of more than four times the limit: that is refused whatever the loop
  // takes (80 of the loops were let through where the machine was busy just before and just after them: CI, Dec 27 2026).
  const code = [
    ...TIMED,
    "def slow():",
    "    t = time.time()",
    `    while time.time() - t < ${(4 * EXPAND_389 + 50) / 1000}: loop()`,
    "a = CuspForms(389).basis()",
    "x, *t = timed(lambda: (a[0].q_expansion(34), slow())); print(*t)",
  ].join("\n");
  let runs = 0;
  assert.throws(() => inTime(() => {
    runs++;
    const [ms, loop] = cli("--sage", "-c", code).trim().split(" ").map(Number);
    return [{ what: "expand 389", limit: EXPAND_389, ms, loop }];
  }), /slower each time: expand 389/);
  assert.equal(runs, 4);
});

test("modular symbols: signed relations, rational coordinates and proven polynomials", () => {
  // Sage 10.10. T_3 at level 13 needs denominators and is immutable. At level 2, U_2
  // must not use the good-prime Eisenstein factor.
  const code = [
    "m = ModularSymbols(7, 6, sign=-1)",
    "print(m.basis())",
    "print(m.hecke_matrix(2).list())",
    "m = ModularSymbols(13, 4, sign=-1)",
    "a = m.hecke_matrix(3)",
    "print(a.list())",
    // Immutable, as in Sage: assignment raises and the matrix hashes.
    "try:",
    "    a[0, 2] = 0",
    "except ValueError:",
    "    print('immutable', a.is_immutable(), hash(a) == hash(m.hecke_matrix(3)), m.cuspidal_submodule().hecke_matrix(3).is_immutable(), m.T(3).matrix().is_immutable())",
    "print(m.hecke_matrix(3)[0, 2])",
    // A failed proof must not populate the polynomial cache.
    "from _sagebrush_lib import modsym",
    "m = ModularSymbols(37)",
    "saved = modsym.charpoly_exact",
    "def unproven(n, q):",
    "    result = saved(n, q)",
    "    result['status'] = 'inconsistent'",
    "    return result",
    "modsym.charpoly_exact = unproven",
    "try:",
    "    print(m.T(2).charpoly())",
    "except ArithmeticError:",
    "    print('refused', 2 in m._polys)",
    "modsym.charpoly_exact = saved",
    "print(m.T(2).charpoly().list())",
    "for n, s in [(11, -1), (23, 1), (2, 0)]:",
    "    print(ModularSymbols(n, 2, sign=s).T(2).charpoly().list())",
  ].join("\n");
  assert.deepEqual(cli("--sage", "-c", code).trim().split("\n"), [
    "([X^4,(1,1)], [X^4,(1,4)], [X^4,(1,5)])",
    "[10, 16, 0, -8, -1, -7, -20, -16, -10]",
    "[17, -32, 37/2, 18, -31, 31/2, 24, -32, 12]",
    "immutable True True True True",
    "37/2",
    "refused False",
    "[0, 0, -12, -8, 1, 1]",
    "[2, 1]",
    "[3, -4, -2, 1]",
    "[-1, 1]",
  ]);
});

test("modular symbols: first basis, cached basis, matrix and characteristic polynomial", () => {
  const code = [
    ...TIMED,
    "w = ModularSymbols(389); print(*timed(lambda: w.basis())[1:])",
    "m = ModularSymbols(389); f, *t = timed(lambda: m.T(2).charpoly())",
    "print(f.degree(), *t)",
    "w = ModularSymbols(11); w.hecke_matrix(2)",
    "for n, k in [(389, 2), (210, 4)]:",
    "    m = ModularSymbols(n, k)",
    "    b, *t = timed(lambda: m.basis()); b2, *u = timed(lambda: m.basis()); h, *v = timed(lambda: m.hecke_matrix(2))",
    "    print(len(b), b2 is b, h.nrows(), *t, *u, *v)",
  ].join("\n");
  inTime(() => {
    const rows = cli("--sage", "-c", code).trim().split("\n").map(row => row.split(" "));
    const [cold, poly, ...spaces] = rows;
    assert.equal(rows.length, 4);
    assert.equal(poly[0], "65");
    assert.deepEqual(spaces.map(r => r.slice(0, 3)), [["65", "True", "65"], ["288", "True", "288"]]);
    const time = (what: string, limit: number, [ms, loop]: string[]): Time => ({ what, limit, ms: Number(ms), loop: Number(loop) });
    return [
      time("cold basis()", 900, cold),
      time("charpoly()", 150, poly.slice(1)),
      ...[[65, 180, 200], [288, 1200, 1800]].flatMap(([dim, basisMs, matrixMs], i) => [
        time(`dim ${dim} first basis()`, basisMs, spaces[i].slice(3)),
        time(`dim ${dim} repeated basis()`, 10, spaces[i].slice(5)),
        time(`dim ${dim} hecke_matrix(2)`, matrixMs, spaces[i].slice(7)),
      ]),
    ];
  });
});

test("plus boundary, new and old forms, and a nongenerating Hecke vector", () => {
  // Sage 10.10. At 37 the first single symbol misses an eigenspace.
  // Check the retry without letting the trace fallback hide a failure.
  const code = [
    "import _sage_modular as md, _sage_modsym as ms",
    "saved = md._mf.newforms",
    "def no_trace(*args, **kw):",
    "    raise AssertionError('unexpected trace fallback')",
    "md._mf.newforms = no_trace",
    "print([str(f) for f in CuspForms(37).q_expansion_basis(8)])",
    // Old forms present: take the symbol route at any orbit size.
    "md._SYMBOL_ORBIT = 1",
    "print([str(f) for f in CuspForms(25,4).new_subspace().q_expansion_basis(8)])",
    "print([str(f) for f in CuspForms(54).new_subspace().q_expansion_basis(8)])",
    "md._SYMBOL_ORBIT = 9",
    "md._mf.newforms = saved",
    "print([str(f) for f in CuspForms(54).q_expansion_basis(8)])",
    "print(ModularSymbols(33, sign=1, sagemath_basis=True).cuspidal_submodule().hecke_matrix(2).list())",
    "print(ModularSymbols(1,24,sign=1).cuspidal_submodule().hecke_matrix(2).list())",
    // Refuse before allocating the images.
    "ch = ms._Charge('test')",
    "sp = ms.Space(43, 2, 1)",
    "ch.limit = ch.used + 1",
    "with ms._Charging(ch):",
    "    try:",
    "        ms._merel_images(sp, {1: ms._Fr(1)}, 100)",
    "    except MemoryError as e:",
    "        print(type(e).__name__, e.need_bytes > e.limit_bytes)",
    // Force both attempts to have rank zero. The fallback must be exact.
    "saved = ms._merel_images",
    "ms._merel_images = lambda sp, v, p: [[ms._Fr(0)]*sp.dimension() for j in range(p-1)]",
    "print(CuspForms(43).q_expansion_basis(8)[1])",
    "ms._merel_images = saved",
  ].join("\n");
  assert.deepEqual(cli("--sage", "-c", code).trim().split("\n"), [
    "['q + q^3 - 2*q^4 - q^7 + O(q^8)', 'q^2 + 2*q^3 - 2*q^4 + q^5 - 3*q^6 + O(q^8)']",
    "['q - 7*q^4 + 7*q^6 + O(q^8)', 'q^2 + 7/2*q^4 - 7/2*q^6 - q^7 + O(q^8)', 'q^3 - 1/2*q^4 + 1/2*q^6 + q^7 + O(q^8)']",
    "['q + q^4 - q^7 + O(q^8)', 'q^2 - 3*q^5 + O(q^8)']",
    "['q - q^7 + O(q^8)', 'q^2 + O(q^8)', 'q^4 + O(q^8)', 'q^5 + O(q^8)']",
    "[-1, 0, 2, 1, -2, 2, 1, 0, 0]",
    "[717504, 1416492/19, -6894720, -716424]",
    "SagebrushMemoryError True",
    "q^2 - 1/2*q^4 + q^5 - 3/2*q^6 + O(q^8)",
  ]);
});

test("composite and large levels stay within a 512 MB allowance", () => {
  // Sage 10.10. Repeated denominators in a row count once, through their
  // LCM: summing them reserved 4.4 GB at level 778.
  const code = [
    "import _sage_modsym as ms",
    "ch = ms._Charge('test')",
    "ch.limit = ch.used + 512 * 2**20",
    "with ms._Charging(ch):",
    "    for N in [778, 997]:",
    "        b = CuspForms(N).q_expansion_basis(6)",
    "        print(N, len(b), b[4], b[5])",
  ].join("\n");
  assert.deepEqual(cli("--sage", "-c", code).trim().split("\n"), [
    "778 96 q^5 + O(q^6) O(q^6)",
    "997 82 q^5 + O(q^6) O(q^6)",
  ]);
});

test("levels with old forms are no slower than the trace route", () => {
  // The trace route alone is the previous algorithm. Best of three runs
  // each, on fresh caches and in turns, so that work beside them that ends
  // halfway doesn't slow one route alone; allow 50% and 0.2 s for busy shared
  // runners, which still fails if the symbol route becomes several times slower.
  const code = [
    "import time, _sage_modular as md, _sage_modsym as ms",
    "sb = ms._symbol_basis",
    "def best(N):",
    "    out, dim = {True: [], False: []}, {}",
    "    for i in range(3):",
    "        for sym in [True, False]:",
    "            md._NEWROWS.clear(); md._QBASIS.clear()",
    "            ms._symbol_basis = sb if sym else (lambda *a, **kw: None)",
    "            t = time.time(); b = CuspForms(N).q_expansion_basis(6); out[sym].append(time.time() - t)",
    "            dim[sym] = len(b)",
    "    ms._symbol_basis = sb",
    "    return dim[True], min(out[True]), min(out[False])",
    "for N in [390, 512]:",
    "    print(N, *best(N))",
  ].join("\n");
  const rows = cli("--sage", "-c", code).trim().split("\n");
  for (const [row, [level, dim]] of rows.map((r, i) => [r, [[390, 77], [512, 49]][i]] as const)) {
    const [n, d, now, before] = row.split(" ").map(Number);
    assert.deepEqual([n, d], [level, dim]);
    assert.ok(now <= 1.5 * before + 0.2, `level ${level}: ${now} s against ${before} s on the trace route`);
  }
});

test("first cusp bases, expansions and plus cuspidal submodule", () => {
  const code = [
    ...TIMED,
    "CuspForms(17).basis(); CuspForms(17).q_expansion_basis(10)",
    "ModularSymbols(17, sign=1).cuspidal_submodule(); CuspForms(17).hecke_polynomial(3)",
    "def measure(f):",
    "    x, *t = timed(f); print(*t); return x",
    "a = measure(lambda: CuspForms(389).basis())",
    "b = measure(lambda: CuspForms(1,24).basis())",
    "q = measure(lambda: CuspForms(11).q_expansion_basis(300))[0]",
    "d = measure(lambda: ModularSymbols(389,sign=1).cuspidal_submodule().dimension())",
    "h = measure(lambda: CuspForms(Gamma0(100),2).hecke_polynomial(3))",
    "r = measure(lambda: a[0].q_expansion(34))",
    "s = measure(lambda: b[1].q_expansion(6))",
    "print(len(a), len(b), d, [q[j] for j in [11,97,121,289,299]])",
    "print(h); print(r); print(s)",
    // A basis is coordinate vectors: building it computes no q-expansion.
    // Checked directly, so the timing rows need not catch an eager basis.
    "import _sage_modular as md",
    "saved = md._qbasis",
    "def no_rows(*args, **kw):",
    "    raise AssertionError('basis() computed q-expansions')",
    "md._qbasis = no_rows",
    "print('lazy', len(CuspForms(1, 36).basis()), len(CuspForms(389, 4).basis()))",
    "md._qbasis = saved",
  ].join("\n");
  const labels = ["basis 389", "basis weight 24", "precision 300", "cuspidal 389", "T3", "expand 389", "expand weight 24"];
  // (an eager basis is caught by the "lazy" row instead)
  const limits = [90, 36, 150, 360, 180, EXPAND_389, 120];
  inTime(() => {
    const rows = cli("--sage", "-c", code).trim().split("\n");
    const times = rows.splice(0, 7).map(row => row.split(" ").map(Number));
    assert.deepEqual(rows, [
      "32 2 32 [1, -7, 1, -13, -4]",
      "x^7 + 2*x^6 - 6*x^5 - 12*x^4 + 9*x^3 + 18*x^2 - 4*x - 8",
      "q + 244669604/490148617*q^33 + O(q^34)",
      "q^2 - 48*q^3 + 1080*q^4 - 15040*q^5 + O(q^6)",
      "lazy 3 97",
    ]);
    return labels.map((what, i) => ({ what, limit: limits[i], ms: times[i][0], loop: times[i][1] }));
  });
});

test("Farey coordinates translate once and only an unavailable operation falls back", () => {
  const code = [
    "from _sagebrush_lib import modsym",
    "import _sage_modsym as ms",
    "m = ModularSymbols(37, 2, 1, sagemath_basis=True)",
    "print(m.dimension(), m.cuspidal_submodule().dimension(), m.T(2).charpoly(), hasattr(m, '_space'))",
    "s = m._exact()",
    "print(s._farey['kept'], s._inverse is None)",
    "v = {s._pidx[1, 2]: 1}",
    "print(s.coordinates(v), s.coordinates(v) == ms.Space(37, 2, 1, _eliminate=True).coordinates(v))",
    "saved = s._inverse",
    "print(m.hecke_matrix(2).list(), s._inverse is saved)",
    "def stop(n, sign):",
    "    raise failure('test')",
    "modsym._farey_sage = stop",
    "for failure in [NotImplementedError, MemoryError, KeyboardInterrupt, RuntimeError, ValueError]:",
    "    try:",
    // (an independent space each time: a repeated call shares the first one)
    "        print(ModularSymbols(11, 2, 1, sagemath_basis=True, use_cache=False).basis())",
    "    except BaseException as exc:",
    "        print(type(exc).__name__)",
  ].join("\n");
  assert.deepEqual(cli("--sage", "-c", code).trim().split("\n"), [
    "3 2 x^3 - x^2 - 6*x False",
    "[1, 30, 33] True",
    "[Fraction(0, 1), Fraction(-2, 1), Fraction(2, 1)] True",
    "[3, 2, -2, 0, -2, 0, 0, -2, 0] True",
    "((1,0), (1,8))",
    "MemoryError", "KeyboardInterrupt", "RuntimeError", "ValueError",
  ]);
});

test("weight two defaults to the ordered Farey generators, without the Sage basis solve", () => {
  const code = [
    "from _sagebrush_lib import modsym",
    "m = ModularSymbols(37, 2, 1)",
    "ref = ModularSymbols(37, 2, 1, sagemath_basis=True)",
    "print(m == ModularSymbols(37, 2, 1, sagemath_basis=False), len({m, ref}), m.T(2) is ref.T(2))",
    "print(ref.basis(), ref.hecke_matrix(2).list())",
    "def unexpected(*args):",
    "    raise AssertionError('unexpected Sage basis computation')",
    "modsym._farey_sage = modsym._farey_inverse = unexpected",
    "gens = sorted(modsym.farey_coordinates(37, 1)['basis'])",
    "sp = m._exact()",
    "print(m.basis(), sp.basis == [sp.syms[i] for i in gens])",
    "print(sp.coordinates({sp._pidx[1, 2]: 1}))",
    "print(m.T(2).matrix().list(), m.hecke_matrix(6).charpoly())",
    "print(m.cuspidal_submodule().hecke_matrix(2).charpoly(), sp._inverse is None)",
    "print(ModularSymbols(25, 2, -1).hecke_matrix(5).charpoly())",
    "print(ModularSymbols(65, 2, -1).hecke_matrix(5).charpoly())",
    "for g, k in [(1, 12), (DirichletGroup(13).gen()**2, 2)]:",
    "    a, b = ModularSymbols(g, k), ModularSymbols(g, k, sagemath_basis=True)",
    "    print(a != b, a.dimension(), b.dimension())",
    "print(ModularSymbols(1, 12).manin_symbols_basis() == ModularSymbols(1, 12, sagemath_basis=True).manin_symbols_basis())",
  ].join("\n");
  assert.deepEqual(cli("--sage", "-c", code).trim().split("\n"), [
    "True 2 False",
    "((1,0), (1,29), (1,32)) [3, 2, -2, 0, -2, 0, 0, -2, 0]",
    "((0,1), (1,8), (1,22)) True",
    "[Fraction(0, 1), Fraction(-2, 1), Fraction(-2, 1)]",
    "[3, -2, -2, 0, -2, 0, 0, 2, 0] x^3 - 18*x^2 + 72*x",
    "x^2 + 2*x True",
    "x^2", "x^5 + x^4 - 2*x^3 - 2*x^2 + x + 1",
    "True 3 3", "True 4 4", "True",
  ]);
});

test("a deferred cuspidal basis does not evict the Hecke matrix it is used with", () => {
  // Sage 10.10's polynomial. The basis and T_2 are both live while T_2 is
  // restricted, so a call is charged the same each time: at 4 * 66000
  // bytes, just below the threshold, both calls are refused (dropping T_2
  // from the ledger let the first through and refused the second), and
  // with room both succeed.
  const code = [
    "import sys",
    "def twice(limit):",
    "    sys._sagebrush_heap_limit = limit",
    "    C = ModularSymbols(65, 2, 1).cuspidal_submodule()",
    "    out = []",
    "    for i in range(2):",
    "        try:",
    "            out.append(str(C.hecke_matrix(2).charpoly()))",
    "        except MemoryError:",
    "            out.append('refused')",
    "    return out",
    "print(twice(4 * 66000))",
    "print(twice(4 * 10**6))",
  ].join("\n");
  assert.deepEqual(cli("--sage", "-c", code).trim().split("\n"), [
    "['refused', 'refused']",
    "['x^5 + 3*x^4 - 2*x^3 - 10*x^2 - 3*x + 3', 'x^5 + 3*x^4 - 2*x^3 - 10*x^2 - 3*x + 3']",
  ]);
});

test("subspaces are split and decomposed by engine elimination, not row by row", () => {
  // Sage 10.10's dimensions and polynomials. Integer elimination in Python
  // made a primitive row at every step (15927 at level 210 and 88353 for
  // the decomposition at level 50, weight 6); the engine's elimination
  // makes one for each input row. The count, not the time, is checked.
  const code = [
    "import _sage_modsym as ms",
    "from _sagebrush_lib import _engine",
    "calls, rows = {}, [0]",
    "call, primitive = _engine.call, ms._primitive",
    "def counting(fn, **kw):",
    "    calls[fn] = calls.get(fn, 0) + 1",
    "    return call(fn, **kw)",
    "def counted(v):",
    "    rows[0] += 1",
    "    return primitive(v)",
    "_engine.call, ms._primitive = counting, counted",
    "for N, k, p in [(210, 2, 2), (50, 6, 3)]:",
    "    M = ModularSymbols(N, k)",
    "    rows[0] = 0",
    "    f = M.cuspidal_submodule().hecke_matrix(p).charpoly()",
    "    print(N, M.dimension(), f.degree(), f(2), rows[0] <= 3 * M.dimension(), calls.get('mat_rref', 0) > 0)",
    "rows[0] = 0",
    "D = ModularSymbols(50, 6).decomposition()",
    "print(sorted(d.dimension() for d in D), rows[0] <= 2000)",
    "_engine.call, ms._primitive = call, primitive",
  ].join("\n");
  assert.deepEqual(cli("--sage", "-c", code).trim().split("\n"), [
    "210 97 82 4019988717840603673710821376 True True",
    "50 74 62 25558796759728826701666562730767372999069738331031784227061366784 True True",
    "[2, 2, 2, 2, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 8, 8, 8, 8] True",
  ]);
});

test("a Hecke matrix of large weight charges its table of monomial images", () => {
  // Units of the allowance (a quarter of the heap limit). T_6 at level 23,
  // weight 12 needs about 657,000; without the table's charge, 477,000.
  const code = [
    "import sys",
    "def attempt(units):",
    "    M = ModularSymbols(23, 12, 1, use_cache=False)",
    "    sys._sagebrush_heap_limit = int(4 * units)",
    "    try:",
    "        return M.hecke_matrix(6).trace()",
    "    except MemoryError:",
    "        return 'refused'",
    "    finally:",
    "        sys._sagebrush_heap_limit = int(2)**34",
    "print(attempt(560000), attempt(900000))",
    "print(ModularSymbols(23, 12, 1).hecke_matrix(6).trace())",
  ].join("\n");
  const [limited, free] = cli("--sage", "-c", code).trim().split("\n");
  assert.equal(limited, `refused ${free}`);
});
