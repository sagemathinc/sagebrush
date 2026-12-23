"""Rill's text search and replacement: strrep, chartr, strtoi, grepl, grep, sub, gsub, regexpr, gregexpr, regexec,
regmatches, regmatches<- and strsplit, as R 4.5.3 behaves (black box: rill-tests/str/). A first-use module: Rill's
start doesn't carry it (base._lazy).

A pattern is searched for as plain text where fixed = TRUE says so, and where it has no character special in either of
R's dialects (SPECIAL).  Every other pattern, and ignore.case = TRUE, is a regular expression (regex.py).  What is
refused (NotSupported) is refused before any argument runs where the call shows it (preflight).

Memory (design §8.5): each result is measured with running counts, its peak reserved, then built. Every search is
str.find, count, replace or split, linear in the text, or a regular expression whose work regex.py bounds.
"""

import bisect
import itertools

from . import mem
from .args import TEXT_FORMAL
from .eval import NotSupported, RError
from .strings import CHAR_BYTES, _as_chars, _ints
from .values import MATCH_ATTRS, MISSING, NULL, RList, RVector, Sym, chr_, has_class, int_, lgl

# (every character that is special somewhere in R's default dialect or in perl = TRUE's; "]" and "}", special only
# after their opening ones, are refused with them)
SPECIAL = frozenset("\\.|()[]{}^$*+?")
# (a longer pattern is an error in R 4.5.3's default dialect, "Out of memory": measured, more than 1,463 characters in
# sub() and strsplit(), 2,559 in grepl(); a few less with groups around them)
LONGEST = 1400
# the same limits for plain text, exactly: characters for the default dialect, in ASCII and beyond; for perl = TRUE
# characters + UTF-8 bytes (measured, 32,764 of one byte, 21,843 of two, 16,382 of three and 13,105 of four pass and
# one more is an error)
PLAIN_LONGEST, PLAIN_LONGEST_ASKED, PLAIN_LONGEST_PERL = 1463, 2559, 65529
_INT_MAX = 2147483647
# the host's bytes for one vector of a list result beyond its elements (its object and its list), and for one with
# gregexpr()'s attributes (their dict and the match.length vector): 129 and 430 measured
VECTOR_BYTES = 256
MATCH_BYTES = 768
# what an integer of its own can take beyond mem's allowance for one: 40 bytes with its place in a list, which holds
# up to an eighth more places than it needs when it grows
INT_EXTRA = 10
# what regmatches<- takes beside its strings, in frames: 9 kB measured
SPLICE_BYTES = 16384


# ---------------------------------------------------------------- arguments

def _text(v, what):
    """v's elements as as.character() gives them (None for NA)."""
    if has_class(v, "difftime"):
        raise NotSupported("%s of a difftime value" % what)
    if not isinstance(v, RList):
        return _as_chars(v, what)
    out = []
    for e in v.data:
        # (R 4.5.3: list("a", NA_character_, NA, 1L) is "a" NA "NA" "1"; longer elements are deparsed)
        if not (isinstance(e, RVector) and len(e.data) == 1 and not e.attrs
                and e.type in ("character", "logical", "integer")):
            raise NotSupported("%s of a list of anything but single strings" % what)
        out.append(e.data[0] if e.type == "character" else "NA" if e.data[0] is None else _as_chars(e, what)[0])
    return out


def _levels(v):
    """A factor's levels, None for any other value: unclass() leaves the levels of what is a factor no more."""
    levels = v.attrs.get("levels") if has_class(v, "factor") else None
    return levels.data if isinstance(levels, RVector) and levels.type == "character" else None


def _by_levels(v):
    """v's levels where R searches those and not the elements: a factor's with fewer levels than elements (R 4.5.3:
    a level that isn't ASCII then counts, one that no element has too)."""
    levels = _levels(v)
    return levels if levels is not None and len(levels) < len(v.data) else ()


def _wide(texts):
    return any(s is not None and not s.isascii() for s in texts)


def _longest(v, n):
    """The length of the longest of the texts of v's first n elements that are there as strings: a character vector's,
    a factor's levels, a list's single strings."""
    if not isinstance(v, (RVector, RList)):
        return 0
    data = itertools.islice(v.data, n)
    if isinstance(v, RList):
        data = (e.data[0] for e in data if isinstance(e, RVector) and e.type == "character" and len(e.data) == 1)
    elif v.type != "character":
        levels = _levels(v)
        if levels is None:
            return 0
        data = (levels[k - 1] for k in data if k is not None and 0 < k <= len(levels))
    return max((len(s) for s in data if s is not None), default=0)


def _held(*params):
    """A builtin called with its arguments as a dict; those of `params` that aren't strings become text, which is
    reserved through the call, and so is a copy of a long pattern or split: the host makes one, 4 bytes a
    character, to search a string of wider characters for it."""
    def wrap(f):
        def run(sess, call, args):
            a = dict(args)
            vs = [a[p] for p in params if isinstance(a.get(p), (RVector, RList)) and a[p].type != "character"]
            wide = CHAR_BYTES * (_longest(a["pattern"], 1) if "pattern" in a else
                                 _longest(a["split"], len(getattr(a["x"], "data", ()))) if "split" in a else 0)
            if not vs and wide < 4096:
                return f(sess, call, a)
            with mem.reserve(0, "character", *[(len(v.data), "character") for v in vs],
                             # (4 kB more than the copy measured, in frames and the search's own table)
                             extra_bytes=(wide + 8192 if wide >= 4096 else 0)
                             + sum(mem.text_extra(v) for v in vs)):
                return f(sess, call, a)
        return run
    return wrap


def _flag(a, name, fn, na=False):
    v = a.get(name, MISSING)
    if v is MISSING:
        return False
    if isinstance(v, RVector) and v.type in ("logical", "integer", "double") and len(v.data) == 1:
        e = v.data[0]
        if e is None and na:
            return None
        if e is not None and e == e:
            return bool(e)
    raise NotSupported("%s(%s =) other than TRUE or FALSE" % (fn, name))


def _options(sess, call, a, fn):
    """(fixed, perl), with R's warnings for what fixed = TRUE ignores."""
    fixed, perl, fold = (_flag(a, k, fn) for k in ("fixed", "perl", "ignore.case"))
    if _flag(a, "useBytes", fn):
        raise NotSupported("%s(useBytes = TRUE)" % fn)
    if fixed:
        for name, on in (("ignore.case", fold), ("perl", perl)):
            if on:
                sess.warn("argument '%s = TRUE' will be ignored" % name, call)
    return fixed, perl, fold and not fixed


