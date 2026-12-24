"""Rill's elementary mathematical functions (first-hour items fh-005, fh-006 and fh-069): sqrt, exp, expm1, log,
log10, log2, log1p, floor, ceiling, trunc, round and signif, as R 4.5.3 gives them (rill-tests/math/).

What R does, observed with the corpus oracle (R 4.5.3 on x86-64 glibc 2.43) as a black box:

- Each takes logical, integer or double values and gives doubles; a string, NULL or a list is "non-numeric
  argument to mathematical function" (trunc() with no argument too), and a factor "'f' not meaningful for
  factors", in Math.factor.  Attributes are kept (names, dim, dimnames).
- sqrt, exp, expm1, log, log10, log2 and log1p are the C library's functions: a sample of 10000 values each
  agreed with glibc to the last bit, so each is Python's math function here.  A NaN from a value that wasn't NA
  or NaN warns "NaNs produced", in the function's own call for sqrt, exp, expm1, log1p and one-argument log,
  and with no call of its own for log10, log2 and log(x, base) (R reports the caller's call: none at top level).
- log(x, base) is log10(x) for base 10, log2(x) for base 2, and otherwise log(x) / log(base), on recycled
  values (no warning for unequal lengths); a zero-length x or base gives numeric(0).
- floor, ceiling and trunc keep a zero's sign (ceiling(-0.5) is -0).
- round(x, digits) and signif(x, digits): digits is rounded to an integer as floor(digits + 0.5), and recycled
  against x (no warning); a zero-length digits is "invalid second argument of length 0"; an NA digits gives NA,
  an NaN digits NaN.  The result keeps x's attributes when it is as long as x.
- round(x, 0) rounds half to even.  For other digits, fitted to 102000 oracle results with no difference: the
  two candidates k / 10^digits on either side of x * 10^digits are compared by their distance to x in double
  arithmetic, the nearer taken and a tie going to the even k (so a "5" that is exact in decimal but not in binary
  goes to even: round(0.125, 2) is 0.12, round(2.675, 2) is 2.67).  Where between 13 and 16 significant digits are
  asked for, R's choice depends on details this fit doesn't reproduce, so Rill refuses there unless x has at most
  12 significant digits (then x is the answer).  From 17 significant digits on, x is the answer.  A digits below
  -308 gives 0 (not -0); above 308 is refused (R's answer for subnormal x there isn't fitted).
- signif(x, digits): digits is limited to 1..22.  With e = digits - ceiling(log10(|x|)), the result is
  nearbyint(x * 10^e) / 10^e (or nearbyint(x / 10^-e) * 10^-e), in doubles, a tie to even; this matched every
  oracle result for 13 digits or fewer when 1e-10 <= |x| < 1e20.  Outside those, Rill refuses unless x already
  has at most 13 significant digits, digits being 14 or more (then x is the answer).

Elementary functions (plan80 family 2), observed the same way:

- sin, cos, tan, asin, acos and atan are the C library's too (3665 values each agreed to the last bit), with the
  same argument checks, attributes and "NaNs produced" warning in their own call (sin(Inf), acos(2)).
- sinpi, cospi and tanpi reduce x by fmod to a half-open period centred on 0 and are then exact at multiples of a
  half (of a quarter for tanpi), every zero being +0; else sin, cos or tan of pi times the reduced x (the same 3665
  values agreed).  An infinite x, and tanpi at an odd multiple of a half, is NaN with the warning.
- sign gives doubles (sign(5L) too): -1, 0 or 1, with +0 for -0 and NaN for NaN.

Memory (design section 8.5): each reserves its result before building it.
"""

import math

from . import mem
from .eval import NotSupported, RError
from .values import NULL, Lang, RList, RVector, has_class, sym

NONNUM = "non-numeric argument to mathematical function"
NAN = float("nan")
INF = float("inf")
# (a digits beyond the integer range: its own marker, an int, since round and signif treat it differently from Inf)
BIG = 2 ** 31
# (digits that round to 0 but aren't 0: 10^NEAR0 is 1, NEAR0 == 0 is False)
NEAR0 = 1e-300
LOG10_2 = math.log10(2)


