import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Every range(), list(), list repetition and loop over a parameter in the
// matrix and vector code (lib/_sage_matrix.py, lib/_sage_free_module.py, lib/_sage_matrix_sr.py, lib/_sage_ffmat.py,
// lib/_sage_ffmat_more.py and lib/_sage_ffmat_bin.py, the matrix part of
// lib/_sage_padic.py) is a reviewed site: its size is bounded
// by data that already passed _shape, _bounded_list or _bounded_rows.  The
// sites are a generated record (test/matrix_alloc_sites.py, built by
// scripts/records.mjs): CI compares a pull request's with its base's, and a
// new or raised site fails there until it is reviewed and accepted (the
// review of sage-padic-matrix found unbounded reads and allocations three
// times).  The tests here are the bounds themselves.

// Shared rows and scalar rows spend the same allowance before coercion.
test("matrix() reads shared rows within one budget; ragged rows are refused before conversion", () => {
  const src = `
import numbers
import _sage_matrix as sm
import _sage_ffmat as fm
class CountingRow(list):
    calls = 0
    def __iter__(self):
        for x in list.__iter__(self):
            CountingRow.calls += 1
            yield x
real_heap_limit = fm._heap_limit
fm._heap_limit = lambda: 4 * 224
row = CountingRow([0] * 5)
for n in [1, 5]:
    CountingRow.calls = 0
    try:
        print(matrix([row] * n).dimensions(), CountingRow.calls)
    except MemoryError as e:
        print(type(e).__name__, e.need_bytes, e.limit_bytes, CountingRow.calls)
fm._heap_limit = lambda: 4 * 480
CountingRow.calls = 0
try:
    matrix([0, 0, 0, 0, row])
except MemoryError as e:
    print(type(e).__name__, e.need_bytes, e.limit_bytes, CountingRow.calls)
fm._heap_limit = real_heap_limit
class Probe:
    reads = 0
    @property
    def numerator(self):
        Probe.reads += 1; return 1
    @property
    def denominator(self):
        Probe.reads += 1; return 2
numbers.Rational.register(Probe)
x = Probe()
print(sm.Matrix(object(), [[x, x]]).nrows(), Probe.reads)
Probe.reads = 0
for f in [lambda: sm.Matrix(object(), [[x, x], [x]]), lambda: sm.Matrix(object(), [[x], [x]], 2)]:
    try:
        f()
    except ValueError as e:
        print(e, Probe.reads)
`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(
    out,
    [
      "(1, 5) 5",
      "SagebrushMemoryError 288 224 5",
      "SagebrushMemoryError 512 480 2",
      "1 4",
      "the rows of a matrix must have the same length 0",
      "the rows of a matrix must have the same length 0",
      "",
    ].join("\n"),
  );
});

// matrix(..., {(i, j): x}) (the dict-of-positions forms): every key is read
// and checked before the size is admitted (_shape), and the size before the
// entries are allocated; a dict of more keys than any admitted matrix has
// positions is refused before any key is read; a dict subclass is read as a
// dict, its own items() not called.
test("matrix() from a dict admits its keys, then its size, before allocating", () => {
  const src = `
import _sage_matrix as sm
import _sage_ffmat as fm
def run(f):
    try:
        M = f()
        print("ok", M.dimensions())
    except MemoryError as e:
        print(type(e).__name__, e.need_bytes, e.limit_bytes, e.fixed)
    except Exception as e:
        print(type(e).__name__, str(e).split(" (")[0])
fm._heap_limit = lambda: 4 * 32768
shapes = []
real_shape = sm._shape
def spy_shape(m, n):
    shapes.append((m, n))
    return real_shape(m, n)
sm._shape = spy_shape
run(lambda: sm.matrix({(10**12, 10**12): 1}))
run(lambda: sm.matrix(ZZ, 10**6, 10**6, {(0, 0): 1}))
run(lambda: sm.matrix(ZZ, 10**6, 10**6, {(0, 0.5): 1}))
print(shapes)
sm._shape = real_shape
class Key(tuple):
    reads = 0
    def __iter__(self):
        Key.reads += 1
        return tuple.__iter__(self)
fm._heap_limit = lambda: 4 * 320
run(lambda: sm.matrix(ZZ, 3, 3, {Key((i, 0)): 1 for i in range(6)}))
print("keys read", Key.reads)
fm._heap_limit = lambda: 4 * 32768
class Odd(dict):
    def items(self):
        return [((0, 0), 99)]
print(sm.matrix(ZZ, 2, 2, Odd({(1, 1): 5})).list())
`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(
    out,
    [
      "SagebrushMemoryError 32000000000128000000000096 32768 False",
      "SagebrushMemoryError 32000064000000 32768 False",
      "TypeError 'sage.rings.real_mpfr.RealLiteral' object cannot be interpreted as an integer",
      "[(1000000000001, 1000000000001), (1000000, 1000000)]",
      "SagebrushMemoryError 384 320 False",
      "keys read 0",
      "[0, 0, 0, 5]",
      "",
    ].join("\n"),
  );
});

