"""A1.2's builtins on atomic vectors (design/rill.md §4): length and names,
the read-only `[`, `$`'s error, the constructors, the as.* coercions, the is.*
tests and options().  What each prints, warns and refuses is R 4.5.3's
(rill-tests/access/, rill-tests/args/, rill-tests/print/); each result's
whole peak is reserved before it is built (§8.5).  Atomic vectors only:
attributes but names, classes and raw are later PRs', refused; the list forms of length, names, `[` and `$` are
lists.py's.

Each is called as f(session, call, args), args being (formal or name, value)
after R's matching (args.py; base.FORMALS holds their signatures).
"""

import math
import re

from . import mem
from .eval import NotSupported, RError
from .values import MISSING, NULL, Lang, RList, RVector, Sym, cplx_na, cplx_of, cplx_parts, has_class, sym

INT_MAX = 2147483647
TYPES = ("logical", "integer", "double", "complex", "character")


def _atomic(v, what):
    if v is NULL or isinstance(v, RVector):
        return v
    raise NotSupported("%s of this kind of value" % what)


def _arg(args, formal, default=MISSING):
    for name, v in args:
        if name == formal:
            return v
    return default


def _names(v):
    return v.attrs.get("names") if isinstance(v, (RVector, RList)) and v.attrs else None


# the attributes an elementwise result keeps from its argument (R 4.5.3: is.na, nchar and toupper of a matrix are
# matrices, its dimnames kept)
SHAPE_ATTRS = ("names", "dim", "dimnames")


def _shape(v, names_with_dim=True):
    """v's names, dim and dimnames, the ones it has, as an elementwise result's attributes (None if none).  Some
    functions drop the names of a value with a dim (R 4.5.3: is.na, format and formatC of a matrix with names
    have none, while nchar and toupper keep them)."""
    if not isinstance(v, (RVector, RList)) or not v.attrs:
        return None
    kept = {k: v.attrs[k] for k in SHAPE_ATTRS if k in v.attrs}
    if not names_with_dim and "dim" in kept:
        kept.pop("names", None)
    return kept or None


def names_or_1d(v):
    """names(v): its names, or a one-dimensional array's (a table's) dimnames, R 4.5.3."""
    nm = _names(v)
    if nm is None and isinstance(v, RVector) and v.attrs and "dim" in v.attrs and len(v.attrs["dim"].data) == 1:
        dn = v.attrs.get("dimnames")
        if isinstance(dn, RList) and len(dn.data) == 1 and isinstance(dn.data[0], RVector):
            return dn.data[0]
    return nm


def _with_names(t, data, names):
    return RVector(t, data, {"names": names} if names is not None else None)


# ---------------------------------------------------------------- length and names

def length_(sess, call, args):
    v = args[0][1]
    if isinstance(v, RList):
        return RVector("integer", [len(v.data)])
    if isinstance(v, Lang):
        # (a call counts its function: length(y ~ x) is 3)
        return RVector("integer", [1 + len(v.args)])
    if isinstance(v, Sym):
        return RVector("integer", [1])
    v = _atomic(v, "length()")
    return RVector("integer", [0 if v is NULL else len(v.data)])


def names_(sess, call, args):
    v = args[0][1]
    if not isinstance(v, RList):
        v = _atomic(v, "names()")
    nm = names_or_1d(v)
    if nm is None:
        return NULL
    with mem.reserve(len(nm.data), "character"):
        return RVector("character", list(nm.data))


# ---------------------------------------------------------------- [ and $

