"""matlab.net.QueryParameter, the names and values of a URL's query, and matlab.net.ArrayFormat, how a value of several
elements is written there.  Nothing here uses the network: a query is only made, read and written as text.

The rules are those of the pages of the two classes and of QueryParameter's string and char.  Where the pages leave the
text of a value open (logicals, datetimes, numbers that the short form of string rounds, text in a JSON array), string and char refuse; the parameter itself can be made, changed and displayed.
"""
import re as _re

import _matlab as _m
import numpy as np
from _matlab import Cell, Char, Str, StrArr, ValueObj, _err, _istext, _text
from _matlab_fn import bs, overload

_CLASS = "matlab.net.QueryParameter"
_FORMATS = ("csv", "json", "php", "repeating")


def _refuse(what):
    return _err("%s: %s is not supported in Sagebrush." % (_CLASS, what))


def _no_member(name, cls):
    return _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, cls), "MATLAB:noSuchMethodOrField")


class ArrayFormat(ValueObj):
    """a member of the enumeration matlab.net.ArrayFormat"""
    __slots__ = ("name", "a", "shape")
    mclass = "matlab.net.ArrayFormat"
    methods = ("char", "string")

    def __init__(self, name):
        self.name, self.shape = name, (1, 1)
        self.a = np.array([float(_FORMATS.index(name))])

    def copy(self):
        return self

    def _like(self, items, shape):
        if tuple(shape) != (1, 1):
            raise _err("Arrays of matlab.net.ArrayFormat values are not supported in Sagebrush.")
        return self

    def convert(self, v):
        raise _err("Arrays of matlab.net.ArrayFormat values are not supported in Sagebrush.")

    def join(self, vals, dim):
        return self.convert(vals)

    def brief(self, in_cell):
        return "[%s]" % self.name if in_cell else self.name

    def blocks(self):
        return ["  ArrayFormat enumeration"], ["    " + self.name], True

    def getprop(self, name):
        raise _no_member(name, self.mclass)

    def setprop(self, name, v):
        raise _no_member(name, self.mclass)

    def equal(self, other, nan_equal):
        return type(other) is ArrayFormat and other.name == self.name

    def operator(self, name, a, b):
        if name in ("eq", "ne") and type(a) is ArrayFormat and type(b) is ArrayFormat:
            return (a.name == b.name) == (name == "eq")
        raise _err("Operator '%s' on matlab.net.ArrayFormat values is not supported in Sagebrush." % name)


@bs("matlab.net.ArrayFormat.csv")
def csv_():
    """matlab.net.ArrayFormat.csv: the values with commas between them"""
    return ArrayFormat("csv")


@bs("matlab.net.ArrayFormat.json")
def json_():
    """matlab.net.ArrayFormat.json: the values as a JSON array"""
    return ArrayFormat("json")


@bs("matlab.net.ArrayFormat.php")
def php_():
    """matlab.net.ArrayFormat.php: a parameter for each value, brackets after its name"""
    return ArrayFormat("php")


@bs("matlab.net.ArrayFormat.repeating")
def repeating_():
    """matlab.net.ArrayFormat.repeating: a parameter for each value"""
    return ArrayFormat("repeating")


class _One:
    """one parameter, never changed: its name (text), its value as it was given, and its format"""
    __slots__ = ("name", "value", "fmt")

    def __init__(self, name, value, fmt):
        self.name, self.value, self.fmt = name, value, fmt


