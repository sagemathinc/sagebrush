"""readlines, writelines, readcell and writecell (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The rules are those of the four functions' pages in MATLAB's documentation.  What a page leaves open is refused, or
marked "not confirmed" here and in the catalog.

A spreadsheet is a Book here, a list of Sheets of cells {(row, column): value}, both from 0; a value is a float, a bool,
a str or a _Date.  Two file formats hold one: .xlsx (Office Open XML: a zip archive of XML parts) and .xls
(BIFF8 records, Microsoft's [MS-XLS], in a compound file, [MS-CFB]).  A Book has values, dates and column widths, and
nothing else.  So a file that exists is changed in place only when writing what was read from it gives the same file
again; one with formats, formulas or charts of its own is refused, not stripped of them.
"""

import re as _re

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Str, StrArr, _err, _istext, _text
from _matlab_fn import bi

_ENCODINGS = {"utf-8": "utf-8", "utf8": "utf-8", "system": "utf-8", "us-ascii": "ascii", "ascii": "ascii",
              "iso-8859-1": "iso-8859-1", "latin1": "iso-8859-1", "windows-1252": "windows-1252"}
_ZIPPED = (".zip", ".gz", ".tar", ".tgz")


# ------------------------------------------------------------------ arguments and files

def _no(fname, what):
    return _err("%s: %s not supported in Sagebrush." % (fname, what))


def _one_line(v):
    """whether v is a string scalar that isn't missing, or a character vector"""
    if type(v) is Str:
        return v.s is not None
    return type(v) is Char and len(_m._dims(v)) == 2 and (_m._dims(v)[0] == 1 or _m._numel(v) == 0)


def _options(fname, args, known, unknown=()):
    """the name, value pairs as {lower-case name: value}; `unknown`: MATLAB's other options, refused by name"""
    if len(args) % 2:
        raise _err("%s: the options come in name, value pairs." % fname)
    out = {}
    for k in range(0, len(args), 2):
        if not _one_line(args[k]):
            raise _err("%s: an option's name must be text." % fname)
        name = _text(args[k])
        if name.lower() in known:
            out[name.lower()] = args[k + 1]
        elif name.lower() in unknown:
            raise _no(fname, "the option '%s' is" % name)
        else:
            raise _err("%s: there is no option '%s'." % (fname, name))
    return out


def _choice(fname, opts, name, values, default):
    """the option's value, one of `values`"""
    if name.lower() not in opts:
        return default
    v = opts[name.lower()]
    t = _text(v).lower() if _one_line(v) else None
    if t not in values:
        raise _err("%s: '%s' must be one of %s." % (fname, name, ", ".join("'%s'" % x for x in values)))
    return t


def _encoding(fname, opts, default):
    if "encoding" not in opts:
        return default
    v = opts["encoding"]
    if not _one_line(v):
        raise _err("%s: 'Encoding' must be text." % fname)
    if not _text(v):
        return default
    if _text(v).lower() not in _ENCODINGS:
        raise _no(fname, "the encoding '%s' is" % _text(v))
    return _ENCODINGS[_text(v).lower()]


def _filename(fname, v, reading):
    if not _one_line(v) or not _text(v):
        raise _err("%s: the file name must be a string scalar or a character vector." % fname)
    name = _text(v)
    if _re.match(r"[A-Za-z][A-Za-z0-9+.-]+://", name):
        raise _no(fname, "a file at a URL is")
    if reading and name.lower().endswith(_ZIPPED):
        raise _no(fname, "a compressed or archived file is")
    if not reading and _m._latex[0]:
        raise _err("%s writes a file, and code in a LaTeX document can't write files. It works in a .m file or a notebook." % fname)
    return name


def _ext(name):
    import os
    return os.path.splitext(name)[1].lower()


def _load(name):
    try:
        with open(name, "rb") as fh:
            return fh.read()
    except OSError:
        raise _err("Unable to find or open '%s'. Check the path and filename or file permissions." % name, "MATLAB:textio:textio:FileNotFound")


def _store(fname, name, data, mode="wb"):
    try:
        with open(name, mode) as fh:
            fh.write(data)
    except OSError as e:
        raise _err("%s: cannot write the file '%s' (%s)." % (fname, name, e.strerror or e))


def _decode(fname, data, enc):
    """the file's text; without an Encoding: a byte order mark's, or UTF-8 where the bytes are"""
    if enc is None:
        if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
            raise _no(fname, "a UTF-16 file is")
        enc = "utf-8"
        if data[:3] == b"\xef\xbb\xbf":
            data = data[3:]
    try:
        return data.decode(enc)
    except UnicodeDecodeError:
        raise _err("%s: the file isn't %s text; name its encoding with 'Encoding'. Finding another encoding is not supported in Sagebrush." % (fname, enc.upper()))


def _encode(fname, text, enc):
    if any("\ud800" <= c <= "\udfff" for c in text):
        # (two code units of a character beyond U+FFFF, as char(55357) makes them)
        text = text.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace")
    try:
        return text.encode(enc)
    except UnicodeEncodeError:
        raise _err("%s: the text has characters that %s doesn't have; writing them is not supported in Sagebrush." % (fname, enc.upper()))


# ------------------------------------------------------------------ writelines, readlines

@bi("writelines")
def writelines_(nargout, lines, filename, *args):
    """writelines(lines, filename, Name=Value): each string, or the character vector, as a line of a text file"""
    if type(lines) is Str:
        items = [lines.s]
    elif type(lines) is StrArr:
        items = list(lines.a)
    elif _one_line(lines):
        items = [_text(lines)]
    elif type(lines) is Cell and all(type(e) is Char and _one_line(e) for e in lines.a):
        items = [_text(e) for e in lines.a]
    else:
        raise _err("writelines: the lines must be a string array, a character vector or a cell array of character vectors.")
    if any(s is None for s in items):
        raise _no("writelines", "a missing string is")
    if not items:
        raise _no("writelines", "an array without lines is")
    name = _filename("writelines", filename, False)
    opts = _options("writelines", args, ("lineending", "encoding", "writemode", "trailinglineendingrule"))
    end = "\n"
    if "lineending" in opts:
        if not _one_line(opts["lineending"]) or not _text(opts["lineending"]):
            raise _err("writelines: 'LineEnding' must be a string scalar or a character vector.")
        end = _m._escapes(_text(opts["lineending"]))
    enc = _encoding("writelines", opts, "utf-8")
    mode = _choice("writelines", opts, "WriteMode", ("overwrite", "append"), "overwrite")
    rule = _choice("writelines", opts, "TrailingLineEndingRule", ("auto", "always", "never"), "auto")
    text = end.join(items)
    if rule == "auto" and not text.endswith(end) and text.endswith(("\n", "\r")):
        raise _no("writelines", "text that ends with another line ending than 'LineEnding', with the rule 'auto', is")
    if rule == "always" or rule == "auto" and not text.endswith(end):
        text += end
    _store("writelines", name, _encode("writelines", text, enc), "ab" if mode == "append" else "wb")
    return _m.NOVAL


def _endings(fname, v):
    """the regular expression of a LineEnding"""
    if type(v) is StrArr or type(v) is Cell and all(_one_line(e) for e in v.a):
        items = [e if type(e) is str else None if e is None else _text(e) for e in v.a]
    elif _one_line(v):
        items = [_text(v)]
    else:
        items = []
    if not items or not all(items):
        raise _err("%s: 'LineEnding' must be text." % fname)
    items = [_m._escapes(s) for s in items]
    for s in items:
        if s != "\r\n" and len(s) != 1:
            raise _err("%s: 'LineEnding' must be '\\r\\n' or single characters." % fname)
    if "\r\n" in items:
        # (any of the three then ends a line)
        items += ["\r", "\n"]
    return "|".join(_re.escape(s) for s in sorted(set(items), key=lambda s: (-len(s), s)))


