"""write.table(), write.csv() and write.csv2(), as R 4.5.3 gives them (rill-tests/writetab/, R as a black box; the manual's
page write.table).  Loaded at the first call of one.

- A data frame, a matrix, a vector, a factor, a Date, a table or a list of columns is written a row a line: strings in
  quotes (quote = TRUE, or the numbers of the columns to quote), a quote inside them as \\" or, with qmethod = "double", "";
  NA and NaN as na; a number at up to 15 significant digits, each by itself, whatever options(digits =) is, and at the
  session's scipen; dec for its decimal point.
- The header is the columns' names (col.names = TRUE), those given, or with col.names = NA an empty one first, for the row
  names.  write.csv() has that when it writes row names, with sep = "," (";" and dec = "," for write.csv2()) and doubled
  quotes, and ignores its own of these arguments when they are given by their full names, with a warning.
- A number, a logical or an integer value with the class AsIs, noquote or difftime is written as text: dec leaves it alone,
  and it is in quotes only where quote names its column by number (a Date too).
- Each argument is evaluated where R's body first reads it, and the destination is opened there too: qmethod, quote, x,
  row.names and col.names are read and looked at while the file is as it was; then file, fileEncoding and append; then the
  file is opened (and emptied); then sep, eol and the header; then na, dec and the rows.  What only the header or only the
  rows need isn't read without them.  write.csv() reads a row.names written in its own call twice.
- A connection that wasn't open is opened for the call and gone after it, also after an error; so is one open for reading.
Refused: complex numbers, classes other than those above, columns that are lists, matrices or data frames, arrays of three
dimensions, lists of columns without names, write modes conns.py refuses, and fileEncoding for a file.

Memory (design section 8.5): the whole text's most characters are counted from the values, and the strings, the lines and
the text reserved, before the first is built.  Where the arguments still unread are known without running anything, that
is before the file is opened, so that a refusal leaves it alone.
"""

from . import fmt, mem
from .args import DOTS, Closure, match
from .eval import EMPTY_DOT, NotSupported, RError, _condition, _Promise
from .frames import data_frame, is_df, make_df, make_name, make_unique
from .onneed import needed, on_need, value
from .strings import _as_chars
from .values import MISSING, NULL, Lang, RList, RVector, Sym, sym, user_marked

# (the manual's "up to 15 significant digits")
DIGITS = 15
QMETHODS = ("escape", "double")
# what write.csv() and write.csv2() set themselves, in the order R warns about them
FIXED = ("append", "col.names", "sep", "dec", "qmethod")
PLAIN_TYPES = ("logical", "integer", "double", "character")
# the classes whose numbers are written as text (R 4.5.3: write.csv2(I(1.5)) has 1.5, write.csv2(1.5) has 1,5)
AS_TEXT = (["AsIs"], ["noquote"], ["difftime"])
# the bytes a column holds beside its cells: the vector, its name, its number among the quoted ones, its heading (measured
# with tracemalloc on a matrix of no rows: 311)
COLUMN_BYTES = 400


# ---------------------------------------------------------------- the arguments

def _classes(v):
    return list(v.attrs["class"].data) if getattr(v, "attrs", None) and "class" in v.attrs else []


def _string(v, formal, name, wrong=None):
    """The first element of an argument as the text R writes for it (a missing string is NA), or R's error."""
    if not isinstance(v, RVector) or v.type != "character":
        raise RError("invalid '%s' argument" % (wrong or formal))
    if not v.data:
        # (R 4.5.3 stops with an internal message)
        raise NotSupported("%s(%s = character(0))" % (name, formal))
    return "NA" if v.data[0] is None else v.data[0]


def _qmethod(v):
    if v is NULL:
        return "escape"
    if not isinstance(v, RVector) or v.type != "character":
        raise RError("'arg' must be NULL or a character vector")
    if tuple(v.data) == QMETHODS:
        return "escape"
    if len(v.data) != 1:
        raise RError("'arg' must be of length 1")
    if v.data[0]:
        for m in QMETHODS:
            if m.startswith(v.data[0]):
                return m
    raise RError("'arg' should be one of \u201cescape\u201d, \u201cdouble\u201d")


