# scipy.linalg.lstsq's driver 'gelsy', scipy.linalg.qr with pivoting, and MATLAB mode's A\B, lsqminnorm and [Q, R, P] = qr(A) by the pivoted QR kernels
# (engine/algo-leastsq-cod-lstsq).  The rows up to "ranks" are SciPy 1.18.1's own output for these lines; the ranks below
# them are the true ones; the MATLAB rows are the numbers printed on the pages of qr, lsqminnorm and mldivide in its
# documentation, or say whether what these promise holds.
import sys
import numpy as np
from scipy.linalg import lstsq, qr


def tidy(x):
    """to 9 digits, and no -0.0"""
    x = np.asarray(x)
    if x.dtype.kind == "c":
        return tidy(np.stack([x.real, x.imag], -1))
    return [tidy(v) if v.ndim else float("%.9g" % v) + 0.0 for v in x] if x.ndim else float("%.9g" % x) + 0.0


def show(tag, a, b, *args, **kw):
    try:
        x, res, rank, s = lstsq(a, b, *args, lapack_driver="gelsy", **kw)
    except Exception as e:
        return print(tag, type(e).__name__, e)
    print(tag, x.dtype, x.shape, res.dtype, res.shape, type(rank).__name__, rank, s, tidy(x) if x.size < 30 else [tidy(np.abs(x).sum()), tidy(x[0])])


r = np.random.default_rng(3)
ints = lambda *shape: r.integers(-9, 10, size=shape).astype(float)
A, b = ints(7, 4), ints(7, 2)
print("scipy")
show("tall", A, b)
show("wide", A.T, ints(4))
show("low rank", ints(6, 2) @ ints(2, 5), ints(6), 1e-10)
show("low rank, wide", ints(4, 2) @ ints(2, 6), ints(4, 3), 1e-10)
show("complex", A + 1j * ints(7, 4), b)
show("complex b", A, b * (1 - 2j))
show("single", np.ones((3, 1), np.float32), np.ones(3, np.float32))
show("single and double", np.ones((3, 1), np.float32), np.ones(3))
show("integers", np.array([[1, 2], [3, 4], [5, 7]]), np.array([1, 0, 2]))
show("a cutoff drops a column", np.diag([4.0, 2.0, 1e-3]), np.ones(3), 1e-2)
show("scaled", A * [1e150, 1.0, 1e-150, 1e-300], b, 0.0)
show("steps and a read-only b", np.repeat(np.repeat(A, 2, 0), 3, 1)[::2, ::3], np.frombuffer(b[:, 0].tobytes()))
show("large", ints(90, 60), ints(90))
for m, n in (0, 3), (3, 0), (0, 0):
    show(f"{m} x {n}", np.zeros((m, n)), np.zeros((m, 2)))
show("wrong shapes", A, np.ones(3))
show("one axis", np.ones(3), np.ones(3))
show("NaN", A, np.full(7, np.nan))
show("text for cond", A, b, "x")

A = r.normal(size=(90, 60))
for tag, a in ("real", A), ("wide", A.T), ("complex", A + 1j * r.normal(size=(90, 60))), ("single", A.astype(np.float32)):
    for mode in "full", "economic", "r":
        *q, R, p = qr(a, mode=mode, pivoting=True)
        # (its last digits are rounding: a sum to 5 digits for single precision, 9 for double)
        digits = 5 if R.dtype == np.float32 else 9
        print("qr", tag, mode, *[(x.dtype.name, x.shape) for x in (*q, R, p)], p[:9].tolist(), "%.*g" % (digits, np.abs(R).sum()),
              not q or bool(np.abs(q[0] @ R - a[:, p]).max() < (1e-5 if digits == 5 else 1e-13)))

print("ranks")
try:
    import _algos
    import _skltree
except ImportError:
    # (SciPy itself, for the rows above)
    sys.exit()
# (at eps, SciPy's own cutoff, it finds rank 2 or 3 for many of the constant ones, and entries of 1e15)
low, at = [], []
for k in range(120):
    # (the last of the four sizes is one for the kernel, which small matrices don't ask)
    n = [2, 3, 5, 25][k % 4]
    low.append(lstsq(np.full((n, n), r.random()), np.ones(n), lapack_driver="gelsy"))
    m = [100, 1000][k % 2]
    u, v = r.normal(size=(m, 2)), r.normal(size=(2, 5))
    at.append(lstsq(u @ v, np.ones(m), lapack_driver="gelsy")[2])
