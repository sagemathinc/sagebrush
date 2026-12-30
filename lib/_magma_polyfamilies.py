"""The families of polynomials in Magma mode (Chebyshev, Hermite, Legendre, Laguerre, Gegenbauer, Bernoulli, Dickson,
cyclotomic, Swinnerton-Dyer).  Loaded on first use.

Rewritten from public sources: Magma 2.18's printed answers (the rings, the indices, the words of the errors), and the
NIST Digital Library of Mathematical Functions, section 18.5(iii) for the explicit sums (18.5.10 to 18.5.13) and
section 24.2(i) for the Bernoulli polynomials (24.2.5).  The other formulas are derived beside the code.

The sums are made term by term, each coefficient from the one before by a quotient that divides exactly."""

import _magma as _m
from _magma import (MReal, MagmaError, _Fraction, _MFFPoly, _MResElt, _NFElt, _bad_types, _ffpoly_ring, _ffwrap, _is_ff, _located,
                    _math, _poly_admit, _sa, _sp, _zq_ring)


def _error(name, words):
    return MagmaError(words, "'%s'" % name, True, _located(name))


def _index(name, args, count, least=0):
    """The first argument, an integer from `least` up and below 2^30."""
    n = args[0] if args else None
    if len(args) not in count or type(n) is not int:
        raise _bad_types(name, args, _located(name))
    if not least <= n < 1 << 30:
        raise _error(name, "Argument 1 (%d) is not small and %s" % (n, "positive" if least else "non-negative"))
    return n