@bi("readlines")
def readlines_(nargout, filename, *args):
    """readlines(filename, Name=Value): a text file's lines as a column of strings. A line ending at the file's end is
    followed by one more line, an empty one"""
    opts = _options("readlines", args, ("lineending", "whitespace", "whitespacerule", "emptylinerule", "encoding"), ("weboptions",))
    name = _filename("readlines", filename, True)
    white = " \b\t"
    if "whitespace" in opts:
        v = opts["whitespace"]
        if type(v) is Cell and all(_one_line(e) for e in v.a):
            white = "".join(_text(e) for e in v.a)
        elif type(v) is StrArr and None not in v.a:
            white = "".join(v.a)
        elif _one_line(v):
            white = _text(v)
        else:
            raise _err("readlines: 'Whitespace' must be text.")
        white = _m._escapes(white)
    trim = _choice("readlines", opts, "WhitespaceRule", ("preserve", "trim", "trimleading", "trimtrailing"), "preserve")
    empty = _choice("readlines", opts, "EmptyLineRule", ("read", "skip", "error"), "read")
    enc = _encoding("readlines", opts, None)
    end = _endings("readlines", opts["lineending"]) if "lineending" in opts else "\r\n|\r|\n"
    text = _decode("readlines", _load(name), enc)
    # ("\n" alone needs no regular expression)
    lines = _re.split(end, text) if "lineending" in opts or "\r" in text else text.split("\n")
    if empty != "read":
        if any(l and not l.strip(white) for l in lines):
            raise _no("readlines", "'EmptyLineRule', '%s' for a file with lines of whitespace alone is" % empty)
        if empty == "error" and "" in lines:
            if lines.index("") == len(lines) - 1:
                raise _no("readlines", "'EmptyLineRule', 'error' for a file whose only empty line follows its last line ending is")
            raise _err("readlines: line %d of '%s' is empty." % (lines.index("") + 1, name))
        lines = [l for l in lines if l]
    if trim in ("trim", "trimleading"):
        lines = [l.lstrip(white) for l in lines]
    if trim in ("trim", "trimtrailing"):
        lines = [l.rstrip(white) for l in lines]
    return _m._strarr(lines, (len(lines), 1))


# ------------------------------------------------------------------ writecell

class _Date:
    """a date in a sheet: milliseconds since 1970, as a datetime's element"""
    __slots__ = ("ms",)

    def __init__(self, ms):
        self.ms = ms


_DAY = 86400000.0
_EPOCH = 25569  # (1970-01-01 as a day number of the 1900 date system)
_DELIMS = {"comma": ",", ",": ",", "space": " ", " ": " ", "tab": "\t", "\\t": "\t", "\t": "\t", "semi": ";", ";": ";",
           "bar": "|", "|": "|"}
_SHEETS = (".xls", ".xlsx", ".xlsm", ".xlsb", ".xltx", ".xltm", ".ods")


def _element(v):
    """(kind, value) of a cell's content: "empty", "number" (value, class), "text", "datetime" or "duration" """
    cls = _m.class_(v)
    if cls in ("char", "string"):
        if type(v) is Str and v.s is None:
            return "empty", None
        if not _one_line(v):
            raise _no("writecell", "a cell with a %s array of more than one text is" % cls)
        return "text", _text(v)
    if cls in ("datetime", "duration") and len(v.a) == 1:
        return ("empty", None) if v.a[0] != v.a[0] else (cls, v)
    if cls in ("cell", "struct") or not (cls == "logical" or _m._isnumlike(v)):
        raise _no("writecell", "a cell that holds a value of class %s%s is" % (cls, "" if cls not in ("datetime", "duration") else ", not a scalar,"))
    a = _m._arr(v)
    if a.size == 0:
        return "empty", None
    if a.size > 1:
        raise _no("writecell", "a cell that holds an array of more than one element is")
    if a.dtype.kind == "c":
        raise _no("writecell", "a complex number is")
    return "number", (a.reshape(-1)[0], cls)


def _long_g(x, cls):
    """a number as writematrix writes it: 15 significant digits, 7 for a single, integers and logicals whole"""
    if cls == "logical" or cls.startswith(("int", "uint")):
        return "%d" % x
    x = float(x)
    if x != x:
        raise _err("writecell: NaN in a text file is not supported in Sagebrush: MATLAB's page has an empty field, and "
                   "writematrix writes NaN. Use '' for an empty field or 'NaN' for the word.")
    if x in (float("inf"), float("-inf")):
        return "Inf" if x > 0 else "-Inf"
    return ("%.7g" if cls == "single" else "%.15g") % x


def _text_rows(rows, delim, quote):
    """the lines of a delimited text file"""
    out = []
    for row in rows:
        fields = []
        for v in row:
            kind, x = _element(v)
            if kind == "empty":
                fields.append("")
                continue
            if kind == "number":
                fields.append(_long_g(*x))
                continue
            s = x if kind == "text" else x.elem_text()
            if quote == "all" or quote == "minimal" and (delim in s or '"' in s or "\n" in s or "\r" in s):
                # (a quote inside is doubled: the page doesn't say so, and nothing else could be read again)
                s = '"' + s.replace('"', '""') + '"'
            fields.append(s)
        out.append(delim.join(fields) + "\n")
    return "".join(out)


def _sheet_value(v):
    """a cell's content as a sheet holds it, or None for an empty cell"""
    kind, x = _element(v)
    if kind == "empty":
        return None
    if kind == "text":
        if len(x.encode("utf-16-le", "surrogatepass")) > 65534:
            raise _err("writecell: a spreadsheet's cell holds at most 32767 characters.")
        if _re.search("[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]", x):
            raise _no("writecell", "text with control characters in a spreadsheet is")
        return x or None
    if kind == "duration":
        return x.elem_text()
    if kind == "datetime":
        from _matlab_datetime import _wall
        ms = float(_wall(x)[0])  # (a sheet's dates have no zone: the clock time)
        if not -2203891200000.0 <= ms < 253402300800000.0:
            # (1900-03-01, before which Excel's day numbers count a day that wasn't, to 9999-12-31)
            raise _no("writecell", "a date before March 1, 1900 or after the year 9999 in a spreadsheet is")
        return _Date(ms)
    x, cls = x
    if cls == "logical":
        return bool(x)
    if cls in ("int64", "uint64") and abs(int(x)) > 2 ** 53:
        raise _no("writecell", "an integer beyond 2^53 in a spreadsheet is")
    x = float(x)
    if x == float("inf"):
        return 65535.0  # (the page's rule)
    if x == float("-inf"):
        raise _no("writecell", "-Inf in a spreadsheet is")
    if 0 < abs(x) < 2.2250738585072014e-308:
        # (as _spreadsheet.check_number)
        raise _no("writecell", "a number closer to 0 than 2.2251e-308, the least a spreadsheet's cell holds, is")
    return None if x != x else x


@bi("writecell")
def writecell_(nargout, C, *args):
    """writecell(C, filename, Name, Value): a cell array as a delimited text file (.txt, .dat, .csv; no extension adds
    .txt) or a spreadsheet (.xls, .xlsx)"""
    if type(C) is not Cell:
        raise _err("writecell: the first argument must be a cell array.")
    if not args:
        raise _no("writecell", "writecell(C), which takes the file's name from the variable's, is")
    name = _filename("writecell", args[0], False)
    opts = _options("writecell", args[1:],
                    ("filetype", "delimiter", "quotestrings", "encoding", "writemode", "sheet", "range", "autofitwidth"),
                    ("datelocale", "useexcel", "preserveformat"))
    ftype = _choice("writecell", opts, "FileType", ("text", "spreadsheet"), None)
    ext = _ext(name)
    sheet = ext in _SHEETS
    if ftype is None and ext == "":
        name += ".txt"
    elif not sheet and ext not in ("", ".txt", ".dat", ".csv") and ftype is None:
        raise _err("writecell: the file extension '%s' needs a 'FileType'." % ext)
    if ftype is not None and (ftype == "spreadsheet") != sheet:
        if sheet or ftype == "spreadsheet":
            raise _no("writecell", "'FileType', '%s' for a file named '%s' is" % (ftype, name))
    for o in ("delimiter", "quotestrings", "encoding") if sheet else ("sheet", "range", "autofitwidth"):
        if o in opts:
            raise _err("writecell: the option '%s' is for %s files only." % (o, "text" if sheet else "spreadsheet"))
    # (trailing dimensions become columns, in column order)
    nr = C.shape[0]
    nc = _m._prod(C.shape[1:])
    if sheet:
        if ext not in (".xls", ".xlsx"):
            raise _no("writecell", "a %s file is" % ext)
        grid = [[_sheet_value(C.a[i + j * nr]) for j in range(nc)] for i in range(nr)]
        _write_sheet(name, ext, grid, nc, opts)
        return _m.NOVAL
    delim = ","
    if "delimiter" in opts:
        v = opts["delimiter"]
        delim = _DELIMS.get(_text(v).lower()) if _one_line(v) else None
        if delim is None:
            raise _err("writecell: 'Delimiter' must be 'comma', 'space', 'tab', 'semi' or 'bar', or the character.")
    quote = _choice("writecell", opts, "QuoteStrings", ("minimal", "all", "none"), "minimal")
    enc = _encoding("writecell", opts, "utf-8")
    mode = _choice("writecell", opts, "WriteMode", ("overwrite", "append"), "overwrite")
    text = _text_rows([[C.a[i + j * nr] for j in range(nc)] for i in range(nr)], delim, quote) if nc else ""
    _store("writecell", name, _encode("writecell", text, enc), "ab" if mode == "append" else "wb")
    return _m.NOVAL


