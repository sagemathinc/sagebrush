"""matlab.io.saveVariablesToScript: a script whose run makes the workspace's variables again (lib/_matlab_fn/__init__.py).

What a script holds follows the function's page: an assignment for each variable, and for one that is too large or has no
code a MAT-file of the script's name (lib/_matlab_mat.py writes it).  The page shows `x = ...` with the rows of a matrix on
lines of their own, and zeros(...) with a slice at a time; everything else about the text is Sagebrush's own.  The rule
kept throughout: running the script gives each variable back exactly, its class and size included, or it isn't written.
"""

import re
import struct
import sys

import _matlab as _m
import _matlab_mat as _mat
from _matlab import _err, np
from _matlab_fn import bi

_NAME = "matlab.io.saveVariablesToScript"
_IDENT = re.compile(r"[A-Za-z][A-Za-z0-9_]*\Z")
_KEYWORDS = set("break case catch classdef continue else elseif end for function global if otherwise parfor persistent "
                "return spmd switch try while".split())
_NUMBER = re.compile(r"(?:\d+(?:\.(?!\.\.)\d*)?|\.\d+)(?:[eEdD][-+]?\d+)?[ij]?")
_HEADER = "% Variables saved by matlab.io.saveVariablesToScript in Sagebrush: run this script to make them again.\n"


def _refuse(msg):
    return _err("%s: %s" % (_NAME, msg))


class _NoCode(Exception):
    """a value for the MAT-file, and why"""


# ------------------------------------------------------------------ the text of a value

class _Rows:
    """a bracketed table of tokens"""

    def __init__(self, rows, sep=" ", brackets="[]"):
        self.rows, self.sep = rows, sep
        self.open, self.close = brackets[:1], brackets[1:]

    def line(self):
        return self.open + "; ".join([self.sep.join(r) for r in self.rows]) + self.close


# (an expression is a list of strings and _Rows; _BREAK is a place where a long one may go on in the next line)
_BREAK = object()


def _one_line(expr):
    return "".join([x if type(x) is str else " " if x is _BREAK else x.line() for x in expr])


def _statement(lhs, expr, width):
    """lhs = expr; in lines of at most `width` characters where the tokens allow it"""
    head = lhs + " = " if lhs else ""
    one = head + _one_line(expr) + ";"
    if len(one) <= width and all([type(x) is not _Rows or len(x.rows) == 1 for x in expr]):
        return one + "\n"
    out = [lhs + " = ..."] if lhs else []
    cur = "  " if lhs else ""
    for x in expr:
        if x is _BREAK:
            out.append(cur + " ...")
            cur = "    "
        elif type(x) is str:
            cur += x
        else:
            cur += x.open
            margin = " " * len(cur)
            for i, row in enumerate(x.rows):
                if i:
                    out.append(cur + ";")
                    cur = margin
                for j, tok in enumerate(row):
                    if j:
                        # (room for the token and what may follow it: " ...", or the closing characters)
                        if len(cur) + len(x.sep) + len(tok) + 4 > width and cur != margin:
                            out.append(cur + x.sep.rstrip() + " ...")
                            cur = margin
                        else:
                            cur += x.sep
                    cur += tok
            cur += x.close
    out.append(cur + ";")
    return "\n".join(out) + "\n"


def _real(x):
    """a double's shortest text that reads back as the same double"""
    x = float(x)
    if x != x:
        return "NaN"
    if x in (float("inf"), float("-inf")):
        return "Inf" if x > 0 else "-Inf"
    if x == int(x) and abs(x) < 1e15:
        return "-0" if x == 0 and str(x)[0] == "-" else str(int(x))
    return repr(x)


def _single(x):
    """a single's: the fewest digits whose double rounds to it, as single(...) of the text does"""
    v = float(x)
    if v != v or v in (float("inf"), float("-inf")) or v == int(v) and abs(v) < 1e7:
        return _real(v)
    for n in range(1, 10):
        s = "%.*g" % (n, v)
        if float(np.float32(float(s))) == v:
            return s
    return _real(v)


