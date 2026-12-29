"""scipy.linalg's solvers of matrix equations and MATLAB's sylvester, over the kernels of engine/algo-mateq-mateq.

The checks of the arguments, their order and messages are those of SciPy 1.18.1's scipy/linalg/_solvers.py (BSD 3-Clause,
see NOTICE.md).  Everything is computed in float64 or complex128.
"""

import warnings

import numpy as np
import _algos

from numpy.linalg import LinAlgError
from scipy.linalg import LinAlgWarning, _batch

SYLVESTER, STEIN, LYAPUNOV, DISCRETE_LYAPUNOV = range(4)

# The kernels' own errors (engine/algos-mateq/src/mateq.rs, `code`)
_TOO_LARGE, _NOT_FINITE, _Q, _R, _E, _R_SINGULAR, _SINGULAR, _SCHUR, _OVERFLOW, _UNDERFLOW, _INACCURATE, _NONE, _UNCERTAIN = range(-10, -23, -1)
_LINEAR_ERRORS = {
    _TOO_LARGE: "The matrices are too large for the Schur form.",
    _SINGULAR: "The matrix equation is singular to working precision: it has no solution, or more than one.",
    _SCHUR: "Schur form not found. Possibly ill-conditioned.",
    _OVERFLOW: "The solution of the matrix equation is too large for double precision.",
    _UNDERFLOW: "The solution of the matrix equation is too small for double precision.",
    _INACCURATE: "The matrix equation is too ill-conditioned: no solution with a small residual was found.",
}
# With a smaller reciprocal condition number an answer can have fewer than about three right digits
_DOUBTFUL = 1e-12


def _columns(a, dtype):
    """A matrix as the kernels take it: float64, column by column, a complex number as two."""
    a = np.ascontiguousarray(a.T, dtype=dtype)
    if dtype is np.complex128:
        pairs = np.empty(a.shape + (2,))
        pairs[..., 0], pairs[..., 1] = a.real, a.imag
        return pairs
    return a


def _complex(pairs):
    z = np.empty(pairs.shape[:-1], dtype=np.complex128)
    z.real, z.imag = pairs[..., 0], pairs[..., 1]
    return z


def _matrix(columns, dtype):
    """A result back: C-contiguous, without the kernels' negative zeros."""
    if dtype is np.complex128:
        columns = _complex(columns)
    return np.ascontiguousarray(columns.T) + 0.0


def linear(equation, a, b, c):
    """X and the estimated reciprocal condition number of the equation, or the kernel's error: 0: A X + X B = C,
    1: A X B - X + C = 0, 2: A X + X A^H = C, 3: A X A^H - X + C = 0.  b is None in the last two."""
    dtype = np.complex128 if any(x is not None and x.dtype.kind == "c" for x in (a, b, c)) else np.float64
    got = _algos.call("mateq", "mateq-linear", [None if x is None else _columns(x, dtype) for x in (a, b, c)],
                      (equation, dtype is np.complex128, *c.shape))
    if type(got) is int:
        return got, 0.0
    return _matrix(got[0], dtype), float(got[1][1])


def _solved(equation, a, b, c, single=False):
    # (called by `one` in a public function below, that by `_batch`, that by the public function, and that by scipy.linalg's)
    x, rcond = linear(equation, a, b, c)
    if type(x) is int:
        if x == _NOT_FINITE:
            raise ValueError("array must not contain infs or NaNs")
        raise LinAlgError(_LINEAR_ERRORS[x])
    if rcond < _DOUBTFUL:
        warnings.warn(f"Ill-conditioned matrix equation (rcond={rcond:.6g}): result may not be accurate.", LinAlgWarning,
                      stacklevel=6)
    if single:
        x = x.astype(np.complex64 if x.dtype.kind == "c" else np.float32)
    return x


def _real_or_complex(x):
    """x as numbers the kernels take: float128, bool and the integers become float64"""
    return x if x.dtype.kind in "fc" else x.astype(np.float64)


