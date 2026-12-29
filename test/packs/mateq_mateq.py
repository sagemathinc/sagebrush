# scipy.linalg's solvers of matrix equations (engine/algo-mateq-mateq).  The rows down to "---" are pinned from SciPy 1.18.1
# (mateq_mateq.expected is what this program prints there); those after it are Sagebrush's own: where it differs from SciPy
# on purpose, the values from 150 digits, and the memory a call says it needs.
import sys
import warnings
import numpy as np
from scipy import linalg as L

warnings.simplefilter("ignore", DeprecationWarning)
EQUATIONS = L.solve_sylvester, L.solve_continuous_lyapunov, L.solve_discrete_lyapunov, L.solve_continuous_are, L.solve_discrete_are


def ints(n, m, k):
    """an n x m matrix of integers from -5 to 5, in no order"""
    i, j = np.indices((n, m))
    return ((7 * i * i + 3 * j * j * i + 5 * i + 11 * j + k * (i + 2 * j + 1)) % 11 - 5).astype(float)


def show(tag, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        warnings.simplefilter("ignore", DeprecationWarning)
        try:
            x = f()
            # (eight digits; no negative zeros)
            text = " ".join(f"{v:.8g}" for v in (np.round(x, 9) + 0.0).ravel()[:4].tolist())
            print(tag, type(x).__name__, x.dtype, x.shape, x.flags.c_contiguous, x.flags.writeable, *text.split())
        except Exception as e:
            print(tag, type(e).__name__, e)
    for x in w:
        print("   ", x.category.__name__, x.message)


def problem(n, m, z=0.0):
    def part(n, m, k):
        i, j = np.indices((n, m)) + 1.0
        return ((i * i * 383 + j * j * i * 211 + i * j * 97 * k + j * 613) % 1009 - 504) / 512
    a = part(n, n, 1) + z * part(n, n, 3)
    b, s = part(n, m, 2) + z * part(n, m, 5), part(n, m, 4) / 8
    q = part(n, n, 6) + z * part(n, n, 7)
    return a, b, q @ q.conj().T + np.eye(n), 2 * np.eye(m) + np.ones((m, m)), s


# values: real, complex, few and many inputs, with e and s; a Hermitian right side gives exactly such a result
for z in (0.0, 1j):
    for n, m in ((1, 1), (3, 2), (6, 1), (30, 26)):
        a, b, h, r, s = problem(n, m, z)
        shift = 40 * np.eye(n)
        show(f"sylvester {n} {m}", lambda: L.solve_sylvester(a + shift, np.eye(m) + ints(m, m, 8) / 8 + z * ints(m, m, 9) / 8, b))
        show(f"lyapunov {n}", lambda: L.solve_continuous_lyapunov(a + shift, h))
        for method in (None, "direct", "BiLinear") if n < 9 else (None,):
            show(f"discrete {n} {method}", lambda: L.solve_discrete_lyapunov(a / (2 * n), h, method))
        x = L.solve_continuous_are(a / n, b, h, r)
        print(np.array_equal(x, x.conj().T))
        for f in EQUATIONS[3:]:
            show(f"{f.__name__} {n} {m}", lambda: f(a / n, b, h, r))
            show("  s", lambda: f(a / n, b, h, r, s=s))
            show("  e", lambda: f(a / n, b, h, r, 2 * np.eye(n), balanced=False))

# what a matrix may be: lists, integers, read-only, turned, every second row of another; stacks; it is left alone
a, b, h, r, s = problem(4, 2)
fixed = a.copy()
fixed.flags.writeable = False
wide = np.zeros((8, 12))
wide[::2, ::3] = a
for x in (a.tolist(), np.round(4 * a).astype(np.int64), fixed, np.asfortranarray(a), wide[::2, ::3], a[::-1][::-1], np.stack([a, 2 * a])):
    for f in EQUATIONS[1:3]:
        show(f.__name__, lambda: f(x, h))
    for f in EQUATIONS[3:]:
        show(f.__name__, lambda: f(x, b, h, r))
print(np.array_equal(wide[::2, ::3], a), np.array_equal(fixed, a))

# the types of the results
a, b, h = np.array([[2.0, 1], [0, 3]]), np.array([[1.0, 0], [1, 4]]), np.array([[1.0, 2], [2, 4]])
for t in "i1", "i2", "i8", "f4", "f8", "c8", "c16":
    print(t, [f(a.astype(t), h.astype(u)).dtype.name for f in EQUATIONS[1:3] for u in ("i2", "f4", "f8", "c8")],
          [L.solve_sylvester(a.astype(t), b.astype(u), h.astype(v)).dtype.name for u in ("i2", "f4", "c8") for v in ("i2", "f4", "f8")],
          [f(a.astype(t), h, h.astype("f4"), np.eye(2)).dtype.name for f in EQUATIONS[3:]])
no = np.zeros((0, 0))
for f in (lambda: L.solve_sylvester(no, a, np.zeros((0, 2))), lambda: L.solve_sylvester(a, no, np.zeros((2, 0))),
          lambda: L.solve_sylvester(no.astype("f4"), no.astype("f4"), no.astype("f4")), lambda: L.solve_continuous_lyapunov(no, no),
          lambda: L.solve_continuous_lyapunov(1.0, 2.0), lambda: L.solve_discrete_lyapunov(no, no),
          lambda: L.solve_continuous_are(1.0, 1.0, 1.0, 1.0), lambda: L.solve_discrete_are(1, 1, 1, 1)):
    show("small", f)

# errors, in SciPy's order and words; a NaN
one, bad, odd, two = np.eye(2), np.eye(2) * np.nan, np.ones((2, 3)), np.eye(3)
for f in (lambda: L.solve_sylvester(odd, b, h), lambda: L.solve_sylvester(a, odd, h), lambda: L.solve_sylvester(bad, b, h),
          lambda: L.solve_sylvester(a, bad, h), lambda: L.solve_sylvester(a, b, bad), lambda: L.solve_sylvester(1.0, 1.0, 1.0),
          lambda: L.solve_sylvester(np.zeros((0, 2, 2)), b, h), lambda: L.solve_sylvester(a, b),
          lambda: L.solve_continuous_lyapunov(odd, h), lambda: L.solve_continuous_lyapunov(a, odd),
          lambda: L.solve_continuous_lyapunov(a, two), lambda: L.solve_continuous_lyapunov(a, bad), lambda: L.solve_continuous_lyapunov(bad, h),
          lambda: L.solve_continuous_lyapunov(a.astype(object), h), lambda: L.solve_discrete_lyapunov(a, h, "other"),
          lambda: L.solve_discrete_lyapunov(a, bad), lambda: L.solve_discrete_lyapunov(bad, h)):
    show("error", f)
for f in EQUATIONS[3:]:
    for given in ((odd, one, one, one), (a, one, odd, one), (a, one, one, odd), (a, two, one, two), (a, one, two, one), (a, one, one, two),
                  (a, one, b, one), (a, one, one, b), (bad, one, one, one), (a, one, one, bad), (a, one, one, one, odd), (a, one, one, one, two),
                  (a, one, one, one, odd[:, :2]), (a, one, one, one, 0 * one), (a, one, one, one, bad), (a, one, one, one, None, two),
                  (a, 0 * one, one, one), (a.astype(object), one, one, one), (np.zeros((0, 2, 2)), one, one, one), (a, one, one)):
        show(f.__name__, lambda: f(*given))
for off in (1e-14, 1e-13):
    for f in EQUATIONS[3:]:
        show(f"q {off}", lambda: f(a, one, np.array([[1.0, 0.5], [0.5 + off, 1.0]]), one))
        show(f"r {off}", lambda: f(a, one, one, np.array([[1.0, 0.5], [0.5 + off, 1.0]])))
show("singular r", lambda: L.solve_continuous_are(a, one, one, odd[:, :2]))
show("singular r", lambda: L.solve_discrete_are(a, one, one, odd[:, :2]))
show("r = 0", lambda: L.solve_discrete_are(a, one, one, 0 * one))
print(L.solve_lyapunov is L.solve_continuous_lyapunov, {f.__name__ for f in EQUATIONS} < set(L.__all__))
print("---")
try:
    import _algos, _skltree
    from _packs import mateq_mateq
except ImportError:
    sys.exit()

# a singular equation has no answer (SciPy: numbers of 1e15 and more), a nearly singular one has a warning
for f in (lambda: L.solve_sylvester(a, -a, h), lambda: L.solve_continuous_lyapunov([[0, 1], [-1, 0]], h),
          lambda: L.solve_discrete_lyapunov(one, h), lambda: L.solve_discrete_lyapunov(-one, h, "bilinear"),
          lambda: L.solve_sylvester([[1.0]], [[-1 + 2.0 ** -42]], [[1.0]]), lambda: L.solve_sylvester([[1.0]], [[-1 + 2.0 ** -30]], [[1.0]])):
    show("singular", f)
# a stabilizing solution or none: no input, no control over an unstable state, the closed loop on the boundary; X = 0 isn't found
for f, given in ((L.solve_discrete_are, (a, np.zeros((2, 0)), one, no)), (L.solve_discrete_are, (a, [[1], [1]], one, 1)),
                 (L.solve_discrete_are, (0 * a, one, 0 * a, one)), (L.solve_discrete_are, ([[1.0]], [[1.0]], [[0.0]], [[1.0]])),
                 (L.solve_continuous_are, (0 * a, one, 0 * a, one)), (L.solve_continuous_are, ([[-2]], [[1]], [[1]], [[1]], None, [[1]])),
                 (L.solve_continuous_are, (no, np.zeros((0, 1)), no, [[1.0]])),
                 (L.solve_continuous_are, (a.astype(np.uint8), one.astype(np.uint8), one.astype(np.uint8), one.astype(np.uint8)))):
    show(f.__name__, lambda: f(*given))
print(np.signbit(L.solve_sylvester(-one, -one, [[0.0, 1.0], [-0.0, 0.0]])).tolist())
# a complex a with a real b that has complex eigenvalues (SciPy 1.18.1 drops a part of b: the residual is 0.03)
a, b, h, r, s = problem(30, 26, 1j)
a, t = a + 40 * np.eye(30), np.eye(26) + ints(26, 26, 8) / 8
x, y = L.solve_sylvester(a, t, b), L.solve_sylvester(t.T, a.T, b.T).T
print(np.abs(a @ x + x @ t - b).max() < 1e-13, np.abs(y - x).max() < 1e-14)
# X has a condition number of 1e13; its first entries from 150 digits (SciPy: 2 in a thousand off)
x = L.solve_discrete_are(ints(9, 9, 10) / 2, ints(9, 1, 11), np.eye(9), 1.0)
print((np.abs(x[0, :3] / [5045215540.515879, 80362569313.05463, 101920480453.09344] - 1) < 1e-14).tolist(), np.array_equal(x, x.T))
# complex numbers by themselves: the gain and the closed loop beside X
a = np.array([[2.0, 1], [0, 3]]) * 1j
x, k, loops, known = mateq_mateq.riccati(True, a, one, one, one)
print(np.abs((one + x) @ k - x @ a).max() < 1e-14, np.sort(np.abs(loops)).round(9).tolist(), known[1] < 1e-14)

# Memory: with the least bound that lets a call begin, it is never refused later.  Ill-conditioned and unevenly scaled
# equations, which take the longest way.
late = begun = 0
for t, (n, m, z) in enumerate([(40, 40, 0), (90, 2, 0), (2, 70, 1j), (60, 30, 1j), (75, 75, 0), (100, 1, 1j), (30, 30, 1j), (45, 5, 0), (20, 40, 0), (110, 110, 0)]):
    d = 2.0 ** (np.arange(n) * 7 % 23 - 11)
    a, b, h, r, s = problem(n, m, z)
    a = d[:, None] * a / d / n
    near = -a[:m, :m] + 1e-9 * np.eye(m) if m <= n else ints(m, m, 3) / m + z
    calls = [("mateq-linear", (0, z != 0, n, m), (a, near, b)), ("mateq-linear", (2, z != 0, n, n), (a, None, h))]
    if n <= 45:
        calls += [("mateq-riccati", (k, z != 0, n, m, 1), (a, b, h, r, np.eye(n) + a / 9 if t % 2 else None, s)) for k in (0, 1)]
    for name, numbers, arrays in calls:
        arrays = [None if x is None else mateq_mateq._columns(x, np.complex128 if z else np.float64) for x in arrays]
        lengths = [0 if x is None else x.size for x in arrays]
        lo, hi = 0, 1 << 30
        while hi - lo > 1 << 14:
            middle = (lo + hi) // 2
            _skltree._test_bound(middle)
            try:
                _algos.room("mateq", name, lengths, numbers)
                hi = middle
            except MemoryError:
                lo = middle
        _skltree._test_bound(hi)
        try:
            _algos.call("mateq", name, arrays, numbers)
            begun += 1
        except MemoryError:
            late += 1
        _skltree._test_bound(None)
print("calls", begun, "refused after the start:", late)

# MATLAB's icare and idare: the numbers of their pages' examples; then identities
import _matlab_examples as ex


def matlab(code):
    print("\n".join(" ".join(line.split()) for line in ex.run(code).splitlines() if line.strip()))


matlab("""
A = [-1 2 3; 4 5 -6; 7 -8 9]; B = [5;6;-7]; C = [7 -8 9];
[X,K,L] = icare(A,[],C'*C,[],[],[],-B*B'); X, size(K), L = sort(L)'
R = blkdiag(1,-1); BB = [B, zeros(3,1)]; S = [zeros(3,1), C'];
[X2,K,L,info] = icare(A,BB,0,R,S,[],[]); norm(X - X2) < 1e-11, K, info
[X,K,L] = icare(A,BB,0,R,S,[],[],'anti'); X, K, L = sort(L)'
A = [-0.9,-0.3;0.7,0.1]; B = [1;1]; Q = [1,0;0,3]; R = 0.1;
[X,K,L,info] = idare(A,B,Q,R,[],[]); X, K, L = sort(L)', info.Report
[X,K,L] = idare(A,B,Q,R,[],[],'anti'); X, K, L = sort(L)'
""")
# no solution: a closed loop on the boundary, an unstable state that B doesn't reach, a singular pencil; then what is refused
matlab("""
[X,K,L,info] = icare(0,1,0,1); disp([size(X) size(K) L info.Report])
[X,K,L,info] = icare(1,1,1,1,1); disp([size(X) abs(L) < 1e-6 info.Report])
[X,K,L,info] = idare([1 0;0 .5],[1;1],0,1); disp([size(X) size(K) max(abs(L)) info.Report])
[X,K,L,info] = icare([1 2;3 4],zeros(2,1),eye(2),1); disp([size(X) size(K) sort(L)' info.Report])
[X,K,L,info] = idare([1 2;3 4],zeros(2,2),eye(2),zeros(2)); disp([size(X) size(K) L' info.Report])
[X,K,L] = icare([],[],[]); disp([size(X) size(K) size(L)])
[X,K] = icare(single(1),1,1); disp([class(X) ' ' class(K)]), disp([X K])
c = {{1,1,1,0}, {1,1,1,1,0,0}, {[1 2;3 4],[1;1],[1 2;3 4]}, {1,1}, {[1 2;3 4],1,1}, {1,1,NaN}, {1,1,1,1,0,1,0,2}, {1,1,1,'all'}, {[1 2;3 4],[1;1],eye(3)}};
for k = 1:numel(c), try, icare(c{k}{:}), catch e, disp(e.message), end, end
[X,K,L,info] = idare([1 2;2 4],[1;0],eye(2),1,[],[],'anti'); disp([size(X) size(K) info.Report])
""")
matlab("""
rng(3); worst = zeros(1,6); sides = 0;
for t = 1:24
  n = 1 + mod(t,5); m = 1 + mod(t,3); z = mod(t,2)*1i;
  A = randn(n) + z*randn(n); B = randn(n,m) + z*randn(n,m); E = eye(n) + 0.2*randn(n); S = 0.1*randn(n,m);
  M = randn(n); Q = M*M' + eye(n); R = 2*eye(m) + ones(m); F = 0.05*randn(n,1); G = -F*F';
  for anti = 0:1
    o = {'noscaling','anti'}; o = o(1:2*anti);
    [X,K,L,w] = icare(A,B,Q,R,S,E,G,o{:});
    C = A + G*X*E - B*K;
    worst(1) = max(worst(1), norm(A'*X*E + E'*X*A + E'*X*G*X*E - (E'*X*B+S)*(R\\(B'*X*E+S')) + Q)/norm(X)/norm(Q));
    worst(2) = max(worst(2), norm(sort(abs(eig(C,E))) - sort(abs(L)))/norm(L));
    V = [w.U; w.V; w.W];
    worst(3) = max(worst(3), norm([A G B; -Q -A' -S; S' B' R]*V - blkdiag(E,E',zeros(m))*V*(E\\C))/norm(V)/norm(C));
    sides = sides + all((1-2*anti)*real(L) < 0);
    if anti && min(abs(eig(A,E))) < .05, sides = sides + 1; continue, end
    [X,K,L,w] = idare(A,B,Q,R,S,E,o{:});
    C = A - B*K;
    worst(4) = max(worst(4), norm(A'*X*A - E'*X*E - (A'*X*B+S)*K + Q)/norm(X)/norm(Q));
    worst(5) = max(worst(5), norm((B'*X*B+R)*K - (B'*X*A+S'))/norm(X)/norm(K));
    worst(6) = max(worst(6), norm(sort(abs(eig(C,E))) - sort(abs(L)))/norm(L));
    sides = sides + all((1-2*anti)*(abs(L)-1) < 0);
  end
end
disp(worst < 1e-9), disp(sides)
% a nearly singular A: 'anti' has an eigenvalue of 500, then of 5e4, and at 5e6 no digit is known
for d = [1e-2 1e-4 1e-6]
  A = [1 1;1 1+d]; B = [1;2]; Q = [2 1;1 3];
  try, [X,K,L,info] = idare(A,B,Q,1,[],[],'anti'); disp([norm(A'*X*A - X - (A'*X*B)*K + Q)/norm(X) < 1e-7*[1 1e-2], max(abs(L)) > 5/d, info.Report]), catch e, disp(e.message), end
end
""")