# ------------------------------------------------------------------ sheets and ranges

class _Sheet:
    __slots__ = ("name", "cells", "widths", "unsaid")

    def __init__(self, name):
        self.name = name
        self.cells = {}
        self.widths = {}  # column -> characters
        self.unsaid = {}  # (row, column) -> why what readcell gives for the cell there isn't known

    def used(self):
        """(first row, first column, last row, last column) of the cells with data, or None"""
        if not self.cells:
            return None
        rows = [r for r, c in self.cells]
        cols = [c for r, c in self.cells]
        return min(rows), min(cols), max(rows), max(cols)


def _column(letters):
    n = 0
    for ch in letters.upper():
        n = n * 26 + ord(ch) - 64
    return n - 1


def _letters(c):
    s = ""
    c += 1
    while c:
        c, r = divmod(c - 1, 26)
        s = chr(65 + r) + s
    return s


def _range(fname, v, numeric):
    """(row, column, last row, last column) of a Range, the last two None for a starting cell"""
    if numeric and not _istext(v) and _m._isnumlike(v) and _m._numel(v) in (2, 4):
        n = [_m._int_arg(float(x)) for x in _m._arr(v).reshape(-1).tolist()]
    else:
        m = _re.match(r"^([A-Za-z]{1,3})([0-9]+)(?::([A-Za-z]{1,3})([0-9]+))?$", _text(v)) if _one_line(v) else None
        if m is None:
            raise _no(fname, "a 'Range' other than a cell ('B2') or two corners ('B2:D9') is")
        n = [int(m.group(2)), _column(m.group(1)) + 1]
        if m.group(3):
            n += [int(m.group(4)), _column(m.group(3)) + 1]
    if min(n) < 1 or len(n) == 4 and (n[2] < n[0] or n[3] < n[1]):
        raise _err("%s: the 'Range' must go from its top left cell to its bottom right one." % fname)
    n = [x - 1 for x in n]
    return tuple(n) if len(n) == 4 else (n[0], n[1], None, None)


def _sheet_choice(fname, v):
    """a Sheet option: a name, or an index from 0"""
    if _one_line(v):
        return _text(v) or 0
    if _istext(v) or not _m._isnumlike(v):
        raise _err("%s: 'Sheet' must be a name or a positive integer." % fname)
    k = _m._int_arg(v)
    if k < 1:
        raise _err("%s: 'Sheet' must be a name or a positive integer." % fname)
    return k - 1


def _find_sheet(book, which):
    if type(which) is int:
        return which if which < len(book) else None
    # (Excel's names differ in more than case)
    return next((k for k, s in enumerate(book) if s.name.lower() == which.lower()), None)


def _new_name(book):
    k = len(book) + 1
    while _find_sheet(book, "Sheet%d" % k) is not None:
        k += 1
    return "Sheet%d" % k


def _write_sheet(name, ext, grid, nc, opts):
    import os
    mode = _choice("writecell", opts, "WriteMode", ("inplace", "overwritesheet", "append", "replacefile"), "inplace")
    if mode == "append" and "range" in opts:
        raise _err("writecell: 'WriteMode', 'append' doesn't go with a 'Range'.")
    which = _sheet_choice("writecell", opts["sheet"]) if "sheet" in opts else 0
    if type(which) is str and (len(which) > 31 or _re.search(r"[:\\/?*\[\]\x00-\x1f]", which) or which[0] == "'" or which[-1] == "'"):
        raise _err("writecell: '%s' can't be the name of a sheet." % which)
    r0, c0, r1, c1 = _range("writecell", opts["range"], False) if "range" in opts else (0, 0, None, None)
    if r1 is not None:
        grid = [row[:c1 - c0 + 1] for row in grid[:r1 - r0 + 1]]
        nc = min(nc, c1 - c0 + 1)
    fit = True
    if "autofitwidth" in opts:
        v = opts["autofitwidth"]
        if _istext(v) or not (_m.class_(v) == "logical" or _m._isnumlike(v)) or _m._numel(v) != 1 or float(_m._arr(v).reshape(-1)[0]) not in (0.0, 1.0):
            raise _err("writecell: 'AutoFitWidth' must be true or false.")
        fit = bool(_m._arr(v).reshape(-1)[0])
    book = []
    if os.path.exists(name) and mode != "replacefile":
        data = _load(name)
        book = _read_book("writecell", name, data)
        if not _same_book(ext, book, data):
            raise _err("writecell: '%s' has formats, formulas or other content that Sagebrush can't keep, so changing it is "
                       "not supported in Sagebrush; write another file, or replace it with 'WriteMode', 'replacefile'." % name)
    elif mode == "replacefile" and type(which) is int and which > 0:
        raise _no("writecell", "'WriteMode', 'replacefile' with a sheet's number above 1 is")
    if type(which) is str:
        if not book and mode != "replacefile" and which.lower() != "sheet1":
            raise _no("writecell", "a new spreadsheet with a named 'Sheet' (whether it has a first sheet too isn't documented), "
                      "but with 'WriteMode', 'replacefile', is")
        if _find_sheet(book, which) is None:
            book.append(_Sheet(which))
    else:
        if which > 0 and which >= len(book):
            _m.warning_("writecell added sheets to the file, up to sheet %d." % (which + 1), "Sagebrush:spreadsheet:sheet_added")
        while len(book) <= which:
            book.append(_Sheet(_new_name(book)))
    s = book[_find_sheet(book, which)]
    if mode == "overwritesheet":
        s.cells, s.widths = {}, {}
    if mode == "append" and s.cells:
        u = s.used()
        if u[1] != 0:
            raise _no("writecell", "'WriteMode', 'append' for a sheet whose first column is empty is")
        r0 = u[2] + 1
    top = (65536, 256) if ext == ".xls" else (1048576, 16384)
    if r0 + len(grid) > top[0] or c0 + nc > top[1]:
        raise _err("writecell: a sheet of a %s file has %d rows and %d columns." % (ext, top[0], top[1]))
    for i, row in enumerate(grid):
        for j, v in enumerate(row):
            if v is None:
                s.cells.pop((r0 + i, c0 + j), None)
            else:
                s.cells[r0 + i, c0 + j] = v
    if fit:
        wide = {}
        for (r, c), v in s.cells.items():
            if c0 <= c < c0 + nc:
                n = (max(len(l) for l in v.split("\n")) if type(v) is str else 5 if type(v) is bool else
                     (11 if v.ms % _DAY == 0 else 20) if type(v) is _Date else len("%.11g" % v))
                wide[c] = max(wide.get(c, 0), n)
        for c, n in wide.items():
            s.widths[c] = min(n + 2, 255)
    _store("writecell", name, _xls_bytes(book) if ext == ".xls" else _zip_bytes(_xlsx_parts(book)))


def _same_book(ext, book, data):
    """whether a file holds nothing but what Sagebrush writes for its Book"""
    if any(s.unsaid for s in book):
        return False
    if ext == ".xls":
        return _xls_bytes(book) == data
    return data[:2] == b"PK" and _unzip("writecell", data) == dict(_xlsx_parts(book))


_NO_VALUE = "a formula whose current value isn't in the file"
_NO_TEXT = "an empty text (whether it is read as missing isn't documented)"


