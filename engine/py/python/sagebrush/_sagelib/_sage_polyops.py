"""Univariate polynomial operations shared by the polynomial classes of Sage
mode (_sage_poly over ZZ and QQ, _sage_ff over finite rings, _sage_nfpoly over
number fields, _sage_padic_ext over Qp and Zp), imported on first use:
pseudo-division, valuations and Newton slopes, interpolation, the extended gcd
over ZZ, resultants over a field and roots modulo a composite integer."""
from fractions import Fraction as _F
from math import gcd


def _sa():
    import sage_all
    return sage_all


def _is_unit(f):
    """Whether the polynomial f, in one or several variables, is a unit: its constant term is one and its other
    coefficients are nilpotent (there are none but 0 without divisors of zero)."""
    B = f.base_ring()
    if hasattr(f, "constant_coefficient"):
        c = f.constant_coefficient()
    else:
        c = f[0]
    n = int(B.characteristic()) if type(B).__name__ == "IntegerModRing_" else 0
    if n and not B.is_field():
        c = int(c)
        others = [int(x) for x in f.coefficients()]
        others.remove(c) if c else None
        return gcd(c, n) == 1 and all(pow(x, n.bit_length(), n) == 0 for x in others)
    if not f.is_constant():
        return _is_nested_unit(f)
    if B is _sa().ZZ:
        return c == 1 or c == -1
    return bool(c) if getattr(B, "_symbolic_ring", False) or B.is_field() else bool(c.is_unit())


def _is_nested_unit(f):
    """Whether f, a polynomial over polynomials that isn't constant, is a unit: over Zmod(n), n composite, as in
    _is_unit in all variables together."""
    import _parents
    K = f.base_ring()
    while type(K).__name__.startswith(("PolynomialRing", "MPolynomialRing", "_TowerRing")):
        K = K.base_ring()
    if type(K).__name__ != "IntegerModRing_" or K.is_field():
        return False
    n, todo, c, others = int(K.characteristic()), [(f, True)], 0, []
    while todo:
        g, constant = todo.pop()
        if not _parents._is_a(g, _parents._POLYNOMIALS):
            if constant:
                c = int(g)
            else:
                others.append(int(g))
            continue
        terms = g.dict().items() if hasattr(g, "dict") else enumerate(g.list())
        todo += [(a, constant and not any(e if isinstance(e, tuple) else (e,))) for e, a in terms]
    return gcd(c, n) == 1 and all(pow(x, n.bit_length(), n) == 0 for x in others)


# ---- the operands' common ring
def _polynomial_base(y):
    """(variable, base ring) of a univariate polynomial y over ZZ, QQ, a
    finite ring, a number field or a p-adic ring; None for anything else."""
    if type(y).__name__ in ("Polynomial", "Polynomial_ff", "Polynomial_nf", "Polynomial_padic"):
        R = y.parent()
        return R.variable_name(), R.base_ring()
    return None


def _is_padic(B):
    return type(B).__name__ in ("pAdicRingCappedRelative", "pAdicFieldCappedRelative")


def _base_coerces(B, A):
    """Whether the ring A coerces into B, for the base rings above (a residue
    ring into a ring of its characteristic, a number field into another by
    the field's own rule)."""
    import _sage_ff
    from _sage_poly import ZZ, QQ
    if A is B or A == B or A is ZZ:
        return True
    if B is ZZ:
        return False
    if isinstance(B, (_sage_ff.IntegerModRing_, _sage_ff.FiniteField_ext)):
        if isinstance(A, _sage_ff.IntegerModRing_):
            return int(A.order()) % int(B.characteristic()) == 0
        return isinstance(A, _sage_ff.FiniteField_ext) and bool(B.has_coerce_map_from(A))
    if A is QQ:
        return B is QQ or type(B).__name__ == "NumberField_absolute" or bool(_is_padic(B) and B.is_field())
    if type(B).__name__ == type(A).__name__ == "NumberField_absolute":
        return bool(B.has_coerce_map_from(A))
    return False