def _check_long(p, fn, perl):
    """Refuse a plain pattern that R has no answer for."""
    if len(p) > PLAIN_LONGEST and SPECIAL.isdisjoint(p):
        most = PLAIN_LONGEST_ASKED if fn in ("grepl", "grep") else PLAIN_LONGEST
        if len(p) + len(p.encode("utf-8", "surrogatepass")) > PLAIN_LONGEST_PERL if perl else len(p) > most:
            raise NotSupported("%s() with a pattern this long" % fn)


def _regex(sess, call, p, texts, fn, fixed, perl, fold, groups=False, wide=False, share=1):
    """Pattern p as a regular expression for texts, None where plain text search does."""
    if fixed or p is None or not fold and SPECIAL.isdisjoint(p):
        if not fixed and p is not None:
            _check_long(p, fn, perl)
        elif p is not None and fn == "regexec" and len(p) > PLAIN_LONGEST:
            raise NotSupported("regexec() with a pattern this long")  # (R 4.5.3's limit here, fixed = TRUE or not)
        return None
    if not p:
        return None
    from . import regex
    return regex.build(sess, call, p, texts, fn, perl, fold, groups, wide, share)


def _first(sess, call, a, name, fn, na_error=False):
    """The one string of pattern = or replacement =: the first element, with R's warning when there are more."""
    v = a[name]
    n = 0 if v is NULL else len(v.data) if isinstance(v, (RVector, RList)) else 1
    if n > 1:
        attrs = {k: e for k, e in (v.attrs or {}).items() if k in ("levels", "class")}
        v = RList(v.data[:1]) if isinstance(v, RList) else RVector(v.type, v.data[:1], attrs or None)
    data = _text(v, "%s(%s =)" % (fn, name))
    if not data or na_error and data[0] is None:
        raise RError("invalid '%s' argument" % name, call)
    if n > 1:
        sess.warn("argument '%s' has length > 1 and only the first element will be used" % name, call)
    return data[0]


def _constant(call, plan, name):
    """The argument that matched `name`, if the call has it as a constant: MISSING where there is none, None where
    it is an expression (T and F too: they are variables, and may have another value)."""
    if name not in plan:
        return MISSING
    v = call.args[plan.index(name)][1]
    return v if isinstance(v, RVector) or v is NULL else None


def preflight(call, plan):
    """Refuse what the call itself shows to be unsupported, before any argument runs."""
    fn = call.fn.name
    key, text = "split" if fn == "strsplit" else "pattern", "text" if "text" in plan else "x"
    if key not in plan or text not in plan or fn in ("sub", "gsub") and "replacement" not in plan:
        return  # (R's error for the missing argument comes first)

    def shown(name):
        v = _constant(call, plan, name)
        return None if v is None else _flag({name: v}, name, fn)
    if shown("useBytes"):
        raise NotSupported("%s(useBytes = TRUE)" % fn)
    if fn == "regexec" and shown("perl"):
        raise NotSupported("regexec(perl = TRUE)")
    if shown("fixed") is not False:
        return
    fold = shown("ignore.case")
    p, perl = _constant(call, plan, key), shown("perl")
    if isinstance(p, RVector):
        r = _constant(call, plan, "replacement") if fn in ("sub", "gsub") else MISSING
        groups = (fn == "regexec" or perl and "regexpr" in fn
                  or isinstance(r, RVector) and r.type == "character" and any(s and "\\" in s for s in r.data[:1]))
        ps = _text(p, "%s(%s =)" % (fn, key))[:None if fn == "strsplit" else 1]
        wide = _wide(ps) or isinstance(r, RVector) and r.type == "character" and _wide(r.data[:1])
        for s in ps:
            if s and perl is not None:
                _check_long(s, fn, perl)
            if s and None not in (perl, fold) and (fold or not SPECIAL.isdisjoint(s)):
                from . import regex
                regex.check(s, fn, perl, fold, bool(groups), min(25, len(set(ps))), wide)
            elif s and fold and not s.isascii():
                raise NotSupported("%s() with case ignored, in text that isn't ASCII" % fn)


def _kept(v):
    """The attributes chartr, sub and gsub keep: a character vector's, all of them."""
    return dict(v.attrs) if isinstance(v, RVector) and v.type == "character" and v.attrs else None


def _name_attrs(names):
    return None if names is None else {"names": names}


def _names(v):
    return v.attrs.get("names") if isinstance(v, (RVector, RList)) and v.attrs else None


# ---------------------------------------------------------------- strrep, chartr, strtoi

def _nbytes(s):
    return len(s) if s.isascii() else len(s) + sum((c > "\x7f") + (c > "\u07ff") + (c > "\uffff") for c in s)


def _integers(sess, call, v, what):
    """as.integer(v)'s elements, with its warnings."""
    if v is NULL:
        return []
    if isinstance(v, RVector) and v.type in ("logical", "integer", "double"):
        return _ints(v, what, sess, call)
    if not isinstance(v, RVector):
        raise NotSupported("%s of this kind of value" % what)
    from .access import _to
    from .factors import is_factor
    return list(v.data) if is_factor(v) else _to(v, "integer", call, sess, call)


@_held("x", "times")
def strrep(sess, call, a):
    v = a["x"]
    x, times = _text(v, "strrep()"), _integers(sess, call, a["times"], "strrep(times =)")
    n = max(len(x), len(times)) if x and times else 0
    total = longest = 0
    for i in range(n):
        s, k = x[i % len(x)], times[i % len(times)]
        if s is None or k is None:
            continue
        if k < 0:
            raise RError("invalid 'times' value", call)
        if len(s) * k > _INT_MAX or not s.isascii() and _nbytes(s) * k > _INT_MAX:
            raise RError("R character strings are limited to 2^31-1 bytes", call)
        total += len(s) * k
        longest = max(longest, len(s) * k)
    # (names only where the result is as long as x, a character vector: R 4.5.3)
    names = _names(v) if n == len(x) and isinstance(v, RVector) and v.type == "character" else None
    with mem.reserve(n, "character", extra_bytes=CHAR_BYTES * (total + longest)):
        out = []
        for i in range(n):
            s, k = x[i % len(x)], times[i % len(times)]
            out.append(None if s is None or k is None else s * k)
        return chr_(out, _name_attrs(names))


def _valid(s, call):
    if not s.isascii() and ("\ufffe" in s or "\uffff" in s):
        raise RError("invalid input '%s' in 'utf8towcs'" % s, call)


