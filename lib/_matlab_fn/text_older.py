"""Older text functions: strmatch, str2mat, regexptranslate, native2unicode, unicode2native, symvar, inline and what
belongs to it (argnames, formula, vectorize), convertContainedStringsToChars, namedargs2cell.  The rules are those of the
functions' documentation pages; where a page leaves something open, the function refuses in words."""

import re as _re

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Str, StrArr, Struct, _err, _istext
from _matlab_fn import bi, bs, overload


def _word(v, who, what):
    """a character row or string scalar as a Python string"""
    if type(v) is Str and v.s is not None:
        return v.s
    if type(v) is Char and (v.a.size == 0 or len(_m._dims(v)) == 2 and _m._dims(v)[0] == 1):
        return v.text()
    raise _err("%s: %s must be a character vector or string scalar." % (who, what))


def _inputs(args, least, most):
    if len(args) < least:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) > most:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")


# ---- containers of text


def _contained(v):
    t = type(v)
    if t is Str:
        return Char(v.s or "")
    if t is StrArr:
        return Cell([Char(s or "") for s in v.a], v.shape)
    if t is Cell:
        return Cell([_contained(e) for e in v.a], v.shape)
    if t is Struct:
        return Struct([{k: _contained(e) for k, e in d.items()} for d in v.a], v.shape, list(v.fields))
    return _m.cp(v)


@bi("convertContainedStringsToChars")
def convertcontained_(nargout, *args):
    """each string array, at any depth of cell arrays and structures, as a character vector or a cell array of them"""
    _inputs(args, 1, len(args))
    if nargout > len(args):
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    out = [_contained(a) for a in args[:max(1, nargout)]]
    return out[0] if nargout <= 1 else out


@bs("namedargs2cell")
def namedargs2cell_(s):
    """the fields of a scalar structure as a row cell array: name, value, name, value, ..."""
    if type(s) is not Struct or _m._numel(s) != 1:
        raise _err("namedargs2cell: the input must be a scalar structure.")
    items = [x for k in s.fields for x in (Char(k), _m.cp(s.a[0][k]))]
    return Cell(items, (1, len(items)))


@bs("str2mat")
def str2mat_(*texts):
    """the texts as the rows of a character array, padded with spaces; an empty text is a blank row"""
    _inputs(texts, 1, len(texts))
    for t in texts:
        if not _istext(t) or type(t) is Str and t.s is None:
            raise _err("str2mat: the inputs must be character arrays or string scalars.")
    return _m._B["char"].call(1, list(texts))


# ---- strmatch


def _unpadded(text):
    """text without its trailing spaces, which strmatch ignores; other blank characters there are left open by its page"""
    text = text.rstrip(" ")
    if text and (text[-1] == "\0" or text[-1].isspace()):
        raise _err("strmatch: text that ends with a null or a blank character other than a space is not supported in Sagebrush.")
    return text


@bs("strmatch")
def strmatch_(text, texts, option=None):
    """the numbers, in a column, of the elements (of a character array: the rows) that begin with text; with 'exact', that are it"""
    if type(text) is Cell and len(text.a) == 1:
        text = text.a[0]
    want = _unpadded(_word(text, "strmatch", "the text to find"))
    exact = option is not None
    if exact and _word(option, "strmatch", "the option") != "exact":
        raise _err("strmatch: the third input must be 'exact'.")
    if not want and not exact:
        raise _err("strmatch: which elements begin with an empty text is not supported in Sagebrush: MATLAB's documentation leaves it open.")
    if type(texts) is Char and len(_m._dims(texts)) == 2:
        rows = texts.rows()
    elif type(texts) is Str:
        rows = [texts.s]
    elif type(texts) is StrArr:
        rows = texts.a
    elif type(texts) is Cell:
        rows = [_word(e, "strmatch", "each element of the cell array") for e in texts.a]
    else:
        raise _err("strmatch: the second input must be a character array, a string array or a cell array of character vectors.")
    found = [float(i) for i, r in enumerate(rows, 1)
             if r is not None and (_unpadded(r) == want if exact else r.startswith(want))]
    return _m._box(np.array([found])) if found else np.zeros((0, 0))


