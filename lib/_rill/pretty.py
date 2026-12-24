"""pretty(), .pretty() and nclass.Sturges() as R 4.5.3 gives them (rill-tests/pretty/), and pretty_values(), the
breakpoints themselves, for the graphics (axis ticks, histogram breaks).

What R does, from ?pretty and observed with the corpus oracle (R 4.5.3 on x86-64 glibc 2.43) as a black box: every
rule below was fitted to .pretty()'s ns, nu and unit (bounds = FALSE) and l, u and n (bounds = TRUE), and to
pretty()'s values bit for bit, over sweeps of ranges, n, min.n, shrink.sml, high.u.bias (h), u5.bias (f),
eps.correct and both the default and the graphics engine's settings.

- With d = hi - lo and cell = max(|lo|, |hi|), the range is "small" when d < 3 * eps * max(1, n) * cell * U, U
  being 1 + 1/(1 + h) when f >= 1.5 h + 0.5, else 1 + 1.5/(1 + f) (eps the double epsilon); and always when cell is
  0 (then cell is 1).  A small range's c is cell * shrink.sml / max(1, min.n), cell first taken as 9 + cell/10
  when it is above 10; otherwise c = d / max(1, n).
- b = 10^floor(log10(c)), and the unit starts at b: it becomes 2b when 2b - c < h (c - unit), then 5b when it is
  2b and 5b - c < f (c - unit), then 10b when it is 5b and 10b - c < h (c - unit).
- With eps.correct 1 or 2 (in the small case only 2), lo and hi are moved out by |x| * eps (a zero to -/+ the
  smallest normal double) before they are counted in units.
- ns = floor(lo/unit + 1e-10) and nu = ceiling(hi/unit - 1e-10); then ns is lowered while ns*unit > lo + 1e-10
  unit, and nu raised while nu*unit < hi - 1e-10 unit.
- When nu - ns < min.n, the k intervals missing are added: all above when lo is 0 and hi isn't, all below when hi
  is 0 and lo isn't, else half on each side, an odd one below when ns >= 0 and above otherwise.
- bounds = TRUE: l = ns*unit and u = nu*unit, but no further in than the (moved) lo and hi; n = nu - ns.
- pretty()'s values are l + i (u - l)/n for i < n, then u; with eps.correct 0, a value within 1e-14 of a step of 0
  is 0; a whole-number sequence within the integer range ends in 0, not -0.  n = 0 gives l.
- pretty()'s result is integer when l, u and the step are whole numbers within the integer range and no value was
  set to 0 (typeof(pretty(c(1e6, 5e6), n = 3, min.n = 1)) is "integer", pretty(c(1, 10), n = 4, min.n = 1) double);
  pretty_vector() gives that vector, for hist()'s breaks.
- Only the finite values of x count; with none, pretty() is numeric(0), before any other argument is even evaluated
  (they arrive as promises, eval.CALLBACK_DOTS; `...` is never evaluated).  Otherwise all are evaluated, in the
  order of the formals, and then checked in the order n, min.n, shrink.sml, high.u.bias, u5.bias, f.min,
  eps.correct, each by its first element.
- eps.correct counts twice: as an integer in the computation (0.5 is 0: nothing is moved out), but whether a value
  near 0 is set to 0 goes by its own value (0.5 is not 0, so none is: pretty(c(1e-16, 2e-16), f.min = 1e308,
  eps.correct = 0.5) ends at 2e-16, and pretty(1:3, f.min = 1e308, eps.correct = 0.5) is integer).

- A cell c below f.min times the smallest normal double is raised to it, with R's warning "R_pretty(): very small
  range 'cell'=0.4, increased to 2.22507" (pretty(1:3, f.min = 1e308) is c(0, 2, 4)).
- .pretty() of no finite values is an invisible NULL, before any other argument is evaluated.

Refused: a range ending at -0 with eps.correct (the sign of R's zero there isn't modelled), a count of units past
MAX_COUNT, cells past 1e308, bounds or a unit outside the range of doubles, a complex x with a nonzero imaginary part,
high.u.bias or u5.bias of more than one value, and pretty()'s eps.correct of more than one value (an error in R).
"""