def _ranges(spec, call):
    """chartr()'s old or new: its runs of characters, each (its place in the expansion, first code, length), and the
    expansion's length."""
    runs, n, i = [], 0, 0
    while i < len(spec):
        lo = hi = ord(spec[i])
        if i + 2 < len(spec) and spec[i + 1] == "-":
            hi = ord(spec[i + 2])
            if lo > hi:
                raise RError("decreasing range specification ('%s')" % spec[i:i + 3], call)
            if lo < 0xD800 and hi > 0xDFFF:
                raise NotSupported("chartr() with a range across the surrogates")
            i += 2
        runs.append((n, lo, hi - lo + 1))
        n += hi - lo + 1
        i += 1
    return runs, n


@_held("x")
def chartr(sess, call, a):
    specs = []
    for name in ("old", "new"):
        v = a[name]
        if not isinstance(v, RVector) or v.type != "character" or not v.data or v.data[0] is None:
            raise RError("invalid '%s' argument" % name, call)
        if len(v.data) > 1:
            sess.warn("argument '%s' has length > 1 and only the first element will be used" % name, call)
        specs.append(v.data[0])
    x = _text(a["x"], "chartr()")
    if any("\ufffe" in s or "\uffff" in s for s in specs):
        raise NotSupported("chartr() to or from U+FFFE or U+FFFF")
    chars, top, longest = 0, 127, 0
    for s in x:
        if s is not None:
            chars += len(s)
            longest = max(longest, len(s))
            if not s.isascii():
                top = max(top, ord(max(s)))
    # (the runs, a map of x's distinct characters, at most top + 1 of them, and the strings, as long as x's, the
    # longest one twice while it is made)
    with mem.reserve(len(x), "character", extra_bytes=CHAR_BYTES * (chars + longest)
                     + 256 * (len(specs[0]) + len(specs[1]) + min(chars, top + 1))):
        (old, n_old), (new, n_new) = (_ranges(s, call) for s in specs)
        if n_old > n_new:
            raise RError("'old' is longer than 'new'", call)
        used = set()
        for s in x:
            if s is not None:
                _valid(s, call)
                used.update(map(ord, s))
        starts, table = [r[0] for r in new], {}
        for at, lo, k in old:
            # (a character given twice takes its last translation)
            for c in (range(lo, lo + k) if k <= len(used) else used):
                if lo <= c < lo + k and c in used:
                    j = at + c - lo
                    start, first, _ = new[bisect.bisect_right(starts, j) - 1]
                    table[c] = first + j - start
        return chr_([None if s is None else s.translate(table) for s in x], _kept(a["x"]))


_DIGITS = {c: i for i, c in enumerate("0123456789abcdefghijklmnopqrstuvwxyz")}
_DIGITS.update({c.upper(): i for c, i in list(_DIGITS.items())})


def _strtoi1(s, base):
    """The integer s is in base (0: C's prefixes decide), None where it isn't wholly one or is out of range."""
    i, n = 0, len(s)
    while i < n and s[i] in " \t\n\v\f\r":
        i += 1
    negative = s[i:i + 1] == "-"
    if s[i:i + 1] in ("-", "+"):
        i += 1
    if base in (0, 16) and s[i:i + 2] in ("0x", "0X"):
        i, base = i + 2, 16
    elif base == 0:
        base = 8 if s[i:i + 1] == "0" else 10
    if i == n:
        return None
    value = 0
    for j in range(i, n):
        d = _DIGITS.get(s[j], 36)
        value = value * base + d
        if d >= base or value > _INT_MAX:
            return None
    return -value if negative else value


@_held("x")
def strtoi(sess, call, a):
    x, base = _text(a["x"], "strtoi()"), 0
    # (R 4.5.3: without base =, strtoi("077") is 63 and strtoi("0x1F") 31; with base = 10L, 77 and NA)
    if "base" in a:
        v = a["base"]
        # (only its first element counts, but every one is converted, with R's warning)
        with mem.reserve(0, "integer", (len(getattr(v, "data", ())), "integer"),
                         extra_bytes=INT_EXTRA * len(getattr(v, "data", ()))):
            base = (_integers(sess, call, v, "strtoi(base =)") or [None])[0]
        if base is None or base != 0 and not 2 <= base <= 36:
            raise RError("invalid 'base' argument", call)
    with mem.reserve(len(x), "integer", extra_bytes=INT_EXTRA * len(x)):
        return int_([None if s is None else _strtoi1(s, base) for s in x])


# ---------------------------------------------------------------- grepl, grep, sub, gsub

def _search(sess, call, v, p, x, fn, *options):
    """_regex() for grepl() and grep() on v, whose text is x."""
    try:
        return _regex(sess, call, p, x, fn, *options, wide=_wide(_by_levels(v)))
    except RError as err:
        if _by_levels(v) and err.message.startswith("invalid regular expression"):
            # (R 4.5.3's message names a call of its own there)
            raise NotSupported("%s() with an invalid pattern on a factor" % fn) from None
        raise


@_held("x")
def grepl(sess, call, a):
    fixed, perl, fold = _options(sess, call, a, "grepl")
    p, x = _first(sess, call, a, "pattern", "grepl"), _text(a["x"], "grepl()")
    rx = _search(sess, call, a["x"], p, x, "grepl", fixed, perl, fold)
    # (a list grown one element at a time holds up to an eighth more)
    with mem.reserve(len(x), "logical", extra_bytes=len(x) + 1024 + (rx.stack if rx is not None else 0)):
        if rx is not None:
            return lgl([s is not None and rx.search(s) is not None for s in x])
        return lgl([None if p is None else s is not None and p in s for s in x])


@_held("x")
def grep(sess, call, a):
    fixed, perl, fold = _options(sess, call, a, "grep")
    value, invert = _flag(a, "value", "grep"), _flag(a, "invert", "grep")
    p, x, names = _first(sess, call, a, "pattern", "grep"), _text(a["x"], "grep()"), _names(a["x"])
    n, rx = len(x), _search(sess, call, a["x"], p, x, "grep", fixed, perl, fold)
    found = (lambda s: p in s) if rx is None else lambda s: rx.search(s) is not None
    # (an NA pattern: NA for every element, whatever invert; an NA element matches nothing)
    # (the places found, and grep()'s own positions, one more each: two lists of n integers of their own)
    held = [(n, "integer")] + ([(n, "character")] if value and names is not None else [])
    with mem.reserve(n, "character" if value else "integer", *held,
                     extra_bytes=(INT_EXTRA if value else 32 + 2 * INT_EXTRA) * n + (rx.stack if rx is not None else 0)):
        at = [i for i, s in enumerate(x) if p is None or (s is not None and found(s)) != invert]
        if not value:
            return int_([None if p is None else i + 1 for i in at])
        return chr_([None if p is None else x[i] for i in at],
                    None if names is None else {"names": chr_([names.data[i] for i in at])})