def _single(*schur, rest):
    """whether SciPy's result is of single precision: `schur` go through a Schur form (integers become float64), `rest`
    is multiplied by its float32 factors"""
    return (all(x.dtype.char in "?efF" for x in schur)
            and np.result_type(np.float32, rest.dtype) in (np.float32, np.complex64))


def _validated(a, what=None):
    """SciPy's _asarray_validated and np.atleast_2d"""
    if a.dtype == object:
        raise ValueError("object arrays are not supported")
    if a.dtype.kind not in "biufc":
        raise ValueError(f"array type {a.dtype.name} is not supported")
    if a.dtype.kind in "fc" and not np.isfinite(a).all():
        raise ValueError("array must not contain infs or NaNs")
    a = np.atleast_2d(a)
    if what and a.shape[0] != a.shape[1]:
        raise ValueError(f"Matrix {what} should be square.")
    return a


def _arrays(name, **arrays):
    """The arguments as arrays with the number of their core axes, for `_batch`."""
    made = []
    for key, x in arrays.items():
        if x is None:
            raise TypeError(f"{name}: {key} must be a matrix, not None")
        # (a masked array's data, as SciPy takes it)
        made.append((np.asarray(x), 2))
    return made


def solve_sylvester(a, b, q):
    def one(a, b, q):
        if a.dtype.kind in "OU" or b.dtype.kind in "OU" or q.dtype.kind in "OU":
            # (an object array of numbers is one of float64 or complex128, as SciPy's LAPACK takes it)
            a, b, q = (x if x.dtype.kind in "biufc" else _numbers(x) for x in (a, b, q))
        single = _single(a, b, rest=q)
        for x in (a, b):
            if x.ndim != 2 or x.shape[0] != x.shape[1]:
                raise ValueError("expected square matrix")
        if q.ndim != 2 or q.shape != (len(a), len(b)):
            raise ValueError(f"Matrix q should have the shape {(len(a), len(b))}, not {q.shape}.")
        a, b, q = map(_real_or_complex, (a, b, q))
        for x in (a, b):
            if not np.isfinite(x).all():
                raise ValueError("array must not contain infs or NaNs")
        if not np.isfinite(q).all():
            kind = np.result_type(a, b, q).kind
            return np.full(q.shape, np.nan, dtype=np.dtype(kind + str((4 if single else 8) * (2 if kind == "c" else 1))))
        return _solved(SYLVESTER, a, b, q, single)
    return _batch(one, *_arrays("solve_sylvester", a=a, b=b, q=q), wrapped="solve_sylvester")


def _numbers(x):
    try:
        return x.astype(np.float64)
    except TypeError:
        return x.astype(np.complex128)


def solve_continuous_lyapunov(a, q):
    def one(a, q):
        single = _single(a, rest=q)
        a, q = _validated(a), _validated(q)
        for name, x in (("a", a), ("q", q)):
            if x.shape[0] != x.shape[1]:
                raise ValueError(f"Matrix {name} should be square.")
        if a.shape != q.shape:
            raise ValueError("Matrix a and q should have the same shape.")
        return _solved(LYAPUNOV, _real_or_complex(a), None, _real_or_complex(q), single)
    return _batch(one, *_arrays("solve_continuous_lyapunov", a=a, q=q), wrapped="solve_continuous_lyapunov")


def solve_discrete_lyapunov(a, q, method=None):
    # (both methods stand for the one equation, which the kernel solves without either: engine/algo-mateq-mateq/SPEC.md)
    if method is not None and method.lower() not in ("direct", "bilinear"):
        raise ValueError(f"Unknown solver {method}")

    def one(a, q):
        for name, x in (("a", a), ("q", q)):
            if x.ndim != 2 or x.shape[0] != x.shape[1]:
                raise ValueError(f"Matrix {name} should be square.")
        if a.shape != q.shape:
            raise ValueError("Matrix a and q should have the same shape.")
        return _solved(DISCRETE_LYAPUNOV, _real_or_complex(_validated(a)), None, _real_or_complex(_validated(q)))
    return _batch(one, *_arrays("solve_discrete_lyapunov", a=a, q=q), wrapped="solve_discrete_lyapunov")


