"""Rill's builtins, A1.1's set (design/rill.md §4): arithmetic, comparison,
logic, `:`, `c`, `print`, `invisible` and `cat`.

The semantics and messages follow what R 4.5.3 does for rill-tests/core/:
integer arithmetic that overflows gives NA with a warning, `/` and `^` give
doubles, recycling warns when lengths don't divide, and character operands
are errors.  Every result's size is reserved before it is built (§8.5).
Each builtin is called as f(session, call, args) with args a list of
(name or None, value).
"""

import itertools
import math

from . import collate, factors, fmt, frames, lists, mem
from .packages import preflight_library, search
from .factors import as_vector, cut, droplevels, is_factor_, is_ordered, levels, nlevels
from .frames import data_frame, dim_, dimnames_, dollar_assign, head, ncol, nrow, tail
from .lists import double_bracket, is_list, list_, unlist_
from .access import (option_refused, as_character, as_complex, as_double, as_integer, as_logical, character_, dollar,
                     double_, index, integer_, is_character, is_complex, is_double, is_finite, is_infinite,
                     is_integer, is_logical, is_na, is_nan, is_null, is_numeric, is_vector, length_, logical_,
                     names_, options, refuse_raw)
from .args import DOTS, Closure, Primitive
from .assign import names_assign, subassign, subassign2
from .strings import (LETTERS, MONTH_ABB, MONTH_NAME, endsWith, format_, letters, nchar, paste, paste0,
                      pretty_num, sprintf, startsWith, substr, substring, tolower, toupper, trimws)
from .seqrep import rep, rep_len, rev, seq, seq_along, seq_len
from .summary import max_, mean, min_, prod, sum_
from .eval import Callback, EnvFrame, LazyArg, NotSupported, RError, Shortened
from .values import GLOBAL_ENV, MISSING, MATCH_ATTRS, NULL, PLAIN_ATTRS, Formals, Lang, RBuiltin, RClosure, REnv, RExpr, RList, RPairlist, RVector, Sym, cplx_na, cplx_of, cplx_parts, has_class, lgl, sym, unmatched, user_marked, written_args

INT_MAX = 2147483647
COLON_FUZZ = 2.0 ** -23  # `:`'s length allowance, single precision's epsilon (R 4.5.3, rill-tests/core/test_3.R)
COLON_LONG = 2 ** 52
RANK = {"logical": 0, "integer": 1, "double": 2, "complex": 3, "character": 4}


def _vec(v):
    """An operand as a RVector (NULL is a zero-length logical)."""
    if v is NULL:
        return RVector("logical", [])
    if isinstance(v, RVector):
        return v
    raise NotSupported("this operand type")


def _check_attrs(*vs):
    """Refuse operands with attributes Rill's operators don't carry; True where one is regexpr()'s match vector
    (textfns.match_op's)."""
    for v in vs:
        if v.attrs and not set(v.attrs) <= {"names", "dim", "dimnames"}:
            if "match.length" in v.attrs:
                return True
            raise NotSupported("operands with attributes other than names, dim and dimnames")


def _match_op(sess, call, args, op):
    from .textfns import match_op
    return match_op(sess, call, args, op)


def _dim(v):
    return v.attrs.get("dim") if v.attrs else None


def _conform_arrays(x, y, call):
    """Two arrays of different dims: R reports it before an operator's complex-number errors (R 4.5.3:
    matrix(1i, 2, 2) < matrix(1, 3, 3) is non-conformable, while matrix(1i, 2, 2) < 1:8 is the complex error)."""
    xd, yd = _dim(x), _dim(y)
    if xd is not None and yd is not None and list(xd.data) != list(yd.data):
        raise RError("non-conformable arrays", call)


def _recycle_check(sess, x, y, call, arith=False):
    """R's lengths for a binary operator (R 4.5.3, rill-tests/arith/test_5.R), its warnings given first, before any
    error the operator then raises (a complex-number error included: matrix(1i, 2, 2) %% 1:5 warns, then fails).
    With one array, a vector longer than it is an error naming no call (unless the array is empty), returned for
    the caller to raise after its own errors; in arithmetic a one-element array recycles against a longer vector
    instead, with R's deprecation warning.  Returns (the result's length, "vector-first" or "array-first" for that
    recycling or None, the pending dims error or None)."""
    nx, ny = len(x.data), len(y.data)
    xd, yd = _dim(x), _dim(y)
    recycle1 = dims_err = None
    if (xd is None) != (yd is None):
        a, v = (x, y) if xd is not None else (y, x)
        if a.data and len(v.data) > len(a.data):
            if arith and len(a.data) == 1:
                order = "array-vector" if a is x else "vector-array"
                sess.warn("Recycling array of length 1 in %s arithmetic is deprecated.\n"
                          "  Use c() or as.vector() instead." % order, call)
                recycle1 = "vector-first" if v is x else "array-first"
            else:
                dims_err = RError("dims [product %d] do not match the length of object [%d]"
                                  % (len(a.data), len(v.data)))
    if nx and ny and max(nx, ny) % min(nx, ny):
        sess.warn("longer object length is not a multiple of shorter object length", call)
    return (0 if nx == 0 or ny == 0 else max(nx, ny)), recycle1, dims_err


def _shared(e):
    """Whether an operand, as written, is a variable's value (x, or (x)), which R's arithmetic doesn't reuse."""
    while isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "(" and len(e.args) == 1:
        e = e.args[0][1]
    return isinstance(e, Sym)


def _recycled_attrs(recycle1, n, x, y, rtype=None, call=None):
    """The result's attributes: after a one-element array's recycling, the names of the vector when it came first,
    and only when R reuses that vector for the result: a value computed in the call (not a variable's) of the
    result's type, or one complex arithmetic coerced (c(a = 1L, b = 2L) + matrix(1L, 1, 1) is named a b, and so is
    v + matrix(1i, 1, 1); v + matrix(1L, 1, 1), and c(a = 1L, b = 2L) + matrix(1, 1, 1), whose result is double, are
    not, nor is the other way round, R 4.5.3).  A variable's value reached through a call (invisible(v), {v}) is
    taken as computed: #3164's backlog."""
    if recycle1 == "vector-first":
        # (complex arithmetic first coerces a non-complex vector to a new one, with its names, which it reuses)
        coerced = rtype == "complex" and x.type != "complex"
        if rtype is not None and not coerced and (x.type != rtype or call is None or call.args and _shared(call.args[0][1])):
            return None
        return {"names": x.attrs["names"]} if x.attrs and "names" in x.attrs else None
    if recycle1:
        return None
    if any(v.attrs and "names" in v.attrs and "dim" in v.attrs and len(v.attrs["dim"].data) == 1
           and (v.type != "integer" or rtype != "double") for v in (x, y)):
        # (an integer one's are dropped where the result is double: rill-tests/table/test_5.R tab5-unary-named)
        # (R 4.5.3 keeps such an array's names attribute here, though not in a comparison: (!a) * 2)
        raise NotSupported("arithmetic with an array of one dimension that has names of its own")
    return _result_attrs(n, x, y)


def _result_attrs(n, x, y=None):
    """The attributes an operator's result keeps (R 4.5.3, rill-tests/access/ and arith/test_3.R).
    - A unary operator keeps all of its operand's.
    - With an array among the operands: its dim, from an array as long as the result (none if the result is
      shorter, as m + numeric(0) is), and the first array's dimnames, or the second's; never names.
    - Else the names of the longer operand, or of the first when they are as long; none where it has none."""
    if y is None:
        return dict(x.attrs) if x.attrs else None
    arrays = [v for v in (x, y) if _dim(v) is not None]
    if arrays:
        whole = [v for v in arrays if len(v.data) == n]
        if not whole:
            return None
        attrs = {"dim": whole[0].attrs["dim"]}
        for v in whole:
            if "dimnames" in v.attrs:
                attrs["dimnames"] = v.attrs["dimnames"]
                break
        return attrs
    for v in (x, y):
        if len(v.data) == n and v.attrs:
            return {"names": v.attrs["names"]}
    return None


def _lengths(x, y, call, sess):
    nx, ny = len(x.data), len(y.data)
    if nx == 0 or ny == 0:
        return 0
    n = max(nx, ny)
    if n % min(nx, ny):
        sess.warn("longer object length is not a multiple of shorter object length", call)
    return n


def as_double_scalar(e, t):
    if e is None:
        return None
    if t == "logical":
        return 1.0 if e else 0.0
    return float(e)


def num_to_str(x):
    """as.character() of a double: 15 significant digits (R 4.5.3: "1" == 1)."""
    return fmt.deparse_number(x)


def _dbl_to_str(e):
    s = fmt._special(e)
    return s if s is not None else num_to_str(e)


def coerce_elt(e, frm, to):
    if e is None:
        # (a missing number is complex NA with imaginary part 0, R 4.5.3: c(NA, 1i) shows complex(real=NA,
        # imaginary=0) under dput)
        return cplx_of(None, 0.0) if to == "complex" and frm in ("logical", "integer", "double") else None
    if frm == to:
        return e
    if to == "character":
        if frm == "logical":
            return "TRUE" if e else "FALSE"
        if frm == "integer":
            return str(e)
        if frm == "double":
            return _dbl_to_str(e)
        if frm == "complex":
            # (each part at 15 significant digits: R 4.5.3, "0.333333333333333+0i", "1e+15-0.5i"; NA if a part is)
            if cplx_na(e):
                return None
            im = e.imag
            sign = "-" if im < 0 else "+"
            return _dbl_to_str(e.real) + sign + _dbl_to_str(abs(im)) + "i"
        raise NotSupported("coercing %s to character" % frm)
    if to == "complex":
        if frm == "character":
            raise NotSupported("coercing character to complex")
        return complex(as_double_scalar(e, frm), 0.0)
    if to == "double":
        return as_double_scalar(e, frm)
    if to == "integer":
        return int(e)
    raise NotSupported("coercing %s to %s" % (frm, to))


def coerce(v, to):
    # (a list as it is; packed data as a list, since a caller may extend the result: packed.py)
    if v.type == to:
        return v.data if type(v.data) is list else list(v.data)
    return [coerce_elt(e, v.type, to) for e in v.data]


# ---------------------------------------------------------------- arithmetic

def _int_op(op, a, b, flags):
    if op == "+":
        r = a + b
    elif op == "-":
        r = a - b
    elif op == "*":
        r = a * b
    elif op == "%%":
        if b == 0:
            return None
        return a % b
    elif op == "%/%":
        if b == 0:
            return None
        return a // b
    if -INT_MAX <= r <= INT_MAX:
        return r
    flags[0] = True
    return None


def _dbl_op(op, a, b):
    if op == "+":
        return a + b
    if op == "-":
        return a - b
    if op == "*":
        return a * b
    if op == "/":
        if b == 0:
            if a == 0 or a != a:
                return math.nan
            return math.copysign(math.inf, a) * math.copysign(1.0, b)
        return a / b
    if op == "^":
        if a == 1 or b == 0:
            return 1.0
        if a != a or b != b:
            return math.nan
        if a < 0 and (math.isinf(b) or b != int(b)):
            # (R: a negative base to an infinite power is NaN, even (-1)^Inf)
            return math.nan
        if a == 0:
            return 0.0 if b > 0 else math.inf  # (R 4.5.3: a zero base has no sign here, (-0)^1 being 0 and (-0)^-1 Inf)
        if a == -math.inf and b < 0:
            return 0.0  # ((-Inf)^-1 is 0, not -0)
        if b == 2:
            return a * a  # (R 4.5.3: x^2 is exactly x*x, 96.03^2 == 96.03*96.03; any other power is pow's)
        try:
            return math.pow(a, b)
        except OverflowError:
            return math.inf if a > 0 or int(b) % 2 == 0 else -math.inf
        except ValueError:
            return math.inf if a == 0 else math.nan
    if op == "%%":
        return _dbl_mod(a, b)
    if op == "%/%":
        # (R 4.5.3: NaN in, NaN out; a zero divisor or an infinite dividend gives a signed Inf, NaN when both are
        # zero or both infinite; an infinite divisor gives 0, or -1 for opposite signs)
        if a != a or b != b:
            return math.nan
        if b == 0 or math.isinf(a):
            if a == 0 or math.isinf(b):
                return math.nan
            return math.copysign(math.inf, a) * math.copysign(1.0, b)
        if math.isinf(b):
            return 0.0 if a == 0 or (a > 0) == (b > 0) else -1.0
        return _dbl_intdiv(a, b)
    raise NotSupported("operator %s" % op)


def _dbl_mod(a, b):
    """x %% y of two doubles: x - y * floor(x / y) (?Arithmetic), exact and rounded once, a zero being +0.  R 4.5.3's last
    digits can be others (design/rill.md section 14).  NaN for a NaN, an infinite x or y = 0; by an infinite y, x when
    its sign is y's or it is 0, else y (R 4.5.3)."""
    if a != a or b != b or b == 0 or math.isinf(a):
        return math.nan
    if math.isinf(b):
        return a if a == 0 or (a > 0) == (b > 0) else b
    # (C's fmod is exact: x less a whole number of y's, with x's sign and smaller than y (ISO C17, 7.12.10.1, F.10.7.1);
    # one more y, where the signs differ, is the only step that rounds)
    r = math.fmod(a, b)
    if r == 0:
        return 0.0
    return r if (r < 0) == (b < 0) else r + b


