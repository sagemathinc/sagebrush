"""matlab.net.URI (its query is files_queryparameter.py's), and the form-encoding of query values that webread uses too
(_matlab_fn/system_web.py).

The parts of an address and the characters each may hold are RFC 3986's (section 3 and appendix A).  What the classes'
pages leave open is refused, not guessed: the text of a logical value or of a number whose digits depend on the
conversion, IPv6 hosts, reading a property that isn't set, and the display of a URI."""

import re

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Str, StrArr, Struct, _err, _istext, _text
from _matlab_fn import bs, files_queryparameter as _q, overload

_UNRESERVED = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
_USERINFO = _UNRESERVED + "!$&'()*+,;=:"
_HOST = _UNRESERVED + "!$&'()*+,;="
_PCHAR = _USERINFO + "@"
_FRAGMENT = _PCHAR + "/?"
FORMATS = ("csv", "json", "repeating", "php")


def encode(text, keep=_UNRESERVED):
    """text with every character outside keep as the %XX of its UTF-8 bytes"""
    try:
        return "".join([c if c in keep else "".join(["%%%02X" % b for b in c.encode("utf-8")]) for c in text])
    except UnicodeEncodeError:
        raise _err("The text of an address has a character that UTF-8 can't encode.") from None


def decode(text, plus=False):
    """the characters of percent-encoded text"""
    if plus:
        text = text.replace("+", " ")
    if "%" not in text:
        return text
    if re.search("%(?![0-9A-Fa-f]{2})", text):
        raise _err("A '%' in encoded text must be followed by two hexadecimal digits.")
    parts = re.split("((?:%[0-9A-Fa-f]{2})+)", text)
    try:
        return "".join([bytes([int(h, 16) for h in p[1:].split("%")]).decode("utf-8") if i % 2 else p for i, p in enumerate(parts)])
    except UnicodeDecodeError:
        raise _err("The percent-encoded bytes are not UTF-8 text.") from None


# ------------------------------------------------------------------ query values as text

def _number(x, whole):
    """a real number's text, where every conversion MATLAB has gives the same digits"""
    if whole:
        return "%d" % int(x)
    f = float(x)
    if f == f and abs(f) < 1e15 and f == int(f):
        return "%d" % int(f)
    s = "%.5g" % f
    if f == f and abs(f) != float("inf") and "e" not in s and type(x)(float(s)) == x:
        return s
    raise _err("Sagebrush doesn't convert %r to text in a query: the documentation doesn't say how many digits it has. "
               "Convert it first, for example with num2str or sprintf." % f)


def _elements(v, strings):
    """a query value's elements as text, whether it is a list of values, and whether they are numbers"""
    t = type(v)
    if t is Char:
        d = _m._dims(v)
        if 0 in d:
            return [""], False, False
        if len(d) > 2:
            raise _err("A query value must be a scalar, a vector or a character array.")
        rows = v.rows()
        if len(rows) > 1 and any(r.endswith(" ") for r in rows):
            raise _err("Sagebrush doesn't encode the rows of a character array that end with spaces: whether they count isn't "
                       "documented. Use a cell array of character vectors.")
        return rows, len(rows) > 1, False
    if t is Str or t is StrArr:
        items = [v.s] if t is Str else list(v.a)
        if None in items:
            raise _err("A query value can't be a missing string.")
        if t is StrArr:
            _vector(v)
            if items and not strings:
                raise _err("A query value can't be a string array with several elements. Use a cell array of character vectors.")
        return items or [""], len(items) > 1, False
    if t is Cell:
        _vector(v)
        out = []
        number = False
        for e in v.a:
            if type(e) is Cell:
                raise _err("An element of a query value's cell array must be a scalar or a character vector.")
            texts, many, num = _elements(e, strings)
            if many or type(e) is not Char and _m._numel(e) != 1:
                raise _err("An element of a query value's cell array must be a scalar or a character vector.")
            out += texts
            number = number or num
        # (one element in a cell array is a list of one)
        return (out, True, number and all(type(e) is not Char and type(e) is not Str for e in v.a)) if out else ([""], False, False)
    if isinstance(v, _m.ValueObj) and v.mclass == "datetime":
        _vector(v)
        if not np.isfinite(v.a).all():
            raise _err("A query value can't be NaT or an infinite datetime.")
        if re.search("[zZxXVO]", re.sub("'[^']*'", "", v.format_())):
            raise _err("Datetime formats with a time zone or offset are not supported in Sagebrush.")
        return list(v.texts()) or [""], len(v.a) > 1, False
    if t is _m.Sparse or not _m._isnumlike(v):
        raise _err("A query value must be text, a number, a logical or datetime value, or a cell array of them.")
    a = _m._arr(v)
    if a.dtype.kind == "c":
        raise _err("A query value must be real.")
    if a.size == 0:
        return [""], False, False
    _vector(v)
    if a.dtype.kind == "b":
        raise _err("Sagebrush doesn't convert logical values to text in a query: the documentation doesn't say which text they "
                   "have. Give the text the web service expects, for example 'true' or '1'.")
    return [_number(x, a.dtype.kind in "iu") for x in a.reshape(-1)], a.size > 1, True