def index(sess, call, args):
    """x[i], read-only (`[<-` is A1.5's)."""
    from .frames import index_df, is_df
    if is_df(args[0][1]):
        return index_df(args[0][1], args, call)
    if len(args) > 2:
        from .mat import dims
        x = args[0][1]
        if dims(x) is not None and set(x.attrs) <= {"dim", "dimnames"}:
            return _matrix_element(x, args[1:], call)
        if isinstance(x, RVector) and "dim" in (x.attrs or {}):
            raise NotSupported("indexing an array")
        raise RError("incorrect number of dimensions", call)
    if isinstance(args[0][1], RList):
        from .lists import index_list
        return index_list(args[0][1], args[1][1] if len(args) > 1 else MISSING, call)
    x = _atomic(args[0][1], "`[`")
    if x is NULL:
        return NULL
    i = args[1][1] if len(args) > 1 else MISSING
    if i is MISSING:
        return x
    from .factors import is_factor, make
    if is_factor(x):
        # (a factor's elements keep its levels and class, R 4.5.3)
        picked = index(sess, call, [(None, RVector("integer", x.data, {"names": x.attrs["names"]} if "names" in x.attrs else None)), args[1]])
        return make(picked.data, list(x.attrs["levels"].data), "ordered" in x.attrs["class"].data,
                    picked.attrs.get("names") if picked.attrs else None)
    if has_class(x, "Date") or has_class(x, "difftime"):
        from .dates import bare, one_extent_kept, restore
        return restore(one_extent_kept(index(sess, call, [(None, bare(x)), (None, i)]), x), x)
    if x.attrs and set(x.attrs) != {"names"}:
        raise NotSupported("`[` of a vector with attributes other than names")
    n = len(x.data)
    names = _names(x)
    # (the whole peak, before any position is computed: no index takes more than max(n, length(i)) positions,
    # and the result and its names are as long; §8.5, astra's subset masks)
    bound = max(n, len(i.data)) if isinstance(i, RVector) else 0
    extra = [(bound, "character")] if names is not None else []
    with mem.reserve(bound, x.type, (bound, "integer"), *extra):
        picks = _positions(i, x, call)
        data = [x.data[p] if p is not None and p < n else None for p in picks]
        if names is not None:
            nm = [names.data[p] if p is not None and p < n else None for p in picks]
            return _with_names(x.type, data, RVector("character", nm))
        return RVector(x.type, data)


def _matrix_element(x, subscripts, call):
    from .mat import dims
    if len(subscripts) != 2 or any(name is not None for name, _ in subscripts):
        raise NotSupported("matrix indexing with additional arguments")
    row, col = (v for _, v in subscripts)
    if not all(isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1
               and v.data[0] is not None and math.isfinite(v.data[0]) and v.data[0] >= 1 for v in (row, col)):
        raise NotSupported("indexing a matrix by row and column")
    i, j = int(row.data[0]), int(col.data[0])
    nr, nc = dims(x)
    if i > nr or j > nc:
        raise RError("subscript out of bounds", call)
    with mem.reserve(1, x.type):
        return RVector(x.type, [x.data[(j - 1) * nr + i - 1]])


def _positions(i, x, call):
    """The 0-based positions x[i] takes (None: NA), by R's rules for logical, numeric and character indices."""
    n = len(x.data)
    if i is NULL:
        return []
    if not isinstance(i, RVector):
        raise NotSupported("this kind of index")
    if i.type == "logical":
        m = max(n, len(i.data))
        if not i.data:
            return []
        out = []
        for k in range(m):
            f = i.data[k % len(i.data)]
            if f is None:
                out.append(None)
            elif f:
                out.append(k)
        return out
    if i.type in ("integer", "double"):
        pos, neg, has_na = [], set(), False
        for e in i.data:
            if e is None or (isinstance(e, float) and (e != e or math.isinf(e))):
                # (R reads NaN and +-Inf subscripts as NA: x[Inf] and x[-Inf] are NA)
                has_na = True
                pos.append(None)
                continue
            k = int(e)  # (toward zero: 2.9 is 2)
            if k > 0:
                pos.append(k - 1)
            elif k < 0:
                neg.add(-k - 1)
        if neg and (any(p is not None for p in pos) or has_na):
            raise RError("only 0's may be mixed with negative subscripts", call)
        if neg:
            return [k for k in range(n) if k not in neg]
        return pos
    if i.type == "character":
        names = _names(x)
        where = {}
        if names is not None:
            for k, nm in enumerate(names.data):
                # (an empty name never matches, not even "": list(a = 1, 2)[""] is $<NA> NULL, R 4.5.3)
                if nm and nm not in where:
                    where[nm] = k
        return [where.get(s) if s is not None else None for s in i.data]
    raise NotSupported("a %s index" % i.type)


def dollar(sess, call, args):
    x = args[0][1]
    if x is NULL:
        return NULL
    if isinstance(x, RVector):
        raise RError("$ operator is invalid for atomic vectors", call)
    if isinstance(x, RList):
        from .frames import dollar_df, is_df
        if is_df(x):
            f = call.args[1][1]
            name = getattr(f, "name", None) or (f.data[0] if isinstance(f, RVector) and f.type == "character" and len(f.data) == 1 else None)
            if name is None:
                raise NotSupported("$ with this name")
            return dollar_df(x, name)
        from .lists import dollar_list
        return dollar_list(x, call)
    raise NotSupported("$ on this kind of value")


# ---------------------------------------------------------------- constructors