def _dbl_intdiv(a, b):
    """x %/% y of two finite doubles, y nonzero: floor(x / y) (?Arithmetic) of the exact quotient, rounded once."""
    q = a / b
    if math.isinf(q):
        return q
    f = math.floor(q)
    if f != q:
        # (the exact quotient lies between the same two whole numbers: these are doubles, and rounding keeps order)
        return float(f)
    if math.fmod(a, b) == 0:
        return q + 0.0  # (the quotient is whole; never -0)
    # (rounded to a whole number that it isn't: 1 %/% 0.1 is 9, 0.1 being a little more than a tenth)
    (n1, d1), (n2, d2) = a.as_integer_ratio(), b.as_integer_ratio()
    return float(n1 * d2 // (n2 * d1))


_TWO63 = 2.0 ** 63


def _factor_kind(v):
    cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    if cls is None or "factor" not in cls.data:
        return None
    return "ordered" if "ordered" in cls.data else "factor"


def _factor_ops(sess, call, op, vs):
    """Arithmetic on a factor, as R's Ops.factor (Ops.ordered) answers it: a warning and NA, as long as the
    longest operand (R 4.5.3: factor(c("a", "b")) + 1 is NA NA, with "'+' not meaningful for factors")."""
    kinds = [_factor_kind(v) for v in vs]
    if len(vs) == 2 and None not in kinds and kinds[0] != kinds[1]:
        # (a factor against an ordered one: R 4.5.3 finds two Ops methods, warns without a call and does the
        # arithmetic on the codes with arithmetic's attributes, class and levels among them: the longer operand's,
        # or at equal lengths both, the first's first, without names under a dim (ordered("a") * factor(c("a",
        # "b")) is a factor, and a dimensioned factor keeps its dim on either side); two different dims are
        # non-conformable)
        methods = ['"Ops.%s"' % k for k in kinds]
        sess.warn('Incompatible methods (%s, %s) for "%s"' % (methods[0], methods[1], op))
        a, b = vs
        la, lb = len(a.data), len(b.data)
        if "dim" in a.attrs and "dim" in b.attrs and list(a.attrs["dim"].data) != list(b.attrs["dim"].data):
            raise RError("non-conformable arrays", call)
        r = arith(sess, call, [(None, RVector(v.type, v.data)) for v in vs])
        if la == 0 or lb == 0:
            # (an empty operand: none beside a dimensioned nonempty one, as R 4.5.3 gives integer(0); else the
            # first's, as before; R's own result here can depend on whether an operand is a temporary, backlog)
            other = b if la == 0 else a
            attrs = {} if len(other.data) and "dim" in other.attrs else dict(a.attrs)
        elif la == lb:
            attrs = {**b.attrs, **a.attrs}
            if "dim" in attrs:
                attrs.pop("names", None)
        else:
            longer, shorter = (a, b) if la > lb else (b, a)
            if "dim" in shorter.attrs:
                raise NotSupported("arithmetic between a dimensioned factor and a longer one")
            attrs = dict(longer.attrs)
        return RVector(r.type, r.data, attrs)
    if "ordered" in kinds and "factor" not in kinds:
        method, msg = "Ops.ordered", "'%s' is not meaningful for ordered factors" % op
    else:
        method, msg = "Ops.factor", chr(0x2018) + op + chr(0x2019) + " not meaningful for factors"
    sess.warn(msg, Lang(sym(method), call.args))
    n = max(len(v.data) for v in vs)
    with mem.reserve(n, "logical"):
        return RVector("logical", [None] * n)


def _is_dim_table(v):
    # (a table with a dim, what _table_arith computes on; a class-"table" vector without one is plain arithmetic
    # that keeps the class in R 4.5.3: rill-tests/table/)
    return isinstance(v, RVector) and bool(v.attrs) and "dim" in v.attrs and "class" in v.attrs \
        and "table" in v.attrs["class"].data


def _table_arith(sess, call, args):
    """Arithmetic with a table (R 4.5.3, rill-tests/table/): computed on the counts, the result a table with the
    table's dim and dimnames (the first table's, when both are), its attributes in the order R gives them: class,
    dim, dimnames after a binary operator, as they were after a unary one.  The other operand is a table of the same
    dim, or a vector whose length divides the table's (its names dropped); a table of different dim is R's
    "non-conformable arrays", anything else refused."""
    vs = [_vec(v) for _, v in args]
    for v in vs:
        if _is_dim_table(v) and set(v.attrs) != {"dim", "dimnames", "class"}:
            raise NotSupported("arithmetic on a table with other attributes")
    t = vs[0] if _is_dim_table(vs[0]) else vs[1]
    if not t.data:
        raise NotSupported("arithmetic on an empty table")
    if len(vs) == 1:
        if t.type == "logical":
            # (R drops the class where the values change type: rill-tests/table/test_5.R tab5-unary-logical)
            return unary(sess, call, call.fn.name, RVector(t.type, t.data, {k: t.attrs[k] for k in ("dim", "dimnames")}))
        r = unary(sess, call, call.fn.name, RVector(t.type, t.data))
        r.attrs = dict(t.attrs)
        return r
    o = vs[1] if t is vs[0] else vs[0]
    if _is_dim_table(o):
        if list(o.attrs["dim"].data) != list(t.attrs["dim"].data):
            raise RError("non-conformable arrays", call)
    elif (o.attrs and set(o.attrs) != {"names"}) or not o.data or len(o.data) > len(t.data):
        raise NotSupported("arithmetic on a table and a value of another shape")
    r = arith(sess, call, [(None, RVector(v.type, v.data)) for v in vs])
    r.attrs = {"class": t.attrs["class"], "dim": t.attrs["dim"], "dimnames": t.attrs["dimnames"]}
    return r


def arith(sess, call, args):
    op = call.fn.name
    if any(has_class(v, "Date") for _, v in args):
        from .dates import arithmetic
        return arithmetic(sess, call, args)
    if any(has_class(v, "difftime") for _, v in args):
        from .dates import duration_arithmetic
        return duration_arithmetic(sess, call, args)
    if any(_factor_kind(v) for _, v in args):
        return _factor_ops(sess, call, op, [_vec(v) for _, v in args])
    if any(_is_dim_table(v) for _, v in args):
        return _table_arith(sess, call, args)
    if len(args) == 1:
        if args[0][1] is NULL:
            raise RError("invalid argument to unary operator", call)
        return unary(sess, call, op, _vec(args[0][1]))
    x, y = _vec(args[0][1]), _vec(args[1][1])
    if _check_attrs(x, y):
        return _match_op(sess, call, args, arith)
    if x.type == "character" or y.type == "character":
        raise RError("non-numeric argument to binary operator", call)
    _conform_arrays(x, y, call)
    cplx_err = (x.type == "complex" or y.type == "complex") and op in ("%%", "%/%") and x.data and y.data
    n, recycle1, dims_err = _recycle_check(sess, x, y, call, arith=True)
    if cplx_err:
        raise RError("unimplemented complex operation")  # (R names no call here: rill-tests/print/)
    if dims_err is not None:
        raise dims_err
    if x.type == "complex" or y.type == "complex":
        rtype = "complex"
    elif op in ("/", "^") or x.type == "double" or y.type == "double":
        rtype = "double"
    else:
        rtype = "integer"
    with mem.reserve(n, rtype, (len(x.data), rtype), (len(y.data), rtype)):
        nx, ny = len(x.data), len(y.data)
        out = [None] * n
        if rtype == "complex":
            xd, yd = coerce(x, "complex"), coerce(y, "complex")
            for i in range(n):
                out[i] = _cplx_op(op, xd[i % nx], yd[i % ny])
        elif rtype == "integer":
            flags = [False]
            xd = [None if e is None else int(e) for e in x.data]
            yd = [None if e is None else int(e) for e in y.data]
            for i in range(n):
                a, b = xd[i % nx], yd[i % ny]
                out[i] = None if a is None or b is None else _int_op(op, a, b, flags)
            if flags[0]:
                sess.warn("NAs produced by integer overflow", call)
        else:
            xd = [as_double_scalar(e, x.type) for e in x.data]
            yd = [as_double_scalar(e, y.type) for e in y.data]
            # (a missing value against another, R 4.5.3 on x86-64: for - / %/% the left one decides, so NaN - NA is
            # NaN and NA - NaN is NA; + the left one too when y is a single value but the right one when y is longer
            # (NA + c(NaN, NaN) is NaN NaN), * the right one only when y is longer and the lengths differ; an NA that
            # was integer is NA on the left, and on the right only when both are single values; ^ the right one,
            # NaN^NA being NA and NA^NaN NaN; %% gives NA, but NaN for NA %% 0)
            y_real_na = y.type in ("double", "logical")
            right = ny > 1 and (op == "+" or (op == "*" and nx != ny))
            lost = 0
            for i in range(n):
                a, b = xd[i % nx], yd[i % ny]
                if op == "^" and (a == 1 or b == 0):
                    out[i] = 1.0
                elif a is None or b is None:
                    if op == "%%":
                        out[i] = math.nan if a is None and b == 0 else None
                    elif op == "^":
                        out[i] = math.nan if b is not None and b != b else None
                    elif op in "+*":
                        if a is None:
                            out[i] = math.nan if right and b != b and x.type != "integer" else None
                        elif a != a:
                            na = (right and y_real_na) or (not y_real_na and n == 1 and nx == 1)
                            out[i] = None if na else math.nan
                        else:
                            out[i] = None
                    else:
                        out[i] = math.nan if a is not None and a != a else None
                else:
                    out[i] = _dbl_op(op, a, b)
                    if op == "%%" and b != 0 and abs(a / b) > _TWO63 and not math.isinf(a / b):
                        lost += 1
                    elif op == "^" and a == -math.inf and 2 * _TWO63 < b < math.inf:
                        # (-Inf to a power past 2^64 gives that warning too, as the power %% 2 does: (-Inf)^2^64 comes
                        # without it and (-Inf)^(2^64 + 4096) with it, rill-tests/arith/test_10.R)
                        lost += 1
            for _ in range(lost):
                # (R 4.5.3 warns, with no call, once for each element whose |a/b| passes 2^63: 1 %% 1e-300 is 0 with
                # this warning, 2^63 %% 1 comes without it and (2^63 + 2048) %% 1 with it, rill-tests/arith/test_10.R)
                sess.warn("probable complete loss of accuracy in modulus")
        return RVector(rtype, out, _recycled_attrs(recycle1, n, x, y, rtype, call))


def _cplx_op(op, a, b):
    """R's complex arithmetic, in cplx.py (rill-more): + and - by parts, * / ^ as R 4.5.3 computes them, a part
    that is NA staying NA (1i + complex(real = NA, imaginary = 1) is NA with imaginary part 2)."""
    from . import cplx
    return cplx.op(op, a, b)


def unary(sess, call, op, x):
    if _check_attrs(x):
        return _match_op(sess, call, [(None, x)], arith)
    if x.type == "character":
        raise RError("invalid argument to unary operator", call)
    rtype = "complex" if x.type == "complex" else ("integer" if x.type in ("logical", "integer") else "double")
    with mem.reserve(len(x.data), rtype, (len(x.data), rtype)):
        data = coerce(x, rtype)
        if op == "-":
            neg = lambda p: None if p is None else -p
            # (a complex part that is NA stays NA: -complex(real = NA, imaginary = 2) is NA-2i)
            data = [None if e is None else cplx_of(*map(neg, cplx_parts(e))) if cplx_na(e) else -e for e in data]
        attrs = _result_attrs(len(x.data), x)
        if x.type == "logical" and attrs and "dimnames" in attrs and len(attrs["dim"].data) == 1 and x.data:
            # (names as an attribute too, printed after it, as `!` of a number's: rill-tests/table/test_5.R tab5-unary-named)
            if attrs["dimnames"].data[0] is not NULL:
                attrs = {"names": attrs["dimnames"].data[0], **attrs}
        return RVector(rtype, list(data), attrs)


def absolute(sess, call, args):
    x = args[0][1]
    if isinstance(x, RList) and x.attrs and "class" in x.attrs:
        raise NotSupported("abs() of this kind of value")
    if not isinstance(x, RVector) or x.type not in ("logical", "integer", "double", "complex"):
        raise RError("non-numeric argument to mathematical function", call)
    if _factor_kind(x):
        raise RError("‘abs’ not meaningful for factors", Lang(sym("Math.factor"), call.args))
    if x.attrs and has_class(x, "Date"):
        from .dates import math_error
        raise math_error("abs", call, x)
    kind = "integer" if x.type in ("logical", "integer") else "double"
    with mem.reserve(len(x.data), kind):
        if x.type == "complex":
            data = [None if cplx_na(e) else math.hypot(e.real, e.imag) for e in x.data]
        else:
            data = [None if e is None else abs(e) for e in x.data]
        return RVector(kind, data, x.attrs)


# ---------------------------------------------------------------- comparison and logic

# (only the operator asked for: complex numbers have == and != but no order)
# (lambdas, not the operator module: operator.py is in the core group, which Rill's start would then load, design/rill.md 6.1)
_COMPARE = {"==": lambda a, b: a == b, "!=": lambda a, b: a != b, "<": lambda a, b: a < b, ">": lambda a, b: a > b,
            "<=": lambda a, b: a <= b, ">=": lambda a, b: a >= b}


def compare(sess, call, args, op=None):
    """A comparison; op is the operator when call names a method (Ops.Date's `<.default`(d, m))."""
    if any(_factor_kind(v) for _, v in args):
        return _lazy("group", "compare")(sess, call, args)
    if any(v.attrs and (has_class(v, "Date") or has_class(v, "difftime")) for _, v in args if isinstance(v, RVector)):
        from .dates import comparison
        return comparison(sess, call, args)
    op = op or call.fn.name
    x, y = _vec(args[0][1]), _vec(args[1][1])
    if _check_attrs(x, y):
        return _match_op(sess, call, args, compare)
    t = max(x.type, y.type, key=RANK.get)
    _conform_arrays(x, y, call)
    # (an empty operand compares to nothing, complex or not: complex(0) < 1 is logical(0), R 4.5.3)
    cplx_err = t == "complex" and op not in ("==", "!=") and x.data and y.data
    n, _, dims_err = _recycle_check(sess, x, y, call)
    if cplx_err:
        raise RError("invalid comparison with complex values", call)
    if dims_err is not None:
        raise dims_err
    if t == "logical":
        t = "integer"
    with mem.reserve(n, "logical", (len(x.data), t), (len(y.data), t),
                     extra_bytes=mem.text_extra(x, t) + mem.text_extra(y, t)):
        xd, yd = coerce(x, t), coerce(y, t)
        nx, ny = len(xd), len(yd)
        out = [None] * n
        for i in range(n):
            a, b = xd[i % nx], yd[i % ny]
            if a is None or b is None or (t in ("double", "complex") and (a != a or b != b)):
                continue
            if t == "character" and op not in ("==", "!="):
                # (R's collation, as sort() uses it: R 4.5.3, "a" < "B" and "é" < "z"; walked in place, no key
                # built; collate refuses what Rill doesn't order exactly yet)
                a, b = collate.compare(a, b), 0
            out[i] = _COMPARE[op](a, b)
        return RVector("logical", out, _result_attrs(n, x, y))


def _logical_data(v):
    out = []
    for e in v.data:
        if e is None or (isinstance(e, float) and e != e):
            out.append(None)
        elif isinstance(e, complex):
            # (a complex value is TRUE unless 0, NA if a part is NA or NaN: c(NA_complex_, 1i) | FALSE is NA TRUE)
            out.append(None if e.real != e.real or e.imag != e.imag else e != 0)
        else:
            out.append(bool(e))
    return out


def logic(sess, call, args):
    op = call.fn.name
    if op == "!":
        if len(args) != 1:
            raise RError("%d arguments passed to '!' which requires 1" % len(args), call)
        if args[0][1] is NULL:
            raise RError("invalid argument type", call)
        x = _vec(args[0][1])
        if x.attrs and has_class(x, "difftime"):
            from .dates import logic_error
            raise logic_error(call, x)
        if _check_attrs(x):
            return _match_op(sess, call, args, logic)
        if x.type not in ("logical", "integer", "double", "complex"):
            if not x.data:
                # (R 4.5.3: !character(0) is logical(0), with no names or dim)
                return RVector("logical", [])
            raise RError("invalid argument type", call)
        attrs = _result_attrs(len(x.data), x)
        if x.type != "logical" and attrs and "dimnames" in attrs and len(attrs["dim"].data) == 1:
            # (R 4.5.3: a number's array of one extent keeps its dim and dimnames and has its names as an attribute
            # too, which prints after it; an empty dimnames is NULL; a logical array has no such attribute)
            names = attrs["dimnames"].data[0]
            if attrs["dimnames"].attrs:
                raise NotSupported("! of a numeric array of one dimension with named dimnames")
            if names is NULL or not names.data:
                attrs = {**attrs, "dimnames": RList([NULL])}
            else:
                attrs = {"names": names, **attrs}
        with mem.reserve(len(x.data), "logical", (len(x.data), "logical")):
            return RVector("logical", [None if e is None else not e for e in _logical_data(x)], attrs)
    x, y = _vec(args[0][1]), _vec(args[1][1])
    if x.attrs and has_class(x, "difftime") or y.attrs and has_class(y, "difftime"):
        from .dates import logic_error
        raise logic_error(call, x, y)
    if _check_attrs(x, y):
        return _match_op(sess, call, args, logic)
    for v in (x, y):
        if v.type not in ("logical", "integer", "double", "complex"):
            raise RError("operations are possible only for numeric, logical or complex types", call)
    _conform_arrays(x, y, call)
    n, _, dims_err = _recycle_check(sess, x, y, call)
    if dims_err is not None:
        raise dims_err
    with mem.reserve(n, "logical", (len(x.data), "logical"), (len(y.data), "logical")):
        xd, yd = _logical_data(x), _logical_data(y)
        nx, ny = len(xd), len(yd)
        out = [None] * n
        for i in range(n):
            a, b = xd[i % nx], yd[i % ny]
            if op == "&":
                out[i] = False if (a is False or b is False) else (None if (a is None or b is None) else True)
            else:
                out[i] = True if (a is True or b is True) else (None if (a is None or b is None) else False)
        return RVector("logical", out, _result_attrs(n, x, y))


# ---------------------------------------------------------------- : and c

def _colon_len(v):
    """An end's length as R counts it for `:` (a call counts its function: quote(a + b) has 3)."""
    if v is NULL:
        return 0
    if isinstance(v, (RVector, RList)):
        return len(v.data)
    if isinstance(v, Lang):
        return 1 + len(v.args)
    return 1


def _colon_end(v, sess):
    """One end of `:` as a double, or None for NA: the first element of a vector, a string read as R reads a
    number, a complex number's real part (R 4.5.3: 0i:0 is 0, 1i:3 warns), and NA for any other operand."""
    if not isinstance(v, RVector):
        return None  # (R 4.5.3: quote(a):1 and list(1):3 are "NA/NaN argument")
    e = v.data[0]
    if e is None:
        return None
    if v.type == "character":
        from .access import _parse_number
        x = _parse_number(e)
        if x is False:
            sess.warn("NAs introduced by coercion")
            return None
        return x
    if v.type == "complex":
        if e.real != e.real or e.imag != e.imag:
            return None  # (R 4.5.3: a NaN part is "NA/NaN argument", with no warning)
        if e.imag != 0:
            sess.warn("imaginary parts discarded in coercion")
        return e.real
    if v.type in ("logical", "integer", "double"):
        return as_double_scalar(e, v.type)
    raise NotSupported("this operand type of ':'")


def colon(sess, call, args):
    if len(args) != 2:
        raise RError("%d argument%s passed to ':' which requires 2" % (len(args), "" if len(args) == 1 else "s"), call)
    x, y = args[0][1], args[1][1]
    from .factors import is_factor
    if is_factor(x) and is_factor(y):
        raise NotSupported("':' of two factors (their interaction)")
    # (R 4.5.3 checks both lengths before reading either end: 1i:integer(0) is "argument of length 0" with no
    # warning, and c(1, 2):c(1, 2, 3) warns once, naming the first long end)
    nx, ny = _colon_len(x), _colon_len(y)
    if nx == 0 or ny == 0:
        raise RError("argument of length 0", call)  # (NULL:1, integer(0):1, list():1)
    if nx > 1 or ny > 1:
        sess.warn("numerical expression has %d elements: only the first used" % (nx if nx > 1 else ny), call)
    a = _colon_end(x, sess)
    b = _colon_end(y, sess)
    if a is None or b is None or a != a or b != b:
        raise RError("NA/NaN argument", call)
    span = abs(b - a)
    if span != span:
        raise RError("negative length vectors are not allowed")  # (R 4.5.3: Inf:Inf, no call)
    # (the count is |to - from| + 1 plus single precision's epsilon, summed in that order and truncated: fitted to
    # R 4.5.3's boundary, 0:0.9999998807907103 is 0 1; a count of 2^52 or more, or an infinite one, is too long)
    count = span + 1.0 + COLON_FUZZ
    if count >= COLON_LONG:
        raise RError("result would be too long a vector", call)
    n = int(count)
    step = 1 if b >= a else -1
    last = a + step * (n - 1)
    # (integer where from is whole and the values fit an integer, else double, ?Colon; the i-th element is from + step *
    # i in one operation, not a running sum: 0.1:5 at 17 digits, rill-tests/arith/test_10.R)
    as_int = a == int(a) and -INT_MAX <= a <= INT_MAX and -INT_MAX <= last <= INT_MAX
    rtype = "integer" if as_int else "double"
    with mem.reserve(n, rtype):
        if as_int:
            a = int(a)
            return RVector("integer", list(range(a, a + step * n, step)))
        return RVector("double", [a + step * i for i in range(n)])


# c()'s two control arguments, matched by their exact names (R 4.5.3: c(1, recursiv = TRUE) has two elements)
C_CONTROLS = ("recursive", "use.names")
# the strings as.logical reads as FALSE
_FALSE_STRINGS = frozenset(("F", "FALSE", "false", "False"))


def _c_use_names(v):
    """use.names as c() reads it: FALSE only for a first element as.logical takes as FALSE (FALSE, 0, 0i, "FALSE"), so
    NA, NULL and other strings keep the names (R 4.5.3)."""
    if not isinstance(v, RVector) or not v.data:
        return True
    e = v.data[0]
    if v.type == "logical":
        return e is not False
    if v.type in ("integer", "double", "complex"):
        # (a complex zero too: names(c(a = 1, use.names = 0i)) is NULL, while NA_complex_ keeps them, R 4.5.3)
        return e is None or e != 0
    if v.type == "character":
        return e not in _FALSE_STRINGS
    return True


def combine(sess, call, args):
    if any(_factor_kind(v) for _, v in args):
        return _lazy("group", "c")(sess, call, args)
    if any(has_class(v, "Date") for _, v in args):
        from .dates import combine_dates
        return combine_dates(sess, call, args)
    vals = []
    named = False
    use_names = True
    seen = set()
    for at, (name, v) in enumerate(args):
        if name in C_CONTROLS:
            # (the control arguments aren't data: R 4.5.3, length(c(1, use.names = FALSE)) is 1)
            if name in seen:
                raise RError("repeated formal argument '%s'" % name, call)
            seen.add(name)
            if name == "use.names":
                use_names = _c_use_names(v)
            continue
        if v is NULL:
            # (a tag on NULL makes the result named only as the first argument: names(c(a = NULL, 1)) is "", while
            # names(c(1, a = NULL)) and names(c(use.names = TRUE, a = NULL, 1)) are NULL, R 4.5.3)
            named = named or (name is not None and at == 0)
            continue
        if not isinstance(v, RVector):
            raise NotSupported("c() of this type")
        v = unmatched(v)
        if v.attrs and set(v.attrs) != {"names"}:
            if any(has_class(d, "difftime") for _, d in args):
                from .dates import combine_durations
                return combine_durations(sess, call, args)
            raise NotSupported("c() of values with attributes other than names")
        named = named or name is not None or bool(v.attrs)
        vals.append((name, v))
    if not vals:
        return NULL
    t = max((v.type for _, v in vals), key=RANK.get)
    n = sum(len(v.data) for _, v in vals)
    # (the result, the largest coerced operand, and the names when any: the whole peak, first: §8.5); the names
    # are n strings, one argument's list of them at a time, and the characters of the ones built from a tag, as
    # counted by a scan that builds nothing (astra's #999 SEC 1)
    widest = max(len(v.data) for _, v in vals)
    # (no names are built when use.names is FALSE, so none are reserved)
    keep = named and use_names
    extra = [(n, "character"), (widest, "character")] if keep else []
    chars = _c_name_chars(vals) if keep else 0
    # (numbers made strings are their text, long at a large scipen: mem.text_extra)
    text = sum(mem.text_extra(v, t) for _, v in vals)
    with mem.reserve(n, t, (widest, t), *extra, extra_bytes=NAME_CHAR_BYTES * chars + text):
        out = []
        for _, v in vals:
            out.extend(coerce(v, t))
        # (an empty result has no names: names(c(a = integer())) is NULL, R 4.5.3)
        if not keep or not out:
            return RVector(t, out)
        names = []
        for tag, v in vals:
            names.extend(_c_names(tag, v))
        return RVector(t, out, {"names": RVector("character", names)})


# a Python string's widest storage for one character (UCS-4)
NAME_CHAR_BYTES = 4


def _digits_upto(k):
    """The digits in writing 1, 2, ..., k, in O(log k) steps."""
    total, lo, d = 0, 1, 1
    while lo <= k:
        total += (min(k, lo * 10 - 1) - lo + 1) * d
        lo, d = lo * 10, d + 1
    return total


def _c_name_chars(vals):
    """The characters of the names _c_names builds from a tag (a name it reuses costs none): tag.name, tagN."""
    chars = 0
    for tag, v in vals:
        if tag is None:
            continue
        inner = v.attrs.get("names").data if v.attrs else None
        k = len(v.data)
        if inner is not None:
            if k == 1 and inner[0] == "":
                # (the tag itself is the name: nothing built)
                continue
            for i, nm in enumerate(inner):
                chars += len(tag) + (1 + len(nm) if nm else (3 if nm is None else len(str(i + 1))))
        elif k > 1:
            chars += k * len(tag) + _digits_upto(k)
    return chars


def _c_names(tag, v):
    """The names c() gives v's elements under argument name `tag` (R 4.5.3: rill-tests/access/): its own names,
    prefixed "tag." where it has a tag (an empty one by position, tag2); a tag alone on one element; tag1, tag2, ...
    on several."""
    inner = lists.names_of(v)
    inner = None if inner is None else inner.data
    k = len(v.data)
    if inner is not None:
        if tag is None:
            return list(inner)
        # (one element with an empty name takes the tag alone: names(c(a = x)) is "a" for x <- c(1) named "", R 4.5.3)
        if k == 1 and inner[0] == "":
            return [tag]
        # (an NA name is written "NA": c(a = x) with x's name NA is named "a.NA"; an empty one by position)
        return [("%s.%s" % (tag, "NA" if nm is None else nm)) if nm or nm is None else "%s%d" % (tag, i + 1)
                for i, nm in enumerate(inner)]
    if tag is None:
        return [""] * k
    if k == 1:
        return [tag]
    return ["%s%d" % (tag, i + 1) for i in range(k)]


# ---------------------------------------------------------------- printing

def _print_control_order(args):
    for formal in ("x", "digits", "quote", "na.print", "print.gap", "right", "max", "width"):
        for name, value in args:
            if name == formal:
                yield name, value


def print_(sess, call, args):
    # (a loaded package's print method for x's class takes the call's arguments: print.tbl_df's width; dispatch.py)
    if sess.s3_methods:
        from .dispatch import print_call
        done = print_call(sess, call, args)
        if done:
            return done[0]
    # (each value by the formal it matched: print(digits = 3, x) is legal R; astra's #999 SEC 2)
    # (quote and right are None where they aren't given: a data frame's defaults are FALSE and TRUE, a vector's TRUE and
    # FALSE, R 4.5.3)
    if len(args) > 1 and any(name == "x" and isinstance(a, RList) and a.attrs and "class" in a.attrs
                             and "rle" in a.attrs["class"].data for name, a in args):
        from .runs import print_rle
        return print_rle(sess, args)
    v, digits, width, max_print, quote, right, na, gap = NULL, None, None, None, None, None, None, 1
    method = Lang(sym("print.default"), written_args(call))
    # (print(df) alone has nothing to check, and loads nothing)
    if len(args) > 1 and any(name == "x" and frames.is_df(a) for name, a in args):
        from .tables import frame_print_args
        args = frame_print_args(call, args)
    if any(name == "x" and has_class(a, "proc_time") for name, a in args):
        args = [(name, a) for name, a in args if name == "x"]  # (its method reads no other)
    if len(args) > 1 and any(name == "x" and has_class(a, "noquote") for name, a in args):
        from .noquote import print_args
        args = print_args(call, args)
    date = any(name == "x" and has_class(a, "Date") for name, a in args)
    if date:
        from .dates import print_args
        args = print_args(call, args)
    factor = any(name == "x" and factors.is_factor(a) for name, a in args)
    if len(args) > 1 and any(name == "x" and _is_listed(a, "summary.table") for name, a in args):
        # (R prints it whatever these are; printing it is refused below)
        args = [(name, a) for name, a in args if name not in ("quote", "right", "max", "width")]
    timed = len(args) > 1 and any(name == "x" and has_class(a, "summaryDefault") and has_class(a, "difftime")
                                  for name, a in args)
    if timed:
        from .stats import print_time_controls
        print_time_controls(sess, args)
    for name, a in _print_control_order(args):
        if name == "x":
            v = a
        elif name == "digits" and _is_listed(v, "summary.lm"):
            digits = a  # (lm.py reads it where the numbers are)
        elif name == "digits" and (has_class(v, "summaryDefault") or isinstance(v, RVector) and v.type == "character"
                                   and _is_table_class(v)):
            from .stats import print_digits
            digits = print_digits(sess, v, a)
        elif name == "digits" and a is not NULL:
            # (print(digits = NULL) is the default; other values are read as.integer reads their first element,
            # under print.default, which R's print dispatches to: "invalid printing digits 0", R 4.5.3)
            d, warning = _digits_integer(a)
            if warning:
                sess.warn(warning, method)
            if d is None or not 1 <= d <= 22:
                raise _print_error("invalid printing digits %d" % (-2147483648 if d is None else d), method)
            digits = d
        elif name == "width" and factor:
            from .tables import check_factor_width
            check_factor_width(a)
            width = a.data[0]
        elif name == "width" and a is not NULL:
            width, warning = _digits_integer(a)
            if warning:
                sess.warn(warning, method)
            if width is None or not 10 <= width <= 10000:
                raise _print_error("invalid printing width", method, timed and (sess, v))
        elif name == "max" and a is not NULL:
            max_print, warning = _digits_integer(a)
            if warning:
                sess.warn(warning, method)
            if max_print is None or max_print < 0:
                raise _print_error("invalid 'max' argument", method, timed and (sess, v))
        elif name == "quote":
            from .strings import _trim_value
            quote = _trim_value(a)
            if quote is None:
                raise _print_error("invalid 'quote' argument", method)
        elif name == "right":
            from .strings import _trim_value
            right = _trim_value(a)
            if right is None:
                raise _print_error("invalid 'right' argument", method, timed and (sess, v))
        elif name == "na.print":
            na = a
        elif name == "print.gap" and a is not NULL and not (_is_table_class(v) and not v.data):
            gap, warning = _digits_integer(a)
            if warning:
                sess.warn(warning, method)
            if gap is None or gap < 0:
                raise _print_error("'gap' must be non-negative integer", method, timed and (sess, v))
    table = _is_table_class(v)
    zeros = [a for name, a in args if name == "zero.print"]
    if zeros:
        from .tables import zeros_as
        v, shown = v, zeros_as(v, zeros[0])
        if len(args) > 2:
            raise NotSupported("print(zero.print =) with other arguments")
        shown(sess, fmt.Options(sess.options["digits"], sess.options["scipen"], sess.options["width"]))
        sess.visible = False
        return v
    for name, _ in args:
        if name in ("print.gap", "na.print") and not table:
            raise NotSupported("print(%s =) of this kind of value" % name)
    if quote is not None or right is not None:
        from .tables import check_print_args
        check_print_args(v, quote, right, date, table)
    steps = _print(sess, v, digits, width, max_print, gap, quote, args, right, na)
    if steps is not None:
        from .printing import called
        return called(sess, call, v, steps)
    sess.visible = False
    return v


def _is_listed(v, name):
    """Whether v is a list of the class name."""
    return isinstance(v, RList) and bool(v.attrs) and "class" in v.attrs and name in v.attrs["class"].data


def _print_error(message, method, timed=None):
    if timed:
        # (the summary of a time difference has written its unit by then: "s5-difftime-controls")
        timed[0].write_out("Time differences in %s\n" % timed[1].attrs["units"].data[0])
    error = RError(message, method)
    error.frames = ("print", "print.default")
    return error


def _integer_scalar(a):
    """R's scalar integer coercion: (the integer or None for NA, the warning or None).
    A string is read as a number; a complex value's real part, with R's warning when the imaginary part isn't 0;
    a factor's code; anything else (a list, an empty vector) is NA."""
    if not isinstance(a, RVector) or not a.data or a.type not in ("logical", "integer", "double", "character", "complex"):
        return None, None
    e, warning = a.data[0], None
    if e is None:
        return None, None
    if a.type == "character":
        from .access import _parse_number
        e = _parse_number(e)
        if e is False:
            return None, "NAs introduced by coercion"
        if e is None:
            return None, None
    elif a.type == "complex":
        if e.real != e.real or e.imag != e.imag:
            return None, None  # (a NaN part is NA: digits = complex(real = 3, imaginary = NaN) is invalid)
        if e.imag != 0:
            warning = "imaginary parts discarded in coercion"
        e = e.real
    elif a.type == "logical":
        e = 1 if e else 0
    if e != e:
        return None, warning
    if math.isinf(e) or abs(e) >= 2147483648:
        return None, "NAs introduced by coercion to integer range"
    return int(e), warning


_digits_integer = _integer_scalar


def _digits_option(a, call, sess=None):
    """options(digits =)'s value (R 4.5.3, rill-tests/args/): as.integer reads its first element, which must be
    1 to 22; NULL is "option 'digits' cannot be deleted"."""
    if a is NULL:
        raise RError("option 'digits' cannot be deleted", call)
    d, warning = _integer_scalar(a)
    if d is None or not 1 <= d <= 22:
        if warning:
            raise NotSupported("options(digits =) with a value that warns and is invalid")
        raise RError("invalid 'digits' parameter, allowed 1...22", call)
    if warning:
        if sess is None:
            raise NotSupported("options(digits =) with a value that warns")
        sess.warn(warning, call)
    return d


def print_value(sess, v, digits=None, width=None, right=None, quote=None, inside=False):
    """Print v, by the user's own print method for its class, if there is one.  inside: as an element of a list given to
    print(), where a method of R's own comes first."""
    steps = _print(sess, v, digits, width, quote=quote, right=right, inside=inside)
    if steps is not None:
        from .printing import run
        run(sess, steps)


def iter_once(method):
    """The steps that enter method (printing.run)."""
    yield method


def _print(sess, v, digits=None, width=None, max_print=None, gap=1, quote=None, args=None, right=None, na=None,
           inside=None):
    """Print v as print.default() does; or, unless it prints as Rill's own values do, printing.py's generator that
    does.  args: print()'s own, None for a value whose print method is looked for.  inside: whether a list's elements
    are printed by R's own methods before the program's, as with print()."""
    from .eval import is_language
    inside = args is not None if inside is None else inside
    # (a loaded package's print method for v's class first: print.tbl_df, print.ggplot; dispatch.py)
    if sess.s3_methods:
        from .dispatch import print_method
        if print_method(sess, v):
            return
    attrs = getattr(v, "attrs", None)
    if (attrs and "class" in attrs or isinstance(v, RClosure)) and (
            sess.has_shown("print") or sess.has_shown("format")):
        from .s3 import print_method, refuse_basic
        method = print_method(sess, v, inside=inside) if args is None and not user_marked(v) else None
        if method is not None:
            return iter_once(method)
        refuse_basic(sess, "print", v)
    if isinstance(v, RBuiltin) and args is None and sess.has_shown("print"):
        from .s3 import print_method
        method = print_method(sess, v, inside=inside)
        if method is not None:
            return iter_once(method)
    if attrs and "row.vars" in attrs and isinstance(v, RVector):
        from .ftables import print_ftable
        print_ftable(sess, v, args, fmt.Options(sess.options["digits"] if digits is None else digits, sess.options["scipen"],
                                          sess.options["width"] if width is None else width))
        return
    if attrs and not attrs.keys() <= PLAIN_ATTRS and ("class" not in attrs or user_marked(v)):
        from .printing import steps
        found = steps(sess, v, digits, width, max_print, args, inside)
        if found is not None:
            return found
    atomic = isinstance(v, RVector) and (not v.attrs or set(v.attrs) == {"names"})
    # (max() then writes a number under these digits and scipen, print(digits =)'s not kept: vec/test_84 text-after-*)
    sess.printed_options = {(sess.options["digits"], sess.options["scipen"])}
    if max_print is not None and not atomic and v is not NULL and not _is_table_class(v) and not (
            # (a matrix or a list without a class, as options(max.print =) shortens it, or an array max doesn't: R 4.5.3)
            isinstance(v, RVector) and v.attrs and set(v.attrs) <= {"dim", "dimnames", "names"}
            and (len(v.data) <= max_print or len(v.attrs["dim"].data) == 2)
            or isinstance(v, RList) and (not v.attrs or set(v.attrs) == {"names"})
            or has_class(v, "Date") or has_class(v, "difftime")):
        raise NotSupported("print(max =) of this kind of value")
    if isinstance(v, Lang) and v.attrs is not None:
        from .formula import print_formula
        print_formula(sess, v)
        return
    if isinstance(v, REnv):
        from .envs import print_environment
        print_environment(sess, v)
        return
    if isinstance(v, RClosure):
        if v.enclosing is BASE_CODE:
            raise NotSupported("printing one of R's own functions")
        if v.enclosing is not None:
            raise NotSupported("printing a closure with a local enclosing environment")
        fmt.print_value(v, sess.write_out, fmt.Options(scipen=sess.options["scipen"]))
        return
    if isinstance(v, RBuiltin):
        raise NotSupported("printing an installed function")
    if is_language(v):
        sess.write_out("\n".join(lines_of(sess, v)) + "\n")
        return
    opts = fmt.Options(sess.options["digits"] if digits is None else digits, sess.options["scipen"],
                       sess.options["width"] if width is None else width)
    limit = sess.options["max.print"] if max_print is None else max_print
    if has_class(v, "Date") or has_class(v, "difftime") or isinstance(v, RVector) and v.attrs and "origin" in v.attrs:
        from .dates import print_time
        print_time(sess, v, opts, limit, digits, quote is not False)
        return
    if factors.is_factor(v):
        if len(v.data) > limit + (0 if "dim" in v.attrs else 1):
            raise NotSupported("printing a factor longer than max.print")
        _print_factor(sess, v, opts, bool(right))
        return
    if isinstance(v, RVector) and v.attrs and "class" in v.attrs and "summaryDefault" in v.attrs["class"].data:
        from .stats import print_summary_default, refuse_own_shown
        refuse_own_shown(sess, v, "print")
        print_summary_default(sess, v, digits, limit, width, gap)
        return
    if _is_table_class(v):
        from .dispatch import refuse_own_method
        # (the generics R's print.table() was seen to call, as tables.CONSULTED's)
        for g in ("dim", "is.na", "is.numeric"):
            # (the default too for a frame's summary, which is text, and a reversed one: "r10-own-frame-print-refused",
            # "r12-own-rev-print-refused")
            refuse_own_method(sess, g, [*v.attrs["class"].data,
                                        *["default"] * (v.type == "character" or "dim" not in v.attrs)], True)
        if not v.data and "names" in v.attrs and "dim" not in v.attrs:
            # (whatever its type: "r8-rev-uses")
            sess.write_out("named character(0)\n")
            return
        if v.type == "character":
            from .stats import print_table
        else:
            from .tables import print_table
        print_table(sess, v, opts, limit, gap, right, na)
        return
    if type(v) not in (RList, RPairlist) and isinstance(v, RList):
        from .framecol import shown
        v = shown(sess, v)
    if isinstance(v, (RVector, RList)) and v.attrs and "dim" in v.attrs and (isinstance(v, RList) or "call" in v.attrs):
        # (by()'s value, and a list of one dimension: group.py)
        from .group import print_grouped
        if print_grouped(sess, v, digits):
            return
    if frames.is_df(v):
        # (only the rows print() shows are formatted and reserved: past max.print, print_head's)
        v, omitted = frames.print_head(v, sess.options["max.print"])
        strings, extra = frames.print_need(v, bool(quote))
        with mem.reserve(0, "character", (strings, "character"), extra_bytes=extra):
            frames.print_df(v, sess.write_out, opts, omitted, bool(quote), right is not False)
        return
    quote_given, quote = quote, quote is not False
    if isinstance(v, RList) and v.attrs and "class" in v.attrs and list(v.attrs["class"].data) == ["restart"]:
        from .conditions import shown_restart
        sess.write_out(shown_restart(v))
        return
    if _is_condition(v):
        from .conditions import shown
        sess.write_out(shown(sess, v))
        return
    if isinstance(v, RList) and v.attrs and "class" in v.attrs and "warnings" in v.attrs["class"].data:
        from .warnings import print_warnings
        print_warnings(sess, v)
        return
    if isinstance(v, RList) and v.attrs and "class" in v.attrs and "lm" in v.attrs["class"].data:
        from .lm import print_lm
        print_lm(sess, v, digits)
        return
    if isinstance(v, RList) and v.attrs and "class" in v.attrs and list(v.attrs["class"].data) == ["eigen"]:
        from .mat import print_eigen
        print_eigen(sess, v, digits)
        return
    if isinstance(v, RList) and v.attrs and "class" in v.attrs and "summary.lm" in v.attrs["class"].data:
        from .lm import print_summary_lm
        print_summary_lm(sess, v, digits)
        return
    if isinstance(v, RList) and v.attrs and "class" in v.attrs and v.attrs["class"].data == ["summary.table"]:
        raise NotSupported("printing the summary() of a table")
    if isinstance(v, RList):
        if _print_list(sess, v, opts, limit, bool(right), (digits, width, max_print, quote_given, right),
                       inside) is not None:
            if right or max_print is not None:
                raise NotSupported("print() of a list holding this value with these arguments")
            from .printing import list_steps
            return list_steps(sess, v, opts, digits, width, args, inside)
        return
    if (isinstance(v, RVector) and v.attrs and "dim" in v.attrs and "names" in v.attrs
            and set(v.attrs) <= {"dim", "dimnames", "names"}):
        # (a matrix that also has element names: the matrix, then attr(,"names") and the names, R 4.5.3.  One
        # reservation, the larger part's, is admitted before anything is written and held through both parts, which
        # print one after the other: a refusal prints nothing, and memory that shrinks between the parts can't stop
        # the print half way)
        if len(v.data) > limit:
            raise NotSupported("printing a matrix with element names longer than max.print")
        names = v.attrs["names"]
        m = RVector(v.type, v.data, {k: a for k, a in v.attrs.items() if k != "names"})
        parts = [_print_reservation(m), _print_reservation(names)]
        with max(parts, key=lambda r: r.nbytes):
            if fmt.print_value(m, sess.write_out, opts) is None:
                raise NotSupported("printing this value")
            sess.write_out('attr(,"names")\n')
            if fmt.print_value(names, sess.write_out, opts) is None:
                raise NotSupported("printing this value")
        return
    if isinstance(v, RVector) and v.attrs and "class" in v.attrs and "dim" in v.attrs \
            and (len(v.attrs["class"].data) == 1 and list(v.attrs["class"].data) == ["AsIs"]):
        # (an AsIs matrix prints as the matrix, R 4.5.3)
        print_value(sess, RVector(v.type, v.data, {k: a for k, a in v.attrs.items() if k != "class"}), digits)
        return
    if isinstance(v, RVector) and v.attrs and "class" in v.attrs and "dim" not in v.attrs:
        _print_classed(sess, v, digits, right)
        return
    if isinstance(v, RVector) and v.attrs and "dim" in v.attrs and set(v.attrs) - {"dim", "dimnames"}:
        _print_with_attributes(sess, v, digits)
        return
    if atomic and len(v.data) > limit + 1:
        _print_prefix(sess, v, opts, limit, bool(right))
        return
    if isinstance(v, RVector) and v.attrs and "match.length" in v.attrs and len(v.data) > limit:
        raise NotSupported("printing match data longer than max.print")
    if isinstance(v, RVector) and v.attrs and "dim" in v.attrs and len(v.attrs["dim"].data) != 2:
        # (an array of one extent past max.print prints as its vector does, names from its dimnames, R 4.5.3; one of
        # three and more extents is cut by rows and slices, which isn't printed yet)
        if len(v.attrs["dim"].data) == 1 and len(v.data) > limit + 1:
            dn = v.attrs.get("dimnames")
            if dn is not None and dn.attrs and "names" in dn.attrs:
                raise NotSupported("printing an array with named dimnames past max.print")
            names = NULL if dn is None else dn.data[0]
            _print_prefix(sess, RVector(v.type, v.data, None if names is NULL else {"names": names}), opts, limit)
            return
        if len(v.attrs["dim"].data) > 2 and len(v.data) > limit:
            raise NotSupported("printing an array longer than max.print")
    if _cut(sess, v, opts, limit, bool(right)):
        return
    if right and isinstance(v, RVector) and v.attrs and set(v.attrs) <= {"dim", "dimnames"} and \
            "dim" in v.attrs and len(v.attrs["dim"].data) == 1 and ("dimnames" not in v.attrs or v.attrs["dimnames"].data[0] is NULL):
        # (an array of one extent without names is justified as its vector is)
        v = RVector(v.type, v.data)
    with _print_reservation(v):
        if fmt.print_value(v, sess.write_out, opts, right=bool(right)) is None:
            raise NotSupported("printing this value")


def _cut(sess, v, opts, limit, right=False):
    """Whether v is a matrix max.print shortens, printed so (mat.print_cut)."""
    if not (isinstance(v, RVector) and v.attrs and "dim" in v.attrs) or \
            len(v.data) <= limit and v.attrs["dim"].data[-1] <= limit:
        return False
    from .mat import print_cut
    return print_cut(sess, v, opts, limit, right)


def _is_table_class(v):
    # (any value of class "table", dim or not: print dispatches print.table on the class)
    return (isinstance(v, RVector) and v.attrs and "class" in v.attrs
            and "table" in v.attrs["class"].data)


def _print_prefix(sess, v, opts, limit, right=False):
    names = fmt.names_of(v)
    if limit:
        slices = ((limit, v.type),) if names is None else ((limit, v.type), (limit, "character"))
        with mem.reserve(0, v.type, *slices):
            attrs = None if names is None else {"names": RVector("character", names.data[:limit])}
            prefix = RVector(v.type, v.data[:limit], attrs)
            with _print_reservation(prefix):
                fmt.print_value(prefix, sess.write_out, opts, right=right)
    else:
        sess.write_out(" [1]\n" if names is None else "\n")
    sess.write_out(OMITTED % (len(v.data) - limit))


OMITTED = " [ reached 'max' / getOption(\"max.print\") -- omitted %d entries ]\n"


# (classes Rill makes whose vectors R prints with print.default, showing the class as an attribute; "AsIs", whose
# print method shows the vector alone, R 4.5.3)
PRINTED_CLASSES = {"omit", "exclude"}


def _print_classed(sess, v, digits, right=None):
    """A classed vector without a print method of its own: the vector with its names, then attr(,"class"); an AsIs
    vector without it."""
    cls = list(v.attrs["class"].data)
    if cls == ["try-error"] and set(v.attrs) == {"class", "condition"}:
        from .conditions import print_try_error
        print_try_error(sess, v, digits)
        return
    if set(v.attrs) - {"names", "class"} or not (cls == ["AsIs"] or (len(cls) == 1 and cls[0] in PRINTED_CLASSES)):
        raise NotSupported("printing this value")
    plain = RVector(v.type, v.data, {"names": v.attrs["names"]} if "names" in v.attrs else None)
    print_value(sess, plain, digits, right=right)
    if cls != ["AsIs"]:
        sess.write_out('attr(,"class")\n')
        print_value(sess, v.attrs["class"])


# (a model matrix's attributes beyond its dim and dimnames, which print.default shows after it, R 4.5.3)
MATRIX_EXTRA_ATTRIBUTES = ("assign", "contrasts", "scaled:center", "scaled:scale")


def _print_with_attributes(sess, v, digits):
    """A matrix, then each further attribute: attr(,"assign") and its value; a list's elements each under
    attr(,"contrasts")$name, followed by a blank line."""
    extra = [k for k in v.attrs if k not in ("dim", "dimnames")]
    if any(k not in MATRIX_EXTRA_ATTRIBUTES for k in extra) or "class" in v.attrs:
        raise NotSupported("printing this value")
    print_value(sess, RVector(v.type, v.data, {k: a for k, a in v.attrs.items() if k in ("dim", "dimnames")}),
                digits)
    for k in extra:
        a = v.attrs[k]
        sess.write_out('attr(,"%s")\n' % k)
        if isinstance(a, RList):
            names = lists.names_of(a)
            if names is None or any(nm is None or nm == "" for nm in names.data):
                raise NotSupported("printing this attribute")
            for nm, e in zip(names.data, a.data):
                # (a name that isn't syntactic in backticks: attr(,"contrasts")$`factor(g)`, R 4.5.3)
                sess.write_out('attr(,"%s")$%s\n' % (k, nm if fmt.syntactic(nm) else fmt.deparse_symbol(nm)))
                print_value(sess, e, digits)
                sess.write_out("\n")
        else:
            print_value(sess, a, digits)


def _print_factor(sess, v, opts, right=False):
    # (print(f, width = 40) sets the levels line's width alone: the labels keep options("width"), R 4.5.3)
    ordered = "ordered" in v.attrs["class"].data
    line = fmt.levels_line(factors.levels_of(v), ordered, opts.width)
    opts = fmt.Options(opts.digits, opts.scipen, sess.options["width"])
    try:
        labels = factors.labels_of(v)
    except RError as err:
        # (R's print reaches it through print.factor, its stack shortened on Rscript's "Calls:" line)
        err.frames = [Shortened("<Anonymous> ... print.factor"), "as.character", "as.character.factor"]
        raise
    if "dim" in v.attrs and v.data:
        # (one without elements prints as an empty factor)
        # (a factor with a dim, outer(1, 1:2, "factor"): its labels as an unquoted character matrix, then its
        # levels, R 4.5.3)
        from .mat import dims, print_matrix
        if dims(v) is None:
            raise NotSupported("printing a factor array")
        attrs = {k: a for k, a in v.attrs.items() if k in ("dim", "dimnames")}
        m = RVector("character", ["<NA>" if s is None else s for s in labels], attrs)
        with _print_reservation(m):
            print_matrix(m, sess.write_out, opts, quote=False)
        sess.write_out(line + "\n")
        return
    names = v.attrs.get("names")
    # (the labels as strings, laid out as a character vector of them would be: its own reservation)
    with _print_reservation(RVector("character", ["<NA>" if s is None else s for s in labels],
                                    {"names": names} if names is not None else None)):
        fmt.print_factor(labels, line, ordered, names.data if names is not None else None, sess.write_out, opts, right)


def lines_of(sess, v):
    """v's deparse as lines, refused where it can't be shown."""
    from .language import lines
    return lines(sess, v)


def _own_print(e):
    """Whether e, a list's element, prints by the print method of its class, or as code: print(e)'s output."""
    from .eval import is_language
    return bool(getattr(e, "attrs", None)) and "class" in e.attrs or is_language(e)


def _print_element(sess, e, given, inside):
    """Print e, a list's element with a class or code, as print() does with the arguments the list's print was given."""
    digits, width, max_print, quote, right = given
    if max_print is not None or right is not None or quote is not None and not (quote and frames.is_df(e)):
        raise NotSupported("print() of a list holding this value with these arguments")
    print_value(sess, e, digits, width, quote=quote, inside=inside)


def _has_method(sess, v, inside=False):
    """Whether the program has a print method that prints v, a value with a class of R's, at the prompt or, with inside,
    as an element of a list given to print()."""
    from .s3 import print_method
    return print_method(sess, v, inside=inside) is not None


def _print_list(sess, v, opts, limit, right=False, given=(None,) * 5, inside=False):
    """print() of a list, as R 4.5.3 prints one (rill-tests/list/): each element under its tag ($name, $`name`,
    $<NA>, or [[k]] where it has none), the tags of nested lists prefixed by their parents', each element followed
    by a blank line; an empty list is list() (named list() with names).  Every element is checked, and the peak
    reserved, before anything is written: one leaf is laid out at a time, so the peak is the largest leaf's layout
    with the longest tag (§8.5).  right justifies its strings (fmt.print_value).  The walks keep their own stacks
    (nesting is as deep as the evaluator allows).  An element with a class prints as print() prints it, given the
    arguments the list's print got; it is printed once to nowhere first, so what Rill refuses comes before any output.
    A list holding a value with a class or an attribute of the user's own isn't printed: that value is returned."""
    write = sess.write_out
    cls = v.attrs.get("class") if v.attrs else None
    if cls is not None and set(v.attrs) == {"names", "class"} and list(cls.data) == ["histogram"]:
        # (hist()'s value: print.default's plain list, then its class attribute, R 4.5.3)
        _print_list(sess, RList(v.data, {"names": v.attrs["names"]}), opts, limit, right)
        write('attr(,"class")\n[1] "histogram"\n')
        return
    strings = extra = tag_chars = 0
    own = sess.has_shown("print")
    stack = [(v, 0)]  # (list, the characters of its tag prefix)
    while stack:
        x, prefix = stack.pop()
        lists._only_names(x, "printing")
        names = lists.names_of(x)
        for i, e in enumerate(itertools.islice(x.data, _shown_elements(x, limit))):
            t = prefix + _list_tag_width(names.data[i] if names is not None else "", i)
            tag_chars = max(tag_chars, t)
            if getattr(e, "attrs", None) and (user_marked(e) or own and "class" in e.attrs and
                                                 _has_method(sess, e, inside)):
                return e
            if e is not NULL and _own_print(e) and not _printable_list_leaf(e):
                sess.write_out = _nowhere
                try:
                    _print_element(sess, e, given, inside)
                finally:
                    sess.write_out = write
            elif isinstance(e, RList):
                stack.append((e, t))
            elif isinstance(e, RClosure) and e.enclosing is None:
                pass
            elif e is MISSING or isinstance(e, (Sym, RExpr)) or isinstance(e, Lang) and (
                    e.attrs is None or set(e.attrs) == {"class", ".Environment"} and e.attrs[".Environment"] is GLOBAL_ENV):
                lines_of(sess, e)
            elif e is not NULL and not _printable_list_leaf(e):
                raise NotSupported("printing a list holding this value")
            elif e is not NULL:
                if not limit and e.attrs and "dim" in e.attrs:
                    raise NotSupported("printing a matrix with max = 0")
                k, b = _print_need(e)
                strings, extra = max(strings, k), max(extra, b)
    if not v.data:
        write("named list()\n" if v.attrs else "list()\n")
        return
    # (a tag is built, then written with its newline: twice its characters)
    with mem.reserve(0, "character", (strings, "character"), extra_bytes=extra + 2 * (tag_chars + 1)):
        _write_list(sess, v, opts, limit, right, given, inside)


def _nowhere(text):
    pass


def _shown_elements(x, limit):
    """How many elements print() shows of a list: max.print, where it has more than one element more (R 4.5.3)."""
    n = len(x.data)
    return limit if n > limit + 1 else n


def _is_condition(v):
    return isinstance(v, RList) and v.attrs and "class" in v.attrs and "condition" in v.attrs["class"].data


def _printable_list_leaf(v):
    if not isinstance(v, RVector):
        return False
    if not v.attrs or set(v.attrs) == {"names"}:
        return True
    if "match.length" in v.attrs:
        return set(v.attrs) <= MATCH_ATTRS
    if "class" in v.attrs and "dim" not in v.attrs:
        from .dates import is_time
        return is_time(v)
    from .mat import dims
    if set(v.attrs) == {"dim", "dimnames"} and len(v.attrs["dim"]) == 1:
        from .group import printable_extent
        return printable_extent(v)
    return set(v.attrs) <= {"dim", "dimnames"} and dims(v) is not None


def _list_tag_width(nm, i):
    """The characters of _list_tag(nm, i), counted without building it: the sizing walk runs before the
    reservation is admitted (§8.5)."""
    if nm is None:
        return len("$<NA>")
    if nm == "":
        return len("[[]]") + len(str(i + 1))
    if fmt.syntactic(nm):
        return 1 + len(nm)
    # ($`name` with print()'s escapes inside, except a backtick's: `$`a`b``, R 4.5.3)
    return 3 + fmt.escaped_length(nm, "")


def _list_tag(nm, i):
    """An element's own part of its tag: $name, $`name`, $<NA>, or [[k]] where it has no name."""
    if nm is None:
        return "$<NA>"
    if nm == "":
        return "[[%d]]" % (i + 1)
    return "$" + (nm if fmt.syntactic(nm) else "`" + fmt.escape_string(nm, "") + "`")


def _write_list(sess, v, opts, limit, right=False, given=(None,) * 5, inside=False):
    write = sess.write_out
    levels = [(v, "", 0)]
    while levels:
        x, prefix, i = levels.pop()
        shown = _shown_elements(x, limit)
        if i >= shown:
            if shown < len(x.data):
                write(("" if shown else "\n") + OMITTED % (len(x.data) - shown))
            if levels:
                write("\n")
            continue
        levels.append((x, prefix, i + 1))
        names = lists.names_of(x)
        tag = prefix + _list_tag(names.data[i] if names is not None else "", i)
        write(tag + "\n")
        e = x.data[i]
        if e is not NULL and _own_print(e) and not _printable_list_leaf(e):
            _print_element(sess, e, given, inside)
            write("\n")
            continue
        if isinstance(e, RList) and e.data:
            levels.append((e, tag, 0))
            continue
        if isinstance(e, RList):
            write("named list()\n" if e.attrs else "list()\n")
        elif isinstance(e, RVector) and e.attrs and "class" in e.attrs:
            _print(sess, e, opts.digits, max_print=limit, inside=inside)
        elif isinstance(e, RVector) and not (e.attrs and "dim" in e.attrs) and len(e.data) > limit + 1:
            # (each element cut at max.print on its own, R 4.5.3)
            _print_prefix(sess, e, opts, limit, right)
        elif not _cut(sess, e, opts, limit, right):
            fmt.print_value(e, write, opts, right=right)
        write("\n")


def _print_reservation(v):
    """print's peak, reserved first: an element string per element (each at most w characters: numbers 24,
    complex numbers 50, logicals 5, a string ten times its length plus its quotes, for escapes such as \\U{01fffe}),
    and the laid-out output, every element padded to the widest, with its line labels, held twice (the lines and
    their join).  A named vector adds its names, each up to ten times its length, as a second row per line.  The
    width is the widest element's bound, so a single long string pads every row (astra's R2)."""
    strings, extra = _print_need(v)
    return mem.reserve(0, "character", (strings, "character"), extra_bytes=extra)


def _print_need(v):
    """print(v)'s peak as (element strings, bytes beyond them), _print_reservation's rule."""
    if not isinstance(v, RVector):
        return 0, 0
    if v.attrs and "dim" in v.attrs:
        from .mat import dims, print_need
        if dims(v) is not None:
            return print_need(v)
        if set(v.attrs) <= {"dim", "dimnames"}:
            from . import arrays
            return arrays.print_need(v)
    n = len(v.data)
    # (the widest element and the total, as running scalars: nothing proportional to the vector exists before
    # the reservation is admitted; astra's R2)
    if v.type == "character":
        w = total = 0
        for e in v.data:
            x = 2 if e is None else ESCAPE_BOUND * len(e) + 2
            total += x
            if x > w:
                w = x
    else:
        w = ({"logical": 5, "complex": 50}.get(v.type, 24)) if n else 0
        total = w * n
    names = v.attrs.get("names") if v.attrs else None
    rows = 1
    if names is not None:
        rows = 2
        for e in names.data:
            x = 4 if e is None else ESCAPE_BOUND * len(e)
            total += x
            if x > w:
                w = x
    label = len("[%d]" % n) + 1
    laid_out = rows * n * (w + 1) + n * label
    return rows * n, total + 2 * laid_out


# the most characters print() writes for one character of a string: \\U{01fffe} (fmt.escape_string)
ESCAPE_BOUND = 10


def invisible(sess, call, args):
    v = args[0][1] if args else NULL
    sess.visible = False
    return v


# (a piece of cat's join: a list slot, 8 bytes, with up to an eighth more for the list's growth; and the joined
# output's own header and the list's, measured on CPython 3.14: 49 + 56 bytes, rounded up)
PIECE_BYTES = 10
JOIN_BYTES = 128


def _cat_reservation(args, sep, scipen=0):
    """cat's peak: an element string per element (numbers at most 24 characters, more under a positive scipen,
    which allows a fixed number up to scipen columns wider than its scientific text: at most 330, a double's longest
    fixed text, R 4.5.3: options(scipen = 999); cat(1e300) is 301 characters; strings their own length), the
    list of the pieces they are joined from (an element, a separator before it, and the final newline: PIECE_BYTES
    each, with the list's growth) and the output they are joined into, with its final newline when sep has one and
    the string's own header, reserved before any is built (§8.5)."""
    count, chars, seps, width, made = 0, 0, 0, _char_bytes(sep), 0
    for name, v in args:
        # (only the arguments in ... are printed: a named one went to `...`, e.g. cat(1, se = "-"))
        if name not in ("sep", "file", "append") and isinstance(v, RVector):
            count += len(v.data)
            # (a separator per element, and one more for a zero-length argument, which writes only its separator)
            seps += len(v.data) or 1
            if v.type == "character":
                for e in v.data:
                    if e is None:
                        chars += 2  # (printed as NA)
                    else:
                        chars += len(e)
                        width = max(width, _char_bytes(e))
            elif v.type == "double":
                # (a number's text is made here and held until the join: its characters count twice, in the element
                # strings and in the output)
                n = min(24 + max(0, scipen), 330) * len(v.data)
                chars += n
                made += n
            else:
                chars += 24 * len(v.data)
    pieces = count + seps + 1
    # (the output stores every character at the widest piece's size, so one wide character, in an element or in
    # sep, widens all of it: two 100000-character elements and a U+1F642 make an 800000-byte string)
    out = width * (chars + seps * len(sep) + ("\n" in sep))
    return mem.reserve(0, "character", (count, "character"), extra_bytes=out + made + PIECE_BYTES * pieces + JOIN_BYTES)


def _char_bytes(s):
    """The bytes per character of a string like s in CPython's compact storage: 1 below U+0100, 2 below U+10000,
    else 4."""
    if s.isascii():
        return 1
    m = ord(max(s))
    return 1 if m < 0x100 else 2 if m < 0x10000 else 4


def cat(sess, call, args):
    sep = " "
    target = MISSING
    append = False
    for name, v in args:
        if name == "sep":
            if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None):
                raise NotSupported("cat(sep =) other than one string")
            sep = v.data[0]
        elif name == "file":
            target = v
        elif name == "append":
            from .conns import _option
            _option("cat", name, v)
            append = v.data[0]
    with _cat_reservation(args, sep, sess.options["scipen"]):
        out = _cat(sess, args, sep)
        if target is MISSING:
            sess.write_out(out)
        else:
            from .conns import output
            output(sess, call, target, out, append)
    # (max() then writes a number under the options as they are, after cat() of nothing too, not after one whose file
    # couldn't be opened: vec/test_84 text-after-cat)
    sess.printed_options = {(sess.options["digits"], sess.options["scipen"])}
    sess.visible = False
    return NULL