def _quote(v, count):
    """(whether the names are quoted, the 0-based numbers of the columns quoted, whether those were given by number: a Date
    is quoted then only) for quote = v and count columns."""
    if isinstance(v, RVector) and v.type in ("integer", "double") and not _classes(v):
        # (compared first, then cut to whole numbers: with two columns 1.5 is the first and 2.9 an error, R 4.5.3; a
        # number out of range counts before a missing one)
        if any(q is not None and q == q and not 1 <= q <= count for q in v.data):
            raise RError("invalid numbers in 'quote'")
        if any(q is None or q != q for q in v.data):
            raise RError("missing value where TRUE/FALSE needed")
        return True, {int(q) - 1 for q in v.data}, True
    if isinstance(v, RVector) and v.type == "logical":
        return v.data[0], set(range(count)) if v.data[0] else set(), False
    raise RError("invalid 'quote' specification")


def _names_given(v, count, formal):
    """row.names or col.names = v as strings, where it isn't a logical value."""
    if v is not NULL and (not isinstance(v, RVector) or v.type not in PLAIN_TYPES):
        raise NotSupported("write.table(%s =) of this kind" % formal)
    if v is NULL and not count:
        return []
    if v is NULL or len(v.data) != count:
        raise RError("invalid '%s' specification" % formal)
    return ["NA" if s is None else s for s in _as_chars(v, "write.table(%s =)" % formal)]


# ---------------------------------------------------------------- the columns

class _Columns:
    """What is written: the columns, their names (None: a matrix of no columns has none) and the row names."""
    __slots__ = ("cols", "names", "rows", "count", "matrix")

    def __init__(self, cols, names, rows, count, matrix=False):
        self.cols = cols
        self.names = names
        self.rows = rows        # strings, or None for 1, 2, ...
        self.count = count
        self.matrix = matrix


def _dims(v):
    return v.attrs["dim"].data if v.attrs and "dim" in v.attrs else None


def _writable(v):
    """A column's (or a vector's) type and class are ones written here."""
    if not isinstance(v, RVector) or v.type not in PLAIN_TYPES:
        return False
    cl = _classes(v)
    return cl in ([], ["Date"], ["AsIs"], ["noquote"], ["difftime"], ["factor"], ["ordered", "factor"])


def _dimnames(v, k):
    dn = v.attrs.get("dimnames")
    return dn.data[k] if dn is not None and dn is not NULL and dn.data[k] is not NULL else None


def _strings(v):
    return ["NA" if s is None else s for s in v.data]


def _matrix(x):
    n, m = x.attrs["dim"].data
    if x.type not in PLAIN_TYPES or _classes(x) not in ([], ["table"]):
        raise NotSupported("write.table() of this kind of matrix")
    rows, cols = _dimnames(x, 0), _dimnames(x, 1)
    names = _strings(cols) if cols is not None else ["V%d" % (j + 1) for j in range(m)] if m else None
    return _Columns([RVector(x.type, x.data[j * n:(j + 1) * n]) for j in range(m)], names,
                    None if rows is None else _strings(rows), n, True)


def _vector(x):
    """A vector as the one column x, its names the row names when they are all different."""
    cl, dim = _classes(x), _dims(x)
    if dim is not None:
        own = _dimnames(x, 0)
        if cl == ["table"]:
            if not x.data:
                # (R 4.5.3: a table of nothing has the one column Freq)
                return _Columns([RVector(x.type, [])], ["Freq"], None, 0)
            if own is None:
                raise NotSupported("write.table() of a table without names")
            heads = x.attrs["dimnames"].attrs
            head = heads["names"].data[0] if heads and "names" in heads else ""
            if head == "stringsAsFactors":
                raise RError('formal argument "stringsAsFactors" matched by multiple actual arguments')
            # (its names are a data frame's: syntactic and different, table(Freq = "a") has Freq and Freq.1)
            return _Columns([RVector("character", own.data), RVector(x.type, x.data)],
                            make_unique([make_name("NA." if head is None else head or "Var1", True), "Freq"]), None, len(x.data))
    else:
        own = x.attrs.get("names") if x.attrs else None
    if not _writable(x):
        raise NotSupported("write.table() of this kind of value")
    rows = None
    if own is not None and own is not NULL:
        # (names that aren't all different are left out, two missing ones too: R 4.5.3)
        if len(set(own.data)) == len(own.data):
            if None in own.data:
                raise RError("row names contain missing values")
            rows = list(own.data)
    return _Columns([x], ["x"], rows, len(x.data))