def _arg(args, formal):
    for name, v in args:
        if name == formal:
            return v
    return None


def _factor_codes(x):
    cls = x.attrs.get("class") if x.attrs else None
    return cls is not None and "factor" in cls.data


def _values(x, call, name, arg_expr=True):
    """x itself, checked: R's error for a value a mathematical function doesn't take, a refusal for one Rill doesn't yet."""
    if x is NULL or (isinstance(x, RList) and not (x.attrs and "class" in x.attrs)):
        raise RError(NONNUM, call)
    if not isinstance(x, RVector):
        raise NotSupported("%s() of this kind of value" % name)
    if x.type == "character":
        raise RError(NONNUM, call)
    if x.type == "complex":
        raise NotSupported("%s() of a complex number" % name)
    if x.attrs and "class" in x.attrs:
        if _factor_codes(x):
            if arg_expr:
                raise RError("‘%s’ not meaningful for factors" % name, Lang(sym("Math.factor"), call.args))
            raise NotSupported("%s() of a factor as this argument" % name)
        # (a table is its counts with their dim, dimnames and class, all of which the result keeps)
        if has_class(x, "difftime"):
            # (Math.difftime keeps the class and unit, R 4.5.3: round(d), floor(d), sign(d); any other is its error)
            from .dates import _unit, math_error
            if name not in ("round", "signif", "floor", "ceiling", "trunc", "sign", "log"):
                raise math_error(name, call, x)
            _unit(x)
        elif list(x.attrs["class"].data) != ["table"]:
            raise NotSupported("%s() of a classed value" % name)
    return x


def _floats(x):
    """x's values as floats, None for NA: its own list for a double, else a copy (the caller reserved it, _copy)."""
    if x.type == "double":
        return x.data
    return [None if e is None else float(e) for e in x.data]


def _copy(x):
    """The temporary _floats makes for x: a float copy unless x is already double."""
    return [] if x.type == "double" else [(len(x.data), "double")]


def _codes_expr(codes, name):
    """A factor's codes as R deparses them in its error's call (dput): 5L, 1:3, 3:1 or c(2L, 1L, 2L)."""
    if not codes or any(e is None for e in codes):
        raise NotSupported("%s() of a factor with no values or with NA" % name)
    if len(codes) == 1:
        return RVector("integer", [codes[0]])
    step = codes[1] - codes[0]
    if step in (1, -1) and all(codes[i + 1] - codes[i] == step for i in range(len(codes) - 1)):
        return Lang(sym(":"), [(None, RVector("double", [float(codes[0])])),
                               (None, RVector("double", [float(codes[-1])]))])
    return Lang(sym("c"), [(None, RVector("integer", [e])) for e in codes])


def _factor_round(x, call, name, digits):
    """round or signif of a factor: R 4.5.3's Math.factor error, its call holding the codes as dput writes them
    and, for signif (whose digits defaults to 6) or a digits given, the digits."""
    if not (isinstance(x, RVector) and x.attrs and "class" in x.attrs and _factor_codes(x)):
        return
    args = [(None, _codes_expr(x.data, name))]
    if digits is not None or name == "signif":
        d = digits if digits is not None else RVector("double", [6.0])
        if not isinstance(d, RVector) or len(d.data) != 1 or d.attrs:
            raise NotSupported("%s() of a factor with these digits" % name)
        args.append((None, d))
    raise RError("‘%s’ not meaningful for factors" % name, Lang(sym("Math.factor"), args))


def _result_attrs(n, x, y):
    """The result's attributes, as R 4.5.3 gives them: all of x's when x is as long as the result, else all of the
    longer second argument's (log(8, c(a = 2, b = 4)) is named a, b; log(8, matrix(...)) a matrix).  An empty
    result takes only x's: log(8, matrix(numeric(0), 3, 0)) has no dim."""
    for v in ((x, y) if n else (x,)):
        if v is not None and len(v.data) == n and v.attrs:
            return dict(v.attrs)
        if v is not None and len(v.data) == n:
            return None
    return None