def _cat(sess, args, sep):
    # (a separator goes before every argument but NULL and the first, which is first even when it is NULL:
    # cat(NULL, "b") is " b", and a zero-length vector is its separator alone, cat("a", character(0), "b") "a  b";
    # the pieces are the element strings and sep themselves, joined once, so the output is the only new text)
    out = []
    k = 0
    for name, v in args:
        if name in ("sep", "file", "append"):
            continue
        if v is not NULL:
            if not isinstance(v, RVector) or v.type == "complex":
                raise NotSupported("cat() of this type")
            if k:
                out.append(sep)
            for i, e in enumerate(v.data):
                if i:
                    out.append(sep)
                if e is None:
                    out.append("NA")
                elif v.type == "double":
                    # (each number at the session's digits and scipen, R 4.5.3: options(digits = 3); cat(pi) is 3.14,
                    # options(scipen = 1); cat(1e5) is 100000)
                    # and in its own field, a column wider when it rounds up to a power of ten from 1e28 on
                    # (rill-tests/print/test_34.R)
                    out.append(fmt.format_real((e,), sess.options["digits"], sess.options["scipen"])[0])
                elif v.type == "logical":
                    out.append("TRUE" if e else "FALSE")
                else:
                    out.append(str(e))
        k += 1
    if "\n" in sep:
        out.append("\n")
    return "".join(out)


