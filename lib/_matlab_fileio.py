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


def _scan_set(body, name, white=None):
    """the pattern of %[body]: the characters listed, ranges such as a-z, or with ^ first all the others; white: what
    counts as white space (default: all of it)"""
    neg = body.startswith("^")
    chars = body[1:] if neg else body
    if not neg and any(c.isspace() if white is None else c in white for c in chars):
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
                data = raw.decode(fh.enc, "ignore" if fh.enc == "utf-8" else "replace") if type(fh.enc) is str else fh.text(raw, name)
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


# ------------------------------------------------------------------ textscan

_TS_SPEC = _re.compile(r"%(\*?)([0-9]*)(?:\.([0-9]+))?(d(?:8|16|32|64)?|u(?:8|16|32|64)?|f(?:32|64)?|n|[xb](?:[us](?:8|16|32|64))?|"
                       r"[sqcDTC]|\[\^?\]?[^\]]*\]|\{[^}]*\}[DT])")
_TS_EOL = _re.compile("\r\n|\n|\r")


class _TsField:
    """one conversion of a textscan format: kind n (floating point), i (integer), x, b, s, q, c or [, its class"""
    __slots__ = ("kind", "cls", "skip", "width", "digits", "pattern", "vals")


def _ts_format(fmt, white=" \b\t"):
    """a textscan format as its conversions (_TsField) and the literal texts between them (str); white: the white space"""
    out, i = [], 0
    while i < len(fmt):
        c = fmt[i]
        if c.isspace():
            i += 1
            continue
        if c != "%" or fmt.startswith("%%", i):
            # (white space in the format ends a literal, and matches nothing itself)
            lit = ""
            while i < len(fmt) and not fmt[i].isspace() and (fmt[i] != "%" or fmt.startswith("%%", i)):
                lit += fmt[i]
                i += 2 if fmt[i] == "%" else 1
            out.append(lit)
            continue
        m = _TS_SPEC.match(fmt, i)
        if not m:
            raise _err("textscan: the format '%s' has a conversion that is not one of textscan's." % fmt)
        i = m.end()
        skip, width, digits, code = m.groups()
        if code[-1] in "DTC":
            raise _err("textscan: %%%s is not supported in Sagebrush yet; read the field with %%s and convert it with %s."
                       % (code, {"D": "datetime", "T": "duration", "C": "categorical"}[code[-1]]))
        f = _TsField()
        f.skip, f.width, f.digits, f.vals = bool(skip), int(width) if width else None, int(digits) if digits else None, []
        if f.width == 0:
            raise _err("textscan: field widths must be positive.")
        f.pattern = None
        kind = code[0]
        if kind in "fn":
            f.kind, f.cls = "n", "single" if code == "f32" else "double"
        elif kind in "du":
            f.kind, f.cls = "i", ("int" if kind == "d" else "uint") + (code[1:] or "32")
        elif kind in "xb":
            f.kind, f.cls = kind, ("int" if code[1:2] == "s" else "uint") + (code[2:] or "64")
        else:
            f.kind, f.cls = kind, "char" if kind == "c" else "cell"
            if kind == "[":
                if code[1:-1] in ("", "^"):
                    raise _err("textscan: an empty bracket pattern.")
                f.pattern = _re.compile(_scan_set(code[1:-1], "textscan", white))
        out.append(f)
    return out


def _ts_texts(v, name):
    """an option's texts: one, or a cell or string array of them; escape sequences converted"""
    if type(v) is _m.Cell:
        if not all(_istext(x) for x in v.a):
            raise _err("textscan: %s must be text." % name)
        v = [_text(x) for x in v.a]
    elif type(v) is _m.StrArr:
        v = list(v.a)
    elif _istext(v):
        v = [_text(v)]
    else:
        raise _err("textscan: %s must be text." % name)
    if None in v:
        raise _err("textscan: %s must be text." % name)
    return [_m._escapes(x) for x in v]


def _ts_real(v, name):
    """an option's value, a real number: Inf and NaN too"""
    if _istext(v) or not _m._isnumlike(v) or _m._numel(v) != 1 or np.iscomplexobj(_arr(v)):
        raise _err("textscan: %s must be a real number." % name)
    return float(_m._scalar(v))


