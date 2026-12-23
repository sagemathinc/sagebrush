"""The rarer forms of builtins Rill's start carries (design/rill.md §6): a first-use module, so that a first program
doesn't pay for them.  Counts and lengths given as strings, complex numbers or lists, the errors of integer() and
its kin, complex(), the unusual subscripts of [[, and stop() with anything but plain strings.  R 4.5.3's results
(rill-tests/access/, rill-tests/list/, rill-tests/errfmt/)."""

import math

from . import mem
from .access import _arg, _parse_number
from .eval import NotSupported, RError, _stop_error, plain_error
from .lists import _element, _match_name, _only_names, names_of
from .values import NULL, Lang, RBuiltin, RClosure, REnv, RList, RVector, Sym, cplx_of, has_class


def real_part(sess, z, call=None):
    """A complex number as a double: None for NA or NaN in either part, the imaginary part dropped with R's warning
    (R 4.5.3: rep(1, 2+1i) warns, rep(1, complex(real = 2, imaginary = NaN)) is an NA count)."""
    if z is None or z != z:
        return None
    if z.imag != 0:
        sess.warn("imaginary parts discarded in coercion", call)
    return z.real


def framed(e, call):
    """An error in a builtin R writes as a closure, its own frame on R's "Calls:" line: f -> integer (R 4.5.3)."""
    name = getattr(call.fn, "name", None)
    if name is not None:
        e.frames = (name,)
    return e


def first_number(sess, v, call=None):
    """v's first element as R reads a count: a double, or None for NA, NaN, no element, or anything that isn't an
    atomic vector (a list too, R 4.5.3: rep(1:2, each = list(2)) is 1 2).  A string is read as as.numeric() reads
    it; the coercion warnings are under call."""
    if not isinstance(v, RVector) or not v.data:
        return None
    e = v.data[0]
    if v.type == "character":
        e = _parse_number(e)
        if e is False:
            sess.warn("NAs introduced by coercion", call)
            return None
    elif v.type == "complex":
        e = real_part(sess, e, call)
    return None if e is None or e != e else e


# (R's longest vector, 2^52 elements, R 4.5.3)
LONGEST = 2 ** 52


def length_arg(sess, v, call):
    """A constructor's length: one number (a string is read as one), at least 0, with R 4.5.3's errors: integer("x")
    is "vector size cannot be NA/NaN" after the coercion warning, integer(NA) "invalid 'length' argument"."""
    if isinstance(v, RVector) and len(v.data) == 1 and v.type in ("integer", "double", "character"):
        if v.type == "integer" and v.data[0] is None:
            raise framed(RError("vector size cannot be NA", call), call)
        e = first_number(sess, v, call)
        if e is None:
            raise framed(RError("vector size cannot be NA/NaN", call), call)
        if math.isinf(e):
            raise framed(RError("vector size cannot be infinite", call), call)
        if e > LONGEST:
            raise framed(RError("vector size specified is too large", call), call)
        if e > -1:
            return int(e)  # (truncated toward zero: numeric(-0.5) is numeric(0), R 4.5.3)
    raise framed(RError("invalid 'length' argument", call), call)


def _complex_length(sess, v, call):
    """complex()'s length.out: the first element as an integer (R 4.5.3: complex(c(2, 9)) has 2 elements,
    complex(TRUE) 1), NA past the integer range, with R's warning; "invalid length" for NA, none or a negative."""
    e = first_number(sess, v, call)
    if e is not None and not -2147483648 < e < 2147483648:
        sess.warn("NAs introduced by coercion to integer range", call)
        e = None
    if e is None or e <= -1:
        raise framed(RError("invalid length", call), call)
    return int(e)


def _polar_length(sess, v, parts, call):
    """complex()'s length with a modulus or argument: the largest of length.out's elements and the parts' lengths, as
    max() has them (R 4.5.3: complex(length.out = c(2, 3), modulus = 1) has 3), strings compared as strings."""
    sizes = [1 if p is None else 0 if p is NULL else len(p.data) if isinstance(p, (RVector, RList)) else 1 for p in parts]
    if v is None or v is NULL:
        return max(sizes)
    if isinstance(v, (RList, Sym)) or isinstance(v, RVector) and v.type == "complex":
        raise plain_error("invalid 'type' (%s) of argument" % ("symbol" if isinstance(v, Sym) else
                                                               "list" if isinstance(v, RList) else "complex"))
    if not isinstance(v, RVector) or has_class(v, "factor"):
        raise NotSupported("complex(length.out =) of this kind of value")
    if any(e is None or e != e for e in v.data):
        raise plain_error("invalid 'length.out' value")
    if v.type != "character":
        n = max([float(e) for e in v.data] + sizes)
    else:
        n = first_number(sess, RVector("character", [max(v.data + [str(k) for k in sizes])]), call)
    if n is None or math.isinf(n) or not -1 < n <= LONGEST:
        raise plain_error("invalid 'length.out' value")
    return int(n)


