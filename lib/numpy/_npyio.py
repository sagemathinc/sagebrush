"""numpy's readers and writers of text, and of raw binary data: loadtxt, savetxt, fromstring, fromfile, ndarray.tofile.
numpy.__getattr__ imports this module at the first use of one of them (numpy._on_demand's way), as ndarray.tofile does;
they are numpy's own (their __module__ is "numpy") and read its names at each call."""
import operator
import os
import re
import sys

import numpy as np
from numpy._on_demand import _gz_bytes, _read_lines

_UNMATCHED = "string or file could not be read to its end due to unmatched data"


# ---- fromstring, fromfile, tofile

_FLOAT = r"[+-]?(?:[iI][nN][fF](?:[iI][nN][iI][tT][yY])?|[nN][aA][nN](?:\([0-9A-Za-z_]*\))?|(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)"
_SPACE = r"[ \t\n\v\f\r]*"


def _real(s):
    return float(s.partition("(")[0])


def _complex(s):
    # (a number, a number and j, or two with a sign between)
    if s[-1] != "j":
        return complex(_real(s), 0.0)
    m = re.match(_FLOAT, s)
    return complex(0.0, _real(m[0])) if m.end() == len(s) - 1 else complex(_real(m[0]), _real(s[m.end():-1]))


def _element(dtype, signed_text):
    """How the text of one element looks, and its value. fromfile reads a sign before an unsigned integer too"""
    kind = dtype.kind
    if kind in "iu":
        bits, signed = dtype.itemsize * 8, kind == "i"

        def value(s):
            # (C's strtol, then a cast: the low bits)
            v = max(-2 ** 63, min(int(s), 2 ** 63 - 1 if signed else 2 ** 64 - 1))
            v &= (1 << bits) - 1
            return v - (1 << bits) if signed and v >> (bits - 1) else v
        return "[+-]?[0-9]+" if signed or signed_text else "[0-9]+", value
    if kind == "b":
        return _FLOAT, lambda s: _real(s) != 0
    if kind == "c":
        # (a sign after the first number begins the second, which a j must end)
        # (the whole of the first number, never a part of it)
        return "(?=(?P<first>%s))(?P=first)(?:j|(?=[+-])%sj|(?![+-]))" % (_FLOAT, _FLOAT), _complex
    return _FLOAT, _real


def _after_sep(t, at, sep):
    """How far the text goes along with sep, in which a blank stands for any number of them, from at on"""
    for c in " " + re.sub(r"[ \t\n\v\f\r]+", " ", sep).lstrip(" "):
        if c == " ":
            at = re.compile(_SPACE).match(t, at).end()
        elif t[at:at + 1] == c:
            at += 1
        else:
            break
    return at


def _from_text(t, dtype, count, sep, file=False):
    """The numbers of the text t: the array, where the reading ended, and whether something there was no number"""
    blank = not sep.strip(" \t\n\v\f\r")
    if (count < 0 and t.isascii() and dtype.kind in "iuf" and not re.search(r"[0-9A-Za-z+.\-]", sep)
            and not re.search(r"[_\x1c-\x1f]" if dtype.kind != "u" else r"[_\x1c-\x1f+\-]", t)):
        # (the usual case at once: every part a number that the dtype holds, sep nothing that a number may hold)
        parts = t.split() if blank else t.split(sep.strip())
        if not blank and len(parts) > 1 and not parts[-1].strip():
            parts.pop()
        try:
            return np.array([(int if dtype.kind in "iu" else float)(p) for p in parts], dtype=dtype), len(t), False
        except (ValueError, OverflowError):
            pass
    # (a blank in sep stands for any number of them, none too; before sep there may always be some)
    gap = re.compile(_SPACE + _SPACE.join(re.escape(p) for p in re.split(r"[ \t\n\v\f\r]+", sep) if p) + (
        _SPACE if sep[-1:].isspace() else ""))
    pattern, value = _element(dtype, file)
    one, blanks = re.compile(_SPACE + "(" + pattern + ")"), re.compile(_SPACE)
    values, at, end = [], 0, len(t)
    while len(values) != count:
        m = one.match(t, at)
        if m is None:
            if blanks.match(t, at).end() == end:
                at = end
                break
            # (a file is left after what began a number, NumPy's complex reader one before the text's end)
            m = re.compile(_SPACE + (r"[+-]?" if dtype.kind in "iu" else r"%s[+-]?(?:[nN][aA]?|[iI][nN]?|\.)?" % (
                "(%s(?=[+-]))?(?:%s|)" % (_FLOAT, _FLOAT) if dtype.kind == "c" else ""))).match(t, at)
            return np.array(values, dtype=dtype), m.end() - (dtype.kind == "c" and m[1] is not None and m.end() == end), True
        values.append(value(m[1]))
        at = m.end()
        if len(values) == count and count >= 0:
            at = _after_sep(t, at, sep)
            break
        m = gap.match(t, at)
        if m is None or m.end() == at:
            at = _after_sep(t, at, sep)
            if at == end:
                break
            return np.array(values, dtype=dtype), at, True
        at = m.end()
    return np.array(values, dtype=dtype), at, False


