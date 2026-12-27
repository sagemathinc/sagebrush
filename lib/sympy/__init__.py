"""sympy in Sagebrush: a small subset of SymPy's interface over Sagebrush's
own symbolic engine.

It covers symbols (sympy.abc's letters and symbols(), including real=True
and positive=True), undefined functions of one variable, exact Rational
numbers, N and evalf (also .n), sqrt, exp, log, sin, cos, tan, pi, E, oo, nan,
sympify of a string, comparisons of numbers, arithmetic with integer and float powers, diff (partial
derivatives too), subs, expand, solve of a polynomial in one symbol with
rational roots, Matrix with jacobian and subs, conversion to NumPy arrays,
and SymPy's printed and LaTeX forms of these expressions; and in
sympy.physics.wigner the Wigner, Clebsch-Gordan and Gaunt coefficients.
Anything else
is not part of it, and raises NotImplementedError when called.
"""

import _sage_expr as _E
from abc import ABCMeta as _ABCMeta

_COVERED = ("symbols (sympy.abc and symbols(), real=True and positive=True), Rational, N, evalf (n), sqrt, exp, "
            "log, sin, cos, tan, pi, E, sympify of a string, numeric comparisons, arithmetic, diff, subs, expand, solve of a polynomial with rational "
            "roots, nsolve of one equation in one variable, and Matrix (jacobian, subs, NumPy arrays)")


def _not_covered(name):
    return NotImplementedError("sympy.%s is not part of Sagebrush's sympy, which covers %s" % (name, _COVERED))


# ---------------------------------------------------------------------------
# Numerical evaluation (SymPy 1.14, sympy/core/evalf.py, BSD 3-Clause)


def N(x, n=15, **options):
    """Evaluate a real number or expression to n decimal digits, as x.evalf(n).

    >>> N(Rational(1, 3), 5)
    0.33333
    >>> N(2*pi)
    6.28318530717959
    >>> x = symbols('x')
    >>> (x**2 + 1).evalf(subs={x: Rational(3, 2)})
    3.25000000000000

    Give numeric values for all symbols in subs. At other precisions the
    result supports printing, float(), comparisons and further evaluation.
    """
    return sympify(x, rational=True).evalf(n, **options)


def _evalf(self, n=15, subs=None, maxn=100, chop=False, strict=False, quad=None, verbose=False):
    """Evaluate to n decimal digits, using subs at the working precision."""
    import math
    from mpmath import libmp as mp
    for name, changed in (("maxn", maxn != 100), ("chop", chop), ("strict", strict),
                          ("quad", quad is not None), ("verbose", verbose)):
        if changed:
            raise _not_covered("evalf with " + name)
    if subs is not None and not isinstance(subs, dict):
        raise TypeError("subs must be given as a dictionary")
    if subs and any(not isinstance(k, (str, Symbol)) for k in subs):
        raise _not_covered("evalf with non-symbol substitution keys")
    if isinstance(self, Symbol) and _evalf_key(str(self._e), self._kinds, subs or {}) is None:
        return self
    if isinstance(self, Float) and not _finite(float(self)):
        return self
    if isinstance(self, Expr) and (_has_inf(self._e._s) or subs and any(map(_is_inf, subs.values()))):
        # (only the values of symbols in it count, whether a key is the symbol or its name)
        found = [(m, _evalf_key(str(m._e), m._kinds, subs or {})) for m in self.free_symbols]
        values = dict((m, subs[k]) for m, k in found if k is not None)
        subs = values
        if _has_inf(self._e._s) or any(map(_is_inf, values.values())):
            return _evalf_infinite(self, n, values)
    n = 15 if n is None else n
    # A Number at one digit is special: evaluate at two digits, then
    # round in decimal. A Pow or Mul at one digit goes straight to 7 bits.
    one = n == 1 and (not isinstance(self, Expr) or _is_number(self._e))
    prec = mp.dps_to_prec(2 if one else n)
    _evalf_space(prec)
    try:
        raw, accuracy = _eval_mpf(self, prec + 4, subs or {}, max(prec, int(maxn * math.log2(10))))
    except _SingularPower:
        raise _not_covered("evalf of a singular power") from None
    if raw == mp.fnan:
        return Float(float("nan"))
    if raw == mp.fzero:
        return Integer(0)
    prec = max(1, min(prec, accuracy))
    value = mp.mpf_pos(raw, prec, mp.round_nearest)
    if one:
        value, prec = _one_digit(value)
    if prec == 53:
        result = _float53_from(_mp_fraction(value))
        # mpmath's last printed decimal rounds differently from %g at ties.
        result._text = mp.to_str(value, 15, strip_zeros=False)
        return result
    return _EvalFloat(value, prec)


def _evalf_infinite(f, n, values):
    """evalf of f with an infinity in it or among the values of its symbols.
    The infinities are put in first: where they leave none, the rest is
    evaluated as ever, the other values at the working precision. A result
    that is no infinity either is refused (SymPy's evalf has no rule for an
    infinity: its (x - x**2).evalf(subs={x: oo}) and exp(-x)'s are oo)."""
    from fractions import Fraction
    v = f.subs(dict((m, a) for m, a in values.items() if _is_inf(a))) if values else f
    rest = dict((m, a) for m, a in values.items() if not _is_inf(a))
    if v is _NAN or isinstance(v, Expr) and _has_inf(v._e._s):
        # (a float's exact value: a rounding could cost the sign of an infinity)
        exact = dict((m, Rational(Fraction(float(a))) if isinstance(a, float) and _finite(a) and a else a) for m, a in rest.items())
        v = v.subs(exact) if exact and v is not _NAN else v
        if v is _NAN or isinstance(v, Expr) and _has_inf(v._e._s):
            raise _not_covered("evalf of %s with an infinity" % f)
    return v if _is_inf(v) else v.evalf(n, subs=rest) if isinstance(v, Expr) else v.evalf(n)