def _length_arg(v, call):
    """A constructor's length: one number (a string is read as one), at least 0 (R 4.5.3)."""
    if isinstance(v, RVector) and len(v.data) == 1 and v.type in ("integer", "double", "character"):
        e = v.data[0]
        if v.type == "character":
            e = _parse_number(e)
        if e is not None and e == e and not math.isinf(e) and e > -1:
            return int(e)  # (truncated toward zero: numeric(-0.5) is numeric(0), R 4.5.3)
    raise RError("invalid 'length' argument", call)


ZERO = {"logical": False, "integer": 0, "double": 0.0, "complex": complex(0.0, 0.0), "character": ""}


def _constructor(rtype):
    def make(sess, call, args):
        v = _arg(args, "length", None)
        n = 0 if v is None else _length_arg(v, call)
        with mem.reserve(n, rtype):
            return RVector(rtype, [ZERO[rtype]] * n)
    return make


def complex_(sess, call, args):
    out_len = _arg(args, "length.out", None)
    n0 = 0 if out_len is None else _length_arg(out_len, call)
    polar = _arg(args, "modulus", None) is not None or _arg(args, "argument", None) is not None
    pairs = (("modulus", 1.0), ("argument", 0.0)) if polar else (("real", 0.0), ("imaginary", 0.0))
    given = [_arg(args, formal, None) for formal, _ in pairs]
    for v in given:
        if v is not None and (not isinstance(v, RVector) or v.type in ("character", "complex")):
            raise NotSupported("complex() with character or complex parts")
    n = max([n0] + [len(v.data) for v in given if v is not None])
    # (the result and both parts as doubles: the whole peak, before either part is converted: §8.5)
    with mem.reserve(n, "complex", (n, "double"), (n, "double")):
        parts = [[default] if v is None or not v.data else _doubles(v) for v, (_, default) in zip(given, pairs)]
        out = []
        for k in range(n):
            a, b = parts[0][k % len(parts[0])], parts[1][k % len(parts[1])]
            if (a is None and b is None) or (polar and (a is None or b is None)):
                out.append(None)
            elif a is None or b is None:
                # (one part missing is kept: R 4.5.3, Im(complex(real = NA, imaginary = 1)) is 1)
                out.append(cplx_of(a, b))
            elif polar:
                out.append(complex(a * math.cos(b), a * math.sin(b)))
            else:
                out.append(complex(a, b))
        return RVector("complex", out)


def _doubles(v):
    return [None if e is None else float(e) for e in v.data]


# ---------------------------------------------------------------- coercions

# (R's number syntax for as.numeric, R 4.5.3: decimal or hex, with an exponent (a hex one in binary, p); Inf,
# infinity and NaN in any case; ASCII spaces before; after, those and the Unicode spaces R strips there (not
# U+00A0, U+2007, U+202F or U+0085).  "NA" isn't one: as.numeric("NA") warns.  An empty or all-space string is NA
# without a warning)
_LEAD_SPACE = " \t\n\v\f\r"
_TRAIL_SPACE = _LEAD_SPACE + "\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2008\u2009\u200a\u2028\u2029\u205f\u3000"
_DECIMAL = re.compile(r"(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?\Z")
_HEX = re.compile(r"0[xX]([0-9a-fA-F]*)(\.[0-9a-fA-F]*)?(?:[pP]([+-]?[0-9]+))?\Z")
_NAMED = {"inf": math.inf, "infinity": math.inf, "nan": math.nan}


def _parse_number(s):
    """A string as R reads a number (None: NA; a float otherwise), or False where it isn't one."""
    if s is None:
        return None
    t = s.lstrip(_LEAD_SPACE).rstrip(_TRAIL_SPACE)
    if not t:
        return None if not s.strip(_TRAIL_SPACE) else False
    neg = t[0] == "-"
    body = t[1:] if t[0] in "+-" else t
    if body.lower() in _NAMED:
        x = _NAMED[body.lower()]
    elif _DECIMAL.match(body):
        x = float(body)
    else:
        m = _HEX.match(body)
        if not m or (not m.group(1) and m.group(2) is None and m.group(3) is None):
            return False
        x = _hex_value(m.group(1), (m.group(2) or ".")[1:], int(m.group(3) or 0))
    return -x if neg else x


