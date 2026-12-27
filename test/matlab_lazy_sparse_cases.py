# MATLAB's sparse matrices, their own chunk in the browser (matlab-sparse, web/lib-chunks.mts): MATLAB mode's start
# doesn't import _matlab_sparse.  With a program (argv[1]): run twice, the first run importing it, the second direct,
# with the same output.  Without one: every built-in that the module replaces takes full arguments the same way before
# and after.  Run by test/matlab-lazy-sparse.test.ts; each check prints one "ok ..." line.
import sys
import _matlab as m

assert "_matlab_sparse" not in sys.modules, "MATLAB's start imports _matlab_sparse"
print("ok MATLAB's start doesn't import _matlab_sparse")

if len(sys.argv) > 1:
    import _matlab_examples as ex
    code = sys.argv[1]
    first = ex.run(code)
    assert "_matlab_sparse" in sys.modules, "not imported by: " + code
    second = ex.run(code)
    assert first == second, "first %r, second %r" % (first, second)
    print("ok the first call imports it, and is the direct call: %s" % first.strip().replace("\n", " | "))
else:
    import numpy as np
    A = np.array([[4.0, 1.0, 0.0], [1.0, 3.0, -1.0], [0.0, -1.0, 2.0]])
    Z = np.array([[1 + 2j, 0.0], [3.0, -1j]])
    ARGS = [(), (2.0,), (A,), (Z,), (A.astype(np.float32),), (A > 0,), (np.zeros((0, 0)),), (m.Char("abc"),), (A, 1.0),
            (A, A), (A, 2.0, 1.0), (2.0, 3.0), (2.0, m.Char("like"), A), (m.Char("%d "), A), (A, m.Char("fro")),
            (np.array([[1.0, 2.0, 1.0]]), np.array([[5.0, 6.0, 7.0]])), (m.Str("x"),), (m.Cell([1.0], (1, 1)),)]
    SEED = [m.Char("default")]

    def results(name):
        out = []
        for args in ARGS:
            for nargout in (1, 2):
                m._B["rng"].call(0, SEED)
                try:
                    r = m._B[name].call(nargout, [m.cp(a) for a in args])
                    vals = r if type(r) is list else [r]
                    out.append([(m.class_(v), m._dims(v), m._disp_text(v)) for v in vals if v is not m.NOVAL])
                except m.MatlabError as e:
                    out.append((e.identifier, e.message))
                except Exception as e:
                    out.append(type(e).__name__)
        return out

    skip = {"fprintf"}
    # (the built-ins of the start that the module replaces; fprintf is left out, as it prints)
    probe = """abs accumarray acos acosh acot acoth acsc acsch all angle any arrayfun asec asech asin asinh atan atan2 atanh
        bounds ceil char chol circshift cond conj cos cosh cot csc cumprod cumsum deg2rad diag dot double eig eps exp expm1
        eye false fft2 fftn fftshift find fix flintmax flip fliplr flipud floor gamma ifft2 ifftn ifftshift imag int16 int32 int64 int8
        inv isinf isnan isreal kron log log10 log1p log2 logical lu max mean median min minus mod nnz norm nthroot
        ones permute plus power prod qr rad2deg rand randi randn rdivide real realmax realmin rem repelem repmat reshape rot90
        round sec sign sin single sinh sort sortrows sprintf sqrt squeeze std sum svd tan tanh times tril triu true uint16
        uint32 uint64 uint8 unique var xor zeros"""
    before = {n: results(n) for n in probe.split()}
    # (and those only the module has whose ordinary case is in _matlab: an ordinary full matrix doesn't import it; other
    # arguments do, so they are compared with the function kept from before)
    own = "cast full ishermitian issymmetric isdiag istril istriu nonzeros".split()
    first = {n: m._B[n] for n in own}
    N = A.copy()
    N[0, 1] = np.nan
    FULL = [2.0, True, 1j, A, Z, A.astype(np.float32), Z.astype(np.complex64), A > 0, A - A.T, np.triu(A), np.tril(A), np.diag(np.diag(A)),
            np.triu(A) - np.triu(A).T, 1j * A, N, N * np.eye(3), np.zeros((2, 3)), np.zeros((0, 0)), np.zeros((0, 3)), A[:2], -0.0 * A,
            Z + Z.conj().T, Z - Z.conj().T, np.array([[np.nan]]), np.eye(3) > 0]

    def own_result(b, x, *args):
        r = b.call(1, [m.cp(x), *args])
        return (m.class_(r), m._dims(r), type(r).__name__, m._arr(r).tobytes())

    calls = [(n, x) for n in own if n != "cast" for x in FULL]
    calls += [(n, x, m.Char(w)) for n in ("issymmetric", "ishermitian") for x in FULL for w in ("skew", "nonskew")]
    calls += [("cast", x, m.Char(c)) for x in FULL if not (m._arr(x).dtype.kind == "c") for c in ("double", "single", "int8", "uint32")]
    calls += [("cast", x, m.Char("like"), p) for x in FULL if not (m._arr(x).dtype.kind == "c") for p in (1.0, A.astype(np.float32), True, np.int8(3) * np.ones((1, 1), np.int8))
              if not (p is True and np.any(np.isnan(m._farr(x))))]
    here = [own_result(first[c[0]], *c[1:]) for c in calls]
    assert "_matlab_sparse" not in sys.modules, "a full argument imported _matlab_sparse"
    import _matlab_sparse as sp
    there = [own_result(m._B[c[0]], *c[1:]) for c in calls]
    bad = [(c, a, b) for c, a, b in zip(calls, here, there) if a != b]
    assert not bad, (len(bad), bad[:4])
    assert all(m._B[n] is not first[n] for n in own)
    print("ok %d calls of the built-ins only the module has don't import it, and are the same after" % len(calls))
    changed = {n for n in sp._NATIVE if n in m._SPARSE_START} - skip
    assert changed == set(before), sorted(changed ^ set(before))
    for n in sp._NATIVE:
        f = m._B[n].f
        while hasattr(f, "_versions"):  # (a class's own version, as of complex integers, stands before it)
            f = f._before
        assert f is sp._NATIVE[n], n
    after = {n: results(n) for n in before}
    bad = [(n, a, b) for n in before for a, b in zip(before[n], after[n]) if a != b]
    assert not bad, bad[:5]
    sp.activate()
    active = {n: results(n) for n in before}
    bad = [(n, a, b) for n in before for a, b in zip(before[n], active[n]) if a != b]
    assert not bad, bad[:5]
    print("ok %d built-ins take full arguments the same way before and after" % len(before))