def _replacement(r, perl):
    """What a replacement stands for when the pattern is plain and not fixed: \\1 to \\9 are empty (it has no
    groups), a backslash before any other character is dropped, one at the end too, and with perl = TRUE \\U, \\L and
    \\E, which change the case of groups only, are empty (R 4.5.3)."""
    out, i = [], 0
    while True:
        j = r.find("\\", i)
        if j < 0:
            out.append(r[i:])
            return "".join(out)
        out.append(r[i:j])
        c = r[j + 1:j + 2]
        if not ("1" <= c <= "9" or perl and c in ("U", "L", "E")):
            out.append(c)
        i = j + 2


def _template(r, perl):
    """A replacement as its parts in order: text, or (a group's number, the case it takes: "U", "L" or None)."""
    out, i, case = [], 0, None
    while True:
        j = r.find("\\", i)
        if j < 0:
            j = len(r)
        if j > i:
            out.append(r[i:j])
        if j == len(r):
            return out
        c = r[j + 1:j + 2]
        if "1" <= c <= "9":
            out.append((int(c), case))
        elif perl and c in ("U", "L", "E") and c:
            case = None if c == "E" else c
        elif c:
            out.append(c)
        i = j + 2


def _cased(s, case):
    """s in upper or lower case, character by character, as \\U and \\L make it."""
    if case is None:
        return s
    if not s.isascii():
        raise NotSupported("\\%s of text that isn't ASCII" % case)
    return s.upper() if case == "U" else s.lower()


def _replace(rx, x, r, perl, every, attrs):
    """sub() and gsub() by a regular expression: the matches are gone through twice, to measure and to build."""
    n_r = 0 if r is None else len(r)
    with mem.reserve(0, "character", (n_r + 1, "character"), extra_bytes=rx.stack):
        parts = [] if r is None else _template(r, perl)
        plain = sum(len(t) for t in parts if isinstance(t, str))
        refs = [t for t in parts if not isinstance(t, str) and t[0] <= rx.groups]
        total = longest = most = 0
        if r is not None:
            for s in x:
                size = count = 0
                for b, e, m in () if s is None else rx.matches(s, every):
                    count += 1
                    size += plain - (e - b)
                    for g, _ in refs:
                        i, j = m.span(g)
                        size += j - i
                if count:
                    total += len(s) + size
                    longest = max(longest, len(s) + size)
                    most = max(most, count)
        # (one string's pieces at a time: for each match the text before it and the replacement)
        with mem.reserve(len(x), "character", (2 * most + 1, "character"),
                         extra_bytes=CHAR_BYTES * (total + 2 * longest)):
            if longest > _INT_MAX:
                raise NotSupported("strings longer than 2^31 - 1 characters")
            out = []
            for s in x:
                if s is None:
                    out.append(None)
                    continue
                if r is None:
                    out.append(s if rx.search(s) is None else None)
                    continue
                pieces, at = [], 0
                for b, e, m in rx.matches(s, every):
                    pieces.append(s[at:b])
                    pieces.append("".join([t if isinstance(t, str) else _cased(m.group(t[0]) or "", t[1])
                                           for t in parts if isinstance(t, str) or t[0] <= rx.groups]))
                    at = e
                out.append(s if not pieces else "".join(pieces) + s[at:])
            return chr_(out, attrs)


def _substitute(fn, every):
    @_held("x")
    def run(sess, call, a):
        fixed, perl, fold = _options(sess, call, a, fn)
        p = _first(sess, call, a, "pattern", fn)
        r = _first(sess, call, a, "replacement", fn)
        x, attrs = _text(a["x"], fn + "()"), _kept(a["x"])
        if fixed and p == "":
            raise RError("zero-length pattern", call)
        escapes = 0 if fixed or r is None else r.count("\\")
        rx = _regex(sess, call, p, x, fn, fixed, perl, fold, groups=bool(escapes),
                    wide=r is not None and not r.isascii() or _wide(_by_levels(a["x"])))
        if rx is not None:
            return _replace(rx, x, r, perl, every, attrs)
        with mem.reserve(0, "character", (2 * escapes, "character"),
                         extra_bytes=2 * CHAR_BYTES * len(r) if escapes else 0):
            if escapes:
                r = _replacement(r, perl)
            total = longest = source = 0
            if p is not None and r is not None:
                for s in x:
                    k = 0 if s is None else s.count(p) if every else p in s
                    if k:
                        size = len(s) + k * (len(r) - len(p))
                        total += size
                        longest = max(longest, size)
                        source = max(source, len(s))
            # (an unchanged string is x's own; the longest one twice, while its pieces are joined; a string is copied,
            # 4 bytes a character, before wider characters go into it, and so is the replacement)
            with mem.reserve(len(x), "character",
                             extra_bytes=CHAR_BYTES * (total + longest + (len(r) if longest else 0)
                                                       + (0 if not r or r.isascii() else source))):
                if longest > _INT_MAX:
                    raise NotSupported("strings longer than 2^31 - 1 characters")
                if p is None:
                    out = [None] * len(x)
                elif r is None:
                    out = [None if s is None or p in s else s for s in x]
                else:
                    most = -1 if every else 1
                    out = [None if s is None else s.replace(p, r, most) if p in s else s for s in x]
                return chr_(out, attrs)
    return run


# ---------------------------------------------------------------- regexpr, gregexpr, regmatches

_CHARS, _TRUE = chr_(["chars"]), lgl([True])


def _match(at, lengths, ascii_only, captures=None):
    """A match vector. Its index.type and useBytes attributes are there only when the pattern and every text are
    ASCII (R 4.5.3)."""
    attrs = {"match.length": int_(lengths)}
    if ascii_only:
        attrs.update({"index.type": _CHARS, "useBytes": _TRUE})
    if captures is not None:
        attrs.update(captures)
    return int_(at, attrs)


def _captures(rows, groups):
    """What perl = TRUE adds for a pattern with groups: a matrix of where each group starts and one of its lengths, a
    row for each match in rows (a match, None for NA, False for none)."""
    starts, lengths = [], []
    for g in range(1, groups + 1):
        for m in rows:
            i, j = (None, None) if m is None else (-2, -3) if m is False else m.span(g)
            # (a group that took no part starts at 0 and is 0 long: R 4.5.3)
            starts.append(None if m is None else i + 1)
            lengths.append(None if m is None else j - i)
    dim, names = int_([len(rows), groups]), chr_([""] * groups)
    table = lambda data: int_(data, {"dim": dim, "dimnames": RList([NULL, names])})
    return {"capture.start": table(starts), "capture.length": table(lengths), "capture.names": names}