def _columns(sess, call, x):
    if x is NULL:
        return _Columns([], [], None, 0)
    if isinstance(x, RVector):
        dim = _dims(x)
        if dim is not None and len(dim) > 2:
            raise NotSupported("write.table() of an array of %d dimensions" % len(dim))
        # (the columns are copies)
        with mem.reserve(len(x.data), x.type if x.type in mem.ELEMENT_BYTES else "character", (len(x.data), "character")):
            return _matrix(x) if dim is not None and len(dim) == 2 else _vector(x)
    if not isinstance(x, RList):
        raise NotSupported("write.table() of this kind of value")
    if not is_df(x):
        names = x.attrs.get("names") if x.attrs else None
        if x.data and names is None or _classes(x) or _dims(x) is not None or \
                names is not None and any(not s or s in ("row.names", "check.names", "stringsAsFactors", "check.rows",
                                                         "fix.empty.names") for s in names.data):
            raise NotSupported("write.table() of a list other than one of columns, each with a name")
        if x.data:
            items = list(zip(names.data, x.data))
            x = data_frame(sess, Lang(sym("data.frame"), items), items)
        else:
            x = make_df([], [], RVector("integer", []))
    for v in x.data:
        dim = _dims(v) if isinstance(v, RVector) else None
        if not _writable(v) or dim is not None and len(dim) > 1:
            raise NotSupported("write.table() of a column of this kind")
    rn = x.attrs["row.names"]
    count = len(rn.data)
    if any(len(v.data) != count for v in x.data):
        raise NotSupported("write.table() of a data frame with columns of different lengths")
    return _Columns(x.data, _strings(x.attrs["names"]), None if rn.type != "character" and rn.data == list(range(1, count + 1))
                    else _as_chars(rn, "write.table()"), count)


# ---------------------------------------------------------------- the text

def _escaped(s, double):
    return '"%s"' % (s.replace('"', '""' if double else '\\"') if '"' in s else s)


def _as_text(v):
    """v's numbers are written as text: without dec, in quotes only where its column is given by number."""
    return v.type != "character" and _classes(v) in AS_TEXT


def _is_factor(v):
    return "factor" in _classes(v)


def _levels(v):
    return v.attrs["levels"].data


def _measure(strings):
    """(the most characters of strings in quotes, the widest character's bytes)."""
    size, wide = 0, 1
    for s in strings:
        if s is not None:
            size += len(s) + 2 + s.count('"')
            if wide < 4 and not s.isascii():
                wide = 4
    return size, wide


def _bounds(cols, scipen):
    """(the most characters of the columns' cells, na not counted, the widest character's bytes)."""
    size, wide = 0, 1
    for v in cols:
        n = len(v.data)
        if _as_text(v):
            size += 2 * n
        if _is_factor(v):
            most = 0
            for s in _levels(v):
                k, w = _measure((s,))
                most, wide = max(most, k), max(wide, w)
            size += n * most
        elif v.type == "character":
            k, w = _measure(v.data)
            size, wide = size + k, max(wide, w)
        elif v.type == "double":
            # (a sign, 15 digits, a point and an exponent, and with scipen as many places more; a double has at most
            # 309 digits before its point and 324 + 15 after it)
            size += n * min(24 + max(0, scipen), 24 + 309 + 339)
        else:
            size += n * 11
    return size, wide


