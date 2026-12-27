"""Spreadsheet files: sheetnames, xlsfinfo, xlsread, xlswrite, and what readmatrix (lib/_matlab_extra.py) and
writematrix (lib/_matlab_data.py) do with a spreadsheet file.

The rules are those of the functions' MathWorks pages (R2026b).  Where a page leaves open what a sheet's contents give,
the functions here refuse: the messages say what to write instead.  The files themselves: _spreadsheet.py.
"""

import math
import os
import re

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Struct, _err, _istext, _text
from _matlab_data import _md, _out
from _matlab_fn import bi, bs
from _matlab_fn import _spreadsheet as _s

_WRITES = (".xls", ".xlsx", ".xlsm")
_NUMERIC = ("double", "single", "int8", "uint8", "int16", "uint16", "int32", "uint32", "int64", "uint64")
_NUMBER_TEXT = re.compile(r"\s*[+-]?((\d[\d,]*\.?\d*|\.\d+)([eEdD][+-]?\d+)?|inf(inity)?)\s*", re.I)


# ------------------------------------------------------------------ shared

def _outputs(out, nargout):
    return out[:nargout] if nargout > 1 else out[0]


def _flag(v):
    """an option that is true or false, None for anything else"""
    if _istext(v) or not _m._isnumlike(v) or _m._numel(v) != 1:
        return None
    x = _md(v).reshape(-1)[0]
    return bool(x) if x in (0, 1) else None


def _load(name):
    """the workbook in a file, None where it is none"""
    try:
        with open(name, "rb") as fh:
            b = fh.read()
    except OSError:
        raise _err("Unable to find or open '%s'. Check the path and filename or file permissions." % name,
                   "MATLAB:textio:textio:FileNotFound")
    return _s.open_book(b)


def _open(name, fn):
    ext = os.path.splitext(name)[1].lower()
    if ext in (".xlsb", ".ods"):
        raise _err("%s: %s files are not supported in Sagebrush; save the file as .xlsx." % (fn, ext))
    book = _load(name)
    if book is None:
        raise _err("%s: '%s' is not an Excel workbook (.xlsx, .xlsm or .xls)." % (fn, name))
    return book


def _only_worksheets(book, fn):
    if any(k != "worksheet" for k in book.kinds):
        raise _err("%s: the file has a sheet that is no worksheet (a chart, for example): use a worksheet's name." % fn)


def _sheet_index(v, fn):
    """a sheet's number, from 1"""
    if not _m._isnumlike(v) or _m.class_(v) in ("char", "logical"):
        raise _err("%s: a sheet is given by its name or its number." % fn)
    n = _m._int_arg(v, "sheet number")
    if n < 1:
        raise _err("%s: a sheet's number is a positive integer." % fn)
    return n


def _find_sheet(book, v, fn, any_case=False):
    """the position of the sheet to read; v: None, a name or a number"""
    if v is None:
        _only_worksheets(book, fn)
        return 0
    if _istext(v):
        name = _text(v)
        k = book.find(name)
        if k is None:
            near = [j for j, n in enumerate(book.names) if n.lower() == name.lower()]
            if near and any_case:
                return near[0]
            raise _err("%s: the file has no worksheet '%s'%s." % (fn, name, "; there is '%s'" % book.names[near[0]] if near else ""))
        return k
    n = _sheet_index(v, fn)
    _only_worksheets(book, fn)
    if n > len(book.names):
        raise _err("%s: there is no worksheet %d: the file has %d." % (fn, n, len(book.names)))
    return n - 1


def _blank(v):
    """an option left empty: '', "" or []"""
    return _istext(v) and _text(v) == "" or not _istext(v) and _m._isnumlike(v) and _m._numel(v) == 0


def _box(keys):
    """(first row, first column, last row, last column) of cells"""
    rs = [r for r, _ in keys]
    if not rs:
        return None
    cs = [c for _, c in keys]
    return min(rs), min(cs), max(rs), max(cs)


def _no_blank_edge(cells, blank, fn, what):
    """refuses where it matters whether a cell with an empty text belongs to the data: the pages don't say"""
    if _box(cells) != _box({**cells, **blank}):
        r, c = max(p for p in blank if _box(cells) != _box([*cells, p]))
        raise _err("%s: the cell %s%d, at the edge of the data, has an empty text%s, and the documentation doesn't say whether it is "
                   "part of them: %s." % (fn, _s.col_name(c), r + 1, " as its formula's result" if blank[r, c] else "", what))


