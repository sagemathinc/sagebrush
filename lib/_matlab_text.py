"""Tokenization, splitting at delimiters and conversion from text in an arbitrary base."""

import re as _re

import _matlab as _m
from _matlab import (Cell, Char, Str, StrArr, _bi, _bs, _err, _escapes, _flag_arg, _istext, _one_row, _strarr,
    _strings_of, _text)
from _matlab_more import _WSPACE, _as, _from_base, _texts


@_bi("strtok")
def strtok_(nargout, s, delimiters=None):
    texts, shape, isstr = _texts(s, "strtok")
    chars = _WSPACE if delimiters is None else "".join(_texts(delimiters, "strtok", "delimiters")[0])
    delim = set(chars)
    tokens, remains = [], []
    for text in texts:
        start = 0
        while start < len(text) and text[start] in delim:
            start += 1
        end = start
        while end < len(text) and text[end] not in delim:
            end += 1
        tokens.append(text[start:end])
        remains.append(text[end:])

    def result(parts):
        return Char(parts[0]) if type(s) is Char else _as(parts, shape, isstr)
    return result(tokens) if nargout <= 1 else [result(tokens), result(remains)]


def _parse_digits(name, text, radix):
    s = text.strip(" ")
    digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"[:radix]
    valid = digits + digits.lower()
    if not s:
        raise _err("base2dec: Sagebrush does not convert empty text (MATLAB's documentation leaves the result open).")
    if any(c not in valid for c in s):
        raise _err("base2dec: invalid digit for base %d." % radix)
    return int(s, radix)


@_bs("base2dec")
def base2dec_(s, base):
    radix = _m._int_arg(base, "base")
    if not 2 <= radix <= 36:
        raise _err("base2dec: base must be an integer between 2 and 36.")
    return _from_base("base2dec", [s], radix, _parse_digits)


@_bs("isStringScalar")
def isstringscalar_(x):
    return type(x) is Str or type(x) is StrArr and len(x.a) == 1


def _converted(nargout, args, one):
    if nargout > len(args):
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    out = [one(a) for a in args]
    return out[0] if nargout <= 1 else out[:nargout]


@_bi("convertStringsToChars")
def convertstringstochars_(nargout, *args):
    """each string scalar as a character vector, each string array as a cell array of them, other values as they are"""
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")

    def one(a):
        if isstringscalar_(a):
            return Char(_m._text(a) or "")
        return Cell([Char(t or "") for t in a.a], a.shape) if type(a) is StrArr else _m.cp(a)
    return _converted(nargout, args, one)


@_bi("convertCharsToStrings")
def convertcharstostrings_(nargout, *args):
    """each character array as a string scalar (a matrix's characters column by column), each cell array of character
    vectors as a string array, other values as they are"""
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")

    def one(a):
        if type(a) is Char:
            return Str("".join(chr(int(c)) for c in a.a.reshape(-1).tolist()))
        if type(a) is Cell and all(type(e) is Char and len(_m._dims(e)) == 2 and _m._dims(e)[0] <= 1 for e in a.a):
            return _m._strarr([e.text() for e in a.a], a.shape)
        return _m.cp(a)
    return _converted(nargout, args, one)


@_bi("strsplit")
def strsplit_(nargout, s, *args):
    t = _one_row(s, "strsplit")
    if t is None:
        raise _err("strsplit of a missing string is not supported in Sagebrush.")
    delims = None
    collapse = True
    rest = list(args)
    if rest and _istext(rest[0]) and _text(rest[0]) is None:
        raise _err("strsplit: the text to split at must not be a missing string.")
    if rest and not (_istext(rest[0]) and _text(rest[0]).lower() in ("collapsedelimiters", "delimitertype")):
        d = rest.pop(0)
        delims = [_one_row(e, "strsplit") for e in d.a] if type(d) is Cell else _strings_of(d) if type(d) is StrArr else [_one_row(d, "strsplit")]
        if not delims:
            raise _err("strsplit: an empty cell array names no place to split at.")
        if any(e is None for e in delims):
            raise _err("strsplit: a delimiter must not be a missing string.")
    # (its page's options, CollapseDelimiters and DelimiterType; another is refused)
    if len(rest) % 2:
        raise _err("strsplit: options must come in name-value pairs.")
    while rest:
        name = rest.pop(0)
        k = _text(name).lower() if _istext(name) else None
        v = rest.pop(0)
        if k == "collapsedelimiters":
            collapse = _flag_arg(v, "CollapseDelimiters")
        elif k == "delimitertype" and _istext(v) and _text(v).lower() == "simple":
            pass
        elif k == "delimitertype" and _istext(v) and _text(v).lower() == "regularexpression":
            # (a regular expression's matching has no bound on its work in Sagebrush: refused,
            # with regexp's 'split' for the cases a caller accepts that for)
            raise _err("strsplit: 'DelimiterType', 'RegularExpression' is not supported in Sagebrush; use regexp(str, expression, 'split').")
        else:
            raise _err("strsplit: the option '%s' is not supported." % (k if k is not None else "?"))
    if delims is None:
        delims = [" ", "\f", "\n", "\r", "\t", "\v"]
    else:
        delims = [_escapes(e) for e in delims]
        if any(d == "" for d in delims):
            raise _err("strsplit: an empty delimiter is not supported.")
    # (the delimiters tried in the order given: where two match at one place, the first listed wins, as the page's
    # overlapping-delimiters example shows: {', ', ', and '} leaves 'and tomato')
    pat = "|".join(_re.escape(d) for d in delims)
    if collapse:
        pat = "(?:%s)+" % pat
    parts = _re.split(pat, t)
    # (the matches only when asked for: a second list as long as the parts doubles the memory of a long split, which
    # the 128 MiB heap of a 70000-piece split does not have room for (Codex round 2 on #8400))
    found = [m.group(0) for m in _re.finditer(pat, t)] if nargout >= 2 else []
    if type(s) is Str:
        # (a string scalar's parts and matches are string arrays, as the page says for string input)
        C = _strarr(parts, (1, len(parts)))
        M = _strarr(found, (1, len(found))) if found else StrArr([], (1, 0))
    else:
        C = Cell([Char(p) for p in parts], (1, len(parts)))
        # ([C, matches] = strsplit(...): the delimiters as they appear, one fewer than C, collapsed runs as one)
        M = Cell([Char(m) for m in found], (1, len(found)))
    return C if nargout < 2 else [C, M]


_m._lazy_loaded("_matlab_text")