def _signed(r, x):
    """A zero result keeps x's sign (R: ceiling(-0.5) is -0)."""
    return math.copysign(0.0, x) if r == 0 else r


def _nan_produced(out, xs):
    for r, e in zip(out, xs):
        if r is not None and r != r and e is not None and e == e:
            return True
    return False


def _lg(e):
    return math.log(e) if e > 0 else (-INF if e == 0 else NAN)


def _log10(e):
    return math.log10(e) if e > 0 else (-INF if e == 0 else NAN)


def _log2(e):
    return math.log2(e) if e > 0 else (-INF if e == 0 else NAN)


def _exp(e):
    # (past the largest double Python raises, IEEE 754 arithmetic gives Inf)
    try:
        return math.exp(e)
    except OverflowError:
        return INF


def _expm1(e):
    try:
        return math.expm1(e)
    except OverflowError:
        return INF


def _log1p(e):
    return math.log1p(e) if e > -1 else (-INF if e == -1 else NAN)


def _sqrt(e):
    return math.sqrt(e) if e >= 0 else NAN


def _domain(f):
    """A C library function whose domain error (sin(Inf), acos(2)) is NaN, as in C."""
    def g(e):
        try:
            return f(e)
        except ValueError:
            return NAN
    return g


def _half_turns(e, period):
    """e reduced by fmod to the period's half-open interval centred on 0, (-period/2, period/2]."""
    r = math.fmod(e, period)
    if r <= -period / 2:
        r += period
    elif r > period / 2:
        r -= period
    return r


def _sinpi(e):
    if math.isinf(e):
        return NAN
    r = _half_turns(e, 2.0)
    if r == 0 or r == 1:
        return 0.0
    if r == 0.5 or r == -0.5:
        return r * 2
    return math.sin(math.pi * r)


def _cospi(e):
    if math.isinf(e):
        return NAN
    r = math.fmod(abs(e), 2.0)
    if math.fmod(r, 1.0) == 0.5:
        return 0.0
    if r == 0 or r == 1:
        return 1.0 - 2 * r
    return math.cos(math.pi * r)


def _tanpi(e):
    if math.isinf(e):
        return NAN
    r = _half_turns(e, 1.0)
    if r == 0:
        return 0.0
    if r == 0.5:
        return NAN
    if r == 0.25 or r == -0.25:
        return r * 4
    return math.tan(math.pi * r)


def _sign(e):
    return 1.0 if e > 0 else (-1.0 if e < 0 else 0.0)


def _floor(e):
    return e if math.isinf(e) else _signed(float(math.floor(e)), e)


def _ceiling(e):
    return e if math.isinf(e) else _signed(float(math.ceil(e)), e)


def _trunc(e):
    return e if math.isinf(e) else _signed(float(math.trunc(e)), e)


# (a packed double vector this long runs exp and log on the runtime's kernels, kernels.py: the same values; a list
# stays on the scalar path, whose conversions would cost what the kernel saves)
KERNEL_MIN = 256


def _packed_double(data):
    # (a list never loads kernels.py: in the browser it is fetched with Rill's first-use modules)
    if isinstance(data, list):
        return False
    from .kernels import packed_double
    return packed_double(data)


def _kernel_unary(op, xs):
    from .kernels import unary
    return unary(op, xs)


def _map(f, e):
    if e is None:
        return None
    if e != e:
        return e
    return f(e)


# (each one-argument function: its own value, and whether its "NaNs produced" names its own call)
ONE = {"sqrt": (_sqrt, True), "exp": (_exp, True), "expm1": (_expm1, True), "log1p": (_log1p, True),
       "log10": (_log10, False), "log2": (_log2, False), "floor": (_floor, True), "ceiling": (_ceiling, True),
       "trunc": (_trunc, True), "sin": (_domain(math.sin), True), "cos": (_domain(math.cos), True),
       "tan": (_domain(math.tan), True), "asin": (_domain(math.asin), True), "acos": (_domain(math.acos), True),
       "atan": (math.atan, True), "sinpi": (_sinpi, True), "cospi": (_cospi, True), "tanpi": (_tanpi, True),
       "sign": (_sign, True)}