def _evalf_space(bits):
    import _capacity
    limit = _capacity.heap_figure() // 4
    if bits // 8 > limit:
        import _memguard
        raise _memguard.memory_guard("A number in evalf", bits // 8, limit, "one number")


def _mp_fraction(value):
    from fractions import Fraction
    from mpmath import libmp as mp
    _evalf_space(abs(value[2]) + value[3])
    return Fraction(*mp.to_rational(value))


def _one_digit(value):
    """SymPy's Expr.round on a two-digit Float, keeping two digits when
    the rounded value is integral. The fractional part of the shifted
    number is itself evaluated to one digit before the tie-to-even step."""
    from fractions import Fraction
    from mpmath import libmp as mp
    x = abs(_mp_fraction(value))
    shift = 2 - _mag10(x)
    scale = Fraction(10) ** shift
    bits = mp.dps_to_prec(3)
    scaled = _round53(x * _round53(scale, bits), bits)
    i = int(scaled)
    tail = scaled - i
    if tail:
        remainder, _ = _one_digit(mp.from_rational(tail.numerator, tail.denominator,
                                                   mp.dps_to_prec(2), mp.round_nearest))
        if mp.mpf_gt(remainder, mp.fhalf):
            i += 1
    result = round(i, -1) / scale
    if value[0]:
        result = -result
    prec = mp.dps_to_prec(2 if result.denominator == 1 else 1)
    return mp.from_rational(result.numerator, result.denominator, prec, mp.round_nearest), prec


def _evalf_key(name, kinds, subs):
    # Direct lookup takes priority over substitution by name. A string
    # names a plain symbol, even when a real or positive one has its name.
    kind = kinds.get(name)
    for k in subs:
        if isinstance(k, Symbol) and str(k._e) == name and k._kinds.get(name) == kind:
            return k
    return name if kind is None and name in subs else None


def _eval_sum(terms, work):
    """Accumulate aligned mantissas as in SymPy 1.14's add_terms.
    When exponents are far apart, only the larger term survives this
    pass. This affects the accuracy estimate and hence the next precision.
    """
    from mpmath import libmp as mp
    total = scale = 0
    for (sign, man, exp, bits), _ in terms:
        if sign:
            man = -man
        gap = exp - scale
        if gap >= 0:
            if gap > 2 * work and (not total or gap - abs(total).bit_length() > 2 * work):
                total, scale = man, exp
            else:
                total += man << gap
        elif -gap - bits <= 2 * work:
            total, scale = (total << -gap) + man, exp
        elif not total:
            total, scale = man, exp
    return mp.from_man_exp(total, scale)


def _perfect_power(n):
    """(b, e) with n == b**e and e > 1 as large as it can be, or None."""
    k = most = n.bit_length()
    for p in (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37):
        if n % p == 0:
            # (e divides how often p divides n, once in most numbers: hundreds of roots of a long one saved)
            m, k = n // p, 1
            while m % p == 0:
                m, k = m // p, k + 1
            break
    for e in range(min(k, most), 1, -1):
        r = _iroot(n, e)
        if r ** e == n:
            return r, e
    return None


def _iroot(n, e):
    """The integer part of the e-th root of n >= 0."""
    if n < 2:
        return n
    if e >= n.bit_length():
        return 1  # (below 2**e: an e as large as Rational(0.1)'s denominator makes no power)
    r = 1 << -(-n.bit_length() // e)
    while True:
        s = ((e - 1) * r + n // r ** (e - 1)) // e
        if s >= r:
            return r
        r = s


def _small_factors(n, limit=2 ** 15):
    """n's prime factors up to limit by trial division, what is left over
    counted as one more factor (SymPy's Integer.factors(limit=2**15))."""
    out, p = {}, 2
    while p <= limit and p * p <= n:
        while n % p == 0:
            out[p] = out.get(p, 0) + 1
            n //= p
        p += 1 if p == 2 else 2
    if n > 1:
        out[n] = out.get(n, 0) + 1
    return out


def _int_power(n, x):
    """SymPy's canonical form of the integer n >= 1 to the rational power x
    (a Fraction, not an integer): (a Fraction coefficient, {integer base > 1:
    a Fraction exponent between 0 and 1}), as Integer._eval_power gives it
    (4**(1/3) is 2**(2/3), 3**(-1/3) is 3**(2/3)/3, 3**(4/3) is 3*3**(1/3))."""
    from fractions import Fraction
    from math import gcd
    if n == 1:
        return Fraction(1), {}
    if x < 0:
        m = -(x.numerator // x.denominator)
        c, rads = _int_power(n, x + m)
        return c / Fraction(n) ** m, rads
    r = _iroot(n, x.denominator)
    if r ** x.denominator == n:
        return Fraction(r ** x.numerator), {}
    pp = _perfect_power(n)
    factors = {pp[0]: pp[1]} if pp else _small_factors(n)
    out_int, out_rad, rest = 1, [], {}
    for p, k in factors.items():
        whole, part = divmod(k * x.numerator, x.denominator)
        out_int *= p ** whole
        if part:
            g = gcd(part, x.denominator)
            if g != 1:
                out_rad.append((p, Fraction(part // g, x.denominator // g)))
            else:
                rest[p] = part
    g = 0
    for k in rest.values():
        g = gcd(g, k)
    if g == 1 and out_int == 1 and not out_rad:
        return Fraction(1), {n: x}  # (nothing to take out, however long n is)
    if sum(k // g * p.bit_length() for p, k in rest.items()) > 4096:
        # (24**Rational(0.7): no base of that size, each prime by itself)
        return _mul_powers(Fraction(out_int), [_int_power(p, e) for p, e in out_rad]
                           + [(Fraction(1), {p: Fraction(k, x.denominator)}) for p, k in rest.items()])
    base = 1
    for p, k in rest.items():
        base *= p ** (k // g)
    if base == n and out_int == 1 and not out_rad:
        return Fraction(1), {n: x}
    terms = [_int_power(p, e) for p, e in out_rad]
    if g:
        terms.append(_int_power(base, Fraction(g, x.denominator)))
    return _mul_powers(Fraction(out_int), terms)


def _mul_powers(c, terms):
    """The product of c and the (coefficient, radicals) terms as SymPy's Mul
    leaves it: powers of one base add their exponents, and bases with the
    same exponent multiply into one power, each evaluated again."""
    rads = {}
    for tc, tr in terms:
        c *= tc
        for b, e in tr.items():
            rads[b] = rads.get(b, 0) + e
    while True:
        by_exp = {}
        for b, e in rads.items():
            by_exp.setdefault(e, []).append(b)
        if all(len(bs) == 1 and 0 < e < 1 for e, bs in by_exp.items()):
            return c, rads
        rads, again = {}, []
        for e, bs in by_exp.items():
            b = 1
            for v in bs:
                b *= v
            if e.denominator == 1:
                c *= b ** int(e)
            else:
                again.append(_int_power(b, e))
        for tc, tr in again:
            c *= tc
            for b, e in tr.items():
                rads[b] = rads.get(b, 0) + e


def _rational_power(a, x):
    """SymPy's canonical form of the positive Fraction a to the rational
    power x, not an integer (Rational._eval_power): (2/3)**(1/3) is
    2**(1/3)*3**(2/3)/3."""
    from fractions import Fraction
    if x < 0:
        a, x = 1 / a, -x
    if a.denominator == 1:
        return _int_power(a.numerator, x)
    if a.numerator != 1:
        return _mul_powers(Fraction(1), [_int_power(a.numerator, x), _int_power(a.denominator, -x)])
    return _int_power(a.denominator, -x)


def _power_parts(e):
    """The engine expression e as a factor of SymPy's canonical form, or None:
    a rational is (it, {}), a positive rational to a rational power that is
    not an integer is _rational_power's (coefficient, radicals)."""
    from fractions import Fraction
    k = _kind(e)
    if k == "num":
        f = _frac(e)
        return None if f is None else (f, {})
    if k == "pow":
        b, x = e.operands()
        a, q = _frac(b), _frac(x)
        if a is not None and q is not None and a > 0 and q.denominator != 1:
            return _rational_power(a, q)
    return None


class _Radical:
    """A factor of SymPy's canonical form inside N: the integer n to the
    rational power e (a Fraction between 0 and 1), or, with e None, the
    rational coefficient n."""
    __slots__ = ("n", "e")

    def __init__(self, n, e):
        self.n, self.e = n, e

    def mpf(self, bits):
        """Evaluated as evalf does: a coefficient rounded to bits, a square
        root as evalf_pow's, another power with the exponent at bits + 10 and
        the base at bits + 15."""
        from fractions import Fraction
        from mpmath import libmp as mp
        n, e = self.n, self.e
        if e is None:
            return mp.from_rational(n.numerator, n.denominator, bits)
        if e == Fraction(1, 2):
            return mp.mpf_sqrt(mp.from_int(n, bits + 5), bits)
        work = bits + 10
        return mp.mpf_pow(mp.from_int(n, work + 5), mp.from_rational(e.numerator, e.denominator, work), bits)


def _canonical_mpf(c, rads, prec):
    """N of c times the product of the radicals n**e, as SymPy evaluates that
    canonical form: a lone factor as it is, a product as evalf_mul does."""
    from mpmath import libmp as mp
    factors = ([_Radical(c, None)] if c != 1 else []) + [_Radical(n, e) for n, e in sorted(rads.items())]
    if len(factors) < 2:
        return (factors[0] if factors else _Radical(c, None)).mpf(prec)
    work = prec + len(factors) + 5
    product = mp.fone
    for f in factors:
        product = mp.mpf_mul(product, f.mpf(work), 3 * work)
    return mp.mpf_pos(product, prec, mp.round_nearest)


class _SingularPower(Exception):
    pass


def _exact_zero(e, subs, kinds):
    """Whether engine expression e is seen to be zero with evalf's subs."""
    values = {}
    for v in e.variables():
        key = _evalf_key(str(v), kinds, subs)
        n = None if key is None else _engine(sympify(subs[key]))
        if n is None:
            return False
        values[v] = n
    try:
        r = _norm(e.subs(values), {}).expand()
    except (NotImplementedError, ValueError, ZeroDivisionError):
        return False
    return _kind(r) == "num" and bool(r.is_zero())


def _eval_mpf_sum(args, prec, subs, maxprec, kinds):
    """_eval_mpf of the sum of args."""
    from mpmath import libmp as mp
    # SymPy retries with enough extra bits to cover cancellation.
    # At maxn an unresolved zero carries the magnitude of its error.
    work, step = prec, 1
    while True:
        terms = [_eval_mpf(a, work + 10, subs, min(maxprec, 2 * work), kinds) for a in args]
        terms = [(t, acc) for t, acc in terms if t != mp.fzero]
        if not terms:
            return mp.fzero, prec
        if len(terms) == 1:
            return terms[0]
        if any(t == mp.fnan for t, acc in terms):
            return mp.fnan, prec
        error = max(t[2] + t[3] - acc for t, acc in terms)
        total = _eval_sum(terms, work)
        accuracy = -1 if total == mp.fzero else total[2] + total[3] - error
        if accuracy >= prec or work - prec > maxprec:
            if total == mp.fzero:
                return mp.mpf_shift(mp.fone, error), accuracy
            return mp.mpf_pos(total, prec, mp.round_nearest), accuracy
        work += max(10 + step, prec - accuracy)
        step *= 2


def _eval_mpf(x, prec, subs, maxprec, kinds=None):
    """Return (raw mpf, accurate bits), keeping intermediate results out
    of double precision. None for the accuracy marks a floating zero:
    exact 0/0 evaluates to nan, but a Float zero divisor raises.
    libmp's default rounding here is toward zero."""
    from mpmath import libmp as mp
    if isinstance(x, _EvalFloat):
        return x._mpf, prec if x else None
    if isinstance(x, _Radical):
        return x.mpf(prec), prec
    if isinstance(x, _Float53):
        f = x._exact
        return mp.from_rational(f.numerator, f.denominator, f.numerator.bit_length()), prec
    if isinstance(x, int):
        return mp.from_int(int(x), prec), prec
    if isinstance(x, float):
        if not _finite(float(x)):
            raise _not_covered("evalf with non-finite operands")
        return mp.from_float(float(x)), prec if x else None
    # (an operand is an engine expression, its symbols' assumptions the whole expression's)
    e, kinds = (x._e, x._kinds) if isinstance(x, Expr) else (x, kinds or {})
    if e._s == _E.pi._s:
        return mp.mpf_pi(prec), prec
    k = _kind(e)
    if k == "num":
        v = _num(e)
        if isinstance(v, tuple):
            return mp.from_rational(v[0], v[1], prec), prec
        return _eval_mpf(v, prec, subs, maxprec)
    if e._s == "ce":
        return mp.mpf_e(prec), prec
    if k == "sym":
        key = _evalf_key(str(e), kinds, subs)
        if key is None:
            raise _not_covered("evalf with free symbols")
        rest = subs.copy()
        value = sympify(rest.pop(key))
        if isinstance(key, str):
            # SymPy's fallback through subs()._eval_evalf(prec) rounds
            # numbers to nearest, unlike direct evaluation of a symbol.
            if isinstance(value, Integer):
                return mp.from_int(int(value), prec, mp.round_nearest), prec
            if isinstance(value, Expr):
                q = _frac(value._e)
                if q is not None:
                    return mp.from_rational(q.numerator, q.denominator, prec, mp.round_nearest), prec
                if value._e._s != _E.pi._s:
                    raise _not_covered("evalf with an expression for a string key")
            raw, acc = _eval_mpf(value, prec, rest, maxprec)
            return mp.mpf_pos(raw, prec, mp.round_nearest), acc
        return _eval_mpf(value, prec, rest, maxprec)
    args = e.operands()
    if k == "add":
        return _eval_mpf_sum(args, prec, subs, maxprec, kinds)
    if k == "mul":
        # (a rational times rational powers of rationals is SymPy's Mul of
        # their canonical forms: 2*2**(-2/3) is 2**(1/3))
        parts = [_power_parts(a) for a in args]
        if any(t is not None and t[1] for t in parts):
            from fractions import Fraction
            c, rads = _mul_powers(Fraction(1), [t for t in parts if t is not None])
            others = [a for a, t in zip(args, parts) if t is None]
            if not others:
                return _canonical_mpf(c, rads, prec), prec
            args = others + ([_Radical(c, None)] if c != 1 else []) + [_Radical(n, r) for n, r in sorted(rads.items())]
        work = prec + len(args) + 5
        product, accuracy = mp.fone, prec
        singular = exact_zero = False
        for a in args:
            try:
                factor, acc = _eval_mpf(a, work, subs, maxprec, kinds)
            except _SingularPower:
                singular = True
                continue
            product = mp.mpf_mul(product, factor, 3 * work)
            if acc is not None:
                exact_zero |= factor == mp.fzero
                accuracy = min(accuracy, acc)
        if singular:
            if exact_zero or product == mp.fnan:
                return mp.fnan, prec
            raise _SingularPower
        return mp.mpf_pos(product, prec, mp.round_nearest), accuracy
    if k == "pow":
        b, x = args
        q = _frac(x)

        def at(arg, bits):
            return _eval_mpf(arg, bits, subs, maxprec, kinds)[0]
        try:
            if q is not None and q.denominator == 1:
                base, acc = _eval_mpf(b, prec + 4 + abs(int(q)).bit_length(), subs, maxprec, kinds)
                if base == mp.fzero and q < 0 and acc is not None:
                    raise _SingularPower
                return mp.mpf_pow_int(base, int(q), prec), prec
            parts = _power_parts(e)
            if parts is not None:
                return _canonical_mpf(*parts, prec), prec
            if q == 0.5:
                return mp.mpf_sqrt(at(b, prec + 5), prec), prec
            work = prec + 10
            exponent = at(x, work)
            size = exponent[2] + exponent[3]
            if size > 5:
                work += size
                exponent = at(x, work)
            base, acc = _eval_mpf(b, work + 5, subs, maxprec, kinds)
            if base == mp.fzero and exponent[0] and acc is not None:
                raise _SingularPower
            return mp.mpf_pow(base, exponent, prec), prec
        except mp.ComplexResult:
            raise _not_covered("evalf of a non-real power") from None
    if k == "abs":
        value, acc = _eval_mpf(args[0], prec, subs, maxprec, kinds)
        return mp.mpf_abs(value), acc
    if _is_sgn(e):
        value, acc = _eval_mpf(args[0], prec, subs, maxprec, kinds)
        if value != mp.fzero and acc is not None and acc < 8:
            # (nothing left of it but rounding: zero when the exact values make it so, r - 1 at r = 1)
            if not _exact_zero(args[0], subs, kinds):
                raise _not_covered("evalf of the sign of %s, which may be zero there," % _show(args[0]))
            value = mp.fzero
        return mp.from_int(mp.mpf_sign(value)), prec
    if k and k.startswith(_FN):
        u = args[0]

        def below(bits):
            return _eval_mpf_sum([_E.SR(-1), u], bits, subs, maxprec, kinds)[0]
        return _fn_mpf(k[len(_FN):], lambda bits: _eval_mpf(u, bits, subs, maxprec, kinds), prec, maxprec, below)
    raise _not_covered("evalf of %s" % e)


# ---------------------------------------------------------------------------
# Numbers


def _full(x):
    """A float as SymPy prints a Float on its own: 15 significant digits,
    fixed-point from 1e-4 up to 1e15 and in exponent form outside it."""
    if x != x:
        return "nan"
    if x in (float("inf"), float("-inf")):
        return "oo" if x > 0 else "-oo"
    if x == 0:
        return "0.0"
    m, e = ("%.14e" % x).split("e")
    e = int(e)
    if -4 <= e < 15:
        # (15 digits before the point: SymPy's 143051147460938., the point kept)
        return "%.*f" % (14 - e, x) + ("." if e == 14 else "")
    return "%se%+d" % (m, e)


def _short(x):
    """A float as SymPy prints a Float inside a larger expression: 15
    significant digits without trailing zeros (2.0, 4.5)."""
    s = _full(x)
    if "e" in s:
        m, e = s.split("e")
        m = m.rstrip("0")
        return (m + "0" if m.endswith(".") else m) + "e" + e
    if "." in s:
        s = s.rstrip("0")
        if s.endswith("."):
            s += "0"
    return s


def _latex_float(x):
    """A float as SymPy's LaTeX shows it: 1.0 \\cdot 10^{-7} for an exponent."""
    if x != x:
        return "\\text{NaN}"
    if _is_inf(x):
        return "\\infty" if x > 0 else "-\\infty"
    s = _short(x)
    if "e" in s:
        m, e = s.split("e")
        return "%s \\cdot 10^{%d}" % (m, int(e))
    return s


class Float(float):
    """A floating-point number, printed as SymPy prints a Float."""

    __slots__ = ("_text",)
    evalf = n = _evalf

    def __new__(cls, x, digits=None, text=None):
        if cls is Float and isinstance(x, _Float53) and text is None:
            if digits is not None:
                # (SymPy's digits: a string read as an integer ("15" is 15, "" refused), then the precision they
                # make, mpmath's dps_to_prec; z held to any other than its 53 bits is a precision this Float
                # doesn't model)
                if isinstance(digits, str):
                    if digits == "":
                        raise ValueError("The null string can only be used when the number to Float is passed as "
                                         "a string or an integer.")
                    digits = int(digits)
                if max(1, int(round((int(digits) + 1) * 3.3219280948873626))) != 53:
                    raise NotImplementedError("Float(%s, %s), a 53-bit Float at another precision, is not part of "
                                              "Sagebrush's sympy, which covers %s" % (x, digits, _COVERED))
            return x  # (its value whole; SymPy's Float(z, 15) is z)
        if cls is Float and text is None:
            if isinstance(x, _EvalFloat) and digits is None:
                return x
            if isinstance(x, (int, str)):
                import decimal
                x = str(x).strip()
                if digits in (None, ""):
                    d = decimal.Decimal(x)
                    if d.is_finite():
                        count = len(d.as_tuple().digits)
                        if "." not in x:
                            count = max(count, d.adjusted() + 1)
                        digits = max(15, count) if digits is None else count
            if digits is not None:
                from mpmath import libmp as mp
                prec = mp.dps_to_prec(int(digits))
                _evalf_space(prec)
                if isinstance(x, str):
                    raw = mp.from_str(x, prec, mp.round_nearest)
                elif isinstance(x, float):
                    raw = mp.from_float(float(x), prec, mp.round_nearest)
                elif isinstance(x, _EvalFloat):
                    raw = mp.mpf_pos(x._mpf, prec, mp.round_nearest)
                elif isinstance(x, Expr) and _frac(x._e) is not None:
                    f = _frac(x._e)
                    raw = mp.from_rational(f.numerator, f.denominator, prec, mp.round_nearest)
                else:
                    raise _not_covered("Float of this argument at a given precision")
                if raw in (mp.fnan, mp.finf, mp.fninf):
                    return Float(mp.to_float(raw))
                if prec != 53:
                    return _EvalFloat(raw, prec)
                if raw != mp.fzero:
                    return _float53_from(_mp_fraction(raw))
                x = 0.0
        self = float.__new__(cls, x)
        if (x is _NAN or x != x or isinstance(x, str) and _isnan(self)) and cls is Float:
            return _NAN
        if cls is Float and _is_inf(self):
            return oo if self > 0 else _NOO
        self._text = text
        return self

    def _fact(self, name):
        if name in ("integer", "rational", "even", "odd"):
            # (SymPy's Float tells only that 2.5 is no integer, and a 0.0 one)
            if self == 0:
                return {"integer": True, "even": True, "odd": False}.get(name)
            whole = _exact_value(self).denominator == 1
            return None if whole or name == "rational" else False
        return _sign_fact(name, (self > 0) - (self < 0))

    def diff(self, *symbols):
        return diff(self, *symbols)

    @property
    def free_symbols(self):
        return set()

    def __repr__(self):
        if self._text is not None:
            return self._text
        return _full(float(self))

    __str__ = __repr__

    def _repr_latex_(self):
        return "$\\displaystyle %s$" % _latex_float(float(self))

    def subs(self, *args):
        # (a number is replaced too, as SymPy's: Float(2.5).subs(2.5, 1) is 1)
        r, kinds = _subs_all(_E.SR(float(self)), args)
        return self if _same(r, _E.SR(float(self))) else _wrap(r, kinds)

    def expand(self, **hints):
        # (a number expands to itself, as SymPy's Float(0.5).expand())
        return expand(self, **hints)

    def __lt__(self, other):
        if isinstance(other, Expr):
            return _float_order(self, other, lambda a, b: a < b)
        return float.__lt__(self, other)

    def __gt__(self, other):
        if isinstance(other, Expr):
            return _float_order(self, other, lambda a, b: a > b)
        return float.__gt__(self, other)

    def __le__(self, other):
        if isinstance(other, Expr):
            return _float_order(self, other, lambda a, b: a <= b)
        return float.__le__(self, other)

    def __ge__(self, other):
        if isinstance(other, Expr):
            return _float_order(self, other, lambda a, b: a >= b)
        return float.__ge__(self, other)

    def __trunc__(self):
        return Integer(float.__trunc__(self))

    def __round__(self, n=None):
        if n is None:
            # (an Integer, as SymPy's)
            return Integer(round(float(self)))
        from fractions import Fraction
        return _round_rational(Fraction(float(self)), n)

    def __neg__(self):
        return Float(-float(self))

    def __pos__(self):
        return self

    def __abs__(self):
        return Float(abs(float(self)))


def _isnan(x):
    """Whether x is a NaN: a float's, or SymPy's nan (which equals itself)."""
    return isinstance(x, float) and float.__ne__(x, x)


class NaN(Float):
    """SymPy's nan, the one value every NaN float is here: it equals itself
    and no float, and whatever is computed with it is nan, 0*nan and 1**nan
    too, but for an exact 0 power, nan**0, which is 1."""

    __slots__ = ()

    def __new__(cls, *args):
        return _NAN

    def __reduce_ex__(self, protocol):
        return NaN, ()

    def __repr__(self):
        return "nan"

    __str__ = __repr__

    def _repr_latex_(self):
        return "$\\displaystyle \\text{NaN}$"

    def __eq__(self, other):
        return isinstance(other, NaN)

    def __ne__(self, other):
        return not isinstance(other, NaN)

    def __hash__(self):
        return hash(NaN)

    @property
    def _mpf_(self):
        # (mpmath's own number for a nan: mpf(1)*nan)
        from mpmath import libmp
        return libmp.fnan

    def _same(self, *args, **kwargs):
        return self

    __neg__ = __pos__ = __abs__ = __round__ = __floor__ = __ceil__ = _same

    def __int__(self):
        raise TypeError("Cannot convert nan to int")

    __trunc__ = __int__

    def __complex__(self):
        return complex(float("nan"), float("nan"))

    def _fact(self, name):
        return True if name == "number" else None


# (SymPy takes a bool on the right of these alone)
_BOOL_OPS = ("__add__", "__sub__", "__mul__", "__truediv__", "__divmod__")


def _nan_op(name):
    def op(self, other, mod=None):
        if (isinstance(other, bool) and name not in _BOOL_OPS
                or not isinstance(other, (int, float, Expr, _EvalFloat)) and _nan_other(other)):
            return NotImplemented
        if mod is not None:
            return _mod_power(self, other, mod) if name == "__pow__" else NotImplemented
        if name == "__pow__" and not isinstance(_array_scalar(other), float) and not isinstance(other, _EvalFloat) and type(other).__name__ != "Decimal" and other == 0:
            return Integer(1)
        if name == "__mod__" and other == 0:
            raise ZeroDivisionError("nan modulo 0")
        return (self, self) if "divmod" in name else self
    op.__name__ = name
    return op


_ZERO_POWER = ("}{f0;}", "}{f8000000000000000;}")


def _nan_other(x):
    """Whether x is nothing to compute with nan: no number, not even a
    Fraction, a Decimal or mpmath's."""
    from decimal import Decimal
    from numbers import Rational as Exact
    return not isinstance(x, (Exact, Decimal)) and not hasattr(x, "_mpf_") and (_numpy_array(x) and x.shape != () or _number(x) is None)


def _nan_order(self, other):
    if not isinstance(other, (int, float, Expr, _EvalFloat)) and _nan_other(other):
        return NotImplemented
    raise TypeError("Invalid NaN comparison")


for _n in ("add", "sub", "mul", "truediv", "floordiv", "mod", "divmod", "pow"):
    setattr(NaN, "__%s__" % _n, _nan_op("__%s__" % _n))
    setattr(NaN, "__r%s__" % _n, _nan_op("__r%s__" % _n))
for _n in ("__lt__", "__le__", "__gt__", "__ge__"):
    setattr(NaN, _n, _nan_order)
del _n
_NAN = nan = float.__new__(NaN, "nan")


def _is_inf(x):
    """Whether x is an infinite float."""
    return isinstance(x, float) and float.__abs__(x) == float("inf")


class _Infinite(Float):
    """SymPy's oo and -oo (after SymPy 1.14.0's sympy/core/numbers.py, BSD
    3-Clause), one value each, which every infinite Float is here."""

    __slots__ = ()

    def __new__(cls):
        return oo if cls is Infinity else _NOO

    def __reduce_ex__(self, protocol):
        return type(self), ()

    def _fact(self, name):
        if name.startswith("extended_"):
            return _sign_fact(name, 1 if self is oo else -1)
        return name in ("infinite", "number")

    def _same(self, *args):
        return self

    __round__ = __floor__ = __ceil__ = _same

    def __int__(self):
        raise TypeError("Cannot convert %s to int" % self)

    __trunc__ = __int__


class Infinity(_Infinite):
    """SymPy's oo."""

    __slots__ = ()


class NegativeInfinity(_Infinite):
    """SymPy's -oo."""

    __slots__ = ()


oo, _NOO = float.__new__(Infinity, "inf"), float.__new__(NegativeInfinity, "-inf")
oo._text = _NOO._text = None


def _infinity_power(b, x):
    """b**x of real numbers, one of them an infinity (a complex result and
    SymPy's zoo refused)."""
    if _is_inf(b):
        if x == 0:
            if isinstance(x, int):
                return Integer(1)
            raise _not_covered("pow of %s to a Float 0" % b)
        if b is _NOO and _is_inf(x):
            return _NAN
        if x < 0:
            return Integer(0)
        if b is oo:
            return oo
        if not isinstance(x, (int, float)) or x != int(x):
            raise _not_covered("pow of -oo to a power that is not whole (a complex result)")
        return _NOO if int(x) % 2 else oo
    size = abs(b)
    if size == 1:
        return _NAN
    if (size < 1) == (x is oo):
        return Integer(0)
    if b > 0:
        return oo
    if x is _NOO and b:
        return _NAN
    raise _not_covered("pow of %s to %s (SymPy's zoo)" % (b, x))


def _infinity_op(name):
    reflected = name.startswith("__r")
    kind = name.strip("_")[reflected:]

    def op(self, other, mod=None):
        from fractions import Fraction
        if mod is not None:
            if reflected:
                raise _no_reflected(other, self)
            return _mod_power(self, other, mod)
        if isinstance(other, Fraction):
            other = Rational(other)
        elif not isinstance(other, (Expr, Float, Integer, _EvalFloat)):
            other = _number(other)
            if other is None:
                return NotImplemented
            other = _sympify(other)
        if other is _NAN:
            return (_NAN, _NAN) if kind == "divmod" else _NAN
        if kind == "mod":
            return _NAN
        symbolic = isinstance(other, Expr) and _frac(other._e) is None
        if isinstance(other, Expr) and kind not in ("floordiv", "divmod"):
            return getattr(Expr(_E.SR(float(self))), name)(other)
        if kind == "pow":
            return _infinity_power(other, self) if reflected else _infinity_power(self, other)
        if kind == "add":
            return _NAN if other is -self else self
        if kind == "sub":
            return _NAN if other is self else -self if reflected else self
        if symbolic:
            sign = 1 if _positive(other._e, other._kinds) else -1 if _negative(other._e, other._kinds) else None
            if sign is None or _has_inf(other._e._s):
                raise _not_covered("floor of " + ("(%s)/%s" % (other, self) if reflected else "%s/(%s)" % (self, other)))
        else:
            sign = (other > 0) - (other < 0)
        if kind == "mul":
            return _NAN if not sign else self if sign > 0 else -self
        if _is_inf(other):
            return (_NAN, _NAN) if kind == "divmod" else _NAN
        if not reflected:
            # (SymPy's oo/0 is oo)
            if kind == "divmod" and not symbolic:
                return _NAN, _NAN
            q = self if sign >= 0 else -self
            return (q, _NAN) if kind == "divmod" else q
        if kind == "truediv":
            return Integer(0)
        # (the floor of -1/oo is -1, as in SymPy's divmod and Integer(-1)//oo; its -1//oo and -pi//oo are 0)
        below = sign < 0 if self is oo else sign > 0
        q = Integer(-1 if below else 0)
        return q if kind == "floordiv" else (q, _NAN if symbolic else self if below else other)
    op.__name__ = name
    return op


for _n in ("add", "sub", "mul", "truediv", "floordiv", "mod", "divmod", "pow"):
    for _prefix in ("__", "__r"):
        setattr(_Infinite, _prefix + _n + "__", _infinity_op(_prefix + _n + "__"))
del _n, _prefix


def _infinity_order(name):
    compare = getattr(Float, name)

    def order(self, other):
        if _isnan(other):
            raise TypeError("Invalid NaN comparison")
        return compare(self, other)
    order.__name__ = name
    return order


for _n in ("__lt__", "__le__", "__gt__", "__ge__"):
    setattr(_Infinite, _n, _infinity_order(_n))
del _n


class _Float53(Float):
    """A Float SymPy holds to 53 bits below a float's normal range, where a
    float has fewer: float() of it is the nearest float, as SymPy's; it
    prints and compares as its 53-bit value; arithmetic with it is refused."""

    __slots__ = ("_exact",)

    def __new__(cls, r):
        self = Float.__new__(cls, float(r), text=_sci15(r))
        self._exact = r
        return self

    def _repr_latex_(self):
        m, e = self._text.split("e")
        m = m.rstrip("0")
        return "$\\displaystyle %s \\cdot 10^{%d}$" % (m + "0" if m.endswith(".") else m, int(e))

    def _compare(self, other, op):
        if isinstance(other, Expr):
            return _float_order(self, other, op)
        a, b = self._exact, _exact_value(other)
        if b is NotImplemented:
            return NotImplemented
        if b is None:
            raise NotImplementedError("a comparison with a symbol (SymPy's Relational) is not part of Sagebrush's "
                                      "sympy, which covers %s" % _COVERED)
        return op(a, b)

    def __lt__(self, other):
        return self._compare(other, lambda a, b: a < b)

    def __le__(self, other):
        return self._compare(other, lambda a, b: a <= b)

    def __gt__(self, other):
        return self._compare(other, lambda a, b: a > b)

    def __ge__(self, other):
        return self._compare(other, lambda a, b: a >= b)

    def __eq__(self, other):
        # (equal to a Float or float of the same value, as SymPy's Float; never to an integer or a rational,
        # Float(2.0) == 2 being False there)
        from fractions import Fraction
        if isinstance(other, _Float53):
            return self._exact == other._exact
        if isinstance(other, float) and not isinstance(other, bool):
            return _finite(other) and self._exact == Fraction(other)
        return False

    def __ne__(self, other):
        return not self.__eq__(other)

    __hash__ = float.__hash__

    def __bool__(self):
        return self._exact != 0

    def __neg__(self):
        return _Float53(-self._exact)

    def __abs__(self):
        return _Float53(abs(self._exact))


class _EvalFloat(object):
    """An evalf result at a precision other than 53 bits. A float subclass
    would silently do arithmetic at the wrong precision."""

    __slots__ = ("_mpf", "_prec")
    evalf = n = _evalf

    def __init__(self, value, prec):
        self._mpf, self._prec = value, prec

    def __repr__(self):
        from mpmath import libmp as mp
        dps = 0 if self._prec < 5 else mp.prec_to_dps(self._prec)
        if not dps and self._mpf == mp.fzero:
            return "0."
        text = mp.to_str(self._mpf, dps, strip_zeros=False)
        return text.replace(".0e", "0.e") if not dps else text

    __str__ = __repr__

    def _repr_latex_(self):
        from mpmath import libmp as mp
        text = mp.to_str(self._mpf, mp.prec_to_dps(self._prec))
        if "e" in text:
            m, e = text.split("e")
            text = "%s \\cdot 10^{%d}" % (m, int(e))
        return "$\\displaystyle %s$" % text

    _fact = Float._fact
    free_symbols = Float.free_symbols

    def __float__(self):
        from mpmath import libmp as mp
        return mp.to_float(self._mpf, rnd=mp.round_nearest)

    def __bool__(self):
        return bool(self._mpf[1])

    def __eq__(self, other):
        # Integral values share one key with Integer at every precision.
        # A normalized nonzero mpf has an odd mantissa, so a negative
        # exponent means a fractional value. Never round through float().
        from mpmath import libmp as mp
        if isinstance(other, _EvalFloat):
            return self._mpf == other._mpf and (self._prec == other._prec or self._mpf[2] >= 0)
        if self._mpf[2] >= 0:
            if isinstance(other, int):
                return self._mpf == mp.from_int(int(other))
            if isinstance(other, float) and not isinstance(other, _Float53):
                return self._mpf == mp.from_float(float(other))
            from decimal import Decimal
            from fractions import Fraction
            if isinstance(other, (Fraction, Decimal)):
                return self._exact == other
        return False

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        from mpmath import libmp as mp
        return mp.mpf_hash(self._mpf)

    @property
    def _exact(self):
        return _mp_fraction(self._mpf)

    _compare = _Float53._compare
    __lt__ = _Float53.__lt__
    __le__ = _Float53.__le__
    __gt__ = _Float53.__gt__
    __ge__ = _Float53.__ge__


def _evalf_refused(name):
    def refused(self, *args, **kwargs):
        raise _not_covered("%s on a Float at %d bits" % (name, self._prec))
    return refused


for _n in ("add", "sub", "mul", "truediv", "pow", "mod", "floordiv", "divmod"):
    for _prefix in ("__", "__r"):
        setattr(_EvalFloat, _prefix + _n + "__", _evalf_refused(_n))
for _n in ("__neg__", "__pos__", "__abs__", "__round__", "subs", "expand", "diff"):
    setattr(_EvalFloat, _n, _evalf_refused(_n.strip("_")))
del _n, _prefix


def _float53_refused(self, *args):
    raise NotImplementedError("this operation with %s, a 53-bit Float below a float's normal range, is not part of "
                              "Sagebrush's sympy, which covers %s" % (self, _COVERED))


def _float53_value(x):
    """x as SymPy's 53-bit Float arithmetic takes an operand: a Float as its
    value, an integer or a rational number rounded to 53 bits; None for
    anything else (a symbol)."""
    from fractions import Fraction
    if isinstance(x, _Float53):
        return x._exact
    if isinstance(x, bool):
        return Fraction(int(x))
    if isinstance(x, float):
        return Fraction(x) if _finite(x) else None
    if isinstance(x, int):
        return _round53(Fraction(x))
    if isinstance(x, Expr) and not x._e.variables() and x._e.is_numeric():
        q = _frac(x._e)
        return None if q is None else _round53(q)
    return None


def _float53_from(r):
    """The Float SymPy's 53-bit result r is: 0, a float when one holds it, a
    _Float53 below the normal range; refused past the range."""
    from fractions import Fraction
    if r == 0:
        return Integer(0)
    if abs(r) > Fraction(1.7976931348623157e308):
        raise NotImplementedError("a Float result of %s, past a float's range, is not part of Sagebrush's sympy, "
                                  "which covers %s" % (_sci15(r), _COVERED))
    # (rounded to 53 bits first, as SymPy's Float holds it, so arithmetic that rounds again keeps it: a*1 == a)
    r = _round53(r)
    x = float(r)
    return Float(x) if Fraction(x) == r else _Float53(r)


def _float53_op(name):
    import operator
    f = getattr(operator, name.strip("_").lstrip("r") if name.startswith("__r") else name.strip("_"))
    reflected = name.startswith("__r")

    def op(self, other):
        if isinstance(other, float) and not _finite(other):
            # (an infinity or NaN: IEEE arithmetic, as SymPy's oo and nan, z + inf is oo)
            r = getattr(float, name)(float(self), other)
            return Integer(0) if r == 0 else Float(r)
        b = _float53_value(other)
        if b is None:
            _float53_refused(self)
        a = self._exact
        if name == "__rtruediv__" and not isinstance(other, Float):
            # (b / self as SymPy computes it for a b that is no Float: b times 1/self rounded to 53 bits; a Float
            # over it is one rounded division, below)
            return _float53_from(_round53(b * _round53(1 / a)))
        if reflected:
            a, b = b, a
        if name == "__truediv__" and b == 0:
            _float53_refused(self)
        # (the exact result rounded to 53 bits, as SymPy's mpf arithmetic: v + 1 is 1.00000000000000)
        return _float53_from(_round53(f(a, b)))
    op.__name__ = name
    return op


for _n in ("__add__", "__radd__", "__sub__", "__rsub__", "__mul__", "__rmul__", "__truediv__", "__rtruediv__"):
    setattr(_Float53, _n, _float53_op(_n))
for _n in ("__pow__", "__rpow__"):
    setattr(_Float53, _n, _float53_refused)
del _n


def _float53_subs(self, *args):
    # (a number is replaced only by an equal old, as SymPy's Float.subs: z.subs(z, 2) is 2)
    if len(args) == 2:
        pairs = [args]
    elif len(args) == 1 and isinstance(args[0], dict):
        pairs = list(args[0].items())
    elif len(args) == 1 and isinstance(args[0], (list, tuple, set, frozenset)):
        pairs = list(args[0])
    else:
        raise TypeError("subs takes (old, new), a list of (old, new) pairs or a dict")
    if len(args) == 1 and isinstance(args[0], (dict, set, frozenset)):
        # (SymPy's order for a dict: more nodes first, a Float counting half of one, so every other key comes first
        # (none equal to a Float, each leaves z as it is), then the Float keys by value; an infinite new value
        # first. z.subs({z: x, x: 2}) is x)
        def value(o):
            v = _float53_value(o) if isinstance(o, float) else None
            return (0, v) if v is not None else (1, 0)
        floats = sorted((p for p in pairs if isinstance(p[0], float)), key=lambda p: value(p[0]))
        pairs = [p for p in pairs if not isinstance(p[0], float)] + floats
        pairs = [p for p in pairs if _illegal_new(p[1])] + [p for p in pairs if not _illegal_new(p[1])]
    v = self
    for k, (old, new) in enumerate(pairs):
        if not isinstance(v, _Float53):
            # (replaced already: the rest substituted into the new value, as SymPy chains them; a 53-bit Float
            # old is never in it, and is skipped: z.subs([(z, x), (z, y)]) is x)
            rest = [p for p in pairs[k:] if not isinstance(p[0], _Float53)]
            return v.subs(rest) if rest and hasattr(v, "subs") else v
        if v == old:
            v = _sympify(new)
    return v


def _illegal_new(new):
    """Whether new is one SymPy's dict subs moves first: oo, -oo or nan (an infinite or NaN float here)."""
    return isinstance(new, float) and not _finite(new)


_Float53.subs = _float53_subs


def _float53_operand(other):
    """other as SymPy's Number(other) sees it: ("float", exact value) for a
    Float or float, ("rational", exact value) for an integer or a rational;
    None for anything else."""
    from fractions import Fraction
    if isinstance(other, _Float53):
        return "float", other._exact
    if isinstance(other, float) and not isinstance(other, bool):
        return ("float", Fraction(other)) if _finite(other) else None
    if isinstance(other, int):
        return "rational", Fraction(int(other))
    if isinstance(other, Expr) and not other._e.variables() and other._e.is_numeric():
        q = _frac(other._e)
        return None if q is None else ("rational", q)
    return None


def _float53_quotient(a, kind, b):
    # (SymPy's Float division self/other: other rounded to 53 bits, the quotient rounded to 53 bits)
    return _round53(a / (b if kind == "float" else _round53(b)))


def _float53_floordiv(self, other):
    # (floor of the Float quotient, as SymPy's Expr.__floordiv__ (floor(self/other)): z // (z/5) is 5)
    import math
    o = _float53_operand(other)
    if o is None:
        _float53_refused(self)
    if o[1] == 0:
        raise ZeroDivisionError("float floor division by zero")
    return Integer(math.floor(_float53_quotient(self._exact, *o)))


def _float53_mod(self, other):
    # (ported from SymPy 1.14.0's Float.__mod__ (sympy/core/numbers.py, BSD 3-Clause) and mpmath's mpf_mod:
    # with a non-integer rational, the exact remainder rounded; with a Float, 0.0 when the rounded quotient is an
    # integer; else the exact floor remainder, the divisor rounded to 53 bits first, then the remainder)
    import math
    from fractions import Fraction
    o = _float53_operand(other)
    if o is None:
        _float53_refused(self)
    kind, b = o
    if b == 0:
        if kind == "rational" and 0 < self._exact < Fraction(1, 2):
            # (an integer 0: mpmath's mpf_mod returns a positive dividend below 1/2 as it is, SymPy's z % 0 is z)
            return self
        raise ZeroDivisionError("float modulo")
    a = self._exact
    if kind == "rational" and b.denominator != 1:
        r = a - math.floor(a / b) * b
    else:
        if kind == "float" and _float53_quotient(a, kind, b).denominator == 1:
            return Float(0.0)
        b = _round53(b)
        r = a - math.floor(a / b) * b
    r = _round53(r)
    return Float(0.0) if r == 0 else _float53_from(r)


def _float53_divmod(self, other):
    # (ported from SymPy 1.14.0's Number.__divmod__ (BSD 3-Clause): w from the Float quotient, floored; r = self -
    # other*w in Float arithmetic; r equal to the divisor carries one more to w and leaves 0, so divmod(-z, 1) is
    # (0, 0.0) there)
    import math
    o = _float53_operand(other)
    if o is None:
        _float53_refused(self)
    kind, b = o
    if b == 0:
        raise ZeroDivisionError("modulo by zero")
    rat = _float53_quotient(self._exact, kind, b)
    w = math.trunc(rat) if rat >= 0 else math.trunc(rat) - 1
    t = b * w if kind == "float" else _round53(b * w)
    r = _round53(self._exact - _round53(t))
    if r == (b if kind == "float" else _round53(b)):
        w, r = w + 1, 0
    return (Integer(w), Float(0.0) if r == 0 else _float53_from(r))


def _float53_round(self, n=None):
    # (below the normal range the nearest integer is 0, and so is any rounding to fewer than 307 places, 0.0 as
    # SymPy's Float; finer roundings are refused)
    if n is None:
        return Integer(0)
    if _ndigits(n) >= 307:
        _float53_refused(self)
    return Float(0.0)


def _float53_rfloordiv(self, other):
    # (other // self, as SymPy: a Float by its Float quotient; an Integer by Number.__divmod__'s quotient; another
    # integer or a rational by floor of its x / Float value, x times 1/self rounded to 53 bits)
    import math
    if isinstance(other, float) and not _finite(other):
        # (floor of an infinite or NaN quotient, SymPy's floor(oo) is oo, floor(nan) is nan)
        r = other if _isnan(other) else other / float(self)
        return Float(r)
    o = _float53_operand(other)
    if o is None:
        _float53_refused(self)
    kind, a = o
    z = self._exact
    if kind == "float":
        return Integer(math.floor(_round53(a / z)))
    if isinstance(other, Integer) and not isinstance(other, bool):
        return _float53_rdivmod(self, other)[0]
    return Integer(math.floor(_round53(_round53(a) * _round53(1 / z))))


def _float53_rmod(self, other):
    # (other % self, as SymPy's Float.__mod__ for a Float (0.0 when the rounded quotient is an integer) and
    # Rational.__mod__ for an integer or a rational (the exact remainder, rounded))
    import math
    if isinstance(other, float) and not _finite(other):
        # (an infinite or NaN dividend: SymPy's nan, as Number.__divmod__ guards for divmod)
        return Float(float("nan"))
    o = _float53_operand(other)
    if o is None:
        _float53_refused(self)
    kind, a = o
    z = self._exact
    if kind == "float" and _round53(a / z).denominator == 1:
        return Float(0.0)
    r = _round53(a - math.floor(a / z) * z)
    if r == 0:
        # (a Python int's goes through mpmath, whose zero is SymPy's Zero; a SymPy number's is the Float 0.0)
        return Integer(0) if type(other) is int else Float(0.0)
    return _float53_from(r)


def _float53_rdivmod(self, other):
    # (divmod(other, self), ported from SymPy's Number.__divmod__ as divmod is: the quotient exact for a number
    # that is no Float, rounded for a Float; r = other - self*w; r equal to self carries one more to w)
    import math
    if isinstance(other, float) and not _finite(other):
        # (an infinite or NaN dividend: SymPy's nan, as Number.__divmod__ guards for divmod)
        return (Float(float("nan")), Float(float("nan")))
    o = _float53_operand(other)
    if o is None:
        _float53_refused(self)
    kind, a = o
    z = self._exact
    rat = _round53(a / z) if kind == "float" else a / z
    w = math.trunc(rat) if rat >= 0 else math.trunc(rat) - 1
    if kind == "rational" and w == 0:
        # (other - self*0 is the rational itself there, and a rational never equals a Float: no carry)
        r = _round53(a)
        return (Integer(0), Float(0.0) if r == 0 else _float53_from(r))
    t = _round53(z * w)
    r = _round53((a if kind == "float" else _round53(a)) - t)
    if r == z:
        w, r = w + 1, 0
    return (Integer(w), Float(0.0) if r == 0 else _float53_from(r))


_Float53.__rfloordiv__ = _float53_rfloordiv
_Float53.__rmod__ = _float53_rmod
_Float53.__rdivmod__ = _float53_rdivmod
_Float53.__floordiv__ = _float53_floordiv
_Float53.__mod__ = _float53_mod
_Float53.__divmod__ = _float53_divmod
_Float53.__round__ = _float53_round
_Float53.__trunc__ = lambda self: 0
_Float53.__floor__ = lambda self: 0 if self._exact > 0 else -1
_Float53.__ceil__ = lambda self: 1 if self._exact > 0 else 0


def _sci15(r):
    """A nonzero Fraction as SymPy prints a Float in exponent form: 15
    significant digits of its exact value, rounded half to even."""
    from fractions import Fraction
    a = abs(r)
    e = _mag10(a) - 1
    d = round(a / Fraction(10) ** (e - 14))
    if d == 10 ** 15:
        d, e = d // 10, e + 1
    t = str(d)
    return "%s%s.%se%+d" % ("-" if r < 0 else "", t[0], t[1:], e)


def _round53(f, bits=53):
    """A Fraction rounded to 53 significant bits (or bits), to nearest with
    ties to even, with no bound on its exponent (mpmath's rounding of a
    Float)."""
    from fractions import Fraction
    if f == 0:
        return f
    a = abs(f)
    e = a.numerator.bit_length() - a.denominator.bit_length()
    if Fraction(2) ** e > a:
        e -= 1
    scale = Fraction(2) ** (bits - 1 - e)
    q, r = divmod(a.numerator * scale.numerator, a.denominator * scale.denominator)
    d = a.denominator * scale.denominator
    if 2 * r > d or (2 * r == d and q % 2):
        q += 1
    return (q / scale) if f > 0 else -(q / scale)


def _finite(x):
    return x is not _NAN and x == x and abs(x) != float("inf")


_EXACT53 = {"__add__": lambda a, b: a + b, "__radd__": lambda a, b: b + a, "__sub__": lambda a, b: a - b,
            "__rsub__": lambda a, b: b - a, "__mul__": lambda a, b: a * b, "__rmul__": lambda a, b: b * a,
            "__truediv__": lambda a, b: a / b, "__rtruediv__": lambda a, b: b * _round53(1 / a)}
# (x / f for a Float f is x times 1/f rounded to 53 bits, as SymPy's Float.__rtruediv__ computes it; f / x is one
# rounded division)


def _with_float53(name, a, b):
    """SymPy's 53-bit result of x op f, x a number that is no Float (an
    integer or rational, a) and f a Float (b), for an operation as written on
    x ("__add__" is x + f, "__rtruediv__" is f / x): x rounded to 53 bits,
    x / f as x times 1/f rounded, f / x one rounded division."""
    a = _round53(a)
    if name == "__truediv__":
        return _round53(a * _round53(1 / b))
    if name == "__rtruediv__":
        return _round53(b / a)
    return _round53(_EXACT53[name](a, b))


def _float_op(name):
    f = getattr(float, name)

    def op(self, other):
        if hasattr(other, "dtype") and getattr(other, "shape", None) == ():
            # (a NumPy number: a float32 refused, as by _number, though Sagebrush's is a float subclass)
            other = _number(other)
        if (name == "__mod__" and isinstance(other, int) and not isinstance(other, bool) and other == 0
                and 0 < float(self) < 0.5):
            return self  # (mpmath's mpf_mod: a positive dividend below 1/2 modulo an integer 0 is itself, as SymPy's)
        if isinstance(other, (int, float)):
            if name == "__pow__" and isinstance(other, int) and not isinstance(other, bool) and other == 0:
                return Integer(1)  # (an exact 0 power is exact, as SymPy's: Float(2.5)**0 is 1, **0.0 is 1.0)
            if (name in _EXACT53 and isinstance(other, int) and not isinstance(other, bool) and _finite(float(self))
                    and abs(other) > 1 << 1023):
                # (an integer past a double: SymPy rounds it to 53 bits, 2**1024 / Float(2.0**1023) is 2.0)
                b = _float53_value(other)
                if not (b == 0 and "truediv" in name) and not (name == "__rtruediv__" and float(self) == 0):
                    return _float53_from(_round53(_EXACT53[name](_float53_value(float(self)), b)))
            r = f(float(self), other)
            if r is NotImplemented:
                return r
            if isinstance(r, complex):
                # (Float(-4)**0.5, (-4)**Float(0.5): SymPy's 2.0*I)
                raise _complex_refused(r)
            # (a double result below twice the smallest normal may differ from SymPy's 53 bits: a value just under
            # 2**-1022 rounds up to it as a double, not in SymPy; recomputed exactly)
            normal = 4.450147717014403e-308 <= abs(r) <= 1.7976931348623157e308
            if (name in _EXACT53 and (name == "__rtruediv__" or not normal) and _finite(float(self))
                    and _finite(float(other)) and not (name == "__rtruediv__" and float(self) == 0)):
                # (a result below a float's normal range, or past it, where SymPy's 53-bit Float differs from the
                # double: computed exactly, rounded to 53 bits; a 0 from underflow is no 0 there)
                a, b = _float53_value(float(self)), _float53_value(other)
                if b is not None and not (b == 0 and "truediv" in name):
                    return _float53_from(_round53(_EXACT53[name](a, b)))
            return Integer(0) if r == 0 else Float(r)
        if name == "__truediv__" and isinstance(other, Expr) and not other._e.variables() and other._e.is_numeric():
            q = _frac(other._e)
            if q and float(self) == float(self) and abs(float(self)) != float("inf"):
                # (a Float over a rational divides by the rational rounded to 53 bits, the quotient rounded to 53
                # bits with no bound on its exponent, as SymPy's Float division: Float(0.3) / Rational(1, 5) is
                # 1.4999999999999998; SymPy's other mixed operations are exact.  A quotient a float can't hold, past
                # its range or a subnormal needing more bits than it has, is refused)
                from fractions import Fraction
                r = _round53(Fraction(float(self)) / _round53(q))
                if r == 0:
                    return Integer(0)
                x = float(r) if abs(r) <= Fraction(1.7976931348623157e308) else None
                if x is None:
                    raise NotImplementedError("Float division with a result of %s, past a float's range, is not "
                                              "part of Sagebrush's sympy, which covers %s" % (_sci15(r), _COVERED))
                # (a subnormal quotient with more bits than a float holds keeps SymPy's 53-bit value)
                return Float(x) if Fraction(x) == r else _Float53(r)
        return NotImplemented
    op.__name__ = name
    return op


for _n in ("__add__", "__radd__", "__sub__", "__rsub__", "__mul__", "__rmul__", "__truediv__",
           "__rtruediv__", "__pow__", "__rpow__", "__mod__", "__rmod__", "__floordiv__", "__rfloordiv__"):
    setattr(Float, _n, _float_op(_n))
del _n


def _array_scalar(x):
    """The number in a 0-d NumPy array, which NumPy computes with as a scalar;
    any other x itself."""
    if hasattr(x, "dtype") and getattr(x, "shape", None) == ():
        v = _number(x)
        return x if v is None else v
    return x


def _mod_power(b, x, m):
    """pow(b, x, m) as SymPy's: of three integers the modular power, with the
    inverse modulo m for a negative x; where there is none (pow(2, -1, 4)) and
    for other exact numbers it is b**x % m.  SymPy's Mod of Floats, which
    rounds its quotient, is refused."""
    from fractions import Fraction
    given = [_array_scalar(v) for v in (b, x, m)]
    if any(_isnan(v) for v in given) and not any(isinstance(v, (bool, str)) or v is None for v in given):
        if not _isnan(given[2]) and given[2] == 0:
            raise ZeroDivisionError("pow() with a modulus of 0")
        if _isnan(given[1]) or _isnan(given[2]) or _NAN ** given[1] is _NAN:
            return _NAN
        return _mod_power(Integer(1), 1, m)  # (nan**0)
    if any(isinstance(v, bool) or isinstance(v, str) or _engine(v) is None for v in given):
        raise TypeError("unsupported operand type(s) for pow(): %s" % ", ".join(repr(type(v).__name__) for v in (b, x, m)))
    exact = [int(v) if isinstance(v, int) else None for v in given]
    if None not in exact and exact[2] != 0 and (exact[1] >= 0 or exact[0] != 0):
        i, j, k = exact
        if j >= 0:
            return Integer(pow(i, j, k))
        if abs(k) != 1:
            try:
                return Integer(pow(pow(i, -j, k), -1, k))
            except ValueError:
                pass
    if not any(isinstance(v, (float, _EvalFloat)) for v in given):
        b, x, m = [_sympify(v) for v in given]
        q = _exact_value(m)
        if q == 0:
            raise ZeroDivisionError("pow() with a modulus of 0")
        r = _exact_value(b ** x) if _exact_value(b) != 0 or _exact_value(x) is not None and _exact_value(x) >= 0 else None
        if isinstance(r, (int, Fraction)) and isinstance(q, (int, Fraction)):
            r = Fraction(r) % Fraction(q)
            return Integer(r.numerator) if r.denominator == 1 else Rational(r.numerator, r.denominator)
    raise _not_covered("pow(%s, %s, %s), SymPy's Mod," % tuple(given))


class Integer(int):
    """An integer, as SymPy's Integer: an exact quotient of two is a rational."""

    __slots__ = ()
    evalf = n = _evalf

    def __repr__(self):
        return int.__repr__(self)

    __str__ = __repr__

    def _repr_latex_(self):
        return "$\\displaystyle %d$" % self

    @property
    def p(self):
        # (its numerator and denominator as Python ints, as SymPy's Integer, a Rational there)
        return int(self)

    @property
    def q(self):
        return 1

    def subs(self, *args):
        # (a number is replaced too, as SymPy's: Matrix([2, X]).subs(2, 5) has 5)
        return _wrap(*_subs_all(_E.SR(int(self)), args))

    def expand(self, **hints):
        return expand(self, **hints)

    def diff(self, *symbols):
        return diff(self, *symbols)

    @property
    def free_symbols(self):
        return set()

    def _fact(self, name):
        if name in ("integer", "rational"):
            return True
        if name in ("even", "odd"):
            return int(self) % 2 == (name == "odd")
        return _sign_fact(name, (self > 0) - (self < 0))

    def __neg__(self):
        return Integer(-int(self))

    def __pos__(self):
        return self

    def __abs__(self):
        return Integer(abs(int(self)))

    def __trunc__(self):
        return self

    def __round__(self, n=None):
        # (an Integer rounds to an Integer, as SymPy's: round(Integer(17), -1) is 20)
        return Integer(round(int(self), _ndigits(n) or 0))

    def __truediv__(self, other):
        if other is not (other := _array_scalar(other)) and other == 0:
            if self == 0:
                return Float(float("nan"))
            raise _not_covered("division by zero (SymPy's zoo)")
        if isinstance(other, int):
            return _wrap(_E.SR(int(self)) / int(other))
        if self == 0 and isinstance(other, float) and _finite(other) and other != 0:
            return self
        return NotImplemented if isinstance(other, Expr) else _sympify(int(self) / other)

    def __rtruediv__(self, other):
        other = _array_scalar(other)
        if isinstance(other, int):
            return _wrap(_E.SR(int(other)) / int(self))
        return _sympify(other / int(self))


def _int_op(name):
    f = getattr(int, name)

    def op(self, other):
        if isinstance(other, _Float53):
            return NotImplemented  # (its reflected operation: SymPy's 53-bit arithmetic)
        if other is _NAN:
            return _NAN
        if hasattr(other, "dtype") and getattr(other, "shape", None) == ():
            other = _number(other)
        if isinstance(other, bool) or not isinstance(other, (int, float)):
            if isinstance(other, bool):
                other = int(other)
            else:
                return NotImplemented
        if isinstance(other, float):
            if name in ("__mod__", "__floordiv__") and abs(int(self)) > 1 << 1023 and _finite(other) and other != 0:
                # (an integer past a double with a Float, as SymPy: % by Rational.__mod__, the exact remainder rounded;
                # // by Number.__divmod__'s quotient of the exact values; Integer(2**1024) % Float(3) is 1.0)
                import math
                from fractions import Fraction
                a, b = Fraction(int(self)), Fraction(other)
                if name == "__floordiv__":
                    # (w floored, then r = self - other*w in Float arithmetic: r equal to other carries one more,
                    # Integer(2**1023 + 1) // Float(-2.0**1023) is -1)
                    w = math.floor(a / b)
                    if _round53(_round53(a) - _round53(b * _round53(Fraction(w)))) == b:
                        w += 1
                    return Integer(w)
                r = _round53(a - math.floor(a / b) * b)
                return Float(0.0) if r == 0 else _float53_from(r)
            try:
                r = getattr(float, name)(float(self), other)
            except OverflowError:
                r = float("inf") if other == other else other
            if isinstance(r, complex):
                # (Integer(-4)**0.5: SymPy's 2.0*I)
                raise _complex_refused(r)
            if (name in _EXACT53 and _finite(other)
                    and (name == "__truediv__" or not 4.450147717014403e-308 <= abs(r) <= 1.7976931348623157e308)
                    and not (other == 0 and name == "__truediv__") and not (int(self) == 0 and name == "__rtruediv__")):
                # (past or near the edge of a double's normal range, SymPy's 53-bit result: Integer(2) *
                # Float(1.7e308) is past a float's range, refused, not oo)
                from fractions import Fraction
                return _float53_from(_with_float53(name, Fraction(int(self)), Fraction(other)))
            return Integer(0) if r == 0 else Float(r)
        if name in ("__pow__", "__rpow__"):
            b, x = (int(self), other) if name == "__pow__" else (other, int(self))
            if x < 0 and b != 0:
                # (an integer to a negative integer power is exact, as SymPy's: Integer(3)**-2 is 1/9)
                return _wrap(_E.SR(b) ** x)
        r = f(int(self), other)
        return r if r is NotImplemented else sympify(r)
    op.__name__ = name
    return op


for _n in ("__add__", "__radd__", "__sub__", "__rsub__", "__mul__", "__rmul__", "__pow__", "__rpow__",
           "__mod__", "__rmod__", "__floordiv__", "__rfloordiv__"):
    setattr(Integer, _n, _int_op(_n))
del _n


def _no_reflected(b, x):
    # (pow(3, Integer(2), 5) is a TypeError in SymPy: only the base's own power takes a modulus)
    return TypeError("unsupported operand type(s) for pow(): %r and %r with a modulus" % (type(b).__name__, type(x).__name__))


def _with_modulus(power):
    def __pow__(self, other, mod=None):
        if mod is not None:
            return _mod_power(self, other, mod)
        return _NAN if _isnan(_array_scalar(other)) else power(self, other)
    return __pow__


def _no_modulus(power):
    def __rpow__(self, other, mod=None):
        if mod is not None:
            raise _no_reflected(other, self)
        return _NAN if _isnan(_array_scalar(other)) and not (isinstance(self, int) and self == 0) else power(self, other)
    return __rpow__


for _c in (Integer, Float, _Float53):
    _c.__pow__, _c.__rpow__ = _with_modulus(_c.__pow__), _no_modulus(_c.__rpow__)


def _with_infinity(name, power):
    """The operation name of a finite number, with an infinite float the
    infinity's own."""
    mirror = "__" + name[3:] if name.startswith("__r") else "__r" + name[2:]

    def op(self, other, *mod, **named):
        if _is_inf(other) and not _is_inf(self) and all(m is None for m in mod + tuple(named.values())):
            return getattr(Float(other), mirror)(self)
        return power(self, other, *mod, **named)
    op.__name__ = name
    return op


for _n in ("add", "sub", "mul", "truediv", "floordiv", "mod", "divmod", "pow"):
    for _n in ("__%s__" % _n, "__r%s__" % _n):
        for _c in (_Float53, Float, Integer):
            setattr(_c, _n, _with_infinity(_n, getattr(_c, _n)))
del _c, _n


def _number(x):
    """A Python number for an argument of an operation, or None."""
    if isinstance(x, _Float53):
        _float53_refused(x)
    if isinstance(x, bool):
        return int(x)
    k = getattr(getattr(x, "dtype", None), "kind", None)
    if k is None and isinstance(x, (int, float)):
        return x
    if k in ("i", "u"):
        return int(x)
    if k == "f":
        # (a float32 or float16 is a Float of that precision in SymPy, computed and printed at it:
        # (X + 1).subs(X, np.float32(2**24)) is 16777216.0 there, which isn't here)
        if x.dtype.itemsize != 8:
            raise NotImplementedError("a NumPy %s is not part of Sagebrush's sympy, which takes float64 numbers "
                                      "(SymPy computes with it at its own precision)" % x.dtype.name)
        return float(x)
    return None


def _engine(x):
    """The engine value of an operand, or None."""
    if isinstance(x, Expr):
        return x._e
    # Exact quotients in Sage mode, including coefficients of function calls.
    if isinstance(x, _E._Fraction):
        return _E.SR(x)
    v = _number(x)
    if v is None:
        return None
    return _E.SR(float(v) if isinstance(v, float) else v)


def _mag10(a):
    """The i with 0.1 <= a/10**i < 1, for a positive Fraction."""
    from fractions import Fraction
    # (from the bit lengths, within a step or two, so a tiny or huge a costs a few powers, not one per digit)
    i = int((a.numerator.bit_length() - a.denominator.bit_length()) * 0.30102999566398120)
    while a < Fraction(10) ** (i - 1):
        i -= 1
    while a >= Fraction(10) ** i:
        i += 1
    return i


def _ndigits(n):
    """round's digits as SymPy checks them: None or an integer, not a bool."""
    if n is not None and (isinstance(n, bool) or not isinstance(n, int)):
        raise ValueError("%s is not an integer" % (n,))
    return None if n is None else int(n)


def _round_rational(f, n, approx=None):
    """round(r, n) of a rational r = f, as SymPy 1.14's Expr.round gives it
    (after SymPy 1.14.0's sympy/core/expr.py, BSD 3-Clause): an Integer for
    n None; else a Float of mag(r) + n significant digits, or of 15 when the
    result is a whole number.  approx, when given, is the number f is the
    float value of."""
    from fractions import Fraction
    p = _ndigits(n) or 0
    if f == 0:
        return Integer(0) if n is None else Float(0.0)
    mag = _mag10(abs(f))
    allow = mag + p
    t = abs(f) * Fraction(10) ** p
    d = abs(t - t.numerator // t.denominator - Fraction(1, 2))
    # (SymPy rounds r to 16 significant digits first and its exact-half test never holds there, so near a half at
    # the rounding digit, or exactly at one in the 15th digit, its answer isn't the exact one: round of
    # 1/2 + 10**-20 is 0 in SymPy; refused, as is a result of more digits than a float prints)
    # (a float value, approx, is within about 1e-16 of the number: a half or a power of ten that close is refused)
    near_ten = approx is not None and min(abs(abs(f) - Fraction(10) ** (mag - 1)),
                                          abs(Fraction(10) ** mag - abs(f))) * 10 ** 13 <= abs(f)
    shown = f if approx is None else approx
    if allow > 15 or (0 < d and d * 10 ** 13 <= t) or (d == 0 and (allow >= 15 or approx is not None)) or near_ten:
        raise NotImplementedError("round of %s to %s digits, which SymPy computes to 16 significant digits, is not "
                                  "part of Sagebrush's sympy, which covers %s" % (shown, p, _COVERED))
    rv = Fraction(round(f, p))
    if rv and not 2.2250738585072014e-308 <= abs(rv) <= 1.7976931348623157e308:
        # (a result beyond a float's normal range: SymPy's Float of 1.e-325, which a float can't hold)
        raise NotImplementedError("round of %s to %s digits (a number beyond a float's range) is not part of "
                                  "Sagebrush's sympy, which covers %s" % (shown, p, _COVERED))
    if rv.denominator == 1:
        return Integer(int(rv)) if n is None else Float(float(rv))
    if not allow and rv > f:
        allow += 1
    if allow <= 0:
        # (a negative number rounding to -10**-n at its first digit: SymPy's Float of no digits, -0.e-2)
        raise NotImplementedError("round of %s to %s digits is not part of Sagebrush's sympy, which covers %s"
                                  % (shown, p, _COVERED))
    # The precision is significant digits, even for a scientific display.
    return Float(Rational(rv.numerator, rv.denominator), allow)


def _engine_number(e):
    """The engine's own reading of numeric expression e, without the Sage layer: an int, an (n, d) pair for a
    rational, a float for an RDF or RR float; None for anything else, whose Python value pyobject() builds.  (A
    rational's pyobject() is a Sage Integer or Rational, which imports sage_all and with it _sage_poly and the rest
    of the Sage layer: about 0.75 s in a fresh kernel on its first polynomial, #8522.)"""
    r = _E._call("number", e._s)
    if r[0] == "q":
        p, q = r[1].split("/")
        return int(p) if q == "1" else (int(p), int(q))
    if r[0] == "f" and r[3:4] in (["RDF"], ["RR"], []):
        return float(r[1])
    return None


def _wrap(e, kinds=None, keep=True):
    """A SymPy value for engine expression e: an Integer, Rational or Float
    when it is a number, an Expr otherwise (whose symbols have the assumptions
    kinds; e is in _norm's form)."""
    if e._s in _BOOLEAN_ATOMS:
        return _BOOLEAN_ATOMS[e._s]
    if _ZERO_POWER[0] in e._s or _ZERO_POWER[1] in e._s:
        e = _zero_powers(e, keep)
    if e.is_numeric():
        k = _engine_number(e)
        if isinstance(k, int):
            return Integer(k)
        if isinstance(k, float):
            return Integer(0) if k == 0 else Float(k)
        if k is not None:
            return _rational(e)  # (a rational, never complex: a Rational, as SymPy's, with p and q)
        try:
            v = e.pyobject()
        except TypeError:
            v = None
        if isinstance(v, int):
            return Integer(v)
        name = type(v).__name__
        if name.startswith("Complex") and v.imag() == 0:
            if v.real() == 0:
                return Integer(0)  # (cancelled to zero: 0, as every other zero here, #5726)
            # (a complex value with no imaginary part, 2*I - 2*I + 0.5: no complex number, kept as the engine's
            # value, as before, which prints 0.500000000000000 and keeps its own range and rounding checks)
            return Expr(e)
        if name in ("RealNumber", "RealNumberMP", "RealDoubleElement") or isinstance(v, float):
            return Integer(0) if float(v) == 0 else Float(float(v))
        odd = _odd_number(e)
        if odd is not None:
            if odd == "nan":
                return _NAN
            raise _complex_refused(e)
        if v is not None and _frac(e) is not None:
            # (an exact rational number is a Rational, as SymPy's: Integer(1) / 3 has p and q)
            return _rational(e)
    else:
        odd = _odd_number(e)
        if odd is not None:
            if odd == "nan":
                return _NAN
            raise _complex_refused(e)
    return Expr(e, kinds)


def _float_order(value, expr, op):
    """SymPy's Float compares a rational exactly and a numeric expression
    at the Float's own precision. A number symbol such as pi compares
    itself to the Float instead."""
    if expr._e._s == _E.pi._s or expr._e.is_numeric() or expr._e.variables():
        return expr._order(value, lambda b, a: op(a, b))
    from mpmath import libmp as mp
    prec = getattr(value, "_prec", 53)
    return op(_exact_value(value), _round53(_exact_value(expr.evalf(mp.prec_to_dps(prec))), prec))


def _exact_value(x):
    """x as an exact number for a comparison (a Fraction, the binary value of
    a float exactly), None for a symbolic expression, NotImplemented for
    anything else."""
    from fractions import Fraction

    def exact(v):
        # (a NaN compares as SymPy's and Python's do, a TypeError; an infinity as itself, above every number)
        if _isnan(v):
            raise TypeError("Invalid NaN comparison")
        return v if isinstance(v, float) and abs(v) == float("inf") else Fraction(v)
    if isinstance(x, (_Float53, _EvalFloat)):
        return x._exact
    if isinstance(x, Expr):
        e = x._e
        if not e.variables() and e.is_numeric():
            f = _frac(e)
            return f if f is not None else exact(float(e))
        return None
    v = _number(x)
    if v is None:
        return NotImplemented
    return exact(v)


# The names SymPy 1.14's sympify reads as a constant, function or class (I, E, pi,
# gamma, sqrt, Matrix, ...), not a Symbol: a string naming one is refused, not read as a symbol.
_RESERVED = frozenset("""
Abs AccumBounds Add Adjoint AlgebraicField AlgebraicNumber And AppliedPredicate Array AssumptionsContext
Atom AtomicExpr BasePolynomialError Basic BlockDiagMatrix BlockMatrix CC CRootOf Catalan Chi Ci Circle
CoercionFailed Complement ComplexField ComplexRegion ComplexRootOf Complexes ComputationFailed
ConditionSet Contains CosineTransform Curve DeferredVector DenseNDimArray Derivative Determinant
DiagMatrix DiagonalMatrix DiagonalOf Dict DiracDelta DisjointUnion Domain DomainError DotProduct Dummy E
E1 EPath EX EXRAW Ei Eijk Ellipse EmptySequence EmptySet Eq Equality Equivalent EulerGamma
EvaluationFailed ExactQuotientFailed Expr ExpressionDomain ExtraneousFactors FF FF_gmpy FF_python
FallingFactorial FiniteField FiniteSet FlagError Float FourierTransform FractionField Function
FunctionClass FunctionMatrix GF GMPYFiniteField GMPYIntegerRing GMPYRationalField Ge GeneratorsError
GeneratorsNeeded GeometryError GoldenRatio GramSchmidt GreaterThan GroebnerBasis Gt HadamardPower
HadamardProduct HankelTransform Heaviside HeuristicGCDFailed HomomorphismFailed I ITE Id Identity Idx
ImageSet ImmutableDenseMatrix ImmutableDenseNDimArray ImmutableMatrix ImmutableSparseMatrix
ImmutableSparseNDimArray Implies Indexed IndexedBase Integer IntegerRing Integers Integral Intersection
Interval Inverse InverseCosineTransform InverseFourierTransform InverseHankelTransform
InverseLaplaceTransform InverseMellinTransform InverseSineTransform IsomorphismFailed KroneckerDelta
KroneckerProduct LC LM LT Lambda LambertW LaplaceTransform Le LessThan LeviCivita Li Limit Line Line2D
Line3D Lt MatAdd MatMul MatPow Matrix MatrixBase MatrixExpr MatrixPermute MatrixSlice MatrixSymbol Max
MellinTransform Min Mod Monomial Mul MultivariatePolynomialError MutableDenseMatrix MutableDenseNDimArray
MutableMatrix MutableSparseMatrix MutableSparseNDimArray N NDimArray Nand Naturals Naturals0 Ne
NonSquareMatrixError Nor Not NotAlgebraic NotInvertible NotReversible Number NumberSymbol O OmegaPower
OneMatrix OperationNotSupported OptionError Options Or Order Ordinal POSform Parabola Permanent
PermutationMatrix Piecewise Plane Point Point2D Point3D PoleError PolificationFailed Poly Polygon
PolynomialDivisionFailed PolynomialError PolynomialRing Pow PowerSet PrecisionExhausted Predicate Product
ProductSet PurePoly PythonFiniteField PythonIntegerRing PythonRational Q QQ QQ_I QQ_gmpy QQ_python
Quaternion RR Range Rational RationalField Rationals Ray Ray2D Ray3D RealField RealNumber Reals
RefinementFailed RegularPolygon Rel Rem RisingFactorial RootOf RootSum S SOPform Segment Segment2D
Segment3D SeqAdd SeqFormula SeqMul SeqPer Set ShapeError Shi Si Sieve SineTransform SingularityFunction
SparseMatrix SparseNDimArray StrPrinter StrictGreaterThan StrictLessThan Subs Sum Symbol
SymmetricDifference SympifyError TableForm Trace Transpose Triangle TribonacciConstant Tuple Unequality
UnevaluatedExpr UnificationFailed Union UnivariatePolynomialError UniversalSet Wild WildFunction Xor Ynm
Ynm_c ZZ ZZ_I ZZ_gmpy ZZ_python ZeroMatrix Znm abundance acos acosh acot acoth acsc acsch adjoint airyai
airyaiprime airybi airybiprime all_roots andre apart apart_list appellf1 apply_finite_diff approximants
are_similar arg arity asec asech asin asinh ask assemble_partfrac_list assoc_laguerre assoc_legendre
assuming atan atan2 atanh banded bell bernoulli besseli besselj besselk besselsimp bessely beta betainc
betainc_regularized binomial binomial_coefficients binomial_coefficients_list block_collapse blockcut
bool_map bottom_up bspline_basis bspline_basis_set cacheit cancel capture carmichael cartes casoratian
catalan cbrt ccode ceiling centroid chebyshevt chebyshevt_poly chebyshevt_root chebyshevu chebyshevu_poly
chebyshevu_root check_assumptions checkodesol checkpdesol checksol classify_ode classify_pde
closest_points cofactors collect collect_const combsimp comp compose composite compositepi conjugate
construct_domain content continued_fraction continued_fraction_convergents continued_fraction_iterator
continued_fraction_periodic continued_fraction_reduce convex_hull convolution cos cosh cosine_transform
cot coth count_ops count_roots covering_product csc csch cse cxxcode cycle_length cyclotomic_poly
decompogen decompose default_sort_key deg degree degree_list denom derive_by_array det det_quick diag
diagonalize_vector dict_merge diff difference_delta differentiate_finite digamma diophantine dirichlet_eta
discrete_log discriminant div divisor_count divisor_sigma divisors doctest dotprint dsolve
egyptian_fraction elliptic_e elliptic_f elliptic_k elliptic_pi epath erf erf2 erf2inv erfc erfcinv erfi
erfinv euler euler_equations evaluate exp exp_polar expand expand_complex expand_func expand_log
expand_mul expand_multinomial expand_power_base expand_power_exp expand_trig expint exptrigsimp exquo eye
factor factor_list factor_nc factor_system factor_terms factorial factorial2 factorint factorrat
failing_assumptions false farthest_points fcode ff fft fibonacci field field_isomorphism filldedent
finite_diff_weights flatten floor fourier_series fourier_transform fps frac fraction fresnelc fresnels fu
fwht galois_group gamma gammasimp gcd gcd_list gcd_terms gcdex gegenbauer genocchi
get_contraction_structure get_indices gff gff_list glsl_code grevlex grlex groebner ground_roots group
gruntz hadamard_product half_gcdex hankel1 hankel2 hankel_transform harmonic has_dups has_variety hermite
hermite_poly hermite_prob hermite_prob_poly hessian hn1 hn2 homogeneous_order horner hyper hyperexpand
hypersimilar hypersimp idiff ifft ifwht igcd igrevlex igrlex ilcm ilex im imageset init_printing
init_session integer_log integer_nthroot integrate interactive_traversal interpolate interpolating_poly
interpolating_spline intersecting_product intersection intervals intt inv_quick inverse_cosine_transform
inverse_fourier_transform inverse_hankel_transform inverse_laplace_transform inverse_mellin_transform
inverse_mobius_transform inverse_sine_transform invert is_abundant is_amicable is_carmichael is_convex
is_decreasing is_deficient is_increasing is_mersenne_prime is_monotonic is_nthpow_residue is_perfect
is_primitive_root is_quad_residue is_strictly_decreasing is_strictly_increasing is_zero_dimensional
isolate isprime itermonomials jacobi jacobi_normalized jacobi_poly jacobi_symbol jn jn_zeros jordan_cell
jscode julia_code kronecker_product kronecker_symbol kroneckersimp laguerre laguerre_poly lambdify
laplace_correspondence laplace_initial_conds laplace_transform latex lcm lcm_list legendre legendre_poly
legendre_symbol lerchphi lex li limit limit_seq line_integrate linear_eq_to_matrix linsolve list2numpy ln
log logcombine loggamma lowergamma lucas maple_code marcumq mathematica_code mathieuc mathieucprime
mathieus mathieusprime mathml matrix2numpy matrix_multiply_elementwise matrix_symbols maximum meijerg
mellin_transform memoize_property mersenne_prime_exponent minimal_polynomial minimum minpoly mobius
mobius_transform mod_inverse monic motzkin multigamma multiline_latex multinomial_coefficients
multiplicity n_order nan nextprime nfloat nonlinsolve not_empty_in npartitions nroots nsimplify nsolve
nth_power_roots_poly nthroot_mod ntt num_digits numbered_symbols numer octave_code ode_order ones oo ord0
ordered pager_print parallel_poly_from_expr parse_expr partition pde_separate pde_separate_add
pde_separate_mul pdiv pdsolve per perfect_power periodic_argument periodicity permutedims pexquo pi
piecewise_exclusive piecewise_fold plot plot_implicit plot_parametric polar_lift polarify pollard_pm1
pollard_rho poly poly_from_expr polygamma polylog posify postfixes postorder_traversal powdenest powsimp
pprint pprint_try_use_unicode pprint_use_unicode pquo prefixes prem preorder_traversal pretty pretty_print
preview prevprime prime prime_decomp prime_valuation primefactors primenu primeomega primepi primerange
primitive primitive_element primitive_root primorial principal_branch print_ccode print_fcode print_glsl
print_gtk print_jscode print_latex print_maple_code print_mathml print_python print_rcode print_tree prod
product proper_divisor_count proper_divisors public pycode python quadratic_congruence quadratic_residues
quo rad radsimp randMatrix random_poly randprime rational_interpolate ratsimp ratsimpmodprime rcode
rcollect re real_root real_roots reduce_abs_inequalities reduce_abs_inequality reduce_inequalities reduced
reduced_totient refine refine_root register_handler rem remove_handler reshape residue resultant rf
riemann_xi ring root rootof roots rot_axis1 rot_axis2 rot_axis3 rot_ccw_axis1 rot_ccw_axis2 rot_ccw_axis3
rot_givens rotations round_two rsolve rsolve_hyper rsolve_poly rsolve_ratio rust_code satisfiable sec sech
separatevars sequence series seterr sfield shape sift sign signsimp simplify simplify_logic sin sinc
sine_transform singularities singularityintegrate sinh smtlib_code solve solve_linear solve_linear_system
solve_linear_system_LU solve_poly_inequality solve_poly_system solve_rational_inequalities
solve_triangulated solve_undetermined_coeffs solve_univariate_inequality solveset sqf sqf_list sqf_norm
sqf_part sqrt sqrt_mod sqrt_mod_iter sqrtdenest srepr sring sstr sstrrepr stationary_points stieltjes
sturm subfactorial subresultants subsets substitution summation swinnerton_dyer_poly symarray symbols
symmetric_poly symmetrize sympify take tan tanh tensorcontraction tensordiagonal tensorproduct terms_gcd
test textplot threaded timed to_cnf to_dnf to_nnf to_number_field together topological_sort total_degree
totient trace trailing transpose tribonacci trigamma trigsimp true trunc unbranched_argument unflatten
unpolarify uppergamma use var variations vectorize vfield viete vring wronskian xfield xring xthreaded yn
zeros zeta zoo
""".split())


class SympifyError(ValueError):
    """A string sympify can't read, as SymPy's SympifyError."""


def _sympify_str(text, rational):
    """The SymPy value a string spells: numbers, names (symbols), + - * / **
    (^ as **, as SymPy reads it) and parentheses, read by a small parser,
    never evaluated as Python.  ** binds tighter than a sign on its left
    (-x**2 is -(x**2)) and groups to the right, as in Python."""
    import re
    src = text.strip().replace("^", "**")
    # (True, False and None on their own are Python's, as SymPy reads them; in an expression, refused below)
    if src in ("True", "False", "None"):
        return {"True": True, "False": False, "None": None}[src]
    toks = re.findall(r"\s*(?:(\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)|([A-Za-z_]\w*)|(\*\*|[-+*/(),]))", src)
    if "".join(n + w + o for n, w, o in toks) != re.sub(r"\s+", "", src) or not toks:
        raise SympifyError("Sympify of expression 'could not parse %r' failed" % text)
    pos = [0]

    def peek():
        return toks[pos[0]] if pos[0] < len(toks) else ("", "", "")

    def take():
        t = peek()
        pos[0] += 1
        return t

    def fail():
        raise SympifyError("Sympify of expression 'could not parse %r' failed" % text)

    def atom():
        num, name, op = take()
        if num:
            if re.fullmatch(r"\d+", num):
                return Integer(int(num))
            # (rational=True: a decimal as its text, so 0.1 is 1/10, as SymPy's)
            if rational:
                return Rational(num)
            # (SymPy's Float of a decimal keeps all its digits, and a value past a double's normal range: more than
            # 15 significant digits, 1.0000000000000001, or 1e-400 and 1e309, are refused, never rounded into a
            # double that compares differently)
            v = float(num)
            digits = re.sub(r"[eE].*", "", num).replace(".", "").lstrip("0")
            if len(digits) > 15 or (digits and not 2.2250738585072014e-308 <= abs(v) <= 1.7976931348623157e308):
                raise NotImplementedError("sympify of %s, a decimal with more digits than a float holds or past its "
                                          "range (SymPy's Float keeps them), is not part of Sagebrush's sympy, which "
                                          "covers %s" % (num, _COVERED))
            return Float(v)
        if name:
            if peek()[2] == "(" and name in _FN_ORDER:
                take()
                args = []
                while peek()[2] != ")":
                    args.append(add())
                    if peek()[2] != ",":
                        break
                    take()
                if take()[2] != ")":
                    fail()
                if name == "log" and len(args) not in (1, 2) or name != "log" and len(args) != 1:
                    raise TypeError("%s takes %s 1 argument (%d given)"
                                    % (name, "at least" if name == "log" else "exactly", len(args)))
                return log(*args) if name == "log" else _fn_call(name, args[0])
            if peek()[2] == "(":
                raise NotImplementedError("sympify of a function call (%s(...)) is not part of Sagebrush's sympy, "
                                          "which covers %s" % (name, _COVERED))
            if name in ("oo", "nan"):
                return oo if name == "oo" else _NAN
            if name in _RESERVED or name in ("True", "False", "None"):
                raise NotImplementedError("sympify of %r (a SymPy constant, function or class) is not part of "
                                          "Sagebrush's sympy, which covers %s" % (name, _COVERED))
            try:
                return Symbol(name)
            except ValueError:
                # (a Python keyword, as in 'import os': not an expression, SymPy's SympifyError)
                fail()
        if op == "(":
            v = add()
            if take()[2] != ")":
                fail()
            return v
        fail()

    def power():
        base = atom()
        if peek()[2] == "**":
            take()
            x = unary()
            if isinstance(base, int) and isinstance(x, int) and x < 0:
                # (an integer to a negative integer power is the exact rational, 3**-1 is 1/3, as SymPy's)
                if base == 0:
                    raise NotImplementedError("sympify of 0 to a negative power (SymPy's zoo) is not part of "
                                              "Sagebrush's sympy, which covers %s" % _COVERED)
                return _wrap(_E.SR(int(base)) ** int(x))
            return base ** x
        return base

    def unary():
        op = peek()[2]
        if op in ("-", "+"):
            take()
            v = unary()
            return -v if op == "-" else v
        return power()

    def mul():
        v = unary()
        while peek()[2] in ("*", "/"):
            op = take()[2]
            r = unary()
            v = v * r if op == "*" else v / r
        return v

    def add():
        v = mul()
        while peek()[2] in ("+", "-"):
            op = take()[2]
            r = mul()
            v = v + r if op == "+" else v - r
        return v

    v = add()
    if pos[0] != len(toks):
        fail()
    return sympify(v)


def sympify(x, rational=False):
    """x as a SymPy value (an Expr, an int or a Float); a string is read as
    an expression ("1/10" is the rational 1/10, "x**2 - 4" an expression in
    the symbol x), with rational=True reading its decimals exactly."""
    if isinstance(x, str):
        return _sympify_str(x, rational)
    if isinstance(x, (Expr, Float, Integer, _EvalFloat)):
        return x
    if _numpy_array(x):
        # (SymPy's sympify makes any NumPy array, a 0-d one too, an Array: sympify(np.array(3)) is no Integer)
        raise NotImplementedError("sympify of a NumPy array (SymPy's Array) is not part of Sagebrush's sympy, "
                                  "which covers %s" % _COVERED)
    return _sympify(x)


def _sympify(x):
    """x as a SymPy value, a 0-d NumPy array as its element (as SymPy's strict
    sympify reads an operand: X.subs(X, np.array(3)) is 3); a string is read
    as sympify reads one (z.subs(z, "3") is 3)."""
    if isinstance(x, str):
        return _sympify_str(x, False)
    if isinstance(x, (Expr, Float, Integer, _EvalFloat)):
        return x
    v = _number(x)
    if isinstance(v, float):
        return Float(v)
    if v is not None:
        return Integer(v)
    raise TypeError("sympify: %r is not a number or an expression" % (x,))


def _numpy_array(x):
    """Whether x is a NumPy array (of any dimension and dtype), by its type,
    NumPy's ndarray: a NumPy scalar (np.int64(3)) is none, and neither is a
    symbol that only carries such attributes.  numpy is never imported for it
    (a script named numpy.py would be)."""
    def numpy_ndarray(t):
        # (read from the class's own dict, past any metaclass, and its module as its own string value, not its
        # display; a class whose metadata can't be read at all is no NumPy array)
        try:
            name = type.__dict__["__name__"].__get__(t)
            if type(name) is not str or not str.__eq__(name, "ndarray"):
                return False
            d = type.__dict__["__dict__"].__get__(t)
            mod = d["__module__"] if "__module__" in d else type.__dict__["__module__"].__get__(t)
        except Exception:
            return False
        return type(mod) is str and str.split(mod, ".")[0] == "numpy"
    try:
        return any(numpy_ndarray(t) for t in type.__dict__["__mro__"].__get__(type(x)))
    except Exception:
        return False


def _complex_refused(e):
    # (a complex number, (X**0.5).subs(X, -4): SymPy's 2.0*I, and this subset has no I)
    return NotImplementedError("a complex number (in %s; SymPy's I) is not part of Sagebrush's sympy, which covers %s"
                               % (e, _COVERED))


def _odd_number(e):
    """"nan" when a number in engine expression e is a NaN, anywhere in it
    (the whole is then SymPy's nan); else "complex" when one is complex (a
    float one, or an exact one such as 2*I); else None."""
    found = None
    if e.is_numeric():
        # (the engine's own reading first: a rational or a real float is never complex, _engine_number)
        k = _engine_number(e)
        if k is not None:
            return "nan" if _isnan(k) else None
        try:
            v = e.pyobject()
        except TypeError:
            found = None if e.imag_part().is_zero() else "complex"
        else:
            if not type(v).__name__.startswith("Complex"):
                return None
            re, im = v.real(), v.imag()
            if abs(im) == float("inf"):
                return "complex"  # (oo*I)
            return "nan" if re != re or im != im else None if im == 0 else "complex"
    if e.operator() is not None:
        for o in e.operands():
            k = _odd_number(o)
            if k == "nan":
                return k
            found = found or k
    return found


def _symbol_names(names):
    """The names a symbols() string spells, whether it ends with a comma and
    whether a range made names, as SymPy 1.14's symbols splits it (ported from SymPy 1.14.0's
    sympy/core/symbol.py, BSD 3-Clause): commas, then spaces, \\, \\: and
    \\  for literal characters, and the ranges x:3 (x0, x1, x2), x1:4 and
    a:d (inclusive; an empty range gives no names and no tuple)."""
    import re
    import string
    from itertools import product
    marker = 0
    literals = []
    for splitter in ("\\,", "\\:", "\\ "):
        if splitter in names:
            while chr(marker) in names:
                marker += 1
            names = names.replace(splitter, chr(marker))
            literals.append((chr(marker), splitter[1:]))
            marker += 1

    def literal(n):
        for c, l in literals:
            n = n.replace(c, l)
        return n

    names = names.strip()
    as_seq = names.endswith(",")
    if as_seq:
        names = names[:-1].rstrip()
    if not names:
        raise ValueError("no symbols given")
    parts = [n.strip() for n in names.split(",")]
    if not all(parts):
        raise ValueError("missing symbol between commas")
    parts = [w for n in parts for w in n.split()]
    out, ranged = [], False
    for name in parts:
        if ":" not in name:
            out.append(literal(name))
            continue
        split = re.split("([0-9]*:[0-9]+|[a-zA-Z]?:[a-zA-Z])", name)
        # (one layer of parentheses around a range is dropped: x(1:3)y is x1y, x2y)
        for k in range(len(split) - 1):
            if k and ":" in split[k] and split[k] != ":" and split[k - 1].endswith("(") and split[k + 1].startswith(")"):
                split[k - 1] = split[k - 1][:-1]
                split[k + 1] = split[k + 1][1:]
        lists = []
        for piece in split:
            if ":" in piece:
                if piece.endswith(":"):
                    raise ValueError("missing end range")
                a, b = piece.split(":")
                if b[-1] in string.digits:
                    lists.append([str(c) for c in range(int(a) if a else 0, int(b))])
                else:
                    lists.append([string.ascii_letters[c] for c in range(string.ascii_letters.index(a or "a"),
                                                                           string.ascii_letters.index(b) + 1)])
                if not lists[-1]:
                    break
            else:
                lists.append([piece])
        else:
            ranged = True
            out.extend(literal("".join(t)) for t in product(*lists))
    return out, as_seq, ranged


def symbols(names, seq=None, **args):
    """Symbols from a string of names, as SymPy's symbols: one name gives a
    Symbol, several (or a trailing comma, a range, or seq=True) a tuple; a
    list, tuple, set or frozenset of strings gives one of the results."""
    _assumptions(args, "symbols")
    if not isinstance(names, str):
        out = [symbols(n, seq=seq, **args) for n in names]
        return type(names)(out) if isinstance(names, (list, tuple, set, frozenset)) else out
    found, as_seq, ranged = _symbol_names(names)
    result = tuple(Symbol(n, **args) for n in found)
    # (a single result is itself unless seq, a trailing comma or a range asks for a tuple, as SymPy's: seq=False
    # overrides the comma, "x," with seq=False is x, but not a range, "x:1" with seq=False is (x0,); "x:0, y" is
    # y and "x:0" is ())
    if not (ranged or (as_seq if seq is None else seq)) and len(result) <= 1:
        return result[0] if result else ()
    return result


# ---------------------------------------------------------------------------
# Expressions


_DEC = None


def _dec(f):
    """Fraction f as a Decimal of 60 digits, in a context of that precision
    with an exponent range past any Float's here, and the context."""
    global _DEC
    import decimal
    if _DEC is None:
        _DEC = decimal.Context(prec=60, Emax=10 ** 8, Emin=-10 ** 8)
    return _DEC.divide(decimal.Decimal(f.numerator), decimal.Decimal(f.denominator)), _DEC


def _mp_pow_int(s, n, bits=53):
    """Dyadic Fraction s to the integer n as mpmath's mpf_pow_int rounds it to
    bits (an exact power rounded, a negative n the reciprocal of the power at 5
    more bits); None for a power mpmath approximates (mantissa bits times n
    1000 or more)."""
    from fractions import Fraction
    n0 = n
    if n == 0:
        return Fraction(1)
    if n in (1, 2):
        return _round53(s ** n, bits)
    if n == -1:
        return _round53(1 / s, bits)
    if n < 0:
        inv = _mp_pow_int(s, -n, bits + 5)
        return None if inv is None else _round53(1 / inv, bits)
    man, exp = abs(s.numerator), 1 - s.denominator.bit_length()
    while man and not man & 1:
        man, exp = man >> 1, exp + 1
    if abs(exp + man.bit_length()) * n > 10 ** 5:
        return None  # (a power past any Float here)
    if man == 1 or man.bit_length() * n < 1000:
        return _round53(s ** n, bits)
    # (mpmath's binary powering at a working precision, each product and square truncated to it, then rounded:
    # SymPy's (1e-20)**20.0 is 9.99999999999999e-401)
    wp = bits + 4 * n.bit_length() + 4
    pm, pe = 1, 0
    while True:
        if n & 1:
            pm, pe = pm * man, pe + exp
            if pm.bit_length() > wp:
                d = pm.bit_length() - wp
                pm, pe = pm >> d, pe + d
            n -= 1
            if not n:
                break
        man, exp = man * man, exp + exp
        if man.bit_length() > wp:
            d = man.bit_length() - wp
            man, exp = man >> d, exp + d
        n //= 2
    r = _round53(Fraction(pm) * Fraction(2) ** pe, bits)
    return -r if s < 0 and n0 & 1 else r


def _mp_pow(s, x, bits=53):
    """Positive dyadic Fraction s (a Float's value) to the finite float x,
    rounded to bits as SymPy's Float power computes it (mpmath's mpf_pow,
    mpmath 1.3.0, BSD 3-Clause): an integer x exactly, x of a half by a square
    root at 10 more bits, any other as exp(x*log(s)), its log rounded to 10
    more bits; None for a power past any Float here."""
    from fractions import Fraction
    t = Fraction(x)
    if t.denominator == 1:
        return _mp_pow_int(s, int(t), bits)
    if t.denominator == 2:
        d, ctx = _dec(s)
        if t.numerator == 1:
            return _round53(Fraction(ctx.sqrt(d)), bits)
        r = _round53(Fraction(ctx.sqrt(d)), bits + 10)
        return _round53(1 / r, bits) if t.numerator == -1 else _mp_pow_int(r, t.numerator, bits)
    d, ctx = _dec(s)
    a = t * _round53(Fraction(ctx.ln(d)), bits + 10)
    if abs(a) > 2000:
        return None
    return _round53(Fraction(ctx.exp(_dec(a)[0])), bits)


def _float_power(q, x, exact=True):
    """Positive Fraction q to the finite float power x as SymPy computes it: q
    rounded to 53 bits and raised as a Float (an exact 1 stays 1).  A float
    when the power is in a float's normal range, else None."""
    if q == 1 and exact:
        return Integer(1)
    r = _mp_pow(_round53(q), x)
    if r is None or not 2.2250738585072014e-308 <= r <= 1.7976931348623157e308:
        return None
    return Float(float(r))


class Expr(object):
    """A symbolic expression."""

    __slots__ = ("_e", "_kinds")
    evalf = n = _evalf

    def __init__(self, e, kinds=None):
        self._e = e
        # (the assumptions of its symbols, name -> "positive" or "real", for roots, subs, diff and solve: the
        # engine keys symbols by name, so they travel with the expression, never with the name, and a plain r
        # stays plain however many real r there are (Codex review of #13899))
        self._kinds = kinds or {}

    def _bin(self, other, f, name=None):
        if isinstance(other, _Float53):
            return NotImplemented  # (its reflected operation: SymPy's 53-bit arithmetic)
        if _isnan(other):
            return _NAN
        o = _IMAGINARY_UNIT if other is _E.I else _engine(other)
        if o is None:
            return NotImplemented
        if name in ("__mul__", "__truediv__") and isinstance(other, Expr):
            # Combine positive exact radicals before an Add can cancel
            # them. A numerical near-zero need not be an exact zero.
            a, b = _radical(self._e), _radical(o)
            if a is not None and b is not None:
                return _wrap(_sr(f(a[0], b[0])) * _root(f(a[1], b[1])))
        if (name in _EXACT53 and isinstance(other, float) and _finite(other) and not self._e.variables()
                and self._e.is_numeric()):
            q = _frac(self._e)
            if q is not None:
                # (a rational with a Float, as SymPy computes it: the rational rounded to 53 bits, then the operation;
                # exact at every magnitude, Rational(1, 2**1030) / Float(2) is 4.34584737989688e-311, not 0)
                from fractions import Fraction
                if name == "__rtruediv__" and not isinstance(other, Float) and q != 0:
                    # (a Python float over a rational, as SymPy's Rational.__rtruediv__: the float times 1/q, the
                    # reciprocal of the exact rational rounded to 53 bits)
                    return _float53_from(_round53(Fraction(other) * _round53(1 / q)))
                if not (float(other) == 0 and name == "__truediv__") and not (q == 0 and name == "__rtruediv__"):
                    return _float53_from(_with_float53(name, q, Fraction(other)))
        kinds = _kinds_of(self, other)
        if _has_inf(self._e._s) or _has_inf(o._s):
            a, b = (o, self._e) if name.startswith("__r") else (self._e, o)
            if "div" in name:
                if _kind(b) == "num" and b.is_zero():
                    raise ZeroDivisionError("symbolic division by zero")
                b = _power(b, _E.SR(-1), kinds or {})
            elif "sub" in name:
                b = _oo_prod([_E.SR(-1), b], kinds)
            return _wrap((_oo_prod if "mul" in name or "div" in name else _oo_sum)([a, b], kinds), kinds)
        if "truediv" in (name or "") and "P{n" in (o if name == "__truediv__" else self._e)._s:
            # (18/18**(2/3): the engine's quotient would take the 18**(1/3) of it apart)
            a, b = (self._e, o) if name == "__truediv__" else (o, self._e)
            return _wrap(_tidy(_reduce_i(a * _power(b, _E.SR(-1), kinds or {})), kinds), kinds)
        # (a number times a power 0.0 stays where SymPy leaves it, 1 - X**0.0 and 2*(1 - X**0.0), and is the number in
        # any other sum or product, Y - X**0.0 and 2*X**0.0)
        ks = _kind(self._e), _kind(o)
        keep = "add" in ks if "mul" in (name or "") or "div" in (name or "") else "num" in ks and "add" not in ks
        return _wrap(_tidy(_reduce_i(f(self._e, o)), kinds), kinds, keep)

    def __add__(self, o):
        return self._bin(o, lambda a, b: a + b, "__add__")

    def __radd__(self, o):
        return self._bin(o, lambda a, b: b + a, "__radd__")

    def __sub__(self, o):
        return self._bin(o, lambda a, b: a - b, "__sub__")

    def __rsub__(self, o):
        return self._bin(o, lambda a, b: b - a, "__rsub__")

    def __mul__(self, o):
        return self._bin(o, lambda a, b: a * b, "__mul__")

    def __rmul__(self, o):
        return self._bin(o, lambda a, b: b * a, "__rmul__")

    def __truediv__(self, o):
        return self._bin(o, lambda a, b: a / b, "__truediv__")

    def __rtruediv__(self, o):
        return self._bin(o, lambda a, b: b / a, "__rtruediv__")

    def __pow__(self, o, mod=None):
        if mod is not None:
            return _mod_power(self, o, mod)
        if _isnan(o):
            return _NAN
        if isinstance(o, int) and "P{" not in self._e._s and "abs1" not in self._e._s and not _exps(self._e._s) \
                and not _has_inf(self._e._s):
            return _wrap(_reduce_i(self._e ** int(o)), self._kinds)
        x = None if isinstance(o, _Float53) else _number(o)
        if isinstance(x, float) and _finite(x) and x != 0 and not self._e.variables() and self._e.is_numeric():
            q = _frac(self._e)
            if q == 1:
                return Integer(1)
            r = _mp_pow(_round53(q), x) if q is not None and q > 0 else None
            if r is not None and r <= 1.7976931348623157e308:
                # (below a float's normal range too, SymPy's 53-bit Float: Rational(1, 2)**1075.0 is
                # 2.47032822920623e-324)
                return _float53_from(r)
        elif isinstance(x, float) and _finite(x) and x != 0 and _kind(self._e) == "pow":
            b, e1 = self._e.operands()
            if not self._e.variables():
                # A positive number to a Float power combines the exponents
                # in Float arithmetic before the power itself is rounded.
                base, exponent = _frac(b), _frac(e1)
                # Higher roots can split into factors with different
                # exponents, each rounded separately (e.g. 20**(1/4)).
                if (base is not None and base > 0 and base.denominator == 1
                        and exponent is not None and exponent.denominator in (2, 3)):
                    from mpmath import libmp as mp
                    a = mp.from_int(base.numerator, 53, mp.round_nearest)
                    t = mp.from_rational(exponent.numerator, exponent.denominator, 53, mp.round_nearest)
                    t = mp.mpf_mul(t, mp.from_float(float(x)), 53, mp.round_nearest)
                    return _float53_from(_mp_fraction(mp.mpf_pow(a, t, 53, mp.round_nearest)))
                raise _not_covered("nested numeric power with a Float exponent")
        elif isinstance(x, float) and _finite(x) and x != 0 and _kind(self._e) == "mul":
            c = _mul_coeff(self._e)
            v = None if c is None else _num(c)
            if not self._e.variables() and (not isinstance(v, int) or v <= 0 or len(self._e.operands()) != 2):
                # Different factorizations need not round alike when each
                # power in a product is rounded separately.
                raise _not_covered("numeric product with a Float exponent")
        if isinstance(o, _Float53):
            return NotImplemented  # (its reflected operation: SymPy's 53-bit arithmetic)
        n = _engine(o)
        if n is None:
            return NotImplemented
        kinds = _kinds_of(self, o)
        return _wrap(_reduce_i(_power(self._e, n, kinds or {})), kinds)

    def __rpow__(self, o, mod=None):
        if mod is not None or isinstance(o, _Float53):
            return NotImplemented  # (a Float's own operation: SymPy's 53-bit arithmetic)
        if _isnan(o):
            return _NAN
        b = _engine(o)
        if b is not None and _has_inf(self._e._s) and _frac(b) == 1 and _kind(self._e) == "add":
            return Integer(1)
        return NotImplemented if b is None else _wrap(_power(b, self._e, self._kinds), self._kinds)

    def __neg__(self):
        return _wrap(_minus(self._e), self._kinds)

    def __pos__(self):
        return self

    def __eq__(self, other):
        if isinstance(other, _Float53):
            return False  # (a rational is never equal to a Float, as in SymPy)
        o = _engine(other)
        if o is None:
            return False
        # (a positive t is another symbol than a plain t, as in SymPy, though the engine's t is the same)
        if isinstance(other, Expr) and _clash(self, other):
            return False
        # (by the engine's serialization, not the printed form: Symbol("x + y") prints as x + y does, and
        # Symbol("1") as 1, but neither is equal to it in SymPy)
        return self._e._s == o._s

    def __ne__(self, other):
        return not self.__eq__(other)

    def __hash__(self):
        return hash(str(self._e))

    def _order(self, other, op):
        # (a comparison of two numbers is a bool, as SymPy's: exact for rationals, and a float exactly as its
        # binary value; with a symbol SymPy makes a Relational, which this subset doesn't have)
        if isinstance(other, bool):
            raise TypeError("a number and a bool are not ordered")
        a, b = _exact_value(self), _exact_value(other)
        if a is None and not self._e.variables() and isinstance(other, (float, _EvalFloat)):
            from mpmath import libmp as mp
            prec = getattr(other, "_prec", 53)
            a = _exact_value(self.evalf(mp.prec_to_dps(2 * max(53, prec))))
            # SymPy compares by the sign of self - other. In an Add the
            # rational term combines with the Float at its precision first.
            if _kind(self._e) == "add" and not isinstance(b, float):
                for t in self._e.operands():
                    c = _frac(t)
                    if c is not None:
                        b = c - _round53(_round53(c, prec) - b, prec)
                        break
            if a == b:
                raise _not_covered("comparison at insufficient precision")
        if a is NotImplemented or b is NotImplemented:
            return NotImplemented
        if a is None or b is None:
            d = None if self._e.variables() else self - other
            if d is None or isinstance(d, Expr) and d._e.variables():
                raise NotImplementedError("a comparison with a symbol (SymPy's Relational) is not part of Sagebrush's "
                                          "sympy, which covers %s" % _COVERED)
            # (two exact constants, pi > 3 or sqrt(2) < pi/2: the sign of their difference)
            a, b, what = _exact_value(d), 0, (self, other)
            for x in (self, other):
                if isinstance(x, Expr) and _exact_value(x) is None:
                    x._bits(64, what)  # (TypeError for a constant that is not real, as SymPy)
            if a is None:
                a = d._settled_bits(what)[0]
        return op(a, b)

    def __lt__(self, other):
        return self._order(other, lambda a, b: a < b)

    def __le__(self, other):
        return self._order(other, lambda a, b: a <= b)

    def __gt__(self, other):
        return self._order(other, lambda a, b: a > b)

    def __ge__(self, other):
        return self._order(other, lambda a, b: a >= b)

    def __round__(self, n=None):
        # (an exact number rounds half to even, as SymPy's: round(Rational(1, 3), 4) is 0.3333 and
        # round(Rational(5, 2)) is 2; a float as its float)
        if self._e.variables():
            raise TypeError("Cannot round symbolic expression")
        f = _frac(self._e) if self._e.is_numeric() else None
        if f is not None:
            return _round_rational(f, n)
        from fractions import Fraction
        try:
            s, m, e = self._settled_bits("round of")
        except (TypeError, ValueError, ArithmeticError):
            raise TypeError("Cannot round symbolic expression")
        p = _ndigits(n) or 0
        if m.bit_length() + e < -4096 - 4 * abs(p):
            # (far below the digit asked for: any number that small rounds as it does, without its million digits)
            m, e = 1, -4096 - 4 * abs(p)
        v = Fraction(s * m * 2 ** e) if e >= 0 else Fraction(s * m, 2 ** -e)
        return _round_rational(v, _ndigits(n), approx=self)

    def _said(self, what):
        # (what was asked, for an error: "int of" this expression, or a comparison's two sides; built only then, as the
        # text of a long number takes seconds)
        return "%s %s" % (what, self) if isinstance(what, str) else "a comparison of %s and %s" % what

    def _refused(self, what, why):
        return NotImplementedError("%s, %s, is not part of Sagebrush's sympy, which covers %s" % (self._said(what), why, _COVERED))

    def _bits(self, prec, what):
        # (a constant's value as (sign, mantissa, exponent), sign*mantissa*2**exponent)
        try:
            v = _engine_form(self._e).n(prec=prec)
        except MemoryError:
            raise self._refused(what, "whose value is too large or too small") from None
        if not hasattr(v, "sign_mantissa_exponent"):
            raise TypeError("%s, which is not a real number" % self._said(what))
        if v.is_NaN() or v.is_infinity():
            raise self._refused(what, "which has no finite value")
        s, m, e = v.sign_mantissa_exponent()
        return int(s), int(m), int(e)

    def _settled_bits(self, what, past=0):
        # (a constant such as sqrt(2)/2: its value at p + 200 bits, which must agree with the value at p bits to 100
        # bits and to 2**-past, as SymPy evaluates it to the digits it needs: (sqrt(2) - 141421356/10**8)*10**8
        # cancels nine digits, which a float value would get wrong; refused where they don't agree)
        s, m, e = self._bits(200, what)
        p = max(200, m.bit_length() + e + past + 64) if past else 200
        for p in (p, 2 * p, 4 * p):
            (s, m, e), (t, n, f) = self._bits(p, what), self._bits(p + 200, what)
            top = n.bit_length() + f
            if m and n and s == t and abs(m.bit_length() + e - top) <= 1:
                k = min(e, f)
                d = abs((m << e - k) - (n << f - k))
                if not d or d.bit_length() + k <= min(top - 100, -past if past else top):
                    return t, n, f
        raise self._refused(what, "whose value %d bits don\'t settle" % (p + 200))

    def _whole(self, what, scale=1):
        # (a constant times scale as a Fraction, near enough for its floor and its nearest integer)
        from fractions import Fraction
        f = _frac(self._e)
        if f is None and _kind(self._e) == "num" and _finite(float(self)):
            f = Fraction(float(self))  # (a float number)
        if f is not None:
            return f * scale
        s, m, e = self._settled_bits(what, 160 + scale.bit_length())
        if m.bit_length() + e + scale.bit_length() < -64:
            # (between 0 and 2**-64 in size, and not 0: any such number of that sign has the same floor and rounding)
            return Fraction(s, 2 ** 64)
        f = (Fraction(s * m * 2 ** e) if e >= 0 else Fraction(s * m, 2 ** -e)) * scale
        if abs(2 * f - round(2 * f)) * 2 ** 150 < 1:
            raise self._refused(what, "which is too near a whole or a half")
        return f

    def __float__(self):
        if self._e.variables():
            raise TypeError("Cannot convert expression to float")
        if self._e.is_numeric():
            return float(self._e)
        s, m, e = self._settled_bits("float of")
        # (a constant, as float(pi): its value to a float's 53 bits, as SymPy's; past a float's range inf or 0)
        top = m.bit_length() + e
        if top > 1024 or top < -1080:
            return s * (float("inf") if top > 0 else 0.0)
        try:
            return s * (m / 2 ** -e if e < 0 else float(m * 2 ** e))
        except OverflowError:
            return s * float("inf")

    def __complex__(self):
        return complex(float(self))

    def __int__(self):
        if self._e.variables():
            raise TypeError("Cannot convert symbols to int")
        return int(self._whole("int of"))

    def __trunc__(self):
        return Integer(int(self))

    def _integer(self, v):
        # (SymPy's floor and ceiling of a number are an Integer, of a constant such as pi a Python int)
        return Integer(v) if _kind(self._e) == "num" else v

    def __floor__(self):
        if self._e.variables():
            raise _not_covered("floor of a symbolic expression")
        return self._integer(self._whole("floor of").__floor__())

    def __ceil__(self):
        if self._e.variables():
            raise _not_covered("ceiling of a symbolic expression")
        return self._integer(self._whole("ceiling of").__ceil__())

    def __abs__(self):
        if self._e.variables():
            sign = _root_sign(self._e, self._kinds)
            if sign:
                return self if sign > 0 else -self  # (abs(sqrt(t)) of a positive t)
            raise _not_covered("abs of a symbolic expression (SymPy's Abs)")
        try:
            return self if self >= 0 else -self
        except TypeError:
            raise self._refused("abs of", "which is not a real number") from None

    def __format__(self, spec):
        # (f"{pi:.3f}", as SymPy: the exact value rounded to the digits asked for)
        import re
        m = None if self._e.variables() else re.fullmatch(r"\+?\d*\.(\d+)f", spec)
        if m is None:
            return object.__format__(self, spec)
        from decimal import Context, Decimal
        d = int(m[1])
        n = round(self._whole("format of", 10 ** d))
        if len(str(abs(n))) > 15 and re.search("[{;]f|^f|^z", self._e._s):
            raise self._refused("format of", "a Float's digits past its 15")
        return format(Decimal(n).scaleb(-d, Context(prec=len(str(abs(n))) + 1)), spec)

    def subs(self, *args):
        """The expression with symbols replaced: subs(old, new), subs([(old,
        new), ...]) or subs({old: new, ...})."""
        # (one pair after another, as SymPy substitutes: a list in its order, a dict in SymPy's order; all at once,
        # (X*Y).subs([(X, Y), (Y, 2)]) gave 2*Y where SymPy gives 4 (TESTS review of e8e719b3); each pair, a
        # repeated old included: (X + 1).subs([(X, 1), (X, 2)]) is 2, as SymPy's (TESTS review of c7f53a87))
        e, kinds = _subs_all(self._e, args, self._kinds)
        return _wrap(e, kinds)

    def diff(self, *symbols):
        return diff(self, *symbols)

    def expand(self, **hints):
        return expand(self, **hints)

    def _fact(self, name):
        if name == "number" and not isinstance(self, _BooleanAtom):
            return not self._e._names() and _UNDEFINED not in self._e._s
        return _expr_fact(self, name)

    @property
    def free_symbols(self):
        return set(_symbol(str(v), self._kinds) for v in self._e.variables())

    def __str__(self):
        return _Printer(False).doprint(self._e)

    __repr__ = __str__

    def _latex(self):
        return _Printer(True).doprint(self._e)

    def _repr_latex_(self):
        return "$\\displaystyle %s$" % self._latex()


pi = Expr(_E.pi)
E = Expr(_E.e)


# ---------------------------------------------------------------------------
# Assumptions, is_real and the like: True, False, or None where the value
# depends on the symbols; what SymPy may know and this module doesn't is
# refused.

_FACTS = ("real positive negative zero nonzero nonnegative nonpositive finite infinite integer rational number even odd "
          "extended_real extended_positive extended_negative").split()


def _sign_fact(name, sign):
    """The fact of a finite real number with this sign."""
    name = name.replace("extended_", "")
    return {"positive": sign > 0, "negative": sign < 0, "zero": sign == 0, "nonzero": sign != 0,
            "nonnegative": sign >= 0, "nonpositive": sign <= 0, "infinite": False}.get(name, True)


def _irrational(e):
    """Whether e is a rational and a rational multiple of pi, E, a root of a
    rational or a function of one (what SymPy knows to be irrational)."""
    terms = [t for t in _add_args(e) if _frac(t) is None]
    if len(terms) != 1:
        return False
    fs = [f for f in (terms[0].operands() if _kind(terms[0]) == "mul" else terms) if _frac(f) is None]
    f = fs[0]
    return len(fs) == 1 and (f._s in (_E.pi._s, "ce") or _kind(f) is not None and _kind(f) != "num"
                             and all(_frac(a) is not None for a in f.operands()))


def _plain_part(e, kinds, zero):
    """Whether e is made of sums, products, powers and functions, with a
    symbol without assumptions (or an undefined function): of almost any
    complex value then, but for zero, which exp(x) and 2**x never are."""
    k = _kind(e)
    if k == "sym":
        return str(e) not in kinds
    if k is not None and k.startswith(_UNDEFINED) and not e._s.startswith("D"):
        return True
    if k not in ("add", "mul", "pow") and not (k or "").startswith(_FN):
        return False
    args = e.operands()
    if zero and (k.startswith(_FN) or k == "pow" and _kind(args[1]) != "num") or k == "pow" and args[0].is_zero():
        return False
    return any([_plain_part(a, kinds, zero) for a in args])


def _samples(e, kinds):
    """The signs of real e at some values of its symbols, and those values."""
    from fractions import Fraction
    values = {"real": (0, 1, -1, 2, -10, Fraction(1, 2), 10),
              "positive": (1, 2, Fraction(1, 10), 10, Fraction(1, 2), 100, Fraction(7, 3))}
    signs, seen = set(), {}
    for i in range(49):
        v = e
        try:
            for j, m in enumerate(sorted(e._names(), key=str)):
                v = _norm(v, kinds, _E.Expression(_E._sym_s(str(m))),
                          _sr(values[kinds[str(m)]][(i // 7 ** (j % 2) + j * i) % 7]))
        except (NotImplementedError, ArithmeticError, ValueError):
            continue
        s = _num_sign(v) if _kind(v) == "num" and not v.is_zero() else 0 if v.is_zero() else _constant_sign(v)
        if s is not None:
            signs.add(s)
            seen[v._s] = v
    return signs, list(seen.values())


def _expr_fact(x, name):
    e, kinds, what = x._e, x._kinds, name
    refused = lambda: _not_covered("is_%s of %s" % (what, x))
    if isinstance(x, _BooleanAtom) or _IMAGINARY_UNIT._s in e._s or e._s[0] == "z":
        raise refused()
    if _has_inf(e._s):
        # (None is what SymPy tells of oo*x, x + oo and x**oo; for some, oo*exp(x) and pi**(-oo), it knows more)
        if name in ("real", "positive"):
            return False if name == "positive" and _root_sign(e, kinds) == -1 else None
        if _kind(e) in ("add", "mul") and all(_kind(a) in ("num", "sym") and str(a) not in kinds for a in e.operands()):
            return None
        raise refused()
    whole = name in ("integer", "rational", "even", "odd")
    if not whole or e._names() or _UNDEFINED in e._s:
        if _plain_part(e, kinds, "zero" in name) and not e.expand().is_numeric():
            return None
        sign, positive = _assumed(e, kinds)
        # (_assumed knows what SymPy does of these two)
        known = name in ("real", "positive") and e._names()
        negative = _negative(e, kinds)
        if negative and name == "positive":
            return False
        sign = -1 if negative else sign
        if sign is None or not _bounded(e):
            if known and not any(map(_is_float_zero_power, _subexprs(e))):
                return None
            raise refused()
        if positive or negative:
            if not whole:
                return _sign_fact(name, 1 if positive else -1)
        elif name in ("real", "finite", "infinite", "extended_real"):
            return name != "infinite"
        name = name.replace("extended_", "")
        if sign == 1 and name in ("negative", "nonnegative") or sign == -1 and name in ("positive", "nonpositive"):
            return name.startswith("non")
        if (known or e.is_symbol()) and not any(map(_is_float_zero_power, _subexprs(e))):
            return None
        # (None where both answers occur; e is continuous, so it is 0 between two signs)
        signs, seen = _samples(e, kinds)
        if name == "rational":
            both = len(seen) > 1  # (and all between them)
        elif whole:
            # (every kind of integer lies in an interval of length 3)
            values = [float(_wrap(v)) for v in seen] or [0]
            seen = [_frac(v) for v in seen]
            both = max(values) - min(values) >= 3 or len(set(
                q is not None and q.denominator == 1 and (name == "integer" or q % 2 == (name == "odd")) for q in seen)) == 2
        elif name in ("zero", "nonzero"):
            both = len(signs) > 1 and (0 in signs or len(signs) == 2)
        else:
            s = 1 if name in ("positive", "nonpositive") else -1
            both = s in signs and len(signs) > 1
        if both:
            return None
        raise refused()
    if _frac(e) is not None:
        return name == "rational"
    if _irrational(e):
        return False
    raise refused()


for _n in _FACTS:
    for _c in (Integer, Float, _EvalFloat, Expr):
        setattr(_c, "is_" + _n, property(lambda self, name=_n: self._fact(name)))
del _n, _c


def _root(q):
    # Rationalize before evaluating: SymPy evaluates sqrt(p*q)/q as
    # a product, with guard bits on both factors.
    return _E.SR(q.numerator * q.denominator) ** (_E.SR(1) / 2) / q.denominator


def _radical(e):
    """An exact coefficient and a positive rational under a square root."""
    from fractions import Fraction
    coeff = Fraction(1)
    if _kind(e) == "mul":
        factors = e.operands()
        if len(factors) != 2:
            return None
        coeff, e = _frac(factors[0]), factors[1]
        if coeff is None:
            return None
    if _kind(e) == "pow":
        base, exponent = e.operands()
        q = _frac(base)
        if q is not None and q > 0 and _frac(exponent) == 0.5:
            return coeff, q
    return None


def _assumptions(args, what):
    """A positive symbol is real too. Other assumptions aren't covered."""
    if any(k not in ("real", "positive") or args[k] is not True for k in args):
        flags = ", ".join("%s=%r" % (k, args[k]) for k in sorted(args))
        raise NotImplementedError("%s(..., %s) is not part of Sagebrush's sympy, which takes the names, seq, "
                                  "real=True and positive=True" % (what, flags))
    return bool(args)


_REAL_NAMES = set()  # (the names of the symbols made with real=True)
_PLAIN_NAMES = set()  # (and those made without it)


def _symbol(name, kinds=None):
    """The Symbol of a name found in an expression (free_symbols, the symbol
    solve infers): positive as the expression's symbol is; else real when a
    real symbol of that name was made and no plain one: the engine keys
    symbols by name, so this is the assumption the name carries.  A name made
    both ways is taken as plain, so solve refuses complex roots rather than
    dropping them for an expression in the plain symbol (#8522 final review)."""
    if kinds and kinds.get(name) == "positive":
        return Symbol(name, positive=True)
    return Symbol(name, real=True) if name in _REAL_NAMES and name not in _PLAIN_NAMES else Symbol(name)


# Keep undefined names outside both the engine's builtins (abs, sqrt, ...)
# and the arithmetic operator names used by this module.
_UNDEFINED = "sympy:"
_BOOLEAN = "sympy.bool:"
_IMAGINARY_UNIT = _E._one("fun", "sympy.const:I")


def _i_sum(terms):
    """Split an exact a + b*I into its real term, imaginary term and coefficient b."""
    if len(terms) != 2:
        return None
    a, imag = terms
    if _IMAGINARY_UNIT._s in a._s:
        a, imag = imag, a
    if _frac(a) is None:
        return None
    if imag._s == _IMAGINARY_UNIT._s:
        return a, imag, _E.SR(1)
    if _kind(imag) == "mul":
        rest = [f for f in imag.operands() if f._s != _IMAGINARY_UNIT._s]
        if len(rest) == 1 and _frac(rest[0]) is not None:
            return a, imag, rest[0]
    return None


def _reduce_i(e):
    """Reduce integer powers while keeping I available to the next substitution."""
    if _IMAGINARY_UNIT._s not in e._s or e._s == _IMAGINARY_UNIT._s:
        return e
    rules = []
    for a in e.operands():
        b = _reduce_i(a)
        if b._s != a._s:
            rules.extend((a._s, b._s))
    if rules:
        # Rebuilding a product can combine factors into a fresh power of I
        # below the root, as in I*(I**2 + I + 1) + 1 becoming I**2 + 1.
        rebuilt = _E._one("subs", e._s, *rules)
        if rebuilt._s == e._s:
            raise TypeError("cannot reduce powers of I exactly")
        return _reduce_i(rebuilt)
    if _kind(e) == "pow":
        base, exponent = e.operands()
        k = _engine_number(exponent)
        if isinstance(k, int):
            if base._s == _IMAGINARY_UNIT._s:
                return (_E.SR(1), _IMAGINARY_UNIT, _E.SR(-1), -_IMAGINARY_UNIT)[k % 4]
            # Invert a + b*I using I**2 = -1. Leave the conjugate symbolic
            # so that (1 + I)**-1 still contains I after reducing the norm.
            if k == -1 and _kind(base) == "add":
                parts = _i_sum(base.operands())
                if parts is not None:
                    a, imag, b = parts
                    return (a - imag) / (a * a + b * b)
    return e


class _BooleanAtom(Expr):
    def __bool__(self):
        return self is true

    def __eq__(self, other):
        return self is other or (isinstance(other, bool) and bool(self) == other)

    def __hash__(self):
        return hash(bool(self))


false = _BooleanAtom(_E._one("fun", _BOOLEAN + "False"))
true = _BooleanAtom(_E._one("fun", _BOOLEAN + "True"))
_BOOLEAN_ATOMS = {a._e._s: a for a in (false, true)}


def _function_arg(x):
    # Booleans in calls are atoms, even though _number treats them as integers.
    if isinstance(x, bool):
        return (true if x else false)._e
    if isinstance(x, _E.Expression):
        # Keep I atomic through successive substitutions. Otherwise replacing
        # e in e + I by 3 would fold 3 + I into one complex number.
        if x._s.startswith("z"):
            return x.real_part() + x.imag_part() * _IMAGINARY_UNIT
        return x.subs({_E.I: _IMAGINARY_UNIT}) if _E.I._s in x._s else x
    return _engine(x)


def Function(name, **options):
    """An undefined function of one symbolic argument."""
    if options or not isinstance(name, str) or not name.isidentifier():
        raise _not_covered("Function(%r)" % (name,))
    return _UndefinedFunction(name)


class _UndefinedFunction:
    def __init__(self, name):
        self.__name__ = name

    def __eq__(self, other):
        return isinstance(other, _UndefinedFunction) and self.__name__ == other.__name__

    def __hash__(self):
        return hash(self.__name__)

    def __call__(self, *args):
        name = self.__name__
        if len(args) != 1:
            raise _not_covered("Function(%r) with multiple or no arguments" % name)
        e = _function_arg(args[0])
        if e is None:
            raise _not_covered("Function(%r) with this argument" % name)
        return _wrap(_E._one("fun", _UNDEFINED + name, e._s), _kinds_of(args[0]))


class Symbol(Expr):
    """A symbol; sympy.abc has one for every letter.  Symbol(name,
    real=True) is a real symbol (but equal to the plain one of its name);
    Symbol(name, positive=True) a positive one, another symbol than the plain
    or real one of its name, which an expression can't have both of."""

    __slots__ = ("name", "_real", "_positive")

    def __init__(self, name, **assumptions):
        self._real = _assumptions(assumptions, "Symbol")
        self._positive = bool(assumptions.get("positive"))
        if not self._positive:
            # (a positive t is another symbol than the plain or real t of its name, keyed by the expression)
            (_REAL_NAMES if self._real else _PLAIN_NAMES).add(name)
        # (the engine's symbol itself: _E.var would also bind the name in the user's globals, as Sage's var does,
        # so "a = 5; from sympy.abc import X" overwrote a (TESTS review of e8e719b3)); SymPy's Symbol takes any
        # str, not only a Python identifier as Sage's var does: symbols(r"x\:3") is the symbol x:3 (#5167)
        if not isinstance(name, str):
            raise TypeError("name should be a string, not %s" % repr(type(name)))
        import unicodedata
        if not name or any(unicodedata.category(c) in ("Cc", "Cs") for c in name):
            # (the engine's symbols need a nonempty name without control characters or lone surrogates: "" lost
            # its variable, a control character made a malformed expression and a surrogate couldn't be encoded;
            # a format character such as the joiner U+200D is fine, as on master)
            raise NotImplementedError("Symbol(%r): an empty name, or one with a control character or a lone "
                                      "surrogate, is not part of Sagebrush's sympy, which covers %s" % (name, _COVERED))
        kind = "positive" if self._positive else "real" if self._real else None
        Expr.__init__(self, _E.Expression(_E._sym_s(name)), {name: kind} if kind else None)
        self.name = name


class Rational(Expr, metaclass=_ABCMeta):
    """The exact rational number p/q, as SymPy's Rational: p and q may be
    integers, floats (taken exactly, so Rational(0.1) is
    3602879701896397/36028797018963968) or strings ("1/3", "0.1"); q=None
    (the default) is the one-argument form.  An integer value is an Integer,
    as in SymPy, and an Integer is an instance of Rational.  p and q (and
    numerator and denominator) are the reduced numerator and the positive
    denominator, Python ints."""

    __slots__ = ()

    def __new__(cls, p, q=None):
        from fractions import Fraction

        if q is None:
            q = 1

        def exact(v, what):
            if isinstance(v, (_Float53, _EvalFloat)):
                return v._exact
            if isinstance(v, Expr):
                f = _frac(v._e)
                if f is not None:
                    return f
            elif isinstance(v, (bool, int, float, str, Fraction)):
                try:
                    if isinstance(v, str):
                        # (as SymPy: its spaces dropped, so "1 / - 2" is -1/2, and "a/b" is a/b with a and b each a
                        # signed decimal, so "3/-4" is -3/4 and "0.1/0.2" is 1/2, which Fraction's own "a/b" form,
                        # integers only, refuses; one / only.  str's own methods, whatever a subclass overrides)
                        s = str.replace(v, " ", "")
                        if not str.__contains__(s, "/"):
                            # (v itself when it had no spaces: Fraction takes a subclass's exact
                            # as_integer_ratio, as SymPy)
                            return Fraction(v if str.__eq__(s, v) else s)
                        a, b = str.split(s, "/")
                        return Fraction(a) / Fraction(b)
                    return Fraction(v)
                except (ValueError, ArithmeticError):
                    pass
            else:
                n = _number(v)
                if n is not None:
                    return Fraction(n)
            raise TypeError("Rational: invalid %s %r" % (what, v))

        if _isnan(p) or _isnan(q):
            raise NotImplementedError("Rational of nan is not part of Sagebrush's sympy, which covers %s" % _COVERED)
        num, den = exact(p, "numerator"), exact(q, "denominator")
        if den == 0:
            # (SymPy's zoo, or nan for 0/0: neither is part of this subset)
            raise NotImplementedError("Rational(%s, 0) (SymPy's %s) is not part of Sagebrush's sympy, which covers %s"
                                      % (p, "nan" if num == 0 else "zoo", _COVERED))
        r = num / den
        # (a subclass's instance for a subclass, an Integer for an integer value, as SymPy's)
        return Integer(int(r)) if r.denominator == 1 else _rational(_sr(r), cls)

    def __init__(self, *args, **kwds):
        pass  # (made by __new__ or _rational)

    @property
    def p(self):
        return int(_frac(self._e).numerator)

    @property
    def q(self):
        return int(_frac(self._e).denominator)

    numerator = p
    denominator = q

    # (copied and pickled as SymPy's: rebuilt by __new__ from __getnewargs__, its p and q unless a subclass says
    # otherwise, and then given __getstate__'s state, a subclass's __dict__ or its own __getstate__'s; pickle
    # protocols 0 and 1, which would rebuild it without __new__, are refused, as there)

    def __getnewargs__(self):
        return (self.p, self.q)

    def __getstate__(self):
        return getattr(self, "__dict__", None) or None

    def __reduce_ex__(self, protocol):
        if protocol < 2:
            raise NotImplementedError("Rational is pickled with protocol 2 or later, as SymPy's")
        return object.__reduce_ex__(self, protocol)


# (an Integer is a Rational too, as SymPy's Integer is a subclass of its Rational; Integer here is an int, so it
# is registered: an ABC, so a subclass can also derive from abc.ABC, as with SymPy's)
Rational.register(Integer)


def _rational(e, cls=None):
    """A Rational (or an instance of subclass cls) for engine rational
    number e (not an integer)."""
    r = object.__new__(cls or Rational)
    r._e, r._kinds = e, {}
    return r


def _kinds_of(*xs):
    """The assumptions of the symbols of an expression made from operands xs:
    a real and a plain symbol of a name make a plain one (the engine can't
    tell them apart); a positive and another of its name are refused."""
    xs = [x for x in xs if isinstance(x, Expr)]
    if not any(x._kinds for x in xs):
        return None
    if len(xs) == 1:
        return xs[0]._kinds
    seen = {}
    for x in xs:
        for n in x._e._names():
            seen.setdefault(n, set()).add(x._kinds.get(n))
    for n, ks in seen.items():
        if "positive" in ks and len(ks) > 1:
            raise _mixed(n)
    return dict((n, ks.pop()) for n, ks in seen.items() if len(ks) == 1 and None not in ks)


def _mixed(name):
    return NotImplementedError("an expression with both a positive symbol %s and a %s that isn't positive is not "
                               "part of Sagebrush's sympy (its symbols are keyed by name), which covers %s"
                               % (name, name, _COVERED))


def _clash(x, y):
    """Whether Exprs x and y have symbols of a name of which one is positive
    and the other isn't: SymPy's distinct symbols."""
    if not (x._kinds or y._kinds):
        return False
    common = set(x._e._names()).intersection(y._e._names())
    return any((x._kinds.get(n) == "positive") != (y._kinds.get(n) == "positive") for n in common)


def _is_sgn(e):
    return e._s.startswith("F3:sgn1")


def _constant_sign(e):
    """The sign of a constant such as pi or 1 - sqrt(2), from its value; None
    when evalf doesn't settle it (or it isn't real)."""
    try:
        value, accuracy = _eval_mpf(e, 64, {}, 512)
    except (NotImplementedError, _SingularPower):
        return None
    if value[1] == 0 or accuracy is None or accuracy < 8:
        return None  # (zero, nan, or lost to cancellation)
    return -1 if value[0] else 1


def _positive(e, kinds):
    """Whether the assumptions make e positive (not zero)."""
    return _assumed(e, kinds)[1]


def _root_sign(e, kinds):
    """What the assumptions establish for a real expression: nonnegative
    (1), nonpositive (-1), either (0), or not known to be real (None); a
    real r's 1/r**2 isn't real at r = 0."""
    return _assumed(e, kinds)[0]


def _assumed(e, kinds):
    """_root_sign and _positive of e, in one pass over it."""
    k = _kind(e)
    if k == "num":
        if e._s[0] not in "nf":
            return None, False  # (a complex number)
        v = _num(e)
        return _sign(v), v[0] > 0 if isinstance(v, tuple) else v > 0
    if _has_inf(e._s) and k not in ("add", "mul"):
        # (oo**r is 0, 1 or oo)
        if k == _FN + "exp":
            return (1, True) if _root_sign(e.operands()[0], kinds) is not None else (None, False)
        b, x = e.operands() if k == "pow" else (e, e)
        if k != "pow" or _root_sign(x, kinds) is None:
            return None, False
        sign, positive = _assumed(b, kinds)
        return 1 if positive or sign == 1 and _positive(x, kinds) else None, False
    if not e._names():
        c = _constant_sign(e)
        return c, c == 1
    if k == "sym":
        kind = kinds.get(str(e))
        return (1, True) if kind == "positive" else (0 if kind == "real" else None, False)
    if k and k.startswith(_FN):
        u, k = e.operands()[0], k[len(_FN):]
        sign, positive = _assumed(u, kinds)
        if k == "exp":
            return (1, True) if sign is not None else (None, False)
        if k == "log" and positive:
            sign, positive = _assumed(u - 1, kinds)
            return (1, positive) if sign == 1 else (-1 if sign == -1 and _negative(u - 1, kinds) else 0, False)
        # (a tan at its poles too, SymPy's is_extended_real: _bounded tells it from is_real)
        return 0 if k in ("sin", "cos", "tan") and sign is not None else None, False
    if k not in ("abs", "pow", "add", "mul"):
        return None, False
    if not kinds and "abs1" not in e._s and not _exps(e._s):
        return None, False
    args = e.operands()
    if k == "add":
        # (its constant terms as one: t + sqrt(2) - 1 is positive for a positive t)
        constants = [f for f in args if not f._names()]
        if len(constants) > 1:
            args = [f for f in args if f._names()] + [_sum(constants)]
    known = [_assumed(f, kinds) for f in args]
    signs = [s for s, _ in known]
    if k == "pow":
        (sign, positive), (x, _) = known
        if positive and x is not None:
            return 1, True
        if x == 1 and _kind(args[0]) == "num" and args[0].is_zero():
            return 1, False
        if sign is not None and _kind(args[1]) == "num":
            n = _num(args[1])
            if isinstance(n, int) and n > 0:
                return 1 if n % 2 == 0 else sign, False
            if sign == 1 and _num_sign(args[1]) > 0:
                return 1, False
        return None, False
    if k == "abs":
        return 1, known[0][1]
    if None in signs:
        return None, False
    if k == "add":
        # (r**2 + 1 is positive: no term negative, and one positive)
        sign = signs[0] if all(s == signs[0] for s in signs) else 0
        if not sign and "}{n-" in e._s and _positive_rational(e, kinds):
            # (1/(p + 1) - 1 over its denominator, -p/(p + 1), as SymPy's for one symbol)
            n, d = _one_fraction(args)
            # (as SymPy, not for a numerator of several terms that is 0 at p = 0)
            if "}{n-" not in n._s + d._s and (n._s[0] != "A" or not all(t._names() for t in n.operands())):
                (sn, pn), (sd, pd) = _assumed(n, kinds), _assumed(d, kinds)
                if sn and sd and (pn or _negative(n, kinds)) and (pd or _negative(d, kinds)):
                    return sn * sd, sn * sd == 1
        return sign, sign == 1 and any(p for _, p in known)
    sign = 0 if 0 in signs else (-1) ** signs.count(-1)
    # (negative constants in pairs: -(1 - sqrt(2))*t is positive)
    return sign, sign == 1 and all(p or s == -1 and _negative(f, kinds) for f, (s, p) in zip(args, known))


def _negative(e, kinds):
    """Whether the assumptions make e negative (not zero)."""
    if not e._names():
        return _constant_sign(e) == -1 if _kind(e) != "num" else _num_sign(e) < 0
    if _is_fn(e, "log"):
        u = e.operands()[0]
        return _positive(u, kinds) and _negative(u - 1, kinds)
    if _kind(e) == "pow":
        # (an odd power has its base's sign; -e has e as a factor, which would ask for this again)
        b, n = e.operands()[0], _frac(e.operands()[1])
        return n is not None and n.denominator == 1 and n.numerator % 2 == 1 and _negative(b, kinds)
    return _positive(_sum([-t for t in e.operands()]) if _kind(e) == "add" else -e, kinds)


def _one_fraction(terms):
    """The sum of terms as (numerator, denominator), multiplied out."""
    over = {}
    for t in terms:
        n, d = t.numerator_denominator(normalize=False)
        over[d._s] = (over[d._s][0] + n if d._s in over else n), d
    n, d = _E.SR(0), _E.SR(1)
    for a, b in over.values():
        n, d = n * b + a * d, d * b
    return n.expand(), d.expand()


def _positive_rational(e, kinds):
    """Whether e is a rational function of one positive symbol, without Floats."""
    names = e._names()
    if len(names) != 1 or "{f" in e._s or kinds.get(str(list(names)[0])) != "positive":
        return False

    def rational(f):
        k = _kind(f)
        if not f._names() or k == "sym":
            return True
        if k == "pow":
            x = _frac(f.operands()[1])
            # (a small power: the terms are multiplied out)
            return x is not None and x.denominator == 1 and abs(x) <= 8 and rational(f.operands()[0])
        return k in ("add", "mul") and all(map(rational, f.operands()))
    return rational(e)


def _bounded(e):
    """Whether e has no tan of a symbol but in a sin or a cos: SymPy's is_real and is_positive, and expand's log,
    don't take one, which may be at a pole, for a real number."""
    k = _kind(e)
    if _FN + "tan" not in e._s or not e._names() or k in (_FN + "sin", _FN + "cos"):
        return True
    return k != _FN + "tan" and all(map(_bounded, e.operands()))


# The one normal form of powers, SymPy's: _power makes b**x, for an expression
# built and for one that a replacement or an expansion changed (_norm, which
# goes over the whole expression), so f.subs(x, a) is the f built with a.
# Everything else is the engine's own form.

_HALF = _E.Expression("n1/2;")  # (the engine's 1/2, made without a call to it: this runs at import)
_HALF_Q = 0.5  # (equal to Fraction(1, 2))
_UNSETTLED = None


def _settled(s):
    """Whether the engine's serialized form s, of an expression without
    assumptions, is seen to be in _norm's form: every power has a symbol, a
    sum or a product of symbols as its base, but for one square root of an
    integer; no Abs or sign, and no Float exponent."""
    global _UNSETTLED
    if _UNSETTLED is None:
        import re
        _UNSETTLED = re.compile(r"P\{(?!s|A|n\d+/1;\}\{n1/2;\}|M\d+(?:\{s\d+:\w+\})+\}\{)|\}\{f|abs1|sgn1|sympy\.fn:|log1\{")
    return _UNSETTLED.search(s) is None and s.count("P{n") < 2


def _in_form(e):
    """Whether e, without assumptions, is seen to be in _norm's form, a sum
    term by term."""
    return _settled(e._s) or e._s[0] == "A" and all(_settled(t._s) for t in e.operands())


def _rooted(e):
    """Whether e has a power with an exponent that is a fraction or a Float,
    an Abs or a sign: what the engine doesn't leave in _norm's form.  (By e's
    serialized form, where a power is P{base}{exponent}: subs runs this on
    every expression.)"""
    s = e._s
    i = s.find("}{n")
    while i >= 0:
        j = s.index(";", i)
        if s[j - 2:j] != "/1":
            return True
        i = s.find("}{n", j)
    return "}{f" in s or "abs1" in s or "sgn1" in s or _has_fn(s)


def _norm(e, kinds, o=None, n=None):
    """Engine expression e in normal form, its symbols with the assumptions
    kinds, and with n for symbol o when given."""
    if _has_inf(e._s) or n is not None and _has_inf(n._s):
        return _oo_norm(e, kinds, o, n)
    k = _kind(e)
    if k == "sym":
        return n if o is not None and _same(e, o) else e
    if k == "num":
        return e
    args = e.operands()
    if not args or o is not None and not kinds and str(o) not in e._names():
        return e
    if k == "mul" and o is not None:
        new, refused = [], None
        for a in args:
            try:
                new.append(_norm(a, kinds, o, n))
            except _Pole:
                raise
            except NotImplementedError as x:
                refused = x
        if refused is not None:
            # (0 times a root this subset hasn't, r*sqrt(-r**2 - 1) at 0)
            if any(_kind(a) == "num" and a._s[0] == "n" and a.is_zero() for a in new):
                return _E.SR(0)
            raise refused
    else:
        new = [_norm(a, kinds, o, n) for a in args]
    if k == "pow":
        return _power(new[0], new[1], kinds)
    if k == "mul":
        return _tidy(_prod(new), kinds)
    if k == "add":
        return _sum(new)
    if k == "abs":
        return _abs(new[0], kinds)
    if _is_sgn(e):
        return _sgn(new[0], kinds)
    if k.startswith(_FN):
        return _elementary(k[len(_FN):], new[0], kinds)
    if e._s.startswith("F3:log1{"):
        return _elementary("log", new[0], kinds)
    return _rebuilt(e, new)


# An infinity, a float of the engine, whose own arithmetic has 0*oo as 0 and
# oo*(x + 1) as oo*x + oo: these make sums, products and powers with one as
# SymPy's Add.flatten, Mul.flatten and Pow (1.14.0, BSD 3-Clause) do.


def _has_inf(s):
    """Whether the engine's serialized form s has an infinity."""
    return "f7ff0000000000000;" in s or "ffff0000000000000;" in s


def _scaled(c, rest):
    """The number c times rest, an infinity never multiplied out."""
    if _is_inf(_num(c)) and _kind(rest) == "add":
        return _E.Expression("M2{%s}{%s}" % (c._s, rest._s))
    return rest * c


def _minus(e):
    return _oo_prod([_E.SR(-1), e], {}) if _has_inf(e._s) else -e


def _coeff_rest(t):
    """The number factor of term t and the rest of it."""
    c = _mul_coeff(t) if _kind(t) == "mul" else None
    if c is None:
        return _E.SR(1), t
    rest = _E.SR(1)
    for f in t.operands():
        rest = rest if _kind(f) == "num" else rest * f
    return c, rest


def _plus(a, b):
    """The sum of two engine numbers, a big exact one never taken for an
    infinity."""
    for a, b in ((a, b), (b, a)):
        if _is_inf(_num(a)) and not _isnan_num(b):
            return a if not _is_inf(_num(b)) or _same(a, b) else _E.SR(float("nan"))
    return a + b


def _oo_sum(terms, kinds=None):
    kinds = kinds or {}
    number, found = _E.SR(0), {}
    for t in [a for t in terms for a in _add_args(t)]:
        if _kind(t) == "num":
            number = _plus(number, t)
        else:
            c, rest = _coeff_rest(t)
            found[rest._s] = (_plus(found[rest._s][0], c) if rest._s in found else c), rest
    if any(_isnan_num(c) for c in [number] + [c for c, _ in found.values()]):
        return _E.SR(float("nan"))
    terms = [_scaled(c, rest) for c, rest in found.values() if not c.is_zero()]
    if _is_inf(_num(number)):
        # (a real term, or one of the infinity's sign, is lost in it)
        side = _num_sign(number)
        terms = [t for t in terms if _root_sign(t, kinds) != side
                 and (_root_sign(t, kinds) is None or _has_inf(t._s) or not _bounded(t))]
    r = number
    for t in terms:
        r = r + t
    return r


def _oo_powers(factors, kinds):
    """The factors with the powers of an infinity to multiples of one exponent
    as one: oo**x*oo**(2*x) is oo**(3*x), and oo**x/oo**x is 1."""
    out, found = [], {}
    for f in factors:
        if _kind(f) == "pow" and _infinite(f.operands()[0]) and _kind(f.operands()[0]) == "num":
            b, x = f.operands()
            c, rest = _coeff_rest(x)
            if (b._s, rest._s) in found:
                i, before = found[b._s, rest._s]
                c = _plus(before, c)
                out[i] = _E.SR(1) if c.is_zero() else _power(b, rest * c, kinds)
            else:
                i = len(out)
                out.append(f)
            found[b._s, rest._s] = i, c
        else:
            out.append(f)
    return out


def _oo_prod(factors, kinds=None):
    kinds = kinds or {}
    factors = [a for f in factors for a in (f.operands() if _kind(f) == "mul" else [f])]
    factors = _oo_powers(factors, kinds)
    rest, sums = _E.SR(1), {}
    for f in factors:
        rest = rest if _kind(f) == "num" else rest * f
        b, x = f.operands() if _kind(f) == "pow" else (f, _E.SR(1))
        if _kind(b) == "add" and any(_kind(t) == "num" and _is_inf(_num(t)) for t in b.operands()) \
                or _kind(b) == "mul" and _infinite(b):
            sums[b._s] = sums.get(b._s, 0) + x
    if any(x.is_zero() for x in sums.values()):
        return _E.SR(float("nan"))  # ((x + oo)/(x + oo))
    c, rest = _coeff_rest(_tidy(rest, kinds))
    if _kind(rest) == "num":
        c, rest = rest, _E.SR(1)
    side, zero = None, False
    for f in [c] + [f for f in factors if _kind(f) == "num"]:
        if _isnan_num(f):
            return f
        if _is_inf(_num(f)):
            side = (side or 1) * _num_sign(f)
        elif f.is_zero():
            zero = True
        elif side is None:
            c = f if f is c else c * f
        else:
            side *= _num_sign(f)
    if zero and (side is not None or any(_kind(f) == "add" and any(map(_infinite, f.operands())) for f in factors)):
        return _E.SR(float("nan"))
    if side is None:
        if _kind(rest) == "add":
            return _oo_sum([_oo_prod([_E.SR(0) if zero else c, t], kinds) for t in rest.operands()], kinds)
        return _E.SR(0) if zero else rest * c
    left = []
    for f in [] if _kind(rest) == "num" else rest.operands() if _kind(rest) == "mul" else [rest]:
        if _negative(f, kinds):
            side = -side
        elif not _positive(f, kinds):
            left.append(f)
    if _kind(c) == "num" and _num_sign(c) < 0:
        side = -side
    r = _E.SR(1)
    for f in left:
        r = r * f
    c = _E.SR(side * float("inf"))
    return _scaled(c, r) if left else c


def _oo_power(b, x, kinds):
    """b**x with an infinity in one, or None where _power's rules are SymPy's."""
    if _isnan_num(b) or _isnan_num(x):
        return _E.SR(float("nan"))
    q = _frac(x)
    if q == 0 or q == 1:
        return b if q else _E.SR(1)
    whole = [_kind(f) == "num" and _is_inf(_num(f)) for f in (b, x)]
    if whole[0] and _kind(x) == "num" and x.is_zero():
        raise _not_covered("pow of %s to a Float 0" % _show(b))
    if _frac(b) == 1 and _kind(x) == "add":
        # (SymPy's 1**(y + oo) is 1, but its x**oo*x**y, the same here as x**(y + oo), is nan for x = 1)
        raise _not_covered("pow of 1 to %s" % _show(x))
    if any(whole):
        if not (b._names() or x._names() or _UNDEFINED in b._s + x._s):
            if whole[1] and _num_sign(x) < 0 and _kind(b) != "num":
                # (SymPy keeps pi**(-oo); a power's exponent is multiplied, sqrt(2)**(-oo) is 0)
                return None if _kind(b) in ("pow", _FN + "exp") else b ** x
            return _engine(_infinity_power(_wrap(b), _wrap(x)))
        if whole[0] and _num_sign(b) > 0:
            if _positive(x, kinds) or _negative(x, kinds):
                return b if _positive(x, kinds) else _E.SR(0)
        if whole[1] and _num_sign(x) > 0:
            if _positive(b - 1, kinds):
                return x
            if _negative(b - 1, kinds) and _positive(b + 1, kinds):
                return _E.SR(0)
            if _negative(b + 1, kinds):
                raise _not_covered("pow of %s to oo" % _show(b))
        return None if _kind(b) in ("pow", _FN + "exp") else b ** x
    if _infinite(b) and q is not None and q.denominator == 1:
        return _oo_prod([_power(f, x, kinds) for f in b.operands()], kinds)
    return None


def _oo_norm(e, kinds, o=None, n=None):
    """_norm of an e or for an n with an infinity; o may be an infinity too."""
    if o is not None and _same(e, o):
        return n
    k = _kind(e)
    args = () if k in ("num", "sym", None) else e.operands()
    if not args:
        return e
    new = [_oo_norm(a, kinds, o, n) for a in args]
    if any(map(_isnan_num, new)):
        return _E.SR(1) if k == "pow" and _frac(new[1]) == 0 else _E.SR(float("nan"))
    if k == "add":
        return _oo_sum(new, kinds)
    if k == "mul":
        return _oo_prod(new, kinds)
    if k == "pow":
        return _power(new[0], new[1], kinds)
    if (k == "abs" or _is_sgn(e)) and _has_inf(new[0]._s):
        raise _not_covered("abs or sign of %s" % _show(new[0]))
    if k == "abs":
        return _abs(new[0], kinds)
    if _is_sgn(e):
        return _sgn(new[0], kinds)
    if k.startswith(_FN) or e._s.startswith("F3:log1{"):
        return _elementary(k[len(_FN):] if k.startswith(_FN) else "log", new[0], kinds)
    return _rebuilt(e, new)


def _exps(s):
    """Whether the serialized form s has an exp or a power of e, or e itself."""
    return _FN + "exp" in s or "{ce}" in s or s == "ce"


def _is_exp(e):
    """Whether e is an exp, or e itself."""
    return e._s == "ce" or _is_fn(e, "exp")


def _signed(e, kinds):
    """The factors of e by sign: the product of the signs of those known, the
    nonnegative ones, those others made positive, and the rest."""
    sign, known, rest = 1, [], []
    for f in (e.operands() if _kind(e) == "mul" else [e]):
        s = _root_sign(f, kinds)
        if s in (1, -1):
            sign *= s
            known.append(f if s == 1 else -f)
        else:
            rest.append(f)
    return sign, known, rest


def _abs(e, kinds):
    """Abs(e): the factors of known sign come out."""
    _, known, rest = _signed(e, kinds)
    if rest:
        r = _prod(rest)
        if _kind(r) == "add":
            # Abs(1 - t) is Abs(t - 1): take out a minus when most terms are negative,
            # breaking a tie with the leading nonconstant term.
            terms = _ordered_terms(r)
            coeffs = [_mul_coeff(t) if _kind(t) == "mul" else t for t in terms]
            negative = [c is not None and c.is_numeric() and _num_sign(c) < 0 for c in coeffs]
            balance = 2 * sum(negative) - len(terms)
            leading = 1 if terms[0].is_numeric() else 0
            if balance > 0 or balance == 0 and negative[leading]:
                r = -r
        known.append(abs(r))
    return _tidy(_prod(known), kinds)


def _sgn(e, kinds):
    """sign(e): the strictly signed factors come out."""
    sign, rest = 1, []
    for f in (e.operands() if _kind(e) == "mul" else [e]):
        if _positive(f, kinds):
            continue
        if _positive(-f, kinds):
            sign = -sign
        else:
            rest.append(f)
    return sign * _E.sgn(_prod(rest)) if rest else _E.SR(sign)


def _abs_power(b, m):
    """Abs(b)**m for real b and integer m. Even powers drop the Abs."""
    if m % 2 == 0:
        return b ** m
    return 1 / abs(b) if m == -1 else b ** (m - 1) * abs(b)


def _radicals(c, rads):
    """The engine's product of Fraction c and the powers rads, {integer base:
    Fraction exponent}, of _rational_power."""
    r = _E.SR(1)
    for b, x in sorted(rads.items()):
        r = r * _E.SR(b) ** _sr(x)
    return r * _sr(c)


_NUMBER_POWERS = {}  # (the last of _number_power's roots that aren't square, whose bases it factors)


def _number_power(q, x):
    """Fraction q > 0 to the Fraction x."""
    if x.denominator == 1:
        return _sr(q ** int(x))
    if x.denominator == 2:
        return _root(q) * _sr(q ** ((x.numerator - 1) // 2))
    r = _NUMBER_POWERS.get((q, x))
    if r is None:
        r = _radicals(*_joint_powers([(q, x)]))
        if len(_NUMBER_POWERS) >= 512:
            _NUMBER_POWERS.clear()
        _NUMBER_POWERS[q, x] = r
    return r


def _joint_powers(powers):
    """The product of the powers [(Fraction base, Fraction exponent)] as a
    Fraction and {integer base: exponent between 0 and 1}, one form for one
    number: the primes' exponents added, and the primes whose exponents have
    one denominator in one power, as SymPy's power of one integer
    (12**(2/3) is 2*18**(1/3), and so is 12**(1/3)*12**(1/3)); SymPy keeps
    the 2**(1/3)*3**(2/3) of a product, unequal to 18**(1/3)."""
    from fractions import Fraction
    from math import gcd
    c, rads = _mul_powers(Fraction(1), [_rational_power(v, q) for v, q in powers])
    if not rads or len(rads) == 1 and max(rads).bit_length() <= 64:
        return c, rads
    primes = {}
    for b, x in rads.items():
        for p, k in _small_factors(b).items():
            # (what is left over, past the trial division, may be a power: 1000036000099**5)
            r = _perfect_power(p) if p > 2 ** 30 else None
            if r:
                p, k = r[0], k * r[1]
            primes[p] = primes.get(p, 0) + k * x
    classes = {}
    for p, x in primes.items():
        n = x.numerator // x.denominator
        c *= Fraction(p) ** n
        x -= n
        if x:
            classes.setdefault(x.denominator, {})[p] = x.numerator
    rads = {}
    for d, ks in classes.items():
        g = gcd(*ks.values())
        if sum(k // g * p.bit_length() for p, k in ks.items()) > 4096:
            # (no base of that size: each prime by itself, as for the denominator of Rational(0.1))
            rads.update((p, Fraction(k, d)) for p, k in ks.items())
            continue
        b = 1
        for p, k in ks.items():
            b *= p ** (k // g)
        # (two classes never give one base: they have no prime in common)
        rads[b] = Fraction(g, d)
    return c, rads


def _unit_power(x):
    """(-1)**x for a Fraction x: (-1)**(4/3) is -(-1)**(1/3)."""
    n = x.numerator // x.denominator
    r = _E.SR(-1) ** _sr(x - n)
    return -r if n % 2 else r


def _tidy(e, kinds):
    """Product e of factors in normal form: the powers of numbers combined,
    as SymPy's Mul (sqrt(2)*x*sqrt(3) is sqrt(6)*x), and a real b's Abs(b)
    to an integer power b's.  Anything else is e itself."""
    if _has_inf(e._s) and _infinite(e):
        return _oo_prod([e], kinds)
    if e._s[0] in "MP" and _exps(e._s):
        e = _merge_exps(e, kinds)
    s = e._s
    if s[0] == "P" and (s.startswith("P{n") or kinds and s.startswith("P{F3:abs1") or s.endswith("{f0;}")):
        # (the factors made one power, 2**(1/3)*2**(1/3), Abs(r)*Abs(r) or x**0.5/x**0.5)
        return _E.SR(1) if s.endswith("{f0;}") else _power(*e.operands(), kinds)
    if s[0] != "M":
        return e
    if "P{" not in s or not kinds and _settled(s):
        return e
    if "P{n" not in s and not (kinds and "}{n" in s and "P{F3:abs1" in s):
        return e
    coeff, powers, rest, again = None, [], [], False
    for f in e.operands():
        k = _kind(f)
        if k == "num":
            coeff = f
            continue
        if k == "pow":
            b, x = f.operands()
            q = _frac(x)
            if q is not None:
                v = _frac(b)
                if v is not None and q.denominator != 1:
                    if v > 0:
                        powers.append((v, q))
                        continue
                    if v == -1 and not 0 < q < 1:
                        rest.append(_unit_power(q))
                        again = True
                        continue
                if kinds and q.denominator == 1 and q != -1 and _kind(b) == "abs":
                    c = b.operands()[0]
                    if _root_sign(c, kinds) is not None:
                        rest.append(_abs_power(c, int(q)))
                        again = True
                        continue
        rest.append(f)
    if len(powers) > 1 or powers and not (powers[0][0].denominator == 1 and powers[0][1] == _HALF_Q):
        from fractions import Fraction
        if all(q.denominator == 2 for _, q in powers):
            c, base = Fraction(1), Fraction(1)
            for v, q in powers:
                c, base = c * v ** ((q.numerator - 1) // 2), base * v
            r = _root(base) * _sr(c)
        else:
            c, rads = _joint_powers(powers)
            if not again and len(powers) == 1 and c == 1 and rads == {powers[0][0]: powers[0][1]}:
                return e
            r = _radicals(c, rads)
        return _prod(rest + [r] + ([coeff] if coeff is not None else []))
    if not again:
        return e
    return _prod(rest + [_number_power(v, q) for v, q in powers] + ([coeff] if coeff is not None else []))


def _power(b, x, kinds):
    """b**x for b and x in normal form, as SymPy's Pow: a power of a power is
    one power where the base is positive, the inner exponent below 1 in size
    or an even one of a real base; and the nonnegative factors of a product,
    never the others, have their own power for a number x that isn't whole
    (sqrt(x*y) needn't be sqrt(x)*sqrt(y))."""
    if _has_inf(b._s) or _has_inf(x._s):
        r = _oo_power(b, x, kinds)
        if r is not None:
            return r
    kb, kx = _kind(b), _kind(x)
    q = _frac(x) if kx == "num" else None
    if b._s == "ce":
        return _elementary("exp", x, kinds)
    if kb == _FN + "exp" and (q is not None and q.denominator == 1 or _root_sign(b.operands()[0], kinds) is not None):
        return _elementary("exp", _prod([b.operands()[0], x], kinds), kinds)
    if kx == "num" and x._s[0] not in "nf":
        return b ** x  # (a complex number)
    if kb in ("mul", "pow", _FN + "exp") and kx == "num" and (_num(x) == 0 or _is_zero_power(b)):
        return _E.SR(1)  # (0.0 too: SymPy's (X*Y)**0.0 and exp(X)**0.0 are 1, X**0.0 stays)
    if q is not None and q.denominator == 1:
        if kb == "abs" and q not in (1, -1):
            c = b.operands()[0]
            if _root_sign(c, kinds) is not None:
                return _norm(_abs_power(c, int(q)), kinds)
        if kb == "pow":
            v, y = [_frac(f) for f in b.operands()]
            if v is not None and v > 0 and y is not None:
                return _number_power(v, y * q)
            if v == -1 and y is not None:
                return _unit_power(y * q)
            if y is not None and y.denominator == 2 and q.numerator % 2 and not b._names():
                return _power(b.operands()[0], x * b.operands()[1], kinds)
        if kb == "mul" and "P{n" in b._s:
            return _tidy(_prod([_power(f, x, kinds) for f in b.operands()]), kinds)
        r = b ** x
        # (an even power of -exp(x) is a power of exp(x), so exp's; Abs(exp(x) - 1)**2 is itself, and _tidy would ask
        # for it again)
        return _tidy(r, kinds) if r._s[0] == "M" or r._s[0] == "P" and _is_exp(r.operands()[0]) \
            or kinds and r._s.startswith("P{F3:abs1") and kb != "abs" else r
    if kb == "num":
        if b.is_zero() and _negative(x, kinds):
            raise _Pole("0**(%s) (SymPy's zoo) is not part of Sagebrush's sympy, which covers %s" % (_show(x), _COVERED))
        if b._s[0] not in "nf" or b.is_zero():
            return _E.SR(0) if kinds and _frac(b) == 0 and _positive(x, kinds) else b ** x
        v = _frac(b)
        if v == 1 and x._s[0] in "nf":
            return b  # (1 to a Float is 1)
        if v is not None and q is not None:
            if v > 0:
                return b ** x if x is _HALF and v.denominator == 1 else _number_power(v, q)
            if q.denominator == 2:
                raise _not_covered("sqrt of %s (a complex result)" % _show(b))
            return _unit_power(q) * _number_power(-v, q)
        if kx == "num" and _num_sign(b) > 0:
            # (one of them a Float, the power rounded as SymPy's)
            from fractions import Fraction
            y = float(q) if q is not None else _num(x)
            r = _float_power(Fraction(_num(b)) if v is None else v, y, v is not None)
            if r is not None:
                return _E.SR(float(r) if isinstance(r, float) else int(r))
        return b ** x
    if kb == "pow":
        c, y = b.operands()
        ky = _kind(y)
        if ky == "num":
            v = _num(y)
            small = abs(v[0]) < v[1] if isinstance(v, tuple) else abs(v) < 1
            sign, positive = (None, False) if small else _assumed(c, kinds)
            if not small and not positive and sign is not None and isinstance(v, int) and v % 2 == 0:
                c, small = _abs(c, kinds), True
            if small or positive or sign == 1:
                # (a Float exponent past a float's normal range, which SymPy's Float holds, is no exponent here:
                # (X**1e-200)**1e-200 is no X**0.0)
                try:
                    z = y * x
                except NotImplementedError:
                    return b ** x
                if _kind(z) != "num" or z._s[0] != "f" or 2.2250738585072014e-308 <= abs(_num(z)) < float("inf") or _is_inf(_num(x)):
                    return _power(c, z, kinds)
        elif _positive(c, kinds) and _root_sign(y, kinds) is not None:
            return _power(c, _prod([y, x], kinds), kinds)
    if kx != "num":
        return b ** x
    if (q is not None and q.denominator == 2 and "positive" in kinds.values() and _root_sign(b, kinds) == -1
            and any(kinds.get(m) == "positive" for m in b._names())
            and not any(_kind(f) == "add" and not f._names() for f in (b.operands() if kb == "mul" else [b]))):
        # (a constant that is no number stays a root, sqrt(1 - sqrt(2)), and so does one times a positive t)
        raise _not_covered("sqrt of %s (a complex result)" % _show(b))
    if kb != "mul":
        return b ** x
    out, minus, rest, negative = [], 0, [], []
    for f in b.operands():
        if _kind(f) == "num":
            if f._s[0] not in "nf":
                return b ** x
            if _num_sign(f) < 0:
                minus, f = 1, -f
            if _frac(f) != 1:
                out.append(f)
        else:
            sign = _root_sign(f, kinds)
            (out if sign == 1 else negative if sign == -1 else rest).append(f)
    if len(negative) + minus > 1:
        # (two negative factors are two positive ones)
        out += [-f for f in negative]
        minus, negative = (minus + len(negative)) % 2, []
    rest += negative
    if not out or len(out) == 1 and not rest and not minus:
        return b ** x
    if minus and not rest and q is not None and q.denominator == 2:
        # (a root of a negative number: this subset has no I, so all but the number stays under it: sqrt(-r**2),
        # sqrt(-4*pi) is 2*sqrt(-pi))
        out, rest = [f for f in out if _kind(f) == "num"], [f for f in out if _kind(f) != "num"]
        if not out:
            return b ** x
    if minus:
        rest.append(_E.SR(-1))
    try:
        powers = [_power(f, x, kinds) for f in out]
    except NotImplementedError as y:
        if "past the double range" not in str(y):
            raise
        return b ** x  # (a number's Float power that a float can't hold stays with the rest)
    if rest:
        powers.append(_power(_prod(rest), x, kinds))
    return _tidy(_prod(powers), kinds)


def sqrt(arg, evaluate=None):
    """The principal square root, as arg**Rational(1, 2)."""
    if evaluate is not None and evaluate is not True:
        raise _not_covered("sqrt with evaluate=%r" % evaluate)
    if isinstance(arg, Expr):
        e = arg._e
    elif isinstance(arg, int) and not isinstance(arg, bool):
        e = _E.SR(int(arg))
    else:
        if isinstance(arg, str):
            return sqrt(sympify(arg))
        if isinstance(arg, _Float53):
            return arg ** Rational(1, 2)  # (at 53 bits, below a float's normal range)
        if _numpy_array(arg):
            return sympify(arg)  # (refused, a 0-d one too)
        e = _engine(arg)
    if e is None or isinstance(arg, bool):
        raise _not_covered("sqrt of %r" % (arg,))
    if isinstance(arg, float):
        if _isnan(arg):
            return _NAN
        if arg < 0:
            raise _not_covered("sqrt of %r" % (arg,))
        import math
        return Float(math.sqrt(arg))
    kinds = arg._kinds if isinstance(arg, Expr) else None
    r = _power(e, _HALF, kinds or {})
    if r._s[0] == "z":
        raise _not_covered("sqrt of %s (a complex result)" % _show(e))
    return _wrap(r, kinds)


# ---------------------------------------------------------------------------
# exp, log, sin, cos and tan (SymPy 1.14, sympy/functions/elementary, BSD
# 3-Clause).  A call is a function of a name of its own for the engine, which
# keeps it as it is: its own exp(x)*exp(y) is exp(x + y), and SymPy's isn't.
# _elementary makes every one, also in what a replacement changed (_norm).

_FN = "sympy.fn:"
_FN_ORDER = {"exp": 10, "log": 11, "sin": 20, "cos": 21, "tan": 22}  # (as SymPy's Function.class_key has them)


class _Pole(NotImplementedError):
    """A value that is SymPy's zoo: 0 times it is no 0."""


def _has_fn(s):
    """Whether the engine's serialized form s has one of these functions, or
    the engine's own log or power of e, which _norm makes one."""
    return _FN in s or "P{ce}" in s or "F3:log1{" in s


def _is_fn(e, name):
    return _kind(e) == _FN + name


def _engine_form(e):
    """e with the engine's own functions, for its numerical evaluation."""
    s = e._s
    if _FN not in s:
        return e
    for name in _FN_ORDER:
        s = s.replace("F%d:@%s1{" % (len(_FN + name) + 1, _FN + name), "P{ce}{" if name == "exp" else "F3:%s1{" % name)
    return _E.Expression(s)


def _fn_float(name, x):
    """The function's value at the finite Fraction x that a Float is, as a Fraction."""
    from fractions import Fraction
    from mpmath import libmp as mp
    if x == 0:
        if name == "log":
            raise _Pole("sympy's log(0) (SymPy's zoo) is not part of Sagebrush's sympy, which covers %s" % _COVERED)
        return Fraction(0 if name in ("sin", "tan") else 1)
    if name == "log" and x < 0:
        raise _not_covered("log of %s (a complex result)" % _sci15(x))
    if name == "exp" and abs(x) > 10 ** 6:
        raise _not_covered("exp of %s (a number beyond a float's range)" % _sci15(x))
    arg = _Float53(x) if not _is_double(x) else float(x)
    # (with evalf's four guard bits, rounded again to a Float's 53)
    return _round53(_mp_fraction(_fn_mpf(name, lambda bits: _eval_mpf(arg, bits, {}, 512), 57, 512)[0]))


def _is_double(x):
    try:
        return x == float(x)
    except OverflowError:
        return False


def _fn_mpf(name, at, prec, maxprec, below=None):
    """evalf of the function at the argument whose value to some bits at(bits)
    gives, as SymPy's evalf_pow (of E), evalf_log and evalf_trig: (raw mpf,
    accurate bits).  below(bits) is the argument's value less 1."""
    from mpmath import libmp as mp
    if name == "exp":
        work = prec + 10
        x = at(work)[0]
        size = x[2] + x[3]
        if size > 5:
            work += size
            _evalf_space(work)
            x = at(work)[0]
        return mp.mpf_exp(x, prec), prec
    if name == "log":
        work = prec + 10
        x = at(work)[0]
        if x == mp.fzero:
            raise _Pole("sympy's log(0) (SymPy's zoo) is not part of Sagebrush's sympy, which covers %s" % _COVERED)
        if x[0]:
            raise _not_covered("evalf of the log of a negative number (a complex result)")
        r = mp.mpf_log(x, prec, mp.round_nearest)
        if r != mp.fzero and prec - (r[2] + r[3]) > work:
            # (x near 1: from x - 1)
            d = below(prec) if below is not None else mp.mpf_sub(x, mp.fone)
            r = mp.mpf_log(mp.mpf_add(d, mp.fone, work - (d[2] + d[3])), prec, mp.round_nearest)
        return r, prec
    f = {"sin": mp.mpf_sin, "cos": mp.mpf_cos, "tan": mp.mpf_tan}[name]
    work = prec + 20
    x = at(work)[0]
    if x == mp.fzero:
        return (mp.fone if name == "cos" else mp.fzero), prec
    size = x[2] + x[3]
    if size < 1:
        return f(x, prec, mp.round_nearest), prec
    if size >= 10:
        work = prec + size
        _evalf_space(work)
        x = at(work)[0]
    while True:
        y = f(x, prec, mp.round_nearest)
        gap = -(y[2] + y[3])
        accuracy = work - size - gap
        if accuracy >= prec or work > maxprec:
            return y, min(accuracy, prec)
        work += gap
        _evalf_space(work)
        x = at(work)[0]


def _minus_out(e):
    """SymPy's could_extract_minus_sign: a negative coefficient, or a sum
    with more negative terms than others, the sort key deciding a tie."""
    k = _kind(e)
    if k == "num":
        return _num_sign(e) < 0
    if k == "mul":
        c = _mul_coeff(e)
        return c is not None and _num_sign(c) < 0
    if k != "add":
        return False
    terms = e.operands()
    less = sum(1 for t in terms if _minus_out(t))
    if 2 * less != len(terms):
        return 2 * less > len(terms)
    a, b = _expr_sort_key(e), _expr_sort_key(-e)
    return a is not None and b is not None and a < b


def _pi_multiple(e):
    """For e a product with pi, the number c of e = c*pi between 0 and 2 (a
    Fraction, or the float of a Float with no short binary fraction), or e
    with such a Float in it a rational; None for any other e."""
    from fractions import Fraction
    if e._s == _E.pi._s:
        return Fraction(1)
    if _kind(e) != "mul" or not any(f._s == _E.pi._s for f in e.operands()):
        return None
    rest = [f for f in e.operands() if f._s != _E.pi._s]
    c, x = _mul_coeff(e), [f for f in rest if _kind(f) != "num"]
    c = 1 if c is None else _num(c)
    if isinstance(c, float):
        f = abs(c) % 1
        if not f:
            c = Fraction(int(c))
        else:
            import math
            m = 2.0 ** -int(round(math.log(f, 2)))
            if int(c * m) == c * m:
                c = Fraction(int(c * m)) / Fraction(m)
        if isinstance(c, Fraction) and x:
            return _prod(x + [_E.pi, _sr(c)])
    if x:
        return e
    return (Fraction(*c) if isinstance(c, tuple) else c if isinstance(c, float) else Fraction(c)) % 2


def _at_pi(name, c, kinds):
    """The function at c*pi for a number c."""
    return _elementary(name, _E.pi * _sr(c), kinds)


# (cos(p*pi/q) from the two angles p*pi/a and p*pi/b)
_ANGLES = {12: (3, 4), 20: (4, 5), 30: (5, 6), 15: (6, 10), 24: (6, 8), 40: (8, 10), 60: (20, 30), 120: (40, 60)}


def _sqrt_of(n):
    return _power(_E.SR(n), _HALF, {})


def _sin_pi(c):
    """sin(c*pi) for a Fraction c between 0 and 2, or None where it stays."""
    from fractions import Fraction
    if c.denominator == 1:
        return _E.SR(0)
    if c.denominator == 2:
        return _E.SR(1 if c == Fraction(1, 2) else -1)
    if c > 1:
        return -_at_pi("sin", c % 1, {})
    if 2 * c > 1:
        return _at_pi("sin", 1 - c, {})
    r = _at_pi("cos", (c + Fraction(3, 2)) % 2, {})
    return None if _is_fn(r, "cos") else r


def _cos_pi(c):
    """cos(c*pi) for a Fraction c between 0 and 2, or None where it stays."""
    from fractions import Fraction
    if c.denominator == 1:
        return _E.SR((-1) ** int(c))
    if c.denominator == 2:
        return _E.SR(0)
    p, q = c.numerator, c.denominator
    if p > q:
        return -_at_pi("cos", c - 1, {})
    if 2 * p > q:
        return -_at_pi("cos", 1 - c, {})
    if q in _ANGLES:
        a, b = [Fraction(p, d) for d in _ANGLES[q]]
        h = Fraction(1, 2)
        return _times([_at_pi("cos", a, {}), _at_pi("cos", b, {})], {}) + _times(
            [_at_pi("cos", h - a, {}), _at_pi("cos", h - b, {})], {})
    if q == 3:
        return _HALF
    if q == 5:
        return _sqrt_of(5) / 4 + _E.SR(1) / (4 if p == 1 else -4)
    if q > 12 or q % 2:
        return None
    return _power((1 + _at_pi("cos", 2 * c, {})) / 2, _HALF, {})


def _tan_pi(c, same):
    """tan(c*pi) for a Fraction c between 0 and 2, same when the argument is
    c*pi already; None where it stays."""
    from fractions import Fraction
    if c.denominator == 1:
        return _E.SR(0)
    h, q = Fraction(1, 2), c.denominator
    p = c.numerator % q

    def over(a, b):
        return _times([a, _power(b, _E.SR(-1), {})], {})
    if q in (5, 10):
        n = 10 * p // q
        m = min(n, 10 - n)
        s = _sqrt_of(5)
        r = _power({1: 1 - 2 * s / 5, 2: 5 - 2 * s, 3: 1 + 2 * s / 5, 4: 5 + 2 * s}[m], _HALF, {})
        return r if m == n else -r
    if q % 2 == 0:
        a, b = _at_pi("cos", 2 * c, {}), _at_pi("cos", 2 * c - h, {})
        if not _is_fn(a, "cos") and not _is_fn(b, "cos"):
            if b.is_zero():
                raise _Pole("tan of an odd multiple of pi/2 (SymPy's zoo) is not part of Sagebrush's sympy, which "
                            "covers %s" % _COVERED)
            return over(_E.SR(1), b) - over(a, b)
    if q in _ANGLES:
        a, b = [_at_pi("tan", Fraction(p, d), {}) for d in _ANGLES[q]]
        return over(a - b, 1 + _times([a, b], {}))
    c = (c + h) % 1 - h
    a, b = _at_pi("cos", c, {}), _at_pi("cos", c - h, {})
    if not _is_fn(a, "cos") and not _is_fn(b, "cos"):
        return over(b, a)
    return None if same(c) else _at_pi("tan", c, {})


def _trig(name, u, kinds):
    from fractions import Fraction
    if _has_inf(u._s):
        raise _not_covered("%s of %s (an expression with an infinity)" % (name, _show(u)))
    if _minus_out(u):
        r = _elementary(name, -u, kinds)
        return r if name == "cos" else -r
    c = _pi_multiple(u)
    if isinstance(c, Fraction):
        def same(d):
            return _same(u, _E.pi * _sr(d))
        r = _sin_pi(c) if name == "sin" else _cos_pi(c) if name == "cos" else _tan_pi(c, same)
        if r is not None:
            return r
        u = _E.pi * _sr(c)
    elif c is not None:
        v = _E.pi * _sr(c) if isinstance(c, float) else c
        if not _same(u, v):
            return _elementary(name, v, kinds)
    elif _kind(u) == "add":
        # (a multiple of pi/2 in the sum comes out)
        k, rest = Fraction(0), []
        for t in u.operands():
            q = None
            if t._s == _E.pi._s:
                q = Fraction(1)
            elif _kind(t) == "mul" and len(t.operands()) == 2 and any(f._s == _E.pi._s for f in t.operands()):
                q = _frac(_mul_coeff(t)) if _mul_coeff(t) is not None else None
            if q is None:
                rest.append(t)
            else:
                k += q
        m = k % Fraction(1, 2)
        if k != m:
            x, m = _sum(rest) + _E.pi * _sr(m), (k - m) % 2
            if name == "tan":
                if m.denominator == 2:
                    raise _not_covered("cot (in tan of %s)" % _show(u))
                return _elementary("tan", x, kinds)
            sine, cosine = [(0, 1), (1, 0), (0, -1), (-1, 0)][int(2 * m)]
            if name == "cos":
                sine, cosine = cosine, -sine
            return sine * _elementary("cos", x, kinds) if sine else cosine * _elementary("sin", x, kinds)
    return _E._one("fun", _FN + name, u._s)


def _exp(u, kinds):
    k = _kind(u)
    if k == "num":
        if u.is_zero():
            return _E.SR(1)
        if _frac(u) == 1:
            return _E.e
    elif k == _FN + "log":
        return u.operands()[0]
    elif k == "mul":
        # (a power of the argument of a log: exp(2*log(x)) is x**2)
        logs = [f for f in u.operands() if _is_fn(f, "log")]
        rest = [f for f in u.operands() if not _is_fn(f, "log")]
        if len(logs) == 1 and not any(f._names() for f in rest) and not _infinite(u):
            return _norm(_power(logs[0].operands()[0], _prod(rest), kinds), kinds)
    elif k == "add":
        out, left = [], []
        for t in u.operands():
            r = _elementary("exp", t, kinds)
            if r._s == "ce":
                left.append(t)
            elif _is_fn(r, "exp"):
                left.append(r.operands()[0])
            else:
                out.append(r)
        if out:
            return _times(out + [_exp(_sum(left), kinds)], kinds)
    return _E._one("fun", _FN + "exp", u._s)


def _log(u, kinds):
    if u._s == "ce":
        return _E.SR(1)
    if u.is_numeric() and u.is_zero():
        raise _Pole("log(0) (SymPy's zoo) is not part of Sagebrush's sympy, which covers %s" % _COVERED)
    q = _frac(u)
    if q == 1:
        return _E.SR(0)
    if q is not None and q.numerator == 1:
        return -_log(_sr(1 / q), kinds)
    if _is_fn(u, "exp") and _root_sign(u.operands()[0], kinds) is not None:
        return u.operands()[0]
    if not u._names() and _constant_sign(u) == -1:
        raise _not_covered("log of %s (a complex result)" % _show(u))
    return _E._one("fun", _FN + "log", u._s)


def _elementary(name, u, kinds):
    """The function name of u, an engine expression in normal form."""
    if u._s[0] == "z" or _E.I._s in u._s or _IMAGINARY_UNIT._s in u._s:
        raise _not_covered("%s of a complex argument" % name)
    if _kind(u) == "num":
        v = _num(u)
        if isinstance(v, float):
            return _fn_at_float(name, v)
    if name == "exp":
        return _exp(u, kinds)
    if name == "log":
        return _log(u, kinds)
    if _kind(u) == "num" and u.is_zero():
        return _E.SR(1 if name == "cos" else 0)
    return _trig(name, u, kinds)


def _fn_at_float(name, v):
    from fractions import Fraction
    if v != v:
        return _E.SR(v)
    if not _finite(v):
        if name not in ("exp", "log"):
            raise _not_covered("%s of an infinity (SymPy's AccumBounds)" % name)
        return _E.SR(0 if name == "exp" and v < 0 else float("inf"))
    r = _fn_float(name, Fraction(v))
    if v == 0 or r == 0:
        return _E.SR(int(r))
    if r and not 2.2250738585072014e-308 <= abs(r) <= 1.7976931348623157e308:
        raise _not_covered("%s of %s (a number beyond a float's range)" % (name, _full(v)))
    return _E.SR(float(r))


def _merge_exps(e, kinds):
    """Product (or power) e with exp(x)*exp(2*x) as exp(3*x), exp(x)**2 as
    exp(2*x): the numbers times one exponent added, as SymPy's Mul, which
    keeps exp(x)*exp(y)."""
    fs = e.operands() if e._s[0] == "M" else [e]
    rest, exps, again = [], {}, False
    for f in fs:
        b, n = f, None
        if f._s[0] == "P":
            b, x = f.operands()
            q = _frac(x)
            if q is not None and (b._s == "ce" or q.denominator == 1):
                n = x
            elif b._s == "ce":
                rest.append(_exp(x, kinds))
                again = True
                continue
        if b._s != "ce" and not _is_fn(b, "exp") or n is None and b is not f:
            rest.append(f)
            continue
        u = _E.SR(1) if b._s == "ce" else b.operands()[0]
        if n is not None:
            u = u * n
        c, x = _E.SR(1), u
        if _kind(u) == "num":
            c, x = u, _E.SR(1)
        elif _kind(u) == "mul" and _mul_coeff(u) is not None:
            c, x = _mul_coeff(u), _prod([g for g in u.operands() if _kind(g) != "num"])
        again = again or n is not None or x._s in exps
        exps[x._s] = (exps[x._s][0] + c if x._s in exps else c), x
    if not again:
        return e
    return _prod(rest + [_elementary("exp", c * x, kinds) for c, x in exps.values()])


def _times(factors, kinds):
    """The product of the factors, multiplied one by one from the left as
    SymPy's operators do (2*(x + 1)*y is y*(2*x + 2))."""
    r = _E.SR(1)
    for f in factors:
        r = _oo_prod([r, f], kinds) if _has_inf(r._s) or _has_inf(f._s) else _tidy(r * f, kinds)
    return r


# (the classes of a product's or a sum's arguments in SymPy's order, Basic.compare; any other class after them, by
# its name)
_ARG_CLASSES = {"ce": 10, _E.pi._s: 11, _IMAGINARY_UNIT._s: 12, "c+": 3, "c-": 6}
_ARG_KINDS = {"sym": 13, "pow": 14, "mul": 15, "add": 16, "abs": 20}


def _arg_class(e):
    if e._s in _ARG_CLASSES:
        return _ARG_CLASSES[e._s], ""
    k = _kind(e)
    if k == "num":
        v = _num(e)
        if isinstance(v, float):
            return 9, ""
        special = {0: 0, 1: 1, (1, 2): 2, -1: 5}
        return special.get(v, 8 if isinstance(v, tuple) else 7), ""
    if e._s.startswith("D"):
        return 17, ""
    if k in _ARG_KINDS:
        return _ARG_KINDS[k], ""
    return 99, (k or _CONSTANTS.get(e._s, ("",))[0]).rpartition(":")[2]


def _compare(a, b):
    """SymPy's Basic.compare."""
    if a._s == b._s:
        return 0
    x, y = _arg_class(a), _arg_class(b)
    if x == y:
        k = _kind(a)
        if k == "num":
            x, y = _num(a), _num(b)
        elif k == "sym":
            x, y = str(a), str(b)
        else:
            x, y = [_arguments(e) if k in ("add", "mul") else list(e.operands()) for e in (a, b)]
            if len(x) == len(y):
                for f, g in zip(x, y):
                    c = _compare(f, g)
                    if c:
                        return c
                return 0
            x, y = len(x), len(y)
    return (x > y) - (x < y)


def _arguments(e):
    """The operands of a sum or product in the order of SymPy's args."""
    import functools
    ops = list(e.operands())
    return ([f for f in ops if _kind(f) == "num"]
            + sorted([f for f in ops if _kind(f) != "num"], key=functools.cmp_to_key(_compare)))


def _fn_diff(e, v, kinds):
    """The derivative of e in symbol v by SymPy's rules, for an e with one of
    these functions."""
    if str(v) not in e._names():
        return _E.SR(0)
    if e.is_symbol():
        return _E.SR(1)
    k = _kind(e)
    args = _arguments(e) if k in ("add", "mul") else e.operands()
    if k == "add":
        return _sum([_fn_diff(a, v, kinds) for a in args])
    if k == "mul":
        out = []
        for i, a in enumerate(args):
            d = _fn_diff(a, v, kinds)
            if not d.is_zero():
                out.append(_tidy(_prod(args[:i] + [d] + args[i + 1:]), kinds))
        return _sum(out)
    if k == "pow":
        (b, x), (db, dx) = args, [_fn_diff(a, v, kinds) for a in args]
        d = _E.SR(0)
        if not dx.is_zero():
            d = d + _times([dx, _elementary("log", b, kinds)], kinds)
        if not db.is_zero():
            d = d + _times([db, x, _power(b, _E.SR(-1), kinds)], kinds)
        return _times([e, d], kinds)
    u = args[0]
    if len(args) == 1:
        d = _fn_diff(u, v, kinds)
        if k == "abs":
            if _root_sign(u, kinds) is None:
                raise _not_covered("diff of %s (Abs of an expression not known to be real)" % _show(e))
            return _times([d, _sgn(u, kinds)], kinds)
        name = k[len(_FN):] if k.startswith(_FN) else None
        if name == "exp":
            return _times([e, d], kinds)
        if name == "log":
            return _times([_power(u, _E.SR(-1), kinds), d], kinds)
        if name == "sin":
            return _times([_elementary("cos", u, kinds), d], kinds)
        if name == "cos":
            return _times([-_elementary("sin", u, kinds), d], kinds)
        if name == "tan":
            return _times([e ** 2 + 1, d], kinds)
        if k.startswith(_UNDEFINED):
            # (f'(u)*u', by the engine for a symbol in place of u, which it leaves as it is)
            t = _E._sym_s("fn!")
            f = _E.diff(_E.Expression(e._s[:-len(u._s) - 1] + t + "}"), _E.Expression(t))
            return _times([_E.Expression(f._s.replace("{" + t + "}", "{" + u._s + "}")), d], kinds)
    raise _not_covered("diff of %s" % _show(e))


def _fn_expand(e, kinds):
    """The hints log and power_exp of SymPy's expand, inside every function
    too, which _expand's products and powers go between."""
    if not _has_fn(e._s):
        return _expand(e)
    r = _norm(_expand(_in_functions(_expand_log(e, kinds), lambda f: _fn_expand(f, kinds), kinds)), kinds)
    r = _norm(_expand(_split_exps(r, kinds)), kinds)
    # (then the products and logs again until nothing changes, as SymPy's: log(exp(x + 1)) is log(exp(x)) + 1)
    while _FN + "log" in r._s:
        e, r = r, _norm(_expand(_in_functions(_expand_log(r, kinds), lambda f: _norm(_expand(f), kinds), kinds)), kinds)
        if _same(e, r):
            break
    return r


def _in_functions(e, f, kinds):
    """e with f applied to the arguments of its functions."""
    k = _kind(e)
    if k in ("num", "sym", None) or not _has_fn(e._s):
        return e
    if k.startswith(_FN):
        return _elementary(k[len(_FN):], f(e.operands()[0]), kinds)
    new = [_in_functions(a, f, kinds) for a in e.operands()]
    if k == "pow":
        return _power(new[0], new[1], kinds)
    return _sum(new) if k == "add" else _times(new, kinds) if k == "mul" else _rebuilt(e, new)


def _split_exps(e, kinds):
    k = _kind(e)
    if k in ("num", "sym", None) or _FN + "exp" not in e._s:
        return e
    if _is_fn(e, "exp") and _kind(e.operands()[0]) == "add":
        return _times([_exp(t, kinds) for t in e.operands()[0].operands()], kinds)
    if k.startswith(_FN):
        return e
    new = [_split_exps(a, kinds) for a in e.operands()]
    if k == "pow":
        return _power(new[0], new[1], kinds)
    return _sum(new) if k == "add" else _times(new, kinds) if k == "mul" else _rebuilt(e, new)


def _expand_log(e, kinds):
    """SymPy's log hint: the log of a product's positive factors, of a
    positive base's real power, of a fraction and of an integer that is a power."""
    k = _kind(e)
    if k in ("num", "sym", None) or _FN + "log" not in e._s:
        return e
    new = [_expand_log(a, kinds) for a in e.operands()]
    if k == "pow":
        return _power(new[0], new[1], kinds)
    if k in ("add", "mul"):
        return _sum(new) if k == "add" else _times(new, kinds)
    if not k.startswith(_FN):
        return _rebuilt(e, new)
    u = new[0]
    return _log_expanded(u, kinds) if _is_fn(e, "log") else _elementary(k[len(_FN):], u, kinds)


def _log_expanded(u, kinds):
    def one(x):
        if _frac(x) is not None:
            return _log_expanded(x, kinds)  # (log(1/8) is -log(8) already, and -3*log(2) here)
        r = _elementary("log", x, kinds)
        return _log_expanded(x, kinds) if _is_fn(r, "log") else r
    k, q = _kind(u), _frac(u)
    if _has_inf(u._s):
        return _elementary("log", u, kinds)  # (log(oo*x) stays)
    if q is not None:
        if q.denominator != 1:
            return one(_sr(q.numerator)) - one(_sr(q.denominator))
        p = _perfect_power(q.numerator) if q > 1 else None
        return p[1] * _elementary("log", _sr(p[0]), kinds) if p else _elementary("log", u, kinds)
    if k == "mul":
        out, rest = [], []
        for f in _arguments(u):
            if not _bounded(f):
                rest.append(f)
            elif _positive(f, kinds):
                out.append(one(f))
            elif _negative(f, kinds):
                # (not taken apart again, as SymPy's: -cos(2) has the factor cos(2), negative too)
                out.append(_elementary("log", -f, kinds))
                rest.append(_E.SR(-1))
            else:
                rest.append(f)
        return _sum(out + ([_elementary("log", _prod(rest), kinds)] if rest else []))
    if k == "pow" or _is_fn(u, "exp"):
        b, x = u.operands() if k == "pow" else (_E.e, u.operands()[0])
        v = _frac(x)
        if (_root_sign(x, kinds) is not None and _positive(b, kinds) and _bounded(u)
                or v is not None and -1 < v <= 1):
            return x * one(b)
    return _elementary("log", u, kinds)


def _fn_call(name, arg):
    """The public functions: name of a SymPy value, a number or a string."""
    if isinstance(arg, str):
        arg = sympify(arg)
    if isinstance(arg, _EvalFloat) or isinstance(arg, bool):
        raise _not_covered("%s of %r" % (name, arg))
    if isinstance(arg, _Float53):
        return _float53_from(_fn_float(name, arg._exact))
    if _numpy_array(arg):
        return sympify(arg)  # (refused)
    e = _engine(arg)
    if e is None:
        raise _not_covered("%s of %r" % (name, arg))
    v = _num(e) if _kind(e) == "num" and e._s[0] != "z" else None
    if isinstance(v, float) and _finite(v) and v:
        from fractions import Fraction
        r = _fn_float(name, Fraction(v))
        return _float53_from(r)
    kinds = arg._kinds if isinstance(arg, Expr) else None
    return _wrap(_elementary(name, e, kinds or {}), kinds)


def exp(arg):
    """The exponential function."""
    return _fn_call("exp", arg)


def log(arg, base=None):
    """The natural logarithm, or the one to a base: log(8, 2) is 3."""
    if base is None:
        return _fn_call("log", arg)
    from fractions import Fraction
    arg, base = [Rational(v) if isinstance(v, Fraction) else sympify(v) for v in (arg, base)]
    a, b = [_frac(x._e) if isinstance(x, Expr) else _exact_value(x) if isinstance(x, int) else None for x in (arg, base)]
    if b == 1 or isinstance(base, float) and base == 1 or a is not None and a <= 0 or b is not None and b <= 0:
        raise _not_covered("log of %s to the base %s" % (arg, base))
    if a is None or b is None:
        return _fn_call("log", arg) / _fn_call("log", base)
    n = _multiplicity(b, a)
    r = _wrap(_log(_sr(a / b ** n), {})) / _wrap(_log(_sr(b), {}))
    return n + r if n else r


ln = log


def sin(arg):
    """The sine."""
    return _fn_call("sin", arg)


def cos(arg):
    """The cosine."""
    return _fn_call("cos", arg)


def tan(arg):
    """The tangent."""
    return _fn_call("tan", arg)


# ---------------------------------------------------------------------------
# Substitution, as SymPy's subs: Basic._subs with the _eval_subs of Add, Mul
# and Pow (so (6*X*Y).subs(2*X, 5) is 15*Y and (X**4).subs(X**2, Y) is Y**2)


def _subs_refused(what):
    return NotImplementedError("subs %s is not part of Sagebrush's sympy, which covers %s" % (what, _COVERED))


def _show(e):
    return _Printer(False).doprint(e)


def _is_number(e):
    # (a number itself: sqrt(2) is numeric too, but a power, as in SymPy)
    return e.is_numeric() and e.operator() is None


# SymPy class and printed names for ordering and displaying constant keys.
_CONSTANTS = {_E.pi._s: ("Pi", "pi"), _E.e._s: ("Exp1", "E"),
              _E.euler_gamma._s: ("EulerGamma", "EulerGamma"), _IMAGINARY_UNIT._s: ("ImaginaryUnit", "I"),
              "c+": ("Infinity", "oo"), "c-": ("NegativeInfinity", "-oo")}


def _kind(e):
    if _is_number(e):
        return "num"
    if e.is_symbol():
        return "sym"
    return _opname(e)


def _key(e):
    """A key equal for equal engine expressions, as SymPy's == compares
    them: 2 and 2.0 differ, and so do two floats printed alike."""
    k = _kind(e)
    if k == "num":
        v = _num(e)
        if isinstance(v, tuple):
            return ("q",) + v
        return ("i", v) if isinstance(v, int) else ("f", "nan" if v != v else v)
    if k == "sym":
        return ("s", str(e))
    if k is None:
        # Constants have neither an operator nor operands.
        return ("constant", e._s)
    if e._s.startswith("D"):
        # The operator alone omits the order and argument indices.
        k = e._s.partition("{")[0]
    ks = [_key(o) for o in e.operands()]
    if k in ("add", "mul"):
        ks.sort(key=repr)
    return (k,) + tuple(ks)


def _same(a, b):
    return _key(a) == _key(b)


def _frac(e):
    """Rational number e as a Fraction, or None for a float or a non-number."""
    from fractions import Fraction
    if _kind(e) != "num" or e._s[0] == "z":
        return None
    v = _num(e)
    if isinstance(v, tuple):
        return Fraction(*v)
    return None if isinstance(v, float) else Fraction(v)


def _sr(v):
    """Fraction, int or float v as an engine number."""
    if isinstance(v, float):
        return _E.SR(v)
    if getattr(v, "denominator", 1) != 1:
        return _E.SR(int(v.numerator)) / int(v.denominator)
    return _E.SR(int(v))


def _sum(xs):
    xs = list(xs)
    if any(_has_inf(x._s) for x in xs):
        return _oo_sum(xs)
    r = _E.SR(0)
    for x in xs:
        r = r + x
    return r


def _rebuilt(e, args):
    """The engine expression e with the arguments args."""
    k = _kind(e)
    if k and k.startswith(_UNDEFINED) and e._s.startswith("F"):
        return _E._one("fun", k, args[0]._s)
    if k and k.startswith(_FN):
        return _elementary(k[len(_FN):], args[0], {})
    return e.operator()(*args)


def _prod(xs, kinds=None):
    # (the numbers last: the engine distributes a number over a sum only when the rest is that sum alone, as
    # SymPy's Mul of these factors; 4*(X + 1) first, then Z, would give (4*X + 4)*Z)
    if any(_has_inf(x._s) for x in xs):
        return _oo_prod(xs, kinds)
    r = _E.SR(1)
    for x in [x for x in xs if _kind(x) != "num"] + [x for x in xs if _kind(x) == "num"]:
        r = r * x
    return r


def _sub(e, old, new, kinds):
    """SymPy's Basic._subs: e with old replaced by new."""
    if _same(e, old):
        return new
    k = _kind(e)
    if e._s.startswith("D") and k == _kind(old) and _key(e)[1:] == _key(old)[1:]:
        # Replacing the differentiated call itself needs an unevaluated
        # derivative of the replacement, which the engine cannot represent.
        raise _subs_refused("inside a derivative")
    if k == "num":
        # (SymPy's Number._eval_subs: old the negative of the number gives -new, (4*Y + 1).subs(-1, Z) is 4*Y - Z)
        return _minus(new) if _same(old, -e) else e
    rv = None
    if k == "add":
        rv = _add_subs(e, old, new, kinds)
    elif k == "mul":
        rv = _mul_subs(e, old, new, kinds)
    elif k == "pow":
        rv = _pow_subs(e, old, new, *e.operands(), kinds)
    elif k == _FN + "exp" and (_is_fn(old, "exp") or old._s == "ce"):
        # (a power of E, as SymPy's: exp(2*x).subs(exp(x), y) is y**2)
        x = e.operands()[0]
        if old._s == "ce":
            return _power(new, _sub(x, old, new, kinds), {})
        a, b = [_coeff_mul(u) for u in (x, old.operands()[0])]
        if _kind(x) == "add":
            raise _subs_refused("of %s in %s (a sum as the exponent)" % (_show(old), _show(e)))
        if _same(a[1], b[1]):
            if a[0] is None or b[0] is None:
                raise _subs_refused("of %s in %s (a Float exponent)" % (_show(old), _show(e)))
            p = a[0] / b[0]
            # (a power that isn't whole for a real exponent: exp(3*r).subs(exp(2*r), y) is y**(3/2))
            if p.denominator == 1 or _root_sign(a[1], kinds) is not None and _bounded(a[1]):
                return _power(new, _sr(p), {})
    elif k == "sym" and _kind(old) == "pow":
        # (SymPy's Symbol._eval_subs: the symbol as its first power, Y.subs(1/Y, Z) is 1/Z)
        rv = _pow_subs(e, old, new, e, _E.SR(1), kinds)
    if rv is not None:
        return rv
    if k == "sym":
        return e
    # (the fallback: old replaced in each argument, the expression rebuilt only when one changed)
    args = list(e.operands())
    hit = False
    for i, a in enumerate(args):
        b = _sub(a, old, new, kinds)
        if not _same(a, b):
            hit = True
            args[i] = b
    if not hit:
        return e
    if k == "add":
        return _sum(args)
    if k == "mul":
        return _prod(args)
    if k == "pow":
        return _power(args[0], args[1], {})
    return _rebuilt(e, args)


def _coeff_add(e):
    """SymPy's as_coeff_Add: the number term of e and the rest."""
    if _kind(e) == "add":
        ops = list(e.operands())
        nums = [t for t in ops if _kind(t) == "num"]
        if nums:
            return nums[0], _sum([t for t in ops if _kind(t) != "num"])
    elif _kind(e) == "num":
        return e, _E.SR(0)
    return _E.SR(0), e


def _add_args(e):
    return list(e.operands()) if _kind(e) == "add" else [e]


def _add_subs(e, old, new, kinds):
    """SymPy's Add._eval_subs: a sum inside a larger sum, (X + Y + Z).subs(X + Y, 5)."""
    if _kind(old) != "add":
        return None
    cs, ts = _coeff_add(e)
    co, to = _coeff_add(old)
    rat = _frac(cs) is not None and _frac(co) is not None
    if rat:
        if _same(ts, to):
            return _sum([new, cs, -co])
        if _same(ts, -to):
            return _sum([_minus(new), cs, co])
    if rat or _same(cs, co):
        args_self = _add_args(ts)
        if len(_add_args(to)) < len(args_self):
            self_keys = [_key(a) for a in args_self]
            for sgn, rest in ((1, to), (-1, -to)):
                old_keys = set(_key(a) for a in _add_args(rest))
                if old_keys < set(self_keys):
                    ret = [a for a, k in zip(args_self, self_keys) if k not in old_keys]
                    head = [new, cs, -co] if sgn > 0 else [_minus(new), cs, co]
                    return _sum(head + [_sub(s, old, new, kinds) for s in ret])
    return None


def _pow_subs(e, old, new, b, x, kinds):
    """SymPy's Pow._eval_subs for e = b**x: (X**4).subs(X**2, Y) is Y**2,
    (4**X).subs(2**X, Y) is Y**2."""
    if _same(old, b):
        return _power(new, _sub(x, old, new, kinds), {})
    if _kind(old) != "pow":
        return None
    ob, ox = old.operands()
    if _same(x, ox) and _kind(b) == "num" and _kind(ob) == "num":
        # (SymPy's rule: log(b, ob) a number, which for two integers is b an exact power of ob; a symbol's log
        # base anything is none)
        fb, fo = _frac(b), _frac(ob)
        if fb is None or fo is None or fb.denominator != 1 or fo.denominator != 1 or fb < 2 or fo < 2:
            raise _subs_refused("of %s in %s (number bases that are not integers above 1)" % (_show(old), _show(e)))
        n, r = 0, int(fb)
        while r % int(fo) == 0:
            r //= int(fo)
            n += 1
        if n and r == 1:
            return _power(new, _E.SR(n), {}) if _has_inf(new._s) else new ** n
    if _same(b, ob):
        if _kind(ox) == "num" and _kind(x) == "add":
            # (X**(Y + 1/2) may be sqrt(X)*X**Y, whose factors SymPy's subs takes one by one: the engine keeps one form)
            raise _subs_refused("of %s in %s (a sum as the exponent)" % (_show(old), _show(e)))
        if _kind(ox) == "num" and _kind(x) != "num":
            return None  # (no whole power of old: only the base and the exponent themselves are looked at)
        if _kind(x) != "num" or _kind(ox) != "num":
            raise _subs_refused("of %s in %s (a symbolic exponent)" % (_show(old), _show(e)))
        fx, fox = _frac(x), _frac(ox)
        if fx is None or fox is None:
            # (a float exponent: SymPy's Float quotient, an integer value combining)
            p = float(_num(x) if fx is None else fx) / float(_num(ox) if fox is None else fox)
            if p == int(p) or _kind(b) == "num" and _num(b) > 0:
                return _power(new, _E.SR(p), {})
            return None
        p = fx / fox
        # ((b**ox)**p is b**x for an integer p, or a fractional one on a positive base)
        if p.denominator == 1 or _kind(b) == "num" and _frac(b) is not None and _frac(b) > 0:
            return _power(new, _sr(p), {})
    return None


def _coeff_mul(e):
    """e's number factor as a Fraction (None for a Float) and the rest."""
    if _kind(e) == "num":
        return _frac(e), _E.SR(1)
    c = _mul_coeff(e) if _kind(e) == "mul" else None
    return _frac(_E.SR(1) if c is None else c), _prod([f for f in e.operands() if _kind(f) != "num"]) if c is not None else e


def _mul_coeff(e):
    """The number factor of product e (SymPy's args[0] when a Number), or None."""
    for f in e.operands():
        if _kind(f) == "num":
            return f
    return None


def _base_exp(f, old, e):
    """Factor f of a product as (key, base, exponent): the exponent a
    Fraction, or a float with its own key (SymPy's base**1.0, apart from
    base)."""
    from fractions import Fraction
    if _kind(f) != "pow":
        return _key(f), f, Fraction(1)
    b, x = f.operands()
    if _kind(b) == "num" or _kind(x) != "num":
        raise _subs_refused("of %s in %s (a power of a number or a symbolic exponent)" % (_show(old), _show(e)))
    fx = _frac(x)
    if fx is None:
        # (a float exponent's coefficient is 1 in SymPy: X**2.5 is a base of its own, to the power 1)
        return _key(f), f, Fraction(1)
    return _key(b), b, fx


def _rejoin(b, x):
    """SymPy's rejoin: b**x, a power b's exponent times x (X**2.5 to the 2 is X**5.0)."""
    if _kind(b) == "pow":
        bb, bx = b.operands()
        if _kind(bx) == "num":
            if _frac(bx) is not None:
                return bb ** _sr(_frac(bx) * x)
            # (a float times a rational: SymPy's Float, a zero one exact)
            return bb ** _E.SR(float(_num(bx)) * float(x)) if x else _E.SR(1)
    return b ** _sr(x)


def _multiplicity(p, n):
    """SymPy's multiplicity(p, n) for rationals: the largest m with p**m dividing n."""

    def mi(p, n):
        n, m = abs(n), 0
        if p < 2 or n == 0:
            return 0
        while n % p == 0:
            n //= p
            m += 1
        return m

    pp, pq, np_, nq = p.numerator, p.denominator, n.numerator, n.denominator
    if pq == 1 and nq == 1:
        return mi(pp, np_)
    if pq == 1:
        if np_ == 1:
            return -mi(pp, nq)
        return mi(pp, np_) - mi(pp, nq)
    if pp == 1:
        return mi(pq, nq)
    return min(mi(pp, np_), mi(pq, nq)) - min(mi(pq, np_), mi(pp, nq))


def _mul_subs(e, old, new, kinds):
    """SymPy's Mul._eval_subs for commutative factors: (6*X*Y).subs(2*X, 5)
    is 15*Y, (X**2*Y**2).subs(X*Y, 5) is 25."""
    from fractions import Fraction
    if _kind(old) != "mul":
        return None
    if _exps(old._s) and _exps(e._s):
        raise _subs_refused("of %s in %s (products with exp)" % (_show(old), _show(e)))
    co_old = _mul_coeff(old)
    # (keep the replacement literal so -2*X doesn't replace 4*X)
    if co_old is not None and _num_sign(co_old) < 0:
        cs = _mul_coeff(e)
        if cs is not None:
            if _num_sign(cs) < 0:
                return _sub(e, -old, _minus(new), kinds)
            return None
    rv = None
    # (the denominator's factors given a chance first, as SymPy's fraction(self))
    numer, denom = [], []
    for f in e.operands():
        if _kind(f) == "pow":
            b, x = f.operands()
            if _kind(x) != "num":
                raise _subs_refused("of %s in %s (a symbolic exponent)" % (_show(old), _show(e)))
            if _num_sign(x) < 0:
                denom.append(b if _key(x) == ("i", -1) else b ** -x)
            else:
                numer.append(f)
        elif _kind(f) == "num" and _frac(f) is not None and _frac(f).denominator != 1:
            q = _frac(f)
            if q.numerator != 1:
                numer.append(_E.SR(q.numerator))
            denom.append(_E.SR(q.denominator))
        else:
            numer.append(f)
    e2 = e
    if denom:
        a, b = _sub(_prod(numer), old, new, kinds), _sub(_prod(denom), old, new, kinds)
        e2 = _prod([a, _power(b, _E.SR(-1), {})]) if _has_inf(a._s + b._s) else a / b
        if _kind(e2) != "mul":
            return _sub(e2, old, new, kinds)
        if not _same(e2, e):
            rv = e2
    co_self = _mul_coeff(e2)
    fs, fo = (None if co_self is None else _frac(co_self)), (None if co_old is None else _frac(co_old))
    co_xmul = None
    if fo is not None and fs is not None:
        if fo != fs:
            # (SymPy's extract_multiplicatively for rationals)
            q = fs / fo
            if not (fs.denominator == 1 and q.denominator != 1 or fs > 0 and q < 0):
                co_xmul = q
    elif fo is not None:
        return rv
    c = {}

    def put(d, k, b, x):
        if k in d:
            d[k] = (d[k][0], d[k][1] + x)
        else:
            d[k] = (b, x)

    for f in e2.operands():
        put(c, *_base_exp(f, old, e))
    old_c = {}
    for f in old.operands():
        put(old_c, *_base_exp(f, old, e))
    co_residual = Fraction(1)
    if co_xmul and abs(fo) != 1:
        # (the coefficient as a power of old's: 4*X is 2**2*X for 2*X)
        mult = _multiplicity(abs(fo), fs)
        del c[_key(co_self)]
        put(c, _key(co_old), co_old, Fraction(mult))
        co_residual = fs / fo ** mult

    def sign(x):
        return (x > 0) - (x < 0)

    if len(old_c) > len(c) or set(old_c) - set(c) or any(sign(c[k][1]) != sign(old_c[k][1]) for k in old_c):
        return rv
    rat = []
    for k in old_c:
        a, b = c[k][1], old_c[k][1]
        # (SymPy's ndiv: how many times b divides a extractively, 1/4 dividing 1/2 but not the other way)
        r = int(a / b) if not b.denominator % a.denominator or not a.denominator % b.denominator else 0
        if not r:
            return rv
        rat.append(r)
    cdid = min(rat)
    margs = [_power(new, _E.SR(cdid), {}) if _has_inf(new._s) else new ** cdid]
    for k, (b, x) in c.items():
        if k in old_c:
            margs.append(_rejoin(b, x - old_c[k][1] * cdid))
        else:
            margs.append(_rejoin(_sub(b, old, new, kinds), x))
    return _prod(margs + [_sr(co_residual)])


def _num_sign(e):
    v = _num(e)
    return _sign(v)


def _nodes(e):
    """SymPy's node count of e, for ordering a dict's substitutions."""
    k = _kind(e)
    if k in ("num", "sym"):
        # (a Float counts half, as SymPy's _node_count)
        return 0.5 if k == "num" and isinstance(_num(e), float) and not _isnan_num(e) else 1
    # In a dict, substitute a derivative before its differentiated call.
    return 1 + int(e._s.startswith("D")) + sum(_nodes(o) for o in e.operands())


_ONE_KEY = ((1, 0, "Number"), (0, ()), (), 1)


def _class_key(e):
    """The first part of SymPy's sort key of e: the class of e without its
    coefficient, a power's base's class."""
    k = _kind(e)
    if k == "num":
        return (1, 0, "Number")
    if k == "mul":
        factors = [f for f in e.operands() if _kind(f) != "num"]
        if len(factors) > 1:
            return (3, 0, "Mul")
        e, k = factors[0], _kind(factors[0])
    if k == "pow":
        e = e.operands()[0]
        k = _kind(e)
    if e._s in ("c+", "c-"):
        return (1, 0, "Number")
    if e._s in _CONSTANTS:
        return (2, 0, _CONSTANTS[e._s][0])
    keys = {"num": (1, 0, "Number"), "sym": (2, 0, "Symbol"), "add": (3, 1, "Add"), "mul": (3, 0, "Mul")}
    return keys.get(k, (9,))


def _sort_key(e):
    """SymPy's default_sort_key of e for numbers, symbols, and products of
    powers of symbols with number exponents; None for anything else."""
    k = _kind(e)
    if e._s in ("c+", "c-"):
        return (_class_key(e), (0, ()), (), float("inf" if e._s == "c+" else "-inf"))
    if e._s in _CONSTANTS:
        return (_class_key(e), (1, (_CONSTANTS[e._s][1],)), _ONE_KEY, 1)
    if k == "num":
        v = _frac(e)
        return ((1, 0, "Number"), (0, ()), (), float(_num(e)) if v is None else v)
    coeff = 1
    factors = [e]
    if k == "mul":
        factors = [f for f in e.operands() if _kind(f) != "num"]
        c = _mul_coeff(e)
        if c is not None:
            coeff = _sort_key(c)[3]
    if len(factors) > 1:
        ks = [_sort_key(f) for f in factors]
        if None in ks:
            return None
        return ((3, 0, "Mul"), (len(ks), tuple(sorted(ks))), _ONE_KEY, coeff)
    f, x = factors[0], _ONE_KEY
    if _kind(f) == "pow":
        f, ex = f.operands()
        if _kind(ex) != "num":
            return None
        x = _sort_key(ex)
    if _kind(f) != "sym":
        return None
    return ((2, 0, "Symbol"), (1, (str(f),)), x, coeff)


def _isnan_num(e):
    return _kind(e) == "num" and _isnan(_engine_number(e))


def _subs_nan(e, o, n, kinds, ko):
    """e with o replaced by the NaN n: nan where o is (the engine's own 0*nan
    and 0**nan are 0, as Sage's), e itself where it isn't."""
    names = e._names()
    if o.is_symbol():
        return (n, None) if str(o) in names else (e, kinds)
    # (any other o replaced by a new symbol first, as SymPy's _subs finds it)
    w = "_nan"
    while w in names or w in o._names():
        w += "_"
    r, rk = _subs1(e, o, _E.Expression(_E._sym_s(w)), kinds, ko, {})
    return (n, None) if w in r._names() else (r, rk)


def _infinite(e):
    """Whether e is an infinity, or a product with one."""
    c = e if _kind(e) == "num" else _mul_coeff(e) if _kind(e) == "mul" else None
    v = None if c is None else _num(c)
    return isinstance(v, float) and abs(v) == float("inf")


def _is_zero_power(e):
    return _kind(e) == "pow" and _kind(e.operands()[1]) == "num" and _num(e.operands()[1]) == 0


def _is_float_zero_power(e):
    """Whether e is b**0.0, which SymPy knows more of than it looks (r**0.0 is
    real for a real r)."""
    return _is_zero_power(e) and _frac(e.operands()[1]) is None


def _zero_terms(e):
    """The powers 0.0 in e that stand with a number alone, as in 1 - X**0.0."""
    k = _kind(e)
    if k in ("num", "sym"):
        return set()
    ops = e.operands()
    if k == "mul" and len(ops) == 2 and _kind(ops[0]) == "num" and _is_zero_power(ops[1]):
        return {ops[1]._s}
    return set().union(*[_zero_terms(f) for f in ops])


def _zero_powers(e, keep=False):
    """e with each power 0.0 of a product or of a power 1, as SymPy's Pow makes
    it, and in a product each power 0.0 ((X*Y)**0.0 is 1 and Y*X**0.0 is Y,
    X**0.0 stays); the engine keeps them.  A number times a power that keep has
    (True for any) stays, 1 - X**0.0."""
    k = _kind(e)
    if k not in ("add", "mul", "pow"):
        return e
    ops = list(e.operands())
    if k == "pow" and _kind(ops[0]) in ("mul", "pow", _FN + "exp") and _is_zero_power(e):
        return _E.SR(1)
    if k == "mul" and not (keep and len(ops) == 2 and _kind(ops[0]) == "num" and _is_zero_power(ops[1])
                           and _kind(ops[1].operands()[0]) not in ("mul", "pow", _FN + "exp")
                           and (keep is True or ops[1]._s in keep)):
        ops = [a for a in ops if not _is_zero_power(a)]
        if len(ops) != len(e.operands()):
            return _zero_powers(_prod(ops), keep) if ops else _E.SR(1)
    new = [_zero_powers(a, keep) for a in ops]
    if all(a is b for a, b in zip(ops, new)):
        return e
    return _sum(new) if k == "add" else _prod(new) if k == "mul" else new[0] ** new[1]


def _subs_plain(e, o, n, kinds):
    """subs(o, n) of engine expression e, its symbols without assumptions."""
    # (a symbol through the engine's own subs, which is SymPy's for one; anything else as SymPy's _subs)
    if o.is_symbol():
        try:
            return e.subs({o: n})
        except NotImplementedError as x:
            # (a value on the way past a float's range, which SymPy's Float holds: ((1e150*X)**2.0).subs(X, 1e-200)
            # is 1e300 times 1e-400, 1.00000000000000e-100 there; computed as SymPy's Floats when the result is a
            # Float a float holds)
            if "past the double range" not in str(x):
                raise
            v = _float_value(e, o, n)
            if v is None or not v[1] or not (v[0] == 0 or 2.2250738585072014e-308 <= abs(v[0]) <= 1.7976931348623157e308):
                raise
            return _E.SR(float(v[0]))
    if not set(o._names()).issubset(e._names()):
        return e  # (o isn't in e)
    return _sub(e, o, n, kinds)


def _subs_power(e, t, q, n):
    """Engine expression e with n for the power t**q of its positive base t,
    as SymPy's: t**k for a number k is n**(k/q), one power (through t =
    n**(1/q), sqrt(t).subs(sqrt(t), x) was sqrt(x**2), another value at x =
    -1); any other t that is a symbol is n**(1/q), so (t**x).subs(sqrt(t), y)
    is (y**2)**x."""
    k = _kind(e)
    if _same(e, t):
        return _power(n, 1 / q, {}) if k == "sym" else e
    if k in ("num", "sym"):
        return e
    args = e.operands()
    if not args or t._names() and not e._names():
        return e
    if k == "pow" and _same(args[0], t):
        x = args[1]
        if _kind(x) == "num":
            return n if _same(x, q) else _power(n, x / q, {})
        if _kind(x) == "add":
            # (as in _pow_subs: t**(x + 1/2) may be sqrt(t)*t**x)
            raise _subs_refused("of %s in %s (a sum as the exponent)" % (_show(t ** q), _show(e)))
        x = _subs_power(x, t, q, n)
        if _kind(t) != "sym":
            return t ** x
        r = 1 / q
        return _power(_power(n, r, {}), x, {})
    new = [_subs_power(a, t, q, n) for a in args]
    return _sum(new) if k == "add" else _prod(new) if k == "mul" else _rebuilt(e, new)


def _subs1(e, o, n, kinds, ko, kn):
    """_subs_one, with SymPy's NaN and its powers 0.0."""
    if _isnan_num(o):
        return (n, kn) if _isnan_num(e) else (e, kinds)  # (nan.subs(nan, 5) is 5)
    v = _num(n) if _kind(n) == "num" else None
    if isinstance(v, float) and v != v:
        if any((ko.get(m) == "positive") != (kinds.get(m) == "positive") for m in set(e._names()) & set(o._names())):
            return e, kinds  # (another symbol of that name, as in _subs_one)
        return _subs_nan(e, o, n, kinds, ko)
    r, rk = _subs_one(e, o, n, kinds, ko, kn)
    z = _zero_powers(r, _zero_terms(e)) if _ZERO_POWER[0] in r._s or _ZERO_POWER[1] in r._s else r
    return r if z is r else _norm(z, rk or {}) if _rooted(z) else z, rk


def _subs_one(e, o, n, kinds, ko, kn):
    """subs(o, n) of engine expression e, whose symbols have the assumptions
    kinds, o's ko and n's kn: the result, in _norm's form, and its symbols'
    assumptions."""
    if not (kinds or ko or kn):
        if o._s[0] == "P" and not o._names():
            b, x = o.operands()
            if _kind(b) != "num" and _kind(x) == "num" and _positive(b, {}):
                # (a positive constant's power, as a positive t's below: (x/pi).subs(pi**2, 4) is x/2)
                return _norm(_subs_power(e, b, x, n), {}), None
        return _subs_norm(e, o, n, {}), None
    names = set(e._names())
    if any((ko.get(m) == "positive") != (kinds.get(m) == "positive") for m in names.intersection(o._names())):
        # (o has another symbol than e's of a name, a plain t for a positive t: not in e, as in SymPy)
        return e, kinds
    r, gone = None, o
    if _kind(o) == "pow":
        b, x = o.operands()
        if _kind(b) != "num" and _kind(x) == "num" and not x.is_zero() and _positive(b, kinds):
            # (a positive t's power, as SymPy's: t**2 -> 9 is t -> 3, so (t**3).subs(t**2, 4) is 8)
            r, gone = _subs_power(e, b, x, n), b
    kept = names - set([str(gone)]) if gone.is_symbol() else names
    new = set(n._names())
    out, mixed = {}, []
    for m in kept | new:
        ks = set([kinds.get(m)] if m in kept else []) | set([kn.get(m)] if m in new else [])
        if "positive" in ks and len(ks) > 1:
            mixed.append(m)
        elif len(ks) == 1 and None not in ks:
            out[m] = ks.pop()
    r = _subs_norm(e, o, n, out) if r is None else _norm(r, out)
    left = r._names()
    for m in mixed:
        if m in left:
            raise _mixed(m)
    return r, dict((m, k) for m, k in out.items() if m in left)


def _subs_infinity(e, o, n, kinds):
    """subs(o, n) for an infinity o: a sum with the number -o has that one
    replaced, by -n, and nothing else, as SymPy's Add."""
    if _same(e, o):
        return n
    k = _kind(e)
    args = () if k in ("num", "sym", None) else e.operands()
    if not args:
        return e
    minus = -o
    if k == "add" and _num_sign(o) > 0 and any(_same(a, minus) for a in args):
        return _oo_norm(e, kinds, minus, _minus(n))
    new = [_subs_infinity(a, o, n, kinds) for a in args]
    if all(map(_same, args, new)):
        return e
    if any(map(_isnan_num, new)):
        return _E.SR(float("nan"))
    return _sum(new) if k == "add" else _prod(new, kinds) if k == "mul" else _power(new[0], new[1], kinds) if k == "pow" \
        else _rebuilt(e, new)


def _subs_norm(e, o, n, kinds):
    """subs(o, n) of engine expression e in _norm's form, the symbols of the
    result with the assumptions kinds."""
    if _has_inf(e._s) or _has_inf(n._s):
        if not (o.is_symbol() or _is_inf(_num(o) if _kind(o) == "num" else None)):
            e, o, n = _subs_plain(e, o, n, kinds), None, None
        if o is not None and _kind(o) == "num":
            return _oo_norm(_subs_infinity(e, o, n, kinds), kinds)
        return _oo_norm(e, kinds, o, n)
    if not kinds and o.is_symbol() and "}{f" not in e._s and n._s[0] != "f" and not _has_fn(e._s):
        # (the engine's own subs, where its result is seen to be in that form)
        r = _subs_plain(e, o, n, kinds or {})
        if _in_form(r) or not _rooted(r):
            return r
    if o.is_symbol() and _rooted(e):
        # (the engine's own subs would make 2**(2/3)*3**(1/3) of the 12**(1/3) of x**(1/3) at 12, and take a
        # number's Float power in a double)
        try:
            return _norm(e, kinds, o, n)
        except NotImplementedError as x:
            if "past the double range" not in str(x):
                raise
    r = _subs_plain(e, o, n, kinds or {})
    if not _rooted(r) and not (kinds and ("P{P" in r._s or "P{n0/1;" in r._s)):
        return r
    try:
        return _norm(r, kinds)
    except NotImplementedError as x:
        if "past the double range" not in str(x):
            raise
        return r


def _float_value(e, o, n):
    """The value of e with symbol o replaced by number n as SymPy's numbers
    compute it, (Fraction, whether a Float), with no bound on a Float's
    exponent: sums, products and powers of rationals and Floats, a Float
    rounded to 53 bits at each operation; None for anything else."""
    from fractions import Fraction
    k = _kind(e)
    if k == "sym":
        return _float_value(n, o, n) if _same(e, o) and _kind(n) == "num" else None
    if k == "num":
        v = _num(e)
        if isinstance(v, float):
            return (Fraction(v), True) if _finite(v) else None
        return Fraction(*v) if isinstance(v, tuple) else Fraction(v), False
    args = [_float_value(a, o, n) for a in e.operands()]
    if None in args:
        return None
    if k in ("add", "mul"):
        r, fl = args[0]
        for a, af in args[1:]:
            if fl or af:
                r = _round53(_round53(r) + _round53(a) if k == "add" else _round53(r) * _round53(a))
            else:
                r = r + a if k == "add" else r * a
            fl = fl or af
        return r, fl
    if k == "pow":
        (b, bf), (x, xf) = args
        if xf and b != 0 and (b > 0 or x.denominator == 1):
            r = _mp_pow(_round53(b), float(x))
        elif bf and not xf and x.denominator == 1 and b != 0:
            r = _mp_pow_int(_round53(b), int(x))
        else:
            return None
        return None if r is None else (r, True)
    return None


def _subs_all(e, args, kinds=None):
    """Engine expression e, whose symbols have the assumptions kinds, with
    subs(*args) applied, as SymPy's subs: the result and its assumptions."""
    try:
        return _subs_pairs(e, args, kinds or {})
    except (ValueError, ZeroDivisionError) as x:
        if "division by zero" not in str(x):
            raise
        # (the engine divided by zero on the way: at a pole SymPy's zoo, (1/X).subs(X, 0), or nan; through an
        # intermediate 1/0, (1/(1/X + 1)).subs(X, 0), or an underflow, SymPy's finite value; refused, never guessed)
        raise _subs_refused("that divides by zero on the way (SymPy's zoo or nan at a pole, or a value SymPy reaches "
                            "another way)") from None


def _subs_pairs(e, args, kinds):
    import itertools
    unordered = False
    if len(args) == 2:
        items = [args]
    elif len(args) == 1 and isinstance(args[0], dict):
        items, unordered = list(args[0].items()), True
    elif len(args) == 1 and isinstance(args[0], (set, frozenset)):
        items, unordered = list(args[0]), True
    elif len(args) == 1 and isinstance(args[0], (list, tuple)):
        items = list(args[0])
    else:
        raise TypeError("subs takes (old, new), a list of (old, new) pairs or a dict")
    seq = []
    for old, new in items:
        old, new = _array_scalar(old), _array_scalar(new)
        o, n = _function_arg(old), _function_arg(new)
        if o is None or n is None:
            raise TypeError("subs: cannot substitute %r for %r" % (new, old))
        if unordered and len(items) > 1 and _is_inf(old):
            raise _subs_refused("of %s with other keys in a dict (pass a list of pairs)" % old)
        ko, kn = getattr(old, "_kinds", None) or {}, getattr(new, "_kinds", None) or {}
        # (SymPy skips a pair that changes nothing; a plain t for a positive or real t changes the symbol, though
        # the engine's expressions are the same: sympify('t**2 - 4').subs(Symbol('t'), t) is in the positive t,
        # whose root is 2 (the second review of #13899))
        if not _same(o, n) or any(ko.get(m) != kn.get(m) for m in o._names()):
            seq.append((o, n, isinstance(new, float) and not _finite(new), ko, kn))
    orders = [seq]
    if unordered:
        numbers = [p[0] for p in seq if _kind(p[0]) == "num"]
        if len(numbers) > 1 and any(_isnan_num(o) for o in numbers):
            raise TypeError("Invalid NaN comparison")  # (as SymPy's sort of the keys)
        # (SymPy's order for a dict: more nodes first, so (X*Y).subs({X: 2, X*Y: 5}) is 5, then its sort key; a
        # later value for an equal key replacing an earlier)
        # (a positive t and a plain t are different keys, though the engine's are the same: (t + 1).subs({t: 2,
        # Symbol('t'): 3}) is 3 (the second review of #13899))
        def dkey(p):
            return _key(p[0]), tuple(sorted(m for m in p[0]._names() if p[3].get(m) == "positive")) if p[3] else ()
        last = {}
        for i, p in enumerate(seq):
            last[dkey(p)] = i
        seq = [p for i, p in enumerate(seq) if last[dkey(p)] == i]

        seq.sort(key=lambda p: -_nodes(p[0]))
        # (ties by SymPy's sort key where it is here; a group of one size with an expression it isn't for (a sum,
        # a power of one) is tried in every order, and the results must agree)
        seq.sort(key=lambda p: (-_nodes(p[0]), _class_key(p[0])))
        choices = []
        total = 1
        for _, g in itertools.groupby(seq, key=lambda p: (_nodes(p[0]), _class_key(p[0]))):
            g = list(g)
            ks = [_sort_key(p[0]) for p in g]
            if None not in ks:
                choices.append([tuple(p for _, _, p in sorted(zip(ks, range(len(g)), g), key=lambda t: t[:2]))])
            else:
                # (the orders are counted before any is built: at most 24 in all)
                total *= (1, 1, 2, 6, 24)[len(g)] if len(g) < 5 else 25
                if total > 24:
                    raise _subs_refused("with a dict of %d expressions of the same size (pass a list of pairs)"
                                        % len(seq))
                choices.append(list(itertools.permutations(g)))
        orders = [[p for g in combo for p in g] for combo in itertools.product(*choices)]
        # (an infinite new value first, as SymPy's)
        orders = [[p for p in s if p[2]] + [p for p in s if not p[2]] for s in orders]
    results = []
    for s in orders:
        r, rk = e, kinds
        odd = False
        for i, (o, n, inf, ko, kn) in enumerate(s):
            r, rk = _subs1(r, o, n, rk or {}, ko, kn)
            r = _reduce_i(r)
            odd = odd or inf
            if odd and i + 1 < len(s) and _odd_number(r) == "nan":
                # (infinities that cancel: nan before the next pair, whose 0 the engine would let absorb it)
                r, rk = _E.SR(float("nan")), None
        results.append((r, rk))
    if any(not _same(r, results[0][0]) for r, _ in results[1:]):
        raise _subs_refused("with a dict whose keys of the same size give different results in different orders "
                            "(SymPy orders them by its sort key; pass a list of pairs)")
    return results[0]


def _order(n):
    """A derivative order as SymPy checks it: a nonnegative integer."""
    if isinstance(n, bool):
        raise TypeError("BooleanAtom not allowed in this context.")
    if isinstance(n, (float, Expr)):
        raise NotImplementedError("a derivative of order %s (SymPy's unevaluated Derivative) is not part of "
                                  "Sagebrush's sympy, which covers %s" % (n, _COVERED))
    if not isinstance(n, int):
        raise TypeError("diff: the order %r is not an integer" % (n,))
    if n < 0:
        raise ValueError("order of differentiation must be nonnegative")
    return int(n)


def diff(f, *symbols):
    """The derivative of f with respect to the given symbols, in order:
    diff(f, X), diff(f, X, Y), diff(f, X, 2), diff(f, (X, 2))."""
    if hasattr(f, "applyfunc"):
        return f.applyfunc(lambda g: diff(g, *symbols))
    if isinstance(f, _Float53):
        # (a constant: its derivative is 0, and order 0 leaves it, as SymPy's; the symbols checked as for any)
        r = diff(Integer(1), *symbols)
        return f if isinstance(r, int) and r == 1 else r
    e = _engine(f)
    if e is None:
        raise TypeError("diff: %r is not an expression" % (f,))
    if not symbols:
        vs = e.variables()
        if not vs:
            if isinstance(f, bool):
                # (True and False are SymPy's booleans, not numbers: no derivative without a variable)
                raise ValueError("\nSince there are no variables in the expression, the variable(s) of\n"
                                 "differentiation must be supplied to differentiate %s" % f)
            # (a constant's derivative is 0, as SymPy's diff(3))
            return Integer(0)
        if len(vs) != 1:
            raise ValueError("diff of an expression of %d symbols needs the symbol" % len(vs))
        symbols = (_symbol(str(vs[0]), f._kinds),)
    # (each variable with its order, as SymPy reads them: X, X 2, or (X, 2); a number follows only a bare symbol)
    spec = []
    last = None
    for s in symbols:
        if isinstance(s, _E.Expression) and s.is_symbol():
            s = _wrap(s)
        if isinstance(s, tuple) and len(s) == 2 and isinstance(s[0], Expr):
            spec.append([s[0], _order(s[1])])
            last = s
        elif isinstance(s, Expr):
            spec.append([s, 1])
            last = s
        elif isinstance(s, int) and not isinstance(s, bool):
            if last is None:
                raise ValueError("First variable cannot be a number: %s" % s)
            if isinstance(last, tuple):
                raise TypeError("tuple %s followed by number %s" % (last, s))
            spec[-1][1] = _order(s)
            last = (last, s)
        else:
            raise TypeError("diff: %r is not a symbol" % (s,))
    if not sum(n for _, n in spec):
        # (order 0 leaves f itself, as SymPy's: diff(X, (X, 0)) is the symbol X, diff(Float(0.0), (X, 0)) 0.0)
        return sympify(f)
    for v, k in spec:
        if k and not v._e.is_symbol():
            # (only a symbol is a variable of differentiation, as SymPy's, checked before any derivative is taken;
            # an order 0 is skipped, as there: diff(X**2, X, (X + 1, 0)) is 2*X)
            raise ValueError("\nCan't calculate derivative wrt %s." % v)
    # (one derivative at a time, stopping at a constant: diff(X**4, (X, 2**32)) is 0 at once, as SymPy's)
    kinds = f._kinds if isinstance(f, Expr) else {}
    for v, n in spec:
        if n and isinstance(f, Expr) and _clash(f, v):
            # (a positive t is another symbol than f's plain t: diff(t, Symbol('t')) is 0, as SymPy's)
            return Integer(0)
        for _ in range(n):
            if not e.variables():
                return Integer(0)
            e = _fn_diff(e, v._e, kinds) if _has_fn(e._s) or _has_inf(e._s) else _diff1(e, v._e, kinds)
            if _rooted(e) and (kinds or "abs1" in e._s or e._s.count("P{n") > 1 or _has_fn(e._s)):
                e = _norm(e, kinds)
    return _wrap(e, kinds)


def _diff1(e, v, kinds):
    """The derivative of engine expression e in symbol v; the Abs of a real
    b has derivative sign(b)*b', as SymPy's (the engine's, through the
    conjugate, isn't SymPy's form)."""
    if "abs1" not in e._s:
        return _E.diff(e, v)
    if _kind(e) == "add":
        return _sum([_diff1(a, v, kinds) for a in e.operands()])
    found = []

    def walk(g):
        if _kind(g) == "abs":
            if not any(_same(g, h) for h in found):
                found.append(g)
        elif _kind(g) not in ("num", "sym"):
            for a in g.operands():
                walk(a)
    walk(e)
    found = [g for g in found if str(v) in g._names()]
    if not found:
        return _E.diff(e, v)
    marks = [_E.Expression(_E._sym_s("abs!%d" % i)) for i in range(len(found))]
    for g in found:
        b = g.operands()[0]
        if _root_sign(b, kinds) is None or any(_kind(a) == "abs" for a in _subexprs(b)):
            raise _not_covered("diff of %s (Abs of an expression not known to be real)" % _show(g))

    def mark(g):
        for h, m in zip(found, marks):
            if _same(g, h):
                return m
        if _kind(g) in ("num", "sym") or not g._names():
            return g  # (a constant such as pi has no operands to rebuild it from)
        new = [mark(a) for a in g.operands()]
        k = _kind(g)
        return _sum(new) if k == "add" else _prod(new) if k == "mul" else _rebuilt(g, new)
    m = mark(e)
    d = _E.diff(m, v)
    for g, a in zip(found, marks):
        b = g.operands()[0]
        d = d + _E.diff(m, a) * _E.sgn(b) * _E.diff(b, v)
    return d.subs(dict(zip(marks, found)))


def _subexprs(e):
    yield e
    if _kind(e) not in ("num", "sym"):
        for a in e.operands():
            for b in _subexprs(a):
                yield b


def _expand(e, inner=False):
    """SymPy's expand of engine expression e: products and integer powers
    multiplied out, term by term; a term whose expanded denominator is a sum
    is each term of its expanded numerator over that sum, as SymPy's
    (1/(x*(x + 1)) is 1/(x**2 + x), (x + 1)/(x*(x - 1)) is x/(x**2 - x) +
    1/(x**2 - x), with no factor cancelled)."""
    if _opname(e) == "add":
        return _sum(_expand(t) for t in e.operands())
    n, d = e.numerator_denominator(normalize=False)
    d = d.expand()
    if _opname(d) != "add":
        return e.expand()
    n = n.expand()
    out = []
    for t in (n.operands() if _opname(n) == "add" else [n]):
        # (a term of the numerator with a denominator of its own joins it to this one, and that product is expanded
        # too, as SymPy's: (1/x + 1)/(x + 1) is 1/(x**2 + x) + 1/(x + 1))
        nt = t.numerator_denominator(normalize=False)[1]
        out.append(_expand(t / d, True) if not inner and not (nt.is_numeric() and _frac(nt) == 1) else t / d)
    return _sum(out)


def _marked(e, marks, stem):
    """e with a new symbol for each infinity that is a factor and each
    constant's infinite power, which marks has by that symbol; a function's
    argument as it is."""
    if not _has_inf(e._s) or _kind(e) not in ("add", "mul", "pow"):
        return e

    def mark(v):
        m = "%s%d" % (stem, len(marks))
        marks[m] = v
        return _E.Expression(_E._sym_s(m))
    if not e._names() and _kind(e) == "pow":
        return mark(e)
    if _kind(e) != "mul":
        args = [_marked(a, marks, stem) for a in e.operands()]
        return _sum(args) if _kind(e) == "add" else args[0] ** args[1]
    r = _E.SR(1)
    for f in e.operands():
        if _infinite(f):
            f = mark(_E.SR(float("inf"))) * _num_sign(f)
        r = r * _marked(f, marks, stem)
    return r


def expand(e, **hints):
    """e with products and integer powers multiplied out, as SymPy's expand:
    expand((x + 1)**2) is x**2 + 2*x + 1."""
    if hints:
        raise NotImplementedError("expand(..., %s) is not part of Sagebrush's sympy, which takes the expression alone"
                                  % ", ".join(sorted(hints)))
    e = sympify(e)
    if not isinstance(e, Expr) or isinstance(e, Symbol):
        return e
    if _has_inf(e._e._s):
        # (each infinite coefficient a positive symbol meanwhile, for oo*(x + 1)*(x - 1) to be oo*x**2 - oo)
        # (each with a name of its own, that none of the expression's symbols has)
        marks, stem = {}, "_oo"
        while any(str(v).startswith(stem) for v in e._e._names()):
            stem += "_"
        r, kinds = _marked(e._e, marks, stem), dict(e._kinds or {})
        kinds.update((m, "positive") for m, v in marks.items() if _kind(v) == "num")
        r = _fn_expand(r, kinds) if _has_fn(r._s) else _expand(r)
        for m, v in marks.items():
            # (without their signs: an infinity already back would take the next one's symbol in as a finite number, and
            # oo*(x + 1) + oo*(x - 1) is nan)
            r = _oo_norm(r, e._kinds, _E.Expression(_E._sym_s(m)), v)
        return _wrap(_oo_norm(r, e._kinds), e._kinds)
    r = _fn_expand(e._e, e._kinds) if _has_fn(e._e._s) else _expand(e._e)
    return _wrap(_norm(r, e._kinds) if _rooted(r) and (e._kinds or not _in_form(r)) else r, e._kinds, False)


def _real_roots(cs, positive=False):
    """The number of distinct real roots of the polynomial with Fraction
    coefficients cs (constant first), by Sturm's theorem: the sign changes
    of its Sturm sequence at -oo (0 for positive roots) less those at +oo."""
    def rem(a, b):
        a = list(a)
        while len(a) >= len(b):
            q = a[-1] / b[-1]
            for i in range(len(b)):
                a[len(a) - len(b) + i] -= q * b[i]
            a.pop()
        while a and a[-1] == 0:
            a.pop()
        return a
    seq = [cs, [i * c for i, c in enumerate(cs)][1:]]
    while len(seq[-1]) > 1:
        r = rem(seq[-2], seq[-1])
        if not r:
            break
        seq.append([-c for c in r])

    def changes(signs):
        signs = [v for v in signs if v]
        return sum(1 for a, b in zip(signs, signs[1:]) if (a < 0) != (b < 0))
    left = [p[0] for p in seq] if positive else [p[-1] * (-1) ** (len(p) - 1) for p in seq]
    return changes(left) - changes([p[-1] for p in seq])


def solve(*args, **kwds):
    """The solutions of f == 0 for one symbol, as SymPy's solve: for a
    polynomial in that symbol with numeric coefficients whose roots are
    rational, the distinct roots in increasing order (solve(x**2 - 4, x) is
    [-2, 2]); a float coefficient gives Float roots, as SymPy's.  Other
    roots (SymPy's sqrt, I and CRootOf) are not part of it, except that a
    symbol made with real=True has no complex roots and a positive one only
    positive roots."""
    # (f taken from *args: the signature stays solve(*args, **flags), the Core
    # API's from before solve was covered, so no existing call rebinds)
    if not args:
        raise TypeError("solve() missing 1 required positional argument: 'f'")
    f, symbols, flags = args[0], args[1:], kwds
    as_dict = flags.pop("dict", False)
    if flags:
        raise _not_covered("solve with %s" % ", ".join("%s=%r" % (k, flags[k]) for k in sorted(flags)))
    if isinstance(f, (list, tuple, set, dict)):
        raise _not_covered("solve of a list of equations")
    if len(symbols) > 1:
        raise _not_covered("solve for several symbols")
    if symbols and not (isinstance(symbols[0], Expr) and symbols[0]._e.is_symbol()):
        raise _not_covered("solve for %r (not a symbol)" % (symbols[0],))
    e = _engine(f)
    if e is None:
        raise TypeError("solve: %r is not an expression" % (f,))
    if _has_inf(e._s):
        raise _not_covered("solve of an equation with an infinity")
    vs = e.variables()
    if not symbols:
        if len(vs) > 1:
            raise _not_covered("solve of an expression in several symbols without the symbol to solve for")
        if not vs:
            return []
        x = _symbol(str(vs[0]), getattr(f, "_kinds", None))
    else:
        x = symbols[0]
    name = str(x._e)
    positive = x._kinds.get(name) == "positive"
    real = x._real if isinstance(x, Symbol) else positive or name in _REAL_NAMES and name not in _PLAIN_NAMES
    if not any(str(v) == name for v in vs) or isinstance(f, Expr) and _clash(f, x):
        # (a positive t is another symbol than a plain t: solve(Symbol('t')**2 - 4, t) is [], as SymPy's)
        # (no solution for a symbol f doesn't contain, as SymPy's: solve(5, x) and solve(x - 1, y) are [])
        return []
    from fractions import Fraction
    floats = []

    def exact(g):
        # (each Float of f read as the decimal SymPy prints for it, before f is expanded, as SymPy's solve takes a
        # Float as a Rational and gives the roots back as Floats: (x - 0.123456789)**2 has the root 0.123456789, and
        # 1.000000000000001 is 1)
        if _kind(g) == "num":
            v = _num(g)
            if not isinstance(v, float):
                return g
            if not _finite(v):
                raise _not_covered("solve of %s, which has a coefficient %s" % (_show(e), _short(v)))
            floats.append(v)
            return _sr(Fraction(_short(v)))
        if g.operator() is None:
            return g
        os = g.operands()
        new = [exact(o) for o in os]
        if all(n is o for n, o in zip(new, os)):
            return g
        k = _opname(g)
        return _sum(new) if k == "add" else _prod(new) if k == "mul" else _rebuilt(g, new)
    try:
        cs = list(exact(e).list(x._e))
    except ValueError:
        raise _not_covered("solve of %s, which is not a polynomial in %s" % (_show(e), name))
    for i, c in enumerate(cs):
        q = _frac(c)
        if q is None:
            raise _not_covered("solve of %s, whose coefficients in %s are not all numbers" % (_show(e), name))
        cs[i] = q
    while cs and cs[-1] == 0:
        cs.pop()
    if len(cs) < 2:
        return []
    # (factored by the engine's polynomial binding, the integer coefficients after clearing the denominators: each
    # factor irreducible over Q, primitive, positive leading coefficient. Not through the Sage layer's _sage_poly,
    # whose load cost a fresh kernel's first solve() about 0.75 s, #8522)
    import math
    from _sagebrush_lib import poly as _poly
    den = 1
    for c in cs:
        den = den * c.denominator // math.gcd(den, c.denominator)
    roots = []
    for g, _ in _poly.factor([int(c * den) for c in cs])[1]:
        gs = [Fraction(c) for c in g]
        if len(gs) == 2:
            root = -gs[0] / gs[1]
            if not positive or root > 0:
                roots.append(root)
        elif not (real and _real_roots(gs, positive) == 0):
            raise _not_covered("solve of %s, whose roots are not all rational (SymPy gives them with sqrt, I or "
                               "CRootOf)" % _show(e))
    roots.sort()
    if floats:
        # (a root past a float's range is refused, and one below its normal range is SymPy's 53-bit Float, as for
        # any Float result here)
        tiny, huge = Fraction(2.2250738585072014e-308), Fraction(1.7976931348623157e308)
        roots = [Float(0.0) if r == 0 else Float(float(r)) if tiny <= abs(r) <= huge else _float53_from(r)
                 for r in roots]
        # (roots that round to the same Float are one root, as SymPy's: 1e16 and 1e16 + 1 are both 1e16)
        roots = [r for i, r in enumerate(roots) if not any(r == q for q in roots[:i])]
    else:
        roots = [Integer(int(r)) if r.denominator == 1 else _wrap(_sr(r)) for r in roots]
    # (dict=True: a list of {symbol: root}, as SymPy's)
    return [{x: r} for r in roots] if as_dict else roots


def nsolve(*args, **kwargs):
    """A root of one equation in one variable near a starting point, as SymPy's nsolve(f, x0) and
    nsolve(f, x, x0): a Float (#4152, classroom's course A lab 6).

    The secant method from x0 and x0 + 1/4, as SymPy's default, the points doubles and f at 100
    bits; the root must make f vanish to the tolerance, as SymPy verifies it, else a ValueError.
    Systems, complex starting points or intermediate values, points beyond the double range and
    the solver= options are not part of Sagebrush's sympy (NotImplementedError).  Where f loses
    digits to cancellation at 53 bits, SymPy's root has that error and this one hasn't:
    nsolve((x + 1.0)**2 - 1.0000000000000002, 0) is 1.11022302462515e-16 (SymPy:
    1.11022328932806e-16); and 10**22*(x - Rational(1, 3)) is about 1.8e5 at the double nearest
    its root, a ValueError, where SymPy's 53-bit value of f there is 0.

    EXAMPLES::

        >>> from sympy import nsolve, symbols
        >>> x = symbols('x')
        >>> nsolve(x**2 - 2, 1), nsolve(x**3 - x - 1, 1.5), nsolve(x, 1)
        (1.41421356237310, 1.32471795724475, 0)
    """
    if kwargs:
        raise NotImplementedError("nsolve's options (%s) are not part of Sagebrush's sympy, which covers %s"
                                  % (", ".join(sorted(kwargs)), _COVERED))
    if len(args) == 2:
        f, x0 = args
        x = None
    elif len(args) == 3:
        f, x, x0 = args
    else:
        raise TypeError("nsolve takes (f, x0) or (f, x, x0)")
    if isinstance(f, (list, tuple)) or isinstance(x0, (list, tuple)) or "Matrix" in type(f).__name__ or "Matrix" in type(x0).__name__:
        raise NotImplementedError("nsolve of a system is not part of Sagebrush's sympy, which covers %s" % _COVERED)
    f = f if isinstance(f, Expr) else sympify(f)
    if not isinstance(f, Expr):
        raise ValueError("nsolve needs an expression in one variable")
    if x is None:
        fs = f.free_symbols
        if len(fs) != 1:
            raise ValueError("nsolve: expected a one-dimensional and numerical function")
        x = next(iter(fs))
    elif isinstance(x, Expr) and x not in f.free_symbols and any(str(s) == str(x) for s in f.free_symbols):
        # (a symbol of the variable's name but other assumptions is SymPy's different symbol, so f does
        # not depend on x: SymPy's TypeError, not the other symbol's root (Codex review of #13899))
        raise TypeError("nsolve: %s is not a variable of %s (a symbol of that name with other assumptions is)"
                        % (x, f))
    if isinstance(x0, complex) or getattr(x0, "is_real", True) is False:
        raise NotImplementedError("nsolve from a complex starting point is not part of Sagebrush's sympy, which covers %s"
                                  % _COVERED)
    try:
        t0 = float(x0)
    except OverflowError:
        raise NotImplementedError("nsolve from a starting point beyond the double range is not part of "
                                  "Sagebrush's sympy") from None
    # (at 100 bits, each point substituted exactly and the function evaluated by the engine's MP
    # evaluator, then the root rounded to a double, as SymPy's mpmath works past the double's
    # precision: in doubles x**2 - 2 is +-4.4e-16 on both neighbours of sqrt(2), and the secant
    # stopped at 1.41421356237309 where SymPy's is 1.41421356237310)
    import math
    from fractions import Fraction
    import _sage_real
    W = _sage_real.RealField(100)

    # (the point as a 100-bit constant put in place of the variable in the expression's form, then
    # evaluated at 100 bits: substituting an exact Rational made x**10000 an exact power, over 120 s, and
    # a double was folded in doubles at substitution, x - 1e17 at 1/4 was -1e17 (ENGINE review of #12095))
    # (the engine's own symbol token, from the name stored in the expression (str(x); a symbol renamed after it was
    # made keeps its old token), its length the UTF-8 byte count: the character count made
    # a non-ASCII name such as symbols(r"α\:3") miss its token, a TypeError (#14215))
    tok = _E._sym_s(str(x))
    form = _engine_form(f._e)._s

    def g(t):
        c = _E._expr(W(Fraction(float(t))))._s
        s2 = c if form == tok else form.replace("{" + tok + "}", "{" + c + "}")
        try:
            r = _sage_real._ev(s2, W, 100)
        except ZeroDivisionError:
            raise ZeroDivisionError("nsolve: the function has a pole at %s" % float(t)) from None
        if isinstance(r, _sage_real.RealNumberMP) and (r.is_infinity() or r.is_NaN()):
            # (a pole at the point, as SymPy's ZeroDivisionError for nsolve(1/x, 0) (Codex review))
            raise ZeroDivisionError("nsolve: the function is not finite at %s" % float(t))
        if not isinstance(r, _sage_real.RealNumberMP):
            raise NotImplementedError("nsolve: the function is not real at %s (complex roots are not part of "
                                      "Sagebrush's sympy)" % float(t))
        return W(r)

    # (SymPy's secant, black box: from x0 and x0 + 1/4, the points doubles; at most 30 steps, stopping
    # when a step is below 2^10 eps (relative). At a multiple root SymPy returns its 30th step,
    # nsolve(x**3, 1) is 0.000224835521515931; iterated further, it was 3.9e-25 (TESTS review). The
    # values of f are kept at 100 bits: rounded to doubles, x - 1e17 had f(0) == f(1/4), no step at all
    # (ENGINE review))
    tol = 2.0 ** -42
    a, b = t0, t0 + 0.25
    fa = g(a)
    if fa == 0:
        # (a start that is a root is the root, as SymPy's: the second point is not evaluated,
        # nsolve((1 - x)**0.5, 1) is 1.0 (Codex review of #12095))
        return Float(a) if a != 0 else Integer(0)
    if b == a:
        # (x0 + 1/4 rounds to x0: no secant from one point, where SymPy's finer points find
        # nsolve((x - 2)/10**30, 10**16) at 2.0; the residual check accepted the start (Codex final round))
        raise NotImplementedError("nsolve: from %r, the second starting point x0 + 1/4 is x0 as a double; "
                                  "a start this large is not part of Sagebrush's sympy" % a)
    fb = g(b)
    if fb == fa and fb != 0:
        # (equal values at both starting points: no secant step, SymPy's ValueError, not the start
        # accepted on its residual (Codex final round))
        raise ValueError("Could not find root using the given solver.\n"
                         "Try another starting point or tweak arguments.")
    for _ in range(30):
        if fb == 0 or fb == fa:
            break
        # (the stop is on the step before this one, as SymPy's: one more step than the new step's
        # stop, nsolve(x**2 - Rational(1, 10**10), 0.001) is 1.00000000000000e-5 (TESTS review))
        step = abs(b - a)
        cw = W(b) - fb * (W(b) - W(a)) / (fb - fa)
        c = float(cw)
        if c == 0 and cw != 0 or c != 0 and abs(c) < 2.0 ** -1022:
            # (the double would lose the point: 1e-330 was 0.0 (Codex review))
            raise NotImplementedError("nsolve: a point below the double range (%s) is not part of "
                                      "Sagebrush's sympy" % cw)
        a, fa = b, fb
        b = c
        if not math.isfinite(b):
            break
        fb = g(b)
        if step < tol * max(1.0, abs(b)):
            break
    # (accepted when f(x)^2 is within SymPy's tolerance, 2^-62; else its ValueError: x**2 + 1 has no
    # real root, and 1/x only tends to 0 as the secant runs off)
    fv = float(fb) if math.isfinite(b) else float("inf")
    fv = fv if math.isfinite(fv) else float("inf")
    if fv * fv > 2.16840434497100886801e-19:
        raise ValueError("Could not find root within given tolerance. (%r > 2.16840434497100886801e-19)\n"
                         "Try another starting point or tweak arguments." % (fv * fv,))
    # (an exact zero root is SymPy's Zero: nsolve(x, 1) is 0, not 0.0 (Codex review))
    return Float(b) if b != 0 else Integer(0)



# ---------------------------------------------------------------------------
# Printing, as SymPy prints these expressions


def _num(e):
    """The Python number of numeric engine expression e."""
    k = _engine_number(e)
    if k is not None:
        return k
    if e._s[0] == "z":
        raise _complex_refused(e)
    v = e.pyobject()
    if isinstance(v, int):
        return v
    name = type(v).__name__
    if name == "Rational" or hasattr(v, "denominator") and not isinstance(v, float):
        n, d = int(v.numerator), int(v.denominator)
        return n if d == 1 else (n, d)
    try:
        return float(v)
    except TypeError:
        raise _complex_refused(e) from None


def _is_one(c):
    """Is coefficient c the exact integer 1 (a float 1.0 is printed)?"""
    return isinstance(c, int) and c == 1


def _opname(e):
    if e._s.startswith("D"):
        return e._op()[0][4:]  # (the function's name: Sage's operator is D[0](f))
    op = e.operator()
    return None if op is None else getattr(op, "__name__", str(op))


def _sign(x):
    if isinstance(x, tuple):
        return -1 if x[0] < 0 else 1
    return -1 if x < 0 else 1


def _neg(x):
    return (-x[0], x[1]) if isinstance(x, tuple) else -x


def _gen_key(g):
    """The order of generators in a sum's terms: symbols and powers of a
    symbol by the symbol's name and the exponent, then anything else."""
    if g.is_symbol():
        return (1, str(g), 1.0, 0)
    if _opname(g) == "pow":
        b, x = g.operands()
        if b.is_symbol() and x.is_numeric():
            v = _num(x)
            return (1, str(b), v[0] / v[1] if isinstance(v, tuple) else float(v), 1)
    if g._s == _IMAGINARY_UNIT._s:
        return (4,)
    if g._op()[0].startswith("fun:") and not g._s.startswith("D"):
        return (2, _opname(g), tuple(_factor_key(a) for a in g.operands()))
    return (3, str(g), 0.0, 0)


def _term_gen_key(g):
    """The order of a sum's generators as SymPy's sort key reads its terms:
    symbolic ones by the whole sort key (X**Y before Y), numeric ones (sqrt(2))
    after them, as SymPy keeps a number-valued term with the constant."""
    return (2 if not g.variables() else 1, _factor_key(g))


def _factor_key(g):
    """The order of a product's factors: SymPy's sort key (symbols by name
    and exponent, (X - 1) before (X + 2), (X*Y)**0.5 before (X + 1), 2**(1/3)
    first), then anything without one by its text."""
    k = _expr_sort_key(g)
    if k is not None:
        return (1, k)
    return (3 if _opname(g) == "abs" else 2, str(g))


_KEY_CACHE = {}


def _expr_sort_key(e):
    """SymPy's default_sort_key of e (Expr.sort_key: the class of e without
    its numeric coefficient, its arguments' keys, the exponent's key, the
    coefficient), for numbers, symbols, and sums, products and powers of
    them; None for anything else (a function).  Memoized by e's exact
    serialized form."""
    # (by the engine's own serialized form, exact for floats too: 0.5 and 0.5000000000000001 print alike)
    r = getattr(e, "_s", None) or repr(e)
    if r in _KEY_CACHE:
        return _KEY_CACHE[r]
    if len(_KEY_CACHE) > 4096:
        _KEY_CACHE.clear()
    k = _expr_sort_key_of(e)
    _KEY_CACHE[r] = k
    return k


def _expr_sort_key_of(e):
    k = _kind(e)
    if k == "num" or e._s in _CONSTANTS:
        return _sort_key(e)
    coeff, factors = 1, [e]
    if k == "mul":
        factors = [f for f in e.operands() if _kind(f) != "num"]
        c = _mul_coeff(e)
        if c is not None:
            coeff = _sort_key(c)[3]
    x = _ONE_KEY
    if len(factors) == 1:
        expr = factors[0]
        if _kind(expr) == "pow":
            expr, ex = expr.operands()
            x = _expr_sort_key(ex)
            if x is None:
                return None
        kind = _kind(expr)
        if expr._s in _CONSTANTS:
            return _sort_key(expr)[:2] + (x, coeff)
        if kind in ("num", "sym"):
            # (an atom: its name, 2**(1/3) by '2' as a Number, X by 'X')
            cls = (1, 0, "Number") if kind == "num" else (2, 0, "Symbol")
            return (cls, (1, (str(expr),)), x, coeff)
        if kind == "add":
            # (its terms in SymPy's own order, generators by the whole sort key, X**Y before Y, as its key reads
            # them; the printed order stays the printer's)
            cls, args = (3, 1, "Add"), [_expr_sort_key(t) for t in _ordered_terms(expr, _term_gen_key)]
        elif kind == "mul":
            # (a product as a power's base keeps its numbers among its factors, as as_ordered_factors)
            cls, args = (3, 0, "Mul"), _sorted_keys(expr.operands())
        elif kind == "pow":
            cls, args = (3, 2, "Pow"), [_expr_sort_key(a) for a in expr.operands()]
        elif expr._s[0] == "D":
            # (a Derivative: the function, then the symbol with the order)
            args = expr.operands()
            if len(args) != 1 or not args[0].is_symbol():
                return None
            order = int(expr._s.partition(":")[2][len(expr._op()[0][4:]):].partition(",")[0])
            pair = ((5, 0, "Tuple"), (2, (_expr_sort_key(args[0]), _expr_sort_key(_E.SR(order)))), _ONE_KEY, 1)
            cls, args = (5, 0, "Derivative"), [_expr_sort_key(_E._one("fun", kind, args[0]._s)), pair]
        elif kind and kind.startswith((_FN, _UNDEFINED)) and expr._s[0] == "F":
            name = kind.rpartition(":")[2]
            cls, args = (4, _FN_ORDER[name] if kind.startswith(_FN) else 0, name), _sorted_keys(expr.operands())
        elif kind == "abs" or _is_sgn(expr):
            cls, args = (4, 10000, "Abs" if kind == "abs" else "sign"), _sorted_keys(expr.operands())
        else:
            return None
    else:
        cls, args = (3, 0, "Mul"), _sorted_keys(factors)
    if args is None or None in args:
        return None
    return (cls, (len(args), tuple(args)), x, coeff)


def _sorted_keys(factors):
    ks = [_expr_sort_key(f) for f in factors]
    return None if None in ks else sorted(ks)


def _monomial(t):
    """Term t as {generator: exponent}: an integer or rational power's base
    is the generator, a float power is a generator itself."""
    m = {}

    def add(g, k):
        s = str(g)
        if s in m:
            m[s] = (m[s][0], m[s][1] + k)
        else:
            m[s] = (g, k)

    def factor(f):
        if f.is_numeric():
            return
        if f.is_symbol():
            add(f, 1)
            return
        if _opname(f) == "pow":
            b, x = f.operands()
            if x.is_numeric():
                v = _num(x)
                if isinstance(v, tuple):
                    add(b, v[0] / v[1])
                    return
                if isinstance(v, int):
                    add(b, v)
                    return
        add(f, 1)

    if _opname(t) == "mul":
        for f in t.operands():
            factor(f)
    else:
        factor(t)
    return m


def _split_power(f):
    """SymPy's decompose_power: factor f as (base, whole exponent)."""
    from fractions import Fraction
    b, x = f.operands() if _kind(f) == "pow" else (_E.e, f.operands()[0]) if _is_fn(f, "exp") else (f, _E.SR(1))

    def power(y):
        return _exp(y, {}) if b._s == "ce" else b if _frac(y) == 1 else b ** y
    if _kind(x) == "num":
        q = _frac(x)
        return (f, 1) if q is None else (power(_sr(Fraction(1, q.denominator))), q.numerator)
    q, tail = _coeff_mul(x)
    if q is None or q == 1:
        return f, 1
    return power(tail * _sr(Fraction(1, q.denominator))), q.numerator


def _fn_ordered_terms(e):
    """_ordered_terms of a sum with one of _FN's functions, by SymPy's
    Expr.as_ordered_terms: the exponents of the generators in their order,
    then the value of the constant factors."""
    terms = list(e.operands())
    if len(terms) == 2:
        for a, t in (terms, terms[::-1]):
            if (_kind(t) == "mul" and len(t.operands()) == 2 and _mul_coeff(t) is not None
                    and _num_sign(_mul_coeff(t)) < 0 and not _is_inf(_num(_mul_coeff(t))) and (_kind(a) == "num" and _num_sign(a) > 0 and not _is_inf(_num(a))
                                                          or a._s in (_E.pi._s, "ce", _E.euler_gamma._s))):
                return [a, t]
    gens, rows = {}, []
    for t in terms:
        c, powers = 1.0, {}
        for f in (t.operands() if t._s[0] == "M" else [t]):
            s = f._s
            if s[0] == "s" or s.startswith("P{s"):
                # (a symbol, or its whole power, by the serialized form)
                b, _, x = s[2:-1].partition("}{n") if s[0] == "P" else (s, "", "1/1;")
                if x.endswith("/1;") and x.count("/") == 1:
                    gens[b] = None
                    powers[b] = powers.get(b, 0) + int(x[:-3])
                    continue
            if s[0] == "n":
                p, _, q = s[1:-1].partition("/")
                try:
                    c *= int(p) / int(q)
                except OverflowError:
                    c *= float("-inf" if p[0] == "-" else "inf")
                continue
            if not f._names():
                try:
                    c *= complex(_engine_form(f))
                    continue
                except (TypeError, ValueError):
                    pass  # (a constant without a value here is a generator, as SymPy's)
            b, x = _split_power(f)
            gens[b._s] = b
            powers[b._s] = powers.get(b._s, 0) + x
        rows.append((powers, c if isinstance(c, complex) else complex(c), t))

    def key(g):
        b = gens[g] or _E.Expression(g)
        k = _expr_sort_key(b)
        return (0, k) if k is not None else (1, str(b))
    order = sorted(gens, key=key)
    rows.sort(key=lambda r: ([-r[0].get(g, 0) for g in order], r[1].imag != 0, r[1].imag, r[1].real))
    return [t for _, _, t in rows]


def _ordered_terms(e, gen_key=None):
    if _IMAGINARY_UNIT._s not in e._s:
        return _fn_ordered_terms(e)
    terms = list(e.operands())
    # In a + b*I the numeric real part prints first.
    if _IMAGINARY_UNIT._s in e._s:
        parts = _i_sum(terms)
        if parts is not None:
            return list(parts[:2])
    # A sum of real number symbols and numbers is printed in numeric order.
    if any(t._s in _CONSTANTS for t in terms) and all(
            t.is_numeric() or t._s in (_E.pi._s, _E.e._s, _E.euler_gamma._s) for t in terms):
        return sorted(terms, key=float)
    mons = [_monomial(t) for t in terms]
    gens = {}
    for m in mons:
        for s, (g, k) in m.items():
            gens[s] = g
    gen_key = gen_key or _gen_key
    order = sorted(gens, key=lambda s: gen_key(gens[s]))
    keyed = [(tuple(m[s][1] if s in m else 0 for s in order), i) for i, m in enumerate(mons)]
    keyed.sort(key=lambda p: p[0], reverse=True)
    out = [terms[i] for _, i in keyed]
    # Constant radicals are ordered by value, e.g. 1 + sqrt(2) but sqrt(2) + 2, the ones that are not real
    # ((-1)**(1/3)) after the others.
    if any(g.is_numeric() for g in gens.values()) and not e.variables():
        def value(t):
            try:
                return 0, float(t), 0.0
            except TypeError:
                z = complex(t)
                return 1, z.real, z.imag
        try:
            out.sort(key=value)
        except TypeError:
            pass  # (a constant without a value here keeps its place)
    if len(out) == 2 and out[1].is_numeric() and _sign(_num(out[1])) > 0 and _single_negative(out[0]):
        out.reverse()
    return out


def _single_negative(t):
    """Is term t a negative coefficient times one factor (-X**2, -N/10)?
    SymPy prints such a term after a positive constant: 1 - X**2."""
    if _opname(t) != "mul":
        return False
    ops = t.operands()
    nums = [f for f in ops if f.is_numeric()]
    return len(nums) == 1 and len(ops) == 2 and _sign(_num(nums[0])) < 0


PREC_ADD, PREC_MUL, PREC_POW, PREC_ATOM = 40, 50, 60, 1000


def latex(expr):
    """The LaTeX form of an expression or Matrix, without display delimiters."""
    if isinstance(expr, _EvalFloat):
        return expr._repr_latex_()[len("$\\displaystyle "):-1]
    if isinstance(expr, Matrix):
        return expr._latex()
    e = _engine(expr)
    if e is None:
        raise _not_covered("latex of %r" % (expr,))
    return _Printer(True).doprint(e)


def _term_negative(t):
    """Whether term t prints with a leading minus sign of its own: a
    negative number, or a product with a negative coefficient."""
    if t.is_numeric():
        return _sign(_num(t)) < 0
    if _opname(t) == "mul":
        c = 1
        for f in t.operands():
            if f.is_numeric():
                c = _num(f)
        return _sign(c) < 0
    return False


# A symbol's name in LaTeX, as SymPy 1.14 prints it: theta_1 is \theta_{1}, x12 x_{12}, xhat \hat{x}, x__a_b x^{a}_{b}.
_GREEK = ("alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon"
          " phi chi psi omega").split()
_GREEK_CAPITALS = "Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega".split()
_GREEK_LATIN = {"omicron": "o", "Alpha": "A", "Beta": "B", "Epsilon": "E", "Zeta": "Z", "Eta": "H", "Iota": "I",
                "Kappa": "K", "Mu": "M", "Nu": "N", "Omicron": "O", "Rho": "P", "Tau": "T", "Chi": "X"}
_LATEX_NAMES = ("aleph beth daleth gimel ell eth hbar hslash mho wp varepsilon varkappa varphi varpi varrho varsigma"
                " vartheta").split()
_ACCENTS = "ddddot dddot ddot dot mathring grave acute check breve tilde hat bar vec".split()
_STYLES = [(k, "\\" + k + "{%s}") for k in _ACCENTS] + [
    ("prime", "{%s}'"), ("prm", "{%s}'"), ("bold", "\\boldsymbol{%s}"), ("bm", "\\boldsymbol{%s}"),
    ("cal", "\\mathcal{%s}"), ("scr", "\\mathscr{%s}"), ("frak", "\\mathfrak{%s}"),
    ("norm", "\\left\\|{%s}\\right\\|"), ("avg", "\\left\\langle{%s}\\right\\rangle"),
    ("abs", "\\left|{%s}\\right|"), ("mag", "\\left|{%s}\\right|")]


def _name_part(s):
    """One part of a symbol's name: a Greek letter, a name LaTeX has, or either of them or any other with the accents
    and styles at its end."""
    if s in _GREEK_LATIN:
        return "o" if s == "omicron" else "\\mathrm{%s}" % _GREEK_LATIN[s]
    if s in ("lamda", "Lamda"):
        return "\\" + s[:3] + "bda"
    if s in _GREEK_CAPITALS or s in _LATEX_NAMES:
        return "\\" + s
    low = s.lower()
    if low in _GREEK:
        return "\\" + low
    for k, form in _STYLES:  # (ddot before dot)
        if len(s) > len(k) and low.endswith(k):
            return form % _name_part(s[:-len(k)])
    return s


def _symbol_latex(name):
    if "{" in name:
        return name  # (LaTeX already)
    n, i = len(name), 0
    while i < min(n, 2) and name[i] == "_":
        i += 1
    if i == 0 and name[:1] == "^":
        i = 1
    while i < n and name[i] not in "_^":
        i += 1
    base, supers, subs = name[:i], [], []
    while i < n:
        out = subs
        if name[i] == "^" or name[i:i + 2] == "__":
            out = supers
            i += name[i] == "_"
        j = i = i + 1
        while i < n and name[i] not in "_^":
            i += 1
        out.append(name[j:i])
    k = len(base)
    while k and base[k - 1].isdecimal():
        k -= 1
    letters = base[:k]
    # (any script's digits, after letters or signs such as \u00b2 and \u00bd that are no decimal digits)
    if letters != base and letters.isalnum() and not any([c.isdecimal() for c in letters]):
        subs.insert(0, base[k:])
        base = letters
    s = _name_part(base)
    if supers:
        s += "^{%s}" % " ".join([_name_part(p) for p in supers])
    if subs:
        s += "_{%s}" % " ".join([_name_part(p) for p in subs])
    return s


_DIGITS = tuple("0123456789")


def _latex_times(factors):
    """The product of printed factors: a dot between two of them where a digit would meet a digit, 2 \\cdot 2^{x}
    (0 to 9 before it, any script's decimal digit after it)."""
    s = last = factors[0]
    for f in factors[1:]:
        s += (" \\cdot " if f[:1].isdecimal() and last.rstrip("} ")[-1:] in _DIGITS else " ") + f
        last = f
    return s


class _Printer(object):

    def __init__(self, latex):
        self.latex = latex

    def doprint(self, e):
        if e.is_numeric():
            return self.number(_num(e), True)
        return self.expr(e)

    # numbers

    def number(self, v, top=False):
        if isinstance(v, tuple):
            n, d = v
            if self.latex:
                s = "\\frac{%d}{%d}" % (abs(n), d)
                return "- " + s if n < 0 else s
            return "%d/%d" % (n, d)
        if isinstance(v, int):
            return str(v)
        if self.latex:
            return _latex_float(v)
        return _full(v) if top else _short(v)

    # precedence

    def prec(self, e):
        if e.is_numeric():
            v = _num(e)
            if isinstance(v, tuple) or _sign(v) < 0:
                return PREC_ADD
            return PREC_ATOM
        if e.is_symbol():
            return PREC_ATOM
        op = _opname(e)
        if op == "add":
            return PREC_ADD
        if op == "mul":
            c, num, den = self.split_mul(e)
            if not _is_one(c) or den or len(num) > 1:
                return PREC_MUL
            return PREC_ATOM
        if op == "pow":
            b, x = e.operands()
            if x.is_numeric():
                v = _num(x)
                if _sign(v) < 0:
                    return PREC_MUL
            return PREC_POW
        return PREC_ATOM

    def paren(self, e, level, strict=False):
        p = self.prec(e)
        s = self.expr(e) if not e.is_numeric() else self.number(_num(e))
        if p < level or strict and p <= level:
            return ("\\left(%s\\right)" if self.latex else "(%s)") % s
        return s

    def base(self, b):
        """b as the base of a power: in LaTeX a Float in braces, and a symbol with a superscript in parentheses."""
        s = self.paren(b, PREC_POW, strict=True)
        if self.latex:
            if b.is_symbol() and "^" in s:
                return "\\left(%s\\right)" % s
            if b.is_numeric() and isinstance(_num(b), float) and not _is_inf(_num(b)):
                return "{%s}" % s
        return s

    # expressions

    def expr(self, e):
        if not self.latex and e._s in _CONSTANTS:
            return _CONSTANTS[e._s][1]
        if e._s == _E.pi._s:
            return "\\pi" if self.latex else "pi"
        if e._s == "ce":
            return "e"  # (in LaTeX; E above)
        if e.is_numeric():
            return self.number(_num(e))
        if e.is_symbol():
            return _symbol_latex(str(e)) if self.latex else str(e)
        op = _opname(e)
        if op == "abs":
            return ("\\left|{%s}\\right|" if self.latex else "Abs(%s)") % self.expr(e.operands()[0])
        if _is_sgn(e):
            arg = self.expr(e.operands()[0])
            return ("\\operatorname{sign}{\\left(%s \\right)}" if self.latex else "sign(%s)") % arg
        if op == "add":
            return self.add(e)
        if op == "mul":
            return self.mul(e)
        if op == "pow":
            return self.pow(e)
        if op.startswith(_FN):
            return self.function(e)
        if not self.latex and e._op()[0].startswith("fun:"):
            if op.startswith(_BOOLEAN):
                return op[len(_BOOLEAN):]
            name = op[len(_UNDEFINED):] if op.startswith(_UNDEFINED) else op
            if e._s.startswith("D"):
                args = e.operands()
                if len(args) != 1:
                    raise _not_covered("printing a multivariate derivative")
                arg, = args
                # D<bytes>:<name><order>,<indices>... records the order.
                order = int(e._s.partition(":")[2][len(op):].partition(",")[0])
                x = self.expr(arg)
                v = x if arg.is_symbol() else "_xi_1"
                spec = v if order == 1 else "(%s, %d)" % (v, order)
                d = "Derivative(%s(%s), %s)" % (name, v, spec)
                return d if arg.is_symbol() else "Subs(%s, %s, %s)" % (d, v, x)
            return "%s(%s)" % (name, ", ".join(self.expr(a) for a in e.operands()))
        raise _not_covered("printing of %s" % (e,))

    def function(self, e, power=None):
        """exp(x), sin(x) and the like, in LaTeX to a power: \\sin^{2}{...}."""
        name, arg = _kind(e)[len(_FN):], self.expr(e.operands()[0])
        if not self.latex:
            return "%s(%s)" % (name, arg)
        s = "e^{%s}" % arg if name == "exp" else "\\log{\\left(%s \\right)}" % arg if name == "log" else None
        if s is None:
            return "\\%s%s{\\left(%s \\right)}" % (name, "" if power is None else "^{%s}" % power, arg)
        if power is None:
            return s
        return ("\\left(%s\\right)^{%s}" if name == "exp" else "%s^{%s}") % (s, power)

    def add(self, e):
        out = []
        for t in _ordered_terms(e):
            s = self.expr(t)
            if self.latex and _FN + "exp" in t._s and _is_fn(-t, "exp"):
                s = "- " + self.expr(-t)  # (x - e^{-1}, not x - \\frac{1}{e})
            # (a negative term by its value, not its printed form: a symbol named "- name" is not negated)
            if _term_negative(t):
                neg, s = True, s[1:].lstrip()
            else:
                neg = False
            if not out:
                out.append(("- " if self.latex and not (t.is_numeric() and not isinstance(_num(t), tuple)) else "-") + s
                           if neg else s)
            else:
                out.append((" - " if neg else " + ") + s)
        return "".join(out)

    def split_mul(self, e):
        """Product e as (coefficient, numerator factors, denominator
        factors), the factors as (base, exponent) in SymPy's order."""
        c = 1
        num, den = [], []
        for f in e.operands():
            if f.is_numeric():
                c = _num(f)
                continue
            b, x = f, 1
            if _opname(f) == "pow":
                fb, fx = f.operands()
                if fx.is_numeric():
                    v = _num(fx)
                    if _sign(v) < 0:
                        b, x = fb, _neg(v)
                        den.append((b, x))
                        continue
            if self.latex and _is_fn(f, "exp") and not f._names() and _positive(-f.operands()[0], {}):
                # (a negative exponent, below the fraction's bar: \\frac{x}{e^{2}})
                den.append((_exp(-f.operands()[0], {}), 1))
                continue
            num.append((b, x))
        num.sort(key=lambda p: _factor_key(p[0]))
        den.sort(key=lambda p: _factor_key(p[0]))
        return c, num, den

    def factor_str(self, item):
        b, x = item
        # (an exact 1: a float power 1.0 is printed, 1/Z**1.0 as SymPy's)
        if _is_one(x):
            return self.paren(b, PREC_MUL)
        return self.pow_str(b, x)

    def pow_str(self, b, x):
        if isinstance(x, tuple) and x == (1, 2):
            return ("\\sqrt{%s}" if self.latex else "sqrt(%s)") % self.expr(b)
        if self.latex and isinstance(x, tuple) and x[0] == 1:
            return "\\sqrt[%d]{%s}" % (x[1], self.expr(b))
        bs = self.base(b)
        if self.latex:
            if isinstance(x, tuple):
                xs = "\\frac{%d}{%d}" % x
            else:
                xs = self.number(x)
            if (_kind(b) or "").startswith(_FN):
                return self.function(b, xs)
            return "%s^{%s}" % (bs, xs)
        if isinstance(x, tuple):
            xs = "(%d/%d)" % x
        else:
            xs = self.number(x)
            if _sign(x) < 0:
                xs = "(%s)" % xs
        return "%s**%s" % (bs, xs)

    def mul(self, e):
        c, num, den = self.split_mul(e)
        neg = _sign(c) < 0
        if neg:
            c = _neg(c)
        if isinstance(c, tuple):
            cn, cd = c
        else:
            cn, cd = c, 1
        if self.latex and den and len(num) == 1 and _is_one(num[0][1]) and _is_one(cn):
            # (a lone numerator needs no parentheses in \\frac, as SymPy's: \\frac{X + 1}{Y - 5}, as its
            # denominator; rendered once)
            nums = [self.expr(num[0][0])]
        else:
            nums = [self.factor_str(f) for f in num]
        if self.latex and len(den) == 1 and _is_one(den[0][1]) and cd == 1:
            dens = [self.expr(den[0][0])]
        else:
            dens = [self.factor_str(f) for f in den]
        if cd != 1:
            dens.insert(0, str(cd))
        if self.latex:
            parts = ([self.number(cn)] if not _is_one(cn) else []) + nums
            n = _latex_times(parts) if parts else "1"
            s = "\\frac{%s}{%s}" % (n, _latex_times(dens)) if dens else n
            return ("- " + s) if neg else s
        parts = ([self.number(cn)] if not _is_one(cn) else []) + nums
        n = "*".join(parts) if parts else "1"
        if dens:
            if len(dens) == 1:
                s = "%s/%s" % (n, dens[0])
            else:
                s = "%s/(%s)" % (n, "*".join(dens))
        else:
            s = n
        return ("-" + s) if neg else s

    def pow(self, e):
        b, x = e.operands()
        if x.is_numeric():
            v = _num(x)
            if _sign(v) < 0:
                p = _neg(v)
                if isinstance(p, float):
                    return self.pow_str(b, v)
                if self.latex:
                    return "\\frac{1}{%s}" % (self.expr(b) if p == 1 else self.factor_str((b, p)))
                if p == 1:
                    return "1/%s" % self.paren(b, PREC_MUL, strict=True)
                if isinstance(p, tuple) and p == (1, 2):
                    return "1/sqrt(%s)" % self.expr(b)
                return self.pow_str(b, v)
            return self.pow_str(b, v)
        if self.latex and (_kind(b) or "").startswith(_FN):
            return self.function(b, self.expr(x))
        bs = self.base(b)
        xs = self.paren(x, PREC_POW, strict=True)
        return ("%s^{%s}" if self.latex else "%s**%s") % (bs, self.expr(x) if self.latex else xs)


from sympy.matrices import Matrix  # noqa: E402


try:
    __import__("_not_yet").install(__name__, "abc")
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