class QueryParameter(ValueObj):
    """a parameter of a query, or an array of them: a, the _One of each, column-major"""
    __slots__ = ("a", "shape")
    mclass = _CLASS
    methods = ("char", "string")

    def __init__(self, items, shape):
        self.a = np.empty(len(items), dtype=object)
        for k, x in enumerate(items):
            self.a[k] = x
        self.shape = _m._canon_dims(shape)

    def _like(self, items, shape):
        return QueryParameter(list(items), shape)

    def copy(self):
        return QueryParameter(list(self.a), self.shape)

    def empty(self):
        return QueryParameter([], (0, 0))

    def convert(self, v):
        if type(v) is QueryParameter:
            return v
        raise _err("Conversion to %s from %s is not possible." % (_CLASS, _m.class_(v)), "MATLAB:invalidConversion")

    def set_paren(self, args, v):
        # (through a cell array of the parameters, whose gaps are then visible)
        c = _m._assign_paren_any(Cell(list(self.a), self.shape), args, Cell(list(self.convert(v).a), v.shape))
        if any(type(x) is not _One for x in c.a):
            raise _refuse("an array with gaps: assign its elements in order")
        return QueryParameter(c.a, c.shape)

    def _props(self):
        x = self.a[0]
        return {"Name": Str(x.name), "Value": x.value, "Format": ArrayFormat(x.fmt)}

    def brief(self, in_cell):
        t = "%s %s" % (_m._dimstr(self.shape), _CLASS)
        return t if in_cell and len(self.a) != 1 else "[%s]" % t

    def blocks(self):
        names = ["Name", "Value", "Format"]
        if len(self.a) == 1:
            return ["  QueryParameter with properties:"], [_m._struct_fields_text(self._props(), names)], True
        kind = "array" if len(self.a) else "empty QueryParameter array"
        head = "  %s %s with properties:" % (_m._dimstr(self.shape), kind if not len(self.a) else "QueryParameter " + kind)
        return [head], ["\n".join("    " + n for n in names)], True

    def getprop(self, name):
        if name not in ("Name", "Value", "Format"):
            raise _no_member(name, _CLASS)
        if len(self.a) != 1:
            raise _refuse("q.%s of an array of %d parameters (index one first, q(1).%s)" % (name, len(self.a), name))
        return _m.cp(self._props()[name])

    def setprop(self, name, v):
        if name not in ("Name", "Value", "Format"):
            raise _no_member(name, _CLASS)
        if len(self.a) != 1:
            raise _err("%s: assign to one element's property, q(k).%s = v." % (_CLASS, name))
        x = self.a[0]
        if name == "Format":
            if type(v) is not ArrayFormat:
                raise _err("%s: Format must be a matlab.net.ArrayFormat value." % _CLASS)
            y = _One(x.name, x.value, v.name)
        else:
            y = _One(_name(v), x.value, x.fmt) if name == "Name" else _One(x.name, _value(v), x.fmt)
        return QueryParameter([y], (1, 1))

    def equal(self, other, nan_equal):
        return type(other) is QueryParameter and self.shape == other.shape and all(
            x.name == y.name and x.fmt == y.fmt and _m._isequal2(x.value, y.value, nan_equal) for x, y in zip(self.a, other.a))

    def operator(self, name, a, b):
        raise _err("Operator '%s' on %s values is not supported in Sagebrush." % (name, _CLASS))


# ---- names and values


def _one_text(v):
    """v as a Python string if it is one string or a character row (or ''), else None"""
    if type(v) is Str:
        return v.s
    if type(v) is Char:
        d = _m._dims(v)
        return v.text() if len(d) == 2 and (d[0] == 1 or d == (0, 0)) else None
    return None


def _name(v):
    s = _one_text(v)
    if s is None:
        raise _err("%s: a parameter's name must be a string scalar or a character vector." % _CLASS)
    if not s:
        raise _refuse("an empty name")
    return s


def _is_vector(v):
    return sum(n != 1 for n in _m._dims(v)) <= 1


def _simple(v):
    """whether v is of a class the page names for values: real numbers, logicals, datetimes and text"""
    if getattr(v, "mclass", None) == "datetime":
        if np.any(v.missing()):
            raise _err("%s: a value must not be NaT." % _CLASS)
        return True
    if _istext(v) or type(v) in (Str, StrArr):
        return True
    return _m._isnumlike(v) and type(v) is not _m.Sparse and _m._arr(v).dtype.kind != "c"


def _value(v):
    """v, if a parameter can have it as its value"""
    if type(v) is Cell:
        for x in v.a:
            if not _simple(x) or (_one_text(x) is None if type(x) is Char else _m._numel(x) != 1):
                raise _err("%s: each element of a cell array must be a real scalar, a logical, a datetime or a character vector." % _CLASS)
    elif not _simple(v):
        raise _err("%s: a value must be real numbers, logicals, datetimes, text, or a cell vector of these; other classes are not "
                   "supported in Sagebrush." % _CLASS)
    if _m._numel(v) and (len(_m._dims(v)) > 2 if type(v) is Char else not _is_vector(v)):
        raise _err("%s: a value with more than one dimension is not supported, except a character array." % _CLASS)
    return _m.cp(v)


# ---- text to parameters


def _decoded(s):
    """percent-encoded UTF-8 (and + for a space) as text"""
    out = bytearray()
    i = 0
    while i < len(s):
        c = s[i]
        if c == "%":
            h = s[i + 1:i + 3]
            if not _re.match(r"[0-9A-Fa-f]{2}\Z", h):
                raise _refuse("a '%' without two hexadecimal digits after it in a query")
            out.append(int(h, 16))
            i += 3
        else:
            out.extend(b" " if c == "+" else _utf8(c))
            i += 1
    try:
        return bytes(out).decode("utf-8")
    except UnicodeDecodeError:
        raise _refuse("a query whose encoded bytes are not UTF-8") from None


def _parsed(s, fmt):
    s = s[1:] if s.startswith("?") else s
    out = []
    for part in s.split("&"):
        if part.count("=") != 1:
            raise _refuse("a query with a part that isn't name=value, with one '=',")
        n, v = part.split("=")
        out.append(_One(_name(Str(_decoded(n))), Str(_decoded(v)), fmt))
    return out