def _within(cells, r1, c1, r2, c2):
    return {(r, c): v for (r, c), v in cells.items() if r1 <= r <= r2 and c1 <= c <= c2}


def _parse_range(s, fn):
    """('cell', r, c), ('box', r1, c1, r2, c2), ('rows', r1, r2) or ('columns', c1, c2), from 0"""
    s = s.strip()
    a, colon, b = s.partition(":")
    p = _s.cell_index(a)
    if not colon and p:
        return ("cell",) + p
    q = _s.cell_index(b)
    if p and q:
        return "box", min(p[0], q[0]), min(p[1], q[1]), max(p[0], q[0]), max(p[1], q[1])
    if re.fullmatch(r"\$?[1-9]\d*:\$?[1-9]\d*", s):
        x, y = sorted((int(a.strip("$")) - 1, int(b.strip("$")) - 1))
        return "rows", x, y
    if re.fullmatch(r"\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}", s):
        x, y = sorted((_s.col_index(a.strip("$")), _s.col_index(b.strip("$"))))
        return "columns", x, y
    raise _err("%s: the range '%s' is not supported in Sagebrush: write it as 'B2:D9' (named ranges are not read)." % (fn, s))


def _need_calculated(cells, fn):
    if any(v is _s.NOT_CALCULATED for v in cells.values()):
        raise _err("%s: there are formulas whose current values are not in the file: open it in a spreadsheet program and "
                   "save it there." % fn)


# ------------------------------------------------------------------ readmatrix

def _to_matrix(cells, r1, c1, r2, c2):
    """the numbers of a range; everything else is NaN"""
    M = np.full((max(r2 - r1 + 1, 0), max(c2 - c1 + 1, 0)), np.nan)
    for (r, c), v in cells.items():
        t = type(v)
        if t is bool:
            raise _err("readmatrix: logical values (TRUE, FALSE) in a spreadsheet are not supported in Sagebrush.")
        if t is _s.DateValue:
            raise _err("readmatrix: dates in a spreadsheet are not supported in Sagebrush; xlsread gives Excel's serial date numbers.")
        if t is str and _NUMBER_TEXT.fullmatch(v):
            raise _err("readmatrix: the cell %s%d has the number '%s' stored as text, which is not supported in Sagebrush."
                       % (_s.col_name(c), r + 1, v))
        if t is float:
            M[r - r1, c - c1] = v
    return M


def _is_header(cells, row):
    """a row with text and without a number"""
    vs = [v for (r, _), v in cells.items() if r == row]
    return any(type(v) is str for v in vs) and not any(type(v) in (float, _s.DateValue, bool) for v in vs)


def _data_start(cells, first, numbers):
    """the first row of the data: the rows above the first number are header lines"""
    if not numbers:
        raise _err("readmatrix: there are no numbers in this part of the spreadsheet; what it gives then is not supported in Sagebrush.")
    top = min(r for r, _ in numbers)
    if top == first:
        # (a text above a column's numbers: a name of the column, or an entry that isn't a number?)
        below = {c for r, c in numbers if r > top}
        if any(type(v) is str and r == top and c in below for (r, c), v in cells.items()):
            raise _err("readmatrix: the first row with a number also has text above other numbers: say with 'NumHeaderLines' or "
                       "'Range' where the data begin.")
    for (r, c), v in sorted(((p, v) for p, v in cells.items() if p[0] < top and type(v) is str), key=lambda e: e[0]):
        # (a header, or data?)
        if _NUMBER_TEXT.fullmatch(v) or v.strip().lower() == "nan":
            raise _err("readmatrix: the cell %s%d, above the first number, has the number '%s' stored as text: say with "
                       "'NumHeaderLines' or 'Range' where the data begin." % (_s.col_name(c), r + 1, v))
    return top