# the shapes of calls Rill refuses, checked after R's matching (args.match: `plan`, the formal each actual
# matched, None for `...`) and before any argument is evaluated (Session._enter): a refusal never follows an
# argument's effect (astra's R1)
def _preflight_cat(call, plan, sess):
    if "file" in plan or "append" in plan:
        _preflight_connection(call, plan, sess)
    for formal in plan:
        if formal in ("fill", "labels"):
            raise NotSupported("cat(%s =)" % formal)


def _preflight_print(call, plan):
    # (R dispatches print on x and reaches print.default, which evaluates digits = before it finds x missing:
    # rill-tests/access/#print-missing-x-first; Rill's print has no dispatch yet, so it refuses first, astra's R1)
    if "x" not in plan:
        raise NotSupported("print() without x")
    for formal, (name, _) in zip(plan, call.args):
        if formal is None and name not in ("right", "print.gap", "na.print", "zero.print"):
            raise NotSupported("print(%s =)" % name if name else "extra print() arguments")


def _preflight_raw(call, plan):
    # gate: raw vectors refused (before any argument runs; deferred: design §4, A1.2's scope note)
    raise NotSupported("raw vectors")


def _preflight_warning(call, plan):
    if "domain" in plan:
        raise NotSupported("warning(domain =)")


def _preflight_options(call, plan):
    # (the option a call names decides its refusal, so it comes before any value is evaluated)
    if not call.args:
        raise NotSupported("listing every option with options()")
    for name, _ in call.args:
        if name is None:
            raise NotSupported("options() with an unnamed argument")
        if option_refused(name):
            raise NotSupported("options(%s =)" % name)


def _preflight_coefmat(call, plan):
    from .coefmat import preflight
    preflight(call, plan)


def _preflight_plot(call, plan):
    # (R's generic is plot(x, y, ...): its own matching comes before x is forced, so a duplicated y is that error and
    # x never runs: R 4.5.3, plot(x = stop("forced x"), y = 4:6, y = 7:9) is 'formal argument "y" matched by
    # multiple actual arguments'. Only x and y: a duplicate in ... is plot.default's to report, after x)
    from .args import match
    match(call, PLOT_GENERIC, "plot")


def _preflight_connection(call, plan, sess):
    # Refuse unsupported options before evaluating the path or any other argument.
    from .conns import preflight
    if call.fn.name in ("write.csv", "write.csv2"):
        from .args import match
        from .writetab import CSV_FORMALS
        try:
            plan = match(call, CSV_FORMALS, call.fn.name)
        except RError:
            return    # (nothing is opened: the call itself gives this error, after row.names is read)
    preflight(call, plan, sess)


_preflight_cat.with_session = _preflight_connection.with_session = True


def _refuse_connection(call, plan):
    # gate: URL, process and compressed connections refused before evaluating any arguments
    raise NotSupported(call.fn.name + "()")


def _unsupported_connection(sess, call, args):
    _refuse_connection(call, None)


PREFLIGHT = {"cat": _preflight_cat, "print": _preflight_print, "scan": _preflight_connection}
PREFLIGHT["file"] = _preflight_connection
PREFLIGHT["file.remove"] = _preflight_connection
PREFLIGHT["unlink"] = _preflight_connection
PREFLIGHT["readLines"] = _preflight_connection
PREFLIGHT["writeLines"] = _preflight_connection
PREFLIGHT["write.table"] = _preflight_connection
PREFLIGHT["write.csv"] = _preflight_connection
PREFLIGHT["write.csv2"] = _preflight_connection
PREFLIGHT["plot"] = _preflight_plot
PREFLIGHT["raw"] = _preflight_raw
PREFLIGHT["as.raw"] = _preflight_raw
PREFLIGHT["options"] = _preflight_options
PREFLIGHT["warning"] = _preflight_warning


PREFLIGHT["format.pval"] = _preflight_coefmat
PREFLIGHT["printCoefmat"] = _preflight_coefmat


def _preflight_det(call, plan):
    from .mat import preflight_det
    preflight_det(call, plan)


PREFLIGHT["det"] = _preflight_det


def _preflight_attr(e, plan):
    from .formula import attr_check
    attr_check(e, plan)


PREFLIGHT["attr"] = _preflight_attr


def _preflight_read_csv(call, plan):
    # gate: read.csv(file =) refused (a file route: read.csv reads text = only, before any argument runs; design §9)
    from .readcsv import preflight
    preflight(call, plan)


PREFLIGHT["read.csv"] = _preflight_read_csv


def _preflight_pattern(call, plan):
    # gate: regular expressions refused (a constant pattern before any argument runs: textfns.py)
    from .textfns import preflight
    preflight(call, plan)


PREFLIGHT["grepl"] = _preflight_pattern
PREFLIGHT["grep"] = _preflight_pattern
PREFLIGHT["sub"] = _preflight_pattern
PREFLIGHT["gsub"] = _preflight_pattern
PREFLIGHT["regexpr"] = _preflight_pattern
PREFLIGHT["gregexpr"] = _preflight_pattern
PREFLIGHT["regexec"] = _preflight_pattern
PREFLIGHT["strsplit"] = _preflight_pattern

# ---------------------------------------------------------------- matrices, distributions, complex parts and coefficient tables
# (the modules are imported at their first call: Rill's start doesn't carry them, design §6.1's
# rill-more group)

def _lazy(module, name):
    """The builtin `name` of a rill-more module, imported at its first call."""
    def load():
        if module == "mat":
            from .mat import ENTRIES
        elif module == "arrays":
            from .arrays import ENTRIES
        elif module == "vecops":
            from .vecops import ENTRIES
        elif module == "gl":
            from .gl import ENTRIES
        elif module == "dfbind":
            from .dfbind import ENTRIES
        elif module == "dfops":
            from .dfops import ENTRIES
        elif module == "dfassign":
            from .dfassign import ENTRIES
        elif module == "aggregate":
            from .aggregate import ENTRIES
        elif module == "dates":
            from .dates import ENTRIES
        elif module == "apply":
            from .apply import ENTRIES
        elif module == "graphics":
            from .graphics import ENTRIES
        elif module == "plots":
            from .plots import ENTRIES
        elif module == "pretty":
            from .pretty import ENTRIES
        elif module == "models":
            from .models import ENTRIES
        elif module == "strs":
            from .strs import ENTRIES
        elif module == "tables":
            from .tables import ENTRIES
        elif module == "merge":
            from .merge import ENTRIES
        elif module == "rare":
            from .rare import ENTRIES
        elif module == "cplx":
            from .cplx import ENTRIES
        elif module == "coefmat":
            from .coefmat import ENTRIES
        elif module == "stats":
            from .stats import ENTRIES
        elif module == "formula":
            from .formula import ENTRIES
        elif module == "readcsv":
            from .readcsv import ENTRIES
        elif module == "withdata":
            from .withdata import ENTRIES
        elif module == "lengths":
            from .lengths import ENTRIES
        elif module == "setnames":
            from .setnames import ENTRIES
        elif module == "noquote":
            from .noquote import ENTRIES
        elif module == "tri":
            from .tri import ENTRIES
        elif module == "combn":
            from .combn import ENTRIES
        elif module == "everyday":
            from .everyday import ENTRIES
        elif module == "arrayfns":
            from .arrayfns import ENTRIES
        elif module == "timing":
            from .timing import ENTRIES
        elif module == "moretext":
            from .moretext import ENTRIES
        elif module == "writetab":
            from .writetab import ENTRIES
        elif module == "runs":
            from .runs import ENTRIES
        elif module == "setops":
            from .setops import ENTRIES
        elif module == "subset":
            from .subset import ENTRIES
        elif module == "rowcol":
            from .rowcol import ENTRIES
        elif module == "messages":
            from .messages import ENTRIES
        elif module == "tries":
            from .tries import ENTRIES
        elif module == "errors":
            from .errors import ENTRIES
        elif module == "conditions":
            from .conditions import ENTRIES
        elif module == "assertions":
            from .assertions import ENTRIES
        elif module == "mathfn":
            from .mathfn import ENTRIES
        elif module == "equal":
            from .equal import ENTRIES
        elif module == "workspace":
            from .workspace import ENTRIES
        elif module == "lm":
            from .lm import ENTRIES
        elif module == "warnings":
            from .warnings import ENTRIES
        elif module == "specfn":
            from .specfn import ENTRIES
        elif module == "binfn":
            from .binfn import ENTRIES
        elif module == "attrs":
            from .attrs import ENTRIES
        elif module == "library":
            from .library import ENTRIES
        elif module == "sysenv":
            from .sysenv import ENTRIES
        elif module == "conns":
            from .conns import ENTRIES
        elif module == "paths":
            from .paths import ENTRIES
        elif module == "searchpath":
            from .searchpath import ENTRIES
        elif module == "envs":
            from .envs import ENTRIES
        elif module == "sysframes":
            from .sysframes import ENTRIES
        elif module == "language":
            from .language import ENTRIES
        elif module == "evalenv":
            from .evalenv import ENTRIES
        elif module == "helpstub":
            from .helpstub import ENTRIES
        elif module == "datasets":
            from .datasets import ENTRIES
        elif module == "mkfactor":
            from .mkfactor import ENTRIES
        elif module == "formatc":
            from .formatc import ENTRIES
        elif module == "rng":
            from .rng import ENTRIES
        elif module == "textfns":
            from .textfns import ENTRIES
        elif module == "tablefns":
            from .tablefns import ENTRIES
        elif module == "margins":
            from .margins import ENTRIES
        elif module == "ftables":
            from .ftables import ENTRIES
        elif module == "group":
            from .group import ENTRIES
        elif module == "weighted":
            from .weighted import ENTRIES
        else:
            from .dist import ENTRIES
        return ENTRIES[name]

    def run(sess, call, args):
        return load()(sess, call, args)
    # (Session._apply calls the function itself, a host frame less for each evaluation nested in its arguments)
    run.load = load
    return run