class _TsOptions:
    def __init__(self, args):
        self.delims, self.white, self.eol = None, " \b\t", _TS_EOL
        self.collect = self.merge = self.strings = False
        self.lenient = True
        self.empty, self.header, self.comment, self.as_empty, exps = _math.nan, 0, None, [], "eEdD"
        if len(args) % 2:
            raise _err("textscan: the options must be names, each with a value.")
        for name, v in zip(args[::2], args[1::2]):
            if not _istext(name) or _text(name) is None:
                raise _err("textscan: the options must be names, each with a value.")
            key = _text(name).lower()
            if key == "delimiter":
                d = _ts_texts(v, "Delimiter")
                # (one text: each of its characters is a delimiter; several: each text)
                self.delims = [x for x in (d[0] if len(d) == 1 and type(v) is not _m.Cell else d) if x] or None
            elif key == "whitespace":
                self.white = "".join(_ts_texts(v, "Whitespace"))
                self.white += " " if self.white else ""
            elif key == "endofline":
                e = _ts_texts(v, "EndOfLine")[0]
                if e != "\r\n" and len(e) != 1:
                    raise _err("textscan: EndOfLine must be one character or '\\r\\n'.")
                self.eol = _TS_EOL if e == "\r\n" else _re.compile(_re.escape(e))
            elif key in ("collectoutput", "multipledelimsasone", "returnonerror"):
                on = bool(_m._scalar(v))
                if key == "collectoutput":
                    self.collect = on
                elif key == "returnonerror":
                    self.lenient = on
                else:
                    self.merge = on
            elif key == "emptyvalue":
                self.empty = _ts_real(v, "EmptyValue")
            elif key == "headerlines":
                h = _m._real_scalar(v, "HeaderLines")
                if h < 0 or h != _math.floor(h) or h == _math.inf:
                    raise _err("textscan: HeaderLines must be a nonnegative integer.")
                self.header = int(h)
            elif key == "commentstyle":
                c = _ts_texts(v, "CommentStyle")
                if len(c) > 2 or not all(c):
                    raise _err("textscan: CommentStyle must be one symbol, or an opening and a closing one.")
                self.comment = c
            elif key == "treatasempty":
                self.as_empty = sorted((x for x in _ts_texts(v, "TreatAsEmpty") if x), key=len, reverse=True)
            elif key == "expchars":
                exps = "".join(_ts_texts(v, "ExpChars"))
            elif key == "texttype":
                t = _ts_texts(v, "TextType")[0].lower()
                if t not in ("char", "string"):
                    raise _err("textscan: TextType must be 'char' or 'string'.")
                self.strings = t == "string"
            else:
                raise _err("textscan: the option %s is not supported in Sagebrush." % _text(name))
        self.explicit = self.delims is not None
        delims = [d for d in self.delims or () if not self.eol.fullmatch(d)]
        self.white = "".join(c for c in self.white if c not in delims and not self.eol.fullmatch(c))
        self.delim = _re.compile("|".join(_re.escape(d) for d in sorted(delims, key=len, reverse=True))) if delims else None
        ends = self.eol.pattern + ("|" + self.delim.pattern if delims else "")
        if not self.explicit and self.white:
            ends += "|[" + _re.escape(self.white) + "]"
        # (where a text field ends)
        self.ends = _re.compile(ends)
        # (the most characters a delimiter or an end of line has)
        self.longest = max([2] + [len(d) for d in delims])
        self.exps = "(?:[" + _re.escape(exps) + "][+-]?[0-9]+)?" if exps else ""

    def number(self, digits):
        frac = r"(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)" if digits is None else r"(?:[0-9]+(?:\.[0-9]{0,%d})?|\.[0-9]{0,%d})" % (digits, digits)
        return _re.compile("([+-]?)(" + frac + self.exps + "|[Ii][Nn][Ff]|[Nn][Aa][Nn])")


class _TsStop(Exception):
    """the end of a scan: at the end of the data (failed False) or at a field that doesn't match"""
    def __init__(self, pos, failed):
        self.pos, self.failed = pos, failed


