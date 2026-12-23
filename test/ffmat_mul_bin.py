"""GF(p) matrix products on the binary route (engine/web bin_ops.rs
nmod_mat_mul), the cases shared by both runtimes:
test/ffmat-mul-bin.test.ts runs them in pyjs (build/cli/pyjs.cjs --sage
THIS CASE) and engine/py/test_mul_bin.py in CPython (python3 THIS CASE).
Each case prints "ok CASE ..." lines and raises on a failure.

    lazy       the binary route's module is imported on demand: not by a
               product below the threshold, then by the first one at it
    correct    the binary route against the loop, exactly: p in {2, 3,
               65537, 2^31 - 1, 2^62 - 57-ish 63-bit}, square, non-square,
               thin, entries p - 1; zero dimensions stay on the loop
    gf2        packed products, Sage 10.10 results, parents and errors
    bits       packed GF(2) results, mutation, copying and immutable hashes
    freivalds  32 binary projections of a dense 1024 x 1024 product
    threshold  r k c = _MUL_BIN_MIN - 1 keeps the loop, _MUL_BIN_MIN takes
               the route, at thin and square shapes
    frame      binary at the frame cap (the frame cap hook); one byte past
               it the fixed limit's memory error, never the loop, at
               square, thin and outer shapes
    preflight  the host's need at need and need - 1 (the figure hook): the
               route, or the memory error with what fits, never the loop
    outcomes   the engine's replies by code: the reservation refused is the
               memory error, called once; an engine without the op falls
               back to the loop; protocol and invariant failures are
               RuntimeError; a KeyboardInterrupt propagates, called once
    fields     a product over a non-prime field keeps its own path; two
               different prime fields are Sage's TypeError, before any call
    mem        the measured peaks (Linux) within the predicate's need, at
               thin shapes both ways and square ones
    wide       Z/n past 2^63 (nmod_mat_mul_wide) against the loop, exactly:
               n of 64 to 1024 bits, prime and composite, odd and even,
               square, non-square, thin; entries n - 1 and 0; the types
    wideroute  where the wide route doesn't fit (the threshold, the frame,
               the host's memory, n's size, an engine without the op) the
               loop's answer, no refusal; the engine's replies by code
    widecheck  large wide products by Freivalds' check, and Magma's
               checksums
    widemem    mem for the wide route
    oracle     products against Magma 2.18-5's (black box): a checksum of
               each result, at shapes on both kernels, classical and fast
"""
import sys

try:
    GF
except NameError:
    try:  # (pyjs, run as plain Python)
        from sage_all import *
    except ImportError:  # (CPython: the package)
        sys._sagebrush_heap_limit = 1 << 32  # (a figure that admits the cases' operands)
        import sagebrush
        from sagebrush.sage import *

import random as _random  # (after the star import, which has its own random)

import _sage_ffmat as FM
import _memguard
import sagebrush._engine as EN

CASE = sys.argv[1]
P63 = 9223372036854775783
T = FM._MUL_BIN_MIN


def ok(*a):
    print("ok", CASE, *a, flush=True)


def rand_matrix(F, r, c, seed=1, big=False):
    g = _random.Random(seed)
    p = int(F.order())
    if big:
        return matrix(F, r, c, [p - 1 - g.randrange(min(p, 1000)) for _ in range(r * c)])
    return matrix(F, r, c, [g.randrange(p) for _ in range(r * c)])


def case_lazy():
    gone = lambda: "_sage_ffmat_bin" not in sys.modules
    assert gone(), "imported with _sage_ffmat"
    F = GF(65537)
    A, B = rand_matrix(F, 5, 5, 1), rand_matrix(F, 5, 5, 2)
    assert 5 * 5 * 5 < T
    A * B
    assert gone(), "imported by a product below the threshold"
    A, B = rand_matrix(F, 8, 8, 3), rand_matrix(F, 8, 8, 4)
    assert 8 * 8 * 8 >= T
    A * B
    assert not gone(), "not imported by the first product at the threshold"
    ok("imported by the first GF(p) product at the threshold only")


if CASE == "lazy":
    case_lazy()
    sys.exit(0)

import _sage_ffmat_bin as FB  # noqa: E402

CALLS = []  # (r, k, c) of each binary call the engine answered
_bin_call = FB._mul_bin_call


def _counting_call(arows, brows, base, r, k, c, p):
    rows = _bin_call(arows, brows, base, r, k, c, p)
    if rows is not None:  # (None: the engine lacks the op, and the loop runs)
        CALLS.append((r, k, c))
    return rows


FB._mul_bin_call = _counting_call


def calls(f):
    """(f's value, the shapes it sent to the binary op)."""
    del CALLS[:]
    v = f()
    return v, list(CALLS)


def loop(f):
    """f with the binary route off (the loop)."""
    FM._MUL_BIN_ENABLED = False
    try:
        return f()
    finally:
        FM._MUL_BIN_ENABLED = True


def with_figure(fig, f):
    FM._echelon_transport_figure = (lambda: fig) if fig is not None else None
    try:
        return f()
    finally:
        FM._echelon_transport_figure = None


