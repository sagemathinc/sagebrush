# numpy.linalg and scipy.linalg on matrices large enough for the kernels (engine/algo-eigen-eig-dense) and too small for them,
# against NumPy 2.5.1 and SciPy 1.18.1, whose output is eigen_eig_dense.expected.  Signs and phases of vectors aren't
# determined, nor the order of a general matrix's eigenvalues: those rows print whether the factors give the matrix back.
import hashlib
import warnings

import numpy as np
from scipy import linalg

r = np.random.default_rng(7)
EPS = 2.0 ** -52


def near(a, b, scale=None):
    """whether a is b to rounding, in the norm of b"""
    size = np.abs(b).max() if scale is None else scale
    return bool(np.abs(a - b).max() <= 100 * max(np.shape(a) + (1,)) * EPS * size)


def eye(q):
    return near(q.conj().T @ q, np.eye(q.shape[1]))


def matrix(n, whole=True):
    a = r.normal(size=(n, n))
    return a + 1j * r.normal(size=(n, n)) if whole else a


def digest(*arrays):
    return hashlib.sha256(b"".join(np.ascontiguousarray(a).tobytes() for a in arrays)).hexdigest()[:16]


def error(f, *args, **kw):
    try:
        f(*args, **kw)
        return "no error"
    except Exception as e:
        return f"{type(e).__name__}: {e}"


print("complex eig, eigvals: A V = V D, unit vectors, each eigenvalue once")
for n in (1, 2, 5, 10, 40, 80):
    a = matrix(n)
    w, v = np.linalg.eig(a)
    x = np.linalg.eigvals(a)
    pairs = np.abs(w[:, None] - x)
    print(n, w.dtype, v.dtype, near(a @ v, v * w, np.abs(a).sum()), near(np.sqrt((np.abs(v) ** 2).sum(0)), np.ones(n)),
          bool((pairs.min(0) < 1e-10).all() and (pairs.min(1) < 1e-10).all()), near(w.sum(), np.trace(a), np.abs(a).sum()))
w = np.linalg.eigvals(np.diag(np.arange(1, 41) * (1 + 2j)) + np.triu(np.ones((40, 40)), 1))
print(np.sort_complex(w).round(6)[[0, 1, 20, 39]].tolist())

print("complex Hermitian: ascending, orthonormal, one triangle read")
for n in (1, 5, 10, 60):
    a = matrix(n)
    h = a + a.conj().T
    w, v = np.linalg.eigh(h)
    print(n, w.dtype, v.dtype, bool((np.diff(w) >= 0).all()), near(h @ v, v * w, np.abs(h).sum()), eye(v),
          near(np.linalg.eigvalsh(np.tril(h) + np.triu(a, 1)), w), near(np.linalg.eigvalsh(np.triu(h) + np.tril(a, -1), "U"), w),
          near(linalg.eigh(h, eigvals_only=True), w))
print(np.linalg.eigvalsh(np.array([[1, 2j], [-2j, 3]])).round(9).tolist(), np.linalg.eigh(np.array([[1, 2j], [-2j, 3]], "c8"))[1].dtype)

print("Schur and Hessenberg forms: Q T Q^H = A, and T's zeros")
for n, whole in ((6, True), (30, True), (20, False), (170, False)):
    a = matrix(n, whole)
    t, z = linalg.schur(a)
    print("schur", n, t.dtype, near(z @ t @ z.conj().T, a, np.abs(a).sum()), eye(z), not np.tril(t, -1 if whole else -2).any(),
          whole or not (np.diag(t, -1)[1:] * np.diag(t, -1)[:-1]).any())
for n, whole in ((12, False), (60, False), (60, True)):
    a = matrix(n, whole)
    h, q = linalg.hessenberg(a, calc_q=True)
    print("hessenberg", n, h.dtype, near(q @ h @ q.conj().T, a, np.abs(a).sum()), eye(q), not np.tril(h, -2).any())