class _TsScan:
    """one scan of data, whole being false where more of the file follows it"""
    ends_empty = False  # (whether an empty field follows a comma, say, that ends the data: textread and strread)

    def __init__(self, data, opts, parts, line_start, whole):
        self.data, self.o, self.parts, self.whole = data, opts, parts, whole
        self.line_start = line_start
        self.numbers = {}
        self.touched = False

    def spaces(self, p):
        data, white, n = self.data, self.o.white, len(self.data)
        while p < n and data[p] in white:
            p += 1
        return p

    def blank(self, p, lines=False):
        """past white space and comments; lines: past the end of the line that a one-symbol comment runs to, too"""
        while True:
            p = self.spaces(p)
            c = self.o.comment
            if not c or not self.data.startswith(c[0], p):
                return p
            if len(c) == 1:
                m = self.o.eol.search(self.data, p)
                if not m or not lines:
                    return m.start() if m else len(self.data)
                p = m.end()
                continue
            q = self.data.find(c[1], p + len(c[0]))
            p = q + len(c[1]) if q >= 0 else len(self.data)

    def separator(self, p):
        """past the delimiter after a field, if there is one: (the position, whether there was)"""
        d = self.o.delim
        p = self.spaces(p)
        m = d.match(self.data, p) if d else None
        if not m:
            return p, False
        p = m.end()
        while self.o.merge:
            m = d.match(self.data, self.spaces(p))
            if not m:
                break
            p = m.end()
        return p, True

    def float_at(self, f, p, lit=None):
        """a floating-point number, complex or not: (its value, the position after it), or None; lit: the format's text
        right after it"""
        pat = self.numbers.get(f.digits)
        if pat is None:
            pat = self.numbers[f.digits] = self.o.number(f.digits)
        data, n = self.data, len(self.data)

        def value(m):
            t = m.group(2)
            v = float(t) if t[-1] in "fFnN" or not self.o.exps else float(_re.sub("[^0-9.+-]", "e", t))
            return -v if m.group(1) == "-" else v

        def unit(q):
            # (i or j after a number, the imaginary unit unless a word starts there)
            if data[q:q + 1] not in ("i", "j"):
                return False
            if data[q + 1:q + 2].isalpha() and not (lit and data.startswith(lit, q + 1)):
                raise _err("textscan: a number with a word that starts with i or j right after it is not supported in Sagebrush.")
            return True
        m = pat.match(data, p, n if f.width is None else min(n, p + f.width))
        if not m or m.group(2) == ".":
            return None
        q = m.end()
        if unit(q):
            return complex(0.0, value(m)), q + 1
        if data[q:q + 1] in ("+", "-"):
            k = pat.match(data, q, n if f.width is None else min(n, q + f.width))
            if k and unit(k.end()):
                return complex(value(m), value(k)), k.end() + 1
        return value(m), q

    def integer_at(self, f, p):
        data, end = self.data, len(self.data) if f.width is None else min(len(self.data), p + f.width)
        lo, hi = _ts_range(f.cls)
        if f.kind in "xb":
            m = _re.compile("(?:0[xX])?[0-9a-fA-F]+" if f.kind == "x" else "(?:0[bB])?[01]+").match(data, p, end)
            if not m:
                return None
            v = int(m.group(), 16 if f.kind == "x" else 2)
            if v > hi:
                raise _err("textscan: '%s' is beyond %s's range, which is not supported in Sagebrush." % (m.group(), f.cls))
        else:
            got = self.float_at(f, p)
            if got is None:
                return None
            x, q = got
            text = data[p:q]
            if type(x) is complex:
                raise _err("textscan: complex numbers in a field read as %s are not supported in Sagebrush; read it with %%f." % f.cls)
            if x == x and abs(x) != _math.inf:
                whole = _ts_exact(text) if abs(x) < 1 << 54 else x
                if whole is None or "." in text and _re.fullmatch("[-+.0-9]+", text):
                    # (1.23e10 is a whole number, as in the page's first file; what becomes of 1.5 the page doesn't say)
                    raise _err("textscan: '%s' in a field read as %s is not supported in Sagebrush; read it with %%f." % (text, f.cls))
                x = whole
            v = _ts_whole(x, lo, hi)
            if abs(v) > 1 << 53:
                raise _err("textscan: inexact 64-bit integers are not supported in Sagebrush yet.")
            return v, q
        if abs(v) > 1 << 53:
            raise _err("textscan: inexact 64-bit integers are not supported in Sagebrush yet.")
        return v, m.end()

    def field_at(self, f, p, lit=None):
        """f's value at p: (the value, the position after it), or None where it doesn't match; lit as in float_at"""
        data, o, n = self.data, self.o, len(self.data)
        if f.kind in "nixb":
            if o.delim and o.delim.match(data, p):
                return self.nothing(f), p
            for t in o.as_empty:
                q = p + len(t)
                if data.startswith(t, p) and (q == n or data[q] in o.white or o.ends.match(data, q)):
                    return self.nothing(f), q
            return self.float_at(f, p, lit) if f.kind == "n" else self.integer_at(f, p)
        end = n if f.width is None else min(n, p + f.width)
        if f.kind == "c":
            size = f.width or 1
            if p + size > n:
                raise _err("textscan: the data ends within a %%%dc field, which is not supported in Sagebrush." % size)
            return data[p:p + size], p + size
        if f.kind == "[":
            m = f.pattern.match(data, p, end)
            if not m:
                # (nothing between two delimiters is an empty field)
                return ("", p) if f.skip or o.delim and o.delim.match(data, p) else None
            if o.eol.search(data, p, m.end()):
                raise _err("textscan: a bracket pattern that matches across lines is not supported in Sagebrush; add \\n to it, as in %[^,\\n].")
            return m.group(), m.end()
        if f.kind == "q" and data.startswith('"', p):
            m = _re.compile('"((?:[^"]|"")*)"').match(data, p)
            if not m or data.startswith('"', m.end()):
                raise _err("textscan: a quoted text without a closing quotation mark is not supported in Sagebrush; read it with %s.")
            if m.end() > end:
                raise _err("textscan: a quoted text longer than the field width of %q is not supported in Sagebrush.")
            return m.group(1).replace('""', '"'), m.end()
        # (a delimiter that the width would cut in two ends the field too)
        m = o.ends.search(data, p, min(n, end + o.longest))
        q = min(m.start(), end) if m else end
        return data[p:q], q

    def nothing(self, f):
        """the value of an empty field"""
        if f.kind == "n":
            return self.o.empty
        if f.kind in "ixb":
            return _ts_whole(self.o.empty, *_ts_range(f.cls))
        return " " * (f.width or 1) if f.kind == "c" else ""

    def starts_with_char(self):
        return bool(self.parts) and type(self.parts[0]) is not str and self.parts[0].kind == "c"

    def trailing(self):
        raise _err("textscan: a line that ends with a delimiter after the format's last field is not supported in "
                   "Sagebrush; add %*[^\\n] to the format to skip the rest of a line.")

    def finish(self, p):
        """the end of a scan that has read as often as it was asked to: past the delimiter after the last field, where
        the next scan of the file starts"""
        chars = self.starts_with_char()
        q, comma = self.separator(p)
        m = self.o.eol.match(self.data, self.blank(q)) if comma or chars else None
        if m and comma:
            self.trailing()
        # (%c would read the end of the line, and does read a second one)
        return m.end() if m else q if comma else p

    def last_line(self, p):
        """whether only blank lines follow the end of line at p"""
        while True:
            p = self.blank(p)
            m = self.o.eol.match(self.data, p)
            if not m:
                self.touched = self.touched or p == len(self.data)
                return p == len(self.data)
            p = m.end()

    def next_row(self, p, after):
        """the start of the next row, past the ends of lines; raises _TsStop at the end of the data"""
        comma = False
        if self.starts_with_char():
            # (%c reads any character, the end of a line too, but for the one between two rows and
            # the one that ends a comment)
            q = self.blank(self.finish(p) if after else p, True)
            if q == len(self.data):
                raise _TsStop(q, False)
            self.line_start = False
            return q, False
        if after:
            p, comma = self.separator(p)
        begun, empty = self.line_start, False
        while True:
            q = self.blank(p)
            begun = begun and self.spaces(p) == q
            m = self.o.eol.match(self.data, q)
            if not m:
                break
            if comma:
                self.trailing()
            empty = empty or begun
            p, begun = m.end(), True
        if q == len(self.data):
            raise _TsStop(q, False)
        if empty and self.o.explicit:
            raise _err("textscan: blank lines between the data, with a delimiter given, are not supported in Sagebrush.")
        self.line_start = False
        return q, comma

    def row(self, p, comma):
        """one use of the format, from p: the position after it"""
        data, n = self.data, len(self.data)
        after = previous = None
        for k, f in enumerate(self.parts):
            lit = type(f) is str
            if after and lit and data.startswith(f, p):
                # (text right after a field; one that has the delimiter in it stands for it)
                p += len(f)
                after = not (self.o.delim and self.o.delim.search(f))
                comma = False
                continue
            if after:
                if previous == "c" and p < n and data[p] in self.o.white and not lit and f.kind == "c":
                    raise _err("textscan: white space between two %c fields is not supported in Sagebrush; read it with a field width.")
                p, comma = self.separator(p)
                after = False
            if lit or f.kind != "c":
                p = self.blank(p)
            elif self.o.comment and data.startswith(self.o.comment[0], self.spaces(p)):
                p = self.blank(p, True)
            ended = p == n or bool(self.o.eol.match(data, p))
            if lit:
                if not data.startswith(f, p):
                    raise _TsStop(p, p < n)
                p += len(f)
                comma = False
                continue
            if ended and (f.kind != "c" or p == n):
                if p == n and not f.skip and not (comma and self.ends_empty):
                    raise _TsStop(p, False)
                # (%*[^\n] skips the rest of a line, which may be nothing)
                rest = f.skip and f.kind == "[" and f.pattern.pattern.startswith("[^") and not f.pattern.match(data, p)
                if not comma and not rest and not self.last_line(p):
                    raise _err("textscan: a line with fewer fields than the format is supported in Sagebrush only as the last line.")
                got = self.nothing(f), p
            else:
                following = self.parts[k + 1] if k + 1 < len(self.parts) else None
                got = self.field_at(f, p, following if type(following) is str else None)
                if got is None:
                    raise _TsStop(p, True)
            if not f.skip:
                f.vals.append(got[0])
            p, after, previous, comma = got[1], True, f.kind, False
        return p

    def columns(self, p):
        """how many numbers the first line has, for an empty format"""
        f = _ts_format("%f")[0]
        try:
            p, comma = self.next_row(p, False)
        except _TsStop:
            return 1
        k = 0
        while True:
            p = self.blank(p)
            if p == len(self.data) or self.o.eol.match(self.data, p):
                return max(k + comma, 1)
            got = self.field_at(f, p)
            if got is None:
                raise _err("textscan: an empty format is for lines of numbers.")
            k += 1
            p, comma = self.separator(got[1])

    def line_pattern(self):
        """the pattern of a line that has every field of a format of plain %f, %d and %s, or None for another format:
        what row reads, in one step"""
        o, parts = self.o, self.parts
        if o.comment or o.as_empty or o.merge or o.eol is not _TS_EOL or "[eEdD]" not in o.exps or not (o.explicit or o.white) or \
                any(type(f) is str or f.kind not in "nis" or f.width is not None or f.digits is not None for f in parts):
            return None
        white = "[" + _re.escape(o.white) + "]" if o.white else ""
        delim = "(?:" + o.delim.pattern + ")" if o.delim else None
        if o.explicit and (delim is None and len(parts) > 1 or any(len(d) != 1 for d in o.delims)):
            return None
        if _re.search("[-+.0-9A-Za-z]", o.white + "".join(o.delims or ())):
            # (these can be part of a number)
            return None
        # (a text field doesn't start with white space: that is skipped before it)
        ends = _re.escape("".join(o.delims) if o.explicit else "") + "\r\n"
        text = "[^" + ends + _re.escape(o.white) + "]" + ("[^" + ends + "]*" if o.explicit else "[^" + ends + _re.escape(o.white) + "]*")
        number = r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?"
        gap = white + "*" if white else ""
        # (one way to match each line, or a line that doesn't match would take exponential time: the white space before an
        # empty field, or after a text, belongs to one part only; an empty field only beside a delimiter)
        blank = "|" if o.explicit and len(parts) > 1 else ""
        after = gap if o.explicit else ""
        each = {"n": "(?:(" + number + ")" + after + blank + ")", "i": "(?:([+-]?[0-9]{1,15})" + after + blank + ")",
                "s": "(?:(" + text + ")" + blank + ")"}
        between = delim + gap if o.explicit and delim else white + "+"
        return _re.compile(gap + between.join(each[f.kind] for f in parts) + ("" if o.explicit else gap) + "(\r\n|\n|\r)")

    def whole_lines(self, p, count):
        """rows that are whole lines, from the start of one: (the start of the next line, how many, the last row's end)"""
        pattern = self.line_pattern()
        done, end = 0, p
        if pattern is None:
            return p, 0, p
        match, data, n = pattern.match, self.data, len(self.parts)
        columns = [([], f) for f in self.parts]
        while done < count:
            m = match(data, p)
            if not m:
                break
            for (vals, f), g in zip(columns, m.groups()):
                vals.append(g)
            done += 1
            p, end = m.end(), m.start(n + 1) if m.group(n) is None else m.end(n)
        for vals, f in columns:
            if f.skip:
                continue
            if f.kind == "n":
                f.vals.extend([float(g) if g else self.o.empty for g in vals])
            elif f.kind == "i":
                lo, hi = _ts_range(f.cls)
                none = self.nothing(f)
                f.vals.extend([min(max(int(g), lo), hi) if g else none for g in vals])
            else:
                f.vals.extend([g or "" for g in vals])
        return p, done, end

    def run(self, p, count):
        """up to count rows from p: (the position after them, whether a field didn't match)"""
        for _ in range(self.o.header):
            m = self.o.eol.search(self.data, p)
            p, self.line_start = (m.end(), True) if m else (len(self.data), False)
        if not self.parts:
            start = self.line_start
            self.parts = _ts_format("%f" * self.columns(p))
            self.line_start = start
        if not any(type(f) is not str for f in self.parts):
            raise _err("textscan: the format must have a conversion.")
        done, after = 0, False
        if self.line_start:
            p, done, end = self.whole_lines(p, count)
            if done and done >= count:
                return self.finish(end), False
        try:
            while done < count:
                q = self.row(*self.next_row(p, after))
                if q == p and after:
                    # (nothing was read, not even a delimiter: it would never end)
                    break
                p, after, done = q, True, done + 1
        except _TsStop as stop:
            return stop.pos, stop.failed
        return self.finish(p) if done and done >= count else p, False