print("constant:", {int(z[2]) for z in low}, max(np.abs(z[0]).max() for z in low) < 1e4, "rank 2:", {int(z) for z in at})
nan = np.ones((3, 3)) * [np.nan, 1, 1]
x, _, k, _ = lstsq(np.eye(3), nan, check_finite=False, lapack_driver="gelsy")
print("NaN in one column of b:", x.tolist(), k)
print("NaN in a:", lstsq(nan, np.ones(3), check_finite=False, lapack_driver="gelsy")[0].tolist())
print("over the largest double:", lstsq([[1e-200]], [[1e200, 1.0]], lapack_driver="gelsy")[0].tolist())

print("matlab")
import _matlab_examples as ex


def matlab(code):
    print("\n".join(" ".join(line.split()) for line in ex.run(code).splitlines() if line.strip()))


matlab("""
x = [2 3]\\8
x = lsqminnorm([2 3], 8)
A = [1 2 3; 4 5 9; 6 7 13]; x = lsqminnorm(A, A(:,2), 'warn')
A = magic(10); A = A(:,1:5); [Q,R,p] = qr(A, "econ", "vector"); R, p
[Q,R,P] = qr(A); disp([norm(A*P - Q*R) < 1e-12, norm(Q'*Q - eye(10)) < 1e-14, size(Q), size(R), all(diff(abs(diag(R))) <= 0)])
[Q,R,P] = qr(single(A), 0); disp([class(R) ' ' class(P)]), disp(P)
[Q,R,P] = qr([1 1i; 1 1]); disp(norm([1 1i; 1 1]*P - Q*R) < 1e-14)
A = magic(8); x = A(:,1:6)\\(260*ones(8,1))
""")
# above and below the size from which A\\B asks the kernel: the basic solution, with n - rank zeros
matlab("""
for n = [6 30]
  A = magic(8); A = repmat(A(:,1:6), 12, n/6) + 0; A = A(1:80,:); b = (1:80)';
  x = A\\b; disp([nnz(x), norm(A'*(A*x - b)) < 1e-7])
  y = lsqminnorm(A, b); disp([norm(y) <= norm(x), norm(A*y - A*x) < 1e-9])
end
x = lsqminnorm([1 1; 1 1], [1; 3], RegularizationFactor=1)
disp(class(lsqminnorm(single([1 1; 1 1]), [1; 3])))
try, lsqminnorm([1 NaN], 1), catch e, disp(e.message), end
try, lsqminnorm([1 2; 3 4], [1; 2; 3]), catch e, disp(e.message), end
try, [Q,R,P] = qr(sparse([1 2; 3 4])), catch e, disp(e.message), end
""")

# `need`: each call under the least bound that admits it.  0 are refused after the start.
def least_bound(kernel, arrays, numbers):
    lo, hi = 0, 1 << 28
    while hi - lo > 4096:
        _skltree._test_bound((lo + hi) // 2)
        try:
            _algos.room("leastsq", kernel, [a.size for a in arrays], numbers)
            hi = (lo + hi) // 2
        except MemoryError:
            lo = (lo + hi) // 2
    _skltree._test_bound(hi)
    # (an error here is one before the start)
    _algos.room("leastsq", kernel, [a.size for a in arrays], numbers)


refused = 0
for m, n, s, c, kind in [(300, 200, 1, 0, "gelsy"), (89, 178, 1, 0, "least"), (475, 89, 1, 0, "basic"), (3000, 40, 30, 0, "gelsy"), (40, 3000, 3, 1, "least"),
                         (301, 34, 1, 1, "gelsy"), (2, 30000, 2, 1, "gelsy"), (30000, 2, 40, 0, "basic"), (350, 104, 0, 0, "qr"), (343, 125, 0, 1, "qr")]:
    a, b = r.normal(size=(n, m * (1 + c))), r.normal(size=(s, m * (1 + c)))
    a[n // 2:] = a[:n - n // 2]
    call = {"gelsy": ("cod_lstsq_gelsy", (a, b), (m, n, s, c, 1e-12)), "qr": ("cod_lstsq_qr", (a,), (m, n, c, 0, 0))}.get(
        kind, ("cod_lstsq_matlab", (a, b), (m, n, s, c, kind == "least", 0, 0.0)))
    least_bound(*call)
    try:
        _algos.call("leastsq", *call)
    except MemoryError:
        refused += 1
_skltree._test_bound(None)
print("refused after the start:", refused)