_BOUNDARY = {False: "The associated Hamiltonian pencil has eigenvalues too close to the imaginary axis",
             True: "The associated symplectic pencil has eigenvalues too close to the unit circle"}


_NOT_KNOWN = "Failed to find a solution that is known to three digits (nor is that known of a solution 0 with q or s not 0)."


def _hermitian(m):
    """SciPy's test"""
    if m.size == 0:
        return True
    m = _real_or_complex(m)
    with np.errstate(over="ignore", invalid="ignore"):
        off, size = (np.abs(x).sum(axis=0).max() for x in (m - m.conj().T, m))
    return not off > np.spacing(size) * 100


def riccati(discrete, a, b, q, r, e=None, s=None, balanced=True):
    """The stabilizing X of a Riccati equation, its gain K, the eigenvalues of the closed loop (A - B K) E^-1 and
    [residual, a bound of the relative error of X, a bound of the error of K, kappa, Newton steps]."""
    a, b, q, r = (_validated(x) for x in (a, b, q, r))
    for name, x in (("a", a), ("q", q), ("r", r)):
        if x.shape[0] != x.shape[1]:
            raise ValueError(f"Matrix {name} should be square.")
    n, m = b.shape
    if n != a.shape[0]:
        raise ValueError("Matrix a and b should have the same number of rows.")
    if n != q.shape[0]:
        raise ValueError("Matrix a and q should have the same shape.")
    if m != r.shape[0]:
        raise ValueError("Matrix b and r should have the same number of cols.")
    for name, x in (("q", q), ("r", r)):
        if not _hermitian(x):
            raise ValueError(f"Matrix {name} should be symmetric/hermitian.")
    if e is not None:
        e = _validated(e, "e")
        if n != e.shape[0]:
            raise ValueError("Matrix a and e should have the same shape.")
    if s is not None:
        s = _validated(s)
        if s.shape != b.shape:
            raise ValueError("Matrix b and s should have the same shape.")
    given = [None if x is None else _real_or_complex(x) for x in (a, b, q, r, e, s)]
    dtype = np.complex128 if any(x is not None and x.dtype.kind == "c" for x in given) else np.float64
    got = _algos.call("mateq", "mateq-riccati", [None if x is None else _columns(x, dtype) for x in given],
                      (discrete, dtype is np.complex128, n, m, bool(balanced)))
    if type(got) is int:
        if got == _NOT_FINITE:
            raise ValueError("array must not contain infs or NaNs")
        if got in (_Q, _R):
            raise ValueError(f"Matrix {'q' if got == _Q else 'r'} should be symmetric/hermitian.")
        if got in (_E, _R_SINGULAR):
            raise ValueError(f"Matrix {'e' if got == _E else 'r'} is numerically singular.")
        raise LinAlgError({
            _TOO_LARGE: _LINEAR_ERRORS[_TOO_LARGE],
            _SCHUR: _LINEAR_ERRORS[_SCHUR],
            _OVERFLOW: "Failed to find a finite solution.",
            _UNDERFLOW: "Failed to find a solution that double precision can hold.",
            _INACCURATE: _NOT_KNOWN,
            _NONE: "Failed to find a finite solution.",
        }.get(got, _BOUNDARY[bool(discrete)] + ", or the equation is too ill-conditioned."))
    x, k, loops, known = got
    return _matrix(x, dtype), _matrix(k, dtype), _complex(loops), known


def solve_are(discrete, a, b, q, r, e, s, balanced):
    name = "solve_discrete_are" if discrete else "solve_continuous_are"
    arrays = _arrays(name, a=a, b=b, q=q, r=r)
    more = [k for k, x in (("e", e), ("s", s)) if x is not None]
    arrays += [(np.asarray(x), 2) for x in (e, s) if x is not None]

    def one(a, b, q, r, *rest):
        return riccati(discrete, a, b, q, r, **dict(zip(more, rest)), balanced=balanced)[0]
    # (the name SciPy's message has)
    return _batch(one, *arrays, wrapped="_" + name)