def _ts_range(cls):
    bits = int(cls.lstrip("uint"))
    return (0, (1 << bits) - 1) if cls[0] == "u" else (-(1 << (bits - 1)), (1 << (bits - 1)) - 1)


def _ts_exact(text):
    """the whole number that text, decimal digits with an exponent or not, stands for, or None"""
    sign, a, b, e = _re.fullmatch("([+-]?)([0-9]*)\\.?([0-9]*)(?:[^0-9.]([+-]?[0-9]+))?", text).groups()
    v, shift = int(a + b), int(e or 0) - len(b)
    if v and shift < 0:
        # (more places than digits: a fraction)
        if -shift > len(a + b) or v % 10 ** -shift:
            return None
        v //= 10 ** -shift
    elif v:
        v *= 10 ** shift
    return -v if sign == "-" else v


def _ts_whole(x, lo, hi):
    """a number as an integer class takes it: NaN is 0, beyond the range its end"""
    if type(x) is int:
        return min(max(x, lo), hi)
    if x != x:
        return 0
    if x <= lo or x >= hi:
        return lo if x <= lo else hi
    return int(_math.floor(abs(x) + 0.5)) * (1 if x >= 0 else -1)


def _ts_column(cols, opts):
    """the cell for the fields cols, of one class: a column each, side by side"""
    f = cols[0]
    rows = max(len(c.vals) for c in cols)
    vals = [v for c in cols for v in c.vals + [_TsScan("", opts, [], False, True).nothing(c)] * (rows - len(c.vals))]
    if f.cls == "cell":
        if opts.strings:
            return _m._strarr(vals, (rows, len(cols)))
        return _m.Cell([Char(v) for v in vals], (rows, len(cols)))
    if f.cls == "char":
        # (one row of characters for each time the format was used)
        lines = ["".join(vals[k * rows + r] for k in range(len(cols))) for r in range(rows)]
        width = len(lines[0]) if lines else sum(c.width or 1 for c in cols)
        return Char(np.array([[float(ord(x[k])) for x in lines] for k in range(width)]).reshape((width, rows)))
    wide = f.kind == "n" and any(type(v) is complex for v in vals)
    dtype = {"double": np.complex128 if wide else np.float64, "single": np.complex64 if wide else np.float32}.get(f.cls) or getattr(np, f.cls)
    return _box(np.array(vals, dtype=dtype).reshape((len(cols), rows)))