def _match_args(sess, call, a, fn):
    fixed, perl, fold = _options(sess, call, a, fn)
    p = _first(sess, call, a, "pattern", fn, na_error=True)
    x = _text(a["text"], fn + "()")
    levels = _by_levels(a["text"])
    rx = _regex(sess, call, p, x, fn, fixed, perl, fold, groups=fn == "regexec" or perl and "(" in p, wide=_wide(levels))
    return p, x, fixed, perl, p.isascii() and not _wide(x) and not _wide(levels), rx


@_held("text")
def regexpr(sess, call, a):
    p, x, _, _, ascii_only, rx = _match_args(sess, call, a, "regexpr")
    if rx is not None:
        n, k = len(x), 2 * rx.groups
        with mem.reserve(n, "integer", (n, "integer"), (n * k, "integer"),
                         extra_bytes=MATCH_BYTES * (1 + n * bool(k)) + 64 * n + 8 * n * k + rx.stack):
            at, lengths, rows = [], [], []
            for s in x:
                m = None if s is None else rx.search(s)
                at.append(None if s is None else -1 if m is None else m.start() + 1)
                lengths.append(None if s is None else -1 if m is None else m.end() - m.start())
                if k:
                    rows.append(None if s is None else m or False)
            return _match(at, lengths, ascii_only, _captures(rows, rx.groups) if k else None)
    with mem.reserve(len(x), "integer", (len(x), "integer"), extra_bytes=MATCH_BYTES + 4 * INT_EXTRA * len(x)):
        at = [None if s is None else s.find(p) for s in x]
        lengths = [None if i is None else -1 if i < 0 else len(p) for i in at]
        return _match([i if i is None or i < 0 else i + 1 for i in at], lengths, ascii_only)


def _empty_matches(s, fixed, perl):
    """Where gregexpr("", s) matches, R 4.5.3: before each character. An empty s has a match only with fixed or
    perl, and those two step through a string that isn't ASCII byte by byte: fixed counts the bytes, and perl gives a
    byte inside a character the position after it."""
    if not s:
        return [1] if fixed or perl else [-1]
    if s.isascii() or not (fixed or perl):
        return list(range(1, len(s) + 1))
    if fixed:
        return list(range(1, _nbytes(s) + 1))
    out = []
    for i, c in enumerate(s, 1):
        out.append(i)
        out.extend([i + 1] * (_nbytes(c) - 1))
    return out


def _all_matches(rx, x, perl, ascii_only):
    """gregexpr() by a regular expression: counted, then built."""
    with mem.reserve(0, "character", extra_bytes=rx.stack):
        total = most = 0
        for s in x:
            k = 0
            refused = perl and s is not None and not s.isascii()
            for b, e, _ in () if s is None else rx.all(s):
                k += 1
                if refused and b == e:
                    raise NotSupported("gregexpr(perl = TRUE) at an empty match in text that isn't ASCII")
            total += max(1, k)
            most = max(most, k)
        g = rx.groups
        with mem.reserve(len(x), "list", (2 * total * (1 + g), "integer"),
                         extra_bytes=MATCH_BYTES * len(x) * (4 if g else 1) + 2 * INT_EXTRA * total
                         + (MATCH_BYTES * most + 16 * total * g if g else 0)):
            out = []
            for s in x:
                if s is None:
                    out.append(_match([None], [None], False))
                    continue
                at, lengths, rows = [], [], []
                for b, e, m in rx.all(s):
                    at.append(b + 1)
                    lengths.append(e - b)
                    if g:
                        rows.append(m)
                out.append(_match(at or [-1], lengths or [-1], ascii_only, _captures(rows or [False], g) if g else None))
            return RList(out)


@_held("text")
def regexec(sess, call, a):
    """The first match and what its groups hold, for each string."""
    p, x, fixed, perl, ascii_only, rx = _match_args(sess, call, a, "regexec")
    if perl:
        raise NotSupported("regexec(perl = TRUE)")
    k = 1 + (rx.groups if rx is not None else 0)
    with mem.reserve(len(x), "list", (2 * k * len(x), "integer"),
                     extra_bytes=(MATCH_BYTES + 16 * k) * len(x) + (rx.stack if rx is not None else 0)):
        out = []
        for s in x:
            if s is None:
                out.append(_match([None], [None], False))
                continue
            if rx is None:
                i = s.find(p)
                spans = [] if i < 0 else [(i, i + len(p))]
            else:
                m = rx.search(s)
                spans = [] if m is None else [m.span(g) for g in range(k)]
            out.append(_match([i + 1 for i, _ in spans] or [-1], [j - i for i, j in spans] or [-1], ascii_only))
        return RList(out)


@_held("text")
def gregexpr(sess, call, a):
    p, x, fixed, perl, ascii_only, rx = _match_args(sess, call, a, "gregexpr")
    if rx is not None:
        return _all_matches(rx, x, perl, ascii_only)
    total = 0
    for s in x:
        total += 1 if s is None else max(1, s.count(p) if p else _nbytes(s))
    with mem.reserve(len(x), "list", (2 * total, "integer"), extra_bytes=MATCH_BYTES * len(x)):
        out = []
        for s in x:
            if s is None:
                out.append(_match([None], [None], False))
                continue
            if p:
                at, i = [], s.find(p)
                while i >= 0:
                    at.append(i + 1)
                    i = s.find(p, i + len(p))
                at = at or [-1]
            else:
                at = _empty_matches(s, fixed, perl)
            out.append(_match(at, [-1 if at[0] < 0 else len(p)] * len(at), ascii_only))
        return RList(out)


def _match_data(m):
    """A match vector's (positions, lengths)."""
    k = m.attrs.get("match.length") if isinstance(m, RVector) and m.attrs else None
    if not (isinstance(k, RVector) and len(k.data) == len(m.data)
            and all(v.type in ("integer", "double") for v in (m, k))
            and all(p is n if p is None or n is None else
                    -_INT_MAX <= p <= _INT_MAX and -1 <= n <= _INT_MAX - max(p, 0) and p == int(p) and n == int(n)
                    for p, n in zip(m.data, k.data))):
        raise NotSupported("regmatches() with match data other than regexpr()'s or gregexpr()'s")
    return m.data, k.data


def _cut(s, first, last):
    """substring(s, first, last), as (start, end) in s."""
    a = max(int(first), 1) - 1
    return a, max(a, min(int(last), len(s)))