def _vector(v):
    d = _m._dims(v)
    if len(d) > 2 or d[0] > 1 and d[1] > 1:
        raise _err("A query value must be a scalar or a vector: matrices are not supported.")


def pair(name, value, fmt="csv", strings=True):
    """one query parameter, encoded: the forms of a list of values are ArrayFormat's page's"""
    texts, many, number = _elements(value, strings)
    n = _form(name)
    items = [_form(x) for x in texts]
    if not many:
        return n + "=" + items[0]
    if fmt == "csv":
        return n + "=" + ",".join(items)
    if fmt == "json":
        if not number:
            raise _err("The array format 'json' is supported in Sagebrush for numbers only: how text is quoted isn't documented.")
        return n + "=[" + ",".join(items) + "]"
    return "&".join([n + ("[]=" if fmt == "php" else "=") + x for x in items])


def _form(text):
    return encode(text).replace("%20", "+")


def name_text(v, what="query parameter"):
    if not _istext(v) or type(v) is Str and v.s is None or type(v) is Char and _m._dims(v)[0] > 1:
        raise _err("The name of a %s must be a character vector or a string scalar." % what)
    return _text(v)


# ------------------------------------------------------------------ classes

def _no(what):
    raise _err("%s is not supported in Sagebrush." % what)


class _Net(_m.ValueObj):
    """what the three classes share: no joining, assignment by index or operators unless a class has them"""
    __slots__ = ()

    def set_paren(self, args, v):
        _no("Assigning to elements of a %s object" % self.mclass)

    set_braces = set_paren

    def braces(self, args):
        raise _err("Brace indexing is not supported for variables of this type.")

    def delete(self, args):
        _no("Deleting elements of a %s object" % self.mclass)

    def empty(self):
        _no("Assigning to elements of a %s object" % self.mclass)

    def join(self, vals, dim):
        _no("An array of %s objects" % self.mclass)

    def operator(self, name, a, b):
        _no("The operator '%s' for a %s object" % (name, self.mclass))

    def missing_prop(self, name):
        return _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, self.mclass), "MATLAB:noSuchMethodOrField")

    def paren(self, args):
        for a in args:
            if a is not _m.COLON and not (_m._isnumlike(a) and _m._numel(a) == 1 and _m._scalar(a) == 1):
                raise _err("Index exceeds the number of array elements. Index must not exceed 1.", "MATLAB:badsubscript")
        return self


def format_name(v):
    if type(v) is not _q.ArrayFormat:
        raise _err("The format must be a matlab.net.ArrayFormat value.")
    return v.name


def parse_query(text):
    """an encoded query's parameters (QueryParameter's page: split at '&', '+' a space, UTF-8 bytes as %XX)"""
    text = text[1:] if text.startswith("?") else text
    out = []
    for part in text.split("&") if text else ():
        n, eq, v = part.partition("=")
        if not eq:
            _no("A query with a part that has no '='")
        out.append([decode(n, True), Str(decode(v, True)), "csv"])
    return out


def _parameters(q):
    """a query's [name, value, format] lists as a QueryParameter"""
    return _q.QueryParameter([_q._One(*x) for x in q], (1, len(q)))


def _lists(q):
    return [[x.name, x.value, x.fmt] for x in q.a]


def _pairs(args, fmt):
    if len(args) % 2:
        raise _err("Each query name needs a value.")
    return [[name_text(args[i]), args[i + 1], fmt] for i in range(0, len(args), 2)]