def _cells(v, quoted, na, dec, double, scipen):
    """A column's cells as they are written."""
    classes = _classes(v)
    if _as_text(v):
        texts = _cells(RVector(v.type, v.data), False, None, ".", double, scipen)
        return [na if s is None else '"%s"' % s if quoted else s for s in texts]
    if _is_factor(v):
        texts = [_escaped(s, double) if quoted else s for s in ["NA" if s is None else s for s in _levels(v)]]
        if any(c is not None and not 1 <= c <= len(texts) for c in v.data):
            raise RError("malformed factor")
        return [na if c is None else texts[c - 1] for c in v.data]
    if v.type == "character":
        return [na if s is None else _escaped(s, double) if quoted else s for s in v.data]
    if classes == ["Date"]:
        texts = _as_chars(v, "write.table()")
        return [na if d is None or d != d or s is None else _escaped(s, double) if quoted else s for d, s in zip(v.data, texts)]
    if v.type == "logical":
        return [na if b is None else "TRUE" if b else "FALSE" for b in v.data]
    if v.type == "integer":
        return [na if i is None else str(i) for i in v.data]
    out = []
    for x in v.data:
        if x is None or x != x:
            out.append(na)
            continue
        s = fmt.format_real1(x, fmt.real_layout([x], DIGITS, scipen))
        out.append(s if dec == "." else s.replace(".", dec))
    return out


# ---------------------------------------------------------------- the destination

class _Output:
    """The destination, opened: put() writes to it in turns, close() leaves it as R's on.exit does."""
    __slots__ = ("sess", "call", "target", "stream", "number", "shut")

    def __init__(self, sess, call, target=None, stream=None, number=None):
        self.sess = sess
        self.call = call
        self.target = target    # what conns.output() writes to
        self.stream = stream or sess.write_out
        self.number = number    # the connection closed at the end
        self.shut = isinstance(target, RVector)     # (a connection open for reading: put() is R's error)

    def put(self, text):
        """(The caller holds the room for the text's encoding too, reserved before the file was opened.)"""
        if self.target is None:
            self.stream(text)
        else:
            from . import conns
            conns.output(self.sess, self.call, self.target, text, room=False)

    def close(self):
        if self.number is not None:
            from . import conns
            conns.forget(self.sess, self.number)


def _file(sess, call, given, name):
    """Where the text goes: None for the console, the path, or the connection."""
    if "file" not in given:
        return None
    v = yield from value(given["file"], name, own=True)
    if isinstance(v, RVector) and "connection" in _classes(v):
        return v
    if v is NULL or isinstance(v, (RVector, RList)) and not v.data:
        raise RError("argument is of length zero")
    if isinstance(v, RVector) and len(v.data) > 1:
        raise RError("the condition has length > 1")
    if isinstance(v, RVector) and v.data[0] is None:
        raise RError("missing value where TRUE/FALSE needed")
    if not isinstance(v, RVector) or v.type != "character":
        # (R looks a number up among the open connections first: 1 and 2, always open for writing, give this error, as
        # TRUE and 1.5 do, and any other number one that depends on what is open: R 4.5.3, write.table(x, 3) is
        # "invalid connection")
        if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double") or not 1 <= v.data[0] < 3:
            raise NotSupported("%s() to this kind of file =" % name)
        raise RError("'file' must be a character string or connection")
    return v if v.data[0] else None


def _encoding(v, name):
    """fileEncoding = v for a file: only the session's own is written; R's errors come before the file is opened too."""
    if v is NULL or isinstance(v, (RVector, RList)) and not v.data:
        raise RError("argument is of length zero")
    if not isinstance(v, RVector) or v.type != "character" or v.data != [""]:
        raise NotSupported("%s(fileEncoding =)" % name)


def _appended(v):
    """append = v for a file: whether it is opened to append."""
    if isinstance(v, RVector) and not _classes(v) and v.type in PLAIN_TYPES and len(v.data) == 1:
        try:
            return _condition(v, None)
        except RError:
            pass
    elif not isinstance(v, RVector) and v is not NULL or isinstance(v, RVector) and (_classes(v) or v.type not in PLAIN_TYPES):
        raise NotSupported("write.table(append =) of this kind")
    raise RError("invalid 'open' argument")


# ---------------------------------------------------------------- the calls

def _known(sess, promise):
    """promise's value where it is known without running anything (a constant, or a variable that holds a value), or None."""
    if not isinstance(promise, _Promise):
        return promise
    expr, frame = promise.expr, promise.env
    if isinstance(expr, Sym):
        if sess.scopes or sess.data_columns is not None:
            return None     # (with()'s names come first)
        while frame is not None and expr.name not in frame.bindings:
            frame = frame.parent
        v = (sess.globals if frame is None else frame.bindings).get(expr.name)
        return v if isinstance(v, RVector) else None
    return expr if isinstance(expr, RVector) else None