def _of_type(name, v, fn):
    """refuses a FileType that is unknown, or another than the name's: the pages don't say which of the two counts then"""
    t = _text(v).lower() if _istext(v) else ""
    if t not in ("spreadsheet", "text", "delimitedtext"):
        raise _err("%s: 'FileType' is 'spreadsheet' or 'text'." % fn)
    if t != "spreadsheet":
        raise _err("%s: 'FileType', '%s' for a file named '%s' is not supported in Sagebrush: a text file's name ends in .txt, .dat or "
                   ".csv." % (fn, t, name))


def readmatrix(name, args):
    """readmatrix of a spreadsheet file: Sheet, Range, NumHeaderLines, OutputType (numeric classes)"""
    fn = "readmatrix"
    sheet = rng = header = None
    otype = "double"
    for k in range(0, len(args), 2):
        opt = _text(args[k]).lower() if _istext(args[k]) else ""
        v = args[k + 1]
        if opt == "sheet":
            sheet = None if _blank(v) else v
        elif opt == "range":
            rng = None if _blank(v) else v
        elif opt == "numheaderlines":
            header = _m._int_arg(v)
            if header < 0:
                raise _err("readmatrix: 'NumHeaderLines' is not negative.")
        elif opt == "outputtype":
            otype = _text(v).lower()
            if otype not in _NUMERIC:
                raise _err("readmatrix: the output type '%s' is not supported in Sagebrush." % _text(v))
        elif opt == "filetype":
            _of_type(name, v, fn)
        elif opt == "useexcel" and _flag(v) is False:
            pass
        else:
            raise _err("readmatrix: the option '%s' is not supported for spreadsheet files in Sagebrush."
                       % (_text(args[k]) if _istext(args[k]) else "?"))
    if rng is not None and header is not None:
        raise _err("readmatrix: 'Range' together with 'NumHeaderLines' is not supported in Sagebrush: begin the range at the data.")
    book = _open(name, fn)
    blank = {}
    cells = book.cells(_find_sheet(book, sheet, fn), blank)
    M = _read_part(cells, blank, rng, header)
    # (an integer type has no NaN: those cells are 0, as converting NaN to an integer gives)
    return _out(M if otype in ("double", "single") else np.where(np.isnan(M), 0, M), otype)


def _read_part(cells, blank, rng, header):
    fn = "readmatrix"
    used = _box(cells)
    if rng is None:
        _no_blank_edge(cells, blank, fn, "give the data's range with its corners, as 'B2:D9'")
        if used is None:
            return np.zeros((0, 0))
        r1, c1, r2, c2 = used
        if header is None:
            _need_calculated(cells, fn)
            r1 = _data_start(cells, r1, [p for p, v in cells.items() if type(v) in (float, _s.DateValue, bool)])
        else:
            r1 = header
            if header < used[0] and header or r1 > r2 or not any(r == r1 for r, _ in cells) and header:
                raise _err("readmatrix: 'NumHeaderLines' %d ends at an empty row, or beyond the data: say where the data begin with "
                           "'Range'." % header)
            r1 = max(r1, used[0])
        part = _within(cells, r1, c1, r2, c2)
        _need_calculated(part, fn)
        return _to_matrix(part, r1, c1, r2, c2)
    if _istext(rng):
        spec = _parse_range(_text(rng), fn)
    else:
        v = [int(x) - 1 if math.isfinite(x) and x == math.floor(x) and x >= 1 else None for x in _md(rng).reshape(-1).tolist()] \
            if _m._isnumlike(rng) and not np.iscomplexobj(_md(rng)) else [None]
        if None in v or len(v) not in (1, 2, 4) or len(v) == 4 and (v[2] < v[0] or v[3] < v[1]):
            raise _err("readmatrix: a numeric 'Range' is a row, [row col] or [r1 c1 r2 c2], positive integers.")
        spec = {1: ("row",), 2: ("cell",), 4: ("box",)}[len(v)] + tuple(v)
    kind, at = spec[0], spec[1:]
    if kind != "box":
        _no_blank_edge(cells, blank, fn, "give the range with its corners, as 'B2:D9'")
    if kind != "box" and used is None:
        raise _err("readmatrix: the worksheet is empty: its data have no range.")
    if kind == "box":
        r1, c1, r2, c2 = at
    elif kind == "cell":
        r1, c1, r2, c2 = at + used[2:]
    elif kind == "row":
        r1, c1, r2, c2 = (at[0], used[1]) + used[2:]
    elif kind == "rows":
        r1, r2 = at
        b = _box(_within(cells, r1, 0, r2, used[3]))
        if b is None or b[1] != used[1] or b[3] != used[3] or r2 > used[2]:
            raise _err("readmatrix: these rows don't have the same columns as the whole data, or end below them: give the range "
                       "with its corners, as 'B2:D9'.")
        c1, c2 = b[1], b[3]
    else:
        c1, c2 = at
        b = _box(_within(cells, 0, c1, used[2], c2))
        if b is None or b[0] != used[0] or b[2] != used[2]:
            raise _err("readmatrix: these columns don't have the same rows as the whole data: give the range with its corners, as "
                       "'B2:D9'.")
        r1, r2 = b[0], b[2]
    if r1 > r2 or c1 > c2:
        raise _err("readmatrix: the range begins beyond the data.")
    part = _within(cells, r1, c1, r2, c2)
    _need_calculated(part, fn)
    if kind == "columns":
        r1 = _data_start(part, r1, [p for p, v in part.items() if type(v) in (float, _s.DateValue, bool)])
        part = _within(part, r1, c1, r2, c2)
    elif _is_header(part, r1):
        raise _err("readmatrix: the first row of the range has text and no number: begin the range at the data.")
    if kind in ("cell", "row") and len({r for r, _ in part}) < r2 - r1 + 1:
        # (the page: up to "the last empty row or footer range")
        raise _err("readmatrix: there is an empty row among the data: give the range with its corners, as 'B2:D9'.")
    return _to_matrix(part, r1, c1, r2, c2)