import math

from . import mem
from .eval import Callback, NotSupported, RError, _aliased, _Promise, method_call
from .values import NULL, RList, RVector

EPS = 2.220446049250313e-16
XMIN = 2.2250738585072014e-308
# Refused past these.  A count of units: a double holds each whole number up to 2^53 only, and past that a step of 1
# no longer moves it; the counts up to 2^51 are compared with R 4.5.3 (rill-tests/pretty/test_2.R#narrow-ranges), and
# only a shrink.sml under about 1e-14 gives a larger one.
MAX_COUNT = 2.0 ** 51


def _unit(c, h, f):
    b = 10.0 ** math.floor(math.log10(c))
    u = b
    if 2 * b - c < h * (c - u):
        u = 2 * b
    if u == 2 * b and 5 * b - c < f * (c - u):
        u = 5 * b
    if u == 5 * b and 10 * b - c < h * (c - u):
        u = 10 * b
    return u


def _floor(x):
    r = math.floor(x)
    return -0.0 if r == 0 and math.copysign(1.0, x) < 0 else float(r)


def _ceil(x):
    r = math.ceil(x)
    return -0.0 if r == 0 and math.copysign(1.0, x) < 0 else float(r)


def _moved(lo, hi):
    return (lo - abs(lo) * EPS if lo != 0 else -XMIN, hi + abs(hi) * EPS if hi != 0 else XMIN)


def pretty_core(lo, hi, n, min_n, shrink_sml, high_u_bias, u5_bias, eps_correct, f_min, warn=None):
    """(ns, nu, unit, l, u): .pretty()'s counts and unit (bounds = FALSE) and its ends (bounds = TRUE); warn(message)
    gives R's warning where f.min corrects the cell (without it, the graphics' callers, none is given)."""
    h, f = high_u_bias, u5_bias
    if eps_correct and 0 in (lo, hi) and math.copysign(1.0, lo if lo == 0 else hi) < 0:
        # (the sign of R's zero bound there isn't modelled)
        raise NotSupported("pretty(eps.correct =) of a range ending at -0")
    d = hi - lo
    cell = max(abs(lo), abs(hi))
    big_u = 1 + (1 / (1 + h) if f >= 1.5 * h + 0.5 else 1.5 / (1 + f))
    small = cell == 0 or d < 3 * EPS * max(1, n) * cell * big_u
    if d < 1e-320 and cell < (4.5e-308 if d == 0 else 1) and \
            1e-226 < 3 * EPS * max(1, n) * (cell * 1e100) * big_u < 1e-220:
        # (that bound's own digits are lost, among doubles 5e-324 apart: whether it is 0, or more than d, depends on the
        # order of its factors, 0 only below 4.5e-308, where cell * EPS is two of the smallest doubles.  R 4.5.3 takes
        # c(1.354e-309, 1.354e-309) as a range, not as one value)
        raise NotSupported("pretty() of a range this small")
    if small:
        cell = cell or 1.0
        if cell > 10:
            cell = 9 + cell / 10
        c = cell * shrink_sml / max(1, min_n)
    else:
        c = d / max(1, n)
    if not c < 1e308:
        # (R 4.5.3 has an upper limit for the cell too, with a warning; past 1e308 ten times a unit is no double)
        raise NotSupported("pretty() of values this large")
    # (the least cell; the smallest normal double where f.min's product underflows to 0, as f.min = 2^-53 and 1e-20 give
    # in R 4.5.3 and 2^-50 doesn't: rill-tests/pretty/test_2.R, f-min-underflows)
    least = f_min * XMIN or XMIN
    if c == 0 and lo == 0 and math.copysign(1.0, lo) < 0:
        raise NotSupported("pretty() of so small a range from -0")
    if c < least:
        # (R corrects the cell and warns, pretty(1:3, f.min = 1e308) is c(0, 2, 4), but not of a cell that is 0:
        # rill-tests/pretty/test_2.R, cell-underflows)
        if warn is not None and c > 0:
            warn("R_pretty(): very small range 'cell'=%.3g, increased to %g" % (c, least))
        c = least
    unit = _unit(c, h, f)
    if not unit > 0:
        raise NotSupported("pretty() of a range this small")
    lo_, hi_ = lo, hi
    if eps_correct and (eps_correct >= 2 or not small):
        if 0 in (lo, hi) and XMIN > 1e-10 * unit:
            # (a 0 end's XMIN would count against the tolerance of the counts below, and R's values don't show it so:
            # rill-tests/pretty/test_2.R, eps-correct-zero-end-tiny)
            raise NotSupported("pretty(eps.correct =) of so small a range ending at 0")
        lo_, hi_ = _moved(lo, hi)
    if max(abs(lo_), abs(hi_)) / unit > MAX_COUNT:
        raise NotSupported("pretty() of a range this narrow for its values")
    ns = _floor(lo_ / unit + 1e-10)
    nu = _ceil(hi_ / unit - 1e-10)
    while ns * unit > lo_ + 1e-10 * unit:
        ns -= 1
    while nu * unit < hi_ - 1e-10 * unit:
        nu += 1
    k = min_n - int(nu - ns)
    if k > 0:
        if lo == 0 and hi != 0:
            nu += k
        elif hi == 0 and lo != 0:
            ns -= k
        else:
            # (the odd one goes below when ns, before any is added, is not negative)
            below = k // 2 + (k % 2 if ns >= 0 else 0)
            ns -= below
            nu += k - below
    if not math.isfinite(nu * unit - ns * unit):
        # (a bound, or the width the breaks are laid out in)
        raise NotSupported("pretty() of values this large")
    if nu - ns > 2147483647:
        raise NotSupported("pretty() of more intervals than an integer counts")
    # (on a tie the bound is the data's own: .pretty(c(-1, 0))$u is 0, not the -0 of nu = ceiling(-1e-10))
    return ns, nu, unit, (lo_ if lo_ <= ns * unit else ns * unit), (hi_ if hi_ >= nu * unit else nu * unit)