def _one(name):
    f, own_call = ONE[name]

    def run(sess, call, args):
        if not args or args[0][1] is None:
            # (trunc() with no argument: R 4.5.3 says the missing value is not numeric)
            raise RError(NONNUM, call)
        v = args[0][1]
        if name in ("sqrt", "exp") and isinstance(v, RVector) and v.type == "complex" and not (v.attrs and "class" in v.attrs):
            # (plan80 family 2: C's complex sqrt and exp, cplx.py)
            from .cplx import unary
            return unary(name, sess, call, v)
        x = _values(v, call, name)
        fast = name == "exp" and len(x.data) >= KERNEL_MIN and _packed_double(x.data)
        with mem.reserve(len(x.data), "double", *_copy(x)):
            xs = _floats(x)
            out, made = _kernel_unary("exp", xs) if fast else ([_map(f, e) for e in xs], None)
            if made if made is not None else _nan_produced(out, xs):
                sess.warn("NaNs produced", call if own_call else None)
            return RVector("double", out, dict(x.attrs) if x.attrs else None)
    return run


def _logb(e, b):
    """log(x, base) for one pair: log10 for base 10, log2 for base 2, else log(x) / log(base)."""
    if e is None or b is None:
        return None
    if e != e or b != b:
        return NAN
    if b == 10.0:
        return _log10(e)
    if b == 2.0:
        return _log2(e)
    return _div(_lg(e), _lg(b))


def log(sess, call, args):
    x = _arg(args, "x")
    base = _arg(args, "base")
    if any(has_class(v, "difftime") for v in (x, base)):
        from .dates import math_error
        raise math_error("log", call, x) if has_class(x, "difftime") else NotSupported("log() to this base")
    x = _values(x, call, "log")
    if base is None:
        fast = len(x.data) >= KERNEL_MIN and _packed_double(x.data)
        with mem.reserve(len(x.data), "double", *_copy(x)):
            xs = _floats(x)
            out, made = _kernel_unary("log", xs) if fast else ([_map(_lg, e) for e in xs], None)
            if made if made is not None else _nan_produced(out, xs):
                sess.warn("NaNs produced", call)
            return RVector("double", out, dict(x.attrs) if x.attrs else None)
    base = _values(base, call, "log")
    n = 0 if not x.data or not base.data else max(len(x.data), len(base.data))
    with mem.reserve(n, "double", *(_copy(x) + _copy(base))):
        xs, bs = _floats(x), _floats(base)
        out, nan = [], False
        for i in range(n):
            e, b = xs[i % len(xs)], bs[i % len(bs)]
            r = _logb(e, b)
            if r is not None and r != r and e is not None and b is not None and e == e and b == b:
                nan = True
            out.append(r)
        if nan:
            # (R reports the caller's call for log(x, base): none at top level)
            sess.warn("NaNs produced")
        return RVector("double", out, _result_attrs(n, x, base))


def _div(a, b):
    if a != a or b != b:
        return NAN
    if b == 0:
        return math.copysign(INF, a) * math.copysign(1.0, b) if a != 0 else NAN
    if math.isinf(a) and math.isinf(b):
        return NAN
    return a / b


# ---------------------------------------------------------------- round and signif

def _no_digits(d, call):
    """R's error for digits of length zero, which comes before one for x (R 4.5.3: round("a", NULL))."""
    if d is NULL or isinstance(d, (RVector, RList)) and not d.data:
        raise RError("invalid second argument of length 0", call)


def _digits(d, call):
    """digits checked: R's errors for a value round and signif don't take, or for a zero-length one."""
    _no_digits(d, call)
    return _values(d, call, "round", arg_expr=False)