def _common_base(B, A):
    """The ring among A and B both coerce into (for p-adic rings their
    pushout), or None."""
    from _sage_poly import QQ
    if _is_padic(B) and (_is_padic(A) or A is QQ):
        if A is QQ:
            return B.fraction_field()
        if A.prime() != B.prime():
            return None
        from _sage_padic_ext import _pushout_base
        return _pushout_base(B, A)
    if _is_padic(A) and B is QQ:
        return A.fraction_field()
    return B if _base_coerces(B, A) else A if _base_coerces(A, B) else None


def _shown_parent(y):
    p = _sa().parent(y)
    return repr(p)


def _pair(f, y, refusal="no common canonical parent for objects with parents: '%s' and '%s'"):
    """f and y as elements of one polynomial ring, by coercion only: y a
    polynomial in f's variable or a scalar, over a ring with a common ring
    with f's.  Otherwise a TypeError (refusal, with both parents)."""
    from _sage_poly import ZZ
    R = f.parent()
    B = R.base_ring()
    p = _polynomial_base(y)
    if p is not None:
        if y.parent() is R:
            return f, y
        A = p[1] if p[0] == R.variable_name() else None
    elif isinstance(y, int):
        A = ZZ
    else:
        A = _sa().parent(y)
        if type(A).__name__ not in ("RationalField", "IntegerModRing_", "FiniteField_ext", "NumberField_absolute") and not _is_padic(A):
            from _sage_rpoly import PolynomialInexact
            if isinstance(y, (float, complex, PolynomialInexact)) or getattr(A, "is_exact", lambda: True)() is False:
                raise NotImplementedError("this operation on polynomials over %r and %s is not available in sagebrush yet" % (B, _shown_parent(y)))
            A = None
    T = None if A is None else _common_base(B, A)
    if T is None:
        raise TypeError(refusal % (R, _shown_parent(y)))
    S = R if T is B or T == B else _sa().PolynomialRing(T, R.variable_name(), sparse=R.is_sparse(), _internal=True)
    if p is not None and S.is_sparse() and not y.parent().is_sparse():
        S = y.parent() if T is A or T == A else _sa().PolynomialRing(T, R.variable_name(), _internal=True)  # (dense wins, as Sage)
    return f if S is R else S(f), S(y)


# ---- the memory guard
def _coeffs_admit(n, what):
    """Admit a dense list of n coefficients (shift, reverse), or raise the
    memory guard's refusal: n slots of 8 bytes (a reference each, the zeros
    shared), against a quarter of the heap (_capacity.heap_figure, the
    guards' figure), before the list is made."""
    need = 8 * n
    import _capacity
    limit = _capacity.heap_figure() // 4
    if need > limit:
        import _memguard
        raise _memguard.memory_guard(what, need, limit, "one polynomial")


def _pseudo_divide(a, b, zero):
    """Sage's pseudo-division of coefficient lists (constant first, trimmed;
    b not empty), by the classical recurrence: while deg R >= deg b,
    Q <- d Q + s x^k and R <- d R - s x^k b (d = lc(b), s = lc(R),
    k = deg R - deg b), each step lowering e = deg a - deg b + 1 by one.
    Returns (Q, R, e): Sage's answer is (d^e Q, d^e R), e < 0 included (a
    of degree below deg b - 1)."""
    d, db = b[-1], len(b) - 1
    e = len(a) - db
    Q = [zero] * max(e, 0)
    R = list(a)
    while R and len(R) - 1 >= db:
        s, k = R[-1], len(R) - 1 - db
        Q = [d * c for c in Q]
        Q[k] = Q[k] + s
        R = [d * c for c in R]
        for j, bj in enumerate(b):
            R[k + j] = R[k + j] - s * bj
        while R and not R[-1]:
            R.pop()
        e -= 1
    return Q, R, e


