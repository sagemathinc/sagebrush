"""MATLAB formatted input, from the streams opened by fopen and from text, and byte positions on the streams."""

import math as _math
import re as _re

import numpy as np

import _matlab as _m
from _matlab import Char, _arr, _bi, _box, _bs, _dims, _err, _fh, _istext, _text
from _matlab_more import _WSPACE


@_bs("ftell")
def ftell_(fid):
    fh = _fh(fid)
    try:
        return float(fh.tell())
    except OSError:
        return -1.0


@_bs("fseek")
def fseek_(fid, offset, origin=Char("bof")):
    """fseek(fid, offset, origin): 0, or -1 when the position is before the file's start or after its end (the
    position then stays)"""
    fh = _fh(fid)
    if _istext(origin):
        key = _text(origin).lower()
    else:
        key = float(_m._scalar(origin)) if _m._isnumlike(origin) and _m._numel(origin) == 1 and not np.iscomplexobj(_m._arr(origin)) else None
    base = {"bof": 0, -1.0: 0, "cof": 1, 0.0: 1, "eof": 2, 1.0: 2}.get(key)
    if base is None:
        raise _err("fseek: the origin must be 'bof', 'cof', 'eof', -1, 0 or 1.")
    n = float(_m._scalar(offset))
    if n != _math.floor(n):
        raise _err("fseek: the offset must be an integer.")
    try:
        now = fh.tell()
        end = fh.raw.seek(0, 2)
        fh.raw.seek(now)
        to = int(n) + (0, now, end)[base]
        if not 0 <= to <= end:
            return -1.0
        fh.seek(to)
        return 0.0
    except OSError:
        return -1.0


# (a number with a decimal point is not an integer, nor is 08 an octal one: %d and %i match nothing there, MathWorks'
# answer 98326.  _scan_format allows the point where the format has one next, as in %d.%d or, repeated, .%d)
_SCAN_NUM = {
    "d": r"[+-]?[0-9]+(?![0-9]|\.[0-9])", "u": r"[+-]?[0-9]+(?![0-9]|\.[0-9])", "o": r"[+-]?[0-7]+",
    "x": r"[+-]?(?:0[xX])?[0-9a-fA-F]+",
    "i": r"[+-]?(?:0[xX][0-9a-fA-F]+|0[0-7]*(?![0-9]|\.[0-9])|[1-9][0-9]*(?![0-9]|\.[0-9]))",
    "f": r"[+-]?(?:(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?|[Ii][Nn][Ff]|[Nn][Aa][Nn])",
}


def _scan_set(body, name):
    """the pattern of %[body]: the characters listed, ranges such as a-z, or with ^ first all the others"""
    neg = body.startswith("^")
    chars = body[1:] if neg else body
    if not neg and any(c.isspace() for c in chars):
        # (the page has a match end at white space, whatever is listed)
        raise _err("%s: white space in a bracket pattern is not supported in Sagebrush yet." % name)
    out, k = [], 0
    while k < len(chars):
        if chars[k + 1:k + 2] == "-" and k + 2 < len(chars):
            if chars[k] > chars[k + 2]:
                raise _err("%s: the range %s in a bracket pattern is reversed." % (name, chars[k:k + 3]))
            out.append(_re.escape(chars[k]) + "-" + _re.escape(chars[k + 2]))
            k += 3
        else:
            out.append(_re.escape(chars[k]))
            k += 1
    return "[%s%s]+" % ("^" if neg else "", "".join(out))