def _whole(x):
    n = int(x)
    if abs(n) > 2 ** 53:
        raise _refuse("64-bit integers beyond 2^53 in magnitude are not supported: Sagebrush doesn't hold them exactly.")
    return str(n)


def _table(tokens, r):
    """column-major tokens as rows"""
    return [tokens[i::r] for i in range(r)]


def _dimtext(dims):
    return ", ".join([str(int(d)) for d in dims])


def _numbers(cls, flat, dims):
    """the expression of a numeric or logical matrix (two dims)"""
    r = dims[0]
    if flat.dtype.kind == "c":
        f = _single if cls == "single" else _real
        re_, im = [float(x) for x in flat.real], [float(x) for x in flat.imag]
        plain = [x == x and abs(x) != float("inf") and _real(x) != "-0" for x in re_ + im]
        if all(plain) and any(im):
            toks = [f(a) + ("" if b < 0 else "+") + f(b) + "i" for a, b in zip(re_, im)]
        else:
            # (a+bi loses a zero's sign, and complex zero, Inf and NaN parts: complex(a, b) keeps them)
            a, b = (_wrapped(cls, [f(x) for x in p], r) for p in (re_, im))
            return ["complex("] + a + [",", _BREAK] + b + [")"]
        return _wrapped(cls, toks, r)
    if cls == "logical":
        if flat.size == 1:
            return ["true" if flat[0] else "false"]
        toks = ["1" if x else "0" for x in flat]
    elif cls == "double":
        toks = [_real(x) for x in flat]
    elif cls == "single":
        toks = [_single(x) for x in flat]
    else:
        toks = [_whole(x) for x in flat]
    return _wrapped(cls, toks, r)


def _wrapped(cls, toks, r):
    x = toks[0] if len(toks) == 1 else _Rows(_table(toks, r))
    return [x] if cls == "double" else [cls + "(", x, ")"]


def _pieces(codes, quote, size):
    """text as literals of at most `size` characters, and char(n) for what a literal can't show"""
    out, cur = [], ""
    for c in codes:
        ch = chr(c)
        # (U+02B9 is a mark of its own in Sagebrush's MATLAB names)
        if (c < 127 or c > 160) and not 0xD800 <= c <= 0xDFFF and c != 0x2B9 and ch.isprintable():
            cur += ch * 2 if ch == quote else ch
            if len(cur) >= size:
                out.append(quote + cur + quote)
                cur = ""
        else:
            if cur:
                out.append(quote + cur + quote)
                cur = ""
            out.append("char(%d)" % c)
    if cur:
        out.append(quote + cur + quote)
    return out


def _chars(flat, dims, width):
    rows = [_pieces([int(c) for c in row], "'", max(16, width - 12)) for row in _table(list(flat), dims[0])]
    if len(rows) == 1 and len(rows[0]) == 1:
        return [rows[0][0]]
    return [_Rows(rows)]


def _string(s, size):
    """a string scalar's literals, to be joined by +: the first is a string, so the sum is"""
    p = _pieces([ord(c) for c in s], '"', size)
    return p if p and p[0][0] == '"' else ['""'] + p


def _empty(cls, dims, is_complex=False):
    d = _dimtext(dims)
    if cls == "double":
        e = "[]" if tuple(dims) == (0, 0) and not is_complex else "zeros(%s)" % d
    elif cls == "char":
        return "''" if tuple(dims) == (0, 0) else "char(zeros(%s))" % d
    elif cls == "logical":
        return "false(%s)" % d
    else:
        e = "zeros(%s, '%s')" % (d, cls)
    return "complex(%s)" % e if is_complex else e