# ------------------------------------------------------------------ writing

def _file_value(x, fn):
    """a number as it is written: NaN is an empty cell and Inf is 65535, by xlswrite's and writematrix's pages"""
    if x != x:
        return None
    if x == math.inf:
        return 65535.0
    if x == -math.inf:
        raise _err("%s: -Inf can't be written to a spreadsheet file." % fn)
    _s.check_number(x, fn)
    return x


def _rounded(x, digits, fn):
    """a number to the digits that writematrix writes; one that is finite stays so"""
    y = float(digits % x) if digits else float(x)
    if math.isinf(y) and not math.isinf(x):
        raise _err("%s: %.17g can't be written: with the %s significant digits of a spreadsheet's numbers it is beyond the largest "
                   "number a cell holds; xlswrite writes all digits." % (fn, x, digits[2:-1]))
    return y


# (the pages say that a missing sheet is added with a warning, not its words or identifier: these are Sagebrush's own)
_ADDED, _ADDED_ID = "The file had no such worksheet: it was added.", "Sagebrush:spreadsheet:sheet_added"


def _write_sheet(book, v, fn, new_file=False):
    """the position of the sheet to write to, which is added when it isn't there: (position, a warning or None)"""
    if v is None:
        if not book.names:
            book.add("Sheet1")
        return 0, None
    if _istext(v):
        name = _text(v)
        k = book.find(name)
        if k is not None:
            return k, None
        _s.check_sheet_name(name)
        if any(n.lower() == name.lower() for n in book.names):
            raise _err("%s: the file has a worksheet whose name differs from '%s' only in upper and lower case." % (fn, name))
        book.add(name)
        return len(book.names) - 1, _ADDED
    n = _sheet_index(v, fn)
    added = n > len(book.names)
    k = 1
    while len(book.names) < n:
        while any(x.lower() == "sheet%d" % k for x in book.names):
            k += 1
        book.add("Sheet%d" % k)
    return n - 1, _ADDED if added else None


def _save(book, name, fn):
    data = book.save()
    try:
        with open(name, "wb") as fh:
            fh.write(data)
    except OSError as e:
        raise _err("%s: cannot write the file '%s' (%s)." % (fn, name, e.strerror or e))


