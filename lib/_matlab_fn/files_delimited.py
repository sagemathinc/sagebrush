"""dlmread, dlmwrite, csvread, csvwrite, textread and strread (lib/_matlab_fn/__init__.py: a file for each area, loaded
at its first call).

The rules are those of the functions' reference pages; what a page leaves open is refused in words.  textread and strread
use textscan's scanner (lib/_matlab_fileio.py) with their own options, output classes and empty value."""

import math as _math
import os as _os
import re as _re

import numpy as np

import _matlab as _m
from _matlab import Char, _arr, _box, _dims, _err, _istext, _text
from _matlab_fn import bi, bs

_EOL = _re.compile("\r\n|\n|\r")


def _word(v, name, what):
    """v as text, or an error that names the argument"""
    if not _istext(v) or _text(v) is None or type(v) is Char and _m._numel(v) and _dims(v)[0] != 1:
        raise _err("%s: %s must be a character vector or a string scalar." % (name, what))
    return _text(v)


def _whole(v, name, what, least=0):
    """v as an integer of at least least, or an error that names the argument"""
    if not _istext(v) and _m._isnumlike(v) and _m._numel(v) == 1 and _arr(v).dtype.kind != "c":
        x = float(_m._scalar(v))
        if x >= least and x == _math.floor(x) and x != _math.inf:
            return int(x)
    raise _err("%s: %s must be %s integer." % (name, what, "a positive" if least else "a nonnegative"))


def _one_char(v, name):
    """a delimiter, one character or the escape sequence of one ('' for the empty text)"""
    d = _m._escapes(_word(v, name, "the delimiter"))
    if len(d) > 1:
        raise _err("%s: a delimiter of more than one character is not supported in Sagebrush." % name)
    if d and (d.isalnum() or d in "+-.\r\n"):
        raise _err("%s: the delimiter '%s' is not supported in Sagebrush: it can be part of a number, or ends a line." % (name, _word(v, name, "")))
    return d


def _bytes_of(fname, name):
    try:
        with open(fname, "rb") as fh:
            _m._admit_bytes(4 * fh.seek(0, 2), name)
            fh.seek(0)
            return fh.read()
    except OSError:
        raise _err("%s: unable to find or open the file '%s'. Check the path and filename or file permissions." % (name, fname),
                   "MATLAB:%s:FileNotOpened" % name)


# ------------------------------------------------------------------ dlmread, csvread

_DEC = r"(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?"
_REAL = _re.compile("[+-]?(?:" + _DEC + "|[Ii][Nn][Ff]|[Nn][Aa][Nn])")
_COMPLEX = _re.compile("([+-]?" + _DEC + "(?=[+-]))?([+-]?" + _DEC + ")[ij]")
_ANY = _re.compile(_COMPLEX.pattern + "|" + _REAL.pattern)


def _number(t):
    """a field as a number, or None: real, or complex in one of the two forms of the page's table"""
    if _REAL.fullmatch(t):
        return float(t)
    m = _COMPLEX.fullmatch(t)
    if m:
        return complex(float(m.group(1) or 0), float(m.group(2)))
    return None


def _detect(text, name):
    """the delimiter between the numbers of text: None for white space, or the one other character there is"""
    left = set("".join(_ANY.sub(" ", text).split()))
    if not left:
        return None
    d = left.pop()
    if left or d.isalnum() or d in "+-._\"'":
        raise _err("%s: finding the delimiter of a file with text, or with several characters between its numbers, is not "
                   "supported in Sagebrush: give the delimiter." % name)
    return d


def _split(line, d):
    """the fields of a line at the delimiter d (None: at white space), as texts"""
    if d is None:
        return line.split()
    # (spaces that end a line begin no field: the page has only a nonspace delimiter do so)
    out = (line.rstrip(" ") if d == " " else line).split(d)
    if d != " " and " " not in line and (d == "\t" or "\t" not in line):
        return out
    fields = []
    for f in out:
        parts = f.split()
        # (white space within a field is a delimiter too, between numbers; a header such as "New York" is one field)
        if len(parts) > 1 and all(_number(p) is not None for p in parts):
            fields.extend(parts)
        else:
            fields.append(f.strip())
    return fields


