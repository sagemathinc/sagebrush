"""Dense linear algebra over RealField(p), p > 53 (or a directed rounding): the multiprecision core's
(engine/mp's linalg.rs, the same LU, inverse, determinant and solve as
mpmath's matrices, one call into the core each).  _sage_ffmat's det, inverse
and solve_right come here first for such a matrix; None means "not here"
(a special entry, an exponent the core does not take), and the field's own
Gaussian elimination answers as before.

Each result is the core's, rounded to the field's precision with the field's
rounding.  Like Sage's, these are floating-point results: they agree with
Sage's to within a few units in the last place, not bit for bit (Sage's
algorithm is not mpmath's).  A matrix the core finds numerically singular
(mpmath's tolerance, relative to the matrix's 1-norm) has the determinant 0
(_sage_ffmat then takes Sage's own arithmetic to 24 x 24: Sage's exact 0
for [[41, 41], [41, 41]], its -2^-80 for the graded matrix below; the exact
determinant rounded once past that); its
inverse and solve_right are None here: Sage calls a matrix
singular only on an exact zero pivot, so the field's own elimination (Sage's
scaled partial pivoting) decides (RealField(64)'s [[2^-110, 1], [2^-80,
2^-80]] has an inverse and a solution, as in Sage).

A field of at most 53 bits comes here only with a directed rounding (the
core rounds as the field does; numpy's doubles round to nearest)."""


def _core():
    try:
        from _sagebrush_lib import _mpcore as C  # the CPython package: the core natively
    except ImportError:
        import _sagebrush_mpcore as C  # pyjs: the builtin module (WebAssembly, or the host's native core)
    return C


# the field's rounding as mpmath's (the core's codes)
_RND = {"RNDN": "n", "RNDZ": "d", "RNDU": "c", "RNDD": "f", "RNDA": "u"}


def _real_field(base):
    return type(base).__name__ == "RealField_" and base._rnd in _RND


def _raw(x):
    """A RealNumberMP as a raw mpf (sign, odd man, exp, bc); None for a special value."""
    if getattr(x, "_special", None):
        return None
    m, e = x._m, x._e
    if not m:
        return (0, 0, 0, 0)
    sign, m = (1, -m) if m < 0 else (0, m)
    tz = (m & -m).bit_length() - 1
    m >>= tz
    return (sign, m, e + tz, m.bit_length())


def _raws(xs):
    out = []
    for x in xs:
        r = _raw(x)
        if r is None:
            return None
        out.append(r)
    return out


def _real(R, t):
    """A raw mpf as an element of R: rounded to R's precision with R's rounding."""
    from _sage_real import RealNumberMP, _round_int
    sign, man, exp, bc = t
    if not man:
        return R.zero()
    return RealNumberMP(R, *_round_int(-man if sign else man, exp, R._prec, R._rnd))


def det(M):
    """The determinant, or None."""
    R = M._base
    if not _real_field(R):
        return None
    n = M.nrows()
    a = _raws(x for r in M._rows for x in r)
    if a is None:
        return None
    # (at 10 bits more than the field's, rounded once to it; the int 0 for
    # a numerically singular matrix)
    d = _core().mat_det(a, n, R._prec + 10, _RND[R._rnd])
    if d is None:
        return None
    return R.zero() if d == 0 else _real(R, d)


def inverse(M):
    """The inverse, or None (also for a numerically singular matrix: the field's elimination decides)."""
    from _sage_ffmat import FFMatrix
    R = M._base
    if not _real_field(R):
        return None
    n = M.nrows()
    a = _raws(x for r in M._rows for x in r)
    if a is None:
        return None
    try:
        x = _core().mat_inverse(a, n, R._prec, _RND[R._rnd])
    except ZeroDivisionError:
        return None
    if x is None:
        return None
    return FFMatrix(R, [[_real(R, x[i * n + j]) for j in range(n)] for i in range(n)], n)


def solve_right(M, b):
    """x with M x = b (b a matrix of right-hand sides over the field, or a vector's entries), for a square
    nonsingular M; None for a singular M (the field's elimination tells no solution from many)."""
    from _sage_ffmat import FFMatrix, FFVector, _admit_size
    R = M._base
    if not _real_field(R):
        return None
    n = M.nrows()
    mat = isinstance(b, FFMatrix)
    if mat:
        _admit_size(R, n, b.ncols())
    cols = [[R(x) for x in c] for c in b.columns()] if mat else [[R(x) for x in b]]
    a = _raws(x for r in M._rows for x in r)
    bs = [_raws(c) for c in cols]
    if a is None or any(c is None for c in bs):
        return None
    C, rnd = _core(), _RND[R._rnd]
    xs = []
    for c in bs:
        try:
            x = C.mat_lu_solve(a, c, n, R._prec, rnd)
        except ZeroDivisionError:
            return None
        if x is None:
            return None
        xs.append([_real(R, t) for t in x])
    if mat:
        return FFMatrix(R, [[c[i] for c in xs] for i in range(n)], len(xs))
    return FFVector(R, xs[0])