def _unmatched(at, lengths):
    """Whether one string's match data has no match (one -1, or one NA).  Refused where it isn't as gregexpr() and
    regexec() give it: positions from 1 on, and 0 with length 0 for a group of regexec() that wasn't used."""
    if len(at) == 1 and (at[0] is None or at[0] == -1):
        return True
    if None in at:
        raise NotSupported("regmatches() with match data that is partly NA")
    if not at or any(p < 1 and (p or n or not k) for k, (p, n) in enumerate(zip(at, lengths))):
        raise NotSupported("regmatches() with match data other than regexpr()'s or gregexpr()'s")
    return False


def _pieces(s, at, lengths, invert):
    """The pieces regmatches() makes of one string for its gregexpr() matches, each (start, end), None for NA:
    the matches; with invert TRUE what is between them; with invert NA (None) both in turn."""
    if _unmatched(at, lengths):
        if invert is False:
            return
        yield None if at[0] is None or s is None else (0, len(s))
        return
    after = 1
    for p, n in zip(at, lengths):
        if p < after and invert is not False:
            raise NotSupported("regmatches() around matches that overlap, as regexec()'s groups do")  # (an error in R)
        if invert is not False:
            yield None if s is None else _cut(s, after, p - 1)
        if not invert:
            yield None if s is None else _cut(s, p, p + n - 1)
        after = p + n
    if invert is not False:
        yield None if s is None else _cut(s, after, len(s))


def target_order(sess, args, written, x, value, called):
    """The places in args, regmatches(x, ...)'s in an assignment's target, in the order R 4.5.3 evaluates them (m, then
    invert, however they are written); written: args with the `...` they were given; value: what `regmatches<-` stores,
    None for regmatches itself; called: the function's name in the target, which may be another.  R matches the
    arguments first, and reads nothing more where the x of `regmatches<-` is empty."""
    from .args import match
    from .callfns import deparse_args
    from .eval import _Literal, _LoopJump, _Promise
    from .methcall import values_call
    from .values import sym
    name = "regmatches" if value is None else "regmatches<-"
    shown = [(None, sym("*tmp*"))] + args[1:] + ([("value", _Literal(value))] if value is not None else [])
    try:
        plan = match(values_call(name, shown), sess.formals[name], name)
    except RError as err:
        unused = getattr(err, "unused", ())
        if any(isinstance(shown[j][1], _Promise) for j in unused):
            # (the ones that came through `...` are evaluated for the message, which shows their values: R 4.5.3)
            for j in unused:
                tag, v = shown[j]
                if isinstance(v, _Promise):
                    try:
                        shown[j] = tag, _Literal(_bare(sess.evaluate(v)))
                    except _LoopJump:
                        raise NotSupported("break or next in an unused argument") from None
            c = values_call(name, shown)
            args_ = deparse_args(getattr(c, "shown", None) or c, unused, False)
            if len(args_) > 58:  # (more could be the first line of several, which are 60 wide)
                raise NotSupported("the error for unused arguments this long")
            err.message = "unused argument%s %s" % ("s" if len(unused) > 1 else "", args_)
        end = shown[len(args):]
        err.call = values_call(called if value is None else called + "<-", [(None, sym("*tmp*"))] + written[1:] + end)
        raise
    if plan[0] != "x" or any(k not in (None, "m", "invert") for k, _ in args[1:]):
        raise NotSupported("regmatches() <- with these argument names")
    if value is not None and _empty(x):
        return []
    return sorted(range(1, len(args)), key=lambda j: ("m", "invert").index(plan[j]))


def next_arguments(sess, name, plan, order, done):
    """order, regmatches()'s or `regmatches<-`'s, once the arguments in done are evaluated: cut short where R 4.5.3
    returns or raises its error before it evaluates the others."""
    if plan[order[len(done) - 1]] == "x":
        # (R 4.5.3 returns an empty x before it reads the match data)
        stop = name == "regmatches<-" and _empty(done[0][1])
    else:
        # (x and m of different lengths: `regmatches<-` evaluates invert before that error where m isn't a list, but not
        # value)
        given = [plan[j] for j in order]
        stop = given[:2] == ["x", "m"] and other_lengths(done[0][1], done[1][1]) and (
            name == "regmatches" or isinstance(done[1][1], RList) or given[len(done):] == ["value"])
    return order[:len(done)] if stop else order


def _empty(x):
    return x is NULL or isinstance(x, (RVector, RList)) and not len(x.data)


def _bare(v):
    """An unused argument's value as R 4.5.3's message shows it: no names or attributes, whole numbers without L (but
    1:3 as that), an NA of any type as NA."""
    if v is NULL:
        return v
    if isinstance(v, RVector) and v.type in ("logical", "integer", "double", "character"):
        d = v.data
        if v.type == "integer":
            run = None not in d and any(all(b - a == by for a, b in zip(d, d[1:])) for by in (1, -1))
            if not d or run and len(d) > 1:
                return RVector("integer", d)
            if all(e is None or abs(e) < 100000 for e in d):  # (100000L is shown as 100000, the double as 1e+05)
                return RVector("logical" if set(d) == {None} else "double", d)
        if None not in d or v.type == "logical":
            return RVector(v.type, d)
    raise NotSupported("the error for an unused argument of this kind")


def other_lengths(x, m):
    """Whether x and the match data m are of different lengths, where Rill knows them."""
    known = lambda v: v is NULL or isinstance(v, (RVector, RList))
    return known(x) and known(m) and (0 if x is NULL else len(x.data)) != (0 if m is NULL else len(m.data))


def _placed(fn):
    """A builtin whose arguments can come as written, by name or by place: regmatches where an element of it is
    replaced (regmatches(x, m)[[1]] <- value), and regmatches<-, x first and value last."""
    def wrap(f):
        def run(sess, call, args):
            a, rest = {k: v for k, v in args if k is not None}, [v for k, v in args if k is None]
            if len(a) + len(rest) < len(args):
                raise NotSupported("%s with an argument given twice" % fn)  # (an error in R)
            if not set(a) <= {"x", "m", "invert", "value"}:
                raise NotSupported("%s with these argument names" % fn)
            free = [k for k in ("x", "m", "invert") if k not in a]
            if len(rest) > len(free):
                raise NotSupported("%s with these arguments" % fn)
            a.update(zip(free, rest))
            if fn == "regmatches<-" and _empty(a["x"]):
                return a["x"]
            if "m" not in a:
                raise NotSupported("%s without match data" % fn)
            return f(sess, call, list(a.items()))
        return run
    return wrap


