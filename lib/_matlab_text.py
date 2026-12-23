"""Tokenization and conversion from text in an arbitrary base."""

import _matlab as _m
from _matlab import Char, _bi, _bs, _err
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


_m._lazy_loaded("_matlab_text")