def _text(x, name, place):
    # (NumPy's "s" argument: a str with no NUL)
    if not isinstance(x, str):
        raise TypeError("%s() argument %d must be str, not %s" % (name, place, "None" if x is None else type(x).__name__))
    if "\0" in x:
        raise ValueError("embedded null character")
    return x


def fromstring(string, dtype=None, count=-1, sep="", *, like=None):
    if isinstance(string, str):
        string = string.encode()
    elif not isinstance(string, bytes):
        raise TypeError("a bytes-like object is required, not '%s'" % type(string).__name__)
    dtype, count = np.dtype(float if dtype is None else dtype), operator.index(count)
    _text(sep, "fromstring", 4)
    if like is not None:
        np._check_like(like)
    if not sep:
        raise ValueError("The binary mode of fromstring is removed, use frombuffer instead")
    if dtype.kind == "O":
        raise ValueError("Cannot create an object array from a string")
    if dtype.kind not in "biufc":
        raise ValueError("don't know how to read character strings with that array type")
    a, _, bad = _from_text(string.decode("latin1"), dtype, count, sep.encode().decode("latin1"))
    if bad:
        raise ValueError(_UNMATCHED)
    if count > a.size:
        # (NumPy leaves the elements after the text's last unset; here they are 0)
        a = np.concatenate([a, np.zeros(count - a.size, dtype)])
    return a


def _open_file(file, mode, what):
    """The file of a path, or an open one, which NumPy reads and writes past Python's own layers; whether to close it"""
    if isinstance(file, os.PathLike):
        file = os.fspath(file)
    if isinstance(file, (str, bytes)):
        return open(os.fsdecode(file), mode), True
    import io
    files = sys.modules.get("_pyjs_open")
    if files is None or not isinstance(getattr(file, "raw", None) if type(file) is io.BufferedReader else file,
                                       (files.BinaryFile, files.TextFile, files.BufferedWriter, files.FileIO)):
        if isinstance(file, (io.BytesIO, io.StringIO)):
            raise io.UnsupportedOperation("fileno")
        file.fileno()  # (NumPy's error for an object that is no file)
        raise NotImplementedError("%s with a %s is not supported yet: use a file from open()" % (what, type(file).__name__))
    if isinstance(file, files.TextFile):
        raise NotImplementedError("%s with a file opened in text mode is not supported yet: open it in binary mode" % what)
    if file.closed:
        raise ValueError("I/O operation on closed file")
    # (NumPy goes past Python's buffer: what is in it is written before, and nothing stays in it after, _close_file)
    file.flush()
    return file, False


def _close_file(f, own):
    if own:
        f.close()
    elif not f.closed:
        f.flush()


def fromfile(file, dtype=None, count=-1, sep="", offset=0, *, like=None):
    dtype, count = np.dtype(float if dtype is None else dtype), operator.index(count)
    _text(sep, "fromfile", 4)
    offset = operator.index(offset)
    if like is not None:
        np._check_like(like)
    if offset and sep:
        raise TypeError("'offset' argument only permitted for binary files")
    f, own = _open_file(file, "rb", "np.fromfile")
    try:
        if offset:
            f.seek(f.tell() + offset)
        if dtype.kind == "O":
            raise ValueError("Cannot read into object array")
        if not sep:
            size, at = 0 if dtype.str == "<U0" else dtype.itemsize, f.tell()
            if count < 0 and (not size or offset and f.seek(0, 2) - at <= -size):
                f.seek(at)
                raise ValueError("negative dimensions are not allowed")
            if not size:
                return np.zeros(count, dtype)
            f.seek(at)
            data = f.read() if count < 0 else f.read(count * size)
            n = len(data) // size
            if count < 0 and len(data) != n * size and not own:
                f.seek(at + n * size)
            if dtype.kind == "U":
                return np.array([data[k * size:(k + 1) * size].decode("utf-32-le", "surrogatepass").rstrip("\0") for k in range(n)], dtype=dtype)
            return np.frombuffer(data[:n * size], dtype=dtype).copy()
        if dtype.kind not in "biufc":
            raise ValueError("Unable to read character files of that array type")
        start = f.tell()
        a, at, bad = _from_text(f.read().decode("latin1"), dtype, count, sep.encode().decode("latin1"), True)
        f.seek(start + at)
        if bad:
            raise ValueError(_UNMATCHED)
        return a
    finally:
        _close_file(f, own)