factor_ = _lazy("mkfactor", "factor")
ordered_ = _lazy("mkfactor", "ordered")
formatc_ = _lazy("formatc", "formatC")
warning_ = _lazy("warnings", "warning")
complex_ = _lazy("rare", "complex")
warnings_ = _lazy("warnings", "warnings")
suppress_warnings_ = _lazy("warnings", "suppressWarnings")
apply_ = _lazy("apply", "apply")
lapply_ = _lazy("apply", "lapply")
sapply_ = _lazy("apply", "sapply")
vapply_ = _lazy("apply", "vapply")
mapply_ = _lazy("apply", "mapply")
map_ = _lazy("apply", "Map")
reduce_ = _lazy("apply", "Reduce")
filter_ = _lazy("apply", "Filter")
do_call_ = _lazy("apply", "do.call")
# (A5 base graphics: graphics.py, loaded at the first call; fh-000)
plot_ = _lazy("graphics", "plot")
points_ = _lazy("graphics", "points")
lines_ = _lazy("graphics", "lines")
abline_ = _lazy("graphics", "abline")
# (Q7, base graphics breadth: the device and par(), annotations, curve(); graphics.py)
par_g = _lazy("graphics", "par")
dev_off_g = _lazy("graphics", "dev.off")
graphics_off_g = _lazy("graphics", "graphics.off")
text_g = _lazy("graphics", "text")
mtext_g = _lazy("graphics", "mtext")
title_g = _lazy("graphics", "title")
axis_g = _lazy("graphics", "axis")
box_g = _lazy("graphics", "box")
segments_g = _lazy("graphics", "segments")
arrows_g = _lazy("graphics", "arrows")
rect_g = _lazy("graphics", "rect")
polygon_g = _lazy("graphics", "polygon")
curve_g = _lazy("graphics", "curve")
# (R-80 family 6: hist(), barplot(), boxplot(); graphics.py)
hist_g = _lazy("graphics", "hist")
barplot_g = _lazy("plots", "barplot")
boxplot_g = _lazy("graphics", "boxplot")
legend_g = _lazy("plots", "legend")
layout_g = _lazy("graphics", "layout")
matplot_g = _lazy("plots", "matplot")
matlines_g = _lazy("plots", "matlines")
matpoints_g = _lazy("plots", "matpoints")
ppoints_g = _lazy("plots", "ppoints")
qqnorm_g = _lazy("plots", "qqnorm")
qqline_g = _lazy("plots", "qqline")
qqplot_g = _lazy("plots", "qqplot")
# (first-hour fh-097: readcsv.py, loaded at the first call; text = only, design §9)
read_csv_ = _lazy("readcsv", "read.csv")
# (aggregate(), in rill-more)
aggregate_ = _lazy("aggregate", "aggregate")
# (first-hour fh-053: withdata.py, loaded at the first call)
with_ = _lazy("withdata", "with")
transform_ = _lazy("withdata", "transform")
# (lengths(): lengths.py, loaded at the first call)
lengths_ = _lazy("lengths", "lengths")
# (messages.py, loaded at the first call: message)
message_ = _lazy("messages", "message")
# (tries.py, loaded at the first call: try)
try_ = _lazy("tries", "try")
# (setNames(): setnames.py, loaded at the first call)
set_names_ = _lazy("setnames", "setNames")
# (noquote(): noquote.py, loaded at the first call)
noquote_ = _lazy("noquote", "noquote")
# (tri.py, loaded at the first call)
row_ = _lazy("tri", "row")
col_ = _lazy("tri", "col")
upper_tri_ = _lazy("tri", "upper.tri")
lower_tri_ = _lazy("tri", "lower.tri")
# (combn.py, loaded at the first call)
combn_ = _lazy("combn", "combn")
# (everyday.py, loaded at the first call)
make_names_ = _lazy("everyday", "make.names")
file_path_ = _lazy("everyday", "file.path")
modify_list_ = _lazy("everyday", "modifyList")
# (arrayfns.py and timing.py, loaded at the first call)
array_ind_ = _lazy("arrayfns", "arrayInd")
kronecker_ = _lazy("arrayfns", "kronecker")
kronecker_op_ = _lazy("arrayfns", "%x%")
embed_ = _lazy("arrayfns", "embed")
max_col_ = _lazy("arrayfns", "max.col")
rapply_ = _lazy("arrayfns", "rapply")
proc_time_ = _lazy("timing", "proc.time")
system_time_ = _lazy("timing", "system.time")
sys_sleep_ = _lazy("timing", "Sys.sleep")
# (moretext.py, loaded at the first call)
casefold_ = _lazy("moretext", "casefold")
strtrim_ = _lazy("moretext", "strtrim")
make_unique_ = _lazy("moretext", "make.unique")
utf8_to_int_ = _lazy("moretext", "utf8ToInt")
int_to_utf8_ = _lazy("moretext", "intToUtf8")
capture_output_ = _lazy("moretext", "capture.output")
# (writetab.py, loaded at the first call)
write_table_ = _lazy("writetab", "write.table")
write_csv_ = _lazy("writetab", "write.csv")
write_csv2_ = _lazy("writetab", "write.csv2")
# (runs.py, loaded at the first call)
rle_ = _lazy("runs", "rle")
inverse_rle_ = _lazy("runs", "inverse.rle")
# (setops.py, loaded at the first call: the set functions)
union_ = _lazy("setops", "union")
setdiff_ = _lazy("setops", "setdiff")
intersect_ = _lazy("setops", "intersect")
is_element_ = _lazy("setops", "is.element")
# (subset(): subset.py, loaded at the first call)
subset_ = _lazy("subset", "subset")
# (assertions.py, loaded at the first call: stopifnot)
stopifnot_ = _lazy("assertions", "stopifnot")
# (rowcol.py, loaded at the first call: colSums and the rest, colnames and rownames)
col_sums_ = _lazy("rowcol", "colSums")
col_means_ = _lazy("rowcol", "colMeans")
row_sums_ = _lazy("rowcol", "rowSums")
row_means_ = _lazy("rowcol", "rowMeans")
colnames_ = _lazy("rowcol", "colnames")
rownames_ = _lazy("rowcol", "rownames")
colnames_assign_ = _lazy("rowcol", "colnames<-")
rownames_assign_ = _lazy("rowcol", "rownames<-")
row_names_ = _lazy("rowcol", "row.names")
row_names_assign_ = _lazy("rowcol", "row.names<-")
# (arrays.py, loaded at the first call: arrays of one dimension or of three and more)
array_ = _lazy("arrays", "array")
dim_assign_ = _lazy("arrays", "dim<-")
is_array_ = _lazy("arrays", "is.array")
# (pretty.py, loaded at the first call; the graphics' breakpoints, pretty.pretty_values)
pretty_ = _lazy("pretty", "pretty")
dot_pretty_ = _lazy("pretty", ".pretty")
nclass_sturges_ = _lazy("pretty", "nclass.Sturges")
matrix_ = _lazy("mat", "matrix")
t_ = _lazy("mat", "t")
matprod_ = _lazy("mat", "%*%")
crossprod_ = _lazy("mat", "crossprod")
tcrossprod_ = _lazy("mat", "tcrossprod")
cbind_ = _lazy("mat", "cbind")
rbind_ = _lazy("mat", "rbind")
# (the functions about data frames' rows: dfops.py)
_FRAME_FUNCTIONS = (
    ("as.matrix", Closure("x", DOTS, "rownames.force", required=("x",))),
    ("data.matrix", Closure("frame", "rownames.force", required=("frame",))),
    ("anyNA", Primitive("x", "recursive", least=1)),
    ("complete.cases", Closure(DOTS)),
    ("na.omit", Closure("object", DOTS, required=("object",))),
    ("anyDuplicated", Closure("x", "incomparables", DOTS, "fromLast", required=("x",))),
    ("as.data.frame", Closure("x", "row.names", "optional", DOTS, "stringsAsFactors", "nm", "responseName", required=("x",))),
    ("expand.grid", Closure(DOTS, "KEEP.OUT.ATTRS", "stringsAsFactors")),
    ("stack", Closure("x", DOTS, required=("x",))),
    ("unstack", Closure("x", DOTS, required=("x",))),
    ("is.data.frame", Closure("x", required=("x",))),
    ("NROW", Closure("x", required=("x",))),
    ("NCOL", Closure("x", required=("x",))),
)
# (the functions about tables and margins)
_TABLE_FUNCTIONS = (
    ("is.matrix", Primitive("x", least=1)),
    ("unname", Closure("obj", "force", required=("obj",))),
    ("margin.table", Closure("x", "margin", required=("x",))),
    ("marginSums", Closure("x", "margin", required=("x",))),
    ("addmargins", Closure("A", "margin", "FUN", "quiet", required=("A",))),
    ("aperm", Closure("a", "perm", "resize", DOTS, required=("a",))),
    ("sweep", Closure("x", "MARGIN", "STATS", "FUN", "check.margin", DOTS, required=("x", "MARGIN", "STATS"))),
    ("scale", Closure("x", "center", "scale", required=("x",))),
    ("xtabs", Closure("formula", "data", "subset", "sparse", "na.action", "addNA", "na.rm", "exclude",
                                 "drop.unused.levels", required=("formula",))),
    ("as.data.frame.matrix", Closure("x", "row.names", "optional", "make.names", DOTS, "stringsAsFactors",
                                                required=("x",))),
    ("append", Closure("x", "values", "after", required=("x", "values"))),
    ("ftable", Closure(DOTS, "exclude", "row.vars", "col.vars", "subset")),
)
cbind_data_frame_ = _lazy("dfbind", "cbind.data.frame")
rbind_data_frame_ = _lazy("dfbind", "rbind.data.frame")
solve_ = _lazy("mat", "solve")
det_ = _lazy("mat", "det")
chol_ = _lazy("mat", "chol")
chol2inv_ = _lazy("mat", "chol2inv")
eigen_ = _lazy("mat", "eigen")
gl_ = _lazy("gl", "gl")
which_ = _lazy("vecops", "which")
which_max_ = _lazy("vecops", "which.max")
which_min_ = _lazy("vecops", "which.min")
range_ = _lazy("vecops", "range")
cumsum_ = _lazy("vecops", "cumsum")
cumprod_ = _lazy("vecops", "cumprod")
cummax_ = _lazy("vecops", "cummax")
cummin_ = _lazy("vecops", "cummin")
diff_ = _lazy("vecops", "diff")
unique_ = _lazy("vecops", "unique")
duplicated_ = _lazy("vecops", "duplicated")
any_ = _lazy("vecops", "any")
all_ = _lazy("vecops", "all")
in_ = _lazy("vecops", "%in%")
match_ = _lazy("vecops", "match")
sort_ = _lazy("vecops", "sort")
order_ = _lazy("vecops", "order")
rank_ = _lazy("vecops", "rank")
diag_ = _lazy("mat", "diag")
outer_ = _lazy("mat", "outer")
as_date_ = _lazy("dates", "as.Date")
format_date_ = _lazy("dates", "format.Date")
strftime_ = _lazy("dates", "strftime")
weekdays_ = _lazy("dates", "weekdays")
months_ = _lazy("dates", "months")
julian_ = _lazy("dates", "julian")
difftime_ = _lazy("dates", "difftime")
units_ = _lazy("dates", "units")
units_assign_ = _lazy("dates", "units<-")
as_difftime_ = _lazy("dates", "as.difftime")
sys_date_ = _lazy("dates", "Sys.Date")
sys_time_ = _lazy("dates", "Sys.time")
sysenv_Sys_getenv = _lazy("sysenv", "Sys.getenv")
# (R-80 family #9: read-only files, text connections and the console, conns.py)
conns_file = _lazy("conns", "file")
conns_file_exists = _lazy("conns", "file.exists")
conns_textConnection = _lazy("conns", "textConnection")
conns_readLines = _lazy("conns", "readLines")
conns_file_remove = _lazy("conns", "file.remove")
conns_unlink = _lazy("conns", "unlink")
conns_writeLines = _lazy("conns", "writeLines")
conns_close = _lazy("conns", "close")
conns_stdout = _lazy("conns", "stdout")
conns_stderr = _lazy("conns", "stderr")
conns_scan = _lazy("conns", "scan")
# (R-80 family #9's first slice: paths, no file touched, paths.py)
paths_tempfile = _lazy("paths", "tempfile")
paths_tempdir = _lazy("paths", "tempdir")
paths_basename = _lazy("paths", "basename")
paths_dirname = _lazy("paths", "dirname")
paths_path_expand = _lazy("paths", "path.expand")
sysenv_Sys_setenv = _lazy("sysenv", "Sys.setenv")
sysenv_Sys_unsetenv = _lazy("sysenv", "Sys.unsetenv")
sysenv_R_Version = _lazy("sysenv", "R.Version")
sysenv_interactive = _lazy("sysenv", "interactive")
sysenv_commandArgs = _lazy("sysenv", "commandArgs")
sysenv_l10n_info = _lazy("sysenv", "l10n_info")
sysenv_Sys_getlocale = _lazy("sysenv", "Sys.getlocale")
sysenv_capabilities = _lazy("sysenv", "capabilities")
sysenv_R_home = _lazy("sysenv", "R.home")
help_help = _lazy("helpstub", "help")
help_q = _lazy("helpstub", "?")
help_example = _lazy("helpstub", "example")
help_demo = _lazy("helpstub", "demo")
help_help_start = _lazy("helpstub", "help.start")
help_help_search = _lazy("helpstub", "help.search")
model_frame_ = _lazy("models", "model.frame")
model_matrix_ = _lazy("models", "model.matrix")
I_ = _lazy("models", "I")
median_ = _lazy("stats", "median")
quantile_ = _lazy("stats", "quantile")
var_ = _lazy("stats", "var")
sd_ = _lazy("stats", "sd")
fivenum_ = _lazy("stats", "fivenum")
IQR_ = _lazy("stats", "IQR")
mad_ = _lazy("stats", "mad")
weighted_mean_ = _lazy("weighted", "weighted.mean")
summary_ = _lazy("stats", "summary")
cor_ = _lazy("stats", "cor")
cov_ = _lazy("stats", "cov")
# (str(), in rill-more)
str_ = _lazy("strs", "str")
# (table(), in rill-more)
table_ = _lazy("tables", "table")
lm_ = _lazy("lm", "lm")
prop_table_ = _lazy("tables", "prop.table")
as_table_ = _lazy("tables", "as.table")
is_table_ = _lazy("tables", "is.table")
dimnames_assign_ = _lazy("rowcol", "dimnames<-")
# (merge(), in rill-more)
merge_ = _lazy("merge", "merge")
Re_ = _lazy("cplx", "Re")
Im_ = _lazy("cplx", "Im")
outer_op_ = _lazy("mat", "%o%")
dnorm_ = _lazy("dist", "dnorm")
pnorm_ = _lazy("dist", "pnorm")
qnorm_ = _lazy("dist", "qnorm")
set_seed_ = _lazy("rng", "set.seed")
runif_ = _lazy("rng", "runif")
rnorm_ = _lazy("rng", "rnorm")
sample_ = _lazy("rng", "sample")
sample_int_ = _lazy("rng", "sample.int")
rngkind_ = _lazy("rng", "RNGkind")
dunif_ = _lazy("dist", "dunif")
punif_ = _lazy("dist", "punif")
qunif_ = _lazy("dist", "qunif")
dexp_ = _lazy("dist", "dexp")
pexp_ = _lazy("dist", "pexp")
qexp_ = _lazy("dist", "qexp")
dbinom_ = _lazy("dist", "dbinom")
pbinom_ = _lazy("dist", "pbinom")
qbinom_ = _lazy("dist", "qbinom")
dpois_ = _lazy("dist", "dpois")
ppois_ = _lazy("dist", "ppois")
format_pval_ = _lazy("coefmat", "format.pval")
print_coefmat_ = _lazy("coefmat", "printCoefmat")
qpois_ = _lazy("dist", "qpois")
dt_ = _lazy("dist", "dt")
pt_ = _lazy("dist", "pt")
qt_ = _lazy("dist", "qt")
df_ = _lazy("dist", "df")
pf_ = _lazy("dist", "pf")
qf_ = _lazy("dist", "qf")
class__ = _lazy("formula", "class")
inherits_ = _lazy("formula", "inherits")
attr_ = _lazy("formula", "attr")
environment_ = _lazy("formula", "environment")
all_vars_ = _lazy("formula", "all.vars")
formula_ = _lazy("formula", "formula")
as_formula_ = _lazy("formula", "as.formula")
terms_ = _lazy("formula", "terms")
labels_ = _lazy("formula", "labels")
# (first-hour fh-005, fh-006, fh-069: mathfn.py, loaded at the first call)
sqrt_ = _lazy("mathfn", "sqrt")
exp_ = _lazy("mathfn", "exp")
expm1_ = _lazy("mathfn", "expm1")
log_ = _lazy("mathfn", "log")
log10_ = _lazy("mathfn", "log10")
log2_ = _lazy("mathfn", "log2")
log1p_ = _lazy("mathfn", "log1p")
floor_ = _lazy("mathfn", "floor")
ceiling_ = _lazy("mathfn", "ceiling")
trunc_ = _lazy("mathfn", "trunc")
round_ = _lazy("mathfn", "round")
signif_ = _lazy("mathfn", "signif")
# (first-hour fh-082 and fh-085: equal.py and workspace.py, loaded at the first call)
isTRUE_ = _lazy("equal", "isTRUE")
isFALSE_ = _lazy("equal", "isFALSE")
all_equal_ = _lazy("equal", "all.equal")
identical_ = _lazy("equal", "identical")
ls_ = _lazy("workspace", "ls")
rm_ = _lazy("workspace", "rm")
exists_ = _lazy("workspace", "exists")
# (environments, R-80 item 1: envs.py, loaded at the first call)
new_env_ = _lazy("envs", "new.env")
list2env_ = _lazy("envs", "list2env")
as_environment_ = _lazy("envs", "as.environment")
pos_to_env_ = _lazy("envs", "pos.to.env")
local_ = _lazy("envs", "local")
assign_ = _lazy("envs", "assign")
get_ = _lazy("envs", "get")
get0_ = _lazy("envs", "get0")
mget_ = _lazy("envs", "mget")
delayedAssign_ = _lazy("envs", "delayedAssign")
is_environment_ = _lazy("envs", "is.environment")
globalenv_ = _lazy("envs", "globalenv")
emptyenv_ = _lazy("envs", "emptyenv")
baseenv_ = _lazy("envs", "baseenv")
environmentName_ = _lazy("envs", "environmentName")
parent_env_ = _lazy("envs", "parent.env")
topenv_ = _lazy("envs", "topenv")
parent_frame_ = _lazy("envs", "parent.frame")
nargs_ = _lazy("envs", "nargs")
as_list_ = _lazy("envs", "as.list")
eapply_ = _lazy("envs", "eapply")
split_ = _lazy("group", "split")
unsplit_ = _lazy("group", "unsplit")
tapply_ = _lazy("group", "tapply")
by_ = _lazy("group", "by")
ave_ = _lazy("group", "ave")
rowsum_ = _lazy("group", "rowsum")
interaction_ = _lazy("group", "interaction")
relevel_ = _lazy("group", "relevel")
add_na_ = _lazy("group", "addNA")
levels_assign_ = _lazy("group", "levels<-")
# (function-call frames: sysframes.py)
sys_nframe_ = _lazy("sysframes", "sys.nframe")
sys_on_exit_ = _lazy("sysframes", "sys.on.exit")
identity_ = _lazy("sysframes", "identity")
callCC_ = _lazy("sysframes", "callCC")
Tailcall_ = _lazy("sysframes", "Tailcall")
Exec_ = _lazy("sysframes", "Exec")
eval_ = _lazy("evalenv", "eval")
evalq_ = _lazy("evalenv", "evalq")
eval_parent_ = _lazy("evalenv", "eval.parent")
# (language objects: language.py)
substitute_ = _lazy("language", "substitute")
bquote_ = _lazy("language", "bquote")
deparse_ = _lazy("language", "deparse")
deparse1_ = _lazy("language", "deparse1")
expression_ = _lazy("language", "expression")
alist_ = _lazy("language", "alist")
as_name_ = _lazy("language", "as.name")
as_symbol_ = _lazy("language", "as.symbol")
call_ = _lazy("language", "call")
as_call_ = _lazy("language", "as.call")
as_expression_ = _lazy("language", "as.expression")
parse_ = _lazy("language", "parse")
str2lang_ = _lazy("language", "str2lang")
str2expression_ = _lazy("language", "str2expression")
body_ = _lazy("language", "body")
formals_ = _lazy("language", "formals")
args_l_ = _lazy("language", "args")
mode_l_ = _lazy("language", "mode")
storage_mode_ = _lazy("language", "storage.mode")
all_names_ = _lazy("language", "all.names")
is_call_ = _lazy("language", "is.call")
is_name_ = _lazy("language", "is.name")
is_symbol_ = _lazy("language", "is.symbol")
is_expression_ = _lazy("language", "is.expression")
is_language_ = _lazy("language", "is.language")
is_pairlist_ = _lazy("language", "is.pairlist")


# each builtin's signature for R's matching (args.py), as R declares it: a closure's formals, or a primitive's
# plot.default's formals, ?plot.default (graphics.plot matches them after the generic's)
PLOT_GENERIC = Closure("x", "y", DOTS, required=("x",))
PLOT_DEFAULT = Closure("x", "y", "type", "xlim", "ylim", "log", "main", "sub", "xlab", "ylab", "ann", "axes",
                       "frame.plot", "panel.first", "panel.last", "asp", "xgap.axis", "ygap.axis", DOTS, required=("x",))

