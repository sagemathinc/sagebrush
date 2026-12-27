"""namelengthmax, matlab.lang.makeValidName and matlab.lang.makeUniqueStrings (lib/_matlab_fn/__init__.py: a file for
each area, loaded at its first call).

The rules are those of the functions' documentation pages; where a page leaves a result open, the function refuses."""

import re

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, _err
from _matlab_fn import bi, bs
from _matlab_more import _as, _texts

_MAX = 2048  # (namelengthmax's page: since R2025a)
_VALID = "matlab.lang.makeValidName"
_UNIQUE = "matlab.lang.makeUniqueStrings"
_IDENT = re.compile(r"[A-Za-z][A-Za-z0-9_]*\Z")
_SPACE = " \t\n\r\f\v"
_AFTER_SPACE = re.compile("[%s]+([a-z]?)" % _SPACE)
_INVALID = re.compile(r"[^A-Za-z0-9_]")


def _result(v, strings, dims, isstr):
    return Char(strings[0]) if type(v) is Char else _as(strings, dims, isstr)


def _flags(v, flags, dims):
    if len(flags) == 1:
        return flags[0]
    return _m._box(np.array(flags, dtype=bool).reshape(_m._stored(dims)))


@bs("namelengthmax")
def namelengthmax_():
    """the greatest length of a name: of a variable, a field, a function or a class"""
    return float(_MAX)


# ------------------------------------------------------------------ makeValidName


def _hex(m):
    c = ord(m.group())
    if not 16 <= c < 128:
        raise _err("%s: ReplacementStyle 'hex' is supported for ASCII characters only (not for character code %d)." % (_VALID, c))
    return "0x%02X" % c


_STYLES = {"underscore": "_", "delete": "", "hex": _hex}


def _valid(s, style, prefix):
    """whitespace deleted, a lowercase letter after it made uppercase; then the other characters that a name can't have;
    then the prefix where no letter is first"""
    if _IDENT.match(s):
        r = s
    else:
        for c in s:
            if ord(c) > 0xFFFF or c.isspace() and not c.isascii():
                raise _err("%s: the character with code %d is not supported." % (_VALID, ord(c)))
        if re.match("[%s]+[a-z]" % _SPACE, s):
            raise _err("%s: whitespace before a first lowercase letter is not supported: the documentation leaves open "
                       "whether that letter becomes uppercase. Use strtrim first." % _VALID)
        r = _INVALID.sub(_STYLES[style], _AFTER_SPACE.sub(lambda m: m.group(1).upper(), s))
        if not _IDENT.match(r):
            r = prefix + r
    if r in _m._MKW:
        raise _err("%s: '%s' is a MATLAB keyword, which is not supported here." % (_VALID, r))
    if len(r) > _MAX:
        raise _err("%s: a name longer than namelengthmax (%d) characters is not supported." % (_VALID, _MAX))
    return r


def _scalar_text(v, what):
    strings, dims, _ = _texts(v, _VALID, what)
    if type(v) is Cell or len(strings) != 1:
        raise _err("%s: %s must be a character vector or string scalar." % (_VALID, what))
    return strings[0]


@bi("matlab.lang.makeValidName")
def makeValidName_(nargout, S, *options):
    """[N, modified] = matlab.lang.makeValidName(S, ReplacementStyle=..., Prefix=...)"""
    strings, dims, isstr = _texts(S, _VALID, "S")
    style, prefix = "underscore", "x"
    if len(options) % 2:
        raise _err("%s: the options must be pairs of a name and a value." % _VALID)
    for name, value in zip(options[::2], options[1::2]):
        name = _scalar_text(name, "an option's name")
        if name.lower() == "replacementstyle":
            style = _scalar_text(value, "ReplacementStyle")
            if style not in _STYLES:
                raise _err("%s: ReplacementStyle must be 'underscore', 'delete' or 'hex'." % _VALID)
        elif name.lower() == "prefix":
            prefix = _scalar_text(value, "Prefix")
            if not _IDENT.match(prefix) or prefix in _m._MKW or len(prefix) > _MAX:
                raise _err("%s: Prefix must be a valid name: a letter, then letters, digits and underscores, and not a "
                           "keyword." % _VALID)
        else:
            raise _err("%s: unknown option '%s' (the options are ReplacementStyle and Prefix)." % (_VALID, name))
    out = [_valid(s, style, prefix) for s in strings]
    r = _result(S, out, dims, isstr)
    return r if nargout < 2 else [r, _flags(S, [a != b for a, b in zip(strings, out)], dims)]