def matlab_sylvester(a, b, c):
    """MATLAB's sylvester(A, B, C): A*X + X*B = C, computed in double and rounded if one of them is single"""
    import _matlab as m
    for x in (a, b, c):
        if m.class_(x) not in ("double", "single"):
            raise m._err(f"Arguments must be single or double, not {m.class_(x)}.")
        if type(x) is m.Sparse:
            raise m._err("Arguments must be full matrices.")
    single = "single" in (m.class_(a), m.class_(b), m.class_(c))
    a, b, c = (_real_or_complex(m._mat(x)) for x in (a, b, c))
    if a.shape[0] != a.shape[1] or b.shape[0] != b.shape[1]:
        raise m._err("The first two arguments must be square matrices.")
    if c.shape != (len(a), len(b)):
        raise m._err("The third argument must have as many rows as the first and as many columns as the second.")
    if not all(np.isfinite(x).all() for x in (a, b, c)):
        x = np.full(c.shape, np.nan)
    else:
        x, rcond = linear(SYLVESTER, a, b, c)
        if type(x) is int:
            raise m._err(_LINEAR_ERRORS[x])
        if rcond < _DOUBTFUL:
            m.warning_(f"The equation is close to singular: results may be inaccurate. RCOND = {rcond:e}.")
    return m._finish(np.ascontiguousarray(x.T), "single" if single else "double")