@_placed("regmatches")
@_held("x")
def regmatches(sess, call, a):
    v, m = a["x"], a["m"]
    if not isinstance(m, (RVector, RList)) and m is not NULL:
        raise NotSupported("regmatches() with match data of this kind")
    x, names, listed = _text(v, "regmatches()"), _names(v), isinstance(m, RList)
    if len(x) != (0 if m is NULL else len(m.data)):
        raise RError("\u2018x\u2019 and \u2018m\u2019 must have the same length", call)
    if m is NULL:
        raise NotSupported("regmatches() with match data of this kind")
    invert = a.get("invert", MISSING)
    if isinstance(invert, RVector) and invert.type != "logical":
        raise NotSupported("regmatches(invert =) other than TRUE, FALSE or NA")
    invert = _flag({"invert": invert}, "invert", "regmatches", na=True)
    if invert is not False and not (isinstance(v, RVector) and v.type == "character"):
        # (R 4.5.3 cuts the value itself, not its text: an error for a factor, a Date's end lost, a number kept)
        raise NotSupported("regmatches(invert =) of anything but strings")
    n = len(x)
    if not listed:
        at, lengths = _match_data(m)
        if invert is False:
            # (one match per string that has one; the names of a character vector go with them)
            with mem.reserve(0, "character", (n, "integer"), extra_bytes=INT_EXTRA * n):
                keep = [i for i in range(n) if at[i] is not None and at[i] > -1]
                names = names if v is not NULL and v.type == "character" else None
                cuts = lambda i: _cut(x[i], at[i], at[i] + lengths[i] - 1)
                size = 0
                for i in keep:
                    if x[i] is not None:
                        b, e = cuts(i)
                        size += e - b
                k = len(keep)
                with mem.reserve(k, "character", (k, "character"), extra_bytes=CHAR_BYTES * size):
                    return chr_([None if x[i] is None else x[i][slice(*cuts(i))] for i in keep],
                                None if names is None else {"names": chr_([names.data[i] for i in keep])})
        matches = lambda i: ((at[i],), (lengths[i],))
    else:
        matches = lambda i: _match_data(m.data[i])
    count = size = 0
    for i in range(n):
        for c in _pieces(x[i], *matches(i), invert):
            count += 1
            size += 0 if c is None else c[1] - c[0]
    with mem.reserve(n, "list", (count, "character"), extra_bytes=CHAR_BYTES * size + VECTOR_BYTES * n + 8192):
        return RList([chr_([None if c is None else x[i][c[0]:c[1]] for c in _pieces(x[i], *matches(i), invert)])
                      for i in range(n)], _name_attrs(names))


@_placed("regmatches<-")
@_held("value")
def regmatches_assign(sess, call, a):
    """regmatches(x, m) <- value: the matches replaced, value's strings recycled."""
    v, m, value = a["x"], a["m"], a.get("value", MISSING)
    differ = None
    if other_lengths(v, m):
        differ = RError("\u2018x\u2019 and \u2018m\u2019 must have the same length", None)
        differ.callless = True  # (R 4.5.3 shows it without a call)
        if isinstance(m, RList):
            raise differ  # (before it evaluates invert: next_arguments)
    invert = a.get("invert", MISSING)
    if isinstance(invert, RVector) and invert.type != "logical":
        raise NotSupported("regmatches(invert =) other than TRUE, FALSE or NA")
    if _flag({"invert": invert}, "invert", "regmatches<-"):
        raise NotSupported("regmatches(invert = TRUE) <-")
    if not isinstance(v, RVector) or v.type != "character":
        raise NotSupported("regmatches(x, m) <- on anything but strings")
    if differ:
        raise differ
    if not isinstance(m, (RVector, RList)):
        raise NotSupported("regmatches() with match data of this kind")
    x, n, listed = v.data, len(v.data), isinstance(m, RList)
    if value is not NULL and not isinstance(value, (RVector, RList)):
        raise NotSupported("regmatches(x, m) <- with this value")
    if listed and (value is NULL or not value.data):
        raise NotSupported("regmatches(x, m) <- with no value")  # (an error in R, even where nothing matches)
    if isinstance(value, RList) and listed:
        parts = [e for e in value.data if isinstance(e, (RVector, RList)) and e.type != "character"]
        with mem.reserve(0, "character", (len(value.data), "list"), (sum(len(e.data) for e in parts), "character"),
                         extra_bytes=sum(mem.text_extra(e) for e in parts)):
            texts = [_text(e, "regmatches(x, m) <-") if e is not NULL else [] for e in value.data]
            if [None] in texts:
                raise NotSupported("regmatches(x, m) <- with an NA value")
            return _assign_each(v, m, len(texts), texts.__getitem__)
    texts = _text(value, "regmatches(x, m) <-") if value is not NULL else []
    if None in texts:
        raise NotSupported("regmatches(x, m) <- with an NA value")
    if listed:
        return _assign_each(v, m, len(texts), lambda j: texts[j:j + 1])
    at, lengths = _match_data(m)
    k, found, size, longest = len(texts), 0, 0, 0
    for s, p in zip(x, at):
        size += len(s) if s is not None else 0
        if p is None or p == -1:
            continue
        if p < -1:
            # (R 4.5.3 leaves out only -1, and takes any other place as one)
            raise NotSupported("regmatches(x, m) <- with a match before the text's start")
        if not texts:
            raise NotSupported("regmatches(x, m) <- with no value")
        if s is None:
            raise NotSupported("regmatches(x, m) <- with a match in NA")
        size += len(texts[found % k])
        longest = max(longest, len(s))
        found += 1
    if not found:
        return v
    # (longest: the pieces of one text beside the new one)
    with mem.reserve(n, "character", extra_bytes=CHAR_BYTES * (size + longest) + SPLICE_BYTES):
        out, j = list(x), 0
        for i, (s, p) in enumerate(zip(x, at)):
            if p is not None and p != -1:
                b, e = _cut(s, p, p + lengths[i] - 1)
                out[i] = "".join((s[:b], texts[j % k], s[e:]))
                j += 1
        return chr_(out, _kept(v))


def _assign_each(v, m, k, texts):
    """regmatches<- for gregexpr()'s matches m of v: texts(j) is the j-th of k sets of strings, one set for each
    string of v, recycled within the string."""
    x, n = v.data, len(v.data)
    added = count = 0
    for i, e in enumerate(m.data):
        at, lengths = _match_data(e)
        if not _unmatched(at, lengths):
            with_ = texts(i % k)
            if not with_:
                raise NotSupported("regmatches(x, m) <- with no replacement for a match")
            if x[i] is None:
                raise NotSupported("regmatches(x, m) <- with a match in NA")
            c = len(at)
            count = max(count, c)
            added += sum(2 if with_[j % len(with_)] is None else len(with_[j % len(with_)]) for j in range(c))
    size = sum(len(s) for s in x if s is not None)
    with mem.reserve(n, "character", (2 * count + 1, "character"), extra_bytes=2 * CHAR_BYTES * (size + added) + SPLICE_BYTES):
        out = []
        for i, s in enumerate(x):
            at, lengths = _match_data(m.data[i])
            if _unmatched(at, lengths):
                # (R 4.5.3 pastes an NA's one piece: "NA", a string)
                out.append("NA" if s is None or at[0] is None else s)
                continue
            with_, pieces, j = texts(i % k), [], 0
            for c in _pieces(s, at, lengths, True):
                pieces.append(s[c[0]:c[1]])
                if j < len(at):
                    t = with_[j % len(with_)]
                    pieces.append("NA" if t is None else t)
                j += 1
            out.append("".join(pieces))
        return chr_(out, _name_attrs(_names(v)))  # (R drops a matrix's dimensions here)