@_bi("textscan")
def textscan_(nargout, source, fmt=None, *args):
    """[C,position] = textscan(fileID or text, formatSpec, N, options): fields of a file or of text, a cell for each
    conversion"""
    if nargout > 2:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    if fmt is None or not _istext(fmt) or _text(fmt) is None:
        raise _err("textscan: the second argument must be a format.")
    spec = _m._escapes(_text(fmt))
    args = list(args)
    count = _math.inf
    if args and not _istext(args[0]):
        count = _ts_real(args.pop(0), "N")
        if count != count or count < 0 and count != -1 or count != _math.inf and count != _math.floor(count):
            raise _err("textscan: the number of times to use the format must be a nonnegative integer or Inf.")
        count = _math.inf if count == -1 else count
    opts = _TsOptions(args)
    if not spec.strip():
        # (a format without conversions always has its white space)
        opts.white = opts.white or (" " if " " not in (opts.delims or ()) and not opts.eol.fullmatch(" ") else "")
    _ts_format(spec, opts.white)
    if _istext(source):
        if _text(source) is None or type(source) is Char and _m._numel(source) and _dims(source)[0] != 1:
            raise _err("textscan: the text must be a character vector or a string scalar.")
        data = _text(source)
        _m._admit_bytes(48 * len(data), "textscan")
        scan = _TsScan(data, opts, _ts_format(spec, opts.white), True, True)
        pos, failed = scan.run(0, count)
        read = float(pos)
    else:
        fh = _fh(source)
        start = fh.tell()
        try:
            scan, pos, failed, read = _ts_file(fh, opts, spec, count)
        except _m.MatlabError:
            # (nothing was read)
            fh.seek(start)
            raise
    if failed and not opts.lenient:
        if not _istext(source):
            fh.seek(start)
        raise _err("textscan: the text at position %d does not match the format." % int(read))
    fields = [f for f in scan.parts if type(f) is not str and not f.skip]
    groups = []
    for f in fields:
        if opts.collect and groups and groups[-1][-1].cls == f.cls:
            groups[-1].append(f)
        else:
            groups.append([f])
    C = _m.Cell([_ts_column(g, opts) for g in groups], (1, len(groups)))
    return C if nargout <= 1 else [C, read]


