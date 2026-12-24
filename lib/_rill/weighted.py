"""weighted.mean(): the weighted arithmetic mean, exactly rounded.

Derivation.  R's help page (?weighted.mean, Details) defines the mean by weights normalized to sum to one:
sum(w[i] / W * x[i]) with W = sum(w), which over the rationals is sum(w[i] * x[i]) / W.  A finite float is
m * 2**(e - 53) with m an integer, |m| < 2**53 (math.frexp), so a product is an integer times a power of two and both sums
are exact integers over a power of two.  Without w every element has the same weight (Description of w there), 1 here.
Only the one division at the end rounds: Python's int / int, correctly rounded (half to even).  Terms are added per
exponent, so the long shifts are few (one per distinct exponent, not per element).

At the limits of the doubles the answers are R 4.5.3's (weighted-limits in rill-tests/stats/test_40.R, weighted-limit-* in
test_42.R): a product that overflows as a double, or a sum whose running total, added in extended precision in the order
given (summary._LD), ends above the largest double, counts as infinite, though the exact mean may be finite; weights of sum
zero give an infinity or, when the products' sum is zero too, NaN.  An infinite x is such a product whatever its weight's
size.

Missing values: a weight of zero leaves its x out, a missing weight gives a missing value (?weighted.mean, Details), and
which of NA and NaN comes out is as recorded (weighted-missing in the same file).
"""

import math

from . import mem
from .eval import (_RELEASED, PLAIN, LazyArg, NotSupported, RError, _DefaultCall, _Frame, _Promise, force_arg, method_call,
                   plain_error)
from .values import MISSING, NULL, RVector, Sym

_TWO53 = 9007199254740992.0
_LARGEST = 2**1024 - 2**971


def _exact(by_exponent):
    """The sum of n * 2**e over {e: n} as one pair (n, e)."""
    total = last = 0
    for e in sorted(by_exponent, reverse=True):
        total = (total << (last - e) if total else 0) + by_exponent[e]
        last = e
    return total, last


def _limit(n, e, terms):
    """n * 2**e, the exact sum of terms, as far as the limits need it: an infinity, 0.0, or 1.0 with its sign."""
    if n == 0:
        return 0.0
    if n.bit_length() + e >= 1024:
        # (at 2**1023 or more: whether sum() of the terms is infinite)
        from .summary import _LD
        total = _LD()
        for t in terms:
            total = total.add(_LD.of(t))
        # (its extended total above the largest double is infinite, though it may round to that one: weighted-limit-sum)
        if total.exp > 0 and abs(total.num) << total.exp > _LARGEST:
            return math.inf if total.num > 0 else -math.inf
    return 1.0 if n > 0 else -1.0


def weighted_mean(xs, ws):
    """sum(w * x) / sum(w) for two equally long lists of floats, correctly rounded; w is finite, and an x may be
    infinite where its w isn't 0."""
    if len(xs) != len(ws):
        raise ValueError("'x' and 'w' must have the same length")
    products, weights, over = {}, {}, set()
    for x, w in zip(xs, ws):
        p = x * w
        if p - p != 0.0:
            over.add(p)
        b, j = math.frexp(w)
        b = int(b * _TWO53)
        weights[j] = weights.get(j, 0) + b
        if x - x == 0.0:
            a, i = math.frexp(x)
            i += j
            products[i] = products.get(i, 0) + int(a * _TWO53) * b
    n, i = _exact(products)
    d, j = _exact(weights)
    i -= 106
    j -= 53
    if len(over) == 2:
        return math.nan
    top = over.pop() if over else _limit(n, i, (x * w for x, w in zip(xs, ws)))
    bottom = _limit(d, j, ws)
    if bottom == 0.0:
        return math.copysign(math.inf, top) if top else math.nan
    if math.isinf(top) or math.isinf(bottom) or top == 0.0:
        return top / bottom
    if i > j:
        n <<= i - j
    else:
        d <<= j - i
    try:
        # (a quotient below the smallest double is a zero with its sign)
        return n / d
    except OverflowError:
        return math.copysign(math.inf, top) * bottom


_INT_MAX = 2147483647


def _vector(v, what):
    """A plain vector, matrix or NULL as an RVector."""
    if v is NULL:
        return RVector("double", [])
    if (type(v) is not RVector or v.type not in ("logical", "integer", "double", "character")
            or v.attrs and "class" in v.attrs):
        raise NotSupported("weighted.mean() with %s of this kind" % what)
    return v


def _same_shape(x, w):
    from .base import _conform_arrays
    try:
        _conform_arrays(x, w, None)
    except RError as err:
        raise plain_error(err.message) from None


def _refuse_methods(sess, x):
    """R calls a program's own weighted.mean.numeric, .matrix, .default, ... for a value without a class attribute too
    (weighted-own-methods in rill-tests/stats/test_41.R): refused."""
    from .s3 import dispatch_class, find_method
    for c in (*dispatch_class(x), "default"):
        if find_method(sess, "weighted.mean." + c, sess.frame) is not None:
            raise NotSupported("weighted.mean() with a method weighted.mean.%s of the program's own" % c)