def _scan_format(fmt, name):
    """Compile the format before reading. Literal text must match, spaces skip any whitespace."""
    parts = []
    i = 0
    while i < len(fmt):
        if fmt[i] != "%" or fmt.startswith("%%", i):
            parts.append((fmt[i], None, False, None))
            i += 2 if fmt[i] == "%" else 1
            continue
        spec = _re.match(r"%(\*?)([0-9]*)(l?[diuox]|[efgcs]|\[\^?\]?[^\]]*\])", fmt[i:])
        if not spec:
            raise _err("%s: this conversion is not supported in Sagebrush yet." % name)
        skip, width, code = spec.groups()
        width = int(width) if width else None
        if width == 0:
            raise _err("%s: field widths must be positive." % name)
        if code.startswith("["):
            if code[1:-1] in ("", "^"):
                raise _err("%s: this conversion is not supported in Sagebrush yet." % name)
            pattern = _scan_set(code[1:-1], name)
            code = "["
        else:
            key = "f" if code in ("e", "g") else code[-1]
            pattern = _SCAN_NUM.get(key, "[^" + _WSPACE + "]+" if key == "s" else r"[\s\S]+")
        i += spec.end()
        if code[-1] in "dui" and (fmt[i] if i < len(fmt) else fmt[0]) == ".":
            pattern = pattern.replace(r"|\.[0-9]", "")
        parts.append((code, _re.compile(pattern), bool(skip), width))
    if not any(p[1] for p in parts):
        raise _err("%s: format must contain a conversion." % name)
    return parts


def _scan_value(code, s):
    if code in ("e", "f", "g"):
        return float(s)
    kind = code[-1]
    base = {"o": 8, "x": 16}.get(kind, 10)
    if kind == "i" and s.lstrip("+-").startswith("0"):
        base = 16 if "x" in s.lower() else 8
    n = int(s, base)
    bits = 64 if code.startswith("l") else 32
    if kind in "uox":
        return min(n, (1 << bits) - 1) % (1 << bits)
    return min(max(n, -(1 << (bits - 1))), (1 << (bits - 1)) - 1)


@_bi("fscanf")
def fscanf_(nargout, fid, fmt, size=None):
    result, fields, _, _, _ = _scan("fscanf", _fh(fid), "", fmt, size)
    return result if nargout <= 1 else [result, fields]


@_bi("sscanf")
def sscanf_(nargout, s, fmt, size=None):
    """[A,n,errmsg,nextindex] = sscanf(str, formatSpec, sizeA): numbers and text read from text in a format"""
    if nargout > 4:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    if type(s) is Char:
        # (a character matrix is read down its columns)
        data = s.text()
    elif _istext(s) and _text(s) is not None:
        data = _text(s)
    else:
        raise _err("First argument must be a text scalar.", "MATLAB:badstringarg1_mx")
    if not _istext(fmt) or _text(fmt) is None:
        raise _err("Invalid format.", "MATLAB:badformat_mx")
    result, _, count, failed, pos = _scan("sscanf", None, data, fmt, size)
    if nargout <= 1:
        return result
    message = "Input file or string does not contain specified format." if failed else ""
    return [result, count, Char(message), float(pos + 1)]