def _sequence(l, u, n, eps_correct):
    """(values, whole): pretty()'s values, and whether R gives them as integers."""
    if n == 0:
        return [l + 0.0], l == int(l) and abs(l) <= 2147483647
    by = (u - l) / n
    whole = l == int(l) and u == int(u) and by == int(by) and max(abs(l), abs(u)) <= 2147483647
    if u == 0 and whole:
        # (a sequence of whole numbers within the integer range ends in 0, never -0)
        u = 0.0
    vals = [l + i * by for i in range(n)] + [u]
    if not eps_correct and any(abs(v) < 1e-14 * by for v in vals):
        # (setting a value to 0 here makes R's integer sequence double: pretty(c(1, 10), n = 4) is double)
        vals = [0.0 if abs(v) < 1e-14 * by else v for v in vals]
        whole = False
    return vals, whole


def pretty_values(lo, hi, n=5, min_n=None, shrink_sml=0.75, high_u_bias=1.5, u5_bias=None, eps_correct=0,
                  f_min=None, bounds=True):
    """The breakpoints pretty() gives for finite lo <= hi, the other arguments as ?pretty documents them (already
    valid); with bounds False, the sequence from .pretty(bounds = FALSE)'s ns * unit to nu * unit, built as pretty()
    builds its values.  NotSupported where Rill doesn't follow R (see the module's notes)."""
    if min_n is None:
        min_n = n // 3
    if u5_bias is None:
        u5_bias = 0.5 + 1.5 * high_u_bias
    if f_min is None:
        f_min = 2.0 ** -20
    ns, nu, unit, l, u = pretty_core(lo, hi, n, min_n, shrink_sml, high_u_bias, u5_bias, eps_correct, f_min)
    if not bounds:
        l, u = ns * unit, nu * unit
    return _sequence(l, u, int(nu - ns), eps_correct)[0]