def _range(v, name):
    """[R1 C1 R2 C2], or the same in spreadsheet notation, 'B2..D5'"""
    if _istext(v):
        m = _re.fullmatch(r"([A-Z]+)([1-9][0-9]*)\.\.([A-Z]+)([1-9][0-9]*)", _text(v))
        if not m:
            raise _err("%s: the range must be [R1 C1 R2 C2] or in spreadsheet notation, such as 'B2..D5'." % name)

        def column(s):
            n = 0
            for c in s:
                n = 26 * n + ord(c) - 64
            return n - 1
        r = [int(m.group(2)) - 1, column(m.group(1)), int(m.group(4)) - 1, column(m.group(3))]
    else:
        if not _m._isnumlike(v) or _m._numel(v) != 4:
            raise _err("%s: the range must be [R1 C1 R2 C2] or in spreadsheet notation, such as 'B2..D5'." % name)
        r = [_whole(x, name, "each offset of the range") for x in (_box(_arr(v).reshape(-1)[k:k + 1].reshape((1, 1))) for k in range(4))]
    if r[2] < r[0] or r[3] < r[1]:
        raise _err("%s: the range ends before it starts." % name)
    return r


def _read(name, fname, d, r1, c1, r2=None, c2=None):
    """the numbers of a delimited file from row r1 and column c1 (to r2 and c2, inclusive); d '': found in the file"""
    raw = _bytes_of(fname, name)
    if raw.startswith(b"\xef\xbb\xbf"):
        raw = raw[3:]
    lines = _EOL.split(raw.decode("utf-8", "replace"))
    while lines and not lines[-1].strip():
        lines.pop()
    if r1 >= len(lines):
        if not lines:
            raise _err("%s: a file without data is not supported in Sagebrush." % name)
        raise _err("%s: the row offset %d is beyond the file's %d rows." % (name, r1, len(lines)))
    if r2 is not None and r2 >= len(lines):
        raise _err("%s: a range that ends after the file's last row is not supported in Sagebrush." % name)
    counted = lines[:r1 + 1] if r2 is None else lines[:r2 + 1]
    if (r1 or r2 is not None) and not all(x.strip() for x in counted):
        raise _err("%s: a row offset past blank lines is not supported in Sagebrush." % name)
    # (a line of white space holds no row where the delimiter is found in the file: dlmread's page reads two matrices with
    # such a line between them. With a delimiter given, the pages don't say)
    if d and not all(x.strip() for x in lines[r1:None if r2 is None else r2 + 1]):
        raise _err("%s: blank lines between the rows, with a delimiter given, are not supported in Sagebrush." % name)
    rows = [x for x in lines[r1:None if r2 is None else r2 + 1] if x.strip()]
    if not d:
        d = _detect("\n".join(rows), name)
    if c1 and any('"' in x for x in rows):
        raise _err("%s: quotation marks in rows of data are not supported in Sagebrush." % name)
    table = [_split(x, d) for x in rows]
    width = max(len(f) for f in table)
    if c2 is None:
        if d == "\t" and max(len(f) - (not f[-1]) for f in table) != width:
            raise _err("%s: lines that end with a tab after the last column are not supported in Sagebrush." % name)
        if c1 >= width:
            raise _err("%s: the column offset %d is beyond the file's %d columns." % (name, c1, width))
        c2 = width - 1
    elif c2 >= width and not any(len(_split(x, d)) > c2 for x in lines):
        raise _err("%s: a range that ends after the file's last column is not supported in Sagebrush." % name)
    n = c2 - c1 + 1
    _m._admit_bytes(48 * n * len(table), name)
    # (float() takes more than numbers, 1_000 for one, but not of these characters)
    plain = not _re.search(r"[^-+.0-9eE\s" + _re.escape(d or "") + "]", "\n".join(rows))
    out, wide = [], False
    for k, f in enumerate(table):
        f = f[c1:c2 + 1]
        if plain:
            try:
                vals = [float(t) if t else 0.0 for t in f]
            except ValueError:
                vals = None
        else:
            vals = None
        if vals is None:
            vals = []
            for j, t in enumerate(f):
                t = t.strip()
                v = _number(t) if t else 0.0
                if v is None:
                    raise _err("%s: '%s' (row %d of the data, field %d) is not a number: only header rows and columns, which "
                               "the offsets skip, can have text." % (name, t, k + 1, c1 + j + 1))
                wide = wide or type(v) is complex
                vals.append(v)
        out.append(vals + [0.0] * (n - len(vals)))
    return _box(np.array(out, dtype=np.complex128 if wide else np.float64).T.copy())