def matlab_riccati(discrete, nargout, args):
    """MATLAB's [X, K, L, info] = icare(A, B, Q, R, S, E, G) and idare(A, B, Q, R, S, E), as their pages describe them.

    G is joined to B and R: with G = F J F', J = diag(1, -1, ...), E'XGXE is -(E'XF)(-J)^-1(F'XE).  'anti' for icare is the
    equation of the system in reversed time: (-A, B, Q, R, -S, E, G) has the solution -X; for idare see _anti_discrete."""
    import _matlab as m
    from scipy.linalg import solve
    name, most = ("idare", 6) if discrete else ("icare", 7)
    if nargout > 4:
        raise m._err("Too many output arguments.", "MATLAB:TooManyOutputs")
    args, options = list(args), set()
    while args and m._istext(args[-1]):
        option = m._text(args.pop())
        if option not in ("noscaling", "anti"):
            raise m._err(f"{name}: the options are 'noscaling' and 'anti'.")
        options.add(option)
    if len(args) > most:
        raise m._err("Too many input arguments.", "MATLAB:TooManyInputs")
    if len(args) < 3:
        raise m._err("Not enough input arguments.", "MATLAB:minrhs")
    for x in args:
        m._need_float(x, name)
    single = any(m.class_(x) == "single" for x in args)
    given = [_real_or_complex(m._mat(x)) for x in args]
    a, b, q, r, s, e, g = [None if x is None or not x.size else x for x in given + [None] * (7 - len(given))]
    a = given[0] if a is None else a
    n = len(a)
    if a.shape != (n, n):
        raise m._err(f"{name}: A must be square.")

    def square(x, k, what):
        """a coefficient of order k; a number stands for that multiple of the identity"""
        x = x[0, 0] * np.eye(k) if x.shape == (1, 1) else x
        if x.shape != (k, k):
            raise m._err(f"{name}: {what} must be a number or a matrix of order {k}.")
        if not _hermitian(x):
            raise m._err(f"{name}: {what} must be symmetric (Hermitian).")
        return x

    for x in given:
        if not np.isfinite(x).all():
            raise m._err(f"{name}: the matrices must not contain NaN or Inf.")
    # (without B the number of inputs is R's or S's)
    inputs = b.shape[1] if b is not None else s.shape[1] if s is not None else len(r) if r is not None and r.size > 1 else 0
    b = np.zeros((n, inputs)) if b is None else b
    q = np.zeros((n, n)) if q is None else square(q, n, "Q")
    r = np.eye(inputs) if r is None else square(r, inputs, "R")
    s = np.zeros((n, inputs)) if s is None else s
    e = np.eye(n) if e is None else e
    for x, what, shape in ((b, "B", (n, inputs)), (s, "S", (n, inputs)), (e, "E", (n, n))):
        if x.shape != shape:
            raise m._err(f"{name}: {what} must be {shape[0]}-by-{shape[1]}.")

    def adjoint(x):
        return x.conj().T

    def out(x):
        return m._finish(np.ascontiguousarray((x.real if x.dtype.kind == "c" and not x.imag.any() else x).T) + 0.0, "single" if single else "double")

    def result(x, k, loops, report, basis=None):
        none = np.zeros((0, 0))
        found = [out(none if x is None else x), out(none if k is None else k), out(loops.reshape(-1, 1))]
        if nargout < 4:
            return found[0] if nargout < 2 else found[:nargout]
        u, v, w = basis or (none,) * 3
        return found + [m._struct1({"Sx": out(np.ones((n, 1))), "Sr": out(np.ones((inputs, 1))), "U": out(u), "V": out(v), "W": out(w),
                                    "Report": m._box(np.array([[float(report)]]))})]

    if n == 0:
        return result(np.zeros((0, 0)), np.zeros((inputs, 0)), np.zeros(0), 0, (np.zeros((0, 0)), np.zeros((0, 0)), np.zeros((inputs, 0))))
    if inputs:
        # (each row scaled, so that the units of the states don't count)
        c = np.vstack([b, s, r])
        size = np.abs(c).max(axis=1, keepdims=True)
        if np.linalg.matrix_rank(c / np.where(size > 0, size, 1.0)) < inputs:
            return result(None, None, np.full(n, np.nan), 4)

    bb, rr, ss = b, r, s
    if g is not None:
        g = square(g, n, "G")
        w, f = np.linalg.eigh((g + adjoint(g)) / 2)
        keep = np.abs(w) > n * 2.0**-52 * np.abs(w).max()
        w, f = w[keep], f[:, keep]
        bb = np.hstack([b, f * np.sqrt(np.abs(w))])
        rr = np.block([[r, np.zeros((inputs, len(w)))], [np.zeros((len(w), inputs)), np.diag(-np.sign(w))]])
        ss = np.hstack([s, np.zeros((n, len(w)))])
    anti, balanced = "anti" in options, "noscaling" not in options
    try:
        if not anti:
            x, k, loops, known = riccati(discrete, a, bb, q, rr, e, ss, balanced)
        elif not discrete:
            x, k, loops, known = riccati(False, -a, bb, q, rr, e, -ss, balanced)
            x, k, loops = -x, -k, -loops
        else:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", LinAlgWarning)
                x, k, loops, known = _anti_discrete(a, b, q, r, s, e)
    except LinAlgError as error:  # (a ValueError too)
        if "known to three digits" in str(error) or "Schur" in str(error):
            raise m._err(f"{name}: {error}") from None
        loops = _half_spectrum(discrete, anti, a, bb, q, rr, ss, e)
        # (a double eigenvalue on the boundary comes out at a distance of about the root of the rounding error)
        far = np.abs(np.abs(loops) - 1) if discrete else np.abs(loops.real) / max(np.abs(loops).max(), np.linalg.norm(a) / np.linalg.norm(e), 2.0**-1000)
        return result(None, None, loops, 3 if not far.min() > 1e-7 else 2)
    except ValueError as error:
        raise m._err(f"{name}: {'E' if 'Matrix e' in str(error) else 'R'} must be invertible, and this one is numerically singular."
                     if "singular" in str(error) else f"{name}: {error}") from None
    k = k[:inputs]
    return result(x, k, loops, int(known[1] > 1e-6), (np.eye(n), x @ e, -k))


def _pencil(discrete, a, b, q, r, s, e):
    """the pencil (M, N) of a Riccati equation, as the pages of icare and idare have it: M [I; X E; -K] = N [I; X E; -K] L"""
    n, k = b.shape
    o, on, om = np.zeros((n, n)), np.zeros((n, k)), np.zeros((k, k))
    ah, bh, eh, sh = (x.conj().T for x in (a, b, e, s))
    if discrete:
        return np.block([[a, o, b], [-q, eh, -s], [sh, on.T, r]]), np.block([[e, o, on], [o, ah, on], [on.T, -bh, om]])
    return np.block([[a, o, b], [-q, -ah, -s], [sh, bh, r]]), np.block([[e, o, on], [o, eh, on], [on.T, on.T, om]])