# ---- regexptranslate

_ESCAPED = _re.compile(r"[\\^$.|?*+()\[\]{}]")
_WILD = {"*": ".*", "?": ".", ".": "\\."}


def _escape(s):
    return _ESCAPED.sub(lambda m: "\\" + m.group(), s)


def _each_text(v, f, who):
    """f of a text, or of each text of a string array or cell array, in the input's class and size"""
    if type(v) is Cell:
        return Cell([Char(f(_word(e, who, "each element of the cell array"))) for e in v.a], v.shape)
    if type(v) is StrArr or type(v) is Str:
        if None in (v.a if type(v) is StrArr else [v.s]):
            raise _err("%s: a missing string is not supported in Sagebrush." % who)
        return StrArr([f(s) for s in v.a], v.shape) if type(v) is StrArr else Str(f(v.s))
    s = _word(v, who, "the text")
    return Char(f(s)) if s else _m.cp(v)


@bs("regexptranslate")
def regexptranslate_(op, text, expression=None):
    """text as a regular expression: 'escape', its special characters as literals; 'wildcard', * and ? as in file names;
    'flexible', what matches the expression replaced by the expression"""
    kind = _word(op, "regexptranslate", "the kind of translation")
    if kind not in ("escape", "wildcard", "flexible"):
        raise _err("regexptranslate: the kind of translation must be 'escape', 'wildcard' or 'flexible'.")
    if kind == "flexible":
        if expression is None:
            raise _err("Not enough input arguments.", "MATLAB:minrhs")
        e = _word(expression, "regexptranslate", "the expression")
        # (its page: the same as regexprep(str, expression, regexptranslate('escape', expression)))
        return _m._B["regexprep"].call(1, [text, Char(e), Char(_escape(e))])
    if expression is not None:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if kind == "escape":
        return _each_text(text, _escape, "regexptranslate")
    return _each_text(text, lambda s: "".join(_WILD.get(c, c) for c in s), "regexptranslate")


# ---- bytes and characters

_ENCODINGS = {"": "utf-8", "utf8": "utf-8", "utf16": "utf-16", "utf16le": "utf-16-le", "utf16be": "utf-16-be",
              "utf32le": "utf-32-le", "utf32be": "utf-32-be", "latin1": "latin-1", "iso88591": "latin-1",
              "ascii": "ascii", "usascii": "ascii", "windows1252": "cp1252", "cp1252": "cp1252"}


def _encoding(v, who):
    if v is None:
        return "utf-8"
    name = _word(v, who, "the encoding")
    enc = _ENCODINGS.get(_re.sub(r"[-_ ]", "", name.lower()))
    if enc is None:
        raise _err("%s: the encoding '%s' is not supported in Sagebrush (UTF-8, UTF-16, UTF-16LE, UTF-16BE, UTF-32LE, "
                   "UTF-32BE, ISO-8859-1, US-ASCII and windows-1252 are)." % (who, name))
    return enc


def _line(values, dims):
    """values along the direction of a vector of size dims, as stored"""
    return np.array(values, dtype=np.float64).reshape((1, -1) if dims[1] == 1 and dims[0] > 1 else (-1, 1))


@bs("native2unicode")
def native2unicode_(data, encoding=None):
    """the characters that a vector of bytes stands for in an encoding (UTF-8 if none is given); text comes back as it is"""
    enc = _encoding(encoding, "native2unicode")
    if _istext(data):
        return _m.cp(data)
    a = _m._arr(data) if _m._isnumlike(data) else None
    if a is None or a.dtype.kind not in "fiu":
        raise _err("native2unicode: the bytes must be a real numeric vector.")
    dims = _m._dims(data)
    if a.size == 0:
        return Char(np.zeros(a.shape))
    if len(dims) != 2 or 1 not in dims:
        raise _err("native2unicode: the bytes must be a vector.")
    values = a.reshape(-1).tolist()
    if not all(0 <= x <= 255 and x == int(x) for x in values):
        raise _err("native2unicode: each byte must be a whole number from 0 to 255.")
    raw = bytes([int(x) for x in values])
    if enc == "utf-16" and raw[:2] not in (b"\xff\xfe", b"\xfe\xff"):
        raise _err("native2unicode: UTF-16 without a byte order mark is not supported in Sagebrush: name UTF-16LE or UTF-16BE.")
    try:
        text = raw.decode(enc)
    except UnicodeDecodeError:
        raise _err("native2unicode: bytes that are not valid in the encoding are not supported in Sagebrush.")
    return Char(_line([ord(c) for c in text], dims)) if text else Char("")