print("matrix_balance: LAPACK's own powers of 2 and permutation, bit for bit")
for n, whole in ((3, False), (8, True), (30, False), (30, True)):
    a = matrix(n, whole) * 2.0 ** r.integers(-30, 30, (n, 1)) * 2.0 ** r.integers(-30, 30, n) * (r.random((n, n)) < .4)
    if n > 3:  # (some eigenvalues isolated: a block triangular matrix, its rows and columns shuffled)
        p = r.permutation(n)
        k = n // 4
        a = np.where(np.arange(n)[:, None] > np.arange(n), 0, a) + np.pad(np.tril(a[k:-k, k:-k], -1), k)
        a = a[p][:, p]
    for kw in ({}, {"permute": 0}, {"scale": 0}):
        b, (scale, perm) = linalg.matrix_balance(a, separate=1, **kw)
        b2, t = linalg.matrix_balance(a, **kw)
        print(n, b.dtype, digest(b + 0.0), digest(scale, perm.astype(np.int64)), int((perm != np.arange(n)).sum()), digest(b2 + 0.0, t))

print("eigh_tridiagonal")
for n in (2, 30, 200):
    d, e = r.normal(size=n), r.normal(size=n - 1)
    a = np.diag(d) + np.diag(e, 1) + np.diag(e, -1)
    w, v = linalg.eigh_tridiagonal(d, e)
    i, u = linalg.eigh_tridiagonal(d, e, select="i", select_range=(1, n // 2))
    x = linalg.eigvalsh_tridiagonal(d, e, select="v", select_range=(-0.5, 0.7))
    print(n, near(a @ v, v * w, np.abs(a).sum()), eye(v), near(i, w[1:n // 2 + 1], 9), u.shape, near(a @ u, u * i, 9 * n), len(x),
          bool(((x > -0.5) & (x <= 0.7)).all()))
w = linalg.eigvalsh_tridiagonal(np.full(1000, 2.0), np.full(999, -1.0))
print(near(w, 4 * np.sin(np.arange(1, 1001) * np.pi / 2002) ** 2))

print("results that leave the range are inf; huge and tiny matrices keep their digits")
a = np.full((12, 12), 1.7e308 + 0j)
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    print(np.isinf(np.linalg.eigvals(a).real).sum(), np.isinf(np.linalg.eigvalsh(a)).sum())
a = matrix(20)
for s in (2.0 ** 900, 2.0 ** -900):
    t, z = linalg.schur(a * s)
    print(near(z @ (t / s) @ z.conj().T, a, np.abs(a).sum()), near(np.linalg.eigvalsh((a + a.conj().T) * s) / s, np.linalg.eigvalsh(a + a.conj().T)))

print("errors, empty matrices")
bad = np.ones((12, 12), complex)
bad[3, 4] = np.nan
print(error(np.linalg.eig, bad), "|", error(np.linalg.eigvals, bad), "|", error(np.linalg.eigh, bad[:5]))
print(error(linalg.schur, bad), "|", error(linalg.matrix_balance, bad), "|", error(linalg.matrix_balance, bad[:5]))
print(error(linalg.eigh_tridiagonal, [1, 2], [1, 2]), "|", error(linalg.eigh_tridiagonal, [1, 2], [1], select="x"))
print(error(linalg.eigh_tridiagonal, [1, 2j], [1]), "|", error(linalg.eigh_tridiagonal, [1, 2], [1], select="i", select_range=(0, 2)))
print([x.shape for x in np.linalg.eig(np.empty((0, 0), complex))], [x.shape for x in np.linalg.eigh(np.empty((0, 0), complex))],
      [x.shape for x in linalg.matrix_balance(np.empty((0, 0)))])

# A call is let in only if its memory suffices to the end: each kernel under the tightest bound that lets it in.
late = 0
try:
    import _algos
    import _skltree
except ImportError:
    _algos = None  # (the reference)
if _algos:
    MB = 2 ** 20

    def admitted(bound, kernel, lengths, numbers):
        _skltree._test_bound(bound)
        try:
            _algos.room("eigen", kernel, lengths, numbers)
            return True
        except MemoryError:
            return False

    for kernel, n, z, flags in (("eig_dense", 25, 1, (1, 1, 1, 0)), ("eig_dense", 130, 0, (1, 0, 1, 0)), ("eig_dense", 100, 1, (1, 0, 1, 1)),
                                ("eig_dense", 160, 1, (0, 0, 0, 0)), ("schur", 80, 1, (1,)), ("schur", 160, 0, (1,)), ("hessenberg", 200, 1, (1,)),
                                ("balance", 300, 1, (1, 1)), ("eigh", 140, 1, (1, 1)), ("eigh", 200, 0, (0, 1)), ("tridiagonal", 300, 0, (1,))):
        if kernel == "tridiagonal":
            arrays, numbers = [r.normal(size=n), r.normal(size=n - 1)], flags
        else:
            arrays, numbers = [r.normal(size=(n, n * (1 + z)))], (n, z, *flags)
        lengths = [a.size for a in arrays]
        lo, hi = MB, 400 * MB
        while hi - lo > 65536:
            mid = (lo + hi) // 2
            lo, hi = (lo, mid) if admitted(mid, kernel, lengths, numbers) else (mid, hi)
        assert admitted(hi, kernel, lengths, numbers), kernel
        try:
            assert type(_algos.call("eigen", kernel, arrays, numbers)) is tuple, kernel
        except MemoryError:
            late += 1
        finally:
            _skltree._test_bound(None)
    assert _algos._state() == (0, 0), _algos._state()
print("calls refused after their start:", late)

# MATLAB's eig, schur, hess, balance, condeig, ldl, subspace and sylvester, by what defines their results
if _algos:
    import _matlab_examples as ex

    def matlab(code):
        print("\n".join(" ".join(line.split()) for line in ex.run(code).splitlines() if line.strip()))

    # real and complex, Hermitian, with a definite, a singular and an ordinary B, and entries of 1e300 and 1e-300
    matlab("""
rng(4); bad = 0; count = 0; worst = zeros(1,4);
for t = 1:60
  n = 1 + mod(t,7); z = mod(floor(t/2),2)*1i; h = mod(t,3) == 0; p = mod(t,4); sc = 10^(300*(mod(t,11)==0) - 300*(mod(t,13)==0));
  A = randn(n) + z*randn(n); if h, A = (A + A')/2; end, A = A*sc;
  if p > 0
    B = randn(n) + z*randn(n);
    if p == 1, B = B*B' + eye(n); B = (B+B')/2; elseif p == 2, B(:,1) = 0; end
    [V,D,W] = eig(A,B); e = eig(A,B); d = diag(D); f = isfinite(d);
    r = norm(A*V(:,f)/sc - B*V(:,f)*(D(f,f)/sc))/(norm(A)/sc*norm(V(:,f)) + norm(B*V(:,f)*(D(f,f)/sc)) + realmin);
    l = norm(W(:,f)'*A/sc - (D(f,f)/sc)*W(:,f)'*B)/(norm(A)/sc*norm(W(:,f)) + norm(B)*norm(D(f,f)/sc) + realmin);
    if any(~f), r = max(r, norm(B*V(:,~f))/norm(B)); end
    k = nnz(~f) == (p == 2);
  else
    [V,D,W] = eig(A); e = eig(A); d = diag(D);
    r = norm(A/sc*V - V*(D/sc))/norm(A/sc); l = norm(W'*A/sc - (D/sc)*W')/norm(A/sc); k = true;
  end
  s = norm(sort(abs(1./(d/sc))) - sort(abs(1./(e/sc))))/norm(1./(d/sc));
  worst = max(worst, [r l s 0]); count = count + 1;
  if ~k || r > 1e-12 || l > 1e-11 || s > 1e-10, bad = bad + 1; disp([t n imag(z) h p sc r l s k]), end
end
disp([count bad])
A = [2 1i;-1i 3]; B = [2 .5i;-.5i 1];
for k = {'chol','qz'}, [V,D] = eig(A,B,k{1}); disp([norm(A*V-B*V*D) < 1e-14, norm(V'*B*V-eye(2)) < 1e-14, isreal(D)]), end
B = [2 .5;.5 1]*1e200; [V,D] = eig([2 1;1 3]*1e-100,B); disp(norm(V'*(B*V)-eye(2)) < 1e-14), B = [2 .5i;-.5i 1];
try, eig(A, -B, 'chol'), catch e, disp(e.message), end
disp(eig([1 NaN; 0 1])'), disp(eig(5)), disp(eig(1+2i)), [V,D] = eig(single([2 1i;-1i 2])); disp([class(V) ' ' class(D)]), disp(size(eig(zeros(0,0))))
disp(diag(schur(diag([3 1i 2])))')
""")
    matlab("""
rng(8); worst = zeros(1,9);
for t = 1:40
  n = 1 + mod(t,8); z = mod(t,2)*1i; A = randn(n) + z*randn(n); if mod(t,5) == 0, A = A*1e200; end, a = norm(A);
  if mod(t,3) == 0, d = 10.^(8*rand(n,1)); A = diag(d)*A/diag(d); a = norm(A); end
  [U,T] = schur(A); S = schur(A); worst(1) = max([worst(1) norm(U*T*U'-A)/a norm(U'*U-eye(n)) norm(S-T)/a norm(tril(T,-1-isreal(A)))/a]);
  [U,T] = schur(A,'complex'); worst(2) = max([worst(2) norm(U*T*U'-A)/a norm(U'*U-eye(n)) norm(tril(T,-1))/a]);
  [P,H] = hess(A); K = hess(A); worst(3) = max([worst(3) norm(P*H*P'-A)/a norm(P'*P-eye(n)) norm(K-H)/a norm(tril(H,-2))/a]);
  [T,B] = balance(A); C = balance(A); worst(4) = max([worst(4) norm(T*B-A*T)/norm(A*T) norm(C-B)/norm(B)]);
  [s,p,B] = balance(A); T = diag(s); T(p,:) = T; worst(4) = max(worst(4), norm(T*B-A*T)/norm(A*T));
  B = balance(A,'noperm'); worst(4) = max(worst(4), abs(norm(sort(abs(eig(B)))) - norm(sort(abs(eig(A)))))/a);
  [V,D,s] = condeig(A/a); c = condeig(A/a); W = inv(V)'; e = sqrt(sum(abs(W).^2,1))'; worst(5) = max([worst(5) norm(A/a*V-V*D) norm(s-e)/norm(e) norm(c-e)/norm(e)]);
  M = A + A'; [L,D,P] = ldl(M); [F,D2] = ldl(M); [Q,D3,p] = ldl(M,'upper','vector');
  worst(6) = max([worst(6) norm(P'*M*P-L*D*L')/a norm(M-F*D2*F')/a norm(M(p,p)-Q'*D3*Q)/a norm(triu(L,1)) norm(tril(Q,-1)) norm(tril(D,-2))/a]);
  m = 1 + mod(t,3); B = randn(m) + z*randn(m); C = randn(n,m); X = sylvester(A/a+3*eye(n),B+3*eye(m),C); worst(7) = max(worst(7), norm((A/a+3*eye(n))*X+X*(B+3*eye(m))-C));
  [Q,R] = qr(real(randn(n+2))); k = min(n,2); x = rand*1.5; Y = Q(:,1:k); Y(:,1) = cos(x)*Q(:,1) + sin(x)*Q(:,n+2); worst(8) = max(worst(8), abs(subspace(Q(:,1:k),Y*randn(k)) - x));
  [U,S,V] = svd(A); [U2,S2,V2] = svd([A;A],"econ"); worst(9) = max([worst(9) norm(U*S*V'-A)/a norm(U2*S2*V2'-[A;A])/a norm(svd(A)-diag(S))/a norm(V'*V-eye(n))]);
end
disp(worst < [1e-13 1e-13 1e-13 1e-13 1e-8 1e-12 1e-12 1e-8 1e-13])
disp(balance([1 100;0.01 1]))
for f = {@schur, @hess, @balance, @condeig, @ldl}
  g = f{1}; disp(size(g([]))), disp(class(g(single(2))))
  try, g([1 2 3]), catch e, disp(e.message), end
  try, g([1 NaN;NaN 1]), catch e, disp(e.message), end
end
try, schur(1,'x'), catch e, disp(e.message), end
try, sylvester(1,-1,1), catch e, disp(e.message), end
""")