def _lcm_bits(cs):
    """(the largest numerator's bits, the bits of the lcm of the
    denominators) of the rationals cs."""
    from math import gcd
    num, den = 0, 1
    for c in cs:
        f = _F(c)
        num = max(num, f.numerator.bit_length())
        den = den * f.denominator // gcd(den, f.denominator)
    return num, den.bit_length()


def _x_valuation(c):
    """The exponent of the lowest nonzero term (+Infinity for none)."""
    for i, a in enumerate(c):
        if a:
            return _sa().Integer(i)
    return _sa().infinity


def _lower_hull(points):
    """The vertices of the lower convex hull of points (i, v), i increasing
    (collinear points dropped)."""
    hull = []
    for pt in points:
        while len(hull) >= 2:
            (i0, v0), (i1, v1) = hull[-2], hull[-1]
            if (i1 - i0) * (pt[1] - v0) - (v1 - v0) * (pt[0] - i0) > 0:
                break
            hull.pop()
        hull.append(pt)
    return hull


def _hull_slopes(hull):
    """[(slope, length)] of the segments of a hull, left to right."""
    return [(_F(v1 - v0) / (i1 - i0), i1 - i0) for (i0, v0), (i1, v1) in zip(hull, hull[1:])]


def _pari_prime(p):
    """p as PARI's valuation takes it (an integer of absolute value at least
    2), else PARI's domain error."""
    q = None
    try:
        f = _F(p) if isinstance(p, int) or type(p).__name__ in ("Integer", "Rational") else None
        if f is not None and f.denominator == 1 and abs(f.numerator) >= 2:
            q = abs(f.numerator)
    except (TypeError, ValueError):
        pass
    if q is None:
        from _sage_numfun import PariError
        raise PariError("domain error in gvaluation: p = %s" % (p,))
    return q


def _vp(n, p):
    """The exponent of the integer p >= 2 in the integer n != 0."""
    k = 0
    while n % p == 0:
        n //= p
        k += 1
    return k


def _vq(c, p):
    """The exponent of p in the nonzero rational c (PARI's valuation)."""
    f = _F(c)
    return _vp(f.numerator, p) - _vp(f.denominator, p)


def _newton_slopes(vals, lengths):
    """newton_slopes from the valuations of the coefficients (constant
    first; None for a zero one), as Sage's ZZ/QQ newton_slopes (PARI's
    newtonpoly): the valuations of the roots, one per root, from the
    segments of the lower hull left to right; zero roots are +Infinity,
    which only lengths=True can give ([(slope, length)])."""
    n = len(vals) - 1
    if n < 1:
        return []
    _coeffs_admit(n, "The Newton slopes of a polynomial of degree %d" % n)
    sa = _sa()
    k = 0
    while vals[k] is None:
        k += 1
    if k and not lengths:
        raise TypeError("Unable to coerce PARI +oo to an Integer")
    segs = [(-s, m) for s, m in _hull_slopes(_lower_hull([(i, v) for i, v in enumerate(vals) if v is not None]))]
    if lengths:
        out = [(sa.infinity, sa.Integer(k))] if k else []
        return out + [(sa.QQ(s), sa.Integer(m)) for s, m in segs]
    return [sa.QQ(s) for s, m in segs for _ in range(m)]


def _reverse_degree(degree, deg):
    """The degree reverse(degree) reverses to, checked as Sage checks it (a
    nonnegative integer: 2.0 is one, 1/2 is not; at least 2^64 is
    OverflowError's, as Sage's number fields'), or deg when None."""
    if degree is None:
        return deg
    try:
        d = int(degree)
        ok = d == degree and d >= 0
    except (TypeError, ValueError):
        ok = False
    if not ok:
        raise ValueError("degree argument must be a nonnegative integer, got %s" % (degree,))
    if d >= 1 << 64:
        raise OverflowError("Python int too large to convert to C unsigned long")
    return d