def _characters(codes):
    """a char array's codes as text: two UTF-16 codes that make one character, char([55357 56832]), are that character"""
    out = []
    for c in codes:
        if 0xDC00 <= c < 0xE000 and out and 0xD800 <= out[-1] < 0xDC00:
            out[-1] = 0x10000 + ((out[-1] - 0xD800) << 10) + c - 0xDC00
        else:
            out.append(c)
    if any(0xD800 <= c < 0xE000 for c in out):
        raise _err("unicode2native: half of a UTF-16 pair is not supported in Sagebrush.")
    return "".join([chr(c) for c in out])


@bs("unicode2native")
def unicode2native_(text, encoding=None):
    """the bytes, uint8, of a text's characters in an encoding (UTF-8 if none is given)"""
    enc = _encoding(encoding, "unicode2native")
    if type(text) is Char and text.a.size and 1 in _m._dims(text) and len(_m._dims(text)) == 2:
        s = _characters([int(c) for c in text.a.reshape(-1).tolist()])
    else:
        s = _word(text, "unicode2native", "the text")
    dims = _m._dims(text) if type(text) is Char else (1, len(s))
    if not s:
        if enc == "utf-16":
            raise _err("unicode2native: an empty text in UTF-16 is not supported in Sagebrush: MATLAB's documentation leaves its byte order mark open.")
        return np.zeros(text.a.shape if type(text) is Char else (0, 0), dtype=np.uint8)
    try:
        # (UTF-16: little-endian after its byte order mark, on every machine)
        raw = b"\xff\xfe" + s.encode("utf-16-le") if enc == "utf-16" else s.encode(enc)
    except UnicodeEncodeError:
        raise _err("unicode2native: a character that the encoding doesn't have is not supported in Sagebrush.")
    return _m._canon(_line(list(raw), dims).astype(np.uint8))


# ---- the variables of an expression, and inline functions

_CONSTANTS = frozenset(("eps", "i", "inf", "Inf", "j", "nan", "NaN", "pi"))
_TOKEN = _re.compile(r"(?:\d+\.?\d*|\.\d+)(?:[eEdD][-+]?\d+)?[ij]?(?![A-Za-z0-9_])|[A-Za-z][A-Za-z0-9_]*|\.?['^*/\\]|\s+|.", _re.S)
_NAME = _re.compile(r"[A-Za-z][A-Za-z0-9_]*\Z")
_KEYWORDS = frozenset(("break case catch classdef continue else elseif end for function global if otherwise parfor "
                       "persistent return spmd switch try while").split())