// A.augment(B) and A.stack(B) admit the size of the whole result before a row
// of it is made, whichever classes of matrix the two are and the result is.
test("a join is refused at the size where the same matrix, made directly, is", () => {
  const src = `
import _sage_ffmat as fm
x = QQ['x'].gen()
E = [("RR", RR(1)), ("SR", pi), ("GF(5)", GF(5)(2)), ("GF(5)['x']", GF(5)['x'].gen()), ("ZZ", 1), ("QQ", 1/2), ("series", QQ[['t']].gen()), ("AA", AA(2).sqrt()), ("RIF", RIF(1)), ("QQ['x']", x), ("Frac", 1/x), ("K", QuadraticField(2).gen())]
real, wrong, refused = fm._heap_limit, [], 0
for a, e in E:
    for b, f in E:
        for how in ("augment", "stack"):
            A = matrix([[e]])
            B = matrix([[f]*200]) if how == "augment" else matrix([[f]]*200)
            for v, w in ((A, B), (B, A)):
                try:
                    getattr(v, how)(w)
                except (TypeError, NotImplementedError):
                    continue
                fm._heap_limit = lambda: 4096
                try:
                    r = getattr(v, how)(w).dimensions()
                except MemoryError as m:
                    r = type(m).__name__
                fm._heap_limit = real
                refused += 1
                if r != "SagebrushMemoryError":
                    wrong.append((a, how, b, r))
print(refused > 300, wrong)
fm._heap_limit = lambda: 4096
for f in (lambda: matrix(RR, 1, 1).augment(matrix(SR, 1, 30)), lambda: matrix(SR, 1, 31)):
    try:
        print(f().dimensions())
    except MemoryError as e:
        print(type(e).__name__, e.need_bytes, e.limit_bytes)
`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(out, "True []\nSagebrushMemoryError 1056 1024\nSagebrushMemoryError 1056 1024\n");
});

// The zeros of a product without terms, and the entries of a matrix over another ring, are made after their size is admitted.
test("a change of ring and a product without terms are refused before an entry is made", () => {
  const src = `
import _sage_ffmat as fm
real, Q = fm._heap_limit, QQ['s'].quotient(polygen(QQ, 's')^2)
for R in (QQ[['t']], LaurentSeriesRing(QQ, 't'), GF(5)[['t']], Q, RIF):
    A, v, M, N = zero_matrix(ZZ, 20, 20), vector(R, []), zero_matrix(ZZ, 0, 400), matrix(R, 0, 400)
    for f in (lambda: A.change_ring(R).dimensions(), lambda: len(v*M), lambda: len(v*N)):
        for limit in (real, lambda: 4096):
            fm._heap_limit = limit
            try:
                print(f(), end=" ")
            except MemoryError as e:
                print(type(e).__name__, end=" ")
        fm._heap_limit = real
    print()
`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(out, "(20, 20) SagebrushMemoryError 400 SagebrushMemoryError 400 SagebrushMemoryError \n".repeat(5));
});