_PROPS = ("Scheme", "UserInfo", "Host", "Port", "Path", "Query", "Fragment")
_ENCODED = ("EncodedAuthority", "EncodedPath", "EncodedQuery", "EncodedURI")


class URI(_Net):
    """an address: p holds the parts that are set (Path a list of decoded segments, Query a list as QueryParameter's)"""
    __slots__ = ("p",)
    mclass = "matlab.net.URI"
    shape = (1, 1)

    def __init__(self, p):
        self.p = p

    def copy(self):
        return URI({k: [list(x) for x in v] if k == "Query" else list(v) if k == "Path" else v for k, v in self.p.items()})

    def blocks(self):
        raise _err("The display of a URI is not supported in Sagebrush: its documentation doesn't show it. disp(string(uri)) shows the address.")

    def brief(self, in_cell):
        return "1×1 " + self.mclass if in_cell else "[1×1 %s]" % self.mclass

    def equal(self, other, nan_equal):
        return type(other) is URI and self.encoded() == other.encoded()

    def segments(self):
        s = self.p.get("Path")
        # (after a scheme, host, user or port the path starts with '/': its first segment is empty)
        if s and s[0] and any(k in self.p for k in ("Scheme", "UserInfo", "Host", "Port")):
            return [""] + s
        return s

    def path(self):
        return "/".join([encode(s, _PCHAR) for s in self.segments() or ()])

    def authority(self):
        p = self.p
        return ((encode(p["UserInfo"], _USERINFO) + "@" if "UserInfo" in p else "") + encode(p.get("Host", ""), _HOST)
                + (":%d" % p["Port"] if "Port" in p else ""))

    def encoded(self):
        p = self.p
        a = "//" + self.authority() if any(k in p for k in ("UserInfo", "Host", "Port")) else ""
        return ((encode(p["Scheme"], _UNRESERVED + "+") + ":" if "Scheme" in p else "") + a + self.path()
                + ("?" + _q._as_text(_parameters(p["Query"])) if p.get("Query") else "")
                + ("#" + encode(p["Fragment"], _FRAGMENT) if "Fragment" in p else ""))

    def getprop(self, name):
        p = self.p
        if name == "Absolute":
            return _m._box(np.array([["Scheme" in p]]))
        if name == "EncodedURI":
            return Str(self.encoded())
        if name == "EncodedPath":
            return Str(self.path())
        if name not in _PROPS + _ENCODED:
            raise self.missing_prop(name)
        there = any(k in p for k in ("UserInfo", "Host", "Port")) if name == "EncodedAuthority" else bool(p.get("Query")) if name == "EncodedQuery" else name in p
        if not there:
            raise _err("Reading the property %s of a URI that has none is not supported in Sagebrush: its value isn't documented." % name)
        if name == "EncodedAuthority":
            return Str(self.authority())
        if name == "EncodedQuery":
            return Str(_q._as_text(_parameters(p["Query"])))
        if name == "Port":
            return _m._box(np.array([[p["Port"]]], dtype=np.uint16))
        if name == "Path":
            s = self.segments()
            return _m._strarr(list(s), (1, len(s)))
        if name == "Query":
            return _parameters(p["Query"])
        return Str(p[name])

    def setprop(self, name, v):
        p = self.p
        if name == "Absolute":
            raise _err("The property Absolute of a URI is read-only.")
        if name not in _PROPS + _ENCODED:
            raise self.missing_prop(name)
        clear = type(v) not in (URI,) and _m._numel(v) == 0 or type(v) is Str and v.s == ""
        if name == "EncodedURI":
            if clear:
                self.p = {}
            else:
                self.p = parse(name_text(v, "URI"), True)
        elif name == "EncodedAuthority":
            new = {} if clear else _authority(name_text(v, "host"), True)
            for k in ("UserInfo", "Host", "Port"):
                p.pop(k, None)
            p.update(new)
        elif clear:
            p.pop(name.replace("Encoded", ""), None)
        elif name == "EncodedPath":
            p["Path"] = _path(name_text(v, "path"), True)
        elif name == "EncodedQuery" or name == "Query":
            if type(v) is _q.QueryParameter and name == "Query":
                p["Query"] = _lists(v)
            else:
                p["Query"] = parse_query(name_text(v, "query"))
        elif name == "Port":
            p["Port"] = _port(v)
        elif name == "Path":
            p["Path"] = _path_value(v)
        else:
            t = name_text(v, "property %s" % name)
            if name == "Host":
                _host(t)
            p[name] = t
        return self