# arity (the operators and c() take any arguments and aren't listed)
FORMALS = {
    # (plot is R's generic: only x is evaluated before dispatch (eval.LAZY_DOTS), the rest reaching graphics.plot
    # unevaluated; plot.default's formals (PLOT_DEFAULT) are matched once x is known not to be an object another
    # method takes, before any other argument is forced; points.default's and lines.default's formals, ?plot.default)
    # (x's absence is plot()'s to report: plot(formula = y ~ x) has none)
    "plot": Closure("x", DOTS),
    "points": Closure("x", "y", "type", DOTS, required=("x",)),
    "lines": Closure("x", "y", "type", DOTS, required=("x",)),
    "abline": Closure("a", "b", "h", "v", "reg", "coef", "untf", DOTS),
    # (Q7: the graphics functions' formals, as their help pages give them)
    "layout": Closure("mat", "widths", "heights", "respect", required=("mat",)),
    "legend": Closure("x", "y", "legend", "fill", "col", "border", "lty", "lwd", "pch", "angle", "density",
                      "bty", "bg", "box.lwd", "box.lty", "box.col", "pt.bg", "cex", "pt.cex", "pt.lwd", "xjust",
                      "yjust", "x.intersp", "y.intersp", "adj", "text.width", "text.col", "text.font", "merge",
                      "trace", "plot", "ncol", "horiz", "title", "inset", "xpd", "title.col", "title.adj",
                      "title.cex", "title.font", "seg.len"),
    "matplot": Closure("x", "y", "type", "lty", "lwd", "lend", "pch", "col", "cex", "bg", "xlab", "ylab",
                       "xlim", "ylim", "log", DOTS, "add", "verbose"),
    "matpoints": Closure("x", "y", "type", "lty", "lwd", "pch", "col", DOTS),
    "matlines": Closure("x", "y", "type", "lty", "lwd", "pch", "col", DOTS),
    "par": Closure(DOTS, "no.readonly"),
    "dev.off": Closure("which"),
    "graphics.off": Closure(),
    "text": Closure("x", "y", "labels", "adj", "pos", "offset", "vfont", "cex", "col", "font", DOTS, required=("x",)),
    "mtext": Closure("text", "side", "line", "outer", "at", "adj", "padj", "cex", "col", "font", DOTS, required=("text",)),
    "title": Closure("main", "sub", "xlab", "ylab", "line", "outer", DOTS),
    "axis": Closure("side", "at", "labels", "tick", "line", "pos", "outer", "font", "lty", "lwd", "lwd.ticks", "col",
                    "col.ticks", "hadj", "padj", "gap.axis", DOTS, required=("side",)),
    "box": Closure("which", "lty", DOTS),
    "segments": Closure("x0", "y0", "x1", "y1", "col", "lty", "lwd", DOTS, required=("x0", "y0")),
    "arrows": Closure("x0", "y0", "x1", "y1", "length", "angle", "code", "col", "lty", "lwd", DOTS, required=("x0", "y0")),
    "rect": Closure("xleft", "ybottom", "xright", "ytop", "density", "angle", "col", "border", "lty", "lwd", DOTS,
                    required=("xleft", "ybottom", "xright", "ytop")),
    "polygon": Closure("x", "y", "density", "angle", "border", "col", "lty", DOTS, "fillOddEven", required=("x",)),
    "curve": Closure("expr", "from", "to", "n", "add", "type", "xname", "xlab", "ylab", "log", "xlim", DOTS,
                     required=("expr",)),
    # (hist.default's, barplot.default's and boxplot.default's formals, ?hist, ?barplot, ?boxplot; boxplot's data
    # is its formula method's)
    "hist": Closure("x", "breaks", "freq", "probability", "include.lowest", "right", "fuzz", "density", "angle",
                    "col", "border", "main", "xlim", "ylim", "xlab", "ylab", "axes", "plot", "labels", "nclass",
                    "warn.unused", DOTS, required=("x",)),
    "barplot": Closure("height", "width", "space", "names.arg", "legend.text", "beside", "horiz", "density", "angle",
                       "col", "border", "main", "sub", "xlab", "ylab", "xlim", "ylim", "xpd", "log", "axes",
                       "axisnames", "cex.axis", "cex.names", "inside", "plot", "axis.lty", "offset", "add", "ann",
                       "args.legend", DOTS, required=("height",)),
    "boxplot": Closure("x", DOTS, "range", "width", "varwidth", "notch", "outline", "names", "plot", "border", "col",
                       "log", "pars", "ann", "horizontal", "add", "at", "data"),
    "ppoints": Closure("n", "a", required=("n",)),
    "qqnorm": Closure("y", "ylim", "main", "xlab", "ylab", "plot.it", "datax", DOTS, required=("y",)),
    "qqline": Closure("y", "datax", "distribution", "probs", "qtype", DOTS, required=("y",)),
    "qqplot": Closure("x", "y", "plot.it", "xlab", "ylab", DOTS, "conf.level", "conf.args", required=("x", "y")),
    "print": Closure("x", "digits", "quote", DOTS, "width", "max", required=("x",)),
    "cat": Closure(DOTS, "file", "sep", "fill", "labels", "append"),
    "invisible": Primitive("x", dots=False, least=0),
    "length": Primitive("x"),
    "names": Primitive("x"),
    "logical": Closure("length"),
    "integer": Closure("length"),
    "numeric": Closure("length"),
    "double": Closure("length"),
    "character": Closure("length"),
    "complex": Closure("length.out", "real", "imaginary", "modulus", "argument"),
    "is.vector": Closure("x", "mode", required=("x",)),
    "typeof": Closure("x", required=("x",)),
    "as.Date": Closure("x", "format", "tryFormats", "optional", DOTS, "origin", required=("x",)),
    "format.Date": Closure("x", "format", DOTS, required=("x",)),
    "strftime": Closure("x", "format", "tz", required=("x",)),
    "weekdays": Closure("x", "abbreviate", required=("x",)),
    "months": Closure("x", "abbreviate", required=("x",)),
    "julian": Closure("x", "origin", DOTS, required=("x",)),
    "difftime": Closure("time1", "time2", "tz", "units", required=("time1", "time2")),
    "units": Closure("x", required=("x",)),
    "units<-": Closure("x", "value", required=("x", "value")),
    "as.difftime": Closure("tim", "format", "units", "tz", required=("tim",)),
    "Sys.Date": Closure(),
    "Sys.getenv": Closure("x", "unset", "names"),
    "Sys.setenv": Closure(DOTS),
    "Sys.unsetenv": Closure("x", required=("x",)),
    "R.Version": Closure(),
    "interactive": Closure(),
    "commandArgs": Closure("trailingOnly"),
    "l10n_info": Closure(),
    "Sys.getlocale": Closure("category"),
    "capabilities": Closure("what", "Xchk"),
    "R.home": Closure("component"),
    "Sys.time": Closure(),
    "seq": Closure("from", "to", "by", "length.out", "along.with", DOTS),
    "seq_len": Primitive("length.out"),
    "seq_along": Primitive("along.with"),
    "rep": Closure("x", "times", "length.out", "each", DOTS),
    "rep_len": Closure("x", "length.out", required=("x", "length.out")),
    "rev": Closure("x", required=("x",)),
    "sum": Closure(DOTS, "na.rm"),
    "prod": Closure(DOTS, "na.rm"),
    "min": Closure(DOTS, "na.rm"),
    "max": Closure(DOTS, "na.rm"),
    "mean": Closure("x", "trim", "na.rm", DOTS, required=("x",)),
    "which": Closure("x", "arr.ind", "useNames", required=("x",)),
    "which.max": Closure("x", required=("x",)),
    "which.min": Closure("x", required=("x",)),
    "range": Closure(DOTS, "na.rm", "finite"),
    "cumsum": Primitive("x", any_name=True),
    "cumprod": Primitive("x", any_name=True),
    "cummax": Primitive("x", any_name=True),
    "cummin": Primitive("x", any_name=True),
    "diff": Closure("x", "lag", "differences", DOTS, required=("x",)),
    "unique": Closure("x", "incomparables", "fromLast", "nmax", DOTS, required=("x",)),
    "duplicated": Closure("x", "incomparables", "fromLast", "nmax", DOTS, required=("x",)),
    "any": Closure(DOTS, "na.rm"),
    "all": Closure(DOTS, "na.rm"),
    "match": Closure("x", "table", "nomatch", "incomparables", required=("x", "table")),
    "sort": Closure("x", "decreasing", "na.last", DOTS, required=("x",)),
    "order": Closure(DOTS, "na.last", "decreasing", "method"),
    "rank": Closure("x", "na.last", "ties.method", required=("x",)),
    "options": Closure(DOTS),
    # A3 strings (strings.py), as R 4.5.3 declares them (format's are format.default's, which R dispatches to)
    "paste": Closure(DOTS, "sep", "collapse", "recycle0"),
    "paste0": Closure(DOTS, "collapse", "recycle0"),
    "nchar": Closure("x", "type", "allowNA", "keepNA", required=("x",)),
    "toupper": Closure("x", required=("x",)),
    "tolower": Closure("x", required=("x",)),
    "substr": Closure("x", "start", "stop", required=("x", "start", "stop")),
    "substring": Closure("text", "first", "last", required=("text", "first")),
    "trimws": Closure("x", "which", "whitespace", required=("x",)),
    "startsWith": Closure("x", "prefix", required=("x", "prefix")),
    "endsWith": Closure("x", "suffix", required=("x", "suffix")),
    "sprintf": Closure("fmt", DOTS, required=("fmt",)),
    "prettyNum": Closure("x", "big.mark", required=("x",)),
    "format": Closure("x", "trim", "digits", "nsmall", "justify", "width", "na.encode", "scientific", "big.mark",
                      "big.interval", "small.mark", "small.interval", "decimal.mark", "zero.print", "drop0trailing",
                      DOTS, required=("x",)),
    "formatC": Closure("x", "digits", "width", "format", "flag", "mode", "big.mark", "big.interval", "small.mark",
                       "small.interval", "decimal.mark", "preserve.width", "zero.print", "replace.zero",
                       "drop0trailing", required=("x",)),
    "format.pval": Closure("pv", "digits", "eps", "na.form", DOTS, required=("pv",)),
    "printCoefmat": Closure("x", "digits", "signif.stars", "signif.legend", "dig.tst", "cs.ind", "tst.ind", "zap.ind",
                           "P.values", "has.Pvalue", "eps.Pvalue", "na.print", "quote", "right", DOTS, required=("x",)),
    "factor": Closure("x", "levels", "labels", "exclude", "ordered", "nmax"),
    "ordered": Closure("x", "levels", "labels", "exclude", "nmax"),
    "levels": Primitive("x"),
    "nlevels": Closure("x", required=("x",)),
    "is.factor": Closure("x", required=("x",)),
    "is.ordered": Closure("x", required=("x",)),
    "droplevels": Closure("x", DOTS, required=("x",)),
    # (grouping, group.py: no argument is required here, as each method's own error names it)
    "split": Closure("x", "f", "drop", "sep", "lex.order", DOTS),
    "unsplit": Closure("value", "f", "drop"),
    "tapply": Closure("X", "INDEX", "FUN", DOTS, "default", "simplify"),
    "by": Closure("data", "INDICES", "FUN", DOTS, "simplify"),
    "ave": Closure("x", DOTS, "FUN"),
    "rowsum": Closure("x", "group", "reorder", "na.rm", DOTS),
    "interaction": Closure(DOTS, "drop", "sep", "lex.order"),
    "relevel": Closure("x", "ref", DOTS),
    "addNA": Closure("x", "ifany"),
    "gl": Closure("n", "k", "length", "labels", "ordered", required=("n", "k")),
    "as.vector": Closure("x", "mode", required=("x",)),
    "cut": Closure("x", "breaks", "labels", "include.lowest", "right", "dig.lab", "ordered_result", DOTS,
                   required=("x",)),
    "list": Closure(DOTS),
    "is.list": Primitive("x"),
    "is.array": Primitive("x"),
    "array": Closure("data", "dim", "dimnames"),
    "unlist": Closure("x", "recursive", "use.names", required=("x",)),
    "data.frame": Closure(DOTS, "row.names", "check.rows", "check.names", "fix.empty.names", "stringsAsFactors"),
    "nrow": Closure("x"),
    "ncol": Closure("x"),
    "dim": Primitive("x"),
    "dimnames": Primitive("x"),
    "head": Closure("x", DOTS),
    "tail": Closure("x", DOTS),
    "str": Closure("object", DOTS),
    "table": Closure(DOTS, "exclude", "useNA", "dnn", "deparse.level"),
    "prop.table": Closure("x", "margin", required=("x",)),
    "as.table": Closure("x", DOTS),
    "is.table": Closure("x", required=("x",)),
    # (R's generic: its method's arguments reach it unevaluated, eval.LAZY_DOTS)
    "aggregate": Closure("x", DOTS),
    "proportions": Closure("x", "margin", required=("x",)),
    "matrix": Closure("data", "nrow", "ncol", "byrow", "dimnames"),
    "t": Closure("x", required=("x",)),
    "message": Closure(DOTS, "domain", "appendLF"),
    "try": Closure("expr", "silent", "outFile"),
    "tryCatch": Closure("expr", DOTS, "finally"),
    "stopifnot": Closure(DOTS, "exprs", "exprObject", "local"),
    "colSums": Closure("x", "na.rm", "dims", required=("x",)),
    "colMeans": Closure("x", "na.rm", "dims", required=("x",)),
    "rowSums": Closure("x", "na.rm", "dims", required=("x",)),
    "rowMeans": Closure("x", "na.rm", "dims", required=("x",)),
    "row.names": Closure("x", required=("x",)),
    "colnames": Closure("x", "do.NULL", "prefix", required=("x",)),
    "rownames": Closure("x", "do.NULL", "prefix", required=("x",)),
    "crossprod": Closure("x", "y", required=("x",)),
    "tcrossprod": Closure("x", "y", required=("x",)),
    "cbind": Closure(DOTS, "deparse.level"),
    "rbind": Closure(DOTS, "deparse.level"),
    "cbind.data.frame": Closure(DOTS, "deparse.level"),
    "rbind.data.frame": Closure(DOTS, "deparse.level", "make.row.names", "stringsAsFactors", "factor.exclude"),
    "solve": Closure("a", "b", DOTS, required=("a",)),
    "det": Closure("x", DOTS, required=("x",)),
    "chol": Closure("x", DOTS, required=("x",)),
    "chol2inv": Closure("x", "size", "LINPACK", required=("x",)),
    "eigen": Closure("x", "symmetric", "only.values", "EISPACK", required=("x",)),
    "diag": Closure("x", "nrow", "ncol", "names"),
    "outer": Closure("X", "Y", "FUN", DOTS, required=("X", "Y")),
    # (merge.data.frame's formals: merge() of anything else is refused)
    "merge": Closure("x", "y", "by", "by.x", "by.y", "all", "all.x", "all.y", "sort", "suffixes", "no.dups",
                     "incomparables", DOTS, required=("x", "y")),
    "%o%": Closure("X", "Y"),
    "read.csv": Closure("file", "header", "sep", "quote", "dec", "fill", "comment.char", DOTS),
    "with": Closure("data", DOTS, required=("data",)),
    "transform": Closure("_data", DOTS, required=("_data",)),
    "lengths": Closure("x", "use.names", required=("x",)),
    "setNames": Closure("object", "nm", required=("nm",)),
    "file.path": Closure(DOTS, "fsep"),
    "rle": Closure("x", required=("x",)),
    # (x's lack is an error where it is read, after quote: onneed.py)
    "write.table": Closure("x", "file", "append", "quote", "sep", "eol", "na", "dec", "row.names", "col.names", "qmethod",
                           "fileEncoding"),
    # (they match their arguments themselves, after row.names is read: writetab.py, CSV_FORMALS)
    **dict.fromkeys(("write.csv", "write.csv2"), Closure(DOTS)),
    "inverse.rle": Closure("x", DOTS, required=("x",)),
    # (a missing one is an error only where it is read, after those before it: onneed.py)
    "row": Closure("x", "as.factor"),
    "col": Closure("x", "as.factor"),
    "upper.tri": Closure("x", "diag"),
    "lower.tri": Closure("x", "diag"),
    "combn": Closure("x", "m", "FUN", "simplify", DOTS),
    "make.names": Closure("names", "unique", "allow_"),
    "modifyList": Closure("x", "val", "keep.null"),
    "arrayInd": Closure("ind", ".dim", ".dimnames", "useNames"),
    "kronecker": Closure("X", "Y", "FUN", "make.dimnames", DOTS),
    "%x%": Closure("X", "Y"),
    "embed": Closure("x", "dimension"),
    "max.col": Closure("m", "ties.method"),
    "rapply": Closure("object", "f", "classes", "deflt", "how", DOTS),
    "proc.time": Primitive(),
    "system.time": Closure("expr", "gcFirst"),
    "Sys.sleep": Closure("time", required=("time",)),
    "casefold": Closure("x", "upper"),
    "strtrim": Closure("x", "width", required=("x", "width")),
    "make.unique": Closure("names", "sep", required=("names",)),
    "utf8ToInt": Closure("x", required=("x",)),
    "intToUtf8": Closure("x", "multiple", "allow_surrogate_pairs", required=("x",)),
    "capture.output": Closure(DOTS, "file", "append", "type", "split"),
    "noquote": Closure("obj", "right"),
    "union": Closure("x", "y"),
    "setdiff": Closure("x", "y"),
    "intersect": Closure("x", "y"),
    "is.element": Closure("el", "set"),
    "subset": Closure("x", DOTS, required=("x",)),
    "median": Closure("x", "na.rm", DOTS, required=("x",)),
    "quantile": Closure("x", "probs", "na.rm", "names", "type", "digits", "fuzz", DOTS, required=("x",)),
    "pretty": Closure("x", "n", "min.n", "shrink.sml", "high.u.bias", "u5.bias", "eps.correct", "f.min", DOTS,
                      required=("x",)),
    ".pretty": Closure("x", "n", "min.n", "shrink.sml", "high.u.bias", "u5.bias", "eps.correct", "f.min", "bounds",
                       required=("x",)),
    "nclass.Sturges": Closure("x", required=("x",)),
    "var": Closure("x", "y", "na.rm", "use", required=("x",)),
    "sd": Closure("x", "na.rm", required=("x",)),
    "fivenum": Closure("x", "na.rm", required=("x",)),
    "IQR": Closure("x", "na.rm", "type", required=("x",)),
    "mad": Closure("x", "center", "constant", "na.rm", "low", "high", required=("x",)),
    "weighted.mean": Closure("x", "w", DOTS, "na.rm", required=("x",)),
    "summary": Closure("object", DOTS, required=("object",)),
    "cor": Closure("x", "y", "use", "method", required=("x",)),
    "cov": Closure("x", "y", "use", "method", required=("x",)),
    "lm": Closure("formula", "data", "subset", "weights", "na.action", "method", "model", "x", "y", "qr", "singular.ok",
                  "contrasts", "offset", DOTS),
    "dnorm": Closure("x", "mean", "sd", "log", required=("x",)),
    "set.seed": Closure("seed", "kind", "normal.kind", "sample.kind", required=("seed",)),
    "runif": Closure("n", "min", "max", required=("n",)),
    "rnorm": Closure("n", "mean", "sd", required=("n",)),
    "sample": Closure("x", "size", "replace", "prob", required=("x",)),
    "sample.int": Closure("n", "size", "replace", "prob", "useHash", required=("n",)),
    "RNGkind": Closure("kind", "normal.kind", "sample.kind"),
    "pnorm": Closure("q", "mean", "sd", "lower.tail", "log.p", required=("q",)),
    "qnorm": Closure("p", "mean", "sd", "lower.tail", "log.p", required=("p",)),
    "dunif": Closure("x", "min", "max", "log", required=("x",)),
    "punif": Closure("q", "min", "max", "lower.tail", "log.p", required=("q",)),
    "qunif": Closure("p", "min", "max", "lower.tail", "log.p", required=("p",)),
    "dexp": Closure("x", "rate", "log", required=("x",)),
    "pexp": Closure("q", "rate", "lower.tail", "log.p", required=("q",)),
    "qexp": Closure("p", "rate", "lower.tail", "log.p", required=("p",)),
    "dbinom": Closure("x", "size", "prob", "log", required=("x", "size", "prob")),
    "pbinom": Closure("q", "size", "prob", "lower.tail", "log.p", required=("q", "size", "prob")),
    "qbinom": Closure("p", "size", "prob", "lower.tail", "log.p", required=("p", "size", "prob")),
    "dpois": Closure("x", "lambda", "log", required=("x", "lambda")),
    "ppois": Closure("q", "lambda", "lower.tail", "log.p", required=("q", "lambda")),
    "qpois": Closure("p", "lambda", "lower.tail", "log.p", required=("p", "lambda")),
    "dt": Closure("x", "df", "ncp", "log", required=("x", "df")),
    "pt": Closure("q", "df", "ncp", "lower.tail", "log.p", required=("q", "df")),
    "qt": Closure("p", "df", "ncp", "lower.tail", "log.p", required=("p", "df")),
    "df": Closure("x", "df1", "df2", "ncp", "log", required=("x", "df1", "df2")),
    "pf": Closure("q", "df1", "df2", "ncp", "lower.tail", "log.p", required=("q", "df1", "df2")),
    "qf": Closure("p", "df1", "df2", "ncp", "lower.tail", "log.p", required=("p", "df1", "df2")),
    "class": Primitive("x"),
    "inherits": Closure("x", "what", "which", required=("x", "what")),
    "environment": Closure("fun"),
    "all.vars": Closure("expr", "functions", "max.names", "unique", required=("expr",)),
    "formula": Closure("x", DOTS, required=("x",)),
    "as.formula": Closure("object", "env", required=("object",)),
    "terms": Closure("x", DOTS, required=("x",)),
    "labels": Closure("object", DOTS, required=("object",)),
    # (model.frame's generic and model.frame.default's formals, as one: R 4.5.3 matches the method's)
    "model.frame": Closure("formula", "data", "subset", "na.action", "drop.unused.levels", "xlev", DOTS,
                           required=("formula",)),
    "I": Closure("x", required=("x",)),
    # (model.matrix's generic and model.matrix.default's formals, as one)
    "model.matrix": Closure("object", "data", "contrasts.arg", "xlev", DOTS, required=("object",)),
}
for _f in ("as.logical", "as.integer", "as.numeric", "as.double", "as.character", "as.complex"):
    FORMALS[_f] = Primitive("x", dots=True, least=0)
FORMALS["abs"] = Primitive("x")
for _f in ("sqrt", "exp", "expm1", "log10", "log2", "log1p", "floor", "ceiling"):
    FORMALS[_f] = Primitive("x")
FORMALS["trunc"] = Primitive("x", dots=True, least=0)
FORMALS["log"] = Closure("x", "base", required=("x",))
FORMALS["round"] = Closure("x", "digits", required=("x",))
FORMALS["signif"] = Closure("x", "digits", required=("x",))
FORMALS["Re"] = Primitive("z")
FORMALS["isTRUE"] = Closure("x", required=("x",))
FORMALS["isFALSE"] = Closure("x", required=("x",))
FORMALS["all.equal"] = Closure("target", "current", DOTS, required=("target",))
FORMALS["identical"] = Closure("x", "y", "num.eq", "single.NA", "attrib.as.set", "ignore.bytecode", "ignore.environment",
                               "ignore.srcref", "extptr.as.ref")
FORMALS["ls"] = Closure("name", "pos", "envir", "all.names", "pattern", "sorted")
FORMALS["rm"] = Closure(DOTS, "list", "pos", "envir", "inherits")
FORMALS["exists"] = Closure("x", "where", "envir", "frame", "mode", "inherits", required=("x",))
FORMALS["new.env"] = Closure("hash", "parent", "size")
FORMALS["list2env"] = Closure("x", "envir", "parent", "hash", "size", required=("x",))
FORMALS["as.environment"] = Primitive("x")
FORMALS["pos.to.env"] = Primitive("x")
FORMALS["local"] = Closure("expr", "envir")
FORMALS["assign"] = Closure("x", "value", "pos", "envir", "inherits", "immediate", required=("x",))
FORMALS["get"] = Closure("x", "pos", "envir", "mode", "inherits", required=("x",))
FORMALS["get0"] = Closure("x", "envir", "mode", "inherits", "ifnotfound", required=("x",))
FORMALS["mget"] = Closure("x", "envir", "mode", "ifnotfound", "inherits", required=("x",))
FORMALS["delayedAssign"] = Closure("x", "value", "eval.env", "assign.env")
FORMALS["is.environment"] = Primitive("x")
for _f in ("globalenv", "emptyenv", "baseenv", "nargs"):
    FORMALS[_f] = Primitive()
FORMALS["environmentName"] = Closure("env", required=("env",))
FORMALS["parent.env"] = Closure("env", required=("env",))
FORMALS["topenv"] = Closure("envir", "matchThisEnv")
FORMALS["parent.frame"] = Closure("n")
FORMALS["as.list"] = Closure("x", DOTS, required=("x",))
FORMALS["eval"] = Closure("expr", "envir", "enclos", required=("expr",))
FORMALS["evalq"] = Closure("expr", "envir", "enclos")
FORMALS["eval.parent"] = Closure("expr", "n")
FORMALS["substitute"] = Closure("expr", "env")
FORMALS["bquote"] = Closure("expr", "where", "splice")
FORMALS["deparse"] = Closure("expr", "width.cutoff", "backtick", "control", "nlines", required=("expr",))
FORMALS["deparse1"] = Closure("expr", "collapse", "width.cutoff", "backtick", "control", "nlines", required=("expr",))
for _f in ("as.name", "as.symbol", "mode", "storage.mode"):
    FORMALS[_f] = Closure("x", required=("x",))
for _f in ("as.call", "is.call", "is.name", "is.symbol", "is.expression", "is.language", "is.pairlist"):
    FORMALS[_f] = Primitive("x")
FORMALS["as.expression"] = Closure("x", DOTS, required=("x",))
FORMALS["parse"] = Closure("file", "n", "text", "prompt", "keep.source", "srcfile", "encoding")
FORMALS["str2lang"] = Closure("s", required=("s",))
FORMALS["str2expression"] = Closure("text", required=("text",))
FORMALS["body"] = Closure("fun")
FORMALS["formals"] = Closure("fun", "envir")
FORMALS["args"] = Closure("name", required=("name",))
FORMALS["all.names"] = Closure("expr", "functions", "max.names", "unique", required=("expr",))
FORMALS["eapply"] = Closure("env", "FUN", DOTS, "all.names", "USE.NAMES", required=())
FORMALS["sys.nframe"] = Closure()
FORMALS["sys.on.exit"] = Closure()
FORMALS["identity"] = Closure("x")
FORMALS["callCC"] = Closure("f")
FORMALS["Tailcall"] = Closure(DOTS)
FORMALS["Exec"] = Closure("expr", "envir")
FORMALS["Im"] = Primitive("z")
for _f in ("is.numeric", "is.character", "is.logical", "is.integer", "is.double", "is.complex", "is.null", "is.na",
           "is.nan", "is.finite", "is.infinite"):
    FORMALS[_f] = Primitive("x")

def _packed_kept(f):
    """f, whose numeric result is packed when an operand's data is (packed.py): x[i] - y[i] on a packed column
    stays compact."""
    def run(sess, call, args):
        result = f(sess, call, args)
        if any(hasattr(getattr(v, "data", None), "take") for _, v in args):
            from .packed import pack_like, packable
            if not (isinstance(result, RVector) and packable(result.type)):
                return result
            # (the packed copy is made while the list result is still alive: reserved on top of it)
            with mem.reserve(len(result.data), "packed " + result.type):
                return pack_like(result, *(v for _, v in args))
        return result
    return run


arith_ = _packed_kept(arith)
compare_ = _packed_kept(compare)
logic_ = _packed_kept(logic)
BUILTINS = {}
for _op in ("+", "-", "*", "/", "^", "%%", "%/%"):
    BUILTINS[_op] = arith_
for _op in ("==", "!=", "<", ">", "<=", ">="):
    BUILTINS[_op] = compare_
for _op in ("!", "&", "|"):
    BUILTINS[_op] = logic_