def writematrix(A, name, args):
    """writematrix to a spreadsheet file: Sheet, Range, WriteMode"""
    fn = "writematrix"
    sheet = rng = None
    mode = "inplace"
    for k in range(0, len(args), 2):
        opt = _text(args[k]).lower() if _istext(args[k]) else ""
        v = args[k + 1]
        flag = _flag(v)
        if opt == "sheet":
            sheet = v
        elif opt == "range" and _istext(v):
            rng = _parse_range(_text(v), fn)
            if rng[0] not in ("cell", "box"):
                raise _err("writematrix: 'Range' is the first cell ('B2') or two corners ('B2:D9').")
        elif opt == "writemode" and _istext(v) and _text(v).lower() in ("inplace", "overwritesheet", "append", "replacefile"):
            mode = _text(v).lower()
        elif opt == "filetype":
            _of_type(name, v, fn)
        elif opt == "useexcel" and flag is False or opt == "autofitwidth" and flag is False \
                or opt == "preserveformat" and flag is True:
            pass
        else:
            raise _err("writematrix: the option '%s', or its value, is not supported for spreadsheet files in Sagebrush."
                       % (_text(args[k]) if _istext(args[k]) else "?"))
    ext = os.path.splitext(name)[1].lower()
    if ext not in _WRITES:
        raise _err("writematrix: a spreadsheet file is written as .xlsx, .xlsm or .xls in Sagebrush, not '%s'." % ext)
    if mode == "append" and rng is not None:
        raise _err("writematrix: 'Range' can't be used with the write mode 'append'.")
    cls = _m.class_(A)
    if type(A) is _m.Sparse:
        raise _err("writematrix does not support sparse matrices.")
    if cls not in _NUMERIC:
        raise _err("writematrix: only numeric arrays can be written to a spreadsheet in Sagebrush, not %s." % cls)
    M = _md(A)
    if np.iscomplexobj(M):
        raise _err("writematrix: complex values are not supported in Sagebrush.")
    if M.ndim > 2:
        # (column-major: A(:, :, 1)'s columns, then A(:, :, 2)'s, ...)
        M = np.transpose(M, [0] + list(range(M.ndim - 1, 0, -1))).reshape((M.shape[0], _m._prod(M.shape[1:])))
    # (the page: numbers are written in long g format, which has 15 significant digits, of a single 7)
    digits = "%.7g" if cls == "single" else "%.15g" if cls == "double" else None
    rows = [[_file_value(_rounded(x, digits, fn), fn) for x in row] for row in M.tolist()]
    old = _open(name, fn) if os.path.exists(name) else None
    if old is None or mode == "replacefile":
        book = _s.new_book(ext, [])
        if old is not None:
            if sheet is not None and not _istext(sheet) and _sheet_index(sheet, fn) > len(old.names):
                raise _err("writematrix: there is no worksheet %d to keep: the file has %d." % (_sheet_index(sheet, fn), len(old.names)))
            if sheet is None or not _istext(sheet):
                sheet = Char(old.names[_find_sheet(old, sheet, fn)])
    else:
        book = old
        _same_format(book, ext, fn)
        if sheet is None or not _istext(sheet):
            _only_worksheets(book, fn)
    i, note = _write_sheet(book, sheet, fn)
    r, c = 0, 0
    if rng is not None:
        r, c = rng[1:3]
        if rng[0] == "box":
            rows = [row[:rng[4] - c + 1] for row in rows[:rng[3] - r + 1]]
    elif mode == "append" and old is not None:
        # (a formula is there whatever its result is, an empty text too)
        blank = {}
        cells = book.cells(i, blank)
        there = [*cells, *(p for p, formula in blank.items() if formula)]
        used = _box(there)
        if blank and _box([*there, *blank]) != used:
            _no_blank_edge({p: None for p in there}, blank, fn, "give the first cell of the new rows as the 'Range'")
        if used is not None:
            if used[1] != 0:
                raise _err("writematrix: the worksheet's data don't begin in column A: appending to them is not supported in Sagebrush.")
            r = used[2] + 1
    cells = {(r + j, c + k): v for j, row in enumerate(rows) for k, v in enumerate(row)}
    if cells:
        book.check(r + len(rows) - 1, c + len(rows[0]) - 1)
    if cells or mode == "overwritesheet":
        book.put(i, cells, mode == "overwritesheet")
    _save(book, name, fn)
    # (the page has the warning for a sheet given by its number)
    if note and not _istext(sheet):
        _m.warning_(note, _ADDED_ID)
    return _m.NOVAL