def _variables(expr, who):
    """the variables an expression names, sorted; a name before a parenthesis is a function's, if there is one of the name"""
    raw = _TOKEN.findall(expr)
    # (each token with the one it touches, "" after a space: a quote there starts a text, and 2 x in a matrix is two elements)
    pairs = [(t, "" if b.isspace() else b) for b, t in zip([""] + raw, raw) if not t.isspace()]
    tokens = [t for t, b in pairs]
    out = set()
    for k, (t, before) in enumerate(pairs):
        if t == "=" and (before in ("=", "<", ">", "~") or pairs[k + 1:k + 2] == [("=", "=")]):
            # (a part of ==, <=, >= or ~=)
            continue
        if t in ("@", '"', "%", "{", "=", "!") or t == "'" and not (_re.match(r"[\w)\]'.]", before[-1:]) and before != ".") or (
                t == "." and k + 1 < len(tokens) and _re.match(r"[A-Za-z(.]", tokens[k + 1])) or t in _KEYWORDS or t == "_":
            raise _err("%s: finding the variables of an expression with %s is not supported in Sagebrush."
                       % (who, "a quoted text" if t in "'\"" else "'%s'" % t))
        if not _NAME.match(t) or t in _CONSTANTS:
            continue
        if before and before[0] in "0123456789":
            raise _err("%s: the expression is not valid at '%s%s'." % (who, before, t))
        if tokens[k + 1:k + 2] == ["("]:
            if t in _m._B:
                continue
            raise _err("%s: whether '%s' is a variable or a function in '%s(...)' is not supported in Sagebrush." % (who, t, t))
        out.add(t)
    return sorted(out)


def _column(names):
    return Cell([Char(n) for n in names], (len(names), 1)) if names else Cell([], (0, 0))


@bs("symvar")
def symvar_(expr):
    """the names of an expression's variables, sorted, in a column cell array: not eps, i, inf, Inf, j, nan, NaN, pi and functions"""
    return _column(_variables(_word(expr, "symvar", "the expression"), "symvar"))


class Inline(_m.ValueObj):
    """An inline function: a formula and the names of its inputs.  The formula sees its inputs only, no variable of the
    workspace; it is translated at its first call."""
    __slots__ = ("expr", "names", "f")
    mclass = "inline"
    shape = (1, 1)

    def __init__(self, expr, names):
        self.expr, self.names, self.f = expr, names, None

    def copy(self):
        return self

    def named_blocks(self, name):
        return [], ["     Inline function:\n     %s(%s) = %s" % (name or "ans", ",".join(self.names), self.expr)], False

    def blocks(self):
        raise _err("Showing an inline function without a variable's name is not supported in Sagebrush: formula(f) is its text.")

    def brief(self, in_cell):
        return "1×1 inline" if in_cell else "[1×1 inline]"

    def equal(self, other, nan_equal):
        return type(other) is Inline and (self.expr, self.names) == (other.expr, other.names)

    def paren(self, args):
        return self.call(1, args)

    def _no(self, *args):
        raise _err("This operation is not supported for an inline function in Sagebrush: an anonymous function, @(%s) %s, is the usual way."
                   % (",".join(self.names), self.expr))

    braces = set_paren = set_braces = delete = join = operator = getprop = setprop = _no

    def call(self, nargout, args):
        if any(a is _m.COLON for a in args):
            self._no()
        if len(args) != len(self.names):
            raise _err("The inline function takes %d input%s, but got %d." % (len(self.names), "" if len(self.names) == 1 else "s", len(args)))
        if self.f is None:
            self.f = _translated(self.expr, self.names)
        return self.f.call(1, list(args))

    def handle(self):
        """a function that the functions of functions take"""
        return _m.Anon(lambda nargout, *a: self.call(nargout, a), "@(%s)%s" % (",".join(self.names), self.expr), len(self.names))


def _translated(expr, names):
    """the function that computes one expression from its inputs (lib/_matlab_str2num.py evaluates text the same way)"""
    import builtins
    host = getattr(builtins, "__pyjs_host__", None)
    py = host and host("matlab_path_file", "function sbq__ = sbq__inline(%s)\nsbq__ = %s;\nend\n" % (",".join(names), expr), "<inline>")
    if not py:
        raise _err("Calling an inline function is not supported in Sagebrush here: its text needs the MATLAB translator.")
    # (after its first line, "#function": the file's Python)
    py = py.partition("\n")[2]
    if "\ndef sbq__inline(" not in py:
        raise _err("The formula of the inline function is not a valid expression: %s" % expr)
    if len([ln for ln in py.splitlines() if ln.startswith("        _L = ")]) != 1 or py.count("\ndef ") != 1 or "_m.display(" in py:
        raise _err("An inline function of anything but one expression is not supported in Sagebrush: %s" % expr)
    ns = {"__name__": "_matlab_inline"}
    exec(py, ns)
    return ns["sbq__inline"]