def pretty_vector(sess, lo, hi, n=5, min_n=None, shrink_sml=0.75, high_u_bias=1.5, u5_bias=None, eps_correct=0,
                  f_min=None):
    """pretty()'s result as the R vector R gives (hist()'s breaks carry its type): integer when the values are
    whole numbers within the integer range and none was set to 0, else double; its memory reserved."""
    if min_n is None:
        min_n = n // 3
    if u5_bias is None:
        u5_bias = 0.5 + 1.5 * high_u_bias
    if f_min is None:
        f_min = 2.0 ** -20
    ns, nu, unit, l, u = pretty_core(lo, hi, n, min_n, shrink_sml, high_u_bias, u5_bias, eps_correct, f_min)
    return _vector(l, u, int(nu - ns), eps_correct)


def _whole(l, u, count, eps_correct):
    """Whether pretty()'s values are an integer result, decided before any is built: l, u and the step whole
    numbers in the integer range, and (with eps.correct 0) no value of exactly 0, which R's setting to 0 makes
    double; whole values are exact, so a value near 0 is 0 itself, there when the step divides -l."""
    if count == 0:
        return l == int(l) and abs(l) <= 2147483647
    by = (u - l) / count
    if not (l == int(l) and u == int(u) and by == int(by) and max(abs(l), abs(u)) <= 2147483647):
        return False
    return bool(eps_correct) or not (l <= 0 <= u and (-l) % by == 0)


def _vector(l, u, count, eps_correct):
    # (the whole peak reserved before anything is built: the values as doubles, and an integer result's copy
    # beside them)
    whole = _whole(l, u, count, eps_correct)
    # (R's message names the result: an integer result's size, the doubles beside it a temporary)
    with mem.reserve(count + 1, "integer", (count + 1, "double")) if whole else mem.reserve(count + 1, "double"):
        vals, built_whole = _sequence(l, u, count, eps_correct)
        assert built_whole == whole
        if not whole:
            return RVector("double", vals)
        return RVector("integer", [int(v) for v in vals])


# ---------------------------------------------------------------- the R functions

def _numbers(sess, x, call):
    """x as as.double() reads a character vector or a list of single values (R 4.5.3: pretty(c("1", "2")) is
    pretty(1:2), and so is pretty(list("1", 2))); anything else as it is."""
    classes = x.attrs["class"].data if isinstance(x, (RVector, RList)) and x.attrs and "class" in x.attrs else ()
    if isinstance(x, RList) and (not classes or list(classes) == ["data.frame"]):
        # (an element without values, or a list of one, is NA, R 4.5.3: pretty(list(numeric(), 1)) is pretty(1), and
        # so is pretty(list(list(5), 1)))
        if any(not isinstance(e, (RVector, RList)) or len(e.data) > 1 for e in x.data):
            raise RError("'list' object cannot be coerced to type 'double'", call)
        if any(isinstance(e, RVector) and e.type == "complex" and e.data for e in x.data):
            raise NotSupported("pretty() of this kind of list")
        items = [None if isinstance(e, RList) or not e.data else e.data[0] for e in x.data]
    elif isinstance(x, RVector) and x.type == "character" and not classes:
        items = x.data
    else:
        return x
    from .access import _parse_number
    with mem.reserve(len(items), "double"):
        values = [_parse_number(e) if isinstance(e, str) else e for e in items]
        bad = sum(v is False and isinstance(e, str) for v, e in zip(values, items))
        if bad:
            # (one warning for a character vector, one for each such element of a list, of which R 4.5.3 keeps 50)
            for _ in range(min(bad, 50) if isinstance(x, RList) else 1):
                sess.warn("NAs introduced by coercion", call)
            values = [None if v is False and isinstance(e, str) else v for v, e in zip(values, items)]
        return RVector("double", values)


def _finite_range(sess, x):
    """(min, max) of x's finite values, or None; one pass, in constant space.  A complex x counts by its real
    parts when every imaginary part is 0 (pretty(c(1+0i, 3+0i)) is pretty(c(1, 3))); one that isn't, where R
    discards it with a warning and keeps a value whose imaginary part alone is not finite, is refused."""
    if x is NULL:
        return None
    if not isinstance(x, RVector) or x.type not in ("logical", "integer", "double", "complex"):
        raise NotSupported("pretty() of this kind of value")
    cplx = x.type == "complex"
    lo = hi = None
    for v in x.data:
        if v is None:
            continue
        if cplx:
            if not v.imag == 0:
                raise NotSupported("pretty() of a complex value with an imaginary part")
            v = v.real
        if not math.isfinite(v):
            continue
        v = float(v)
        if lo is None or v < lo:
            lo = v
        if hi is None or v > hi:
            hi = v
    return None if lo is None else (lo, hi)


