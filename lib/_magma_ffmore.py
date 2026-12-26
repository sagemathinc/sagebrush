"""Finite fields in Magma mode: parts that few sessions need, loaded on first use."""

import _magma as _m
from _magma import (MRange, MSeq, MagmaError, _FFRefusal, _MFFMat, _MFFVec, _ff_into, _ff_size, _ffm_new, _ffsub,
                    _ffwrap, _int, _is_ff, _sff)


def _ext_polynomial(F, f, where, pos):
    """An explicit power basis over a prime field. The backend makes the
    modulus monic and checks irreducibility before caching the field."""
    n = f.p.degree()
    if F.n == 1 and f.R.F is not F:
        raise MagmaError("Argument is not a polynomial over LHS", where, True, pos)
    if F.n == 1 and n > 0 and int(f.p.leading_coefficient()) != 1:
        raise MagmaError("Argument 1 is not monic", where, True, pos)
    if F.n != 1 or n < 2:
        raise MagmaError("ext< ... > by this polynomial is not supported yet", where, True, pos)
    q = _ff_size(F.p, n, where)
    # Admit the polynomial check before copying any coefficients. Rabin's
    # test uses at most n Frobenius steps per pass, one pass for n and
    # one for each distinct prime divisor, with a gcd after each extra pass.
    M = _ffsub.mn(F.p, n)
    cost = n.bit_length() * (n * _ffsub.pow_cost(F.p, M) + 2 * M)
    refuse = lambda: MagmaError("ext< ... > by this polynomial is not supported yet (work)", where, True, pos)
    _ffsub.charge([_ffsub.WORK], cost, refuse)
    # GF checks an explicit modulus in Python even at small primes. Apply
    # the same polynomial work allowance as the Python path in _ffp_factor.
    _ffsub.charge([_m._FFPOLY_WORK], n ** 3 * F.p.bit_length(), refuse)
    try:
        # A distinct cache key even when GF(p, 2) uses the same polynomial
        # privately. Its choice of generator must stay hidden.
        K = _sff.GF(q, name="modulus", modulus=f.p)
    except ValueError:
        raise MagmaError("Argument is not irreducible", where, True, pos)
    return _ffwrap(K, tower_base=F)


def _ff_tower_image(F, K, work):
    """Fix the explicit root once, then transport that same choice to every
    higher step. Never put a presentation-specific root in the Conway cache."""
    if not F.explicit or _ffsub.conway_ok(F.K):
        # An explicit Conway modulus still has a distinct parent, but
        # its root must map to the compatible power, not a conjugate.
        root = F.K.gen() if F.explicit else F.tower_image
        if root is None:
            return None
        cost = _ffsub.up_cost(F.K, F.p, int(K.degree()), set())
        if cost > _ffsub.WORK:
            return None
        return _ffsub.up(root, K, work, ValueError)
    P = F.tower_base.K
    cost, _ = _ffsub.split_cost(P, int(K.degree()), [(F.n, 1)], False)
    if cost > _ffsub.WORK:
        return None
    work[0] -= cost
    factors = [([P(c) for c in F.K._f], 1)]
    return _ffsub.split_roots(factors, P, K, [cost], ValueError, False)[0][0]


def _ff_tower_generator(F, K, img, work):
    """The named relative generator need not be the primitive element of
    the underlying Conway field. Use the simple relative equations for
    the two GF(9) presentations checked with Magma 2.18-5."""
    if F.q != 9:
        return None
    d = int(K.degree()) // F.n
    if not (d == 2 and _ffsub.conway_ok(F.K) or d == 3 and F.K._f == [1, 0, 1]):
        return None
    cost, _ = _ffsub.split_cost(K, int(K.degree()), [(d, 1)], False)
    if img is None or cost > work[0]:
        raise MagmaError("the tower generator is not supported yet (work)", "ext< ... >")
    # Magma 2.18-5's defining polynomials: X^2 + v over the primitive
    # root v, and X^3 + X + 2*s + 2 over the root s of y^2 + 1.
    coeffs = [img, K(0), K(1)] if d == 2 else [2 * img + 2, K(1), K(0), K(1)]
    P = _sff.PolynomialRing_ff(K, "x")
    return -_sff._edf(P(coeffs), 1, int(K.order()))[0]._c[0]


def _ffm_from_sequence(M, Q, pos):
    """M!Q for a sequence Q and a KMatrixSpace M (Magma 2.18-5's rules and
    words): m*n entries, or else m rows of n entries.  An entry is what F!
    takes, a sequence too ([1, 0] is 1 in GF(4), [a] is a); never a triple."""
    F, m, n = M.F, M.m, M.n
    err = lambda text: MagmaError(text, "'!'", True, pos)
    budget = [_ffsub.WORK]  # (one allowance for all entries)

    def entry(x):
        if isinstance(x, MSeq) and len(x) == 1:
            # (an integer, or an element of F or of a subfield; one of a larger field isn't taken from a sequence)
            x = list(x)[0]
            if not (_int(x) or _is_ff(x) and _ffwrap(x.parent()).p == F.p and _ffwrap(x.parent()).n <= F.n):
                return None
        if _is_ff(x):
            return _ff_into(F, x, budget, "'!'")
        try:
            return F._magma_coerce(x, budget)
        except _FFRefusal:
            raise
        except MagmaError as e:
            if "choice of generator" in str(e):
                raise
            return None

    size = lambda r: r.size() if isinstance(r, MRange) else len(r)
    k = size(Q)
    if m == 0 or n == 0:
        raise MagmaError("a matrix with no rows or no columns is not supported yet", "'!'", True, pos)
    if not isinstance(Q, MRange) and any(isinstance(r, _MFFMat) for r in Q):
        raise MagmaError("a sequence of matrices as a matrix's rows is not supported yet", "'!'", True, pos)
    row_like = (MSeq, MRange, _MFFVec)
    by_rows = k != m * n and k and not isinstance(Q, MRange) and all(isinstance(r, row_like) for r in Q)
    if k != (m if by_rows else m * n):
        raise err("Sequence argument length (%d) should be %d to be coerced into a matrix or vector" % (k, m if by_rows else m * n))
    if by_rows:
        rows = [r.v if isinstance(r, _MFFVec) else r for r in Q]
        if any(size(r) != n for r in rows):
            raise err("All sequences in sequence must have %d elements for coercion into this matrix" % n)
        where = lambda i, j: "Cannot coerce element %d of sequence %d into the coefficient ring" % (j + 1, i + 1)
    else:
        items = list(Q)
        rows = [items[i * n:(i + 1) * n] for i in range(m)]
        where = lambda i, j: "Cannot coerce sequence element %d into the coefficient ring" % (i * n + j + 1)
    out = []
    for i, r in enumerate(rows):
        out.append([])
        for j, x in enumerate(r):
            y = entry(x)
            if y is None:
                raise err(where(i, j))
            out[-1].append(y)
    y = _ffm_new(F, out)
    return _MFFMat(F, y.M, M.mod) if M.mod else y