def _tofile(a, file, sep="", format="%s"):
    _text(sep, "tofile", 2)
    _text(format, "tofile", 3)
    if a.dtype.kind == "O" and not sep:
        raise OSError("cannot write object arrays to a file in binary mode")
    f, own = _open_file(file, "wb", "ndarray.tofile")
    try:
        if not sep:
            data = a.tobytes()
        else:
            items = a.ravel().tolist()
            # (NumPy writes each element's text as ASCII, and refuses any other)
            data = sep.encode().join([(format % (x,) if format else str(x)).encode("ascii") for x in items])
        at = None if own or "a" not in f.mode else f.tell()
        f.write(data)
        if at is not None:
            # (what is appended goes to the end; NumPy counts the place on from where the file was)
            f.seek(at + len(data))
    finally:
        _close_file(f, own)


# ---- savetxt: NumPy 2.5.1's own (numpy/lib/_npyio_impl.py, BSD-3-Clause, see NOTICE.md)

def savetxt(fname, X, fmt="%.18e", delimiter=" ", newline="\n", header="", footer="", comments="# ", encoding=None):
    if isinstance(fname, os.PathLike):
        fname = os.fspath(fname)
    if not isinstance(fname, str) and not hasattr(fname, "write"):
        raise ValueError("fname must be a string or file handle")
    X = np.asarray(X)
    if X.ndim not in (1, 2):
        raise ValueError(f"Expected 1D or 2D array, got {X.ndim}D array instead")
    if X.ndim == 1:
        X = X.reshape(-1, 1)
    ncol, cplx = X.shape[1], X.dtype.kind == "c"
    if type(fmt) in (list, tuple):
        if len(fmt) != ncol:
            raise AttributeError(f"fmt has wrong shape.  {fmt}")
        line = delimiter.join(fmt)
    elif isinstance(fmt, str):
        n = fmt.count("%")
        if n == 1:
            line = delimiter.join([f" ({fmt}+{fmt}j)" if cplx else fmt] * ncol)
        elif n != (2 * ncol if cplx else ncol):
            raise ValueError(f"fmt has wrong number of % formats:  {fmt}")
        else:
            line = fmt
    else:
        raise ValueError(f"invalid fmt: {fmt!r}")
    # (a NumPy number has a text of its own, float32's shorter one; %d, %g and the like give the same of a Python number)
    own = X.dtype.kind != "O" and re.search(r"%[^a-zA-Z%]*[sra]", line)
    out = [comments + header.replace("\n", "\n" + comments)] if header else []
    if cplx:
        parts = np.stack([X.real, X.imag], axis=2).reshape(len(X), 2 * ncol)
        rows = map(tuple, parts if own else parts.tolist())
    else:
        rows = map(tuple, X if own else X.tolist())
    for row in rows:
        try:
            s = line % row
        except TypeError as e:
            raise TypeError(f"Mismatch between array dtype ('{X.dtype}') and format specifier ('{line}')") from e
        out.append(s.replace("+-", "-") if cplx else s)
    if footer:
        out.append(comments + footer.replace("\n", "\n" + comments))
    text = newline.join(out + [""])
    if not isinstance(fname, str):
        # (a file opened in binary mode takes bytes, any other the text)
        if not text:
            return
        try:
            fname.write(text)
        except TypeError:
            fname.write(text.encode(encoding or "latin1"))
    elif fname.endswith((".bz2", ".xz")):
        raise NotImplementedError("savetxt to a %s file is not supported yet" % fname.rpartition(".")[2])
    else:
        data = text.encode(encoding or "utf-8")
        with open(fname, "wb") as f:
            f.write(_gz_bytes(data) if fname.endswith(".gz") else data)


# ---- loadtxt