def _admit(name, n, terms, bits):
    _poly_admit(terms * (32 + bits // 8) + 16 * n, "%s of degree %d" % (name, n))


def _over_z(cs):
    return _zq_ring(_sp.ZZ)(cs)


def _over_q(cs):
    return _zq_ring(_sp.QQ)(cs)


def _descending(n, first, step):
    """The coefficient list of c_0 x^n + c_1 x^(n-2) + ..: c_0 = first, and c_(l+1) = -c_l (n-2l)(n-2l-1) / step(l)."""
    out, c = [0] * (n + 1), first
    for l in range(n // 2 + 1):
        k = n - 2 * l
        out[k] = c
        if k > 1:
            c = -(c * (k * (k - 1)) // step(l))
    return out


def chebyshev_t(name, args):
    """T_n = n/2 sum (-1)^l (n-l-1)!/(l! (n-2l)!) (2x)^(n-2l)."""
    n = _index(name, args, (1,))
    _admit(name, n, n // 2 + 1, 2 * n)
    return _over_z(_descending(n, 1 << (n - 1), lambda l: 4 * (l + 1) * (n - l - 1)) if n else [1])


def chebyshev_u(name, args):
    """Magma's U_n has degree n - 1: sum (-1)^l (m-l)!/(l! (m-2l)!) (2x)^(m-2l) with m = n - 1."""
    m = _index(name, args, (1,)) - 1
    if m < 0:
        return _over_z([])
    _admit(name, m, m // 2 + 1, 2 * m)
    return _over_z(_descending(m, 1 << m, lambda l: 4 * (l + 1) * (m - l)))


def hermite(name, args):
    """H_n = n! sum (-1)^l (2x)^(n-2l)/(l! (n-2l)!)."""
    n = _index(name, args, (1,))
    _admit(name, n, n // 2 + 1, n * n.bit_length() // 2 + 2 * n)
    return _over_z(_descending(n, 1 << n, lambda l: 4 * (l + 1)))


def legendre(name, args):
    """The Gegenbauer sum with parameter 1/2, times 2^n: its coefficients (-1)^l C(n, l) C(2n-2l, n) are integers."""
    n = _index(name, args, (1,))
    _admit(name, n, n // 2 + 1, 6 * n)
    cs = _descending(n, _math.comb(2 * n, n), lambda l: 2 * (l + 1) * (2 * n - 2 * l - 1))
    return _over_q([_over_power(c, n) for c in cs])


def _over_power(c, k):
    """c / 2^k, reduced by shifting."""
    if not c:
        return 0
    s = min(k, (c & -c).bit_length() - 1)
    return _Fraction(c >> s, 1 << (k - s))


def _parameter(name, args, i=1):
    """The parameter a, an integer or a rational, as numerator and denominator."""
    a = args[i]
    if isinstance(a, MReal):
        raise MagmaError("%s with a real parameter is not supported yet" % name, "'%s'" % name, True)
    if _is_ff(a) or isinstance(a, (_MResElt, _NFElt, _MFFPoly)) or _m._zq_poly(a):
        raise MagmaError("%s with a parameter from this ring is not supported yet" % name, "'%s'" % name, True)
    if isinstance(a, bool) or not isinstance(a, (int, _Fraction)):
        raise _bad_types(name, args, _located(name))
    return int(a.numerator), int(a.denominator)


def laguerre(name, args):
    """L_n^(a) = sum (a+l+1)_(n-l)/((n-l)! l!) (-x)^l.  With a = p/q the coefficient of x^l is
    (-1)^l u_l / (n! q^(n-l)), u_l = C(n, l) prod_(j=l+1..n) (p + j q), an integer; and
    u_l = u_(l+1) (p + (l+1) q)(l+1)/(n-l)."""
    n = _index(name, args, (1, 2))
    p, q = _parameter(name, args) if len(args) == 2 else (0, 1)
    size = max(abs(p), q).bit_length() + n.bit_length()
    _admit(name, n, n + 1, 2 * n * size + n)
    u, below, out = 1, _math.factorial(n), []
    for l in range(n, -1, -1):
        out.append(_Fraction(-u if l & 1 else u, below))
        if l:
            u = u * ((p + l * q) * l) // (n - l + 1)
            below *= q
    return _over_q(out[::-1])


def gegenbauer(name, args):
    """C_n^(a) = sum (-1)^l (a)_(n-l)/(l! (n-2l)!) (2x)^(n-2l).  With a = p/q, and k = n - l, the coefficient is
    (-1)^l 2^(n-2l) C(k, l) prod_(j<k) (p + j q) / (q^k k!)."""
    n = _index(name, args, (2,))
    p, q = _parameter(name, args)
    size = max(abs(p), q).bit_length() + n.bit_length()
    _admit(name, n, n // 2 + 1, 2 * n * size + 2 * n)
    low = n - n // 2
    rise, below = 1, 1
    for j in range(low):
        rise, below = rise * (p + j * q), below * (q * (j + 1))
    out = [0] * (n + 1)
    choose = _math.comb(low, n - low)
    for k in range(low, n + 1):
        l = n - k
        if rise:
            c = (rise * choose) << (n - 2 * l)
            out[n - 2 * l] = _Fraction(-c if l & 1 else c, below)
        # C(k+1, l-1) = C(k, l) l (k+1) / ((k+1-l+1) (k-l+1))
        if l:
            choose = choose * (l * (k + 1)) // ((k + 2 - l) * (k + 1 - l))
        rise, below = rise * (p + k * q), below * (q * (k + 1))
    return _over_q(out)


def bernoulli(name, args):
    """B_n(x) = sum C(n, k) B_k x^(n-k).

    The numbers: x/(e^x - 1) + x/2 = (x/2) coth(x/2), so x cot x = sum (-1)^k B_(2k) (2x)^(2k)/(2k)!, and
    tan x = cot x - 2 cot 2x gives, with T_k the (2k-1)-th derivative of tan at 0,
    B_(2k) = (-1)^(k-1) 2k T_k / (4^k (4^k - 1)).  The T_k: with t = tan x, (t^j)' = j t^(j-1) + j t^(j+1); row by row
    the derivatives of tan are polynomials in t, and a term t^j counts at 0 only after j more derivatives."""
    n = args[0] if len(args) == 1 else None
    if type(n) is not int:
        raise _bad_types(name, args, _located(name))
    if n < 0:
        raise _error(name, "Argument 1 (%d) should be non-negative" % n)
    _admit(name, n, n // 2 + 2, 4 * n * max(1, n.bit_length()))
    m = n // 2
    tangent = []
    if m:
        # w[j]: the coefficient of t^j in the derivative of the present order; those with j greater than the
        # number of derivatives still to come are left out
        w, last = {1: 1}, 2 * m - 1
        for order in range(last):
            new = {}
            for j, c in w.items():
                c = c * j
                if j - 1 <= last - order - 1:
                    new[j - 1] = new.get(j - 1, 0) + c
                if j + 1 <= last - order - 1:
                    new[j + 1] = new.get(j + 1, 0) + c
            w = new
            if order % 2 == 0:
                tangent.append(w.pop(0, 0))
                # (the constant's derivative is 0)
    out = [0] * (n + 1)
    out[n] = 1
    if n:
        out[n - 1] = _Fraction(-n, 2)
    choose = 1
    for k in range(1, m + 1):
        choose = choose * ((n - 2 * k + 2) * (n - 2 * k + 1)) // ((2 * k - 1) * (2 * k))
        c = choose * 2 * k * tangent[k - 1]
        out[n - 2 * k] = _Fraction(c if k & 1 else -c, ((1 << 2 * k) - 1) << 2 * k)
    return _over_q(out)


def dickson(name, args, second):
    """D_n(x, a) and E_n(x, a), by D_n(u + a/u) = u^n + (a/u)^n and E_n(u + a/u) = (u^(n+1) - (a/u)^(n+1))/(u - a/u):
    both satisfy f_n = x f_(n-1) - a f_(n-2), from 2, x and from 1, x.  By induction the coefficient of x^(n-2l) is
    (-a)^l times C(n-l, l) for E_n, and n/(n-l) C(n-l, l) for D_n: the numbers k_l below, with
    k_(l+1) = k_l (n-2l)(n-2l-1)/((l+1)(n-l)) and k_l (n-2l)(n-2l-1)/((l+1)(n-l-1))."""
    if len(args) != 2:
        raise _bad_types(name, args, _located(name))
    n = _index(name, args, (2,))
    a = args[1]
    ff = _is_ff(a)
    if not ff:
        if isinstance(a, (MReal, _MResElt, _NFElt)) or _m._zq_poly(a) or isinstance(a, _MFFPoly):
            raise MagmaError("%s with a parameter from this ring is not supported yet" % name, "'%s'" % name, True)
        if isinstance(a, bool) or not isinstance(a, (int, _Fraction)):
            raise _bad_types(name, args, _located(name))
    if ff:
        F = _ffwrap(a.parent())
        size, one = 64, F.K(1)
    else:
        size, one = abs(int(a.numerator)).bit_length() + int(a.denominator).bit_length(), 1
    _admit(name, n, n // 2 + 1, 2 * n + n * size // 2)
    out = [one * 0] * (n + 1)
    k, power = 1, one
    for l in range(n // 2 + 1):
        j = n - 2 * l
        out[j] = (F.K(k) if ff else k) * power
        if j > 1:
            k = k * (j * (j - 1)) // ((l + 1) * (n - l if second else n - l - 1))
            power = power * -a
    if not n and not second:
        out[0] = one * 2
    if ff:
        while out and not out[-1]:
            out.pop()
        P = _ffpoly_ring(F)
        return _MFFPoly(P, P.P(out))
    return _over_z(out) if type(a) is int else _over_q(out)


def cyclotomic(name, args):
    """Phi_n = Phi_r(x^(n/r)) for r the product of the primes dividing n, and for an odd r > 1 Phi_(2r)(x) = Phi_r(-x).
    By Moebius inversion of x^r - 1 = prod_(d | r) Phi_d, Phi_r is the product of (1 - x^d)^mu(r/d) over d | r (for
    r > 1 the signs cancel): made as a power series up to half the degree, for the other half mirrors it."""
    n = _index(name, args, (1,), 1)
    primes = [int(p) for p, _ in _sa.factor(n)] if n > 1 else []
    rad, phi = 1, 1
    for p in primes:
        rad, phi = rad * p, phi * (p - 1)
    if n == 1:
        return _over_z([-1, 1])
    _admit(name, phi * (n // rad), phi * (n // rad) + 1, 32)
    odd = [p for p in primes if p != 2]
    if not odd:
        cs = [1, 1]
    else:
        half = phi // 2
        cs = [1] + [0] * half
        divisors = [(1, len(odd) % 2)]  # (d, and whether the number of primes of r/d is odd)
        for p in odd:
            divisors += [(d * p, 1 - s) for d, s in divisors]
        # (the factors in the numerator first: the partial products then stay polynomials' beginnings)
        for d, s in sorted(divisors, key=lambda t: t[1]):
            if d > half:
                continue
            if s:
                for i in range(d, half + 1):
                    cs[i] += cs[i - d]
            else:
                for i in range(half, d - 1, -1):
                    cs[i] -= cs[i - d]
        cs = cs + cs[-2::-1]
        if primes[0] == 2:
            cs = [-c if i & 1 else c for i, c in enumerate(cs)]
    step = n // rad
    if step > 1:
        out = [0] * ((len(cs) - 1) * step + 1)
        for i, c in enumerate(cs):
            out[i * step] = c
        cs = out
    return _over_z(cs)


def swinnerton_dyer(name, args):
    """The product of x + s_1 sqrt 2 + s_2 sqrt 3 + .. + s_n sqrt p_n over all signs.  With f that of the first k primes and
    p the next one, the next is f(x + sqrt p) f(x - sqrt p) = A^2 - p B^2, where f(x + y) = A + B y modulo y^2 = p: by
    Horner's rule, (A + B y)(x + y) + c = (x A + p B + c) + (A + x B) y."""
    n = args[0] if len(args) == 1 else None
    if type(n) is not int:
        raise _bad_types(name, args, _located(name))
    if n < 1:
        raise _error(name, "Argument 1 (%d) should be >= 1" % n)
    # (each coefficient is at most (1 + sqrt 2 + .. + sqrt p_n)^(2^n); p_n < 2 n log2(n) + 3)
    m = min(n, 64)
    bits = (m * (2 * m * m.bit_length() + 3)).bit_length() + 1
    _poly_admit((1 << m) * (32 + (bits << m) // 8), "SwinnertonDyerPolynomial of degree 2^%d" % n)
    f, p = [-2, 0, 1], 2
    for _ in range(n - 1):
        p = int(_sa.next_prime(p))
        A, B = [], []
        for c in reversed(f):
            xA, xB = [c] + A, [0] + B
            for i, b in enumerate(B):
                xA[i] += p * b
            for i, a in enumerate(A):
                xB[i] += a
            A, B = xA, xB
        Z = _sp.PolynomialRing_(_sp.ZZ, "x")
        A, B = Z(A), Z(B)
        f = [int(c) for c in (A * A - B * B * p).list()]
    return _over_z(f)