@bs("dlmread")
def dlmread_(filename, *args):
    """dlmread(filename, delimiter, R1, C1) or (filename, delimiter, [R1 C1 R2 C2]): the numbers of a delimited text file;
    an empty field is 0. Without a delimiter, or with '', it is found in the file"""
    fname = _word(filename, "dlmread", "the file name")
    if len(args) > 3:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    d = _one_char(args[0], "dlmread") if args else ""
    if len(args) == 2:
        return _read("dlmread", fname, d, *_range(args[1], "dlmread"))
    r1, c1 = (_whole(args[1], "dlmread", "the row offset"), _whole(args[2], "dlmread", "the column offset")) if len(args) == 3 else (0, 0)
    return _read("dlmread", fname, d, r1, c1)


@bs("csvread")
def csvread_(filename, *args):
    """csvread(filename, R1, C1, [R1 C1 R2 C2]): the numbers of a comma-separated file; an empty field is 0"""
    fname = _word(filename, "csvread", "the file name")
    if len(args) > 3:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if len(args) == 1:
        raise _err("csvread: a row offset needs a column offset after it.")
    r1, c1 = (_whole(args[0], "csvread", "the row offset"), _whole(args[1], "csvread", "the column offset")) if args else (0, 0)
    if len(args) == 3:
        r = _range(args[2], "csvread")
        if r[:2] != [r1, c1]:
            raise _err("csvread: a range that starts at other offsets than the two before it is not supported in Sagebrush.")
        return _read("csvread", fname, ",", *r)
    return _read("csvread", fname, ",", r1, c1)


# ------------------------------------------------------------------ dlmwrite, csvwrite

def _is_number(v):
    return not _istext(v) and _m._isnumlike(v)


def _write(name, fname, M, d=",", row=0, col=0, fmt="%.5g", end="\n", append=False):
    if _m._latex[0]:
        raise _err("%s writes a file, and code in a LaTeX document can't write files. It works in a .m file or a notebook." % name)
    if type(M) is _m.Cell and name == "dlmwrite":
        if len(M.shape) > 2 or not all(_is_number(x) and _m._numel(x) == 1 for x in M.a):
            raise _err("dlmwrite: a cell array must be a matrix with one number in each cell.")
        m, n = M.shape
        flat = [_arr(x).reshape(-1)[0] for x in M.a]
        flat = [complex(x) if isinstance(x, (complex, np.complexfloating)) else float(x) for x in flat]
        rows = [flat[i::m] for i in range(m)]
    else:
        if not _is_number(M):
            raise _err("%s: only a numeric or logical matrix%s can be written." % (name, ", or a cell array of numbers," if name == "dlmwrite" else ""))
        a = _arr(M)
        if a.ndim > 2:
            raise _err("%s: an array of more than two dimensions is not supported in Sagebrush." % name)
        m, n = _dims(M)
        rows = a.T.astype(np.complex128 if a.dtype.kind == "c" else np.float64).tolist() if m * n else []
    if not m * n and (m or row or col):
        raise _err("%s: an empty matrix with rows, or with an offset, is not supported in Sagebrush." % name)
    inf = _math.inf
    # (C's conversions of a finite number to %f, %e and %g are Python's; the rest is sprintf's)
    direct = fmt[-1] in "feEgG"
    signed = "%+" + fmt[1:]

    def text(v):
        if type(v) is complex:
            # (the form that the reading functions' pages give for a complex number)
            if not _re.fullmatch(r"%\.[0-9]+g", fmt):
                raise _err("%s: complex numbers with a format as the precision are not supported in Sagebrush: give a number of digits." % name)
            if not (-inf < v.real < inf and -inf < v.imag < inf):
                raise _err("%s: complex numbers with an infinite or NaN part are not supported in Sagebrush." % name)
            return fmt % v.real + signed % v.imag + "i"
        return fmt % v if direct and -inf < v < inf else _m._sprintf(fmt, [v])
    lead, between = d * col, d.join([fmt] * n)
    out = [d * (col + n - 1) + end] * row
    for r in rows:
        if direct and not any(type(v) is complex or not -inf < v < inf for v in r):
            if d == "%":
                out.append(lead + d.join([fmt % v for v in r]) + end)
            else:
                out.append(lead + between % tuple(r) + end)
        else:
            out.append(lead + d.join([text(v) for v in r]) + end)
    try:
        if append and _os.path.exists(fname):
            with open(fname, "rb") as fh:
                if fh.seek(0, 2):
                    fh.seek(-1, 2)
                    if fh.read(1) not in (b"\n", b"\r"):
                        raise _err("%s: appending to a file whose last line has no end of line is not supported in Sagebrush." % name)
        with open(fname, "ab" if append else "wb") as fh:
            fh.write("".join(out).encode("utf-8"))
    except OSError as e:
        raise _err("%s: cannot write the file '%s' (%s)." % (name, fname, e.strerror or e))