@bs("inline")
def inline_(expr, *names):
    """an inline function of an expression: its inputs the expression's variables (x if it has none), or the names given,
    or, for a number n, x, P1, ..., Pn"""
    text = _word(expr, "inline", "the expression")
    if not text.strip():
        raise _err("inline: the expression is empty.")
    if not names:
        return Inline(text, _variables(text, "inline") or ["x"])
    if len(names) == 1 and not _istext(names[0]):
        n = names[0]
        if not _m._isnumlike(n) or _m._numel(n) != 1 or not (_m._scalar(n) >= 0 and _m._scalar(n) == int(_m._scalar(n))):
            raise _err("inline: the number of parameters must be a nonnegative integer.")
        return Inline(text, ["x"] + ["P%d" % k for k in range(1, int(_m._scalar(n)) + 1)])
    given = [_word(n, "inline", "each input's name") for n in names]
    for n in given:
        if not _NAME.match(n) or n in _KEYWORDS:
            raise _err("inline: '%s' is not a valid name of an input." % n)
    if len(set(given)) != len(given):
        raise _err("inline: the names of the inputs must be different.")
    return Inline(text, given)


def _inline_arg(f, who):
    if type(f) is not Inline:
        raise _err("%s: the input must be an inline function." % who)
    return f


@bs("argnames")
def argnames_(f):
    """the names of an inline function's inputs, in a column cell array"""
    return _column(_inline_arg(f, "argnames").names)


@bs("formula")
def formula_(f):
    """an inline function's formula, as a character vector"""
    return Char(_inline_arg(f, "formula").expr)


@bs("vectorize")
def vectorize_(f):
    """a text, or an inline function with its formula, with a period before each ^, * and / that has none"""
    def dotted(s):
        return _re.sub(r"(?<!\.)[*^/]", lambda m: "." + m.group(), s)
    if type(f) is Inline:
        return Inline(dotted(f.expr), list(f.names))
    if type(f) is not Char:
        raise _err("vectorize: the input must be a character vector or an inline function.")
    return _each_text(f, dotted, "vectorize")


@overload(Inline, "char")
def _char(nargout, *args):
    if len(args) != 1:
        raise _err("char of an inline function together with other inputs is not supported in Sagebrush.")
    return Char(args[0].expr)


def _with_handles(name, places):
    def f(nargout, *args):
        # (an inline function anywhere else is a value, handed on as it is)
        def is_function(k):
            return places is None or k in places or (name in ("arrayfun", "cellfun", "structfun") and k > 1 and _istext(args[k - 1])
                                                     and (_m._text(args[k - 1]) or "").lower() == "errorhandler")
        new = [a.handle() if type(a) is Inline and is_function(k) else a for k, a in enumerate(args)]
        b = _m._B[name]
        # (one that is still there is a value: the built-in itself, or this version would be called again)
        return b.f._before(nargout, *new) if any(type(a) is Inline for a in new) else b.call(nargout, new)
    return f


# (the functions of functions take an inline function as they take a handle: at these places, None: at any)
_PLACES = {"accumarray": (3,), "integral2": (0, 3, 4), "integral3": (0, 3, 4, 5, 6), "dblquad": (0, 6), "fplot": None, "ezplot": None,
           "fsurf": None, "fmesh": None, "fcontour": None}
for _n in ("feval", "arrayfun", "cellfun", "structfun", "bsxfun", "accumarray", "fzero", "fminbnd", "fminsearch", "fminunc",
           "fsolve", "lsqcurvefit", "quad", "quadl", "quadv", "quadgk", "integral", "integral2", "integral3", "dblquad",
           "ode23", "ode45", "ode15s", "ode23s", "fplot", "ezplot", "fsurf", "fmesh", "fcontour"):
    if _n in _m._B:
        overload(Inline, _n)(_with_handles(_n, _PLACES.get(_n, (0,))))