def _foreseen(sess, given, formal, default):
    """The text formal will have, as far as it is known now (the default's where it isn't)."""
    v = _known(sess, given[formal]) if formal in given else None
    return v.data[0] or "NA" if v is not None and v.type == "character" and v.data else default


def _write(sess, call, given, name, header_na=False, sep=" ", dec=".", qmethod="escape"):
    """write.table's steps; header_na, sep, dec and qmethod are what write.csv and write.csv2 set."""
    if "qmethod" in given:
        qmethod = _qmethod((yield from value(given["qmethod"], name)))
    double = qmethod == "double"
    quote = RVector("logical", [True])
    if "quote" in given:
        quote = yield from value(given["quote"], name)
        if isinstance(quote, RVector) and quote.type == "logical" and (len(quote.data) != 1 or quote.data[0] is None):
            raise RError("'quote' must be 'TRUE', 'FALSE' or numeric")
    x = yield from needed(given, "x", name, call, own=True)
    if user_marked(x) and _classes(x) != ["noquote"]:
        raise NotSupported("%s() of a value with attributes or a class of its own" % name)
    with mem.reserve(0, "character", extra_bytes=COLUMN_BYTES * _width(x)):
        yield from _write_columns(sess, call, given, name, _columns(sess, call, x), quote, double, header_na, sep, dec)
    sess.visible = False
    return NULL


def _width(x):
    """The number of columns x will have, at most."""
    if isinstance(x, RVector):
        dim = _dims(x)
        return dim[1] if dim is not None and len(dim) == 2 else 2
    return len(x.data) if isinstance(x, RList) else 1


# what each write reserves for its file's name (conns._plain): 12 bytes for each of the 4096 characters that a path can
# have on Linux and macOS at most, rounded up
PATH_BYTES = 1 << 16


def _write_columns(sess, call, given, name, table, quote, double, header_na, sep, dec):
    rn = RVector("logical", [True])
    if "row.names" in given:
        rn = yield from value(given["row.names"], name)
    cn = RVector("logical", [None if header_na else True])
    if "col.names" in given:
        cn = yield from value(given["col.names"], name)
    # (numbers that name no column are an error only here, after col.names is read, before either is looked at)
    quoted_names, quoted, by_number = _quote(quote, len(table.cols))
    if not by_number:
        quoted = {j for j in quoted if not _as_text(table.cols[j]) and _classes(table.cols[j]) != ["Date"]}
    if table.matrix and table.cols and table.cols[0].type != "character":
        quoted = set()
    if isinstance(rn, RVector) and rn.type == "logical":
        rows = table.rows if _condition(rn, call) else False
    else:
        rows = _names_given(rn, table.count, "row.names")
    corner = False
    if isinstance(cn, RVector) and cn.type == "logical":
        if not cn.data:
            raise RError("missing value where TRUE/FALSE needed")
        if len(cn.data) > 1:
            raise RError("'length = %d' in coercion to 'logical(1)'" % len(cn.data))
        corner = cn.data[0] is None
        if corner and rows is False:
            raise RError("'col.names = NA' makes no sense when 'row.names = FALSE'")
        heads = (table.names or [] if corner else table.names) if cn.data[0] is not False else None
    else:
        heads = _names_given(cn, len(table.cols), "col.names")
    if corner or heads == []:
        heads = [""] + heads

    target = yield from _file(sess, call, given, name)
    path = target is not None and target.type == "character"
    append = False
    if path:
        if "fileEncoding" in given:
            _encoding((yield from value(given["fileEncoding"], name)), name)
        if "append" in given:
            append = _appended((yield from value(given["append"], name)))
    # (a size that is refused whatever the unread arguments are is refused here, the file as it was)
    ahead = [_foreseen(sess, given, f, d) for f, d in (("sep", sep), ("eol", "\n"), ("na", "NA"))]
    if table.cols or rows is not False:
        room = _rows_room(sess, table, rows, *ahead)
    else:
        v = _known(sess, given["eol"]) if "eol" in given else None
        room = _bare_room(v.data if v is not None and v.type == "character" else [ahead[1]], table.count)
    for part in (_header_room(heads, ahead[0], ahead[1]), room):
        with part, mem.reserve(0, "character", extra_bytes=PATH_BYTES):
            pass
    out = _opened(sess, call, name, target, path, append)
    try:
        yield from _put_all(sess, call, given, name, out, table, heads, rows, quoted_names, quoted, double, sep, dec,
                            append if path else None)
    finally:
        out.close()