_DLM_OPTIONS = ("delimiter", "newline", "precision", "roffset", "coffset")


@bs("dlmwrite")
def dlmwrite_(filename, M, *args):
    """dlmwrite(filename, M, delimiter, row, col), with '-append' and the options 'delimiter', 'newline', 'precision',
    'roffset' and 'coffset': a matrix as delimited text, with 5 significant digits by default"""
    fname = _word(filename, "dlmwrite", "the file name")
    o = {}
    args = list(args)
    is_option = lambda v: _istext(v) and _text(v).lower() in _DLM_OPTIONS
    is_append = lambda v: _istext(v) and _text(v).lower() == "-append"
    if args and not is_append(args[0]) and not is_option(args[0]):
        o["d"] = _one_char(args.pop(0), "dlmwrite")
        if args and not _istext(args[0]):
            if len(args) < 2 or _istext(args[1]):
                raise _err("dlmwrite: a row offset needs a column offset after it.")
            o["row"], o["col"] = _whole(args.pop(0), "dlmwrite", "the row offset"), _whole(args.pop(0), "dlmwrite", "the column offset")
    while args:
        key = args.pop(0)
        if is_append(key):
            o["append"] = True
            continue
        if not is_option(key):
            raise _err("dlmwrite: an argument is not '-append' or one of the options 'delimiter', 'newline', 'precision', 'roffset' and 'coffset'.")
        key = _text(key).lower()
        if not args:
            raise _err("dlmwrite: the option '%s' needs a value." % key)
        v = args.pop(0)
        if key == "delimiter":
            o["d"] = _one_char(v, "dlmwrite")
        elif key == "newline":
            ends = {"pc": "\r\n", "unix": "\n"}
            if not _istext(v) or _text(v) not in ends:
                raise _err("dlmwrite: the option 'newline' must be 'pc' or 'unix'.")
            o["end"] = ends[_text(v)]
        elif key != "precision":
            o["row" if key == "roffset" else "col"] = _whole(v, "dlmwrite", "'%s'" % key)
        elif _istext(v):
            if not _re.fullmatch(r"%[-+ 0#]*[0-9]*(?:\.[0-9]*)?[diufeEgGxXo]", _text(v)):
                raise _err("dlmwrite: a precision that is text must be one numeric conversion, such as '%9.4f'.")
            o["fmt"] = _text(v)
        else:
            o["fmt"] = "%%.%dg" % _whole(v, "dlmwrite", "the precision", 1)
    if o.get("d") == "":
        raise _err("dlmwrite: an empty delimiter is not supported in Sagebrush.")
    _write("dlmwrite", fname, M, **o)


@bs("csvwrite")
def csvwrite_(filename, M, *args):
    """csvwrite(filename, M, row, col): a matrix as comma-separated text, with 5 significant digits"""
    fname = _word(filename, "csvwrite", "the file name")
    if len(args) > 2:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if len(args) == 1:
        raise _err("csvwrite: a row offset needs a column offset after it.")
    row, col = [_whole(v, "csvwrite", "the %s offset" % w) for v, w in zip(args, ("row", "column"))] or (0, 0)
    _write("csvwrite", fname, M, row=row, col=col)


# ------------------------------------------------------------------ textread, strread

_COMMENTS = {"matlab": ["%"], "shell": ["#"], "c": ["/*", "*/"], "c++": ["//"]}
_OPTIONS = ("bufsize", "commentstyle", "delimiter", "emptyvalue", "whitespace", "expchars")
_SCANNER = [None]


class _Empty:
    """the value of an empty numeric field, until the column is made"""


_EMPTY = _Empty()