@bs("matlab.net.QueryParameter")
def queryparameter_(*args):
    """matlab.net.QueryParameter(name, value, ...), (struct) or (query): the parameters of a query, with a
    matlab.net.ArrayFormat as the last input to choose how values of several elements are written"""
    args = list(args)
    fmt = args.pop().name if args and type(args[-1]) is ArrayFormat else "csv"
    if not args:
        raise _refuse("a parameter without a name and a value")
    if len(args) == 1:
        s = args[0]
        if type(s) is _m.Struct:
            if len(s.a) != 1 or not s.fields:
                raise _refuse("a structure other than one with fields, 1-by-1,")
            out = [_One(f, _value(s.a[0][f]), fmt) for f in s.fields]
        else:
            q = _one_text(s)
            if q is None:
                raise _err("%s: one input must be a structure or a query, a string scalar or a character vector." % _CLASS)
            out = _parsed(q, fmt)
    elif len(args) % 2:
        raise _err("%s: the inputs must be pairs of a name and a value, and then a matlab.net.ArrayFormat value if any." % _CLASS)
    else:
        out = [_One(_name(n), _value(v), fmt) for n, v in zip(args[::2], args[1::2])]
    return QueryParameter(out, (1, len(out)))


# ---- parameters to text

# (what RFC 3986, section 3.4, lets stand in a query, without the characters that a query's reading takes for something
# else: & and = between parameters, + for a space, % for a byte)
_KEPT = frozenset("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~!$'()*,;:@/?")


def _utf8(s):
    try:
        return s.encode("utf-8")
    except UnicodeEncodeError:
        raise _refuse("text with half a surrogate pair") from None


def _encoded(s):
    return "".join(c if c in _KEPT else "+" if c == " " else "".join("%%%02X" % b for b in _utf8(c)) for c in s)


def _number(x, single):
    """a number's text: string's, where that is the number itself in plain decimals"""
    t = _m._num2str_g(x)
    if not _re.match(r"-?[0-9]+(\.[0-9]+)?\Z", t) or (float(np.float32(float(t))) if single else float(t)) != x:
        raise _refuse("the text of a number that isn't a plain decimal of about five digits (give its text, as num2str or sprintf write it)")
    return t


def _texts(v):
    """the texts of a value's elements, each with whether it is a number"""
    if type(v) is Cell:
        return [t for x in v.a for t in (_texts(x) if _m._numel(x) else [("", False)])]
    if type(v) is Char:
        rows = v.rows()
        if len(rows) > 1 and any(r.endswith(" ") for r in rows):
            raise _refuse("the text of a character array whose rows end in spaces (give a cell array or strings)")
        return [(r, False) for r in rows]
    if type(v) in (Str, StrArr):
        s = [v.s] if type(v) is Str else list(v.a)
        if None in s:
            raise _refuse("the text of a missing string")
        return [(t, False) for t in s]
    if isinstance(v, ValueObj):
        raise _refuse("the text of a datetime (give its text, as string or char write it)")
    a = _m._arr(v)
    if a.dtype.kind == "b":
        raise _refuse("the text of a logical (give 'true' and 'false', or 1 and 0)")
    return [(_number(float(x), a.dtype == np.float32), True) for x in a.reshape(-1)]


def _written(p):
    """one parameter as it stands in a query"""
    name, v = _encoded(p.name), p.value
    if _m._numel(v) == 0:
        return name + "="
    texts = _texts(v)
    if any("=" in t for t, _ in texts):
        raise _refuse("writing a value with '=' in it")
    parts = [_encoded(t) for t, _ in texts]
    if type(v) is not Cell and len(parts) == 1:
        return "%s=%s" % (name, parts[0])
    if p.fmt == "json":
        if not all(number for _, number in texts):
            raise _refuse("text in a JSON array (whether it is quoted)")
        return "%s=[%s]" % (name, ",".join(parts))
    if p.fmt == "csv":
        if len(parts) > 1 and any("," in t for t, _ in texts):
            raise _refuse("a comma in one of several values with commas between them")
        return "%s=%s" % (name, ",".join(parts))
    return "&".join(["%s%s=%s" % (name, "[]" if p.fmt == "php" else "", t) for t in parts])


def _as_text(x):
    if type(x) is ArrayFormat:
        return x.name
    s = "&".join([_written(p) for p in x.a])
    # (a query's reading takes a ? at its start for the mark before the query: one that begins a name is encoded)
    return "%3F" + s[1:] if s.startswith("?") else s


@overload(ArrayFormat, "string")
@overload(QueryParameter, "string")
def string_(nargout, x, *more):
    """string(q): the query that the parameters are, encoded, with & between them"""
    if more or type(x) not in (ArrayFormat, QueryParameter):
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    return Str(_as_text(x))


@overload(ArrayFormat, "char")
@overload(QueryParameter, "char")
def char_(nargout, x, *more):
    """char(q): string(q) as a character vector"""
    if more or type(x) not in (ArrayFormat, QueryParameter):
        raise _err("Several inputs to char with a %s value among them are not supported in Sagebrush." % _m.class_(x))
    return Char(_as_text(x))