def _ld(m, e):
    """m * 2**e rounded to a 64-bit significand, ties to even (R reads hex digits in 80-bit extended precision)."""
    b = m.bit_length()
    if b <= 64:
        return m, e
    sh = b - 64
    q, r = m >> sh, m & ((1 << sh) - 1)
    half = 1 << (sh - 1)
    if r > half or (r == half and q & 1):
        q += 1
    return q, e + sh


def _ld_add(m, e, d, de):
    """(m * 2**e) + (d * 2**de), rounded as _ld."""
    if e > de:
        m, e = m << (e - de), de
    elif de > e:
        d <<= de - e
    return _ld(m + d, e)


def _hex_value(ip, fp, p):
    """A hex number's value, as R 4.5.3 gives it: the digits read one at a time in extended precision, each
    fraction digit added as d / 16**k; then scaled by 2**p, exactly for p >= 0 (as.numeric("0x.8p1024") is 2^1023)
    and as a division by the double 2**-p otherwise, which is infinite past 1023 (as.numeric("0x1p-1074") is 0, as R
    gives it); rounded to a double once."""
    m, e = 0, 0
    for c in ip:
        m, e = _ld_add(m, e + 4, int(c, 16), 0)
    for k, c in enumerate(fp, 1):
        m, e = _ld_add(m, e, int(c, 16), -4 * k)
    if m == 0:
        return 0.0
    if p <= -1024:
        return 0.0
    e += p
    if e + m.bit_length() > 1025:
        return math.inf  # (past the double range, decided before any shift: "0x1p2147483647" is Inf)
    if e >= 0:
        try:
            return float(m << e)
        except OverflowError:
            return math.inf
    return m / (1 << -e)


def _to(v, to, call, sess):
    """v's elements as type `to`, with R's warnings (NAs introduced by coercion [to integer range])."""
    frm = v.type
    bad = [False, False]
    out = []
    for e in v.data:
        out.append(_elt(e, frm, to, bad))
    if bad[0]:
        sess.warn("NAs introduced by coercion")
    if bad[1]:
        sess.warn("NAs introduced by coercion to integer range")
    return out


def _elt(e, frm, to, bad):
    from .base import coerce_elt
    if e is None:
        return coerce_elt(e, frm, to) if frm != "character" else None
    if frm == "character" and to in ("integer", "double", "complex"):
        x = _parse_number(e)
        if x is False and to == "complex" and "i" in e:
            # (R reads complex syntax such as "1+2i" here; a string without an i that isn't a number is NA, recorded)
            raise NotSupported("coercing this string to complex")
        if x is False:
            bad[0] = True
            return None
        if x is None:
            return None
        e, frm = x, "double"
    if frm == "complex" and to in ("integer", "double", "logical"):
        if cplx_na(e):
            return None  # (a part missing is NA, without a warning: R 4.5.3)
        raise NotSupported("coercing complex to %s" % to)
    if to == "integer":
        if frm == "double":
            if e != e:
                return None
            if math.isinf(e) or abs(e) >= INT_MAX + 1:
                bad[1] = True
                return None
            return int(e)
        return int(e)
    if to == "logical":
        if frm == "character":
            return {"TRUE": True, "true": True, "T": True, "True": True,
                    "FALSE": False, "false": False, "F": False, "False": False}.get(e)
        if frm == "double" and e != e:
            return None
        return bool(e)
    return coerce_elt(e, frm, to)


def _coercion(to):
    def conv(sess, call, args):
        if not args:
            return RVector(to, [])
        v = _atomic(args[0][1], "as.%s()" % to)
        if v is NULL:
            return RVector(to, [])
        if to == "character" and has_class(v, "Date"):
            from .dates import text_of
            return RVector("character", text_of(v))
        if to == "character" and has_class(v, "difftime"):
            raise NotSupported("as.character() of a difftime value")
        from .factors import is_factor, labels_of
        if is_factor(v):
            # (a factor's labels to character and logical, its codes to numbers: R 4.5.3)
            if to == "complex":
                raise NotSupported("as.complex() of a factor")
            try:
                # (codes keep their storage: arithmetic between factor kinds leaves doubles, which as.integer truncates)
                v = RVector("character", labels_of(v)) if to in ("character", "logical") else RVector(v.type, v.data)
            except RError as err:
                # (a malformed factor: R names the call's own argument, as.character.factor(<it>))
                err.call = Lang(sym("as.%s.factor" % to), call.args)
                raise
        with mem.reserve(len(v.data), to):
            data = list(v.data) if v.type == to else _to(v, to, call, sess)
            return RVector(to, data)
    return conv


# ---------------------------------------------------------------- tests