# ---------------------------------------------------------------- strsplit

@_held("split")
def strsplit(sess, call, a):
    fixed, perl, fold = _options(sess, call, a, "strsplit")
    x = a["x"]
    split = _text(a["split"], "strsplit(split =)") or [""]
    if not isinstance(x, RVector) or x.type != "character":
        raise RError("non-character argument", call)
    # (the texts of each split, a place each in a list that can hold an eighth more; for each different split an entry
    # in a dict, and for each one that has texts a list and an entry in another)
    n = len(x.data)
    kinds = _kinds(split)
    with mem.reserve(0, "character", extra_bytes=10 * n + 200 * kinds + 312 * min(kinds, n)):
        return _split(sess, call, x, split, (fixed, perl, fold), min(25, kinds))


def _kinds(split):
    """How many different strings split has. The set that counts them is reserved for a number of them that grows as
    needed: at most 48 bytes each at these sizes, and 131 for any other number (measured, CPython 3.14)."""
    most = 4096
    while True:
        with mem.reserve(0, "character", extra_bytes=min(64 * most, 160 * len(split))):
            seen = set()
            for s in split:
                seen.add(s)
                if len(seen) > most:
                    break
            else:
                return len(seen)
        most *= 4


def _split(sess, call, x, split, options, share):
    n, count, chars, k = len(x.data), 0, 0, len(split)
    rxs, texts = {}, {}
    for i, s in enumerate(x.data):
        texts.setdefault(split[i % k], []).append(s)
    wide = _wide(split) or _wide(x.data)
    for p in split:
        # (R 4.5.3 reads every pattern, one with no text of its own too)
        if p not in rxs:
            rxs[p] = _regex(sess, call, p, texts.get(p, []), "strsplit", *options, wide=wide, share=share)
            # (raising this needs regex.py's and rxsame.py's times for a call measured anew: design/rill-regex.md)
            if len(rxs) > 25 and rxs[p] is not None:
                raise NotSupported("strsplit() with over 25 different patterns")
    # (a matcher that keeps its states keeps them to the end)
    stacks = [(rx.keeps, rx.stack) for rx in rxs.values() if rx is not None]
    stack = max([v for keeps, v in stacks if not keeps], default=0) + sum(v for keeps, v in stacks if keeps)
    with mem.reserve(0, "character", extra_bytes=stack):
        for i, s in enumerate(x.data):
            p = split[i % k]
            if s is None or p is None:
                count += 1
            elif rxs[p] is not None:
                count += sum(1 for _ in rxs[p].pieces(s))
                chars += len(s)
            else:
                count += s.count(p) + 1 if p else len(s)
                chars += len(s)
        with mem.reserve(n, "list", (count, "character"), extra_bytes=CHAR_BYTES * chars + VECTOR_BYTES * n):
            out = []
            for i, s in enumerate(x.data):
                p = split[i % len(split)]
                if s is None or p is None:
                    parts = [s]
                elif rxs[p] is not None:
                    parts = [s[b:e] for b, e in rxs[p].pieces(s)]
                elif not p:
                    parts = list(s)
                else:
                    # (R 4.5.3 drops one empty piece at the end, never one at the start: ",a," is "" "a")
                    parts = s.split(p)
                    if not parts[-1]:
                        parts.pop()
                out.append(chr_(parts))
            return RList(out, _name_attrs(_names(x)))


# ---------------------------------------------------------------- operators on a match vector

def match_op(sess, call, args, op):
    """op on operands one of which is a match vector (regexpr(p, x) > 0, regexpr(p, x) - 1L): arithmetic keeps the
    match attributes of the operands as long as the result, the left one's where both have one, and none of an empty
    result of two operands; comparison and logic drop them, R 4.5.3."""
    vs = [v for _, v in args]
    if any(isinstance(v, RVector) and v.attrs and not set(v.attrs) <= MATCH_ATTRS for v in vs):
        raise NotSupported("operands with these attributes")
    r = op(sess, call, [(name, RVector(v.type, v.data) if isinstance(v, RVector) else v) for name, v in args])
    if call.fn.name in ("+", "-", "*", "/", "^", "%%", "%/%"):
        attrs = {}
        for v in reversed(vs):
            if isinstance(v, RVector) and v.attrs and len(v.data) == len(r.data) and (r.data or len(vs) == 1):
                attrs = {**attrs, **v.attrs}
        if attrs:
            return RVector(r.type, r.data, attrs)
    return r


def _framed(name, f):
    """f, its errors listing it on R's "Calls:" line, as R's own closure is: "Calls: f -> strsplit"."""
    def run(sess, call, args):
        given = {k for k, _ in args}
        try:
            # (arguments without names come from an assignment's target, which checks its own)
            # (and `regmatches<-` returns an empty x without them, and has its error for x and m before value's)
            x, m = (dict(args).get(k, MISSING) for k in ("x", "m"))
            skip = None in given or name == "regmatches<-" and (_empty(x) or other_lengths(x, m))
            for formal in () if skip else sess.formals[name].required:
                if formal not in given:
                    err = RError('argument "%s" is missing, with no default' % formal, call)
                    if formal == TEXT_FORMAL[name]:
                        err.frames = [getattr(call, "alias", None) or name, "is.factor"]
                    raise err
            return f(sess, call, args)
        except RError as err:
            if err.frames is None and err.call is call:
                err.frames = [getattr(call, "alias", None) or name]
            raise
    return run


ENTRIES = {"strrep": strrep, "chartr": chartr, "strtoi": strtoi, "grepl": grepl, "grep": grep,
           "sub": _substitute("sub", False), "gsub": _substitute("gsub", True), "regexpr": regexpr,
           "gregexpr": gregexpr, "regexec": regexec, "regmatches": regmatches, "regmatches<-": regmatches_assign, "strsplit": strsplit}
ENTRIES = {name: _framed(name, f) for name, f in ENTRIES.items()}