def _read_book(fname, name, data):
    if data[:4] == b"PK\x03\x04":
        return _xlsx_book(fname, _unzip(fname, data))
    if data[:8] == _CFB_MARK:
        return _xls_book(fname, _cfb_stream(fname, data))
    raise _err("%s: '%s' isn't an .xlsx or .xls spreadsheet that Sagebrush can read." % (fname, name))


def _serial(ms):
    return ms / _DAY + _EPOCH


def _from_serial(fname, x, base1904):
    x += 1462 if base1904 else 0
    if x < 61:
        raise _no(fname, "a spreadsheet's date before March 1, 1900 is")
    return _Date(float(round((x - _EPOCH) * _DAY)))


def _format_kind(fname, code):
    """whether numbers with this number format are dates"""
    # (its first section, without quoted text, escaped characters, colors and conditions; [h] is a time)
    s = _re.sub(r'"[^"]*"|\\.|_.|\*.|\[(?!(?:h+|m+|s+)\])[^\]]*\]', "", code, flags=_re.I).split(";")[0].lower()
    if s.strip() in ("general", "@"):
        return "number"
    if _re.search(r"[yd]|mmm", s):
        return "date"
    return "time" if _re.search(r"[hs]", s) else "number"


# (the formats that have numbers and no text in a file; what 27-36 and 50-58 are depends on Excel's language)
_BUILTIN_KIND = {k: "date" for k in (14, 15, 16, 17, 22)}
_BUILTIN_KIND.update({k: "time" for k in (18, 19, 20, 21, 45, 46, 47)})
_BUILTIN_KIND.update({k: "local" for k in list(range(27, 37)) + list(range(50, 59))})


def _numeric_cell(fname, x, kind, base1904):
    if kind == "date":
        return _from_serial(fname, x, base1904)
    if kind == "local":
        raise _no(fname, "a spreadsheet's number format that depends on Excel's language is")
    if kind == "time":
        raise _no(fname, "a spreadsheet's cell with a time of day alone is")
    return x


# ------------------------------------------------------------------ zip archives

def _unzip(fname, data):
    """{name: bytes} of a zip archive, from its central directory"""
    import struct
    import zlib
    end = data.rfind(b"PK\x05\x06")
    try:
        if end < 0:
            raise ValueError
        count, size, at = struct.unpack("<HII", data[end + 10:end + 20])
        if at == 0xFFFFFFFF or count == 0xFFFF:
            raise _no(fname, "a Zip64 spreadsheet file is")
        out = {}
        for _ in range(count):
            if data[at:at + 4] != b"PK\x01\x02":
                raise ValueError
            flags, how = struct.unpack("<HH", data[at + 8:at + 12])
            crc, packed, full, n, extra, comment = struct.unpack("<IIIHHH", data[at + 16:at + 34])
            head = struct.unpack("<I", data[at + 42:at + 46])[0]
            name = data[at + 46:at + 46 + n].decode("utf-8", "replace")
            if flags & 1 or how not in (0, 8):
                raise _no(fname, "an encrypted spreadsheet file is")
            n2, extra2 = struct.unpack("<HH", data[head + 26:head + 30])
            start = head + 30 + n2 + extra2
            raw = data[start:start + packed]
            raw = zlib.decompress(raw, -15) if how == 8 else raw
            if len(raw) != full or zlib.crc32(raw) & 0xFFFFFFFF != crc:
                raise ValueError
            out[name] = raw
            at += 46 + n + extra + comment
        return out
    except (ValueError, struct.error, zlib.error):
        raise _err("%s: the spreadsheet file is damaged." % fname)


def _zip_bytes(parts):
    """a zip archive of (name, bytes) pairs, every date 1980-01-01"""
    import struct
    import zlib
    out, index, at = [], [], 0
    for name, raw in parts:
        z = zlib.compressobj(6, zlib.DEFLATED, -15)
        packed = z.compress(raw) + z.flush()
        name = name.encode("ascii")
        common = struct.pack("<HHHHHIIIHH", 20, 0, 8, 0, 33, zlib.crc32(raw) & 0xFFFFFFFF, len(packed), len(raw), len(name), 0)
        out += [b"PK\x03\x04" + common + name, packed]
        index.append(b"PK\x01\x02" + struct.pack("<H", 20) + common + struct.pack("<HHHII", 0, 0, 0, 0, at) + name)
        at += 30 + len(name) + len(packed)
    tail = b"".join(index)
    return b"".join(out) + tail + b"PK\x05\x06" + struct.pack("<HHHHIIH", 0, 0, len(parts), len(parts), len(tail), at, 0)


# ------------------------------------------------------------------ .xlsx

_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_PKG = "http://schemas.openxmlformats.org/package/2006/"
_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml."
_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
_DATE_FORMATS = ("dd\\-mmm\\-yyyy", "dd\\-mmm\\-yyyy\\ hh:mm:ss")


def _xml(s):
    # (_x0041_ is a character's code in a cell's text: an underscore that begins one is written as its own code)
    s = _re.sub(r"_(?=x[0-9A-Fa-f]{4}_)", "_x005F_", s).replace("\r", "_x000D_")
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def _number_text(x):
    return "%d" % x if x == int(x) and abs(x) < 1e15 and (x or str(x)[0] != "-") else repr(x)