def _type_test(test):
    def f(sess, call, args):
        return RVector("logical", [test(args[0][1])])
    return f


def _is_type(*types, excluded=("factor",)):
    # (a factor is an integer vector, but is.numeric, is.integer and the rest say FALSE for it; a table's counts
    # are TRUE, R 4.5.3; is.numeric is FALSE for a Date or a difftime too, while is.double stays TRUE)
    return _type_test(lambda v: isinstance(v, RVector) and v.type in types
                      and not (v.attrs and "class" in v.attrs and any(c in excluded for c in v.attrs["class"].data)))


def _elementwise(test):
    """is.na and kin: one logical per element, the names, dim and dimnames kept (R 4.5.3: a matrix's test is a
    matrix with its dimension names, and an array's names attribute isn't kept)."""
    def f(sess, call, args):
        v = _atomic(args[0][1], "this is.*() test")
        if v is NULL:
            return RVector("logical", [])
        with mem.reserve(len(v.data), "logical"):
            attrs = {k: a for k, a in (v.attrs or {}).items() if k in ("names", "dim", "dimnames")}
            if "dim" in attrs:
                attrs.pop("names", None)
            return RVector("logical", [test(e, v.type) for e in v.data], attrs or None)
    return f


def _na(e, t):
    return e is None or (t == "double" and e != e) or (t == "complex" and (e.real != e.real or e.imag != e.imag))


def _nan(e, t):
    # (a complex part that is NA isn't NaN: R 4.5.3, is.nan(complex(real = NA, imaginary = 1)) is FALSE)
    return e is not None and ((t == "double" and e != e) or
                              (t == "complex" and any(p is not None and p != p for p in cplx_parts(e))))


def _finite(e, t):
    if e is None or t == "character":
        return False
    if t == "complex":
        return math.isfinite(e.real) and math.isfinite(e.imag)
    return t in ("logical", "integer") or math.isfinite(e)


def _infinite(e, t):
    if e is None or t not in ("double", "complex"):
        return False
    if t == "complex":
        return math.isinf(e.real) or math.isinf(e.imag)
    return math.isinf(e)


def is_vector(sess, call, args):
    x = _arg(args, "x")
    if x is MISSING:
        raise RError('argument "x" is missing, with no default', call)
    mode = _arg(args, "mode", None)
    m = "any" if mode is None else (mode.data[0] if isinstance(mode, RVector) and mode.type == "character" and len(mode.data) == 1 else None)
    if m is None:
        raise RError("invalid 'mode' argument", call)
    if isinstance(x, RList):
        # (a list is a vector, names its only allowed attribute: is.vector(list(a = 1), mode = "list"), R 4.5.3)
        return RVector("logical", [m in ("any", "list") and not (x.attrs and set(x.attrs) != {"names"})])
    if not isinstance(x, RVector) or (x.attrs and set(x.attrs) != {"names"}):
        return RVector("logical", [False])
    want = {"any": TYPES, "numeric": ("integer", "double"), "double": ("double",), "integer": ("integer",),
            "logical": ("logical",), "character": ("character",), "complex": ("complex",)}.get(m, ())
    return RVector("logical", [x.type in want])


# ---------------------------------------------------------------- options

SIGNIF_OPTIONS = ("show.signif.stars", "show.coef.Pvalues", "useFancyQuotes")
SETTABLE_OPTIONS = ("digits", "scipen", "width", "max.print", "OutDec", "expressions", "warnPartialMatchArgs", "warn",
                    "contrasts") + SIGNIF_OPTIONS