def _port(v):
    if _istext(v):
        t = _text(v)
        n = int(t) if re.match("[0-9]{1,5}\\Z", t) else -1
    else:
        n = _m._scalar(v) if _m._isnumlike(v) and _m._numel(v) == 1 and _m._arr(v).dtype.kind != "c" else -1
    if not 0 <= n <= 65535 or n != int(n):
        raise _err("The port of a URI must be a whole number from 0 to 65535.")
    return int(n)


def _host(t):
    if ":" in t or "[" in t or "]" in t:
        _no("An IPv6 address as a URI's host")


def _path(text, literal):
    return [decode(s) if literal else s for s in text.split("/")]


def _path_value(v):
    if type(v) is Cell or type(v) is StrArr:
        _vector(v)
        items = [name_text(e, "path segment") for e in v.a] if type(v) is Cell else list(v.a)
        if None in items or any("/" in s for s in items):
            _no("A '/' or a missing string inside a segment of a URI's path")
        return items
    t = name_text(v, "path")
    if any(c in t for c in "%?#"):
        _no("A URI's path in one text with '%', '?' or '#' (set it as a cell array of its segments, or set EncodedPath)")
    return _path(t, False)


def _authority(text, literal):
    out = {}
    user, at, rest = text.rpartition("@")
    take = decode if literal else (lambda s: s)
    if at and user:
        out["UserInfo"] = take(user)
    if rest.startswith("["):
        _host(rest)
    host, colon, port = rest.partition(":")
    _host(port)
    if host:
        out["Host"] = take(host)
    if port:
        out["Port"] = _port(Char(port))
    return out


def parse(text, literal):
    """a URI reference's parts, as RFC 3986 (sections 3 and 4.1) divides it"""
    out = {}
    rest, hash_, fragment = text.partition("#")
    rest, mark, query = rest.partition("?")
    m = re.match("([A-Za-z][A-Za-z0-9+.-]*):", rest)
    if m:
        if not rest[m.end():].startswith("/"):
            _no("A URI with a scheme and no '/' after it")
        out["Scheme"] = m.group(1)
        rest = rest[m.end():]
    if rest.startswith("//"):
        a, slash, path = rest[2:].partition("/")
        out.update(_authority(a, literal))
        rest = slash + path
    if rest:
        out["Path"] = _path(rest, literal)
    if query:
        # (an encoded query always: Query's own rule)
        out["Query"] = parse_query(query)
    if fragment:
        out["Fragment"] = decode(fragment) if literal else fragment
    return out


@bs("matlab.net.URI")
def uri_(*args):
    """an address from its text, with query parameters"""
    args = list(args)
    fmt = "csv"
    base = 2 if len(args) > 1 and type(args[1]) is _q.QueryParameter else 1
    fixed = base + (1 if any(type(a) is _q.ArrayFormat for a in args[-2:]) else 0)
    # (names and values come in pairs: a last 'literal' beside them is the option, in a pair it is a value)
    literal = len(args) > fixed and (len(args) - fixed) % 2 == 1 and _istext(args[-1]) and _text(args[-1]) == "literal"
    if literal:
        args.pop()
    if args and type(args[-1]) is _q.ArrayFormat:
        fmt = args.pop().name
    if not args:
        return URI({})
    if type(args[0]) is URI:
        if len(args) > 1:
            raise _err("A URI object must be the only argument of matlab.net.URI.")
        return args[0].copy()
    u = parse(name_text(args[0], "URI"), literal)
    q = u.get("Query", [])
    rest = args[1:]
    if rest and type(rest[0]) is _q.QueryParameter:
        q = q + _lists(rest[0])
        rest = rest[1:]
    q = q + _pairs(rest, fmt)
    if q:
        u["Query"] = q
    return URI(u)


def _encoded_of(args, name):
    if len(args) != 1:
        raise _err("%s takes one %s object here." % (name, args[0].mclass if isinstance(args[0], _m.ValueObj) else "URI"))
    return args[0].encoded()


overload(URI, "string")(lambda nargout, *args: Str(_encoded_of(args, "string")))
overload(URI, "char")(lambda nargout, *args: Char(_encoded_of(args, "char")))