def _scanner():
    """textscan's scanner as these two functions use it: made at the first call, since it loads textscan's file"""
    if _SCANNER[0] is None:
        import _matlab_fileio as ts

        class Scan(ts._TsScan):
            pads = ends_empty = True

            def nothing(self, f):
                return _EMPTY if f.kind in "ni" else ts._TsScan.nothing(self, f)

            def last_line(self, p):
                if not self.pads and ts._TsScan.last_line(self, p):
                    raise _err("textread: a last line with fewer fields than the format is not supported in Sagebrush.")
                return self.pads and ts._TsScan.last_line(self, p)

            def integer_at(self, f, p):
                if _re.compile("[+-]?(?:[Ii][Nn][Ff]|[Nn][Aa][Nn])").match(self.data, p):
                    raise _err("textscan: Inf or NaN in a field read as an integer is not supported in Sagebrush; read it with %f.")
                return ts._TsScan.integer_at(self, f, p)
        _SCANNER[0] = ts, Scan
    return _SCANNER[0]


def _old_options(name, args, data):
    """(textscan's options, the empty value or None) from the option names and values args"""
    ts, _ = _scanner()
    if len(args) % 2:
        raise _err("%s: the options must be names, each with a value." % name)
    # (textread's page has exchars where strread's has expchars: textread takes both)
    known = _OPTIONS + (("exchars", "endofline", "headerlines") if name == "textread" else ())
    out, empty, white, delims = [], None, None, ""
    for k in range(0, len(args), 2):
        key, v = _word(args[k], name, "the name of an option").lower(), args[k + 1]
        if key not in known:
            raise _err("%s: the option '%s' is not one of %s's." % (name, _text(args[k]), name))
        if key == "bufsize":
            # (texts have no longest length here)
            _whole(v, name, "bufsize", 1)
        elif key == "emptyvalue":
            empty = ts._ts_real(v, "emptyvalue")
        elif key == "headerlines":
            out += [Char(key), float(_whole(v, name, "headerlines"))]
        else:
            t = _word(v, name, key)
            if key == "commentstyle":
                if t not in _COMMENTS:
                    raise _err("%s: commentstyle must be 'matlab', 'shell', 'c' or 'c++'." % name)
                c = _COMMENTS[t]
                v = _m.Cell([Char(x) for x in c], (1, len(c)))
            elif key == "whitespace":
                white = _m._escapes(t)
            elif key == "delimiter":
                delims = _m._escapes(t)
                if name == "strread" and len(delims) > 1:
                    raise _err("strread: more than one delimiter is not supported in Sagebrush.")
            out += [Char("expchars" if key == "exchars" else key), v]
    if white and " " not in white + delims and " " in data:
        raise _err("%s: whitespace characters without the space, for text that has spaces, are not supported in Sagebrush." % name)
    opts = ts._TsOptions(out)
    opts.empty = _EMPTY
    return opts, empty


def _fields(spec, name, white):
    """the parts of a format of the two pages' conversions, their integers read as int64: they become doubles.  And the
    set of the places of %u"""
    ts, _ = _scanner()
    parts, unsigned = ts._ts_format(spec, white), set()
    for k, f in enumerate(parts):
        if type(f) is str:
            continue
        if f.kind in "xb" or f.kind == "n" and f.cls != "double":
            raise _err("%s: a conversion of the format is not one of %s's: %%d, %%u, %%f, %%s, %%q, %%c, %%[...] and %%[^...]." % (name, name))
        if f.kind == "i":
            if f.cls[0] == "u":
                unsigned.add(k)
            f.cls = "int64"
    if _re.search(r"%\*?[0-9]*(?:\.[0-9]+)?(?:[du](?:8|16|32|64)|f(?:32|64)|n)", spec.replace("%%", "")):
        raise _err("%s: %%n and conversions with a size, such as %%d8 and %%f32, are textscan's and not %s's." % (name, name))
    return parts, unsigned


def _numbers(vals, name, empty):
    """a column of numbers as doubles, with the empty value in its places"""
    if any(type(v) is complex for v in vals):
        raise _err("%s: complex numbers are not supported in Sagebrush; textscan reads them." % name)
    if empty is None and any(v is _EMPTY for v in vals):
        if name == "strread":
            raise _err("strread: an empty numeric field without the option 'emptyvalue' is not supported in Sagebrush: give its value.")
        empty = 0.0
    return [empty if v is _EMPTY else float(v) for v in vals]