# (R's own options: every name ?options documents (an item may name two) and every one a vanilla R 4.5.3 session
# sets, rill-tests/check-option-names.py. Each changes what R does, so one Rill doesn't implement is refused, never
# stored and ignored)
R_OPTIONS = frozenset((
    "add.smooth", "askYesNo", "BioC_mirror", "bitmapType", "browser", "browserNLdisabled", "catch.script.errors",
    "CBoundsCheck", "ccaddress", "check.bounds", "checkPackageLicense", "citation.bibtex.max", "conflicts.policy",
    "continue", "contrasts", "de.cellwidth", "defaultPackages", "demo.ask", "deparse.cutoff", "deparse.max.lines",
    "device", "device.ask.default", "digits", "digits.secs", "download.file.extra", "download.file.method",
    "dvipscmd", "echo", "editor", "encoding", "error", "example.ask", "expressions", "help.htmlmath", "help.htmltoc",
    "help.ports", "help.search.types", "help.try.all.packages", "help_type", "HTTPUserAgent", "install.lock",
    "install.packages.check.source", "install.packages.compile.from.source", "internet.info", "interrupt",
    "keep.parse.data", "keep.parse.data.pkgs", "keep.source", "keep.source.pkgs", "locatorBell", "mailer", "matprod",
    "max.contour.segments", "max.print", "mc.cores", "menu.graphics", "na.action", "Ncpus", "nwarnings", "OutDec",
    "pager", "papersize", "PCRE_limit_recursion", "PCRE_study", "PCRE_use_JIT", "pdfviewer", "pkgType", "printcmd",
    "prompt", "repos", "rl_word_breaks", "save.defaults", "save.image.defaults", "scipen", "setWidthOnResize",
    "show.coef.Pvalues", "show.error.locations", "show.error.messages", "show.nls.convergence", "show.signif.stars",
    "showErrorCalls", "showNCalls", "showWarnCalls", "str", "str.dendrogram.last", "SweaveHooks", "SweaveSyntax",
    "texi2dvi", "timeout", "topLevelEnvironment", "traceback.max.lines", "ts.eps", "ts.S.compat", "unzip",
    "url.method", "useFancyQuotes", "verbose", "warn", "warn.FPU", "warning.expression", "warning.length",
    "warnPartialMatchArgs", "warnPartialMatchAttr", "warnPartialMatchDollar", "width", "windowsTimeouts"))
# (R's own options a vanilla R 4.5.3 session leaves unset, NULL: options()'s names, read from R as a black box)
R_UNSET_OPTIONS = frozenset((
    "BioC_mirror", "Ncpus", "SweaveHooks", "SweaveSyntax", "askYesNo", "ccaddress", "checkPackageLicense",
    "conflicts.policy", "de.cellwidth", "deparse.max.lines", "digits.secs", "download.file.extra",
    "download.file.method", "error", "help.htmlmath", "help.htmltoc", "help.ports", "help_type", "install.lock",
    "install.packages.check.source", "install.packages.compile.from.source", "interrupt", "mc.cores", "save.defaults",
    "save.image.defaults", "setWidthOnResize", "show.error.locations", "show.nls.convergence", "stringsAsFactors",
    "topLevelEnvironment", "traceback.max.lines", "url.method", "warn.FPU", "warning.expression", "windowsTimeouts"))
# (the Jupyter R kernel's options, jupyter.* and repr.*, change what a notebook shows, which Rill's notebook display
# doesn't read: refused like R's own; jupyter.pager_classes only when it names a class, _options_checked)
DISPLAY_PREFIXES = ("jupyter.", "repr.")


def option_refused(name):
    """Whether options(name =) is refused by its name: an R or display option Rill doesn't implement. Any other
    name (a user's own, or a package's Rill doesn't provide) is only stored, as R stores it."""
    if name in SETTABLE_OPTIONS or name == "jupyter.pager_classes":
        return False
    return name in R_OPTIONS or name.startswith(DISPLAY_PREFIXES)


def _options_checked(args):
    # (the kernel's pager takes values of the classes jupyter.pager_classes names; with none named, every value
    # shows inline, as Rill shows it: refused otherwise, before any option is set)
    for name, v in args:
        if name == "jupyter.pager_classes" and not (v is NULL or (isinstance(v, RVector) and v.type == "character"
                                                                  and not v.data)):
            raise NotSupported("options(jupyter.pager_classes =) naming a class")


_READ = object()
_RAW = object()     # (the key, with an option's name, of the value R holds when the session keeps another form)


def option_value(sess, name):
    """Option `name` as R holds it (NULL when unset): the session keeps its own options as Python values.  One of
    R's own that a vanilla R 4.5.3 session sets and Rill's doesn't hold is refused: R has a value for it, which
    Rill doesn't know."""
    if (_RAW, name) in sess.options:
        return sess.options[(_RAW, name)]
    if name not in sess.options:
        if name in R_OPTIONS and name not in R_UNSET_OPTIONS:
            raise NotSupported("the value of option %s" % name)
        return NULL
    v = sess.options[name]
    if v is NULL or not isinstance(v, (bool, int, float, str)) and v is not None:
        # (an R value as given: a vector, a list, a function, a call)
        return v
    if isinstance(v, bool):
        return RVector("logical", [v])
    if isinstance(v, int):
        return RVector("integer", [v])
    if isinstance(v, float):
        return RVector("double", [v])
    if isinstance(v, str):
        return RVector("character", [v])
    raise NotSupported("the value of option %s" % name)