def _xlsx_parts(book):
    """the (name, bytes) parts of a workbook; its styles are 0: general, 1: a date, 2: a date with its time"""
    n = len(book)
    sheets = "".join('<sheet name="%s" sheetId="%d" r:id="rId%d"/>' % (
        s.name.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;"), k + 1, k + 1)
        for k, s in enumerate(book))
    parts = [
        ("[Content_Types].xml", '<Types xmlns="%scontent-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
         '<Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="%ssheet.main+xml"/>' % (_PKG, _TYPE)
         + "".join('<Override PartName="/xl/worksheets/sheet%d.xml" ContentType="%sworksheet+xml"/>' % (k + 1, _TYPE) for k in range(n))
         + '<Override PartName="/xl/styles.xml" ContentType="%sstyles+xml"/></Types>' % _TYPE),
        ("_rels/.rels", '<Relationships xmlns="%srelationships"><Relationship Id="rId1" Type="%s/officeDocument" Target="xl/workbook.xml"/></Relationships>' % (_PKG, _REL)),
        ("xl/workbook.xml", '<workbook xmlns="%s" xmlns:r="%s"><sheets>%s</sheets></workbook>' % (_NS, _REL, sheets)),
        ("xl/_rels/workbook.xml.rels", '<Relationships xmlns="%srelationships">' % _PKG
         + "".join('<Relationship Id="rId%d" Type="%s/worksheet" Target="worksheets/sheet%d.xml"/>' % (k + 1, _REL, k + 1) for k in range(n))
         + '<Relationship Id="rId%d" Type="%s/styles" Target="styles.xml"/></Relationships>' % (n + 1, _REL)),
        ("xl/styles.xml", '<styleSheet xmlns="%s"><numFmts count="2"><numFmt numFmtId="164" formatCode="%s"/><numFmt numFmtId="165" formatCode="%s"/></numFmts>'
         '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>'
         '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
         '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
         '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
         '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
         '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
         '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>'
         '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' % ((_NS,) + _DATE_FORMATS)),
    ]
    for k, s in enumerate(book):
        out = ['<worksheet xmlns="%s">' % _NS]
        if s.widths:
            out.append("<cols>%s</cols>" % "".join('<col min="%d" max="%d" width="%d" customWidth="1"/>' % (c + 1, c + 1, w) for c, w in sorted(s.widths.items())))
        out.append("<sheetData>")
        row, names = -1, {}
        for (r, c), v in sorted(s.cells.items(), key=lambda e: e[0]):
            if r != row:
                out.append('%s<row r="%d">' % ("</row>" if row >= 0 else "", r + 1))
                row = r
            if c not in names:
                names[c] = _letters(c)
            at = '<c r="%s%d"' % (names[c], r + 1)
            if type(v) is bool:
                out.append('%s t="b"><v>%d</v></c>' % (at, v))
            elif type(v) is str:
                out.append('%s t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>' % (at, _xml(v)))
            elif type(v) is _Date:
                out.append('%s s="%d"><v>%s</v></c>' % (at, 1 if v.ms % _DAY == 0 else 2, _number_text(_serial(v.ms))))
            else:
                out.append("%s><v>%s</v></c>" % (at, _number_text(v)))
        out.append("%s</sheetData></worksheet>" % ("</row>" if row >= 0 else ""))
        parts.append(("xl/worksheets/sheet%d.xml" % (k + 1), "".join(out)))
    return [(name, (_XML + text).encode("utf-8")) for name, text in parts]


def _xlsx_book(fname, parts):
    import xml.etree.ElementTree as ET

    def tree(path):
        if path not in parts:
            raise _err("%s: the spreadsheet file has no part '%s'." % (fname, path))
        try:
            root = ET.fromstring(parts[path])
        except ET.ParseError:
            raise _err("%s: the spreadsheet file is damaged." % fname)
        for e in root.iter():
            # (the names without their namespace: the strict and the transitional form of the format differ there)
            if type(e.tag) is str and "}" in e.tag:
                e.tag = e.tag.split("}", 1)[1]
        return root

    def links(path):
        folder, _, last = path.rpartition("/")
        out = {}
        for e in tree("%s/_rels/%s.rels" % (folder, last) if folder else "_rels/%s.rels" % last):
            target = e.get("Target", "")
            if not target.startswith("/"):
                bits = folder.split("/") if folder else []
                for b in target.split("/"):
                    if b == "..":
                        bits = bits[:-1]
                    elif b != ".":
                        bits.append(b)
                target = "/".join(bits)
            out[e.get("Id")] = (e.get("Type", "").rpartition("/")[2], target.lstrip("/"))
        return out

    def content(e):
        """a string item's text: its own t or its runs', without the phonetic ones"""
        s = "".join(t.text or "" for x in e for t in ([x] if x.tag == "t" else x.findall("t") if x.tag == "r" else []))
        return _re.sub(r"_x([0-9A-Fa-f]{4})_", lambda m: chr(int(m.group(1), 16)), s)

    main = next((t for kind, t in links("").values() if kind == "officeDocument"), None)
    if main is None:
        raise _err("%s: the file isn't a spreadsheet." % fname)
    workbook, rel = tree(main), links(main)
    pr = workbook.find("calcPr")
    old = pr is not None and pr.get("fullCalcOnLoad") in ("1", "true")
    pr = workbook.find("workbookPr")
    base1904 = pr is not None and pr.get("date1904") in ("1", "true")
    strings, kinds = [], []
    for kind, path in rel.values():
        if kind == "sharedStrings":
            strings = [content(e) for e in tree(path) if e.tag == "si"]
        elif kind == "styles":
            styles = tree(path)
            codes = {e.get("numFmtId"): e.get("formatCode", "") for e in styles.findall("numFmts/numFmt")}
            for e in styles.findall("cellXfs/xf"):
                f = e.get("numFmtId", "0")
                kinds.append(_format_kind(fname, codes[f]) if f in codes else _BUILTIN_KIND.get(int(f), "number"))
    book = []
    for e in workbook.findall("sheets/sheet"):
        key = next((v for k, v in e.items() if k.endswith("}id")), None)
        kind, path = rel.get(key, ("", ""))
        s = _Sheet(e.get("name", ""))
        book.append(s)
        if kind != "worksheet":
            # (a sheet that is a chart has no cells)
            continue
        root = tree(path)
        for col in root.findall("cols/col"):
            if int(col.get("max")) - int(col.get("min")) < 16384 and col.get("width"):
                for c in range(int(col.get("min")) - 1, int(col.get("max"))):
                    s.widths[c] = int(float(col.get("width")))
        r = -1
        for row in root.findall("sheetData/row"):
            r = int(row.get("r")) - 1 if row.get("r") else r + 1
            c = -1
            for cell in row:
                if cell.tag != "c":
                    continue
                at = cell.get("r")
                c = _column(at.rstrip("0123456789")) if at else c + 1
                t = cell.get("t", "n")
                f = cell.find("f") is not None
                if f and old:
                    s.unsaid[r, c] = _NO_VALUE
                    continue
                if t == "inlineStr":
                    x = cell.find("is")
                    v = content(x) if x is not None else ""
                else:
                    x = cell.find("v")
                    if x is None or t != "str" and not (x.text or "").strip():
                        if f:
                            s.unsaid[r, c] = _NO_VALUE
                        continue
                    if t == "s":
                        v = strings[int(x.text)]
                    elif t == "str":
                        v = x.text or ""
                    elif t == "b":
                        v = x.text.strip() in ("1", "true")
                    elif t == "n":
                        k = int(cell.get("s", "0"))
                        try:
                            v = float(x.text)
                        except ValueError:
                            v = float("nan")
                        if v - v != 0:
                            raise _no(fname, "a spreadsheet's number that is none, or too large (at %s%d), is" % (_letters(c), r + 1))
                        v = _numeric_cell(fname, v, kinds[k] if k < len(kinds) else "number", base1904)
                    elif t == "e":
                        raise _no(fname, "a spreadsheet's cell with an error (%s, at %s%d) is" % (x.text, _letters(c), r + 1))
                    else:
                        raise _no(fname, "a spreadsheet's cell of type '%s' is" % t)
                if v != "":
                    s.cells[r, c] = v
                else:
                    s.unsaid[r, c] = _NO_TEXT
    return book


# ------------------------------------------------------------------ compound files ([MS-CFB])

_CFB_MARK = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
_FREE, _END, _FATSECT, _DIFSECT = 0xFFFFFFFF, 0xFFFFFFFE, 0xFFFFFFFD, 0xFFFFFFFC


def _cfb_stream(fname, data):
    """the bytes of the stream Workbook"""
    import struct
    bad = _err("%s: the spreadsheet file is damaged." % fname)
    try:
        shift, mini = struct.unpack("<HH", data[30:34])
        first_dir, _, cutoff, first_mini, _, difat, ndif = struct.unpack("<7I", data[48:76])
        size = 1 << shift
        n = size // 4
        sector = lambda k: data[(k + 1) * size:(k + 2) * size]
        where = list(struct.unpack("<109I", data[76:512]))
        for _ in range(ndif):
            t = struct.unpack("<%dI" % n, sector(difat))
            where += t[:-1]
            difat = t[-1]
        fat = []
        for k in where:
            if k < _DIFSECT:
                fat += struct.unpack("<%dI" % n, sector(k))

        def chain(k, table):
            out = []
            while k != _END:
                if k >= len(table) or len(out) > len(table):
                    raise bad
                out.append(k)
                k = table[k]
            return out

        folder = b"".join(sector(k) for k in chain(first_dir, fat))
        entries = []
        for at in range(0, len(folder) - 127, 128):
            e = folder[at:at + 128]
            length = struct.unpack("<H", e[64:66])[0]
            start, full = struct.unpack("<II", e[116:124])
            entries.append((e[:max(length - 2, 0)].decode("utf-16-le", "replace").lower(), e[66], start, full))
        found = next((e for e in entries if e[0] == "workbook" and e[1] == 2), None)
        if found is None:
            raise _no(fname, "a spreadsheet file older than Excel 97's, or another program's compound file, is")
        _, _, start, full = found
        if full >= cutoff:
            return b"".join(sector(k) for k in chain(start, fat))[:full]
        small = b"".join(sector(k) for k in chain(entries[0][2], fat))
        table = struct.unpack("<%dI" % (n * len(chain(first_mini, fat))), b"".join(sector(k) for k in chain(first_mini, fat)))
        unit = 1 << mini
        return b"".join(small[k * unit:(k + 1) * unit] for k in chain(start, table))[:full]
    except struct.error:
        raise bad


def _cfb_bytes(stream):
    """a compound file with the one stream Workbook, padded to the size below which a stream would be a mini stream"""
    import struct
    stream += b"\0" * max(4096 - len(stream), 0)
    stream += b"\0" * (-len(stream) % 512)
    ns = len(stream) // 512
    nf = nd = 0
    while True:
        # (the sectors of the allocation table hold themselves, those that list them, the stream and the directory)
        need = -(-(ns + 1 + nf + nd) // 128)
        dif = max(-(-(need - 109) // 127), 0)
        if (need, dif) == (nf, nd):
            break
        nf, nd = need, dif
    fat = list(range(1, ns)) + [_END, _END] + [_FATSECT] * nf + [_DIFSECT] * nd
    fat += [_FREE] * (nf * 128 - len(fat))
    first = ns + 1
    where = list(range(first, first + nf))
    lists = b""
    for k in range(nd):
        part = where[109 + 127 * k:109 + 127 * (k + 1)]
        lists += struct.pack("<128I", *(part + [_FREE] * (127 - len(part)) + [first + nf + k + 1 if k + 1 < nd else _END]))

    def entry(name, kind, child, start, size):
        raw = name.encode("utf-16-le")
        return (raw + b"\0" * (64 - len(raw)) + struct.pack("<HBB3I", len(raw) + 2, kind, 1, _FREE, _FREE, child)
                + b"\0" * 36 + struct.pack("<IQ", start, size))
    none = b"\0" * 68 + struct.pack("<3I", _FREE, _FREE, _FREE) + b"\0" * 48
    folder = entry("Root Entry", 5, 1, _END, 0) + entry("Workbook", 2, _FREE, 0, len(stream)) + none * 2
    head = (_CFB_MARK + b"\0" * 16 + struct.pack("<5H", 0x3E, 3, 0xFFFE, 9, 6) + b"\0" * 6
            + struct.pack("<9I", 0, nf, ns, 0, 4096, _END, 0, first + nf if nd else _END, nd)
            + struct.pack("<109I", *(where[:109] + [_FREE] * (109 - len(where)))))
    return head + stream + folder + struct.pack("<%dI" % len(fat), *fat) + lists


# ------------------------------------------------------------------ .xls: BIFF8 records ([MS-XLS])

def _uni(s):
    """a string's flags and characters: one byte for each where all are below U+0100, else UTF-16"""
    raw = s.encode("utf-16-le", "surrogatepass")
    if max(raw[1::2] or b"\0") == 0:
        return len(raw) // 2, 0, raw[::2]
    return len(raw) // 2, 1, raw


def _xls_bytes(book):
    import struct
    rec = lambda kind, body=b"": struct.pack("<HH", kind, len(body)) + body

    def short(s):
        n, flag, raw = _uni(s)
        return struct.pack("<BB", n, flag) + raw

    def long(s):
        n, flag, raw = _uni(s)
        return struct.pack("<HB", n, flag) + raw

    bof = lambda kind: rec(0x809, struct.pack("<HHHHII", 0x0600, kind, 0x0DBB, 0x07CC, 0x41, 6))
    font = rec(0x31, struct.pack("<5H4B", 200, 0, 0x7FFF, 400, 0, 0, 0, 0, 0) + short("Arial"))
    xf = lambda fmt, cell, used: rec(0xE0, struct.pack("<HHH4BIIH", 0, fmt, 1 if cell else 0xFFF5, 0x20, 0, 0, used, 0, 0, 0x20C0))
    head = (bof(5) + rec(0x42, struct.pack("<H", 1200)) + rec(0x3D, struct.pack("<9H", 0, 0, 16000, 9000, 0x38, 0, 0, 1, 600))
            + rec(0x22, struct.pack("<H", 0)) + font * 4
            + b"".join(rec(0x41E, struct.pack("<H", 164 + k) + long(f)) for k, f in enumerate(_DATE_FORMATS))
            # (15 formats of styles, then the cells': 15 general, 16 a date, 17 a date with its time)
            + xf(0, False, 0) + xf(0, False, 0xF4) * 14 + xf(0, True, 0) + xf(164, True, 4) + xf(165, True, 4)
            + rec(0x293, struct.pack("<HBB", 0x8000, 0, 0xFF)))
    index, total = {}, 0
    for s in book:
        for _, v in sorted(s.cells.items(), key=lambda e: e[0]):
            if type(v) is str:
                total += 1
                index.setdefault(v, len(index))
    # (the shared strings, a record of at most 8224 bytes and its continuations: a string's characters may be cut, and
    # their flags are then repeated; its count and flags are not cut)
    records, now = [], bytearray(struct.pack("<II", total, len(index)))
    for s in index:
        n, flag, raw = _uni(s)
        if len(now) + 3 > 8224:
            records.append(bytes(now))
            now = bytearray()
        now += struct.pack("<HB", n, flag)
        while True:
            room = (8224 - len(now)) // (flag + 1) * (flag + 1)
            now += raw[:room]
            raw = raw[room:]
            if not raw:
                break
            records.append(bytes(now))
            now = bytearray([flag])
    records.append(bytes(now))
    tail = b"".join(rec(0x3C if k else 0xFC, r) for k, r in enumerate(records)) + rec(0x0A)
    subs = []
    for k, s in enumerate(book):
        u = s.used()
        out = [bof(0x10) + rec(0x81, struct.pack("<H", 0x04C1))]
        out += [rec(0x7D, struct.pack("<6H", c, c, w * 256, 15, 2, 0)) for c, w in sorted(s.widths.items())]
        out.append(rec(0x200, struct.pack("<IIHHH", u[0], u[2] + 1, u[1], u[3] + 1, 0) if u else b"\0" * 14))
        for (r, c), v in sorted(s.cells.items(), key=lambda e: e[0]):
            if type(v) is str:
                out.append(struct.pack("<HHHHHI", 0xFD, 10, r, c, 15, index[v]))
            elif type(v) is bool:
                out.append(struct.pack("<HHHHHBB", 0x205, 8, r, c, 15, v, 0))
            elif type(v) is _Date:
                out.append(struct.pack("<HHHHHd", 0x203, 14, r, c, 16 if v.ms % _DAY == 0 else 17, _serial(v.ms)))
            else:
                out.append(struct.pack("<HHHHHd", 0x203, 14, r, c, 15, v))
        out.append(rec(0x23E, struct.pack("<HHHIHHI", 0xB6 if k else 0x6B6, 0, 0, 0x40, 0, 0, 0)) + rec(0x0A))
        subs.append(b"".join(out))
    names = [short(s.name) for s in book]
    at = len(head) + sum(10 + len(b) for b in names) + len(tail)
    sheets = b""
    for b, sub in zip(names, subs):
        sheets += rec(0x85, struct.pack("<IBB", at, 0, 0) + b)
        at += len(sub)
    return _cfb_bytes(head + sheets + tail + b"".join(subs))


def _rk(x):
    """an RK number: 30 bits of an integer or of a double's top, and whether it is divided by 100"""
    import struct
    v = float((x - (1 << 32) if x & 0x80000000 else x) >> 2) if x & 2 else struct.unpack("<d", struct.pack("<II", 0, x & 0xFFFFFFFC))[0]
    return v / 100 if x & 1 else v


def _shared(chunks):
    """the strings of the shared string table's record and its continuations"""
    import struct
    k, at, out = 0, 8, []

    def take(n):
        nonlocal k, at
        got = b""
        while n:
            if at >= len(chunks[k]):
                k, at = k + 1, 0
            part = chunks[k][at:at + n]
            got, at, n = got + part, at + len(part), n - len(part)
        return got
    for _ in range(struct.unpack("<I", chunks[0][4:8])[0]):
        n, flag = struct.unpack("<HB", take(3))
        runs = struct.unpack("<H", take(2))[0] if flag & 8 else 0
        extra = struct.unpack("<I", take(4))[0] if flag & 4 else 0
        wide, text = flag & 1, []
        while n:
            if at >= len(chunks[k]):
                wide, k, at = chunks[k + 1][0] & 1, k + 1, 1
            m = min(n, (len(chunks[k]) - at) // (wide + 1))
            raw = chunks[k][at:at + m * (wide + 1)]
            text.append(raw if wide else raw.decode("latin-1").encode("utf-16-le"))
            at, n = at + len(raw), n - m
            if n and m == 0 and at < len(chunks[k]):
                raise IndexError
        out.append(b"".join(text).decode("utf-16-le", "replace"))
        take(4 * runs + extra)
    return out


def _xls_book(fname, data):
    import struct

    def records(at):
        """the records of the part that begins there, without those of the charts in it"""
        depth = 0
        while True:
            kind, n = struct.unpack("<HH", data[at:at + 4])
            body = data[at + 4:at + 4 + n]
            depth += (kind == 0x809) - (kind == 0x0A)
            if depth <= 0:
                return
            if depth == 1:
                yield kind, body
            at += 4 + n

    def text(b, n):
        """the n characters of a string, after its count"""
        return b[1:1 + 2 * n].decode("utf-16-le", "replace") if b[0] & 1 else b[1:1 + n].decode("latin-1")

    try:
        book, starts, chunks, codes, formats, base1904, last = [], [], [], {}, [], False, None
        for kind, b in records(0):
            if kind == 0x809 and struct.unpack("<H", b[:2])[0] != 0x0600:
                raise _no(fname, "a spreadsheet file older than Excel 97's is")
            if kind == 0x2F:
                raise _no(fname, "an encrypted spreadsheet file is")
            if kind == 0x22:
                base1904 = b[0] == 1
            elif kind == 0x85:
                book.append(_Sheet(text(b[7:], b[6])))
                starts.append(struct.unpack("<I", b[:4])[0] if b[5] == 0 else None)
            elif kind == 0xFC or kind == 0x3C and last == 0xFC:
                chunks.append(b)
                kind = 0xFC
            elif kind == 0x41E:
                f, n = struct.unpack("<HH", b[:4])
                codes[f] = text(b[4:], n)
            elif kind == 0xE0:
                formats.append(struct.unpack("<H", b[2:4])[0])
            last = kind
        strings = _shared(chunks) if chunks else []
        kinds = [_format_kind(fname, codes[f]) if f in codes else _BUILTIN_KIND.get(f, "number") for f in formats]
        for s, start in zip(book, starts):
            if start is None:
                continue
            cells = s.cells

            def number(r, c, f, x):
                cells[r, c] = _numeric_cell(fname, x, kinds[f] if f < len(kinds) else "number", base1904)

            def fault(r, c):
                return _no(fname, "a spreadsheet's cell with an error (at %s%d) is" % (_letters(c), r + 1))
            waits, old = None, False
            for kind, b in records(start):
                if kind == 0x5E:
                    # (Uncalced: the formulas' values are out of date)
                    old = True
                if kind == 0x7D:
                    a, z, w = struct.unpack("<3H", b[:6])
                    for c in range(a, min(z, 255) + 1):
                        s.widths[c] = w // 256
                elif kind == 0x207:
                    if waits is not None:
                        v = text(b[2:], struct.unpack("<H", b[:2])[0])
                        if v:
                            cells[waits] = v
                            del s.unsaid[waits]
                        else:
                            s.unsaid[waits] = _NO_TEXT
                        waits = None
                elif kind in (0x203, 0x27E, 0xFD, 0x204, 0x205, 0x06, 0xBD, 0xD6):
                    r, c, f = struct.unpack("<3H", b[:6])
                    if kind == 0x203:
                        number(r, c, f, struct.unpack("<d", b[6:14])[0])
                    elif kind == 0x27E:
                        number(r, c, f, _rk(struct.unpack("<I", b[6:10])[0]))
                    elif kind == 0xBD:
                        for k in range((len(b) - 6) // 6):
                            f, x = struct.unpack("<HI", b[4 + 6 * k:10 + 6 * k])
                            number(r, c + k, f, _rk(x))
                    elif kind in (0xFD, 0x204, 0xD6):
                        v = strings[struct.unpack("<I", b[6:10])[0]] if kind == 0xFD else text(b[8:], struct.unpack("<H", b[6:8])[0])
                        if v:
                            cells[r, c] = v
                        else:
                            s.unsaid[r, c] = _NO_TEXT
                    elif kind == 0x205:
                        if b[7]:
                            raise fault(r, c)
                        cells[r, c] = bool(b[6])
                    elif old:
                        s.unsaid[r, c] = _NO_VALUE
                    elif b[12:14] != b"\xff\xff":
                        # (a formula's last value)
                        number(r, c, f, struct.unpack("<d", b[6:14])[0])
                    elif b[6] == 0:
                        waits = (r, c)
                        s.unsaid[waits] = _NO_VALUE
                    elif b[6] == 1:
                        cells[r, c] = bool(b[8])
                    elif b[6] == 2:
                        raise fault(r, c)
                    else:
                        s.unsaid[r, c] = _NO_TEXT
        return book
    except (struct.error, IndexError):
        raise _err("%s: the spreadsheet file is damaged." % fname)


# ------------------------------------------------------------------ readcell

_NUMBER = _re.compile(r"[+-]?(\d+\.?\d*|\.\d+)([eEdD][+-]?\d+)?$", _re.A)
_WORDS = {"nan": float("nan"), "inf": float("inf"), "+inf": float("inf"), "-inf": float("-inf")}
_MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
_DATE = _re.compile(r"(\d\d)-([A-Za-z]{3})-(\d{4})(?: (\d\d):(\d\d):(\d\d))?$", _re.A)
_CLOCK = _re.compile(r"[+-]?\d+(:\d+){1,3}(\.\d+)?$", _re.A)
# (what MATLAB may read as a date in a form that isn't documented, or as a number: hexadecimal, binary, complex, with
# thousands separators)
_MONTH = (r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|"
          r"nov(?:ember)?|dec(?:ember)?)")
_MAYBE_DATE = _re.compile(
    r"(?:(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*[, ]+)?(?:\d{1,4}-\d{1,2}-\d{1,4}|\d{1,4}/\d{1,2}/\d{1,4}|\d{1,2}\.\d{1,2}\.\d{4}|"
    r"\d{1,4}[ ./-]*" + _MONTH + r"[ ,./-]+\d{1,4}|" + _MONTH + r"[ ,./-]+\d{1,4}(?:[ ,]+\d{4})?)(?:[ T]+\d.*)?$", _re.I | _re.A)
_MAYBE_NUMBER = _re.compile(r"0[xb][0-9a-f]+[su]?\d*$|[+-]?\d{1,3}(,\d{3})+(\.\d*)?$|(?:[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)?[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[ij]$", _re.I | _re.A)


class _Reader:
    """how readcell's options read a field"""

    def __init__(self, opts):
        self.string = _choice("readcell", opts, "TextType", ("char", "string"), "char") == "string"
        self.dates = _choice("readcell", opts, "DatetimeType", ("datetime", "text"), "datetime") == "datetime"
        self.clocks = _choice("readcell", opts, "DurationType", ("duration", "text"), "duration") == "duration"

    def text(self, s):
        return Str(s) if self.string else Char(s)

    def date(self, ms, dateonly):
        from _matlab_datetime import Datetime
        return Datetime(np.array([ms]), (1, 1), None, dateonly)

    def plain(self, s):
        """text that is no number, refused where MATLAB might read a date or a time"""
        if self.dates and _MAYBE_DATE.match(s):
            raise _err("readcell: whether MATLAB reads '%s' as a date isn't documented, so it is not supported in Sagebrush; "
                       "with 'DatetimeType', 'text' it is text." % s)
        if self.clocks and _CLOCK.match(s):
            raise _err("readcell: reading '%s' as a duration is not supported in Sagebrush; with 'DurationType', 'text' it "
                       "is text." % s)
        return self.text(s)

    def field(self, s, quoted):
        """a text file's field"""
        if not s:
            return _m.Missing((1, 1))
        if s[0] in "+-.0123456789nNiI":
            v = float(s.replace("d", "e").replace("D", "e")) if _NUMBER.match(s) else _WORDS.get(s.lower())
            if v is None and _MAYBE_NUMBER.match(s):
                raise _no("readcell", "the field '%s', perhaps a number of another form," % s + " is")
            if v is not None:
                if quoted:
                    raise _no("readcell", "a number in quotes (%s) is" % s)
                return v
        m = _DATE.match(s) if self.dates else None
        if m and m.group(2).lower() in _MONTHS and not quoted:
            from _matlab_datetime import _fields, _ms_of
            y, mo, d = int(m.group(3)), _MONTHS.index(m.group(2).lower()) + 1, int(m.group(1))
            h, mi, sec = [int(x or 0) for x in m.groups()[3:]]
            ms = float(_ms_of([y], [mo], [d], [h], [mi], [sec])[0])
            f = _fields(np.array([ms]))
            if d and h < 24 and mi < 60 and sec < 60 and int(f[2][0]) == d:
                return self.date(ms, m.group(4) is None)
        return self.plain(s)

    def cell(self, v):
        """a sheet's value"""
        if type(v) is str:
            return self.plain(v)
        if type(v) is _Date:
            if not self.dates:
                raise _no("readcell", "'DatetimeType', 'text' for a spreadsheet's dates is")
            return self.date(v.ms, v.ms % _DAY == 0)
        return v


def _split_fields(text, delim):
    """the rows of a delimited text: lists of (field, whether it was in quotes), blank lines skipped"""
    if "\r" in text and '"' not in text:
        text = text.replace("\r\n", "\n").replace("\r", "\n")
    trim = " \b\t".replace(delim, "")
    if '"' not in text:
        # (a line of delimiters is a row of empty fields)
        blank = trim if delim == "\t" else " \b\t"
        return [[(f.strip(trim), False) for f in l.split(delim)] for l in text.split("\n") if l.strip(blank)]
    rows, row, at, n = [], [], 0, len(text)
    stop = _re.compile("[%s\r\n]" % _re.escape(delim))
    while at <= n:
        while at < n and text[at] in trim:
            at += 1
        if at < n and text[at] == '"':
            parts = []
            at += 1
            while True:
                k = text.find('"', at)
                if k < 0:
                    raise _err("readcell: a field's closing double quote is missing.")
                parts.append(text[at:k])
                at = k + 1
                if text[at:at + 1] != '"':
                    break
                parts.append('"')
                at += 1
            m = stop.search(text, at)
            end = m.start() if m else n
            if text[at:end].strip(trim):
                raise _no("readcell", "a field with text after its closing double quote is")
            row.append(("".join(parts), True))
        else:
            m = stop.search(text, at)
            end = m.start() if m else n
            row.append((text[at:end].strip(trim), False))
        if end < n and text[end] == delim:
            at = end + 1
            continue
        if len(row) > 1 or row[0] != ("", False):
            rows.append(row)
        row = []
        at = end + (2 if text[end:end + 2] == "\r\n" else 1)
    return rows


def _find_delimiter(text):
    """(delimiter, rows): the one of , tab ; | that every line has as often"""
    found, some = [], False
    for d in ",\t;|":
        if d in text:
            rows = _split_fields(text, d)
            widths = set(len(r) for r in rows)
            some = some or widths != {1}
            if len(widths) == 1 and widths != {1}:
                found.append(rows)
    if len(found) == 1:
        return found[0]
    if found or some:
        raise _err("readcell: the delimiter isn't clear from the file (%s); name it with 'Delimiter', or skip the "
                   "lines above the data with 'NumHeaderLines'. Guessing one is not supported in Sagebrush." % ("more than one fits" if found else "the lines have different numbers of fields"))
    rows = _split_fields(text, ",")
    if any(" " in r[0][0] and not r[0][1] for r in rows):
        raise _err("readcell: whether the spaces in the file are delimiters isn't clear; name the 'Delimiter' ('space', or "
                   "'comma' for one column). Guessing it is not supported in Sagebrush.")
    return rows


@bi("readcell")
def readcell_(nargout, filename, *args):
    """readcell(filename, Name, Value): a delimited text file (.txt, .dat, .csv) or a spreadsheet (.xls, .xlsx) as a cell
    array: numbers, text, datetimes, and missing for an empty field"""
    name = _filename("readcell", filename, True)
    if args and not _istext(args[0]) and len(args) % 2:
        # (readcell(filename, opts): import options are readtable's)
        from _matlab_fn import files_readtable
        return files_readtable.readcell_(filename, *args)
    opts = _options("readcell", args,
                    ("filetype", "delimiter", "numheaderlines", "encoding", "texttype", "datetimetype", "durationtype", "sheet", "range"),
                    ("datarange", "mergedcellcolumnrule", "mergedcellrowrule", "expectednumvariables", "datelocale", "exponentcharacter",
                     "useexcel", "weboptions", "lineending", "whitespace", "commentstyle", "leadingdelimitersrule",
                     "trailingdelimitersrule", "consecutivedelimitersrule", "variablewidths"))
    ftype = _choice("readcell", opts, "FileType", ("text", "spreadsheet"), None)
    ext = _ext(name)
    if ftype is None:
        if ext not in _SHEETS + (".txt", ".dat", ".csv"):
            raise _err("readcell: the file extension '%s' needs a 'FileType', 'text' or 'spreadsheet'." % ext)
        ftype = "spreadsheet" if ext in _SHEETS else "text"
    how = _Reader(opts)
    data = _load(name)
    if ftype == "spreadsheet":
        if ext in (".xlsb", ".ods"):
            raise _no("readcell", "a %s file is" % ext)
        for o in ("delimiter", "encoding"):
            if o in opts:
                raise _err("readcell: the option '%s' is for text files only." % o)
        if "numheaderlines" in opts:
            raise _no("readcell", "'NumHeaderLines' for a spreadsheet is")
        return _read_sheet(name, data, opts, how)
    if "sheet" in opts:
        raise _err("readcell: the option 'Sheet' is for spreadsheet files only.")
    if "range" in opts:
        raise _no("readcell", "'Range' for a text file is")
    text = _decode("readcell", data, _encoding("readcell", opts, None))
    if "numheaderlines" in opts:
        k = _m._int_arg(opts["numheaderlines"])
        if k < 0:
            raise _err("readcell: 'NumHeaderLines' must be a positive integer.")
        if k:
            parts = _re.split("\r\n|\r|\n", text, maxsplit=k)
            text = parts[k] if len(parts) > k else ""
    if "delimiter" in opts:
        v = opts["delimiter"]
        d = _DELIMS.get(_text(v).lower(), _m._escapes(_text(v))) if _one_line(v) else ""
        if len(d) != 1 or d in '"\r\n':
            raise _no("readcell", "a 'Delimiter' that isn't one character is")
        rows = _split_fields(text, d)
    else:
        rows = _find_delimiter(text)
    if not rows:
        return Cell([], (0, 0))
    nr, nc = len(rows), len(rows[0])
    for r in rows:
        if len(r) != nc:
            raise _err("readcell: the lines must have the same number of delimiters (one has %d, another %d); a file with "
                       "title lines needs 'NumHeaderLines'. Other files are not supported in Sagebrush." % (nc - 1, len(r) - 1))
    return Cell([how.field(*rows[i][j]) for j in range(nc) for i in range(nr)], (nr, nc))


def _read_sheet(name, data, opts, how):
    book = _read_book("readcell", name, data)
    which = _sheet_choice("readcell", opts["sheet"]) if "sheet" in opts else 0
    k = _find_sheet(book, which)
    if k is None:
        raise _err("readcell: '%s' has no sheet %s." % (name, which + 1 if type(which) is int else "'%s'" % which))
    s = book[k]
    u = s.used()
    r0, c0, r1, c1 = u or (0, 0, -1, -1)
    a, b, r2, c2 = 0, 0, None, None
    ranged = "range" in opts and not (_one_line(opts["range"]) and not _text(opts["range"]))
    if ranged:
        a, b, r2, c2 = _range("readcell", opts["range"], True)
    for (r, c), why in sorted(s.unsaid.items(), key=lambda e: e[0]):
        if r >= a and c >= b and (r2 is None or r <= r2 and c <= c2):
            raise _no("readcell", "%s, at %s%d, is" % (why, _letters(c), r + 1))
    if ranged:
        inside = [e for e in s.cells if e[0] >= a and e[1] >= b and (r2 is None or e[0] <= r2 and e[1] <= c2)]
        if not inside:
            raise _no("readcell", "a 'Range' without data is")
        r1, c1 = max(e[0] for e in inside), max(e[1] for e in inside)
        # (the published example's range has an empty last row, which isn't in the result; nothing shows the other sides)
        if min(e[0] for e in inside) > a or min(e[1] for e in inside) > b or c2 is not None and c1 < c2:
            raise _no("readcell", "a 'Range' whose first row or a side column is empty is")
        if r2 is None and len(set(e[0] for e in inside)) < r1 - a + 1:
            raise _no("readcell", "a starting cell as the 'Range' of data with an empty row in it is")
        r0, c0 = a, b
    get = s.cells.get
    out = []
    for c in range(c0, c1 + 1):
        for r in range(r0, r1 + 1):
            v = get((r, c))
            out.append(_m.Missing((1, 1)) if v is None else how.cell(v))
    return Cell(out, (r1 - r0 + 1, c1 - c0 + 1))
