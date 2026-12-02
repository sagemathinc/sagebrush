# Fixtures from NumPy 2.5.1. Compare vector phases only where they are fixed
# by the decomposition; assert shapes and result dtypes independently.
import numpy as np


def pin(actual, expected, dtype):
    actual = np.asarray(actual)
    expected = np.asarray(expected, dtype=dtype)
    assert actual.dtype == np.dtype(dtype), actual.dtype
    assert actual.shape == expected.shape, (actual.shape, expected.shape)
    tol = 2e-6 if dtype in (np.complex64, np.float32) else 2e-14
    assert np.allclose(actual, expected, rtol=tol, atol=tol), (actual, expected)


def error(f, kind, msg):
    try:
        f()
    except Exception as e:
        assert type(e) is kind and str(e) == msg, (type(e).__name__, str(e))
    else:
        raise AssertionError("missing " + kind.__name__)


for ct, rt in ((np.complex64, np.float32), (np.complex128, np.float64)):
    a = np.array([[1-2j, 4-1j], [3+2j, 1j]], dtype=ct)
    b = np.array([2-3j, 5+2j], dtype=ct)
    x = [1.4500000000000002-0.4000000000000001j, 0.3+0.15000000000000002j]
    inv = [[-0.025-0.075j, 0.275-0.175j], [0.275+0.075j, -0.025+0.175j]]
    pair = np.stack([a, -a])[:, None]
    zero = np.array([[0j]], dtype=ct)

    pin(np.linalg.solve(a, b), x, ct)
    pin(np.linalg.solve(pair, b), [[x], [[-z for z in x]]], ct)
    rhs = np.stack([b, -b])[..., None][None, ...]
    pin(np.linalg.solve(pair, rhs), [[[[s * z] for z in x] for s in (1, -1)],
                                     [[[s * z] for z in x] for s in (-1, 1)]], ct)
    real = np.array([[2]], dtype=rt)
    pin(np.linalg.solve(real, np.array([2j], dtype=ct)), [1j], ct)
    error(lambda: np.linalg.solve(zero, np.empty((1, 0), dtype=ct)),
          np.linalg.LinAlgError, "Singular matrix")
    error(lambda: np.linalg.solve(a, np.ones(1, dtype=ct)), ValueError,
          "solve1: Input operand 1 has a mismatch in its core dimension 0, with gufunc signature "
          "(m,m),(m)->(m) (size 1 is different from 2)")
    error(lambda: np.linalg.solve(np.stack([a, a]), np.ones((3, 2, 1), dtype=ct)), ValueError,
          "operands could not be broadcast together with remapped shapes [original->remapped]: "
          "(2,2,2)->(2,newaxis,newaxis) (3,2,1)->(3,newaxis,newaxis)  and requested shape (2,1)")
    error(lambda: np.linalg.solve(np.array([[1+2j, 1+2j], [3+4j, 3+4j]], dtype=ct), b),
          np.linalg.LinAlgError, "Singular matrix")
    # (a stack with no right-hand side columns still factors each matrix)
    singular = np.array([[1+1j, 2+2j], [1j, 2j]], dtype=ct)
    error(lambda: np.linalg.solve(np.stack([singular, singular]), np.empty((2, 2, 0), dtype=ct)),
          np.linalg.LinAlgError, "Singular matrix")
    pin(np.linalg.solve(np.stack([a, a]), np.empty((2, 2, 0), dtype=ct)), np.empty((2, 2, 0)), ct)
    print("solve", np.dtype(ct).name)

    pin(np.linalg.inv(a), inv, ct)
    pin(np.linalg.inv(pair), [[inv], [[[-z for z in row] for row in inv]]], ct)
    pin(np.linalg.inv(np.empty((0, 2, 2), dtype=ct)), np.empty((0, 2, 2)), ct)
    error(lambda: np.linalg.inv(zero), np.linalg.LinAlgError, "Singular matrix")
    print("inv", np.dtype(ct).name)

    pin(np.linalg.det(a), -11.999999999999998-3.999999999999999j, ct)
    pin(np.linalg.det(pair), [[-12-4j], [-12-4j]], ct)
    pin(np.linalg.det(zero), 0j, ct)
    pin(np.linalg.det(np.empty((2, 0, 0), dtype=ct)), [1 + 0j, 1 + 0j], ct)
    print("det", np.dtype(ct).name)

    sign = -0.9486832980505139-0.31622776601683794j
    logabs = 2.5375869076169133
    d = np.linalg.slogdet(a)
    pin(d.sign, sign, ct)
    pin(d.logabsdet, logabs, rt)
    d = np.linalg.slogdet(pair)
    pin(d.sign, [[sign], [sign]], ct)
    pin(d.logabsdet, [[logabs], [logabs]], rt)
    d = np.linalg.slogdet(zero)
    pin(d.sign, 0j, ct)
    assert d.logabsdet == -np.inf
    print("slogdet", np.dtype(ct).name)

    h = np.array([[2+9j, 1+2j], [13j, 5-5j]], dtype=ct)
    ch = [[1.4142135623730951, 0.7071067811865475+1.414213562373095j], [0j, 1.5811388300841898]]
    pin(np.linalg.cholesky(h, upper=True), ch, ct)
    pin(np.linalg.cholesky(np.stack([h.conj().T] * 2)), np.stack([np.array(ch).conj().T] * 2), ct)
    error(lambda: np.linalg.cholesky(h), np.linalg.LinAlgError, "Matrix is not positive definite")
    error(lambda: np.linalg.cholesky(np.array([[-1+2j]], dtype=ct)),
          np.linalg.LinAlgError, "Matrix is not positive definite")
    print("cholesky", np.dtype(ct).name)

    r = np.array([[2+1j, 3j], [3+4j, -2], [1, 2-3j]], dtype=ct)
    hraw = [[-5.5677643628300215, 0.45825997084055187+0.4680034762386534j,
             0.12987175269905077-0.017161178185849894j],
            [0.17960530202677494-1.9756583222945236j, -4.697288167552877,
             0.5794132497023846-0.4652964843637274j]]
    traw = [1.3592106040535499+0.1796053020267749j, 1.0874826702602116-0.4675227607191703j]
    hqr, tau = np.linalg.qr(r, mode="raw")
    pin(hqr, hraw, ct)
    pin(tau, traw, ct)
    q, qr = np.linalg.qr(np.stack([r, r]), mode="complete")
    assert q.shape == (2, 3, 3) and qr.shape == (2, 3, 2)
    pin(q @ qr, np.stack([r, r]), ct)
    pin(q[0].conj().T @ q[0], np.eye(3), ct)
    pin(np.linalg.qr(r, mode="r"), [[hraw[0][0], hraw[1][0]], [0j, hraw[1][1]]], ct)
    print("qr", np.dtype(ct).name)

    for r1 in (r, r.conj().T):
        u, s, vh = np.linalg.svd(r1, full_matrices=False)
        pin(s, [6.310685513706583, 4.144303119596089], rt)
        assert u.shape == (r1.shape[0], 2) and vh.shape == (2, r1.shape[1])
        pin((u * s) @ vh, r1, ct)
        pin(u.conj().T @ u, np.eye(2), ct)
        pin(vh @ vh.conj().T, np.eye(2), ct)
    pin(np.linalg.svd(h.conj().T, compute_uv=False, hermitian=True),
        [6.192582403567252, 0.8074175964327477], rt)
    # Hermitian route with vectors: Vh carries the eigenvalues' signs, and singular values tied in magnitude come
    # in NumPy's order (the larger eigenvalue index first).
    for d, uw, vw in (([2, -2, 1], np.eye(3), np.diag([1, -1, 1])), ([-1, 1], [[0, 1], [1, 0]], [[0, 1], [-1, 0]])):
        u, s, vh = np.linalg.svd(np.diag(np.array(d, dtype=ct)), hermitian=True)
        pin(u, uw, ct)
        pin(s, sorted(np.abs(d), reverse=True), rt)
        pin(vh, vw, ct)
    indefinite = np.array([[1, 2j, 0], [-2j, -1, 1-1j], [0, 1+1j, 0.5]], dtype=ct)
    u, s, vh = np.linalg.svd(indefinite, hermitian=True)
    pin(s, [2.7040897035169715, 2.5519931296246443, 0.6520965738923261], rt)
    pin((u * s) @ vh, indefinite, ct)
    pin(np.diag(vh @ u), [-1, 1, 1], ct)
    u, s, vh = np.linalg.svd(np.stack([indefinite, -indefinite]), hermitian=True)
    pin([np.diag(m) for m in vh @ u], [[-1, 1, 1], [1, -1, -1]], ct)
    pin(np.linalg.svd(np.empty((0, 0), dtype=ct), compute_uv=False, hermitian=True), np.empty(0), rt)
    u, s, vh = np.linalg.svd(np.empty((0, 0), dtype=ct), hermitian=True)
    pin(u, np.empty((0, 0)), ct)
    pin(s, np.empty(0), rt)
    pin(vh, np.empty((0, 0)), ct)
    u, s, vh = np.linalg.svd(np.array([[1j, 2j], [2j, 4j], [0, 0]], dtype=ct))
    pin(s, [5.000000000000001, 9.539438735234933e-17], rt)
    pin(u.conj().T @ u, np.eye(3), ct)
    print("svd", np.dtype(ct).name)

    w, v = np.linalg.eig(a)
    pin(w, [4, -3-1j], ct)
    pin(abs(v), [[0.752772652709081, 0.7071067811865475],
                 [abs(0.4428074427700477+0.4870881870470525j), 0.7071067811865475]], rt)
    pin(a @ v, v * w, ct)
    error(lambda: np.linalg.eig(np.array([[np.inf + 1j]], dtype=ct)),
          np.linalg.LinAlgError, "Array must not contain infs or NaNs")
    print("eig", np.dtype(ct).name)

    w, v = np.linalg.eigh(h, UPLO="u")
    pin(w, [0.807417596432747, 6.192582403567252], rt)
    selected = np.array([[2, 1+2j], [1-2j, 5]], dtype=ct)
    pin(selected @ v, v * w, ct)
    pin(v.conj().T @ v, np.eye(2), ct)
    error(lambda: np.linalg.eigh(h, UPLO="upper"), ValueError, "UPLO argument must be 'L' or 'U'")
    print("eigh", np.dtype(ct).name)

    p = [[0.08375000000000002-0.02375j, 0.00375+0.036250000000000004j],
         [-0.021250000000000005+0.02375j, 0.058750000000000004-0.03625000000000001j]]
    pin(np.linalg.matrix_power(pair, -2), [[p], [p]], ct)
    pin(np.linalg.matrix_power(a, 0), np.eye(2), ct)
    error(lambda: np.linalg.matrix_power(a, 1.0), TypeError, "exponent must be an integer")
    error(lambda: np.linalg.matrix_power(zero, -1), np.linalg.LinAlgError, "Singular matrix")
    print("matrix_power", np.dtype(ct).name)

# An equivalent real system gives 1+0j in the large-pivot row. The reference
# complex triangular solve computes a reciprocal whose denominator overflows.
with np.errstate(all="ignore"):
    pin(np.linalg.solve([[1e308+1e308j]], [1e308]), [0j], np.complex128)
    tiny = np.linalg.solve([[1e-310j]], [1e-310])[0]
    assert np.isnan(tiny.real) and np.isnan(tiny.imag)