def _digit_list(d, default):
    """digits as a list of integers, R's floor(digits + 0.5) (None for NA, NAN for NaN)."""
    if d is None:
        return [default]
    out = []
    for e in _floats(d):
        if e is None:
            out.append(None)
        elif e != e:
            out.append(NAN)
        elif math.isinf(e):
            # (R 4.5.3: round(1.23, Inf) is 1.23, round(1.23, -Inf) is 0; signif limits them to 22 and 1)
            out.append(e)
        else:
            k = math.floor(e + 0.5)
            if k == 0 and e != 0:
                # (digits between -0.5 and 0.5 but not 0: the limit on the number of digits holds as for other digits,
                # round(1500000000000000.5, 0.2) stays as it is and round(1500000000000000.5, 0) doesn't:
                # "round-fractional-digits")
                k = NEAR0
            elif e < -308:
                # ("round-fractional-digits": round(1e308, -308.1) is 0, round(1e308, -308) 1e308)
                k = min(k, -309)
            if abs(k) > 2147483647:
                # (beyond the integer range: R 4.5.3's round(1.23, 2147483648) is 1.23 and round(1.23, -2147483648)
                # is 0, as for infinite digits; signif's is one digit, signif(1.23, 2147483648) is 1)
                out.append(BIG if k > 0 else -BIG)
            else:
                out.append(k)
    return out


def _short(x, sig):
    """Whether x is the double nearest its sig-significant-digit decimal."""
    return float("%.*e" % (sig - 1, x)) == x


def _decimal(k, d):
    """k / 10^d as a double. Up to 22 places either way by the double 10^d, as R 4.5.3 ("round-negative-digits-bits":
    round(-394782.2, -5) is a last bit beside -4e5). Beyond, 10^d's own error would show (round(1e39, -24) would not be
    1e39): there it is the double nearest the decimal, read from its text."""
    return k / 10.0 ** d if abs(d) <= 22 else float("%de%d" % (k, -d))


def _round1(x, d):
    if x != x or math.isinf(x) or x == 0:
        return x
    if math.isinf(d) or abs(d) == BIG:
        # (R 4.5.3: round(1.23, Inf) is 1.23; round(-1.23, -Inf) is 0, not -0; likewise beyond the integer range)
        return x if d > 0 else 0.0
    if d == 0:
        return _signed(float(round(x)), x)
    # x stays as it is where it has 15 or more digits before the last place asked for, counted by its binary exponent e
    # (2^e <= |x| < 2^(e+1)) at the middle of that interval: d + (e + 1/2) log10(2) > 15. Cases "round-limit-in-E" and
    # "round-limit-out-E": the numbers of places on either side of the limit; the decade of x, or e or e + 1, fail
    if d + (math.frexp(x)[1] - 0.5) * LOG10_2 > 15:
        return x
    if d < -308:
        # (10^digits underflows: R 4.5.3's round(-12345, -309) is 0, not -0; from -308 up a zero keeps x's sign)
        return 0.0
    # (|x| * 10^d stays below 10^16 here, by the limit above; 10^d itself overflows above 308, where x is below 1e-293:
    # x * 10^200 is exact enough there, a normal number)
    y = x * 10.0 ** d if d <= 308 else x * 1e200 * 10.0 ** (d - 200)
    if y == 0:
        # (x * 10^digits underflowed: x lies strictly between 0 and one unit, R 4.5.3's round(1e-320, -10) is 0)
        lo, hi = (0, 1) if x > 0 else (-1, 0)
    else:
        # (y whole: x is that decimal or a double beside it: round(1.1 * 3, 1) is 3.3, "round-beside-a-decimal")
        lo, hi = math.floor(y), math.ceil(y)
    clo, chi = _decimal(lo, d), _decimal(hi, d)
    # The nearer of the two neighbouring decimals, both as doubles; at the same distance the one with the even last
    # digit (help(Round): "go to the even digit"; since R 4.0.0 the algorithm is to "measure and round 'to nearest
    # even'"). What is measured shows where the next digit is a 5. Distances between doubles: round(1.05, 1) is 1,
    # round(6.55, 1) 6.6 ("round-near-tie-above", "round-near-tie-below"; the exact values of these doubles would give
    # 1.1 and 6.5). The digits of the text don't decide: round(0.15, 1) is 0.1 ("round-not-by-text"). A tie:
    # "round-exact-tie"
    # Beyond 22 places the candidates' own rounding is as large as the difference: there x is a tie if it is the double of
    # the decimal half way, and goes to the even digit (R's answers there differ either way: design/rill.md)
    dl, dh = abs(x - clo), abs(chi - x)
    # A candidate past the largest double isn't one: round(1.5e308, -308) is 1e308, not Inf ("round-largest-doubles")
    if abs(d) > 22 and not math.isinf(clo) and not math.isinf(chi) and x == _decimal(10 * lo + 5, d + 1):
        dl = dh
    r = clo if dl < dh else chi if dh < dl else (clo if lo % 2 == 0 else chi)
    return _signed(r, x)