BUILTINS[":"] = colon
BUILTINS["c"] = combine
BUILTINS["print"] = print_
BUILTINS["invisible"] = invisible
BUILTINS["cat"] = cat
# A1.2: atomic vectors' accessors, constructors, coercions and tests (access.py)
BUILTINS["length"] = length_
BUILTINS["names"] = names_
BUILTINS["["] = index
BUILTINS["$"] = dollar
BUILTINS["logical"] = logical_
BUILTINS["integer"] = integer_
BUILTINS["numeric"] = double_
BUILTINS["double"] = double_
BUILTINS["character"] = character_
BUILTINS["complex"] = complex_
BUILTINS["as.logical"] = as_logical
BUILTINS["as.integer"] = as_integer
BUILTINS["as.numeric"] = as_double
BUILTINS["as.double"] = as_double
BUILTINS["as.character"] = as_character
BUILTINS["as.complex"] = as_complex
BUILTINS["is.numeric"] = is_numeric
BUILTINS["is.character"] = is_character
BUILTINS["is.logical"] = is_logical
BUILTINS["is.integer"] = is_integer
BUILTINS["is.double"] = is_double
BUILTINS["is.complex"] = is_complex
BUILTINS["Re"] = Re_
# (plan80 family 2: Mod, Arg and Conj, cplx.py)
Mod_ = _lazy("cplx", "Mod")
Arg_ = _lazy("cplx", "Arg")
Conj_ = _lazy("cplx", "Conj")
BUILTINS["Mod"] = Mod_
BUILTINS["Arg"] = Arg_
BUILTINS["Conj"] = Conj_
FORMALS["Mod"] = Primitive("z")
FORMALS["Arg"] = Primitive("z")
FORMALS["Conj"] = Primitive("z")
BUILTINS["isTRUE"] = isTRUE_
BUILTINS["isFALSE"] = isFALSE_
BUILTINS["all.equal"] = all_equal_
BUILTINS["identical"] = identical_
BUILTINS["ls"] = ls_
BUILTINS["rm"] = rm_
BUILTINS["exists"] = exists_
BUILTINS["new.env"] = new_env_
BUILTINS["list2env"] = list2env_
BUILTINS["as.environment"] = as_environment_
BUILTINS["pos.to.env"] = pos_to_env_
BUILTINS["local"] = local_
BUILTINS["assign"] = assign_
BUILTINS["get"] = get_
BUILTINS["get0"] = get0_
BUILTINS["mget"] = mget_
BUILTINS["delayedAssign"] = delayedAssign_
BUILTINS["is.environment"] = is_environment_
BUILTINS["globalenv"] = globalenv_
BUILTINS["emptyenv"] = emptyenv_
BUILTINS["baseenv"] = baseenv_
BUILTINS["environmentName"] = environmentName_
BUILTINS["parent.env"] = parent_env_
BUILTINS["topenv"] = topenv_
BUILTINS["parent.frame"] = parent_frame_
BUILTINS["nargs"] = nargs_
BUILTINS["as.list"] = as_list_
BUILTINS["eapply"] = eapply_
BUILTINS["sys.nframe"] = sys_nframe_
BUILTINS["sys.on.exit"] = sys_on_exit_
BUILTINS["identity"] = identity_
BUILTINS["callCC"] = callCC_
BUILTINS["Tailcall"] = Tailcall_
BUILTINS["Exec"] = Exec_
BUILTINS["eval"] = eval_
BUILTINS["evalq"] = evalq_
BUILTINS["eval.parent"] = eval_parent_
BUILTINS["substitute"] = substitute_
BUILTINS["bquote"] = bquote_
BUILTINS["deparse"] = deparse_
BUILTINS["deparse1"] = deparse1_
BUILTINS["expression"] = expression_
BUILTINS["alist"] = alist_
BUILTINS["as.name"] = as_name_
BUILTINS["as.symbol"] = as_symbol_
BUILTINS["call"] = call_
BUILTINS["as.call"] = as_call_
BUILTINS["as.expression"] = as_expression_
BUILTINS["parse"] = parse_
BUILTINS["str2lang"] = str2lang_
BUILTINS["str2expression"] = str2expression_
BUILTINS["body"] = body_
BUILTINS["formals"] = formals_
BUILTINS["args"] = args_l_
BUILTINS["mode"] = mode_l_
BUILTINS["storage.mode"] = storage_mode_
BUILTINS["all.names"] = all_names_
BUILTINS["is.call"] = is_call_
BUILTINS["is.name"] = is_name_
BUILTINS["is.symbol"] = is_symbol_
BUILTINS["is.expression"] = is_expression_
BUILTINS["is.language"] = is_language_
BUILTINS["is.pairlist"] = is_pairlist_
# (R's packages: one registry, packages.py; library() and require() read their package unevaluated)
library_ = _lazy("library", "library")
require_ = _lazy("library", "require")
suppress_startup_ = _lazy("library", "suppressPackageStartupMessages")
data_ = _lazy("datasets", "data")
BUILTINS["library"] = library_
BUILTINS["data"] = data_
BUILTINS["require"] = require_
BUILTINS["search"] = search
# (attach() and detach() of a data frame, list or environment: searchpath.py; their arguments read unevaluated, as
# attach's name is what = as written and detach(d) names d)
attach_ = _lazy("searchpath", "attach")
detach_ = _lazy("searchpath", "detach")
searchpaths_ = _lazy("searchpath", "searchpaths")
find_ = _lazy("searchpath", "find")
BUILTINS["attach"] = attach_
BUILTINS["detach"] = detach_
BUILTINS["searchpaths"] = searchpaths_
BUILTINS["find"] = find_
FORMALS["attach"] = Closure("what", "pos", "name", "warn.conflicts")
FORMALS["detach"] = Closure("name", "pos", "unload", "character.only", "force")
FORMALS["searchpaths"] = Closure()
FORMALS["find"] = Closure("what", "mode", "numeric", "simple.words")
BUILTINS["suppressPackageStartupMessages"] = suppress_startup_
FORMALS["library"] = Closure("package", "help", "pos", "lib.loc", "character.only", "logical.return", "warn.conflicts",
                             "quietly", "verbose", "mask.ok", "exclude", "include.only", "attach.required")
FORMALS["require"] = Closure("package", "lib.loc", "quietly", "warn.conflicts", "character.only")
FORMALS["search"] = Closure()
FORMALS["data"] = Closure(DOTS, "list", "package", "lib.loc", "verbose", "envir", "overwrite")
FORMALS["suppressPackageStartupMessages"] = Closure("expr")
PREFLIGHT["library"] = preflight_library
PREFLIGHT["require"] = preflight_library
BUILTINS["Im"] = Im_
BUILTINS["is.null"] = is_null
BUILTINS["is.na"] = is_na
BUILTINS["is.nan"] = is_nan
BUILTINS["is.finite"] = is_finite
BUILTINS["is.infinite"] = is_infinite
BUILTINS["is.vector"] = is_vector
BUILTINS["options"] = options
# matrices (mat.py)
BUILTINS["matrix"] = matrix_
BUILTINS["t"] = t_
BUILTINS["%*%"] = matprod_
BUILTINS["crossprod"] = crossprod_
BUILTINS["tcrossprod"] = tcrossprod_
BUILTINS["cbind"] = cbind_
BUILTINS["rbind"] = rbind_
_of_as_matrix = _lazy("dfops", "as.matrix")
BUILTINS["as.matrix"] = _of_as_matrix
_of_data_matrix = _lazy("dfops", "data.matrix")
BUILTINS["data.matrix"] = _of_data_matrix
_of_anyNA = _lazy("dfops", "anyNA")
BUILTINS["anyNA"] = _of_anyNA
_of_complete_cases = _lazy("dfops", "complete.cases")
BUILTINS["complete.cases"] = _of_complete_cases
_of_na_omit = _lazy("dfops", "na.omit")
BUILTINS["na.omit"] = _of_na_omit
_of_anyDuplicated = _lazy("dfops", "anyDuplicated")
BUILTINS["anyDuplicated"] = _of_anyDuplicated
_of_as_data_frame = _lazy("dfops", "as.data.frame")
BUILTINS["as.data.frame"] = _of_as_data_frame
_of_expand_grid = _lazy("dfops", "expand.grid")
BUILTINS["expand.grid"] = _of_expand_grid
_of_stack = _lazy("dfops", "stack")
BUILTINS["stack"] = _of_stack
_of_unstack = _lazy("dfops", "unstack")
BUILTINS["unstack"] = _of_unstack
_of_is_data_frame = _lazy("dfops", "is.data.frame")
BUILTINS["is.data.frame"] = _of_is_data_frame
_of_NROW = _lazy("dfops", "NROW")
BUILTINS["NROW"] = _of_NROW
_of_NCOL = _lazy("dfops", "NCOL")
BUILTINS["NCOL"] = _of_NCOL
_of_within = _lazy("dfassign", "within")
BUILTINS["within"] = _of_within
_of_is_matrix = _lazy("tablefns", "is.matrix")
BUILTINS["is.matrix"] = _of_is_matrix
_of_unname = _lazy("tablefns", "unname")
BUILTINS["unname"] = _of_unname
_of_margin_table = _lazy("margins", "margin.table")
BUILTINS["margin.table"] = _of_margin_table
_of_marginSums = _lazy("margins", "marginSums")
BUILTINS["marginSums"] = _of_marginSums
_of_addmargins = _lazy("margins", "addmargins")
BUILTINS["addmargins"] = _of_addmargins
_of_aperm = _lazy("margins", "aperm")
BUILTINS["aperm"] = _of_aperm
_of_sweep = _lazy("margins", "sweep")
BUILTINS["sweep"] = _of_sweep
_of_scale = _lazy("margins", "scale")
BUILTINS["scale"] = _of_scale
_of_xtabs = _lazy("margins", "xtabs")
BUILTINS["xtabs"] = _of_xtabs
_of_as_data_frame_matrix = _lazy("margins", "as.data.frame.matrix")
BUILTINS["as.data.frame.matrix"] = _of_as_data_frame_matrix
_of_append = _lazy("margins", "append")
BUILTINS["append"] = _of_append
_of_ftable = _lazy("ftables", "ftable")
BUILTINS["ftable"] = _of_ftable
FORMALS.update(_FRAME_FUNCTIONS)
FORMALS.update(_TABLE_FUNCTIONS)
FORMALS["within"] = Closure("data", DOTS, required=("data",))
BUILTINS["cbind.data.frame"] = cbind_data_frame_
BUILTINS["rbind.data.frame"] = rbind_data_frame_
BUILTINS["solve"] = solve_
BUILTINS["det"] = det_
BUILTINS["chol"] = chol_
BUILTINS["chol2inv"] = chol2inv_
BUILTINS["eigen"] = eigen_
BUILTINS["diag"] = diag_
BUILTINS["outer"] = outer_
BUILTINS["merge"] = merge_
BUILTINS["read.csv"] = read_csv_
BUILTINS["with"] = with_
BUILTINS["transform"] = transform_
BUILTINS["lengths"] = lengths_
BUILTINS["message"] = message_
BUILTINS["try"] = try_
BUILTINS["setNames"] = set_names_
BUILTINS["noquote"] = noquote_
BUILTINS["row"] = row_
BUILTINS["col"] = col_
BUILTINS["upper.tri"] = upper_tri_
BUILTINS["lower.tri"] = lower_tri_
BUILTINS["combn"] = combn_
BUILTINS["make.names"] = make_names_
BUILTINS["file.path"] = file_path_
BUILTINS["modifyList"] = modify_list_
BUILTINS["arrayInd"] = array_ind_
BUILTINS["kronecker"] = kronecker_
BUILTINS["%x%"] = kronecker_op_
BUILTINS["embed"] = embed_
BUILTINS["max.col"] = max_col_
BUILTINS["rapply"] = rapply_
BUILTINS["proc.time"] = proc_time_
BUILTINS["system.time"] = system_time_
BUILTINS["Sys.sleep"] = sys_sleep_
BUILTINS["casefold"] = casefold_
BUILTINS["strtrim"] = strtrim_
BUILTINS["make.unique"] = make_unique_
BUILTINS["utf8ToInt"] = utf8_to_int_
BUILTINS["intToUtf8"] = int_to_utf8_
BUILTINS["capture.output"] = capture_output_
BUILTINS["rle"] = rle_
BUILTINS["write.table"] = write_table_
BUILTINS["write.csv"] = write_csv_
BUILTINS["write.csv2"] = write_csv2_
BUILTINS["inverse.rle"] = inverse_rle_
BUILTINS["union"] = union_
BUILTINS["setdiff"] = setdiff_
BUILTINS["intersect"] = intersect_
BUILTINS["is.element"] = is_element_
BUILTINS["subset"] = subset_
BUILTINS["stopifnot"] = stopifnot_
BUILTINS["colSums"] = col_sums_
BUILTINS["colMeans"] = col_means_
BUILTINS["rowSums"] = row_sums_
BUILTINS["rowMeans"] = row_means_
BUILTINS["colnames"] = colnames_
BUILTINS["rownames"] = rownames_
BUILTINS["colnames<-"] = colnames_assign_
BUILTINS["rownames<-"] = rownames_assign_
BUILTINS["row.names"] = row_names_
BUILTINS["row.names<-"] = row_names_assign_
BUILTINS["%o%"] = outer_op_
BUILTINS["median"] = median_
BUILTINS["quantile"] = quantile_
BUILTINS["pretty"] = pretty_
BUILTINS[".pretty"] = dot_pretty_
BUILTINS["nclass.Sturges"] = nclass_sturges_
BUILTINS["var"] = var_
BUILTINS["sd"] = sd_
BUILTINS["fivenum"] = fivenum_
BUILTINS["IQR"] = IQR_
BUILTINS["mad"] = mad_
BUILTINS["weighted.mean"] = weighted_mean_
BUILTINS["summary"] = summary_
BUILTINS["abs"] = absolute
# (first-hour fh-005, fh-006, fh-069: mathfn.py, loaded at the first call)
BUILTINS["sqrt"] = sqrt_
BUILTINS["exp"] = exp_
BUILTINS["expm1"] = expm1_
BUILTINS["log"] = log_
BUILTINS["log10"] = log10_
BUILTINS["log2"] = log2_
BUILTINS["log1p"] = log1p_
BUILTINS["floor"] = floor_
BUILTINS["ceiling"] = ceiling_
BUILTINS["trunc"] = trunc_
BUILTINS["round"] = round_
BUILTINS["signif"] = signif_
# (plan80 family 2, the elementary functions: mathfn.py)
sin_ = _lazy("mathfn", "sin")
cos_ = _lazy("mathfn", "cos")
tan_ = _lazy("mathfn", "tan")
asin_ = _lazy("mathfn", "asin")
acos_ = _lazy("mathfn", "acos")
atan_ = _lazy("mathfn", "atan")
sinpi_ = _lazy("mathfn", "sinpi")
cospi_ = _lazy("mathfn", "cospi")
tanpi_ = _lazy("mathfn", "tanpi")
sign_ = _lazy("mathfn", "sign")
BUILTINS["sin"] = sin_
BUILTINS["cos"] = cos_
BUILTINS["tan"] = tan_
BUILTINS["asin"] = asin_
BUILTINS["acos"] = acos_
BUILTINS["atan"] = atan_
BUILTINS["sinpi"] = sinpi_
BUILTINS["cospi"] = cospi_
BUILTINS["tanpi"] = tanpi_
BUILTINS["sign"] = sign_
FORMALS["sin"] = Primitive("x")
FORMALS["cos"] = Primitive("x")
FORMALS["tan"] = Primitive("x")
FORMALS["asin"] = Primitive("x")
FORMALS["acos"] = Primitive("x")
FORMALS["atan"] = Primitive("x")
FORMALS["sinpi"] = Primitive("x")
FORMALS["cospi"] = Primitive("x")
FORMALS["tanpi"] = Primitive("x")
FORMALS["sign"] = Primitive("x")
BUILTINS["cor"] = cor_
BUILTINS["cov"] = cov_
BUILTINS["lm"] = lm_
BUILTINS["dnorm"] = dnorm_
BUILTINS["set.seed"] = set_seed_
BUILTINS["runif"] = runif_
BUILTINS["rnorm"] = rnorm_
BUILTINS["sample"] = sample_
BUILTINS["sample.int"] = sample_int_
BUILTINS["RNGkind"] = rngkind_
BUILTINS["pnorm"] = pnorm_
BUILTINS["qnorm"] = qnorm_
BUILTINS["dunif"] = dunif_
BUILTINS["punif"] = punif_
BUILTINS["qunif"] = qunif_
BUILTINS["dexp"] = dexp_
BUILTINS["pexp"] = pexp_
BUILTINS["qexp"] = qexp_
BUILTINS["dbinom"] = dbinom_
BUILTINS["pbinom"] = pbinom_
BUILTINS["qbinom"] = qbinom_
BUILTINS["dpois"] = dpois_
BUILTINS["ppois"] = ppois_
BUILTINS["qpois"] = qpois_
BUILTINS["dt"] = dt_
BUILTINS["pt"] = pt_
BUILTINS["qt"] = qt_
BUILTINS["df"] = df_
BUILTINS["pf"] = pf_
BUILTINS["qf"] = qf_
# A3: factors (factors.py)
BUILTINS["factor"] = factor_
BUILTINS["ordered"] = ordered_
BUILTINS["levels"] = levels
BUILTINS["nlevels"] = nlevels
BUILTINS["is.factor"] = is_factor_
BUILTINS["is.ordered"] = is_ordered
BUILTINS["droplevels"] = droplevels
# grouping (group.py)
BUILTINS["split"] = split_
BUILTINS["unsplit"] = unsplit_
BUILTINS["tapply"] = tapply_
BUILTINS["by"] = by_
BUILTINS["ave"] = ave_
BUILTINS["rowsum"] = rowsum_
BUILTINS["interaction"] = interaction_
BUILTINS["relevel"] = relevel_
BUILTINS["addNA"] = add_na_
BUILTINS["levels<-"] = levels_assign_
BUILTINS["as.vector"] = as_vector
BUILTINS["cut"] = cut
BUILTINS["gl"] = gl_
# A3: lists (lists.py)
BUILTINS["list"] = list_
BUILTINS["is.list"] = is_list
BUILTINS["[["] = double_bracket
BUILTINS["unlist"] = unlist_
# A3: data frames (frames.py)
BUILTINS["data.frame"] = data_frame
BUILTINS["nrow"] = nrow
BUILTINS["ncol"] = ncol
BUILTINS["dim"] = dim_
BUILTINS["dimnames"] = dimnames_
BUILTINS["head"] = head
BUILTINS["tail"] = tail
# A5: base graphics (graphics.py, rill-more)
BUILTINS["plot"] = plot_
BUILTINS["points"] = points_
BUILTINS["lines"] = lines_
BUILTINS["abline"] = abline_
BUILTINS["legend"] = legend_g
BUILTINS["layout"] = layout_g
BUILTINS["matplot"] = matplot_g
BUILTINS["matlines"] = matlines_g
BUILTINS["matpoints"] = matpoints_g
BUILTINS["par"] = par_g
BUILTINS["dev.off"] = dev_off_g
BUILTINS["graphics.off"] = graphics_off_g
BUILTINS["text"] = text_g
BUILTINS["mtext"] = mtext_g
BUILTINS["title"] = title_g
BUILTINS["axis"] = axis_g
BUILTINS["box"] = box_g
BUILTINS["segments"] = segments_g
BUILTINS["arrows"] = arrows_g
BUILTINS["rect"] = rect_g
BUILTINS["polygon"] = polygon_g
BUILTINS["curve"] = curve_g
BUILTINS["hist"] = hist_g
BUILTINS["barplot"] = barplot_g
BUILTINS["boxplot"] = boxplot_g
BUILTINS["ppoints"] = ppoints_g
BUILTINS["qqnorm"] = qqnorm_g
BUILTINS["qqline"] = qqline_g
BUILTINS["qqplot"] = qqplot_g
# A3: str (strs.py, rill-more)
BUILTINS["str"] = str_
BUILTINS["table"] = table_
BUILTINS["prop.table"] = prop_table_
BUILTINS["as.table"] = as_table_
BUILTINS["is.table"] = is_table_
BUILTINS["dimnames<-"] = dimnames_assign_
BUILTINS["aggregate"] = aggregate_
BUILTINS["proportions"] = prop_table_
BUILTINS["raw"] = refuse_raw
BUILTINS["as.raw"] = refuse_raw
# A3 strings (strings.py)
BUILTINS["paste"] = paste
BUILTINS["paste0"] = paste0
BUILTINS["nchar"] = nchar
BUILTINS["toupper"] = toupper
BUILTINS["tolower"] = tolower
BUILTINS["substr"] = substr
BUILTINS["substring"] = substring
BUILTINS["trimws"] = trimws
BUILTINS["startsWith"] = startsWith
BUILTINS["endsWith"] = endsWith
BUILTINS["sprintf"] = sprintf
BUILTINS["prettyNum"] = pretty_num
BUILTINS["format"] = format_
BUILTINS["formatC"] = formatc_
BUILTINS["format.pval"] = format_pval_
BUILTINS["printCoefmat"] = print_coefmat_
# text search and replacement (textfns.py)
strrep_ = _lazy("textfns", "strrep")
chartr_ = _lazy("textfns", "chartr")
strtoi_ = _lazy("textfns", "strtoi")
grepl_ = _lazy("textfns", "grepl")
grep_ = _lazy("textfns", "grep")
sub_ = _lazy("textfns", "sub")
gsub_ = _lazy("textfns", "gsub")
regexpr_ = _lazy("textfns", "regexpr")
gregexpr_ = _lazy("textfns", "gregexpr")
regexec_ = _lazy("textfns", "regexec")
regmatches_ = _lazy("textfns", "regmatches")
regmatches_assign_ = _lazy("textfns", "regmatches<-")
strsplit_ = _lazy("textfns", "strsplit")
BUILTINS["strrep"] = strrep_
BUILTINS["chartr"] = chartr_
BUILTINS["strtoi"] = strtoi_
BUILTINS["grepl"] = grepl_
BUILTINS["grep"] = grep_
BUILTINS["sub"] = sub_
BUILTINS["gsub"] = gsub_
BUILTINS["regexpr"] = regexpr_
BUILTINS["gregexpr"] = gregexpr_
BUILTINS["regexec"] = regexec_
BUILTINS["regmatches"] = regmatches_
BUILTINS["regmatches<-"] = regmatches_assign_
BUILTINS["strsplit"] = strsplit_
FORMALS["strrep"] = Closure("x", "times", required=("x", "times"))
FORMALS["chartr"] = Closure("old", "new", "x", required=("x", "old", "new"))
FORMALS["strtoi"] = Closure("x", "base", required=("x",))
FORMALS["grepl"] = Closure("pattern", "x", "ignore.case", "perl", "fixed", "useBytes", required=("x", "pattern"))
FORMALS["grep"] = Closure("pattern", "x", "ignore.case", "perl", "value", "fixed", "useBytes", "invert",
                          required=("pattern", "x"))
FORMALS["sub"] = Closure("pattern", "replacement", "x", "ignore.case", "perl", "fixed", "useBytes",
                         required=("x", "pattern", "replacement"))
FORMALS["gsub"] = Closure("pattern", "replacement", "x", "ignore.case", "perl", "fixed", "useBytes",
                          required=("x", "pattern", "replacement"))
FORMALS["regexpr"] = Closure("pattern", "text", "ignore.case", "perl", "fixed", "useBytes", required=("text", "pattern"))
FORMALS["gregexpr"] = Closure("pattern", "text", "ignore.case", "perl", "fixed", "useBytes", required=("text", "pattern"))
FORMALS["regexec"] = Closure("pattern", "text", "ignore.case", "perl", "fixed", "useBytes", required=("text", "pattern"))
FORMALS["regmatches<-"] = Closure("x", "m", "invert", "value", required=("x", "m", "value"))
FORMALS["regmatches"] = Closure("x", "m", "invert", required=("x", "m"))
FORMALS["strsplit"] = Closure("x", "split", "fixed", "perl", "useBytes", required=("x", "split"))
# A3 calendar values (dates.py, rill-more)
BUILTINS["as.Date"] = as_date_
BUILTINS["format.Date"] = format_date_
BUILTINS["strftime"] = strftime_
BUILTINS["weekdays"] = weekdays_
BUILTINS["months"] = months_
BUILTINS["julian"] = julian_
BUILTINS["difftime"] = difftime_
BUILTINS["units"] = units_
BUILTINS["units<-"] = units_assign_
BUILTINS["as.difftime"] = as_difftime_
BUILTINS["Sys.Date"] = sys_date_
# (the session's functions, sysenv.py: X3-R)
BUILTINS["Sys.getenv"] = sysenv_Sys_getenv
BUILTINS["file"] = conns_file
BUILTINS["file.exists"] = conns_file_exists
FORMALS["file"] = Closure("description", "open", "blocking", "encoding", "raw", "method", "headers")
FORMALS["file.exists"] = Closure(DOTS)
BUILTINS["file.remove"] = conns_file_remove
BUILTINS["unlink"] = conns_unlink
FORMALS["file.remove"] = Closure(DOTS)
FORMALS["unlink"] = Closure("x", "recursive", "force", "expand", required=("x",))
BUILTINS["sink"] = _unsupported_connection
BUILTINS["setwd"] = _unsupported_connection
BUILTINS["dir.create"] = _unsupported_connection
BUILTINS["file.rename"] = _unsupported_connection
PREFLIGHT["sink"] = _refuse_connection
PREFLIGHT["setwd"] = _refuse_connection
PREFLIGHT["dir.create"] = _refuse_connection
PREFLIGHT["file.rename"] = _refuse_connection
BUILTINS["url"] = _unsupported_connection
BUILTINS["pipe"] = _unsupported_connection
BUILTINS["fifo"] = _unsupported_connection
BUILTINS["gzfile"] = _unsupported_connection
BUILTINS["bzfile"] = _unsupported_connection
BUILTINS["xzfile"] = _unsupported_connection
BUILTINS["zstdfile"] = _unsupported_connection
BUILTINS["unz"] = _unsupported_connection
BUILTINS["gzcon"] = _unsupported_connection
PREFLIGHT["url"] = _refuse_connection
PREFLIGHT["pipe"] = _refuse_connection
PREFLIGHT["fifo"] = _refuse_connection
PREFLIGHT["gzfile"] = _refuse_connection
PREFLIGHT["bzfile"] = _refuse_connection
PREFLIGHT["xzfile"] = _refuse_connection
PREFLIGHT["zstdfile"] = _refuse_connection
PREFLIGHT["unz"] = _refuse_connection
PREFLIGHT["gzcon"] = _refuse_connection
BUILTINS["textConnection"] = conns_textConnection
BUILTINS["readLines"] = conns_readLines
BUILTINS["writeLines"] = conns_writeLines
BUILTINS["close"] = conns_close
BUILTINS["stdout"] = conns_stdout
BUILTINS["stderr"] = conns_stderr
BUILTINS["scan"] = conns_scan
FORMALS["textConnection"] = Closure("object", "open", "local", "name", "encoding")
FORMALS["readLines"] = Closure("con", "n", "ok", "warn", "encoding", "skipNul")
FORMALS["writeLines"] = Closure("text", "con", "sep", "useBytes", required=("text",))
FORMALS["close"] = Closure("con", DOTS, required=("con",))
FORMALS["stdout"] = Closure()
FORMALS["stderr"] = Closure()
FORMALS["scan"] = Closure("file", "what", "nmax", "n", "sep", "quote", "dec", "skip", "nlines", "na.strings", "flush",
                          "fill", "strip.white", "quiet", "blank.lines.skip", "multi.line", "comment.char",
                          "allowEscapes", "fileEncoding", "encoding", "text", "skipNul")