def _scan(name, fh, data, fmt, size=None):
    """the fields of the stream fh, or of the text data without one, in the format: (the array, the numbers of fields
    and of elements read, whether they ended at a mismatch, the position in data after them)"""
    parts = _scan_format(_m._escapes(_text(fmt)), name)
    codes = {code for code, pattern, _, _ in parts if pattern is not None}
    text = codes <= {"s", "c", "["}
    dtype = np.int64 if codes <= {"ld", "li"} else np.uint64 if codes <= {"lu", "lo", "lx"} else np.float64
    rows, want = None, _math.inf
    if size is not None:
        if _istext(size) or _dims(size) not in ((1, 1), (1, 2)) or _arr(size).dtype.kind == "c":
            raise _err("%s: invalid size." % name)
        sz = [float(x) for x in _arr(size).reshape(-1)]
        if any(not (v > 0 and (v == _math.inf or v.is_integer())) for v in sz) or (len(sz) == 2 and sz[0] == _math.inf):
            raise _err("%s: invalid size." % name)
        rows = int(sz[0]) if len(sz) == 2 else None
        if sz[-1] != _math.inf:
            want = (rows or 1) * int(sz[-1])

    # Start with a small window (smaller for the few fields of a call in a loop), extending it when a field crosses the
    # boundary.
    # The byte offset, unlike a character index, is also correct after non-ASCII text.
    def nbytes(s):
        return len(s.encode("utf-8")) if fh.enc == "utf-8" else len(s)
    start = 0 if fh is None else fh.tell()
    vals = []
    pos = i = fields = 0
    eof = fh is None
    ended = failed = numbers = False
    if eof:
        _m._admit_bytes(48 * len(data), name)
    window = 256 if want <= 8 else 8192
    try:
        while fields < want:
            code, pattern, skip, width = parts[i]
            if code in _WSPACE or (pattern is not None and code not in ("c", "[")):
                while pos < len(data) and data[pos] in _WSPACE:
                    pos += 1
            if pos == len(data) and eof:
                ended = True
                break
            if code == "c" and pattern is not None and width is None:
                width = 1
            end = len(data) if width is None else min(pos + width, len(data))
            match = pattern.match(data, pos, end) if pattern is not None else None
            # A partial exponent or signed Inf/NaN may not have matched yet.
            incomplete = pattern is not None and (match.end() if match else pos) + 3 >= len(data)
            if not eof and (pos == len(data) or incomplete):
                start += nbytes(data[:pos])
                request = max(window, 2 * nbytes(data[pos:]))
                window = min(2 * window, 65536)
                # (once a window: a character read gives at most one value)
                _m._admit_bytes(48 * (len(vals) + request) + 16 * request, name)
                fh.seek(start)
                try:
                    raw = fh.raw.read(request)
                except OSError:
                    raise _err("fscanf: the file is not open for reading.")
                eof = len(raw) < request
                data = raw.decode(fh.enc, "ignore" if fh.enc == "utf-8" else "replace")
                pos = 0
                if fh.enc != "utf-8":
                    continue
                # A trailing partial UTF-8 character is read again at the next refill.
                encoded = data.encode("utf-8")
                if not raw.startswith(encoded) or len(raw) - len(encoded) > (0 if eof else 3):
                    raise _err("fscanf: non-UTF-8 text is not supported in Sagebrush yet.")
                continue
            i = (i + 1) % len(parts)
            if pattern is None:
                if code not in _WSPACE:
                    if data[pos] != code:
                        failed = True
                        break
                    pos += 1
                continue
            if not match:
                failed = True
                break
            pos = match.end()
            s = match.group()
            # (feof: a field that ran into the end of the file, not one its width ended there)
            ended = eof and pos == len(data) and len(s) != width
            numbers = numbers or code not in ("c", "s", "[")
            if not skip:
                fields += 1
                if code in ("c", "s", "["):
                    vals.extend(ord(c) for c in s)
                else:
                    value = _scan_value(code, s)
                    if dtype != np.float64 and float(value) != value:
                        raise _err(name + ": inexact 64-bit integers are not supported in Sagebrush yet.")
                    vals.append(value)
    finally:
        # (seek clears the end-of-file state, which while ~feof(f) loops need)
        if fh is not None:
            fh.seek(start + nbytes(data[:pos]))
            fh.eof = ended
    count = len(vals)
    if fields < want and not numbers and (failed or count):
        # (stopped before any number: what was read is text, sscanf's page, and '' when it is nothing, answer 98326)
        text = True
    if count == 0:
        shape = (0, 0)
    elif rows is not None:
        if count > want:
            raise _err(name + ": text fields with more characters than the size given are not supported in Sagebrush yet.")
        cols = (count + rows - 1) // rows
        _m._admit_bytes(48 * rows * cols, name)
        vals.extend([0] * (rows * cols - count))
        shape = (cols, rows)
    else:
        shape = (count, 1) if text else (1, count)
    a = np.array(vals, dtype=dtype).reshape(shape)
    return (Char(a) if text else _box(a)), float(fields), float(count), failed, pos


_m._lazy_loaded("_matlab_fileio")