def case_correct():
    shapes = [(8, 8, 8), (5, 7, 9), (9, 7, 5), (1, 300, 1), (300, 1, 1), (1, 1, 300), (16, 1, 16), (33, 2, 40), (20, 31, 17)]
    n = 0
    for p in [2, 3, 65537, 2147483647, P63]:
        F = GF(p)
        for i, (r, k, c) in enumerate(shapes):
            for big in (False, True):
                A, B = rand_matrix(F, r, k, 10 * i + 1, big), rand_matrix(F, k, c, 10 * i + 2, big)
                want = loop(lambda: A * B)
                got, s = calls(lambda: A * B)
                assert s == [(r, k, c)], (p, r, k, c, s)
                assert got == want and got.parent() == want.parent(), (p, r, k, c, big)
                n += 1
    # zero dimensions: the loop's own answer, no call
    F = GF(65537)
    for r, k, c in [(0, 5, 7), (5, 0, 7), (5, 7, 0), (0, 0, 0)]:
        A, B = matrix(F, r, k), matrix(F, k, c)
        got, s = calls(lambda: A * B)
        assert s == [] and (got.nrows(), got.ncols()) == (r, c) and all(x == 0 for row in got.rows() for x in row), (r, k, c)
    ok(n, "products equal to the loop's, each one binary call; zero dimensions on the loop")


def case_gf2():
    F = GF(2)
    g = _random.Random(80493)
    # Below the Python cutoff, above it with packed naive, then M4RM.
    for lo, hi in [(1, 6), (7, 15), (64, 80)]:
        for i in range(20):
            r, k = g.randint(lo, hi), g.randint(lo, hi)
            c = g.randint(1, 4) if lo == 64 else g.randint(lo, hi)
            A, B = rand_matrix(F, r, k, i), rand_matrix(F, k, c, i + 20)
            if i % 2:
                A._rows  # mix materialized and packed inputs
            C, s = calls(lambda: A * B)
            assert s == ([(r, k, c)] if r * k * c >= T else [])
            if s:
                assert FM._packed_words(C) is not None
                assert FM._packed_words(B) is not None
            assert C == loop(lambda: A * B)
            assert C.parent() == MatrixSpace(F, r, c) and C.dimensions() == (r, c)

    # Sage 10.10, including a partial panel and partial output word.
    for r, k, c, checksum in [(7, 9, 5, 261), (129, 131, 65, 14733995),
                               (0, 1, 3, 0), (3, 0, 2, 0), (2, 4, 0, 0)]:
        A = matrix(F, r, k, [int((i * i + 3 * i + 5) % 17 < 8) for i in range(r * k)])
        B = matrix(F, k, c, [int((i * i + 5 * i + 7) % 23 < 11) for i in range(k * c)])
        C = A * B
        assert C.dimensions() == (r, c)
        assert repr(C.parent()) == "Full MatrixSpace of %d by %d dense matrices over Finite Field of size 2" % (r, c)
        assert sum((i + 1) * int(x) for i, x in enumerate(C.list())) == checksum
        if r == 7:
            assert "".join(str(x) for x in C.list()) == "10011100000010001101000011011000011"
        if r == 129:
            need = FB._mul_need(r, k, c, 2, FB._ech_out_cost(F, r, c))
            assert with_figure(FM._HEAP_SHARE * need, lambda: A * B) == C
            try:
                with_figure(FM._HEAP_SHARE * need - 1, lambda: calls(lambda: A * B))
                raise AssertionError("admitted one byte short")
            except _memguard.SagebrushMemoryError as e:
                assert CALLS == [] and e.need_bytes == need
    try:
        calls(lambda: matrix(F, 8, 9) * matrix(F, 8, 7))
        raise AssertionError("incompatible dimensions accepted")
    except TypeError as e:
        assert CALLS == []
        assert str(e) == ("unsupported operand parent(s) for *: 'Full MatrixSpace of 8 by 9 dense matrices over Finite Field of size 2'"
                          " and 'Full MatrixSpace of 8 by 7 dense matrices over Finite Field of size 2'")
    ok("60 products against the loop, Sage 10.10 values, parents, shapes, error and admission")