def _reversed_coeffs(c, d, zero, what):
    """The coefficients of x^d c(1/x) (c those of a polynomial, constant
    first; the terms above x^d dropped), trailing zeros removed; the list
    admitted by the memory guard first."""
    if d < 0:
        return []
    _coeffs_admit(d + 1, what)
    out = [zero] * (d + 1 - len(c)) + c[d::-1]
    while out and not out[-1]:
        out.pop()
    return out


def _shifted_coeffs(c, n, zero, what):
    """The coefficients of x^n c (n < 0: the terms below x^-n dropped); the
    list admitted by the memory guard first."""
    if n <= 0:
        return c[-n:] if -n < len(c) else []
    if not c:
        return []
    _coeffs_admit(len(c) + n, what)
    return [zero] * n + c


def _field_resultant(a, b, zero, one):
    """The resultant of two polynomials over a field (0 when one is 0), by
    the Euclidean algorithm: res(a, b) = (-1)^(m n) lc(b)^(m - k) res(b, r)
    for r = a mod b of degree k, and res(a, c) = c^m for a constant c."""
    if not a or not b:
        return zero
    res = one
    while b.degree() > 0:
        r = a % b
        if not r:
            return zero
        m, n, k = a.degree(), b.degree(), r.degree()
        if m * n % 2:
            res = -res
        res = res * b.leading_coefficient() ** (m - k)
        a, b = b, r
    return res * b.leading_coefficient() ** a.degree()