def _omitted(sess, w):
    """Whether the weights weren't given: not in the call, nor in that of the function whose argument stands there by its
    name alone (weighted-omitted-passed-on in rill-tests/stats/test_42.R)."""
    if not isinstance(w, LazyArg):
        return w is MISSING
    e, frame = w.expr, sess.frame
    while isinstance(e, _Promise):
        if e.data is not None:
            return False
        if e.env is _RELEASED:
            return isinstance(e.expr, Sym) and e.absent
        e, frame = e.expr, e.env
    return e is MISSING or isinstance(e, Sym) and isinstance(frame, _Frame) and sess._leads_to_missing(e.name, frame)


def _is_missing(e):
    return e is None or e != e


def _equal(x):
    """The mean of x's elements with the same weight each."""
    seen = set()
    for e in x:
        if _is_missing(e):
            # (NaN after both infinities, else the first missing one: weighted-missing-no-weights)
            return math.nan if len(seen) == 2 else e
        if e - e != 0.0:
            seen.add(e)
    return weighted_mean([float(e) for e in x], [1.0] * len(x))


def weighted_mean_(sess, call, args):
    """weighted.mean(x, w, ..., na.rm = FALSE) of numbers and logicals."""
    # (what goes to ... is neither read nor used: weighted-unused in rill-tests/stats/test_42.R)
    given = {name: v for name, v in args if name in ("x", "w", "na.rm")}
    if type(call) is not _DefaultCall:
        _refuse_methods(sess, given["x"])
    x = _vector(given["x"], "values")
    w = given.get("w", MISSING)
    w = MISSING if _omitted(sess, w) else force_arg(sess, w)
    if w is not MISSING:
        w = _vector(w, "weights")
        # (before na.rm and the types are looked at: weighted-errors)
        if len(x.data) != len(w.data):
            raise RError("'x' and 'w' must have the same length", method_call(call, "weighted.mean.default"))
    na_rm = force_arg(sess, given.get("na.rm", MISSING))
    sess.visible = True
    if na_rm is not MISSING and not (type(na_rm) is RVector and na_rm.type == "logical" and len(na_rm.data) == 1
                                     and na_rm.data[0] is not None):
        raise NotSupported("weighted.mean(na.rm =) other than TRUE or FALSE")
    na_rm = na_rm is not MISSING and na_rm.data[0]
    if w is MISSING and x.type == "character":
        raise plain_error("invalid 'type' (character) of argument")
    if x.type == "character" or w is not MISSING and w.type == "character":
        raise plain_error("non-numeric argument to binary operator")
    if w is not MISSING and not na_rm:
        # (na.rm = TRUE leaves two vectors without dims: weighted-shapes)
        _same_shape(x, w)
    n = len(x.data)
    # (the pairs and the lists of doubles, and a sum for each exponent among the products, and among the weights: measured
    # in test/rill.test.ts)
    exponents = 110 * min(n, 2100) if w is MISSING else 200 * min(n, 4200)
    with mem.reserve(1, "double", (n if w is MISSING else 2 * n, "double"), extra_bytes=exponents):
        if w is MISSING:
            return RVector("double", [_equal([e for e in x.data if not _is_missing(e)] if na_rm else x.data)])
        pairs = [(a, b) for a, b in zip(x.data, w.data) if b != 0 and not (na_rm and _is_missing(a))]
        if x.type != "double" and w.type != "double" and any(
                a is not None and b is not None and abs(a * b) > _INT_MAX for a, b in pairs):
            # (two integers' product is an integer: weighted-integer-overflow)
            sess.warn("NAs produced by integer overflow", PLAIN)
            return RVector("double", [None])
        no_x = {"NA" if a is None else "NaN" for a, _ in pairs if _is_missing(a)}
        infinite = any(not _is_missing(b) and b - b != 0.0 for _, b in pairs)
        if any(_is_missing(b) for _, b in pairs):
            # (NaN's of other origins can come out instead, by their place in R: refused)
            if "NaN" in no_x or infinite or any(
                    not _is_missing(a) and not _is_missing(b) and (p := float(a) * b) - p != 0.0 for a, b in pairs):
                raise NotSupported("weighted.mean() with a missing weight beside NaN or infinite values")
            return RVector("double", [None])
        if no_x:
            return RVector("double", [None if "NA" in no_x else math.nan])
        if infinite:
            # (sum(w) is infinite or NaN, and so is sum(w x) unless it is 0 * Inf: NaN in each case)
            return RVector("double", [math.nan])
        return RVector("double", [weighted_mean([float(a) for a, _ in pairs], [float(b) for _, b in pairs])])


ENTRIES = {"weighted.mean": weighted_mean_}