def _same_format(book, ext, fn):
    if (ext == ".xls") != isinstance(book, _s.Xls):
        raise _err("%s: the file has another format than its extension %s says: writing to it is not supported in Sagebrush." % (fn, ext))


@bi("xlswrite")
def xlswrite_(nargout, filename, A, *args):
    """[status, message] = xlswrite(filename, A, sheet, xlRange): writes a matrix, a string array or a cell array of numbers
    and texts to a worksheet of a new or an existing .xls, .xlsx or .xlsm file"""
    fn = "xlswrite"
    if len(args) > 2:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if nargout > 2:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    if not _istext(filename) or not _text(filename):
        raise _err("xlswrite: the first argument is the name of the file.")
    name = _text(filename)
    ext = os.path.splitext(name)[1].lower()
    if not ext:
        ext, name = ".xls", name + ".xls"
    if ext not in _WRITES:
        raise _err("xlswrite: '%s' files are not supported in Sagebrush: use .xlsx, .xlsm or .xls%s."
                   % (ext, "; writematrix writes .csv files" if ext == ".csv" else ""))
    sheet = rng = None
    if len(args) == 2:
        sheet, rng = args
    elif len(args) == 1:
        # (one text is a range if it has a colon, which no worksheet's name has)
        if _istext(args[0]) and ":" in _text(args[0]):
            rng = args[0]
        else:
            sheet = args[0]
    if sheet is not None and _blank(sheet) or rng is not None and (not _istext(rng) or _blank(rng)):
        raise _err("xlswrite: the sheet is a name or a number, and the range a text such as 'B2:D9'.")
    if rng is not None:
        rng = _parse_range(_text(rng), fn)
        if rng[0] not in ("cell", "box"):
            raise _err("xlswrite: the range is the first cell ('B2') or two corners ('B2:D9').")
    rows = _xlswrite_rows(A)
    r, c = rng[1:3] if rng else (0, 0)
    if rng and rng[0] == "box":
        m, n = rng[3] - r + 1, rng[4] - c + 1
        have = (len(rows), len(rows[0]) if rows else 0)
        rows = [row[:n] for row in rows[:m]]
        if (m > have[0] or n > have[1]) and rows:
            if 1 in have:
                raise _err("xlswrite: a range larger than a scalar or a vector is not supported in Sagebrush: give its first cell.")
            rows = [row + [_s.NA] * (n - len(row)) for row in rows] + [[_s.NA] * n for _ in range(m - len(rows))]
    if not rows or not rows[0]:
        raise _err("xlswrite: there is nothing to write: the array is empty.")
    # (a new file: MathWorks' xlsfinfo page shows Sheet1, Sheet2 and Sheet3 in one that xlswrite made; the number is a
    # setting of Excel's, 1 in recent versions)
    if os.path.exists(name):
        book = _open(name, fn)
        _same_format(book, ext, fn)
    else:
        book = _s.new_book(ext, ["Sheet1", "Sheet2", "Sheet3"])
    if sheet is None or not _istext(sheet):
        _only_worksheets(book, fn)
    i, note = _write_sheet(book, sheet, fn)
    book.check(r + len(rows) - 1, c + len(rows[0]) - 1)
    book.put(i, {(r + j, c + k): v for j, row in enumerate(rows) for k, v in enumerate(row)})
    try:
        _save(book, name, fn)
    except _m.MatlabError as e:
        if nargout == 0:
            raise
        return _outputs([False, _message(str(e), "")], nargout)
    if note:
        _m.warning_(note, _ADDED_ID)
    if nargout == 0:
        return _m.NOVAL
    return _outputs([True, _message(note or "", _ADDED_ID if note else "")], nargout)


def _message(text, ident):
    return Struct([{"message": Char(text), "identifier": Char(ident)}], (1, 1), ["message", "identifier"])