def _first(v, what, single=False):
    if v is NULL or (isinstance(v, RVector) and not v.data):
        return None
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double"):
        raise NotSupported("pretty(%s =) other than a number" % what)
    if single and len(v.data) > 1:
        # (high.u.bias's and u5.bias's other elements R reads as later arguments: .pretty(1:3, u5.bias = c(1.5,
        # 100)) is "invalid 'f.min' argument"; refused)
        raise NotSupported("pretty(%s =) of more than one value" % what)
    return v.data[0]


def _integer(sess, call, x):
    """x as as.integer() makes it (truncated), or None for NA, with R's warning past the integer range."""
    if x is None or x != x:
        return None
    if not abs(x) < 2147483648:
        sess.warn("NAs introduced by coercion to integer range", call)
        return None
    return int(x)


def _count(sess, call, v, what, single=False):
    """An integer argument as as.integer() makes it, or None for NA."""
    return _integer(sess, call, _first(v, what, single))


def _args(sess, call, a, dot=False):
    """The checked arguments, as pretty.default() and .pretty() (dot) check them."""
    invalid = lambda name: RError("invalid '%s' argument" % name, call)
    raw_n = a.get("n")
    n = 5 if raw_n is None else _count(sess, call, raw_n, "n")
    if n is None or n < 0:
        raise invalid("n")
    if "min.n" in a:
        # (by its first element, as n: .pretty(1:3, min.n = c(1L, 2L)) is .pretty(1:3, min.n = 1L))
        min_n = _count(sess, call, a["min.n"], "min.n")
    else:
        # (min.n = n %/% 3, of n as given: n = 2.7 has min.n 0)
        first = 5 if raw_n is None else _first(raw_n, "n")
        min_n = int(first // 3)
    if min_n is None or not 0 <= min_n <= n:
        raise invalid("min.n")
    reals = {}
    for name, default in (("shrink.sml", 0.75), ("high.u.bias", 1.5), ("u5.bias", None), ("f.min", 2.0 ** -20)):
        if name not in a:
            reals[name] = default if name != "u5.bias" else 0.5 + 1.5 * reals["high.u.bias"]
            # (the default can overflow: high.u.bias = 1.2e308 is "invalid 'u5.bias'")
            if not math.isfinite(reals[name]):
                raise invalid(name)
            continue
        v = a[name]
        if v is NULL or isinstance(v, RVector) and not v.data:
            if name == "f.min":
                # (R 4.5.3 takes the smallest normal double as the least cell: rill-tests/pretty/test_2.R,
                # f-min-underflows)
                reals[name] = 0.0
                continue
            if name != "shrink.sml":
                # (R 4.5.3 reads the next argument in its place)
                raise NotSupported("pretty(%s =) without a value" % name)
        x = _first(v, name, name in ("high.u.bias", "u5.bias"))
        positive = name in ("shrink.sml", "f.min")
        if x is None or x != x or not math.isfinite(x) or (x <= 0 if positive else x < 0):
            raise invalid(name)
        reals[name] = float(x)
    ec = 0
    if "eps.correct" in a:
        ec = _count(sess, call, a["eps.correct"], "eps.correct")
        if ec not in (0, 1, 2):
            raise RError("'eps.correct' must be 0, 1, or 2", call)
        if not dot and len(a["eps.correct"].data) > 1:
            # (.pretty() reads its first element; in pretty.default(), checked first as there, more than one is an
            # error of R's own `!eps.correct && n`: refused)
            raise NotSupported("pretty(eps.correct =) of more than one value")
    return n, min_n, reals["shrink.sml"], reals["high.u.bias"], reals["u5.bias"], ec, reals["f.min"]


# (the order R evaluates them in: f.min before eps.correct)
_FORMALS = ("n", "min.n", "shrink.sml", "high.u.bias", "u5.bias", "f.min", "eps.correct")


def _forced(args, names):
    """Steps: the arguments (promises, eval.CALLBACK_DOTS) named in `names`, each evaluated in that order; the
    others (`...`) never are."""
    a = {}
    for name, v in args:
        if name in names and name not in a:
            a[name] = v
    out = {}
    for name in names:
        if name in a:
            v = a[name]
            out[name] = (yield v) if isinstance(v, _Promise) else v
    return out


def _snaps(a):
    """Whether pretty() sets a value near 0 to 0: when eps.correct's first element, as given, is 0.  The computation
    reads eps.correct as an integer, this doesn't: with 0.5 no bound is moved, and no value is set to 0 either (R 4.5.3,
    rill-tests/pretty/test_1.R#pretty-eps-correct-fraction-no-zeroing, #pretty-f-min-correction-eps-correct-fraction)."""
    v = a.get("eps.correct")
    if v is None:
        return True
    first = _first(v, "eps.correct")
    return first is not None and first == 0


def pretty(sess, call, args):
    """pretty(x, n = 5, min.n = n %/% 3, shrink.sml = 0.75, high.u.bias = 1.5, u5.bias = .5 + 1.5*high.u.bias,
    eps.correct = 0, f.min = 2^-20, ...): about n + 1 equally spaced round values covering x's finite range."""
    callback = _framed(call, "pretty")
    callback.steps = _as_method_steps(call, _pretty_steps(sess, call, args, callback))
    return callback


def _framed(call, name, **options):
    """The Callback of a function that is a closure in R: what its steps evaluate runs under the call as written and
    the function's own frame (R 4.5.3: pretty(as.integer("a")) warns in pretty(as.integer("a")); p <- pretty;
    p(stop("x")) is "Error in p(stop("x")) : x")."""
    return Callback(None, frame_call=getattr(call, "written", call), frame_names=_aliased(call, (name,)), **options)


def _as_method_steps(call, steps):
    """Steps whose own errors name the method R dispatches to, as the evaluator does for a builtin that returns at
    once (they run after it has returned): pretty.default in the header and on the "Calls:" line."""
    try:
        return (yield from steps)
    except RError as err:
        from .errors import _alias_frames, _as_method
        _as_method(call, err)
        _alias_frames(call, err)
        raise


def _refuse_methods(sess, values, direct):
    """A table's methods the program defines, which R's pretty() runs: refused (its arguments are forced here, after
    eval.py's check)."""
    from .values import has_class
    for name, v in values.items():
        if has_class(v, "table"):
            # (tables.py is loaded for a table only)
            from .tables import refuse_own_methods
            refuse_own_methods(sess, "pretty", v, direct, [name])


def _pretty_steps(sess, call, args, callback):
    x = yield from _forced(args, ("x",))
    x = x.get("x")
    from .values import has_class
    _refuse_methods(sess, {"x": x}, True)
    if has_class(x, "Date"):
        # (R 4.5.3 dispatches to pretty.Date, calendar breaks as Dates: pretty(as.Date(c("2021-01-01",
        # "2024-01-01")), n = 3) is the four years' first days; refused until that is fitted, not answered in days)
        raise NotSupported("pretty() of a Date")
    r = _finite_range(sess, _numbers(sess, x, method_call(call, "pretty.default")))
    if r is None:
        return RVector("double", [])
    # (x is forced by the generic's dispatch, the others by the method, whose call and frame their warnings and errors
    # are under, R 4.5.3: pretty(1:3, n = stop("x")) is "Error in pretty.default(1:3, n = stop("x")) : x",
    # "Calls: pretty -> pretty.default")
    call = callback.frame_call = method_call(call, "pretty.default")
    callback.frame_names = (*callback.frame_names, "pretty.default")
    a = yield from _forced(args, _FORMALS)
    _refuse_methods(sess, a, False)
    n, min_n, s, h, f, ec, fm = _args(sess, call, a)
    ns, nu, unit, l, u = pretty_core(r[0], r[1], n, min_n, s, h, f, ec, fm, lambda m: sess.warn(m, call))
    # (the setting to 0 goes by eps.correct as given, the moving out by its integer: see the module's notes)
    return _vector(l, u, int(nu - ns), 0 if _snaps(a) else 1)


def dot_pretty(sess, call, args):
    """.pretty(x, n = 5L, min.n = n %/% 3, shrink.sml = 0.75, high.u.bias = 1.5, u5.bias = .5 + 1.5*high.u.bias,
    eps.correct = 0L, f.min = 2^-20, bounds = TRUE): list(l, u, n), or with bounds FALSE list(ns, nu, n, unit)."""
    callback = _framed(call, ".pretty", preserve_visibility=True)
    callback.steps = _dot_pretty_steps(sess, call, args)
    return callback


def _dot_pretty_steps(sess, call, args):
    x = yield from _forced(args, ("x",))
    r = _finite_range(sess, _numbers(sess, x.get("x"), call))
    if r is None:
        # (an invisible NULL, before any other argument is evaluated: .pretty(numeric(0), n = stop()) too)
        sess.visible = False
        return NULL
    a = yield from _forced(args, _FORMALS + ("bounds",))
    sess.visible = True
    n, min_n, s, h, f, ec, fm = _args(sess, call, a, dot=True)
    bounds = a.get("bounds")
    if bounds is not None:
        # (as.logical of its first element: 1 and "TRUE" are TRUE, 0 is FALSE; NA, none and a list are the error)
        if bounds is NULL or isinstance(bounds, RList) or (isinstance(bounds, RVector) and not bounds.data):
            raise RError("'bounds' must be TRUE or FALSE", call)
        b = bounds.data[0] if isinstance(bounds, RVector) else None
        if not isinstance(bounds, RVector) or bounds.type not in ("logical", "integer", "double", "character"):
            raise NotSupported(".pretty(bounds =) of this kind of value")
        if bounds.type == "character":
            b = {"TRUE": True, "true": True, "T": True, "True": True,
                 "FALSE": False, "false": False, "F": False, "False": False}.get(b)
        elif b is not None and b == b:
            b = bool(b)
        else:
            b = None
        if b is None:
            raise RError("'bounds' must be TRUE or FALSE", call)
        bounds = b
    else:
        bounds = True
    ns, nu, unit, l, u = pretty_core(r[0], r[1], n, min_n, s, h, f, ec, fm, lambda m: sess.warn(m, call))
    with mem.reserve(2 if bounds else 3, "double", (1, "integer")):
        return _dot_pretty_list(bounds, ns, nu, unit, l, u)


def _dot_pretty_list(bounds, ns, nu, unit, l, u):
    count = RVector("integer", [int(nu - ns)])
    if bounds:
        names, vals = ["l", "u", "n"], [RVector("double", [l]), RVector("double", [u]), count]
    else:
        names, vals = ["ns", "nu", "n", "unit"], [RVector("double", [ns]), RVector("double", [nu]), count,
                                                 RVector("double", [unit])]
    return RList(vals, {"names": RVector("character", names)})


def nclass_sturges(sess, call, args):
    """nclass.Sturges(x): Sturges' formula (H. A. Sturges, The choice of a class interval, Journal of the American
    Statistical Association 21 (1926) 65-66; ?nclass.Sturges names it), 1 + log2(n) classes, rounded up: a double;
    -Inf for no values (rill-tests/pretty/test_2.R#sturges, each side of the powers of 2)."""
    x = args[0][1]
    if x is NULL:
        k = 0
    elif isinstance(x, (RVector, RList)):
        k = len(x.data)
    else:
        raise NotSupported("nclass.Sturges() of this kind of value")
    with mem.reserve(1, "double"):
        return RVector("double", [-math.inf if k == 0 else float(math.ceil(math.log2(k) + 1))])


ENTRIES = {"pretty": pretty, ".pretty": dot_pretty, "nclass.Sturges": nclass_sturges}