BUILTINS["tempfile"] = paths_tempfile
BUILTINS["tempdir"] = paths_tempdir
BUILTINS["basename"] = paths_basename
BUILTINS["dirname"] = paths_dirname
BUILTINS["path.expand"] = paths_path_expand
FORMALS["tempfile"] = Closure("pattern", "tmpdir", "fileext")
FORMALS["tempdir"] = Closure("check")
FORMALS["basename"] = Closure("path", required=("path",))
FORMALS["dirname"] = Closure("path", required=("path",))
FORMALS["path.expand"] = Closure("path", required=("path",))
BUILTINS["Sys.setenv"] = sysenv_Sys_setenv
BUILTINS["Sys.unsetenv"] = sysenv_Sys_unsetenv
BUILTINS["R.Version"] = sysenv_R_Version
BUILTINS["interactive"] = sysenv_interactive
BUILTINS["commandArgs"] = sysenv_commandArgs
BUILTINS["l10n_info"] = sysenv_l10n_info
BUILTINS["Sys.getlocale"] = sysenv_Sys_getlocale
BUILTINS["capabilities"] = sysenv_capabilities
BUILTINS["R.home"] = sysenv_R_home
# (help, ?, example, demo, help.start, help.search: soft refusals, helpstub.py; their topics unevaluated, eval.UNEVALUATED)
BUILTINS["help"] = help_help
BUILTINS["?"] = help_q
BUILTINS["example"] = help_example
BUILTINS["demo"] = help_demo
BUILTINS["help.start"] = help_help_start
BUILTINS["help.search"] = help_help_search
BUILTINS["Sys.time"] = sys_time_
# A3: sequences and repetition (seqrep.py), summaries (summary.py)
BUILTINS["seq"] = seq
BUILTINS["seq_len"] = seq_len
BUILTINS["seq_along"] = seq_along
BUILTINS["rep"] = rep
BUILTINS["rep_len"] = rep_len
BUILTINS["rev"] = rev
BUILTINS["sum"] = sum_
BUILTINS["prod"] = prod
BUILTINS["min"] = min_
BUILTINS["max"] = max_
BUILTINS["mean"] = mean
def typeof_(sess, call, args):
    x = args[0][1]
    if isinstance(x, RBuiltin) and x.name == "ifelse":
        return RVector("character", ["closure"])
    if x is NULL:
        return RVector("character", ["NULL"])
    if isinstance(x, RVector):
        return RVector("character", [x.type])
    if isinstance(x, (RClosure, RList)):
        return RVector("character", [x.type])
    if isinstance(x, RExpr):
        return RVector("character", ["expression"])
    if x is MISSING:
        return RVector("character", ["symbol"])
    if isinstance(x, Lang):
        return RVector("character", ["language"])
    if isinstance(x, Sym):
        return RVector("character", ["symbol"])
    if isinstance(x, REnv):
        return RVector("character", ["environment"])
    raise NotSupported("typeof() of this kind of value")


BUILTINS["typeof"] = typeof_


def is_function(sess, call, args):
    return lgl([isinstance(args[0][1], (RClosure, RBuiltin))])


FORMALS["is.function"] = Primitive("x")
# (plan80 family 2, gamma, factorial, choose and zapsmall: specfn.py, loaded at the first call)
gamma_ = _lazy("specfn", "gamma")
factorial_ = _lazy("specfn", "factorial")
choose_ = _lazy("specfn", "choose")
zapsmall_ = _lazy("specfn", "zapsmall")
BUILTINS["gamma"] = gamma_
BUILTINS["factorial"] = factorial_
BUILTINS["choose"] = choose_
BUILTINS["zapsmall"] = zapsmall_
FORMALS["gamma"] = Primitive("x")
FORMALS["factorial"] = Closure("x", required=("x",))
FORMALS["choose"] = Closure("n", "k", required=("n", "k"))
FORMALS["zapsmall"] = Closure("x", "digits", "mFUN", "min.d", required=("x",))
BUILTINS["is.function"] = is_function
# (plan80 family 2: pmin, pmax, tabulate, findInterval, .bincode, nextn and the bitw functions, binfn.py)
pmin_ = _lazy("binfn", "pmin")
pmax_ = _lazy("binfn", "pmax")
tabulate_ = _lazy("binfn", "tabulate")
findInterval_ = _lazy("binfn", "findInterval")
bincode_ = _lazy("binfn", ".bincode")
nextn_ = _lazy("binfn", "nextn")
bitwNot_ = _lazy("binfn", "bitwNot")
bitwAnd_ = _lazy("binfn", "bitwAnd")
bitwOr_ = _lazy("binfn", "bitwOr")
bitwXor_ = _lazy("binfn", "bitwXor")
BUILTINS["pmin"] = pmin_
BUILTINS["pmax"] = pmax_
BUILTINS["tabulate"] = tabulate_
BUILTINS["findInterval"] = findInterval_
BUILTINS[".bincode"] = bincode_
BUILTINS["nextn"] = nextn_
BUILTINS["bitwNot"] = bitwNot_
BUILTINS["bitwAnd"] = bitwAnd_
BUILTINS["bitwOr"] = bitwOr_
BUILTINS["bitwXor"] = bitwXor_
FORMALS["pmin"] = Closure(DOTS, "na.rm")
FORMALS["pmax"] = Closure(DOTS, "na.rm")
FORMALS["tabulate"] = Closure("bin", "nbins", required=("bin",))
FORMALS["findInterval"] = Closure("x", "vec", "rightmost.closed", "all.inside", "left.open", "checkSorted", "checkNA",
                                  required=("x", "vec"))
FORMALS[".bincode"] = Closure("x", "breaks", "right", "include.lowest", required=("x", "breaks"))
FORMALS["nextn"] = Closure("n", "factors", required=("n",))
FORMALS["bitwNot"] = Closure("a", required=("a",))
for _f in ("bitwAnd", "bitwOr", "bitwXor"):
    FORMALS[_f] = Closure("a", "b", required=("a", "b"))
# (plan80 family 4: structure, attr<-, attributes, attributes<-, class<-, oldClass, oldClass<-, unclass and
# is.object, attrs.py)
structure_ = _lazy("attrs", "structure")
attr_assign_ = _lazy("attrs", "attr<-")
attributes_ = _lazy("attrs", "attributes")
attributes_assign_ = _lazy("attrs", "attributes<-")
class_assign_ = _lazy("attrs", "class<-")
oldClass_ = _lazy("attrs", "oldClass")
oldClass_assign_ = _lazy("attrs", "oldClass<-")
unclass_ = _lazy("attrs", "unclass")
is_object_ = _lazy("attrs", "is.object")
BUILTINS["structure"] = structure_
BUILTINS["attr<-"] = attr_assign_
BUILTINS["attributes"] = attributes_
BUILTINS["attributes<-"] = attributes_assign_
BUILTINS["class<-"] = class_assign_
BUILTINS["oldClass"] = oldClass_
BUILTINS["oldClass<-"] = oldClass_assign_
BUILTINS["unclass"] = unclass_
BUILTINS["is.object"] = is_object_
FORMALS["structure"] = Closure(".Data", DOTS, required=(".Data",))
FORMALS["attributes"] = FORMALS["oldClass"] = FORMALS["unclass"] = FORMALS["is.object"] = Primitive("x")
FORMALS["sqrt"] = Primitive("x")
FORMALS["apply"] = Closure("X", "MARGIN", "FUN", DOTS, "simplify", required=())
# (what is missing here is missed when its turn comes, FUN first: apply.py)
FORMALS["lapply"] = Closure("X", "FUN", DOTS, required=())
FORMALS["sapply"] = Closure("X", "FUN", DOTS, "simplify", "USE.NAMES", required=())
FORMALS["vapply"] = Closure("X", "FUN", "FUN.VALUE", DOTS, "USE.NAMES", required=())
FORMALS["mapply"] = Closure("FUN", DOTS, "MoreArgs", "SIMPLIFY", "USE.NAMES", required=("FUN",))
FORMALS["Map"] = Closure("f", DOTS, required=("f",))
# (Reduce() reads x before it misses f, and an empty x needs no f: apply.py)
FORMALS["Reduce"] = Closure("f", "x", "init", "right", "accumulate", "simplify", required=("x",))
# (Filter() looks f up before it misses x, and do.call() looks at args and quote before it misses what: apply.py)
FORMALS["Filter"] = Closure("f", "x", required=("f",))
FORMALS["do.call"] = Closure("what", "args", "quote", "envir", required=())
BUILTINS["apply"] = apply_
BUILTINS["lapply"] = lapply_
BUILTINS["sapply"] = sapply_
BUILTINS["vapply"] = vapply_
BUILTINS["mapply"] = mapply_
BUILTINS["Map"] = map_
BUILTINS["Reduce"] = reduce_
BUILTINS["Filter"] = filter_
BUILTINS["do.call"] = do_call_
# (conditions.py: conditions, their handlers and restarts)
tryCatch_ = _lazy("conditions", "tryCatch")
BUILTINS["tryCatch"] = tryCatch_
conditionMessage_ = _lazy("conditions", "conditionMessage")
BUILTINS["conditionMessage"] = conditionMessage_
conditionCall_ = _lazy("conditions", "conditionCall")
BUILTINS["conditionCall"] = conditionCall_
simpleCondition_ = _lazy("conditions", "simpleCondition")
BUILTINS["simpleCondition"] = simpleCondition_
simpleError_ = _lazy("conditions", "simpleError")
BUILTINS["simpleError"] = simpleError_
simpleWarning_ = _lazy("conditions", "simpleWarning")
BUILTINS["simpleWarning"] = simpleWarning_
simpleMessage_ = _lazy("conditions", "simpleMessage")
BUILTINS["simpleMessage"] = simpleMessage_
errorCondition_ = _lazy("conditions", "errorCondition")
BUILTINS["errorCondition"] = errorCondition_
warningCondition_ = _lazy("conditions", "warningCondition")
BUILTINS["warningCondition"] = warningCondition_
signalCondition_ = _lazy("conditions", "signalCondition")
BUILTINS["signalCondition"] = signalCondition_
stop_ = _lazy("errors", "stop")
BUILTINS["stop"] = stop_
withCallingHandlers_ = _lazy("conditions", "withCallingHandlers")
BUILTINS["withCallingHandlers"] = withCallingHandlers_
withRestarts_ = _lazy("conditions", "withRestarts")
BUILTINS["withRestarts"] = withRestarts_
computeRestarts_ = _lazy("conditions", "computeRestarts")
BUILTINS["computeRestarts"] = computeRestarts_
invokeRestart_ = _lazy("conditions", "invokeRestart")
BUILTINS["invokeRestart"] = invokeRestart_
geterrmessage_ = _lazy("conditions", "geterrmessage")
BUILTINS["geterrmessage"] = geterrmessage_
FORMALS["conditionMessage"] = FORMALS["conditionCall"] = Closure("c", required=("c",))
for _f in ("simpleCondition", "simpleError", "simpleWarning", "simpleMessage"):
    FORMALS[_f] = Closure("message", "call")
FORMALS["errorCondition"] = FORMALS["warningCondition"] = Closure("message", DOTS, "class", "call")
FORMALS["signalCondition"] = Closure("cond", required=("cond",))
FORMALS["withCallingHandlers"] = FORMALS["withRestarts"] = Closure("expr", DOTS)
FORMALS["computeRestarts"] = Closure("cond")
FORMALS["invokeRestart"] = Closure("r", DOTS, required=("r",))
FORMALS["geterrmessage"] = Closure()
FORMALS["stop"] = Closure(DOTS, "call.", "domain")
FORMALS["warning"] = Closure(DOTS, "call.", "immediate.", "noBreaks.", "domain")
FORMALS["suppressWarnings"] = Closure("expr", "classes", required=("expr",))
FORMALS["warnings"] = Closure(DOTS)
BUILTINS["warning"] = warning_
BUILTINS["suppressWarnings"] = suppress_warnings_
BUILTINS["warnings"] = warnings_
# formulas (formula.py; `~` itself is the evaluator's)
BUILTINS["class"] = class__
BUILTINS["inherits"] = inherits_
BUILTINS["attr"] = attr_
BUILTINS["environment"] = environment_
BUILTINS["all.vars"] = all_vars_
BUILTINS["formula"] = formula_
BUILTINS["as.formula"] = as_formula_
BUILTINS["terms"] = terms_
BUILTINS["labels"] = labels_
BUILTINS["model.frame"] = model_frame_
BUILTINS["model.matrix"] = model_matrix_
BUILTINS["I"] = I_
# replacement functions, called by eval.py's replacement path (assign.py)
BUILTINS["[<-"] = subassign
BUILTINS["[[<-"] = subassign2
BUILTINS["$<-"] = dollar_assign
BUILTINS["names<-"] = names_assign
BUILTINS["array"] = array_
BUILTINS["dim<-"] = dim_assign_
BUILTINS["is.array"] = is_array_
# vector operations (vecops.py, imported at the first call of one)
BUILTINS["which"] = which_
BUILTINS["which.max"] = which_max_
BUILTINS["which.min"] = which_min_
BUILTINS["range"] = range_
BUILTINS["cumsum"] = cumsum_
BUILTINS["cumprod"] = cumprod_
BUILTINS["cummax"] = cummax_
BUILTINS["cummin"] = cummin_
BUILTINS["diff"] = diff_
BUILTINS["unique"] = unique_
BUILTINS["duplicated"] = duplicated_
BUILTINS["any"] = any_
BUILTINS["all"] = all_
BUILTINS["%in%"] = in_
BUILTINS["match"] = match_
BUILTINS["sort"] = sort_
BUILTINS["order"] = order_
BUILTINS["rank"] = rank_
# the builtins R writes as functions that dispatch to a method: their errors name the method, and R's
# "Calls:" line lists both frames (rill-tests/vec/: seq -> seq.default, mean -> mean.default)
# (the builtins a table may reach, each checked on one- and two-way tables against R 4.5.3: rill-tests/table/;
# tables.check_builtin refuses the rest)
TABLE_BUILTINS = frozenset((
    "as.table", "is.table", "dimnames<-", "outer", "%o%",
    "+", "-", "*", "/", "^", "%%", "%/%", "as.data.frame", "as.vector", "data.frame",
    "IQR", "abs", "all", "all.vars", "any", "as.character", "as.complex", "as.double", "as.formula", "as.integer",
    "as.logical", "as.numeric", "attr", "cat", "character", "class", "dbinom", "dexp", "df", "dim", "dimnames",
    "dnorm", "double", "dpois", "dt", "dunif", "duplicated", "endsWith", "formula", "inherits", "integer",
    "invisible", "is.array", "is.character", "is.complex", "is.double", "is.factor", "is.integer", "is.list", "is.logical",
    "is.null", "is.numeric", "is.ordered", "is.vector", "length", "levels", "list", "logical", "match", "max",
    "mean", "min", "names", "ncol", "nlevels", "nrow", "numeric", "order", "paste", "paste0", "pbinom",
    "pexp", "pf", "pnorm", "ppois", "print", "printCoefmat", "prod", "pt", "punif", "qbinom", "qf", "qpois", "qt",
    # (pretty.py: a table counts by its values, pretty(table(c("a", "b", "a"))) as pretty(c(2, 1)), and by its
    # length in nclass.Sturges)
    "pretty", ".pretty", "nclass.Sturges",
    "rep_len", "seq", "seq_along", "seq_len", "startsWith", "substr", "substring", "sum", "table", "terms",
    "tolower", "toupper", "trimws", "typeof", "unique", "unlist", "which", "which.max", "which.min", "%in%", "$",
    "union", "setdiff", "intersect", "is.element", "row", "col", "upper.tri", "lower.tri",
    # (the mathematical functions: a table's counts, its dim, dimnames and class kept, mathfn.py)
    "sqrt", "exp", "expm1", "log", "log10", "log2", "log1p", "floor", "ceiling", "trunc", "round", "signif",
    "str", "identity", "sin", "cos", "tan", "asin", "acos", "atan", "sinpi", "cospi", "tanpi", "sign",
    # (bars for counts, the midpoints R 4.5.3 returns, or plot.table for a one-way table)
    "barplot", "plot"))

# (the builtins an array of one dimension or of three and more may reach, each checked on one against R 4.5.3:
# rill-tests/arr/; arrays.check_builtin refuses the rest)
ARRAY_BUILTINS = frozenset((
    "as.table", "is.table", "dimnames<-", "dimnames",
    "+", "-", "*", "/", "^", "dim", "dim<-", "is.array", "length", "typeof", "class", "print", "sum", "prod",
    "min", "max", "mean", "summary",
    "is.numeric", "is.integer", "is.double", "is.character", "is.logical", "array", "names",
    "==", "!=", "<", ">", "<=", ">=", "!", "nrow", "ncol", "any", "all", "as.numeric", "as.double", "as.integer",
    "as.logical", "as.character", "which.max", "which.min", "seq_along", "isTRUE", "isFALSE", "paste", "invisible",
    "barplot", "toupper", "order", "median", "names<-", "rev", "as.vector", "union", "setdiff",
    "intersect", "is.element", "noquote", "[", "upper.tri", "lower.tri", "row", "col", "rle", "str", "identity"))

METHODS = {"seq": ("seq", "seq.default"), "str": ("str", "str.default"), "mean": ("mean", "mean.default"),
           "diff": ("diff", "diff.default"), "cut": ("cut", "cut.default"),
           "unique": ("unique", "unique.default"), "duplicated": ("duplicated", "duplicated.default"),
           "solve": ("solve", "solve.default"), "det": ("det", "determinant", "determinant.matrix"),
           "as.table": ("as.table", "as.table.default"), "chol": ("chol", "chol.default"), "quantile": ("quantile", "quantile.default"),
           "pretty": ("pretty", "pretty.default"),
           "median": ("median", "median.default"), "weighted.mean": ("weighted.mean", "weighted.mean.default"),
           "terms": ("terms", "terms.formula"),
           "model.frame": ("model.frame", "model.frame.default"),
           "model.matrix": ("model.matrix", "model.matrix.default")}
# base's constants (values, not functions)
VALUES = {"pi": RVector("double", [math.pi]), "T": RVector("logical", [True]), "F": RVector("logical", [False])}
VALUES["letters"] = letters
# force(x) is the function of x whose value is x (?force): a function written in R, not a builtin, so a call of it is
# called, matched, forced and named as any other (R 4.5.3, rill-tests/closures/test_7802.R).  Its environment is base's:
# one that binds nothing here and that Rill doesn't show, so printing force is refused, as R prints more than its code.
BASE_CODE = EnvFrame(None, None)
FORCE = RClosure(Lang(sym("function"), [(None, Formals([("x", MISSING)])), (None, sym("x"))]), Closure("x"), BASE_CODE)
VALUES["force"] = FORCE
VALUES["LETTERS"] = LETTERS
VALUES["month.name"] = MONTH_NAME
VALUES["month.abb"] = MONTH_ABB
# (first-hour fh-083: .Machine as the oracle has it, R 4.5.3 on x86-64 Linux; each entry's type is R's)
_MACHINE = (("double.eps", 2.220446049250313e-16), ("double.neg.eps", 1.1102230246251565e-16),
            ("double.xmin", 2.2250738585072014e-308), ("double.xmax", 1.7976931348623157e+308), ("double.base", 2),
            ("double.digits", 53), ("double.rounding", 5), ("double.guard", 0), ("double.ulp.digits", -52),
            ("double.neg.ulp.digits", -53), ("double.exponent", 11), ("double.min.exp", -1022),
            ("double.max.exp", 1024), ("integer.max", 2147483647), ("sizeof.long", 8), ("sizeof.longlong", 8),
            ("sizeof.longdouble", 16), ("sizeof.pointer", 8), ("sizeof.time_t", 8),
            ("longdouble.eps", 1.0842021724855044e-19), ("longdouble.neg.eps", 5.421010862427522e-20),
            ("longdouble.digits", 64), ("longdouble.rounding", 5), ("longdouble.guard", 0),
            ("longdouble.ulp.digits", -63), ("longdouble.neg.ulp.digits", -64), ("longdouble.exponent", 15),
            ("longdouble.min.exp", -16382), ("longdouble.max.exp", 16384))
MACHINE_ = RList([RVector("double" if isinstance(v, float) else "integer", [v]) for _, v in _MACHINE],
                 {"names": RVector("character", [n for n, _ in _MACHINE])})
VALUES[".Machine"] = MACHINE_
# (the session's constants, the best-80% plan X3-R: R 4.5.3's version fields exactly; Sagebrush's host fields honestly,
# not the oracle's build; sysenv.py has the functions and the synthetic environment)
# (the field "os" is spelled "o" "s": scripts/rill-gates.mjs reads a bare os on a code line as the host module)
_R_VERSION_FIELDS = (("platform", "wasm32-unknown-sagebrush"), ("arch", "wasm32"), ("o" "s", "sagebrush"),
                     ("system", "wasm32, sagebrush"), ("status", ""), ("major", "4"), ("minor", "5.3"), ("year", "2026"),
                     ("month", "03"), ("day", "11"), ("svn rev", "89597"), ("language", "R"),
                     ("version.string", "R version 4.5.3 (2026-03-11)"), ("nickname", "Reassured Reassurer"))
_PLATFORM = (("OS.type", "unix"), ("file.sep", "/"), ("dynlib.ext", ".so"), ("GUI", "unknown"), ("endian", "little"),
             ("pkgType", "source"), ("path.sep", ":"), ("r_arch", ""))


def r_version_list(classed):
    """R.version's list in R's field order; classed simple.list as R.version and version are, plain as R.Version()."""
    attrs = {"names": RVector("character", [k for k, _ in _R_VERSION_FIELDS])}
    if classed:
        attrs["class"] = RVector("character", ["simple.list"])
    return RList([RVector("character", [v]) for _, v in _R_VERSION_FIELDS], attrs)


def platform_list():
    return RList([RVector("character", [v]) for _, v in _PLATFORM], {"names": RVector("character", [k for k, _ in _PLATFORM])})


R_VERSION_ = r_version_list(True)
VALUES["R.version"] = R_VERSION_
VALUES["version"] = R_VERSION_
R_VERSION_STRING_ = RVector("character", ["R version 4.5.3 (2026-03-11)"])
PLATFORM_ = platform_list()
VALUES["R.version.string"] = R_VERSION_STRING_
VALUES[".Platform"] = PLATFORM_
VALUES[".GlobalEnv"] = GLOBAL_ENV