def _xlswrite_rows(A):
    cls = _m.class_(A)
    if type(A) is _m.Sparse:
        A = _m._B["full"].call(1, [A])
    if len(_m._dims(A)) > 2:
        raise _err("xlswrite: the array has two dimensions at most.")
    m, n = _m._dims(A)
    if cls == "cell":
        a = [_xlswrite_cell(v) for v in A.a]
    elif cls == "string":
        a = [s if s else None for s in ([A.s] if type(A) is _m.Str else A.a)]
    elif cls in _NUMERIC:
        M = _md(A)
        if np.iscomplexobj(M):
            raise _err("xlswrite: complex values are not supported in Sagebrush.")
        return [[_file_value(float(x), "xlswrite") for x in row] for row in M.tolist()]
    elif cls == "char":
        raise _err("xlswrite: a char array is not supported in Sagebrush: write {'text'} to put a text into one cell.")
    else:
        raise _err("xlswrite: %s arrays are not supported in Sagebrush%s."
                   % (cls, ": write double(A) for zeros and ones" if cls == "logical" else ""))
    return [[a[i + j * m] for j in range(n)] for i in range(m)]


def _xlswrite_cell(v):
    """what a cell array's element writes; one that is no scalar number and no text leaves its cell empty, by the page"""
    cls = _m.class_(v)
    if _istext(v):
        if type(v) is _m.Char and _m._dims(v)[0] > 1:
            raise _err("xlswrite: a char matrix in a cell array is not supported in Sagebrush.")
        return (v.s if type(v) is _m.Str else _text(v)) or None
    if cls == "logical":
        raise _err("xlswrite: logical values in a cell array are not supported in Sagebrush: write double(x) for 0 or 1.")
    if cls in _NUMERIC and type(v) is not _m.Sparse and _m._numel(v) == 1:
        x = _md(v).reshape(-1)[0]
        if np.iscomplexobj(_md(v)):
            raise _err("xlswrite: complex values are not supported in Sagebrush.")
        return _file_value(float(x), "xlswrite")
    return None


# ------------------------------------------------------------------ xlsread

def _xls_value(v):
    if type(v) is _s.DateValue:
        # (basic mode: dates are Excel's serial date numbers)
        return v.x
    return v


@bi("xlsread")
def xlsread_(nargout, filename, *args):
    """[num, txt, raw] = xlsread(filename, sheet, xlRange, 'basic'): a worksheet's numbers as a matrix, its texts and all of it
    as cell arrays, as the function reads on a computer without Excel (dates are Excel's serial date numbers)"""
    fn = "xlsread"
    if len(args) > 4:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if nargout > 4:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    if len(args) == 4 or nargout == 4:
        raise _err("xlsread: a function that processes the data needs Excel for Windows: it is not supported in Sagebrush.")
    if len(args) == 3 and not (_istext(args[2]) and _text(args[2]).lower() in ("", "basic")):
        raise _err("xlsread: the fourth argument is 'basic'.")
    if not _istext(filename) or not _text(filename):
        raise _err("xlsread: the first argument is the name of the file.")
    name = _text(filename)
    if not os.path.splitext(name)[1]:
        found = [name + x for x in (".xls", ".xlsx", ".xlsm", ".xltx", ".xltm") if os.path.exists(name + x)]
        if len(found) > 1:
            raise _err("xlsread: there are several files '%s': give the name with its extension." % "', '".join(found))
        name = (found or [name])[0]
    sheet = rng = None
    if len(args) == 1 and _istext(args[0]) and ":" in _text(args[0]):
        rng = args[0]
    elif args:
        sheet = None if _blank(args[0]) else args[0]
        rng = args[1] if len(args) > 1 and not _blank(args[1]) else None
    if sheet is not None and not _istext(sheet) and _m._isnumlike(sheet) and _m._numel(sheet) == 1 and _md(sheet).reshape(-1)[0] == -1:
        raise _err("xlsread: choosing the data in an Excel window needs Excel for Windows: it is not supported in Sagebrush.")
    if rng is not None and not _istext(rng):
        raise _err("xlsread: the range is a text such as 'B2:D9'.")
    book = _open(name, fn)
    xls = isinstance(book, _s.Xls)
    blank = {}
    cells = book.cells(_find_sheet(book, sheet, fn, not xls), blank)
    used = _box(cells)
    if rng is not None:
        spec = _parse_range(_text(rng), fn)
        whole = used or (0, 0, 0, 0)
        if spec[0] == "cell":
            area = spec[1:] + spec[1:]
        elif spec[0] == "box":
            area = spec[1:]
        elif spec[0] == "rows":
            area = (max(spec[1], whole[0]), whole[1], min(spec[2], whole[2]), whole[3])
        else:
            area = (whole[0], max(spec[1], whole[1]), whole[2], min(spec[2], whole[3]))
        cells, blank = _within(cells, *area), _within(blank, *area)
    else:
        area = used
    if nargout > 2 and blank:
        r, c = min(blank)
        raise _err("xlsread: what raw has for a cell with an empty text (%s%d) is not documented: ask for num and txt only."
                   % (_s.col_name(c), r + 1))
    _need_calculated(cells, fn)
    if any(type(v) is bool for v in cells.values()):
        raise _err("xlsread: logical values (TRUE, FALSE) in a spreadsheet are not supported in Sagebrush.")
    cells = {p: _xls_value(v) for p, v in cells.items()}
    nums = {p: v for p, v in cells.items() if type(v) is float}
    box = _box(nums)
    if box:
        M = np.full((box[2] - box[0] + 1, box[3] - box[1] + 1), np.nan)
        for (r, c), v in nums.items():
            M[r - box[0], c - box[1]] = v
    else:
        M = np.zeros((0, 0))
    out = [_out(M)]
    if nargout > 1:
        texts = {p: v.text if type(v) is _s.ErrorValue else v for p, v in cells.items() if type(v) is not float}
        _no_blank_edge(texts, blank, fn, "give the texts' range, or ask for num only")
        box = _box(texts)
        if xls and box and (any(type(v) is _s.ErrorValue for v in cells.values()) or any(c < box[1] for _, c in nums)):
            raise _err("xlsread: the text output of an .xls file with error values, or with columns of numbers before its texts, is "
                       "not supported in Sagebrush: save the file as .xlsx.")
        out.append(_cells_out(texts, box, lambda: Char("")))
    if nargout > 2:
        raw = {p: v.text if type(v) is _s.ErrorValue else v for p, v in cells.items()}
        # (an empty cell is NaN: not confirmed by the page, which says so only of merged cells, "empty or NaN")
        out.append(_cells_out(raw, area if area and area[0] <= area[2] and area[1] <= area[3] else None, lambda: math.nan))
    return _outputs(out, nargout)