def complex_(sess, call, args):
    out_len = _arg(args, "length.out", None)
    polar = _arg(args, "modulus", None) is not None or _arg(args, "argument", None) is not None
    pairs = (("modulus", 1.0), ("argument", 0.0)) if polar else (("real", 0.0), ("imaginary", 0.0))
    given = [_arg(args, formal, None) for formal, _ in pairs]
    if any(isinstance(v, (Sym, Lang)) for v in given):
        raise NotSupported("complex() of a name or call")
    if polar:
        n = _polar_length(sess, out_len, given, call)
        for v in given:
            # (each part is repeated to the length, the modulus first, then used as numbers: R 4.5.3)
            if v is NULL and n:
                raise plain_error("cannot replicate NULL to a non-zero length")
            if isinstance(v, (RBuiltin, RClosure, REnv)):
                raise plain_error("attempt to replicate non-vector")
        if any(isinstance(v, RList) or isinstance(v, RVector) and v.type == "character" for v in given):
            raise plain_error("non-numeric argument to binary operator")
    else:
        n0 = 0 if out_len is None else _complex_length(sess, out_len, call)
    for v in given:
        if v is not None and (not isinstance(v, RVector) or v.type in ("character", "complex")):
            raise NotSupported("complex() with character or complex parts")
    if not polar:
        n = max([n0] + [len(v.data) for v in given if v is not None])
    # (the result and both parts as doubles: the whole peak, before either part is converted: §8.5)
    with mem.reserve(n, "complex", (n, "double"), (n, "double")):
        # (an empty modulus or argument is NA, an empty real or imaginary part 0: R 4.5.3)
        parts = [[default] if v is None else _doubles(v) if v.data else [None if polar else default]
                 for v, (_, default) in zip(given, pairs)]
        out = []
        for k in range(n):
            a, b = parts[0][k % len(parts[0])], parts[1][k % len(parts[1])]
            if polar and (a is None and b is not None and not math.isfinite(b) or
                          b is None and a is not None and math.isinf(a)):
                out.append(complex(math.nan, math.nan))
            elif (a is None and b is None) or (polar and (a is None or b is None)):
                out.append(None)
            elif a is None or b is None:
                # (one part missing is kept: R 4.5.3, Im(complex(real = NA, imaginary = 1)) is 1)
                out.append(cplx_of(a, b))
            elif polar:
                c, s = (math.cos(b), math.sin(b)) if math.isfinite(b) else (math.nan, math.nan)
                # (the modulus as a complex number times cos + i sin, R 4.5.3: complex(modulus = -1) is -1+0i, not -1-0i)
                out.append(complex(a * c - 0.0 * s, a * s + 0.0 * c))
            else:
                out.append(complex(a, b))
        return RVector("complex", out)


def _doubles(v):
    return [None if e is None else float(e) for e in v.data]


# ---------------------------------------------------------------- [[

def element(x, i, call, exact):
    """x[[i]] for a vector or list and any i its start form (lists.double_bracket) doesn't answer."""
    is_list = isinstance(x, RList)
    if x.attrs and "class" in x.attrs and (i is NULL or isinstance(i, RVector) and not i.data):
        # (a Date's or factor's method has its own header)
        raise NotSupported("[[ with this subscript")
    if i is NULL or isinstance(i, RVector) and not i.data:
        raise RError("attempt to select less than one element in get1index", call)
    if not isinstance(i, RVector):
        raise NotSupported("[[ with this subscript")
    if len(i.data) > 1:
        # (an error on an atomic vector whatever they are, R 4.5.3; on a list, R's recursive indexing: refused)
        if is_list or x.attrs and "class" in x.attrs:
            raise NotSupported("[[ with several subscripts")
        raise RError("attempt to select more than one element in vectorIndex", call)
    if is_list:
        cls = x.attrs.get("class") if x.attrs else None
        # (eigen()'s list has no [[ method of its own: its element comes out plain, R 4.5.3)
        if not (cls is not None and set(x.attrs) == {"names", "class"} and list(cls.data) == ["eigen"]):
            _only_names(x, "[[", simple_list=True)
    elif x.attrs and not set(x.attrs) <= {"names", "dim", "dimnames"}:
        # (a vector's summary, class summaryDefault and table, has no [[ method of its own: its element comes out
        # plain, R 4.5.3)
        cls = x.attrs.get("class")
        if cls is not None and cls.data[-1] == "difftime" and "dim" not in x.attrs:
            from .dates import _unclassed
            x = _unclassed(x)
        elif not (set(x.attrs) == {"names", "class"} and cls is not None and list(cls.data) in (["summaryDefault", "table"], ["table"])):
            raise NotSupported("[[ on a vector with attributes other than names")
    elif x.attrs and "dim" in x.attrs and i.type == "character" and len(x.attrs["dim"].data) == 1:
        # (an array of one extent is read by its dimnames in R)
        raise NotSupported("[[ by name on an array")
    n = len(x.data)
    e = i.data[0]
    if i.type == "logical" and e is None:
        # (a bare NA: NULL from a list, an error from an atomic vector, R 4.5.3)
        if is_list:
            return NULL
        raise RError("subscript out of bounds", call)
    if i.type == "logical":
        # (TRUE is position 1 and FALSE position 0, as an integer: R 4.5.3)
        i = RVector("integer", [int(e)])
        e = i.data[0]
    if i.type in ("integer", "double"):
        if e is None or (i.type == "double" and e != e):
            if is_list:
                return NULL
            raise RError("subscript out of bounds", call)
        if e == math.inf:
            # (past the end, R 4.5.3: NULL from a list, unlike x[[length(x) + 1]])
            if is_list:
                return NULL
            raise RError("subscript out of bounds", call)
        k = 0 if e == -math.inf else int(e)  # (toward zero: 1.9 is 1)
        if k < 0 or e == -math.inf:
            # (a negative subscript leaves the other of two elements, R 4.5.3; anything else is an error)
            if n == 2 and -2 <= k < 0:
                return _element(x, 2 + k)
            if i.type == "double":
                raise RError("invalid negative subscript in get1index <real>", call)
            raise RError("attempt to select %s than one element in integerOneIndex" % ("more" if n > 1 else "less"), call)
        if k == 0:
            where = "integerOneIndex" if i.type == "integer" else "get1index <real>"
            raise RError("attempt to select less than one element in %s" % where, call)
        if k > n:
            raise RError("subscript out of bounds", call)
        return _element(x, k - 1)
    if i.type == "character":
        if e is None:
            # (NA names nothing, not even an NA name, R 4.5.3)
            if is_list:
                return NULL
            raise RError("subscript out of bounds", call)
        names = names_of(x)
        pos = _match_name(names.data if names is not None else [], e, exact)
        if pos is None:
            if is_list:
                return NULL
            raise RError("subscript out of bounds", call)
        return _element(x, pos)
    if i.type == "complex":
        raise RError("invalid subscript type 'complex'", call)
    raise NotSupported("[[ with a %s subscript" % i.type)