# ------------------------------------------------------------------ makeUniqueStrings


def _which(v, dims, n):
    """whichStringsIdx as a list of positions from 0"""
    a = _m._arr(v)
    if _m.class_(v) == "logical":
        if tuple(_m._dims(v)) != tuple(dims):
            raise _err("%s: a logical whichStringsIdx must have the size of S." % _UNIQUE)
        return np.flatnonzero(a.reshape(-1)).tolist()
    if tuple(_m._dims(v)) == (0, 0):
        raise _err("%s: [] as the second input is not supported; use {} to exclude no strings." % _UNIQUE)
    if a.dtype.kind == "c":
        raise _err("%s: whichStringsIdx must be real." % _UNIQUE)
    k = a.reshape(-1).tolist()
    if not all(1 <= i <= n and i == int(i) for i in k):
        raise _err("%s: whichStringsIdx must hold linear indices into S, from 1 to %d." % (_UNIQUE, n))
    if any(i >= j for i, j in zip(k, k[1:])):
        raise _err("%s: whichStringsIdx is supported in increasing order only." % _UNIQUE)
    return [int(i) - 1 for i in k]


def _unique(strings, which, excluded, limit):
    """strings with those at the places which made different from each other, from the others and from excluded"""
    out = list(strings)
    chosen = set(which)
    taken = set(excluded)
    taken.update(s for i, s in enumerate(strings) if i not in chosen)
    later = {}  # (the strings still to come, counted: each may stay as it is)
    for i in which:
        s = out[i] = strings[i] if limit is None else strings[i][:limit]
        later[s] = later.get(s, 0) + 1
    following = {}  # (stem, digits) -> the first number not tried yet: a taken string stays taken
    for i in which:
        s = out[i]
        later[s] -= 1
        if s in taken:
            digits = 1
            while True:
                stem = s if limit is None else s[:max(0, limit - 1 - digits)]
                if limit is not None and (digits >= limit or s and not stem):
                    raise _err("%s: the strings can't be made unique with at most %d characters each." % (_UNIQUE, limit))
                k = following.get((stem, digits), 10 ** (digits - 1))
                while k < 10 ** digits and stem + "_%d" % k in taken:
                    k += 1
                following[stem, digits] = k
                if k < 10 ** digits:
                    break
                digits += 1
            s = out[i] = stem + "_%d" % k
            if later.get(s):
                raise _err("%s: '%s' would be the new name of a duplicate and is also a later element of S; this is not "
                           "supported, as the documentation leaves open which of them changes." % (_UNIQUE, s))
        taken.add(s)
    return out


@bi("matlab.lang.makeUniqueStrings")
def makeUniqueStrings_(nargout, S, second=None, maxlength=None):
    """[U, modified] = matlab.lang.makeUniqueStrings(S, excludedStrings or whichStringsIdx, maxStringLength)"""
    strings, dims, isstr = _texts(S, _UNIQUE, "S")
    which, excluded = range(len(strings)), ()
    if second is not None:
        if _m._isnumlike(second) and not _m._istext(second):
            which = _which(second, dims, len(strings))
        else:
            excluded = _texts(second, _UNIQUE, "excludedStrings")[0]
    limit = None
    if maxlength is not None:
        ok = _m._isnumlike(maxlength) and not _m._istext(maxlength) and _m._numel(maxlength) == 1
        x = _m._arr(maxlength).reshape(-1)[0].item() if ok else None
        if not ok or isinstance(x, complex) or not 0 <= x < float("inf") or x != int(x):
            raise _err("%s: maxStringLength must be a nonnegative integer." % _UNIQUE)
        limit = int(x)
    out = _unique(strings, which, excluded, limit)
    r = _result(S, out, dims, isstr)
    return r if nargout < 2 else [r, _flags(S, [a != b for a, b in zip(strings, out)], dims)]