def _opened(sess, call, name, target, path, append):
    if target is None:
        return _Output(sess, call)
    from . import conns
    if path:
        out = _Output(sess, call, conns.destination(sess, name, target, append))
        out.put("")
        return out
    return _Output(sess, call, *conns.written(sess, call, target))


def _put_all(sess, call, given, name, out, table, heads, rows, quoted_names, quoted, double, sep, dec, append):
    """The header, then the rows, each argument read where it is first needed; append is None where only the header asks."""
    ends = None
    eol = "\n"
    if heads is not None:
        if append is None and "append" in given:
            append = _condition((yield from value(given["append"], name)), call)
        if append:
            sess.warn("appending column names to file", call)
        between = sep
        if "sep" in given:
            ends = yield from value(given["sep"], name)
            # (NULL puts each name on a line of its own, R 4.5.3)
            if ends is not NULL:
                if not isinstance(ends, RVector) or ends.type != "character" or not ends.data or ends.data[0] is None:
                    raise RError("invalid 'collapse' argument")
                between = ends.data[0]
        if "eol" in given:
            eol = _string((yield from value(given["eol"], name)), "eol", name, "sep")
        if ends is NULL:
            between = eol
        with _header_room(heads, between, eol):
            out.put(between.join([_escaped(s, double) for s in heads] if quoted_names else heads) + eol)
    if not table.count:
        return
    if not table.cols and rows is False:
        # (each line is eol alone, the only argument R reads: any vector's strings, in turn)
        ends = [eol]
        if "eol" in given:
            v = yield from value(given["eol"], name)
            if v is NULL:
                raise RError("unimplemented type 'NULL' in 'rep3'\n")
            if not isinstance(v, RVector) or _classes(v) or v.type not in PLAIN_TYPES or v.type == "double" and v.data[1:]:
                raise NotSupported("%s(eol =) of this kind for lines without cells" % name)
            ends = _as_chars(v, "%s(eol =)" % name)
        with _bare_room(ends, table.count):
            out.put("".join("NA" if s is None else s for s in ends) * table.count)
        return
    texts = {}
    for formal, default in (("sep", sep), ("eol", eol), ("na", "NA"), ("dec", dec)):
        texts[formal] = (yield from value(given[formal], name)) if formal in given else RVector("character", [default])
    if out.shut:
        out.put("")
    sep, eol, na, dec = [_string(v, formal, name) for formal, v in texts.items()]
    if len(dec) != 1 or not dec.isascii():
        raise RError("'dec' must be a single character")
    _put_rows(sess, out, table, rows, quoted_names, quoted, sep, eol, na, dec, double)


def _bare_room(ends, count):
    """The reservation for count lines without cells: ends' text, once and count times, encoded and written."""
    size, wide = _measure(ends)
    return mem.reserve(0, "character", extra_bytes=wide * size * (1 + 3 * count))


def _header_room(heads, sep, eol):
    """The reservation for the header's text and its strings, and for the text encoded and written."""
    size, wide = _measure(heads or ())
    wide = max(wide, *(1 if s.isascii() else 4 for s in (sep, eol)))
    count = len(heads or ())
    return mem.reserve(count, "character", extra_bytes=4 * wide * (size + count * len(sep) + len(eol)))


def _rows_room(sess, table, rows, sep, eol, na):
    """The reservation for the rows' text, a line for each and their cells, and for the text encoded and written."""
    n, m = table.count, len(table.cols)
    size, wide = _bounds(table.cols, sess.options["scipen"])
    if rows:
        k, w = _measure(rows)
        size, wide = size + k, max(wide, w)
    elif rows is None:
        size += n * (len(str(n)) + 2)
    for s in (sep, eol, na):
        if not s.isascii():
            wide = 4
    size += n * ((m + 1) * (len(sep) + len(na)) + len(eol))
    return mem.reserve(n * (m + 1), "character", (n + 2, "character"), extra_bytes=5 * wide * size)


