"""Rill's elementary mathematical functions (first-hour items fh-005, fh-006 and fh-069): sqrt, exp, expm1, log,
log10, log2, log1p, floor, ceiling and trunc, as R 4.5.3 gives them (rill-tests/math/).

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

Memory (design section 8.5): each reserves its result before building it.
"""

import math

from . import mem
from .eval import NotSupported, RError
from .values import NULL, Lang, RList, RVector, plain, sym

NONNUM = "non-numeric argument to mathematical function"
NAN = float("nan")
INF = float("inf")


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
        if list(x.attrs["class"].data) != ["table"]:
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
        if not isinstance(d, RVector) or len(d.data) != 1 or not plain(d):
            raise NotSupported("%s() of a factor with these digits" % name)
        if d.attrs:
            d = Lang(sym("c"), [(d.attrs["names"].data[0], RVector(d.type, d.data))])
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
    return math.exp(e) if e < 709.7 else (INF if e > 710 else _exp_edge(e))


def _exp_edge(e):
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
       "trunc": (_trunc, True)}


def _one(name):
    f, own_call = ONE[name]

    def run(sess, call, args):
        if not args or args[0][1] is None:
            # (trunc() with no argument: R 4.5.3 says the missing value is not numeric)
            raise RError(NONNUM, call)
        x = _values(args[0][1], call, name)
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


ENTRIES = {name: _one(name) for name in ONE}
ENTRIES["log"] = log