def _nbi(v):
    """The nearest whole number, the even one in a tie (IEEE 754-2019, 4.3.1: roundTiesToEven)."""
    k = math.floor(v)
    fr = v - k
    if fr > 0.5 or (fr == 0.5 and k % 2):
        k += 1
    return k


def _signif1(x, d):
    if x != x or math.isinf(x) or x == 0:
        return x
    d = 22 if d == INF else 1 if d == -INF or abs(d) == BIG else min(max(d, 1), 22)
    # (help(Round): "the recognized values of digits are 1...22". From 14 digits on and outside 1e-10...1e20 nothing was
    # measured: Rill's own limits)
    if d >= 14 or not 1e-10 <= abs(x) < 1e20:
        if d >= 14 and _short(x, 13):
            return x
        raise NotSupported("signif() to 14 or more digits, or of a number below 1e-10 or from 1e20 up")
    return _by_power(x, d)


def _by_power(x, d):
    """x to d significant digits, x no 0 and between 1e-10 and 1e20."""
    # x times or over a power of ten, rounded to a whole number, and back. Where the next digit is a 5 it shows that the
    # product decides, not the exact value of the double: signif(0.45, 1) is 0.4 and signif(0.35, 1) 0.4
    # ("signif-near-tie-above", "signif-near-tie-below"; exactly 0.5 and 0.3). A tie: "signif-exact-tie"
    e = d - math.ceil(math.log10(abs(x)))
    if e > 0:
        p = 10.0 ** e
        r = _nbi(x * p) / p
    else:
        p = 10.0 ** (-e)
        r = float(_nbi(x / p)) * p
    return _signed(float(r), x)


def _round_like(name, default, one):
    def run(sess, call, args):
        x = _arg(args, "x")
        d = _arg(args, "digits")
        _factor_round(x, call, name, d)
        if not (isinstance(x, (RVector, RList)) and x.attrs and "class" in x.attrs):
            _no_digits(d, call)
        x = _values(x, call, name, arg_expr=False)
        if d is not None:
            # (where digits is the longer its attributes are the result's, a table's or time difference's class too:
            # round(1.235, table(c("a", "b"))) is a table, R 4.5.3)
            d = _digits(d, call)
        nd = 1 if d is None else len(d.data)
        n = 0 if not x.data else max(len(x.data), nd)
        temporaries = _copy(x) + ([] if d is None else _copy(d)) + [(nd, "integer")]
        with mem.reserve(n, "double", *temporaries):
            xs, ds = _floats(x), _digit_list(d, default)
            out = []
            for i in range(n):
                e, k = xs[i % len(xs)], ds[i % len(ds)]
                if e is None or k is None:
                    out.append(None)
                elif k != k:
                    out.append(NAN)
                else:
                    out.append(one(e, k))
            timed = {k: a for k, a in x.attrs.items() if k in ("class", "units")} if has_class(x, "difftime") else {}
            return RVector("double", out, {**(_result_attrs(n, x, d) or {}), **timed} or None)
    return run


ENTRIES = {name: _one(name) for name in ONE}
ENTRIES["log"] = log
ENTRIES["round"] = _round_like("round", 0, _round1)
ENTRIES["signif"] = _round_like("signif", 6, _signif1)
