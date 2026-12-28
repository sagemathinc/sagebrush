"""More of MATLAB's built-ins, for lib/_matlab.py: split, join, replace and
the functions that take text apart by a pattern or a position, the
conversions between numbers and binary or hexadecimal text (dec2bin,
dec2hex, bin2dec, hex2dec), sub2ind and ind2sub, and mat2cell, as their
documentation pages describe them.  Where a page leaves a case open,
these give an error rather than a guess (design/matlab.md).
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import _bi, _err, Cell, Char, Str, StrArr

_WSPACE = " \t\n\r\f\v"  # (isspace's characters)


# ------------------------------------------------------------------ text: split and replace


def _texts(v, name, what="str", gone=False):
    """v's elements as Python strings (with gone, a missing one as None; else
    it is refused), its dimensions, and whether it is a string (or string array): a character vector, string, string array or
    cell array of character vectors"""
    t = type(v)
    if t is Char:
        d = _m._dims(v)
        if len(d) > 2 or (d[0] > 1 and _m._numel(v) > 0):
            raise _err("%s: %s must be a character vector, not a character matrix." % (name, what))
        return [v.text()], (1, 1), False
    if t is Str:
        if v.s is None and not gone:
            raise _err("%s: %s must not be a missing string." % (name, what))
        return [v.s], (1, 1), True
    if t is StrArr:
        if not gone and any(s is None for s in v.a):
            raise _err("%s: %s must not contain missing strings." % (name, what))
        return list(v.a), v.shape, True
    if t is Cell:
        out = []
        for e in v.a:
            if type(e) is not Char:
                raise _err("%s: %s must be text: a cell array's elements must be character vectors." % (name, what))
            out.append(_texts(e, name, what)[0][0])
        return out, v.shape, False
    raise _err("%s: %s must be a string array, character vector or cell array of character vectors, not %s." % (name, what, _m.class_(v)))


def _as(strings, dims, isstr):
    """Python strings, column-major, as a string array or a cell array of
    character vectors, without trailing singleton dimensions (as Cell's are)"""
    dims = _m._canon_dims(dims)
    if isstr:
        return _m._strarr(list(strings), dims) if _m._prod(dims) != 1 else Str(strings[0])
    return Cell([Char(s) for s in strings], dims)


def _linear(sub, dims):
    k, stride = 0, 1
    for s, d in zip(sub, dims):
        k += s * stride
        stride *= d
    return k


def _subs(k, dims):
    out = []
    for d in dims:
        out.append(k % d)
        k //= d
    return out


@_bi("split")
def split_(nargout, *args, cut=None):
    """newStr = split(str), split(str, delimiter), split(str, delimiter, dim):
    str divided at the delimiters (whitespace characters when there is none),
    which the pieces do not include; [newStr, match] = split(...) also
    returns the delimiters found.

    With several delimiters the leftmost match is taken, and of those that
    begin at the same character the first listed.  Consecutive delimiters
    give empty pieces.  The pieces go along the first trailing dimension of
    str of size 1, or along dim.  With the default delimiter, Sagebrush
    refuses text that begins or ends with whitespace or has adjacent
    whitespace characters (MATLAB's documentation does not say what split
    makes of them): give the delimiter."""
    if args and isinstance(args[0], _m.ValueObj):
        # (a calendarDuration array: split into its date and time units)
        import _matlab_datetime
        return _matlab_datetime.split_(nargout, *args)
    if not 1 <= len(args) <= 3:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.")
    if nargout > 2:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    texts, dims, isstr = _texts(args[0], "split")
    if cut is not None:
        # (a pattern, _matlab_fn/text_pattern.py: cut(t) gives t's pieces and the delimiters found)
        delims = []
    elif len(args) >= 2:
        delims, _, _ = _texts(args[1], "split", "delimiter")
        if any(d == "" for d in delims):
            raise _err("split: a delimiter must not be empty.")
        if not delims:
            raise _err("split: delimiter must not be empty.")
    else:
        delims = list(_WSPACE)
        for t in texts:
            if t and (t[0] in _WSPACE or t[-1] in _WSPACE or any(a in _WSPACE and b in _WSPACE for a, b in zip(t, t[1:]))):
                raise _err("split: Sagebrush splits at whitespace only where it separates text, one whitespace character at a time; "
                           "for text that begins or ends with whitespace, or has adjacent whitespace characters, give the delimiter.")
    pieces, matches = [], []
    for t in texts:
        if cut is not None:
            p, mt = cut(t)
            pieces.append(p)
            matches.append(mt)
            continue
        p, mt = [], []
        start = i = 0
        while i < len(t):
            for d in delims:
                if t.startswith(d, i):
                    p.append(t[start:i])
                    mt.append(d)
                    i += len(d)
                    start = i
                    break
            else:
                i += 1
        p.append(t[start:])
        pieces.append(p)
        matches.append(mt)
    n = len(pieces[0]) if pieces else 1
    if any(len(p) != n for p in pieces):
        raise _err("split: every element of str must split into the same number of pieces; split them one at a time.")
    dims = list(dims)
    nonsingle = [k for k, d in enumerate(dims) if d != 1]
    transpose = False
    if len(args) == 3:
        dim = _m._int_arg(args[2], "dimension")
        if dim < 1:
            raise _err("split: dim must be a positive integer.")
        dim -= 1
        if dim < len(dims) and dims[dim] != 1:
            # (the documented case: an M-by-1 array's pieces along the rows, an N-by-M result)
            if dim == 0 and len(dims) == 2 and dims[1] == 1:
                transpose = True
                dims = [1, dims[0]]
            else:
                raise _err("split: str has more than one element along dimension %d, so the pieces cannot go along it." % (dim + 1))
    else:
        dim = nonsingle[-1] + 1 if nonsingle else 0
    while len(dims) <= dim:
        dims.append(1)

    def place(lists, count):
        od = list(dims)
        od[dim] = count
        out = [None] * _m._prod(od)
        for k, lst in enumerate(lists):
            sub = _subs(k, dims)
            for j, s in enumerate(lst):
                sub[dim] = j
                out[_linear(sub, od)] = s
        return _as(out, od, isstr)
    r = place(pieces, n)
    return r if nargout < 2 else [r, place(matches, n - 1)]


@_bi("replace")
def replace_(nargout, *args):
    """newStr = replace(str, old, new): every occurrence of old in str
    replaced by new, scanning from the left; occurrences do not overlap.
    old can list several substrings, new one or as many as old.  Where two
    of them begin at the same character the first listed is replaced if it
    is also the longest; otherwise Sagebrush gives an error, as MATLAB's
    documentation does not say which wins."""
    if len(args) != 3:
        raise _err("Not enough input arguments." if len(args) < 3 else "Too many input arguments.")
    texts, dims, _ = _texts(args[0], "replace", gone=True)
    olds, odims, _ = _texts(args[1], "replace", "old")
    news, ndims, _ = _texts(args[2], "replace", "new")
    if any(o == "" for o in olds):
        raise _err("replace: old must not be empty text.")
    if len(news) != 1 and (len(news) != len(olds) or tuple(ndims) != tuple(odims)):
        raise _err("replace: new must be one piece of text or the same size as old.")
    if len(news) == 1:
        news = news * len(olds)

    def one(t):
        if t is None:
            return None
        out = []
        i = 0
        while i < len(t):
            hits = [k for k, o in enumerate(olds) if t.startswith(o, i)]
            if not hits:
                out.append(t[i])
                i += 1
                continue
            k = hits[0]
            if any(len(olds[h]) > len(olds[k]) for h in hits):
                raise _err("replace: '%s' and '%s' both begin at character %d; Sagebrush does not choose between them." % (olds[k], olds[max(hits, key=lambda h: len(olds[h]))], i + 1))
            out.append(news[k])
            i += len(olds[k])
        return "".join(out)
    v = args[0]
    res = [one(t) for t in texts]
    if type(v) is Char:
        return Char(res[0])
    if type(v) is Str:
        return Str(res[0])
    return _as(res, dims, type(v) is StrArr)


@_bi("join")
def join_(nargout, *args):
    """newStr = join(str), join(str, delimiter), join(str, dim),
    join(str, delimiter, dim): the text of a string array or cell array of
    character vectors joined along dim (by default the last dimension whose
    size is not 1), with a space or the delimiter between the elements; the
    result has str's type and size 1 along dim.  An array of delimiters has
    one fewer element than str along dim, and along each other dimension
    either str's size or 1.  Delimiters are literal text."""
    if not 1 <= len(args) <= 3:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.")
    v = args[0]
    if type(v) not in (Str, StrArr, Cell):
        raise _err("join: str must be a string array or a cell array of character vectors, not %s." % _m.class_(v))
    texts, dims, isstr = _texts(v, "join")
    rest = list(args[1:])
    dim = None
    if rest and _m._isnumlike(rest[-1]) and type(rest[-1]) is not Char:
        dim = _m._int_arg(rest.pop(), "dimension")
        if dim < 1:
            raise _err("join: dim must be a positive integer.")
        dim -= 1
    if len(rest) > 1:
        raise _err("join: the arguments are str, then a delimiter, then dim.")
    S = list(dims)
    if dim is None:
        nonsingle = [k for k, d in enumerate(S) if d != 1]
        dim = nonsingle[-1] if nonsingle else 0
    while len(S) <= dim:
        S.append(1)
    n = S[dim]
    if n == 0:
        raise _err("join: str has no elements along dimension %d; Sagebrush does not join nothing (the page leaves the result open)." % (dim + 1))
    if rest:
        delims, ddims, _ = _texts(rest[0], "join", "delimiter")
        D = list(ddims)
    else:
        delims, D = [" "], [1, 1]
    while len(D) < len(S):
        D.append(1)
    if len(D) > len(S) and any(d != 1 for d in D[len(S):]):
        raise _err("join: delimiter has more dimensions than str.")
    D = D[:len(S)]
    single = len(delims) == 1
    if not single:
        bad = D[dim] != n - 1 or any(D[k] not in (1, S[k]) for k in range(len(S)) if k != dim)
        if bad:
            raise _err("join: delimiter must have %d element%s along dimension %d (one fewer than str), and along each other dimension str's size or 1." % (n - 1, "" if n == 2 else "s", dim + 1))
    O = list(S)
    O[dim] = 1
    out = []
    for k in range(_m._prod(O)):
        sub = _subs(k, O)
        parts = []
        for j in range(n):
            if j:
                if single:
                    parts.append(delims[0])
                else:
                    ds = [0 if D[q] == 1 else sub[q] for q in range(len(S))]
                    ds[dim] = j - 1
                    parts.append(delims[_linear(ds, D)])
            sub[dim] = j
            parts.append(texts[_linear(sub, S)])
            sub[dim] = 0
        out.append("".join(parts))
    return _as(out, O, isstr)


# ------------------------------------------------------------------ text by a pattern or a position


def _like_input(v, out, dims):
    """the results for v's elements in v's own class: a character vector, a string (array) or a cell array"""
    return Char(out[0]) if type(v) is Char else _as(out, dims, type(v) is not Cell)


def _for_each(v, dims, name, what):
    """a pattern, a position or new text for each element of a text array of size dims: one for all of them, or an
    array of that size"""
    n = _m._prod(dims)
    if _m._isnumlike(v) and type(v) is not Char:
        items = [float(x) for x in _m._farr(v).real.reshape(-1)]
        if any(not (x >= 0 and x == _math.floor(x)) or x == _math.inf for x in items):
            raise _err("%s: %s must be nonnegative integers." % (name, what))
        items, d = [int(x) for x in items], _m._dims(v)
    else:
        items, d, _ = _texts(v, name, what)
        if what != "the new text" and "" in items:
            raise _err("%s: %s must not be empty text." % (name, what))
    if len(items) == 1:
        return items * n
    if tuple(d) != tuple(dims):
        raise _err("%s: %s must be one value, or an array of the same size as str." % (name, what))
    return items


def _past(name, k):
    return _err("%s: the position is outside the text of element %d." % (name, k + 1))


def _extract(name, after):
    def f(nargout, *args):
        if len(args) != 2:
            raise _err("Not enough input arguments." if len(args) < 2 else "Too many input arguments.")
        texts, dims, isstr = _texts(args[0], name, gone=True)
        at = _for_each(args[1], dims, name, "the pattern or position")
        out = []
        for k, (t, p) in enumerate(zip(texts, at)):
            if t is None:
                out.append(None)
            elif type(p) is int:
                # (the character at the position is left out of either part)
                if not (p <= len(t) if after else 1 <= p <= len(t) + 1):
                    raise _past(name, k)
                out.append(t[p:] if after else t[:p - 1])
            else:
                i = t.find(p)
                # (no match: a missing string, or '' where text is character vectors)
                out.append((None if isstr else "") if i < 0 else t[i + len(p):] if after else t[:i])
        return _like_input(args[0], out, dims)
    f.__doc__ = ("%s(str, pat), %s(str, pos): the text %s the first match of pat, or the character at pos, which it does "
                 "not include" % (name, name, "after" if after else "before"))
    _bi(name)(f)


_extract("extractAfter", True)
_extract("extractBefore", False)


def _insert(name, after):
    def f(nargout, *args):
        if len(args) != 3:
            raise _err("Not enough input arguments." if len(args) < 3 else "Too many input arguments.")
        texts, dims, _ = _texts(args[0], name, gone=True)
        at = _for_each(args[1], dims, name, "the pattern or position")
        new = _for_each(args[2], dims, name, "the new text") if not _m._isnumlike(args[2]) or type(args[2]) is Char else None
        if new is None:
            raise _err("%s: the new text must be text." % name)
        out = []
        for k, (t, p, w) in enumerate(zip(texts, at, new)):
            if t is None:
                out.append(None)
            elif type(p) is int:
                i = p if after else p - 1
                if not 0 <= i <= len(t):
                    raise _past(name, k)
                out.append(t[:i] + w + t[i:])
            else:
                out.append(t.replace(p, p + w if after else w + p))
        return _like_input(args[0], out, dims)
    f.__doc__ = ("%s(str, pat, newText), %s(str, pos, newText): str with newText %s every match of pat, or the character "
                 "at pos" % (name, name, "after" if after else "before"))
    _bi(name)(f)


_insert("insertAfter", True)
_insert("insertBefore", False)


def _finders(p, dims, name, texts):
    if p.mclass != "pattern":
        raise _err("%s: the start and the end must be text, patterns or positions, not %s." % (name, p.mclass))
    import _matlab_fn.text_pattern
    return _matlab_fn.text_pattern.finders(p, dims, name, texts)


def _found(t, p, i):
    """the [start, end) of the first match in t of p, text or what finds a pattern, from i on; None if there is none"""
    if type(p) is not str:
        return p.find(t, i)
    k = t.find(p, i)
    return None if k < 0 else (k, k + len(p))


def _spans(name, args, extra):
    """extractBetween, replaceBetween and eraseBetween's arguments: the texts, their size, whether they are strings,
    for each text the [start, end) of every part between its two marks, and the arguments between these and the options"""
    if len(args) < 3 + extra:
        raise _err("Not enough input arguments.")
    opts = args[3 + extra:]
    texts, dims, isstr = _texts(args[0], name, gone=True)
    numeric = [_m._isnumlike(a) and type(a) is not Char for a in args[1:3]]
    if numeric[0] != numeric[1]:
        raise _err("%s: the start and the end must both be text or both be positions." % name)
    # (between patterns these are left out, between positions the characters there are included)
    inclusive = numeric[0]
    if opts:
        b = _m._text(opts[1]).lower() if len(opts) == 2 and _m._istext(opts[0]) and _m._istext(opts[1]) \
            and _m._text(opts[0]).lower() == "boundaries" else None
        if b not in ("inclusive", "exclusive"):
            raise _err("%s: the option is 'Boundaries', 'inclusive' or 'exclusive'." % name)
        inclusive = b == "inclusive"
    starts, ends = [_finders(a, dims, name, texts) if isinstance(a, _m.ValueObj) else _for_each(a, dims, name, what)
                    for a, what in ((args[1], "the start"), (args[2], "the end"))]
    spans = []
    for k, (t, a, b) in enumerate(zip(texts, starts, ends)):
        found = []
        if t is None:
            pass
        elif numeric[0]:
            i, j = (a - 1, b) if inclusive else (a, b - 1)
            if a < 1 or b > len(t) or i > j:
                raise _past(name, k)
            found.append((i, j))
        else:
            s = _found(t, a, 0)
            while s is not None:
                e = _found(t, b, s[1])
                if e is None:
                    break
                found.append((s[0], e[1]) if inclusive else (s[1], e[0]))
                if s[0] == e[1]:
                    raise _err("%s: patterns that match no characters at one place are not supported in Sagebrush." % name)
                s = _found(t, a, e[1])
        spans.append(found)
    return texts, dims, isstr, spans, args[3:3 + extra]


@_bi("extractBetween")
def extractBetween_(nargout, *args):
    """extractBetween(str, start, end), with 'Boundaries': the text between every start and the end after it, or from
    one position to another; the parts of each element along the first trailing dimension of str of size 1"""
    texts, dims, isstr, spans, _ = _spans("extractBetween", args, 0)
    parts = [[None] if t is None else [t[i:j] for i, j in s] for t, s in zip(texts, spans)]
    n = len(parts[0]) if parts else 1
    if any(len(p) != n for p in parts):
        raise _err("extractBetween: every element of str must have the same number of matches; extract from them one at a time.")
    dims = list(dims)
    big = [k for k, d in enumerate(dims) if d != 1]
    dim = big[-1] + 1 if big else 0
    while len(dims) <= dim:
        dims.append(1)
    # (that dimension is the last of size over 1, so the parts follow one another in column-major order)
    dims[dim] = n
    out = [p[k] for k in range(n) for p in parts]
    return _as(out, dims, isstr) if out or not isstr else StrArr([], dims)


def _replaced(texts, spans, new):
    out = []
    for t, found, w in zip(texts, spans, new):
        if t is not None:
            for i, j in reversed(found):
                t = t[:i] + w + t[j:]
        out.append(t)
    return out


@_bi("replaceBetween")
def replaceBetween_(nargout, *args):
    """replaceBetween(str, start, end, newText), with 'Boundaries': str with the text between every start and the end
    after it, or from one position to another, replaced"""
    texts, dims, _, spans, (new,) = _spans("replaceBetween", args, 1)
    if _m._isnumlike(new) and type(new) is not Char:
        raise _err("replaceBetween: the new text must be text.")
    return _like_input(args[0], _replaced(texts, spans, _for_each(new, dims, "replaceBetween", "the new text")), dims)


@_bi("eraseBetween")
def eraseBetween_(nargout, *args):
    """eraseBetween(str, start, end), with 'Boundaries': str without the text between every start and the end after it,
    or from one position to another"""
    texts, dims, _, spans, _ = _spans("eraseBetween", args, 0)
    return _like_input(args[0], _replaced(texts, spans, [""] * len(texts)), dims)


@_bi("count")
def count_(nargout, *args):
    """count(str, pat), count(str, pat, 'IgnoreCase', true): the number of matches of pat in each element of str, from
    the left, no text matched twice; of several patterns, all of their matches"""
    if len(args) not in (2, 4):
        raise _err("Not enough input arguments." if len(args) < 2 else "count: the option is 'IgnoreCase', true or false.")
    fold = False
    if len(args) == 4:
        if not _m._istext(args[2]) or _m._text(args[2]).lower() != "ignorecase":
            raise _err("count: the option is 'IgnoreCase', true or false.")
        fold = bool(_m.cond(args[3]))
    texts, dims, _ = _texts(args[0], "count")
    pats, _, _ = _texts(args[1], "count", "pat")
    if "" in pats and len(pats) > 1:
        raise _err("count: empty text among several patterns is not supported in Sagebrush.")
    if fold:
        texts, pats = [t.lower() for t in texts], [q.lower() for q in pats]
    out = []
    for t in texts:
        if len(pats) == 1:
            out.append(float(t.count(pats[0])))
            continue
        n = i = 0
        while i < len(t):
            hit = next((q for q in pats if t.startswith(q, i)), None)
            n += hit is not None
            i += len(hit) if hit is not None else 1
        out.append(float(n))
    return _m._box(np.array(out).reshape(_m._stored(dims)))


def _one_char(v, name, what):
    c = _m._text(v) if _m._istext(v) else None
    if c is None or len(c) != 1:
        raise _err("%s: the character to %s must be one character." % (name, what))
    return c


@_bi("strip")
def strip_(nargout, *args):
    """strip(str), strip(str, side), strip(str, c), strip(str, side, c): str without the whitespace, or the character c,
    at both ends or at the side 'left' or 'right'"""
    if not 1 <= len(args) <= 3:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.")
    rest, side, chars = list(args[1:]), "both", _WSPACE
    if rest and _m._istext(rest[0]) and (_m._text(rest[0]) or "").lower() in ("left", "right", "both"):
        side = _m._text(rest.pop(0)).lower()
    if len(rest) > 1:
        raise _err("strip: the side must be 'left', 'right' or 'both'.")
    if rest:
        chars = _one_char(rest[0], "strip", "remove")
    f = {"left": str.lstrip, "right": str.rstrip, "both": str.strip}[side]
    texts, dims, _ = _texts(args[0], "strip", gone=True)
    return _like_input(args[0], [None if t is None else f(t, chars) for t in texts], dims)


@_bi("pad")
def pad_(nargout, *args):
    """pad(str), pad(str, n), with a side and a character: str with spaces, or the character, added at the right, the
    left or both sides, to n characters or the longest element's length"""
    if not 1 <= len(args) <= 4:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.")
    texts, dims, _ = _texts(args[0], "pad", gone=True)
    rest, side, c = list(args[1:]), "right", " "
    n = max([len(t) for t in texts if t is not None], default=0)
    if rest and _m._isnumlike(rest[0]) and type(rest[0]) is not Char:
        x = _m._real_scalar(rest.pop(0), "numberOfCharacters")
        if not (x >= 0 and x == _math.floor(x) and _math.isfinite(x)):
            raise _err("pad: the number of characters must be a nonnegative integer.")
        n = int(x)
    if rest and _m._istext(rest[0]) and (_m._text(rest[0]) or "").lower() in ("left", "right", "both"):
        side = _m._text(rest.pop(0)).lower()
    if len(rest) > 1:
        raise _err("pad: the side must be 'left', 'right' or 'both'.")
    if rest:
        c = _one_char(rest[0], "pad", "pad with")
    # (admitted before it is made: a character of a Python string is four bytes at most)
    _m._admit_bytes(4 * sum(max(n - len(t), 0) for t in texts if t is not None), "pad to %d characters" % n)

    def one(t):
        k = max(n - len(t), 0) if t is not None else 0
        # (both sides: an odd one goes to the right, as pad's page shows)
        left = {"left": k, "right": 0, "both": k // 2}[side]
        return c * left + t + c * (k - left) if k else t
    return _like_input(args[0], [one(t) for t in texts], dims)


@_bi("erase")
def erase_(nargout, *args):
    """erase(str, match): str without the matches of match, one or several"""
    if len(args) != 2:
        raise _err("Not enough input arguments." if len(args) < 2 else "Too many input arguments.")
    return replace_(1, args[0], args[1], Char(""))


@_bi("reverse")
def reverse_(nargout, *args):
    """reverse(str): each element of str with its characters in the opposite order"""
    if len(args) != 1:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.")
    texts, dims, _ = _texts(args[0], "reverse", gone=True)
    return _like_input(args[0], [None if t is None else t[::-1] for t in texts], dims)


@_bi("append")
def append_(nargout, *args):
    """append(str1, ..., strN): the texts joined element by element, white space kept, with implicit expansion; a string
    array if any input is one, else a cell array if any is, else a character vector"""
    if not args:
        raise _err("Not enough input arguments.")
    acc = None
    for a in args:
        t, d, _ = _texts(a, "append", "an input", gone=True)
        if acc is None:
            acc = t, tuple(d)
        else:
            pairs, dims = _m._str_pairs(acc[0], acc[1], t, tuple(d))
            acc = [None if x is None or y is None else x + y for x, y in pairs], dims
    kinds = [type(a) for a in args]
    if Str in kinds or StrArr in kinds:
        return _as(acc[0], acc[1], True)
    return _as(acc[0], acc[1], False) if Cell in kinds else Char(acc[0][0])


@_bi("splitlines")
def splitlines_(nargout, *args):
    """splitlines(str): str divided at its newlines, as split does"""
    if len(args) != 1:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.")
    return split_(1, args[0], StrArr(["\r\n", "\n", "\r"], (1, 3)))


@_bi("strings")
def strings_(nargout, *args):
    """strings, strings(n), strings(m, n, ...): an array of strings without characters"""
    if any(_m._istext(a) for a in args):
        raise _err("strings: the sizes must be numeric.")
    d, _ = _m._dimsarg(args, "strings")
    with _m._made(d, 8, native=16):
        return _m._strarr([""] * _m._prod(d), d)


# ------------------------------------------------------------------ numbers as binary and hexadecimal text


def _base_text(name, args, radix):
    if not 1 <= len(args) <= 2:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.")
    D = args[0]
    cls = _m.class_(D)
    if not (_m._isnumlike(D) and type(D) is not _m.Sparse) or cls in ("cell", "struct", "string"):
        raise _err("%s: D must be a numeric, logical or char array, not %s." % (name, cls))
    mind = 0
    if len(args) == 2:
        x = _m._real_scalar(args[1], "minDigits")
        if not (x >= 0 and x == _math.floor(x) and _math.isfinite(x)):
            raise _err("%s: minDigits must be a nonnegative integer." % name)
        mind = int(x)
    A = _m._arr(D)
    if A.dtype.kind == "c":
        raise _err("%s: D must be real." % name)
    if A.size == 0:
        raise _err("%s: Sagebrush does not convert an empty array (MATLAB's documentation leaves the result open)." % name)
    vals = []
    for x in A.reshape(-1):  # (column-major: one row per element)
        if A.dtype.kind in "iu":
            v = int(x)
            if v < 0:
                raise _err("%s: Sagebrush does not convert negative values of an integer class (MATLAB's documentation leaves their width open); convert them to double first." % name)
        else:
            x = float(x)
            if not _math.isfinite(x):
                raise _err("%s: D must contain finite values." % name)
            if radix == 16 and x != _math.floor(x):
                raise _err("dec2hex: D must contain integers: %s has a fractional part." % _m._num2str_g(x))
            v = int(_math.floor(x))  # (dec2bin: the integer at most x)
        if not -(1 << 63) <= v < (1 << 64):
            raise _err("%s: D's values must be at least intmin('int64') and less than 2^64." % name)
        vals.append(v)
    lo = min(vals)
    pad = "0"
    if lo < 0:
        # (two's complement in the narrowest of 8, 16, 32 and 64 bits that holds every value)
        hi = max(vals)
        for w in (8, 16, 32, 64):
            if -(1 << (w - 1)) <= lo and hi < (1 << (w - 1)):
                break
        else:
            raise _err("%s: with negative values, D's values must fit in a signed 64-bit integer." % name)
        vals = [v + (1 << w) if v < 0 else v for v in vals]
        bits = w
    else:
        bits = 0
    digits = [format(v, "b" if radix == 2 else "X") for v in vals]
    per = 1 if radix == 2 else 4
    width = max(max(len(s) for s in digits), mind, bits // per)
    rows = []
    for s, v0 in zip(digits, vals):
        neg = bits and v0 >= (1 << (bits - 1))
        rows.append(("1" if radix == 2 else "F") * (width - len(s)) + s if neg else s.rjust(width, pad))
    return _m._rows_char(rows)


@_bi("dec2bin")
def dec2bin_(nargout, *args):
    """binStr = dec2bin(D), dec2bin(D, minDigits): the binary digits of the
    integers in D, one row per element, at least minDigits of them.
    Fractions are rounded down; negative numbers are two's complement in
    the narrowest of 8, 16, 32 and 64 bits that holds every element, and
    are padded with ones."""
    return _base_text("dec2bin", args, 2)


@_bi("dec2hex")
def dec2hex_(nargout, *args):
    """hexStr = dec2hex(D), dec2hex(D, minDigits): the hexadecimal digits
    (0-9, A-F) of the integers in D, one row per element, at least
    minDigits of them.  D must hold integers; negative numbers are two's
    complement in the narrowest of 8, 16, 32 and 64 bits that holds every
    element, and are padded with F."""
    return _base_text("dec2hex", args, 16)


_SUFFIX = {"u8": ("uint", 8), "u16": ("uint", 16), "u32": ("uint", 32), "u64": ("uint", 64),
           "s8": ("int", 8), "s16": ("int", 16), "s32": ("int", 32), "s64": ("int", 64)}


def _parse_base(name, t, radix):
    s = t.strip(" ")
    prefix = "0b" if radix == 2 else "0x"
    ok = "01" if radix == 2 else "0123456789abcdefABCDEF"
    kind = None
    if s[:2].lower() == prefix:
        s = s[2:]
        for suf in sorted(_SUFFIX, key=len, reverse=True):
            if s.endswith(suf) and len(s) > len(suf):
                kind = _SUFFIX[suf]
                s = s[:-len(suf)]
                break
    if not s or any(c not in ok for c in s):
        raise _err("%s: '%s' is not %s text." % (name, t, "binary" if radix == 2 else "hexadecimal"))
    if radix == 2 and len(s) > 53:
        raise _err("bin2dec: '%s' has more than 53 binary digits." % t)
    v = int(s, radix)
    if kind:
        sign, w = kind
        if v >= (1 << w):
            raise _err("%s: '%s' does not fit in its %s%d suffix's %d bits." % (name, t, sign, w, w))
        if sign == "int" and v >= (1 << (w - 1)):
            v -= 1 << w
    return v


def _from_base(name, args, radix, parse=_parse_base):
    if len(args) != 1:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.")
    v = args[0]
    t = type(v)
    if t is Char:
        d = _m._dims(v)
        if len(d) > 2:
            raise _err("%s: the text must be a character vector or matrix." % name)
        if _m._numel(v) == 0:
            raise _err("%s: Sagebrush does not convert empty text (MATLAB's documentation leaves the result open)." % name)
        texts, shape = v.rows(), (d[0], 1)
    elif t is Cell:
        texts = []
        for e in v.a:
            if type(e) is not Char or _m._dims(e)[0] > 1 and _m._numel(e) > 0:
                raise _err("%s: a cell array's elements must be character vectors." % name)
            texts.append(e.text())
        shape = (len(texts), 1)
    elif t is Str or t is StrArr:
        texts = [v.s] if t is Str else list(v.a)
        if any(s is None for s in texts):
            raise _err("%s: the text must not contain missing strings." % name)
        shape = (1, 1) if t is Str else v.shape
    else:
        raise _err("%s: the text must be a character array, cell array of character vectors or string array, not %s." % (name, _m.class_(v)))
    vals = [parse(name, s, radix) for s in texts]
    if any(abs(x) >= 2 ** 53 for x in vals):
        _m.warning_("%s: a value of at least flintmax (2^53) might not be represented exactly as a double." % name)
    def flt(x):
        try:
            return float(x)
        except OverflowError:
            return _math.inf  # (more than a double holds)
    return _m._box(np.array([flt(x) for x in vals], dtype=float).reshape(_m._stored(shape)))


@_bi("bin2dec")
def bin2dec_(nargout, *args):
    """D = bin2dec(binStr): the binary integers that binStr's text
    represents, as doubles: one per row of a character matrix or element
    of a cell array (a column), or per element of a string array (its
    shape).  The text may have the prefix 0b and a type suffix of binary
    literals (0b11111111s8 is -1); at most 53 digits.  Spaces around the
    digits are ignored; any other character is an error."""
    return _from_base("bin2dec", args, 2)


@_bi("hex2dec")
def hex2dec_(nargout, *args):
    """D = hex2dec(hexStr): the hexadecimal integers (0-9 and A-F or a-f)
    that hexStr's text represents, as doubles: one per row of a character
    matrix or element of a cell array (a column), or per element of a
    string array (its shape).  The text may have the prefix 0x and a type
    suffix of hexadecimal literals (0xFFs8 is -1).  Spaces around the
    digits are ignored; any other character is an error.  A value of at
    least flintmax gives a warning: it might not be exact."""
    return _from_base("hex2dec", args, 16)


# ------------------------------------------------------------------ subscripts and linear indices


def _size_vec(name, sz):
    a = _m._farr(sz, name) if _m._isnumlike(sz) and type(sz) is not Char else None
    if a is None or a.dtype.kind == "c" or a.size == 0 or min(_m._dims(sz)) != 1 and a.size != 1 or len(_m._dims(sz)) > 2:
        raise _err("%s: sz must be a vector of positive integers." % name)
    d = [float(x) for x in a.reshape(-1)]
    if any(not (x >= 1 and x == _math.floor(x) and _math.isfinite(x)) for x in d):
        raise _err("%s: sz must be a vector of positive integers." % name)
    return [int(x) for x in d]


def _int_array(name, v, what):
    if not _m._isnumlike(v) or type(v) is Char or type(v) is _m.Sparse:
        raise _err("%s: %s must be numeric, not %s." % (name, what, _m.class_(v)))
    a = _m._arr(v)
    if a.dtype.kind == "c":
        raise _err("%s: %s must be real." % (name, what))
    f = a.astype(float) if a.dtype.kind != "f" else a
    if f.size and (not np.all(np.isfinite(f)) or np.any(f != np.floor(f)) or np.any(f < 1)):
        raise _err("%s: %s must be positive integers." % (name, what))
    return a, _m._dims(v)


_EXACT = 2 ** 53  # (every integer up to it is a double)


def _exact(name, vals):
    """Python integers as doubles, refused unless each is one exactly"""
    out = np.array([float(v) for v in vals], dtype=float)
    for v, f in zip(vals, out.reshape(-1)):
        if int(f) != v:
            raise _err("%s: the result %d is not exactly a double (above 2^53); Sagebrush does not round it." % (name, v))
    return out


@_bi("sub2ind")
def sub2ind_(nargout, *args):
    """ind = sub2ind(sz, I1, ..., In): the linear indices of the elements
    at subscripts I1, ..., In of an array of size sz: one subscript for
    each element of sz (trailing ones may be added).  The subscripts are
    arrays of the same size, or scalars, which expand.  The arithmetic is
    exact; an index above 2^53 that is not exactly a double is an error."""
    if len(args) < 2:
        raise _err("Not enough input arguments.")
    d = _size_vec("sub2ind", args[0])
    subs = [_int_array("sub2ind", v, "the subscripts") for v in args[1:]]
    n = len(subs)
    if n < len(d):
        raise _err("sub2ind: give one subscript for each of sz's %d dimensions." % len(d))
    d = d + [1] * (n - len(d))
    shapes = {dims for a, dims in subs if a.size != 1}
    if len(shapes) > 1:
        raise _err("sub2ind: the subscripts must be the same size, or scalars.")
    shape = shapes.pop() if shapes else (1, 1)
    count = _m._prod(shape)
    for k, ((a, _), dk) in enumerate(zip(subs, d)):
        if a.size and float(np.max(a)) > dk:
            raise _err("sub2ind: subscript %d is out of range: at most %d." % (k + 1, dk))
    if _m._prod(d) <= _EXACT:
        # (every partial sum is an integer of at most prod(sz): exact in doubles)
        ind = np.zeros(count)
        stride = 1
        for (a, _), dk in zip(subs, d):
            ind = ind + (a.reshape(-1).astype(float) - 1) * stride
            stride *= dk
        return _m._box((ind + 1).reshape(_m._stored(shape)))
    # (larger arrays: in integers, then refused if a result is not a double exactly)
    cols = [[int(x) for x in a.reshape(-1)] for a, _ in subs]
    out = []
    for i in range(count):
        v, stride = 0, 1
        for col, dk in zip(cols, d):
            v += (col[i if len(col) > 1 else 0] - 1) * stride
            stride *= dk
        out.append(v + 1)
    return _m._box(_exact("sub2ind", out).reshape(_m._stored(shape)))


@_bi("ind2sub")
def ind2sub_(nargout, *args):
    """[I1, ..., In] = ind2sub(sz, ind): the subscripts of the elements at
    linear indices ind of an array of size sz, each the size of ind.  With
    fewer outputs than sz has elements, the last output counts along the
    remaining dimensions taken together; the last subscript is not bounded,
    the array growing along its last dimension as indexing would.  sz has
    two or more elements (a scalar is an error since R2024b: [n 1] for a
    column).  The arithmetic is exact; a subscript above 2^53 that is not
    exactly a double is an error."""
    if len(args) != 2:
        raise _err("Not enough input arguments." if len(args) < 2 else "Too many input arguments.")
    d = _size_vec("ind2sub", args[0])
    if len(d) < 2:
        # (R2024b: "a scalar input for sz results in an error")
        raise _err("ind2sub: sz must be a vector of positive integers with two or more elements; for a column of n elements, give [n 1].")
    a, shape = _int_array("ind2sub", args[1], "ind")
    k = max(1, nargout)
    if k < len(d):
        d = d[:k - 1] + [_m._prod(d[k - 1:])]
    d = d + [1] * (k - len(d))
    if not a.size or float(np.max(a)) + max(d) < 2.0 ** 52:
        # (then r // d and r mod d of doubles are exact: r/d rounds to no integer above it)
        r = a.reshape(-1).astype(float) - 1
        outs = []
        for j in range(k - 1):
            outs.append(np.mod(r, d[j]) + 1)
            r = np.floor(r / d[j])
        outs.append(r + 1)
    else:
        # (in integers, then refused if a subscript is not a double exactly)
        rs = [int(x) - 1 for x in a.reshape(-1)]
        cols = []
        for j in range(k - 1):
            cols.append([x % d[j] + 1 for x in rs])
            rs = [x // d[j] for x in rs]
        cols.append([x + 1 for x in rs])
        outs = [_exact("ind2sub", c) for c in cols]
    outs = [_m._box(o.reshape(_m._stored(shape))) for o in outs]
    return outs[0] if k == 1 else outs


# ------------------------------------------------------------------ mat2cell


@_bi("mat2cell")
def mat2cell_(nargout, *args):
    """C = mat2cell(A, dim1Dist, ..., dimNDist): A divided into the cells of
    C, dimKDist giving the sizes of the pieces along dimension K, which
    must add up to A's size there.  Dimensions without a distribution are
    not divided: C = mat2cell(A, rowDist) is a column of cells."""
    if len(args) < 2:
        raise _err("Not enough input arguments.")
    A = args[0]
    if _m._iscallable(A):
        raise _err("mat2cell: A must be an array, not a function handle.")
    D = list(_m._dims(A))
    dists = []
    for k, v in enumerate(args[1:]):
        if not _m._isnumlike(v) or type(v) is Char or type(v) is _m.Sparse:
            raise _err("mat2cell: the distributions must be numeric vectors.")
        a = _m._farr(v, "mat2cell")
        f = [float(x) for x in a.reshape(-1)] if a.dtype.kind != "c" else None
        if f is None or a.size and min(_m._dims(v)) != 1 or any(not (x >= 0 and x == _math.floor(x)) for x in f):
            raise _err("mat2cell: the distribution for dimension %d must be a vector of nonnegative integers." % (k + 1))
        dists.append([int(x) for x in f])
    nd = max(len(D), len(dists))
    D = D + [1] * (nd - len(D))
    dists = dists + [[D[k]] for k in range(len(dists), nd)]
    for k in range(nd):
        if sum(dists[k]) != D[k]:
            raise _err("mat2cell: the distribution for dimension %d adds up to %d, not to A's size there, %d." % (k + 1, sum(dists[k]), D[k]),
                       "MATLAB:mat2cell:VectorSumMismatch")
    starts = [np.concatenate([[0], np.cumsum(dk)[:-1]]).astype(int) if dk else [] for dk in dists]
    cdims = [len(dk) for dk in dists]
    out = []
    for c in range(_m._prod(cdims)):
        sub = _subs(c, cdims)
        idx = []
        for k in range(nd):
            s, n = int(starts[k][sub[k]]), dists[k][sub[k]]
            idx.append(np.arange(s + 1, s + n + 1, dtype=float).reshape((n, 1)) if n != 1 else float(s + 1))
        out.append(_m.index(A, idx))
    return Cell(out, cdims)


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