def _ts_file(fh, opts, spec, count):
    """a scan of the open file fh from where it is: (the scan, its end in the data, whether it failed, the file's new
    position)"""
    start = fh.tell()
    request = -1 if count == _math.inf else 1 << 16
    while True:
        fh.seek(start)
        try:
            if request < 0:
                now = fh.raw.seek(0, 2)
                _m._admit_bytes(48 * (now - start), "textscan")
                fh.seek(start)
            raw = fh.raw.read(request)
        except OSError:
            raise _err("textscan: the file is not open for reading.")
        whole = request < 0 or len(raw) < request
        data = raw.decode(fh.enc, "ignore" if fh.enc == "utf-8" else "replace") if type(fh.enc) is str else fh.text(raw, "textscan")
        if fh.enc == "utf-8":
            encoded = data.encode("utf-8")
            if not raw.startswith(encoded) or len(raw) - len(encoded) > (0 if whole else 3):
                raise _err("textscan: non-UTF-8 text is not supported in Sagebrush yet.")
        scan = _TsScan(data, opts, _ts_format(spec, opts.white), start == 0, whole)
        try:
            pos, failed = scan.run(0, count)
        except _m.MatlabError:
            if whole:
                raise
            pos = len(data)
        if whole or not scan.touched and pos + 4096 < len(data):
            break
        # (the scan came near the end of what was read: again, with more of the file)
        request *= 4
    end = start + (len(data[:pos].encode("utf-8")) if fh.enc == "utf-8" else pos)
    # (seek clears the end-of-file state, which while ~feof(f) loops need)
    fh.seek(end)
    fh.eof = whole and pos == len(data)
    return scan, pos, failed, float(end)


_m._lazy_loaded("_matlab_fileio")