def _cells_out(cells, box, empty):
    if box is None:
        return Cell([], (0, 0))
    r1, c1, r2, c2 = box
    a = []
    for c in range(c1, c2 + 1):
        for r in range(r1, r2 + 1):
            v = cells.get((r, c))
            a.append(empty() if v is None else Char(v) if type(v) is str else v)
    return Cell(a, (r2 - r1 + 1, c2 - c1 + 1))


# ------------------------------------------------------------------ the sheets' names

@bs("sheetnames")
def sheetnames_(filename):
    """the names of a spreadsheet file's worksheets, a string array with one row for each"""
    if not _istext(filename) or not _text(filename):
        raise _err("sheetnames: the argument is the name of the file.")
    book = _open(_text(filename), "sheetnames")
    _only_worksheets(book, "sheetnames")
    return _m._strarr(list(book.names), (len(book.names), 1))


@bi("xlsfinfo")
def xlsfinfo_(nargout, filename):
    """[status, sheets, xlFormat] = xlsfinfo(filename): whether xlsread can read the file, its worksheets' names, and the name
    Excel has for its format"""
    if nargout > 3:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    if not _istext(filename) or not _text(filename):
        raise _err("xlsfinfo: the argument is the name of the file.")
    name = _text(filename)
    book = _load(name)
    if book is None:
        return _outputs([Char(""), Char("The file is not an Excel workbook that can be read."), Char("")], nargout)
    if nargout > 1:
        _only_worksheets(book, "xlsfinfo")
    out = [Char("Microsoft Excel Spreadsheet"), Cell([Char(n) for n in book.names], (1, len(book.names)))]
    if nargout > 2:
        ext = os.path.splitext(name)[1].lower()
        fmt = "xlExcel8" if isinstance(book, _s.Xls) else "xlOpenXMLWorkbook" if ext == ".xlsx" else None
        if fmt is None:
            raise _err("xlsfinfo: the format's name of %s files is not supported in Sagebrush." % ext)
        out.append(Char(fmt))
    return _outputs(out, nargout)