def _loadtxt_int(dtype):
    """The reader of an integer field: one the dtype can't hold is a ValueError, as in NumPy's C reader (bool: an int64)"""
    lo, hi = (-2 ** 63, 2 ** 63 - 1) if dtype.kind == "b" else (int(np.iinfo(dtype).min), int(np.iinfo(dtype).max))

    def conv(t):
        v = int(t)
        if lo <= v <= hi:
            return v
        raise ValueError
    return conv


def _loadtxt_field(t, conv, dtype, row, col):
    """One field as NumPy's C reader reads it: Python's whitespace around an ASCII number with no underscores (a complex
    one by its own grammar, which may have such whitespace inside its parentheses)"""
    s = t.strip()
    if conv is _loadtxt_complex or s.isascii() and "_" not in s:
        try:
            return conv(s)
        except ValueError:
            pass
    raise ValueError("could not convert string %r to %s at row %d, column %d." % (t, dtype, row, col + 1))


def _loadtxt_complex(t):
    """The complex number of a field as NumPy's C reader reads it (to_complex_int): a number, a number and j, or two with
    a sign between (+ and then the second's own sign too: 1+-2j, 1++2j), parentheses around it, whitespace only inside
    and outside those"""
    import re
    t = t.strip()
    if t[:1] == "(":
        if t[-1] != ")":
            raise ValueError
        t = t[1:-1].strip()
    num = r"([+-]?(?:(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?|[iI][nN][fF](?:[iI][nN][iI][tT][yY])?|[nN][aA][nN]))"
    m = re.fullmatch(num + r"(?:(j)|(?:\+|(?=-))" + num + "j)?", t)
    if m is None:
        raise ValueError
    a, j, b = m.groups()
    return complex(0.0, float(a)) if j else complex(float(a), float(b) if b else 0.0)


def loadtxt(fname, dtype=float, comments="#", delimiter=None, converters=None, skiprows=0, usecols=None, unpack=False,
            ndmin=0, encoding=None, max_rows=None, *, quotechar=None, like=None):
    if like is not None:
        np._check_like(like)
    if ndmin not in (0, 1, 2):
        raise ValueError("Illegal value of ndmin keyword: %s" % (ndmin,))
    if isinstance(delimiter, bytes):
        delimiter = delimiter.decode("latin1")
    if delimiter is not None:
        if not isinstance(delimiter, str) or len(delimiter) != 1:
            raise TypeError("Text reading control character must be a single unicode character or None; but got: %r" % (delimiter,))
        if delimiter in "\r\n":
            raise TypeError("control character 'delimiter' cannot be a newline (`\\r` or `\\n`).")
    if usecols is not None:
        # (read once: a map or a generator gives its columns one time)
        try:
            usecols = list(usecols)
        except TypeError:
            usecols = [usecols]
        for c in usecols:
            try:
                operator.index(c)
            except TypeError:
                raise TypeError("usecols must be an int or a sequence of ints but it contains at least one element of "
                                "type '%s'" % type(c).__name__) from None
    # (one character, or several markers or longer ones, which NumPy cuts off before it reads the line)
    comment, markers = None, ()
    if comments is not None:
        markers = tuple([c.decode("latin1") if isinstance(c, bytes) else c for c in ([comments] if isinstance(comments, (str, bytes)) else comments)])
        if "" in markers:
            raise ValueError("comments cannot be an empty string. Use comments=None to disable comments.")
        if len(markers) == 1 and isinstance(markers[0], str) and len(markers[0]) == 1:
            comment, markers = markers[0], ()
        elif len(markers) > 1 and delimiter in markers:
            raise TypeError("Comment characters '%s' cannot include the delimiter '%s'" % (markers, delimiter))
    if quotechar is not None and markers:
        raise ValueError("when multiple comments or a multi-character comment is given, quotes are not supported.  "
                         "In this case quotechar must be set to None.")
    for n in (skiprows,) if max_rows is None else (skiprows, max_rows):
        if isinstance(n, bool):
            raise TypeError("an integer is required")
        try:
            operator.index(n)
        except TypeError:
            raise TypeError("argument must be an integer") from None
        if n < 0:
            raise ValueError("argument must be nonnegative")
    if quotechar is not None:
        if not isinstance(quotechar, str) or len(quotechar) != 1:
            raise TypeError("Text reading control character must be a single unicode character or None; but got: %r" % (quotechar,))
        if quotechar in "\r\n":
            raise TypeError("control character 'quotechar' cannot be a newline (`\\r` or `\\n`).")
        if quotechar == delimiter or quotechar == comment or delimiter is None and quotechar.isspace():
            raise TypeError("The values for control characters '%s' and 'quotechar' are incompatible"
                            % ("comment" if quotechar == comment else "delimiter"))
    if converters is not None and not callable(converters):
        if not isinstance(converters, dict):
            raise TypeError("converters must be a dictionary mapping columns to converter functions or a single callable.")
        for k, f in converters.items():
            if not callable(f):
                raise TypeError("values of the converters dictionary must be callable, but the value for key %r is not" % (k,))
    # (encoding="bytes": the converters are given bytes, as NumPy 1's were)
    given, encoding = encoding == "bytes", None if encoding == "bytes" else encoding
    try:
        lines, done = _read_lines(fname, encoding, max_rows is None or max_rows > 1000)
    except TypeError:
        raise ValueError("fname must be a string, filehandle, list of strings,\nor generator. Got %s instead." % type(fname)) from None
    try:
        a = _loadtxt_rows(lines, dtype, comment, markers, delimiter, skiprows, usecols, encoding, max_rows, quotechar, converters, given)
    finally:
        if done is not None:
            done()
    # NumPy: squeeze extra dimensions, then at least ndmin of them
    if a.ndim > ndmin and 1 in a.shape:
        a = np.squeeze(a)
    if a.ndim < ndmin:
        a = np.atleast_1d(a) if ndmin == 1 else np.atleast_2d(a).T
    if a.shape[0:1] == (0,):
        import warnings
        warnings.warn(f'loadtxt: input contained no data: "{fname}"', UserWarning, stacklevel=2)
    return a.T if unpack else a