def case_bits():
    import copy
    F = GF(2)
    # Sage 10.10: width 65 crosses the first word boundary.
    A = matrix(F, 4, 65, [int((i * i + 3 * i + 5) % 17 < 8) for i in range(260)])
    B = matrix(F, 65, 5, [int((i * i + 5 * i + 7) % 23 < 11) for i in range(325)])
    C = A * B
    # A warm product sends exactly two packed operands, even after
    # individual entries have been read. Older engines use the word op.
    assert C[-1, -1] == C[2, 3] == 1
    probe = [b"SBW1" + (12).to_bytes(4, "little") + b"gf2_mat_pack" + (1).to_bytes(4, "little"),
             FB._mat_head(1, 1), bytes(8)]
    if EN.call_bin(probe)[0][:6] == b"SBW1ok":
        assert isinstance(C._w, FM._BitRows) and C._rows_ is None
        real = EN.call_bin
        seen = []

        def observe(req):
            seen.append((req[0][8:19], sum(map(len, req))))
            return real(req)

        try:
            EN.call_bin = observe
            assert A * B == C
            assert seen == [(b"gf2_mat_mul", 103 + 8 * (4 * 2 + 65))]
        finally:
            EN.call_bin = real
    assert C == A * B and C + C == 0
    assert "".join(map(str, C.list())) == "10011101110111000111"
    assert "".join(map(str, C.transpose().list())) == "11000010011111111101"
    D = B.transpose()
    checksum = lambda X: sum((i + 1) * int(x) for i, x in enumerate((X * D).list()))
    C = A * B
    assert checksum(C) == 24638
    C[0, 0] += 1
    assert checksum(C) == 24545
    C.swap_rows(1, 2)
    assert checksum(C) == 23830
    C.set_immutable()
    try:
        C[0, 0] = 0
        raise AssertionError("immutable assignment succeeded")
    except ValueError as e:
        assert str(e) == "matrix is immutable; please change a copy instead (i.e., use copy(M) to change a copy of M)."

    g = _random.Random(5213)
    shapes = [(0, 7, 5), (5, 0, 3), (1, 1, 0), (1, 65, 7), (65, 1, 64),
              (7, 64, 1), (4, 63, 65), (5, 67, 129), (11, 8, 64)]
    shapes.extend((g.randrange(1, 9), g.randrange(1, 81), g.randrange(1, 90)) for _ in range(8))
    for r, k, c in shapes:
        a = [g.randrange(2) for _ in range(r * k)]
        b = [g.randrange(2) for _ in range(k * c)]
        A, B = matrix(F, r, k, a), matrix(F, k, c, b)
        X = A * B
        Y = loop(lambda: matrix(F, r, k, a) * matrix(F, k, c, b))
        assert X.dimensions() == Y.dimensions()
        if r and c:
            for i, j in [(0, 0), (-1, -1), (r // 2, c // 2)]:
                assert X[i, j] == Y[i, j]
            assert X == A * B
            assert X.rank() == Y.rank() and X.echelon_form() == Y.echelon_form()
            Z = copy.copy(X)
            Z[-1, -1] += 1
            assert Z != X and X == Y
            X = A * B
            X[0, 0] += 1
            Y[0, 0] += 1
            assert X * B.transpose() == loop(lambda: Y * B.transpose())
        assert X == Y and X.transpose() == Y.transpose()
        assert X + (A * B) == Y + loop(lambda: A * B)
        X, Y = A * B, loop(lambda: A * B)
        X.set_immutable()
        Y.set_immutable()
        assert hash(X) == hash(Y)
    # A product started by an entry's own conversion, while the assignment
    # already holds the row, must not leave old entries cached.
    class Entries(list):
        def __getitem__(self, i):
            M * one
            return list.__getitem__(self, i)

    class Entry:
        def __int__(self):
            M * one
            return 1
        __index__ = __int__

    one = matrix(F, 16, 16, [int(i % 17 == 0) for i in range(256)])
    for key, value in [(0, Entries([1] * 16)), ((slice(0, 1), slice(None)), [Entries([1] * 16)]),
                       ((slice(0, 1), slice(None)), [[Entry()] * 16])]:
        for warm in (False, True):
            M = matrix(F, 16, 16, [0] * 256)
            if warm:
                M = M * one
                M * one
            M[key] = value
            assert [int(x) for x in M[0]] == [1] * 16
            assert (M * one).list() == M.list() and M * one == M
    # Rows taken before a product and written after it.
    M = matrix(F, 16, 16, [0] * 256)
    for rows in (M._rows, M.__getstate__()[1]["_rows_"]):
        assert M * one == M
        rows[0][0] += 1
        assert (M * one).list() == M.list()
    # Rows of elements keep no padding, across reply pieces too.
    for r, c in [(3, 1), (3, 8), (3, 33), (3, 64), (3, 65), (8193, 9), (2, 600000)]:
        want = [(i * i + 3 * i) % 7 < 3 for i in range(r * c)]
        X = matrix(F, r, r, [int(i % (r + 1) == 0) for i in range(r * r)]) if r < 9 else None
        Y = matrix(F, r, c, [int(x) for x in want])
        P = X * Y if X is not None else Y * matrix(F, c, c, [int(i % (c + 1) == 0) for i in range(c * c)])
        assert [len(row) for row in P._rows] == [c] * r
        assert [bool(x) for x in P.list()] == want

    ok("Sage 10.10, mutations, equality, copy, transpose, echelon and hash")


def case_freivalds():
    # Project onto 32 independent random binary columns in one pass.
    # The checker uses only ordinary entries, XOR and the original inputs.
    from operator import xor
    g = _random.Random(1721)
    n = 1024

    def factor():
        entries = [g.getrandbits(1) for _ in range(n * n)]
        return matrix(GF(2), n, n, entries), entries

    def project(entries, v):
        out = []
        for i in range(0, n * n, n):
            x = 0
            for j, bit in enumerate(entries[i:i + n]):
                if bit:
                    x = xor(x, v[j])
            out.append(x)
        return out

    A, a = factor()
    B, b = factor()
    C = A * B
    assert C[0, 0] == (A * B)[0, 0]
    assert C._rows_ is None
    v = [g.getrandbits(32) for _ in range(n)]
    assert project(C.list(), v) == project(a, project(b, v))
    ok("Freivalds 1024, 32 columns")


def case_threshold():
    F = GF(65537)
    for below, at in [((T - 1, 1, 1), (T, 1, 1)), ((1, T - 1, 1), (1, T, 1)), ((1, 1, T - 1), (1, 1, T))]:
        for (r, k, c), routed in [(below, False), (at, True)]:
            A, B = rand_matrix(F, r, k, 5), rand_matrix(F, k, c, 6)
            want = loop(lambda: A * B)
            got, s = calls(lambda: A * B)
            assert got == want and s == ([(r, k, c)] if routed else []), (r, k, c, s)
    # (and square: T = 256 is not a cube; 6^3 = 216 below, 7^3 = 343 at or past it)
    for n, routed in [(6, 6 ** 3 >= T), (7, 7 ** 3 >= T)]:
        A, B = rand_matrix(F, n, n, 7), rand_matrix(F, n, n, 8)
        got, s = calls(lambda: A * B)
        assert got == loop(lambda: A * B) and s == ([(n, n, n)] if routed else []), (n, s)
    ok("T", T, "r k c = T - 1 on the loop, T on the binary route (thin both ways and square)")


def frame_refused(f, what, q, cap, n_of):
    """f() past the frame cap: the fixed limit's memory error, no call, the
    request bytes against the cap, and the largest square that fits."""
    import _memguard
    try:
        calls(f)
        raise AssertionError(what + ": admitted past the frame cap")
    except _memguard.SagebrushMemoryError as e:
        assert CALLS == [], (what, CALLS)
        assert e.fixed and e.need_bytes == q and e.limit_bytes == cap, (what, e.need_bytes, e.limit_bytes)
        assert n_of(e.fits) <= cap < n_of(e.fits + 1), (what, e.fits)
        assert what in str(e) and "fixed limit" in str(e) and "At most about a %d x %d" % (e.fits, e.fits) in str(e), (what, str(e))


def case_frame():
    # (the binary route at the frame cap; one byte past it the fixed limit's
    # memory error, never the loop, which past SBW1's cap always has at
    # least 2^24 multiply-adds to do: square, thin and outer shapes)
    F = GF(32003)
    for r, k, c in [(40, 30, 20), (1, 400, 1), (40, 1, 30)]:
        A, B = rand_matrix(F, r, k, 41), rand_matrix(F, k, c, 42)
        q = FB._mul_request_len(r, k, c)
        want = loop(lambda: A * B)
        FB._SBW1_FRAME_CAP = q
        try:
            assert calls(lambda: A * B) == (want, [(r, k, c)]), (r, k, c)
            FB._SBW1_FRAME_CAP = q - 1
            frame_refused(lambda: A * B, "The product of a %d x %d and a %d x %d matrix" % (r, k, k, c), q, q - 1,
                          lambda n: FB._mul_request_len(n, n, n))
        finally:
            FB._SBW1_FRAME_CAP = None
        ok("Q", q, "%d x %d x %d: binary at the frame cap, the fixed limit's memory error one byte past it" % (r, k, c))
    # (SBW1's own cap: the largest square that fits is 4095)
    n = FB._isqrt((FB._ech_frame_cap() - FB._mul_request_len(0, 0, 0)) // 16)
    assert n == 4095 and FB._mul_request_len(n, n, n) <= 1 << 28 < FB._mul_request_len(n + 1, n + 1, n + 1)
    ok("N", n, "the largest square product within SBW1's frame cap")


def case_preflight():
    F = GF(32003)
    p = 32003
    for r, k, c in [(30, 40, 50), (1, 400, 1), (64, 1, 64)]:
        A, B = rand_matrix(F, r, k, 51), rand_matrix(F, k, c, 52)
        n = FB._mul_need(r, k, c, p, FB._ech_out_cost(F, r, c))
        want = loop(lambda: A * B)
        v, s = with_figure(FM._HEAP_SHARE * n, lambda: calls(lambda: A * B))
        assert s == [(r, k, c)] and v == want, (r, k, c, s)
        try:
            with_figure(FM._HEAP_SHARE * n - 1, lambda: calls(lambda: A * B))
            raise AssertionError("%dx%dx%d: admitted one byte short" % (r, k, c))
        except _memguard.SagebrushMemoryError as e:
            assert CALLS == [], (r, k, c, CALLS)
            assert e.need_bytes == n and e.limit_bytes == n - 1, (e.need_bytes, e.limit_bytes)
            assert "%d x %d" % (r, k) in str(e) and "At most about" in str(e) and e.fits >= 0, str(e)
            assert FB._mul_need(e.fits, e.fits, e.fits, p, FB._ech_out_cost(F, e.fits, e.fits)) <= n - 1
        ok("%dx%dx%d" % (r, k, c), "need", n, "routed at need, the memory error at need - 1 (no call, no loop)")


def er(code, text=b"x"):
    return b"SBW1er" + code.to_bytes(2, "little") + (0).to_bytes(8, "little") + len(text).to_bytes(2, "little") + text


def case_outcomes():
    F = GF(32003)
    A, B = rand_matrix(F, 12, 13, 61), rand_matrix(F, 13, 14, 62)
    want = loop(lambda: A * B)
    real = EN.call_bin
    n = [0]

    def fake(reply):
        def f(req):
            n[0] += 1
            assert isinstance(req, list), "the route sends its request in pieces"
            if isinstance(reply, BaseException):
                raise reply
            return [reply] if isinstance(reply, bytes) else reply
        return f
    try:
        for label, reply, expect in [
            ("Cap", er(7), _memguard.SagebrushMemoryError),
            ("Frame", er(1), RuntimeError),
            ("Count", er(4), RuntimeError),
            ("Schema", er(5), RuntimeError),
            ("Internal", er(8), RuntimeError),
            ("Domain", er(6), ValueError),
            ("interrupt", KeyboardInterrupt(), KeyboardInterrupt),
            ("a malformed reply", b"SBW1ok" + (2).to_bytes(4, "little"), RuntimeError),
        ]:
            n[0] = 0
            EN.call_bin = fake(reply)
            try:
                A * B
                raise AssertionError(label + ": no error")
            except expect:
                pass
            assert n[0] == 1, (label, "called", n[0])
        for label, reply in [("Header", er(2)), ("Op", er(3)), ("no entry point", None), ("a bytes-only binding", TypeError("takes bytes"))]:
            n[0] = 0
            EN.call_bin = fake(reply)
            assert A * B == want and n[0] == 1, (label, n[0])
    finally:
        EN.call_bin = real
    ok("Cap: the memory error; Frame/Count/Schema/Internal and a malformed reply: RuntimeError; Domain: ValueError;"
       " a KeyboardInterrupt propagates; each called once; Header/Op/None/a bytes-only binding: the loop")


def case_fields():
    # a non-prime field: its own path, no call
    K = GF(9, "a")
    A = matrix(K, 8, 8, [K.gen() ** (i % 7) for i in range(64)])
    got, s = calls(lambda: A * A)
    assert s == [] and got == loop(lambda: A * A)
    # matrices over two different prime fields: Sage's TypeError, before any call
    B = rand_matrix(GF(101), 9, 9, 71)
    C = rand_matrix(GF(103), 9, 9, 72)
    try:
        calls(lambda: B * C)
        raise AssertionError("GF(101) * GF(103): no error")
    except TypeError:
        assert CALLS == []
    ok("GF(9): its own path, no call; GF(101) * GF(103): TypeError, no call")


def status(key):
    with open("/proc/self/status") as f:
        for line in f:
            if line.startswith(key + ":"):
                return int(line.split()[1]) * 1024
    raise KeyError(key)


class Peak:
    """VmHWM - VmRSS over the interval (reset by clear_refs)."""

    def __enter__(self):
        with open("/proc/self/clear_refs", "w") as f:
            f.write("5")
        self.rss = status("VmRSS")
        return self

    def __exit__(self, *exc):
        self.hwm = status("VmHWM") - self.rss
        return False


# 64 bits (the first primes above 2^63 and below 2^64), then just past a
# word, 89, 127, 128, 129, 256, 521 and 1024 bits
WIDE_PRIMES = [2 ** 63 + 29, 2 ** 64 - 59, 2 ** 64 + 13, 2 ** 89 - 1, 2 ** 127 - 1, 2 ** 128 - 159, 2 ** 128 + 51,
               2 ** 256 - 189, 2 ** 521 - 1, 2 ** 1024 - 105]
WIDE_COMPOSITES = [2 ** 63, 2 ** 64, 2 ** 64 - 1, 3 * 2 ** 88, 2 ** 128, (2 ** 61 - 1) ** 2, 10 ** 40]


def wide_matrix(F, r, c, seed, kind="random"):
    g = _random.Random(seed)
    n = int(F.order())
    entry = {"random": lambda: g.randrange(n), "top": lambda: n - 1, "zero": lambda: 0,
             "mixed": lambda: g.choice([0, 1, n - 1, g.randrange(n)])}[kind]
    return matrix(F, r, c, [entry() for _ in range(r * c)])


def same(got, want):
    """The same matrix, entry types and parents included."""
    assert got == want and got.parent() == want.parent() and type(got) is type(want)
    for x, y in zip(got._rows, want._rows):
        assert type(x) is type(y) and len(x) == len(y)
        for s, t in zip(x, y):
            assert type(s) is type(t) and s._v == t._v and type(s._v) is type(t._v) and s.parent() is t.parent()


def needs_wide_op():
    # (an engine without the op would leave every product to the loop)
    assert FB._wide_op() is True, "the engine has no nmod_mat_mul_wide"


def case_wide():
    needs_wide_op()
    shapes = [(8, 8, 8), (5, 7, 9), (9, 7, 5), (1, 300, 1), (300, 1, 1), (1, 1, 300), (16, 1, 16), (20, 31, 17)]
    count = routed = 0
    for F in [GF(p) for p in WIDE_PRIMES] + [Integers(n) for n in WIDE_COMPOSITES + [2 ** 89 - 1]]:
        for i, (r, k, c) in enumerate(shapes):
            for s, t in [("random", "random"), ("top", "top"), ("mixed", "mixed"), ("zero", "random")][:4 if i in (0, 3, 7) else 1]:
                A, B = wide_matrix(F, r, k, 10 * i + 1, s), wide_matrix(F, k, c, 10 * i + 2, t)
                want = loop(lambda: A * B)
                got, sent = calls(lambda: A * B)
                pays = FB._wide_pays(r, k, c, FB._words_of(F._n))
                assert sent == ([(r, k, c)] if pays else []), (F, r, k, c, sent)
                routed += pays
                same(got, want)
                count += 1
    # zero dimensions: the loop's own answer, no call
    F = GF(2 ** 89 - 1)
    for r, k, c in [(0, 5, 7), (5, 0, 7), (5, 7, 0), (0, 0, 0), (300, 0, 300)]:
        A, B = matrix(F, r, k), matrix(F, k, c)
        got, s = calls(lambda: A * B)
        assert s == [] and (got.nrows(), got.ncols()) == (r, c) and all(x == 0 for row in got.rows() for x in row), (r, k, c)
    # inner dimensions that differ: the TypeError, no call
    try:
        calls(lambda: wide_matrix(F, 9, 8, 1) * wide_matrix(F, 9, 8, 2))
        raise AssertionError("9 x 8 by 9 x 8: no error")
    except TypeError:
        assert CALLS == []
    # (powers go through the product)
    A = wide_matrix(F, 9, 9, 3)
    assert A ** 5 == loop(lambda: A * A * A * A * A)
    assert routed > count * 3 // 4
    ok(count, "products over", len(WIDE_PRIMES), "prime fields and", len(WIDE_COMPOSITES) + 1, "rings Z/n equal to the loop's,", routed, "of them one binary call")


def case_wideroute():
    needs_wide_op()
    F = GF(2 ** 89 - 1)
    n = F._n

    def both(r, k, c, routed, F=F):
        A, B = wide_matrix(F, r, k, 5), wide_matrix(F, k, c, 6)
        got, s = calls(lambda: A * B)
        assert s == ([(r, k, c)] if routed else []), (r, k, c, s)
        same(got, loop(lambda: A * B))
    # the crossover, by n's words: the least n x n x n and 1 x n x 1 it takes
    for w in (1, 2, 3, 9, 16, FB._WIDE_MAX_WORDS):
        R = Integers((1 << 64 * w) - 1)
        for shape in (lambda m: (m, m, m), lambda m: (1, m, 1), lambda m: (m, 1, m)):
            m = next((m for m in range(1, 1100) if FB._wide_pays(*shape(m), w)), None)
            if m is None:
                assert w > 4, w  # (thin products of large entries: never)
                both(*shape(64), False, R)
                continue
            assert not FB._wide_pays(*shape(m - 1), w)
            both(*shape(m - 1), False, R)
            both(*shape(m), True, R)
    # n one bit past the largest
    both(20, 20, 20, False, Integers((1 << 64 * FB._WIDE_MAX_WORDS) + 1))
    both(20, 20, 20, True, Integers((1 << 64 * FB._WIDE_MAX_WORDS) - 1))
    # the frame: at its cap the route, one byte past it the loop
    q = FB._wide_request_len(12, 11, 10, 2)
    try:
        FB._SBW1_FRAME_CAP = q
        both(12, 11, 10, True)
        FB._SBW1_FRAME_CAP = q - 1
        both(12, 11, 10, False)
    finally:
        FB._SBW1_FRAME_CAP = None
    # the host's need, likewise
    need = FB._wide_need(12, 11, 10, n, FB._ech_out_cost(F, 12, 10))
    with_figure(FM._HEAP_SHARE * need, lambda: both(12, 11, 10, True))
    with_figure(FM._HEAP_SHARE * need - 1, lambda: both(12, 11, 10, False))
    # the engine's replies
    A, B = wide_matrix(F, 12, 13, 61), wide_matrix(F, 13, 14, 62)
    want = loop(lambda: A * B)
    real = EN.call_bin
    try:
        for label, reply, expect in [
            ("Cap", [er(7)], _memguard.SagebrushMemoryError), ("Count", [er(4)], RuntimeError), ("Internal", [er(8)], RuntimeError),
            ("Domain", [er(6)], ValueError), ("interrupt", KeyboardInterrupt(), KeyboardInterrupt),
            ("a short result", [b"SBW1ok" + (1).to_bytes(4, "little") + (20).to_bytes(4, "little") + b"U641" + (1).to_bytes(8, "little") + bytes(8)], RuntimeError),
            ("Op", [er(3)], None), ("no entry point", None, None),
        ]:
            sent = []

            def fake(req):
                sent.append(list(req))  # (the route empties its own list)
                if isinstance(reply, BaseException):
                    raise reply
                return reply
            EN.call_bin = fake
            if expect is None:
                same(A * B, want)
            else:
                try:
                    A * B
                    raise AssertionError(label + ": no error")
                except expect:
                    pass
            assert len(sent) == 1 and max(len(x) for x in sent[0]) <= FB._ECH_PIECE, (label, len(sent))
        # (a reply cut into small pieces: entries split between them)
        for size in (1, 7, 24, 40):
            def split(req):
                whole = b"".join(real(req))
                return [whole[i:i + size] for i in range(0, len(whole), size)]
            EN.call_bin = split
            for R in (F, GF(2 ** 521 - 1)):
                C, D = wide_matrix(R, 9, 10, 63), wide_matrix(R, 10, 8, 64)
                same(C * D, loop(lambda: C * D))
    finally:
        EN.call_bin = real
    # an engine that predates the op, asked once: the loop from the start, so
    # Magma mode's limit on the loop's work holds
    big = matrix(F, 150, 150, range(22500))
    try:
        for reply in [er(3)], None:
            sent = []
            FB._WIDE_OP = None
            EN.call_bin = lambda req: sent.append(req) or reply
            both(12, 13, 14, False)
            assert FM._mul_bin(F, 150, 150, 150) is None and len(sent) == 1, len(sent)
            if sys.implementation.name == "pyjs":  # (the CPython package has no Magma mode)
                import _magma
                m = _magma._MFFMat(_magma._MFinField(F), big)
                try:
                    _magma._ffmat_op("*", m, m, None)
                    raise AssertionError("Magma mode ran 3375000 entry products in the loop")
                except _magma.MagmaError as e:
                    assert "more than 2000000 entry products" in str(e), e
                assert len(sent) == 1, len(sent)
    finally:
        EN.call_bin = real
        FB._WIDE_OP = None
    ok("the route at each bound, the loop past it; the engine's replies by code; an engine without the op")


# Magma 2.18-5 (black box, magma -b), Dec 22 2026: (p, r, k, c, S), S as
# ORACLE's, for wide_lcg_matrices(p, r, k, c)
WIDE_ORACLE = [
    (2 ** 63 + 29, 17, 23, 19, 139564764703558883),
    (2 ** 64 + 13, 17, 23, 19, 9530985016498128),
    (2 ** 89 - 1, 17, 23, 19, 2070857101974152641),
    (2 ** 89 - 1, 160, 160, 160, 1798516865328592642),
    (2 ** 127 - 1, 1, 400, 1, 1421105113580226778),
    (2 ** 128 - 159, 30, 1, 40, 892142661505789334),
    (2 ** 256 - 189, 40, 50, 60, 1589776975670122789),
    (2 ** 521 - 1, 23, 40, 19, 478713135637649630),
]


def wide_lcg_matrices(p, r, k, c):
    """lcg_matrices with entries of the full width: each from as many draws
    as p has 31-bit digits (e <- e 2^31 + (x >> 33)), reduced mod p."""
    a, b, x = 6364136223846793005, 1442695040888963407, 1
    d = (p.bit_length() + 30) // 31
    out = []
    for n in (r * k, k * c):
        v = []
        for _ in range(n):
            e = 0
            for _ in range(d):
                x = (x * a + b) % (1 << 64)
                e = (e << 31) + (x >> 33)
            v.append(e % p)
        out.append(v)
    F = GF(p)
    return matrix(F, r, k, out[0]), matrix(F, k, c, out[1])


def case_widecheck():
    # Freivalds: A (B x) = (A B) x for a random x; a wrong product passes
    # with probability at most 1/p, below 2^-63
    for p, r, k, c in [(2 ** 63 + 29, 200, 170, 150), (2 ** 89 - 1, 160, 160, 160), (2 ** 89 - 1, 400, 390, 385), (2 ** 128 + 51, 3, 9000, 5),
                       (2 ** 256 - 189, 130, 120, 140), (2 ** 521 - 1, 160, 90, 160)]:
        F = GF(p)
        A, B = wide_matrix(F, r, k, 91), wide_matrix(F, k, c, 92, "mixed")
        C, s = calls(lambda: A * B)
        assert s == [(r, k, c)], (p, r, k, c, s)
        g = _random.Random(93)
        x = [g.randrange(p) for _ in range(c)]

        def times(M, v):
            return [sum(e._v * y for e, y in zip(row, v)) % p for row in M._rows]
        assert times(A, times(B, x)) == times(C, x), (p, r, k, c)
    M = (1 << 61) - 1
    for p, r, k, c, want in WIDE_ORACLE:
        A, B = wide_lcg_matrices(p, r, k, c)
        C, s = calls(lambda: A * B)
        assert s == [(r, k, c)], (p, r, k, c, s)
        S = sum(int(x) * (i * c + j + 1) for i, row in enumerate(C.rows()) for j, x in enumerate(row)) % M
        assert S == want, (p, r, k, c, S, want)
    ok("6 products by Freivalds' check,", len(WIDE_ORACLE), "equal to Magma's checksums, each one binary call")


def case_mem(wide=False):
    """CPython: tracemalloc's peak of the Python side (every phase but the
    engine's, the extension's own memory) within the need's Python share
    (_mul_need python_only), and at least the result's slots; and VmHWM -
    VmRSS of the first run within need.  pyjs: VmHWM - VmRSS of the first
    run within need plus the wasm instance's reservation (outside the heap,
    but resident)."""
    PYJS = hasattr(sys, "_sagebrush_heap_used")
    cases = [(P63, s) for s in [(1, 1 << 16, 1), (1 << 16, 1, 1), (1, 1, 1 << 16), (256, 256, 256), (700, 700, 700)]]
    if wide:
        # (largest first: a later peak reuses what an earlier one freed)
        cases = [(2 ** 89 - 1, (500, 500, 500))]
        cases += [(2 ** 521 - 1, s) for s in [(200, 200, 200), (2, 30000, 2), (300, 2, 300)]]
        # (few rows, large factors: the request's pieces are freed before the
        # reply is read, or the Python share is passed)
        cases += [(2 ** 89 - 1, (20, 300, 1000)), (P63, (20, 600, 1000))]
        cases += [(p, s) for p in (2 ** 89 - 1, 2 ** 64 - 59) for s in [(1 << 16, 1, 1), (1, 1, 1 << 16), (1, 1 << 16, 1), (200, 200, 200)]]
        if len(sys.argv) > 2:  # (one of them alone, in a fresh process)
            cases = [cases[int(sys.argv[2])]]
    for p, (r, k, c) in cases:
        F = GF(p)
        A, B = rand_matrix(F, r, k, 81, big=True), rand_matrix(F, k, c, 82, big=True)
        # (their rows made first: a matrix built from ints is held packed, and
        # the product reads the rows, which this case doesn't measure)
        A._rows, B._rows
        over = p >> 63
        need = FB._wide_need if over else FB._mul_need
        n = need(r, k, c, p, FB._ech_out_cost(F, r, c))
        engine = (FB._wide_engine_reservation if over else FB._mul_engine_reservation)(r, k, c, p)
        with Peak() as h:
            v, s = calls(lambda: A * B)
        assert s == [(r, k, c)], s
        del v
        extra = ""
        if not PYJS:
            import tracemalloc
            tracemalloc.start()
            tracemalloc.reset_peak()
            v = A * B
            traced = tracemalloc.get_traced_memory()[1]
            tracemalloc.stop()
            del v
            py = need(r, k, c, p, FB._ech_out_cost(F, r, c), python_only=True)
            extra = " traced %d (%.2f of the Python share %d)" % (traced, traced / py, py)
            assert 8 * r * c <= traced <= py, ((r, k, c), traced, py)
        print("    %d bits " % p.bit_length() + "%dx%dx%d VmHWM-VmRSS %d need %d (%.2f)%s" % (r, k, c, h.hwm, n, h.hwm / n, extra), flush=True)
        bound = n + (engine if PYJS else 0)
        assert h.hwm <= bound, ((r, k, c), h.hwm, bound)
        del A, B
    ok("the measured peaks within the predicate's need")


def lcg_matrices(p, r, k, c):
    """A then B, row-major, from the LCG x <- (x a + b) mod 2^64 seeded at
    1, each entry x's top bits (x >> 33) reduced mod p (the oracle's)."""
    a, b, x = 6364136223846793005, 1442695040888963407, 1
    out = []
    for n in (r * k, k * c):
        e = []
        for _ in range(n):
            x = (x * a + b) % (1 << 64)
            e.append((x >> 33) % p)
        out.append(e)
    F = GF(p)
    return matrix(F, r, k, out[0]), matrix(F, k, c, out[1])


# Magma 2.18-5 (black box, magma -b), Nov 25 2026: (p, r, k, c, S) with
# S = sum over (i, j) of C[i, j] (an integer in [0, p)) * (i c + j + 1)
# mod 2^61 - 1, 0-based, C = A * B for lcg_matrices(p, r, k, c)
ORACLE = [
    (2, 17, 23, 19, 24587),
    (65537, 17, 23, 19, 1753870295),
    (2147483647, 17, 23, 19, 56503152676174),
    (9223372036854775783, 17, 23, 19, 905109714128851657),
    (65537, 1, 300, 1, 16569),
    (65537, 300, 1, 300, 133017994597401),
    (2147483647, 9, 1, 40, 65660074261585),
    (65537, 400, 400, 400, 419611999258263),
    (9223372036854775783, 140, 140, 140, 233625927710510518),
    (2, 129, 64, 130, 70326704),
]


def case_oracle():
    M = (1 << 61) - 1
    for p, r, k, c, want in ORACLE:
        A, B = lcg_matrices(p, r, k, c)
        C, s = calls(lambda: A * B)
        assert s == [(r, k, c)], (p, r, k, c, s)
        S = 0
        for i, row in enumerate(C.rows()):
            for j, x in enumerate(row):
                S = (S + int(x) * (i * c + j + 1)) % M
        assert S == want, (p, r, k, c, S, want)
    ok(len(ORACLE), "products equal to Magma's (checksums), each one binary call (400^3 at 65537 and 140^3 at"
       " the 63-bit prime are shapes the engine takes on the fast route: engine/web tests/bin_mat_mul_alloc.rs)")


{
    "correct": case_correct,
    "gf2": case_gf2,
    "bits": case_bits,
    "freivalds": case_freivalds,
    "threshold": case_threshold,
    "frame": case_frame,
    "preflight": case_preflight,
    "outcomes": case_outcomes,
    "fields": case_fields,
    "oracle": case_oracle,
    "mem": case_mem,
    "wide": case_wide,
    "wideroute": case_wideroute,
    "widecheck": case_widecheck,
    "widemem": lambda: case_mem(True),
}[CASE]()