class _Writer:
    """the statements that make values, under the options of one call"""

    def __init__(self, options):
        self.width = options["MaximumTextWidth"]
        self.most = options["MaximumArraySize"]
        self.deepest = options["MaximumNestingLevel"]
        self.slice = options["MultidimensionalFormat"]

    def code(self, name, v):
        out = []
        self.assign(out, name, v, 0)
        return "".join(out)

    def assign(self, out, lhs, v, level):
        """statements for lhs = v; _NoCode where v belongs to the MAT-file"""
        t = type(v)
        if t in (_m.Struct, _m.Cell):
            self.check(v)
            if level >= self.deepest:
                raise _NoCode("it is nested deeper than MaximumNestingLevel")
            (self.structs if t is _m.Struct else self.cells)(out, lhs, v, level)
            return
        if self.slice is not None and self.slices(out, lhs, v):
            return
        out.append(_statement(lhs, self.simple(v), self.width))

    def check(self, v):
        if _m._prod(_m._dims(v)) > self.most:
            raise _NoCode("it has more elements than MaximumArraySize")

    def simple(self, v):
        """the expression of a value that isn't a structure or a cell array"""
        t = type(v)
        if t is _m.Str:
            if v.s is None:
                raise _NoCode("it has a missing value")
            p = _string(v.s, max(16, self.width - 12))
            return [p[0]] if len(p) == 1 else [_Rows([p], " + ", "")]
        if t is not _m.StrArr and t is not _m.Char and t is not _m.Sparse and not _m._isnumlike(v):
            raise _NoCode("a value of class %s has no code" % _m.class_(v))
        self.check(v)
        dims = [int(d) for d in _m._dims(v)]
        if t is _m.Sparse:
            return self.sparse(v, dims)
        size = _m._prod(dims)
        if t is _m.StrArr:
            if any([s is None for s in v.a]):
                raise _NoCode("it has a missing value")
            if not size:
                return ["strings(%s)" % _dimtext(dims)]
            f = lambda flat, d: [_Rows(_table(["+".join(_string(s, 10 ** 9)) for s in flat], d[0]))]
            flat = list(v.a)
        else:
            a = v.a if t is _m.Char else _m._arr(v)
            cls = "char" if t is _m.Char else _m.class_(v)
            if not size:
                return [_empty(cls, dims, a.dtype.kind == "c")]
            flat = a.reshape(-1)
            f = (lambda x, d: _chars(x, d, self.width)) if t is _m.Char else lambda x, d: _numbers(cls, x, d)
        if len(dims) == 2:
            return f(flat, dims)
        return ["reshape("] + f(flat, [1, size]) + [",", _BREAK, _dimtext(dims) + ")"]

    def sparse(self, v, dims):
        cls = _m.class_(v)
        if not v.pr.size:
            e = "sparse(%s)" % _dimtext(dims)
            if v.pr.dtype.kind == "c":
                raise _NoCode("a complex sparse matrix of zeros has no code")
            return [e if cls == "double" else "%s(%s)" % (cls, e)]
        jc = [int(x) for x in v.jc]
        cols = [str(j + 1) for j in range(dims[1]) for _ in range(jc[j + 1] - jc[j])]
        n = len(cols)
        vals = v.pr[:n]
        if vals.dtype.kind == "c" and not any(vals.imag):
            raise _NoCode("a complex sparse matrix without imaginary parts has no code")
        return (["sparse("] + _wrapped("double", [str(int(i) + 1) for i in v.ir[:n]], 1) + [",", _BREAK] + _wrapped("double", cols, 1)
                + [",", _BREAK] + _numbers(cls, vals, [1, n]) + [",", _BREAK, _dimtext(dims) + ")"])

    def slices(self, out, lhs, v):
        """MultidimensionalFormat=[p, q]: an N-D array a slice of these two dimensions at a time; False for other values"""
        t = type(v)
        if t is not _m.Char and (t is _m.Sparse or not _m._isnumlike(v)):
            return False
        dims = [int(d) for d in _m._dims(v)]
        if len(dims) < 3:
            return False
        p, q = self.slice
        if q > len(dims):
            raise _refuse("MultidimensionalFormat names dimension %d, and '%s' has %d." % (q, lhs, len(dims)))
        if not _m._prod(dims):
            return False
        self.check(v)
        a = v.a if t is _m.Char else _m._arr(v)
        cls = "char" if t is _m.Char else _m.class_(v)
        make = "char(zeros(%s))" % _dimtext(dims) if cls == "char" else _empty(cls, dims, a.dtype.kind == "c")
        out.append(_statement(lhs, [make], self.width))
        flat = a.reshape(-1)
        step = [1]
        for d in dims:
            step.append(step[-1] * d)
        r, c = dims[p - 1], dims[q - 1]
        rest = [k for k in range(len(dims)) if k not in (p - 1, q - 1)]
        for n in range(_m._prod([dims[k] for k in rest])):
            subs, at = [":"] * len(dims), 0
            for k in rest:
                n, i = divmod(n, dims[k])
                subs[k] = str(i + 1)
                at += i * step[k]
            part = np.array([flat[at + i * step[p - 1] + j * step[q - 1]] for j in range(c) for i in range(r)], dtype=a.dtype)
            e = _chars(part, [r, c], self.width) if cls == "char" else _numbers(cls, part, [r, c])
            out.append(_statement("%s(%s)" % (lhs, ",".join(subs)), e, self.width))
        return True

    def structs(self, out, lhs, v, level):
        fields = list(v.fields)
        if any([not _IDENT.match(f) or f in _KEYWORDS for f in fields]):
            raise _NoCode("a field's name isn't a MATLAB name")
        if len(v.a) == 1:
            out.append("%s = struct();\n" % lhs)
        else:
            args = [x for f in fields for x in ("'%s'" % f, "[]")]
            out.append(_statement(lhs, ["repmat(struct(", _Rows([args], ", ", ""), "), %s)" % _dimtext(v.shape)], self.width))
        for k, d in enumerate(v.a):
            at = lhs if len(v.a) == 1 else "%s(%d)" % (lhs, k + 1)
            for f in fields:
                if len(v.a) == 1 or not self.is_default(d[f]):
                    self.assign(out, at + "." + f, d[f], level + 1)

    def is_default(self, v):
        """whether v is [], which a new cell or field already is"""
        return _m._isnumlike(v) and tuple(_m._dims(v)) == (0, 0) and _m.class_(v) == "double" and _m._arr(v).dtype.kind != "c"

    def cells(self, out, lhs, v, level):
        dims = [int(d) for d in v.shape]
        if tuple(dims) == (0, 0):
            out.append(lhs + " = {};\n")
            return
        if len(dims) == 2 and v.a and not any([type(x) in (_m.Cell, _m.Struct) for x in v.a]):
            toks = [_one_line(self.simple(x)) for x in v.a]
            if max([len(s) for s in toks]) <= self.width // 2:
                out.append(_statement(lhs, [_Rows(_table(toks, dims[0]), ", ", "{}")], self.width))
                return
        out.append(_statement(lhs, ["cell(%s)" % _dimtext(dims)], self.width))
        for k, x in enumerate(v.a):
            if not self.is_default(x):
                at = "%d,%d" % (k % dims[0] + 1, k // dims[0] + 1) if len(dims) == 2 else str(k + 1)
                self.assign(out, "%s{%s}" % (lhs, at), x, level + 1)


# ------------------------------------------------------------------ a script read back

class _Statement:
    """an assignment to `name`, or a load of `names`; uses: the other names in it"""

    def __init__(self, start, end, name, names, uses):
        self.start, self.end, self.name, self.names, self.uses = start, end, name, names, uses


class _Unreadable(Exception):
    def __init__(self, at):
        Exception.__init__(self, at)
        self.at = at


_LOAD = re.compile(r"load\(\s*'([^'\n]*)'((?:\s*,\s*'[A-Za-z][A-Za-z0-9_]*')+)\s*\)\s*[;,]?\Z")


def _statements(text, matfile):
    """a script's statements, when all are assignments to one variable (or part of it), loads of named variables from
    `matfile`, and comments; _Unreadable(position) for anything else"""
    out, k, n = [], 0, len(text)
    while k < n:
        c = text[k]
        if c in " \t\r\n;,":
            k += 1
            continue
        if c == "%" or c == "#":
            e = text.find("\n", k)
            e = n if e < 0 else e
            if c == "#" or text[k:e].strip() in ("%{", "%}"):
                raise _Unreadable(k)
            k = e
            continue
        start, uses, depth, eq, plain, prev = k, [], 0, None, "", ""
        root = re.compile(r"[A-Za-z][A-Za-z0-9_]*").match(text, k)
        if root is None or root.group() in _KEYWORDS:
            raise _Unreadable(k)
        k = root.end()
        plain = prev = root.group()
        while k < n:
            c = text[k]
            if c == "\n" and not depth or c in ";," and not depth or c == "%":
                if c == "%" and depth:
                    k = text.find("\n", k)
                    if k < 0:
                        raise _Unreadable(start)
                    continue
                if c in ";,":
                    k += 1
                break
            if text.startswith("...", k):
                k = text.find("\n", k) + 1
                if not k:
                    raise _Unreadable(start)
                plain += " "
                prev = " "
                continue
            if c == '"' or c == "'" and not re.match(r"[\w)\]}'.]", prev[-1:]):
                e = k + 1
                while e < n and text[e] != "\n":
                    if text[e] == c:
                        if text[e + 1:e + 2] != c:
                            break
                        e += 1
                    e += 1
                if e >= n or text[e] == "\n":
                    raise _Unreadable(start)
                prev = text[k:e + 1]
            elif c.isalpha():
                m = re.compile(r"\w+").match(text, k)
                prev, dotted = m.group(), prev[-1:] == "."
                if not dotted:
                    uses.append(prev)
            elif c.isdigit() or c == "." and text[k + 1:k + 2].isdigit():
                prev = _NUMBER.match(text, k).group()
            else:
                if c in "([{":
                    depth += 1
                elif c in ")]}":
                    depth -= 1
                    if depth < 0:
                        raise _Unreadable(start)
                elif c == "=" and not depth and eq is None:
                    if text[k + 1:k + 2] == "=" or prev[-1:] in ("~", "<", ">", "!", "+", "-", "*", "/", "^", "|", "&"):
                        raise _Unreadable(start)
                    eq = len(plain)
                prev = c
            plain += prev
            k += len(prev)
        if depth:
            raise _Unreadable(start)
        if eq is not None and re.match(r"\w+\s*(=|[({.])", plain):
            out.append(_Statement(start, k, root.group(), [], uses))
            continue
        m = _LOAD.match(plain + (text[k - 1] if text[k - 1] in ";," else ""))
        if m is None or m.group(1) != matfile:
            raise _Unreadable(start)
        out.append(_Statement(start, k, None, re.findall(r"'(\w+)'", m.group(2)), ["load"]))
    return out


# ------------------------------------------------------------------ the function

_LIMITS = {"MaximumArraySize": (1, 10000), "MaximumNestingLevel": (1, 200), "MaximumTextWidth": (32, 256)}
_DEFAULTS = {"MATFileVersion": None, "MaximumArraySize": 1000, "MaximumNestingLevel": 20, "MaximumTextWidth": 76,
             "MultidimensionalFormat": None, "RegExp": None, "SaveMode": "create"}


def _texts(v, what):
    """a char vector, a string array, or a cell array of texts, as a list"""
    t = type(v)
    if t is _m.Cell and all([type(x) in (_m.Str, _m.Char) for x in v.a]):
        out = [_m._text(x) for x in v.a]
    elif t is _m.StrArr:
        out = list(v.a)
    elif t in (_m.Str, _m.Char):
        out = [v.s if t is _m.Str else _m._text(v)]
    else:
        out = [None]
    if None in out:
        raise _refuse("%s must be text: a string, a character vector, or a cell array of them." % what)
    return out


def _choice(v, name, words):
    got = _texts(v, name)
    if len(got) != 1 or got[0].lower() not in words:
        raise _refuse("%s must be one of %s." % (name, ", ".join(['"%s"' % w for w in words])))
    return got[0].lower()


def _integers(v):
    """a numeric array's, or a cell array's, whole numbers; None for anything else"""
    if type(v) is _m.Cell:
        parts = [_integers(x) for x in v.a]
        return [p[0] for p in parts] if all([p is not None and len(p) == 1 for p in parts]) else None
    if type(v) is _m.Sparse or type(v) is _m.Char or not _m._isnumlike(v):
        return None
    a = _m._arr(v).reshape(-1)
    if a.dtype.kind in "cb" or not all([float(x) == float(x) and abs(float(x)) < 1e15 and float(x) == int(x) for x in a]):
        return None
    return [int(x) for x in a]


def _options(args):
    o = dict(_DEFAULTS)
    names = {k.lower(): k for k in o}
    for i in range(0, len(args), 2):
        got = _texts(args[i], "an option's name")
        key = names.get(got[0].lower()) if len(got) == 1 else None
        if key is None:
            raise _refuse("'%s' is not an option; the options are %s." % (got[0] if got else "", ", ".join(sorted(o))))
        v = args[i + 1]
        if key in _LIMITS:
            lo, hi = _LIMITS[key]
            n = _integers(v)
            if n is None or len(n) != 1 or not lo <= n[0] <= hi:
                raise _refuse("%s must be an integer from %d to %d." % (key, lo, hi))
            o[key] = n[0]
        elif key == "MATFileVersion":
            o[key] = _choice(v, key, ("v4", "v6", "v7", "v7.3"))
        elif key == "SaveMode":
            o[key] = _choice(v, key, ("create", "update", "append"))
        elif key == "RegExp":
            o[key] = _texts(v, key)
        else:
            n = _integers(v)
            if n is not None and len(n) == 2 and 1 <= n[0] < n[1]:
                o[key] = n
            elif type(v) in (_m.Str, _m.Char) and _m._text(v).lower() == "rowvector":
                o[key] = None
            else:
                raise _refuse('MultidimensionalFormat must be "rowvector" or two increasing positive integers.')
    return o


def _base_workspace():
    """the variables of the script or the Command Window that calls; a function's can't be seen from here"""
    f = sys._getframe(1)
    while f is not None:
        c = f.f_code
        if not c.co_filename.endswith(".py"):
            if c.co_name == "<module>":
                return f.f_globals
            break
        f = f.f_back
    raise _refuse("a call inside a function is not supported in Sagebrush: call it from a script or the Command Window.")


def _script_path(v):
    got = _texts(v, "the file name")
    path = got[0] if len(got) == 1 else ""
    if path[-2:] != ".m":
        path += ".m"
    base = path[path.rfind("/") + 1:-2]
    if not _IDENT.match(base) or base in _KEYWORDS:
        raise _refuse("'%s' is not a script's name: letters, digits and underscores, the first a letter." % base)
    return path, base


def _mat_can_hold(name, v, level4):
    """an error for a variable that needs the MAT-file and would not come back from it as it is"""
    def text(x):
        t = type(x)
        return t in (_m.Str, _m.StrArr) or t is _m.Cell and any([text(y) for y in x.a]) or t is _m.Struct and any([text(y) for d in x.a for y in d.values()])
    try:
        if text(v):
            raise _mat.MatError("Sagebrush's MAT-files hold no strings")
        (_mat._array4 if level4 else _mat._array)(name, v)
    except _mat.MatError as e:
        return str(e)
    except (struct.error, OverflowError):
        return "a number is out of its class's range"
    return None


def _without(text, start, end):
    """the span of a statement to take out: with its line, if nothing else is on it"""
    a = text.rfind("\n", 0, start) + 1
    b = text.find("\n", end)
    b = len(text) if b < 0 else b + 1
    if text[a:start].strip() or text[end:b].strip():
        return start, end
    # (between two blank lines: one of them too)
    return a, b + 1 if text[a - 2:a] == "\n\n" and text[b:b + 1] == "\n" else b


def _load_statement(matfile, names, width):
    return _statement("", ["load(", _Rows([["'%s'" % x for x in [matfile] + names]], ", ", ""), ")"], width)


def _merged(old, held, code, inmat, matfile, width):
    """the script `old`, whose statements are `held`, with the chosen variables' new values: the code (name -> statements)
    and the names in the MAT-file.  A variable stays where it was; a new one goes to the end.  One that goes to the MAT-file
    now is loaded by the script's first load, or at the end, but where a statement before that uses it, at its own place"""
    chosen = set(code) | set(inmat)
    first, last = {}, {}
    for s in held:
        for x in ([s.name] if s.name else s.names):
            if x in chosen:
                first.setdefault(x, s)
                last[x] = s
    top = next((s for s in held if s.name is None), None)
    early = []
    for s in held:
        for x in s.uses if s.name not in chosen else ():
            if x in first and first[x].start < s.start:
                if s.start < last[x].start:
                    raise _refuse("the script changes '%s' after it has used it for '%s', so with one new value it would work differently: this is not "
                                  "supported in Sagebrush. Nothing was written." % (x, s.name))
                if x in inmat and x not in early and (top is None or first[x].start < s.start < top.start):
                    early.append(x)
    front = min([first[x] for x in early], key=lambda s: s.start) if early else None
    late = [x for x in inmat if x not in early]
    edits, placed = [], set()
    for s in held:
        new = []
        if s is front:
            # (before any use of them: all of these are assigned here or later)
            new.append(_load_statement(matfile, early, width))
        if s.name is None:
            names = [x for x in s.names if x not in chosen] + (late if s is top else [])
            here = [x for x in dict.fromkeys(s.names) if x in code and first[x] is s]
            if names == s.names and not here and s is not top:
                continue
            new += [_load_statement(matfile, names, width)] if names else []
        elif s.name in chosen:
            here = [s.name] if s.name in code and first[s.name] is s else []
        else:
            continue
        placed.update(here)
        new += [code[x] for x in here]
        a, b = (s.start, s.end) if new else _without(old, s.start, s.end)
        edits.append((a, b, "\n".join(new)[:-1] if new else ""))
    out, at = "", 0
    for a, b, new in sorted(edits):
        out += old[at:a] + new
        at = max(at, b)
    out += old[at:]
    end = [code[x] for x in code if x not in placed] + ([_load_statement(matfile, late, width)] if late and top is None else [])
    if end and out and not out.endswith("\n"):
        out += "\n"
    return out + "".join(["\n" + x if out else x for x in end])


def _check_names(old_held, text, code, matfile):
    """an error when a variable has the name of a function that a statement of the script calls"""
    held = _statements(text, matfile)
    have = {s.name for s in held if s.name} | {x for s in held for x in s.names}
    before = {s.name for s in old_held if s.name} | {x for s in old_held for x in s.names}
    for s in held:
        # (the script's own statements may use its own variables, b = a + 1; the new ones use functions only)
        bad = [x for x in s.uses if x in have and (s.name in code or s.name is None or x not in before)]
        if bad:
            raise _refuse("the script uses the name '%s' for something else than this variable, a function say, so it would "
                          "not work: rename the variable." % bad[0])


@bi("matlab.io.saveVariablesToScript")
def savescript_(nargout, filename, *args):
    """matlab.io.saveVariablesToScript(filename, varnames, Name=Value): workspace variables written as a script"""
    if nargout > 2:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    _m._latex_refuse("save")
    ns = _base_workspace()
    path, base = _script_path(filename)
    matfile = base + ".mat"
    names = None
    if len(args) % 2:
        names = _texts(args[0], "the variable names")
    o = _options(args[len(args) % 2:])
    if names is not None and o["RegExp"] is not None:
        raise _refuse("variable names together with RegExp are not supported in Sagebrush.")
    decl = (_m._base_globals, ())
    mode = o["SaveMode"]

    # the variables, in who's order
    have = [n for n in sorted(_m._ws_vars(ns)) if not _m._iscallable(ns.get("_k_" + n if n in _m._PYKW else n))
            or type(ns.get("_k_" + n if n in _m._PYKW else n)) in (_m.Anon, _m.Handle)]
    if names is not None:
        for n in names:
            if n not in have:
                raise _err("Variable '%s' not found." % n)
        want = [n for n in have if n in names]
    elif o["RegExp"] is not None:
        rx = [_m._re.compile(_m._regex(x)) for x in o["RegExp"]]
        want = [n for n in have if any([r.search(n) for r in rx])]
    else:
        want = [n for n in have if "\u02b9" not in n]
    # (a notebook that defines a name again keeps both values, under names of its own)
    twice = {_m._written(n) for n in have if "\u02b9" in n}
    for n in want:
        if n in twice or "\u02b9" in n:
            raise _refuse("'%s' has more than one definition in this notebook, which is not supported." % _m._written(n))

    # the script there is
    old, held = _HEADER, []
    exists = _m._os.path.isfile(path)
    if mode != "create" and exists:
        with open(path, "rb") as fh:
            data = fh.read()
        try:
            old = data.decode("utf-8")
        except UnicodeDecodeError:
            raise _refuse("%s is not UTF-8 text." % path)
        try:
            held = _statements(old, matfile)
        except _Unreadable as e:
            raise _refuse("line %d of %s is not supported in Sagebrush: a script to update may hold only assignments to variables, "
                          "comments, and load('%s', 'name', ...)." % (old.count("\n", 0, e.at) + 1, path, matfile))
    if mode == "update":
        if not exists:
            raise _err("Unable to find file or directory '%s'." % path)
        present = {s.name for s in held} | {x for s in held for x in s.names}
        want = [n for n in want if n in present]

    writer = _Writer(o)
    code, inmat, why = {}, [], {}
    for n in want:
        try:
            code[n] = writer.code(n, _m._ws_value(ns, decl, n))
        except _NoCode as e:
            inmat.append(n)
            why[n] = str(e)
    text = _merged(old, held, code, inmat, matfile, o["MaximumTextWidth"])
    try:
        _check_names(held, text, code, matfile)
    except _Unreadable as e:
        raise _refuse("line %d of the script could not be read back, so nothing was written." % (text.count("\n", 0, e.at) + 1))
    if inmat:
        version = o["MATFileVersion"]
        first = inmat[0]
        if version == "v7.3":
            raise _refuse("'%s' goes to a MAT-file, as %s, and version 7.3 (HDF5) files are not supported in Sagebrush: use "
                          'MATFileVersion="v7".' % (first, why[first]))
        matpath = path[:-2] + ".mat"
        add = mode != "create" and _m._os.path.isfile(matpath)
        level4 = version == "v4"
        if add:
            with open(matpath, "rb") as fh:
                level4 = _mat._is4(fh.read())
        for n in inmat:
            no = _mat_can_hold(n, _m._ws_value(ns, decl, n), level4)
            if no is not None:
                raise _refuse("'%s' can't be saved: %s, and %s. Nothing was written." % (n, why[n], no))
        values = {"__name__": "__main__"}
        for n in inmat:
            values["_k_" + n if n in _m._PYKW else n] = _m._ws_value(ns, decl, n)
        flags = (["-append"] if add else []) + (["-" + version] if version else [])
        _mat.save(values, [_m.Char(x) for x in [matpath] + flags + inmat])
    _mat._write_file(path, "wb", text.encode("utf-8"))
    _m._refresh_path()
    if not nargout:
        return _m.NOVAL
    r1, r2 = [_m.Cell([_m.Char(n) for n in x], (len(x), 1)) for x in (list(code), inmat)]
    return r1 if nargout == 1 else [r1, r2]