_NEWLINE = "Found an unquoted embedded newline within a single line of input.  This is currently not supported."


def _quoted_fields(line, lines, delimiter, comment, quote, encoding):
    """The fields of a line with a quote in it: one that begins with a quote runs to the next one, over delimiters,
    comments and line ends, two quotes in it being one"""
    parts, field, i, start, inside = [], "", 0, True, False
    while True:
        if i == len(line):
            if not inside:
                break
            line, i = next(lines, ""), 0
            if isinstance(line, bytes):
                line = line.decode(encoding or "latin1")
            if not line:
                break
        c = line[i]
        i += 1
        if inside:
            if c != quote:
                field += c
            elif line[i:i + 1] == quote:
                field, i = field + c, i + 1
            else:
                inside = False
        elif c == quote and start:
            inside, start = True, False
        elif c == comment:
            if not parts and not field and start:
                return []  # (a line of a comment only)
            break
        elif c in "\r\n":
            if line[i - 1:] not in ("\n", "\r\n", "\r"):
                raise ValueError(_NEWLINE)
            break
        elif c.isspace() if delimiter is None else c == delimiter:
            if delimiter is not None or not start:
                parts.append(field)
            field, start = "", True
        else:
            field, start = field + c, False
    if delimiter is not None or not start:
        parts.append(field)
    return parts


def _column_converters(converters, width, usecols):
    """The converter of each field that is read, in a row of width fields. A key is a column as usecols has it (-1 the
    last one of this row), or any other number of the same column"""
    r = [None] * width
    for k, f in converters.items():
        try:
            c = operator.index(k)
        except TypeError:
            raise TypeError("keys of the converters dictionary must be integers; got %r" % (k,)) from None
        if usecols is not None:
            if -width <= c < width and (r[c] is None or k in usecols):
                r[c] = f
        elif not -width <= c < width:
            raise ValueError("converter specified for column %d, which is invalid for the number of fields %d." % (c, width))
        else:
            r[c] = f
    return r if usecols is None else [converters.get(c, r[c]) for c in usecols]


def _converted(t, f, conv, dtype, row, col, as_bytes):
    if f is None:
        return t if conv is str else _loadtxt_field(t, conv, dtype, row, col)
    try:
        v = f(t.encode("latin1") if as_bytes else t)
        if dtype.kind == "O" or dtype.str == "<U0":
            return v
        if isinstance(v, np.number) and dtype.kind in "iu" and not v.imag:
            v = v.real.item()  # (a NumPy number that the dtype can't hold is refused, not cast)
        if type(v) is float and dtype.kind in "iu":
            v = int(v)
        if np.ndim(v) or dtype.kind in "iuf" and type(v) is complex:
            raise ValueError
        return np.array(v, dtype=dtype)[()].item()
    except Exception as e:
        raise ValueError("could not convert string %r to %s at row %d, column %d." % (t, dtype, row, col + 1)) from e