def _put_rows(sess, out, table, rows, quoted_names, quoted, sep, eol, na, dec, double):
    n, scipen = table.count, sess.options["scipen"]
    with _rows_room(sess, table, rows, sep, eol, na):
        cells = [_cells(v, j in quoted, na, dec, double, scipen) for j, v in enumerate(table.cols)]
        lines = [sep.join(row) for row in zip(*cells)] if cells else [""] * n
        if rows is not False:
            names = [str(i + 1) for i in range(n)] if rows is None else rows
            if quoted_names:
                names = [_escaped(s, double) for s in names]
            lines = [r + sep + line for r, line in zip(names, lines)]
        lines.append("")
        out.put(eol.join(lines))


def _named_errors(steps):
    """steps, whose own errors name the call as it was written (for write.csv() R names a write.table() call it made)."""
    def run(sess, call, args):
        try:
            return (yield from steps(sess, call, args))
        except RError as err:
            if err.call is None:
                err.call = call
            raise
    return run


def _table(sess, call, args):
    return (yield from _write(sess, call, {formal: p for formal, p in args if not _empty(p)}, "write.table"))


def _csv(name, sep, dec):
    def steps(sess, call, args):
        # (only an argument given by its full name is noticed: write.csv(d, "", TRUE) appends, R 4.5.3)
        full = {tag: i for i, (tag, _) in reversed(list(enumerate(call.args))) if tag is not None}
        for formal in FIXED:
            # (append = NULL written so is passed over in silence, a variable that holds NULL is not)
            if formal in full and call.args[full[formal]][1] is not NULL:
                sess.warn("attempt to set '%s' ignored" % formal, call)
        header_na = True
        if "row.names" in full:
            p = args[full["row.names"]][1]
            if _empty(p):
                raise RError("argument is missing, with no default")
            # (written in this call it is evaluated here and again by write.table(); one that came through `...` is
            # evaluated once, as any promise)
            again = _Promise(p.expr, p.env) if isinstance(p, _Promise) and not isinstance(call.args[full["row.names"]][1], _Promise) else p
            v = yield from value(again, name)
            if isinstance(v, RVector) and v.type == "logical":
                if len(v.data) > 1:
                    raise RError("'length = %d' in coercion to 'logical(1)'" % len(v.data))
                if not v.data or v.data[0] is None:
                    raise RError("missing value where TRUE/FALSE needed")
                header_na = v.data[0]
        # R 4.5.3 matches the arguments only now.  An `append` it ignores is gone by then (so a second one is used); the
        # others keep their places (write.csv(1, sep = ",", fi = "") is "argument 3 matches multiple formal arguments")
        kept = [i for i in range(len(args)) if i != full.get("append")]
        rest = Lang(call.fn, [call.args[i] for i in kept])
        plan = match(rest, CSV_FORMALS, name)
        left = [i for i, formal in enumerate(plan) if formal is None]
        if left:
            from .callfns import deparse_args
            shown = Lang(call.fn, [(tag, v.expr if isinstance(v, _Promise) else v) for tag, v in rest.args])
            raise RError("unused argument%s %s" % ("" if len(left) == 1 else "s", deparse_args(shown, left, False)))
        given = {formal: args[i][1] for formal, i in zip(plan, kept)
                 if formal not in FIXED[1:] and not _empty(args[i][1])}
        return (yield from _write(sess, call, given, name, header_na, sep, dec, "double"))
    return steps


def _empty(p):
    return p is MISSING or p is EMPTY_DOT or isinstance(p, _Promise) and p.expr is EMPTY_DOT


# write.csv() sets four of write.table()'s arguments itself, so that neither a position nor a part of a name reaches them:
# write.csv(1, q = FALSE) is quote, and the fifth argument by position is eol (R 4.5.3)
CSV_FORMALS = Closure("x", "file", "append", "quote", "eol", "na", "row.names", "fileEncoding", DOTS,
                      "sep", "dec", "col.names", "qmethod")

ENTRIES = {"write.table": on_need("write.table", _named_errors(_table), True),
           "write.csv": on_need("write.csv", _named_errors(_csv("write.csv", ",", ".")), True),
           "write.csv2": on_need("write.csv2", _named_errors(_csv("write.csv2", ";", ",")), True)}