# ---------------------------------------------------------------- stop

def stop_error(sess, call, args):
    """The error of stop(...) with any atomic arguments, call. or domain."""
    from .strings import CHAR_BYTES, _as_chars
    show_call, parts, domain = True, [], None
    for name, v in args:
        if name == "call.":
            show_call = _stop_flag(v)
        elif name == "domain":
            domain = v
        elif isinstance(v, RVector):
            parts.append(v)
        elif v is NULL:
            parts.append(RVector("character", []))
        else:
            raise NotSupported("stop with arguments other than atomic vectors")
    # (with nothing to say, domain isn't read)
    untranslated = bool(parts) and _untranslated(domain, any(p.data for p in parts))
    with mem.reserve(sum(len(v) for v in parts), "character", extra_bytes=sum(mem.text_extra(v) for v in parts)):
        if untranslated:
            # (domain = NA: each argument as one string, a vector's as the call that makes it, R 4.5.3)
            text = [_one_string(_as_chars(v, "stop()")) for v in parts]
        else:
            text = ["NA" if s is None else s for v in parts for s in _as_chars(v, "stop()")]
        with mem.reserve(1, "character", extra_bytes=CHAR_BYTES * sum(len(s) for s in text)):
            return _stop_error(sess, call, "".join(text), show_call)


def _untranslated(v, some):
    """Whether stop's domain is NA, which leaves the message untranslated; an error for one that is neither NULL, NA nor
    a string, where the message has some text (R 4.5.3)."""
    if v is None or v is NULL:
        return False
    if not isinstance(v, RVector) or v.attrs and set(v.attrs) != {"names"}:
        raise NotSupported("stop(domain =) of this kind of value")
    if len(v.data) != 1:
        raise plain_error("'length = %d' in coercion to 'logical(1)'" % len(v.data) if v.data else
                          "missing value where TRUE/FALSE needed")
    e = v.data[0]
    if e is None or e != e:
        return True
    if v.type != "character" and some:
        raise plain_error("invalid 'domain' value")
    return False


def _one_string(data):
    from .fmt import deparse_constant
    if len(data) == 1:
        return "NA" if data[0] is None else data[0]
    if not data:
        return "character(0)"
    lines, line = [], "c("
    for k, e in enumerate(data):
        line += ("NA" if e is None else deparse_constant(RVector("character", [e]))) + (", " if k < len(data) - 1 else ")")
        if len(line) > 500 and k < len(data) - 1:
            # (a line of R's deparse ends once it is past 500 characters)
            lines.append(line)
            line = ""
    return "\n".join([*lines, line])


def _stop_flag(v):
    """stop's call.: its first element as a logical, TRUE for an NA, no element or a string that isn't one (R 4.5.3)."""
    if isinstance(v, (Sym, Lang)):
        raise NotSupported("stop(call. =) of a name or call")
    if not isinstance(v, RVector) or not v.data or v.data[0] is None:
        return True
    e = v.data[0]
    if v.type == "character":
        return e not in ("FALSE", "F", "false", "False")
    return bool(e != 0)


ENTRIES = {"complex": complex_}