def options(sess, call, args):
    """options(name = value, ...), options("name", ...) and options(<list of named values>): each named one set,
    each string's value read; the list of the old (or read) values in the arguments' order, invisible when one
    was set."""
    if not args:
        raise NotSupported("listing every option with options()")
    from .base import _digits_integer, _digits_option
    sets, order, items = [], [], []
    for name, v in args:
        if name is not None:
            sets.append((name, v))
            order.append(name)
            items.append((name, v))
        elif isinstance(v, RVector) and v.type == "character" and v.data:
            # (a string vector: its first element is the name read, R 4.5.3)
            if v.data[0] is None:
                raise NotSupported("options() of NA")
            if v.data[0] == "":
                raise RError("attempt to use zero-length variable name", call)
            order.append(v.data[0])
            items.append((v.data[0], _READ))
        elif isinstance(v, RList):
            # (a list of named values, such as options()'s own result: each set; only as the one argument)
            if len(args) != 1:
                raise RError("invalid argument", call)
            if not v.data:
                raise NotSupported("options() of an empty list")
            names = v.attrs.get("names") if v.attrs else None
            if v.data and (names is None or not all(n for n in names.data)):
                raise RError("list argument has no valid names", call)
            if v.attrs and set(v.attrs) != {"names"}:
                raise NotSupported("options() of a list with attributes")
            names = list(names.data) if names is not None else []
            sets.extend(zip(names, v.data))
            order.extend(names)
            items.extend(zip(names, v.data))
        else:
            raise NotSupported("options() with this unnamed argument")
    _options_checked(sets)
    for name, _ in sets:
        # (a list's names too, before any option is set)
        if option_refused(name):
            raise NotSupported("options(%s =)" % name)
    # (in the arguments' order, each old value read just before its own set: options(a = 1, "a") reads 1, R 4.5.3)
    old = []
    for name, v in items:
        old.append(option_value(sess, name))
        if v is _READ:
            continue
        if name == "digits":
            sess.options["digits"] = _digits_option(v, call, sess)
        elif name == "expressions":
            from .base import _integer_scalar
            n, warning = _integer_scalar(v)
            if warning or n is None or not 25 <= n <= 500000:
                raise RError("invalid 'expressions' parameter, allowed 25...500000", call)
            sess.options[name] = n
        elif name == "warnPartialMatchArgs":
            if not isinstance(v, RVector) or v.type != "logical" or len(v) != 1 or v.data[0] is None:
                raise NotSupported("options(warnPartialMatchArgs =) other than one logical value")
            sess.options[name] = v.data[0]
        elif name == "scipen":
            if v is NULL:
                raise RError("option 'scipen' cannot be deleted", call)
            from .factors import is_factor
            if not (isinstance(v, RVector) and len(v.data) == 1 and v.type in ("logical", "integer", "double")
                    and not is_factor(v)):
                raise RError("invalid 'scipen'", call)
            e = v.data[0]
            if e is None or e != e:
                k = None
            elif abs(e) >= 2147483648:
                raise RError("setting scipen=%g is out of range" % e, call)
            else:
                k = int(e)
            used = 0 if k is None else max(-9, min(9999, k))
            if used != k:
                sess.warn("invalid 'scipen' %d, used %d" % (-2147483648 if k is None else k, used), call)
            sess.options["scipen"] = used
        elif name in ("width", "max.print"):
            if v is NULL:
                raise RError("option '%s' cannot be deleted" % name, call)
            k, warning = _digits_integer(v)
            if warning:
                sess.warn(warning, call)
            if name == "width" and (k is None or not 10 <= k <= 10000):
                raise RError("invalid 'width' parameter, allowed 10...10000", call)
            if name == "max.print" and (k is None or k < 1):
                raise RError("invalid value for 'max.print'", call)
            sess.options[name] = k
        elif name in SIGNIF_OPTIONS:
            # (the value R holds is kept as given, for options() and getOption() to return: _RAW)
            sess.options[(_RAW, name)] = v
            if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
                sess.options[name] = v.data[0]
            elif name != "useFancyQuotes":
                sess.options[name] = None
            else:
                raise NotSupported("options(%s =) other than one logical value" % name)
        elif name == "OutDec":
            # (printing reads only ".", so any other mark is refused rather than silently ignored)
            if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] == "."):
                raise NotSupported('options(OutDec =) other than "."')
            sess.options[name] = v.data[0]
        elif name == "warn":
            # (any number: below 0 warnings are dropped, 1 shows each as it happens, 2 and more make each an error;
            # stored as an integer, toward zero, R 4.5.3)
            if v is NULL:
                raise RError("option 'warn' cannot be deleted", call)
            # (a logical or a number, a classed one too: as.Date(1) is 1, TRUE is 1)
            if not (isinstance(v, RVector) and v.type in ("logical", "integer", "double") and len(v.data) == 1
                    and v.data[0] is not None and v.data[0] == v.data[0] and abs(v.data[0]) < 2147483648):
                raise RError("invalid value for 'warn'", call)
            sess.options[name] = int(v.data[0])
        elif name == "contrasts":
            # (two strings, stored as given, or NULL; a model matrix refuses any but R's default pair, models.py)
            if v is NULL:
                sess.options[name] = NULL
            elif isinstance(v, RVector) and v.type == "character" and len(v.data) == 2:
                sess.options[name] = v
            else:
                raise RError("invalid value for 'contrasts'", call)
        elif option_refused(name):
            raise NotSupported("options(%s =)" % name)
        elif name == "par.ask.default":
            # (R 4.5.3 checks these two when they are set, though ?options names neither)
            raise RError('"par.ask.default" has been replaced by "device.ask.default"', call)
        elif name == "stringsAsFactors" and v is not NULL:
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise RError("invalid value for 'stringsAsFactors'", call)
            if v.data[0]:
                sess.warn("'options(stringsAsFactors = TRUE)' is deprecated and will be disabled", call)
            sess.options[name] = v
        elif v is NULL:
            sess.options.pop(name, None)
        else:
            sess.options[name] = v
    # (visible when one argument was a name to read, R 4.5.3)
    sess.visible = any(v is _READ for _, v in items)
    return RList(old, {"names": RVector("character", order)})