# ---- pseudo-division
def _pseudo_admit(a, b, inverse_lead, parts=lambda c: (c,), width=1, red=0):
    """Admit the pseudo-division of the coefficient lists a by b over a ring
    whose coefficients grow: QQ (or ZZ), or a number field whose
    coefficients have `width` rational coordinates (parts(c)) and whose
    products are reduced by a monic integral h, each adding up to red bits
    to a coordinate.  Let e = deg a - deg b + 1.

    e >= 0: with denominators cleared (Da, Db: the lcms of a's and b's),
    d^e a = Q b + R is prem(Da a, Db b) / (Da Db^e), so each of the about
    len(a) coordinates of Q and R has at most
    num_a + 2 bits(Da) + e (num_b + 2 bits(Db) + 1 + red) bits: the remainder
    takes on all of b's denominators, not one coefficient's.

    e < 0: Q = 0 and R = u^-e a, u = 1/d (inverse_lead()): each factor u adds
    at most num_u + bits(Du) + 1 + red bits to a coordinate."""
    e = len(a) - len(b) + 1
    na, da = _lcm_bits(t for c in a for t in parts(c))
    nb, db = _lcm_bits(t for c in b for t in parts(c)) if e >= 0 else _lcm_bits(parts(inverse_lead()))
    bits = na + 2 * da + (e * (nb + 2 * db + 1 + red) if e >= 0 else -e * (nb + db + 1 + red))
    # (in 8-byte slots, the unit of _coeffs_admit)
    _coeffs_admit((len(a) + 1) * width * (1 + bits // 64 + 1),
                  "Pseudo-division of a polynomial of degree %d by one of degree %d" % (len(a) - 1, len(b) - 1))


def _pseudo_quo_rem(f, y):
    """f.pseudo_quo_rem(y): (Q, R) with d^e f = Q y + R, d the leading
    coefficient of y and e = deg f - deg y + 1, over the operands' common
    ring (its fraction field when e < 0: over QQ for ZZ, Qp for Zp)."""
    from _sage_poly import ZZ, QQ
    a, b = _pair(f, y, "unsupported operand parent(s) for -: '%s' and '%s'")
    S = a.parent()
    B = S.base_ring()
    if b.degree() < 0:
        raise ZeroDivisionError("Pseudo-division by zero is not possible")
    if _is_padic(B):
        return _pseudo_padic(a, b)
    ca, cb = list(a._c), list(b._c)
    if B is ZZ or B is QQ:
        ca, cb = [_F(c) for c in ca], [_F(c) for c in cb]
        zero = _F(0)
        _pseudo_admit(ca, cb, lambda: 1 / cb[-1])
    elif type(B).__name__ == "NumberField_absolute":
        zero = B(0)
        # (the arithmetic is on K's integral monic model h: a product's
        # reduction by it adds up to (n - 1)(bits(h) + 1) bits to a
        # coordinate, the n terms of a coordinate bits(n))
        n = B._n
        hb = max(abs(c) for c in B._f).bit_length()
        _pseudo_admit(ca, cb, lambda: 1 / cb[-1], lambda c: c._c, n, (n - 1) * (hb + 1) + n.bit_length())
    else:
        zero = B.zero()
    Q, R, e = _pseudo_divide(ca, cb, zero)
    d = cb[-1]
    if ca:
        q = d ** e if e >= 0 else (1 / d) ** -e
        Q, R = [c * q for c in Q], [c * q for c in R]
    if B is ZZ and e < 0:
        S = f._qq_ring() if hasattr(f, "_qq_ring") else S
    return S(Q), S(R)


def _pseudo_padic(a, b):
    """_pseudo_quo_rem over Qp or Zp, on the polynomials themselves: the
    coefficients that cancel stay as zeros to their precision, as Sage
    leaves them (for a constant b, Q = d^(deg a) a and R = 0)."""
    S = a.parent()
    if b.degree() == 0:
        if a._is_exact_zero():
            return S.zero(), S.zero()
        n = int(a.degree())
        # (a zero to its precision has degree -1: divided once by b)
        return (a * b[0] ** n if n >= 0 else a / b[0]), S.zero()
    d, n = b.leading_coefficient(), int(b.degree())
    e = int(a.degree()) - n + 1
    Q, R = S.zero(), a
    x = S.gen()
    while R.degree() >= n:
        s = x ** (int(R.degree()) - n) * R.leading_coefficient()
        Q, R, e = Q * d + s, R * d - s * b, e - 1
    if e > 0:
        Q, R = Q * d ** e, R * d ** e
    elif e < 0:
        # (a division: over the fraction field)
        T = _sa().PolynomialRing(S.base_ring().fraction_field(), S.variable_name(), _internal=True)
        u = (1 / T.base_ring()(d)) ** -e
        Q, R = T(Q), T(R) * u
    return Q, R


# ---- valuations
def _valuation(f, p, zero_message, exact_quotient):
    """f.valuation(p): with no p the exponent of the lowest term; at a
    polynomial p of f's ring (or its principal ideal) the largest k with p^k
    dividing f; at +Infinity minus the degree.  As Sage: f = 0 gives
    +Infinity before p is looked at, p = 0 ZeroDivisionError, a constant p
    ArithmeticError.  exact_quotient(g, p) is g/p when p divides g, else
    None."""
    if not f._c:
        return _sa().infinity
    if p is None:
        return _x_valuation(f._c)
    if type(p).__name__ == "Expression" and repr(p) == "+Infinity":
        return _sa().Integer(1 - len(f._c))
    p = _valuation_arg(f, p)
    if not p._c:
        raise ZeroDivisionError(zero_message)
    if len(p._c) == 1:
        raise ArithmeticError("The polynomial, p, must be non-constant.")
    k = 0
    while True:
        q = exact_quotient(f, p)
        if q is None:
            return _sa().Integer(k)
        f, k = q, k + 1


def _valuation_arg(f, p):
    """p, the argument of f.valuation(p), as an element of f's ring, checked
    as Sage checks it: a polynomial of a ring that coerces into f's is
    converted, one of another ring refused; an ideal of f's ring gives its
    generator; anything else is not a polynomial of f's ring."""
    from _sage_frac import PrincipalIdeal
    from _sage_poly import ZZ
    R = f.parent()
    if hasattr(p, "_c") and callable(getattr(p, "parent", None)) and p.parent() is R:
        return p
    q = _polynomial_base(p)
    if q is not None:
        P = p.parent()
        if P is R:
            return p
        if q[0] == R.variable_name() and _base_coerces(R.base_ring(), q[1]):
            return R(p)
        raise TypeError("no canonical coercion from %r to %r" % (P, R))
    if isinstance(p, PrincipalIdeal) and p.ring() == R:
        if R.base_ring() is ZZ:
            raise NotImplementedError("the valuation at an ideal of %r is not available (as in Sage)" % (R,))
        return p.gen()
    if type(p) in (str, float, complex, object):
        raise AttributeError("'%s' object has no attribute 'parent'" % type(p).__name__)
    raise TypeError("The polynomial, p, must have the same parent as self.")


# ---- interpolation
def _lagrange(R, points, algorithm, previous_row, zero_message, pari_message):
    """R.lagrange_polynomial(points, algorithm, previous_row), as Sage's:
    the polynomial of degree less than n through the n points (x, y) by
    divided differences ('divided_difference', also standing for 'pari'),
    or Neville's last row ('neville': [P_{n-1}, P_{n-2,n-1}, ...,
    P_{0..n-1}], continuing previous_row, that of the first points).  A
    repeated x divides by zero: ZeroDivisionError(zero_message) (pari:
    PariError(pari_message(y)), y the value at the earlier of the two).  The
    memory guard admits the coefficients' count first (the divided
    differences and the polynomial, 2n of them; Neville's two live rows,
    about n(n + 1)), then, after every step, the live coefficients' real size
    (8-byte slots per coordinate, as _coeffs_admit counts them): over QQ and
    number fields they grow with the steps, and no product bound of the x's
    differences is close (the denominators share their factors)."""
    if algorithm not in ("divided_difference", "neville", "pari"):
        raise ValueError("algorithm can be 'divided_difference', 'neville' or 'pari'")
    B = R.base_ring()
    pts = list(points)
    n = len(pts)
    neville = algorithm == "neville"
    what = "Interpolating %d points%s" % (n, " by Neville's algorithm" if neville else "")
    _coeffs_admit(2 * (n * (n + 1) if neville else 2 * n), what)

    def conv(c):
        # (an explicit conversion: a residue to characteristic 0 by its lift)
        if hasattr(c, "lift") and type(c).__name__.startswith("IntegerMod") and not B.characteristic():
            c = c.lift()
        return B(c)
    xs = [conv(p[0]) for p in pts]
    ys = [conv(p[1]) for p in pts]

    def slots(c):
        # (by the coefficient, not the ring: previous_row's polynomials may
        # lie in another one)
        if isinstance(c, (int, _F)):
            return 2 + (c.numerator.bit_length() + c.denominator.bit_length()) // 64
        cs = getattr(c, "_c", None)
        return 2 + sum(slots(t) for t in cs) if isinstance(cs, (list, tuple)) else 2

    def poly_slots(P):
        # (previous_row may hold anything: Sage takes it as given)
        return slots(P)

    def inv(d, y):
        if not d:
            if algorithm == "pari":
                from _sage_numfun import PariError
                raise PariError(pari_message(y))
            raise ZeroDivisionError(zero_message)
        return 1 / d
    X = R.gen()
    if neville:
        prev = list(previous_row) if previous_row is not None else []
        held = sum(poly_slots(P) for P in prev)
        for k in range(len(prev), n):
            row = [R(ys[k])]
            for j in range(1, k + 1):
                xa, xb = xs[k - j], xs[k]
                row.append(((X - xa) * row[j - 1] - (X - xb) * prev[j - 1]) * inv(xb - xa, None))
            # (the row made and the one it was made from, both live here)
            size = sum(poly_slots(P) for P in row)
            _coeffs_admit(held + size, what)
            prev, held = row, size
        return prev
    F = list(ys)
    for j in range(1, n):
        for i in range(n - 1, j - 1, -1):
            F[i] = (F[i] - F[i - 1]) * inv(xs[i] - xs[i - j], ys[i - j])
        _coeffs_admit(sum(slots(c) for c in F), what)
    held = sum(slots(c) for c in F)
    P = R(0)
    for i in range(n - 1, -1, -1):
        P = P * (X - xs[i]) + F[i]
        _coeffs_admit(held + poly_slots(P), what)
    return P


# ---- the extended gcd over ZZ


# ---- roots modulo a composite integer
def _roots_zmod(f, multiplicities):
    """The roots in Z/nZ, n composite (or 1), of a polynomial over it, in
    Sage's order: for each prime power p^k of n those mod p (all residues
    when f vanishes mod p, else in the order of the factors x - r) lifted
    one power at a time, then combined by the Chinese remainder theorem, the
    first prime varying slowest; a linear polynomial's ascending, and all
    residues for f = 0.  Multiplicities have no meaning here: refused, as
    Sage refuses them.  The memory guard admits every list of roots before it
    is made: x^2 has p^k of them mod p^(2k)."""
    import _sage_ff
    if multiplicities:
        raise NotImplementedError("root finding with multiplicities for this polynomial not implemented (try the multiplicities=False option)")
    B = f.parent().base_ring()
    n = int(B.order())
    c = [int(a) for a in f._c]
    what = "The roots of a polynomial of degree %d modulo %d" % (max(len(c) - 1, 0), n)
    if not c:
        _coeffs_admit(n, what)
        return [B(r) for r in range(n)]
    if len(c) == 1:
        return []
    from math import gcd
    if len(c) == 2:
        g = gcd(c[1], n)
        if c[0] % g:
            return []
        m = n // g
        _coeffs_admit(g, what)
        r = -(c[0] // g) * pow(c[1] // g, -1, m) % m if m > 1 else 0
        return [B(r + t * m) for t in range(g)]

    def value(r, q):
        v = 0
        for a in reversed(c):
            v = (v * r + a) % q
        return v
    out, m = [0], 1
    for p, k in _sa().factor(n):
        p, k = int(p), int(k)
        Fp = _sage_ff.PolynomialRing_ff(_sa().GF(p), f.parent().variable_name())
        g = Fp(c)
        if g:
            rs = sorted((int(r) for r in g.roots(multiplicities=False)), key=lambda r: -r % p)
        else:
            _coeffs_admit(p, what)
            rs = list(range(p))
        q = p
        for _ in range(1, k):
            up = []
            # (f(r + t q) = f(r) + t q f'(r) mod pq, as p divides q: all of
            # the t, none, or one of them)
            for r in rs:
                v = value(r, q * p) // q
                d = sum(i * a * pow(r, i - 1, p) for i, a in enumerate(c) if i) % p
                if d:
                    up.append(r + q * (-v * pow(d, -1, p) % p))
                elif not v:
                    _coeffs_admit(len(up) + p, what)
                    up.extend(r + t * q for t in range(p))
            rs, q = up, q * p
        _coeffs_admit(len(out) * len(rs), what)
        u = pow(m, -1, q)
        out = [a + m * ((r - a) * u % q) for a in out for r in rs]
        m *= q
        if not out:
            return []
    return [B(r) for r in out]


# ---- integrals
def _check_integral_variable(f, var):
    """integral(var) integrates in the ring's own variable; any other var
    Sage hands to the coefficients, which have no integral: its
    AttributeError (0 has no coefficient to ask)."""
    if var is None or not f._c:
        return
    if _polynomial_base(var) is not None and var == f.parent().gen():
        return
    raise AttributeError("'%s' object has no attribute 'integral'" % type(f._c[-1]).__name__)