def _old_read(name, nargout, data, spec, count, args):
    ts, Scan = _scanner()
    opts, empty = _old_options(name, args, data)
    spec = _m._escapes(spec)
    free = not spec.strip()
    if free:
        opts.white = opts.white or (" " if " " not in (opts.delims or ()) and not opts.eol.fullmatch(" ") else "")
    parts, unsigned = _fields(spec, name, opts.white)
    if not free and not any(type(f) is not str for f in parts):
        raise _err("%s: the format must have a conversion." % name)
    want = [k for k, f in enumerate(parts) if type(f) is not str and not f.skip]
    if name == "strread":
        if free and count != _math.inf or len(want) > 1 and count != _math.inf:
            raise _err("strread: a number of values with a format of %s is not supported in Sagebrush." % ("no conversion" if free else "several conversions"))
        if free and _EOL.search(data.strip(" \b\t\r\n")):
            raise _err("strread: text of several lines without a format is not supported in Sagebrush.")
    if not free and max(nargout, 1) != len(want):
        raise _err("%s: the format gives %d output%s, not %d." % (name, len(want), "" if len(want) == 1 else "s", max(nargout, 1)))
    _m._admit_bytes(48 * len(data), name)
    scan = Scan(data, opts, parts, True, True)
    scan.pads = name == "strread"
    try:
        pos, failed = scan.run(0, count)
    except _m.MatlabError as e:
        raise _err(e.message.replace("textscan:", name + ":", 1).replace("read as int64", "read as an integer"), e.identifier)
    cols = [f for f in scan.parts if type(f) is not str and not f.skip]
    rows = max(len(f.vals) for f in cols)
    if failed or count == _math.inf and scan.blank(pos, True) < len(data) and data[pos:].strip():
        raise _err("%s: the text at position %d, '%s', does not match the format." % (name, pos + 1, _EOL.split(data[pos:pos + 20])[0]))
    if not rows:
        raise _err("%s: text without any field to read is not supported in Sagebrush." % name)
    for k in unsigned:
        if any(type(v) is int and v < 0 for v in parts[k].vals):
            raise _err("%s: a negative number read with %%u is not supported in Sagebrush; read it with %%d." % name)
    if name == "textread" and any(len(f.vals) != rows for f in cols):
        raise _err("textread: a last line with fewer fields than the format is not supported in Sagebrush.")
    if free:
        table = [_numbers(f.vals, name, empty) for f in cols]
        if name == "textread" or nargout <= 1:
            if nargout > 1:
                raise _err("textread: several outputs without a format are not supported in Sagebrush.")
            return _box(np.array(table))
        if nargout != len(table):
            raise _err("strread: the text has %d numbers, for %d outputs." % (len(table), nargout))
        return [c[0] for c in table]
    out = []
    for f in cols:
        if f.kind in "ni":
            vals = _numbers(f.vals, name, empty)
            out.append(_box(np.array(vals, dtype=np.float64).reshape((1, len(vals)))))
        else:
            out.append(ts._ts_column([f], opts))
    return out if nargout > 1 else out[0]


def _times(args, name):
    """the number of times to use the format, taken from the front of args if it is there"""
    if not args or _istext(args[0]):
        return _math.inf
    v = args.pop(0)
    x = float(_m._scalar(v)) if _m._isnumlike(v) and _m._numel(v) == 1 and _arr(v).dtype.kind != "c" else 0.0
    if x == -1 or x < 0 and name == "textread":
        return _math.inf
    return _whole(v, name, "the number of times to read", 1)


@bi("textread")
def textread_(nargout, filename, fmt, *args):
    """[A,B,...] = textread(filename, format, N, options): the fields of a text file, a column for each conversion of the
    format; with the format '' a matrix of numbers"""
    args = list(args)
    fname, spec = _word(filename, "textread", "the file name"), _word(fmt, "textread", "the format")
    count = _times(args, "textread")
    raw = _bytes_of(fname, "textread")
    try:
        data = raw.decode("utf-8")
    except UnicodeDecodeError:
        raise _err("textread: non-UTF-8 text is not supported in Sagebrush yet.")
    return _old_read("textread", nargout, data[1:] if data.startswith("\ufeff") else data, spec, count, args)


@bi("strread")
def strread_(nargout, str, *args):
    """[A,B,...] = strread(str, format, N, options): the fields of a text, a column for each conversion of the format;
    without a format the numbers of the text, in a row or one for each output"""
    args = list(args)
    data = _word(str, "strread", "the text")
    # (an even number of arguments that starts with an option's name: options alone, no format)
    alone = len(args) % 2 == 0 and args and _istext(args[0]) and _text(args[0]).lower() in _OPTIONS
    spec = "" if not args or alone else _word(args.pop(0), "strread", "the format")
    count = _times(args, "strread")
    return _old_read("strread", nargout, data, spec, count, args)