def _anti_start(big, unit, n, e):
    """X of the n finite eigenvalues of the discrete pencil that are the largest, by the QZ algorithm: as good as the pencil is
    scaled, so Newton's method comes after it"""
    from _packs import linear_qz
    from scipy.linalg import solve
    factors, _, _, w, _ = linear_qz.schur(big, unit)
    # (the infinite ones that R gives are the largest of all)
    wanted = np.zeros(len(w), dtype=int)
    wanted[np.argsort(np.abs(w), kind="stable")[n:2 * n]] = 1
    got = linear_qz.reorder(*factors, wanted)
    z = got[0][3]
    x = solve(z[:n, :n].T, z[n:2 * n, :n].T).T
    x = solve(e.T, x.T).T
    return (x + x.conj().T) / 2


def _anti_discrete(a, b, q, r, s, e):
    """X, K, the closed loop's eigenvalues and [0, a bound of X's relative error] of the discrete equation's solution with all of
    those outside the unit circle: X by the pencil, then Newton's method, whose steps are Stein equations"""
    from _packs import linear_qz
    from scipy.linalg import solve

    def adjoint(x):
        return x.conj().T

    n, inputs = b.shape

    def scaled(x):  # (E^-H x E^-1)
        return solve(adjoint(e), adjoint(solve(adjoint(e), adjoint(x))))

    try:
        x = _anti_start(*_pencil(True, a, b, q, r, s, e), n, e)
    except linear_qz.QZError as error:
        raise LinAlgError(_LINEAR_ERRORS[_SCHUR]) from error
    left = np.inf
    for _ in range(20):
        m1, m2 = adjoint(b) @ x @ b + r, adjoint(b) @ x @ a + adjoint(s)
        gain = solve(m1, m2) if inputs else np.zeros((0, n))
        parts = adjoint(a) @ x @ a, adjoint(e) @ x @ e, adjoint(m2) @ gain, q
        rest, whole = parts[0] - parts[1] - parts[2] + parts[3], sum(np.linalg.norm(p) for p in parts)
        now = np.linalg.norm(rest) / whole if whole else 0.0
        if not now < left / 2:
            break
        left, loop = now, solve(e.T, (a - b @ gain).T).T
        found = x, gain, loop, left * whole
        step, _ = linear(STEIN, adjoint(loop), loop, scaled(rest))
        if type(step) is int:
            break
        x = x + (step + adjoint(step)) / 2
    if left == np.inf:
        raise LinAlgError("Failed to find a finite solution.")
    x, k, loop, rest = found
    loops = np.linalg.eigvals(loop)
    # (by how much X can be off for a residual of that norm: the solution of the last Stein equation for the identity)
    most, _ = linear(STEIN, adjoint(loop), loop, np.eye(n) + 0 * loop)
    size = np.linalg.norm(x)
    error = np.inf if type(most) is int else np.linalg.norm(most) * rest * np.linalg.norm(np.linalg.inv(e)) ** 2
    error = error / size if size else error
    if not error < 1e-3 or not np.abs(loops).min() > 1:
        raise LinAlgError(_NOT_KNOWN)
    return x, k, loops, (0.0, error)


def _half_spectrum(discrete, anti, a, b, q, r, s, e):
    """the n eigenvalues of a Riccati equation's pencil that are farthest to the left (idare: the smallest); anti: the others"""
    from _packs import linear_qz
    n = len(a)
    big, unit = _pencil(discrete, a, b, q, r, s, e)
    w = np.asarray(linear_qz.eig(big, unit, False, False)[2]).astype(complex)
    size = np.abs(w) if discrete else np.where(np.isfinite(w), w.real, np.inf)
    # (the infinite ones that R gives come last)
    order = np.argsort(size, kind="stable")
    return w[order[n:2 * n] if anti else order[:n]]
