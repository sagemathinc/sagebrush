"""Number theory for Sage mode, loaded on first use: the bodies behind
sage_all's thin wrappers (CRT_list, two_squares, solve_mod, hilbert_symbol,
QuadraticForm, ...), kept out of the eagerly loaded prelude."""

import sage_all as _sa
from _parents import _is_expression
from sage_all import (ComplexField, Factorization, GAPError, Integer, QQ, RR, Rational, SR, ZZ, _Fraction,
                      _Polynomial, _QQ, _c_long, _complex_kind, _inexact, _integral_real, _math, _poly_like, _q,
                      _real_kind, _symbolic, _xgcd_int, binomial, crt, digits, e, factor, factorial, gamma,
                      inverse_mod, is_prime, lcm, legendre_symbol, matrix, n, next_prime, parent, prime_range, prod,
                      sign, sum, valuation, x, xgcd)

def is_pseudoprime(n):
    """Whether n passes the probable prime test.

    EXAMPLES::

        sage: is_pseudoprime(2^89-1), is_pseudoprime(2047)
        (True, False)
    """
    return is_prime(ZZ(n), proof=False)

def _square_root_by_terms(f):
    """(True, a root) or (False, None) for f != 0 in several variables over a field.

    With g the root, f - (the first terms of g)^2 has twice the product of g's
    leading term and its next one as leading term, in the lexicographic order.
    In characteristic 2 a square has only squares of monomials.

    EXAMPLES::

        sage: from _sage_nt_more import _square_root_by_terms
        sage: K.<i> = QuadraticField(-1); R.<s,t> = K[]
        sage: _square_root_by_terms(-(s + i*t + 2)^2), _square_root_by_terms(s^2 + t)
        ((True, i*s - t + 2*i), (False, None))
        sage: k.<b> = GF(8); S.<s,t> = k[]; _square_root_by_terms(b*s^2 + t^4)
        (True, (b^2 + b)*s + t^2)
    """
    no = False, None
    R, B, d = f.parent(), f.base_ring(), f.dict()
    n = R.ngens()
    if B.characteristic() == 2:
        if any(a % 2 for e in d for a in e):
            return no
        return True, R({tuple(a // 2 for a in e): c.sqrt() for e, c in d.items()})
    top = max(d)
    half = [max(e[i] for e in d) for i in range(n)]
    if any(a % 2 for a in half) or any(a % 2 for a in top) or any(a % 2 for a in min(d)):
        return no
    half = [a // 2 for a in half]
    # (a value of a square is a square: most others are found out here, at once)
    for k in range(1, 6):
        v = B(0)
        for e, c in d.items():
            for i, a in enumerate(e):
                c = c * B(k ** (i + 1) + i) ** a
            v = v + c
        if not v.is_square():
            return no
    ok, u = _sa.is_square(d[top], True)
    if not ok:
        return no
    first = tuple(a // 2 for a in top)
    g, rest, two = {first: u}, dict(d), u + u
    del rest[top]
    while rest:
        e = max(rest)
        t = tuple(a - b for a, b in zip(e, first))
        if any(a < 0 or a > h for a, h in zip(t, half)):
            return no
        c = rest[e] / two
        for w, z in [(w, z + z) for w, z in g.items()] + [(t, c)]:
            w = tuple(a + b for a, b in zip(w, t))
            v = rest.get(w, 0) - c * z
            if v:
                rest[w] = v
            else:
                rest.pop(w, None)
        g[t] = c
    return True, R(g)

def gaussian_square_root(a, b):
    """The rational numbers (x, y) with (x + y*I)^2 = a + b*I and x > 0, or x = 0 <= y; None if there are none.

    x^2 + y^2 is the root c of the norm a^2 + b^2, and x^2 - y^2 = a.
    """
    from sage_all import is_square
    ok, c = is_square(a*a + b*b, root=True)
    if not ok:
        return None
    (ok, x), (ko, y) = is_square((c + a)/2, root=True), is_square((c - a)/2, root=True)
    return (x, -y if b < 0 else y) if ok and ko else None


def polynomial_is_square(f, root=False):
    """Whether the polynomial f is a square in its ring; with root=True also a root, or None.

    Its square-free parts have to have even exponents, and its unit a root in
    the ring of the coefficients (over ZZ by Gauss's lemma: the parts are
    primitive). Over an inexact ring only a constant is decided: rounding
    would decide the others.

    EXAMPLES::

        sage: R.<x> = ZZ[]; is_square(4*(x + 1)^2, root=True), is_square(2*x^2), is_square(R(4), root=True)[1].parent() is R
        ((True, 2*x + 2), False, True)
        sage: S.<s,t> = GF(7)[]; is_square(2*(s + t)^4), is_square(3*s^2)
        (True, False)
        sage: is_square(CC['x'](-4), root=True)
        (True, 2.00000000000000*I)
        sage: is_square(RR['x'].gen()^2)
        Traceback (most recent call last):
        ...
        TypeError: whether x^2 is a square in Univariate Polynomial Ring in x over Real Field with 53 bits of precision is not available in sagebrush
    """
    R = f.parent()
    B = R.base_ring()
    if not f:
        ok, r = True, f
    elif f.is_constant():
        ok, r = _sa.is_square(_sa._own_constant(f), True)
        r = R(r) if ok else None
    elif type(f).__name__ == "PolynomialInexact" or not B.is_exact() or not (B is ZZ or B.is_field()):
        raise TypeError("whether %s is a square in %s is not available in sagebrush" % (f, R))
    else:
        low = 0
        if type(f).__name__ != "MPolynomial":
            # (x^low apart: the decomposition of a high power of x is slow)
            c = f.list()
            low = next(i for i, a in enumerate(c) if a)
            f = R(c[low:])
        elif not (B is ZZ or B is QQ or B.characteristic() and B.degree() == 1):
            ok, r = _square_root_by_terms(f)
            return (ok, r) if root else ok
        parts = f.squarefree_decomposition() if low % 2 == 0 else ()
        ok, r = low % 2 == 0 and all(m % 2 == 0 for _, m in parts), None
        if ok:
            ok, r = polynomial_is_square(R(parts.unit()), True)
        if ok and root:
            r = r * prod(g**(m // 2) for g, m in parts)
            if low:
                r = R([0] * (low // 2) + r.list())
    return (ok, r) if root else ok

def next_probable_prime(n):
    """Least probable prime strictly greater than n.

    EXAMPLES::

        sage: next_probable_prime(-7), next_probable_prime(13)
        (2, 17)
    """
    return Integer(next_prime(ZZ(n), proof=False))

def trial_division(n, bound=None):
    """Least prime factor up to bound, or abs(n) if none was found.

    EXAMPLES::

        sage: trial_division(-91), trial_division(91, 5)
        (7, 91)
    """
    n = ZZ(n)
    return n.trial_division() if bound is None else n.trial_division(bound)

def carmichael_lambda(n):
    """Exponent of the multiplicative group of units modulo n.

    EXAMPLES::

        sage: carmichael_lambda(16), carmichael_lambda(45)
        (4, 12)
    """
    if type(n).__name__ == "FractionFieldElement":
        raise TypeError("unable to convert %s to an integer" % (n,))
    n = ZZ(n)
    if n <= 0:
        raise ValueError("Input n must be a positive integer.")
    result = 1
    for p, e in factor(n):
        order = (p - 1) * p**(e - 1)
        if p == 2 and e >= 3:
            order //= 2
        result = _math.lcm(result, order)
    return Integer(result)

def squarefree_part(x):
    """Squarefree representative of the square class of x.

    EXAMPLES::

        sage: squarefree_part(0), squarefree_part(-12/5)
        (0, -15)
    """
    if isinstance(x, int):
        x = ZZ(x)
    if isinstance(x, _Polynomial) and x.base_ring() is QQ:
        return prod(f for f, e in x.squarefree_decomposition() if e % 2)
    if type(x).__name__ in _RESIDUES:
        return residue_factor(x).unit()
    return x.squarefree_part()

def radical(n, *args, **kwds):
    """Product of distinct prime factors, with radical(0) = 0.

    EXAMPLES::

        sage: radical(-72), radical(1)
        (6, 1)

    A polynomial in one variable keeps its leading coefficient; that of an ideal is its own::

        sage: R.<x> = QQ[]; radical(2*x^2), radical(-3*(2*x + 1)^3), radical(QQ['x,y'].ideal(QQ['x,y'].gen(0)^2))
        (2*x, -24*x - 12, Ideal (x) of Multivariate Polynomial Ring in x, y over Rational Field)
    """
    if type(n).__name__ in _RESIDUES:
        if n or not n.parent().is_field():
            residue_factor(n)
            return Integer(1)
        return n
    if not isinstance(n, int) and hasattr(n, "radical") and (hasattr(n, "groebner_basis") or hasattr(n, "nth_root")
                                                             and hasattr(n, "variable_name") and hasattr(n, "degree")):
        return n.radical(*args, **kwds)
    if not n:
        return Integer(0) if isinstance(n, int) else n
    if _real_kind(n):
        return Integer(1)
    if kwds.get("algorithm") not in (None, "pari", "flint", "qsieve", "kash", "magma", "ecm"):
        raise ValueError("algorithm is not known")
    if type(n).__name__ == "MPolynomial" and type(n.base_ring()).__name__ == "_FractionField":
        import _sage_nthroot
        return _sage_nthroot._radical_over_fractions(n)
    F = factor(n, *args, **kwds)
    # (as Sage: of an integer the positive one; of a polynomial with its unit, 2*x for 2*x^2, but for a constant over ZZ
    # or in characteristic p, and for one of degree p or more there)
    result = Integer(1)
    if _is_poly(n):
        result, q = n.parent()(1), n.parent().characteristic()
        if 0 < n.degree() < q if q else n.degree() > 0 or n.base_ring() is not ZZ:
            result *= F.unit()
    for p, e in F:
        if e < 1:
            raise ValueError("all exponents in the factorization must be positive")
        result *= p
    return result

def _crt_pair(a, b, m, n):
    # x with x = a mod m and x = b mod n, and lcm(m, n).
    if all(isinstance(v, int) for v in (a, b, m, n)):
        A, B = abs(int(m)), abs(int(n))
        g = _math.gcd(A, B)
        if g == 0:
            raise ZeroDivisionError("Integer division by zero")
        delta = int(b) - int(a)
        if delta % g:
            raise ValueError("no solution to crt problem since gcd(%s,%s) does not divide %s-%s" % (m, n, a, b))
        if A == 0 or B == 0:
            raise ZeroDivisionError("Integer modulo by zero")
        L = A // g * B
        s = int(xgcd(A, B)[1])
        return Integer((int(a) + A * (delta // g * s % (B // g))) % L), Integer(L)
    from _sage_ff import Polynomial_ff
    finite_polys = [v for v in (m, n) if isinstance(v, Polynomial_ff)]
    if finite_polys:
        coerce = finite_polys[0]._coerce
        a, b, m, n = (coerce(v) for v in (a, b, m, n))
        if any(v is None for v in (a, b, m, n)):
            raise TypeError("crt requires compatible polynomial congruences")
    polynomials = [v for v in (a, b, m, n) if isinstance(v, _Polynomial)]
    if polynomials and (any(_poly_like(v) or isinstance(v, _Fraction) for v in (m, n))
                        or any(v.parent().base_ring() is QQ for v in polynomials)):
        R = polynomials[0].parent()
        if any(v.variable_name() != R.variable_name() for v in polynomials):
            raise TypeError("crt requires polynomials in the same variable")
        if any(isinstance(v, _Fraction) for v in (a, b, m, n)) or any(
                v.parent().base_ring() is QQ for v in polynomials):
            R = polynomials[0]._qq_ring()
        a, b, m, n = R(a), R(b), R(m), R(n)
    g, s, _ = xgcd(m, n)
    delta = b - a
    if isinstance(delta, _Fraction):
        delta = QQ(delta)
    if isinstance(delta, _Polynomial) and isinstance(g, int):
        q, r = delta // g, delta % g
    elif isinstance(delta, Polynomial_ff):
        q, r = delta.quo_rem(g)
    else:
        if not g and isinstance(g, int):
            raise ZeroDivisionError("Integer division by zero")
        q, r = delta.quo_rem(g) if _is_poly(delta) or (isinstance(delta, _Fraction) or _is_expression(delta)) else (
            divmod(delta, g) if _real_kind(delta) is not None else (delta // g, delta % g))
    if r:
        raise ValueError("no solution to crt problem since gcd(%s,%s) does not divide %s-%s" % (m, n, a, b))
    modulus = lcm(m, n)
    if isinstance(modulus, int) and not modulus:
        raise ZeroDivisionError("Integer modulo by zero")
    result = (a + q * s * m) % modulus
    if isinstance(result, int):
        result = Integer(result)
    return result, modulus

def CRT_list(values, moduli=None):
    """Simultaneous congruences, given residues and moduli or modular elements.

    EXAMPLES::

        sage: CRT_list([1, 3], [4, 6]), CRT_list([Mod(1, 4), Mod(3, 6)])
        (9, 9)
    """
    from _sage_ff import IntegerMod, Mod
    if not isinstance(values, list) or (moduli is not None and not isinstance(moduli, list)):
        raise ValueError("arguments to CRT_list should be lists")
    residue_result = moduli is None
    if residue_result:
        if not all(isinstance(v, IntegerMod) for v in values):
            raise TypeError("if one argument is given, it should be a list of IntegerMod")
        if not values:
            return Mod(0, 1)
        if len(values) == 1:
            return values[0]
        pairs = [(v.lift(), v.modulus()) for v in values]
    else:
        if len(values) != len(moduli):
            raise ValueError("arguments to CRT_list should be lists of the same length")
        if not values:
            return Integer(0)
        if len(values) == 1:
            return parent(moduli[0])(values[0])
        pairs = list(zip(values, moduli))
    # Combine adjacent pairs before moving to the next level of the tree.
    while len(pairs) > 1:
        merged = []
        for i in range(0, len(pairs) - 1, 2):
            a, m = pairs[i]
            b, n = pairs[i + 1]
            merged.append(_crt_pair(a, b, m, n))
        if len(pairs) % 2:
            merged.append(pairs[-1])
        pairs = merged
    a, m = pairs[0]
    return Mod(a, m) if residue_result else a

_COMPLEX = ("ComplexNumber", "ComplexNumberMP", "ComplexDoubleElement")


def _is_poly(f):
    # A univariate polynomial over ZZ or QQ, a finite ring or a number field.
    from _sage_ff import Polynomial_ff
    from _sage_nfpoly import Polynomial_nf
    return isinstance(f, (_Polynomial, Polynomial_ff, Polynomial_nf))

def _no_parent(a, m):
    raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (parent(a), parent(m)))

def _check_modulus(a, m):
    # A polynomial a takes a polynomial modulus in its own variable, or an
    # exact number. (Reduction into another ring can give 0: a wrong value.)
    from _sage_ff import Polynomial_ff
    if _is_poly(m):
        if m.variable_name() != a.variable_name():
            _no_parent(a, m)
    elif (isinstance(m, (str, bytes)) or _is_expression(m)) or (_real_kind(m) is not None and isinstance(a, Polynomial_ff)):
        _no_parent(a, m)

def _proved_integer(x):
    # (a symbolic number by proof only, as ZZ takes it: Integer also takes the
    # floor of a double, and pow() had a TypeError for each of them)
    return Integer(x._integer_() if _is_expression(x) else x)


def _is_modulus_one(m):
    # (Sage compares the modulus, of any type but str and bool, with 1 first)
    if _is_expression(m):
        return m._s == SR(1)._s
    if type(m).__name__ == "_ContinuedFraction":
        return len(m) == 1 and m[0] == 1
    return type(m) is not complex and not (m is None or m is True or isinstance(m, str)) and bool(m == 1)


def _constant_modulus(m):
    # The integer a constant of another ring is (QQ['q'](7), CC(7), RIF(7)),
    # as Sage reduces a residue modulo it, or m itself. (The lift, for a
    # constant of characteristic p.)
    from _sage_ff import FiniteFieldElement, Polynomial_ff
    if m is None or isinstance(m, (int, _Fraction, float, str, bytes, list, tuple)):
        return m
    if isinstance(m, Polynomial_ff):
        if m.degree() > 0:
            return m
        m = m.constant_coefficient()
    if isinstance(m, FiniteFieldElement):
        c = m.polynomial().list()
        return m if len(c) > 1 else Integer(int(c[0]) if c else 0)
    for part in (lambda: m.constant_coefficient(), lambda: m.numerator().constant_coefficient(), lambda: m[0],
                 lambda: m.lower(), lambda: complex(m).real, lambda: complex(m.constant_coefficient()).real):
        try:
            c = Integer(part())
            if c and bool(m == c):
                return c
        except (TypeError, ValueError, ArithmeticError, AttributeError, LookupError, NotImplementedError):
            pass
    return m


def _refused_modulus(m):
    # the moduli Sage refuses for a residue (I is not one; it is symbolic here)
    from _sage_ff import IntegerMod
    if _is_expression(m):
        # (1.0*I is a number of CC in Sage)
        return m._op()[0] not in ("rational", "complex") and not (m._op()[0] == "float" and complex(m).imag)
    if type(m).__name__ == "_ContinuedFraction":
        return False
    if isinstance(m, (IntegerMod, list, tuple, set, frozenset, dict, range)) or type(m) is complex:
        return True
    return _real_kind(m) is not None or __import__("_sage_real")._is_algebraic(m) or type(m).__name__.endswith("Infinity")


def _is_padic(a):
    return type(a).__name__.startswith("pAdic")


def _padic_power_mod(a, k, m):
    # The digits of a^k below the valuation of m, a rational or p-adic number.
    if k == -1 and isinstance(m, _Fraction) and m != 1:
        return ~a
    if isinstance(m, _Fraction):
        a = a.parent().fraction_field()(a)
    m = m if _is_padic(m) else a.parent()(m)
    if m == 1:
        return a.parent()(0)
    if k < 0:
        raise TypeError("power_mod: a negative exponent for %s modulo %s" % (a, m))
    b = a % m
    r = b.parent()(1)
    while k:
        if k & 1:
            r = r * b % m
        k >>= 1
        if k:
            b = b * b % m
    return r


def _own_pow(a):
    # numbers whose own pow(a, k, m) answers: p-adic, algebraic and complex ones, and RDF
    return (type(a).__name__ in _COMPLEX or _real_kind(a) == "rdf" or __import__("_sage_real")._is_algebraic(a) or _is_padic(a))


def _inverse_mod_general(a, m):
    # inverse_mod beyond a pair of ints with a nonzero modulus.
    if type(m).__name__ == "PolynomialInexact" and type(a) is Rational and a or (
            type(a).__name__ in ("AlgebraicReal", "AlgebraicNumber") and a and (type(m).__name__ == "PolynomialInexact" or _is_poly(m))):
        # (a unit of its own field, whatever the polynomial)
        return a.parent()(1) if m == 1 else ~a
    if _own_pow(a):
        if _is_modulus_one(m):
            return a.parent()(1)
        if type(a).__name__ not in _COMPLEX and not _is_padic(a) and a and m and (
                isinstance(m, _Fraction) or type(m).__name__ == "NumberFieldElement"
                or _is_expression(m) and m._op()[0] == "complex"):
            return a.parent()(1) / a
        if isinstance(m, int) or _is_padic(a) and _is_padic(m):
            _no_parent(a, m)
        return pow(a, -1, m)
    if _is_expression(a):
        return pow(a, -1, m)   # (as before, a TypeError)
    from _sage_ff import FiniteFieldElement, IntegerMod
    residue = isinstance(a, (IntegerMod, FiniteFieldElement))
    if residue and (type(m) in (str, bytes, float) or isinstance(m, float) and type(m).__name__ == "float64"):
        m = int(Integer(m))
        return inverse_mod(a, m if m != 1 else True)   # (0 modulo such a 1, as Sage)
    if (residue or isinstance(a, Rational)) and _is_modulus_one(m):
        return a.parent()(1)
    if residue:
        if isinstance(m, int):
            # The lift is inverted. (A plain int and an Integer can be the
            # same type here; Sage refuses the Integer.)
            if isinstance(a, IntegerMod):
                return inverse_mod(Integer(a.lift()), m)
            c = a.polynomial().list()
            if len(c) > 1:
                raise TypeError("not in prime subfield")
            return inverse_mod(Integer(int(c[0]) if c else 0), m)
        if isinstance(m, _Fraction) or _is_poly(m) and m:
            # A unit of the ring of constants is invertible modulo any ideal.
            if not a.is_unit():
                if not a.parent().is_field():
                    raise NotImplementedError("inverse_mod: a nonunit of %s modulo %s" % (a.parent(), m))
                raise ValueError("an element of a proper ideal does not have an inverse modulo that ideal")
            return ~a
        if m is None:
            if a == 1 and a:
                return Integer(1)
            raise ZeroDivisionError("inverse of Mod(%s, 0) does not exist" % a)
        if type(m).__name__ == "_ContinuedFraction" and a in list(m):
            # (Sage looks for a among the partial quotients, as among the elements of an ideal)
            raise ValueError("an element of a proper ideal does not have an inverse modulo that ideal")
        if _refused_modulus(m):
            raise TypeError("inverse_mod: unsupported modulus %s for an element of %s" % (m, a.parent()))
        # (Sage has a unit modulo the ideal of m, in the ring of constants, for
        # each other m: I, a matrix, an element of GF(9) or of CC)
        return ~a
    if isinstance(a, _Fraction) and not isinstance(m, (int, _Fraction)) and m is not None:
        raise TypeError("inverse_mod: unsupported modulus %s for a rational" % (m,))
    if not isinstance(a, (int, _Fraction)) and hasattr(a, "inverse_mod"):
        return a.inverse_mod(m)
    if _sa._parents._is_a(a, _sa._parents._OF_POLYNOMIALS):
        raise TypeError("inverse_mod: %s is not an integer" % type(a).__name__)  # (nor is a constant one, as Sage)
    a, m = Integer(a), _proved_integer(m)
    if m != 0:
        return inverse_mod(a, m)
    if abs(a) == 1:
        return a
    raise ZeroDivisionError("inverse of Mod(%s, 0) does not exist" % a)

def power_mod(a, k, m):
    """a^k modulo m.

    EXAMPLES::

        sage: power_mod(2, 100, 101), power_mod(3, -1, 7)
        (1, 5)

        sage: R.<x> = ZZ[]; F.<p> = GF(7)[]
        sage: power_mod(p + 1, 2^40, p^2 + 1), power_mod(x + 1, 2^12, 7).degree(), power_mod(x + 2, 2^12, x^2 + 1).degree()
        (4, 4096, 1)
        sage: def refused(f):  # sagebrush only
        ....:     try:
        ....:         f()
        ....:     except MemoryError as e:
        ....:         return str(e).splitlines()[1].split(" needs")[0]
        sage: refused(lambda: power_mod(x + 1, 2^40, 7)), refused(lambda: power_mod(x + 2, 2^40, x^2 + 1))  # sagebrush only
        ('power_mod with exponent 1099511627776', 'power_mod with exponent 1099511627776')
        sage: def with_allowance(f, size):  # sagebrush only
        ....:     import _capacity
        ....:     saved = _capacity.effective_guard_bytes
        ....:     try:
        ....:         _capacity.effective_guard_bytes = lambda record: size
        ....:         return f()
        ....:     finally:
        ....:         _capacity.effective_guard_bytes = saved
        sage: m = x^20 + 1023*x^19 - 1023*x + 1
        sage: power_mod(x + 2, 4, m).degree(), power_mod(x + 2, 64, m).degree()
        (4, 19)
        sage: with_allowance(lambda: power_mod(x + 2, 4, m).degree(), 10000)  # sagebrush only
        4
        sage: refused(lambda: with_allowance(lambda: power_mod(x + 2, 64, m), 10000))  # sagebrush only
        'power_mod with exponent 64'
        sage: refused(lambda: with_allowance(lambda: power_mod(x, 512, 2*x), 2048))  # sagebrush only
        'power_mod with exponent 512'
        sage: q = QQ['q'].gen()
        sage: b = sum(q^i/p for i,p in enumerate([1009,1013,1019,1021,1031,1033,1039,1049,1051,1061,1063,1069]))
        sage: refused(lambda: with_allowance(lambda: power_mod(b, 24, q^12 - 1), 2048))  # sagebrush only
        'power_mod with exponent 24'
    """
    from _sage_ff import FiniteFieldElement, IntegerMod, Polynomial_ff
    if isinstance(a, (str, bytes)):
        raise TypeError("power_mod: unsupported base of type %s" % type(a).__name__)
    if not m:
        raise ZeroDivisionError("modulus must be nonzero")
    if _is_padic(a) and (isinstance(m, (int, _Fraction)) or _is_padic(m)):
        return _padic_power_mod(a, k, m)
    if isinstance(a, int) and _is_padic(m):
        return _padic_power_mod(m.parent()(a), k, m)
    if _own_pow(a) and type(a).__name__ not in _COMPLEX and _real_kind(a) != "rdf" or _is_padic(m) and isinstance(a, _Fraction):
        return pow(a, k, m)
    k = _proved_integer(k)
    if isinstance(m, IntegerMod) and isinstance(a, int):
        a = m.parent()(a)
    if isinstance(a, IntegerMod):
        if isinstance(m, Polynomial_ff) and m.base_ring() is a.parent() and m.degree() > 0:
            return a ** k
        if k < 0 and isinstance(m, IntegerMod):
            raise TypeError("power_mod: a negative exponent modulo a residue")
        c = _constant_modulus(m)
        b = a._reduce_mod(c)
        if k >= 0 or c is not m or m == 1:
            return b ** k
        a = inverse_mod(b, m)
        return a if k == -1 else power_mod(a, -k, abs(m) if isinstance(m, int) else m)
    if isinstance(a, (int, _Fraction)) and isinstance(m, (int, _Fraction)):
        m = int(_proved_integer(m))
        if m == 1 or (k == 0 and not isinstance(a, _Fraction)):
            return Integer(m != 1)
        a = (QQ(a) if isinstance(a, _Fraction) else a) % m
        if k == 0:
            return Integer(1)
        if k < 0:
            a = inverse_mod(a, m)
            if k == -1:
                return a
            k = -k
        return Integer(pow(int(a), int(k), m))
    if isinstance(a, FiniteFieldElement) and a.parent().degree() == 1:
        m = _constant_modulus(m)
    if isinstance(a, int) and type(m) is float:
        raise TypeError("power_mod: an integer modulo a float")
    if _real_kind(a) in ("rr", "rdf") or type(a).__name__ in _COMPLEX:
        # An inexact number: a unit of a polynomial ring over its field, or 0.
        if not isinstance(m, Polynomial_ff) and type(m).__name__.startswith("Polynomial") or isinstance(m, _Polynomial):
            one = parent(a)(1) * m.parent()(1)
            if m == 1:
                return one * 0
            if m.degree() > 0:
                if k < 0 and not a:
                    raise ValueError("the base is not invertible")
                return one * a ** k
            if k < 0:
                raise ArithmeticError("the base is not invertible modulo a constant polynomial")
            return one if k == 0 else one * 0
        if type(m).__name__ == "MPolynomial" and m.degree() > 0 and not a and k >= 0:
            return m.parent()(1) * a ** k
        if _real_kind(a) == "rdf":
            _no_parent(a, m)
        if _real_kind(a) == "rr" and (__import__("_sage_real")._is_algebraic(m) or type(m).__name__ == "NumberFieldElement"):
            if m != 1 and (k == 0 or not a and k > 0):
                return a ** k
            if k < -1 or type(m).__name__ == "AlgebraicNumber":
                raise TypeError("power_mod: an integer modulo %s" % m)
            try:
                m = parent(a)(m)
            except TypeError:
                m = RR(m)
    # (before the modulus is reduced into the base's ring)
    trivial = m == 1
    if trivial and _real_kind(a) is not None:
        return parent(a)(0) * m if _real_kind(m) == "rr" else parent(a)(0)
    if _is_poly(m):
        if isinstance(a, FiniteFieldElement):
            # (the modulus read over the base's field)
            R = a.parent()[m.variable_name()]
            if m.parent() is not R:
                if m.base_ring() is not ZZ:
                    _no_parent(a, m)
                m = R([int(c) for c in m.list()])
            a = R(a)
        elif _real_kind(a) is not None and m.degree() > 0 and not isinstance(m, Polynomial_ff):
            return a ** k
    if _is_poly(a):
        _check_modulus(a, m)
        if isinstance(a, Polynomial_ff):
            a, m = a._power_modulus(m, False)
        elif isinstance(a, _Polynomial) and isinstance(m, _Fraction):
            a = a.change_ring(QQ)
        elif k < 0 and _real_kind(m) is not None and not isinstance(a, _Polynomial):
            _no_parent(a, m)
    b = a % m
    if k == 0:
        return parent(b)(0 if trivial else 1)
    if k < 0:
        b = inverse_mod(b, m)
        if k == -1:
            return b
        k = -k
        if isinstance(b, int):
            return power_mod(b, k, m)
    if k >= 2 and _real_kind(b) is None:
        _admit_power_mod(b, k, m)
        if isinstance(b, Polynomial_ff) and m.degree() > 0:
            # (one engine call over a prime field)
            return b._nonnegative_power(int(k), m)
    r = None
    while k:
        if k & 1:
            r = b if r is None else (r * b) % m
        k >>= 1
        if k:
            b = (b * b) % m
    return r

def _power_mod_height(coefficients):
    # Logarithmic bound on the l1 norm after clearing denominators.
    denominators = set()
    count = bits = 0
    for c in coefficients:
        q = _Fraction(c)
        if q:
            count += 1
            bits = max(bits, abs(q.numerator).bit_length())
            denominators.add(q.denominator)
    return bits + max(count - 1, 0).bit_length() + sum(
        (d - 1).bit_length() for d in denominators
    )

def _admit_power_mod(b, k, m, what=None):
    """Bound dense products and remainders before square-and-multiply."""
    from _sage_ff import Polynomial_ff
    from _sage_nfpoly import Polynomial_nf
    if not isinstance(b, (_Polynomial, Polynomial_ff, Polynomial_nf)):
        raise TypeError("power_mod is not supported for %s modulo %s" % (parent(b), parent(m)))

    what = what or "power_mod with exponent %d" % k
    B = b.base_ring()
    d = max(int(b.degree()), 0)
    modulus = b._coerce(m)
    if modulus is None:
        raise TypeError("power_mod is not supported for %s modulo %s" % (parent(b), parent(m)))
    m = modulus
    n = int(m.degree())
    if isinstance(b, Polynomial_ff):
        # Over finite coefficients the modulus bounds all residues when
        # polynomial division succeeds.
        if n == 0:
            _guard_modular_memory(what, (d * k + 1) * 24)
        return

    if B is ZZ and n == 0:
        # A scalar modulus bounds coefficients but leaves the degrees intact.
        bits = 2 * abs(int(m[0])).bit_length() + (d + 1).bit_length() + k.bit_length()
        _guard_modular_memory(what, 4 * (d * k + 1) * (24 + (bits + 7) // 8))
        return

    number_field = isinstance(b, Polynomial_nf)
    field_degree = B.degree() if number_field else 1
    field_growth = ((field_degree - 1) * _power_mod_height(B._f)
                    if number_field else 0)

    def height(p):
        coefficients = (t for c in p._c for t in c._c) if number_field else p._c
        return _power_mod_height(coefficients)

    # ZZ division by a nonunit leader can leave high-degree terms. Its
    # trial division over QQ can also create denominators in the workspace.
    bounded_degree = B is not ZZ or abs(m.leading_coefficient()) == 1
    degree = min(d * k, 2 * max(n - 1, 0)) if bounded_degree else d * k
    bits = k * (height(b) + field_growth)
    if d * k >= n and n > 0:
        # Over a field each substitution decreases the polynomial degree
        # and introduces at most one modulus coefficient times the inverse
        # of the leader. Along a term in b^k there are at most d*k such
        # substitutions, including those in intermediate products.
        lead = m.leading_coefficient()
        if number_field:
            if lead != 1 and lead != -1:
                input_bits = height(m) + field_growth
                # A field inverse solves a linear system of this dimension.
                # Bound the rational Euclidean workspace by the minor sizes.
                inverse_bits = 2 * field_degree * (input_bits + int(field_degree).bit_length())
                _guard_modular_memory(what, 8 * field_degree * (96 + (inverse_bits + 7) // 8))
                inv_height = _power_mod_height((~lead)._c)
            else:
                inv_height = 0
        else:
            inv_height = (abs(_Fraction(lead).numerator) - 1).bit_length()
        bits += d * k * (height(m) + inv_height + 2 * field_growth)
    # Include the product, quotient and remainder arrays and both limbs of
    # each rational coefficient, even when the final answer is integral.
    width = 96 + 2 * ((bits + 7) // 8)
    _guard_modular_memory(what, 4 * (max(degree, n) + 1) * field_degree * width)

def _guard_modular_memory(what, need, snapshot=None):
    from _memguard import memory_guard
    from _capacity import capacity, effective_guard_bytes
    if snapshot is None:
        record = capacity()
        snapshot = effective_guard_bytes(record), record
    budget, record = snapshot
    if budget is None or need > budget:
        raise memory_guard(what, need, budget, "this computation", record=record,
                           unmeasured="no memory figure" if budget is None else None)
    return snapshot

def cyclotomic_polynomial(n, var='x'):
    """The n-th cyclotomic polynomial over ZZ in the given variable.

    EXAMPLES::

        sage: cyclotomic_polynomial(12), cyclotomic_polynomial(3, 'w')
        (x^4 - x^2 + 1, w^2 + w + 1)
    """
    if not isinstance(var, str):
        if _poly_like(var) or (_is_expression(var) and var.is_symbol()):
            var = str(var)
        else:
            raise TypeError("cyclotomic_polynomial: expected a variable name or generator")
    if not var:
        raise ValueError("variable name must be nonempty")
    return ZZ[var].cyclotomic_polynomial(n)

def _cyclotomic_coeffs(n):
    """Return the integer coefficients of the cyclotomic polynomial."""
    from _sage_ff import FiniteFieldElement, IntegerMod
    if n is None or (isinstance(n, (str, bytes, IntegerMod, FiniteFieldElement)) or _is_expression(n)):
        raise TypeError("the order of a cyclotomic polynomial must be a number, not %s" % type(n).__name__)
    if n <= 0:
        raise ArithmeticError("n=%s must be positive" % n)
    if isinstance(n, _Fraction) and n.denominator != 1:
        return [1]
    if _real_kind(n) is not None and n != 1:
        degree = int(n)
        if not degree:
            return [0]
        _guard_modular_memory("A cyclotomic polynomial of degree %s" % degree, 96 * (degree + 1))
        return [1] + [0] * (degree - 1) + [-1]
    n = int(_proved_integer(n))
    if n == 1:
        return [-1, 1]
    if n.bit_length() > 40:
        # (before factoring n: the degree, phi(n), is more than n/log2(n))
        _guard_modular_memory("A cyclotomic polynomial of degree more than %s" % (n // n.bit_length()), 96 * (n // n.bit_length()))
    factors = [int(p) for p, _ in factor(n)]
    radical = 1
    degree = 1
    for p in factors:
        radical *= p
        degree *= p - 1
    stride = n // radical
    # Möbius product in Z[[x]] modulo x^(degree + 1). A factor 1-x^d
    # above the truncation cannot affect the answer. Then Phi_n(x) =
    # Phi_radical(x^stride).
    bits = (1 << len(factors)) * (degree + 1).bit_length()
    _guard_modular_memory("A cyclotomic polynomial of degree %s" % (degree * stride),
                            (degree + 1) * (64 + (bits + 7) // 8) + 96 * (degree * stride + 1)
                            + (1 << len(factors)) * (96 + (n.bit_length() + 7) // 8))
    divisors = [(1, (-1) ** len(factors))]
    for p in factors:
        divisors += [(d * p, -sign) for d, sign in divisors if d * p <= degree]
    coeffs = [1] + [0] * degree
    for d, sign in divisors:
        if sign == 1:
            for i in range(degree, d - 1, -1):
                coeffs[i] -= coeffs[i - d]
        else:
            for i in range(d, degree + 1):
                coeffs[i] += coeffs[i - d]
    if stride == 1:
        return coeffs
    result = [0] * (degree * stride + 1)
    for i, c in enumerate(coeffs):
        result[i * stride] = c
    return result

def _poly_inverse_mod_integer(self, modulus):
    from functools import reduce
    from itertools import islice
    from math import gcd
    R = self._ring
    modulus = abs(int(modulus))
    if self.degree() == 0 and abs(self[0]) == 1:
        return self
    if modulus == 1:
        return R(0)
    if modulus == 0 and self.degree() > 0:
        raise ArithmeticError("element is non-invertible")
    if self.degree() <= 0:
        c = int(inverse_mod(self[0], modulus))
        return R(c - modulus if 2 * c > modulus else c)
    # Over ZZ/m a unit has an invertible constant coefficient and all
    # other coefficients nilpotent. Test the latter without factoring m.
    common = reduce(gcd, islice(self._c, 1, None), modulus)
    if gcd(self[0], modulus) != 1 or pow(common, modulus.bit_length(), modulus):
        raise ArithmeticError("element is non-invertible")

    def centered(c):
        r = abs(c) % modulus
        v = r - modulus if 2 * r > modulus else r
        return -v if c < 0 else v

    def reduce_coefficients(f):
        return R([centered(c) for c in f._c])

    what = "inverse_mod over ZZ"
    _admit_power_mod(self, 2, modulus, what)
    inverse = R(centered(inverse_mod(self[0], modulus)))
    error = reduce_coefficients(1 - inverse * reduce_coefficients(self))
    while error:
        # (1-e)^-1 = (1+e)(1-e^2)^-1 and e is nilpotent.
        _admit_power_mod(max((error, inverse), key=_Polynomial.degree), 2, modulus, what)
        inverse = reduce_coefficients(inverse + inverse * error)
        error = reduce_coefficients(error * error)
    return inverse

def _poly_inverse_mod(self, modulus):
    # Polynomial.inverse_mod over ZZ and QQ.
    _check_modulus(self, modulus)
    if isinstance(modulus, _Fraction):
        modulus = Integer(modulus) if self._ring._base is ZZ else self._qq_ring()(modulus)
    m = self._coerce(modulus)
    if m is None:
        raise TypeError("inverse_mod requires a polynomial modulus")
    over_zz = self._ring._base is ZZ and m._ring._base is ZZ
    if over_zz and m.degree() <= 0:
        return _poly_inverse_mod_integer(self, m[0])
    R = self._qq_ring()
    g, s, _ = R(self).xgcd(R(m))
    if g.degree() != 0:
        raise ArithmeticError("element is non-invertible")
    s = s % R(m) if m else s
    if over_zz:
        R = self._ring
        denominator, coefficients = s._integral()
        if denominator != 1:
            if abs(m.leading_coefficient()) == 1:
                raise ArithmeticError("element is non-invertible")
            # An integral lift may differ from the field representative
            # by a rational multiple of m. Resolve the denominator when
            # m is a unit modulo it.
            from math import gcd
            if coefficients[0] % gcd(m[0], denominator):
                raise ArithmeticError("element is non-invertible")
            try:
                inverse = _poly_inverse_mod_integer(m, denominator)
            except (ArithmeticError, TypeError):
                raise NotImplementedError("inverse_mod over ZZ: cannot lift the rational inverse") from None
            shift = (-R(coefficients) * inverse) % denominator
            s = (R(coefficients) + shift * m) // denominator
        else:
            s = R(coefficients)
        # Compare using exact divisibility over ZZ, since a nonmonic
        # modulus may leave a remainder of degree at least its own.
        if (self * s - 1) % m:
            raise ArithmeticError("element is non-invertible")
    return s

def quadratic_residues(n):
    """Sorted squares modulo the absolute value of n, including zero.

    EXAMPLES::

        sage: quadratic_residues(-12)
        [0, 1, 4, 9]
    """
    from _sage_ff import _check_residue_list
    n = abs(int(n))
    if not n:
        # (in Sage's words: Python's own for a % 0 differ by version)
        raise ZeroDivisionError("division by zero")
    _check_residue_list(n, n//2 + 1, "The list of quadratic residues")
    return sorted({Integer(a*a % n) for a in range(n//2 + 1)})

def _real_coefficient(c):
    # The floating-point number a symbolic coefficient is, else None.
    from _sage_expr import _py_number
    try:
        value = _py_number(c._s) if _is_expression(c) else c
    except (TypeError, ValueError):
        return None
    return value if _real_kind(value) is not None else None

def _mod_polynomial(f, variables, p, modulus):
    # Expand once into integer monomials, so candidate testing does not
    # need symbolic substitutions or construction of a new polynomial ring.
    terms = [(f, ())]
    for v in variables:
        try:
            terms = [(c, powers + (k,)) for g, powers in terms for c, k in g.coefficients(v)]
        except ValueError:
            raise TypeError("self must be a numeric expression") from None
    result = []
    for c, powers in terms:
        number = _real_coefficient(c)
        value = QQ(c) if number is None else QQ(_integral_real(number))
        if value.denominator != 1:
            if value.denominator % p == 0:
                raise ZeroDivisionError("inverse of Mod(0, %s) does not exist" % p)
            value = value.numerator * inverse_mod(value.denominator, modulus)
        result.append((ZZ(value) % modulus, powers))
    return result

def _mod_roots(polys, dim, p, e, admit):
    from itertools import product
    if dim == 1 and e == 1 and p > 2:
        # One nonconstant equation of degree at most two suffices to
        # restrict the candidates, even over a very large prime field.
        from _sage_ff import _sqrt_mod_prime
        for f in polys:
            cs = {k: c % p for c, (k,) in f if c % p}
            if not cs or max(cs) > 2:
                continue
            a, b, c = (cs.get(i, 0) for i in (2, 1, 0))
            if a:
                den = inverse_mod(2*a, p)
                candidates = sorted((d-b)*den % p for d in _sqrt_mod_prime(b*b-4*a*c, p))
            elif b:
                candidates = [-c*inverse_mod(b, p) % p]
            else:
                return []
            return [(x,) for x in candidates if all(_mod_zero(g, (x,), p) for g in polys)]
    roots, q = [(0,) * dim], 1
    for _ in range(e):
        # Lift all solutions one base-p digit at a time. The high digits
        # vary slowest, including when a singular root has several lifts.
        modulus = q * p
        lifted = []
        for digits in product(range(p), repeat=dim):
            for root in roots:
                point = tuple(a + q*d for a, d in zip(root, digits))
                if all(_mod_zero(f, point, modulus) for f in polys):
                    lifted.append(point)
                    admit(len(lifted) + len(roots))
        roots, q = lifted, modulus
        if not roots:
            break
    return roots

def _mod_zero(terms, point, modulus):
    total = 0
    for c, powers in terms:
        for a, k in zip(point, powers):
            if k:
                c = c * pow(a, k, modulus) % modulus
        total += c
    return total % modulus == 0

def solve_mod(eqns, modulus, solution_dict=False):
    """Solutions of polynomial congruences modulo a positive integer.

    Coordinates are modular integers in alphabetical variable order.
    With solution_dict=True each solution maps the variables to their values.

    EXAMPLES::

        sage: solve_mod([x^2 == 1], 8)
        [(1,), (3,), (5,), (7,)]
        sage: solve_mod([x^2 - 2], 7, solution_dict=True)
        [{x: 3}, {x: 4}]
    """
    from itertools import product
    modulus = ZZ(modulus)
    if modulus < 1:
        raise ValueError("the modulus must be a positive integer")
    if not isinstance(eqns, (tuple, list)):
        eqns = [eqns]
    variables = sorted({v for f in eqns for v in f.variables()}, key=str)
    from _sage_ff import Zmod
    ring = Zmod(modulus)
    if modulus == 1:
        return [(ring(0),) * len(variables)]
    import operator
    equations = []
    for f in eqns:
        if f.is_relational():
            if f.operator() != operator.eq:
                raise ValueError("Unable to represent as a polynomial")
            f = f.lhs() - f.rhs()
        equations.append(f)
    what = "Solutions of a polynomial congruence modulo %s" % modulus
    slot = 384 + len(variables) * (96 + (int(modulus).bit_length() + 7) // 8)
    snapshot = _guard_modular_memory(what, slot)

    def admit(count):
        # (the running count against the allowance read once at the start)
        if slot * count > snapshot[0]:
            _guard_modular_memory(what, slot * count, snapshot)

    parts, weights = [], []
    for p, e in factor(modulus):
        # An impossible component ends the search before any denominator
        # needs to be inverted in the remaining components.
        polys = [_mod_polynomial(f, variables, p, p**e) for f in equations]
        roots = _mod_roots(polys, len(variables), p, e, admit)
        if not roots:
            return []
        parts.append(roots)
        m = modulus // p**e
        weights.append(m * inverse_mod(m, p**e))
    admit(2 * _math.prod(len(roots) for roots in parts))
    result = []
    for roots in product(*parts):
        coords = tuple(ring(sum(w*r[i] for w, r in zip(weights, roots))) for i in range(len(variables)))
        result.append(dict(zip(variables, coords)) if solution_dict else coords)
    return result

def rational_reconstruction(a, m, algorithm='fast'):
    """Recover a reduced fraction congruent to a modulo m with numerator
    and denominator bounded in absolute value by sqrt(abs(m)/2).

    EXAMPLES::

        sage: rational_reconstruction(26, 101)
        3/4
    """
    if algorithm != 'fast':
        raise ValueError("unknown algorithm %r" % algorithm)
    a, modulus = ZZ(a), ZZ(m)
    m = abs(modulus)
    if not m:
        raise ZeroDivisionError("rational reconstruction with zero modulus")
    # Each Euclidean remainder is congruent to a times its cofactor.
    bound = _math.isqrt(m // 2)
    r, s, u, v = m, a % m, 0, 1
    while s > bound:
        q, t = divmod(r, s)
        r, s, u, v = s, t, v, u - q*v
    if abs(v) > bound or _math.gcd(s, v) != 1:
        raise ArithmeticError("rational reconstruction of %s (mod %s) does not exist" % (a % modulus, modulus))
    return _QQ(s, v)

def hilbert_symbol(a, b, p, algorithm='pari'):
    """Hilbert symbol of two rationals at a prime, or at infinity for p=-1.

    EXAMPLES::

        sage: hilbert_symbol(-3, -2, -1), hilbert_symbol(2, 3, 2)
        (-1, -1)
    """
    p = ZZ(p)
    if p != -1 and not is_prime(p):
        raise ValueError("p must be prime or -1")
    if algorithm == 'all':
        symbol = hilbert_symbol(a, b, p, 'pari')
        if symbol != hilbert_symbol(a, b, p, 'direct'):
            raise ArithmeticError("Hilbert symbol algorithms disagree")
        return symbol
    if algorithm not in ('pari', 'direct'):
        raise ValueError("algorithm %s not defined" % algorithm)
    a, b = QQ(a), QQ(b)
    if not a or not b:
        return Integer(0)
    if p == -1:
        return Integer(-1 if a < 0 and b < 0 else 1)
    # Multiplying by a denominator squared leaves the square class alone.
    a, b = a.numerator*a.denominator, b.numerator*b.denominator
    i, j = valuation(a, p), valuation(b, p)
    u, v = a // p**i, b // p**j
    if algorithm == 'direct':
        # Test isotropy of a X^2 + b Y^2 = Z^2 after removing squares.
        # If both valuations are odd, replace a by -ab (up to squares).
        if i % 2 and j % 2:
            u, i = -u*v, 0
        if i % 2:
            u, v, j = v, u, i
        if p == 2:
            # A primitive solution modulo 8 lifts. Squares of odd entries
            # are 1 and those of even entries are 0 or 4.
            w = v * 2**(j % 2)
            for x in (0, 1, 4):
                for y in (0, 1, 4):
                    z = (u*x + w*y) % 8
                    if z in (0, 1, 4) and 1 in (x, y, z):
                        return Integer(1)
            return Integer(-1)
        return Integer(1 if j % 2 == 0 or pow(u, (p-1)//2, p) == 1 else -1)
    if p == 2:
        parity = (u-1)//2 * ((v-1)//2) + i*((v*v-1)//8) + j*((u*u-1)//8)
        return Integer(-1 if parity % 2 else 1)
    sign = -1 if i*j % 2 and p % 4 == 3 else 1
    if i % 2:
        sign *= legendre_symbol(v, p)
    if j % 2:
        sign *= legendre_symbol(u, p)
    return Integer(sign)

def _prime_squares(p):
    # Cornacchia's algorithm for a prime congruent to 1 modulo 4.
    from _sage_ff import _sqrt_mod_prime
    a, b = p, _sqrt_mod_prime(-1, p)[0]
    while b*b > p:
        a, b = b, a % b
    return _math.isqrt(p - b*b), b

def _two_squares(n):
    if n % 4 == 3:
        return None
    if n < 2**32:
        for b in range(_math.isqrt(n), -1, -1):
            r = n - b*b
            if r > b*b:
                break
            a = _math.isqrt(r)
            if a*a == r:
                return a, b
        return None
    # Absorb squares into the scale. Multiply the remaining representations
    # as Gaussian integers, taking absolute values only at the end.
    a, b, scale = 1, 0, 1
    for p, e in factor(n):
        scale *= p**(e//2)
        if e % 2:
            if p % 4 == 3:
                return None
            u, v = (1, 1) if p == 2 else _prime_squares(p)
            a, b = a*u - b*v, a*v + b*u
    return tuple(sorted((abs(a)*scale, abs(b)*scale)))

def _three_squares(n, large):
    if n % 8 == 7:
        return None
    top = _math.isqrt(n)
    if top*top == n:
        return 0, 0, top
    if large:
        # Search for a prime remainder (twice a prime for n = 3 mod 4).
        # The general search below also handles exceptions to this shortcut.
        twice = n % 4 == 3
        parity = 0 if n % 4 == 1 else 1
        c = top if top % 2 == parity else top - 1
        for z in range(c, max(-1, c - 20*n.bit_length()**2), -2):
            p = (n - z*z) // (2 if twice else 1)
            if p % 4 == 1 and is_pseudoprime(p):
                a, b = _prime_squares(p)
                if twice:
                    a, b = b - a, b + a
                return tuple(sorted((a, b, z)))
    for z in range(top, -1, -1):
        pair = _two_squares(n - z*z)
        if pair is not None:
            return tuple(sorted(pair + (z,)))

def _squares(k, n):
    if k == 0:
        return () if not n else None
    if n < 0:
        return None
    if not n:
        return (0,) * k
    if k == 1:
        a = _math.isqrt(n)
        return (a,) if a*a == n else None
    if k == 2:
        return _two_squares(n)
    if k > 4:
        extra = []
        while k > 4 and n:
            z = _math.isqrt(n)
            extra.append(z)
            n -= z*z
            k -= 1
        return _squares(k, n) + tuple(reversed(extra))
    # Strip powers of four before choosing the largest summand.
    scale = 1 << (((n & -n).bit_length()-1)//2)
    m = n // (scale*scale)
    if k == 3:
        roots = _three_squares(m, n >= 2**32)
        if roots is None:
            return None
    else:
        for z in range(_math.isqrt(m), -1, -1):
            remainder = m - z*z
            # For large inputs Sage also skips nontrivial multiples
            # of four, for which all three remaining roots must be even.
            if n >= 2**32 and remainder > 4 and remainder % 4 == 0:
                continue
            triple = _squares(3, remainder)
            if triple is not None:
                roots = tuple(sorted(triple + (z,)))
                break
    return tuple(scale*x for x in roots)

def sum_of_k_squares(k, n):
    """Represent n by k nonnegative squares in increasing order, or raise ValueError.

    EXAMPLES::

        sage: sum_of_k_squares(5, 12), sum_of_k_squares(0, 0)
        ((0, 1, 1, 1, 3), ())
    """
    k, n = _c_long(k), ZZ(n)
    if k < 0:
        raise ValueError("k = %s must be nonnegative" % k)
    roots = _squares(k, n)
    if roots is None:
        raise ValueError("%s is not a sum of %s squares" % (n, k))
    return tuple(Integer(x) for x in roots)

def two_squares(n):
    """A pair (a, b) with a^2 + b^2 = n.

    EXAMPLES::

        sage: two_squares(65)
        (1, 8)
    """
    return sum_of_k_squares(2, n)

def three_squares(n):
    """Three nonnegative square roots representing n.

    EXAMPLES::

        sage: three_squares(42)
        (1, 4, 5)
    """
    return sum_of_k_squares(3, n)

def four_squares(n):
    """Four nonnegative square roots representing n.

    EXAMPLES::

        sage: four_squares(42)
        (1, 1, 2, 6)
    """
    return sum_of_k_squares(4, n)

def _lucas(n, P, Q, second):
    # Binary doubling of the adjacent terms U_k, U_(k+1).
    n = ZZ(n)
    from _sage_ff import IntegerMod
    # Both parameters are lifted to QQ before the recurrence, including
    # modular representatives and the simplest rationals for real inputs.
    P, Q = (a if isinstance(a, int) else QQ(a.lift() if isinstance(a, IntegerMod) else a)
            for a in (P, Q))
    u, v = 0, 1
    for bit in bin(abs(n))[2:]:
        a = u * (2*v - P*u)
        b = v*v - Q*u*u
        u, v = (a, b) if bit == '0' else (b, P*b - Q*a)
    result = 2*v - P*u if second else u
    if n < 0:
        if not Q:
            raise GAPError("division by zero")
        result = _QQ(result if second else -result) / Q**(-n)
    if isinstance(result, _Fraction) and result.denominator != 1:
        return _q(result)
    return Integer(result)

def lucas_number1(n, P, Q):
    """First Lucas sequence with initial terms 0, 1 and recurrence P*u - Q*v.

    EXAMPLES::

        sage: lucas_number1(10, 1, -1), lucas_number1(-2, 3, 2)
        (55, -3/4)
    """
    return _lucas(n, P, Q, False)

def lucas_number2(n, P, Q):
    """Second Lucas sequence with initial terms 2, P.

    EXAMPLES::

        sage: lucas_number2(5, 3, 2)
        33
    """
    return _lucas(n, P, Q, True)

def _rational_part(v):
    """A rational element of a number field as a rational number (an integer where it is one), anything
    else as given."""
    if type(v).__name__ == "NumberFieldElement" and v._is_rational():
        q = v._rational_()
        return Integer(q.numerator) if q.denominator == 1 else _QQ(q)
    return v

def _step_factorial(x, a, step):
    if type(a).__name__ == "Expression":
        try:
            k = a._integer_()
            a = k if k >= 0 else a  # (the value is in x's ring then, as in Sage)
        except TypeError:
            pass
    if isinstance(a, int) and a >= 0:
        if a == 0:
            return x**0
        if isinstance(x, (int, _Fraction)) and x == int(x) and 0 <= -step*x < a:
            return x*0
        return prod(x + step*i for i in range(a))

    # For other orders the quotient of gamma functions determines which
    # poles are zeros and which are undefined, even for integral QQ orders.
    num, den = (x+a, x) if step == 1 else (x+1, x-a+1)
    if _real_kind(x) or _real_kind(a):
        if (num <= 0 and num == int(num)) or (den <= 0 and den == int(den)):
            return RR("NaN")
        # Round each gamma value before division. Cancelling terms first
        # can change the final displayed digit.
        from _sage_lang import _rr_mp, _rr_from_mp
        R = _rr_mp()
        return _rr_from_mp(R(num).gamma() / R(den).gamma())
    if isinstance(num, (int, _Fraction)) and num <= 0 and num == int(num):
        raise ValueError("factorial quotient has a pole")
    if isinstance(den, (int, _Fraction)) and den <= 0 and den == int(den):
        return Integer(0)
    if isinstance(x, (int, _Fraction)) and x == int(x) and isinstance(a, (int, _Fraction)) and a == int(a):
        a = int(a)
        if a >= 0:
            return _QQ(prod(x + step*i for i in range(a)))
        return _QQ(1) / prod(x - step*i for i in range(1, 1-a))
    # (with a rational element of a number field the quotient was a float, falling_factorial(2, K(-1)) 0.333)
    num, den = _rational_part(num), _rational_part(den)
    if isinstance(num, int) and isinstance(den, int) and num > 0:
        return _QQ(gamma(num)) / _QQ(gamma(den)) if den > 0 else _QQ(0)
    return gamma(num) / gamma(den)

def falling_factorial(x, a):
    """Product of a consecutive terms starting at x and decreasing by one.

    EXAMPLES::

        sage: falling_factorial(-3, 4)
        360
    """
    return _step_factorial(x, a, -1)

def rising_factorial(x, a):
    """Product of a consecutive terms starting at x and increasing by one.

    EXAMPLES::

        sage: rising_factorial(3, 4)
        360
    """
    return _step_factorial(x, a, 1)

def multinomial(*ks):
    """Multinomial coefficient for a list of counts or separate arguments.

    EXAMPLES::

        sage: multinomial([2, 1, 3]), multinomial(2, 1, 3)
        (60, 60)
    """
    if len(ks) == 1:
        try:
            ks = iter(ks[0])
        except TypeError:
            pass
    elif not ks:
        raise IndexError("tuple index out of range")
    total, value = 0, Integer(1)
    for k in ks:
        if isinstance(k, int) and k < 0:
            return Integer(0)
        if _symbolic(k) and isinstance(total, int):
            total, k = k, total
        total += k
        if _symbolic(total) and isinstance(k, int):
            # The empty product must also support symbolic substitution.
            value *= prod(total-i for i in range(k)) / factorial(k) if k else SR(1)
        else:
            value *= binomial(total, k)
    return value

def _is_matrix(m):
    return hasattr(m, "nrows") and hasattr(m, "ncols") and hasattr(m, "base_ring")


class QuadraticForm:
    """A quadratic form with upper triangular coefficients in row order.

    EXAMPLES::

        sage: q = QuadraticForm(ZZ, 2, [3, -1, 2])
        sage: q([2, -1]), q.is_positive_definite()
        (16, True)
    """

    def __init__(self, R, n=None, entries=None, unsafe_initialization=False,
                 number_of_automorphisms=None, determinant=None):
        """QuadraticForm(R, n, entries), or from the symmetric matrix M of
        2Q (the Hessian): QuadraticForm(M) or QuadraticForm(R, M), as Sage.
        Over ZZ the diagonal of M must be even.

        EXAMPLES::

            sage: M = matrix(ZZ, 2, [2, 1, 1, 2]); Q = QuadraticForm(M); Q
            Quadratic form in 2 variables over Integer Ring with coefficients: 
            [ 1 1 ]
            [ * 1 ]
            sage: Q([1, 1]), QuadraticForm(ZZ, M)([1, 2]), Q == QuadraticForm(ZZ, 2, [1, 1, 1])
            (3, 7, True)
            sage: QuadraticForm(matrix(ZZ, 2, [1, 1, 1, 2]))
            Traceback (most recent call last):
            ...
            TypeError: the matrix is not a symmetric with even diagonal
        """
        M = None
        if n is None and entries is None and _is_matrix(R):
            M, R = R, R.base_ring()
        elif entries is None and _is_matrix(n):
            M = n
        if M is not None:
            k = M.nrows()
            rows = [[R(M[i, j]) for j in range(M.ncols())] for i in range(k)]
            if M.ncols() != k or any(rows[i][j] != rows[j][i] for i in range(k) for j in range(i)):
                raise TypeError("the matrix is not a symmetric with even diagonal")
            if R is ZZ and any(rows[i][i] % 2 for i in range(k)):
                raise TypeError("the matrix is not a symmetric with even diagonal")
            n = k
            entries = [rows[i][i] / R(2) if i == j else rows[i][j] for i in range(k) for j in range(i, k)]
            if R is ZZ:
                entries = [ZZ(e) for e in entries]
        n = ZZ(n)
        if n < 0:
            raise ValueError("the size must be a nonnegative integer")
        size = n*(n+1)//2
        if entries is None:
            entries = [0]*size
        if not isinstance(entries, (list, tuple)) or len(entries) != size:
            raise TypeError("the entries must be a list of size n(n+1)/2")
        self._ring, self._n = R, n
        pairs = ((i, j) for i in range(n) for j in range(i, n))
        self._coeffs = dict(zip(pairs, map(R, entries)))

    def __repr__(self):
        rows = ["[ " + " ".join(str(self._coeffs.get((i, j), "*")) for j in range(self._n)) + " ]"
                for i in range(self._n)]
        return "Quadratic form in %s variables over %s with coefficients: \n%s" % (
            self._n, self._ring, "\n".join(rows))

    def matrix(self):
        """The symmetric Hessian, with doubled diagonal entries.

        EXAMPLES::

            sage: QuadraticForm(ZZ, 2, [3, -1, 2]).matrix()
            [ 6 -1]
            [-1  4]
        """
        n = self._n
        entries = [self._coeffs[min(i, j), max(i, j)] * (2 if i == j else 1)
                   for i in range(n) for j in range(n)]
        return matrix(self._ring, n, n, entries)

    def Gram_matrix(self):
        """The Gram matrix, half the Hessian: over ZZ only when it is integral.

        EXAMPLES::

            sage: QuadraticForm(ZZ, 2, [1, 2, 3]).Gram_matrix()
            [1 1]
            [1 3]
            sage: QuadraticForm(ZZ, 2, [1, 1, 1]).Gram_matrix()
            Traceback (most recent call last):
            ...
            TypeError: this form does not have an integral Gram matrix
        """
        H = self.matrix()
        n = self._n
        if self._ring is ZZ:
            if any(H[i, j] % 2 for i in range(n) for j in range(n)):
                raise TypeError("this form does not have an integral Gram matrix")
            return matrix(ZZ, n, n, [ZZ(H[i, j]) // 2 for i in range(n) for j in range(n)])
        return matrix(self._ring, n, n, [H[i, j] / self._ring(2) for i in range(n) for j in range(n)])

    def is_positive_definite(self):
        """Test positivity by Sylvester's criterion on the leading principal minors.

        EXAMPLES::

            sage: QuadraticForm(ZZ, 2, [1, 2, 1]).is_positive_definite()
            False
        """
        if self._ring.characteristic():
            raise NotImplementedError("positivity requires an ordered base ring")
        H = self.matrix()
        return all(H[:i, :i].determinant() > 0 for i in range(1, self._n+1))

    def __eq__(self, other):
        return (isinstance(other, QuadraticForm) and self._ring == other._ring
                and self._coeffs == other._coeffs)

    def __hash__(self):
        return hash(tuple(self._coeffs.values()))

    def det(self):
        """Determinant of the symmetric matrix of the form."""
        return self.matrix().determinant()

    determinant = det

    def __call__(self, v):
        if hasattr(v, "ncols"):
            if v.nrows() != self._n:
                raise TypeError("the matrix must have one row per variable")
            # Polarization avoids dividing the transformed Hessian by two
            # and also works in characteristic two.
            cols = [[self._ring(v[i, j]) for i in range(self._n)] for j in range(v.ncols())]
            diag = [self(col) for col in cols]
            entries = []
            for i, a in enumerate(cols):
                entries.append(diag[i])
                for j in range(i+1, len(cols)):
                    entries.append(self([u+w for u, w in zip(a, cols[j])]) - diag[i] - diag[j])
            return QuadraticForm(self._ring, len(cols), entries)
        if len(v) != self._n:
            raise TypeError("your vector needs to have length %s" % self._n)
        if hasattr(self._ring, "has_coerce_map_from"):
            for a in v:
                if not self._ring.has_coerce_map_from(parent(a)):
                    raise TypeError("no canonical coercion from %s to %s" % (parent(a), self._ring))
        v = [self._ring(a) for a in v]
        return sum(c*v[i]*v[j] for (i, j), c in self._coeffs.items())


def _sigma_reciprocal(m, k):
    """The sum of d^(-k) over the divisors d of m, m and k > 0: sigma_k(m)/m^k.
    The fraction is reduced by m's primes alone (a gcd of two numbers of a
    million digits is slow), and its size is admitted first."""
    import _capacity
    bits = 2 * k * m.bit_length()
    # (a small share: 16 MB of 4 GB is some seconds of arithmetic)
    limit = _capacity.heap_figure() // 256
    if bits // 8 > limit:
        import _memguard
        raise _memguard.memory_guard("sigma(%d, -%d)" % (m, k), bits // 8, limit, "one number")
    num, dens = 1, []
    for p, e in factor(m):
        q = int(p) ** k
        t = q ** e
        num *= t + (t - 1) // (q - 1) if q > 1 else e + 1
        dens.append((int(p), k * e))
    den = 1
    for p, e in dens:
        v = 0
        while v < e and num % p == 0:
            num //= p
            v += 1
        den *= p ** (e - v)
    return Rational._from_coprime_ints(num, den)


def _factor_limit(n, limit):
    """factor(n, limit=L): the primes up to L with their powers, and the cofactor left whole
    (factor(98, limit=2) is 2 * 49)."""
    if limit <= 0:
        raise ValueError("bound must be positive")
    rest, out = abs(n), []
    limit = max(limit, 5)  # (2, 3 and 5 are always tried, as Sage: factor(35, limit=2) is 5 * 7)
    small = min(limit, 1 << 20)
    for p in prime_range(min(small, _math.isqrt(rest)) + 1):
        if p * p > rest:
            break
        e = 0
        while rest % p == 0:
            rest //= p
            e += 1
        if e:
            out.append((p, e))
    if limit > small and rest > small * small and not is_prime(rest):
        # (a limit past 2^20: the primes up to it, from the full factorization of what is left)
        F, rest = factor(rest), 1
        for p, e in F:
            if p <= limit:
                out.append((p, e))
            else:
                rest *= p ** e
    # (the cofactor, or the last prime)
    return Factorization(out + ([(rest, 1)] if rest > 1 else []), -1 if n < 0 else 1)


def _inexact_field(args):
    """The real or complex field where numbers meet, as Sage's coercion finds it: the coarsest of their
    fields, the first of several (RealField(3) with RDF, RR(6) with RDF(9)), and complex when one of them
    is.  Integers, rationals and algebraic numbers go into it; nothing else does (Sage's gcd and lcm with a
    symbolic constant are in SR)."""
    from _sage_rdf import RDF, CDF
    fields, cx = [], False
    for a in args:
        kind = _real_kind(a)
        if kind is not None:
            fields.append((RDF if kind in ("float", "rdf") else parent(a), 1))
        elif _complex_kind(a):
            cx = True
            fields.append((CDF if type(a) is complex or type(a).__name__ == "ComplexDoubleElement" else parent(a), 0))
        elif type(a).__name__ == "AlgebraicNumber":
            cx = True
        elif not isinstance(a, (int, _Fraction)) and type(a).__name__ != "AlgebraicReal":
            other = next((b for b in args if _inexact(b)), args[0])
            raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (parent(other), parent(a)))
    if not fields:  # (elements of AA beside rational numbers: gcd(AA(6), 4) is 2)
        import _sage_qqbar
        return _sage_qqbar.AA
    # (a complex field before a real one of its precision: RR(6) with CDF(3) is in CDF)
    K, real = min(fields, key=lambda t: (int(t[0].precision()), t[1]))
    if cx and real:
        K = CDF if K is RDF else ComplexField(int(K.precision()))
    return K


def _integral_reals(a, b):
    """The integers a and b are, in the real field where they meet, or None."""
    if _complex_kind(a) or not (a - a == 0 and b - b == 0 and a == a.floor() and b == b.floor()):
        return None
    return int(a.floor()), int(b.floor())


def _gcd_inexact(a, b):
    """gcd in a real or complex field, as Sage's: of real integers the integers' (gcd(AA(-2), 4) is 2), else 1."""
    K = _inexact_field((a, b))
    a, b = K(a), K(b)
    z = _integral_reals(a, b)
    return K(_math.gcd(*z) if z is not None else int(a != 0 or b != 0))


def _lcm_inexact(a, b):
    K = _inexact_field((a, b))
    a, b = K(a), K(b)
    if a - a != 0 or b - b != 0:
        raise ValueError("lcm of an infinite or undefined number")
    z = _integral_reals(a, b)
    if z is not None:
        return K(_math.lcm(*z))
    if type(a).__name__ == "AlgebraicReal":
        raise ValueError("lcm of an algebraic number that is no integer")  # (Sage's too)
    return K(0) if a == 0 or b == 0 else K(1)


# ------------------------------------------------------------------ residues
# gcd, lcm, xgcd, valuation and the functions of an integer's factorization
# at an element of GF(q) or Z/nZ.  Such an element belongs to its own ring: a
# nonzero one of a field is a unit, and one of Z/nZ generates the ideal of
# gcd(lift, n).  It is never the integer that represents it (gcd(10,
# Mod(10, 49)) was 10, lcm(GF(7)(3), 11) was 33).

def _residue_meet(a, b):
    """(R, a, b) with a and b in the ring R where their parents meet, R None
    when Sage has no common parent."""
    from _sage_ffmat import _mod_ring, _scalar_parent, _vector_pushout
    A, B = _scalar_parent(a), _scalar_parent(b)
    sr = _sa.SR
    if A is sr or B is sr:
        raise TypeError("positive characteristic not allowed in symbolic computations")
    polys = [isinstance(x, _Polynomial) or type(x).__name__ == "Polynomial_ff" for x in (a, b)]
    if A is None or B is None:
        return None, a, b
    try:
        R = _vector_pushout(A.base_ring() if polys[0] else A, B.base_ring() if polys[1] else B)
    except NotImplementedError:
        R = None
    if R is None and not any(polys):
        # (GF(4) and GF(8) meet in GF(64), GF(5) and the Laurent series over it in their field)
        try:
            R = _sa.parent(a + b)
        except (TypeError, ArithmeticError, NotImplementedError):
            return None, a, b
        if type(R).__name__ == "SeriesRing_" and R.is_field():
            return R, R(a), R(b)
    if R is None or not _mod_ring(R):
        return None, a, b
    if polys[0] and polys[1] and A.variable_name() != B.variable_name():
        return None, a, b
    if any(polys):
        R = _sa.PolynomialRing(R, (A if polys[0] else B).variable_name())
    return R, R(a), R(b)


def _no_common_parent(a, b):
    from _sage_ffmat import _scalar_parent
    A, B = [_scalar_parent(x) or type(x) for x in (a, b)]
    return TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (A, B))


def residue_universe(args):
    """The elements of a list with residues among them in their common ring,
    as in Sage's sequences.

    EXAMPLES::

        sage: lcm([Mod(5, 6), 1/2])
        Traceback (most recent call last):
        ...
        TypeError: no common canonical parent for objects with parents: 'Ring of integers modulo 6' and 'Rational Field'
    """
    r = next(x for x in args if type(x).__name__ in _RESIDUES)
    for a in args:
        R, _, a1 = _residue_meet(r, a)
        if R is None:
            raise _no_common_parent(r, a)
        r = a1
    R = _sa.parent(r)
    return tuple(R(a) for a in args)


def residue_gcd(a, b):
    """gcd(a, b) when a or b is an element of GF(q) or Z/nZ: in the ring
    where the two meet, the generator dividing n of the ideal (a, b) (1 in a
    field, 0 for two zeros).

    EXAMPLES::

        sage: gcd(10, Mod(10, 49)), gcd(GF(7)(3), 12), gcd(GF(7)(0), 0)
        (1, 1, 0)
        sage: gcd(Mod(8, 12), Mod(2, 12)), gcd(Mod(8, 12), 0), gcd(Mod(8, 12), 0).parent()
        (2, 4, Ring of integers modulo 12)
        sage: gcd(GF(7)(3), 1/2)
        Traceback (most recent call last):
        ...
        TypeError: no common canonical parent for objects with parents: 'Finite Field of size 7' and 'Rational Field'
    """
    R, x, y = _residue_meet(a, b)
    if R is None:
        raise _no_common_parent(a, b)
    if type(R).__name__ == "SeriesRing_":
        return R(1 if x or y else 0)
    if hasattr(x, "gcd"):
        try:
            return x.gcd(y)
        except ZeroDivisionError:
            # (Sage has 1 for x + 1 and 2 modulo 6, but 3*x + 1, no unit, divides both: (3*x + 1)*2 = 2 and
            # (3*x + 1)*(4*x + 1) = x + 1)
            raise NotImplementedError("the gcd of polynomials over %r is available only where the leading coefficients are units" % (R.base_ring(),)) from None
    if R.is_field():
        return R(1 if x or y else 0)
    return R(_math.gcd(x.lift(), y.lift(), R._n))


def residue_lcm(a, b):
    """lcm(a, b) when a or b is an element of GF(q) or Z/nZ: 1, or 0 when
    either is 0, in a field; in Z/nZ that of the representatives, an integer,
    as in Sage.

    EXAMPLES::

        sage: lcm(GF(7)(3), 11), lcm(GF(7)(3), 11).parent(), lcm(GF(7)(3), 7)
        (1, Finite Field of size 7, 0)
        sage: lcm(Mod(8, 12), Mod(9, 12)), lcm(Mod(8, 12), Mod(9, 12)).parent()
        (72, Integer Ring)
        sage: lcm(1/2, GF(7)(3))
        Traceback (most recent call last):
        ...
        TypeError: unable to find lcm of 1/2 and 3
    """
    ZZ = _sa.ZZ
    try:
        # (Z/nZ's own elements have no lcm in Sage, which then takes the
        # integers that represent the two; a polynomial over the field Z/pZ
        # keeps its own)
        alone = _in_z_mod_n(a) and not (_sa._poly_like(b) and a.parent().is_field())
        R, x, y = (None, a, b) if alone else _residue_meet(a, b)
    except TypeError:
        R = None
    if R is not None:
        if hasattr(x, "lcm") and type(R).__name__ != "SeriesRing_":
            return x.lcm(y)
        if R.is_field() and not _in_z_mod_n(x):
            return R(1 if x and y else 0)
        a, b = x, y
    try:
        if any(x is None or type(x) is _Fraction or type(x).__name__ in ("FractionFieldElement", "MFraction") for x in (a, b)):
            raise TypeError
        x, y = ZZ(a), ZZ(b)
    except TypeError:
        raise TypeError("unable to find lcm of %s and %s" % (a, repr(b) if isinstance(b, str) else b)) from None
    return Integer(_math.lcm(x, y))


def residue_lcm_list(args):
    """lcm of a list with residues among its elements: in their common ring;
    when that is Z/nZ, whose elements have no lcm in Sage, the integers' that
    represent the elements, all at once.  (Two at a time, the lcm so far,
    an integer, was reduced modulo n again: 14 for 3, 4, 7 modulo 10.)

    EXAMPLES::

        sage: lcm([12, GF(7)(3), 11])
        1
        sage: lcm([Mod(3, 10), Mod(4, 10), Mod(7, 10)]), lcm([13, Mod(4, 12), Mod(6, 12)])  # sagebrush only
        (84, 156)
    """
    u = residue_universe(args)
    if _in_z_mod_n(u[0]):
        return Integer(_math.lcm(*(_sa.ZZ(a) for a in args)))
    r = u[0]
    for a in u[1:]:
        r = lcm(r, a)
    return r


def residue_xgcd(a, b):
    """xgcd(a, b) when a or b is an element of GF(q): (1, 1/a, 0), (1, 0,
    1/b) for a = 0, or zeros, in the field where the two meet.

    EXAMPLES::

        sage: xgcd(GF(7)(3), 12), xgcd(7, GF(7)(3)), xgcd(GF(7)(0), 0)
        ((1, 5, 0), (1, 0, 5), (0, 0, 0))
    """
    if _in_z_mod_n(a) and not a.parent().is_field():
        raise AttributeError("%r object has no attribute 'xgcd'" % type(a).__name__)
    R, x, y = _residue_meet(a, b)
    if R is None:
        raise _no_common_parent(a, b)
    if hasattr(x, "xgcd") and type(R).__name__ != "SeriesRing_":
        return x.xgcd(y)
    if not R.is_field():
        raise AttributeError("%r object has no attribute 'xgcd'" % type(x).__name__)
    if x:
        return R(1), 1 / x, R(0)
    return (R(1), R(0), 1 / y) if y else (R(0), R(0), R(0))


def residue_valuation(n, p):
    """valuation(n, p) for n in GF(q) or Z/nZ: the largest k with n in the
    ideal of p^k (+Infinity when n is in all of them).  That is Sage's answer
    but where p^k is 0 in Z/nZ and p isn't: 6 is in (6) and not in (6)^2 = (0)
    modulo 12, where Sage has +Infinity.  A unit p has no valuation.

    EXAMPLES::

        sage: valuation(Mod(2, 12), 2), valuation(Mod(8, 12), 4), valuation(Mod(5, 6), 2)
        (1, +Infinity, 0)
        sage: valuation(GF(7)(3), 3)
        Traceback (most recent call last):
        ...
        ValueError: Valuation with respect to a unit is not defined.
    """
    if _sa._other_ring(p) or isinstance(p, _Polynomial):
        raise TypeError("unable to convert %s to an integer" % (p,))
    if _real_kind(p):
        # (Sage's answers are those for both in ZZ)
        return valuation(_sa.ZZ(n), p)
    R = n.parent()
    if type(n).__name__ == "FiniteFieldElement":
        # (the integer that an element of the prime field stands for; a generator is Sage's TypeError)
        n, p = _prime_field_integer(n), _prime_field_integer(p)
        return valuation(n, p) if n else _sa.oo
    if type(p).__name__ in _RESIDUES and p.parent() != R:
        # (an element of another ring is known modulo the common one: the ideal it generates there, that of
        # its gcd with both moduli, whichever representative is taken: 4 mod 6 is 2 at 2 mod 12)
        p = _math.gcd(_prime_field_integer(p), int(p.parent().characteristic()), R._n)
    if type(p).__name__ not in _RESIDUES:
        p = _sa.ZZ(p)
    p = R(p)
    if p.is_unit():
        raise ValueError("Valuation with respect to a unit is not defined.")
    if not n:
        return _sa.oo
    if not p:
        return 0
    # (only Z/nZ is left: n is in the ideal of q when gcd(q, N) divides it)
    N, n, p = R._n, n.lift(), p.lift()
    k, g = 0, _math.gcd(p, N)
    while n % g == 0:
        k, last, g = k + 1, g, _math.gcd(g * p, N)
        if g == last:
            return _sa.oo
    return k


_RESIDUES = ("IntegerMod", "IntegerMod_int", "IntegerMod_int64", "IntegerMod_gmp", "FiniteFieldElement")


def _prime_field_integer(x):
    """The integer that represents x, an element of the prime field of its field or of Z/nZ, or an integer."""
    if type(x).__name__ != "FiniteFieldElement":
        return x.lift() if type(x).__name__ in _RESIDUES else _sa.ZZ(x)
    import _sage_ff
    v = _sage_ff._ffsub().prime_value(x)
    if v is None:
        raise TypeError("unable to coerce %s to an integer" % (x,))
    return _sa.ZZ(v)


def _in_z_mod_n(x):
    # (GF(7)'s elements are a field's; Mod(3, 7) is one of Z/7Z, whose lcm in Sage is that of the integers)
    return type(x).__name__ in _RESIDUES[:4] and not x.parent()._is_gf


def residue_factor(n):
    """factor(n) for n in GF(q) or Z/nZ: a unit of a field, no prime.

    EXAMPLES::

        sage: factor(GF(7)(3)), list(factor(GF(7)(3))), prime_divisors(GF(7)(3)), moebius(GF(7)(3))
        (3, [], [], 1)
        sage: prime_divisors(Mod(10, 49))
        Traceback (most recent call last):
        ...
        TypeError: unable to factor 10
    """
    if type(n).__name__ != "FiniteFieldElement" and not n.parent()._is_gf:
        # (an element of Zmod(7) isn't factored, one of GF(7) is a unit)
        raise TypeError("unable to factor %s" % n)
    if not n:
        raise ArithmeticError("factorization of 0 is not defined")
    return _sa.Factorization([], n)