def _get_option(sess, call, args):
    # (its arguments arrive unevaluated: x is evaluated, and default only when the option is unset, as R's is)
    from .eval import LazyArg
    vals = {n: v for n, v in args if n is not None}
    for formal, (n, v) in zip(("x", "default"), [a for a in args if a[0] is None]):
        vals.setdefault(formal, v)
    if set(vals) - {"x", "default"} or len(args) > 2:
        raise NotSupported("getOption() with these arguments")
    if sess.options.get("warnPartialMatchArgs"):
        for tag, _ in call.args:
            if tag is not None and tag not in ("x", "default"):
                full = "default" if "default".startswith(tag) else "x"
                sess.warn("partial argument match of '%s' to '%s'" % (tag, full), call)
    x = vals.get("x", MISSING)
    if x is MISSING:
        raise RError('argument "x" is missing, with no default', call)
    if isinstance(x, LazyArg):
        x = yield x.expr
    if not (isinstance(x, RVector) and x.type == "character" and len(x.data) == 1):
        raise RError("'x' must be a character string", call)
    if x.data[0] == "":
        raise RError("attempt to use zero-length variable name", call)
    v = NULL if x.data[0] is None else option_value(sess, x.data[0])
    d = vals.get("default", MISSING)
    if v is NULL and d is not MISSING:
        # (its own visibility: getOption("nosuch", invisible(5)) prints nothing)
        return (yield d.expr) if isinstance(d, LazyArg) else d
    sess.visible = True
    return v


def get_option(sess, call, args):
    """getOption(x, default): option x's value, or default (NULL) when it is unset."""
    from .eval import Callback
    return Callback(_get_option(sess, call, args), preserve_visibility=True)


def refuse_raw(sess, call, args):
    # (unreached: base._preflight_raw refuses raw() and as.raw() before their arguments run)
    raise NotSupported("raw vectors")


# ---------------------------------------------------------------- the functions base.py registers, by name

logical_ = _constructor("logical")
integer_ = _constructor("integer")
double_ = _constructor("double")
character_ = _constructor("character")
as_logical = _coercion("logical")
as_integer = _coercion("integer")
as_double = _coercion("double")
as_character = _coercion("character")
as_complex = _coercion("complex")
is_numeric = _is_type("integer", "double", excluded=("factor", "Date", "difftime"))
is_character = _is_type("character")
is_logical = _is_type("logical")
is_integer = _is_type("integer")
is_double = _is_type("double")
is_complex = _is_type("complex")
is_null = _type_test(lambda v: v is NULL)
is_na = _elementwise(_na)
is_nan = _elementwise(_nan)
is_finite = _elementwise(_finite)
is_infinite = _elementwise(_infinite)