def _loadtxt_rows(lines, dtype, comment, markers, delimiter, skiprows, usecols, encoding, max_rows, quote, converters, as_bytes):
    dtype = np.dtype(dtype)
    if comment is not None:
        # (the checks of NumPy's C reader, whose delimiter None is any whitespace)
        if comment in "\r\n":
            raise TypeError("control character 'comment' cannot be a newline (`\\r` or `\\n`).")
        if comment == delimiter:
            raise TypeError("The values for control characters 'comment' and 'delimiter' are incompatible")
        if delimiter is None and comment.isspace():
            raise TypeError("The values for control characters 'delimiter' and 'comment' are incompatible")
    kind = dtype.kind
    conv = str if kind in "UO" else _loadtxt_complex if kind == "c" else _loadtxt_int(dtype) if kind in "iub" else float
    rows, ncols, columns = [], None, {}
    # (as NumPy's C reader: a line ends at a newline only, not at str.splitlines' other ends; with a delimiter, a
    # line of blanks is a row, and a field's blanks are its own)
    i = -1
    while i + 1 < skiprows or max_rows is None or len(rows) < max_rows:
        # (next, not a for loop, which would ask the iterator for its iterator again)
        try:
            line = next(lines)
        except StopIteration:
            break
        i += 1
        if isinstance(line, bytes):
            line = line.decode(encoding or "latin1")
        for c in markers:
            line = line.split(c, 1)[0]
        if not isinstance(line, str):
            raise TypeError("non-string returned while reading data")
        if i < skiprows:
            continue
        if quote is not None and quote in line:
            parts = _quoted_fields(line, lines, delimiter, comment, quote, encoding)
            line = "_"  # (each field goes to _loadtxt_field)
        else:
            # (a comment ends the line whatever follows it, else its own end does; an end before a comment isn't the line's)
            if comment is not None and comment in line:
                line = line.split(comment, 1)[0]
            else:
                if line[-1:] == "\n":
                    line = line[:-1]
                if line[-1:] == "\r":
                    line = line[:-1]
            if "\r" in line or "\n" in line:
                raise ValueError(_NEWLINE)
            parts = line.split(delimiter) if line else []
        if not parts:
            continue
        if ncols is None:
            ncols = len(parts)
        width = len(parts)
        if usecols is not None:
            try:
                parts = [parts[c] for c in usecols]
            except IndexError:
                c = next(c for c in usecols if not -width <= c < width)
                raise ValueError("invalid column index %d at row %d with %d columns" % (c, len(rows) + 1, width)) from None
        elif width != ncols:
            raise ValueError("the number of columns changed from %d to %d at row %d; use `usecols` to select a subset and avoid this error" % (ncols, width, len(rows) + 1))
        if converters is not None:
            at = range(width) if usecols is None else [c + width if c < 0 else c for c in usecols]
            if width not in columns:
                columns[width] = [converters] * len(at) if callable(converters) else _column_converters(converters, width, usecols)
            rows.append([_converted(p, f, conv, dtype, len(rows), j, as_bytes) for f, j, p in zip(columns[width], at, parts)])
            continue
        try:
            # (float() also reads underscores and Unicode digits, and doesn't strip \x1c-\x1f: _loadtxt_field)
            if conv is not str and ("_" in line or not line.isascii()):
                raise ValueError
            rows.append([conv(p) for p in parts])
        except ValueError:
            # (the column in the file, which usecols may count from its end)
            at = range(width) if usecols is None else [c + width if c < 0 else c for c in usecols]
            rows.append([_loadtxt_field(p, conv, dtype, len(rows), j) for j, p in zip(at, parts)])
    # (no rows still have usecols' columns: shape (0, 2) for two of them)
    shape = (len(rows), len(rows[0]) if rows else 1 if usecols is None else len(usecols))
    own = kind == "U" and converters is not None and dtype.str == "<U0"  # (the text's length is what the results' types need)
    if (kind == "O" or own) and rows and rows[0]:
        if own and np._builtins.any(np.ndim(x) for row in rows for x in row):
            raise ValueError("setting an array element with a sequence")
        a = np.empty(shape, dtype=object)
        for i, row in enumerate(rows):
            for j, x in enumerate(row):
                a[i, j] = x
        return a.astype(dtype) if own else a
    return np.array(rows, dtype=dtype) if rows and rows[0] else np.empty(shape, dtype=dtype)




for _f in (fromfile, fromstring, loadtxt, savetxt):
    _f.__module__ = "numpy"
del _f
