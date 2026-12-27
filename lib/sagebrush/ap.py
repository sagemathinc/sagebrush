"""Traces of Frobenius a_p of elliptic curves y^2 + a1 xy + a3 y = x^3 +
a2 x^2 + a4 x + a6, given as a = [a1, a2, a3, a4, a6] (sagebrush.ap)."""

from ._engine import call


def _a(a):
    return [int(x) for x in a]


def ap(a, p):
    """a_p at the prime p, or None if p divides the discriminant."""
    return call("ap", a=_a(a), p=int(p))


def aplist(a, n, threads=0):
    """[(p, a_p)] for the primes p <= n (a_p None at bad primes)."""
    return [tuple(t) for t in call("aplist", a=_a(a), n=int(n))]


def low_rank(an, n):
    """The analytic rank of the curve with L-series coefficients
    an = [0, a_1, ..., a_M] and conductor n, if it is 0 or 1 and certified
    on balls: {w, rank, value, lo, hi} with lo <= L^(rank)(E,1) <= hi exact
    Fractions (value a double near it, for display), else None."""
    from fractions import Fraction
    r = call("ec_low_rank", an=[int(x) for x in an], n=int(n))
    if r is not None:
        dy = lambda m, e: Fraction(int(m) * 2 ** int(e)) if int(e) >= 0 else Fraction(int(m), 2 ** -int(e))
        r["lo"], r["hi"] = dy(*r["lo"]), dy(*r["hi"])
    return r


def height(a, x, n, local, d, roots, prec=128):
    """The canonical height on balls (engine/ap/src/height.rs): [(m, e), (m, e)]
    exact dyadic endpoints m 2^e enclosing hhat.  x = (num, den) is x(Q) for
    Q = nP on the identity component, n = 1 or 2."""
    if n not in (1, 2) or isinstance(n, bool) or int(n) != n:
        raise ValueError("n must be 1 or 2, not %r" % (n,))
    r = call("ec_height", a=[str(int(c)) for c in a], x=[str(x[0]), str(x[1])], n=int(n),
             local=[[str(p), str(u), str(w)] for p, u, w in local], d=str(int(d)),
             roots=[[str(m), str(k)] for m, k in roots], prec=int(prec))
    return (int(r["lo"][0]), int(r["lo"][1])), (int(r["hi"][0]), int(r["hi"][1]))


def aplist_many(curves, n, threads=0):
    return [[tuple(t) for t in l] for l in call("aplist_many", curves=[_a(a) for a in curves], n=int(n))]


def moments(a, n, kmax=4, threads=0):
    """(number of good primes p <= n, [mean (a_p^2/p)^k for k = 1..kmax]):
    Sato-Tate."""
    count, m = call("moments", a=_a(a), n=int(n), kmax=int(kmax))
    return (count, m)


def lfun(an, n, s, k=0, prec=53, eps=None, check=True):
    """L^(j)(E, s) for j = 0..k on balls (engine/ap/src/lfun.rs, Dokchitser's
    method), for the curve with coefficients an = [0, a_1, ..., a_M] and
    conductor n; s an int, float, complex or dyadic Fraction, or a pair
    (re, im) of real ones, always taken exactly (sent to the engine as integer
    mantissas and exponents; a Fraction whose denominator is not a power of 2
    is a ValueError).  Returns {eps, derivs: [(re_lo, re_hi, im_lo, im_hi, value)],
    check} with exact Fraction endpoints, value a complex double near the
    enclosure (for display), and check an upper bound for Dokchitser's
    two-point difference; {"need": M} if more a_n are needed.  eps is the
    root number: given, or decided by the check.  The check runs once per
    data in the engine (check=True: again when a_n change, or when more of
    them or more precision are needed); check=False (with eps) skips it, the
    caller vouching for the data; check="always" repeats it.  Raises ArithmeticError
    when the check fails (wrong conductor or coefficients) and when a_1 is not
    1; wrong coefficients that satisfy the functional equation with a_1 = 1,
    or that change nothing at this precision, are not noticed."""
    from ._engine import call
    from fractions import Fraction
    if isinstance(s, complex):
        s = (s.real, s.imag)
    elif isinstance(s, (int, float, Fraction)):
        s = (s, 0)
    elif not isinstance(s, tuple):
        # (never through complex(), which would round it)
        raise TypeError("s must be an int, float, complex or dyadic Fraction, or a pair of real ones, not %s"
                        % type(s).__name__)
    if len(s) != 2:
        raise ValueError("s must be a pair (re, im), not %d numbers" % len(s))
    an = [int(x) for x in an]
    if len(an) > 1 and an[1] != 1:
        # (a multiple of the coefficients satisfies the functional equation too)
        raise ArithmeticError("L-function evaluation: CheckFailed (a_1 is %d, not 1)" % an[1])

    def exact(x):
        # (x exactly, as [m, e] with x = m 2^e: a JSON number's decoding may
        # round it)
        q = Fraction(x)
        if q.denominator & (q.denominator - 1):
            raise ValueError("s must be dyadic (a denominator that is a power of 2), not %s" % q)
        return [str(q.numerator), 1 - q.denominator.bit_length()]

    r = call("ec_lfun", an=an, n=int(n), re=exact(s[0]), im=exact(s[1]), k=int(k),
             prec=int(prec), eps=None if eps is None else int(eps), check=check if check == "always" else bool(check))
    if "need" in r:
        return r
    if "error" in r:
        raise ArithmeticError("L-function evaluation: %s" % r["error"])
    dy = lambda p: Fraction(int(p[0]) * 2 ** int(p[1])) if int(p[1]) >= 0 else Fraction(int(p[0]), 2 ** -int(p[1]))
    out = []
    for z in r["derivs"]:
        out.append((dy(z["re"]["lo"]), dy(z["re"]["hi"]), dy(z["im"]["lo"]), dy(z["im"]["hi"]),
                    complex(z["re"]["mid"], z["im"]["mid"])))
    return {"eps": r["eps"], "derivs": out, "check": None if r["check"] is None else dy(r["check"])}
